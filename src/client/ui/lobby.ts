// Room lobby: invite link, players, bike choice, host match settings.
import { el, esc, hexCss, toast } from './dom';
import { BIKES, TEAM_COLORS, TEAM_NAMES } from '../../shared/bikes';
import { MAP_INFO, MAP_ORDER } from '../../shared/maps';
import type { LobbyMsg } from '../../shared/protocol';
import type { MatchSettings } from '../../shared/types';
import { sfxButtons } from './menus';

export interface LobbyActions {
  settings(s: Partial<MatchSettings>): void;
  ready(v: boolean): void;
  start(): void;
  team(t: number): void;
  changeBike(): void;
  leave(): void;
}

export class LobbyScreen {
  root = el('div', 'screen');
  private last: LobbyMsg | null = null;
  constructor(private myId: () => string, private practice: boolean, private a: LobbyActions) {}

  inviteUrl(code: string) { return `${location.origin}${location.pathname}?room=${code}`; }

  update(m: LobbyMsg) {
    this.last = m;
    const me = m.players.find((p) => p.id === this.myId());
    const isHost = m.hostId === this.myId();
    const st = m.settings;
    const seg = (key: keyof MatchSettings, opts: [string | number, string][], cur: unknown) =>
      `<div class="seg" data-key="${key}">${opts.map(([v, l]) => `<button ${isHost ? '' : 'disabled'} class="${String(v) === String(cur) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const humans = m.players.filter((p) => !p.bot);
    const players = [...m.players].sort((a, b) => (a.team - b.team) || (a.slot - b.slot));
    const prow = (p: LobbyMsg['players'][number]) => {
      const b = BIKES[p.bike];
      const color = st.mode === 'team' ? TEAM_COLORS[p.team] : b.color;
      const tags = [p.host ? '<span class="tag host">HOST</span>' : '', p.bot ? '<span class="tag bot">BOT</span>' : '',
        !p.connected ? '<span class="tag off">OFFLINE</span>' : p.spectator ? '<span class="tag wait">SPECTATING</span>' : p.ready || p.host ? '<span class="tag ready">READY</span>' : '<span class="tag wait">NOT READY</span>'].join(' ');
      return `<div class="prow" style="color:${hexCss(color)}"><span class="sw" style="background:${hexCss(color)}"></span>
        <div><div class="nm" style="color:#fff">${esc(p.name)}${p.id === this.myId() ? ' <span style="color:var(--cyan);font-size:13px">(YOU)</span>' : ''}</div><div class="bk">${b.name}${st.mode === 'team' ? ` · ${TEAM_NAMES[p.team]}` : ''}</div></div>
        <span class="bk">${p.bot ? '' : p.ping ? `${p.ping}ms` : ''}</span><span>${tags}</span><span class="bk">${p.score ? `${p.score} pts` : ''}</span></div>`;
    };
    const inviteBox = this.practice
      ? `<div class="code-box panel"><div><div class="label">OFFLINE PRACTICE</div><div class="code" style="font-size:28px;letter-spacing:4px">TRAINING ARENA</div></div><div class="hint">AI riders are labelled BOT. For real opponents, create a room from PLAY WITH FRIENDS.</div></div>`
      : `<div class="code-box panel"><div><div class="label">ROOM CODE · ${st.isPublic ? 'PUBLIC' : 'PRIVATE'}</div><div class="code">${esc(m.code)}</div></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary small" data-a="copy">⧉ COPY INVITE LINK</button>${'share' in navigator ? '<button class="btn small" data-a="share">SHARE</button>' : ''}</div>
          <div class="hint" style="width:100%">Send the link to friends - they join instantly as guests. ${humans.length}/12 riders.</div></div>`;
    const notStarted = m.phase === 'lobby';
    this.root.innerHTML = `<div class="lobby">
      <div class="lobby-col">
        ${inviteBox}
        <div class="plist panel"><div class="label" style="margin:2px 0 10px">RIDERS (${m.players.length})</div>${players.map(prow).join('')}</div>
        <div class="lobby-actions">
          <button class="btn" data-a="bike">CHANGE BIKE · ${BIKES[me?.bike ?? 'viper'].name}</button>
          ${st.mode === 'team' ? `<button class="btn" data-a="team" style="color:${hexCss(TEAM_COLORS[me?.team ?? 0])}">TEAM: ${TEAM_NAMES[me?.team ?? 0]} ⇄</button>` : ''}
          ${isHost ? `<button class="btn primary" data-a="start" ${notStarted ? '' : 'disabled'}>▶ START MATCH</button>` : `<button class="btn ${me?.ready ? '' : 'primary'}" data-a="ready">${me?.ready ? 'NOT READY' : 'READY'}</button>`}
          <button class="btn danger" data-a="leave">LEAVE</button>
        </div>
        <div class="hint">${notStarted ? (isHost ? 'You are the host: pick the map and rules, then start when everyone is ready.' : 'Waiting for the host to start the match...') : 'Match in progress - you will join at the next round.'}</div>
      </div>
      <div class="lobby-col">
        <div class="settings-grid panel">
          <div class="full"><div class="label">ARENA ${isHost ? '' : '(host decides)'}</div><div class="map-cards">${MAP_ORDER.map((id) => `<div class="map-card ${st.map === id ? 'on' : ''}" data-map="${id}" style="--mc:${MAP_INFO[id].color}"><b style="color:${MAP_INFO[id].color}">${MAP_INFO[id].name}</b><span>${esc(MAP_INFO[id].desc)}</span></div>`).join('')}</div></div>
          <div class="full"><div class="label">MODE</div>${seg('mode', [['lbs', 'LAST BIKE STANDING'], ['team', 'TEAM BATTLE'], ['trial', 'TIME TRIAL'], ['chaos', 'CHAOS']], st.mode)}</div>
          <div><div class="label">ROUNDS</div>${seg('rounds', [[1, '1'], [3, '3'], [5, '5'], [7, '7']], st.rounds)}</div>
          <div><div class="label">POWER-UPS</div>${seg('powerupRate', [[0, 'OFF'], [0.5, 'FEW'], [1, 'NORMAL'], [2, 'MANY'], [3, 'MAX']], st.powerupRate)}</div>
          <div><div class="label">GAME SPEED</div>${seg('speedMult', [[0.8, '80%'], [1, '100%'], [1.2, '120%'], [1.4, '140%']], st.speedMult)}</div>
          <div><div class="label">TRAIL LENGTH</div>${seg('trailMult', [[0.5, 'SHORT'], [1, 'NORMAL'], [1.5, 'LONG'], [2.5, 'HUGE']], st.trailMult)}</div>
          <div><div class="label">AI BOTS ${this.practice ? '' : '(optional fill)'}</div>${seg('bots', (this.practice ? [1, 3, 5, 7, 11] : [0, 1, 3, 5]).map((n) => [n, String(n)] as [number, string]), st.bots)}</div>
          ${this.practice ? '' : `<div><div class="label">VISIBILITY</div>${seg('isPublic', [['false', 'PRIVATE'], ['true', 'PUBLIC']], String(st.isPublic))}</div>`}
        </div>
      </div></div>`;

    const q = (s: string) => this.root.querySelector(s);
    q('[data-a=copy]')?.addEventListener('click', () => {
      const url = this.inviteUrl(m.code);
      navigator.clipboard?.writeText(url).then(() => toast('Invite link copied! Paste it to your friends.'), () => toast(url, 6000));
    });
    q('[data-a=share]')?.addEventListener('click', () => {
      navigator.share?.({ title: 'NEON OVERDRIVE', text: `Join my NEON OVERDRIVE room ${m.code}!`, url: this.inviteUrl(m.code) }).catch(() => {});
    });
    q('[data-a=bike]')?.addEventListener('click', () => this.a.changeBike());
    q('[data-a=team]')?.addEventListener('click', () => this.a.team((me?.team ?? 0) ? 0 : 1));
    q('[data-a=start]')?.addEventListener('click', () => this.a.start());
    q('[data-a=ready]')?.addEventListener('click', () => this.a.ready(!me?.ready));
    q('[data-a=leave]')?.addEventListener('click', () => this.a.leave());
    if (isHost) {
      this.root.querySelectorAll<HTMLElement>('[data-map]').forEach((c) => c.addEventListener('click', () => this.a.settings({ map: c.dataset.map as MatchSettings['map'] })));
      this.root.querySelectorAll<HTMLElement>('.seg[data-key]').forEach((g) => {
        const key = g.dataset.key as keyof MatchSettings;
        g.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => {
          const raw = b.dataset.v!;
          const v = key === 'mode' ? raw : key === 'isPublic' ? raw === 'true' : Number(raw);
          this.a.settings({ [key]: v } as Partial<MatchSettings>);
        }));
      });
    }
    sfxButtons(this.root);
  }

  refresh() { if (this.last) this.update(this.last); }
}
