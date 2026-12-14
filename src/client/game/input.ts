// Keyboard + gamepad + mouse input aggregation.
export interface InputState { th: number; st: number; jump: boolean; boost: boolean; power: boolean; ability: boolean }

class InputManager {
  keys = new Set<string>();
  mouseDX = 0;
  mouseDown = false;
  wheel = 0;
  private pressed = new Set<string>();
  enabled = true;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    const canvas = document.getElementById('gl')!;
    canvas.addEventListener('mousedown', (e) => { if (e.button === 0 || e.button === 2) this.mouseDown = true; });
    window.addEventListener('mouseup', () => { this.mouseDown = false; });
    window.addEventListener('mousemove', (e) => { if (this.mouseDown) this.mouseDX += e.movementX; });
    canvas.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Was this key pressed since the last call (edge)? */
  consume(code: string) {
    const p = this.pressed.has(code);
    this.pressed.delete(code);
    return p;
  }
  clearEdges() { this.pressed.clear(); }

  private pad(): Gamepad | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  sample(): InputState {
    const k = this.keys;
    let th = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let st = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let jump = k.has('Space');
    let boost = k.has('ShiftLeft') || k.has('ShiftRight');
    let power = k.has('KeyE');
    let ability = k.has('KeyQ');
    const gp = this.pad();
    if (gp) {
      const ax = gp.axes[0] ?? 0;
      if (Math.abs(ax) > 0.15) st = ax;
      const rt = gp.buttons[7]?.value ?? 0, lt = gp.buttons[6]?.value ?? 0;
      if (rt > 0.05 || lt > 0.05) th = rt - lt;
      jump ||= !!gp.buttons[0]?.pressed;
      boost ||= !!gp.buttons[1]?.pressed || !!gp.buttons[5]?.pressed;
      power ||= !!gp.buttons[2]?.pressed;
      ability ||= !!gp.buttons[3]?.pressed || !!gp.buttons[4]?.pressed;
      const rx = gp.axes[2] ?? 0;
      if (Math.abs(rx) > 0.2) this.mouseDX += rx * 12;
    }
    if (!this.enabled) return { th: 0, st: 0, jump: false, boost: false, power: false, ability: false };
    return { th, st, jump, boost, power, ability };
  }

  takeMouse() { const d = this.mouseDX; this.mouseDX = 0; return d; }
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }
}

export const input = new InputManager();
