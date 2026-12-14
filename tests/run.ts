// Headless tests for the authoritative simulation (npm test).
import { GameSim } from '../src/shared/sim';
import { botInput, newBotMem } from '../src/shared/ai';
import { BIKE_ORDER, BIKES } from '../src/shared/bikes';
import { MAP_ORDER, getMap, groundAt, blockedAt } from '../src/shared/maps';
import { DEFAULT_SETTINGS, type ModeId } from '../src/shared/types';
import { stepBike, newBikeState } from '../src/shared/physics';
import { TrailWorld, TP_SOLID } from '../src/shared/trails';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) { failures++; console.log('  FAIL:', msg); } else console.log('  ok:', msg);
}

// 1. Trail collision basics
{
  console.log('trail collision');
  const w = new TrailWorld();
  for (let i = 0; i <= 10; i++) w.add(1, { x: i * 2, y: 0, z: 0, w: 0.4, h: 1.4, f: i ? TP_SOLID : 0 });
  check(w.hitTest(5, -3, 5, 3, 0, 0.5, 2, 3) !== null, 'crossing a trail hits');
  check(w.hitTest(5, -3, 5, 3, 2.0, 0.5, 2, 3) === null, 'jumping over (y=2.0) misses');
  check(w.hitTest(5, -3, 5, -1, 0, 0.5, 2, 3) === null, 'stopping short misses');
  check(w.hitTest(19.5, -1, 19.5, 1, 0, 0.5, 1, 3) === null, 'own fresh trail is skipped');
  check(w.hitTest(3, -1, 3, 1, 0, 0.5, 1, 3) !== null, 'own old trail kills');
  const erased = w.erase(0, 0, Math.PI / 2, 35, 12, 0, 5);
  check(erased.length > 0 && w.hitTest(5, -3, 5, 3, 0, 0.5, 2, 3) === null, 'eraser removes segments');
  const t = w.get(1); t.trim(6);
  check(t.length <= 6.01, 'trim respects capacity');
}

// 2. Spawns are valid on every map
for (const id of MAP_ORDER) {
  console.log(`map ${id}`);
  const m = getMap(id);
  let bad = 0;
  for (const s of m.spawns) {
    const g = groundAt(m, s.x, s.z, s.y + 3, 0);
    if (g.h === -Infinity || blockedAt(m, s.x, s.z, g.h, 1.0, 0)) bad++;
  }
  check(bad === 0, `${m.spawns.length} spawns valid (${bad} bad)`);
  let badPu = 0;
  for (const p of m.powerSpawns) { const g = groundAt(m, p.x, p.z, p.y + 3, 0); if (g.h === -Infinity) badPu++; }
  check(badPu === 0, `${m.powerSpawns.length} power spawns over ground (${badPu} bad)`);
  for (const c of m.checkpoints) {
    const g = groundAt(m, c.x, c.z, c.y + 3, 0);
    if (g.h === -Infinity) { check(false, `checkpoint at ${c.x},${c.z} has ground`); }
  }
  // physics: a bike driving straight from each spawn shouldn't produce NaN
  const st = newBikeState(m.spawns[0].x, 0, m.spawns[0].z, m.spawns[0].yaw);
  st.y = groundAt(m, st.x, st.z, 5, 0).h;
  for (let i = 0; i < 300; i++) stepBike(st, { seq: i, th: 1, st: 0.2, jump: i % 50 === 0, boost: true, power: false, ability: false }, BIKES.viper, { speed: 1, accel: 1, reverse: false, gravity: 1, frozen: false, noBoost: false }, m, i / 30);
  check(Number.isFinite(st.x) && Number.isFinite(st.y) && Number.isFinite(st.z), 'physics stays finite');
}

// 3. Full bot rounds on each map & mode
const modes: ModeId[] = ['lbs', 'team', 'chaos', 'trial'];
let totalPicks = 0;
for (const map of MAP_ORDER) for (const mode of modes) {
  const settings = { ...DEFAULT_SETTINGS, map, mode };
  const inits = Array.from({ length: 8 }, (_, i) => ({ id: `b${i}`, name: `B${i}`, bike: BIKE_ORDER[i], team: i % 2, bot: true, slot: i }));
  const sim = new GameSim(settings, inits, 1234);
  const mems = inits.map(() => newBotMem(0.8));
  const counts: Record<string, number> = {};
  let ticks = 0;
  const t0 = performance.now();
  while (sim.phase !== 'over' && ticks < 30 * 260) {
    for (const p of sim.players) if (p.alive) sim.pushInput(p.slot, botInput(sim, p, mems[p.slot]));
    sim.tick();
    for (const e of sim.drainEvents()) counts[e.k] = (counts[e.k] ?? 0) + 1;
    ticks++;
  }
  const ms = performance.now() - t0;
  const nan = sim.players.some((p) => !Number.isFinite(p.st.x) || !Number.isFinite(p.st.y));
  console.log(`${map}/${mode}: ${(ticks / 30).toFixed(1)}s sim in ${ms.toFixed(0)}ms (${(ms / ticks).toFixed(2)}ms/tick) events=${JSON.stringify(counts)}`);
  check(!nan, `${map}/${mode} no NaN`);
  if (mode !== 'trial') check((counts.elim ?? 0) > 0, `${map}/${mode} eliminations happen`);
  totalPicks += counts.pick ?? 0;
  check(sim.phase === 'over', `${map}/${mode} round ends`);
}

check(totalPicks > 5, `power-ups collected across rounds (${totalPicks})`);
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
