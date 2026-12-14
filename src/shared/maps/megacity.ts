import { MapBuilder, type MapDef } from './geometry';

const HW = 9;  // elevated highway height
const RT = 14; // corner rooftops

export function buildMegacity(): MapDef {
  const b = new MapBuilder();
  const bounds = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
  b.floor(0, 0, 400, 400, 0, { style: 'street' });
  b.boundaryWalls(bounds, 26);

  // --- Central plaza stage with four access ramps + jump pad
  b.block(0, 0, 36, 36, 3, { style: 'stage' });
  b.rampFrom(0, -34, 0, 16, 14, 0, 3, { thick: Infinity, style: 'ramp' });
  b.rampFrom(0, 34, Math.PI, 16, 14, 0, 3, { thick: Infinity, style: 'ramp' });
  b.rampFrom(-34, 0, Math.PI / 2, 16, 14, 0, 3, { thick: Infinity, style: 'ramp' });
  b.rampFrom(34, 0, -Math.PI / 2, 16, 14, 0, 3, { thick: Infinity, style: 'ramp' });
  b.jump(0, 3, 0, 19, 3.5);

  // Diagonal kicker ramps in the plaza (stunt launches)
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const x = sx * 42, z = sz * 42;
    const yaw = Math.atan2(sx, sz);
    b.rampFrom(x - Math.sin(yaw) * 5, z - Math.cos(yaw) * 5, yaw, 9, 9, 0, 2.8, { thick: Infinity, style: 'kicker' });
  }

  // --- Elevated highway square ring (drive on top or underneath)
  b.platform(0, 130, 280, 18, HW, { style: 'highway' });
  b.platform(0, -130, 280, 18, HW, { style: 'highway' });
  b.platform(130, 0, 18, 244, HW, { style: 'highway' });
  b.platform(-130, 0, 18, 244, HW, { style: 'highway' });
  // highway on-ramps from the plaza side
  b.rampFrom(-20, -95, Math.PI, 26, 14, 0, HW, { style: 'ramp' });
  b.rampFrom(20, 95, 0, 26, 14, 0, HW, { style: 'ramp' });
  b.rampFrom(95, -20, Math.PI / 2, 26, 14, 0, HW, { style: 'ramp' });
  b.rampFrom(-95, 20, -Math.PI / 2, 26, 14, 0, HW, { style: 'ramp' });
  // outer-side ramps
  b.rampFrom(60, -165, 0, 26, 14, 0, HW, { style: 'ramp' });
  b.rampFrom(-60, 165, Math.PI, 26, 14, 0, HW, { style: 'ramp' });
  b.rampFrom(-165, -60, Math.PI / 2, 26, 14, 0, HW, { style: 'ramp' });
  b.rampFrom(165, 60, -Math.PI / 2, 26, 14, 0, HW, { style: 'ramp' });
  // boost strips on the highway
  b.boost(0, HW, 130, Math.PI / 2, 10, 14);
  b.boost(0, HW, -130, -Math.PI / 2, 10, 14);
  b.boost(130, HW, 0, Math.PI, 10, 14);
  b.boost(-130, HW, 0, 0, 10, 14);

  // --- Corner rooftops connected to the highway corners
  const corners: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (const [sx, sz] of corners) {
    b.block(sx * 170, sz * 170, 40, 40, RT, { style: 'rooftop' });
    // diagonal ramp from the highway corner up to the rooftop
    b.link(sx * 134, sz * 134, HW, sx * 151, sz * 151, RT, 12, { thick: 1.2, style: 'ramp' });
    // rooftop kicker back toward the arena (big air over the highway)
    b.link(sx * 160, sz * 160, RT, sx * 153, sz * 153, RT + 2.4, 8, { thick: Infinity, style: 'kicker' });
    b.power(sx * 172, RT, sz * 172);
  }

  // --- City blocks inside the ring: towers forming alleys + mid-rise rooftops
  for (const [qx, qz] of corners) {
    b.block(qx * 82, qz * 52, 24, 20, 44, { style: 'tower', color: 0x1a2340 });
    b.block(qx * 52, qz * 86, 20, 24, 36, { style: 'tower', color: 0x221a40 });
    // mid-rise drivable rooftop with ramp
    b.block(qx * 96, qz * 96, 22, 22, 6, { style: 'rooftop' });
    b.rampFrom(qx * 96, qz * 72, qz > 0 ? 0 : Math.PI, 13, 12, 0, 6, { thick: Infinity, style: 'ramp' });
    b.jump(qx * 96, 6, qz * 96, 17);
    // street jump pads in alleys
    b.jump(qx * 66, 0, qz * 68, 15);
  }

  // Narrow passages near the outer walls (outside the ring)
  for (const s of [-1, 1]) {
    b.block(s * 100, 175, 30, 24, 30, { style: 'tower', color: 0x2a1640 });
    b.block(s * 100, -175, 30, 24, 30, { style: 'tower', color: 0x16284a });
    b.block(175, s * 100, 24, 30, 30, { style: 'tower', color: 0x2a1640 });
    b.block(-175, s * 100, 24, 30, 30, { style: 'tower', color: 0x16284a });
  }

  // Spawns on a ring around the plaza, facing tangentially
  b.spawnRing(0, 0, 72, 12);

  // Power-up locations (spread across all layers)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    b.power(Math.sin(a) * 30, 0, Math.cos(a) * 30);
  }
  b.power(0, 3, 10); b.power(0, 3, -10);
  for (const p of [-90, -30, 30, 90]) { b.power(p, HW, 130); b.power(p, HW, -130); b.power(130, HW, p); b.power(-130, HW, p); }
  for (const [qx, qz] of corners) { b.power(qx * 96, 6, qz * 96); b.power(qx * 30, 0, qz * 110); b.power(qx * 110, 0, qz * 25); b.power(qx * 150, 0, qz * 112); }

  // Time trial route
  b.cp(0, 0, -70, Math.PI);
  b.cp(60, HW, -130, Math.PI / 2);
  b.cp(130, HW, 0, 0);
  b.cp(170, RT, 170, Math.PI / 4, 14);
  b.cp(0, HW, 130, -Math.PI / 2);
  b.cp(-70, 0, 0, Math.PI);

  // Decor: skyline outside the arena, billboards, flying traffic
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 240 + rnd() * 260;
    const w = 20 + rnd() * 40;
    b.decor.push({ t: 'tower', x: Math.sin(a) * r, z: Math.cos(a) * r, w, d: 20 + rnd() * 40, h: 60 + rnd() * 220, color: [0x101830, 0x1a1036, 0x0c2030][i % 3], seed: i });
  }
  const signs = ['OVERDRIVE', 'NEON', 'HYPER//CORE', 'SYNTH', 'VOLT', 'NOVA-7', 'DRIVE OR DIE', 'KIRA'];
  const colors = [0xff2bd6, 0x00f0ff, 0xffb020, 0x9d4dff];
  for (const [qx, qz] of corners) {
    b.decor.push({ t: 'billboard', x: qx * 82, y: 30, z: qz * 52 - qz * 10.3, w: 18, h: 9, yaw: qz > 0 ? Math.PI : 0, text: signs[(qx + 1) + (qz + 1) / 2], color: colors[(qx + 1) / 2 + qz + 1 & 3] });
    b.decor.push({ t: 'billboard', x: qx * 52 - qx * 10.3, y: 26, z: qz * 86, w: 16, h: 8, yaw: qx > 0 ? -Math.PI / 2 : Math.PI / 2, text: signs[4 + ((qx + 1) + (qz + 1) / 2)], color: colors[(qz + 3) / 2 & 3] });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.decor.push({ t: 'billboard', x: Math.sin(a) * 215, y: 40 + (i % 3) * 14, z: Math.cos(a) * 215, w: 30, h: 14, yaw: a + Math.PI, text: signs[i], color: colors[i % 4] });
  }
  b.decor.push({ t: 'flyers', y: 55, r: 170, count: 18 });
  b.decor.push({ t: 'flyers', y: 85, r: 260, count: 14 });

  return {
    id: 'megacity', name: 'NEON MEGACITY', subtitle: 'Rooftops, highways and alleys of a city that never sleeps',
    theme: { sky: 0x0a0524, skyTop: 0x02010a, fog: 0x1a0b3a, fogDensity: 0.0042, ambient: 0x4a3a8a, sun: 0xb9a0ff, floor: 0x0b0c1c, grid: 0xff2bd6, neon: [0xff2bd6, 0x00f0ff, 0xffb020, 0x9d4dff] },
    bounds, wallHeight: 26, killY: -30, gravity: 1, hasFloor: true,
    surfaces: b.surfaces, jumpPads: b.jumpPads, boostPads: b.boostPads, hazards: b.hazards,
    spawns: b.spawns, powerSpawns: b.powerSpawns, checkpoints: b.checkpoints, decor: b.decor,
  };
}
