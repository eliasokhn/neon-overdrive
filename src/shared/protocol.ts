import type { BikeId, MatchSettings } from './types';
import type { SimEvent } from './sim';

export interface LobbyPlayerView {
  id: string; slot: number; name: string; bike: BikeId; team: number;
  ready: boolean; connected: boolean; host: boolean; bot: boolean;
  score: number; kills: number; ping: number; spectator: boolean;
}

export interface LobbyMsg {
  t: 'lobby';
  code: string;
  phase: 'lobby' | 'playing' | 'roundEnd' | 'matchEnd';
  hostId: string;
  settings: MatchSettings;
  players: LobbyPlayerView[];
  round: number;
}

export interface StartMsg {
  t: 'start';
  round: number;
  rounds: number;
  settings: MatchSettings;
  seed: number;
  slots: { slot: number; id: string; name: string; bike: BikeId; team: number; bot: boolean; active: boolean }[];
  trails: (number | number[])[][];
  time: number;
}

export interface MeView {
  alive: boolean; active: boolean; held: string | null; fx: [string, number, number][];
  cd: number; cdMax: number; trailLen: number; cap: number; points: number; kills: number; mult: number;
  ack: number; st: number[]; mods: number[]; cp: number; lap: number; finish: number | null;
}

export interface SnapMsg {
  t: 'snap';
  tick: number;
  time: number;
  ph: 'countdown' | 'play' | 'over';
  cd: number;
  b: number[][];
  pu: number[][];
  tr: (number | number[])[][];
  me: MeView | null;
  ev: SimEvent[];
  sd: boolean;
  ch: string | null;
}

export interface BoardMsg { t: 'board'; rows: [number, number, number, number, number, number][] } // slot, score, kills, alive, connected, ping

export interface RoundEndMsg {
  t: 'roundEnd';
  round: number;
  rounds: number;
  winners: number[];
  team: number;
  standings: { slot: number; name: string; roundPts: number; total: number; kills: number; bike: BikeId; team: number; time: number | null }[];
  final: boolean;
  next: number;
}

export type ServerMsg =
  | { t: 'welcome'; id: string; slot: number; token: string; code: string }
  | LobbyMsg | StartMsg | SnapMsg | BoardMsg | RoundEndMsg
  | { t: 'error'; msg: string }
  | { t: 'toast'; msg: string }
  | { t: 'pong'; ts: number };

export type ClientMsg =
  | { t: 'join'; code?: string; create?: boolean; quick?: boolean; isPublic?: boolean; name: string; bike: BikeId; token?: string }
  | { t: 'bike'; bike: BikeId }
  | { t: 'name'; name: string }
  | { t: 'team'; team: number }
  | { t: 'ready'; v: boolean }
  | { t: 'settings'; s: Partial<MatchSettings> }
  | { t: 'start' }
  | { t: 'input'; f: number[] } // [seq, th, st, bits]
  | { t: 'ping'; ts: number; rtt?: number }
  | { t: 'leave' };

export const IN_JUMP = 1, IN_BOOST = 2, IN_POWER = 4, IN_ABILITY = 8;
