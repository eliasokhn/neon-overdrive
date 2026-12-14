// Fully procedural Web Audio: bike engines, SFX and a synthwave soundtrack.
// No audio files needed.
import type { BikeSpec } from '../../shared/bikes';
import type { PowerId } from '../../shared/types';
import { prefs } from '../prefs';

class EngineVoice {
  private o1: OscillatorNode; private o2: OscillatorNode; private sub: OscillatorNode;
  private filter: BiquadFilterNode; private gain: GainNode; private pan: StereoPannerNode;
  private lfo: OscillatorNode; private lfoGain: GainNode;
  constructor(private ctx: AudioContext, out: AudioNode, public spec: BikeSpec) {
    const e = spec.engine;
    this.o1 = ctx.createOscillator(); this.o1.type = e.wave;
    this.o2 = ctx.createOscillator(); this.o2.type = e.wave; this.o2.detune.value = e.detune;
    this.sub = ctx.createOscillator(); this.sub.type = 'sine';
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 4;
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 28;
    this.lfoGain = ctx.createGain(); this.lfoGain.gain.value = e.growl * 0.4;
    const mix = ctx.createGain(); mix.gain.value = 1;
    this.lfo.connect(this.lfoGain).connect(mix.gain);
    this.o1.connect(this.filter); this.o2.connect(this.filter); this.sub.connect(this.filter);
    this.filter.connect(mix).connect(this.gain).connect(this.pan).connect(out);
    const t = ctx.currentTime;
    for (const o of [this.o1, this.o2, this.sub, this.lfo]) o.start(t);
  }
  set(speed: number, boosting: boolean, vol: number, pan: number) {
    const t = this.ctx.currentTime;
    const e = this.spec.engine;
    const f = Math.abs(speed) / this.spec.maxSpeed;
    const freq = e.base * (0.6 + f * 2.1) * (boosting ? 1.25 : 1);
    this.o1.frequency.setTargetAtTime(freq, t, 0.06);
    this.o2.frequency.setTargetAtTime(freq * 1.005, t, 0.06);
    this.sub.frequency.setTargetAtTime(freq / 2, t, 0.06);
    this.lfo.frequency.setTargetAtTime(20 + f * 40, t, 0.1);
    this.filter.frequency.setTargetAtTime(300 + f * 2400 + (boosting ? 1800 : 0), t, 0.08);
    this.gain.gain.setTargetAtTime(vol * (0.05 + f * 0.09), t, 0.08);
    this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05);
  }
  stop() {
    const t = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(0, t, 0.05);
    setTimeout(() => { for (const o of [this.o1, this.o2, this.sub, this.lfo]) { try { o.stop(); } catch { /* */ } } this.pan.disconnect(); }, 300);
  }
}

export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode; private music!: GainNode; private sfx!: GainNode;
  private noiseBuf!: AudioBuffer;
  private engines = new Map<number, EngineVoice>();
  private musicTimer: number | null = null;
  private musicMode: 'menu' | 'race' | null = null;
  private step = 0; private nextNote = 0;

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master = this.ctx.createGain(); this.master.connect(comp).connect(this.ctx.destination);
    this.music = this.ctx.createGain(); this.music.connect(this.master);
    this.sfx = this.ctx.createGain(); this.sfx.connect(this.master);
    this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    if (this.musicMode) { const m = this.musicMode; this.musicMode = null; this.playMusic(m); }
  }

  applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = prefs.master;
    this.music.gain.value = prefs.music * 0.5;
    this.sfx.gain.value = prefs.sfx;
  }

  // ------------------------------------------------------------------ engines
  engine(slot: number, spec: BikeSpec, speed: number, boosting: boolean, vol: number, pan: number) {
    if (!this.ctx) return;
    let v = this.engines.get(slot);
    if (!v || v.spec.id !== spec.id) { v?.stop(); v = new EngineVoice(this.ctx, this.sfx, spec); this.engines.set(slot, v); }
    v.set(speed, boosting, vol, pan);
  }
  stopEngine(slot: number) { const v = this.engines.get(slot); if (v) { v.stop(); this.engines.delete(slot); } }
  stopAllEngines() { for (const s of [...this.engines.keys()]) this.stopEngine(s); }
  engineSlots() { return [...this.engines.keys()]; }

  // ------------------------------------------------------------------ primitives
  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  private tone(freq: number, type: OscillatorType, dur: number, vol: number, when = 0, slideTo?: number, out?: AudioNode) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain(); this.env(g, t, 0.005, vol, dur);
    o.connect(g).connect(out ?? this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }
  private noise(dur: number, vol: number, freq: number, q = 1, when = 0, type: BiquadFilterType = 'bandpass', sweepTo?: number, out?: AudioNode) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = this.ctx.createGain(); this.env(g, t, 0.004, vol, dur);
    s.connect(f).connect(g).connect(out ?? this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.1);
  }

  // ------------------------------------------------------------------ sfx
  click() { this.tone(1400, 'square', 0.05, 0.05); this.tone(2100, 'sine', 0.06, 0.04, 0.02); }
  hover() { this.tone(900, 'sine', 0.04, 0.025); }
  explosion(vol = 1) {
    this.noise(1.4, 0.9 * vol, 900, 0.6, 0, 'lowpass', 60);
    this.tone(120, 'sine', 0.9, 0.7 * vol, 0, 30);
    this.noise(0.25, 0.5 * vol, 3000, 0.8);
    this.tone(55, 'triangle', 1.2, 0.5 * vol, 0.05, 25);
  }
  jump() { this.noise(0.3, 0.25, 600, 2, 0, 'bandpass', 2400); }
  land(hard: boolean) { this.tone(hard ? 70 : 110, 'sine', 0.2, hard ? 0.5 : 0.25, 0, 40); this.noise(0.12, hard ? 0.3 : 0.12, 400, 1, 0, 'lowpass'); }
  boostStart() { this.noise(0.6, 0.35, 300, 1.5, 0, 'bandpass', 4000); this.tone(200, 'sawtooth', 0.4, 0.08, 0, 600); }
  pad() { this.tone(300, 'square', 0.3, 0.12, 0, 1200); this.noise(0.4, 0.2, 800, 2, 0, 'bandpass', 5000); }
  wall(v: number) { this.noise(0.25, Math.min(0.6, v / 60), 2200, 3, 0, 'bandpass', 600); }
  pickup() { [660, 880, 1320].forEach((f, i) => this.tone(f, 'triangle', 0.12, 0.18, i * 0.06)); }
  shieldHit() { this.tone(1800, 'sine', 0.5, 0.25, 0, 300); this.noise(0.3, 0.3, 5000, 4); }
  stunt() { [880, 1175, 1568].forEach((f, i) => this.tone(f, 'square', 0.08, 0.08, i * 0.05)); }
  countdown(go: boolean) { this.tone(go ? 1320 : 660, 'square', go ? 0.5 : 0.18, 0.18); if (go) this.tone(660, 'sawtooth', 0.5, 0.1); }
  elimFeed() { this.tone(520, 'triangle', 0.12, 0.12); this.tone(390, 'triangle', 0.2, 0.1, 0.1); }
  debuffed() { this.tone(400, 'sawtooth', 0.4, 0.15, 0, 120); }
  checkpoint() { this.tone(988, 'triangle', 0.12, 0.2); this.tone(1480, 'triangle', 0.2, 0.18, 0.08); }
  victory() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, 'square', 0.22, 0.14, i * 0.14)); this.tone(130, 'sawtooth', 1.2, 0.12, 0.3); }
  defeat() { [440, 349, 262, 196].forEach((f, i) => this.tone(f, 'sawtooth', 0.35, 0.12, i * 0.22)); }
  power(id: PowerId) {
    switch (id) {
      case 'shield': this.tone(400, 'sine', 0.6, 0.2, 0, 1200); this.tone(800, 'triangle', 0.5, 0.1, 0.05, 1600); break;
      case 'speed': this.boostStart(); this.tone(300, 'square', 0.5, 0.1, 0, 1500); break;
      case 'infinite': [523, 659, 784, 988].forEach((f, i) => this.tone(f, 'sine', 0.3, 0.12, i * 0.05)); break;
      case 'freeze': this.noise(0.8, 0.3, 6000, 6, 0, 'highpass'); this.tone(2400, 'sine', 0.6, 0.1, 0, 800); break;
      case 'slow': this.tone(600, 'sawtooth', 0.8, 0.15, 0, 80); break;
      case 'ghost': this.tone(300, 'sine', 1.0, 0.15, 0, 900); this.tone(303, 'sine', 1.0, 0.15, 0, 905); break;
      case 'eraser': this.noise(0.6, 0.4, 1200, 2, 0, 'bandpass', 8000); break;
      case 'emp': this.tone(90, 'square', 0.7, 0.3, 0, 30); this.noise(0.6, 0.4, 3000, 1, 0, 'lowpass', 100); break;
      case 'teleport': this.tone(200, 'sine', 0.3, 0.2, 0, 2400); this.tone(2400, 'sine', 0.3, 0.12, 0.25, 300); break;
      case 'decoy': this.tone(700, 'triangle', 0.15, 0.12); this.tone(700, 'triangle', 0.15, 0.08, 0.12); break;
      case 'magnet': this.tone(150, 'sawtooth', 0.6, 0.12, 0, 300); break;
      case 'reverse': this.tone(800, 'square', 0.3, 0.12, 0, 200); this.tone(200, 'square', 0.3, 0.12, 0.25, 800); break;
    }
  }
  private hum: { g: GainNode; f: BiquadFilterNode } | null = null;
  /** Continuous electric crackle while your trail is being laid down. */
  trailHum(level: number) {
    if (!this.ctx) return;
    if (!this.hum) {
      const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 180; f.Q.value = 6;
      const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 82;
      const og = this.ctx.createGain(); og.gain.value = 0.25;
      const g = this.ctx.createGain(); g.gain.value = 0;
      n.connect(f).connect(g); o.connect(og).connect(f);
      g.connect(this.sfx); n.start(); o.start();
      this.hum = { g, f };
    }
    const t = this.ctx.currentTime;
    this.hum.g.gain.setTargetAtTime(level * 0.12, t, 0.1);
    this.hum.f.frequency.setTargetAtTime(140 + level * 160, t, 0.1);
  }
  ability() { this.tone(500, 'sawtooth', 0.25, 0.12, 0, 1400); this.noise(0.3, 0.2, 2500, 3); }

  // ------------------------------------------------------------------ music
  playMusic(mode: 'menu' | 'race') {
    if (this.musicMode === mode) return;
    this.musicMode = mode;
    if (!this.ctx) return;
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.step = 0;
    this.nextNote = this.ctx.currentTime + 0.1;
    this.musicTimer = window.setInterval(() => this.schedule(), 50);
  }
  stopMusic() { if (this.musicTimer) clearInterval(this.musicTimer); this.musicTimer = null; this.musicMode = null; }

  private schedule() {
    const ctx = this.ctx!;
    const race = this.musicMode === 'race';
    const bpm = race ? 126 : 96;
    const sixteenth = 60 / bpm / 4;
    // Am - F - C - G progression (root notes in Hz)
    const roots = [110, 87.31, 130.81, 98];
    const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
    while (this.nextNote < ctx.currentTime + 0.15) {
      const s = this.step % 16;
      const bar = Math.floor(this.step / 16) % 4;
      const t = this.nextNote - ctx.currentTime;
      const root = roots[bar];
      // kick
      if (s % 4 === 0 && (race || s === 0 || s === 8)) { this.tone(140, 'sine', 0.22, race ? 0.55 : 0.4, t, 45, this.music); }
      // snare
      if (race && (s === 4 || s === 12)) this.noise(0.16, 0.22, 1800, 0.7, t, 'bandpass', undefined, this.music);
      // hats
      if (race ? s % 2 === 1 : s % 4 === 2) this.noise(0.04, 0.07, 8000, 1, t, 'highpass', undefined, this.music);
      // bass (octave pump)
      if (race ? s % 2 === 0 : s % 4 === 0) this.tone(s % 4 === 2 ? root * 2 : root, 'sawtooth', sixteenth * 1.6, 0.11, t, undefined, this.music);
      // arp
      const ch = chords[bar];
      if (race ? true : s % 2 === 0) {
        const n = ch[(s * 7) % 3] * (s % 8 < 4 ? 2 : 1);
        this.tone(n, race ? 'square' : 'triangle', sixteenth * 0.9, race ? 0.035 : 0.05, t, undefined, this.music);
      }
      // pad on bar start
      if (s === 0) for (const f of ch) this.tone(f, 'sawtooth', sixteenth * 15, 0.018, t, undefined, this.music);
      this.nextNote += sixteenth;
      this.step++;
    }
  }
}

export const audio = new Audio();
