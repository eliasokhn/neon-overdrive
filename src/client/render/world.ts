// Builds the 3D scene for a map definition: geometry that exactly mirrors the
// collision surfaces, plus sky, lighting and (non-colliding) decoration.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type MapDef, type Surface, topAtLocal, surfaceCenter, hazardActive } from '../../shared/maps';
import { glowSpriteTex, gridTex, windowsTex, chevronTex, stripesTex, conveyorTex, hexTex, billboardTex, planetTex, streetTex } from './textures';
import { prefs } from '../prefs';

interface Animated { update(t: number, dt: number): void }

export class WorldView {
  scene = new THREE.Scene();
  sun: THREE.DirectionalLight;
  private anim: Animated[] = [];
  private movers: { mesh: THREE.Object3D; s: Surface }[] = [];
  private hazards: { mesh: THREE.Mesh; floor: THREE.Mesh; hz: MapDef['hazards'][number] }[] = [];
  checkpointMeshes: THREE.Mesh[] = [];
  minimapCanvas: HTMLCanvasElement;
  private edgeGeos = new Map<number, THREE.BufferGeometry[]>();

  constructor(public map: MapDef, renderer: THREE.WebGLRenderer, showCheckpoints = false) {
    const th = map.theme;
    const scene = this.scene;
    scene.fog = new THREE.FogExp2(th.fog, th.fogDensity);
    scene.background = new THREE.Color(th.skyTop);

    // --- lighting
    scene.add(new THREE.HemisphereLight(th.sun, th.ambient, 1.15));
    scene.add(new THREE.AmbientLight(th.ambient, 0.6));
    this.sun = new THREE.DirectionalLight(th.sun, 1.6);
    this.sun.position.set(80, 160, 60);
    this.sun.castShadow = prefs.quality === 'high';
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 400;
    this.sun.shadow.bias = -0.0006;
    scene.add(this.sun, this.sun.target);

    // --- neon environment map for reflections
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(th.skyTop);
    th.neon.forEach((c, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(40, 8), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
      const a = (i / th.neon.length) * Math.PI * 2;
      m.position.set(Math.sin(a) * 50, 10 + i * 6, Math.cos(a) * 50); m.lookAt(0, 0, 0);
      envScene.add(m);
    });
    const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ color: new THREE.Color(th.grid).multiplyScalar(0.15) }));
    floorGlow.rotation.x = -Math.PI / 2; floorGlow.position.y = -20; envScene.add(floorGlow);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();

    this.buildSky();
    for (const s of map.surfaces) this.buildSurface(s);
    this.flushEdges();
    this.buildPads();
    this.buildHazards();
    if (showCheckpoints) this.buildCheckpoints();
    for (const d of map.decor) this.buildDecor(d);
    this.minimapCanvas = this.buildMinimap();
  }

  // ---------------------------------------------------------------------------
  private buildSky() {
    const th = this.map.theme;
    const skyMat = new THREE.ShaderMaterial({
      uniforms: { top: { value: new THREE.Color(th.skyTop) }, mid: { value: new THREE.Color(th.sky) }, glow: { value: new THREE.Color(th.neon[0]) } },
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 glow; varying vec3 vP;
        void main(){ float h = vP.y; vec3 c = mix(mid, top, smoothstep(0.0, 0.55, h)); c += glow * 0.35 * exp(-abs(h) * 9.0); c = mix(c, mid*0.5, smoothstep(0.0,-0.3,h)); gl_FragColor = vec4(c, 1.); }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), skyMat);
    sky.renderOrder = -10;
    this.scene.add(sky);
    // stars
    const n = this.map.hasFloor ? 1500 : 5000;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = this.map.hasFloor ? Math.random() * 0.9 + 0.1 : Math.random() * 2 - 1;
      const th2 = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      pos[i * 3] = r * Math.cos(th2) * 2600; pos[i * 3 + 1] = u * 2600; pos[i * 3 + 2] = r * Math.sin(th2) * 2600;
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
    this.scene.add(stars);
    if (!this.map.hasFloor) {
      // nebula clouds
      for (let i = 0; i < 6; i++) {
        const c = this.map.theme.neon[i % 4];
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1400, 700), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, map: glowSpriteTex() }));
        const a = (i / 6) * Math.PI * 2;
        m.position.set(Math.sin(a) * 2200, (Math.random() - 0.3) * 900, Math.cos(a) * 2200);
        m.lookAt(0, 0, 0);
        this.scene.add(m);
      }
    }
  }

  // ---------------------------------------------------------------------------
  private mats = new Map<string, THREE.Material | THREE.Material[]>();

  private styleMaterials(s: Surface): THREE.Material[] {
    const th = this.map.theme;
    const style = s.style ?? s.kind;
    const key = `${style}:${s.color ?? 0}`;
    const hit = this.mats.get(key);
    if (hit) return hit as THREE.Material[];
    const darkSide = new THREE.MeshStandardMaterial({ color: 0x14162a, metalness: 0.75, roughness: 0.35 });
    const topMat = (tex: THREE.Texture, color: number, emissive: number, ei = 0.9, rough = 0.3) =>
      new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: rough, emissive, emissiveMap: tex, emissiveIntensity: ei });
    let side: THREE.Material = darkSide, top: THREE.Material = darkSide;
    switch (style) {
      case 'street': top = topMat(streetTex(), th.floor, th.grid, 0.55, 0.22); break;
      case 'metal': top = topMat(gridTex(4), th.floor, th.grid, 0.45, 0.4); break;
      case 'stage': top = topMat(gridTex(2), 0x101022, th.neon[1], 1.1); side = new THREE.MeshStandardMaterial({ color: 0x0c0c1c, emissive: th.neon[0], emissiveMap: stripesTex(), emissiveIntensity: 0.25, metalness: 0.7, roughness: 0.3 }); break;
      case 'ramp': case 'kicker': top = topMat(chevronTex(), 0x0c0c18, style === 'kicker' ? th.neon[2] : th.neon[1], 1.4); break;
      case 'highway': top = topMat(streetTex(), 0x0b0b16, th.neon[1], 0.6, 0.2); break;
      case 'rooftop': top = topMat(gridTex(3), 0x0e0e1e, th.neon[3], 0.9); side = new THREE.MeshStandardMaterial({ color: 0x0c1022, emissive: 0xffffff, emissiveMap: windowsTex(1), emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.4 }); break;
      case 'tower': side = new THREE.MeshStandardMaterial({ color: s.color ?? 0x101830, emissive: 0xffffff, emissiveMap: windowsTex(2), emissiveIntensity: 1.0, metalness: 0.6, roughness: 0.35 }); top = side; break;
      case 'deck': case 'bridge': top = topMat(gridTex(4), 0x1a1612, th.neon[0], 0.6, 0.45); side = new THREE.MeshStandardMaterial({ color: 0x1a1410, emissive: th.neon[2], emissiveMap: stripesTex(), emissiveIntensity: 0.35, metalness: 0.6, roughness: 0.5 }); break;
      case 'pillar': side = new THREE.MeshStandardMaterial({ color: 0x2a2420, metalness: 0.8, roughness: 0.5 }); top = side; break;
      case 'elevator': case 'shuttle': top = topMat(stripesTex(), 0x111111, 0xffc400, 0.7); side = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, emissive: th.neon[1], emissiveIntensity: 0.7, metalness: 0.7, roughness: 0.3 }); break;
      case 'conveyor': top = topMat(conveyorTex(), 0x0e0e0e, th.neon[2], 0.9); break;
      case 'machine': side = new THREE.MeshStandardMaterial({ color: 0x241c14, emissive: th.neon[0], emissiveMap: stripesTex(), emissiveIntensity: 0.3, metalness: 0.7, roughness: 0.45 }); top = topMat(gridTex(2), 0x1a1510, th.neon[0], 0.6); break;
      case 'hub': case 'satellite': case 'floater': case 'spire':
        top = topMat(hexTex(), 0x1a2040, style === 'spire' ? th.neon[1] : th.neon[0], 0.9, 0.15);
        side = new THREE.MeshStandardMaterial({ color: 0xc8d4ff, metalness: 0.9, roughness: 0.25, emissive: th.neon[0], emissiveIntensity: 0.12 }); break;
      case 'glassbridge': case 'glass':
        top = new THREE.MeshStandardMaterial({ color: 0x88ccff, metalness: 1, roughness: 0.05, transparent: true, opacity: 0.28, emissive: th.neon[0], emissiveMap: gridTex(1), emissiveIntensity: 0.9, depthWrite: false });
        side = top; break;
      case 'rail': side = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: th.neon[1], emissiveIntensity: 1.6, transparent: true, opacity: 0.55, toneMapped: false }); top = side; break;
      case 'barrier': {
        const t = hexTex().clone(); t.needsUpdate = true; t.repeat.set(1, 1);
        side = new THREE.MeshBasicMaterial({ color: th.neon[0], map: t, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
        top = side;
        this.anim.push({ update: (time) => { t.offset.y = time * 0.05; } });
        break;
      }
      default: top = topMat(gridTex(4), th.floor, th.grid, 0.5);
    }
    const arr = [side, side, top, darkSide, side, side];
    this.mats.set(key, arr);
    return arr;
  }

  private slabGeometry(s: Surface): THREE.BufferGeometry {
    const floorBase = this.map.hasFloor ? -0.05 : undefined;
    const geo = new THREE.BoxGeometry(s.w, 1, s.d, 1, 1, 1);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    const n = geo.getAttribute('normal') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const tile = s.style === 'street' || s.style === 'metal' ? 20 : s.style === 'tower' || s.style === 'rooftop' ? 24 : s.style === 'barrier' ? 30 : s.style === 'conveyor' ? 10 : 8;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const top = topAtLocal({ ...s, move: undefined }, z, 0);
      const thick = s.thick === Infinity ? (floorBase !== undefined ? top - floorBase : 6) : s.thick;
      const ny = y > 0 ? top : top - thick;
      p.setY(i, ny);
      const nx = n.getX(i), nyy = n.getY(i);
      if (Math.abs(nyy) > 0.5) uv.setXY(i, x / tile, -z / tile);
      else if (Math.abs(nx) > 0.5) uv.setXY(i, z / tile, ny / tile);
      else uv.setXY(i, x / tile, ny / tile);
    }
    geo.computeVertexNormals();
    return geo;
  }

  private addEdge(color: number, geo: THREE.BufferGeometry) {
    let arr = this.edgeGeos.get(color);
    if (!arr) { arr = []; this.edgeGeos.set(color, arr); }
    arr.push(geo);
  }

  private buildSurface(s: Surface) {
    const geo = this.slabGeometry(s);
    const mesh = new THREE.Mesh(geo, this.styleMaterials(s));
    mesh.position.set(s.x, 0, s.z);
    mesh.rotation.y = s.yaw;
    mesh.receiveShadow = true;
    mesh.castShadow = s.kind !== 'floor' && s.style !== 'barrier' && s.style !== 'glassbridge';
    this.scene.add(mesh);

    // conveyor scroll
    if (s.conveyor) {
      const mats = mesh.material as THREE.MeshStandardMaterial[];
      const m = mats[2].clone() as THREE.MeshStandardMaterial;
      const tx = (m.emissiveMap as THREE.Texture).clone(); tx.needsUpdate = true;
      m.emissiveMap = tx;
      const arr = [...mats]; arr[2] = m; mesh.material = arr;
      const sp = Math.hypot(s.conveyor[0], s.conveyor[1]);
      const sign = Math.abs(s.conveyor[1]) > Math.abs(s.conveyor[0]) ? Math.sign(s.conveyor[1]) : Math.sign(s.conveyor[0]);
      const alongZ = Math.abs(s.conveyor[1]) > Math.abs(s.conveyor[0]);
      if (!alongZ) tx.rotation = Math.PI / 2;
      this.anim.push({ update: (t) => { tx.offset.y = t * sp / 10 * sign; } });
    }

    // neon edge strips along the top perimeter (merged per colour later)
    const noEdge = s.kind === 'floor' || s.style === 'barrier' || s.style === 'tower' || s.style === 'pillar' || s.style === 'rail';
    if (!noEdge) {
      const th = this.map.theme;
      const color = s.style === 'kicker' ? th.neon[2] : s.style === 'ramp' ? th.neon[1] : s.style === 'glassbridge' ? th.neon[0] : s.style === 'elevator' || s.style === 'shuttle' ? 0xffc400 : th.neon[(s.id % 2) * 1];
      const e = 0.14;
      const edges: THREE.BufferGeometry[] = [];
      const yA = topAtLocal({ ...s, move: undefined }, -s.d / 2, 0), yB = topAtLocal({ ...s, move: undefined }, s.d / 2, 0);
      for (const side of [-1, 1]) {
        // long edges follow the slope
        const g = new THREE.BoxGeometry(e, e, s.d);
        const slope = Math.atan2(yB - yA, s.d);
        g.rotateX(-slope);
        g.translate(side * s.w / 2, (yA + yB) / 2 + 0.02, 0);
        edges.push(g);
        const g2 = new THREE.BoxGeometry(s.w, e, e);
        g2.translate(0, (side < 0 ? yA : yB) + 0.02, side * s.d / 2);
        edges.push(g2);
      }
      const merged = mergeGeometries(edges);
      edges.forEach((g) => g.dispose());
      if (s.move) {
        const em = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
        mesh.add(em);
        em.rotation.y = 0;
      } else {
        merged.rotateY(s.yaw);
        merged.translate(s.x, 0, s.z);
        this.addEdge(color, merged);
      }
    }
    if (s.move) this.movers.push({ mesh, s });
  }

  private flushEdges() {
    for (const [color, geos] of this.edgeGeos) {
      const merged = mergeGeometries(geos);
      geos.forEach((g) => g.dispose());
      const m = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), toneMapped: false }));
      this.scene.add(m);
    }
    this.edgeGeos.clear();
  }

  // ---------------------------------------------------------------------------
  private buildPads() {
    const th = this.map.theme;
    for (const p of this.map.jumpPads) {
      const g = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, 0.12, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(th.neon[2]).multiplyScalar(1.6), toneMapped: false }));
      g.add(disc);
      const rings: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const r = new THREE.Mesh(new THREE.TorusGeometry(p.r * 0.8, 0.06, 6, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: th.neon[2], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        g.add(r); rings.push(r);
      }
      g.position.set(p.x, p.y + 0.06, p.z);
      this.scene.add(g);
      this.anim.push({ update: (t) => rings.forEach((r, i) => { const f = (t * 0.8 + i / 3) % 1; r.position.y = f * 4; (r.material as THREE.MeshBasicMaterial).opacity = 1 - f; r.scale.setScalar(1 - f * 0.4); }) });
    }
    for (const b of this.map.boostPads) {
      const t = chevronTex().clone(); t.needsUpdate = true; t.repeat.set(1, b.d / b.w);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.d), new THREE.MeshBasicMaterial({ color: th.neon[1], map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const holder = new THREE.Group(); holder.position.set(b.x, b.y + 0.08, b.z); holder.rotation.y = b.yaw;
      m.position.set(0, 0, 0); m.rotation.set(-Math.PI / 2, 0, Math.PI);
      holder.add(m);
      this.scene.add(holder);
      this.anim.push({ update: (time) => { t.offset.y = -time * 1.5; } });
    }
  }

  private buildHazards() {
    for (const hz of this.map.hazards) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xff2040, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(hz.w, hz.h, hz.d), mat);
      mesh.position.set(hz.x, hz.y + hz.h / 2, hz.z);
      const ft = stripesTex();
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(hz.w, hz.d), new THREE.MeshBasicMaterial({ map: ft, color: 0xff3030, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false }));
      floor.rotation.x = -Math.PI / 2; floor.position.set(hz.x, hz.y + 0.07, hz.z);
      this.scene.add(mesh, floor);
      this.hazards.push({ mesh, floor, hz });
    }
  }

  private buildCheckpoints() {
    this.map.checkpoints.forEach((c) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(c.r * 0.7, 0.35, 10, 48), new THREE.MeshBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.85, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.set(c.x, c.y + c.r * 0.7, c.z);
      m.rotation.y = c.yaw;
      this.scene.add(m);
      this.checkpointMeshes.push(m);
    });
  }

  setNextCheckpoint(i: number) {
    this.checkpointMeshes.forEach((m, k) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(k === i ? 0xffe100 : 0x00f0ff);
      mat.opacity = k === i ? 1 : 0.18;
      m.scale.setScalar(k === i ? 1.08 : 0.9);
    });
  }

  // ---------------------------------------------------------------------------
  private buildDecor(d: MapDef['decor'][number]) {
    const th = this.map.theme;
    switch (d.t) {
      case 'tower': {
        const geo = new THREE.BoxGeometry(d.w, d.h, d.d);
        const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
        const n = geo.getAttribute('normal') as THREE.BufferAttribute;
        const p = geo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) {
          const nx = n.getX(i);
          const horiz = Math.abs(nx) > 0.5 ? p.getZ(i) : p.getX(i);
          uv.setXY(i, horiz / 24, p.getY(i) / 48);
        }
        const mat = new THREE.MeshStandardMaterial({ color: d.color, emissive: 0xffffff, emissiveMap: windowsTex(d.seed % 3), emissiveIntensity: 0.9, metalness: 0.7, roughness: 0.35 });
        const m = new THREE.Mesh(geo, mat);
        m.position.set(d.x, d.h / 2, d.z);
        this.scene.add(m);
        if (d.seed % 3 === 0) {
          const crown = new THREE.Mesh(new THREE.BoxGeometry(d.w + 0.6, 1.2, d.d + 0.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(th.neon[d.seed % th.neon.length]).multiplyScalar(2), toneMapped: false }));
          crown.position.set(d.x, d.h, d.z); this.scene.add(crown);
        }
        if (d.seed % 4 === 1) {
          const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.6, 24, 6), new THREE.MeshStandardMaterial({ color: 0x222233 }));
          ant.position.set(d.x, d.h + 12, d.z); this.scene.add(ant);
          const blink = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2030, toneMapped: false }));
          blink.position.set(d.x, d.h + 24.5, d.z); this.scene.add(blink);
          const ph = Math.random() * 3;
          this.anim.push({ update: (t) => { blink.visible = Math.sin(t * 3 + ph) > 0.3; } });
        }
        break;
      }
      case 'billboard': {
        const g = new THREE.Group();
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), new THREE.MeshBasicMaterial({ map: billboardTex(d.text, d.color), toneMapped: false, side: THREE.DoubleSide }));
        (screen.material as THREE.MeshBasicMaterial).color.setScalar(1.6);
        g.add(screen);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(d.w + 1, d.h + 1, 0.6), new THREE.MeshStandardMaterial({ color: 0x0a0a14, metalness: 0.8, roughness: 0.3 }));
        frame.position.z = -0.4; g.add(frame);
        g.position.set(d.x, d.y, d.z); g.rotation.y = d.yaw;
        this.scene.add(g);
        const ph = Math.random() * 10;
        this.anim.push({ update: (t) => { const f = Math.sin(t * 23 + ph) > 0.97 ? 0.4 : 1.6; (screen.material as THREE.MeshBasicMaterial).color.setScalar(f); } });
        break;
      }
      case 'turbine': {
        const g = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.TorusGeometry(d.r, 1.6, 12, 64), new THREE.MeshStandardMaterial({ color: 0x2a2420, metalness: 0.85, roughness: 0.35 }));
        g.add(ring);
        const glow = new THREE.Mesh(new THREE.TorusGeometry(d.r - 1.4, 0.3, 8, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(th.neon[1]).multiplyScalar(2), toneMapped: false }));
        g.add(glow);
        const rotor = new THREE.Group();
        for (let i = 0; i < 5; i++) {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(2.6, d.r * 0.92, 0.5), new THREE.MeshStandardMaterial({ color: 0x3a3430, metalness: 0.8, roughness: 0.4 }));
          blade.position.y = d.r * 0.46; blade.rotation.y = 0.5;
          const holder = new THREE.Group(); holder.rotation.z = (i / 5) * Math.PI * 2; holder.add(blade);
          rotor.add(holder);
        }
        const hub = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(th.neon[0]).multiplyScalar(2), toneMapped: false }));
        rotor.add(hub);
        g.add(rotor);
        g.position.set(d.x, d.y, d.z); g.rotation.y = d.yaw;
        this.scene.add(g);
        this.anim.push({ update: (_t, dt) => { rotor.rotation.z += dt * d.speed; } });
        break;
      }
      case 'planet': {
        const m = new THREE.Mesh(new THREE.SphereGeometry(d.r, 64, 32), new THREE.MeshStandardMaterial({ map: planetTex(d.color), emissive: d.color, emissiveIntensity: 0.18, roughness: 0.9, fog: false }));
        m.position.set(d.x, d.y, d.z);
        this.scene.add(m);
        const atm = new THREE.Mesh(new THREE.SphereGeometry(d.r * 1.06, 48, 24), new THREE.ShaderMaterial({
          uniforms: { c: { value: new THREE.Color(d.color) } },
          vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
          fragmentShader: `uniform vec3 c; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 3.0); gl_FragColor = vec4(c * 1.8, f); }`,
          transparent: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false, fog: false,
        }));
        atm.position.copy(m.position);
        this.scene.add(atm);
        if (d.ring) {
          const rg = new THREE.Mesh(new THREE.RingGeometry(d.r * 1.3, d.r * 2.1, 96), new THREE.MeshBasicMaterial({ color: 0x9fc0ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, fog: false, depthWrite: false }));
          rg.position.copy(m.position); rg.rotation.x = -1.2; rg.rotation.y = 0.3;
          this.scene.add(rg);
        }
        this.anim.push({ update: (_t, dt) => { m.rotation.y += dt * 0.01; } });
        break;
      }
      case 'pipe': {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(d.r, d.r, d.len, 16).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2b2520, metalness: 0.85, roughness: 0.35 }));
        m.position.set(d.x, d.y, d.z); m.rotation.y = d.yaw;
        this.scene.add(m);
        const bands: THREE.BufferGeometry[] = [];
        for (let z = -d.len / 2 + 10; z < d.len / 2; z += 24) bands.push(new THREE.TorusGeometry(d.r + 0.08, 0.12, 6, 20).translate(0, 0, z));
        const bm = new THREE.Mesh(mergeGeometries(bands), new THREE.MeshBasicMaterial({ color: new THREE.Color(d.color).multiplyScalar(2), toneMapped: false }));
        bm.position.copy(m.position); bm.rotation.y = d.yaw;
        this.scene.add(bm);
        break;
      }
      case 'smokestack': {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(d.r * 0.8, d.r, d.h, 20), new THREE.MeshStandardMaterial({ color: 0x2a221c, metalness: 0.5, roughness: 0.7 }));
        m.position.set(d.x, d.h / 2, d.z); this.scene.add(m);
        for (let i = 1; i < 4; i++) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(d.r * (1 - i * 0.05), 0.4, 6, 24).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(i === 3 ? 0xff3020 : th.neon[0]).multiplyScalar(2), toneMapped: false }));
          band.position.set(d.x, (d.h / 4) * i, d.z); this.scene.add(band);
        }
        break;
      }
      case 'flyers': {
        const count = d.count;
        const geo = mergeGeometries([new THREE.BoxGeometry(2.4, 0.8, 5), new THREE.BoxGeometry(4.5, 0.15, 1.2).translate(0, 0.1, -1)]);
        const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x14141e, metalness: 0.9, roughness: 0.25, emissive: th.neon[1], emissiveIntensity: 0.5 }), count);
        const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.2, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), count);
        const tails = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.2, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2040).multiplyScalar(2), toneMapped: false }), count);
        const params = Array.from({ length: count }, (_, i) => ({ r: d.r * (0.8 + Math.random() * 0.4), y: d.y + (Math.random() - 0.5) * 30, sp: (0.04 + Math.random() * 0.05) * (i % 2 ? 1 : -1), ph: Math.random() * Math.PI * 2 }));
        const o = new THREE.Object3D();
        this.scene.add(mesh, lights, tails);
        this.anim.push({ update: (t) => {
          params.forEach((p, i) => {
            const a = p.ph + t * p.sp;
            o.position.set(Math.sin(a) * p.r, p.y + Math.sin(t * 0.5 + p.ph) * 3, Math.cos(a) * p.r);
            o.rotation.set(0, a + (p.sp > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
            o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
            o.translateZ(2.6); o.updateMatrix(); lights.setMatrixAt(i, o.matrix);
            o.translateZ(-5.2); o.updateMatrix(); tails.setMatrixAt(i, o.matrix);
          });
          mesh.instanceMatrix.needsUpdate = lights.instanceMatrix.needsUpdate = tails.instanceMatrix.needsUpdate = true;
        } });
        break;
      }
      case 'ringgate': {
        const m = new THREE.Mesh(new THREE.TorusGeometry(d.r, 0.45, 10, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(d.color).multiplyScalar(2), toneMapped: false }));
        m.position.set(d.x, d.y + d.r * 0.55, d.z); m.rotation.y = d.yaw;
        this.scene.add(m);
        this.anim.push({ update: (t) => { m.rotation.z = t * 0.6; } });
        break;
      }
      case 'asteroids': {
        const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x3a3a48, roughness: 0.95, flatShading: true }), d.count);
        const o = new THREE.Object3D();
        const rots: THREE.Vector3[] = [];
        for (let i = 0; i < d.count; i++) {
          const a = Math.random() * Math.PI * 2, r = d.r + (Math.random() - 0.5) * 160;
          o.position.set(Math.sin(a) * r, -60 + (Math.random() - 0.5) * 120, Math.cos(a) * r);
          o.scale.setScalar(2 + Math.random() * 12);
          o.rotation.set(Math.random() * 6, Math.random() * 6, 0);
          o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
          rots.push(new THREE.Vector3(Math.random(), Math.random(), Math.random()));
        }
        this.scene.add(mesh);
        this.anim.push({ update: (_t, dt) => { mesh.rotation.y += dt * 0.004; } });
        break;
      }
      case 'pillar': {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(d.r, d.r, d.y1 - d.y0, 12), new THREE.MeshStandardMaterial({ color: 0x222233, metalness: 0.8, roughness: 0.4, emissive: d.color, emissiveIntensity: 0.2 }));
        m.position.set(d.x, (d.y0 + d.y1) / 2, d.z); this.scene.add(m);
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  private buildMinimap(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const b = this.map.bounds;
    const sx = 256 / (b.maxX - b.minX), sz = 256 / (b.maxZ - b.minZ);
    g.fillStyle = 'rgba(5,3,20,0.85)'; g.fillRect(0, 0, 256, 256);
    const sorted = [...this.map.surfaces].sort((a, b2) => Math.max(a.y0, a.y1) - Math.max(b2.y0, b2.y1));
    for (const s of sorted) {
      if (s.kind === 'floor' && s.w > 200) continue;
      const h = Math.max(s.y0, s.y1);
      const l = Math.max(0.12, Math.min(0.55, 0.15 + (h + 10) / 60));
      g.save();
      g.translate((s.x - b.minX) * sx, (s.z - b.minZ) * sz);
      g.rotate(-s.yaw);
      g.fillStyle = s.style === 'tower' || s.kind === 'wall' ? 'rgba(80,90,140,0.55)' : `rgba(120,200,255,${l})`;
      g.fillRect(-s.w * sx / 2, -s.d * sz / 2, s.w * sx, s.d * sz);
      g.restore();
    }
    g.strokeStyle = 'rgba(0,240,255,0.6)'; g.lineWidth = 2; g.strokeRect(1, 1, 254, 254);
    return c;
  }

  // ---------------------------------------------------------------------------
  update(t: number, dt: number, focus?: THREE.Vector3) {
    for (const a of this.anim) a.update(t, dt);
    for (const m of this.movers) {
      const [x, y, z] = surfaceCenter(m.s, t);
      m.mesh.position.set(x, y, z);
    }
    for (const h of this.hazards) {
      const on = hazardActive(h.hz, t);
      // warn 0.6s before turning on
      const soon = !on && hazardActive(h.hz, t + 0.6);
      const mat = h.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = on ? 0.35 + Math.sin(t * 30) * 0.12 : soon ? (Math.sin(t * 40) > 0 ? 0.15 : 0.02) : 0.0;
      h.mesh.visible = mat.opacity > 0.01;
      (h.floor.material as THREE.MeshBasicMaterial).opacity = on ? 0.9 : 0.3;
    }
    if (focus && this.sun.castShadow) {
      this.sun.position.set(focus.x + 80, focus.y + 160, focus.z + 60);
      this.sun.target.position.copy(focus);
    }
  }

  dispose() {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    (this.scene.environment as THREE.Texture | null)?.dispose();
  }
}
