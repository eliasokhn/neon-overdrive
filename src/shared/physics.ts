// Arcade motorcycle physics. Deterministic, allocation-light and shared by the
// authoritative server and the client's own-bike prediction.

import type { BikeSpec } from './bikes';
import type { InputFrame, PhysMods } from './types';
import { groundAt, blockedAt, type MapDef, type GroundHit, moverOffset, STEP_UP } from './maps/geometry';

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;
export const GRAVITY = 26;
export const JUMP_V = 10.5;
const BRAKE = 42;
const COAST = 5;
const REVERSE_MAX = 10;
const BOOST_MULT = 1.32;
const BOOST_DRAIN = 0.38;
const BOOST_REGEN = 0.035;
const FLIP_RATE = 7.5;   // rad/s
const SPIN_RATE = 8.5;

export interface BikeState {
  x: number; y: number; z: number;
  yaw: number;
  speed: number;     // forward speed (m/s)
  vy: number;
  grounded: boolean;
  gvy: number;       // vertical velocity while following the ground (ramp launch)
  slope: number;     // current surface slope along heading (visual pitch)
  lean: number;      // visual roll
  slip: number;      // drift angle (visual)
  drifting: boolean;
  driftTime: number;
  flip: number;      // accumulated air pitch rotation (stunts)
  spin: number;      // accumulated air yaw spin (stunts)
  airTime: number;
  boost: number;     // 0..1
  boosting: boolean;
  surge: number;     // boost pad / overcharge timer
  jumpHeld: boolean;
  surf: number;      // id of the surface we are standing on (-1 = none)
}

export function newBikeState(x: number, y: number, z: number, yaw: number): BikeState {
  return {
    x, y, z, yaw, speed: 0, vy: 0, grounded: true, gvy: 0, slope: 0, lean: 0, slip: 0, drifting: false,
    driftTime: 0, flip: 0, spin: 0, airTime: 0, boost: 0.5, boosting: false, surge: 0, jumpHeld: false, surf: -1,
  };
}

const KEYS: (keyof BikeState)[] = ['x', 'y', 'z', 'yaw', 'speed', 'vy', 'grounded', 'gvy', 'slope', 'lean', 'slip', 'drifting', 'driftTime', 'flip', 'spin', 'airTime', 'boost', 'boosting', 'surge', 'jumpHeld', 'surf'];

export function packState(s: BikeState): number[] {
  return KEYS.map((k) => {
    const v = s[k] as number | boolean;
    return typeof v === 'boolean' ? (v ? 1 : 0) : Math.round(v * 1000) / 1000;
  });
}
export function unpackState(a: number[], into?: BikeState): BikeState {
  const s = into ?? newBikeState(0, 0, 0, 0);
  const rec = s as unknown as Record<string, number | boolean>;
  KEYS.forEach((k, i) => {
    const cur = rec[k];
    rec[k] = typeof cur === 'boolean' ? a[i] === 1 : a[i];
  });
  return s;
}
export function copyState(src: BikeState, dst: BikeState) { Object.assign(dst, src); }

export interface StepEvents {
  jumped: boolean;
  landed: boolean;
  landAir: number;
  flips: number;
  spins: number;
  clean: boolean;
  wall: boolean;
  wallSpeed: number;
  pad: 'jump' | 'boost' | null;
  driftEnd: number;
}

const ev: StepEvents = { jumped: false, landed: false, landAir: 0, flips: 0, spins: 0, clean: true, wall: false, wallSpeed: 0, pad: null, driftEnd: 0 };
const gh: GroundHit = { h: 0, surf: null, slope: 0 };
const TWO_PI = Math.PI * 2;

function angleResidue(a: number) {
  const m = ((a % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.min(m, TWO_PI - m);
}

/**
 * Advance one bike by one fixed tick. Mutates `s` and returns a shared event
 * record (copy anything you need before the next call).
 */
export function stepBike(s: BikeState, inp: InputFrame, spec: BikeSpec, mods: PhysMods, map: MapDef, t: number, dt = DT): StepEvents {
  ev.jumped = ev.landed = ev.wall = false; ev.pad = null; ev.flips = ev.spins = 0; ev.clean = true; ev.landAir = 0; ev.wallSpeed = 0; ev.driftEnd = 0;
  if (mods.frozen) { s.speed = 0; s.boosting = false; return ev; }

  const g = GRAVITY * map.gravity * mods.gravity;
  const steer = Math.max(-1, Math.min(1, inp.st)) * (mods.reverse ? -1 : 1);
  const th = Math.max(-1, Math.min(1, inp.th));
  const surging = s.surge > 0;
  if (s.surge > 0) s.surge = Math.max(0, s.surge - dt);

  // --- Boost
  s.boosting = !!inp.boost && !mods.noBoost && s.boost > 0.02 && s.speed > 4;
  if (s.boosting) s.boost = Math.max(0, s.boost - BOOST_DRAIN * dt);
  else s.boost = Math.min(1, s.boost + BOOST_REGEN * dt);

  let maxSp = spec.maxSpeed * mods.speed;
  if (s.boosting) maxSp *= BOOST_MULT;
  if (surging) maxSp *= 1.28;
  const accel = spec.accel * mods.accel * (s.boosting || surging ? 1.6 : 1);

  const jumpPressed = inp.jump && !s.jumpHeld;
  s.jumpHeld = inp.jump;

  if (s.grounded) {
    // --- Drift: brake + steer at speed keeps momentum and tightens the line
    const wantDrift = th < 0 && Math.abs(steer) > 0.3 && s.speed > spec.maxSpeed * 0.45;
    if (wantDrift) {
      s.drifting = true;
      s.driftTime += dt;
      s.speed -= 4 * dt;
    } else {
      if (s.drifting) { ev.driftEnd = s.driftTime; }
      s.drifting = false; s.driftTime = 0;
      if (th > 0) {
        if (s.speed < 0) s.speed += BRAKE * th * dt;
        else s.speed += accel * th * dt * (1 - 0.35 * Math.min(1, s.speed / maxSp));
      } else if (th < 0) {
        if (s.speed > 0) s.speed -= BRAKE * -th * dt;
        else s.speed = Math.max(-REVERSE_MAX, s.speed - accel * 0.5 * -th * dt);
      } else {
        const c = COAST * dt;
        s.speed = Math.abs(s.speed) <= c ? 0 : s.speed - Math.sign(s.speed) * c;
      }
      if (surging) s.speed += 30 * dt;
    }
    if (s.boosting) s.speed += 12 * dt;
    if (s.speed > maxSp) s.speed = Math.max(maxSp, s.speed - 18 * dt);

    // --- Steering (speed dependent, tighter when drifting)
    const sp = Math.abs(s.speed);
    const tf = Math.min(1, sp / 10) * (1 - 0.3 * Math.min(1, sp / (spec.maxSpeed * 1.3)));
    const rate = spec.turn * steer * tf * (s.drifting ? 1.5 : 1) * (s.speed < 0 ? -1 : 1);
    s.yaw -= rate * dt;
    s.slip += ((s.drifting ? -steer * 0.55 : 0) - s.slip) * Math.min(1, dt * 8);
    s.lean += ((-steer * Math.min(1, sp / 25) * (s.drifting ? 0.75 : 0.45)) - s.lean) * Math.min(1, dt * 7);

    if (jumpPressed) {
      s.grounded = false; s.surf = -1;
      s.vy = JUMP_V + Math.max(0, s.gvy) * 0.6;
      s.airTime = 0; s.flip = 0; s.spin = 0;
      ev.jumped = true;
    }
  } else {
    // --- Air control & stunts
    s.airTime += dt;
    s.vy -= g * dt;
    if (inp.jump && th !== 0) s.flip += -th * FLIP_RATE * dt;          // hold jump + W/S = flips
    if (inp.jump && steer !== 0) s.spin += -steer * SPIN_RATE * dt;    // hold jump + A/D = spins
    else s.yaw -= spec.turn * steer * 0.45 * dt;                        // air steering
    s.lean += (0 - s.lean) * Math.min(1, dt * 3);
    if (s.boosting) s.speed = Math.min(maxSp, s.speed + 6 * dt);
  }

  // --- Horizontal motion with wall collision
  let dx = Math.sin(s.yaw) * s.speed * dt;
  let dz = Math.cos(s.yaw) * s.speed * dt;
  if (s.drifting) {
    // slight outward slide while drifting
    const side = s.slip * 0.35 * s.speed * dt;
    dx += Math.cos(s.yaw) * side; dz -= Math.sin(s.yaw) * side;
  }
  // conveyor / moving platform carry
  const standing = s.grounded && s.surf >= 0 ? map.surfaces[s.surf] : undefined;
  if (standing) {
    const surf = standing;
    if (surf.conveyor) { dx += surf.conveyor[0] * dt; dz += surf.conveyor[1] * dt; }
    if (surf.move && surf.move.ax !== 'y') {
      const d = moverOffset(surf.move, t + dt) - moverOffset(surf.move, t);
      if (surf.move.ax === 'x') dx += d; else dz += d;
    }
  }

  const r = spec.radius;
  let nx = s.x + dx, nz = s.z + dz;
  if (blockedAt(map, nx, nz, s.y, r, t)) {
    const preSpeed = Math.abs(s.speed);
    if (!blockedAt(map, nx, s.z, s.y, r, t)) { nz = s.z; s.speed *= 0.9; }
    else if (!blockedAt(map, s.x, nz, s.y, r, t)) { nx = s.x; s.speed *= 0.9; }
    else { nx = s.x; nz = s.z; s.speed *= -0.25; }
    ev.wall = true; ev.wallSpeed = preSpeed;
    // steer the bike along the wall it slid against
    if (nx !== s.x || nz !== s.z) {
      const want = Math.atan2(nx - s.x, nz - s.z);
      let d = want - s.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < Math.PI / 2) s.yaw += d * 0.35;
    }
  }
  const b = map.bounds;
  nx = Math.max(b.minX + r, Math.min(b.maxX - r, nx));
  nz = Math.max(b.minZ + r, Math.min(b.maxZ - r, nz));

  // --- Vertical: follow ground, launch off ramps, land
  if (s.grounded) {
    groundAt(map, nx, nz, s.y + STEP_UP, t, gh);
    const snap = 0.45 + Math.abs(s.speed) * dt * 0.7;
    if (gh.h > -Infinity && gh.h >= s.y - snap) {
      s.gvy = (gh.h - s.y) / dt;
      s.y = gh.h;
      s.surf = gh.surf ? gh.surf.id : -1;
      const along = gh.surf ? Math.cos(s.yaw - gh.surf.yaw) : 0;
      s.slope = Math.atan(gh.slope * along);
    } else {
      // drove off an edge or a ramp lip
      s.grounded = false; s.surf = -1;
      s.vy = Math.max(0, s.gvy) * 1.05;
      s.airTime = 0; s.flip = 0; s.spin = 0;
    }
  } else {
    const ny = s.y + s.vy * dt;
    groundAt(map, nx, nz, s.y + 0.05, t, gh);
    if (s.vy <= 0 && gh.h > -Infinity && ny <= gh.h) {
      s.y = gh.h; s.grounded = true; s.surf = gh.surf ? gh.surf.id : -1;
      // landing quality
      const fr = angleResidue(s.flip), sr = angleResidue(s.spin);
      ev.landed = true; ev.landAir = s.airTime;
      ev.flips = Math.round(Math.abs(s.flip) / TWO_PI);
      ev.spins = Math.round(Math.abs(s.spin) / TWO_PI);
      ev.clean = fr < 0.95 && sr < 1.05;
      if (!ev.clean) s.speed *= 0.4;
      else if (ev.flips + ev.spins > 0) s.boost = Math.min(1, s.boost + 0.25 * (ev.flips + ev.spins));
      s.vy = 0; s.gvy = 0; s.flip = 0; s.spin = 0; s.airTime = 0;
    } else {
      s.y = ny;
      s.slope += (Math.atan2(s.vy, Math.max(8, Math.abs(s.speed))) * 0.6 - s.slope) * Math.min(1, dt * 4);
    }
  }
  s.x = nx; s.z = nz;

  // --- Pads
  if (s.grounded) {
    for (const p of map.jumpPads) {
      if (Math.abs(s.y - p.y) < 1 && (s.x - p.x) ** 2 + (s.z - p.z) ** 2 < p.r * p.r) {
        s.grounded = false; s.surf = -1; s.vy = p.power; s.airTime = 0; s.flip = 0; s.spin = 0; ev.pad = 'jump';
        break;
      }
    }
    for (const p of map.boostPads) {
      if (Math.abs(s.y - p.y) > 1) continue;
      const ddx = s.x - p.x, ddz = s.z - p.z;
      const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      const lx = ddx * c - ddz * sn, lz = ddx * sn + ddz * c;
      if (Math.abs(lx) < p.w / 2 && Math.abs(lz) < p.d / 2) {
        if (s.surge < 0.9) ev.pad = 'boost';
        s.surge = 1.2;
        s.speed = Math.max(s.speed, spec.maxSpeed * mods.speed * 1.15);
      }
    }
  }
  return ev;
}
