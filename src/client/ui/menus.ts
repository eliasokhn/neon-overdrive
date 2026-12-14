// Main menu, modals (play, friends, settings, how-to) and pause menu.
import { el, esc, ui, hexCss } from './dom';
import { prefs, savePrefs } from '../prefs';
import { audio } from '../audio/audio';
import { BIKES, BIKE_ORDER } from '../../shared/bikes';
import { POWERS, POWER_ORDER, RARITY_COLOR } from '../../shared/powerups';
import { powerIconURL } from '../render/textures';
import { apiBase } from '../net/connection';
import { sanitizeName } from '../../shared/room';

export function sfxButtons(root: HTMLElement) {
  root.querySelectorAll('button, .choice, .map-card').forEach((b) => {
    b.addEventListener('mouseenter', () => audio.hover());
    b.addEventListener('click', () => audio.click());
  });
}

export function modal(inner: string, onClose?: () => void): HTMLElement {
  const wrap = el('div', 'modal-wrap screen');
  const box = el('div', 'modal panel', `<span class="close-x">✕</span>${inner}`);
  box.style.position = 'relative';
  wrap.appendChild(box);
  ui().appendChild(wrap);
  const close = () => { wrap.remove(); window.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  window.addEventListener('keydown', onKey);
  box.querySelector('.close-x')!.addEventListener('click', close);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  (wrap as unknown as { close: () => void }).close = close;
  sfxButtons(box);
  return wrap;
}
const closeModal = (m: HTMLElement) => (m as unknown as { close: () => void }).close();

// ---------------------------------------------------------------- main menu
export interface MenuActions {
  practice(): void;
  quick(): void;
  create(isPublic: boolean): void;
  join(code: string): void;
  garage(): void;
}

const ICONS = {
  play: '<svg class="ico" viewBox="0 0 24 24"><path d="M6 4l14 8-14 8z" fill="currentColor"/></svg>',
  friends: '<svg class="ico" viewBox="0 0 24 24"><circle cx="8" cy="8" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="9" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2 20c0-4 3-6 6-6s6 2 6 6M14 20c0-3 1.5-5 4-5s4 2 4 5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  garage: '<svg class="ico" viewBox="0 0 24 24"><circle cx="6" cy="16" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="16" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 16l5-7h5l2 7M11 9l-2-3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  settings: '<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" stroke="currentColor" stroke-width="2"/></svg>',
  help: '<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.5 9a2.5 2.5 0 115 0c0 2-2.5 2-2.5 4M12 17h.01" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};

export function mainMenu(a: MenuActions): HTMLElement {
  const spec = BIKES[prefs.bike];
  const s = el('div', 'screen');
  s.innerHTML = `
    <div class="menu-root">
      <div class="menu-left">
        <div class="logo"><span class="l1">NEON</span><span class="l2">OVERDRIVE</span><div class="tag">LIGHT-CYCLE ARENA</div></div>
        <button class="btn menu-btn primary" data-a="play" style="animation-delay:.05s">${ICONS.play} PLAY <small>Practice · Quick match</small></button>
        <button class="btn menu-btn" data-a="friends" style="animation-delay:.1s">${ICONS.friends} PLAY WITH FRIENDS <small>Room link</small></button>
        <button class="btn menu-btn" data-a="garage" style="animation-delay:.15s">${ICONS.garage} BIKE GARAGE <small>8 classes</small></button>
        <button class="btn menu-btn" data-a="settings" style="animation-delay:.2s">${ICONS.settings} SETTINGS</button>
        <button class="btn menu-btn" data-a="help" style="animation-delay:.25s">${ICONS.help} HOW TO PLAY</button>
        <div class="menu-foot">No download. No account. Share a link and ride.</div>
      </div>
      <div class="menu-right">
        <div class="rider-card panel"><span class="label">RIDER</span><input class="field" maxlength="16" value="${esc(prefs.name)}" spellcheck="false"/></div>
        <div class="bike-banner"><div class="label">SELECTED BIKE</div><div class="bn" style="color:${hexCss(spec.color)};text-shadow:0 0 24px ${hexCss(spec.color)}">${spec.name}</div><div class="bt">${esc(spec.tagline)}</div></div>
      </div>
    </div><div class="scanlines"></div>`;
  const nameInput = s.querySelector('input')!;
  nameInput.addEventListener('change', () => { prefs.name = sanitizeName(nameInput.value); nameInput.value = prefs.name; savePrefs(); });
  s.querySelector('[data-a=play]')!.addEventListener('click', () => playModal(a));
  s.querySelector('[data-a=friends]')!.addEventListener('click', () => friendsModal(a));
  s.querySelector('[data-a=garage]')!.addEventListener('click', () => a.garage());
  s.querySelector('[data-a=settings]')!.addEventListener('click', () => settingsModal());
  s.querySelector('[data-a=help]')!.addEventListener('click', () => howToModal());
  sfxButtons(s);
  return s;
}

function playModal(a: MenuActions) {
  const m = modal(`<h2>PLAY</h2><p>Warm up offline against AI riders, or jump into a public online match with real players.</p>
    <div class="choice-grid">
      <div class="choice" data-c="practice"><h3>PRACTICE VS BOTS</h3><span>Offline training arena. Clearly-labelled AI riders. Pick any map and mode.</span></div>
      <div class="choice" data-c="quick"><h3>QUICK MATCH</h3><span>Join a public online room (or open one) and wait for real riders.</span></div>
    </div>`);
  m.querySelector('[data-c=practice]')!.addEventListener('click', () => { closeModal(m); a.practice(); });
  m.querySelector('[data-c=quick]')!.addEventListener('click', () => { closeModal(m); a.quick(); });
}

function friendsModal(a: MenuActions) {
  const m = modal(`<h2>PLAY WITH FRIENDS</h2><p>Create a room and send the invite link via WhatsApp, Discord or anywhere. Friends click it and they're in - no signup, no install.</p>
    <div class="choice-grid">
      <div class="choice" data-c="private"><h3>CREATE PRIVATE ROOM</h3><span>Invite-only. Custom rules. Up to 12 riders.</span></div>
      <div class="choice" data-c="public"><h3>CREATE PUBLIC ROOM</h3><span>Listed for anyone looking for a match.</span></div>
    </div>
    <div class="row"><span class="label">JOIN WITH CODE</span><input class="field code-in" maxlength="5" placeholder="ABCDE" style="width:150px;text-transform:uppercase"/><button class="btn small primary" data-c="join">JOIN</button></div>
    <div class="label" style="margin-top:20px">PUBLIC ROOMS</div><div class="room-list"><span class="hint">Loading...</span></div>`);
  m.querySelector('[data-c=private]')!.addEventListener('click', () => { closeModal(m); a.create(false); });
  m.querySelector('[data-c=public]')!.addEventListener('click', () => { closeModal(m); a.create(true); });
  const inp = m.querySelector('.code-in') as HTMLInputElement;
  const go = () => { const c = inp.value.trim().toUpperCase(); if (c.length >= 4) { closeModal(m); a.join(c); } };
  m.querySelector('[data-c=join]')!.addEventListener('click', go);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  const list = m.querySelector('.room-list')!;
  fetch(`${apiBase()}/api/rooms`).then((r) => r.json()).then((rooms: { code: string; players: number; max: number; phase: string; map: string; mode: string }[]) => {
    if (!rooms.length) { list.innerHTML = '<span class="hint">No public rooms right now - create one!</span>'; return; }
    list.innerHTML = rooms.map((r) => `<div class="room-item"><span><b>${esc(r.code)}</b> · ${esc(r.map)} · ${esc(r.mode.toUpperCase())} · ${r.phase === 'lobby' ? 'IN LOBBY' : 'IN MATCH'}</span><span>${r.players}/${r.max} <button class="btn small" data-code="${esc(r.code)}">JOIN</button></span></div>`).join('');
    list.querySelectorAll('[data-code]').forEach((b) => b.addEventListener('click', () => { closeModal(m); a.join((b as HTMLElement).dataset.code!); }));
  }).catch(() => { list.innerHTML = '<span class="hint">Server unreachable - offline practice still works.</span>'; });
}

// ---------------------------------------------------------------- settings
export function settingsModal(onChange?: () => void) {
  const seg = (name: string, opts: [string, string][], cur: string) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const slider = (k: 'master' | 'music' | 'sfx', label: string) => `<div class="set-row"><span>${label}</span><input type="range" min="0" max="1" step="0.05" value="${prefs[k]}" data-k="${k}"/><span class="v">${Math.round(prefs[k] * 100)}</span></div>`;
  const m = modal(`<h2>SETTINGS</h2>
    <div class="label" style="margin-top:14px">GRAPHICS QUALITY</div>${seg('quality', [['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH']], prefs.quality)}
    <div class="label" style="margin-top:18px">AUDIO</div>
    ${slider('master', 'Master volume')}${slider('music', 'Music')}${slider('sfx', 'Effects & engines')}
    <div class="label" style="margin-top:18px">CAMERA & EFFECTS</div>
    <div class="set-row"><span>Field of view</span><input type="range" min="60" max="90" step="1" value="${prefs.fov}" data-k="fov"/><span class="v">${prefs.fov}</span></div>
    <div class="set-row"><span>Camera shake</span>${seg('shake', [['1', 'ON'], ['0', 'OFF']], prefs.shake ? '1' : '0')}<span></span></div>
    <div class="set-row"><span>Speed blur</span>${seg('motionBlur', [['1', 'ON'], ['0', 'OFF']], prefs.motionBlur ? '1' : '0')}<span></span></div>
    <div class="set-row"><span>Show FPS / ping</span>${seg('showFps', [['1', 'ON'], ['0', 'OFF']], prefs.showFps ? '1' : '0')}<span></span></div>`);
  m.querySelectorAll<HTMLElement>('[data-seg]').forEach((g) => {
    g.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => {
      g.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on');
      const k = g.dataset.seg!, v = b.dataset.v!;
      if (k === 'quality') prefs.quality = v as typeof prefs.quality;
      else (prefs as unknown as Record<string, boolean>)[k] = v === '1';
      savePrefs(); onChange?.();
    }));
  });
  m.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((r) => r.addEventListener('input', () => {
    const k = r.dataset.k as 'master' | 'music' | 'sfx' | 'fov';
    (prefs as unknown as Record<string, number>)[k] = Number(r.value);
    r.parentElement!.querySelector('.v')!.textContent = k === 'fov' ? r.value : String(Math.round(Number(r.value) * 100));
    savePrefs(); audio.applyVolumes(); onChange?.();
  }));
  return m;
}

// ---------------------------------------------------------------- how to play
export function howToModal() {
  const k = (s: string) => `<span class="kbd">${s}</span>`;
  const pu = POWER_ORDER.map((id) => { const p = POWERS[id]; return `<div class="pu-card" style="--rc:${hexCss(RARITY_COLOR[p.rarity])}"><img src="${powerIconURL(id)}"/><div><b>${p.name}</b><span style="color:${hexCss(RARITY_COLOR[p.rarity])};font-size:11px">${p.rarity.toUpperCase()}</span><br>${esc(p.desc)}</div></div>`; }).join('');
  const bikes = BIKE_ORDER.map((id) => { const b = BIKES[id]; return `<div class="pu-card" style="--rc:${hexCss(b.color)}"><div><b style="color:${hexCss(b.color)}">${b.name}</b>${esc(b.ability.name)}: ${esc(b.ability.desc)}</div></div>`; }).join('');
  modal(`<h2>HOW TO PLAY</h2>
    <p>Every bike lays down a <b style="color:var(--cyan)">solid light wall</b> behind it. Touch <i>any</i> trail - even your own - and you explode. Box rivals in, cut them off, and be the last rider standing. Trails have limited length (shown as TRAIL ENERGY), so the oldest part fades as you drive.</p>
    <div class="howto-grid">
      <div>${k('W')}${k('↑')} Accelerate</div><div>${k('S')}${k('↓')} Brake / reverse</div>
      <div>${k('A')}${k('D')} Steer</div><div>${k('SPACE')} Jump over trails</div>
      <div>${k('SHIFT')} Boost</div><div>${k('E')} Use power-up</div>
      <div>${k('Q')} Bike ability</div><div>${k('ESC')} Pause menu</div>
      <div>${k('S')} + steer at speed: Drift (charges boost)</div><div>Mouse drag / wheel: camera</div>
      <div>In the air: hold ${k('SPACE')} + ${k('W')}/${k('S')} = flips</div><div>hold ${k('SPACE')} + ${k('A')}/${k('D')} = 360 spins</div>
    </div>
    <p>Clean stunt landings, drifts and near-misses grant points, boost and a score <b style="color:var(--gold)">multiplier</b> for your next elimination. Sketchy landings kill your speed. Gamepads are supported (RT/LT throttle, A jump, X power-up, B boost, Y ability).</p>
    <div class="label">MODES</div>
    <p><b>Last Bike Standing</b> - free-for-all survival. <b>Team Battle</b> - two squads; teammate trails are safe for you. <b>Time Trial</b> - race through checkpoints, 2 laps, no deadly trails. <b>Chaos</b> - faster bikes, 2.5x power-ups and random arena events. <b>Private rooms</b> let the host tune rules (power-up rate, speed, trail length, rounds).</p>
    <div class="label">POWER-UPS</div><div class="pu-grid">${pu}</div>
    <div class="label" style="margin-top:16px">BIKE ABILITIES</div><div class="pu-grid">${bikes}</div>`);
}

// ---------------------------------------------------------------- pause
export function pauseMenu(onResume: () => void, onLeave: () => void, onSettings: () => void): HTMLElement {
  const p = el('div', 'pause screen');
  p.innerHTML = `<div class="box panel"><h2 class="title-xl" style="margin:0 0 10px;font-size:26px">PAUSED</h2>
    <div class="hint" style="margin-bottom:6px">The match keeps running for everyone else.</div>
    <button class="btn primary" data-a="resume">RESUME</button>
    <button class="btn" data-a="settings">SETTINGS</button>
    <button class="btn" data-a="help">HOW TO PLAY</button>
    <button class="btn danger" data-a="leave">LEAVE MATCH</button></div>`;
  p.querySelector('[data-a=resume]')!.addEventListener('click', onResume);
  p.querySelector('[data-a=settings]')!.addEventListener('click', onSettings);
  p.querySelector('[data-a=help]')!.addEventListener('click', () => howToModal());
  p.querySelector('[data-a=leave]')!.addEventListener('click', onLeave);
  sfxButtons(p);
  return p;
}
