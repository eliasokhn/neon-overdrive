import type { PowerId, Rarity } from './types';

export interface PowerSpec {
  id: PowerId;
  name: string;
  desc: string;
  rarity: Rarity;
  color: number;
  duration: number;   // seconds (0 = instant)
  self: boolean;      // positive effect on the user
}

export const POWERS: Record<PowerId, PowerSpec> = {
  shield:   { id: 'shield',   name: 'SHIELD',         rarity: 'rare',      color: 0x34d6ff, duration: 10, self: true,  desc: 'Absorbs one trail hit, ram or debuff.' },
  speed:    { id: 'speed',    name: 'SUPER SPEED',    rarity: 'common',    color: 0xffd400, duration: 4,  self: true,  desc: 'Huge top speed and acceleration.' },
  infinite: { id: 'infinite', name: 'INFINITE TRAIL', rarity: 'rare',      color: 0x00ffa3, duration: 6,  self: true,  desc: 'No trail capacity limit for a while.' },
  freeze:   { id: 'freeze',   name: 'TRAIL FREEZE',   rarity: 'epic',      color: 0x9fe8ff, duration: 3.5, self: false, desc: 'Rivals stop emitting trails.' },
  slow:     { id: 'slow',     name: 'ENEMY SLOW',     rarity: 'epic',      color: 0x7a5cff, duration: 3,  self: false, desc: 'All rivals slowed to 65%.' },
  ghost:    { id: 'ghost',    name: 'GHOST MODE',     rarity: 'legendary', color: 0xf0f0ff, duration: 3,  self: true,  desc: 'Pass through trails and bikes.' },
  eraser:   { id: 'eraser',   name: 'TRAIL ERASER',   rarity: 'rare',      color: 0xff4fd8, duration: 0,  self: true,  desc: 'Deletes trails 35m ahead of you.' },
  emp:      { id: 'emp',      name: 'EMP BLAST',      rarity: 'epic',      color: 0x4d8bff, duration: 5,  self: false, desc: 'Nearby rivals lose shields, boost and items.' },
  teleport: { id: 'teleport', name: 'TELEPORT',       rarity: 'rare',      color: 0xb24dff, duration: 0,  self: true,  desc: 'Warp up to 24m forward.' },
  decoy:    { id: 'decoy',    name: 'DECOY',          rarity: 'common',    color: 0xff9a3d, duration: 7,  self: true,  desc: 'Spawn a holographic twin with a fake trail.' },
  magnet:   { id: 'magnet',   name: 'MAGNET',         rarity: 'common',    color: 0xff3d6e, duration: 7,  self: true,  desc: 'Pull nearby power-ups toward you.' },
  reverse:  { id: 'reverse',  name: 'REVERSE CONTROL',rarity: 'epic',      color: 0xff6a00, duration: 3,  self: false, desc: 'Rivals within 55m get reversed steering.' },
};

export const POWER_ORDER: PowerId[] = ['shield', 'speed', 'infinite', 'freeze', 'slow', 'ghost', 'eraser', 'emp', 'teleport', 'decoy', 'magnet', 'reverse'];

export const RARITY_WEIGHT: Record<Rarity, number> = { common: 48, rare: 32, epic: 15, legendary: 5 };
export const RARITY_COLOR: Record<Rarity, number> = { common: 0x3cf0c8, rare: 0x4d8bff, epic: 0xb44dff, legendary: 0xffb020 };

export const EMP_RADIUS = 45;
export const REVERSE_RADIUS = 55;
export const MAGNET_RADIUS = 60;
export const ERASER_LENGTH = 35;
export const ERASER_WIDTH = 12;
export const TELEPORT_DIST = 24;
