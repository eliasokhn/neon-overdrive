// Map geometry model shared by server physics and client rendering.
// Every drivable / blocking element is an oriented rectangle (in XZ) with a
// flat or linearly sloped top. This gives exact, cheap collision for bikes
// and lets us stack multiple vertical layers (bridges, highways, rooftops).

import type { MapId } from '../types';

export type SurfaceKind = 'floor' | 'block' | 'platform' | 'ramp' | 'glass' | 'wall';

export interface Mover { ax: 'x' | 'y' | 'z'; amp: number; period: number; phase: number }

export interface Surface {
  id: number;
  kind: SurfaceKind;
  x: number; z: number;     // centre
  w: number; d: number;     // size along local X / local Z
  yaw: number;
  c: number; s: number;     // cached cos/sin of yaw
  y0: number; y1: number;   // top height at local -d/2 and +d/2 (equal when flat)
  thick: number;            // slab thickness below the top (Infinity = solid to the ground)
  move?: Mover;
  conveyor?: [number, number]; // world-space push velocity
  style?: string;           // render hint
  color?: number;
}

export interface JumpPad { x: number; y: number; z: number; r: number; power: number }
export interface BoostPad { x: number; y: number; z: number; w: number; d: number; yaw: number }
export interface Hazard { x: number; z: number; w: number; d: number; y: number; h: number; period: number; on: number; phase: number }
export interface Spawn { x: number; y: number; z: number; yaw: number }
export interface Checkpoint { x: number; y: number; z: number; yaw: number; r: number }

export type Decor =
  | { t: 'tower'; x: number; z: number; w: number; d: number; h: number; color: number; seed: number }
  | { t: 'billboard'; x: number; y: number; z: number; w: number; h: number; yaw: number; text: string; color: number }
  | { t: 'turbine'; x: number; y: number; z: number; r: number; yaw: number; speed: number }
  | { t: 'planet'; x: number; y: number; z: number; r: number; color: number; ring: boolean }
  | { t: 'pipe'; x: number; y: number; z: number; len: number; r: number; yaw: number; color: number }
  | { t: 'flyers'; y: number; r: number; count: number }
  | { t: 'pillar'; x: number; z: number; y0: number; y1: number; r: number; color: number }
  | { t: 'ringgate'; x: number; y: number; z: number; r: number; yaw: number; color: number }
  | { t: 'asteroids'; count: number; r: number }
  | { t: 'smokestack'; x: number; z: number; h: number; r: number };

export interface MapTheme {
  sky: number; skyTop: number; fog: number; fogDensity: number;
  ambient: number; sun: number; floor: number; grid: number;
  neon: number[];
}

export interface MapDef {
  id: MapId;
  name: string;
  subtitle: string;
  theme: MapTheme;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  wallHeight: number;
  killY: number;
  gravity: number;
  hasFloor: boolean;
  surfaces: Surface[];
  jumpPads: JumpPad[];
  boostPads: BoostPad[];
  hazards: Hazard[];
  spawns: Spawn[];
  powerSpawns: { x: number; y: number; z: number }[];
  checkpoints: Checkpoint[];
  decor: Decor[];
}

export class MapBuilder {
  surfaces: Surface[] = [];
  jumpPads: JumpPad[] = [];
  boostPads: BoostPad[] = [];
  hazards: Hazard[] = [];
  spawns: Spawn[] = [];
  powerSpawns: { x: number; y: number; z: number }[] = [];
  checkpoints: Checkpoint[] = [];
  decor: Decor[] = [];

  private add(kind: SurfaceKind, x: number, z: number, w: number, d: number, y0: number, y1: number, o: Partial<Surface> = {}) {
    const yaw = o.yaw ?? 0;
    const s: Surface = {
      id: this.surfaces.length, kind, x, z, w, d, yaw, c: Math.cos(yaw), s: Math.sin(yaw),
      y0, y1, thick: o.thick ?? Infinity, move: o.move, conveyor: o.conveyor, style: o.style, color: o.color,
    };
    this.surfaces.push(s);
    return s;
  }
  /** Solid block from the ground up to `top` (buildings, machines). */
  block(x: number, z: number, w: number, d: number, top: number, o: Partial<Surface> = {}) {
    return this.add('block', x, z, w, d, top, top, o);
  }
  /** Tall unclimbable wall. */
  wall(x: number, z: number, w: number, d: number, top: number, o: Partial<Surface> = {}) {
    return this.add('wall', x, z, w, d, top, top, o);
  }
  /** Floating slab you can drive on top of and underneath. */
  platform(x: number, z: number, w: number, d: number, top: number, o: Partial<Surface> = {}) {
    return this.add('platform', x, z, w, d, top, top, { thick: 1.2, ...o });
  }
  glass(x: number, z: number, w: number, d: number, top: number, o: Partial<Surface> = {}) {
    return this.add('glass', x, z, w, d, top, top, { thick: 0.5, ...o });
  }
  floor(x: number, z: number, w: number, d: number, top = 0, o: Partial<Surface> = {}) {
    return this.add('floor', x, z, w, d, top, top, { thick: 2, ...o });
  }
  /** Ramp rising along its local +Z from y0 to y1. */
  ramp(x: number, z: number, w: number, d: number, y0: number, y1: number, o: Partial<Surface> = {}) {
    return this.add('ramp', x, z, w, d, y0, y1, { thick: 1, ...o });
  }
  /** Convenience: ramp that starts at point (sx,sz) and climbs `len` metres along heading yaw. */
  rampFrom(sx: number, sz: number, yaw: number, len: number, w: number, y0: number, y1: number, o: Partial<Surface> = {}) {
    const cx = sx + Math.sin(yaw) * len / 2, cz = sz + Math.cos(yaw) * len / 2;
    return this.ramp(cx, cz, w, len, y0, y1, { ...o, yaw });
  }
  /** Straight bridge/ramp linking point A to point B (any heading). */
  link(ax: number, az: number, ay: number, bx: number, bz: number, by: number, w: number, o: Partial<Surface> = {}) {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    return this.ramp((ax + bx) / 2, (az + bz) / 2, w, len, ay, by, { thick: 0.6, ...o, yaw });
  }
  jump(x: number, y: number, z: number, power = 16, r = 3.2) { this.jumpPads.push({ x, y, z, r, power }); }
  boost(x: number, y: number, z: number, yaw: number, w = 8, d = 10) { this.boostPads.push({ x, y, z, w, d, yaw }); }
  hazard(x: number, z: number, w: number, d: number, y = 0, period = 6, on = 0.5, phase = 0, h = 3) {
    this.hazards.push({ x, z, w, d, y, h, period, on, phase });
  }
  spawn(x: number, y: number, z: number, yaw: number) { this.spawns.push({ x, y, z, yaw }); }
  power(x: number, y: number, z: number) { this.powerSpawns.push({ x, y, z }); }
  cp(x: number, y: number, z: number, yaw: number, r = 12) { this.checkpoints.push({ x, y, z, yaw, r }); }
  /** Spawns arranged on a ring, facing outward so riders spread across the arena. */
  spawnRing(cx: number, cz: number, r: number, n: number, y = 0, offset = 0) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + offset;
      const x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
      this.spawn(x, y, z, a);
    }
  }
  /** Outer arena barrier walls. */
  boundaryWalls(b: { minX: number; maxX: number; minZ: number; maxZ: number }, h: number) {
    const t = 4;
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    this.wall(cx, b.minZ - t / 2, w + t * 2, t, h, { style: 'barrier' });
    this.wall(cx, b.maxZ + t / 2, w + t * 2, t, h, { style: 'barrier' });
    this.wall(b.minX - t / 2, cz, t, d, h, { style: 'barrier' });
    this.wall(b.maxX + t / 2, cz, t, d, h, { style: 'barrier' });
  }
}

// ---------------------------------------------------------------------------
// Runtime queries (pure functions shared by server + client prediction)

export function moverOffset(m: Mover | undefined, t: number): number {
  if (!m) return 0;
  return Math.sin((t / m.period) * Math.PI * 2 + m.phase) * m.amp;
}

export function surfaceCenter(s: Surface, t: number): [number, number, number] {
  const o = moverOffset(s.move, t);
  if (!s.move) return [s.x, 0, s.z];
  return [s.x + (s.move.ax === 'x' ? o : 0), s.move.ax === 'y' ? o : 0, s.z + (s.move.ax === 'z' ? o : 0)];
}

/** Local coordinates of world point inside surface s at time t. */
export function toLocal(s: Surface, x: number, z: number, t: number): [number, number] {
  const [cx, , cz] = surfaceCenter(s, t);
  const dx = x - cx, dz = z - cz;
  return [dx * s.c - dz * s.s, dx * s.s + dz * s.c];
}

export function topAtLocal(s: Surface, lz: number, t: number): number {
  const oy = s.move && s.move.ax === 'y' ? moverOffset(s.move, t) : 0;
  if (s.y0 === s.y1) return s.y0 + oy;
  const f = Math.max(0, Math.min(1, lz / s.d + 0.5));
  return s.y0 + (s.y1 - s.y0) * f + oy;
}

export const STEP_UP = 0.85;   // max height difference a bike can climb in one go
export const BIKE_TALL = 1.4;  // bike clearance height

export interface GroundHit { h: number; surf: Surface | null; slope: number }

/**
 * Highest drivable surface top under (x,z) that is not above yRef.
 * Returns h = -Infinity when nothing is below (void).
 */
export function groundAt(map: MapDef, x: number, z: number, yRef: number, t: number, out?: GroundHit): GroundHit {
  const r = out ?? { h: -Infinity, surf: null, slope: 0 };
  r.h = -Infinity; r.surf = null; r.slope = 0;
  const ss = map.surfaces;
  for (let i = 0; i < ss.length; i++) {
    const s = ss[i];
    const [lx, lz] = toLocal(s, x, z, t);
    if (lx < -s.w / 2 || lx > s.w / 2 || lz < -s.d / 2 || lz > s.d / 2) continue;
    const top = topAtLocal(s, lz, t);
    if (top <= yRef && top > r.h) {
      r.h = top; r.surf = s; r.slope = s.y0 === s.y1 ? 0 : (s.y1 - s.y0) / s.d;
    }
  }
  return r;
}

/** True if a bike of radius rad with feet at y would intersect a blocking face at (x,z). */
export function blockedAt(map: MapDef, x: number, z: number, y: number, rad: number, t: number): Surface | null {
  const ss = map.surfaces;
  for (let i = 0; i < ss.length; i++) {
    const s = ss[i];
    const [lx, lz] = toLocal(s, x, z, t);
    const hw = s.w / 2 + rad, hd = s.d / 2 + rad;
    if (lx < -hw || lx > hw || lz < -hd || lz > hd) continue;
    const clz = Math.max(-s.d / 2, Math.min(s.d / 2, lz));
    const top = topAtLocal(s, clz, t);
    if (top <= y + STEP_UP) continue;
    const bottom = s.thick === Infinity ? -1e9 : top - s.thick;
    if (bottom >= y + BIKE_TALL) continue;
    // For ramps, only the raised sides/back block: if the point is inside the
    // ramp footprint lengthwise and the ramp surface there is climbable, allow.
    if (s.kind === 'ramp') {
      const inner = Math.abs(lx) <= s.w / 2 && Math.abs(lz) <= s.d / 2;
      if (inner && topAtLocal(s, lz, t) <= y + STEP_UP) continue;
    }
    return s;
  }
  return null;
}

export function hazardActive(hz: Hazard, t: number): boolean {
  const p = ((t + hz.phase) % hz.period) / hz.period;
  return p < hz.on;
}

export function inHazard(map: MapDef, x: number, y: number, z: number, t: number): boolean {
  for (const hz of map.hazards) {
    if (Math.abs(x - hz.x) > hz.w / 2 || Math.abs(z - hz.z) > hz.d / 2) continue;
    if (y < hz.y - 0.5 || y > hz.y + hz.h) continue;
    if (hazardActive(hz, t)) return true;
  }
  return false;
}
