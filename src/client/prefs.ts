import type { BikeId } from '../shared/types';

export interface Prefs {
  name: string;
  bike: BikeId;
  quality: 'low' | 'medium' | 'high';
  master: number;
  music: number;
  sfx: number;
  shake: boolean;
  motionBlur: boolean;
  fov: number;
  showFps: boolean;
}

const ADJ = ['Neon', 'Turbo', 'Hyper', 'Volt', 'Cyber', 'Laser', 'Pixel', 'Nova', 'Glitch', 'Quantum', 'Photon', 'Static'];
const NOUN = ['Fox', 'Rider', 'Viper', 'Comet', 'Ghost', 'Falcon', 'Wolf', 'Drifter', 'Raven', 'Tiger', 'Spark', 'Nomad'];

export function guestName() {
  return `${ADJ[Math.floor(Math.random() * ADJ.length)]}${NOUN[Math.floor(Math.random() * NOUN.length)]}${Math.floor(Math.random() * 90 + 10)}`;
}

const KEY = 'neon-overdrive-prefs-v1';

function load(): Prefs {
  const def: Prefs = { name: guestName(), bike: 'viper', quality: 'high', master: 0.8, music: 0.55, sfx: 0.85, shake: true, motionBlur: true, fov: 72, showFps: false };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...def, ...JSON.parse(raw) };
  } catch { /* private mode */ }
  // pick a sensible default quality for weaker devices
  if ((navigator.hardwareConcurrency ?? 8) <= 4) def.quality = 'medium';
  return def;
}

export const prefs: Prefs = load();

export function savePrefs() {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}
