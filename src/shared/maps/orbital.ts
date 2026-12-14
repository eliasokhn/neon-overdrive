import { MapBuilder, type MapDef } from './geometry';

export function buildOrbital(): MapDef {
  const b = new MapBuilder();
  const bounds = { minX: -260, maxX: 260, minZ: -260, maxZ: 260 };

  // --- Central hub + elevated spire (drive underneath it)
  b.platform(0, 0, 80, 80, 0, { thick: 3, style: 'hub' });
  b.platform(0, 0, 30, 30, 9, { thick: 1.5, style: 'spire' });
  b.rampFrom(0, -39, 0, 24, 12, 0, 9, { thick: 0.8, style: 'ramp' });
  b.rampFrom(0, 39, Math.PI, 24, 12, 0, 9, { thick: 0.8, style: 'ramp' });
  // spire kickers fire riders down the east / west bridges
  b.link(8, 0, 9, 15, 0, 11.4, 9, { thick: 1, style: 'kicker' });
  b.link(-8, 0, 9, -15, 0, 11.4, 9, { thick: 1, style: 'kicker' });

  // --- Four satellites at different altitudes
  b.platform(0, 150, 60, 60, 0, { thick: 3, style: 'satellite' });     // N
  b.platform(150, 0, 60, 60, 12, { thick: 3, style: 'satellite' });    // E (high)
  b.platform(0, -150, 60, 60, -10, { thick: 3, style: 'satellite' });  // S (low)
  b.platform(-150, 0, 60, 60, 0, { thick: 3, style: 'satellite' });    // W (jump gap)

  // Transparent bridges from the hub
  b.link(0, 39, 0, 0, 121, 0, 12, { style: 'glassbridge' });
  b.link(39, 0, 0, 121, 0, 12, 12, { style: 'glassbridge' });
  b.link(0, -39, 0, 0, -121, -10, 12, { style: 'glassbridge' });
  b.link(-39, 0, 0, -84, 0, 0, 12, { style: 'glassbridge' });
  b.link(-80, 0, 0, -90, 0, 2.6, 10, { thick: 1, style: 'kicker' }); // gap jump to W
  b.boost(-70, 0, 0, -Math.PI / 2, 10, 10);
  b.boost(0, 0, 80, 0, 10, 12);
  b.boost(0, -5, -80, Math.PI, 10, 12);

  // --- Corner platforms forming an outer ring of glass bridges
  b.platform(110, 110, 36, 36, 6, { thick: 2, style: 'floater' });   // NE
  b.platform(110, -110, 36, 36, 4, { thick: 2, style: 'floater' });  // SE
  b.platform(-110, -110, 36, 36, -4, { thick: 2, style: 'floater' }); // SW
  b.platform(-110, 110, 36, 36, 16, { thick: 2, style: 'floater' }); // NW (high perch)
  const L = (ax: number, az: number, ay: number, bx: number, bz: number, by: number) => b.link(ax, az, ay, bx, bz, by, 10, { style: 'glassbridge' });
  L(28, 140, 0, 94, 112, 6);
  L(112, 94, 6, 136, 28, 12);
  L(136, -28, 12, 112, -94, 4);
  L(94, -112, 4, 28, -140, -10);
  L(-28, -140, -10, -94, -112, -4);
  L(-112, -94, -4, -136, -28, 0);
  L(-136, 28, 0, -112, 94, 16);
  L(-94, 112, 16, -28, 140, 0);
  // NW perch launches back to the hub
  b.link(-104, 104, 16, -97, 97, 18.2, 9, { thick: 1, style: 'kicker' });

  // Low guard rails on the outer edges (gaps left for bridges)
  const rail = (x: number, z: number, w: number, d: number, top: number) => b.wall(x, z, w, d, top + 1.3, { thick: 4, style: 'rail' });
  for (const s of [-1, 1]) {
    rail(s * 24, 40.5, 32, 1, 0); rail(s * 24, -40.5, 32, 1, 0); rail(40.5, s * 24, 1, 32, 0); rail(-40.5, s * 24, 1, 32, 0);
  }
  rail(0, 180.5, 60, 1, 0); rail(180.5, 0, 1, 60, 12); rail(0, -180.5, 60, 1, -10); rail(-180.5, 0, 1, 60, 0);

  // Hazards on the satellites
  b.hazard(0, -150, 18, 18, -10, 6, 0.45, 0);
  b.hazard(-166, 0, 10, 40, 0, 5, 0.4, 2);
  b.hazard(150, 0, 40, 10, 12, 7, 0.35, 1);

  b.spawnRing(0, 0, 27, 12, 0, Math.PI / 12);

  for (const [x, y, z] of [
    [0, 0, 150], [15, 0, 165], [150, 12, 0], [150, 12, -20], [0, -10, -150], [-15, -10, -165], [-150, 0, 0], [-160, 0, 20],
    [110, 6, 110], [110, 4, -110], [-110, -4, -110], [-110, 16, 110], [0, 9, 0], [0, 0, 70], [70, 6, 0], [0, -5, -70],
    [-60, 0, 0], [20, 0, -20], [-20, 0, 20],
  ]) b.power(x, y, z);

  b.cp(0, 0, 150, 0);
  b.cp(110, 6, 110, Math.PI / 2);
  b.cp(150, 12, 0, Math.PI);
  b.cp(0, -10, -150, -Math.PI / 2);
  b.cp(-150, 0, 0, 0);
  b.cp(-110, 16, 110, Math.PI / 2);

  b.decor.push({ t: 'planet', x: -900, y: -250, z: -1400, r: 620, color: 0x3a6bff, ring: true });
  b.decor.push({ t: 'planet', x: 1100, y: 300, z: 600, r: 160, color: 0xff6a3a, ring: false });
  b.decor.push({ t: 'asteroids', count: 160, r: 520 });
  b.decor.push({ t: 'ringgate', x: 0, y: 0, z: 80, r: 11, yaw: 0, color: 0x00f0ff });
  b.decor.push({ t: 'ringgate', x: 80, y: 6, z: 0, r: 11, yaw: Math.PI / 2, color: 0xff2bd6 });
  b.decor.push({ t: 'ringgate', x: 0, y: -5, z: -80, r: 11, yaw: 0, color: 0xffb020 });
  b.decor.push({ t: 'ringgate', x: -62, y: 0, z: 0, r: 11, yaw: Math.PI / 2, color: 0x9d4dff });
  b.decor.push({ t: 'flyers', y: 40, r: 230, count: 10 });

  return {
    id: 'orbital', name: 'ORBITAL STATION', subtitle: 'Low gravity, glass bridges and a long way down',
    theme: { sky: 0x050616, skyTop: 0x000004, fog: 0x070a22, fogDensity: 0.0016, ambient: 0x5060a0, sun: 0xffffff, floor: 0x0f1428, grid: 0x00f0ff, neon: [0x00f0ff, 0x9d4dff, 0xffb020, 0xff2bd6] },
    bounds, wallHeight: 0, killY: -45, gravity: 0.7, hasFloor: false,
    surfaces: b.surfaces, jumpPads: b.jumpPads, boostPads: b.boostPads, hazards: b.hazards,
    spawns: b.spawns, powerSpawns: b.powerSpawns, checkpoints: b.checkpoints, decor: b.decor,
  };
}
