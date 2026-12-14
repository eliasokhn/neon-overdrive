import './ui/styles.css';
import { App } from './app';

function boot() {
  try {
    const test = document.createElement('canvas').getContext('webgl2');
    if (!test) throw new Error('WebGL2 not available');
    (window as unknown as { app: App }).app = new App();
  } catch (e) {
    document.getElementById('ui')!.innerHTML = `<div class="loading" style="pointer-events:auto"><div style="text-align:center;max-width:520px;line-height:1.6">
      <div style="font-size:22px">NEON OVERDRIVE</div><p style="font-family:Rajdhani,sans-serif;letter-spacing:1px">Your browser could not start 3D graphics (WebGL2).<br>Try an up-to-date Chrome, Edge or Firefox with hardware acceleration enabled.</p>
      <small style="opacity:.6">${String((e as Error).message)}</small></div></div>`;
    console.error(e);
  }
}
boot();
