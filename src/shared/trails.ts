// Light-trail storage + exact 3D collision.
//
// A trail is a polyline of points. The segment ending at point i is a solid
// vertical wall (width w, height h above the base) between point i-1 and i.
// Points are addressed by a monotonically increasing global index (gi) so the
// network can send small deltas and so erasures can target exact segments.

export const TP_SOLID = 1;
export const TP_STEALTH = 2;

export interface TrailPoint { x: number; y: number; z: number; w: number; h: number; f: number }

export class Trail {
  pts: TrailPoint[] = [];
  base = 0;            // global index of pts[0]
  segLen: number[] = []; // length of segment ending at pts[i]
  length = 0;          // total length of live segments
  harmless = false;    // decoy trails
  constructor(public slot: number) {}

  get tail() { return this.base; }
  get head() { return this.base + this.pts.length; } // one past last gi
  at(gi: number): TrailPoint | undefined { return this.pts[gi - this.base]; }
  last(): TrailPoint | undefined { return this.pts[this.pts.length - 1]; }

  push(p: TrailPoint) {
    const prev = this.last();
    const l = prev ? Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) : 0;
    this.pts.push(p);
    this.segLen.push(l);
    this.length += l;
  }

  /** Remove points from the tail until length <= maxLen. */
  trim(maxLen: number) {
    let n = 0;
    while (this.length > maxLen && this.pts.length - n > 1) {
      n++;
      this.length -= this.segLen[n];
    }
    if (n > 0) {
      this.pts.splice(0, n);
      this.segLen.splice(0, n);
      this.segLen[0] = 0;
      this.base += n;
    }
    if (this.length < 0) this.length = 0;
  }

  clear() { this.base = this.head; this.pts = []; this.segLen = []; this.length = 0; }

  /** Apply a network delta: tail index + new points starting at `from`. */
  applyDelta(tail: number, from: number, flat: number[]) {
    if (from > this.head) {
      // gap (missed data) - start fresh at `from`
      this.pts = []; this.segLen = []; this.length = 0; this.base = from;
    }
    // drop any overlap
    const keep = from - this.base;
    if (keep < this.pts.length) { this.pts.length = Math.max(0, keep); this.segLen.length = this.pts.length; this.recalc(); }
    for (let i = 0; i < flat.length; i += 6) {
      this.push({ x: flat[i], y: flat[i + 1], z: flat[i + 2], w: flat[i + 3], h: flat[i + 4], f: flat[i + 5] });
    }
    if (tail > this.base) {
      const n = Math.min(this.pts.length, tail - this.base);
      this.pts.splice(0, n); this.segLen.splice(0, n);
      if (this.segLen.length) this.segLen[0] = 0;
      this.base += n;
      this.recalc();
    }
  }
  private recalc() { this.length = 0; for (let i = 1; i < this.segLen.length; i++) this.length += this.segLen[i]; if (this.segLen.length) this.segLen[0] = 0; }

  flat(fromGi: number): number[] {
    const out: number[] = [];
    for (let gi = Math.max(fromGi, this.base); gi < this.head; gi++) {
      const p = this.pts[gi - this.base];
      out.push(r2(p.x), r2(p.y), r2(p.z), r2(p.w), r2(p.h), p.f);
    }
    return out;
  }
}

const r2 = (v: number) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------------------
// Segment geometry helpers

/** Closest distance between 2D segments P0P1 and Q0Q1. Returns [dist, s(on P), t(on Q)]. */
export function segSegDist(
  p0x: number, p0z: number, p1x: number, p1z: number,
  q0x: number, q0z: number, q1x: number, q1z: number,
  out: [number, number, number],
) {
  const ux = p1x - p0x, uz = p1z - p0z, vx = q1x - q0x, vz = q1z - q0z;
  const wx = p0x - q0x, wz = p0z - q0z;
  const a = ux * ux + uz * uz, b = ux * vx + uz * vz, c = vx * vx + vz * vz;
  const d = ux * wx + uz * wz, e = vx * wx + vz * wz;
  const D = a * c - b * b;
  let sN: number, sD = D, tN: number, tD = D;
  if (D < 1e-9) { sN = 0; sD = 1; tN = e; tD = c; }
  else {
    sN = b * e - c * d; tN = a * e - b * d;
    if (sN < 0) { sN = 0; tN = e; tD = c; }
    else if (sN > sD) { sN = sD; tN = e + b; tD = c; }
  }
  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0; else if (-d > a) sN = sD; else { sN = -d; sD = a; }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0; else if (-d + b > a) sN = sD; else { sN = -d + b; sD = a; }
  }
  const sc = Math.abs(sN) < 1e-9 || sD === 0 ? 0 : sN / sD;
  const tc = Math.abs(tN) < 1e-9 || tD === 0 ? 0 : tN / tD;
  const dx = wx + sc * ux - tc * vx, dz = wz + sc * uz - tc * vz;
  out[0] = Math.sqrt(dx * dx + dz * dz); out[1] = sc; out[2] = tc;
  return out;
}

// ---------------------------------------------------------------------------
// TrailWorld: all trails + uniform spatial hash for fast collision queries.

const CELL = 10;
const SLOT_MUL = 1 << 22;

export interface TrailHit { slot: number; gi: number; x: number; y: number; z: number }

export class TrailWorld {
  trails = new Map<number, Trail>();
  grid = new Map<number, number[]>();
  private tmp: [number, number, number] = [0, 0, 0];

  get(slot: number): Trail {
    let t = this.trails.get(slot);
    if (!t) { t = new Trail(slot); this.trails.set(slot, t); }
    return t;
  }
  remove(slot: number) { this.trails.delete(slot); }
  reset() { this.trails.clear(); this.grid.clear(); }

  private key(cx: number, cz: number) { return (cx + 512) * 1024 + (cz + 512); }

  /** Append a point to a trail and index the new segment. */
  add(slot: number, p: TrailPoint) {
    const t = this.get(slot);
    const prev = t.last();
    t.push(p);
    if (!prev || t.harmless || !(p.f & TP_SOLID)) return;
    const gi = t.head - 1;
    const pad = 0;
    const minX = Math.floor((Math.min(prev.x, p.x) - pad) / CELL), maxX = Math.floor((Math.max(prev.x, p.x) + pad) / CELL);
    const minZ = Math.floor((Math.min(prev.z, p.z) - pad) / CELL), maxZ = Math.floor((Math.max(prev.z, p.z) + pad) / CELL);
    const entry = slot * SLOT_MUL + gi;
    for (let cx = minX; cx <= maxX; cx++) for (let cz = minZ; cz <= maxZ; cz++) {
      const k = this.key(cx, cz);
      let arr = this.grid.get(k);
      if (!arr) { arr = []; this.grid.set(k, arr); }
      arr.push(entry);
      if (arr.length > 96) this.compact(arr);
    }
  }

  private compact(arr: number[]) {
    let j = 0;
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i];
      const slot = Math.floor(e / SLOT_MUL), gi = e - slot * SLOT_MUL;
      const t = this.trails.get(slot);
      if (t && gi > t.tail && gi < t.head) arr[j++] = e;
    }
    arr.length = j;
  }

  /**
   * Test a moving bike (segment from (x0,z0) to (x1,z1), feet at y, radius r)
   * against all solid trail segments. `selfSlot`'s most recent `skipRecent`
   * segments are ignored (they're under the bike's own exhaust).
   */
  hitTest(x0: number, z0: number, x1: number, z1: number, y: number, r: number, selfSlot: number, skipRecent: number, ignore?: (slot: number) => boolean): TrailHit | null {
    const reach = r + 1.2;
    const minX = Math.floor((Math.min(x0, x1) - reach) / CELL), maxX = Math.floor((Math.max(x0, x1) + reach) / CELL);
    const minZ = Math.floor((Math.min(z0, z1) - reach) / CELL), maxZ = Math.floor((Math.max(z0, z1) + reach) / CELL);
    const o = this.tmp;
    for (let cx = minX; cx <= maxX; cx++) for (let cz = minZ; cz <= maxZ; cz++) {
      const arr = this.grid.get(this.key(cx, cz));
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const e = arr[i];
        const slot = Math.floor(e / SLOT_MUL), gi = e - slot * SLOT_MUL;
        if (ignore && ignore(slot)) continue;
        const t = this.trails.get(slot);
        if (!t || gi <= t.tail || gi >= t.head) continue;
        if (slot === selfSlot && gi >= t.head - skipRecent) continue;
        const b = t.pts[gi - t.base], a = t.pts[gi - 1 - t.base];
        if (!(b.f & TP_SOLID)) continue;
        segSegDist(x0, z0, x1, z1, a.x, a.z, b.x, b.z, o);
        if (o[0] > r + b.w / 2) continue;
        const baseY = a.y + (b.y - a.y) * o[2];
        if (y + 1.0 < baseY - 0.2 || y > baseY + b.h) continue; // vertical miss (jumped over / drove under)
        return { slot, gi, x: a.x + (b.x - a.x) * o[2], y: baseY, z: a.z + (b.z - a.z) * o[2] };
      }
    }
    return null;
  }

  /** Mark segments inside a rotated box as non-solid. Returns [slot, gi] pairs. */
  erase(cx: number, cz: number, yaw: number, len: number, wid: number, y: number, yRange: number): number[] {
    const out: number[] = [];
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const t of this.trails.values()) {
      for (let i = 1; i < t.pts.length; i++) {
        const p = t.pts[i], q = t.pts[i - 1];
        if (!(p.f & TP_SOLID)) continue;
        const mx = (p.x + q.x) / 2 - cx, mz = (p.z + q.z) / 2 - cz;
        // local frame: forward = (sin yaw, cos yaw)
        const fwd = mx * s + mz * c, side = mx * c - mz * s;
        if (fwd < -2 || fwd > len || Math.abs(side) > wid / 2) continue;
        if (Math.abs(p.y - y) > yRange) continue;
        p.f &= ~TP_SOLID;
        out.push(t.slot, t.base + i);
      }
    }
    return out;
  }

  applyErase(list: number[]) {
    for (let i = 0; i < list.length; i += 2) {
      const t = this.trails.get(list[i]);
      const p = t?.at(list[i + 1]);
      if (p) p.f &= ~TP_SOLID;
    }
  }

  /** Nearest-trail distance probe used by AI and near-miss bonuses. */
  probe(x0: number, z0: number, x1: number, z1: number, y: number, r: number, selfSlot: number): boolean {
    return this.hitTest(x0, z0, x1, z1, y, r, selfSlot, 4) !== null;
  }
}
