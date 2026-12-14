// Authoritative round simulation. Runs on the multiplayer server (and in the
// browser for offline practice). Clients never decide collisions/eliminations.

import { BIKES, type BikeSpec } from './bikes';
import { POWERS, POWER_ORDER, RARITY_WEIGHT, EMP_RADIUS, REVERSE_RADIUS, MAGNET_RADIUS, ERASER_LENGTH, ERASER_WIDTH, TELEPORT_DIST } from './powerups';
import { DT, stepBike, newBikeState, packState, type BikeState } from './physics';
import { TrailWorld, TP_SOLID, TP_STEALTH } from './trails';
import { getMap, groundAt, blockedAt, inHazard, type MapDef } from './maps';
import { Rng } from './rng';
import { EMPTY_INPUT, type BikeId, type InputFrame, type MatchSettings, type PhysMods, type PowerId } from './types';

export const ROUND_TIME = 150;     // sudden death after this
export const ROUND_HARD_CAP = 240;
export const TRIAL_LAPS = 2;
export const COUNTDOWN = 3.5;
const EMIT_DIST = 1.8;
const SELF_SKIP = 3;

export interface SimPlayerInit { id: string; name: string; bike: BikeId; team: number; bot: boolean; slot: number }

export interface SimPlayer extends SimPlayerInit {
  spec: BikeSpec;
  st: BikeState;
  active: boolean;
  alive: boolean;
  input: InputFrame;
  prev: InputFrame;
  queue: InputFrame[];
  ack: number;
  held: PowerId | null;
  fx: Record<string, number>;
  fxMax: Record<string, number>;
  abilityCd: number;
  debuffImmune: number;
  kills: number;
  points: number;
  mult: number;
  multT: number;
  cap: number;
  lastEmit: { x: number; y: number; z: number } | null;
  gap: boolean;
  deadT: number;
  cp: number;
  lap: number;
  finish: number | null;
  respawnLock: number;
  connected: boolean;
  dcT: number;
  nearT: number;
  place: number;
}

interface Decoy { slot: number; owner: number; st: BikeState; ttl: number; turnT: number; steer: number; lastEmit: { x: number; y: number; z: number } }
export interface PowerupEnt { id: number; kind: PowerId; x: number; y: number; z: number }

export type SimEvent =
  | { k: 'elim'; v: number; by: number; cause: string; x: number; y: number; z: number }
  | { k: 'pick'; s: number; p: PowerId }
  | { k: 'use'; s: number; p: PowerId; x: number; y: number; z: number; yaw: number; tx?: number; ty?: number; tz?: number }
  | { k: 'debuff'; s: number; p: PowerId; by: number }
  | { k: 'ability'; s: number; a: string; x: number; y: number; z: number }
  | { k: 'stunt'; s: number; text: string; pts: number }
  | { k: 'shield'; s: number }
  | { k: 'erase'; s: number; list: number[] }
  | { k: 'wall'; s: number; x: number; y: number; z: number; v: number }
  | { k: 'pad'; s: number; pad: string }
  | { k: 'jump'; s: number }
  | { k: 'land'; s: number; clean: boolean; air: number }
  | { k: 'chaos'; name: string; dur: number }
  | { k: 'cp'; s: number; cp: number; lap: number }
  | { k: 'finish'; s: number; time: number; place: number }
  | { k: 'respawn'; s: number }
  | { k: 'go' }
  | { k: 'sudden' }
  | { k: 'decoyPop'; s: number; x: number; y: number; z: number }
  | { k: 'bump'; a: number; b: number; x: number; y: number; z: number };

export const FX_NAMES = ['shield', 'speed', 'infinite', 'ghost', 'magnet', 'frozen', 'slowed', 'reversed', 'emp', 'phase', 'brace', 'cloak', 'wide', 'tall', 'shadow'] as const;

export const F_ALIVE = 1, F_GROUND = 2, F_BOOST = 4, F_DRIFT = 8, F_SHIELD = 16, F_GHOST = 32, F_CLOAK = 64, F_SHADOW = 128,
  F_SLOW = 256, F_REV = 512, F_FROZEN = 1024, F_EMP = 2048, F_SPEED = 4096, F_MAGNET = 8192, F_BRACE = 16384, F_WIDE = 32768,
  F_TALL = 65536, F_DECOY = 131072, F_SURGE = 262144, F_PHASE = 524288, F_INF = 1048576;

export class GameSim {
  map: MapDef;
  rng: Rng;
  t = 0;
  countdown = COUNTDOWN;
  phase: 'countdown' | 'play' | 'over' = 'countdown';
  players: SimPlayer[] = [];
  bySlot = new Map<number, SimPlayer>();
  decoys: Decoy[] = [];
  trails = new TrailWorld();
  powerups: PowerupEnt[] = [];
  events: SimEvent[] = [];
  private puId = 1;
  private puTimer = 1;
  private sentHead = new Map<number, number>();
  private sentTail = new Map<number, number>();
  private decoySlot = 64;
  chaos: { name: string; t: number } | null = null;
  private chaosTimer = 10;
  sudden = false;
  finishOrder = 0;
  initialTeams = new Set<number>();
  initialCount = 0;
  winner: { slots: number[]; team: number } | null = null;

  constructor(public settings: MatchSettings, inits: SimPlayerInit[], seed: number) {
    this.map = getMap(settings.map);
    this.rng = new Rng(seed);
    const spawns = this.map.spawns;
    // team mode: alternate teams around the ring so squads start spread
    const order = [...inits].sort((a, b) => (a.team - b.team) || (a.slot - b.slot));
    order.forEach((init, i) => {
      const idx = settings.mode === 'team'
        ? (init.team === 0 ? (i * 2) % spawns.length : (i * 2 + 1) % spawns.length)
        : Math.floor((i * spawns.length) / Math.max(1, order.length)) % spawns.length;
      let sp = spawns[idx % spawns.length];
      if (settings.mode === 'trial') sp = this.trialSpawn(i);
      const g = groundAt(this.map, sp.x, sp.z, sp.y + 3, 0);
      const st = newBikeState(sp.x, g.h > -Infinity ? g.h : sp.y, sp.z, sp.yaw);
      const spec = BIKES[init.bike] ?? BIKES.viper;
      const p: SimPlayer = {
        ...init, spec, st, active: true, alive: true,
        input: { ...EMPTY_INPUT }, prev: { ...EMPTY_INPUT }, queue: [], ack: 0,
        held: null, fx: {}, fxMax: {}, abilityCd: 3, debuffImmune: 0,
        kills: 0, points: 0, mult: 1, multT: 0,
        cap: spec.trailCap * settings.trailMult, lastEmit: null, gap: false, deadT: 0,
        cp: 0, lap: 0, finish: null, respawnLock: 0, connected: true, dcT: 0, nearT: 0, place: 0,
      };
      this.players.push(p);
      this.bySlot.set(p.slot, p);
      this.initialTeams.add(p.team);
      if (settings.mode === 'trial') this.trails.get(p.slot).harmless = true;
    });
    this.initialCount = this.players.length;
    // initial power-ups
    const n = Math.floor(this.maxPowerups() * 0.6);
    for (let i = 0; i < n; i++) this.spawnPowerup();
  }

  private trialSpawn(i: number) {
    const cps = this.map.checkpoints;
    const last = cps[cps.length - 1];
    const yaw = Math.atan2(cps[0].x - last.x, cps[0].z - last.z);
    const side = ((i % 4) - 1.5) * 4, back = Math.floor(i / 4) * 6;
    return {
      x: last.x + Math.cos(yaw) * side - Math.sin(yaw) * back,
      y: last.y,
      z: last.z - Math.sin(yaw) * side - Math.cos(yaw) * back,
      yaw,
    };
  }

  /** Add a late joiner as spectator for this round (not active). */
  addSpectator(init: SimPlayerInit) {
    if (this.bySlot.has(init.slot)) return;
    const spec = BIKES[init.bike] ?? BIKES.viper;
    const p: SimPlayer = {
      ...init, spec, st: newBikeState(0, -999, 0, 0), active: false, alive: false,
      input: { ...EMPTY_INPUT }, prev: { ...EMPTY_INPUT }, queue: [], ack: 0, held: null, fx: {}, fxMax: {}, abilityCd: 0,
      debuffImmune: 0, kills: 0, points: 0, mult: 1, multT: 0, cap: 0, lastEmit: null, gap: false, deadT: 99,
      cp: 0, lap: 0, finish: null, respawnLock: 0, connected: true, dcT: 0, nearT: 0, place: 0,
    };
    this.players.push(p);
    this.bySlot.set(p.slot, p);
  }

  pushInput(slot: number, f: InputFrame) {
    const p = this.bySlot.get(slot);
    if (!p) return;
    if (f.seq <= p.ack || (p.queue.length && f.seq <= p.queue[p.queue.length - 1].seq)) return;
    p.queue.push(f);
    if (p.queue.length > 8) p.queue.splice(0, p.queue.length - 3);
  }

  setConnected(slot: number, c: boolean) {
    const p = this.bySlot.get(slot);
    if (p) { p.connected = c; if (c) p.dcT = 0; }
  }

  maxPowerups() {
    if (this.settings.mode === 'trial') return 0;
    const rate = this.settings.powerupRate * (this.settings.mode === 'chaos' ? 2.5 : 1);
    return Math.min(22, Math.round((4 + this.players.length) * rate));
  }

  private isEnemy(a: SimPlayer, b: SimPlayer) {
    if (a === b) return false;
    if (this.settings.mode === 'team') return a.team !== b.team;
    return true;
  }

  modsFor(p: SimPlayer): PhysMods {
    const modeSpeed = this.settings.mode === 'chaos' ? 1.18 : 1;
    let speed = this.settings.speedMult * modeSpeed;
    let accel = modeSpeed;
    if (p.fx.speed > 0) { speed *= 1.38; accel *= 1.9; }
    if (p.fx.slowed > 0) speed *= 0.65;
    if (this.sudden) speed *= 1.12;
    if (this.chaos?.name === 'SPEED SURGE') { speed *= 1.25; accel *= 1.3; }
    return {
      speed, accel,
      reverse: p.fx.reversed > 0,
      gravity: this.chaos?.name === 'LOW GRAVITY' ? 0.5 : 1,
      frozen: this.phase === 'countdown' || p.respawnLock > 0,
      noBoost: p.fx.emp > 0,
    };
  }

  // -------------------------------------------------------------------------
  tick() {
    if (this.phase === 'countdown') {
      this.countdown -= DT;
      if (this.countdown <= 0) { this.phase = 'play'; this.events.push({ k: 'go' }); }
    } else {
      this.t += DT;
    }
    const playing = this.phase === 'play';

    if (playing && !this.sudden && this.t > ROUND_TIME && this.settings.mode !== 'trial') {
      this.sudden = true; this.events.push({ k: 'sudden' });
    }

    for (const p of this.players) {
      if (!p.active) continue;
      // consume input
      p.prev = p.input;
      const q = p.queue.shift();
      if (q) { p.input = q; p.ack = q.seq; }
      else p.input = { ...p.input };
      if (!p.connected) { p.input = { ...EMPTY_INPUT, seq: p.input.seq }; p.dcT += DT; }

      if (!p.alive) { p.deadT += DT; this.dissolveTrail(p); continue; }
      this.tickPlayer(p, playing);
    }

    if (playing && this.settings.mode !== 'trial') this.bikeCollisions();
    this.tickDecoys(playing);
    if (playing) { this.tickPowerups(); this.tickChaos(); }
    if (playing) this.checkRoundEnd();
  }

  private tickPlayer(p: SimPlayer, playing: boolean) {
    const s = p.st;
    const x0 = s.x, z0 = s.z;
    const mods = this.modsFor(p);
    if (p.respawnLock > 0) p.respawnLock -= DT;

    const e = stepBike(s, p.input, p.spec, mods, this.map, this.t);
    if (e.jumped) this.events.push({ k: 'jump', s: p.slot });
    if (e.pad) this.events.push({ k: 'pad', s: p.slot, pad: e.pad });
    if (e.wall && e.wallSpeed > 8) this.events.push({ k: 'wall', s: p.slot, x: s.x, y: s.y, z: s.z, v: e.wallSpeed });
    if (e.landed) {
      this.events.push({ k: 'land', s: p.slot, clean: e.clean, air: e.landAir });
      if (playing) this.scoreStunt(p, e.landAir, e.flips, e.spins, e.clean);
    }
    if (e.driftEnd > 1.2 && playing) {
      s.boost = Math.min(1, s.boost + 0.12 * e.driftEnd);
      this.stunt(p, `DRIFT ${e.driftEnd.toFixed(1)}s`, 1);
    }

    // timers
    for (const k in p.fx) {
      if (p.fx[k] > 0) {
        p.fx[k] -= DT;
        if (p.fx[k] <= 0) { delete p.fx[k]; delete p.fxMax[k]; if (k === 'frozen') p.gap = true; }
      }
    }
    if (p.abilityCd > 0) p.abilityCd -= DT;
    if (p.debuffImmune > 0) p.debuffImmune -= DT;
    if (p.multT > 0) { p.multT -= DT; if (p.multT <= 0) p.mult = 1; }
    if (p.nearT > 0) p.nearT -= DT;

    if (playing) {
      if (p.input.power && !p.prev.power && p.held && !(p.fx.emp > 0)) this.usePower(p);
      if (p.input.ability && !p.prev.ability && p.abilityCd <= 0 && !(p.fx.emp > 0)) this.useAbility(p);
    }

    // trail emission
    if (playing) this.emitTrail(p);

    // trail capacity
    const chaosMul = this.chaos?.name === 'TRAIL OVERLOAD' ? 2 : 1;
    const target = p.spec.trailCap * this.settings.trailMult * chaosMul;
    const trail = this.trails.get(p.slot);
    if (p.fx.infinite > 0 || this.sudden) p.cap = Math.max(p.cap, trail.length + 20);
    else p.cap = Math.max(target, Math.min(p.cap, trail.length) - 70 * DT);
    trail.trim(p.cap);

    if (!playing) return;

    // trail collision (authoritative)
    const intangible = p.fx.ghost > 0 || p.fx.phase > 0;
    if (!intangible && this.settings.mode !== 'trial') {
      const team = this.settings.mode === 'team';
      const hit = this.trails.hitTest(x0, z0, s.x, s.z, s.y, p.spec.radius, p.slot, SELF_SKIP,
        team ? (slot) => { const o = this.bySlot.get(slot); return !!o && o !== p && o.team === p.team; } : undefined);
      if (hit) {
        if (p.fx.shield > 0) {
          delete p.fx.shield; p.fx.phase = 0.6; p.fxMax.phase = 0.6;
          this.events.push({ k: 'shield', s: p.slot });
        } else {
          this.eliminate(p, hit.slot, hit.slot === p.slot ? 'self' : 'trail');
          return;
        }
      } else if (p.nearT <= 0 && s.speed > 20) {
        // near-miss bonus: trail within 1.6m but not touching
        const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        const near = this.trails.hitTest(s.x - fz * 1.6, s.z + fx * 1.6, s.x + fz * 1.6, s.z - fx * 1.6, s.y, 0.2, p.slot, 12);
        if (near && near.slot !== p.slot) { p.nearT = 2.5; this.stunt(p, 'NEAR MISS', 1); }
      }
    }

    // environment deaths
    if (s.y < this.map.killY) { this.envDeath(p, 'void'); return; }
    if (inHazard(this.map, s.x, s.y, s.z, this.t) && !intangible) {
      if (p.fx.shield > 0) { delete p.fx.shield; p.fx.phase = 1.2; p.fxMax.phase = 1.2; this.events.push({ k: 'shield', s: p.slot }); }
      else { this.envDeath(p, 'hazard'); return; }
    }

    // power-up pickup
    if (!p.held) {
      for (let i = 0; i < this.powerups.length; i++) {
        const u = this.powerups[i];
        const dx = u.x - s.x, dz = u.z - s.z, dy = u.y + 1 - s.y;
        if (dx * dx + dz * dz < (2.8 + p.spec.radius) ** 2 && Math.abs(dy) < 3.2) {
          p.held = u.kind;
          this.powerups.splice(i, 1);
          this.events.push({ k: 'pick', s: p.slot, p: u.kind });
          break;
        }
      }
    }

    if (this.settings.mode === 'trial') this.trialProgress(p);
  }

  private envDeath(p: SimPlayer, cause: string) {
    if (this.settings.mode === 'trial') { this.respawnTrial(p); return; }
    this.eliminate(p, -1, cause);
  }

  private emitTrail(p: SimPlayer) {
    const s = p.st;
    if (p.fx.frozen > 0) { p.gap = true; p.lastEmit = { x: s.x, y: s.y, z: s.z }; return; }
    const le = p.lastEmit;
    if (le && (s.x - le.x) ** 2 + (s.z - le.z) ** 2 + (s.y - le.y) ** 2 < EMIT_DIST * EMIT_DIST) return;
    this.emitPoint(p);
  }

  private emitPoint(p: SimPlayer) {
    const s = p.st;
    let f = p.gap || !p.lastEmit ? 0 : TP_SOLID;
    if (p.fx.shadow > 0) f |= TP_STEALTH;
    const w = p.spec.trailWidth * (p.fx.wide > 0 ? 3 : 1);
    const h = p.spec.trailHeight * (p.fx.tall > 0 ? 2.4 : 1);
    this.trails.add(p.slot, { x: s.x, y: s.y, z: s.z, w, h, f });
    p.lastEmit = { x: s.x, y: s.y, z: s.z };
    p.gap = false;
  }

  private dissolveTrail(p: SimPlayer) {
    if (p.deadT < 2) return;
    const t = this.trails.trails.get(p.slot);
    if (!t || t.pts.length === 0) return;
    t.trim(Math.max(0, t.length - 90 * DT));
    if (t.length <= 0.01) t.clear();
  }

  eliminate(p: SimPlayer, by: number, cause: string) {
    if (!p.alive) return;
    p.alive = false;
    p.deadT = 0;
    p.held = null;
    const s = p.st;
    this.events.push({ k: 'elim', v: p.slot, by, cause, x: s.x, y: s.y, z: s.z });
    const killer = by >= 0 ? this.bySlot.get(by) : undefined;
    if (killer && killer !== p && this.isEnemy(killer, p)) {
      killer.kills++;
      killer.points += Math.round(3 * killer.mult);
    }
    // survivors gain a placement point
    for (const o of this.players) if (o.alive && o.active && o !== p) o.points += 1;
  }

  private stunt(p: SimPlayer, text: string, pts: number) {
    const gained = Math.round(pts * p.mult);
    p.points += gained;
    this.events.push({ k: 'stunt', s: p.slot, text, pts: gained });
  }

  private scoreStunt(p: SimPlayer, air: number, flips: number, spins: number, clean: boolean) {
    if (!clean) { this.events.push({ k: 'stunt', s: p.slot, text: 'SKETCHY LANDING', pts: 0 }); return; }
    const parts: string[] = [];
    let pts = 0;
    if (flips > 0) { parts.push(flips > 1 ? `${flips}x FLIP` : 'FLIP'); pts += flips * 2; }
    if (spins > 0) { parts.push(spins > 1 ? `${spins * 360} SPIN` : '360 SPIN'); pts += spins * 2; }
    if (air > 1.3) { parts.push(`BIG AIR ${air.toFixed(1)}s`); pts += 1; }
    if (!parts.length) return;
    this.stunt(p, parts.join(' + '), pts);
    p.mult = Math.min(3, p.mult + 0.5 * (flips + spins + (air > 1.3 ? 1 : 0)));
    p.multT = 8;
  }

  // -------------------------------------------------------------------------
  private bikeCollisions() {
    const ps = this.players;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      if (!a.alive || !a.active) continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j];
        if (!b.alive || !b.active) continue;
        const dx = a.st.x - b.st.x, dz = a.st.z - b.st.z, dy = a.st.y - b.st.y;
        const rr = a.spec.radius + b.spec.radius;
        if (dx * dx + dz * dz > rr * rr || Math.abs(dy) > 1.2) continue;
        if (a.fx.ghost > 0 || b.fx.ghost > 0 || a.fx.phase > 0 || b.fx.phase > 0) continue;
        this.resolveRam(a, b, dx, dz);
      }
    }
  }

  private bounce(a: SimPlayer, b: SimPlayer, dx: number, dz: number) {
    const d = Math.hypot(dx, dz) || 1;
    const push = (a.spec.radius + b.spec.radius) - d + 0.3;
    a.st.x += (dx / d) * push * 0.5; a.st.z += (dz / d) * push * 0.5;
    b.st.x -= (dx / d) * push * 0.5; b.st.z -= (dz / d) * push * 0.5;
    a.st.speed *= 0.45; b.st.speed *= 0.45;
    a.fx.phase = 0.4; b.fx.phase = 0.4;
    this.events.push({ k: 'bump', a: a.slot, b: b.slot, x: (a.st.x + b.st.x) / 2, y: a.st.y, z: (a.st.z + b.st.z) / 2 });
  }

  private resolveRam(a: SimPlayer, b: SimPlayer, dx: number, dz: number) {
    if (!this.isEnemy(a, b)) { this.bounce(a, b, dx, dz); return; }
    const aWins = a.fx.brace > 0 || a.spec.mass >= b.spec.mass * 1.8;
    const bWins = b.fx.brace > 0 || b.spec.mass >= a.spec.mass * 1.8;
    if (aWins && bWins) { this.bounce(a, b, dx, dz); return; }
    const shieldA = a.fx.shield > 0, shieldB = b.fx.shield > 0;
    if (aWins) { if (shieldB) { delete b.fx.shield; this.events.push({ k: 'shield', s: b.slot }); this.bounce(a, b, dx, dz); } else { this.eliminate(b, a.slot, 'ram'); a.st.speed *= 0.6; } return; }
    if (bWins) { if (shieldA) { delete a.fx.shield; this.events.push({ k: 'shield', s: a.slot }); this.bounce(a, b, dx, dz); } else { this.eliminate(a, b.slot, 'ram'); b.st.speed *= 0.6; } return; }
    if (shieldA || shieldB) {
      if (shieldA) { delete a.fx.shield; this.events.push({ k: 'shield', s: a.slot }); }
      if (shieldB) { delete b.fx.shield; this.events.push({ k: 'shield', s: b.slot }); }
      if (shieldA && !shieldB) this.eliminate(b, a.slot, 'ram');
      else if (shieldB && !shieldA) this.eliminate(a, b.slot, 'ram');
      else this.bounce(a, b, dx, dz);
      return;
    }
    // head-on: both explode
    this.eliminate(a, b.slot, 'ram');
    this.eliminate(b, a.slot, 'ram');
  }

  // -------------------------------------------------------------------------
  private addFx(p: SimPlayer, k: string, dur: number) {
    p.fx[k] = Math.max(p.fx[k] ?? 0, dur);
    p.fxMax[k] = Math.max(p.fxMax[k] ?? 0, p.fx[k]);
  }

  private debuff(target: SimPlayer, k: string, dur: number, kind: PowerId, by: SimPlayer) {
    if (!target.alive || !target.active) return;
    if (target.fx.shield > 0) { delete target.fx.shield; this.events.push({ k: 'shield', s: target.slot }); return; }
    if (target.debuffImmune > 0) return;
    this.addFx(target, k, dur);
    target.debuffImmune = dur + 1.5;
    this.events.push({ k: 'debuff', s: target.slot, p: kind, by: by.slot });
  }

  usePower(p: SimPlayer) {
    const kind = p.held!;
    p.held = null;
    const spec = POWERS[kind];
    const dur = spec.duration * p.spec.powerDurationMult;
    const s = p.st;
    const evt: SimEvent = { k: 'use', s: p.slot, p: kind, x: s.x, y: s.y, z: s.z, yaw: s.yaw };
    const enemies = this.players.filter((o) => o.alive && o.active && this.isEnemy(p, o));
    const within = (o: SimPlayer, r: number) => (o.st.x - s.x) ** 2 + (o.st.z - s.z) ** 2 + (o.st.y - s.y) ** 2 < r * r;
    switch (kind) {
      case 'shield': case 'speed': case 'infinite': case 'ghost': case 'magnet':
        this.addFx(p, kind, dur);
        break;
      case 'freeze': for (const o of enemies) this.debuff(o, 'frozen', dur, kind, p); break;
      case 'slow': for (const o of enemies) this.debuff(o, 'slowed', dur, kind, p); break;
      case 'reverse': for (const o of enemies) if (within(o, REVERSE_RADIUS)) this.debuff(o, 'reversed', dur, kind, p); break;
      case 'emp':
        for (const o of enemies) if (within(o, EMP_RADIUS)) {
          if (o.fx.shield > 0) { delete o.fx.shield; this.events.push({ k: 'shield', s: o.slot }); continue; }
          delete o.fx.speed; o.st.boost *= 0.3;
          this.debuff(o, 'emp', dur, kind, p);
        }
        break;
      case 'eraser': {
        const list = this.trails.erase(s.x, s.z, s.yaw, ERASER_LENGTH, ERASER_WIDTH, s.y, 5);
        this.events.push({ k: 'erase', s: p.slot, list });
        break;
      }
      case 'teleport': {
        const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        for (let d = TELEPORT_DIST; d >= 8; d -= 4) {
          const tx = s.x + fx * d, tz = s.z + fz * d;
          const b = this.map.bounds;
          if (tx < b.minX + 2 || tx > b.maxX - 2 || tz < b.minZ + 2 || tz > b.maxZ - 2) continue;
          const g = groundAt(this.map, tx, tz, s.y + 4, this.t);
          if (g.h === -Infinity || Math.abs(g.h - s.y) > 6) continue;
          if (blockedAt(this.map, tx, tz, g.h, p.spec.radius, this.t)) continue;
          evt.tx = tx; evt.ty = g.h; evt.tz = tz;
          s.x = tx; s.z = tz; s.y = g.h; s.grounded = true; s.vy = 0; s.surf = g.surf ? g.surf.id : -1;
          p.gap = true; p.lastEmit = { x: tx, y: g.h, z: tz };
          this.addFx(p, 'phase', 0.3);
          break;
        }
        break;
      }
      case 'decoy': {
        const st = { ...s };
        const side = 3.5;
        st.x += Math.cos(s.yaw) * side; st.z -= Math.sin(s.yaw) * side;
        const slot = this.decoySlot++;
        this.decoys.push({ slot, owner: p.slot, st, ttl: dur, turnT: 0.6, steer: 0, lastEmit: { x: st.x, y: st.y, z: st.z } });
        const t = this.trails.get(slot); t.harmless = true;
        break;
      }
    }
    this.events.push(evt);
  }

  useAbility(p: SimPlayer) {
    const a = p.spec.ability;
    p.abilityCd = a.cooldown;
    const s = p.st;
    switch (p.spec.id) {
      case 'phantom': {
        const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        this.addFx(p, 'phase', a.duration);
        for (let i = 0; i < 12; i++) {
          const nx = s.x + fx, nz = s.z + fz;
          if (blockedAt(this.map, nx, nz, s.y, p.spec.radius, this.t)) break;
          s.x = nx; s.z = nz;
        }
        s.speed = Math.max(s.speed, p.spec.maxSpeed);
        break;
      }
      case 'titan': this.addFx(p, 'brace', a.duration); break;
      case 'viper': {
        this.emitPoint(p);
        const dir = p.input.st < -0.2 ? -1 : 1;
        s.yaw -= dir * Math.PI / 2;
        break;
      }
      case 'ghost': this.addFx(p, 'cloak', a.duration); break;
      case 'pulse': this.addFx(p, 'wide', a.duration); break;
      case 'nitro': s.boost = 1; s.surge = a.duration; break;
      case 'juggernaut': this.addFx(p, 'tall', a.duration); break;
      case 'spectre': this.addFx(p, 'shadow', a.duration); break;
    }
    this.events.push({ k: 'ability', s: p.slot, a: p.spec.id, x: s.x, y: s.y, z: s.z });
  }

  // -------------------------------------------------------------------------
  private tickDecoys(playing: boolean) {
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.ttl -= DT;
      const owner = this.bySlot.get(d.owner);
      const spec = owner?.spec ?? BIKES.viper;
      d.turnT -= DT;
      if (d.turnT <= 0) { d.turnT = 0.5 + this.rng.next() * 1.2; d.steer = (this.rng.next() - 0.5) * 1.4; }
      // avoid walls / drops with a look-ahead
      const fx = Math.sin(d.st.yaw), fz = Math.cos(d.st.yaw);
      const ax = d.st.x + fx * 10, az = d.st.z + fz * 10;
      const g = groundAt(this.map, ax, az, d.st.y + 1, this.t);
      if (blockedAt(this.map, ax, az, d.st.y, 1, this.t) || g.h < d.st.y - 3) d.steer = 1;
      const mods = { speed: 1, accel: 1, reverse: false, gravity: 1, frozen: false, noBoost: true };
      stepBike(d.st, { seq: 0, th: 1, st: d.steer, jump: false, boost: false, power: false, ability: false }, spec, mods, this.map, this.t);
      if (playing) {
        const le = d.lastEmit;
        if ((d.st.x - le.x) ** 2 + (d.st.z - le.z) ** 2 > EMIT_DIST * EMIT_DIST) {
          this.trails.add(d.slot, { x: d.st.x, y: d.st.y, z: d.st.z, w: spec.trailWidth, h: spec.trailHeight, f: TP_SOLID });
          d.lastEmit = { x: d.st.x, y: d.st.y, z: d.st.z };
        }
      }
      // decoys pop when touched by a rival bike
      let popped = d.ttl <= 0 || d.st.y < this.map.killY;
      if (!popped) {
        for (const p of this.players) {
          if (!p.alive || !p.active || p.slot === d.owner) continue;
          if ((p.st.x - d.st.x) ** 2 + (p.st.z - d.st.z) ** 2 < 4 && Math.abs(p.st.y - d.st.y) < 1.5) { popped = true; break; }
        }
      }
      if (popped) {
        this.events.push({ k: 'decoyPop', s: d.slot, x: d.st.x, y: d.st.y, z: d.st.z });
        this.trails.remove(d.slot);
        this.decoys.splice(i, 1);
      }
    }
  }

  // -------------------------------------------------------------------------
  private pickPowerKind(): PowerId {
    let total = 0;
    for (const id of POWER_ORDER) total += RARITY_WEIGHT[POWERS[id].rarity];
    let r = this.rng.next() * total;
    for (const id of POWER_ORDER) { r -= RARITY_WEIGHT[POWERS[id].rarity]; if (r <= 0) return id; }
    return 'speed';
  }

  spawnPowerup() {
    const spots = this.map.powerSpawns;
    if (!spots.length) return;
    let best: { x: number; y: number; z: number } | null = null, bestScore = -Infinity;
    for (let i = 0; i < 6; i++) {
      const c = spots[this.rng.int(spots.length)];
      let minD = 1e9;
      for (const u of this.powerups) minD = Math.min(minD, (u.x - c.x) ** 2 + (u.z - c.z) ** 2);
      for (const p of this.players) if (p.alive) minD = Math.min(minD, ((p.st.x - c.x) ** 2 + (p.st.z - c.z) ** 2) * 1.5);
      if (minD < 16) continue;
      const score = Math.sqrt(minD) + this.rng.next() * 30;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best) return;
    const g = groundAt(this.map, best.x, best.z, best.y + 3, this.t);
    const y = g.h > -Infinity ? g.h : best.y;
    this.powerups.push({ id: this.puId++, kind: this.pickPowerKind(), x: best.x, y, z: best.z });
  }

  private tickPowerups() {
    const max = this.maxPowerups();
    if (max > 0) {
      this.puTimer -= DT;
      if (this.puTimer <= 0) {
        const rate = this.settings.powerupRate * (this.settings.mode === 'chaos' ? 2.5 : 1);
        this.puTimer = 3.2 / Math.max(0.3, rate);
        if (this.powerups.length < max) this.spawnPowerup();
      }
    }
    // magnets
    for (const p of this.players) {
      if (!p.alive || !(p.fx.magnet > 0) || p.held) continue;
      for (const u of this.powerups) {
        const dx = p.st.x - u.x, dz = p.st.z - u.z, dy = p.st.y - u.y;
        const d = Math.hypot(dx, dz, dy);
        if (d > MAGNET_RADIUS || d < 0.1) continue;
        const step = Math.min(d, 32 * DT);
        u.x += (dx / d) * step; u.z += (dz / d) * step; u.y += (dy / d) * step;
      }
    }
  }

  private tickChaos() {
    if (this.settings.mode !== 'chaos') return;
    if (this.chaos) { this.chaos.t -= DT; if (this.chaos.t <= 0) this.chaos = null; }
    this.chaosTimer -= DT;
    if (this.chaosTimer > 0) return;
    this.chaosTimer = 16;
    const name = this.rng.pick(['SPEED SURGE', 'LOW GRAVITY', 'POWER-UP RAIN', 'TRAIL OVERLOAD', 'BOOST FRENZY']);
    const dur = name === 'POWER-UP RAIN' || name === 'BOOST FRENZY' ? 0 : 9;
    if (name === 'POWER-UP RAIN') for (let i = 0; i < 10; i++) this.spawnPowerup();
    if (name === 'BOOST FRENZY') for (const p of this.players) p.st.boost = 1;
    if (dur > 0) this.chaos = { name, t: dur };
    this.events.push({ k: 'chaos', name, dur });
  }

  // -------------------------------------------------------------------------
  private trialProgress(p: SimPlayer) {
    if (p.finish !== null) return;
    const cps = this.map.checkpoints;
    const c = cps[p.cp];
    const s = p.st;
    if ((s.x - c.x) ** 2 + (s.z - c.z) ** 2 < c.r * c.r && Math.abs(s.y - c.y) < c.r) {
      p.cp++;
      if (p.cp >= cps.length) {
        p.cp = 0; p.lap++;
        if (p.lap >= TRIAL_LAPS) {
          p.finish = this.t;
          p.place = ++this.finishOrder;
          p.points += [10, 7, 5, 4, 3, 2, 1][p.place - 1] ?? 1;
          this.events.push({ k: 'finish', s: p.slot, time: this.t, place: p.place });
          return;
        }
      }
      this.events.push({ k: 'cp', s: p.slot, cp: p.cp, lap: p.lap });
    }
  }

  private respawnTrial(p: SimPlayer) {
    const cps = this.map.checkpoints;
    const prev = cps[(p.cp - 1 + cps.length) % cps.length];
    const next = cps[p.cp];
    const g = groundAt(this.map, prev.x, prev.z, prev.y + 3, this.t);
    p.st.x = prev.x; p.st.z = prev.z; p.st.y = g.h > -Infinity ? g.h : prev.y;
    p.st.yaw = Math.atan2(next.x - prev.x, next.z - prev.z);
    p.st.speed = 0; p.st.vy = 0; p.st.grounded = true; p.st.flip = 0; p.st.spin = 0;
    p.respawnLock = 1.2;
    this.addFx(p, 'phase', 2.5);
    p.gap = true; p.lastEmit = null;
    this.events.push({ k: 'respawn', s: p.slot });
  }

  // -------------------------------------------------------------------------
  private checkRoundEnd() {
    const act = this.players.filter((p) => p.active);
    for (const p of act) if (p.alive && !p.connected && p.dcT > 10) this.eliminate(p, -1, 'disconnect');
    const alive = act.filter((p) => p.alive);
    let over = false;
    if (this.settings.mode === 'trial') {
      over = act.every((p) => p.finish !== null || !p.connected) || this.t > ROUND_HARD_CAP;
      if (over) {
        const fin = act.filter((p) => p.finish !== null).sort((a, b) => a.finish! - b.finish!);
        this.winner = { slots: fin.length ? [fin[0].slot] : [], team: -1 };
      }
    } else if (this.settings.mode === 'team' && this.initialTeams.size > 1) {
      const teams = new Set(alive.map((p) => p.team));
      if (teams.size <= 1) {
        over = true;
        const team = alive.length ? alive[0].team : -1;
        this.winner = { slots: alive.map((p) => p.slot), team };
      }
    } else {
      const lim = this.initialCount >= 2 ? 1 : 0;
      if (alive.length <= lim) { over = true; this.winner = { slots: alive.map((p) => p.slot), team: -1 }; }
    }
    if (!over && this.t > ROUND_HARD_CAP) { over = true; this.winner = { slots: alive.map((p) => p.slot), team: -1 }; }
    if (over) {
      this.phase = 'over';
      for (const s of this.winner!.slots) { const p = this.bySlot.get(s); if (p && this.settings.mode !== 'trial') p.points += 5; }
    }
  }

  // -------------------------------------------------------------------------
  // Network views

  flagsFor(p: SimPlayer): number {
    let f = 0;
    const s = p.st;
    if (p.alive) f |= F_ALIVE;
    if (s.grounded) f |= F_GROUND;
    if (s.boosting) f |= F_BOOST;
    if (s.drifting) f |= F_DRIFT;
    if (s.surge > 0) f |= F_SURGE;
    const fx = p.fx;
    if (fx.shield > 0) f |= F_SHIELD;
    if (fx.ghost > 0) f |= F_GHOST;
    if (fx.cloak > 0) f |= F_CLOAK;
    if (fx.shadow > 0) f |= F_SHADOW;
    if (fx.slowed > 0) f |= F_SLOW;
    if (fx.reversed > 0) f |= F_REV;
    if (fx.frozen > 0) f |= F_FROZEN;
    if (fx.emp > 0) f |= F_EMP;
    if (fx.speed > 0) f |= F_SPEED;
    if (fx.magnet > 0) f |= F_MAGNET;
    if (fx.brace > 0) f |= F_BRACE;
    if (fx.wide > 0) f |= F_WIDE;
    if (fx.tall > 0) f |= F_TALL;
    if (fx.phase > 0) f |= F_PHASE;
    if (fx.infinite > 0) f |= F_INF;
    return f;
  }

  /** Per-bike packed array: [slot, look, x,y,z,yaw,speed,vy,slope,lean,slip,flip,spin,flags] */
  bikesView(viewer: number): number[][] {
    const out: number[][] = [];
    const r = (v: number) => Math.round(v * 100) / 100;
    for (const p of this.players) {
      if (!p.active) continue;
      const s = p.st;
      out.push([p.slot, p.slot, r(s.x), r(s.y), r(s.z), r(s.yaw), r(s.speed), r(s.vy), r(s.slope), r(s.lean), r(s.slip), r(s.flip), r(s.spin), this.flagsFor(p)]);
    }
    for (const d of this.decoys) {
      const owner = this.bySlot.get(d.owner);
      if (!owner) continue;
      const s = d.st;
      let f = F_ALIVE | (s.grounded ? F_GROUND : 0);
      if (d.owner === viewer) f |= F_DECOY;
      out.push([d.slot, d.owner, r(s.x), r(s.y), r(s.z), r(s.yaw), r(s.speed), r(s.vy), r(s.slope), r(s.lean), r(s.slip), 0, 0, f]);
    }
    return out;
  }

  meView(slot: number) {
    const p = this.bySlot.get(slot);
    if (!p) return null;
    const fx: [string, number, number][] = [];
    for (const k in p.fx) if (p.fx[k] > 0) fx.push([k, Math.round(p.fx[k] * 10) / 10, Math.round((p.fxMax[k] ?? p.fx[k]) * 10) / 10]);
    const m = this.modsFor(p);
    const trail = this.trails.trails.get(slot);
    return {
      alive: p.alive, active: p.active, held: p.held, fx,
      cd: Math.max(0, Math.round(p.abilityCd * 10) / 10), cdMax: p.spec.ability.cooldown,
      trailLen: Math.round(trail?.length ?? 0), cap: Math.round(p.fx.infinite > 0 || this.sudden ? -1 : p.cap),
      points: p.points, kills: p.kills, mult: p.mult, ack: p.ack,
      st: packState(p.st),
      mods: [m.speed, m.accel, m.reverse ? 1 : 0, m.gravity, m.frozen ? 1 : 0, m.noBoost ? 1 : 0],
      cp: p.cp, lap: p.lap, finish: p.finish,
    };
  }

  powerupsView(): number[][] {
    const r = (v: number) => Math.round(v * 100) / 100;
    return this.powerups.map((u) => [u.id, POWER_ORDER.indexOf(u.kind), r(u.x), r(u.y), r(u.z)]);
  }

  /** Incremental trail updates since the last call: [slot, tail, from, ...flat] */
  trailDeltas(): (number | number[])[][] {
    const out: (number | number[])[][] = [];
    for (const [slot, t] of this.trails.trails) {
      const sent = this.sentHead.get(slot) ?? t.tail;
      const sentTail = this.sentTail.get(slot) ?? -1;
      if (t.head === sent && t.tail === sentTail) continue;
      out.push([slot, t.tail, Math.max(sent, t.tail), t.flat(sent)]);
      this.sentHead.set(slot, t.head);
      this.sentTail.set(slot, t.tail);
    }
    // removed trails (decoys) -> send empty marker with tail = -1
    for (const slot of [...this.sentHead.keys()]) {
      if (!this.trails.trails.has(slot)) { out.push([slot, -1, 0, []]); this.sentHead.delete(slot); this.sentTail.delete(slot); }
    }
    return out;
  }

  trailFull(): (number | number[])[][] {
    const out: (number | number[])[][] = [];
    for (const [slot, t] of this.trails.trails) out.push([slot, t.tail, t.tail, t.flat(t.tail)]);
    return out;
  }

  drainEvents(): SimEvent[] { const e = this.events; this.events = []; return e; }
}
