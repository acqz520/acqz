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
import { themeOf } from './theme.js';
import { Post } from './post.js';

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
uniform sampler2D map; uniform vec2 grid; uniform float gain;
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
  gl_FragColor = vec4(pow(t.rgb * vC.rgb, vec3(2.2)) * gain, a);
}`;

class Particles {
  constructor(scene, map, cols, rows, blending, max = 1600, order = 10, gain = 1) {
    this.max = max; this.list = [];
    this.pos = new Float32Array(max * 3); this.c4 = new Float32Array(max * 4); this.sa = new Float32Array(max * 2); this.fr = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    const attr = (name, arr, n) => { const a = new THREE.BufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    this.aPos = attr('position', this.pos, 3); this.aC = attr('c4', this.c4, 4); this.aSa = attr('sa', this.sa, 2); this.aFr = attr('fr', this.fr, 1);
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, scale: { value: 600 }, gain: { value: gain }, grid: { value: new THREE.Vector2(cols, rows) } },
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
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;               // 色调映射在 post.js 的最后一步做
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1.4, 0.1, 200);
    this.fx = { shake: 0, flash: 0, pulse: 0 };       // app.js 会直接改这三个值
    this.view = { az: 0, el: 0.92, zoom: 1, tAz: 0, tEl: 0.92, tZoom: 1 };
    this.fitDist = 22;
    this.calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);   // 系统开了减弱动态效果：不震屏、不推镜头
    this.doom = 0; this.punch = null; this.dropY = null;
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
    this.post = new Post(this.renderer, this.scene, this.camera);
    this.setTheme('经典棋盘');
    this.warm();
  }
  // 预热：把平时藏着的东西（炸弹、火球、降落伞、光圈、道具）先画一帧，着色器提前编译好，第一次爆炸时不卡
  warm() {
    const tmp = this.makeBomb({ id: -1, x: 7, y: 6, owner: 0, pierce: true, remote: true }, 0);
    const coin = new THREE.Mesh(this.itemGeo, this.itemMats.fire), glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    const bot = this.makeActor(0), hidden = [this.chute, this.beacon, this.decals[0].m, this.rings[0].m, bot.crown, bot.bubble];
    this.scene.add(coin, glow);
    for (const m of hidden) m.visible = true;
    this.blobMesh.setMatrixAt(0, new THREE.Matrix4()); this.blobMesh.count = 1;
    this.chunks.add({ x: 0, y: 1, z: 0, s: 0.1, sx: 1, sy: 1, sz: 1, wx: 0, wy: 0, wz: 0, color: '#ffffff', life: 100, t0: 0 }); this.chunks.update(1, 0.01);
    for (const p of this.parts) { p.add({ x: 0, y: 1, z: 0, s0: 1, s1: 1, life: 100, t0: 0 }); p.update(1, 0.01); }
    this.setCam(0, 0.92, 22, 0, 0, 0); this.camera.updateMatrixWorld();
    this.post.resize(320, 240); this.post.render(0);
    for (const m of hidden) m.visible = false;
    this.scene.remove(coin, glow, bot.obj, tmp.obj, tmp.shadow); glow.material.dispose(); this.bombs.clear();
    this.blobMesh.count = 0; this.chunks.clear();
    for (const p of this.parts) p.clear();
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
    // 天空、雾、光的颜色都由 setTheme 按地图换
    this.skyTex = canvasTex(4, 256, () => {});
    sc.background = this.skyTex;
    sc.fog = new THREE.Fog('#cfeaff', 34, 80);
    this.hemi = new THREE.HemisphereLight('#eaf6ff', '#5d7f4f', 1); sc.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight('#fff1d6', 2.9);
    sun.position.set(7, 15, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 13, bottom: -13, near: 1, far: 48 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3;
    sc.add(sun);
    // 爆炸闪光用的点光源（固定 3 个，免得灯数变化导致着色器重编译）
    for (let k = 0; k < 3; k++) { const l = new THREE.PointLight('#ff9a3c', 0, 8.5, 1.5); l.position.set(0, -5, 0); sc.add(l); this.lights.push({ l, t0: -1e9 }); }

    // 浮岛：圆角厚板，顶面草地，侧面泥土
    const shape = new THREE.Shape();
    const hw = W / 2 + 4.2, hh = H / 2 + 4.6, rr = 2.6;
    shape.moveTo(-hw + rr, -hh); shape.lineTo(hw - rr, -hh); shape.quadraticCurveTo(hw, -hh, hw, -hh + rr);
    shape.lineTo(hw, hh - rr); shape.quadraticCurveTo(hw, hh, hw - rr, hh); shape.lineTo(-hw + rr, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - rr); shape.lineTo(-hw, -hh + rr); shape.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
    const isl = new THREE.ExtrudeGeometry(shape, { depth: 2.2, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 3, curveSegments: 16 });
    isl.rotateX(Math.PI / 2);
    const grassTop = this.groundMat = new THREE.MeshStandardMaterial({ color: '#7fd18b', roughness: 0.95 });
    const dirt = this.cliffMat = new THREE.MeshStandardMaterial({ color: '#c9845a', roughness: 1 });
    const island = new THREE.Mesh(isl, [grassTop, dirt]);
    island.position.y = -0.52; island.receiveShadow = true;
    sc.add(island);
    // 岛下面再垂一块更窄的泥土，像悬空的岛
    const under = new THREE.Mesh(new THREE.CylinderGeometry(hw * 0.75, hw * 0.25, 5, 9, 1), this.cliffMat2 = new THREE.MeshStandardMaterial({ color: '#a86a45', roughness: 1, flatShading: true }));
    under.scale.z = hh / hw; under.position.y = -5.4; sc.add(under);
    // 水面
    const sea = new THREE.Mesh(new THREE.CircleGeometry(90, 48), this.seaMat = new THREE.MeshStandardMaterial({ color: '#58b8e8', roughness: 0.25, metalness: 0.05 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -7.5; sc.add(sea);

    // 棋盘地砖：Kenney 的矮草方块，深浅相间
    const floorProto = this.proto('block-grass-low');
    const floor = this.floorInst = new THREE.InstancedMesh(floorProto.geometry, this.floorMat = floorProto.material.clone(), W * H);
    const o = new THREE.Object3D(), col = new THREE.Color();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      o.position.set(wx(x), -0.5, wz(y)); o.scale.set(0.93, 1, 0.93); o.updateMatrix();
      const i = y * W + x;
      floor.setMatrixAt(i, o.matrix);
      floor.setColorAt(i, col.setScalar(1));
    }
    floor.receiveShadow = true;
    sc.add(floor);

    // 外圈围墙：高草方块；场内石柱：同一个方块，草换成石头色
    const wallProto = this.proto('block-grass');
    const stoneMat = wallProto.material.clone();
    this.hedgeMat = wallProto.material.clone();
    const border = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isBorder(x, y)) border.push([x, y]);
    const mkInst = (geo, mat, cells, sy, ty) => {
      const im = new THREE.InstancedMesh(geo, mat, cells.length);
      cells.forEach(([x, y], k) => { o.position.set(wx(x), ty, wz(y)); o.scale.set(0.93, sy, 0.93); o.rotation.set(0, 0, 0); o.updateMatrix(); im.setMatrixAt(k, o.matrix); });
      im.castShadow = true; im.receiveShadow = true; sc.add(im);
      return im;
    };
    mkInst(wallProto.geometry, this.hedgeMat, border, 0.95, -0.05);
    // 场内石墙每张图不一样，换局时在 reset 里按 g.rock 重建
    this.stoneMat = stoneMat; this.stoneGeo = wallProto.geometry; this.rockMesh = null; this.rockKey = '';
    // 缩圈落下的砖块：同一个方块，草换成红砖色
    this.wallGeo = wallProto.geometry;
    this.brickMat = wallProto.material.clone();
    this.brickMat.emissive.set('#ff3a1a'); this.brickMat.emissiveIntensity = 0;

    // 四周的树、石头、花草（固定布局，跟地图种子无关）
    const deco = new THREE.Group(); sc.add(deco);
    this.sway = [];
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
      const m = this.place(kind, s[0], -0.02, s[1], lerp(0.9, 1.5, r01()), r01() * 6.28, deco);
      this.sway.push({ m, ph: r01() * 6.28 });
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
    const cmat = this.cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.95 });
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
    // solid：普通混合（白雪地上也看得见），格子颜色的最大分量当透明度；否则是叠加发光
    const overlayInst = (tex, y, order, solid) => {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: solid ? THREE.NormalBlending : THREE.AdditiveBlending });
      if (solid) mat.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'float mx = max(vColor.r, max(vColor.g, vColor.b)); diffuseColor = vec4(vColor.rgb / max(mx, 1e-3) * 1.25, diffuseColor.a * mx);');
      };
      const m = new THREE.InstancedMesh(plane, mat, W * H);
      for (let i = 0; i < W * H; i++) { o.position.set(wx(i % W), y, wz((i / W) | 0)); o.scale.set(0.96, 1, 0.96); o.rotation.set(0, 0, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, col.setRGB(0, 0, 0)); }
      m.renderOrder = order; sc.add(m);
      return m;
    };
    this.dangerInst = overlayInst(stripeTex, 0.012, 2, true);
    this.markInst = overlayInst(frameTex, 0.02, 3, true);
    this.fireInst = overlayInst(glowTex, 0.03, 4);

    this.heat = new Float32Array(W * H);               // 烧过的地面余热，慢慢暗下去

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

  // 换环境：按地图名换草、土、石头、天空和光
  setTheme(name) {
    if (name === this.themeName) return;
    this.themeName = name;
    const T = this.T = themeOf(name), sc = this.scene, src = this.baseMap || (this.baseMap = this.proto('block-grass').material.map);
    this.texs = this.texs || {};
    const X = this.texs[name] || (this.texs[name] = {
      floor: this.themeMap(src, T.floor, T.dirt), hedge: this.themeMap(src, T.hedge, T.dirt), leaf: this.themeMap(src, T.leaf, T.dirt),
      stone: this.themeMap(src, T.stone, T.stone), brick: this.themeMap(src, T.brick, T.brick),
    });
    this.floorMat.map = X.floor; this.hedgeMat.map = X.hedge; this.stoneMat.map = X.stone; this.brickMat.map = X.brick;
    for (const n of ['tree', 'tree-pine', 'tree-pine-small', 'grass', 'plant', 'flowers', 'flowers-tall', 'mushrooms']) this.proto(n).material.map = X.leaf;
    for (const n of ['rocks', 'stones']) this.proto(n).material.color.set(T.stone[0]).lerp(new THREE.Color('#ffffff'), 0.35);
    const mush = this.proto('mushrooms').material;
    mush.emissive.set(name === '迷宫' ? '#5fffe0' : '#000000'); mush.emissiveMap = X.leaf; mush.emissiveIntensity = 1.4;
    this.groundMat.color.set(T.ground); this.cliffMat.color.set(T.cliff); this.cliffMat2.color.set(T.cliff).multiplyScalar(0.8);
    this.seaMat.color.set(T.sea); this.seaMat.emissive.set(T.lava ? T.sea : '#000000'); this.seaMat.emissiveIntensity = T.lava ? 1.6 : 0;
    this.cloudMat.color.set('#ffffff').lerp(new THREE.Color(T.sky[1]), 0.35);
    const x = this.skyTex.image.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 256);
    T.sky.forEach((c, k) => gr.addColorStop(k / 2, c));
    x.fillStyle = gr; x.fillRect(0, 0, 4, 256); this.skyTex.needsUpdate = true;
    sc.fog.color.set(T.fog);
    this.hemi.color.set(T.hemi[0]); this.hemi.groundColor.set(T.hemi[1]); this.hemi.intensity = T.hemiI;
    this.sun.color.set(T.sun); this.sun.intensity = T.sunI; this.sun.position.set(...T.sunPos);
    sc.environmentIntensity = T.env;
    this.post.bloom.strength = T.bloom; this.post.bloom.threshold = T.glowAt || 1.3; this.post.u.exposure.value = T.expo || 0.66;
    const c = new THREE.Color();
    for (let i = 0; i < W * H; i++) this.floorInst.setColorAt(i, c.setScalar(T.check[((i % W) + ((i / W) | 0)) % 2] * (0.96 + 0.06 * cellHash(i % W, (i / W) | 0))));
    this.floorInst.instanceColor.needsUpdate = true;
  }
  // 空气里飘的东西
  ambient(now, dt) {
    const kind = this.T.air, rate = { pollen: 5, petal: 9, dust: 8, snow: 46, firefly: 9, ember: 22 }[kind] * dt;
    for (let n = Math.floor(rate + Math.random()); n > 0; n--) {
      const x = rnd(-10, 10), z = rnd(-9, 9), base = { x, z, t0: now, wobble: rnd(0, 6), a1: 0, fadeIn: 500, rot: rnd(0, 6.28) };
      if (kind === 'snow') this.pSmoke.add({ ...base, y: rnd(4, 9), vy: -1.6, vx: 0.4, f: 8, color: '#ffffff', s0: rnd(0.1, 0.2), s1: 0.1, a0: 0.95, a1: 0.5, life: rnd(3200, 5000), floor: 0.05 });
      else if (kind === 'petal') this.pSmoke.add({ ...base, y: rnd(3, 7), vy: -0.7, vx: 0.9, f: 8, color: pick(['#ff9a4a', '#ffd06a', '#f06a4a']), s0: rnd(0.12, 0.2), s1: 0.12, a0: 0.95, life: 5200, vr: 2 });
      else if (kind === 'firefly') this.pGlow.add({ ...base, y: rnd(0.4, 2.4), vy: rnd(-0.1, 0.25), vx: rnd(-0.3, 0.3), vz: rnd(-0.3, 0.3), f: G.circle, color: pick(['#d8ff6a', '#8affd0']), s0: 0.24, s1: 0.1, a0: 0.9, life: rnd(2600, 4200) });
      else if (kind === 'ember') this.pGlow.add({ ...base, y: rnd(-0.2, 1), vy: rnd(0.7, 1.6), vx: rnd(-0.3, 0.5), f: G.circle, color: pick(FIRE), s0: rnd(0.08, 0.16), s1: 0.03, a0: 1, life: rnd(2200, 3800) });
      else this.pGlow.add({ ...base, y: rnd(0.4, 4), vy: 0.1, vx: kind === 'dust' ? 1.1 : 0.25, f: G.circle, color: kind === 'dust' ? '#ffd9a0' : '#fff6c0', s0: rnd(0.06, 0.12), s1: 0.06, a0: 0.55, life: 4200 });
    }
  }
  // 调色板贴图换色：绿色系 → top，棕橙色系 → side，都按原来的明暗在 [亮, 暗] 之间取
  themeMap(tex, top, side) {
    const T = top.map((h) => rgb(h).map((v) => v * 255)), S = side.map((h) => rgb(h).map((v) => v * 255));
    const mix = (p, k) => p[1].map((d, i) => d + (p[0][i] - d) * k);
    return this.recolorMap(tex, (r, g, b) => {
      if (g > r + 12 && g > b - 30) return mix(T, clamp01((g - 125) / 80));
      if (r > g + 25 && g > b + 8 && r < 250 && b > 45) return mix(S, clamp01((r - 130) / 110));
      return null;
    });
  }

  // 把贴图里的某些颜色换掉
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
    this.pGlow = new Particles(sc, atlas(['p_circle_05', 'p_light_01', 'p_flame_04', 'p_spark_05', 'p_star_04', 'p_star_07', 'p_circle_02', 'p_muzzle_01', 'p_trace_01'], 3, 3), 3, 3, THREE.AdditiveBlending, 2600, 12, 2.2);
    this.pBoom = new Particles(sc, atlas(['boom0', 'boom1', 'boom2', 'boom3', 'boom4', 'boom5', 'boom6', 'boom7', 'boom8'], 3, 3), 3, 3, THREE.NormalBlending, 600, 11, 1.9);
    this.pSmoke = new Particles(sc, atlas(['smoke00', 'smoke04', 'smoke08', 'smoke12', 'smoke16', 'puff0', 'puff3', 'puff6', 'p_circle_05'], 3, 3), 3, 3, THREE.NormalBlending, 900, 10);
    this.pFlash = new Particles(sc, atlas(['flash0', 'flash2', 'flash4', 'flash6', 'flash8'], 3, 2), 3, 2, THREE.AdditiveBlending, 200, 13, 1.6);
    this.chunks = new Chunks(sc);
    this.buildBlobs();
    this.parts = [this.pSmoke, this.pBoom, this.pGlow, this.pFlash];
  }

  // 火球：每个着火的格子一团会翻滚的低面数火焰，着色器里用噪声顶点位移 + 边缘溶解，颜色超过 1 的部分交给辉光
  buildBlobs() {
    const max = this.blobMax = 160;
    const geo = new THREE.IcosahedronGeometry(0.62, 4);
    this.blobA = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2); this.blobA.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('ks', this.blobA);
    this.blobMat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } }, transparent: false, side: THREE.DoubleSide,
      vertexShader: `
attribute vec2 ks; uniform float time; varying float vN; varying float vK; varying vec3 vNo; varying vec3 vV;
float h(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {
  vK = ks.x;
  vec3 p = position, q = p * 3.2 + vec3(ks.y * 7.0, -time * 3.4, ks.y * 3.0);
  vN = n3(q) * 0.65 + n3(q * 2.1) * 0.35;
  p *= 0.72 + vN * 0.75;
  p.y += max(0.0, position.y) * (0.5 + vN) * (0.5 + ks.x);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vNo = normalize(mat3(modelViewMatrix) * normal); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `
uniform float time; varying float vN; varying float vK; varying vec3 vNo; varying vec3 vV;
void main() {
  if (vN < vK * 1.15 - 0.32) discard;                       // 后半程从暗处开始溶解
  float f = abs(dot(normalize(vNo), normalize(vV)));
  float heat = clamp(f * 0.75 + vN * 0.75 - vK * 0.95, 0.0, 1.0);
  vec3 c = mix(vec3(0.42, 0.03, 0.01), vec3(1.5, 0.2, 0.01), smoothstep(0.02, 0.35, heat));
  c = mix(c, vec3(2.2, 0.75, 0.04), smoothstep(0.35, 0.65, heat));
  c = mix(c, vec3(2.6, 1.75, 0.4), smoothstep(0.68, 0.98, heat));
  gl_FragColor = vec4(c, 1.0);
}`,
    });
    this.blobMesh = new THREE.InstancedMesh(geo, this.blobMat, max);
    this.blobMesh.count = 0; this.blobMesh.frustumCulled = false; this.scene.add(this.blobMesh);
    this.blobs = []; this.blobO = new THREE.Object3D();
  }
  updateBlobs(now) {
    this.blobs = this.blobs.filter((b) => now - b.t0 < b.life);
    let n = 0; const o = this.blobO;
    for (const b of this.blobs) {
      if (now < b.t0 || n >= this.blobMax) continue;
      const k = (now - b.t0) / b.life, s = b.s * easeOutBack(clamp01(k / 0.28)) * (1 - 0.25 * k);
      o.position.set(b.x, 0.3 + k * 0.35, b.z); o.scale.set(s, s * (1 + 0.25 * k), s); o.rotation.y = b.seed * 6.28; o.updateMatrix();
      this.blobMesh.setMatrixAt(n, o.matrix); this.blobA.setXY(n, k, b.seed); n++;
    }
    this.blobMesh.count = n;
    if (n) { this.blobMesh.instanceMatrix.needsUpdate = true; this.blobA.needsUpdate = true; }
    this.blobMat.uniforms.time.value = (now / 1000) % 100;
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
    const icon = { bomb: '💣', fire: '🔥', speed: '👟', kick: '🦶', pierce: '⚡', shield: '🛡️', remote: '📡' };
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
    // 空投箱：吊在降落伞下面慢慢落，落地那一刻正好是道具出现的回合
    const ch = this.chute = new THREE.Group(), canopy = new THREE.Group();
    for (let k = 0; k < 8; k++) {
      const seg = new THREE.Mesh(new THREE.SphereGeometry(0.85, 6, 8, (k / 8) * Math.PI * 2, Math.PI / 4, 0, Math.PI * 0.42), new THREE.MeshStandardMaterial({ color: k % 2 ? '#ffffff' : '#ff5a4a', roughness: 0.8, side: THREE.DoubleSide }));
      seg.castShadow = true; canopy.add(seg);
    }
    canopy.scale.y = 0.75; canopy.position.y = 1.15;
    const pts = [];
    for (let k = 0; k < 8; k++) { const an = (k / 8) * Math.PI * 2; pts.push(0, 0.55, 0, Math.cos(an) * 0.82, 1.32, Math.sin(an) * 0.82); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const crate = this.proto('crate').clone(); crate.scale.setScalar(1.05); crate.castShadow = true;
    ch.add(canopy, new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#fff3d0' })), crate);
    ch.visible = false; this.scene.add(ch);
    this.pierceMat = new THREE.MeshStandardMaterial({ color: '#da77f2', emissive: '#be4bdb', emissiveIntensity: 0.9, roughness: 0.3 });
    // 炸弹
    this.bombGeo = new THREE.SphereGeometry(0.3, 28, 20);
    this.bandGeo = new THREE.TorusGeometry(0.29, 0.045, 10, 36); this.bandGeo.rotateX(Math.PI / 2);
    this.rodGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.32, 6); this.ledGeo = new THREE.SphereGeometry(0.055, 10, 8);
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
    this.post.resize(w, h);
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
    this.setTheme(g.mapName);
    this.heat.fill(0); this.blobs.length = 0; this.post.waves.length = 0; this.punch = null; this.dropY = null;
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
      const rim = new THREE.Color(ROBOT_COLORS[id]).lerp(new THREE.Color('#ffffff'), 0.35);
      o.material.onBeforeCompile = (sh) => {
        sh.uniforms.rimC = { value: rim };
        sh.fragmentShader = 'uniform vec3 rimC;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += rimC * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6) * 0.9;');
      };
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
    // 护盾罩：只亮边缘的半透明球；破盾后的无敌期间变金色闪烁
    // 着色器里的 pow 底数一定要夹到 0 以上：负数会算出 NaN，经过辉光的模糊会把整个画面染黑
    const bubble = new THREE.Mesh(this.bubbleGeo || (this.bubbleGeo = new THREE.IcosahedronGeometry(0.78, 3)), new THREE.ShaderMaterial({
      uniforms: { c: { value: new THREE.Color('#4dabf7') }, a: { value: 1 }, t: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 n; varying vec3 v; varying float y; void main(){ vec4 m = modelViewMatrix * vec4(position, 1.0); n = normalize(normalMatrix * normal); v = normalize(-m.xyz); y = position.y; gl_Position = projectionMatrix * m; }',
      fragmentShader: 'uniform vec3 c; uniform float a, t; varying vec3 n; varying vec3 v; varying float y; void main(){ float f = pow(clamp(1.0 - abs(dot(normalize(n), normalize(v))), 0.0, 1.0), 2.2); float s = smoothstep(0.06, 0.0, abs(fract(y * 0.6 - t) - 0.5) ) * 0.25; gl_FragColor = vec4(c * (f * 2.2 + s + 0.05) * a, 1.0); }',
    }));
    bubble.position.y = 0.66; bubble.visible = false; bubble.renderOrder = 6;
    root.add(ring, crown, bubble);
    this.scene.add(root);
    const mixer = new THREE.AnimationMixer(obj);
    const acts = {};
    for (const [n, c] of Object.entries(this.clips)) acts[n] = mixer.clipAction(c);
    for (const n of ['Death', 'Jump', 'Wave', 'ThumbsUp', 'Yes']) { acts[n].setLoop(THREE.LoopOnce, 1); acts[n].clampWhenFinished = true; }
    const a = {
      id, obj: root, model: obj, ring, crown, bubble, mixer, acts, state: null, yaw: 0, deadAt: null,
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
    const ext = e.tiles.reduce((m, [x, y]) => Math.max(m, Math.abs(x - e.x) + Math.abs(y - e.y)), 0);
    this.pFlash.add({ x: cx, y: 0.6, z: cz, f: (Math.random() * 5) | 0, s0: 1.2, s1: 3, a0: 0.9, a1: 0, life: 160, t0: now, rot: rnd(0, 6.28) });
    this.pGlow.add({ x: cx, y: 0.7, z: cz, f: G.light, color: '#ff7a1a', s0: 3, s1: 5, a0: 0.2, a1: 0, life: 380, t0: now });
    this.ring(cx, cz, now, ext + 0.7, rain ? '#ff6b6b' : '#ffb35a');
    if (!this.calm) this.post.wave(cx, cz, now, ext + 2.2, big ? 1.25 : 0.8);
    this.flashLight(cx, cz, now, big ? 1.5 : 1);
    this.decal(cx, cz, now, big ? 1.9 : 1.5, 0.85);
    for (const [x, y] of e.tiles) {
      const d = Math.abs(x - e.x) + Math.abs(y - e.y), t0 = now + d * 26, px = wx(x), pz = wz(y);
      this.heat[y * W + x] = 1.2;
      this.blobs.push({ x: px, z: pz, t0, life: rnd(470, 560) + (d ? 0 : 90), s: d ? rnd(0.86, 1) : 1.22, seed: Math.random() });
      // 顺着火臂往外窜的火舌
      const dx = Math.sign(x - e.x), dz = Math.sign(y - e.y);
      for (let k = 0; k < 3; k++) this.pGlow.add({ x: px + rnd(-0.3, 0.3), y: rnd(0.2, 0.6), z: pz + rnd(-0.3, 0.3), vx: dx * rnd(1, 3), vz: dz * rnd(1, 3), vy: rnd(1.6, 3.6), drag: 2, f: G.flame, color: pick(FIRE), s0: rnd(0.5, 0.85), s1: 0.12, a0: 0.8, a1: 0, life: rnd(340, 560), t0: t0 + k * 40, rot: rnd(0, 6.28), vr: rnd(-3, 3) });
      // 火灭了以后翻起来的浓烟
      this.pSmoke.add({ x: px + rnd(-0.2, 0.2), y: 0.75, z: pz + rnd(-0.2, 0.2), vy: rnd(0.8, 1.5), vx: rnd(-0.2, 0.2), drag: 0.7, f: SM.smoke[0] + ((Math.random() * 5) | 0), color: pick(['#8a8078', '#6e665f', '#a39a90']), s0: 0.7, s1: rnd(1.6, 2.3), a0: 0.55, a1: 0, fadeIn: 160, life: rnd(1000, 1600), t0: t0 + 330, rot: rnd(0, 6.28), vr: rnd(-0.6, 0.6) });
      // 余烬：慢慢飘起来
      for (let k = 0; k < 2; k++) this.pGlow.add({ x: px + rnd(-0.4, 0.4), y: 0.3, z: pz + rnd(-0.4, 0.4), vy: rnd(0.5, 1.3), wobble: rnd(0, 6), f: G.circle, color: pick(FIRE), s0: rnd(0.08, 0.14), s1: 0.02, a0: 1, a1: 0, fadeIn: 200, life: rnd(900, 1700), t0: t0 + 260 });
      if (d > 0) this.decal(px, pz, t0, rnd(0.9, 1.2), 0.45, 10000);
    }
    // 火星：带拖尾地往外甩
    const n = big ? 30 : 18;
    for (let k = 0; k < n; k++) {
      const a = rnd(0, 6.28), sp = rnd(3, 9), vx = Math.cos(a) * sp, vz = Math.sin(a) * sp, vy = rnd(3, 8), color = pick(FIRE), life = rnd(500, 850), sz = rnd(0.16, 0.3);
      for (let q = 0; q < 3; q++) this.pGlow.add({ x: cx, y: 0.5, z: cz, vx, vz, vy, g: 15, drag: 1.4, floor: 0.05, f: q ? G.circle : G.star, color, s0: sz * (1 - q * 0.28), s1: 0.03, a0: 1 - q * 0.3, a1: 0.2, life, t0: now + q * 26 });
    }
    for (let k = 0; k < (big ? 12 : 7); k++) {
      const a = rnd(0, 6.28), sp = rnd(1.5, 4.5);
      this.chunks.add({ x: cx, y: 0.3, z: cz, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(3, 7), s: rnd(0.06, 0.12), sx: 1, sy: 1, sz: 1, wx: rnd(-9, 9), wy: rnd(-9, 9), wz: rnd(-9, 9), color: pick([this.T.dirt[0], this.T.dirt[1], '#3d2b1f']), life: rnd(900, 1400), t0: now });
    }
    // 旁边的箱子被震得跳一下
    for (const [i, m] of this.crates) {
      const d = Math.abs((i % W) - e.x) + Math.abs(((i / W) | 0) - e.y);
      if (d <= ext + 2) m.userData.jolt = { t0: now + d * 22, h: 0.22 / (1 + d * 0.4), r: rnd(-0.12, 0.12) };
    }
    if (!this.calm) this.fx.shake = Math.min(1.6, this.fx.shake + (big ? 0.75 : 0.45));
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
    for (let k = 0; k < 7; k++) this.pGlow.add({ x: px, y: 0.1 + k * 0.28, z: pz, vy: 1.6, f: G.circle, color, s0: 0.62 - k * 0.06, s1: 0.1, a0: 0.7, a1: 0, life: 420, t0: now + k * 18 });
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
    if (!this.calm) {
      this.fx.shake = Math.min(1.6, this.fx.shake + 0.6);
      this.post.wave(px, pz, now, 5, 1.5);
      this.punch = { x: px, z: pz, t0: performance.now() };        // 镜头往出局的位置推一下
    }
    this.ring(px, pz, now, 2.6, col, 520);
  }

  wallLand(x, y, now) {
    const px = wx(x), pz = wz(y), t = now + 260;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 6.28;
      this.pSmoke.add({ x: px + Math.cos(a) * 0.4, y: 0.15, z: pz + Math.sin(a) * 0.4, vx: Math.cos(a) * 1.8, vz: Math.sin(a) * 1.8, vy: 0.3, drag: 3.5, f: SM.puff[0] + ((Math.random() * 3) | 0), color: '#e9dcc9', s0: 0.6, s1: 1.4, a0: 0.75, a1: 0, life: rnd(600, 900), t0: t, rot: rnd(0, 6.28) });
    }
    this.ring(px, pz, t, 1.3, '#ff8787', 300);
    if (!this.calm) this.fx.shake = Math.min(1.2, this.fx.shake + 0.22);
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
  // 按下遥控：人身上发出信号波，每颗遥控弹闪一下红光
  detonate(e, now) {
    const px = wx(e.x), pz = wz(e.y);
    for (let k = 0; k < 2; k++) this.ring(px, pz, now + k * 90, 1.7, '#ff6b6b', 340);
    for (const [bx, by] of e.bombs) {
      const x = wx(bx), z = wz(by);
      this.pGlow.add({ x, y: 0.5, z, f: G.ring, color: '#ff4a4a', s0: 2, s1: 0.4, a0: 1, a1: 0.3, life: 240, t0: now });
      // 从人到炸弹连一串光点，看得出是谁按的
      for (let k = 0; k <= 10; k++) this.pGlow.add({ x: lerp(px, x, k / 10), y: 0.9, z: lerp(pz, z, k / 10), f: G.circle, color: '#ff8787', s0: 0.24, s1: 0.05, a0: 0.9, a1: 0, life: 220, t0: now + k * 12 });
    }
    this.floatText('引爆！', e.x + 0.5, e.y, '#ff6b6b', now, 0.45, 800);
  }
  // 护盾碎裂：蓝色玻璃片四散
  shieldBreak(e, now) {
    const px = wx(e.x), pz = wz(e.y);
    this.ring(px, pz, now, 1.9, '#74c0fc', 460);
    this.pGlow.add({ x: px, y: 0.7, z: pz, f: G.light, color: '#74c0fc', s0: 2.6, s1: 3.4, a0: 0.9, a1: 0, life: 260, t0: now });
    for (let k = 0; k < 26; k++) {
      const a = rnd(0, 6.28), u = rnd(-0.3, 1), r = Math.sqrt(1 - u * u), sp = rnd(2, 4.5);
      this.chunks.add({ x: px + Math.cos(a) * r * 0.6, y: 0.7 + u * 0.6, z: pz + Math.sin(a) * r * 0.6, vx: Math.cos(a) * r * sp, vz: Math.sin(a) * r * sp, vy: 1.5 + u * sp, s: rnd(0.1, 0.2), sx: 1, sy: 1, sz: 0.12, wx: rnd(-10, 10), wy: rnd(-10, 10), wz: rnd(-10, 10), color: pick(['#a5d8ff', '#d0ebff', '#4dabf7', '#ffffff']), life: rnd(700, 1200), t0: now });
    }
    this.floatText('护盾挡住了！', e.x + 0.5, e.y, '#74c0fc', now, 0.5, 1100);
    if (!this.calm) this.post.wave(px, pz, now, 2.4, 0.8);
  }
  // 极限闪避：蓝色残影和气浪
  dodge(p, from, now) {
    const px = wx(p.x), pz = wz(p.y), fx = wx(from.x), fz = wz(from.y);
    this.ring(px, pz, now, 1.1, '#74c0fc', 420);
    for (let k = 0; k < 10; k++) { const q = k / 9; this.pGlow.add({ x: lerp(fx, px, q), y: rnd(0.3, 1.1), z: lerp(fz, pz, q), f: G.circle, color: pick(['#74c0fc', '#d0ebff']), s0: 0.55, s1: 0.1, a0: 0.55, a1: 0, life: 420, t0: now + k * 14 }); }
    this.floatText('极限闪避！', p.x + 0.5, p.y, '#74c0fc', now + 60, 0.5, 1300);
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
    const doomTo = g.tick >= RULES.suddenDeathTick && !g.over ? 1 : 0;
    this.doom += (doomTo - this.doom) * (1 - Math.exp(-dt * 1.2));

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
    for (const [i, m] of this.crates) {
      if (g.tiles[i] !== BOX) { this.scene.remove(m); this.crates.delete(i); continue; }
      const j = m.userData.jolt;
      if (!j || now < j.t0) continue;
      const k = clamp01((now - j.t0) / 260);
      m.position.y = Math.sin(k * Math.PI) * j.h; m.rotation.z = Math.sin(k * Math.PI * 2) * j.r;
      if (k >= 1) m.userData.jolt = null;
    }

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
        this.items.set(i, { obj, coin, t0: now, ph: Math.random() * 6, air: df != null && now - df < 700, cx: i % W, cy: (i / W) | 0 });
      } else if (have && !t) { this.scene.remove(have.obj); this.items.delete(i); }
    }
    for (const it of this.items.values()) {
      if (it.air) {
        it.air = false; it.big = true;
        this.wallLand(it.cx, it.cy, now - 260); this.pickup(it.cx, it.cy, '#ffe066', '', now); this.items.set(it.cy * W + it.cx, it); this.scene.add(it.obj);
      }
      const k = clamp01((now - it.t0) / 380);
      it.obj.scale.setScalar(Math.max(0.01, easeOutBack(k)) * (it.big ? 1.35 : 1));
      it.coin.rotation.y = now / 600 + it.ph;
      it.coin.position.y = Math.sin(now / 330 + it.ph) * 0.06;
      if (it.big && Math.random() < dt * 9) this.pGlow.add({ x: it.obj.position.x + rnd(-0.3, 0.3), y: 0.15, z: it.obj.position.z + rnd(-0.3, 0.3), vy: rnd(0.8, 1.6), f: G.star, color: '#ffe066', s0: 0.2, s1: 0.03, a0: 1, a1: 0, life: 700, t0: now });
    }

    // 炸弹
    const live = new Set();
    for (const b of g.bombs) {
      live.add(b.id);
      let rec = this.bombs.get(b.id);
      if (!rec) rec = this.makeBomb(b, now);
      const pulse = Math.max(0, 1 - b.timer / RULES.bombFuse);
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
        this.pGlow.add({ x: rec.obj.position.x, y: 0.3, z: rec.obj.position.z, f: G.circle, color: '#3bc9db', s0: 0.6, s1: 0.1, a0: 0.5, a1: 0, life: 320, t0: now });
      } else { rec.body.rotation.x *= 0.8; rec.body.rotation.z *= 0.8; }
      rec.body.scale.set(born * (1 - sq), born * (1 + sq), born * (1 - sq));
      rec.mat.emissive.setRGB(hot * 2.2, hot * 0.22, 0);
      rec.fuse.scale.setScalar(Math.max(0.15, Math.min(1, b.timer / RULES.bombFuse)));
      if (rec.led) rec.led.material.emissiveIntensity = b.timer <= RULES.remoteDelay ? 6 : (now % 700 < 120 ? 4 : 0.3);
      if (b.pierce) rec.cap.material.emissiveIntensity = 0.6 + 0.5 * Math.sin(now / 90);
      if (drop < 1 && rec.dropAt != null) for (let k = 0; k < 2; k++) this.pGlow.add({ x: rec.obj.position.x + rnd(-0.1, 0.1), y: rec.obj.position.y + 0.5 + k * 0.25, z: rec.obj.position.z + rnd(-0.1, 0.1), vy: 1.5, f: G.flame, color: pick(FIRE), s0: 0.7, s1: 0.1, a0: 0.8, a1: 0, life: 320, t0: now, rot: rnd(0, 6.28) });
      if (hot && Math.random() < 0.5) this.pGlow.add({ x: rec.obj.position.x, y: 0.35, z: rec.obj.position.z, f: G.circle, color: '#ff4a1a', s0: 1.2, s1: 1.5, a0: 0.16, a1: 0, life: 140, t0: now });
      rec.shadow.material.opacity = drop < 1 ? 0.25 + drop * 0.5 : 0;
      // 引信火星
      if (drop >= 1 && !rec.led && Math.random() < 0.6) {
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
      // 降落伞：按剩余回合数往下落
      const y = Math.max(0.05, (left / RULES.airdropWarn) * 9);
      this.dropY = this.dropY == null ? y : this.dropY + (y - this.dropY) * (1 - Math.exp(-dt * 12));
      const c = this.chute; c.visible = true;
      c.position.set(wx(a.x) + Math.sin(now / 500) * 0.12 * Math.min(1, this.dropY), this.dropY, wz(a.y));
      c.rotation.set(Math.sin(now / 420) * 0.09, now / 1400, Math.cos(now / 500) * 0.09);
    } else { this.beacon.visible = false; this.chute.visible = false; this.dropY = null; }

    // 着火的格子：地面发光，火苗往上窜
    const col = new THREE.Color();
    for (let i = 0; i < W * H; i++) {
      const f = g.flames[i];
      let q = this.heat[i];
      if (f > 0 && q < 0.8) q = 0.8;
      if (q > 0) { q *= Math.exp(-dt * 1.9); if (q < 0.01) q = 0; this.heat[i] = q; }
      this.fireInst.setColorAt(i, col.setRGB(0.95 * q, 0.2 * q * q, 0.01 * q * q));
      if (f > 0 && Math.random() < 0.3) this.pGlow.add({ x: wx(i % W) + rnd(-0.3, 0.3), y: 0.3, z: wz((i / W) | 0) + rnd(-0.3, 0.3), vy: rnd(1.4, 2.6), drag: 1.5, f: G.flame, color: pick(FIRE), s0: rnd(0.45, 0.7), s1: 0.1, a0: 0.7, a1: 0, life: rnd(300, 450), t0: now, rot: rnd(0, 6.28), vr: rnd(-3, 3) });
    }
    this.fireInst.instanceColor.needsUpdate = true;

    // 危险条纹、格子标记
    const blink = 0.5 + 0.5 * Math.sin(now / 90);
    for (let i = 0; i < W * H; i++) {
      const d = v.danger ? v.danger[i] : Infinity;
      if (d !== Infinity && g.tiles[i] !== WALL) {
        const urgent = d <= 8;
        const a = urgent ? 0.6 + 0.35 * blink : Math.max(0.22, 0.34 + 0.3 * (1 - d / RULES.bombFuse));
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
    this.updateBlobs(now);
    this.ambient(now, dt);
    for (const t of this.sway) { t.m.rotation.z = Math.sin(now / 900 + t.ph) * 0.03 + (fx.shake ? Math.sin(now / 45 + t.ph) * 0.03 * fx.shake : 0); }
    // 缩圈以后天光变红变暗
    const T = this.T, dm = this.doom;
    this.sun.color.set(T.sun).lerp(this.doomC || (this.doomC = new THREE.Color('#ff7a4a')), dm * 0.6); this.sun.intensity = T.sunI * (1 - 0.25 * dm);
    this.hemi.intensity = T.hemiI * (1 - 0.35 * dm);
    this.brickMat.emissiveIntensity = 0.18 * dm * (0.6 + 0.4 * Math.sin(now / 300));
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
    for (const L of this.lights) { const k = (now - L.t0) / 420; L.l.intensity = k >= 0 && k < 1 ? 19 * (L.power || 1) * (1 - k) * (1 - k) : 0; }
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
    if (this.punch && !v.cam) {
      const q = (performance.now() - this.punch.t0) / 1100;
      if (q >= 1) this.punch = null;
      else { const k = Math.sin(Math.PI * Math.pow(q, 0.6)) * 0.3; tx = lerp(tx, this.punch.x, k); tz = lerp(tz, this.punch.z, k); dist *= 1 - k * 0.62; }
    }
    this.setCam(az, el, dist, tx, 0.2, tz);
    if (fx.shake) {
      const s = fx.shake * 0.12;
      this.camera.position.x += Math.sin(now * 0.093) * s * rnd(0.6, 1); this.camera.position.y += Math.cos(now * 0.077) * s * rnd(0.6, 1);
    }
    this.camera.updateMatrixWorld();

    this.post.u.ca.value = this.calm ? 0 : fx.shake * 0.012;
    this.post.u.doom.value = dm * (0.55 + 0.25 * Math.sin(now / 420)) + fx.pulse * 0.3;
    this.post.render(now);
    if (this.post.watch()) this.resize(this.w, this.h);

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
    const band = new THREE.Mesh(this.bandGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.9 }));
    band.position.y = 0.32;
    const cap = new THREE.Mesh(this.capGeo, b.pierce ? this.pierceMat.clone() : this.capMat); cap.position.y = 0.64;
    const fuse = new THREE.Group(); fuse.position.y = 0.32;
    const fm = new THREE.Mesh(this.fuseGeo, this.fuseMat); fm.position.y = -0.32;
    const tip = new THREE.Object3D(); tip.position.set(0.18, 0.13, 0.03);
    fuse.add(fm, tip);
    body.add(ball, band, cap, fuse);
    // 遥控弹：没有引信，换成天线和一闪一闪的红灯
    let led = null;
    if (b.remote) {
      fuse.visible = false;
      const rod = new THREE.Mesh(this.rodGeo, this.capMat); rod.position.y = 0.82;
      led = new THREE.Mesh(this.ledGeo, new THREE.MeshStandardMaterial({ color: '#ff3b3b', emissive: '#ff2a2a', emissiveIntensity: 0.3 })); led.position.y = 0.99;
      body.add(rod, led);
    }
    obj.add(body);
    obj.position.set(wx(b.x), 0, wz(b.y));
    // 炸弹雨落点的红圈（留在地上，不跟着炸弹下落）
    const shadow = new THREE.Mesh(this.ringGeo2, new THREE.MeshBasicMaterial({ color: RAIN_COLOR, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    shadow.position.set(obj.position.x, 0.03, obj.position.z); shadow.renderOrder = 3;
    this.scene.add(obj, shadow);
    const rd = this.rainDrop.get(b.y * W + b.x);
    const rec = { obj, body, mat, led, fuse, tip, shadow, cap, t0: now, dropAt: b.owner < 0 && rd != null && now - rd < 600 ? rd : null };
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
    // 护盾
    const bu = a.bubble, guard = p.guard > 0;
    bu.visible = p.alive && (p.shield || guard);
    if (bu.visible) {
      bu.material.uniforms.c.value.set(guard && !p.shield ? '#ffd43b' : '#4dabf7');
      bu.material.uniforms.a.value = guard && !p.shield ? 0.6 + 0.5 * Math.sin(now / 40) : 0.85 + 0.15 * Math.sin(now / 260);
      bu.material.uniforms.t.value = (now / 1600) % 1;
    }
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
