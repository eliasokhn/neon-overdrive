// Renders a light trail as solid glowing walls (two side faces + a bright top),
// exactly matching the collision geometry used by the server.
import * as THREE from 'three';
import { TP_SOLID, TP_STEALTH, type Trail } from '../../shared/trails';

const vert = /* glsl */ `
  attribute float aEdge; attribute float aAlpha; attribute float aDist;
  varying float vEdge; varying float vAlpha; varying float vDist; varying float vFog;
  void main(){
    vEdge = aEdge; vAlpha = aAlpha; vDist = aDist;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFog = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const frag = /* glsl */ `
  uniform vec3 color; uniform float time; uniform float opacity; uniform vec3 fogColor; uniform float fogDensity;
  varying float vEdge; varying float vAlpha; varying float vDist; varying float vFog;
  void main(){
    float top = smoothstep(0.82, 1.0, vEdge);
    float bottom = smoothstep(0.12, 0.0, vEdge);
    float pulse = 0.5 + 0.5 * sin(vDist * 0.6 - time * 9.0);
    float scan = step(0.86, fract(vEdge * 6.0 - time * 0.7)) * 0.25;
    float body = 0.28 + 0.2 * pulse + scan;
    float a = clamp(body + top * 1.6 + bottom * 0.8, 0.0, 2.5);
    vec3 col = color * (0.55 + top * 1.8 + bottom * 0.8 + pulse * 0.25) + vec3(top * 0.35);
    float fog = 1.0 - exp(-fogDensity * fogDensity * vFog * vFog);
    float nearFade = smoothstep(1.5, 10.0, vFog);
    col = mix(col, fogColor * 0.4, fog * 0.85);
    gl_FragColor = vec4(col, a * vAlpha * opacity * 0.55 * nearFade);
  }`;

export class TrailMesh {
  mesh: THREE.Mesh;
  head: THREE.Mesh;
  private geo = new THREE.BufferGeometry();
  private headGeo = new THREE.BufferGeometry();
  private cap = 0;
  private pos!: Float32Array; private edge!: Float32Array; private alpha!: Float32Array; private dist!: Float32Array;
  private hpos = new Float32Array(12 * 3); private hedge = new Float32Array(12); private halpha = new Float32Array(12); private hdist = new Float32Array(12);
  material: THREE.ShaderMaterial;
  dirty = true;
  stealthAlpha = 1;

  constructor(color: number, scene: THREE.Scene, fog: THREE.FogExp2 | null) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        color: { value: new THREE.Color(color) }, time: { value: 0 }, opacity: { value: 1 },
        fogColor: { value: fog ? fog.color.clone() : new THREE.Color(0) }, fogDensity: { value: fog ? fog.density : 0 },
      },
      vertexShader: vert, fragmentShader: frag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.alloc(256);
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.headGeo.setAttribute('position', new THREE.BufferAttribute(this.hpos, 3));
    this.headGeo.setAttribute('aEdge', new THREE.BufferAttribute(this.hedge, 1));
    this.headGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.halpha, 1));
    this.headGeo.setAttribute('aDist', new THREE.BufferAttribute(this.hdist, 1));
    this.headGeo.setIndex(QUAD_INDEX(3));
    this.head = new THREE.Mesh(this.headGeo, this.material);
    this.head.frustumCulled = false;
    this.head.renderOrder = 2;
    scene.add(this.mesh, this.head);
  }

  private alloc(segs: number) {
    this.cap = segs;
    const v = segs * 12;
    this.pos = new Float32Array(v * 3); this.edge = new Float32Array(v); this.alpha = new Float32Array(v); this.dist = new Float32Array(v);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aEdge', new THREE.BufferAttribute(this.edge, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.geo.setAttribute('aDist', new THREE.BufferAttribute(this.dist, 1));
    this.geo.setIndex(QUAD_INDEX(segs * 3));
  }

  setColor(c: number) { this.material.uniforms.color.value.set(c); }

  /** Write one segment's 3 quads (left wall, right wall, top) at vertex offset o. */
  private static writeSeg(pos: Float32Array, edge: Float32Array, alpha: Float32Array, dist: Float32Array, o: number,
    ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, h: number, al0: number, al1: number, d0: number, d1: number) {
    let dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    const nx = -dz * w / 2, nz = dx * w / 2;
    const quads = [
      // left wall
      [ax - nx, ay, az - nz, 0, bx - nx, by, bz - nz, 0, bx - nx, by + h, bz - nz, 1, ax - nx, ay + h, az - nz, 1],
      // right wall
      [ax + nx, ay, az + nz, 0, bx + nx, by, bz + nz, 0, bx + nx, by + h, bz + nz, 1, ax + nx, ay + h, az + nz, 1],
      // top
      [ax - nx, ay + h, az - nz, 1, bx - nx, by + h, bz - nz, 1, bx + nx, by + h, bz + nz, 1, ax + nx, ay + h, az + nz, 1],
    ];
    for (const q of quads) {
      for (let k = 0; k < 4; k++) {
        const vi = o + k;
        pos[vi * 3] = q[k * 4]; pos[vi * 3 + 1] = q[k * 4 + 1]; pos[vi * 3 + 2] = q[k * 4 + 2];
        edge[vi] = q[k * 4 + 3];
        const atB = k === 1 || k === 2;
        alpha[vi] = atB ? al1 : al0;
        dist[vi] = atB ? d1 : d0;
      }
      o += 4;
    }
  }

  /** Rebuild from trail data. viewerOwns: stealth segments are faint for others. */
  rebuild(trail: Trail, viewerOwns: boolean) {
    const pts = trail.pts;
    const n = Math.max(0, pts.length - 1);
    if (n > this.cap) this.alloc(Math.max(n + 64, this.cap * 2));
    let segs = 0;
    let acc = 0;
    const fadeLen = 8;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const l = trail.segLen[i] ?? 0;
      const d0 = acc; acc += l;
      if (!(b.f & TP_SOLID)) continue;
      const stealth = (b.f & TP_STEALTH) !== 0 && !viewerOwns ? 0.07 : (b.f & TP_STEALTH) ? 0.45 : 1;
      const al0 = Math.min(1, d0 / fadeLen) * stealth, al1 = Math.min(1, acc / fadeLen) * stealth;
      TrailMesh.writeSeg(this.pos, this.edge, this.alpha, this.dist, segs * 12, a.x, a.y + 0.02, a.z, b.x, b.y + 0.02, b.z, b.w, b.h, al0, al1, d0, acc);
      segs++;
    }
    this.geo.setDrawRange(0, segs * 18);
    for (const k of ['position', 'aEdge', 'aAlpha', 'aDist']) (this.geo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    this.dirty = false;
  }

  /** Live segment from the last trail point to the bike's current exhaust. */
  updateHead(trail: Trail, x: number, y: number, z: number, visible: boolean, w: number, h: number, stealth: number) {
    const last = trail.last();
    if (!visible || !last) { this.head.visible = false; return; }
    const d = Math.hypot(x - last.x, z - last.z);
    if (d < 0.05 || d > 12) { this.head.visible = false; return; }
    this.head.visible = true;
    TrailMesh.writeSeg(this.hpos, this.hedge, this.halpha, this.hdist, 0, last.x, last.y + 0.02, last.z, x, y + 0.02, z, w, h, stealth, stealth * 0.6, 0, d);
    for (const k of ['position', 'aEdge', 'aAlpha', 'aDist']) (this.headGeo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
  }

  tick(time: number) { this.material.uniforms.time.value = time; }

  dispose(scene: THREE.Scene) {
    scene.remove(this.mesh, this.head);
    this.geo.dispose(); this.headGeo.dispose(); this.material.dispose();
  }
}

function QUAD_INDEX(quads: number) {
  const idx = new Uint32Array(quads * 6);
  for (let q = 0; q < quads; q++) {
    const v = q * 4, i = q * 6;
    idx[i] = v; idx[i + 1] = v + 1; idx[i + 2] = v + 2; idx[i + 3] = v; idx[i + 4] = v + 2; idx[i + 5] = v + 3;
  }
  return new THREE.BufferAttribute(idx, 1);
}
