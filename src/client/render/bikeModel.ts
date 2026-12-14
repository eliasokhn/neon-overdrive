// Procedural stylised light-cycle models: every class gets its own silhouette,
// proportions, neon layout and special parts.
import * as THREE from 'three';
import type { BikeSpec } from '../../shared/bikes';

type Pt = [number, number];

// Side profiles: x along length (-0.5 rear .. 0.5 front), y height (0..1)
const PROFILES: Pt[][] = [
  /* phantom */ [[-0.56, 0.42], [-0.38, 0.6], [-0.05, 0.6], [0.12, 0.78], [0.38, 0.62], [0.56, 0.36], [0.32, 0.24], [-0.32, 0.24]],
  /* titan   */ [[-0.5, 0.36], [-0.46, 0.82], [-0.1, 0.86], [0.12, 0.98], [0.42, 0.9], [0.52, 0.5], [0.4, 0.2], [-0.4, 0.2]],
  /* viper   */ [[-0.54, 0.5], [-0.3, 0.64], [-0.02, 0.58], [0.16, 0.8], [0.4, 0.66], [0.55, 0.4], [0.3, 0.22], [-0.3, 0.26]],
  /* ghost   */ [[-0.5, 0.45], [-0.25, 0.7], [0.05, 0.62], [0.22, 0.82], [0.46, 0.6], [0.52, 0.34], [0.25, 0.2], [-0.32, 0.22]],
  /* pulse   */ [[-0.52, 0.4], [-0.36, 0.72], [0, 0.66], [0.18, 0.84], [0.44, 0.7], [0.54, 0.38], [0.3, 0.2], [-0.34, 0.2]],
  /* nitro   */ [[-0.56, 0.62], [-0.4, 0.7], [-0.06, 0.6], [0.14, 0.76], [0.42, 0.6], [0.56, 0.32], [0.3, 0.2], [-0.36, 0.28]],
  /* jugger  */ [[-0.52, 0.3], [-0.5, 0.86], [-0.12, 0.9], [0.1, 1.0], [0.46, 0.92], [0.56, 0.44], [0.42, 0.16], [-0.42, 0.16]],
  /* spectre */ [[-0.56, 0.46], [-0.3, 0.66], [0.0, 0.56], [0.2, 0.8], [0.5, 0.52], [0.56, 0.3], [0.2, 0.22], [-0.36, 0.24]],
];

export interface BikeModelOpts { color?: number; accent?: number; hologram?: boolean }

const flameGeo = new THREE.ConeGeometry(0.16, 1, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
const shieldGeo = new THREE.SphereGeometry(1, 32, 20);

function shieldMaterial(color: number) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, time: { value: 0 }, opacity: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 color; uniform float time; uniform float opacity; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.5); float hex = step(0.92, fract(vP.y*6.0 + time*0.8)) * 0.4;
      gl_FragColor = vec4(color * (f*2.2 + hex + 0.05), (f + hex*0.5 + 0.03) * opacity); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
}

export class BikeModel {
  root = new THREE.Group();
  tilt = new THREE.Group();
  wheels: THREE.Object3D[] = [];
  flames: THREE.Mesh[] = [];
  coils: THREE.Object3D[] = [];
  shield: THREE.Mesh;
  glowMats: THREE.MeshStandardMaterial[] = [];
  solidMats: THREE.Material[] = [];
  flameMat: THREE.MeshBasicMaterial;
  wheelR: number;
  private opacity = 1;
  private t = Math.random() * 10;
  color: THREE.Color;

  constructor(public spec: BikeSpec, opts: BikeModelOpts = {}) {
    const color = opts.color ?? spec.color;
    const accent = opts.accent ?? spec.accent;
    this.color = new THREE.Color(color);
    const L = spec.length, H = 0.9 + spec.height * 0.35, W = 0.34 + spec.radius * 0.42;
    const R = 0.34 + spec.height * 0.1;
    this.wheelR = R;
    const holo = !!opts.hologram;
    const st = spec.style;

    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.body).lerp(new THREE.Color(0x9aa6c8), 0.35), metalness: 0.75, roughness: 0.3, emissive: color, emissiveIntensity: 0.1, transparent: holo || st === 3, opacity: holo ? 0.35 : st === 3 ? 0.55 : 1 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x07070c, metalness: 0.6, roughness: 0.45, transparent: holo, opacity: holo ? 0.3 : 1 });
    const glow = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: 1.7, toneMapped: false, transparent: holo, opacity: holo ? 0.6 : 1 });
    const glow2 = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: accent, emissiveIntensity: 1.4, toneMapped: false, transparent: holo, opacity: holo ? 0.6 : 1 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0a1020, metalness: 1, roughness: 0.05, emissive: color, emissiveIntensity: 0.25, transparent: true, opacity: 0.6 });
    this.glowMats.push(glow, glow2);
    this.solidMats.push(bodyMat, darkMat, glass);

    this.root.add(this.tilt);
    this.root.rotation.order = 'YXZ';
    this.tilt.rotation.order = 'YXZ';

    // --- hull from extruded side profile
    const prof = PROFILES[st] ?? PROFILES[2];
    const shape = new THREE.Shape();
    prof.forEach(([x, y], i) => (i ? shape.lineTo(x * L, y * H) : shape.moveTo(x * L, y * H)));
    shape.closePath();
    const sharp = st === 7;
    const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: !sharp, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 3, curveSegments: 4 });
    hullGeo.rotateY(-Math.PI / 2).translate(W / 2, 0, 0);
    if (sharp) hullGeo.computeVertexNormals();
    const hull = new THREE.Mesh(hullGeo, bodyMat);
    hull.castShadow = true;
    this.tilt.add(hull);

    // neon outline tubes along the upper contour on both sides
    const upper = prof.slice(0, 6).map(([x, y]) => new THREE.Vector3(0, y * H + 0.02, x * L));
    for (const side of [-1, 1]) {
      const pts = upper.map((p) => p.clone().setX(side * (W / 2 + 0.075)));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.028, 6, false), glow);
      this.tilt.add(tube);
      // lower accent line
      const low = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, L * 0.55), glow2);
      low.position.set(side * (W / 2 + 0.08), H * 0.3, 0);
      this.tilt.add(low);
    }

    // seat + windscreen
    const seat = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.1, L * 0.28), darkMat);
    seat.position.set(0, H * 0.62, -L * 0.18);
    this.tilt.add(seat);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(W * 0.85, 0.32, 0.05), glass);
    screen.position.set(0, H * 0.84, L * 0.22); screen.rotation.x = -0.9;
    this.tilt.add(screen);

    // headlight + tail light
    const head = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.08, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    head.position.set(0, H * 0.5, L * 0.55);
    this.tilt.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.06, 0.05), glow2);
    tail.position.set(0, H * 0.48, -L * 0.56);
    this.tilt.add(tail);

    // --- wheels
    const mkWheel = (z: number, width: number, double = false) => {
      const g = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.95, R * 0.95, width, 28).rotateZ(Math.PI / 2), darkMat);
      g.add(disc);
      const rimGeo = new THREE.TorusGeometry(R, 0.05 + width * 0.12, 8, 40).rotateY(Math.PI / 2);
      for (const sx of double ? [-width / 2, width / 2] : [-width / 2, width / 2]) {
        const rim = new THREE.Mesh(rimGeo, glow);
        rim.position.x = sx; g.add(rim);
      }
      const inner = new THREE.Mesh(new THREE.TorusGeometry(R * 0.55, 0.025, 6, 28).rotateY(Math.PI / 2), glow2);
      g.add(inner);
      // spokes (show spin)
      for (let i = 0; i < 3; i++) {
        const sp = new THREE.Mesh(new THREE.BoxGeometry(width * 1.02, 0.05, R * 1.6), glow2);
        sp.rotation.x = (i / 3) * Math.PI; g.add(sp);
      }
      g.position.set(0, R, z);
      this.tilt.add(g);
      this.wheels.push(g);
      return g;
    };
    const ww = st === 1 || st === 6 ? 0.42 : st === 0 ? 0.16 : 0.24;
    mkWheel(L * 0.38, ww);
    mkWheel(-L * 0.38, ww * (st === 6 ? 1.6 : 1), st === 6);

    // --- rider
    const riderMat = new THREE.MeshStandardMaterial({ color: 0x0d0d16, metalness: 0.4, roughness: 0.5, transparent: holo, opacity: holo ? 0.35 : 1 });
    this.solidMats.push(riderMat);
    const rs = 0.85 + spec.height * 0.12;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2 * rs, 0.42 * rs, 4, 10), riderMat);
    torso.position.set(0, H * 0.62 + 0.42 * rs, -L * 0.08); torso.rotation.x = 1.0;
    this.tilt.add(torso);
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.19 * rs, 18, 14), bodyMat);
    helm.scale.set(1, 0.95, 1.25);
    helm.position.set(0, H * 0.62 + 0.62 * rs, L * 0.1);
    this.tilt.add(helm);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.19 * rs, 16, 8, -1.1, 2.2, 1.0, 0.75), glow);
    visor.scale.copy(helm.scale).multiplyScalar(1.04);
    visor.position.copy(helm.position);
    this.tilt.add(visor);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.06 * rs, 0.42 * rs, 3, 6), riderMat);
      arm.position.set(side * 0.2 * rs, H * 0.62 + 0.36 * rs, L * 0.18); arm.rotation.x = 1.25;
      this.tilt.add(arm);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.5 * rs), glow);
      stripe.position.set(side * 0.2 * rs, H * 0.62 + 0.5 * rs, -L * 0.06); stripe.rotation.x = 1.0;
      this.tilt.add(stripe);
    }

    // --- class-specific parts
    const addFlame = (x: number, y: number, z: number, s: number) => {
      const f = new THREE.Mesh(flameGeo, this.flameMat);
      f.position.set(x, y, z); f.scale.setScalar(s);
      this.tilt.add(f); this.flames.push(f);
    };
    this.flameMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    switch (st) {
      case 0: { // phantom tail fin spike
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.9, 4).rotateX(-Math.PI / 2 - 0.25), glow);
        fin.position.set(0, H * 0.62, -L * 0.6); this.tilt.add(fin);
        addFlame(0, H * 0.42, -L * 0.56, 0.7);
        break;
      }
      case 1: { // titan armor plates
        for (const side of [-1, 1]) {
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.12, H * 0.45, L * 0.5), bodyMat);
          plate.position.set(side * (W / 2 + 0.12), H * 0.48, 0.05); plate.rotation.z = side * 0.12;
          this.tilt.add(plate);
          const edge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, L * 0.5), glow);
          edge.position.set(side * (W / 2 + 0.2), H * 0.7, 0.05); this.tilt.add(edge);
        }
        addFlame(-0.18, H * 0.45, -L * 0.53, 0.9); addFlame(0.18, H * 0.45, -L * 0.53, 0.9);
        break;
      }
      case 2: { // viper dorsal fins
        const finShape = new THREE.Shape(); finShape.moveTo(0, 0); finShape.lineTo(-0.5, 0.35); finShape.lineTo(-0.3, 0); finShape.closePath();
        const fg = new THREE.ExtrudeGeometry(finShape, { depth: 0.04, bevelEnabled: false }).rotateY(-Math.PI / 2);
        for (const z of [-0.1, -0.35]) { const f = new THREE.Mesh(fg, glow); f.position.set(0.02, H * 0.62, z * L); this.tilt.add(f); }
        addFlame(0, H * 0.48, -L * 0.55, 0.8);
        break;
      }
      case 3: { // ghost: inner glowing core visible through translucent hull
        const core = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, L * 0.5, 4, 8).rotateX(Math.PI / 2), glow2);
        core.position.set(0, H * 0.45, 0); this.tilt.add(core);
        addFlame(0, H * 0.45, -L * 0.55, 0.75);
        break;
      }
      case 4: { // pulse coils around wheels
        for (const w of this.wheels) {
          const coil = new THREE.Mesh(new THREE.TorusGeometry(R * 1.18, 0.035, 6, 36), glow2);
          coil.position.copy(w.position); this.tilt.add(coil); this.coils.push(coil);
        }
        addFlame(0, H * 0.45, -L * 0.55, 0.8);
        break;
      }
      case 5: { // nitro twin thrusters
        for (const side of [-1, 1]) {
          const th = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.7, 12).rotateX(Math.PI / 2), bodyMat);
          th.position.set(side * 0.22, H * 0.62, -L * 0.45); this.tilt.add(th);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 6, 16), glow2);
          ring.position.set(side * 0.22, H * 0.62, -L * 0.8 + 0.02); this.tilt.add(ring);
          addFlame(side * 0.22, H * 0.62, -L * 0.8, 1.25);
        }
        break;
      }
      case 6: { // juggernaut ram spikes
        for (const side of [-1, 0, 1]) {
          const sp = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 5).rotateX(Math.PI / 2), glow);
          sp.position.set(side * 0.25, H * 0.35 + Math.abs(side) * 0.1, L * 0.6); this.tilt.add(sp);
        }
        for (const side of [-1, 1]) {
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, H * 0.55, L * 0.62), bodyMat);
          plate.position.set(side * (W / 2 + 0.14), H * 0.5, 0); this.tilt.add(plate);
        }
        addFlame(-0.25, H * 0.5, -L * 0.53, 1); addFlame(0.25, H * 0.5, -L * 0.53, 1);
        break;
      }
      case 7: { // spectre swept fins
        for (const side of [-1, 1]) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.5), glow);
          fin.position.set(side * (W / 2 + 0.25), H * 0.55, -L * 0.3); fin.rotation.y = side * 0.6; fin.rotation.z = side * -0.25;
          this.tilt.add(fin);
        }
        addFlame(0, H * 0.45, -L * 0.56, 0.8);
        break;
      }
    }

    // shield bubble
    this.shield = new THREE.Mesh(shieldGeo, shieldMaterial(0x34d6ff));
    this.shield.scale.set(W + 0.9, H * 0.9 + 0.4, L * 0.65 + 0.3);
    this.shield.position.y = H * 0.6;
    this.shield.visible = false;
    this.tilt.add(this.shield);

    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== this.shield && !this.flames.includes(o as THREE.Mesh)) o.castShadow = true; });
  }

  setOpacity(o: number) {
    if (Math.abs(o - this.opacity) < 0.01) return;
    this.opacity = o;
    this.root.traverse((obj) => {
      const m = (obj as THREE.Mesh).material as THREE.Material | undefined;
      if (!m || obj === this.shield) return;
      m.transparent = true;
      const base = (m.userData.baseOpacity ??= m.opacity);
      m.opacity = base * o;
      m.depthWrite = o > 0.9;
    });
    this.root.visible = o > 0.01;
  }

  /** Per-frame animation. */
  animate(dt: number, speed: number, boosting: boolean, throttle: number, shield: boolean) {
    this.t += dt;
    const spin = (speed / this.wheelR) * dt;
    for (const w of this.wheels) w.rotation.x += spin;
    for (const c of this.coils) { c.rotation.z += dt * 6; c.scale.setScalar(1 + Math.sin(this.t * 10) * 0.06); }
    const f = boosting ? 2.2 + Math.random() * 0.6 : 0.4 + Math.max(0, throttle) * 0.5 + Math.random() * 0.15;
    for (const fl of this.flames) { fl.scale.z = f * (fl.scale.x); }
    this.flameMat.opacity = boosting ? 0.95 : 0.55;
    this.flameMat.color.copy(this.color).lerp(new THREE.Color(0xffffff), boosting ? 0.35 : 0);
    this.shield.visible = shield;
    if (shield) ((this.shield.material as THREE.ShaderMaterial).uniforms.time.value = this.t);
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        if (m.geometry !== flameGeo && m.geometry !== shieldGeo) m.geometry.dispose();
      }
    });
    for (const m of [...this.glowMats, ...this.solidMats, this.flameMat]) m.dispose();
    (this.shield.material as THREE.Material).dispose();
  }
}
