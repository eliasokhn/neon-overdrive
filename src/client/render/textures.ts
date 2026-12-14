// Procedurally generated canvas textures (no external assets needed).
import * as THREE from 'three';
import type { PowerId } from '../../shared/types';
import { POWERS, RARITY_COLOR } from '../../shared/powerups';

const hex = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
export const cssColor = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function tex(c: HTMLCanvasElement, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const cache = new Map<string, THREE.Texture>();
function cached(key: string, make: () => THREE.Texture) {
  let t = cache.get(key);
  if (!t) { t = make(); cache.set(key, t); }
  return t;
}

/** Neon grid: white lines on black (used as emissiveMap, tinted by emissive colour). */
export function gridTex(lines = 4, major = true) {
  return cached(`grid${lines}${major}`, () => {
    const [c, g] = canvas(512, 512);
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    const step = 512 / lines;
    for (let i = 0; i <= lines; i++) {
      const w = major && i % lines === 0 ? 6 : 2;
      g.fillStyle = `rgba(255,255,255,${major && i % lines === 0 ? 0.9 : 0.35})`;
      g.fillRect(i * step - w / 2, 0, w, 512);
      g.fillRect(0, i * step - w / 2, 512, w);
    }
    const t = tex(c, true, true);
    t.generateMipmaps = true;
    return t;
  });
}

/** Building windows emissive map. */
export function windowsTex(variant: number) {
  return cached(`win${variant}`, () => {
    const [c, g] = canvas(256, 512);
    g.fillStyle = '#000'; g.fillRect(0, 0, 256, 512);
    let s = variant * 977 + 13;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const cols = [0xffd9a0, 0x9fe8ff, 0xff9ff0, 0xc7b3ff];
    for (let y = 4; y < 512; y += 14) for (let x = 4; x < 256; x += 12) {
      if (rnd() < 0.42) {
        g.fillStyle = hex(cols[Math.floor(rnd() * cols.length)], 0.35 + rnd() * 0.65);
        g.fillRect(x, y, 7, 8);
      }
    }
    // vertical neon strip accents
    if (variant % 2 === 0) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(0, 0, 3, 512); g.fillRect(253, 0, 3, 512); }
    return tex(c);
  });
}

export function chevronTex() {
  return cached('chev', () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#fff'; g.lineWidth = 22; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 0; i < 2; i++) {
      const y = 70 + i * 128;
      g.beginPath(); g.moveTo(50, y + 40); g.lineTo(128, y - 30); g.lineTo(206, y + 40); g.stroke();
    }
    return tex(c);
  });
}

export function stripesTex() {
  return cached('stripes', () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = '#111'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#ffcc00';
    for (let i = -256; i < 512; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 32, 0); g.lineTo(i + 32 + 256, 256); g.lineTo(i + 256, 256); g.fill(); }
    return tex(c);
  });
}

export function conveyorTex() {
  return cached('conv', () => {
    const [c, g] = canvas(128, 256);
    g.fillStyle = '#000'; g.fillRect(0, 0, 128, 256);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let y = 0; y < 256; y += 32) g.fillRect(8, y, 112, 5);
    g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(0, 0, 4, 256); g.fillRect(124, 0, 4, 256);
    return tex(c);
  });
}

export function hexTex() {
  return cached('hex', () => {
    const [c, g] = canvas(256, 256);
    g.clearRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2;
    const r = 18, w = Math.sqrt(3) * r;
    for (let row = -1; row < 10; row++) for (let col = -1; col < 10; col++) {
      const cx = col * w + (row % 2 ? w / 2 : 0), cy = row * r * 1.5;
      g.beginPath();
      for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      g.closePath(); g.stroke();
    }
    return tex(c);
  });
}

export function glowSpriteTex() {
  return cached('glow', () => {
    const [c, g] = canvas(128, 128);
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    return tex(c, false);
  });
}

export function billboardTex(text: string, color: number) {
  return cached(`bb${text}${color}`, () => {
    const [c, g] = canvas(1024, 512);
    const grd = g.createLinearGradient(0, 0, 1024, 512);
    grd.addColorStop(0, hex(color, 0.35)); grd.addColorStop(1, 'rgba(10,0,30,0.9)');
    g.fillStyle = grd; g.fillRect(0, 0, 1024, 512);
    g.strokeStyle = hex(color, 1); g.lineWidth = 16; g.strokeRect(12, 12, 1000, 488);
    g.font = '900 150px Orbitron, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 150;
    while (g.measureText(text).width > 900 && size > 40) { size -= 10; g.font = `900 ${size}px Orbitron, Arial Black, sans-serif`; }
    g.shadowColor = hex(color, 1); g.shadowBlur = 40; g.fillStyle = '#fff';
    g.fillText(text, 512, 270);
    g.shadowBlur = 0; g.fillStyle = hex(color, 0.8);
    for (let i = 0; i < 1024; i += 40) g.fillRect(i, 440, 24, 10);
    return tex(c, false);
  });
}

export function planetTex(color: number) {
  return cached(`planet${color}`, () => {
    const [c, g] = canvas(1024, 512);
    const base = new THREE.Color(color);
    for (let y = 0; y < 512; y++) {
      const band = Math.sin(y * 0.05) * 0.5 + Math.sin(y * 0.013 + 1) * 0.5;
      const col = base.clone().multiplyScalar(0.55 + band * 0.25);
      g.fillStyle = `rgb(${col.r * 255 | 0},${col.g * 255 | 0},${col.b * 255 | 0})`;
      g.fillRect(0, y, 1024, 1);
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(255,255,255,${Math.random() * 0.08})`;
      g.beginPath(); g.ellipse(Math.random() * 1024, Math.random() * 512, 20 + Math.random() * 120, 3 + Math.random() * 10, 0, 0, Math.PI * 2); g.fill();
    }
    return tex(c, false);
  });
}

export function streetTex() {
  return cached('street', () => {
    const [c, g] = canvas(512, 512);
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, 509, 509);
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
    for (let i = 64; i < 512; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.6)';
    for (let i = 20; i < 512; i += 80) g.fillRect(254, i, 4, 40);
    return tex(c);
  });
}

// ---------------------------------------------------------------------------
// Power-up icons (vector glyphs drawn to canvas)

function glyph(g: CanvasRenderingContext2D, id: PowerId) {
  g.save();
  g.translate(64, 64);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.lineWidth = 7;
  const P = (pts: number[][], close = false, fill = false) => {
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    if (close) g.closePath();
    if (fill) g.fill(); else g.stroke();
  };
  switch (id) {
    case 'shield': g.beginPath(); g.moveTo(0, -32); g.lineTo(28, -22); g.quadraticCurveTo(28, 18, 0, 34); g.quadraticCurveTo(-28, 18, -28, -22); g.closePath(); g.stroke(); P([[-10, 0], [-2, 9], [13, -9]]); break;
    case 'speed': P([[6, -34], [-16, 4], [2, 4], [-6, 34], [18, -6], [0, -6], [6, -34]], true, true); break;
    case 'infinite': g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(14, -24, 40, -16, 34, 0); g.bezierCurveTo(30, 18, 12, 14, 0, 0); g.bezierCurveTo(-12, -14, -30, -18, -34, 0); g.bezierCurveTo(-40, 16, -14, 24, 0, 0); g.stroke(); break;
    case 'freeze': for (let i = 0; i < 3; i++) { g.save(); g.rotate((i * Math.PI) / 3); P([[0, -32], [0, 32]]); P([[-9, -24], [0, -16], [9, -24]]); P([[-9, 24], [0, 16], [9, 24]]); g.restore(); } break;
    case 'slow': P([[-20, -30], [20, -30], [-20, 30], [20, 30], [-20, -30]]); g.beginPath(); g.moveTo(-10, 22); g.lineTo(10, 22); g.stroke(); break;
    case 'ghost': g.beginPath(); g.moveTo(-24, 30); g.lineTo(-24, -6); g.arc(0, -6, 24, Math.PI, 0); g.lineTo(24, 30); g.lineTo(14, 22); g.lineTo(6, 30); g.lineTo(-4, 22); g.lineTo(-14, 30); g.closePath(); g.stroke(); g.beginPath(); g.arc(-9, -6, 4, 0, 7); g.arc(9, -6, 4, 0, 7); g.fill(); break;
    case 'eraser': g.save(); g.rotate(-0.6); g.strokeRect(-26, -14, 52, 28); g.beginPath(); g.moveTo(-4, -14); g.lineTo(-4, 14); g.stroke(); g.restore(); P([[-30, 30], [30, 30]]); break;
    case 'emp': g.beginPath(); g.arc(0, 0, 30, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, 18, 0, 7); g.stroke(); P([[4, -14], [-6, 2], [4, 2], [-4, 14]]); break;
    case 'teleport': g.beginPath(); g.ellipse(-14, 0, 10, 28, 0, 0, 7); g.stroke(); P([[-2, 0], [32, 0]]); P([[20, -12], [32, 0], [20, 12]]); break;
    case 'decoy': g.globalAlpha = 0.5; P([[-30, 20], [-10, -24], [10, 20], [-10, 10]], true); g.globalAlpha = 1; P([[-10, 24], [10, -24], [30, 24], [10, 14]], true); break;
    case 'magnet': g.beginPath(); g.moveTo(-24, -30); g.lineTo(-24, 4); g.arc(0, 4, 24, Math.PI, 0, true); g.lineTo(24, -30); g.stroke(); P([[-32, -30], [-16, -30]]); P([[16, -30], [32, -30]]); break;
    case 'reverse': g.beginPath(); g.arc(0, 0, 26, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); P([[14, -28], [22, -14], [8, -10]]); g.beginPath(); g.arc(0, 0, 26, Math.PI * 0.1, Math.PI * 0.9); g.stroke(); P([[-14, 28], [-22, 14], [-8, 10]]); break;
  }
  g.restore();
}

const iconCache = new Map<string, HTMLCanvasElement>();
export function powerIconCanvas(id: PowerId, badge = true): HTMLCanvasElement {
  const key = id + badge;
  let c = iconCache.get(key);
  if (c) return c;
  const [cv, g] = canvas(128, 128);
  const spec = POWERS[id];
  const rc = RARITY_COLOR[spec.rarity];
  if (badge) {
    g.save(); g.translate(64, 64);
    g.beginPath();
    for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; g.lineTo(Math.cos(a) * 58, Math.sin(a) * 58); }
    g.closePath();
    const grd = g.createRadialGradient(0, 0, 4, 0, 0, 60);
    grd.addColorStop(0, hex(spec.color, 0.45)); grd.addColorStop(1, 'rgba(5,2,20,0.92)');
    g.fillStyle = grd; g.fill();
    g.lineWidth = 5; g.strokeStyle = hex(rc, 1); g.shadowColor = hex(rc, 1); g.shadowBlur = 14; g.stroke();
    g.restore();
  }
  g.strokeStyle = '#fff'; g.fillStyle = '#fff';
  g.shadowColor = hex(spec.color, 1); g.shadowBlur = 16;
  glyph(g, id);
  iconCache.set(key, cv);
  return cv;
}
export function powerIconURL(id: PowerId) { return powerIconCanvas(id).toDataURL(); }
export function powerIconTex(id: PowerId) { return cached(`pi${id}`, () => tex(powerIconCanvas(id), false)); }
