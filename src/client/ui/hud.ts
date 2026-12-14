// In-match heads-up display (DOM overlay).
import { el, esc, hexCss } from './dom';
import { POWERS, RARITY_COLOR } from '../../shared/powerups';
import { powerIconURL } from '../render/textures';
import type { PowerId, ModeId } from '../../shared/types';
import type { RoundEndMsg } from '../../shared/protocol';
import { BIKES } from '../../shared/bikes';
import { TEAM_NAMES, TEAM_COLORS } from '../../shared/bikes';

const MODE_NAMES: Record<ModeId, string> = { lbs: 'LAST BIKE STANDING', team: 'TEAM BATTLE', trial: 'TIME TRIAL', chaos: 'CHAOS MODE' };
const FX_LABEL: Record<string, [string, boolean]> = {
  shield: ['SHIELD', false], speed: ['SPEED', false], infinite: ['INFINITE', false], ghost: ['GHOST', false], magnet: ['MAGNET', false],
  frozen: ['FROZEN', true], slowed: ['SLOWED', true], reversed: ['REVERSED', true], emp: ['EMP', true],
  brace: ['BULWARK', false], cloak: ['CLOAK', false], wide: ['WIDE', false], tall: ['BASTION', false], shadow: ['SHADOW', false],
};
const FX_ICON: Record<string, PowerId> = { shield: 'shield', speed: 'speed', infinite: 'infinite', ghost: 'ghost', magnet: 'magnet', frozen: 'freeze', slowed: 'slow', reversed: 'reverse', emp: 'emp', brace: 'shield', cloak: 'ghost', wide: 'infinite', tall: 'shield', shadow: 'decoy' };

export interface BoardRow { slot: number; name: string; color: number; score: number; kills: number; alive: boolean; connected: boolean; ping: number; me: boolean; bot: boolean; team: number }

export class Hud {
  root = el('div', 'hud');
  private board = el('div', 'board panel');
  private topc = el('div', 'topc');
  private feed = el('div', 'feed');
  private center = el('div', 'center-msg');
  private stunts = el('div', 'stunts');
  private speedVal!: HTMLElement; private speedArc!: SVGPathElement;
  private boostBar!: HTMLElement; private trailBar!: HTMLElement; private trailLbl!: HTMLElement; private boostLbl!: HTMLElement;
  private slot = el('div', 'slot empty');
  private ability = el('div', 'ability');
  private fx = el('div', 'fx');
  private mini = el('div', 'minimap panel');
  miniCanvas = el('canvas');
  private spec = el('div', 'spec panel');
  private score = el('div', 'score-chip');
  private debuff = el('div', 'debuff-banner');
  private fps = el('div', 'fps');
  private net = el('div', 'net');
  tags = el('div');
  private results: HTMLElement | null = null;
  private lastHeld: string | null = '__';
  private centerTimer = 0;

  constructor(private mode: ModeId) {
    const r = this.root;
    r.append(this.board, this.topc, this.feed, this.center, this.stunts, this.mini, this.spec, this.score, this.debuff, this.fps, this.net, this.tags);
    this.mini.appendChild(this.miniCanvas);
    this.miniCanvas.width = this.miniCanvas.height = 256;

    const bl = el('div', 'bl');
    const speedo = el('div', 'speedo');
    speedo.innerHTML = `<svg viewBox="0 0 200 200"><defs><linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="#00f0ff"/><stop offset="1" stop-color="#ff2bd6"/></linearGradient></defs>
      <path d="M40 160 A 80 80 0 1 1 160 160" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="14" stroke-linecap="round"/>
      <path class="arc" d="M40 160 A 80 80 0 1 1 160 160" fill="none" stroke="url(#sg)" stroke-width="14" stroke-linecap="round" stroke-dasharray="0 999" style="filter:drop-shadow(0 0 6px #00f0ff)"/></svg>
      <div class="v"><b>0</b><span>KM/H</span></div>`;
    this.speedArc = speedo.querySelector('.arc')!;
    this.speedVal = speedo.querySelector('b')!;
    const meters = el('div', 'meters');
    meters.innerHTML = `
      <div class="meter" style="--c1:#ffb020;--c2:#ff2bd6"><div class="lbl"><span>BOOST [SHIFT]</span><b class="bl2">0%</b></div><div class="bar"><i class="boost"></i></div></div>
      <div class="meter" style="--c1:#00f0ff;--c2:#9d4dff"><div class="lbl"><span>TRAIL ENERGY</span><b class="tl">0 / 0 m</b></div><div class="bar"><i class="trail"></i></div></div>`;
    this.boostBar = meters.querySelector('.boost')!; this.trailBar = meters.querySelector('.trail')!;
    this.trailLbl = meters.querySelector('.tl')!; this.boostLbl = meters.querySelector('.bl2')!;
    bl.append(speedo, meters);
    r.appendChild(bl);

    const br = el('div', 'br');
    br.append(this.fx, this.ability, this.slot);
    this.slot.innerHTML = `<div class="frame"></div><img alt=""/><div class="key">E</div><div class="nm"></div>`;
    r.appendChild(br);
    this.spec.style.display = 'none';
  }

  setMode(mode: ModeId) { this.mode = mode; }

  // ---------------------------------------------------------------- top centre
  top(round: number, rounds: number, alive: number, total: number, time: number, chaos: string | null, sudden: boolean, extra = '') {
    const mm = Math.floor(time / 60), ss = Math.floor(time % 60).toString().padStart(2, '0');
    const main = this.mode === 'trial' ? `${mm}:${ss}` : `${alive}<span style="font-size:14px;color:var(--dim)"> / ${total} ALIVE</span>`;
    this.topc.innerHTML = `<div class="mode">${MODE_NAMES[this.mode]} · ROUND ${round}/${rounds}</div><div class="alive">${main}</div>` +
      (this.mode !== 'trial' ? `<div class="timer">${mm}:${ss}</div>` : '') +
      (extra ? `<div class="timer">${extra}</div>` : '') +
      (sudden ? `<div class="chaos" style="color:#ff4f4f">SUDDEN DEATH</div>` : '') +
      (chaos ? `<div class="chaos">⚡ ${esc(chaos)}</div>` : '');
  }

  // ---------------------------------------------------------------- leaderboard
  setBoard(rows: BoardRow[], teamMode: boolean) {
    rows.sort((a, b) => b.score - a.score || b.kills - a.kills);
    let html = `<div class="label" style="margin-bottom:6px">${teamMode ? 'TEAMS' : 'LEADERBOARD'}</div>`;
    if (teamMode) {
      for (const t of [0, 1]) {
        const tr = rows.filter((r) => r.team === t);
        const alive = tr.filter((r) => r.alive).length;
        html += `<div style="color:${hexCss(TEAM_COLORS[t])};font-size:11px;letter-spacing:2px;margin:6px 0 2px">${TEAM_NAMES[t]} · ${alive} ALIVE</div>`;
        html += tr.map((r, i) => this.rowHtml(r, i)).join('');
      }
    } else html += rows.map((r, i) => this.rowHtml(r, i)).join('');
    this.board.innerHTML = html;
  }
  private rowHtml(r: BoardRow, i: number) {
    const status = !r.connected ? '<span style="color:#ff4f4f">OFF</span>' : r.bot ? 'BOT' : `${r.ping}ms`;
    return `<div class="row ${r.alive ? '' : 'dead'} ${r.me ? 'me' : ''}"><span>${i + 1}</span><span class="c" style="color:${hexCss(r.color)}"></span><span class="n">${esc(r.name)}</span><span>${r.kills}☠</span><span class="pg">${r.score}<br>${status}</span></div>`;
  }

  // ---------------------------------------------------------------- feed & messages
  killFeed(html: string) {
    const it = el('div', 'item', html);
    this.feed.prepend(it);
    while (this.feed.children.length > 6) this.feed.lastChild!.remove();
    setTimeout(() => { it.style.transition = 'opacity .5s'; it.style.opacity = '0'; setTimeout(() => it.remove(), 500); }, 5500);
  }

  big(text: string, color = '#fff', ms = 900) {
    this.center.innerHTML = `<div class="big" style="color:${color}">${esc(text)}</div>`;
    clearTimeout(this.centerTimer);
    this.centerTimer = window.setTimeout(() => { this.center.innerHTML = ''; }, ms);
  }
  announce(text: string, sub = '', color = '#fff', ms = 2400) {
    this.center.innerHTML = `<div class="announce" style="color:${color};text-shadow:0 0 24px ${color}">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
    clearTimeout(this.centerTimer);
    this.centerTimer = window.setTimeout(() => { this.center.innerHTML = ''; }, ms);
  }
  stunt(text: string) {
    const s = el('div', 's');
    s.textContent = text;
    this.stunts.appendChild(s);
    setTimeout(() => s.remove(), 1700);
  }
  setDebuff(text: string) { this.debuff.textContent = text; }
  setNet(text: string) { this.net.textContent = text; }
  setFps(text: string) { this.fps.textContent = text; }
  setScoreChip(text: string) { this.score.textContent = text; }

  // ---------------------------------------------------------------- player gauges
  gauges(speedMs: number, maxSpeed: number, boost: number, trailLen: number, cap: number) {
    const kmh = Math.round(Math.abs(speedMs) * 3.6);
    this.speedVal.textContent = String(kmh);
    const f = Math.min(1, Math.abs(speedMs) / (maxSpeed * 1.5));
    const total = 377;
    this.speedArc.setAttribute('stroke-dasharray', `${(f * total).toFixed(0)} 999`);
    this.boostBar.style.width = `${Math.round(boost * 100)}%`;
    this.boostLbl.textContent = `${Math.round(boost * 100)}%`;
    if (cap < 0) { this.trailBar.style.width = '100%'; this.trailLbl.textContent = `${trailLen} m · ∞`; }
    else { this.trailBar.style.width = `${Math.min(100, (trailLen / Math.max(1, cap)) * 100)}%`; this.trailLbl.textContent = `${trailLen} / ${cap} m`; }
  }

  held(id: string | null) {
    if (id === this.lastHeld) return;
    this.lastHeld = id;
    const img = this.slot.querySelector('img')!;
    const nm = this.slot.querySelector('.nm') as HTMLElement;
    if (!id) { this.slot.className = 'slot empty'; img.removeAttribute('src'); nm.textContent = 'NO POWER-UP'; this.slot.style.removeProperty('--rc'); return; }
    const p = POWERS[id as PowerId];
    this.slot.className = 'slot';
    this.slot.style.setProperty('--rc', hexCss(RARITY_COLOR[p.rarity]));
    img.src = powerIconURL(id as PowerId);
    nm.textContent = `${p.name} · ${p.rarity.toUpperCase()}`;
    this.slot.animate([{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
  }

  abilityState(name: string, cd: number, cdMax: number, disabled: boolean) {
    this.ability.className = `ability ${cd > 0 || disabled ? 'cd' : ''}`;
    this.ability.innerHTML = `<span class="k">Q</span><span>${esc(name)} ${disabled ? '· EMP' : cd > 0 ? `· ${cd.toFixed(1)}s` : '· READY'}</span>`;
  }

  effects(list: [string, number, number][]) {
    this.fx.innerHTML = list.filter(([k]) => FX_LABEL[k] && k !== 'phase').map(([k, rem, max]) => {
      const [label, bad] = FX_LABEL[k];
      const f = Math.max(0, Math.min(1, rem / Math.max(0.1, max)));
      const c = bad ? '#ff4f6a' : '#00f0ff';
      return `<div class="e ${bad ? 'bad' : ''}"><svg viewBox="0 0 54 54"><circle cx="27" cy="27" r="24" fill="rgba(5,2,18,.7)" stroke="rgba(255,255,255,.1)" stroke-width="4"/><circle cx="27" cy="27" r="24" fill="none" stroke="${c}" stroke-width="4" stroke-dasharray="${(f * 150.8).toFixed(1)} 200"/></svg><img src="${powerIconURL(FX_ICON[k])}"/><span style="color:${c}">${label} ${rem.toFixed(1)}</span></div>`;
    }).join('');
  }

  spectate(name: string | null, color = 0xffffff) {
    if (!name) { this.spec.style.display = 'none'; return; }
    this.spec.style.display = 'flex';
    this.spec.innerHTML = `<span style="color:var(--dim)">◀ A</span><span>SPECTATING <b style="color:${hexCss(color)}">${esc(name)}</b></span><span style="color:var(--dim)">D ▶</span>`;
  }

  // ---------------------------------------------------------------- results
  showResults(msg: RoundEndMsg, mySlot: number, colorOf: (slot: number) => number) {
    this.hideResults();
    const box = el('div', 'results');
    const won = msg.winners.includes(mySlot) || (msg.team >= 0 && msg.standings.find((s) => s.slot === mySlot)?.team === msg.team);
    let title = 'ROUND OVER';
    let tColor = '#fff';
    if (this.mode === 'team' && msg.team >= 0) { title = `${TEAM_NAMES[msg.team]} WINS`; tColor = hexCss(TEAM_COLORS[msg.team]); }
    else if (msg.winners.length === 1) {
      const w = msg.standings.find((s) => s.slot === msg.winners[0]);
      title = w ? `${w.name} WINS` : 'ROUND OVER'; tColor = hexCss(colorOf(msg.winners[0]));
    } else if (msg.winners.length === 0) title = this.mode === 'trial' ? 'TIME UP' : 'NO SURVIVORS';
    else title = 'DRAW';
    if (msg.final) {
      const champ = msg.standings[0];
      title = champ ? `${champ.name} IS CHAMPION` : 'MATCH OVER';
      tColor = champ ? hexCss(colorOf(champ.slot)) : '#fff';
    }
    const top3 = msg.standings.slice(0, 3);
    const podium = msg.final ? `<div class="podium">${[top3[1], top3[0], top3[2]].map((s, i) => s ? `<div class="p" style="--pc:${hexCss(colorOf(s.slot))}">${esc(s.name)}<div class="blk" style="height:${[90, 130, 70][i]}px">${[2, 1, 3][i]}</div></div>` : '').join('')}</div>` : '';
    const rows = msg.standings.map((s, i) => `<tr class="${msg.winners.includes(s.slot) ? 'win' : ''}" style="animation-delay:${i * 0.05}s"><td>${i + 1}</td><td><span style="color:${hexCss(colorOf(s.slot))}">■</span> ${esc(s.name)}</td><td>${BIKES[s.bike].name}</td><td>${s.time != null ? s.time.toFixed(2) + 's' : s.kills}</td><td>+${s.roundPts}</td><td><b>${s.total}</b></td></tr>`).join('');
    box.innerHTML = `<div class="box panel"><h1 style="color:${tColor};text-shadow:0 0 30px ${tColor}">${esc(title)}</h1>
      <div class="sub">${msg.final ? 'FINAL STANDINGS' : `ROUND ${msg.round} OF ${msg.rounds}`} · ${won ? 'VICTORY' : 'GG'} · ${msg.final ? 'BACK TO LOBBY' : 'NEXT ROUND'} IN <span class="cd">${Math.ceil(msg.next)}</span>s</div>
      ${podium}
      <table><tr><th>#</th><th>RIDER</th><th>BIKE</th><th>${this.mode === 'trial' ? 'TIME' : 'KILLS'}</th><th>ROUND</th><th>TOTAL</th></tr>${rows}</table></div>`;
    this.root.appendChild(box);
    this.results = box;
    let n = Math.ceil(msg.next);
    const cd = box.querySelector('.cd')!;
    const iv = setInterval(() => { n--; if (n < 0 || !box.isConnected) clearInterval(iv); else cd.textContent = String(n); }, 1000);
    return won;
  }
  hideResults() { this.results?.remove(); this.results = null; }

  destroy() { this.root.remove(); }
}
