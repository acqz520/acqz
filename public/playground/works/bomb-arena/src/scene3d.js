// 炸弹擂台 · 3D 画面（three.js）
// 场景：Kenney Platformer Kit 的方块、木箱、树和花草（CC0），角色是 RobotExpressive（CC0），来源见 models/LICENSE.txt。
// 粒子贴图沿用 art/ 里 Kenney 的爆炸、烟雾和粒子图。坐标：格子 (x, y) 的中心在世界 (x - 7, 0, y - 6)，一格一个单位，地面顶在 y = 0。
// 纯画面，不影响对局：app.js 每帧调 render(g, v)，有事件时调 explode / boxBreak / … 这些方法加特效。
import * as THREE from './vendor/three.min.js';
import { MODELS } from './models.gen.js';
import { IMG } from './art.js';
import { WALL, BOX, RULES } from './engine.js';
import { SEAT_COLORS, ITEM_STYLE } from './palette.js';
import { blastCells } from './render.js';

const W = RULES.width, H = RULES.height;
const wx = (x) => x - (W - 1) / 2, wz = (y) => y - (H - 1) / 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = (k) => 1 - (1 - k) * (1 - k);
const easeOutBack = (k) => { const c = 1.7; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
const FIRE = ['#ffe066', '#ffc53d', '#ff9f1a', '#ff7a00', '#ff5a1f', '#f03e3e'];
// 机器人用更饱和的座位色（色调映射会把粉彩色冲淡）
const ROBOT_COLORS = ['#ff2e2e', '#1f7cff', '#1fc94a', '#ffbb00'];
const RAIN_COLOR = '#ff3b3b';
const isBorder = (x, y) => x === 0 || y === 0 || x === W - 1 || y === H - 1;
const cellHash = (x, y) => { let h = Math.imul(x * 374761393 + y * 668265263, 1274126177); h ^= h >>> 13; return ((h >>> 0) % 1000) / 1000; };

// 十六进制颜色 → 0..1 的 sRGB 数组（粒子着色器直接用，不走色彩管理）
const hexCache = new Map();
function rgb(hex) {
  let c = hexCache.get(hex);
  if (!c) { const n = parseInt(hex.slice(1), 16); c = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; hexCache.set(hex, c); }
  return c;
}

// ---------------- 粒子：一组 Points，贴图是一张图集，每个粒子带大小、旋转、颜色、透明度、帧号 ----------------
const VS = `
attribute vec4 c4; attribute vec2 sa; attribute float fr;
uniform float scale;
varying vec4 vC; varying float vA; varying float vF;
void main() {
  vC = c4; vA = sa.y; vF = fr;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = sa.x * scale / -mv.z;
}`;
const FS = `
uniform sampler2D map; uniform vec2 grid;
varying vec4 vC; varying float vA; varying float vF;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vA), s = sin(vA);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) * 1.414 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) discard;
  float f = floor(vF + 0.5), col = mod(f, grid.x), row = floor(f / grid.x);
  vec4 t = texture2D(map, vec2((col + p.x) / grid.x, 1.0 - (row + p.y) / grid.y));
  float a = t.a * vC.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(t.rgb * vC.rgb, a);
}`;

class Particles {
  constructor(scene, map, cols, rows, blending, max = 1600, order = 10) {
    this.max = max; this.list = [];
    this.pos = new Float32Array(max * 3); this.c4 = new Float32Array(max * 4); this.sa = new Float32Array(max * 2); this.fr = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    const attr = (name, arr, n) => { const a = new THREE.BufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    this.aPos = attr('position', this.pos, 3); this.aC = attr('c4', this.c4, 4); this.aSa = attr('sa', this.sa, 2); this.aFr = attr('fr', this.fr, 1);
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, scale: { value: 600 }, grid: { value: new THREE.Vector2(cols, rows) } },
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false; this.points.renderOrder = order;
    scene.add(this.points);
  }
  // p: { x,y,z, vx,vy,vz, g, drag, floor, s0,s1, a0,a1, rot,vr, color, f (帧) | anim:[f0,n], life, t0, fadeIn }
  add(p) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ vx: 0, vy: 0, vz: 0, g: 0, drag: 0, rot: 0, vr: 0, a0: 1, a1: 0, f: 0, color: '#ffffff', ...p });
  }
  clear() { this.list.length = 0; this.geo.setDrawRange(0, 0); }
  update(now, dt) {
    const L = this.list;
    let w = 0;
    for (let k = 0; k < L.length; k++) if (now - L[k].t0 <= L[k].life) L[w++] = L[k];
    L.length = w;
    let n = 0;
    for (const p of L) {
      if (now < p.t0) continue;
      const k = (now - p.t0) / p.life;
      if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d; }
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt;
      if (p.floor != null && p.y < p.floor) { p.y = p.floor; p.vy = -p.vy * 0.35; p.vx *= 0.6; p.vz *= 0.6; }
      if (p.wobble) p.x += Math.sin((now - p.t0) / 180 + p.wobble) * dt * 0.5;
      const c = rgb(p.color);
      let a = lerp(p.a0, p.a1, k);
      if (p.fadeIn) a *= clamp01((now - p.t0) / p.fadeIn);
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.c4[n * 4] = c[0]; this.c4[n * 4 + 1] = c[1]; this.c4[n * 4 + 2] = c[2]; this.c4[n * 4 + 3] = a;
      this.sa[n * 2] = lerp(p.s0, p.s1, easeOut(k)); this.sa[n * 2 + 1] = p.rot;
      this.fr[n] = p.anim ? p.anim[0] + Math.min(p.anim[1] - 1, Math.floor(k * p.anim[1])) : p.f;
      n++;
    }
    this.geo.setDrawRange(0, n);
    if (n) { this.aPos.needsUpdate = true; this.aC.needsUpdate = true; this.aSa.needsUpdate = true; this.aFr.needsUpdate = true; }
  }
}

// 小方块碎片（木屑、彩纸、零件）：InstancedMesh，带重力、翻滚、落地弹跳
class Chunks {
  constructor(scene, max = 700) {
    this.max = max; this.list = [];
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.7 }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    scene.add(this.mesh);
    this.o = new THREE.Object3D(); this.c = new THREE.Color();
  }
  add(p) { if (this.list.length >= this.max) this.list.shift(); this.list.push({ vx: 0, vy: 0, vz: 0, g: 9, rx: 0, ry: 0, rz: 0, floor: 0.02, ...p }); }
  clear() { this.list.length = 0; this.mesh.count = 0; }
  update(now, dt) {
    const L = this.list;
    let w = 0;
    for (const p of L) if (now - p.t0 <= p.life) L[w++] = p;
    L.length = w;
    let n = 0;
    for (const p of L) {
      if (now < p.t0) continue;
      const k = (now - p.t0) / p.life;
      if (p.flutter) { p.vx *= Math.exp(-2.5 * dt); p.vz *= Math.exp(-2.5 * dt); p.vy = Math.max(p.vy - p.g * dt, -0.9); p.x += Math.sin((now - p.t0) / 160 + p.flutter) * dt * 0.8; }
      else p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.floor) { p.y = p.floor; p.vy = Math.abs(p.vy) > 0.6 ? -p.vy * 0.4 : 0; p.vx *= 0.55; p.vz *= 0.55; p.spin = (p.spin || 1) * 0.5; }
      const sp = p.spin ?? 1;
      p.rx += p.wx * dt * sp; p.ry += p.wy * dt * sp; p.rz += p.wz * dt * sp;
      const s = p.s * (k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1);
      this.o.position.set(p.x, p.y, p.z); this.o.rotation.set(p.rx, p.ry, p.rz); this.o.scale.set(s * p.sx, s * p.sy, s * p.sz);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(n, this.o.matrix);
      this.mesh.setColorAt(n, this.c.set(p.color));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// 图集：把几张图拼成一张，粒子按帧号取
function atlas(names, cols, rows, cell = 128) {
  const c = document.createElement('canvas');
  c.width = cols * cell; c.height = rows * cell;
  const x = c.getContext('2d');
  names.forEach((n, k) => { const im = IMG[n]; if (im) x.drawImage(im, (k % cols) * cell, Math.floor(k / cols) * cell, cell, cell); });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
const G = { circle: 0, light: 1, flame: 2, spark: 3, star: 4, star2: 5, ring: 6, muzzle: 7, trace: 8 };
const SM = { smoke: [0, 5], puff: [5, 3] };

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Arena3D {
  constructor(canvas, overlay) {
    this.canvas = canvas; this.overlay = overlay;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1.4, 0.1, 200);
    this.fx = { shake: 0, flash: 0, pulse: 0 };       // app.js 会直接改这三个值
    this.view = { az: 0, el: 0.92, zoom: 1, tAz: 0, tEl: 0.92, tZoom: 1 };
    this.fitDist = 22;
    this.last = 0;
    this.crates = new Map(); this.walls = new Map(); this.items = new Map(); this.bombs = new Map(); this.actors = new Map();
    this.labels = new Map(); this.texts = []; this.decals = []; this.rings = []; this.lights = [];
    this.rainDrop = new Map(); this.dropFall = new Map();
  }

  // ---------------- 载入模型、搭场景 ----------------
  async load() {
    const mgr = new THREE.LoadingManager();
    mgr.setURLModifier((u) => (u.includes('colormap') ? MODELS.colormap : u));
    const loader = new THREE.GLTFLoader(mgr);
    this.M = {};
    await Promise.all(Object.keys(MODELS).filter((k) => k !== 'colormap').map(async (k) => {
      const buf = await (await fetch(MODELS[k])).arrayBuffer();
      this.M[k] = await loader.parseAsync(buf, '');
    }));
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.buildWorld();
    this.buildFx();
    this.buildRobot();
  }

  proto(name) {
    let m = null;
    this.M[name].scene.traverse((o) => { if (o.isMesh && !m) m = o; });
    return m;
  }
  place(name, x, y, z, s = 1, ry = 0, parent = this.scene) {
    const m = this.proto(name).clone();
    m.position.set(x, y, z); m.scale.setScalar(s); m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  buildWorld() {
    const sc = this.scene;
    // 天空：竖向渐变，远处起雾
    sc.background = canvasTex(4, 256, (x, w, h) => {
      const gr = x.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#5fb4ff'); gr.addColorStop(0.55, '#a9dcff'); gr.addColorStop(1, '#e6f6ff');
      x.fillStyle = gr; x.fillRect(0, 0, w, h);
    });
    sc.fog = new THREE.Fog('#cfeaff', 34, 80);
    sc.add(new THREE.HemisphereLight('#eaf6ff', '#5d7f4f', 1.05));
    const sun = this.sun = new THREE.DirectionalLight('#fff1d6', 2.9);
    sun.position.set(7, 15, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 12, bottom: -12, near: 1, far: 45 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3;
    sc.add(sun);
    // 爆炸闪光用的点光源（固定 3 个，免得灯数变化导致着色器重编译）
    for (let k = 0; k < 3; k++) { const l = new THREE.PointLight('#ffab40', 0, 7, 1.6); l.position.set(0, -5, 0); sc.add(l); this.lights.push({ l, t0: -1e9 }); }

    // 浮岛：圆角厚板，顶面草地，侧面泥土
    const shape = new THREE.Shape();
    const hw = W / 2 + 4.2, hh = H / 2 + 4.6, rr = 2.6;
    shape.moveTo(-hw + rr, -hh); shape.lineTo(hw - rr, -hh); shape.quadraticCurveTo(hw, -hh, hw, -hh + rr);
    shape.lineTo(hw, hh - rr); shape.quadraticCurveTo(hw, hh, hw - rr, hh); shape.lineTo(-hw + rr, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - rr); shape.lineTo(-hw, -hh + rr); shape.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
    const isl = new THREE.ExtrudeGeometry(shape, { depth: 2.2, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 3, curveSegments: 16 });
    isl.rotateX(Math.PI / 2);
    const grassTop = new THREE.MeshStandardMaterial({ color: '#7fd18b', roughness: 0.95 });
    const dirt = new THREE.MeshStandardMaterial({ color: '#c9845a', roughness: 1 });
    const island = new THREE.Mesh(isl, [grassTop, dirt]);
    island.position.y = -0.52; island.receiveShadow = true;
    sc.add(island);
    // 岛下面再垂一块更窄的泥土，像悬空的岛
    const under = new THREE.Mesh(new THREE.CylinderGeometry(hw * 0.75, hw * 0.25, 5, 9, 1), new THREE.MeshStandardMaterial({ color: '#a86a45', roughness: 1, flatShading: true }));
    under.scale.z = hh / hw; under.position.y = -5.4; sc.add(under);
    // 水面
    const sea = new THREE.Mesh(new THREE.CircleGeometry(90, 48), new THREE.MeshStandardMaterial({ color: '#58b8e8', roughness: 0.25, metalness: 0.05 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -7.5; sc.add(sea);

    // 棋盘地砖：Kenney 的矮草方块，深浅相间
    const floorProto = this.proto('block-grass-low');
    const floor = new THREE.InstancedMesh(floorProto.geometry, floorProto.material, W * H);
    const o = new THREE.Object3D(), col = new THREE.Color();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      o.position.set(wx(x), -0.5, wz(y)); o.scale.set(0.93, 1, 0.93); o.updateMatrix();
      const i = y * W + x;
      floor.setMatrixAt(i, o.matrix);
      floor.setColorAt(i, col.setScalar((x + y) % 2 ? 0.86 : 1));
    }
    floor.receiveShadow = true;
    sc.add(floor);

    // 外圈围墙：高草方块；场内石柱：同一个方块，草换成石头色
    const wallProto = this.proto('block-grass');
    const stoneMat = wallProto.material.clone();
    stoneMat.map = this.recolorMap(wallProto.material.map, (r, g, b) => (g > r + 12 && g > b - 30 ? [118 + (g - 150) * 0.25, 128 + (g - 150) * 0.25, 146 + (g - 150) * 0.25] : null));
    const border = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isBorder(x, y)) border.push([x, y]);
    const mkInst = (geo, mat, cells, sy, ty) => {
      const im = new THREE.InstancedMesh(geo, mat, cells.length);
      cells.forEach(([x, y], k) => { o.position.set(wx(x), ty, wz(y)); o.scale.set(0.93, sy, 0.93); o.rotation.set(0, 0, 0); o.updateMatrix(); im.setMatrixAt(k, o.matrix); });
      im.castShadow = true; im.receiveShadow = true; sc.add(im);
      return im;
    };
    mkInst(wallProto.geometry, wallProto.material, border, 0.95, -0.05);
    // 场内石墙每张图不一样，换局时在 reset 里按 g.rock 重建
    this.stoneMat = stoneMat; this.stoneGeo = wallProto.geometry; this.rockMesh = null; this.rockKey = '';
    // 缩圈落下的砖块：同一个方块，草换成红砖色
    this.wallGeo = wallProto.geometry;
    this.brickMat = wallProto.material.clone();
    this.brickMat.map = this.recolorMap(wallProto.material.map, (r, g, b) => (g > r + 12 && g > b - 30 ? [178 + (g - 150) * 0.3, 74 + (g - 150) * 0.15, 62 + (g - 150) * 0.15] : null));

    // 四周的树、石头、花草（固定布局，跟地图种子无关）
    const deco = new THREE.Group(); sc.add(deco);
    let seed = 7;
    const r01 = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const ringSpot = (minD, maxD) => {
      for (let t = 0; t < 40; t++) {
        const x = lerp(-hw + 0.8, hw - 0.8, r01()), z = lerp(-hh + 0.8, hh - 0.8, r01());
        const dx = Math.max(0, Math.abs(x) - W / 2), dz = Math.max(0, Math.abs(z) - H / 2), d = Math.max(dx, dz);
        if (d >= minD && d <= maxD) return [x, z];
      }
      return null;
    };
    const trees = ['tree', 'tree-pine', 'tree-pine-small'];
    for (let k = 0; k < 46; k++) {
      const s = ringSpot(1.2, 4.0); if (!s) continue;
      // 前面（靠镜头）一侧少放高树，免得挡住棋盘
      if (s[1] > H / 2 + 0.4 && r01() < 0.75) continue;
      const kind = trees[(r01() * 3) | 0];
      this.place(kind, s[0], -0.02, s[1], lerp(0.9, 1.5, r01()), r01() * 6.28, deco);
    }
    const smalls = ['flowers', 'flowers-tall', 'grass', 'plant', 'rocks', 'stones', 'mushrooms', 'grass', 'flowers'];
    for (let k = 0; k < 90; k++) {
      const s = ringSpot(0.55, 4.2); if (!s) continue;
      this.place(smalls[(r01() * smalls.length) | 0], s[0], -0.02, s[1], lerp(1.1, 1.8, r01()), r01() * 6.28, deco);
    }
    // 四个角插旗，颜色对应座位
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    corners.forEach(([sx, sz], k) => {
      const f = this.place('flag', sx * (W / 2 + 0.9), -0.02, sz * (H / 2 + 0.9), 1.5, sx > 0 ? Math.PI : 0, deco);
      f.material = f.material.clone(); f.material.color.set(SEAT_COLORS[[0, 1, 2, 3][k]]).lerp(new THREE.Color('#ffffff'), 0.25);
    });
    // 云：几团白色多面球，慢慢飘
    this.clouds = [];
    const cmat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.95 });
    for (let k = 0; k < 7; k++) {
      const c = new THREE.Group();
      for (let j = 0; j < 4; j++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(lerp(0.9, 1.6, r01()), 0), cmat); b.position.set(j * 1.1 - 1.6, r01() * 0.5, r01() * 0.6); c.add(b); }
      c.position.set(lerp(-34, 34, r01()), lerp(3, 9, r01()), lerp(-34, -14, r01()));
      c.userData.v = lerp(0.3, 0.7, r01());
      sc.add(c); this.clouds.push(c);
    }

    // 地面覆盖层：危险条纹、格子标记、火焰地光（都是 InstancedMesh，每格一个，用颜色控制强弱）
    const plane = new THREE.PlaneGeometry(1, 1); plane.rotateX(-Math.PI / 2);
    const stripeTex = canvasTex(64, 64, (x, w) => {
      x.strokeStyle = '#fff'; x.lineWidth = w * 0.22; x.beginPath();
      for (let k = -1; k <= 1; k++) { x.moveTo(k * w, w); x.lineTo(k * w + w, 0); }
      x.stroke();
    }, false);
    stripeTex.wrapS = stripeTex.wrapT = THREE.RepeatWrapping;
    const frameTex = canvasTex(128, 128, (x, w) => {
      x.strokeStyle = '#fff'; x.lineWidth = 9; const r = 22, m = 8;
      x.beginPath(); x.roundRect(m, m, w - m * 2, w - m * 2, r); x.stroke();
      x.globalAlpha = 0.18; x.fillStyle = '#fff'; x.fill();
    }, false);
    const glowTex = canvasTex(128, 128, (x, w) => {
      const gr = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, w, w);
    }, false);
    this.glowTex = glowTex;
    const overlayInst = (tex, y, order) => {
      const m = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), W * H);
      for (let i = 0; i < W * H; i++) { o.position.set(wx(i % W), y, wz((i / W) | 0)); o.scale.set(0.96, 1, 0.96); o.rotation.set(0, 0, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, col.setRGB(0, 0, 0)); }
      m.renderOrder = order; sc.add(m);
      return m;
    };
    this.dangerInst = overlayInst(stripeTex, 0.012, 2);
    this.markInst = overlayInst(frameTex, 0.02, 3);
    this.fireInst = overlayInst(glowTex, 0.03, 4);

    // 焦痕贴花
    const scorchTex = new THREE.CanvasTexture(IMG.p_scorch_01 || IMG.p_circle_05);
    for (let k = 0; k < 36; k++) {
      const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: scorchTex, color: '#1a120c', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.visible = false; m.renderOrder = 1; sc.add(m);
      this.decals.push({ m, t0: -1e9, life: 1 });
    }
    // 冲击波圆环
    const ringGeo = new THREE.RingGeometry(0.9, 1, 64); ringGeo.rotateX(-Math.PI / 2);
    for (let k = 0; k < 10; k++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffd8a8', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      m.visible = false; m.renderOrder = 5; sc.add(m);
      this.rings.push({ m, t0: -1e9 });
    }
  }

  // 把贴图里的某些颜色换掉（草 → 石头）
  recolorMap(tex, fn) {
    const im = tex.image, c = document.createElement('canvas');
    c.width = im.width; c.height = im.height;
    const x = c.getContext('2d');
    x.drawImage(im, 0, 0);
    try {
      const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
      for (let i = 0; i < p.length; i += 4) { const v = fn(p[i], p[i + 1], p[i + 2]); if (v) { p[i] = v[0]; p[i + 1] = v[1]; p[i + 2] = v[2]; } }
      x.putImageData(d, 0, 0);
    } catch { return tex; }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = tex.colorSpace; t.flipY = tex.flipY; t.magFilter = tex.magFilter; t.minFilter = tex.minFilter;
    return t;
  }

  buildFx() {
    const sc = this.scene;
    this.pGlow = new Particles(sc, atlas(['p_circle_05', 'p_light_01', 'p_flame_04', 'p_spark_05', 'p_star_04', 'p_star_07', 'p_circle_02', 'p_muzzle_01', 'p_trace_01'], 3, 3), 3, 3, THREE.AdditiveBlending, 2400, 12);
    this.pBoom = new Particles(sc, atlas(['boom0', 'boom1', 'boom2', 'boom3', 'boom4', 'boom5', 'boom6', 'boom7', 'boom8'], 3, 3), 3, 3, THREE.NormalBlending, 600, 11);
    this.pSmoke = new Particles(sc, atlas(['smoke00', 'smoke04', 'smoke08', 'smoke12', 'smoke16', 'puff0', 'puff3', 'puff6'], 3, 3), 3, 3, THREE.NormalBlending, 900, 10);
    this.pFlash = new Particles(sc, atlas(['flash0', 'flash2', 'flash4', 'flash6', 'flash8'], 3, 2), 3, 2, THREE.AdditiveBlending, 200, 13);
    this.chunks = new Chunks(sc);
    this.parts = [this.pSmoke, this.pBoom, this.pGlow, this.pFlash];
  }

  // 机器人：每个座位克隆一份，主体换成座位颜色
  buildRobot() {
    const g = this.M.robot;
    g.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g.scene);
    this.robotScale = 1.32 / (box.max.y - box.min.y);
    this.clips = Object.fromEntries(g.animations.map((a) => [a.name, a]));
    // 道具徽章：硬币形状，两面画图标
    this.itemMats = {};
    const icon = { bomb: '💣', fire: '🔥', speed: '👟', kick: '🦶', pierce: '⚡' };
    for (const [k, st] of Object.entries(ITEM_STYLE)) {
      const face = canvasTex(128, 128, (x, w) => {
        const gr = x.createRadialGradient(w * 0.4, w * 0.35, 4, w / 2, w / 2, w / 2);
        gr.addColorStop(0, st.hi); gr.addColorStop(1, st.bg);
        x.fillStyle = '#fff3bf'; x.beginPath(); x.arc(w / 2, w / 2, w / 2, 0, 7); x.fill();
        x.fillStyle = gr; x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 9, 0, 7); x.fill();
        x.font = `${w * 0.5}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(icon[k], w / 2, w * 0.54);
      });
      this.itemMats[k] = [
        new THREE.MeshStandardMaterial({ color: '#ffd43b', metalness: 0.6, roughness: 0.3 }),
        new THREE.MeshStandardMaterial({ map: face, roughness: 0.4, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.25 }),
        new THREE.MeshStandardMaterial({ map: face, roughness: 0.4, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.25 }),
      ];
    }
    this.itemGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.07, 36); this.itemGeo.rotateX(Math.PI / 2);
    // 空投落点：一道光柱 + 地上的圈
    const beamMat = new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 9, 24, 1, true), beamMat); beam.position.y = 4.5;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.47, 40), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
    this.beacon = new THREE.Group(); this.beacon.add(beam, ring); this.beacon.visible = false;
    this.beaconBeam = beam; this.beaconRing = ring;
    this.scene.add(this.beacon);
    this.pierceMat = new THREE.MeshStandardMaterial({ color: '#da77f2', emissive: '#be4bdb', emissiveIntensity: 0.9, roughness: 0.3 });
    // 炸弹
    this.bombGeo = new THREE.SphereGeometry(0.3, 28, 20);
    this.bandGeo = new THREE.TorusGeometry(0.29, 0.045, 10, 36); this.bandGeo.rotateX(Math.PI / 2);
    this.capGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.09, 16);
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.33, 0), new THREE.Vector3(0.04, 0.42, 0), new THREE.Vector3(0.12, 0.47, 0.02), new THREE.Vector3(0.18, 0.45, 0.03)]);
    this.fuseGeo = new THREE.TubeGeometry(curve, 12, 0.022, 6);
    this.fuseMat = new THREE.MeshStandardMaterial({ color: '#d9b38c', roughness: 0.9 });
    this.capMat = new THREE.MeshStandardMaterial({ color: '#868e96', metalness: 0.7, roughness: 0.35 });
    this.ringGeo2 = new THREE.RingGeometry(0.36, 0.46, 40); this.ringGeo2.rotateX(-Math.PI / 2);
  }

  // ---------------- 尺寸和镜头 ----------------
  resize(w, h) {
    if (!w || !h) return;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2()).y / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    for (const p of this.parts) p.mat.uniforms.scale.value = s;
    // 镜头距离：让整块棋盘（含围墙顶）都在画面里
    const pts = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 1]) pts.push(new THREE.Vector3(sx * (W / 2 + 0.1), y, sz * (H / 2 + 0.1)));
    let lo = 5, hi = 80;
    for (let k = 0; k < 24; k++) {
      const d = (lo + hi) / 2;
      this.setCam(0, this.view.el, d, 0, 0, 0);
      this.camera.updateMatrixWorld();
      const ok = pts.every((p) => { const v = p.clone().project(this.camera); return Math.abs(v.x) < 0.94 && Math.abs(v.y) < 0.9; });
      if (ok) hi = d; else lo = d;
    }
    this.fitDist = hi;
  }
  setCam(az, el, dist, tx, ty, tz) {
    const c = this.camera;
    c.position.set(tx + Math.sin(az) * Math.cos(el) * dist, ty + Math.sin(el) * dist, tz + Math.cos(az) * Math.cos(el) * dist);
    c.lookAt(tx, ty, tz);
  }
  orbit(dx, dy) {
    const v = this.view;
    v.tAz = THREE.MathUtils.clamp(v.tAz - dx * 0.006, -1.1, 1.1);
    v.tEl = THREE.MathUtils.clamp(v.tEl + dy * 0.005, 0.5, 1.45);
  }
  zoomBy(f) { this.view.tZoom = THREE.MathUtils.clamp(this.view.tZoom * f, 0.55, 1.35); }
  resetView() { Object.assign(this.view, { tAz: 0, tEl: 0.92, tZoom: 1 }); }

  // 屏幕坐标 → 格子
  pick(px, py) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((px / this.w) * 2 - 1, -(py / this.h) * 2 + 1), this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) return null;
    const x = Math.round(hit.x + (W - 1) / 2), y = Math.round(hit.z + (H - 1) / 2);
    return x >= 0 && y >= 0 && x < W && y < H ? { x, y } : null;
  }
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h, behind: v.z > 1 };
  }

  // ---------------- 换局 / 拖进度：按局面重建会变的东西 ----------------
  reset(g, names, shrinkFx) {
    this.g = g;
    this.buildRocks(g);
    for (const p of this.parts) p.clear();
    this.chunks.clear();
    for (const d of this.decals) { d.m.visible = false; d.t0 = -1e9; }
    for (const r of this.rings) r.m.visible = false;
    for (const t of this.texts) t.el.remove();
    this.texts = [];
    for (const m of this.crates.values()) this.scene.remove(m);
    for (const m of this.walls.values()) this.scene.remove(m);
    for (const it of this.items.values()) this.scene.remove(it.obj);
    for (const b of this.bombs.values()) this.scene.remove(b.obj, b.shadow);
    this.crates.clear(); this.walls.clear(); this.items.clear(); this.bombs.clear(); this.rainDrop.clear(); this.dropFall.clear();
    this.fx.shake = this.fx.flash = this.fx.pulse = 0;
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = (i / W) | 0;
      if (g.tiles[i] === BOX) this.addCrate(x, y);
    }
    // 机器人：座位变了才重建
    const key = g.players.map((p) => p.id).join(',');
    if (key !== this.actorKey) {
      for (const a of this.actors.values()) this.scene.remove(a.obj);
      this.actors.clear();
      for (const p of g.players) this.actors.set(p.id, this.makeActor(p.id));
      this.actorKey = key;
    }
    for (const a of this.actors.values()) { a.mixer.stopAllAction(); a.deadAt = null; a.state = null; a.obj.visible = true; a.obj.position.y = 0; a.setOpacity(1); a.won = false; }
    for (const el of this.labels.values()) el.remove();
    this.labels.clear();
    for (const p of g.players) {
      const el = document.createElement('div');
      el.className = 'nm3'; el.style.setProperty('--seat', SEAT_COLORS[p.id]);
      el.textContent = (names && names[p.id]) || '';
      this.overlay.appendChild(el); this.labels.set(p.id, el);
    }
    this.syncWalls(g, shrinkFx, -1e9);
  }

  // 场内石墙：开局就有的墙（外圈除外），地图变了才重建
  buildRocks(g) {
    const cells = [];
    for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0; if (g.rock[i] && !isBorder(x, y)) cells.push([x, y]); }
    const key = cells.join(';');
    if (key === this.rockKey) return;
    this.rockKey = key;
    if (this.rockMesh) { this.scene.remove(this.rockMesh); this.rockMesh.dispose(); }
    const o = new THREE.Object3D(), im = new THREE.InstancedMesh(this.stoneGeo, this.stoneMat, Math.max(1, cells.length));
    im.count = cells.length;
    cells.forEach(([x, y], k) => { o.position.set(wx(x), -0.02, wz(y)); o.scale.set(0.93, 0.82, 0.93); o.updateMatrix(); im.setMatrixAt(k, o.matrix); });
    im.castShadow = true; im.receiveShadow = true; this.scene.add(im);
    this.rockMesh = im;
  }

  addCrate(x, y) {
    const h = cellHash(x, y);
    const barrel = h < 0.22;
    const m = this.place(barrel ? 'barrel' : 'crate', wx(x), 0, wz(y), barrel ? 1.42 : 1.46, barrel ? h * 40 : (h - 0.5) * 0.25);
    this.crates.set(y * W + x, m);
  }

  makeActor(id) {
    const obj = THREE.cloneSkinned(this.M.robot.scene);
    obj.scale.setScalar(this.robotScale);
    const mats = [];
    obj.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.material = o.material.clone();
      if (o.material.name === 'Main') { o.material.color.set(ROBOT_COLORS[id]); o.material.roughness = 0.35; o.material.metalness = 0.15; }
      mats.push(o.material);
    });
    const root = new THREE.Group();
    root.add(obj);
    // 冠军的皇冠
    const crown = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({ color: '#ffd43b', metalness: 0.8, roughness: 0.25, emissive: '#7a5200', emissiveIntensity: 0.4 });
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.1, 20, 1, true), gold);
    crown.add(band);
    for (let k = 0; k < 5; k++) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 8), gold), an = (k / 5) * Math.PI * 2;
      sp.position.set(Math.cos(an) * 0.19, 0.12, Math.sin(an) * 0.19); crown.add(sp);
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshStandardMaterial({ color: ['#ff6b6b', '#4dabf7', '#69db7c', '#da77f2', '#ffa94d'][k], emissive: '#222' }));
      gem.position.set(Math.cos(an) * 0.205, 0, Math.sin(an) * 0.205); crown.add(gem);
    }
    crown.visible = false;
    const ring = new THREE.Mesh(this.ringGeo2, new THREE.MeshBasicMaterial({ color: SEAT_COLORS[id], transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false }));
    ring.position.y = 0.025; ring.renderOrder = 3;
    root.add(ring, crown);
    this.scene.add(root);
    const mixer = new THREE.AnimationMixer(obj);
    const acts = {};
    for (const [n, c] of Object.entries(this.clips)) acts[n] = mixer.clipAction(c);
    for (const n of ['Death', 'Jump', 'Wave', 'ThumbsUp', 'Yes']) { acts[n].setLoop(THREE.LoopOnce, 1); acts[n].clampWhenFinished = true; }
    const a = {
      id, obj: root, model: obj, ring, crown, mixer, acts, state: null, yaw: 0, deadAt: null,
      play(name, fade = 0.2) {
        if (this.state === name) return;
        const next = this.acts[name], prev = this.state && this.acts[this.state];
        next.reset().setEffectiveWeight(1).fadeIn(fade).play();
        if (prev) prev.fadeOut(fade);
        this.state = name;
      },
      setOpacity(v) { for (const m of mats) { m.transparent = v < 1; m.opacity = v; } ring.material.opacity = 0.75 * v; },
    };
    return a;
  }

  // 缩圈落下的铁箱：按 shrinkFx 里的落下时间做下落动画
  syncWalls(g, shrinkFx, now) {
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = (i / W) | 0;
      if (g.tiles[i] !== WALL || isBorder(x, y) || g.rock[i] || this.walls.has(i)) continue;
      const m = new THREE.Mesh(this.wallGeo, this.brickMat);
      m.position.set(wx(x), 0, wz(y)); m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
      m.userData.t0 = shrinkFx && shrinkFx.has(i) ? shrinkFx.get(i) : now;
      this.walls.set(i, m);
    }
  }

  // ---------------- 特效 ----------------
  flashLight(x, z, now, power = 1) {
    const L = this.lights.reduce((a, b) => (a.t0 < b.t0 ? a : b));
    L.t0 = now; L.power = power; L.l.position.set(x, 0.9, z);
  }
  decal(x, z, now, size, a = 0.8, life = 14000) {
    const d = this.decals.reduce((p, q) => (p.t0 < q.t0 ? p : q));
    d.t0 = now; d.life = life; d.a = a;
    d.m.position.set(x + rnd(-0.06, 0.06), 0.006 + Math.random() * 0.002, z + rnd(-0.06, 0.06));
    d.m.scale.set(size, 1, size); d.m.rotation.y = rnd(0, 6.28); d.m.visible = true;
  }
  ring(x, z, now, size, color = '#ffd8a8', life = 380) {
    const r = this.rings.reduce((p, q) => (p.t0 < q.t0 ? p : q));
    r.t0 = now; r.size = size; r.life = life; r.m.material.color.set(color); r.m.position.set(x, 0.05, z); r.m.visible = true;
  }

  explode(e, now, big = false) {
    const cx = wx(e.x), cz = wz(e.y);
    const rain = e.owner < 0;
    this.pFlash.add({ x: cx, y: 0.6, z: cz, f: (Math.random() * 5) | 0, s0: 1, s1: 2.8, a0: 0.75, a1: 0, life: 220, t0: now, rot: rnd(0, 6.28) });
    this.pGlow.add({ x: cx, y: 0.7, z: cz, f: G.light, color: '#ff7a1a', s0: 2.6, s1: 4.6, a0: 0.55, a1: 0, life: 420, t0: now });
    const ext = e.tiles.reduce((m, [x, y]) => Math.max(m, Math.abs(x - e.x) + Math.abs(y - e.y)), 0);
    this.ring(cx, cz, now, ext + 0.7, rain ? '#ff6b6b' : '#ffa94d');
    this.flashLight(cx, cz, now, big ? 1.4 : 1);
    this.decal(cx, cz, now, big ? 1.9 : 1.5, 0.85);
    for (const [x, y] of e.tiles) {
      const d = Math.abs(x - e.x) + Math.abs(y - e.y), t0 = now + d * 24, px = wx(x), pz = wz(y);
      this.pBoom.add({ x: px + rnd(-0.08, 0.08), y: 0.55, z: pz + rnd(-0.08, 0.08), anim: [0, 9], s0: 1, s1: rnd(2.1, 2.6), a0: 1, a1: 0.7, life: rnd(460, 600), t0, rot: rnd(0, 6.28), vr: rnd(-2, 2), vy: 0.6 });
      this.pGlow.add({ x: px, y: 0.45, z: pz, f: G.flame, color: pick(FIRE), s0: 1.3, s1: 1.9, a0: 0.6, a1: 0, life: 320, t0, rot: rnd(0, 6.28) });
      for (let k = 0; k < 3; k++) this.pGlow.add({ x: px + rnd(-0.25, 0.25), y: 0.2, z: pz + rnd(-0.25, 0.25), vy: rnd(1.5, 3.2), drag: 2, f: G.flame, color: pick(FIRE), s0: rnd(0.7, 1.1), s1: 0.2, a0: 0.95, a1: 0, life: rnd(380, 600), t0: t0 + k * 40, rot: rnd(0, 6.28), vr: rnd(-3, 3) });
      this.pSmoke.add({ x: px + rnd(-0.2, 0.2), y: 0.7, z: pz + rnd(-0.2, 0.2), vy: rnd(0.6, 1.2), vx: rnd(-0.2, 0.2), drag: 0.6, f: SM.smoke[0] + ((Math.random() * 5) | 0), color: '#ffffff', s0: 0.8, s1: rnd(1.8, 2.4), a0: 0.5, a1: 0, fadeIn: 120, life: rnd(1100, 1600), t0: t0 + 200, rot: rnd(0, 6.28), vr: rnd(-0.6, 0.6) });
      if (d > 0) this.decal(px, pz, t0, rnd(0.9, 1.2), 0.45, 10000);
    }
    const n = big ? 34 : 22;
    for (let k = 0; k < n; k++) {
      const a = rnd(0, 6.28), sp = rnd(3, 8);
      this.pGlow.add({ x: cx, y: 0.5, z: cz, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(2, 7), g: 14, drag: 1.6, floor: 0.05, f: G.star, color: pick(FIRE), s0: rnd(0.25, 0.45), s1: 0.06, a0: 1, a1: 0.3, life: rnd(500, 900), t0: now, rot: rnd(0, 6.28) });
    }
    for (let k = 0; k < (big ? 10 : 6); k++) {
      const a = rnd(0, 6.28), sp = rnd(1.5, 4);
      this.chunks.add({ x: cx, y: 0.3, z: cz, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(3, 6), s: rnd(0.06, 0.11), sx: 1, sy: 1, sz: 1, wx: rnd(-9, 9), wy: rnd(-9, 9), wz: rnd(-9, 9), color: pick(['#5c4033', '#3d2b1f', '#8a6a4f']), life: rnd(900, 1400), t0: now });
    }
    this.fx.shake = Math.min(1.6, this.fx.shake + (big ? 0.75 : 0.5));
  }

  boxBreak(x, y, now) {
    const px = wx(x), pz = wz(y);
    const wood = ['#c58a4b', '#a86b32', '#8d5a2b', '#e0a96d', '#6e4521'];
    for (let k = 0; k < 16; k++) {
      const a = rnd(0, 6.28), sp = rnd(1.2, 4);
      this.chunks.add({ x: px + rnd(-0.25, 0.25), y: rnd(0.2, 0.7), z: pz + rnd(-0.25, 0.25), vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(2.5, 6), s: rnd(0.07, 0.16), sx: 1, sy: rnd(0.25, 0.5), sz: rnd(1, 2.4), wx: rnd(-12, 12), wy: rnd(-12, 12), wz: rnd(-12, 12), color: pick(wood), life: rnd(1200, 2000), t0: now });
    }
    for (let k = 0; k < 4; k++) this.pSmoke.add({ x: px + rnd(-0.3, 0.3), y: 0.3, z: pz + rnd(-0.3, 0.3), vy: rnd(0.3, 0.8), drag: 1, f: SM.puff[0] + ((Math.random() * 3) | 0), color: '#e8d6bf', s0: 0.7, s1: 1.6, a0: 0.7, a1: 0, life: rnd(600, 900), t0: now + 60, rot: rnd(0, 6.28) });
    const m = this.crates.get(y * W + x);
    if (m) { this.scene.remove(m); this.crates.delete(y * W + x); }
  }

  pickup(x, y, color, text, now) {
    const px = wx(x), pz = wz(y);
    this.pGlow.add({ x: px, y: 0.5, z: pz, f: G.ring, color, s0: 0.4, s1: 2.2, a0: 1, a1: 0, life: 380, t0: now });
    this.pGlow.add({ x: px, y: 0.5, z: pz, f: G.light, color, s0: 1.4, s1: 2.6, a0: 0.8, a1: 0, life: 360, t0: now });
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 6.28;
      this.pGlow.add({ x: px, y: 0.4, z: pz, vx: Math.cos(a) * 2.2, vz: Math.sin(a) * 2.2, vy: rnd(1.5, 3.5), drag: 3, f: pick([G.star, G.star2]), color: pick([color, '#ffffff', '#fff3bf']), s0: rnd(0.25, 0.4), s1: 0.05, a0: 1, a1: 0, life: rnd(500, 800), t0: now, rot: rnd(0, 6.28), vr: rnd(-4, 4) });
    }
    if (text) this.floatText(text, x + 0.5, y, color, now, 0.42, 1100);
    const it = this.items.get(y * W + x);
    if (it) { this.scene.remove(it.obj); this.items.delete(y * W + x); }
  }

  death(id, x, y, now) {
    const px = wx(x), pz = wz(y), col = SEAT_COLORS[id];
    this.pFlash.add({ x: px, y: 0.6, z: pz, f: 2, s0: 1, s1: 3, a0: 1, a1: 0, life: 260, t0: now });
    this.pGlow.add({ x: px, y: 0.6, z: pz, f: G.ring, color: '#ffffff', s0: 0.5, s1: 3.2, a0: 1, a1: 0, life: 420, t0: now });
    for (let k = 0; k < 22; k++) {
      const a = rnd(0, 6.28), sp = rnd(1.5, 4.5);
      this.chunks.add({ x: px, y: 0.5, z: pz, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(3, 7), s: rnd(0.06, 0.13), sx: 1, sy: 1, sz: 1, wx: rnd(-14, 14), wy: rnd(-14, 14), wz: rnd(-14, 14), color: pick([col, col, '#868e96', '#343a40', '#ffffff']), life: rnd(1300, 2100), t0: now });
    }
    // 魂：一团白光慢慢升起
    for (let k = 0; k < 6; k++) this.pGlow.add({ x: px, y: 0.8, z: pz, vy: 0.9, wobble: k, f: G.circle, color: k ? col : '#ffffff', s0: 0.9 - k * 0.08, s1: 0.5, a0: 0.8, a1: 0, fadeIn: 200, life: 1800, t0: now + 300 + k * 60 });
    const a = this.actors.get(id);
    if (a) a.deadAt = now;
    this.fx.shake = Math.min(1.6, this.fx.shake + 0.6);
  }

  wallLand(x, y, now) {
    const px = wx(x), pz = wz(y), t = now + 260;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 6.28;
      this.pSmoke.add({ x: px + Math.cos(a) * 0.4, y: 0.15, z: pz + Math.sin(a) * 0.4, vx: Math.cos(a) * 1.8, vz: Math.sin(a) * 1.8, vy: 0.3, drag: 3.5, f: SM.puff[0] + ((Math.random() * 3) | 0), color: '#e9dcc9', s0: 0.6, s1: 1.4, a0: 0.75, a1: 0, life: rnd(600, 900), t0: t, rot: rnd(0, 6.28) });
    }
    this.ring(px, pz, t, 1.3, '#ff8787', 300);
    this.fx.shake = Math.min(1.2, this.fx.shake + 0.22);
  }

  footDust(x, y, now) {
    for (let k = 0; k < 2; k++) this.pSmoke.add({ x: wx(x) + rnd(-0.15, 0.15), y: 0.08, z: wz(y) + rnd(-0.15, 0.15), vy: 0.35, vx: rnd(-0.3, 0.3), vz: rnd(-0.3, 0.3), drag: 2, f: SM.puff[0] + ((Math.random() * 3) | 0), color: '#efe3cf', s0: 0.25, s1: 0.6, a0: 0.55, a1: 0, life: 420, t0: now + k * 40, rot: rnd(0, 6.28) });
  }

  // 礼花：从地上射一颗上天再炸开。x、y 是格子坐标（小数），留空就随机
  firework(x, y, now, colors) {
    colors = colors || [pick(SEAT_COLORS), '#ffffff', pick(['#ffd43b', '#da77f2', '#63e6be'])];
    const px = x == null ? rnd(-6, 6) : wx(x - 0.5), pz = y == null ? rnd(-5, 3) : wz(y - 0.5), top = rnd(3.2, 4.6), rise = 380;
    for (let k = 0; k < 9; k++) this.pGlow.add({ x: px, y: (top * k) / 9, z: pz, f: G.circle, color: '#fff3bf', s0: 0.28, s1: 0.05, a0: 0.9, a1: 0, life: 380, t0: now + (rise * k) / 9 });
    const t = now + rise;
    this.pFlash.add({ x: px, y: top, z: pz, f: 1, s0: 1, s1: 3.2, a0: 0.9, a1: 0, life: 260, t0: t });
    for (let k = 0; k < 56; k++) {
      const u = rnd(-1, 1), th = rnd(0, 6.28), r = Math.sqrt(1 - u * u), sp = rnd(3.5, 5);
      this.pGlow.add({ x: px, y: top, z: pz, vx: r * Math.cos(th) * sp, vy: u * sp, vz: r * Math.sin(th) * sp, g: 3.2, drag: 1.4, f: pick([G.star, G.circle, G.star2]), color: pick(colors), s0: rnd(0.3, 0.5), s1: 0.06, a0: 1, a1: 0, life: rnd(900, 1400), t0: t, rot: rnd(0, 6.28) });
    }
  }

  confetti(x, y, now, n = 80) {
    const px = wx(x - 0.5), pz = wz(y - 0.3);
    const cols = ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2', '#ffffff', '#ffa94d'];
    for (let k = 0; k < n; k++) {
      const a = rnd(0, 6.28), sp = rnd(1, 4);
      this.chunks.add({ x: px, y: 1, z: pz, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(5, 9), g: 7, flutter: rnd(0, 6), s: 0.1, sx: 1, sy: 0.08, sz: 0.6, wx: rnd(-8, 8), wy: rnd(-8, 8), wz: rnd(-8, 8), color: pick(cols), life: rnd(2600, 3800), t0: now + rnd(0, 200) });
    }
  }

  // 飘字：x、y 是格子坐标（小数，跟 2D 版一样 x + 0.5 是格子中心）
  floatText(text, x, y, color, now, size = 0.5, life = 1100) {
    const el = document.createElement('div');
    el.className = 'ft3'; el.textContent = text; el.style.color = color; el.style.fontSize = `calc(${size * 2.6}em)`;
    this.overlay.appendChild(el);
    this.texts.push({ el, x: wx(x - 0.5), z: wz(y), t0: now, life });
  }

  rain(x, y, now) { this.rainDrop.set(y * W + x, now); }
  airdrop(x, y, item, now) {
    this.dropFall.set(y * W + x, now);
    this.floatText('空投落地！', x + 0.5, y, ITEM_STYLE[item] ? ITEM_STYLE[item].glow : '#ffe066', now + 520, 0.6, 1200);
  }
  kick(x, y, dir, now) {
    const px = wx(x), pz = wz(y);
    for (let k = 0; k < 8; k++) this.pSmoke.add({ x: px + rnd(-0.2, 0.2), y: 0.15, z: pz + rnd(-0.2, 0.2), vx: rnd(-1, 1), vy: rnd(0.3, 1), vz: rnd(-1, 1), drag: 2, f: SM.puff[0] + ((Math.random() * 3) | 0), color: '#e9dcc0', s0: 0.4, s1: 1, a0: 0.7, a1: 0, life: 500, t0: now });
    this.floatText('踢！', x + 0.5, y, '#3bc9db', now, 0.45, 800);
  }

  // ---------------- 每帧 ----------------
  render(g, v) {
    const now = v.now, dt = this.last ? Math.min(0.05, Math.max(0, (now - this.last) / 1000)) : 0.016;
    this.last = now;
    const fx = this.fx;
    fx.shake *= Math.exp(-dt * 8); if (fx.shake < 0.01) fx.shake = 0;
    fx.flash *= Math.exp(-dt * 7); if (fx.flash < 0.01) fx.flash = 0;
    fx.pulse *= Math.exp(-dt * 3);

    this.syncWalls(g, v.shrinkFx, now);
    // 缩圈铁箱下落
    for (const m of this.walls.values()) {
      const k = clamp01((now - m.userData.t0) / 260);
      m.position.y = (1 - k * k) * 7;
      if (k < 1) m.scale.set(0.93, 0.86, 0.93);
      else if (!m.userData.landed) { m.userData.landed = true; m.userData.t1 = now; }
      if (m.userData.landed) { const q = clamp01((now - m.userData.t1) / 260), b = Math.sin(q * Math.PI) * 0.16 * (1 - q); m.scale.set(0.93 + b * 0.5, 0.86 - b, 0.93 + b * 0.5); }
    }
    // 箱子：被炸掉的（回放拖动时可能没有事件）
    for (const [i, m] of this.crates) if (g.tiles[i] !== BOX) { this.scene.remove(m); this.crates.delete(i); }

    // 道具
    for (let i = 0; i < W * H; i++) {
      const t = g.items[i];
      const have = this.items.get(i);
      if (t && g.tiles[i] === 0 && !have) {
        const obj = new THREE.Group();
        const coin = new THREE.Mesh(this.itemGeo, this.itemMats[t]); coin.castShadow = true;
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: ITEM_STYLE[t].glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7, toneMapped: false }));
        glow.scale.setScalar(1.1); glow.position.y = -0.05;
        obj.add(glow, coin);
        obj.position.set(wx(i % W), 0.42, wz((i / W) | 0));
        this.scene.add(obj);
        const df = this.dropFall.get(i);
        this.items.set(i, { obj, coin, t0: now, ph: Math.random() * 6, fallAt: df != null && now - df < 700 ? df : null, cx: i % W, cy: (i / W) | 0 });
      } else if (have && !t) { this.scene.remove(have.obj); this.items.delete(i); }
    }
    for (const it of this.items.values()) {
      if (it.fallAt != null) {
        const q = clamp01((now - it.fallAt) / 520);
        it.obj.position.y = 0.42 + (1 - q * q) * 8;
        it.obj.scale.setScalar(1.4);
        if (q >= 1) { it.fallAt = null; it.t0 = now - 200; this.wallLand(it.cx, it.cy, now - 260); this.pickup(it.cx, it.cy, ITEM_STYLE[g.items[it.cy * W + it.cx]]?.glow || '#ffe066', '', now); }
        continue;
      }
      const k = clamp01((now - it.t0) / 380);
      it.obj.scale.setScalar(Math.max(0.01, easeOutBack(k)) * (it.big ? 1.25 : 1));
      it.coin.rotation.y = now / 600 + it.ph;
      it.coin.position.y = Math.sin(now / 330 + it.ph) * 0.06;
    }

    // 炸弹
    const live = new Set();
    for (const b of g.bombs) {
      live.add(b.id);
      let rec = this.bombs.get(b.id);
      if (!rec) rec = this.makeBomb(b, now);
      const pulse = 1 - b.timer / RULES.bombFuse;
      const hot = b.timer <= 8 ? 0.5 + 0.5 * Math.sin(now / 45) : 0;
      const sq = Math.sin(now / (150 - pulse * 100)) * (0.04 + pulse * 0.07);
      const drop = rec.dropAt != null ? clamp01((now - rec.dropAt) / 420) : 1;
      const born = easeOutBack(clamp01((now - rec.t0) / 220));
      rec.obj.position.y = (1 - drop * drop) * 6;
      // 被踢出去滑行：画面位置平滑追上格子位置，边滑边转
      const tx = wx(b.x), tz = wz(b.y), kk = 1 - Math.exp(-dt * 18);
      const ddx = tx - rec.obj.position.x, ddz = tz - rec.obj.position.z;
      rec.obj.position.x += ddx * kk; rec.obj.position.z += ddz * kk;
      if (b.slide || Math.abs(ddx) + Math.abs(ddz) > 0.05) {
        rec.body.rotation.x += ddz * dt * 30; rec.body.rotation.z -= ddx * dt * 30;
        if (Math.random() < 0.5) this.pSmoke.add({ x: rec.obj.position.x, y: 0.12, z: rec.obj.position.z, vy: 0.4, f: SM.puff[0] + ((Math.random() * 3) | 0), color: '#d8c8a8', s0: 0.35, s1: 0.8, a0: 0.5, a1: 0, life: 420, t0: now });
      } else { rec.body.rotation.x *= 0.8; rec.body.rotation.z *= 0.8; }
      rec.body.scale.set(born * (1 - sq), born * (1 + sq), born * (1 - sq));
      rec.mat.emissive.setRGB(hot * 0.9, hot * 0.12, 0);
      rec.fuse.scale.setScalar(Math.max(0.15, b.timer / RULES.bombFuse));
      if (b.pierce) rec.cap.material.emissiveIntensity = 0.6 + 0.5 * Math.sin(now / 90);
      rec.shadow.material.opacity = drop < 1 ? 0.25 + drop * 0.5 : 0;
      // 引信火星
      if (drop >= 1 && Math.random() < 0.6) {
        const tip = rec.tip.getWorldPosition(new THREE.Vector3());
        this.pGlow.add({ x: tip.x, y: tip.y, z: tip.z, f: G.circle, color: '#ffe066', s0: 0.32 + Math.random() * 0.1, s1: 0.05, a0: 1, a1: 0, life: 160, t0: now });
        if (Math.random() < 0.35) this.pGlow.add({ x: tip.x, y: tip.y, z: tip.z, vx: rnd(-1, 1), vy: rnd(0.8, 2), vz: rnd(-1, 1), g: 6, f: G.star, color: pick(FIRE), s0: 0.12, s1: 0.02, a0: 1, a1: 0, life: 400, t0: now });
      }
      if (rec.dropAt != null && drop >= 1 && !rec.landed) { rec.landed = true; this.wallLand(b.x, b.y, now - 260); }
    }
    for (const [id, rec] of this.bombs) if (!live.has(id)) { this.scene.remove(rec.obj, rec.shadow); this.bombs.delete(id); }

    // 空投落点
    if (g.airdrop) {
      const a = g.airdrop;
      this.beacon.visible = true; this.beacon.position.set(wx(a.x), 0, wz(a.y));
      const left = Math.max(0, a.tick - g.tick), urg = 1 - left / RULES.airdropWarn;
      this.beaconBeam.material.opacity = 0.18 + 0.22 * urg + 0.12 * Math.sin(now / (160 - urg * 100));
      this.beaconRing.scale.setScalar(1 + 0.25 * Math.sin(now / 140));
      this.beaconRing.material.color.set(ITEM_STYLE[a.type] ? ITEM_STYLE[a.type].glow : '#ffe066');
      if (Math.random() < 0.3) this.pGlow.add({ x: wx(a.x) + rnd(-0.3, 0.3), y: rnd(0.2, 3), z: wz(a.y) + rnd(-0.3, 0.3), vy: rnd(1, 3), f: G.star, color: '#fff3bf', s0: 0.18, s1: 0.03, a0: 1, a1: 0, life: 700, t0: now });
    } else this.beacon.visible = false;

    // 着火的格子：地面发光，火苗往上窜
    const col = new THREE.Color();
    for (let i = 0; i < W * H; i++) {
      const f = g.flames[i];
      this.fireInst.setColorAt(i, f > 0 ? col.setRGB(0.9 * Math.min(1, f / 3), 0.32 * Math.min(1, f / 3), 0.02) : col.setRGB(0, 0, 0));
      if (f > 0 && Math.random() < 0.55) {
        const px = wx(i % W), pz = wz((i / W) | 0);
        this.pGlow.add({ x: px + rnd(-0.3, 0.3), y: 0.1, z: pz + rnd(-0.3, 0.3), vy: rnd(1.4, 2.6), drag: 1.5, f: G.flame, color: pick(FIRE), s0: rnd(0.6, 0.95), s1: 0.15, a0: 0.75, a1: 0, life: rnd(300, 450), t0: now, rot: rnd(0, 6.28), vr: rnd(-3, 3) });
      }
    }
    this.fireInst.instanceColor.needsUpdate = true;

    // 危险条纹、格子标记
    const blink = 0.5 + 0.5 * Math.sin(now / 90);
    for (let i = 0; i < W * H; i++) {
      const d = v.danger ? v.danger[i] : Infinity;
      if (d !== Infinity && g.tiles[i] !== WALL) {
        const urgent = d <= 8;
        const a = urgent ? 0.45 + 0.35 * blink : 0.2 + 0.25 * (1 - d / RULES.bombFuse);
        this.dangerInst.setColorAt(i, urgent ? col.setRGB(a, a * 0.1, a * 0.06) : col.setRGB(a, a * 0.42, a * 0.05));
      } else this.dangerInst.setColorAt(i, col.setRGB(0, 0, 0));
      this.markInst.setColorAt(i, col.setRGB(0, 0, 0));
    }
    if (v.warn) { const a = 0.4 + 0.5 * Math.abs(Math.sin(now / 120)); for (const i of v.warn) this.markInst.setColorAt(i, col.setRGB(a, a * 0.15, a * 0.15)); }
    if (v.hover) {
      const hi = v.hover.y * W + v.hover.x;
      const hb = g.bombs.find((b) => b.x === v.hover.x && b.y === v.hover.y);
      if (hb) for (const i of blastCells(g, hb)) this.markInst.setColorAt(i, col.setRGB(0.7, 0.35, 0.05));
      this.markInst.setColorAt(hi, col.setRGB(0.85, 0.85, 0.85));
    }
    this.dangerInst.instanceColor.needsUpdate = true; this.markInst.instanceColor.needsUpdate = true;
    this.dangerInst.material.map.offset.x = -now / 2400;

    // 机器人
    for (const p of g.players) this.updateActor(p, g, v, now, dt);

    // 特效更新
    for (const p of this.parts) p.update(now, dt);
    this.chunks.update(now, dt);
    for (const d of this.decals) {
      if (!d.m.visible) continue;
      const k = (now - d.t0) / d.life;
      if (k > 1) { d.m.visible = false; continue; }
      d.m.material.opacity = d.a * (now < d.t0 ? 0 : k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
    }
    for (const r of this.rings) {
      if (!r.m.visible) continue;
      const k = (now - r.t0) / r.life;
      if (k > 1) { r.m.visible = false; continue; }
      if (k < 0) { r.m.material.opacity = 0; continue; }
      r.m.scale.setScalar(0.2 + r.size * easeOut(k)); r.m.material.opacity = 0.75 * (1 - k) * (1 - k);
    }
    for (const L of this.lights) { const k = (now - L.t0) / 420; L.l.intensity = k >= 0 && k < 1 ? 26 * (L.power || 1) * (1 - k) * (1 - k) : 0; }
    for (const c of this.clouds) { c.position.x += c.userData.v * dt; if (c.position.x > 40) c.position.x = -40; }

    // 镜头：拖动视角 + 缩放 + 胜利特写 + 震屏
    const V = this.view;
    const ease = 1 - Math.exp(-dt * 6);
    V.az += (V.tAz - V.az) * ease; V.el += (V.tEl - V.el) * ease; V.zoom += (V.tZoom - V.zoom) * ease;
    let tx = 0, tz = 0.3, dist = this.fitDist * V.zoom, el = V.el, az = V.az;
    if (v.cam) {
      const k = v.cam.k;
      tx = lerp(tx, wx(v.cam.x), k); tz = lerp(tz, wz(v.cam.y), k);
      dist = lerp(dist, this.fitDist * 0.6, k); el = lerp(el, 0.78, k); az = lerp(az, Math.sin(now / 2600) * 0.35, k);
    }
    this.setCam(az, el, dist, tx, 0.2, tz);
    if (fx.shake) {
      const s = fx.shake * 0.12;
      this.camera.position.x += Math.sin(now * 0.093) * s * rnd(0.6, 1); this.camera.position.y += Math.cos(now * 0.077) * s * rnd(0.6, 1);
    }
    this.camera.updateMatrixWorld();

    this.renderer.render(this.scene, this.camera);

    // 名牌、飘字（DOM，按 3D 位置投到屏幕上）
    for (const p of g.players) {
      const el = this.labels.get(p.id), a = this.actors.get(p.id);
      if (!el || !a) continue;
      const show = p.alive && v.names && !(v.winner === p.id) && !v.cam;
      el.style.display = show ? '' : 'none';
      if (!show) continue;
      const s = this.project(a.obj.position.x, 1.55, a.obj.position.z);
      el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      el.classList.toggle('focus', v.focus === p.id);
    }
    this.texts = this.texts.filter((t) => {
      const k = (now - t.t0) / t.life;
      if (k > 1) { t.el.remove(); return false; }
      const s = this.project(t.x, 1.1 + easeOut(clamp01(k)) * 0.8, t.z);
      const pop = k < 0.15 ? easeOutBack(k / 0.15) : 1;
      t.el.style.opacity = k < 0 ? 0 : k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      t.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%) scale(${pop})`;
      return true;
    });
  }

  makeBomb(b, now) {
    const obj = new THREE.Group();
    const color = b.owner < 0 ? RAIN_COLOR : SEAT_COLORS[b.owner];
    const mat = new THREE.MeshStandardMaterial({ color: '#2a2f3a', roughness: 0.28, metalness: 0.35, emissive: '#000000' });
    const body = new THREE.Group();
    const ball = new THREE.Mesh(this.bombGeo, mat); ball.castShadow = true; ball.position.y = 0.32;
    const band = new THREE.Mesh(this.bandGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.35 }));
    band.position.y = 0.32;
    const cap = new THREE.Mesh(this.capGeo, b.pierce ? this.pierceMat.clone() : this.capMat); cap.position.y = 0.64;
    const fuse = new THREE.Group(); fuse.position.y = 0.32;
    const fm = new THREE.Mesh(this.fuseGeo, this.fuseMat); fm.position.y = -0.32;
    const tip = new THREE.Object3D(); tip.position.set(0.18, 0.13, 0.03);
    fuse.add(fm, tip);
    body.add(ball, band, cap, fuse);
    obj.add(body);
    obj.position.set(wx(b.x), 0, wz(b.y));
    // 炸弹雨落点的红圈（留在地上，不跟着炸弹下落）
    const shadow = new THREE.Mesh(this.ringGeo2, new THREE.MeshBasicMaterial({ color: RAIN_COLOR, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    shadow.position.set(obj.position.x, 0.03, obj.position.z); shadow.renderOrder = 3;
    this.scene.add(obj, shadow);
    const rd = this.rainDrop.get(b.y * W + b.x);
    const rec = { obj, body, mat, fuse, tip, shadow, cap, t0: now, dropAt: b.owner < 0 && rd != null && now - rd < 600 ? rd : null };
    this.bombs.set(b.id, rec);
    return rec;
  }

  updateActor(p, g, v, now, dt) {
    const a = this.actors.get(p.id);
    if (!a) return;
    // 位置：走路插值
    const an = v.anims[p.id];
    let x = p.x, y = p.y, moving = false;
    if (an && p.alive) {
      const k = clamp01((now - an.t0) / an.dur);
      if (k < 1) { x = lerp(an.fx, p.x, k); y = lerp(an.fy, p.y, k); moving = true; }
    }
    a.obj.position.x = wx(x); a.obj.position.z = wz(y);
    // 朝向
    const yaw = { down: 0, up: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 }[p.dir] ?? 0;
    let d = yaw - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    a.yaw += d * (1 - Math.exp(-dt * 14));
    a.model.rotation.y = a.yaw;
    // 动作
    const won = v.winner === p.id && g.over;
    a.crown.visible = won;
    if (won) { a.crown.position.y = 1.5 + Math.sin(now / 200) * 0.06; a.crown.rotation.y = now / 700; }
    if (!p.alive && won && a.deadAt != null && now - a.deadAt > 1600) {
      // 同归于尽按击杀判胜：冠军以半透明的样子站起来庆祝
      a.obj.visible = true; a.ring.visible = true; a.obj.position.y = 0;
      a.setOpacity(Math.min(0.7, (now - a.deadAt - 1600) / 600));
      a.play('Dance', 0.4);
    } else if (!p.alive) {
      if (a.deadAt == null) { a.deadAt = now - 5000; }
      a.play('Death', 0.1);
      const k = clamp01((now - a.deadAt - 1300) / 900);
      a.obj.position.y = -k * 0.9;
      a.setOpacity(1 - k);
      a.obj.visible = k < 1;
      a.ring.visible = false;
    } else {
      a.obj.visible = true; a.ring.visible = true;
      a.obj.position.y = 0;
      if (won) a.play('Dance', 0.3);
      else if (moving) { a.play('Running', 0.12); a.acts.Running.timeScale = 1.25 + p.speed * 0.25; }
      else a.play('Idle', 0.25);
      const f = v.focus === p.id;
      a.ring.scale.setScalar(f ? 1.25 + 0.12 * Math.sin(now / 120) : 1);
      a.ring.material.opacity = f ? 1 : 0.7;
    }
    a.mixer.update(dt);
  }
}

export function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
