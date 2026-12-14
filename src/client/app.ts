// Top-level app state machine: menus <-> lobby <-> match.
import { Engine } from './render/engine';
import { Showroom } from './render/showroom';
import { ClientMatch } from './game/match';
import { WsConnection, LocalConnection, type Connection } from './net/connection';
import { mainMenu, settingsModal, pauseMenu } from './ui/menus';
import { garageScreen } from './ui/garage';
import { LobbyScreen } from './ui/lobby';
import { ui, toast, el } from './ui/dom';
import { prefs, savePrefs } from './prefs';
import { audio } from './audio/audio';
import { input } from './game/input';
import type { ServerMsg, LobbyMsg } from '../shared/protocol';
import type { BikeId } from '../shared/types';

type Screen = 'menu' | 'garage' | 'lobby' | 'game';

export class App {
  engine: Engine;
  showroom: Showroom;
  conn: Connection | null = null;
  match: ClientMatch | null = null;
  lobbyScreen: LobbyScreen | null = null;
  lobby: LobbyMsg | null = null;
  screen: Screen = 'menu';
  myId = '';
  mySlot = -1;
  private screenEl: HTMLElement | null = null;
  private pauseEl: HTMLElement | null = null;
  private last = performance.now();
  private garageFromLobby = false;
  private statusEl: HTMLElement | null = null;

  constructor() {
    this.engine = new Engine(document.getElementById('gl') as HTMLCanvasElement);
    this.showroom = new Showroom(this.engine);
    this.showroom.setBike(prefs.bike);
    // audio needs a user gesture
    const unlock = () => { audio.unlock(); audio.applyVolumes(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    audio.playMusic('menu');

    const room = new URLSearchParams(location.search).get('room');
    if (room) this.joinRoom(room.toUpperCase());
    else this.showMenu();
    requestAnimationFrame(this.loop);
    window.addEventListener('beforeunload', () => { if (this.conn && !this.conn.local) this.conn.close(); });
  }

  private loop = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.match && this.screen === 'game') this.match.update(dt);
    else {
      this.showroom.update(dt);
      this.engine.setScene(this.showroom.scene);
      this.engine.render(0, 0);
    }
    requestAnimationFrame(this.loop);
  };

  private setScreen(s: Screen, elmt: HTMLElement | null) {
    this.screen = s;
    this.screenEl?.remove();
    this.screenEl = elmt;
    if (elmt) ui().appendChild(elmt);
    input.enabled = s === 'game';
  }

  // ---------------------------------------------------------------- screens
  showMenu() {
    this.showroom.framing = 'menu';
    this.showroom.setBike(prefs.bike);
    audio.playMusic('menu');
    this.setScreen('menu', mainMenu({
      practice: () => this.startPractice(),
      quick: () => this.connect({ t: 'join', quick: true, name: prefs.name, bike: prefs.bike }),
      create: (isPublic) => this.connect({ t: 'join', create: true, isPublic, name: prefs.name, bike: prefs.bike }),
      join: (code) => this.joinRoom(code),
      garage: () => this.showGarage(false),
    }));
  }

  showGarage(fromLobby: boolean) {
    this.garageFromLobby = fromLobby;
    this.showroom.framing = 'garage';
    const cur = fromLobby ? (this.lobby?.players.find((p) => p.id === this.myId)?.bike ?? prefs.bike) : prefs.bike;
    this.setScreen('garage', garageScreen(cur, (id) => this.showroom.setBike(id), (id) => this.selectBike(id), () => this.back()));
  }

  private back() {
    if (this.garageFromLobby && this.conn) this.showLobby();
    else this.showMenu();
  }

  private selectBike(id: BikeId) {
    prefs.bike = id; savePrefs();
    if (this.garageFromLobby && this.conn) { this.conn.send({ t: 'bike', bike: id }); this.showLobby(); }
    else { toast(`${id.toUpperCase()} selected`); this.showMenu(); }
  }

  showLobby() {
    this.showroom.framing = 'lobby';
    const me = this.lobby?.players.find((p) => p.id === this.myId);
    this.showroom.setBike(me?.bike ?? prefs.bike);
    audio.playMusic('menu');
    if (!this.lobbyScreen) {
      this.lobbyScreen = new LobbyScreen(() => this.myId, !!this.conn?.local, {
        settings: (s) => this.conn?.send({ t: 'settings', s }),
        ready: (v) => this.conn?.send({ t: 'ready', v }),
        start: () => this.conn?.send({ t: 'start' }),
        team: (t) => this.conn?.send({ t: 'team', team: t }),
        changeBike: () => this.showGarage(true),
        leave: () => this.leave(),
      });
    }
    this.setScreen('lobby', this.lobbyScreen.root);
    if (this.lobby) this.lobbyScreen.update(this.lobby);
  }

  // ---------------------------------------------------------------- connections
  private startPractice() {
    this.disconnect();
    const c = new LocalConnection(prefs.name, prefs.bike, { bots: 5, isPublic: false });
    this.attach(c);
  }

  joinRoom(code: string) {
    let token: string | undefined;
    try { token = sessionStorage.getItem(`no-token-${code}`) ?? undefined; } catch { /* */ }
    this.connect({ t: 'join', code, name: prefs.name, bike: prefs.bike, token });
  }

  private connect(join: ConstructorParameters<typeof WsConnection>[0]) {
    this.disconnect();
    this.loading('CONNECTING TO SERVER');
    this.attach(new WsConnection(join));
  }

  private attach(c: Connection) {
    this.conn = c;
    this.lobbyScreen = null;
    c.onMessage = (m) => this.onMessage(m);
    c.onStatus = (s, info) => {
      if (s === 'open') { this.clearStatus(); return; }
      if (s === 'reconnecting') this.status(info ?? 'Reconnecting...');
      if (s === 'closed') { this.clearStatus(); toast(info ?? 'Disconnected'); this.leave(); }
    };
  }

  private disconnect() {
    this.conn?.close();
    this.conn = null;
    this.match?.dispose();
    this.match = null;
    this.lobby = null;
    this.lobbyScreen = null;
    this.closePause();
  }

  leave() {
    this.disconnect();
    this.clearStatus();
    history.replaceState(null, '', location.pathname);
    this.showMenu();
  }

  private loading(text: string) {
    const l = el('div', 'loading screen', `<div style="text-align:center"><div>${text}</div><div class="bar"><i></i></div></div>`);
    this.setScreen(this.screen, l);
  }

  private status(text: string) {
    if (!this.statusEl) { this.statusEl = el('div', 'toast-wrap'); ui().appendChild(this.statusEl); }
    this.statusEl.innerHTML = `<div class="toast" style="border-color:#ff4f6a">${text}</div>`;
  }
  private clearStatus() { this.statusEl?.remove(); this.statusEl = null; }

  // ---------------------------------------------------------------- protocol
  private onMessage(m: ServerMsg) {
    switch (m.t) {
      case 'welcome':
        this.myId = m.id; this.mySlot = m.slot;
        if (!this.conn?.local) history.replaceState(null, '', `${location.pathname}?room=${m.code}`);
        break;
      case 'lobby': {
        this.lobby = m;
        if (m.phase === 'lobby' && this.match) { this.match.dispose(); this.match = null; this.closePause(); }
        if (this.screen !== 'game' && this.screen !== 'garage') this.showLobby();
        else if (this.screen === 'game' && !this.match) this.showLobby();
        else this.lobbyScreen?.update(m);
        break;
      }
      case 'start': {
        if (!this.match) {
          this.match = new ClientMatch(this.engine, this.conn!, this.mySlot, m, { onPause: () => this.togglePause() });
        } else this.match.applyStart(m);
        this.setScreen('game', null);
        break;
      }
      case 'snap': this.match?.onSnap(m); break;
      case 'board': this.match?.onBoard(m); break;
      case 'roundEnd': this.match?.onRoundEnd(m); break;
      case 'error':
        toast(m.msg, 4000);
        this.leave();
        break;
      case 'toast': toast(m.msg); break;
    }
  }

  private togglePause() {
    if (this.pauseEl) { this.closePause(); return; }
    input.enabled = false;
    this.pauseEl = pauseMenu(() => this.closePause(), () => this.leave(), () => settingsModal(() => this.engine.applyQuality()));
    ui().appendChild(this.pauseEl);
  }
  private closePause() {
    this.pauseEl?.remove(); this.pauseEl = null;
    if (this.screen === 'game') input.enabled = true;
  }
}
