// Core shared types used by both the authoritative server and the client.

export type BikeId =
  | 'phantom' | 'titan' | 'viper' | 'ghost'
  | 'pulse' | 'nitro' | 'juggernaut' | 'spectre';

export type MapId = 'megacity' | 'industrial' | 'orbital';
export type ModeId = 'lbs' | 'team' | 'trial' | 'chaos';

export type PowerId =
  | 'shield' | 'speed' | 'infinite' | 'freeze' | 'slow' | 'ghost'
  | 'eraser' | 'emp' | 'teleport' | 'decoy' | 'magnet' | 'reverse';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface MatchSettings {
  map: MapId;
  mode: ModeId;
  rounds: number;        // rounds per match
  powerupRate: number;   // 0 = off, 1 = normal, up to 3
  speedMult: number;     // global speed multiplier (custom rules)
  trailMult: number;     // global trail capacity multiplier
  isPublic: boolean;
  bots: number;          // optional AI fill (clearly labelled BOT). 0 by default online.
}

export const DEFAULT_SETTINGS: MatchSettings = {
  map: 'megacity',
  mode: 'lbs',
  rounds: 3,
  powerupRate: 1,
  speedMult: 1,
  trailMult: 1,
  isPublic: false,
  bots: 0,
};

/** One fixed-tick worth of player input. */
export interface InputFrame {
  seq: number;
  th: number;   // throttle -1..1 (negative = brake / reverse)
  st: number;   // steer -1..1 (+1 = right)
  jump: boolean;
  boost: boolean;
  power: boolean;   // E
  ability: boolean; // Q
}

export const EMPTY_INPUT: InputFrame = { seq: 0, th: 0, st: 0, jump: false, boost: false, power: false, ability: false };

/** Modifiers applied to bike physics this tick (computed by the sim from effects). */
export interface PhysMods {
  speed: number;
  accel: number;
  reverse: boolean;
  gravity: number;
  frozen: boolean;     // countdown lock
  noBoost: boolean;    // EMP
}

export const DEFAULT_MODS: PhysMods = { speed: 1, accel: 1, reverse: false, gravity: 1, frozen: false, noBoost: false };
