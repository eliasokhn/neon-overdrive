import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { prefs } from '../prefs';

// Radial speed blur + chromatic aberration + vignette (the "motion blur" pass).
const SpeedShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    strength: { value: 0 },
    aberration: { value: 0 },
    vignette: { value: 0.35 },
    hit: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float strength; uniform float aberration; uniform float vignette; uniform float hit;
    varying vec2 vUv;
    void main(){
      vec2 c = vec2(0.5, 0.52);
      vec2 d = vUv - c;
      float r = length(d);
      vec4 acc = vec4(0.0);
      float k = strength * smoothstep(0.12, 0.7, r);
      for (int i = 0; i < 8; i++) {
        float f = float(i) / 7.0;
        acc += texture2D(tDiffuse, c + d * (1.0 - k * f * 0.09));
      }
      vec4 col = acc / 8.0;
      float ab = aberration * r * 0.012;
      col.r = mix(col.r, texture2D(tDiffuse, vUv + d * ab).r, 0.8);
      col.b = mix(col.b, texture2D(tDiffuse, vUv - d * ab).b, 0.8);
      float v = smoothstep(0.95, 0.25, r * (1.0 + vignette));
      col.rgb *= mix(1.0, v, 0.75);
      col.rgb = mix(col.rgb, vec3(1.0, 0.1, 0.25), hit * smoothstep(0.25, 0.8, r) * 0.6);
      gl_FragColor = col;
    }`,
};

export class Engine {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  renderPass: RenderPass;
  bloom: UnrealBloomPass;
  speed: ShaderPass;
  camera = new THREE.PerspectiveCamera(70, 1, 0.1, 4000);
  scene = new THREE.Scene();
  private w = 1; private h = 1;

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.4, 0.88);
    this.composer.addPass(this.bloom);
    this.speed = new ShaderPass(SpeedShader);
    this.composer.addPass(this.speed);
    this.composer.addPass(new OutputPass());
    this.applyQuality();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  applyQuality() {
    const q = prefs.quality;
    const dpr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.25 : 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = q === 'high';
    this.bloom.enabled = q !== 'low';
    this.bloom.strength = q === 'high' ? 0.62 : 0.5;
    this.resize();
  }

  setScene(scene: THREE.Scene) {
    this.scene = scene;
    this.renderPass.scene = scene;
  }

  resize() {
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.renderer.setSize(this.w, this.h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(this.w, this.h);
    const bs = prefs.quality === 'high' ? 0.5 : 0.35;
    this.bloom.resolution.set(this.w * bs, this.h * bs);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
  }

  render(speedFx = 0, hit = 0) {
    const u = this.speed.uniforms;
    u.strength.value = prefs.motionBlur ? speedFx : 0;
    u.aberration.value = speedFx * 1.4 + hit * 2;
    u.hit.value = hit;
    this.renderPass.camera = this.camera;
    this.composer.render();
  }
}
