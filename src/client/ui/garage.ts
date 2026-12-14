// Bike garage: rotatable 3D preview (in the showroom scene) + stats.
import { el, esc, hexCss } from './dom';
import { BIKES, BIKE_ORDER, bikeStatBars } from '../../shared/bikes';
import type { BikeId } from '../../shared/types';
import { sfxButtons } from './menus';
import { audio } from '../audio/audio';

export function garageScreen(initial: BikeId, onPreview: (id: BikeId) => void, onSelect: (id: BikeId) => void, onBack: () => void): HTMLElement {
  let idx = Math.max(0, BIKE_ORDER.indexOf(initial));
  const s = el('div', 'screen');
  s.innerHTML = `<div class="garage"><div style="position:relative">
      <div class="topbar"><button class="btn small" data-a="back">◀ BACK</button><span class="label">BIKE GARAGE</span></div>
      <button class="btn arrow" data-a="prev" style="left:2vw">◀</button>
      <button class="btn arrow" data-a="next" style="right:2vw">▶</button>
      <div class="drag-hint">DRAG TO ROTATE · ← → TO BROWSE</div>
      <div class="carousel"></div>
    </div>
    <div class="garage-side panel"></div></div>`;
  const side = s.querySelector('.garage-side') as HTMLElement;
  const car = s.querySelector('.carousel') as HTMLElement;

  const render = () => {
    const id = BIKE_ORDER[idx];
    const b = BIKES[id];
    const c1 = hexCss(b.color), c2 = hexCss(b.accent);
    side.style.setProperty('--c1', c1); side.style.setProperty('--c2', c2);
    car.style.setProperty('--c1', c1);
    side.innerHTML = `
      <div class="label">CLASS ${idx + 1} / ${BIKE_ORDER.length}</div>
      <div class="garage-name" style="color:${c1};text-shadow:0 0 26px ${c1}">${b.name}</div>
      <div class="garage-tag">${esc(b.tagline)}</div>
      ${bikeStatBars(b).map((st) => `<div class="stat"><span>${st.label}</span><div class="bar"><i style="width:${Math.round(st.v * 100)}%"></i></div></div>`).join('')}
      <div class="hint" style="font-size:14px">Top speed ${Math.round(b.maxSpeed * 3.6)} km/h · Trail ${b.trailCap} m × ${b.trailWidth.toFixed(2)} m wide · ${b.trailHeight.toFixed(2)} m tall</div>
      <div class="ability-box"><b>Q · ${esc(b.ability.name)}</b><div>${esc(b.ability.desc)} <span style="opacity:.7">(cooldown ${b.ability.cooldown}s)</span></div></div>
      ${b.passive ? `<div class="ability-box" style="--c1:${c2}"><b>PASSIVE</b><div>${esc(b.passive)}</div></div>` : ''}
      <button class="btn primary" data-a="select" style="margin-top:auto">SELECT ${b.name}</button>`;
    car.innerHTML = BIKE_ORDER.map((bid, i) => `<div class="dot ${i === idx ? 'on' : ''}" data-i="${i}" title="${BIKES[bid].name}"></div>`).join('');
    car.querySelectorAll<HTMLElement>('.dot').forEach((d) => d.addEventListener('click', () => { idx = Number(d.dataset.i); audio.click(); render(); }));
    side.querySelector('[data-a=select]')!.addEventListener('click', () => { audio.click(); onSelect(BIKE_ORDER[idx]); });
    requestAnimationFrame(() => side.querySelectorAll<HTMLElement>('.bar i').forEach((i) => { const w = i.style.width; i.style.width = '0'; requestAnimationFrame(() => { i.style.width = w; }); }));
    onPreview(id);
  };
  const step = (d: number) => { idx = (idx + d + BIKE_ORDER.length) % BIKE_ORDER.length; render(); };
  s.querySelector('[data-a=prev]')!.addEventListener('click', () => step(-1));
  s.querySelector('[data-a=next]')!.addEventListener('click', () => step(1));
  s.querySelector('[data-a=back]')!.addEventListener('click', onBack);
  const onKey = (e: KeyboardEvent) => {
    if (!s.isConnected) { window.removeEventListener('keydown', onKey); return; }
    if (e.key === 'ArrowLeft' || e.key === 'a') step(-1);
    if (e.key === 'ArrowRight' || e.key === 'd') step(1);
    if (e.key === 'Enter') onSelect(BIKE_ORDER[idx]);
    if (e.key === 'Escape') onBack();
  };
  window.addEventListener('keydown', onKey);
  render();
  sfxButtons(s);
  return s;
}
