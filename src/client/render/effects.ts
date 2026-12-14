// GPU-friendly particle pool, debris and shockwaves for explosions & feedback.
import * as THREE from 'three';
import { glowSpriteTex } from './textures';
import { prefs } from '../prefs';

const MAX = 6000;

export class Effects {
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private maxLife = new Float32Array(MAX);
  private drag = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private baseSize = new Float32Array(MAX);
  private next = 0;
  points: THREE.Points;
  private geo = new THREE.BufferGeometry();

  private debris: THREE.InstancedMesh;
  private dState: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; life: number; s: number }[] = [];
  private rings: { m: THREE.Mesh; t: number; dur: number; max: number }[] = [];
  private ringGeo = new THREE.RingGeometry(0.85, 1, 64).rotateX(-Math.PI / 2);
  private flash: THREE.PointLight;
  private flashT = 0;
  private dummy = new THREE.Object3D();
  private beams: { m: THREE.Mesh; t: number; dur: number }[] = [];

  constructor(private scene: THREE.Scene) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowSpriteTex() }, scale: { value: window.innerHeight / 2 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix*vec4(position,1.); gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC * 2.2, t.a * vA); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);

    this.debris = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.12, 0.45), new THREE.MeshStandardMaterial({ color: 0x111122, metalness: 0.8, roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 1.2 }), 160);
    this.debris.count = 0;
    this.debris.frustumCulled = false;
    this.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.debris);

    this.flash = new THREE.PointLight(0xffffff, 0, 60, 1.6);
    scene.add(this.flash);
  }

  private budget() { return prefs.quality === 'low' ? 0.4 : prefs.quality === 'medium' ? 0.7 : 1; }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color, size: number, life: number, drag = 1.5, grav = 0) {
    const i = this.next; this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.baseSize[i] = size; this.size[i] = size; this.life[i] = life; this.maxLife[i] = life; this.alpha[i] = 1;
    this.drag[i] = drag; this.grav[i] = grav;
  }

  burst(x: number, y: number, z: number, color: THREE.Color | number, n: number, speed: number, size = 0.6, life = 0.8, grav = 0) {
    const c = color instanceof THREE.Color ? color : new THREE.Color(color);
    n = Math.round(n * this.budget());
    for (let k = 0; k < n; k++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const s = speed * (0.3 + Math.random() * 0.7);
      this.emit(x, y, z, r * Math.cos(th) * s, u * s * 0.8 + speed * 0.15, r * Math.sin(th) * s, c, size * (0.5 + Math.random()), life * (0.5 + Math.random() * 0.7), 1.2, grav);
    }
  }

  ring(x: number, y: number, z: number, color: number, max: number, dur: number) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(x, y + 0.3, z);
    this.scene.add(m);
    this.rings.push({ m, t: 0, dur, max });
  }

  /** Vertical light beam (pickups / teleports). */
  beam(x: number, y: number, z: number, color: number, h = 30, dur = 0.8) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.4, h, 16, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(x, y + h / 2, z);
    this.scene.add(m);
    this.beams.push({ m, t: 0, dur });
  }

  explosion(x: number, y: number, z: number, color: number) {
    const c = new THREE.Color(color);
    const white = new THREE.Color(0xffffff);
    const orange = new THREE.Color(0xff8a20);
    this.burst(x, y + 0.8, z, white, 60, 26, 1.6, 0.5);
    this.burst(x, y + 0.8, z, c, 260, 30, 1.0, 1.4, -6);
    this.burst(x, y + 0.8, z, orange, 120, 14, 1.4, 1.0, 3);
    // embers that fall
    const n = Math.round(80 * this.budget());
    for (let i = 0; i < n; i++) this.emit(x, y + 1, z, (Math.random() - 0.5) * 22, 8 + Math.random() * 14, (Math.random() - 0.5) * 22, c, 0.35, 2 + Math.random(), 0.4, 18);
    this.ring(x, y, z, color, 26, 0.7);
    this.ring(x, y + 0.5, z, 0xffffff, 14, 0.4);
    // debris chunks
    for (let i = 0; i < 18; i++) {
      if (this.dState.length >= 160) this.dState.shift();
      this.dState.push({
        p: new THREE.Vector3(x, y + 0.8, z),
        v: new THREE.Vector3((Math.random() - 0.5) * 26, 6 + Math.random() * 16, (Math.random() - 0.5) * 26),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12),
        life: 2.5 + Math.random(), s: 0.6 + Math.random() * 1.4,
      });
    }
    (this.debris.material as THREE.MeshStandardMaterial).emissive.set(color);
    this.flash.position.set(x, y + 3, z);
    this.flash.color.set(color);
    this.flashT = 0.5;
  }

  sparks(x: number, y: number, z: number, color: number, n = 18) {
    this.burst(x, y + 0.4, z, color, n, 10, 0.35, 0.45, 12);
  }

  update(dt: number) {
    const p = this.pos, v = this.vel;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.size[i] = 0; } continue; }
      this.life[i] -= dt;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      v[i * 3] *= k; v[i * 3 + 1] = v[i * 3 + 1] * k - this.grav[i] * dt; v[i * 3 + 2] *= k;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      const f = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alpha[i] = f;
      this.size[i] = this.baseSize[i] * (0.4 + f * 0.6);
    }
    for (const k of ['position', 'size', 'alpha', 'color']) (this.geo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;

    // debris
    let n = 0;
    for (let i = this.dState.length - 1; i >= 0; i--) {
      const d = this.dState[i];
      d.life -= dt;
      if (d.life <= 0) { this.dState.splice(i, 1); continue; }
      d.v.y -= 24 * dt; d.p.addScaledVector(d.v, dt);
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      this.dummy.position.copy(d.p); this.dummy.rotation.copy(d.r); this.dummy.scale.setScalar(d.s * Math.min(1, d.life));
      this.dummy.updateMatrix();
      this.debris.setMatrixAt(n++, this.dummy.matrix);
    }
    this.debris.count = n;
    this.debris.instanceMatrix.needsUpdate = true;

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const f = r.t / r.dur;
      if (f >= 1) { this.scene.remove(r.m); (r.m.material as THREE.Material).dispose(); this.rings.splice(i, 1); continue; }
      r.m.scale.setScalar(0.5 + f * r.max);
      (r.m.material as THREE.MeshBasicMaterial).opacity = 1 - f;
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t += dt;
      const f = b.t / b.dur;
      if (f >= 1) { this.scene.remove(b.m); b.m.geometry.dispose(); (b.m.material as THREE.Material).dispose(); this.beams.splice(i, 1); continue; }
      (b.m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - f);
      b.m.scale.set(1 + f * 0.6, 1, 1 + f * 0.6);
    }
    if (this.flashT > 0) { this.flashT -= dt; this.flash.intensity = Math.max(0, this.flashT) * 1600; } else this.flash.intensity = 0;
  }

  dispose() {
    this.scene.remove(this.points, this.debris, this.flash);
    this.geo.dispose();
    for (const r of this.rings) this.scene.remove(r.m);
    for (const b of this.beams) this.scene.remove(b.m);
  }
}
