// Simple feeler-based AI used ONLY for practice mode and optional, clearly
// labelled bot fill. Real multiplayer players are always humans.

import type { GameSim, SimPlayer } from './sim';
import type { InputFrame } from './types';
import { groundAt, blockedAt, inHazard } from './maps';

export interface BotMem { th: number; st: number; jump: boolean; boost: boolean; power: boolean; ability: boolean; think: number; holdT: number; wx: number; wz: number; wanderT: number; seq: number; skill: number }

export function newBotMem(skill = 0.7): BotMem {
  return { th: 1, st: 0, jump: false, boost: false, power: false, ability: false, think: 0, holdT: 0, wx: 0, wz: 0, wanderT: 0, seq: 0, skill };
}

const OFFS = [-1.25, -0.75, -0.38, 0, 0.38, 0.75, 1.25];
let lastReason: 'trail' | 'other' | 'none' = 'none';

function clearance(sim: GameSim, p: SimPlayer, yaw: number, look: number): number {
  const s = p.st, map = sim.map;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  let px = s.x, pz = s.z, py = s.y;
  lastReason = 'other';
  for (let d = 3; d <= look; d += 3) {
    const nx = s.x + fx * d, nz = s.z + fz * d;
    if (nx < map.bounds.minX + 3 || nx > map.bounds.maxX - 3 || nz < map.bounds.minZ + 3 || nz > map.bounds.maxZ - 3) return d - 3;
    if (blockedAt(map, nx, nz, py, p.spec.radius + 0.4, sim.t)) return d - 3;
    const g = groundAt(map, nx, nz, py + 0.9, sim.t);
    if (g.h === -Infinity || g.h < py - (map.hasFloor ? 12 : 3)) return d - 3;
    if (inHazard(map, nx, g.h, nz, sim.t + 0.5)) return d - 3;
    if (sim.trails.hitTest(px, pz, nx, nz, py, p.spec.radius + 0.7, p.slot, 6)) { lastReason = 'trail'; return d - 3; }
    px = nx; pz = nz; py = s.grounded ? g.h : py;
  }
  lastReason = 'none';
  return look;
}

export function botInput(sim: GameSim, p: SimPlayer, m: BotMem): InputFrame {
  const s = p.st;
  m.seq++;
  m.power = false; m.ability = false;
  m.think -= 1;
  if (m.think <= 0 && p.alive) {
    m.think = 3;
    const look = 12 + Math.abs(s.speed) * 0.75;
    // choose a goal: power-up if empty-handed, else hunt/cut off a rival, else wander
    let gx = m.wx, gz = m.wz;
    m.wanderT -= 0.1;
    if (m.wanderT <= 0) {
      m.wanderT = 4 + Math.random() * 4;
      const sp = sim.map.powerSpawns[Math.floor(Math.random() * sim.map.powerSpawns.length)] ?? { x: 0, z: 0 };
      m.wx = sp.x; m.wz = sp.z;
    }
    if (!p.held && sim.powerups.length) {
      let best = 1e9;
      for (const u of sim.powerups) {
        const d = (u.x - s.x) ** 2 + (u.z - s.z) ** 2;
        if (d < best && Math.abs(u.y - s.y) < 4) { best = d; gx = u.x; gz = u.z; }
      }
    } else if (Math.random() < m.skill * 0.6) {
      let best = 1e9;
      for (const o of sim.players) {
        if (o === p || !o.alive || !o.active) continue;
        const d = (o.st.x - s.x) ** 2 + (o.st.z - s.z) ** 2;
        if (d < best) { best = d; gx = o.st.x + Math.sin(o.st.yaw) * 18; gz = o.st.z + Math.cos(o.st.yaw) * 18; }
      }
    }
    const goalYaw = Math.atan2(gx - s.x, gz - s.z);
    let bestScore = -1e9, bestOff = 0, front = 0, bestClr = 0, frontReason = 'none';
    for (const o of OFFS) {
      const c = clearance(sim, p, s.yaw + o, look);
      if (o === 0) { front = c; frontReason = lastReason; }
      let d = goalYaw - (s.yaw + o); d = Math.atan2(Math.sin(d), Math.cos(d));
      const score = c * 2 + (c >= look ? 8 : 0) + Math.cos(d) * 6 - Math.abs(o) * 2;
      if (score > bestScore) { bestScore = score; bestOff = o; bestClr = c; }
    }
    m.st = Math.max(-1, Math.min(1, -bestOff / 0.45));
    m.th = bestClr < look * 0.3 ? -0.7 : bestClr < look * 0.6 ? 0.35 : 1;
    if (m.th > 0 && s.speed > p.spec.maxSpeed * (0.68 + 0.25 * m.skill)) m.th = 0;
    m.jump = frontReason === 'trail' && front < 13 && bestClr < 10 && s.grounded && Math.random() < m.skill;
    m.boost = front >= look && s.boost > 0.45 && Math.random() < 0.5;
    if (p.held) {
      m.holdT += 0.1;
      const want = p.held === 'eraser' || p.held === 'teleport' ? front < 14 : p.held === 'shield' ? front < 10 : m.holdT > 1.5 + Math.random() * 3;
      if (want) { m.power = true; m.holdT = 0; }
    }
    if (p.abilityCd <= 0 && Math.random() < 0.08) m.ability = true;
  }
  const jump = m.jump; m.jump = false;
  return { seq: m.seq, th: m.th, st: m.st, jump, boost: m.boost, power: m.power, ability: m.ability };
}
