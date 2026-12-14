// 3D menu background / garage turntable.
import * as THREE from 'three';
import { BIKES } from '../../shared/bikes';
import type { BikeId } from '../../shared/types';
import { BikeModel } from './bikeModel';
import { gridTex, glowSpriteTex } from './textures';
import type { Engine } from './engine';

export class Showroom {
  scene = new THREE.Scene();
  private model: BikeModel | null = null;
  private turntable = new THREE.Group();
  private ring: THREE.Mesh;
  private orbiters: { mesh: THREE.Mesh; r: number; sp: number; y: number; ph: number }[] = [];
  private t = 0;
  private spinVel = 0.35;
  private dragging = false;
  private lastX = 0;
  private appear = 1;
  framing: 'menu' | 'garage' | 'lobby' = 'menu';
  private camPos = new THREE.Vector3(6, 2.6, 7);
  private camLook = new THREE.Vector3(0, 1, 0);
  current: BikeId | null = null;
  private trail: THREE.Mesh;
  private trailPts: THREE.Vector3[] = [];

  constructor(private engine: Engine) {
    const s = this.scene;
    s.background = new THREE.Color(0x05020f);
    s.fog = new THREE.FogExp2(0x0a0420, 0.025);
    s.add(new THREE.HemisphereLight(0xb0a8ff, 0x201040, 1.6));
    const key = new THREE.SpotLight(0xffffff, 300, 40, 0.5, 0.6);
    key.position.set(4, 10, 6); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
    s.add(key);
    const rim1 = new THREE.PointLight(0x00f0ff, 60, 20); rim1.position.set(-5, 2, -3); s.add(rim1);
    const rim2 = new THREE.PointLight(0xff2bd6, 60, 20); rim2.position.set(5, 2, -4); s.add(rim2);

    // env for reflections
    const env = new THREE.Scene();
    [0x00f0ff, 0xff2bd6, 0x9d4dff, 0xffb020].forEach((c, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 3), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
      const a = (i / 4) * Math.PI * 2; m.position.set(Math.sin(a) * 10, 4, Math.cos(a) * 10); m.lookAt(0, 0, 0); env.add(m);
    });
    const pm = new THREE.PMREMGenerator(engine.renderer);
    s.environment = pm.fromScene(env, 0.04).texture;
    pm.dispose();

    const floorTex = gridTex(4).clone(); floorTex.needsUpdate = true; floorTex.repeat.set(30, 30);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshStandardMaterial({ color: 0x07061a, metalness: 0.9, roughness: 0.18, emissive: 0x6a2bff, emissiveMap: floorTex, emissiveIntensity: 0.35 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    s.add(floor);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.2, 64), new THREE.MeshStandardMaterial({ color: 0x0b0a20, metalness: 0.9, roughness: 0.2 }));
    pad.position.y = 0.1; pad.receiveShadow = true; s.add(pad);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.03, 8, 96).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x00f0ff).multiplyScalar(2), toneMapped: false }));
    this.ring.position.y = 0.22; s.add(this.ring);
    this.turntable.position.y = 0.2;
    s.add(this.turntable);

    // floating neon shards
    for (let i = 0; i < 24; i++) {
      const c = [0x00f0ff, 0xff2bd6, 0x9d4dff, 0xffb020][i % 4];
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.12 + Math.random() * 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2), toneMapped: false }));
      s.add(m);
      this.orbiters.push({ mesh: m, r: 6 + Math.random() * 14, sp: (Math.random() - 0.5) * 0.4, y: 0.5 + Math.random() * 8, ph: Math.random() * 7 });
    }
    // distant pillars of light
    for (let i = 0; i < 14; i++) {
      const c = [0x00f0ff, 0xff2bd6, 0x9d4dff][i % 3];
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 40, 0.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.6), toneMapped: false }));
      const a = (i / 14) * Math.PI * 2;
      m.position.set(Math.sin(a) * 34, 20, Math.cos(a) * 34);
      s.add(m);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSpriteTex(), color: 0x6a2bff, transparent: true, opacity: 0.5, depthWrite: false }));
    glow.scale.set(30, 12, 1); glow.position.set(0, 3, -20); s.add(glow);

    // orbiting light trail ribbon
    this.trail = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2bd6), transparent: true, opacity: 0.18, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.trail.frustumCulled = false;
    s.add(this.trail);

    const canvas = engine.canvas;
    canvas.addEventListener('pointerdown', (e) => { if (this.framing !== 'menu') { this.dragging = true; this.lastX = e.clientX; } });
    window.addEventListener('pointerup', () => { this.dragging = false; });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX; this.lastX = e.clientX;
      this.turntable.rotation.y += dx * 0.01;
      this.spinVel = dx * 0.4;
    });
  }

  setBike(id: BikeId) {
    if (this.current === id) return;
    this.current = id;
    if (this.model) { this.turntable.remove(this.model.root); this.model.dispose(); }
    const spec = BIKES[id];
    this.model = new BikeModel(spec);
    this.model.root.scale.setScalar(1.25);
    this.turntable.add(this.model.root);
    (this.ring.material as THREE.MeshBasicMaterial).color.set(spec.color).multiplyScalar(0.9);
    (this.trail.material as THREE.MeshBasicMaterial).color.set(spec.color);
    this.appear = 0;
  }

  update(dt: number) {
    this.t += dt;
    if (!this.dragging) {
      this.spinVel += (0.35 - this.spinVel) * Math.min(1, dt * 1.5);
      this.turntable.rotation.y += this.spinVel * dt;
    }
    this.appear = Math.min(1, this.appear + dt * 2.2);
    if (this.model) {
      const e = 1 - Math.pow(1 - this.appear, 3);
      this.model.root.scale.setScalar(1.25 * (0.6 + e * 0.4));
      this.model.root.position.y = (1 - e) * 1.5 + Math.sin(this.t * 1.5) * 0.04;
      this.model.animate(dt, 6, Math.sin(this.t * 0.8) > 0.6, 0.5, false);
    }
    for (const o of this.orbiters) {
      const a = o.ph + this.t * o.sp;
      o.mesh.position.set(Math.sin(a) * o.r, o.y + Math.sin(this.t + o.ph) * 0.5, Math.cos(a) * o.r);
      o.mesh.rotation.x += dt; o.mesh.rotation.y += dt * 1.3;
    }
    // trail ribbon orbiting the stage
    const a = this.t * 0.9;
    const head = new THREE.Vector3(Math.sin(a) * 5.2, 0.25, Math.cos(a) * 5.2);
    this.trailPts.push(head);
    if (this.trailPts.length > 90) this.trailPts.shift();
    const pos: number[] = [];
    for (let i = 1; i < this.trailPts.length; i++) {
      const p = this.trailPts[i - 1], q = this.trailPts[i];
      const h = 0.7 * (i / this.trailPts.length);
      pos.push(p.x, p.y, p.z, q.x, q.y, q.z, q.x, q.y + h, q.z, p.x, p.y, p.z, q.x, q.y + h, q.z, p.x, p.y + h, p.z);
    }
    const g = this.trail.geometry as THREE.BufferGeometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));

    // camera framing
    const want = this.framing === 'garage' ? new THREE.Vector3(-4.2, 2.2, 6.2) : this.framing === 'lobby' ? new THREE.Vector3(-3.5, 3.4, 8.5) : new THREE.Vector3(7.5 + Math.sin(this.t * 0.1) * 1.5, 2.8, 7.5);
    const look = this.framing === 'garage' ? new THREE.Vector3(1.4, 1.0, 0) : this.framing === 'lobby' ? new THREE.Vector3(2.2, 1.2, 0) : new THREE.Vector3(-1.5, 1.2, 0);
    this.camPos.lerp(want, 1 - Math.exp(-dt * 2.5));
    this.camLook.lerp(look, 1 - Math.exp(-dt * 2.5));
    const cam = this.engine.camera;
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    if (cam.fov !== 55) { cam.fov = 55; cam.updateProjectionMatrix(); }
  }
}
