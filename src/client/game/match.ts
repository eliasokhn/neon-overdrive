// Client-side match controller: renders the authoritative server state with
// interpolation, predicts the local bike (with reconciliation), plays effects.
import * as THREE from 'three';
import { BIKES, TEAM_COLORS, type BikeSpec } from '../../shared/bikes';
import { getMap } from '../../shared/maps';
import { DT, TICK_RATE, stepBike, unpackState, type BikeState } from '../../shared/physics';
import { TrailWorld } from '../../shared/trails';
import { POWERS } from '../../shared/powerups';
import { F_ALIVE, F_GROUND, F_BOOST, F_DRIFT, F_SHIELD, F_GHOST, F_CLOAK, F_DECOY, F_SURGE, F_PHASE, F_EMP, F_REV, F_SLOW, F_FROZEN, F_WIDE, F_TALL, F_SHADOW, type SimEvent } from '../../shared/sim';
import { IN_ABILITY, IN_BOOST, IN_JUMP, IN_POWER, type BoardMsg, type MeView, type RoundEndMsg, type SnapMsg, type StartMsg } from '../../shared/protocol';
import type { InputFrame, MatchSettings, PhysMods } from '../../shared/types';
import { Engine } from '../render/engine';
import { WorldView } from '../render/world';
import { BikeModel } from '../render/bikeModel';
import { TrailMesh } from '../render/trailMesh';
import { Effects } from '../render/effects';
import { PowerupView } from '../render/powerupMesh';
import { ChaseCamera } from './camera';
import { input } from './input';
import { audio } from '../audio/audio';
import { Hud, type BoardRow } from '../ui/hud';
import { esc, hexCss, ui } from '../ui/dom';
import { prefs } from '../prefs';
import type { Connection } from '../net/connection';

const INTERP = 0.1;
const B_SLOT = 0, B_LOOK = 1, B_X = 2, B_Y = 3, B_Z = 4, B_YAW = 5, B_SPEED = 6, B_SLOPE = 8, B_LEAN = 9, B_SLIP = 10, B_FLIP = 11, B_SPIN = 12, B_FLAGS = 13;

interface SlotInfo { slot: number; id: string; name: string; bike: string; team: number; bot: boolean; color: number; spec: BikeSpec }

class BikeEnt {
  model: BikeModel;
  buf: { t: number; a: number[] }[] = [];
  cur: number[] = [];
  tag: HTMLDivElement;
  alive = true;
  lastFlags = 0;
  dustT = 0;
  constructor(public slot: number, public info: SlotInfo, public decoy: boolean, scene: THREE.Scene, tags: HTMLElement) {
    this.model = new BikeModel(info.spec, { color: info.color, hologram: false });
    scene.add(this.model.root);
    this.tag = document.createElement('div');
    this.tag.className = 'nametag';
    this.tag.style.color = hexCss(info.color);
    this.tag.innerHTML = esc(info.name);
    tags.appendChild(this.tag);
  }
  push(t: number, a: number[]) {
    this.buf.push({ t, a });
    if (this.buf.length > 30) this.buf.shift();
  }
  sample(t: number): number[] | null {
    const b = this.buf;
    if (!b.length) return null;
    if (t <= b[0].t) return b[0].a;
    for (let i = b.length - 1; i >= 0; i--) {
      if (b[i].t <= t) {
        const A = b[i], B = b[i + 1];
        if (!B) return A.a;
        const f = (t - A.t) / Math.max(1e-6, B.t - A.t);
        const out = A.a.slice();
        for (const k of [B_X, B_Y, B_Z, B_SPEED, B_SLOPE, B_LEAN, B_SLIP, B_FLIP, B_SPIN]) out[k] = A.a[k] + (B.a[k] - A.a[k]) * f;
        let dy = B.a[B_YAW] - A.a[B_YAW]; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        out[B_YAW] = A.a[B_YAW] + dy * f;
        // teleports: don't smear
        if (Math.hypot(B.a[B_X] - A.a[B_X], B.a[B_Z] - A.a[B_Z]) > 15) return f < 0.5 ? A.a : B.a;
        out[B_FLAGS] = B.a[B_FLAGS];
        return out;
      }
    }
    return b[0].a;
  }
  dispose(scene: THREE.Scene) { scene.remove(this.model.root); this.model.dispose(); this.tag.remove(); }
}

export interface MatchCallbacks { onPause(): void }

export class ClientMatch {
  world!: WorldView;
  effects!: Effects;
  pus!: PowerupView;
  cam: ChaseCamera;
  hud: Hud;
  settings: MatchSettings;
  slots = new Map<number, SlotInfo>();
  bikes = new Map<number, BikeEnt>();
  trails = new TrailWorld();
  trailMeshes = new Map<number, TrailMesh>();
  round = 1; rounds = 1;

  // timing
  private tickOffset: number | null = null;
  private simOffset = 0;
  private lastSnapTick = 0;
  private phase: SnapMsg['ph'] = 'countdown';
  private countdownShown = -1;
  private simTime = 0;
  private chaos: string | null = null;
  private sudden = false;

  // local player
  me: MeView | null = null;
  private pred: BikeState | null = null;
  private pending: InputFrame[] = [];
  private seq = 1;
  private acc = 0;
  private visOff = new THREE.Vector3();
  private mods: PhysMods = { speed: 1, accel: 1, reverse: false, gravity: 1, frozen: true, noBoost: false };
  private prevHeld: string | null = null;
  private wasBoosting = false;
  private specTarget = -1;
  private deathT = -1;
  private deathPos = new THREE.Vector3();
  private hitFx = 0;
  private board: BoardMsg['rows'] = [];
  private fpsAcc = 0; private fpsN = 0;
  private miniT = 0;
  private wasAlive = true;
  private ended = false;
  private disposed = false;

  constructor(private engine: Engine, private conn: Connection, public mySlot: number, start: StartMsg, private cb: MatchCallbacks) {
    this.settings = start.settings;
    this.cam = new ChaseCamera(engine.camera);
    this.hud = new Hud(start.settings.mode);
    ui().appendChild(this.hud.root);
    this.buildWorld(start);
    this.applyStart(start);
    audio.playMusic('race');
  }

  private buildWorld(start: StartMsg) {
    const map = getMap(start.settings.map);
    this.world = new WorldView(map, this.engine.renderer, start.settings.mode === 'trial');
    this.engine.setScene(this.world.scene);
    this.effects = new Effects(this.world.scene);
    this.pus = new PowerupView(this.world.scene);
  }

  /** New round (or first round / reconnect) with the same or different map. */
  applyStart(start: StartMsg) {
    if (start.settings.map !== this.settings.map || start.settings.mode !== this.settings.mode) {
      this.clearEntities();
      this.effects.dispose(); this.pus.dispose(); this.world.dispose();
      this.settings = start.settings;
      this.hud.setMode(start.settings.mode);
      this.buildWorld(start);
    } else this.clearEntities();
    this.settings = start.settings;
    this.round = start.round; this.rounds = start.rounds;
    this.hud.hideResults();
    this.ended = false;
    this.phase = 'countdown';
    this.countdownShown = -1;
    this.tickOffset = null;
    this.pred = null; this.pending = []; this.me = null;
    this.deathT = -1; this.specTarget = -1; this.wasAlive = true;
    this.cam.snap();
    // colours: bike colour, hue-shifted for duplicates; team colours in team mode
    const used = new Map<string, number>();
    for (const s of [...start.slots].sort((a, b) => a.slot - b.slot)) {
      const spec = BIKES[s.bike] ?? BIKES.viper;
      let color = spec.color;
      if (start.settings.mode === 'team') color = new THREE.Color(TEAM_COLORS[s.team]).lerp(new THREE.Color(spec.color), 0.25).getHex();
      else {
        const n = used.get(s.bike) ?? 0;
        used.set(s.bike, n + 1);
        if (n > 0) { const c = new THREE.Color(color); const hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl); c.setHSL((hsl.h + n * 0.17) % 1, hsl.s, hsl.l); color = c.getHex(); }
      }
      this.slots.set(s.slot, { slot: s.slot, id: s.id, name: s.name, bike: s.bike, team: s.team, bot: s.bot, color, spec });
    }
    this.applyTrailDeltas(start.trails);
    audio.stopAllEngines();
  }

  private clearEntities() {
    for (const b of this.bikes.values()) b.dispose(this.world.scene);
    this.bikes.clear();
    for (const t of this.trailMeshes.values()) t.dispose(this.world.scene);
    this.trailMeshes.clear();
    this.trails.reset();
    this.slots.clear();
    this.pus.sync([], 0);
  }

  colorOf(slot: number) { return this.slots.get(slot)?.color ?? 0xffffff; }
  nameOf(slot: number) { return slot < 0 ? '' : this.slots.get(slot)?.name ?? '???'; }

  // ---------------------------------------------------------------- network
  onSnap(m: SnapMsg) {
    const tickT = m.tick / TICK_RATE;
    const now = performance.now() / 1000;
    const off = tickT - now;
    if (this.tickOffset === null || Math.abs(off - this.tickOffset) > 1) this.tickOffset = off;
    else this.tickOffset += (off - this.tickOffset) * 0.05;
    if (off > this.tickOffset) this.tickOffset += (off - this.tickOffset) * 0.3;
    this.simOffset = m.time - tickT;
    this.lastSnapTick = m.tick;
    if (m.ph === 'play' && this.phase === 'countdown') { /* go event handles it */ }
    this.phase = m.ph;
    this.chaos = m.ch; this.sudden = m.sd;

    // countdown numbers
    if (m.ph === 'countdown') {
      const n = Math.ceil(m.cd);
      if (n !== this.countdownShown && n <= 3 && n > 0) { this.countdownShown = n; this.hud.big(String(n), '#fff', 900); audio.countdown(false); }
    }

    // bikes
    const seen = new Set<number>();
    for (const a of m.b) {
      const slot = a[B_SLOT];
      seen.add(slot);
      let ent = this.bikes.get(slot);
      if (!ent) {
        const look = this.slots.get(a[B_LOOK]);
        if (!look) continue;
        const decoy = slot !== a[B_LOOK];
        ent = new BikeEnt(slot, decoy ? { ...look, slot } : look, decoy, this.world.scene, this.hud.tags);
        this.bikes.set(slot, ent);
      }
      ent.push(tickT, a);
    }
    for (const [slot, ent] of this.bikes) if (!seen.has(slot) && ent.decoy) { ent.dispose(this.world.scene); this.bikes.delete(slot); }

    this.applyTrailDeltas(m.tr);
    const gone = this.pus.sync(m.pu, this.simTime);
    void gone;

    // local player state & reconciliation
    if (m.me) this.reconcile(m.me);
    for (const e of m.ev) this.onEvent(e);
  }

  onBoard(m: BoardMsg) { this.board = m.rows; this.refreshBoard(); }

  onRoundEnd(m: RoundEndMsg) {
    this.ended = true;
    const won = this.hud.showResults(m, this.mySlot, (s) => this.colorOf(s));
    if (m.final || won) (won ? audio.victory() : audio.defeat());
  }

  private refreshBoard() {
    const rows: BoardRow[] = this.board.map(([slot, score, kills, alive, conn, ping]) => {
      const s = this.slots.get(slot);
      return { slot, name: s?.name ?? '?', color: this.colorOf(slot), score, kills, alive: !!alive, connected: !!conn, ping, me: slot === this.mySlot, bot: !!s?.bot, team: s?.team ?? 0 };
    });
    this.hud.setBoard(rows, this.settings.mode === 'team');
  }

  private applyTrailDeltas(list: (number | number[])[][]) {
    for (const d of list) {
      const slot = d[0] as number, tail = d[1] as number, from = d[2] as number, flat = d[3] as number[];
      if (tail === -1) {
        this.trails.remove(slot);
        const tm = this.trailMeshes.get(slot);
        if (tm) { tm.dispose(this.world.scene); this.trailMeshes.delete(slot); }
        continue;
      }
      this.trails.get(slot).applyDelta(tail, from, flat);
      let tm = this.trailMeshes.get(slot);
      if (!tm) {
        tm = new TrailMesh(0xffffff, this.world.scene, this.world.scene.fog as THREE.FogExp2);
        this.trailMeshes.set(slot, tm);
      }
      tm.dirty = true;
    }
  }

  private reconcile(me: MeView) {
    const prevMe = this.me;
    this.me = me;
    this.mods = { speed: me.mods[0], accel: me.mods[1], reverse: !!me.mods[2], gravity: me.mods[3], frozen: !!me.mods[4], noBoost: !!me.mods[5] };
    if (!me.active || !me.alive) { this.pred = null; this.pending = []; return; }
    const spec = this.slots.get(this.mySlot)?.spec;
    if (!spec) return;
    this.pending = this.pending.filter((f) => f.seq > me.ack);
    const s = unpackState(me.st);
    const map = getMap(this.settings.map);
    let t = me.st ? this.simTime : 0;
    for (const f of this.pending) { stepBike(s, f, spec, this.mods, map, t); t += DT; }
    if (this.pred) {
      const ex = this.pred.x - s.x, ey = this.pred.y - s.y, ez = this.pred.z - s.z;
      const err = Math.hypot(ex, ey, ez);
      if (err < 8) this.visOff.add(new THREE.Vector3(ex, ey, ez));
      else this.visOff.set(0, 0, 0);
    }
    this.pred = s;
    // HUD power-up slot changes
    if (me.held !== this.prevHeld) { this.prevHeld = me.held; }
    void prevMe;
  }

  // ---------------------------------------------------------------- events
  private dist(x: number, y: number, z: number) { return this.engine.camera.position.distanceTo(new THREE.Vector3(x, y, z)); }

  private onEvent(e: SimEvent) {
    const mine = 's' in e && e.s === this.mySlot;
    switch (e.k) {
      case 'go': this.hud.big('GO!', '#39ff6a', 900); audio.countdown(true); break;
      case 'sudden': this.hud.announce('SUDDEN DEATH', 'Trails no longer fade · speed up', '#ff4f4f'); break;
      case 'elim': {
        const col = this.colorOf(e.v);
        this.effects.explosion(e.x, e.y, e.z, col);
        const d = this.dist(e.x, e.y, e.z);
        audio.explosion(Math.max(0.15, 1 - d / 160));
        this.cam.shake(Math.max(0, 0.9 - d / 80));
        const v = `<span style="color:${hexCss(col)}">${esc(this.nameOf(e.v))}</span>`;
        let text: string;
        if (e.by >= 0 && e.by !== e.v) text = `<span style="color:${hexCss(this.colorOf(e.by))}">${esc(this.nameOf(e.by))}</span> ${e.cause === 'ram' ? '💥' : '⟶'} ${v}`;
        else text = `${v} ${e.cause === 'void' ? 'fell into the void' : e.cause === 'hazard' ? 'was fried by a hazard' : e.cause === 'self' ? 'hit their own trail' : e.cause === 'disconnect' ? 'disconnected' : 'crashed'}`;
        this.hud.killFeed(text);
        audio.elimFeed();
        if (e.v === this.mySlot) {
          this.deathT = 0; this.deathPos.set(e.x, e.y, e.z); this.hitFx = 1;
          const by = e.by >= 0 && e.by !== e.v ? `by ${this.nameOf(e.by)}` : e.cause === 'self' ? 'by your own trail' : e.cause === 'void' ? 'lost in the void' : e.cause === 'hazard' ? 'by a hazard' : '';
          this.hud.announce('ELIMINATED', by, '#ff2b6a', 3000);
          audio.defeat();
        } else if (e.by === this.mySlot) {
          this.hud.announce('ELIMINATION!', `${this.nameOf(e.v)} wrecked`, '#ffb020', 1600);
        }
        const ent = this.bikes.get(e.v);
        if (ent) ent.alive = false;
        break;
      }
      case 'pick': {
        const b = this.bikes.get(e.s);
        if (b?.cur.length) this.effects.burst(b.cur[B_X], b.cur[B_Y] + 1.5, b.cur[B_Z], POWERS[e.p].color, 40, 10, 0.6, 0.6);
        if (mine) { audio.pickup(); this.hud.stunt(`${POWERS[e.p].name}!`); }
        break;
      }
      case 'use': {
        const p = POWERS[e.p];
        const d = this.dist(e.x, e.y, e.z);
        if (mine || d < 70) audio.power(e.p);
        this.effects.burst(e.x, e.y + 1, e.z, p.color, 50, 12, 0.7, 0.7);
        if (e.p === 'emp') { this.effects.ring(e.x, e.y, e.z, p.color, 45, 0.8); this.effects.ring(e.x, e.y + 1, e.z, 0xffffff, 40, 0.6); }
        if (e.p === 'reverse') this.effects.ring(e.x, e.y, e.z, p.color, 55, 0.9);
        if (e.p === 'freeze' || e.p === 'slow') this.effects.ring(e.x, e.y, e.z, p.color, 120, 1.2);
        if (e.p === 'teleport') { this.effects.beam(e.x, e.y, e.z, p.color); if (e.tx !== undefined) this.effects.beam(e.tx, e.ty!, e.tz!, p.color); }
        if (e.p === 'eraser') {
          const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
          for (let i = 0; i < 35; i += 2) this.effects.burst(e.x + fx * i, e.y + 0.8, e.z + fz * i, p.color, 6, 6, 0.8, 0.6);
        }
        if (mine) this.hud.stunt(p.name);
        break;
      }
      case 'debuff': {
        if (e.s === this.mySlot) {
          const txt = e.p === 'reverse' ? 'CONTROLS REVERSED!' : e.p === 'slow' ? 'SLOWED!' : e.p === 'freeze' ? 'TRAIL FROZEN!' : e.p === 'emp' ? 'EMP - SYSTEMS DOWN!' : '';
          this.hud.announce(txt, `by ${this.nameOf(e.by)}`, '#ff6a6a', 1500);
          audio.debuffed(); this.cam.shake(0.3); this.hitFx = 0.5;
        }
        break;
      }
      case 'ability': {
        const b = this.bikes.get(e.s);
        this.effects.burst(e.x, e.y + 1, e.z, b ? b.info.color : 0xffffff, 40, 9, 0.6, 0.6);
        if (mine || this.dist(e.x, e.y, e.z) < 50) audio.ability();
        if (mine) this.hud.stunt(BIKES[this.slots.get(this.mySlot)!.bike as keyof typeof BIKES].ability.name);
        break;
      }
      case 'stunt': if (mine) { this.hud.stunt(e.pts ? `${e.text} +${e.pts}` : e.text); if (e.pts) audio.stunt(); } break;
      case 'shield': {
        const b = this.bikes.get(e.s);
        if (b?.cur.length) this.effects.sparks(b.cur[B_X], b.cur[B_Y] + 1, b.cur[B_Z], 0x34d6ff, 40);
        if (mine) { audio.shieldHit(); this.hud.stunt('SHIELD SAVED YOU'); this.cam.shake(0.4); }
        break;
      }
      case 'erase': {
        this.trails.applyErase(e.list);
        for (let i = 0; i < e.list.length; i += 2) { const tm = this.trailMeshes.get(e.list[i]); if (tm) tm.dirty = true; }
        break;
      }
      case 'wall': this.effects.sparks(e.x, e.y, e.z, 0xffd080, Math.min(40, e.v)); if (mine) { audio.wall(e.v); this.cam.shake(Math.min(0.4, e.v / 120)); } break;
      case 'bump': this.effects.sparks(e.x, e.y + 0.6, e.z, 0xffffff, 40); if (e.a === this.mySlot || e.b === this.mySlot) { audio.wall(40); this.cam.shake(0.5); } break;
      case 'pad': if (mine) audio.pad(); break;
      case 'jump': if (mine) audio.jump(); break;
      case 'land': {
        const b = this.bikes.get(e.s);
        if (b?.cur.length) this.effects.burst(b.cur[B_X], b.cur[B_Y] + 0.2, b.cur[B_Z], b.info.color, e.air > 0.8 ? 30 : 10, 6, 0.5, 0.5);
        if (mine) { audio.land(e.air > 0.8); if (e.air > 0.8) this.cam.shake(0.2); }
        break;
      }
      case 'chaos': this.hud.announce(`⚡ ${e.name}`, 'CHAOS EVENT', '#ffb020', 2200); audio.pad(); break;
      case 'cp': if (mine) { audio.checkpoint(); this.hud.stunt(`CHECKPOINT ${e.cp === 0 ? this.world.map.checkpoints.length : e.cp}/${this.world.map.checkpoints.length} · LAP ${e.lap + 1}`); } break;
      case 'finish': {
        this.hud.killFeed(`🏁 <span style="color:${hexCss(this.colorOf(e.s))}">${esc(this.nameOf(e.s))}</span> finished #${e.place} · ${e.time.toFixed(2)}s`);
        if (mine) { this.hud.announce(`FINISHED #${e.place}`, `${e.time.toFixed(2)}s`, '#39ff6a', 3000); audio.victory(); }
        break;
      }
      case 'respawn': if (mine) { this.hud.announce('RESPAWN', 'Back to last checkpoint', '#ffb020', 1200); this.visOff.set(0, 0, 0); } break;
      case 'decoyPop': this.effects.burst(e.x, e.y + 1, e.z, 0xff9a3d, 50, 10, 0.6, 0.7); break;
    }
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number) {
    if (this.disposed) return;
    const now = performance.now() / 1000;
    const nowTick = this.tickOffset === null ? 0 : now + this.tickOffset;
    const renderT = nowTick - INTERP;
    this.simTime = Math.max(0, nowTick + this.simOffset);
    const map = this.world.map;

    if (input.consume('Escape')) this.cb.onPause();

    // --- fixed-rate input + prediction
    this.acc += dt;
    if (this.acc > 0.25) this.acc = 0.25;
    while (this.acc >= DT) {
      this.acc -= DT;
      const i = input.sample();
      const f: InputFrame = { seq: this.seq++, th: i.th, st: i.st, jump: i.jump, boost: i.boost, power: i.power, ability: i.ability };
      const playing = this.me?.alive && this.me.active && !this.ended;
      if (playing) {
        this.conn.send({ t: 'input', f: [f.seq, f.th, f.st, (f.jump ? IN_JUMP : 0) | (f.boost ? IN_BOOST : 0) | (f.power ? IN_POWER : 0) | (f.ability ? IN_ABILITY : 0)] });
        if (this.pred) {
          const spec = this.slots.get(this.mySlot)!.spec;
          stepBike(this.pred, f, spec, this.mods, map, this.simTime);
          this.pending.push(f);
          if (this.pending.length > 90) this.pending.shift();
        }
      }
    }
    this.visOff.multiplyScalar(Math.exp(-dt * 10));

    // --- spectate controls
    const alive = [...this.bikes.values()].filter((b) => !b.decoy && b.alive && b.buf.length && (b.buf[b.buf.length - 1].a[B_FLAGS] & F_ALIVE));
    const meAlive = !!(this.me?.alive && this.me.active);
    if (this.me && !this.me.active && this.deathT < 0) this.deathT = 2.3;
    if (!meAlive) {
      if (this.deathT >= 0) this.deathT += dt;
      if (input.consume('KeyD') || input.consume('ArrowRight')) this.cycleSpec(alive, 1);
      if (input.consume('KeyA') || input.consume('ArrowLeft')) this.cycleSpec(alive, -1);
      if (!alive.find((b) => b.slot === this.specTarget)) this.specTarget = alive[0]?.slot ?? -1;
    } else input.clearEdges();

    // --- bikes
    let camTarget: { x: number; y: number; z: number; yaw: number; speed: number; spec: BikeSpec; boosting: boolean; grounded: boolean } | null = null;
    const camPos = this.engine.camera.position;
    const tmp = new THREE.Vector3();
    const engineCands: { slot: number; d: number; ent: BikeEnt; speed: number; boost: boolean; pan: number }[] = [];
    const right = new THREE.Vector3().setFromMatrixColumn(this.engine.camera.matrixWorld, 0);
    for (const ent of this.bikes.values()) {
      let a: number[] | null;
      const isMe = ent.slot === this.mySlot;
      if (isMe && this.pred && meAlive) {
        const s = this.pred;
        a = [ent.slot, ent.slot, s.x + this.visOff.x, s.y + this.visOff.y, s.z + this.visOff.z, s.yaw, s.speed, s.vy, s.slope, s.lean, s.slip, s.flip, s.spin,
          ((ent.buf.at(-1)?.a[B_FLAGS] ?? 0) & ~(F_GROUND | F_BOOST | F_DRIFT | F_SURGE)) | (s.grounded ? F_GROUND : 0) | (s.boosting ? F_BOOST : 0) | (s.drifting ? F_DRIFT : 0) | (s.surge > 0 ? F_SURGE : 0) | F_ALIVE];
      } else a = ent.sample(renderT);
      if (!a) continue;
      ent.cur = a;
      const flags = a[B_FLAGS];
      const aliveNow = !!(flags & F_ALIVE);
      if (aliveNow) ent.alive = true;
      const m = ent.model;
      m.root.visible = aliveNow;
      if (!aliveNow) { ent.tag.style.display = 'none'; this.updateTrailHead(ent, a, false); continue; }
      m.root.position.set(a[B_X], a[B_Y], a[B_Z]);
      m.root.rotation.set(0, a[B_YAW] + a[B_SPIN] + a[B_SLIP] * 0.6, 0);
      m.tilt.rotation.set(-a[B_SLOPE] - a[B_FLIP], 0, -a[B_LEAN]);
      const boosting = !!(flags & (F_BOOST | F_SURGE));
      m.animate(dt, a[B_SPEED], boosting, isMe ? input.sample().th : 1, !!(flags & F_SHIELD));
      // visibility effects
      const viewerIsTeammate = this.settings.mode === 'team' && this.slots.get(this.mySlot)?.team === ent.info.team;
      let op = 1;
      if (flags & F_GHOST) op = 0.35 + Math.sin(now * 20) * 0.1;
      if (flags & F_PHASE) op = Math.min(op, 0.55);
      if (flags & F_CLOAK) op = isMe || viewerIsTeammate ? 0.25 : 0.0;
      if (ent.decoy && (flags & F_DECOY)) op = 0.4;
      m.setOpacity(op);
      // drift sparks & boost particles
      if ((flags & F_DRIFT) && Math.random() < 0.6) this.effects.emit(a[B_X], a[B_Y] + 0.15, a[B_Z], (Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4, new THREE.Color(0xffc060), 0.3, 0.35, 1, 10);
      if (boosting && Math.random() < 0.8) {
        const bx = a[B_X] - Math.sin(a[B_YAW]) * 1.6, bz = a[B_Z] - Math.cos(a[B_YAW]) * 1.6;
        this.effects.emit(bx, a[B_Y] + 0.6, bz, (Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2, m.color, 0.7, 0.4, 2);
      }
      if (flags & F_EMP && Math.random() < 0.3) this.effects.sparks(a[B_X], a[B_Y] + 1, a[B_Z], 0x4d8bff, 3);
      // name tags
      tmp.set(a[B_X], a[B_Y] + 2.8, a[B_Z]);
      const d = tmp.distanceTo(camPos);
      const showTag = !isMe && op > 0.05 && d < 240;
      if (showTag) {
        tmp.project(this.engine.camera);
        if (tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1) {
          ent.tag.style.display = 'block';
          ent.tag.style.left = `${(tmp.x * 0.5 + 0.5) * 100}%`;
          ent.tag.style.top = `${(-tmp.y * 0.5 + 0.5) * 100}%`;
          ent.tag.style.opacity = String(Math.max(0.35, 1 - d / 240));
        } else ent.tag.style.display = 'none';
      } else ent.tag.style.display = 'none';
      this.updateTrailHead(ent, a, true);
      if (!ent.decoy || !(flags & F_DECOY)) engineCands.push({ slot: ent.slot, d, ent, speed: a[B_SPEED], boost: boosting, pan: new THREE.Vector3(a[B_X], a[B_Y], a[B_Z]).sub(camPos).normalize().dot(right) });
      if ((isMe && meAlive) || (!meAlive && ent.slot === this.specTarget && this.deathT > 2.2)) {
        camTarget = { x: a[B_X], y: a[B_Y], z: a[B_Z], yaw: a[B_YAW], speed: a[B_SPEED], spec: ent.info.spec, boosting, grounded: !!(flags & F_GROUND) };
      }
    }

    // --- trails
    for (const [slot, tm] of this.trailMeshes) {
      const tr = this.trails.trails.get(slot);
      if (!tr) continue;
      if (tm.dirty) {
        const owner = this.bikes.get(slot);
        const color = owner ? owner.info.color : this.colorOf(slot);
        tm.setColor(color);
        tm.rebuild(tr, slot === this.mySlot || (this.settings.mode === 'team' && this.slots.get(slot)?.team === this.slots.get(this.mySlot)?.team));
      }
      tm.tick(now);
    }

    // --- audio engines: me + 3 nearest
    engineCands.sort((x, y) => x.d - y.d);
    const keep = new Set<number>();
    for (const c of engineCands.slice(0, 4)) {
      const isMe = c.slot === this.mySlot;
      const vol = isMe ? 1 : Math.max(0, 1 - c.d / 90) * 0.7;
      if (vol <= 0.01) continue;
      keep.add(c.slot);
      audio.engine(c.slot, c.ent.info.spec, c.speed, c.boost, vol, isMe ? 0 : c.pan);
    }
    for (const s of audio.engineSlots()) if (!keep.has(s)) audio.stopEngine(s);
    if (meAlive && this.pred) {
      const b = this.pred.boosting || this.pred.surge > 0;
      if (b && !this.wasBoosting) audio.boostStart();
      this.wasBoosting = b;
      audio.trailHum(this.phase === 'play' ? Math.min(1, Math.abs(this.pred.speed) / 30) : 0);
    } else audio.trailHum(0);

    // --- camera
    const mdx = input.takeMouse(), wheel = input.takeWheel();
    let sp = 0;
    if (camTarget) {
      sp = this.cam.update(dt, { ...camTarget, maxSpeed: camTarget.spec.maxSpeed }, mdx, wheel);
    } else if (!meAlive && this.deathT >= 0) {
      // orbit the wreck before switching to spectate
      const p = this.deathPos;
      this.cam.update(dt, { x: p.x, y: p.y, z: p.z, yaw: now * 0.6, speed: 0, maxSpeed: 40, boosting: false, grounded: true }, mdx, wheel, true);
    } else {
      // late joiner without target: overview
      this.cam.update(dt, { x: 0, y: 30, z: 0, yaw: now * 0.2, speed: 0, maxSpeed: 40, boosting: false, grounded: true }, mdx, wheel, true);
    }

    // --- world & fx
    this.world.update(this.simTime, dt, camTarget ? new THREE.Vector3(camTarget.x, camTarget.y, camTarget.z) : undefined);
    this.pus.update(now, dt);
    this.effects.update(dt);
    if (this.settings.mode === 'trial' && this.me) this.world.setNextCheckpoint(this.me.cp);

    // --- HUD
    this.updateHud(dt, alive.length, meAlive);
    this.hitFx = Math.max(0, this.hitFx - dt * 1.5);
    const meFlags = this.bikes.get(this.mySlot)?.cur[B_FLAGS] ?? 0;
    this.engine.render(sp > 0.7 ? (sp - 0.7) * 1.6 : 0, this.hitFx + ((meFlags & F_REV) ? 0.15 : 0));
  }

  private updateTrailHead(ent: BikeEnt, a: number[], visible: boolean) {
    const tm = this.trailMeshes.get(ent.slot);
    const tr = this.trails.trails.get(ent.slot);
    if (!tm || !tr) return;
    const flags = a[B_FLAGS];
    const spec = ent.info.spec;
    const w = spec.trailWidth * (flags & F_WIDE ? 3 : 1), h = spec.trailHeight * (flags & F_TALL ? 2.4 : 1);
    const mineOrTeam = ent.slot === this.mySlot;
    const st = flags & F_SHADOW ? (mineOrTeam ? 0.45 : 0.07) : 1;
    const emitting = visible && this.phase === 'play' && !(flags & F_FROZEN);
    tm.updateHead(tr, a[B_X], a[B_Y], a[B_Z], emitting, w, h, st);
  }

  private cycleSpec(alive: BikeEnt[], dir: number) {
    if (!alive.length) return;
    const i = alive.findIndex((b) => b.slot === this.specTarget);
    this.specTarget = alive[(i + dir + alive.length) % alive.length].slot;
    this.deathT = Math.max(this.deathT, 2.3);
    this.cam.snap();
  }

  private updateHud(dt: number, aliveCount: number, meAlive: boolean) {
    const total = [...this.bikes.values()].filter((b) => !b.decoy).length;
    const extra = this.settings.mode === 'trial' && this.me ? (this.me.finish != null ? `FINISHED ${this.me.finish.toFixed(2)}s` : `LAP ${Math.min(this.me.lap + 1, 2)}/2 · CP ${this.me.cp}/${this.world.map.checkpoints.length}`) : '';
    this.hud.top(this.round, this.rounds, aliveCount, total, this.simTime, this.chaos, this.sudden, extra);
    const me = this.me;
    const spec = this.slots.get(this.mySlot)?.spec;
    if (me && spec) {
      const s = this.pred;
      this.hud.gauges(s ? s.speed : 0, spec.maxSpeed, s ? s.boost : me.st[16] ?? 0, me.trailLen, me.cap);
      this.hud.held(me.held);
      this.hud.abilityState(spec.ability.name, me.cd, me.cdMax, me.fx.some(([k]) => k === 'emp'));
      this.hud.effects(me.fx);
      const deb = me.fx.find(([k]) => k === 'reversed') ? 'REVERSED STEERING' : me.fx.find(([k]) => k === 'slowed') ? 'SLOWED' : me.fx.find(([k]) => k === 'frozen') ? 'TRAIL FROZEN' : '';
      this.hud.setDebuff(deb);
      this.hud.setScoreChip(me.mult > 1 ? `SCORE ${me.points} · x${me.mult.toFixed(1)} MULTIPLIER` : `SCORE ${me.points}`);
    }
    if (!meAlive && this.deathT > 2.2) {
      const t = this.bikes.get(this.specTarget);
      this.hud.spectate(t ? t.info.name : 'NO ONE LEFT', t?.info.color);
    } else if (me && !me.active) {
      this.hud.spectate('THE ARENA - you join next round', 0x00f0ff);
    } else this.hud.spectate(null);

    // fps
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) {
      this.hud.setFps(prefs.showFps ? `${Math.round(this.fpsN / this.fpsAcc)} FPS · ${Math.round((this.conn as { rtt?: number }).rtt ?? 0)}ms` : '');
      this.fpsAcc = 0; this.fpsN = 0;
    }
    // minimap @ 10Hz
    this.miniT -= dt;
    if (this.miniT <= 0) { this.miniT = 0.1; this.drawMinimap(); }
  }

  private drawMinimap() {
    const c = this.hud.miniCanvas, g = c.getContext('2d')!;
    const b = this.world.map.bounds;
    const sx = 256 / (b.maxX - b.minX), sz = 256 / (b.maxZ - b.minZ);
    g.drawImage(this.world.minimapCanvas, 0, 0);
    g.lineWidth = 2;
    for (const [slot, tr] of this.trails.trails) {
      if (tr.pts.length < 2) continue;
      const owner = this.bikes.get(slot);
      g.strokeStyle = hexCss(owner ? owner.info.color : this.colorOf(slot));
      g.globalAlpha = 0.85;
      g.beginPath();
      let pen = false;
      for (let i = 0; i < tr.pts.length; i++) {
        const p = tr.pts[i];
        const x = (p.x - b.minX) * sx, y = (p.z - b.minZ) * sz;
        if (!pen || !(p.f & 1)) { g.moveTo(x, y); pen = true; } else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    for (const p of this.pus.positions()) { g.fillStyle = '#ffffff'; g.fillRect((p.x - b.minX) * sx - 2, (p.z - b.minZ) * sz - 2, 4, 4); }
    for (const ent of this.bikes.values()) {
      const a = ent.cur;
      if (!a.length || !(a[B_FLAGS] & F_ALIVE)) continue;
      if ((a[B_FLAGS] & F_CLOAK) && ent.slot !== this.mySlot) continue;
      const x = (a[B_X] - b.minX) * sx, y = (a[B_Z] - b.minZ) * sz;
      g.save(); g.translate(x, y); g.rotate(-a[B_YAW]);
      g.fillStyle = hexCss(ent.info.color);
      g.beginPath(); g.moveTo(0, 7); g.lineTo(-4.5, -5); g.lineTo(4.5, -5); g.closePath(); g.fill();
      if (ent.slot === this.mySlot) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
      g.restore();
    }
  }

  dispose() {
    this.disposed = true;
    audio.stopAllEngines();
    audio.trailHum(0);
    this.clearEntities();
    this.effects.dispose();
    this.pus.dispose();
    this.world.dispose();
    this.hud.destroy();
  }
}
