// End-to-end multiplayer test against a running server:
//   PORT=3001 node dist/server.js   then   npx tsx tests/multiplayer.ts ws://localhost:3001/ws
// Creates a room with client A, joins B and C by code, starts a match, drives,
// and checks that every client sees the same authoritative bikes/trails/eliminations.
import WebSocket from 'ws';
import type { ServerMsg, ClientMsg } from '../src/shared/protocol';

const URL = process.argv[2] || 'ws://localhost:3001/ws';
let failures = 0;
const check = (c: boolean, m: string) => { console.log(c ? '  ok:' : '  FAIL:', m); if (!c) failures++; };

class Client {
  ws: WebSocket; msgs: ServerMsg[] = []; id = ''; slot = -1; code = ''; token = '';
  snaps = 0; lastSnap: Extract<ServerMsg, { t: 'snap' }> | null = null; elims: number[] = []; trailPts = 0; seq = 1;
  private opened: Promise<void>;
  constructor(public name: string) { this.ws = new WebSocket(URL); this.opened = new Promise<void>((r) => this.ws.on('open', () => r())); }
  open() { return this.opened; }
  listen() {
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      this.msgs.push(m);
      if (m.t === 'welcome') { this.id = m.id; this.slot = m.slot; this.code = m.code; this.token = m.token; }
      if (m.t === 'snap') {
        this.snaps++; this.lastSnap = m;
        for (const e of m.ev) if (e.k === 'elim') this.elims.push(e.v);
        for (const t of m.tr) this.trailPts += (t[3] as number[]).length / 6;
      }
    });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  wait(pred: () => boolean, ms = 5000) {
    return new Promise<boolean>((r) => { const t0 = Date.now(); const iv = setInterval(() => { if (pred()) { clearInterval(iv); r(true); } else if (Date.now() - t0 > ms) { clearInterval(iv); r(false); } }, 20); });
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const A = new Client('Alice'), B = new Client('Bob'), C = new Client('Cara');
  for (const c of [A, B, C]) c.listen();
  await A.open();
  A.send({ t: 'join', create: true, isPublic: false, name: 'Alice', bike: 'phantom' });
  check(await A.wait(() => !!A.code), `room created (${A.code})`);
  await Promise.all([B.open(), C.open()]);
  B.send({ t: 'join', code: A.code, name: 'Bob', bike: 'titan' });
  C.send({ t: 'join', code: A.code.toLowerCase(), name: 'Cara', bike: 'viper' });
  check(await B.wait(() => B.msgs.some((m) => m.t === 'lobby' && m.players.length === 3)), 'B sees 3 players in lobby');
  const lobby = [...A.msgs].reverse().find((m) => m.t === 'lobby') as Extract<ServerMsg, { t: 'lobby' }>;
  check(lobby.hostId === A.id, 'creator is host');
  // non-host cannot start / change settings
  B.send({ t: 'settings', s: { map: 'orbital' } }); B.send({ t: 'start' });
  await sleep(200);
  check(!A.msgs.some((m) => m.t === 'start'), 'non-host cannot start');
  A.send({ t: 'settings', s: { map: 'industrial', rounds: 1, mode: 'lbs' } });
  check(await C.wait(() => C.msgs.some((m) => m.t === 'lobby' && m.settings.map === 'industrial')), 'host settings propagate');
  A.send({ t: 'start' });
  check(await C.wait(() => C.msgs.some((m) => m.t === 'start')), 'match start reaches all');
  // drive: everyone accelerates; B steers hard
  const drive = setInterval(() => {
    for (const c of [A, B, C]) c.send({ t: 'input', f: [c.seq++, 1, c === B ? 1 : 0.2, 0] });
  }, 33);
  await sleep(6500);
  check(A.snaps > 120 && B.snaps > 120 && C.snaps > 120, `snapshots streaming (A:${A.snaps} B:${B.snaps} C:${C.snaps})`);
  const sa = A.lastSnap!, sb = B.lastSnap!;
  check(sa.b.length === 3 && sb.b.length === 3, 'each client sees 3 bikes');
  check(A.trailPts > 30 && C.trailPts > 30, `trail points synced (A:${A.trailPts} C:${C.trailPts})`);
  const bobOnA = sa.b.find((x) => x[0] === B.slot)!, bobOnB = sb.b.find((x) => x[0] === B.slot)!;
  check(Math.hypot(bobOnA[2] - bobOnB[2], bobOnA[4] - bobOnB[4]) < 6, 'Bob position consistent across clients');
  check(!!sb.me && sb.me.ack > 100, `server acks Bob's inputs (ack ${sb.me?.ack})`);

  // reconnect: Bob drops and rejoins with token
  const token = B.token, code = A.code;
  B.ws.close();
  check(await A.wait(() => A.msgs.some((m) => m.t === 'toast' && m.msg.includes('disconnected'))), 'others notified of disconnect');
  const B2 = new Client('Bob2'); B2.listen(); await B2.open();
  B2.send({ t: 'join', code, name: 'Bob', bike: 'titan', token });
  check(await B2.wait(() => B2.msgs.some((m) => m.t === 'start')), 'Bob reconnects into running match');
  check(B2.slot === B.slot, 'Bob keeps his slot after reconnect');

  // late joiner spectates
  const D = new Client('Dan'); D.listen(); await D.open();
  D.send({ t: 'join', code, name: 'Dan', bike: 'nitro' });
  check(await D.wait(() => D.msgs.some((m) => m.t === 'start') && D.snaps > 5), 'late joiner gets match state');
  check(!!D.lastSnap?.me && D.lastSnap.me.active === false, 'late joiner is spectating');

  // wait for round to end (elims)
  B2.send({ t: 'input', f: [9999, 1, 1, 0] });
  const ended = await A.wait(() => A.msgs.some((m) => m.t === 'roundEnd'), 60000);
  check(ended, 'round ends with a winner');
  const elimsA = [...A.elims].sort().join(','), elimsC = [...C.elims].sort().join(',');
  check(elimsA === elimsC && A.elims.length > 0, `eliminations identical on all clients (${elimsA})`);
  clearInterval(drive);
  const re = A.msgs.find((m) => m.t === 'roundEnd') as Extract<ServerMsg, { t: 'roundEnd' }>;
  check(!!re && re.standings.length >= 3, 'standings delivered');
  check(await A.wait(() => A.msgs.filter((m) => m.t === 'lobby').at(-1)?.phase === 'lobby' && !!re, 15000), 'returns to lobby after match');

  for (const c of [A, B2, C, D]) c.ws.close();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nMULTIPLAYER TESTS PASSED');
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
