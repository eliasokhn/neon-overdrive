export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export const ui = () => document.getElementById('ui')!;

let toastWrap: HTMLElement | null = null;
export function toast(msg: string, ms = 2600) {
  if (!toastWrap || !toastWrap.isConnected) { toastWrap = el('div', 'toast-wrap'); ui().appendChild(toastWrap); }
  const t = el('div', 'toast');
  t.textContent = msg;
  toastWrap.appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .4s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 400); }, ms);
}

export function hexCss(c: number) { return `#${c.toString(16).padStart(6, '0')}`; }
