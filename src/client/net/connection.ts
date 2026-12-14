// Transport layer: real WebSocket connection to the authoritative server, or a
// local in-browser room for offline practice. Both speak the same protocol.
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import { RoomCore } from '../../shared/room';
import { TICK_RATE } from '../../shared/physics';
import type { MatchSettings } from '../../shared/types';

export interface Connection {
  send(msg: ClientMsg): void;
  onMessage: (msg: ServerMsg) => void;
  onStatus: (s: 'open' | 'reconnecting' | 'closed', info?: string) => void;
  close(): void;
  readonly local: boolean;
}

export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws';
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}
export function apiBase(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  return env ? env.replace(/^ws/, 'http').replace(/\/$/, '') : '';
}

/** WebSocket connection with automatic reconnection using the session token. */
export class WsConnection implements Connection {
  readonly local = false;
  onMessage: (msg: ServerMsg) => void = () => {};
  onStatus: (s: 'open' | 'reconnecting' | 'closed', info?: string) => void = () => {};
  private ws: WebSocket | null = null;
  private closed = false;
  private retries = 0;
  private queue: ClientMsg[] = [];
  private joinMsg: ClientMsg;
  token: string | null = null;
  code: string | null = null;
  private pingTimer = 0;
  rtt = 0;

  constructor(join: ClientMsg) {
    this.joinMsg = join;
    this.open();
    this.pingTimer = window.setInterval(() => this.send({ t: 'ping', ts: performance.now(), rtt: Math.round(this.rtt) }), 2000);
  }

  private open() {
    const ws = new WebSocket(serverUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
      // on reconnect, re-join the same room with our token
      const join = this.token && this.code ? { ...this.joinMsg, code: this.code, create: false, quick: false, token: this.token } as ClientMsg : this.joinMsg;
      ws.send(JSON.stringify(join));
      for (const m of this.queue) ws.send(JSON.stringify(m));
      this.queue = [];
      this.onStatus('open');
    };
    ws.onmessage = (e) => {
      let msg: ServerMsg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.t === 'welcome') { this.token = msg.token; this.code = msg.code; try { sessionStorage.setItem(`no-token-${msg.code}`, msg.token); } catch { /* */ } }
      if (msg.t === 'pong') { const r = performance.now() - msg.ts; this.rtt = this.rtt ? this.rtt * 0.7 + r * 0.3 : r; return; }
      this.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.closed) return;
      if (this.retries < 8) {
        this.retries++;
        this.onStatus('reconnecting', `Connection lost - reconnecting (${this.retries})...`);
        setTimeout(() => !this.closed && this.open(), Math.min(4000, 500 * this.retries));
      } else {
        this.onStatus('closed', 'Could not reach the server.');
      }
    };
    ws.onerror = () => { /* close follows */ };
  }

  send(msg: ClientMsg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    else if (msg.t !== 'input' && msg.t !== 'ping') this.queue.push(msg);
  }

  close() {
    this.closed = true;
    clearInterval(this.pingTimer);
    try { this.ws?.send(JSON.stringify({ t: 'leave' })); } catch { /* */ }
    this.ws?.close();
  }
}

/** Offline practice: the full authoritative room runs inside the browser. */
export class LocalConnection implements Connection {
  readonly local = true;
  onMessage: (msg: ServerMsg) => void = () => {};
  onStatus: (s: 'open' | 'reconnecting' | 'closed', info?: string) => void = () => {};
  room: RoomCore;
  private me = '';
  private timer = 0;
  private last = performance.now();
  private acc = 0;
  rtt = 0;

  constructor(name: string, bike: import('../../shared/types').BikeId, settings: Partial<MatchSettings>) {
    this.room = new RoomCore('PRACTICE', settings, (_id, msg) => {
      // deliver asynchronously like a real socket
      queueMicrotask(() => this.onMessage(msg));
    });
    setTimeout(() => {
      const p = this.room.addPlayer(name, bike, 'local');
      this.me = p!.id;
      this.onStatus('open');
    }, 0);
    const step = 1000 / TICK_RATE;
    this.timer = window.setInterval(() => {
      const now = performance.now();
      this.acc += now - this.last; this.last = now;
      if (this.acc > 200) this.acc = 200;
      while (this.acc >= step) { this.acc -= step; this.room.tick(); }
    }, 4);
  }

  send(msg: ClientMsg) {
    if (!this.me) return;
    if (msg.t === 'ping') return;
    this.room.handle(this.me, msg);
  }

  close() { clearInterval(this.timer); }
}
