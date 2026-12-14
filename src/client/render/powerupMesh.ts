import * as THREE from 'three';
import { POWERS, POWER_ORDER, RARITY_COLOR } from '../../shared/powerups';
import { powerIconTex } from './textures';

const coreGeo = new THREE.IcosahedronGeometry(0.9, 0);
const shellGeo = new THREE.OctahedronGeometry(1.6, 0);
const beamGeo = new THREE.CylinderGeometry(0.35, 0.9, 40, 12, 1, true).translate(0, 20, 0);
const ringGeo = new THREE.TorusGeometry(1.9, 0.07, 6, 40).rotateX(Math.PI / 2);

interface PuVis { g: THREE.Group; core: THREE.Mesh; shell: THREE.Mesh; ring: THREE.Mesh; sprite: THREE.Sprite; target: THREE.Vector3; kind: number; born: number }

export class PowerupView {
  private items = new Map<number, PuVis>();
  private mats = new Map<string, THREE.Material>();
  constructor(private scene: THREE.Scene) {}

  private mat(key: string, make: () => THREE.Material) {
    let m = this.mats.get(key);
    if (!m) { m = make(); this.mats.set(key, m); }
    return m;
  }

  /** Sync with server list [[id, kindIdx, x, y, z]]. Returns ids that vanished. */
  sync(list: number[][], t: number): number[] {
    const seen = new Set<number>();
    for (const [id, k, x, y, z] of list) {
      seen.add(id);
      let v = this.items.get(id);
      if (!v) { v = this.create(k, t); this.items.set(id, v); v.g.position.set(x, y, z); }
      v.target.set(x, y, z);
    }
    const gone: number[] = [];
    for (const [id, v] of this.items) if (!seen.has(id)) { this.scene.remove(v.g); this.items.delete(id); gone.push(id); }
    return gone;
  }

  private create(k: number, t: number): PuVis {
    const id = POWER_ORDER[k] ?? 'speed';
    const spec = POWERS[id];
    const rc = RARITY_COLOR[spec.rarity];
    const g = new THREE.Group();
    const core = new THREE.Mesh(coreGeo, this.mat(`c${id}`, () => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: spec.color, emissiveIntensity: 2.4, toneMapped: false, flatShading: true })));
    const shell = new THREE.Mesh(shellGeo, this.mat(`s${spec.rarity}`, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(rc).multiplyScalar(1.8), wireframe: true, transparent: true, opacity: 0.9, toneMapped: false })));
    const beam = new THREE.Mesh(beamGeo, this.mat(`b${spec.rarity}`, () => new THREE.MeshBasicMaterial({ color: rc, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })));
    const ring = new THREE.Mesh(ringGeo, this.mat(`r${spec.rarity}`, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(rc).multiplyScalar(2), toneMapped: false })));
    const sprite = new THREE.Sprite(this.mat(`i${id}`, () => new THREE.SpriteMaterial({ map: powerIconTex(id), transparent: true, depthWrite: false, toneMapped: false })) as THREE.SpriteMaterial);
    sprite.scale.setScalar(2.4);
    core.position.y = shell.position.y = 2.2;
    sprite.position.y = 4.6;
    ring.position.y = 0.15;
    g.add(core, shell, beam, ring, sprite);
    this.scene.add(g);
    return { g, core, shell, ring, sprite, target: new THREE.Vector3(), kind: k, born: t };
  }

  update(t: number, dt: number) {
    for (const v of this.items.values()) {
      v.g.position.lerp(v.target, Math.min(1, dt * 12));
      const age = Math.min(1, (t - v.born) * 2);
      v.g.scale.setScalar(0.2 + age * 0.8);
      v.core.rotation.y += dt * 2; v.core.rotation.x += dt * 1.3;
      v.shell.rotation.y -= dt * 1.1;
      const bob = Math.sin(t * 2.5 + v.g.position.x) * 0.35;
      v.core.position.y = v.shell.position.y = 2.2 + bob;
      v.sprite.position.y = 4.6 + bob;
      v.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.08);
    }
  }

  positions() { return [...this.items.values()].map((v) => v.g.position); }

  dispose() {
    for (const v of this.items.values()) this.scene.remove(v.g);
    this.items.clear();
    for (const m of this.mats.values()) m.dispose();
  }
}
