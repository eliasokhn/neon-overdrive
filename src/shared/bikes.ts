import type { BikeId } from './types';

export interface BikeSpec {
  id: BikeId;
  name: string;
  tagline: string;
  // handling (m/s, m/s^2, rad/s)
  maxSpeed: number;
  accel: number;
  turn: number;
  // body / collision profile (meters)
  radius: number;      // collision radius
  length: number;
  height: number;
  mass: number;        // used for bike-vs-bike resolution
  // trail
  trailWidth: number;
  trailHeight: number;
  trailCap: number;    // meters of live trail
  // special ability (Q)
  ability: { name: string; desc: string; cooldown: number; duration: number };
  passive?: string;
  powerDurationMult: number;
  // look & sound
  color: number;       // primary neon
  accent: number;      // secondary neon
  body: number;        // hull base colour
  engine: { base: number; wave: OscillatorType; detune: number; growl: number };
  style: number;       // model variant index
}

export const BIKES: Record<BikeId, BikeSpec> = {
  phantom: {
    id: 'phantom', name: 'PHANTOM', tagline: 'Blink and it is gone.',
    maxSpeed: 50, accel: 27, turn: 2.15,
    radius: 0.42, length: 2.0, height: 1.1, mass: 0.8,
    trailWidth: 0.24, trailHeight: 1.25, trailCap: 210,
    ability: { name: 'BLINK DASH', desc: 'Surge 12m forward, phasing through trails for an instant.', cooldown: 14, duration: 0.45 },
    passive: 'Tiny hitbox - squeezes through gaps.',
    powerDurationMult: 1,
    color: 0x00f0ff, accent: 0xffffff, body: 0x0d1424,
    engine: { base: 120, wave: 'sawtooth', detune: 9, growl: 0.25 }, style: 0,
  },
  titan: {
    id: 'titan', name: 'TITAN', tagline: 'An armored wall on wheels.',
    maxSpeed: 38, accel: 15, turn: 1.75,
    radius: 0.92, length: 2.9, height: 1.5, mass: 2.2,
    trailWidth: 1.0, trailHeight: 1.6, trailCap: 500,
    ability: { name: 'BULWARK', desc: 'Armor up: survive any bike-to-bike ram for 3s.', cooldown: 18, duration: 3 },
    passive: 'Heavy: wins collisions against lighter bikes.',
    powerDurationMult: 1,
    color: 0xff8a00, accent: 0xffd166, body: 0x1d1410,
    engine: { base: 55, wave: 'square', detune: 4, growl: 0.7 }, style: 1,
  },
  viper: {
    id: 'viper', name: 'VIPER', tagline: 'Turns on a credit chip.',
    maxSpeed: 43, accel: 23, turn: 3.0,
    radius: 0.55, length: 2.3, height: 1.2, mass: 1.0,
    trailWidth: 0.4, trailHeight: 1.4, trailCap: 300,
    ability: { name: 'SNAP TURN', desc: 'Instantly carve a 90 degree turn in your steer direction.', cooldown: 9, duration: 0 },
    powerDurationMult: 1,
    color: 0x39ff6a, accent: 0xb6ff00, body: 0x0b1a10,
    engine: { base: 95, wave: 'sawtooth', detune: 14, growl: 0.4 }, style: 2,
  },
  ghost: {
    id: 'ghost', name: 'GHOST', tagline: 'You never saw it coming.',
    maxSpeed: 43, accel: 22, turn: 2.3,
    radius: 0.55, length: 2.3, height: 1.2, mass: 1.0,
    trailWidth: 0.4, trailHeight: 1.4, trailCap: 300,
    ability: { name: 'CLOAK', desc: 'Your bike and name tag vanish for 4s (trail stays visible).', cooldown: 20, duration: 4 },
    passive: 'Power-ups last 35% longer.',
    powerDurationMult: 1.35,
    color: 0xd9e6ff, accent: 0x8fb3ff, body: 0x121626,
    engine: { base: 80, wave: 'triangle', detune: 20, growl: 0.15 }, style: 3,
  },
  pulse: {
    id: 'pulse', name: 'PULSE', tagline: 'Paint the arena shut.',
    maxSpeed: 41, accel: 21, turn: 2.2,
    radius: 0.6, length: 2.4, height: 1.25, mass: 1.15,
    trailWidth: 0.7, trailHeight: 1.45, trailCap: 330,
    ability: { name: 'WIDE WALL', desc: 'Triple trail width for 4s - perfect for blocking lanes.', cooldown: 16, duration: 4 },
    powerDurationMult: 1,
    color: 0xff2bd6, accent: 0xff7af0, body: 0x1c0d1d,
    engine: { base: 70, wave: 'square', detune: 25, growl: 0.35 }, style: 4,
  },
  nitro: {
    id: 'nitro', name: 'NITRO', tagline: 'Zero to plasma in a heartbeat.',
    maxSpeed: 47, accel: 36, turn: 2.0,
    radius: 0.55, length: 2.35, height: 1.2, mass: 1.0,
    trailWidth: 0.34, trailHeight: 1.35, trailCap: 230,
    ability: { name: 'OVERCHARGE', desc: 'Refill boost to 100% and surge forward.', cooldown: 18, duration: 2 },
    powerDurationMult: 1,
    color: 0xff3b30, accent: 0xffae00, body: 0x1e0c0b,
    engine: { base: 135, wave: 'sawtooth', detune: 5, growl: 0.55 }, style: 5,
  },
  juggernaut: {
    id: 'juggernaut', name: 'JUGGERNAUT', tagline: 'Builds walls nobody jumps.',
    maxSpeed: 37, accel: 14, turn: 1.6,
    radius: 1.0, length: 3.1, height: 1.6, mass: 2.6,
    trailWidth: 0.85, trailHeight: 1.75, trailCap: 600,
    ability: { name: 'BASTION', desc: 'Trail height x2.4 for 5s - impossible to jump over.', cooldown: 18, duration: 5 },
    passive: 'Heaviest bike: wins almost every ram.',
    powerDurationMult: 1,
    color: 0xffe100, accent: 0xff6a00, body: 0x1a1608,
    engine: { base: 45, wave: 'sawtooth', detune: 3, growl: 0.9 }, style: 6,
  },
  spectre: {
    id: 'spectre', name: 'SPECTRE', tagline: 'Balanced. Silent. Lethal.',
    maxSpeed: 43, accel: 23, turn: 2.35,
    radius: 0.55, length: 2.3, height: 1.2, mass: 1.05,
    trailWidth: 0.45, trailHeight: 1.4, trailCap: 320,
    ability: { name: 'SHADOW TRAIL', desc: 'Your trail turns near-invisible to rivals for 5s.', cooldown: 18, duration: 5 },
    powerDurationMult: 1,
    color: 0x9d4dff, accent: 0x00f0ff, body: 0x140d22,
    engine: { base: 88, wave: 'triangle', detune: 11, growl: 0.45 }, style: 7,
  },
};

export const BIKE_ORDER: BikeId[] = ['phantom', 'titan', 'viper', 'ghost', 'pulse', 'nitro', 'juggernaut', 'spectre'];

/** Normalised 0..1 stats for the garage bars. */
export function bikeStatBars(b: BikeSpec) {
  const n = (v: number, lo: number, hi: number) => Math.max(0.06, Math.min(1, (v - lo) / (hi - lo)));
  return [
    { label: 'TOP SPEED', v: n(b.maxSpeed, 30, 52) },
    { label: 'ACCELERATION', v: n(b.accel, 10, 38) },
    { label: 'HANDLING', v: n(b.turn, 1.3, 3.1) },
    { label: 'TRAIL CAPACITY', v: n(b.trailCap, 150, 620) },
    { label: 'TRAIL WIDTH', v: n(b.trailWidth, 0.15, 1.05) },
    { label: 'ARMOR / MASS', v: n(b.mass, 0.6, 2.7) },
    { label: 'AGILITY (SIZE)', v: n(1.1 - b.radius, 0, 0.75) },
  ];
}

export const TEAM_COLORS = [0x00e5ff, 0xff7b00];
export const TEAM_NAMES = ['CYAN SQUAD', 'BLAZE SQUAD'];
