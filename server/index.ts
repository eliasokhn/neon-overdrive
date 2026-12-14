// NEON OVERDRIVE authoritative multiplayer server.
// One Node process serves the built client (dist/client) AND the WebSocket
// endpoint (/ws), so a single host deployment is all you need.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { RoomCore, makeRoomCode, MAX_HUMANS } from '../src/shared/room';
import { TICK_RATE } from '../src/shared/physics';
import type { ClientMsg, ServerMsg } from '../src/shared/protocol';
import { MAP_INFO } from '../src/shared/maps';

const PORT = Number(process.env.PORT) || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATIC_DIR = process.env.STATIC_DIR || path.resolve(__dirname, 'client');
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);

const rooms = new Map<string, RoomCore>();
const sockets = new Map<string, WebSocket>(); // playerId -> socket

function send(id: string, msg: ServerMsg) {
  const ws = sockets.get(id);
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function createRoom(isPublic: boolean): RoomCore {
  let code = makeRoomCode();
  while (rooms.has(code)) code = makeRoomCode();
  const room = new RoomCore(code, { isPublic }, send);
  rooms.set(code, room);
  console.log(`[room] created ${code} public=${isPublic}`);
  return room;
}

// ---------------------------------------------------------------------------
// HTTP: static files + tiny JSON API
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

function cors(req: http.IncomingMessage, res: http.ServerResponse) {
  const origin = req.headers.origin;
  if (origin && (ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
  if (url.pathname === '/api/rooms') {
    cors(req, res);
    const list = [...rooms.values()]
      .filter((r) => r.settings.isPublic && !r.isEmpty() && !r.isFull())
      .map((r) => ({ code: r.code, players: r.humans().length, max: MAX_HUMANS, phase: r.phase, map: MAP_INFO[r.settings.map].name, mode: r.settings.mode }));
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(list));
    return;
  }
  if (url.pathname.startsWith('/api/room/')) {
    cors(req, res);
    const code = url.pathname.slice(10).toUpperCase();
    const r = rooms.get(code);
    res.writeHead(r ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify(r ? { code, players: r.humans().length, phase: r.phase } : { error: 'not found' }));
    return;
  }
  // static
  let file = path.normalize(path.join(STATIC_DIR, decodeURIComponent(url.pathname)));
  if (!file.startsWith(STATIC_DIR)) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (err || st.isDirectory()) file = path.join(STATIC_DIR, 'index.html'); // SPA fallback (/?room=CODE links)
    fs.readFile(file, (err2, data) => {
      if (err2) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Client not built. Run `npm run build`.'); return; }
      const ext = path.extname(file);
      const immutable = file.includes(`${path.sep}assets${path.sep}`);
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(data);
    });
  });
});

// ---------------------------------------------------------------------------
// WebSockets
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws, req) => {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.length && origin && !ALLOWED_ORIGINS.includes(origin)) { ws.close(1008, 'origin'); return; }
  let room: RoomCore | null = null;
  let pid = '';
  let msgCount = 0;
  const rate = setInterval(() => { msgCount = 0; }, 1000);
  (ws as WebSocket & { alive?: boolean }).alive = true;
  ws.on('pong', () => { (ws as WebSocket & { alive?: boolean }).alive = true; });

  ws.on('message', (raw) => {
    if (++msgCount > 120) return; // flood guard
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (!room) {
      if (msg.t !== 'join') return;
      const err = (m: string) => ws.send(JSON.stringify({ t: 'error', msg: m } satisfies ServerMsg));
      let target: RoomCore | undefined;
      if (msg.create) target = createRoom(!!msg.isPublic);
      else if (msg.quick) {
        target = [...rooms.values()].find((r) => r.settings.isPublic && !r.isFull() && r.phase === 'lobby')
          ?? [...rooms.values()].find((r) => r.settings.isPublic && !r.isFull() && !r.isEmpty());
        if (!target) target = createRoom(true);
      } else if (msg.code) target = rooms.get(String(msg.code).toUpperCase().trim());
      if (!target) { err('Room not found. Check the code or create a new room.'); return; }

      // reconnect with token?
      if (msg.token) {
        const existing = [...target.players.values()].find((p) => p.token === msg.token && !p.bot);
        if (existing) {
          const old = sockets.get(existing.id);
          if (old && old !== ws) old.close(4000, 'replaced');
          sockets.set(existing.id, ws);
          pid = existing.id; room = target;
          target.reconnect(msg.token);
          return;
        }
      }
      if (target.isFull()) { err('Room is full (12 players).'); return; }
      const token = randomBytes(12).toString('hex');
      const newId = `p_${randomBytes(6).toString('hex')}`;
      sockets.set(newId, ws);
      const p = target.addPlayer(msg.name, msg.bike, token, newId);
      if (!p) { sockets.delete(newId); err('Could not join room.'); return; }
      pid = p.id; room = target;
      return;
    }
    room.handle(pid, msg);
  });

  ws.on('close', () => {
    clearInterval(rate);
    if (room && pid && sockets.get(pid) === ws) {
      sockets.delete(pid);
      room.disconnect(pid);
    }
  });
  ws.on('error', () => { /* handled by close */ });
});

// heartbeat to detect dead connections
setInterval(() => {
  for (const ws of wss.clients) {
    const w = ws as WebSocket & { alive?: boolean };
    if (w.alive === false) { ws.terminate(); continue; }
    w.alive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
}, 10000);

// ---------------------------------------------------------------------------
// Fixed-rate simulation loop for all rooms
const STEP = 1000 / TICK_RATE;
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += now - last; last = now;
  if (acc > 250) acc = 250; // avoid spiral of death
  while (acc >= STEP) {
    acc -= STEP;
    for (const r of rooms.values()) {
      try { r.tick(); } catch (e) { console.error(`[room ${r.code}] tick error`, e); }
    }
  }
}, 5);

// cleanup empty rooms
setInterval(() => {
  const t = Date.now();
  for (const [code, r] of rooms) {
    if (r.isEmpty() && t - r.lastActive > 90_000) { rooms.delete(code); console.log(`[room] closed ${code}`); }
  }
}, 15000);

server.listen(PORT, () => {
  console.log(`NEON OVERDRIVE server on http://localhost:${PORT}  (ws path /ws, static ${STATIC_DIR})`);
});
