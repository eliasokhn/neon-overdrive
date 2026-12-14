import type { MapId } from '../types';
import type { MapDef } from './geometry';
import { buildMegacity } from './megacity';
import { buildIndustrial } from './industrial';
import { buildOrbital } from './orbital';

const cache = new Map<MapId, MapDef>();

export function getMap(id: MapId): MapDef {
  let m = cache.get(id);
  if (!m) {
    m = id === 'industrial' ? buildIndustrial() : id === 'orbital' ? buildOrbital() : buildMegacity();
    cache.set(id, m);
  }
  return m;
}

export const MAP_ORDER: MapId[] = ['megacity', 'industrial', 'orbital'];
export const MAP_INFO: Record<MapId, { name: string; desc: string; color: string }> = {
  megacity: { name: 'NEON MEGACITY', desc: 'Elevated highways, rooftops and tight alleys.', color: '#ff2bd6' },
  industrial: { name: 'CYBER FOUNDRY', desc: 'Three levels of decks, lifts, conveyors and live hazards.', color: '#ff6a00' },
  orbital: { name: 'ORBITAL STATION', desc: 'Low gravity glass bridges over the void. Do not fall.', color: '#00f0ff' },
};

export * from './geometry';
