import { MapBuilder, type MapDef } from './geometry';

const DECK = 10;   // mezzanine deck height
const TOWER = 20;  // central tower top

export function buildIndustrial(): MapDef {
  const b = new MapBuilder();
  const bounds = { minX: -180, maxX: 180, minZ: -180, maxZ: 180 };
  b.floor(0, 0, 360, 360, 0, { style: 'metal' });
  b.boundaryWalls(bounds, 28);

  // --- Two big mezzanine decks (drive on top, or through the tunnel underneath)
  b.platform(-115, 0, 90, 160, DECK, { thick: 1.5, style: 'deck' });
  b.platform(115, 0, 90, 160, DECK, { thick: 1.5, style: 'deck' });
  // support pillars under the decks (narrow tunnel shortcuts between them)
  for (const sx of [-1, 1]) {
    for (const z of [-55, -5, 45]) b.block(sx * 115, z, 6, 6, DECK - 1.5, { style: 'pillar' });
    b.boost(sx * 115, 0, 20, 0, 8, 12);           // hidden tunnel boost pads
    b.boost(sx * 115, 0, -30, Math.PI, 8, 12);
    b.hazard(sx * 145, 0, 14, 40, 0, 5, 0.4, sx > 0 ? 0 : 2.5, 3); // tunnel hazard gates
  }

  // --- Bridges across the central hall at deck height
  b.platform(0, -50, 140, 12, DECK, { style: 'bridge' });
  b.platform(0, 50, 140, 12, DECK, { style: 'bridge' });

  // --- Central tower (third level) with ramps from both bridges
  b.block(0, 0, 26, 26, TOWER, { style: 'tower' });
  b.rampFrom(0, 44, Math.PI, 31, 12, DECK, TOWER, { thick: 1.2, style: 'ramp' });
  b.rampFrom(0, -44, 0, 31, 12, DECK, TOWER, { thick: 1.2, style: 'ramp' });
  // tower kickers launch riders onto the decks
  b.rampFrom(5, 0, Math.PI / 2, 8, 10, TOWER, TOWER + 2.6, { thick: Infinity, style: 'kicker' });
  b.rampFrom(-5, 0, -Math.PI / 2, 8, 10, TOWER, TOWER + 2.6, { thick: Infinity, style: 'kicker' });

  // --- Ground ramps from the hall up to the decks
  for (const sx of [-1, 1]) {
    for (const z of [-25, 25]) {
      b.rampFrom(sx * 40, z, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 30, 12, 0, DECK, { thick: 1.2, style: 'ramp' });
    }
    // back ramps (from the outer corridors)
    b.rampFrom(sx * 140, -112, 0, 32, 12, 0, DECK, { thick: 1.2, style: 'ramp' });
    b.rampFrom(sx * 90, 112, Math.PI, 32, 12, 0, DECK, { thick: 1.2, style: 'ramp' });
  }

  // --- Moving platforms: elevators beside the bridges + a shuttle between decks
  b.platform(0, -63, 14, 14, 5, { thick: 1, style: 'elevator', move: { ax: 'y', amp: 5, period: 9, phase: 0 } });
  b.platform(0, 63, 14, 14, 5, { thick: 1, style: 'elevator', move: { ax: 'y', amp: 5, period: 9, phase: Math.PI } });
  b.platform(-55, 0, 12, 14, DECK, { thick: 1, style: 'shuttle', move: { ax: 'z', amp: 37, period: 12, phase: 0 } });
  b.platform(55, 0, 12, 14, DECK, { thick: 1, style: 'shuttle', move: { ax: 'z', amp: 37, period: 12, phase: Math.PI } });

  // --- Conveyor belts on the hall floor
  b.floor(-30, 0, 10, 70, 0.05, { thick: 0.5, style: 'conveyor', conveyor: [0, 14] });
  b.floor(30, 0, 10, 70, 0.05, { thick: 0.5, style: 'conveyor', conveyor: [0, -14] });
  b.floor(0, -120, 70, 10, 0.05, { thick: 0.5, style: 'conveyor', conveyor: [16, 0] });
  b.floor(0, 120, 70, 10, 0.05, { thick: 0.5, style: 'conveyor', conveyor: [-16, 0] });

  // --- Hazardous energy zones (pulse on/off)
  b.hazard(0, -88, 70, 8, 0, 5, 0.45, 0);
  b.hazard(0, 88, 70, 8, 0, 5, 0.45, 2.5);
  b.hazard(-55, -140, 20, 20, 0, 6, 0.5, 1);
  b.hazard(55, 140, 20, 20, 0, 6, 0.5, 4);

  // --- Machinery blocks in the outer yards, forming narrow passages + kickers
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.block(sx * 115, sz * 140, 36, 22, 8, { style: 'machine' });
    b.rampFrom(sx * 115 - sx * 32, sz * 140, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 14, 10, 0, 8, { thick: Infinity, style: 'ramp' });
    b.block(sx * 160, sz * 100, 16, 14, 14, { style: 'machine' });
    b.jump(sx * 60, 0, sz * 162, 16);
  }

  b.spawnRing(0, 0, 50, 12, 0, Math.PI / 12);

  // power-ups across all three levels
  for (const [x, z] of [[-55, -110], [55, -110], [-55, 110], [55, 110], [-30, -60], [30, 60], [60, 0], [-60, 0], [0, -150], [0, 150], [-160, 0], [160, 0]]) b.power(x, 0, z);
  for (const [x, z] of [[-115, -60], [-115, 60], [115, -60], [115, 60], [-130, 0], [130, 0], [-40, -50], [40, 50]]) b.power(x, DECK, z);
  b.power(0, TOWER, 0); b.power(8, TOWER, 8);

  // Time trial route
  b.cp(0, 0, -120, Math.PI / 2);
  b.cp(140, DECK, -40, 0);
  b.cp(40, DECK, 50, -Math.PI / 2);
  b.cp(0, TOWER, 0, Math.PI, 10);
  b.cp(-115, DECK, 0, Math.PI);
  b.cp(-60, 0, 150, Math.PI / 2);

  // Decor: turbines, pipes, smokestacks
  b.decor.push({ t: 'turbine', x: 0, y: 32, z: 186, r: 26, yaw: Math.PI, speed: 1.2 });
  b.decor.push({ t: 'turbine', x: 0, y: 32, z: -186, r: 26, yaw: 0, speed: -1.0 });
  b.decor.push({ t: 'turbine', x: 186, y: 30, z: 0, r: 22, yaw: -Math.PI / 2, speed: 1.6 });
  b.decor.push({ t: 'turbine', x: -186, y: 30, z: 0, r: 22, yaw: Math.PI / 2, speed: -1.4 });
  for (let i = 0; i < 6; i++) {
    b.decor.push({ t: 'pipe', x: -150 + i * 60, y: 34 + (i % 2) * 6, z: 0, len: 360, r: 1.6 + (i % 3) * 0.5, yaw: 0, color: [0xff6a00, 0x00f0ff, 0x9d4dff][i % 3] });
  }
  b.decor.push({ t: 'pipe', x: 0, y: 40, z: -100, len: 360, r: 2.2, yaw: Math.PI / 2, color: 0xffb020 });
  b.decor.push({ t: 'pipe', x: 0, y: 40, z: 100, len: 360, r: 2.2, yaw: Math.PI / 2, color: 0xffb020 });
  for (const [x, z] of [[-230, -230], [230, -230], [-230, 230], [230, 230], [-260, 40], [260, -40]]) {
    b.decor.push({ t: 'smokestack', x, z, h: 120, r: 9 });
  }
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 50; i++) {
    const a = rnd() * Math.PI * 2, r = 220 + rnd() * 200;
    b.decor.push({ t: 'tower', x: Math.sin(a) * r, z: Math.cos(a) * r, w: 30 + rnd() * 50, d: 30 + rnd() * 50, h: 40 + rnd() * 90, color: 0x1a1410, seed: i + 100 });
  }
  b.decor.push({ t: 'billboard', x: -110, y: 22, z: -181, w: 40, h: 10, yaw: 0, text: 'FOUNDRY-9', color: 0xff6a00 });
  b.decor.push({ t: 'billboard', x: 110, y: 22, z: 181, w: 40, h: 10, yaw: Math.PI, text: 'DANGER // HIGH VOLTAGE', color: 0xffe100 });

  return {
    id: 'industrial', name: 'CYBER FOUNDRY', subtitle: 'Industrial complex: decks, lifts, conveyors and live wires',
    theme: { sky: 0x1a0c06, skyTop: 0x050202, fog: 0x2a1408, fogDensity: 0.0048, ambient: 0x6a4630, sun: 0xffb070, floor: 0x15110e, grid: 0xff6a00, neon: [0xff6a00, 0x00f0ff, 0xffe100, 0x9d4dff] },
    bounds, wallHeight: 28, killY: -30, gravity: 1, hasFloor: true,
    surfaces: b.surfaces, jumpPads: b.jumpPads, boostPads: b.boostPads, hazards: b.hazards,
    spawns: b.spawns, powerSpawns: b.powerSpawns, checkpoints: b.checkpoints, decor: b.decor,
  };
}
