import * as THREE from 'three';
import { prefs } from '../prefs';

export interface CamTarget { x: number; y: number; z: number; yaw: number; speed: number; maxSpeed: number; boosting: boolean; grounded: boolean }

/** Smoothed chase camera with speed FOV, shake and mouse orbit. */
export class ChaseCamera {
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private yaw = 0;
  private orbit = 0;
  private orbitHold = 0;
  private dist = 7.5;
  trauma = 0;
  private t = 0;
  private init = false;
  private fov = 72;

  constructor(public cam: THREE.PerspectiveCamera) {}

  snap() { this.init = false; }
  shake(a: number) { if (prefs.shake) this.trauma = Math.min(1, this.trauma + a); }

  update(dt: number, tg: CamTarget, mouseDX: number, wheel: number, freeOrbit = false) {
    this.t += dt;
    if (mouseDX) { this.orbit -= mouseDX * 0.006; this.orbitHold = 1.2; }
    this.orbitHold -= dt;
    if (this.orbitHold <= 0 && !freeOrbit) this.orbit *= Math.exp(-dt * 2.5);
    if (freeOrbit) this.orbit += dt * 0.25;
    this.dist = Math.max(4.5, Math.min(16, this.dist + wheel * 0.8));

    // follow heading smoothly (not while airborne: keeps flips readable)
    let d = tg.yaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    if (!this.init) { this.yaw = tg.yaw; }
    this.yaw += d * Math.min(1, dt * (tg.grounded ? 5 : 1.6));

    const sp = Math.min(1.4, Math.abs(tg.speed) / Math.max(1, tg.maxSpeed));
    const dist = this.dist + sp * 2.2 + (tg.boosting ? 1.2 : 0);
    const h = 2.6 + sp * 0.6;
    const a = this.yaw + this.orbit;
    const want = new THREE.Vector3(tg.x - Math.sin(a) * dist, tg.y + h, tg.z - Math.cos(a) * dist);
    const lookWant = new THREE.Vector3(tg.x + Math.sin(this.yaw) * 6, tg.y + 1.2, tg.z + Math.cos(this.yaw) * 6);
    if (!this.init) { this.pos.copy(want); this.look.copy(lookWant); this.init = true; }
    this.pos.lerp(want, 1 - Math.exp(-dt * 9));
    this.pos.y += (want.y - this.pos.y) * (1 - Math.exp(-dt * 6));
    this.look.lerp(lookWant, 1 - Math.exp(-dt * 14));

    // speed shake + trauma shake
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const speedShake = prefs.shake ? Math.max(0, sp - 0.75) * 0.05 + (tg.boosting ? 0.04 : 0) : 0;
    const s = this.trauma * this.trauma * 0.9 + speedShake;
    const ox = (Math.sin(this.t * 47.3) + Math.sin(this.t * 23.1)) * 0.5 * s;
    const oy = (Math.sin(this.t * 41.7) + Math.sin(this.t * 19.9)) * 0.5 * s;

    this.cam.position.set(this.pos.x + ox, this.pos.y + oy, this.pos.z);
    this.cam.lookAt(this.look);
    const fovWant = prefs.fov + sp * 14 + (tg.boosting ? 8 : 0);
    this.fov += (fovWant - this.fov) * Math.min(1, dt * 4);
    if (Math.abs(this.cam.fov - this.fov) > 0.01) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
    return sp;
  }
}
