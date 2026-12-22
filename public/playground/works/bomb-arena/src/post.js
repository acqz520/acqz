// 炸弹擂台 · 后期处理：HDR 渲染 → 辉光 → 冲击波扭曲 + 色差 + 色调映射 + 暗角
import * as THREE from './vendor/three.min.js';

const WAVES = 4;
const FINAL = {
  uniforms: {
    tDiffuse: { value: null }, exposure: { value: 0.66 }, sat: { value: 1.0 }, vig: { value: 0.32 }, ca: { value: 0 }, doom: { value: 0 }, aspect: { value: 1 }, time: { value: 0 },
    waves: { value: Array.from({ length: WAVES }, () => new THREE.Vector4(0, 0, 0, 0)) },   // 屏幕 uv、半径、强度
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
uniform sampler2D tDiffuse; uniform float exposure, sat, vig, ca, doom, aspect, time; uniform vec4 waves[${WAVES}];
varying vec2 vUv;
// Khronos PBR Neutral：只压高光，中间调不褪色
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b)), off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= off;
  float p = max(c.r, max(c.g, c.b));
  if (p < 0.76) return c;
  float d = 0.24, np = 1.0 - d * d / (p + d - 0.76);
  c *= np / p;
  float g = 1.0 - 1.0 / (0.07 * (p - np) + 1.0);
  return mix(c, vec3(np), g);
}
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = vUv, push = vec2(0.0);
  for (int i = 0; i < ${WAVES}; i++) {
    vec4 w = waves[i];
    if (w.w <= 0.0) continue;
    vec2 d = (uv - w.xy) * vec2(aspect, 1.0);
    d.y *= 1.25;                                   // 镜头是俯视的，波纹压扁一点
    float r = length(d), band = (r - w.z) / 0.035;
    push -= normalize(d + 1e-5) / vec2(aspect, 1.0) * exp(-band * band) * w.w;
  }
  uv = clamp(uv + push, 0.001, 0.999);
  vec2 c = uv - 0.5;
  float k = ca * dot(c, c) + length(push) * 0.35;
  vec2 dir = c * k;
  vec3 col = vec3(texture2D(tDiffuse, uv + dir).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - dir).b);
  col = neutral(max(col, vec3(0.0)) * exposure);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(l), col, sat), vec3(0.0));
  float e = smoothstep(0.35, 0.85, length((vUv - 0.5) * vec2(1.05, 1.0)) * 1.15);
  col *= 1.0 - vig * e;
  col = mix(col, col * vec3(1.12, 0.8, 0.74) + vec3(0.16, 0.012, 0.0) * e, doom);   // 缩圈后整体偏红
  col = toSRGB(clamp(col, 0.0, 1.0));
  col += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.r = renderer;
    const mk = (samples) => new THREE.EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples }));
    this.mk = mk; this.scene = scene; this.camera = camera; this.level = 0;
    this.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.55, 1.0);
    this.final = new THREE.ShaderPass(FINAL);
    this.u = this.final.uniforms;
    this.waves = [];
    this.build(4);
    this.slow = 0; this.frames = 0; this.lastT = 0;
  }
  build(samples) {
    if (this.c) this.c.dispose();
    this.c = this.mk(samples);
    this.c.addPass(new THREE.RenderPass(this.scene, this.camera));
    this.c.addPass(this.bloom); this.c.addPass(this.final);
  }
  resize(w, h) {
    this.w = w; this.h = h;
    this.c.setPixelRatio(this.r.getPixelRatio()); this.c.setSize(w, h);
    const pr = this.r.getPixelRatio();
    this.bloom.setSize(w * pr * 0.5, h * pr * 0.5);   // 辉光半分辨率就够
    this.u.aspect.value = w / h;
  }
  wave(x, z, t0, size, power) { if (this.waves.length >= WAVES) this.waves.shift(); this.waves.push({ x, z, t0, size, power }); }
  // 画得慢就自动降档：先降分辨率，再关辉光和抗锯齿。返回 true 表示要重新 resize
  watch() {
    const t = performance.now(), d = t - this.lastT; this.lastT = t;
    if (document.hidden || d > 250 || this.level >= 2) { this.slow = this.frames = 0; return false; }
    this.frames++; this.slow += d;
    if (this.frames < 120) return false;
    const avg = this.slow / this.frames; this.frames = this.slow = 0;
    if (avg < 27 && !this.force) return false;
    if (this.force) this.force--;   // 调试：window.bombArena.r3.post.force = 1 强制降一档
    this.level++;
    if (this.level === 1) this.r.setPixelRatio(Math.min(1.25, this.r.getPixelRatio()));
    else { this.r.setPixelRatio(1); this.bloom.enabled = false; this.build(0); }
    return true;
  }
  render(now) {
    const v = this.v || (this.v = new THREE.Vector3()), U = this.u.waves.value;
    this.waves = this.waves.filter((w) => now - w.t0 < 520);
    for (let i = 0; i < WAVES; i++) {
      const w = this.waves[i];
      if (!w || now < w.t0) { U[i].w = 0; continue; }
      const k = (now - w.t0) / 520;
      v.set(w.x, 0.3, w.z).project(this.camera); const cx = v.x * 0.5 + 0.5, cy = v.y * 0.5 + 0.5;
      v.set(w.x + 1, 0.3, w.z).project(this.camera); const unit = Math.abs(v.x * 0.5 + 0.5 - cx) * this.u.aspect.value;
      U[i].set(cx, cy, unit * w.size * (1 - (1 - k) * (1 - k)), 0.016 * w.power * (1 - k));
    }
    this.u.time.value = now % 1000;
    this.c.render();
  }
}
