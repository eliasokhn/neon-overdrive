// Room / lobby / match flow. Transport-agnostic: the Node server wires it to
// WebSockets, the browser wires it directly for offline practice.

import { GameSim, type SimPlayerInit } from './sim';
import { botInput, newBotMem, type BotMem } from './ai';
import { BIKE_ORDER } from './bikes';
import { MAP_ORDER } from './maps';
import { DEFAULT_SETTINGS, type BikeId, type MatchSettings, type ModeId } from './types';
import { IN_ABILITY, IN_BOOST, IN_JUMP, IN_POWER, type ClientMsg, type LobbyPlayerView, type ServerMsg, type RoundEndMsg } from './protocol';

export const MAX_HUMANS = 12;
export const MAX_BIKES = 12;
const BOT_NAMES = ['VEX', 'KIRA-9', 'NULLSET', 'R0NIN', 'AXIOM', 'HEXA', 'BLITZ', 'ORBIT', 'ZER0', 'MANTA', 'SOL', 'VANTA'];

export interface RoomPlayer {
  id: string; slot: number; name: string; bike: BikeId; team: number;
  ready: boolean; connected: boolean; bot: boolean; token: string;
  score: number; kills: number; ping: number; spectator: boolean; dcAt: number;
  mem?: BotMem;
}

export type Sender = (playerId: string, msg: ServerMsg) => void;

const MODES: ModeId[] = ['lbs', 'team', 'trial', 'chaos'];

export function sanitizeName(n: unknown): string {
  const s = String(n ?? '').replace(/[^\p{L}\p{N} _\-.!?#]/gu, '').trim().slice(0, 16);
  return s || 'Rider';
}

export class RoomCore {
  players = new Map<string, RoomPlayer>();
  hostId = '';
  phase: 'lobby' | 'playing' | 'roundEnd' | 'matchEnd' = 'lobby';
  round = 0;
  sim: GameSim | null = null;
  settings: MatchSettings;
  private tickN = 0;
  private timer = 0;
  private overT = 0;
  private idN = 0;
  lastActive = Date.now();
  private now: () => number;

  constructor(public code: string, settings: Partial<MatchSettings>, private send: Sender, now?: () => number) {
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.now = now ?? (() => Date.now());
  }

  // ---------------------------------------------------------------------------
  humans() { return [...this.players.values()].filter((p) => !p.bot); }
  connectedHumans() { return this.humans().filter((p) => p.connected); }
  isEmpty() { return this.connectedHumans().length === 0; }
  isFull() { return this.humans().length >= MAX_HUMANS; }

  private freeSlot(from: number, to: number) {
    const used = new Set([...this.players.values()].map((p) => p.slot));
    for (let i = from; i < to; i++) if (!used.has(i)) return i;
    return -1;
  }

  private autoTeam() {
    const c = [0, 0];
    for (const p of this.players.values()) c[p.team & 1]++;
    return c[0] <= c[1] ? 0 : 1;
  }

  addPlayer(name: string, bike: BikeId, token: string, id?: string): RoomPlayer | null {
    if (this.isFull()) return null;
    const slot = this.freeSlot(0, 32);
    if (slot < 0) return null;
    const p: RoomPlayer = {
      id: id ?? `p${++this.idN}_${Math.random().toString(36).slice(2, 7)}`, slot, name: sanitizeName(name),
      bike: BIKE_ORDER.includes(bike) ? bike : 'viper', team: this.autoTeam(), ready: false, connected: true,
      bot: false, token, score: 0, kills: 0, ping: 0, spectator: this.phase !== 'lobby', dcAt: 0,
    };
    this.players.set(p.id, p);
    if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = p.id;
    this.lastActive = this.now();
    this.send(p.id, { t: 'welcome', id: p.id, slot: p.slot, token, code: this.code });
    if (this.sim) {
      this.sim.addSpectator(this.simInit(p));
      this.sendStart(p.id);
      this.send(p.id, { t: 'toast', msg: 'Match in progress - you will join next round. Spectating!' });
    }
    this.broadcastLobby();
    this.toastAll(`${p.name} joined`, p.id);
    return p;
  }

  /** Rejoin with a token issued earlier (refresh / network drop). */
  reconnect(token: string): RoomPlayer | null {
    const p = [...this.players.values()].find((x) => x.token === token && !x.bot);
    if (!p) return null;
    p.connected = true; p.dcAt = 0;
    if (!this.players.get(this.hostId)?.connected) this.hostId = p.id;
    this.send(p.id, { t: 'welcome', id: p.id, slot: p.slot, token: p.token, code: this.code });
    if (this.sim) { this.sim.setConnected(p.slot, true); this.sendStart(p.id); }
    this.broadcastLobby();
    this.toastAll(`${p.name} reconnected`, p.id);
    return p;
  }

  disconnect(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = false; p.dcAt = this.now();
    this.sim?.setConnected(p.slot, false);
    if (this.hostId === id) this.pickHost();
    this.toastAll(`${p.name} disconnected`, id);
    this.broadcastLobby();
  }

  remove(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    if (this.sim) {
      const sp = this.sim.bySlot.get(p.slot);
      if (sp && sp.alive) this.sim.eliminate(sp, -1, 'disconnect');
      if (sp) sp.connected = false;
    }
    if (this.hostId === id) this.pickHost();
    this.broadcastLobby();
  }

  private pickHost() {
    const next = this.connectedHumans()[0];
    this.hostId = next ? next.id : '';
    if (next) this.send(next.id, { t: 'toast', msg: 'You are now the host' });
  }

  private toastAll(msg: string, except?: string) {
    for (const p of this.connectedHumans()) if (p.id !== except) this.send(p.id, { t: 'toast', msg });
  }

  // ---------------------------------------------------------------------------
  handle(id: string, msg: ClientMsg) {
    const p = this.players.get(id);
    if (!p) return;
    this.lastActive = this.now();
    switch (msg.t) {
      case 'input': {
        if (!this.sim || !Array.isArray(msg.f)) return;
        const [seq, th, st, bits] = msg.f;
        if (!Number.isFinite(seq) || !Number.isFinite(th) || !Number.isFinite(st)) return;
        this.sim.pushInput(p.slot, {
          seq, th: Math.max(-1, Math.min(1, th)), st: Math.max(-1, Math.min(1, st)),
          jump: !!(bits & IN_JUMP), boost: !!(bits & IN_BOOST), power: !!(bits & IN_POWER), ability: !!(bits & IN_ABILITY),
        });
        return;
      }
      case 'ping': {
        this.send(id, { t: 'pong', ts: msg.ts });
        const rtt = msg.rtt;
        if (typeof rtt === 'number' && rtt >= 0 && rtt < 10000) p.ping = Math.round(rtt);
        return;
      }
      case 'bike':
        if (BIKE_ORDER.includes(msg.bike)) { p.bike = msg.bike; this.broadcastLobby(); }
        return;
      case 'name': p.name = sanitizeName(msg.name); this.broadcastLobby(); return;
      case 'team': if (this.phase === 'lobby') { p.team = msg.team ? 1 : 0; this.broadcastLobby(); } return;
      case 'ready': p.ready = !!msg.v; this.broadcastLobby(); return;
      case 'settings': if (id === this.hostId && this.phase === 'lobby') { this.applySettings(msg.s); this.broadcastLobby(); } return;
      case 'start': if (id === this.hostId && this.phase === 'lobby') this.startMatch(); return;
      case 'leave': this.remove(id); return;
    }
  }

  private applySettings(s: Partial<MatchSettings>) {
    const c = this.settings;
    if (s.map && MAP_ORDER.includes(s.map)) c.map = s.map;
    if (s.mode && MODES.includes(s.mode)) c.mode = s.mode;
    const num = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def);
    if (s.rounds !== undefined) c.rounds = Math.round(num(s.rounds, 1, 9, c.rounds));
    if (s.powerupRate !== undefined) c.powerupRate = num(s.powerupRate, 0, 3, c.powerupRate);
    if (s.speedMult !== undefined) c.speedMult = num(s.speedMult, 0.7, 1.5, c.speedMult);
    if (s.trailMult !== undefined) c.trailMult = num(s.trailMult, 0.4, 3, c.trailMult);
    if (s.bots !== undefined) c.bots = Math.round(num(s.bots, 0, MAX_BIKES - 1, c.bots));
    if (s.isPublic !== undefined) c.isPublic = !!s.isPublic;
  }

  // ---------------------------------------------------------------------------
  private simInit(p: RoomPlayer): SimPlayerInit {
    return { id: p.id, name: p.bot ? `${p.name} [BOT]` : p.name, bike: p.bike, team: p.team, bot: p.bot, slot: p.slot };
  }

  startMatch() {
    // remove disconnected leftovers and old bots
    for (const p of [...this.players.values()]) if (p.bot || !p.connected) this.players.delete(p.id);
    const humans = this.humans().length;
    const nb = Math.max(0, Math.min(this.settings.bots, MAX_BIKES - humans));
    for (let i = 0; i < nb; i++) {
      const slot = this.freeSlot(32, 64);
      const bot: RoomPlayer = {
        id: `bot${i}`, slot, name: BOT_NAMES[i % BOT_NAMES.length], bike: BIKE_ORDER[(i * 3 + 1) % BIKE_ORDER.length],
        team: this.autoTeam(), ready: true, connected: true, bot: true, token: '', score: 0, kills: 0, ping: 0, spectator: false, dcAt: 0,
        mem: newBotMem(0.55 + Math.random() * 0.35),
      };
      this.players.set(bot.id, bot);
    }
    for (const p of this.players.values()) { p.score = 0; p.kills = 0; }
    this.round = 1;
    this.startRound();
  }

  private startRound() {
    for (const p of this.players.values()) p.spectator = false;
    const inits = [...this.players.values()].filter((p) => p.connected).map((p) => this.simInit(p));
    this.sim = new GameSim(this.settings, inits, (Math.random() * 1e9) | 0);
    for (const p of this.players.values()) if (p.mem) p.mem = newBotMem(p.mem.skill);
    this.phase = 'playing';
    this.overT = 0;
    this.tickN = 0;
    for (const p of this.connectedHumans()) this.sendStart(p.id);
    this.broadcastLobby();
  }

  private sendStart(id: string) {
    if (!this.sim) return;
    const sim = this.sim;
    this.send(id, {
      t: 'start', round: this.round, rounds: this.settings.rounds, settings: this.settings, seed: 0,
      slots: sim.players.map((sp) => ({ slot: sp.slot, id: sp.id, name: sp.name, bike: sp.bike, team: sp.team, bot: sp.bot, active: sp.active })),
      trails: sim.trailFull(), time: sim.t,
    });
  }

  /** Called at TICK_RATE (30Hz). */
  tick() {
    const sim = this.sim;
    if (!sim) { this.lobbyHousekeeping(); return; }
    this.tickN++;
    for (const p of this.players.values()) {
      if (p.bot && p.mem) {
        const sp = sim.bySlot.get(p.slot);
        if (sp && sp.alive) sim.pushInput(p.slot, botInput(sim, sp, p.mem));
      }
    }
    sim.tick();
    const ev = sim.drainEvents();
    const tr = sim.trailDeltas();
    const pu = sim.powerupsView();
    for (const p of this.players.values()) {
      if (p.bot || !p.connected) continue;
      this.send(p.id, {
        t: 'snap', tick: this.tickN, time: sim.t, ph: sim.phase, cd: Math.max(0, sim.countdown),
        b: sim.bikesView(p.slot), pu, tr, me: sim.meView(p.slot), ev, sd: sim.sudden, ch: sim.chaos?.name ?? null,
      });
    }
    if (this.tickN % 15 === 0) {
      const rows: [number, number, number, number, number, number][] = [];
      for (const sp of sim.players) {
        const rp = this.players.get(sp.id);
        rows.push([sp.slot, (rp?.score ?? 0) + sp.points, (rp?.kills ?? 0) + sp.kills, sp.alive ? 1 : 0, rp?.connected === false || !rp ? 0 : 1, rp?.ping ?? 0]);
      }
      for (const p of this.connectedHumans()) this.send(p.id, { t: 'board', rows });
    }

    if (this.phase === 'playing' && sim.phase === 'over') {
      this.overT += 1 / 30;
      if (this.overT > 1.6) this.endRound();
    } else if (this.phase === 'roundEnd' || this.phase === 'matchEnd') {
      this.timer -= 1 / 30;
      if (this.timer <= 0) {
        if (this.phase === 'matchEnd') this.backToLobby();
        else { this.round++; this.startRound(); }
      }
    }
    // abandoned match: everybody left
    if (this.isEmpty() && this.phase !== 'lobby') this.backToLobby();
  }

  private endRound() {
    const sim = this.sim!;
    const final = this.round >= this.settings.rounds;
    const standings: RoundEndMsg['standings'] = [];
    for (const sp of sim.players) {
      const rp = this.players.get(sp.id);
      if (rp) { rp.score += sp.points; rp.kills += sp.kills; }
      standings.push({ slot: sp.slot, name: sp.name, roundPts: sp.points, total: rp?.score ?? sp.points, kills: rp?.kills ?? sp.kills, bike: sp.bike, team: sp.team, time: sp.finish });
    }
    standings.sort((a, b) => b.total - a.total);
    const w = sim.winner ?? { slots: [], team: -1 };
    this.phase = final ? 'matchEnd' : 'roundEnd';
    this.timer = final ? 10 : 6;
    for (const p of this.connectedHumans()) {
      this.send(p.id, { t: 'roundEnd', round: this.round, rounds: this.settings.rounds, winners: w.slots, team: w.team, standings, final, next: this.timer });
    }
    this.broadcastLobby();
  }

  private backToLobby() {
    this.sim = null;
    this.phase = 'lobby';
    this.round = 0;
    for (const p of [...this.players.values()]) {
      if (p.bot || !p.connected) this.players.delete(p.id);
      else { p.ready = false; p.spectator = false; }
    }
    if (!this.players.get(this.hostId)) this.pickHost();
    this.broadcastLobby();
  }

  private lobbyHousekeeping() {
    // drop players that left the lobby for > 20s
    const t = this.now();
    for (const p of [...this.players.values()]) {
      if (!p.bot && !p.connected && t - p.dcAt > 20000) this.remove(p.id);
    }
  }

  lobbyView(): LobbyPlayerView[] {
    return [...this.players.values()].map((p) => ({
      id: p.id, slot: p.slot, name: p.name, bike: p.bike, team: p.team, ready: p.ready, connected: p.connected,
      host: p.id === this.hostId, bot: p.bot, score: p.score, kills: p.kills, ping: p.ping, spectator: p.spectator,
    }));
  }

  broadcastLobby() {
    const players = this.lobbyView();
    for (const p of this.connectedHumans()) {
      this.send(p.id, { t: 'lobby', code: this.code, phase: this.phase, hostId: this.hostId, settings: this.settings, players, round: this.round });
    }
  }
}

export function makeRoomCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
