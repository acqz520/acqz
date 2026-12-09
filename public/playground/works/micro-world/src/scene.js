// 微观世界 · 立体书：一万四千年从左到右印在一页长长的立体书上，时代来临，那一段的街区就从纸面上折起来。
//
// PAPER SPEC
// BRIEF    原来的「微观世界」浮岛（11 个时代从左到右排开、时间飞快流逝、建筑随时代变）改成立体书纸艺风。
//          参考：用户上一版的布局（时代从左到右、金色暖光）；风格按 papercraft skill。必须：时间流逝看得见；不要 artifact。
// SUBJECT  一页长卷历史：荒野上的树先立着，时代一到，树倒下、房子和奇观折起来，新的一段在右边展开；读者盯着正在折起的那个时代。
// STOCK    暖奶油卡纸 #f7efdd，纤维轻。
// PALETTE  地面：每个时代一块哑光浅色纸（苔、麦、沙、土、石、草、滩、煤、灰、银、薄荷，见 ZONE）；主色家族：赤陶/赭石/
//          焦褐（古代）→ 砖红/石板蓝（近代）→ 玻璃青/薄荷（现代）；对比强调：奶油 #f3e6c8、深红 #a8432e；墨 #3a2614；
//          阴影色 #9c5a2c（白天）/ #26368a（夜里）；窗光 #ffc45a。
// LIGHT    暖白主光 #ffd9ae 左侧 50° 仰角，正面补光 0.27；18 秒（1 倍速）一个昼夜：白天→黄昏→夜→黎明。
// LENS     fov 26，俯 46°，清晰带 ~34 %，最大模糊 16 px@1080。
// LAYOUT   时代中心 x = -150 + 30e；一条随时代换材质的路（土路→石板→卵石→柏油→光带）弯着穿过全页；
//          工业以后路后面多一条铁轨；大航海那段远处是海。奇观都在路后面。
// MOTION   铰链起落：荒野先立着，时代到了樹倒、房子按离中心由近及远依次立起，奇观在时代中段立起。
// LIFE     鸟群（白天）、烟囱和火车的烟、云影、萤火（夜里），猛犸、羊、骆驼、马会吃草走动；帆船、火车、汽车、风车、风机、火箭。
// TYPES    树、松、棕榈、柏：十字插片；灌木：双层卡；房子：盒子折（坡顶）和棱柱折（平顶、圆塔、金字塔、圆锥顶）；
//          城墙：带垛口的卡片围成方；斗兽场：无顶的多边棱柱；人、动物、车船：正对镜头的单卡。
// SOUND    纸页翻起的轻声，每 0.6 秒最多一下。
// BANNED   look.md §12 的破绽：反光、灰阴影、贴纸白边、刀片侧面、长直地界、整齐重复。
import * as THREE from 'three';
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { layeredCard, prismFold, boxFold, makeCard } from 'papercraft/lib/paperkit-3d.js';
import { createLife } from 'papercraft/lib/paper-life.js';
import { createHarness, MOODS } from './harness.js';

// ---------------------------------------------------------------- 数据 ----------------------------------------------
const ERAS = ['原始时代', '农业时代', '青铜时代', '铁器时代', '古典时代', '中世纪', '大航海时代', '工业时代', '电气时代', '信息时代', '智能时代'];
const NAMES = ['篝火营地', '河谷农庄', '沙丘王城', '铁匠集镇', '大理石古城', '山顶城堡', '白帆港', '蒸汽工厂区', '电气新城', '信息都市', '智能之城'];
const ERA_Y = [-12000, -8000, -3500, -1200, -600, 500, 1450, 1760, 1880, 1946, 2007, 2025];
const TECH = [['用火', -11000], ['磨制石器', -9600], ['农耕', -8000], ['畜牧', -7000], ['陶器', -6000], ['青铜冶炼', -3500], ['文字', -3200], ['车轮', -3000],
  ['铁器', -1200], ['货币', -600], ['数学', -300], ['水渠', 100], ['造纸', 500], ['火药', 900], ['指南针', 1100], ['印刷术', 1450], ['远洋航海', 1492], ['望远镜', 1610],
  ['蒸汽机', 1769], ['铁路', 1825], ['电力', 1882], ['汽车', 1886], ['飞机', 1903], ['计算机', 1946], ['卫星', 1957], ['互联网', 1990], ['智能手机', 2007], ['人工智能', 2023]];
const OPEN = 2.6, DUR = 12, NE = ERAS.length, TOTAL = OPEN + DUR * NE;   // 1 倍速下的秒数
const T0 = (e) => OPEN + DUR * e;
const EX = (e) => -150 + 30 * e;
const eraOfX = (x) => Math.max(0, Math.min(NE - 1, Math.round((x + 150) / 30)));
const roadZ = (x) => 4.5 + 2.8 * Math.sin(x * 0.052 + 0.4) + 1.7 * Math.sin(x * 0.13 + 1.3);
const RAIL0 = EX(7) - 14;
const railZ = (x) => roadZ(x) - 6.2 + 0.8 * Math.sin(x * 0.09);

// ---------------------------------------------------------------- 颜色 ----------------------------------------------
const C = {
  ground: '#d6cba9', ink: '#3a2614', cream: '#f3e6c8', red: '#a8432e', ochre: '#d39a3c', terra: '#c0643c', umber: '#8a5a3a', gold: '#e0b04a',
  leaf: '#6f8a4c', leafB: '#8a9a58', leafD: '#4f6a3c', pine: '#55704a', olive: '#8a9460', trunk: '#74492c', stone: '#c4b394', stoneD: '#9c8a6c',
  mud: '#c99a62', sand: '#e3cf9c', plaster: '#ecdcbc', timber: '#5e3a22', tile: '#c0603c', thatch: '#cfa758', slate: '#5f6b7c',
  brick: '#a5523a', concrete: '#cfc8b8', glass: '#79a7b4', glassD: '#40687c', teal: '#4f9a94', mint: '#8fbf98', window: '#ffc45a',
  water: '#6aa1a3', waterD: '#3d7a80', hide: '#b58357', skin: '#e6c49a',
};
const ZONE = ['#c5c39a', '#d5c896', '#e2d0a0', '#cfbf98', '#dbd2b4', '#c3c89e', '#d9cfae', '#c4b69e', '#cdc7b6', '#cbcac0', '#c2ccb4'];

// ---------------------------------------------------------------- 舞台 ----------------------------------------------
const DAYM = { key: '#ffd9ae' };
const H = createHarness({
  ground: C.ground, stock: '#f7efdd', bounds: { x0: -192, x1: 192, z0: -70, z1: 46 },
  view: { pitch: 46, dist: 60, target: [EX(0), 1.5, -2] }, autoOpen: false, roam: true, play: false,
  light: { key: DAYM.key, keyIntensity: 3.0, leak: '#9c5a2c', shadowExtent: 64 },
  lens: { focusBand: 0.34, maxBlur: 16, hazeStart: 40, hazeEnd: 130 },
  moods: { ...MOODS,
    dusk: { ...MOODS.dusk, post: { ...MOODS.dusk.post, haze: '#cf9f86', hazeStart: 44, hazeEnd: 140 } },
    night: { ...MOODS.night, ki: 1.35, fi: 0.8, post: { ...MOODS.night.post, haze: '#1c2652', hazeStart: 40, hazeEnd: 150, hazeAmount: 0.55 } } },
});
const { THREE: T3 } = H;
const D = P2.draw2, sh = P2.shade, mx = P2.mix, rgba = P2.rgba;
let rnd = P2.rng(2025);
const R = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const cut = (w, h, fn, name = '') => P2.fromDrawing((g) => fn(g, (c) => c), { w, h, name });
let SEED = 500; const seed = () => (SEED += 17);

// 事件：t 时刻把某个铰链立起 / 放倒（时间轴可以倒带：数据而不是闭包）
const EV = [];
const at = (t, h, open = 1, loud = false) => EV.push({ t, h, open, loud });

// ---------------------------------------------------------------- 印刷小工具 ------------------------------------------
function tone(P, c, a = 0.5, felt = 0.7) { P.gradient(sh(c, 0.09), sh(c, -0.1), a); P.felt(felt); }
const shadeIn = (P, c, a = 0.3) => P.innerShade(sh(c, -0.6), { alpha: a, blurPx: 8 });
function grid(box, cols, rows, { x0 = 0.12, x1 = 0.88, y0 = 0.14, y1 = 0.9, w = 0.5, h = 0.56 } = {}) {
  const out = [], cw = box.w * (x1 - x0) / cols, rh = box.h * (y1 - y0) / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push([box.x0 + box.w * x0 + cw * (c + 0.5) - cw * w / 2, box.y0 + box.h * y0 + rh * (r + 0.5) - rh * h / 2, cw * w, rh * h]);
  return out;
}
function wins(P, list, { frame = '#5a3a24', pane = C.window, lit = 1, cross = true, sill = true, arch = false } = {}) {
  const r = P.r, on = list.map(() => r() < lit);
  P.layer((g) => { for (const [x, y, w, h] of list) { const f = Math.min(w, h) * 0.16; g.fillRect(x - f, y - f, w + 2 * f, h + 2 * f); if (sill) g.fillRect(x - f * 2, y - f * 2.2, w + 4 * f, f * 1.3); } }, frame, { lip: 0.8, depth: 0.45, shadow: 0.7 });
  P.draw((g) => list.forEach(([x, y, w, h], i) => {
    const pc = on[i] ? pane : mx(pane, '#33424e', 0.72), gr = g.createLinearGradient(x, y + h, x + w, y);
    gr.addColorStop(0, mx(pc, '#fff3c8', on[i] ? 0.4 : 0.08)); gr.addColorStop(1, pc);
    g.fillStyle = gr; g.beginPath(); if (arch) { g.moveTo(x, y); g.lineTo(x, y + h - w / 2); g.arc(x + w / 2, y + h - w / 2, w / 2, Math.PI, 0, true); g.lineTo(x + w, y); g.closePath(); } else g.rect(x, y, w, h); g.fill();
    if (cross) { g.fillStyle = frame; const f = Math.min(w, h) * 0.1; g.fillRect(x + w / 2 - f / 2, y, f, h); g.fillRect(x, y + h * 0.55 - f / 2, w, f); }
  }));
  P.glow((g) => list.forEach(([x, y, w, h], i) => { if (on[i]) g.fillRect(x, y, w, h); }));
}
function door(P, x, w, h, col, { arch = true } = {}) {
  P.layer((g) => { g.beginPath(); g.moveTo(x - w / 2, -1); g.lineTo(x - w / 2, h - (arch ? w / 2 : 0)); if (arch) g.arc(x, h - w / 2, w / 2, Math.PI, 0, true); else g.lineTo(x + w / 2, h); g.lineTo(x + w / 2, -1); g.closePath(); g.fill(); }, col, { rim: 0.8, lip: 0.6, depth: 0.6 });
  P.draw((g) => { g.strokeStyle = rgba(sh(col, -0.5), 0.6); g.lineWidth = w * 0.06; for (const f of [-0.22, 0.22]) { g.beginPath(); g.moveTo(x + f * w, 0); g.lineTo(x + f * w, h * 0.78); g.stroke(); } g.fillStyle = C.gold; g.beginPath(); g.arc(x + w * 0.28, h * 0.42, w * 0.07, 0, 7); g.fill(); });
}
// 墙：材料 + 窗 + 门
function wall(mat, col, { win = null, doorAt = null, doorCol = '#6a4a30', frame = null, lit = 0.8, arch = false, band = true, cross = true, pane = C.window } = {}) {
  return (P) => {
    const { box, r } = P;
    tone(P, col, 0.5, 0.75);
    if (mat === 'mud') { P.marks('dab', { color: sh(col, -0.22), alpha: 0.22, size: 0.42, units: true }); P.marks('dab', { color: sh(col, 0.2), alpha: 0.25, size: 0.3, units: true, density: 0.5 }); }
    if (mat === 'stone') {
      P.marks('brick', { color: sh(col, -0.42), alpha: 0.42, size: 0.34, units: true });
      P.layer((g) => { for (const sx of [box.x0, box.x1 - 0.42]) for (let y = 0; y < box.h; y += 0.5) g.fillRect(sx + ((y / 0.5) % 2 ? 0.08 : 0), y, 0.34, 0.42); }, sh(col, 0.1), { lip: 0.7, depth: 0.35 });
    }
    if (mat === 'brick') { P.marks('brick', { color: '#efd7b8', alpha: 0.32, size: 0.22, units: true }); P.marks('dot', { color: sh(col, -0.35), alpha: 0.5, size: 0.4, units: true, density: 0.5 }); }
    if (mat === 'plaster') P.marks('dab', { color: sh(col, -0.12), alpha: 0.2, size: 0.5, units: true, density: 0.5 });
    if (mat === 'timber') {
      P.layer((g) => { g.fillRect(box.x0, 0, box.w, box.h * 0.36); }, mx(C.stone, col, 0.3), { lip: 0.7, depth: 0.5 });
      P.marks('brick', { color: sh(C.stone, -0.45), alpha: 0.35, size: 0.3, units: true, region: { x0: box.x0, x1: box.x1, y0: 0, y1: box.h * 0.36 } });
      P.layer((g) => {
        const y0 = box.h * 0.36, n = Math.max(2, Math.round(box.w / 1.1)), bw = 0.16;
        g.fillRect(box.x0, y0, box.w, bw); g.fillRect(box.x0, box.h * 0.66, box.w, bw); g.fillRect(box.x0, box.h - bw * 1.2, box.w, bw);
        for (let i = 0; i <= n; i++) g.fillRect(box.x0 + (box.w - bw) * i / n, y0, bw, box.h - y0);
        g.lineWidth = bw; g.strokeStyle = C.timber;
        for (let i = 0; i < n; i += 2) { const xa = box.x0 + (box.w - bw) * i / n, xb = box.x0 + (box.w - bw) * (i + 1) / n; g.beginPath(); g.moveTo(xa, y0); g.lineTo(xb + bw, box.h * 0.66); g.stroke(); }
      }, C.timber, { lip: 0.6, depth: 0.45 });
    }
    if (mat === 'concrete') P.marks('panel', { color: sh(col, -0.3), alpha: 0.28, size: 0.9, units: true, width: 1 });
    if (mat === 'glass') {
      P.gradient(sh(col, 0.18), sh(col, -0.2), 0.9);
      P.draw((g) => { g.fillStyle = rgba('#f4fbff', 0.16); for (let k = -2; k < 6; k++) { g.beginPath(); const x = box.x0 + k * box.w * 0.3; g.moveTo(x, 0); g.lineTo(x + box.w * 0.12, 0); g.lineTo(x + box.w * 0.6, box.h); g.lineTo(x + box.w * 0.48, box.h); g.fill(); } });
    }
    if (band && mat !== 'glass') P.layer((g) => g.fillRect(box.x0 - 1, -1, box.w + 2, Math.min(0.45, box.h * 0.12) + 1), sh(col, -0.25), { lip: 0.8, depth: 0.5 });
    if (win) wins(P, typeof win === 'function' ? win(box) : grid(box, win[0], win[1], win[2] || {}), { frame: frame || (mat === 'glass' ? sh(C.glassD, -0.3) : '#5a3a24'), lit, arch, cross, pane, sill: mat !== 'glass' });
    if (doorAt != null) door(P, box.x0 + box.w * doorAt, Math.min(0.9, box.w * 0.22), Math.min(1.5, box.h * 0.5), doorCol, { arch: mat !== 'concrete' && mat !== 'glass' });
    shadeIn(P, col, 0.26);
  };
}
// 屋顶：茅草 / 瓦 / 石板 / 平顶
function roof(mat, col) {
  return (P) => {
    const { box, r } = P;
    tone(P, col, 0, 0.7);
    if (mat === 'tile' || mat === 'slate') P2.scallopTiles(P, box, { color: col, rows: Math.max(4, Math.round(box.h / 0.5)) });
    if (mat === 'thatch') {
      const n = Math.max(3, Math.round(box.h / 0.7));
      for (let k = 0; k < n; k++) {
        const y0 = box.y0 + box.h * k / n;
        P.layer((g) => { g.beginPath(); g.moveTo(box.x0 - 1, box.y1 + 1); g.lineTo(box.x0 - 1, y0); for (let x = box.x0; x <= box.x1 + 0.25; x += 0.25) g.lineTo(x, y0 - r() * 0.2); g.lineTo(box.x1 + 1, box.y1 + 1); g.closePath(); g.fill(); }, sh(col, -0.08 + k * 0.05), { rim: 0.5, depth: 0.5 });
      }
      P.marks('hatch', { color: sh(col, -0.4), alpha: 0.28, size: 0.12, units: true, angle: 1.45 });
    }
    if (mat === 'flat') { P.marks('panel', { color: sh(col, -0.3), alpha: 0.25, size: 1.0, units: true }); P.layer((g) => { g.lineWidth = 0.3; g.strokeRect(box.x0 + 0.15, box.y0 + 0.15, box.w - 0.3, box.h - 0.3); }, sh(col, 0.12), { lip: 0.6, depth: 0.4 }); }
    if (mat === 'green') { P.marks('leaf', { color: C.leafD, alpha: 0.75, size: 0.5, units: true }); P.marks('dot', { color: C.cream, alpha: 0.8, size: 0.9, units: true, density: 0.25 }); }
    if (mat !== 'flat' && mat !== 'green') P.layer((g) => g.fillRect(box.x0 - 1, box.y1 - Math.min(0.28, box.h * 0.1), box.w + 2, 1), sh(col, -0.3), { rim: 0.8 });
    shadeIn(P, col, 0.24);
  };
}

// ---------------------------------------------------------------- 搭建 ----------------------------------------------
const popup = (pts, paint, o = {}) => H.popup(pts, paint, o);
const node = (n, x, z, height, o = {}) => popup(null, null, { node: n, x, z, height, ...o });
const rect = (w, d) => [[-w / 2, 0], [w / 2, 0], [w / 2, -d], [-w / 2, -d]];
const ngon = (n, rx, rz = rx, a0 = 0) => Array.from({ length: n }, (_, k) => { const a = a0 + 2 * Math.PI * k / n; return [rx * Math.cos(a), rz * Math.sin(a)]; });
const SMOKE = [];   // 烟囱口：{ object, offset }
function boxB(x, z, { w, d, wallH, roofH, front, gable, roofP, yaw = 0, chimney = null, glow = true }) {
  const n = boxFold({ paper: H.paper, seed: seed(), w, d, wallH, roofH, overhang: 0.22, paints: { front, gable, roof: roofP }, print: { ...H.cardOpts(x, z), pxPerUnit: 34 } });
  if (chimney) {
    const cw = Math.max(0.42, w * 0.11), chH = roofH * 0.75;
    const ch = makeCard(P2.shape.rect(cw, chH), { paper: H.paper, thickness: 0.08, edgeWidth: 0.06, back: 'kraft', seed: seed(), folds: ['bottom'], pxPerUnit: 40, effects: 1,
      paint: (P) => { tone(P, chimney, 0.5, 0.6); P.marks('brick', { color: '#3a1a10', alpha: 0.45, size: 0.18, units: true }); P.layer((g) => g.fillRect(P.box.x0 - 0.1, P.box.y1 - 0.18, P.box.w + 0.2, 0.3), sh(chimney, -0.35), { rim: 0.6 }); } });
    ch.position.set(w * 0.22, -roofH * 0.15, 0); n.userData.ridge.add(ch);
    SMOKE.push({ object: ch, offset: [0, chH * 1.05, 0] });
  }
  const h = node(n, x, z, wallH + roofH, { yaw, solid: Math.max(w, d) * 0.45 });
  if (glow) H.glowing(n);
  return h;
}
function prismB(x, z, { fp, h, roof: rf = 'flat', roofH = 2, wallP, roofP, yaw = 0, glow = true, center = true }) {
  const n = prismFold(fp, { paper: H.paper, seed: seed(), h, roof: rf, roofH, center, paints: { wall: wallP, roof: roofP }, print: { ...H.cardOpts(x, z), pxPerUnit: 30 } });
  const hd = node(n, x, z, h + (rf === 'pyramid' ? roofH : 0), { yaw, solid: 1.5 });
  if (glow) H.glowing(n);
  hd.node = n;
  return hd;
}

// ---- 自然：树、松、棕榈、柏树、灌木、石头、草丛（每种 4-6 个印版，盖章复用）
const lobes = (g, cx, cy, rx, ry, n, r) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + r() * 0.4; D.ell(g, cx + Math.cos(a) * rx * 0.55, cy + Math.sin(a) * ry * 0.5, rx * (0.5 + r() * 0.12), ry * (0.5 + r() * 0.12)); } D.ell(g, cx, cy, rx * 0.7, ry * 0.72); };
function treeKind(leaf, accents, { h = 6.2, fruit = null } = {}) {
  const s = seed(), w = h * 0.8;
  const pts = cut(w * 1.2, h * 1.06, (g) => { const r = P2.rng(s); D.rect(g, -h * 0.06, 0, h * 0.12, h * 0.45); lobes(g, 0, h * 0.62, w * 0.46, h * 0.34, 7, r); }, 'tree');
  const paint = (P) => {
    const { box, g } = P, r = P2.rng(s + 1), cy = h * 0.62;
    tone(P, leaf, 0.6, 0.8);
    P.layer((gg) => { P2.fillLimb(gg, 0, -0.1, 0, h * 0.3, 0, h * 0.5, h * 0.075, h * 0.05); for (let k = 0; k < 5; k++) { const a = -0.9 + k * 0.45, L = h * (0.2 + r() * 0.08); P2.fillLimb(gg, 0, h * 0.42, Math.sin(a) * L * 0.5, h * 0.5 + Math.cos(a) * L * 0.4, Math.sin(a) * L, h * 0.5 + Math.cos(a) * L * 0.9, h * 0.035, h * 0.012); } }, C.trunk, { lip: 0.7 });
    P.layer((gg) => { for (let k = 0; k < 20; k++) { const a = r() * 6.28, d = Math.sqrt(r()); gg.fillStyle = k % 3 === 2 ? sh(leaf, -0.25) : accents[k % 2]; P2.fillLeaf(gg, Math.cos(a) * w * 0.4 * d, cy + Math.sin(a) * h * 0.3 * d, w * 0.15, a + r(), 0.34); } }, accents[0], { lip: 0.8, depth: 0.6 });
    if (fruit) P.layer((gg) => { for (let k = 0; k < 9; k++) { const a = r() * 6.28, d = 0.3 + 0.6 * r(); gg.beginPath(); gg.arc(Math.cos(a) * w * 0.38 * d, cy + Math.sin(a) * h * 0.28 * d, w * 0.035, 0, 7); gg.fill(); } }, fruit, { lip: 1, depth: 0.4 });
    shadeIn(P, leaf, 0.3);
  };
  return { pts, mat: H.printed(pts, paint, { cross: true }), h };
}
function pineKind(col, { h = 7.2 } = {}) {
  const s = seed(), w = h * 0.52, tiers = 4;
  const tier = (k) => { const y0 = h * (0.14 + k * 0.19), y1 = y0 + h * (0.42 - k * 0.04), ww = w * (1 - k * 0.2) / 2; return [[-ww, y0], [ww, y0], [0, y1]]; };
  const pts = cut(w, h, (g) => { D.rect(g, -h * 0.045, 0, h * 0.09, h * 0.3); for (let k = 0; k < tiers; k++) D.poly(g, tier(k)); }, 'pine');
  const paint = (P) => {
    tone(P, col, 0.5, 0.7);
    P.layer((g) => g.fillRect(-h * 0.045, -0.1, h * 0.09, h * 0.3), C.trunk, { lip: 0.6 });
    for (let k = 0; k < tiers; k++) P.layer((g) => { const t = tier(k); g.beginPath(); g.moveTo(...t[2]); g.lineTo(t[1][0], t[1][1]); for (let i = 6; i >= 0; i--) { const x = t[0][0] + (t[1][0] - t[0][0]) * i / 6; g.lineTo(x, t[0][1] - (i % 2 ? 0.12 : 0)); } g.closePath(); g.fill(); }, sh(col, -0.06 + k * 0.06), { rim: 0.6, depth: 0.6 });
    P.marks('tick', { color: sh(col, 0.3), alpha: 0.4, size: 0.18, units: true, density: 0.6 });
    shadeIn(P, col, 0.3);
  };
  return { pts, mat: H.printed(pts, paint, { cross: true }), h };
}
function palmKind({ h = 6.8 } = {}) {
  const lean = R(-0.4, 0.4), yT = h * 0.72, L = h * 0.36;
  const fronds = (g) => { for (let k = 0; k < 7; k++) { const a = Math.PI * (-0.1 + k * 0.2); P2.fillLeaf(g, lean, yT, L * (k === 3 ? 0.8 : 1), a, 0.24); } };
  const pts = cut(h * 1.0, h * 1.12, (g) => { P2.fillLimb(g, 0, 0, lean * 0.3, yT * 0.55, lean, yT, h * 0.07, h * 0.05); fronds(g); D.ell(g, lean, yT, h * 0.06, h * 0.06); }, 'palm');
  const paint = (P) => {
    tone(P, '#7c8a4a', 0.5, 0.6);
    P.layer((g) => P2.fillLimb(g, 0, -0.1, lean * 0.3, yT * 0.55, lean, yT, h * 0.07, h * 0.05), '#9a7048', { lip: 0.7 });
    P.marks('hatch', { color: '#5a3a22', alpha: 0.4, size: 0.22, units: true, region: { x0: -1.5, x1: 1.5, y0: 0, y1: yT * 0.95 } });
    P.layer((g) => fronds(g), '#6f8a42', { lip: 0.8, depth: 0.6 });
    P.draw((g) => { g.strokeStyle = 'rgba(240,230,190,0.55)'; g.lineWidth = 0.06; for (let k = 0; k < 7; k++) { const a = Math.PI * (-0.1 + k * 0.2); g.beginPath(); g.moveTo(lean, yT); g.lineTo(lean + Math.cos(a) * L * 0.85, yT + Math.sin(a) * L * 0.85); g.stroke(); } });
    P.layer((g) => { for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(lean + (k - 1) * 0.22, yT - 0.12, 0.17, 0, 7); g.fill(); } }, C.umber, { lip: 0.8 });
    shadeIn(P, '#6f8a42', 0.3);
  };
  return { pts, mat: H.printed(pts, paint, { cross: true }), h };
}
function cypressKind({ h = 7.5 } = {}) {
  const w = h * 0.3;
  const pts = cut(w, h, (g) => { D.rect(g, -0.12, 0, 0.24, h * 0.2); D.ell(g, 0, h * 0.55, w / 2, h * 0.45); }, 'cypress');
  const paint = (P) => { tone(P, '#4f6844', 0.5, 0.7); P.layer((g) => { for (let k = 0; k < 6; k++) D.ell(g, (k % 2 ? 0.15 : -0.15) * w, h * (0.25 + k * 0.11), w * 0.32, h * 0.06); }, '#62804f', { lip: 0.8, depth: 0.5 }); P.marks('leaf', { color: '#8fa06a', alpha: 0.6, size: 0.22, units: true, density: 0.5 }); shadeIn(P, '#4f6844', 0.3); };
  return { pts, mat: H.printed(pts, paint, { cross: true }), h };
}
function bushKind(col, flower) {
  const w = R(3.4, 4.6), s = seed();
  const a = P2.roughen(P2.shape.mound(P2.rng(s), { w, h: w * 0.5, lobes: 6, depth: 0.2 }), P2.rng(s + 1)), b = P2.roughen(P2.shape.mound(P2.rng(s + 2), { w: w * 0.72, h: w * 0.34, lobes: 5, depth: 0.15 }), P2.rng(s + 3));
  const pa = (P) => { tone(P, sh(col, -0.12), 0.5, 0.7); P.marks('leaf', { color: sh(col, -0.32), alpha: 0.5, size: 0.4, units: true }); shadeIn(P, col, 0.3); };
  const pb = (P) => { tone(P, sh(col, 0.08), 0.5, 0.6); P.layer((g) => { const r = P2.rng(s + 4); for (let k = 0; k < 11; k++) { g.fillStyle = k % 3 ? sh(col, 0.22) : sh(col, -0.2); P2.fillLeaf(g, (r() - 0.5) * w * 0.6, 0.3 + r() * w * 0.24, w * 0.12, 1.2 + r(), 0.35); } }, sh(col, 0.2), { lip: 0.7, depth: 0.5 });
    if (flower) P.layer((g) => { const r = P2.rng(s + 5); for (let k = 0; k < 7; k++) { const x = (r() - 0.5) * w * 0.6, y = 0.4 + r() * w * 0.22; for (let q = 0; q < 5; q++) { const t = q / 5 * 6.28; g.beginPath(); g.arc(x + Math.cos(t) * 0.1, y + Math.sin(t) * 0.1, 0.08, 0, 7); g.fill(); } } }, flower, { lip: 1, depth: 0.35 }); shadeIn(P, col, 0.25); };
  return { a, b, pa, pb, w };
}
function rockKind() {
  const w = R(2.4, 3.6), pts = P2.roughen(P2.shape.mound(rnd, { w, h: w * 0.55, lobes: 4, depth: 0.12 }), rnd);
  const paint = (P) => { tone(P, C.stone, 0.7, 0.8); P.layer((g) => { g.beginPath(); g.moveTo(w * 0.05, 0); g.lineTo(w * 0.2, w * 0.5); g.lineTo(w * 0.6, w * 0.3); g.lineTo(w * 0.6, 0); g.fill(); }, sh(C.stone, -0.18), { lip: 0.5 }); P.layer((g) => { g.beginPath(); g.moveTo(-w * 0.4, w * 0.1); g.lineTo(-w * 0.15, w * 0.48); g.lineTo(w * 0.1, w * 0.4); g.lineTo(-w * 0.1, w * 0.15); g.fill(); }, sh(C.stone, 0.15), { lip: 0.8 }); P.marks('dot', { color: sh(C.stone, -0.4), alpha: 0.5, size: 0.3, units: true }); P.layer((g) => D.ell(g, -w * 0.1, w * 0.52, w * 0.3, w * 0.08), '#8a9a58', { lip: 0.8 }); shadeIn(P, C.stone, 0.3); };
  return { pts, mat: H.printed(pts, paint), h: w * 0.55 };
}
function tuftKind(col, flower) {
  const w = R(1.8, 2.6), pts = P2.shape.mound(rnd, { w, h: w * 0.62, lobes: 9, depth: 0.42 });
  const paint = (P) => { tone(P, col, 0.4, 0.5); P.layer((g) => { for (let k = 0; k < 7; k++) P2.fillLeaf(g, (k - 3) * w * 0.12, 0, w * 0.46, Math.PI / 2 + (k - 3) * 0.2, 0.2); }, sh(col, 0.18), { lip: 0.7, depth: 0.4 }); if (flower) P.layer((g) => { for (let k = 0; k < 4; k++) { g.beginPath(); g.arc((k - 1.5) * w * 0.2, w * 0.45 + (k % 2) * 0.15, 0.13, 0, 7); g.fill(); } }, flower, { lip: 1, depth: 0.3 }); shadeIn(P, col, 0.25); };
  return { pts, mat: H.printed(pts, paint), h: w * 0.6 };
}
const KINDS = {};
function kinds() {
  const g1 = [C.olive, '#a3a05a'], g2 = ['#c9a33f', '#4f6a3c'];
  KINDS.tree = [treeKind(C.leaf, g2), treeKind(C.leafB, ['#5f7a3e', '#b9a24a'], { fruit: C.red }), treeKind('#7a9050', ['#c9a33f', '#566e3c'], { h: 5.6 }), treeKind(C.leafD, ['#8aa05a', '#c9b06a'], { h: 6.8, fruit: C.cream }), treeKind('#82904e', ['#5f7a3e', '#d0b060'], { h: 5.2 })];
  KINDS.olive = [treeKind('#8a9468', ['#b7b888', '#5c6a44'], { h: 4.6 }), treeKind('#7d8a60', ['#c2c08c', '#4f5e3c'], { h: 5 })];
  KINDS.pine = [pineKind(C.pine), pineKind('#4c6648', { h: 8.2 }), pineKind('#5f7650', { h: 6.4 })];
  KINDS.palm = [palmKind(), palmKind({ h: 7.6 }), palmKind({ h: 5.8 })];
  KINDS.cypress = [cypressKind(), cypressKind({ h: 8.6 })];
  KINDS.bush = [bushKind('#6f8a4c', C.cream), bushKind('#5f7f5a', '#d06a4a'), bushKind('#8a9a58', null), bushKind('#6a8452', '#e3b04b')];
  KINDS.dry = [bushKind('#9a9a5a', null), bushKind('#8a8a50', '#d39a3c')];
  KINDS.rock = [rockKind(), rockKind(), rockKind(), rockKind()];
  KINDS.tuft = [tuftKind('#8a9a5a'), tuftKind('#7f8f50', C.cream), tuftKind('#9aa060', '#c8452d'), tuftKind('#a6a066', '#e3b04b')];
}
function plant(kind, x, z, o = {}) {
  const K = pick(KINDS[kind]), cross = ['tree', 'olive', 'pine', 'palm', 'cypress'].includes(kind);
  if (kind === 'bush' || kind === 'dry') {
    K.ma ??= H.printed(K.a, K.pa); K.mb ??= H.printed(K.b, K.pb);
    const sc = R(0.85, 1.15) * (o.scale || 1), yaw = Math.atan2(H.camera.position.x - x, H.camera.position.z - z) + R(-0.2, 0.2);
    const back = popup(K.a, null, { materials: K.ma, x, z, yaw, scale: sc, sway: 0.3 });
    const front = popup(K.b, null, { materials: K.mb, x: x + Math.sin(yaw) * 0.45, z: z + Math.cos(yaw) * 0.45, yaw, scale: sc, sway: 0.3 });
    return [back, front];
  }
  return popup(K.pts, null, { materials: K.mat, cross, x, z, scale: R(0.85, 1.15) * (o.scale || 1), sway: cross ? 0.35 : 0.2 });
}

// ---- 人与动物（正对镜头的单卡）
const PEOPLE = [
  [C.hide, '#7a5434', '#4a3020'], ['#c9a86a', '#8a6a3a', '#5a3a22'], ['#f0e2c2', '#c0643c', '#3a2a1a'], ['#9a6a44', '#6f7a5a', '#3a2a1a'],
  ['#efe6d2', '#a8432e', '#3a2a1a'], ['#4f6a8a', '#a8432e', '#3a2a1a'], ['#3f5f7a', '#f0e2c2', '#2a1a10'], ['#5a4a3a', '#2f2f36', '#2a1a10'],
  ['#2f4a6a', '#e3b04b', '#2a2a2a'], ['#c0643c', '#4f9a94', '#2a2a2a'], ['#f0ede4', '#4f9a94', '#2a2a2a'],
];
function personKind(e, k) {
  const [body, accent, hair] = PEOPLE[e], hgt = 1.7, s = seed(), r0 = P2.rng(s), wide = r0() < 0.5;
  const draw = (g, ink) => {
    g.fillStyle = ink('#3a2a1e'); D.rect(g, -0.17, 0, 0.14, 0.62); D.rect(g, 0.03, 0, 0.14, 0.62);
    g.fillStyle = ink(body); D.poly(g, [[-0.3, 0.5], [0.3, 0.5], [0.22, 1.2], [-0.22, 1.2]]);
    g.fillStyle = ink(accent); D.rect(g, -0.26, 0.64, 0.52, 0.12);
    g.fillStyle = ink(C.skin); D.ell(g, 0, 1.38, 0.2, 0.22);
    g.fillStyle = ink(hair); D.ell(g, 0, 1.5, 0.21, 0.12);
    if (e === 0) { g.fillStyle = ink(C.umber); D.rect(g, 0.32, 0.2, 0.08, 1.4); }
    if (e === 1 || e === 3) { g.fillStyle = ink(C.thatch); D.rect(g, 0.28, 0.6, 0.36, 0.28, 0.06); }
    if (e >= 9 && wide) { g.fillStyle = ink('#2a2a2a'); D.rect(g, 0.2, 0.9, 0.12, 0.2, 0.03); }
    g.fillStyle = ink('#2a1a10', 'print'); D.ell(g, -0.07, 1.4, 0.03, 0.035); D.ell(g, 0.07, 1.4, 0.03, 0.035);
  };
  const pts = cut(1.4, hgt + 0.1, draw, 'person');
  const paint = (P) => { P.fill(body); P.parts(draw, { depth: 0.4 }); };
  return { pts, mat: H.printed(pts, paint), h: hgt };
}
const PERSON = [];
function person(e, x, z) { const K = PERSON[e][Math.floor(rnd() * PERSON[e].length)]; return popup(K.pts, null, { materials: K.mat, x, z, scale: R(0.9, 1.1) }); }
// 动物：画出来的剪影 + 同一幅图分层印
function animal(name, w, h, draw, x, z, o = {}) { const d = (g, ink) => draw(g, ink); const pts = cut(w * 1.4, h * 1.2, d, name); return popup(pts, (P) => { P.fill('#888'); P.parts(d, { depth: 0.5 }); }, { x, z, ...o }); }
const MAMMOTH = (g, ink) => {
  g.fillStyle = ink('#6a4a32'); D.rect(g, -1.1, 0, 0.34, 1.0, 0.1); D.rect(g, -0.5, 0, 0.34, 1.0, 0.1); D.rect(g, 0.3, 0, 0.34, 1.0, 0.1); D.rect(g, 0.8, 0, 0.34, 1.0, 0.1);
  g.fillStyle = ink('#7a5638'); D.ell(g, 0, 1.25, 1.35, 0.78); D.ell(g, 1.25, 1.45, 0.55, 0.55); D.ell(g, -0.2, 1.85, 0.6, 0.3);
  g.fillStyle = ink('#7a5638'); P2.fillLimb(g, 1.6, 1.3, 1.95, 0.9, 1.75, 0.25, 0.22, 0.12);
  g.fillStyle = ink('#9a7450'); D.ell(g, 1.05, 1.5, 0.28, 0.34);
  g.fillStyle = ink(C.cream); P2.fillLimb(g, 1.45, 1.05, 2.05, 0.75, 2.2, 1.15, 0.09, 0.04);
  g.fillStyle = ink('#2a1a10', 'print'); D.ell(g, 1.4, 1.62, 0.06, 0.06);
  g.fillStyle = ink('#5a3a26', 'print'); for (let k = 0; k < 8; k++) D.rect(g, -1.1 + k * 0.28, 0.55, 0.05, 0.3);
};
const SHEEP = (g, ink) => { g.fillStyle = ink('#3a2a1e'); for (const x of [-0.5, -0.2, 0.25, 0.5]) D.rect(g, x, 0, 0.1, 0.4); g.fillStyle = ink('#f1e6cf'); for (let k = 0; k < 6; k++) D.ell(g, -0.55 + k * 0.2, 0.62 + (k % 2) * 0.12, 0.26, 0.24); g.fillStyle = ink('#3a2a1e'); D.ell(g, 0.78, 0.72, 0.2, 0.16); g.fillStyle = ink(C.cream, 'print'); D.ell(g, 0.84, 0.76, 0.04, 0.04); };
const CAMEL = (g, ink) => { g.fillStyle = ink('#b08350'); for (const x of [-0.7, -0.45, 0.4, 0.65]) D.rect(g, x, 0, 0.13, 1.0); D.ell(g, 0, 1.2, 0.95, 0.38); D.ell(g, -0.2, 1.55, 0.35, 0.3); P2.fillLimb(g, 0.8, 1.2, 1.1, 1.6, 1.25, 1.85, 0.16, 0.1); D.ell(g, 1.38, 1.9, 0.24, 0.14); g.fillStyle = ink(C.red); D.rect(g, -0.45, 1.1, 0.7, 0.3); g.fillStyle = ink(C.cream, 'print'); D.rect(g, -0.45, 1.18, 0.7, 0.05); };
const HORSE = (g, ink) => { g.fillStyle = ink('#7a4a2c'); for (const x of [-0.7, -0.45, 0.4, 0.65]) D.rect(g, x, 0, 0.12, 0.9); D.ell(g, 0, 1.08, 0.9, 0.34); P2.fillLimb(g, 0.7, 1.1, 0.95, 1.5, 1.05, 1.62, 0.2, 0.14); D.ell(g, 1.18, 1.55, 0.3, 0.15, -0.5); g.fillStyle = ink('#3a2418'); D.rect(g, -1.05, 0.6, 0.18, 0.5); g.fillStyle = ink(C.red); D.rect(g, -0.3, 1.1, 0.6, 0.32); };
const DEER = (g, ink) => { g.fillStyle = ink('#a8703e'); for (const x of [-0.5, -0.32, 0.3, 0.48]) D.rect(g, x, 0, 0.09, 0.75); D.ell(g, 0, 0.92, 0.65, 0.26); P2.fillLimb(g, 0.5, 0.95, 0.68, 1.25, 0.74, 1.4, 0.14, 0.1); D.ell(g, 0.84, 1.42, 0.2, 0.11, -0.3); g.fillStyle = ink('#5a3a22'); g.lineWidth = 0.08; P2.fillLimb(g, 0.72, 1.5, 0.6, 1.8, 0.5, 2.0, 0.06, 0.04); P2.fillLimb(g, 0.78, 1.5, 0.95, 1.8, 1.0, 2.0, 0.06, 0.04); g.fillStyle = ink(C.cream, 'print'); for (let k = 0; k < 5; k++) D.ell(g, -0.35 + k * 0.15, 1.0, 0.04, 0.04); };

// ---------------------------------------------------------------- 地面 ----------------------------------------------
const SEA = { x0: EX(6) - 17, x1: EX(6) + 19 };
const seaShore = (x) => -10.5 + 2.2 * Math.sin(x * 0.21) + 1.4 * Math.sin(x * 0.47 + 1);
const inSea = (x, z) => x > SEA.x0 + 2 * Math.sin(z * 0.2) && x < SEA.x1 + 2 * Math.sin(z * 0.17 + 1) && z < seaShore(x);
const PONDS = [{ x: EX(1) - 5, z: -19, rx: 4.6, rz: 2.6 }, { x: EX(2) - 10, z: 14, rx: 3.6, rz: 2.2 }];
const inPond = (x, z, k = 1.25) => PONDS.some((p) => ((x - p.x) / (p.rx * k)) ** 2 + ((z - p.z) / (p.rz * k)) ** 2 < 1);
const FIELDS = [];
H.printGround(({ g, ppu, X, Z, rnd: gr, washes, torn, bandOf, line, drifts, water }) => {
  const B = H.bounds;
  // 每个时代一块纸，相邻两块的接缝是撕开的毛边，不是直线
  for (let e = 0; e < NE; e++) {
    const xa = e === 0 ? B.x0 - 2 : EX(e) - 15, xb = e === NE - 1 ? B.x1 + 2 : EX(e) + 15, L = [], Rr = [];
    for (let z = B.z0 - 2; z <= B.z1 + 2; z += 1.5) { L.push([xa + (e ? 1.6 * Math.sin(z * 0.23 + e) + 1.1 * Math.sin(z * 0.61 + e * 2) : 0), z]); Rr.push([xb + (e < NE - 1 ? 1.6 * Math.sin(z * 0.23 + e + 1) + 1.1 * Math.sin(z * 0.61 + e * 2 + 2) : 0), z]); }
    torn([...L, ...Rr.reverse()], ZONE[e], 'rgba(255,248,230,0.55)');
  }
  washes(ZONE.map((c) => sh(c, -0.04)), { scales: [[80, 120, 360, 0.16], [260, 40, 120, 0.12], [900, 8, 26, 0.08]] });
  // 农业时代以后的田：撕纸色块 + 垄沟
  const field = (fx, fz, fw, fd, fa, col) => {
    FIELDS.push([fx, fz, fw, fd]);
    const ca = Math.cos(fa), sa = Math.sin(fa), cr = ([u, v]) => [fx + u * ca - v * sa, fz + u * sa + v * ca];
    torn([[-fw / 2, -fd / 2], [fw / 2, -fd / 2], [fw / 2, fd / 2], [-fw / 2, fd / 2]].map(cr), rgba(col, 0.85));
    g.save(); g.translate(X(fx), Z(fz)); g.rotate(fa); g.strokeStyle = rgba(sh(col, -0.32), 0.5); g.lineWidth = 0.2 * ppu;
    for (let k = -fd / 2 + 0.6; k < fd / 2 - 0.3; k += 0.8) { g.beginPath(); g.moveTo((-fw / 2 + 0.5) * ppu, k * ppu); g.lineTo((fw / 2 - 0.5) * ppu, (k + 0.15) * ppu); g.stroke(); }
    g.restore();
  };
  field(EX(1) + 7, -18, 9, 6, 0.15, '#d8b560'); field(EX(1) - 8, 17, 8, 5, -0.2, '#a9ae6a'); field(EX(1) + 9, 18, 7, 6, 0.1, '#d8b560');
  field(EX(1) + 15, -6, 4, 9, 0.05, '#bfa65a'); field(EX(3) + 9, 18, 8, 5, -0.15, '#d1b062'); field(EX(3) - 10, -21, 8, 5, 0.1, '#a9ae6a');
  field(EX(5) - 9, 18, 9, 5, 0.12, '#b9b46a'); field(EX(5) + 10, 17, 7, 6, -0.1, '#d8b560'); field(EX(4) - 11, 18, 6, 5, 0.2, '#c8b06a');
  // 水：农庄的池塘与小溪、沙漠绿洲、港口的海
  for (const p of PONDS) water(Array.from({ length: 36 }, (_, i) => { const a = i / 36 * 6.283, w = 1 + 0.08 * Math.sin(a * 3 + p.x); return [p.x + Math.cos(a) * p.rx * w, p.z + Math.sin(a) * p.rz * w]; }), { colors: [C.water, C.waterD], rim: '#efe4c8' });
  const stream = Array.from({ length: 30 }, (_, i) => [PONDS[0].x - 3 + Math.sin(i * 0.5) * 1.2 - i * 0.2, PONDS[0].z - 2 - i * 1.5]);
  water(bandOf(stream, 0.9), { colors: [C.water, C.waterD], rimPts: bandOf(stream, 1.25), deepPts: bandOf(stream, 0.35), flow: -1.4 });
  const seaPts = [];
  for (let x = SEA.x0 - 4; x <= SEA.x1 + 4; x += 1) seaPts.push([x, Math.min(seaShore(x), -10.5 + 7 * Math.max(0, Math.abs(x - (SEA.x0 + SEA.x1) / 2) / ((SEA.x1 - SEA.x0) / 2) - 0.75) * -4)]);
  seaPts.push([SEA.x1 + 4, B.z0 - 2], [SEA.x0 - 4, B.z0 - 2]);
  water(seaPts, { colors: ['#6a9ea4', '#447f88'], rim: '#efe2c0', foam: 'rgba(250,244,228,0.75)', inset: 0.7 });
  // 码头：印在纸上的木栈道
  g.fillStyle = '#9a6a44';
  for (const [px, pl] of [[EX(6) - 6, 7], [EX(6) + 3, 9]]) { const z0 = seaShore(px); g.fillRect(X(px - 0.9), Z(z0 - pl), 1.8 * ppu, (pl + 0.6) * ppu); g.strokeStyle = 'rgba(58,32,18,0.5)'; g.lineWidth = 0.06 * ppu; for (let z = z0 - pl; z < z0; z += 0.5) { g.beginPath(); g.moveTo(X(px - 0.9), Z(z)); g.lineTo(X(px + 0.9), Z(z)); g.stroke(); } }
  // 古城广场、城市街区、智能城的草坪和太阳能板
  const plaza = (x, z, w, d, col, gridCol, step) => { torn([[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]], col); g.strokeStyle = gridCol; g.lineWidth = 0.05 * ppu; for (let u = x - w / 2 + step; u < x + w / 2; u += step) { g.beginPath(); g.moveTo(X(u), Z(z - d / 2)); g.lineTo(X(u), Z(z + d / 2)); g.stroke(); } for (let v = z - d / 2 + step; v < z + d / 2; v += step) { g.beginPath(); g.moveTo(X(x - w / 2), Z(v)); g.lineTo(X(x + w / 2), Z(v)); g.stroke(); } };
  plaza(EX(4) - 1, -9, 22, 16, '#e6dcc4', 'rgba(120,96,70,0.25)', 1.4);
  plaza(EX(8), -10, 26, 20, '#c9c3b6', 'rgba(70,64,58,0.22)', 2.2);
  plaza(EX(9), -10, 26, 22, '#d2d1ca', 'rgba(70,70,70,0.2)', 3);
  plaza(EX(10) - 6, -9, 16, 18, '#b4c6a0', 'rgba(70,96,60,0.25)', 4);
  for (let k = 0; k < 8; k++) { const sx = EX(10) + 8 + (k % 4) * 2.6, sz = 14 + Math.floor(k / 4) * 3; g.fillStyle = '#3d5878'; g.fillRect(X(sx), Z(sz), 2.2 * ppu, 1.6 * ppu); g.strokeStyle = 'rgba(200,226,240,0.6)'; g.lineWidth = 0.04 * ppu; for (let u = 0.55; u < 2.2; u += 0.55) { g.beginPath(); g.moveTo(X(sx + u), Z(sz)); g.lineTo(X(sx + u), Z(sz + 1.6)); g.stroke(); } }
  // 城堡山：一圈深一点的草
  torn(Array.from({ length: 30 }, (_, i) => { const a = i / 30 * 6.283; return [EX(5) + Math.cos(a) * 11, -14 + Math.sin(a) * 8]; }), '#b4bd8e');
  // 铁轨（工业以后）
  const rail = []; for (let x = RAIL0; x <= B.x1 + 2; x += 0.5) rail.push([x, railZ(x)]);
  torn(bandOf(rail, 1.3), '#bdb29e');
  g.fillStyle = '#6a4a32'; for (let i = 0; i < rail.length; i += 2) { const [x, z] = rail[i]; g.fillRect(X(x - 0.13), Z(z - 0.85), 0.26 * ppu, 1.7 * ppu); }
  for (const o of [-0.55, 0.55]) line(rail.map(([x, z]) => [x, z + o]), 0.12, '#4a4a52');
  // 路：随时代换材质
  const STY = [['#e6d6b0', 1.0, 'grit'], ['#e8d9b2', 1.1, 'grit'], ['#ead9ae', 1.3, 'slab'], ['#e2d3b2', 1.3, 'slab'], ['#ece4cc', 1.6, 'slab'], ['#d9cfb8', 1.5, 'cobble'], ['#dccfb2', 1.5, 'cobble'],
    ['#a8a094', 1.7, 'cobble'], ['#7f7c78', 2.0, 'asphalt'], ['#74737a', 2.2, 'asphalt'], ['#e8ece4', 2.2, 'light']];
  for (let e = 0; e < NE; e++) {
    const xa = e === 0 ? B.x0 - 2 : EX(e) - 15.5, xb = e === NE - 1 ? B.x1 + 2 : EX(e) + 15.5, seg = [];
    for (let x = xa; x <= xb; x += 0.5) seg.push([x, roadZ(x)]);
    const [col, half, kind] = STY[e];
    line(seg.map(([x, z]) => [x, z]), half * 2 + 0.7, rgba(sh(ZONE[e], -0.18), 0.35));
    torn(bandOf(seg, half), col);
    if (kind === 'grit') for (let k = 0; k < seg.length * 4; k++) { const [x, z] = seg[Math.floor(gr() * seg.length)]; g.fillStyle = gr() < 0.6 ? rgba(sh(col, -0.3), 0.5) : rgba('#fff6e2', 0.7); g.beginPath(); g.arc(X(x + (gr() - 0.5)), Z(z + (gr() - 0.5) * half * 1.6), (0.05 + gr() * 0.06) * ppu, 0, 7); g.fill(); }
    if (kind === 'slab') { g.strokeStyle = rgba(sh(col, -0.35), 0.45); g.lineWidth = 0.06 * ppu; for (let i = 0; i < seg.length; i += 2) { const [x, z] = seg[i]; g.beginPath(); g.moveTo(X(x), Z(z - half * 0.9)); g.lineTo(X(x), Z(z + half * 0.9)); g.stroke(); } }
    if (kind === 'cobble') for (let i = 0; i < seg.length; i++) for (let k = -2; k <= 2; k++) { const [x, z] = seg[i]; g.fillStyle = rgba(sh(col, (i + k) % 2 ? -0.18 : 0.06), 0.7); g.beginPath(); g.ellipse(X(x), Z(z + k * half * 0.38), 0.2 * ppu, 0.15 * ppu, 0, 0, 7); g.fill(); }
    if (kind === 'asphalt') { g.setLineDash([0.9 * ppu, 0.7 * ppu]); line(seg, 0.12, rgba('#f3e6c8', 0.8)); g.setLineDash([]); for (const o of [-1, 1]) line(seg.map(([x, z]) => [x, z + o * (half + 0.25)]), 0.45, '#d8d2c4'); }
    if (kind === 'light') { for (const o of [-1, 1]) line(seg.map(([x, z]) => [x, z + o * (half - 0.25)]), 0.14, '#5fb0aa'); }
  }
  // 草和小花：聚成一簇一簇，现代城市少一些
  drifts((x, y) => {
    const wx = x / ppu + B.x0, wz = y / ppu + B.z0, e = eraOfX(wx);
    if (e >= 8 && gr() < 0.7) return; if (inSea(wx, wz)) return;
    if (gr() < 0.78) { g.strokeStyle = rgba(e === 2 ? '#a8945a' : gr() < 0.5 ? '#6c7c4a' : '#8d9a58', 0.7); g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (gr() - 0.5) * 3, y - 5 - gr() * 5); g.stroke(); }
    else { g.fillStyle = gr() < 0.5 ? '#f3e6c8' : e < 5 ? '#c8452d' : '#e3b04b'; for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; g.beginPath(); g.arc(x + Math.cos(t) * 2.2, y + Math.sin(t) * 2.2, 1.6, 0, 7); g.fill(); } }
  }, { n: 26000 });
});

// ---------------------------------------------------------------- 各时代 ----------------------------------------------
kinds();
for (let e = 0; e < NE; e++) PERSON[e] = [personKind(e), personKind(e), personKind(e)];
const DIST = [];      // 每个时代：{ e, x, items: [{h, t}], spots: [] }
const WONDER = { 2: [EX(2) + 2, -17, 11], 4: [EX(4) + 2, -13, 8], 5: [EX(5), -14, 8.5], 6: [EX(6) + 12, -13, 3], 9: [EX(9) + 3, -16, 3.5], 10: [EX(10) + 4, -17, 7] };
const SP = [3.8, 4.2, 4.6, 4.8, 5.4, 4.8, 5.0, 5.8, 6.0, 6.4, 7.2], CNT = [7, 9, 9, 10, 9, 9, 9, 11, 11, 10, 8];
const offRoad = (x, z, m = 3.6) => Math.abs(z - roadZ(x)) > m && !(x > RAIL0 - 2 && Math.abs(z - railZ(x)) < m - 0.8);
const occupied = [];  // [x, z, r]：房子、奇观占的地方，填充的树要避开
const free = (x, z, r) => occupied.every(([ox, oz, or]) => Math.hypot(x - ox, z - oz) > r + or) && offRoad(x, z, r * 0.6 + 2.2) && !inSea(x, z) && !inPond(x, z) && !FIELDS.some(([fx, fz, fw, fd]) => Math.abs(x - fx) < fw / 2 + 0.6 && Math.abs(z - fz) < fd / 2 + 0.6);
for (const [e, [wx, wz, wr]] of Object.entries(WONDER)) occupied.push([wx, wz, wr]);
for (let e = 0; e < NE; e++) {
  const cx = EX(e), d = { e, x: cx, items: [], spots: [] }; DIST.push(d);
  let tries = 0;
  while (d.spots.length < CNT[e] && tries++ < 900) {
    const x = cx + R(-13, 13), z = R(-24, 17), r = SP[e] * 0.5;
    if (inSea(x, z + 2) || !free(x, z, r + 0.4)) continue;
    d.spots.push([x, z]); occupied.push([x, z, r]);
  }
  d.spots.sort((a, b) => Math.hypot(a[0] - cx, a[1] + 4) - Math.hypot(b[0] - cx, b[1] + 4));
}
const facing = (x, z) => Math.max(-0.45, Math.min(0.45, (roadZ(x) > z ? 0 : Math.PI) + R(-0.3, 0.3)));   // 正面大致朝镜头，偏一点
const yawOf = () => R(-0.35, 0.35);
function rise(e, h, f, loud = false) { DIST[e].items.push(h); at(T0(e) + DUR * f, h, 1, loud); return h; }

// ---- 原始：兽皮帐篷、篝火、晾皮架、猛犸
const LAMPS = [[EX(0) + 1, 1.4, -5, 1.6, 16], [EX(6) + 12, 10.2, -13, 2.2, 22], [EX(8) - 12, 3.2, roadZ(EX(8) - 12) - 3.2, 0.9, 10], [EX(8) - 4, 3.2, roadZ(EX(8) - 4) - 3.2, 0.9, 10]];
function tent(x, z) {
  const w = R(3.6, 4.4), h = w * 0.95, s = seed();
  const draw = (g) => { D.poly(g, [[-w / 2, 0], [w / 2, 0], [0.05, h]]); g.lineWidth = 0.13; for (const a of [-0.28, 0.05, 0.3]) { D.rect(g, a * 0.6 - 0.06, h * 0.75, 0.12, h * 0.4); } };
  const pts = cut(w + 0.4, h * 1.18, draw, 'tent');
  return popup(pts, (P) => { const r = P2.rng(s); tone(P, C.hide, 0.5, 0.8); P.layer((g) => { for (let k = 0; k < 5; k++) { const y = r() * h * 0.7, x = (r() - 0.5) * w * 0.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.7, y + 0.2); g.lineTo(x + 0.6, y + 0.8); g.lineTo(x - 0.1, y + 0.6); g.fill(); } }, sh(C.hide, 0.14), { lip: 0.8, depth: 0.5 });
    P.marks('stripe', { color: '#7a4a2a', alpha: 0.3, size: 0.12, units: true, region: { x0: -w, x1: w, y0: h * 0.3, y1: h * 0.4 } });
    P.layer((g) => { for (const a of [-0.28, 0.05, 0.3]) g.fillRect(a * 0.6 - 0.06, h * 0.75, 0.12, h * 0.44); }, '#5a3a22', { lip: 0.6 });
    P.layer((g) => D.poly(g, [[-0.45, 0], [0.45, 0], [0.05, h * 0.42]]), '#4a2e1c', { lip: 0.4 }); P.layer((g) => D.poly(g, [[0.05, 0], [0.6, 0], [0.12, h * 0.4]]), sh(C.hide, -0.12), { lip: 0.8 }); shadeIn(P, C.hide); }, { x, z, cross: 'half' });
}
function campfire(x, z, e) {
  rise(e, popup(cut(2.6, 0.9, (g) => { for (let k = 0; k < 7; k++) D.ell(g, -1 + k * 0.33, 0.3, 0.2, 0.28); D.rect(g, -1.1, 0, 2.2, 0.3); }, 'ring'), (P) => { tone(P, C.stone, 0.5, 0.7); P.marks('dab', { color: sh(C.stone, -0.3), alpha: 0.5, size: 0.25, units: true }); shadeIn(P, C.stone); }, { x, z: z + 0.6 }), 0.05);
  const fl = cut(2.0, 2.2, (g) => { P2.fillLeaf(g, 0, 0, 1.8, Math.PI / 2, 0.42); P2.fillLeaf(g, -0.3, 0, 1.2, Math.PI / 2 + 0.3, 0.4); P2.fillLeaf(g, 0.32, 0, 1.3, Math.PI / 2 - 0.3, 0.4); }, 'flame');
  const fire = popup(fl, (P) => { tone(P, '#e0822c', 0, 0.3); P.layer((g) => { P2.fillLeaf(g, 0, 0, 1.25, Math.PI / 2, 0.4); }, '#f2b540', { lip: 0.6 }); P.layer((g) => P2.fillLeaf(g, 0, 0, 0.7, Math.PI / 2, 0.42), '#fff0b0', { lip: 0 }); P.glow((g) => { g.fillRect(-1, 0, 2, 2); }); }, { x, z, cross: true, sway: 0.6 });
  H.glowing(fire.group); rise(e, fire, 0.08, true);
  for (let k = 0; k < 4; k++) { const a = k * 1.57 + 0.4; rise(e, person(e, x + Math.cos(a) * 2.6, z + Math.sin(a) * 1.8), 0.12 + k * 0.03); }
}
// ---- 农业：圆屋（9 边棱柱 + 茅草锥顶）、谷仓、草垛
function roundHut(x, z) {
  const r = R(1.6, 2.0), h = r * 0.95, n = 7, side = 2 * r * Math.sin(Math.PI / n);
  const walls = [wall('mud', C.mud, { doorAt: 0.5, doorCol: '#5a3a26', band: true }), wall('mud', sh(C.mud, -0.03)), wall('mud', C.mud, { win: [1, 1, { y0: 0.4, y1: 0.85, w: 0.4 }], lit: 0.7 })];
  return prismB(x, z, { fp: ngon(n, r), h, roof: 'pyramid', roofH: r * 1.3, wallP: walls, roofP: roof('thatch', C.thatch), yaw: yawOf() });
}
const HAY = cut(2.6, 1.9, (g) => { D.ell(g, 0, 0.6, 1.25, 1.1); D.rect(g, -1.25, 0, 2.5, 0.6); }, 'hay');
const hayPaint = (P) => { tone(P, C.thatch, 0.4, 0.6); P.marks('hatch', { color: sh(C.thatch, -0.4), alpha: 0.4, size: 0.12, units: true, angle: 0.5 }); P.marks('hatch', { color: sh(C.thatch, 0.35), alpha: 0.35, size: 0.16, units: true, angle: -0.4 }); P.layer((g) => g.fillRect(-1.3, 0.7, 2.6, 0.16), '#8a5a3a', { lip: 0.6 }); shadeIn(P, C.thatch); };
function granary(x, z) {
  const pts = cut(2.6, 3.4, (g) => { for (const a of [-0.8, -0.1, 0.6]) D.rect(g, a, 0, 0.2, 1.0); D.rect(g, -1.0, 0.9, 2.0, 1.3, 0.1); D.poly(g, [[-1.2, 2.1], [1.2, 2.1], [0, 3.2]]); }, 'granary');
  return popup(pts, (P) => { tone(P, C.mud, 0.5, 0.7); P.layer((g) => { for (const a of [-0.8, -0.1, 0.6]) g.fillRect(a, -0.1, 0.2, 1.05); }, C.timber, { lip: 0.6 }); P.layer((g) => D.poly(g, [[-1.2, 2.1], [1.2, 2.1], [0, 3.2]]), C.thatch, { rim: 0.6 }); P.marks('hatch', { color: sh(C.thatch, -0.4), alpha: 0.35, size: 0.12, units: true, angle: 1.4, region: { x0: -1.2, x1: 1.2, y0: 2.1, y1: 3.2 } }); door(P, 0, 0.5, 0.9 + 0.8, '#5a3a26'); shadeIn(P, C.mud); }, { x, z, cross: 'half' });
}
// ---- 青铜：泥砖平顶房、金字塔、狮身人面像、方尖碑
function mudHouse(x, z) {
  const w = R(2.8, 3.8), d = R(2.4, 3.2), h = R(2.0, 3.2), col = pick([C.mud, '#d4ab74', '#c89060']);
  const roofP = (P) => { tone(P, sh(col, 0.08), 0.5, 0.6); P.layer((g) => { g.lineWidth = 0.32; g.strokeRect(P.box.x0 + 0.16, P.box.y0 + 0.16, P.box.w - 0.32, P.box.h - 0.32); }, sh(col, -0.08), { lip: 0.8, depth: 0.5 }); P.layer((g) => D.rect(g, P.box.x0 + 0.5, P.box.y0 + 0.5, 0.8, 0.6), C.red, { lip: 0.6 }); };
  return prismB(x, z, { fp: rect(w, d), h, wallP: [wall('mud', col, { win: [2, 1, { y0: 0.5, w: 0.32, h: 0.5 }], doorAt: 0.3, lit: 0.6, cross: false }), wall('mud', sh(col, -0.04), { win: [1, 1, { y0: 0.5, w: 0.3, h: 0.5 }], cross: false })], roofP, yaw: yawOf() });
}
function pyramid(x, z, s, f) {
  const n = prismFold(rect(s, s), { paper: H.paper, seed: seed(), h: 0.35, roof: 'pyramid', roofH: s * 0.68, center: true, print: H.cardOpts(x, z),
    paints: { wall: wall('stone', C.sand, { band: false }), roof: (P) => { const { box } = P; tone(P, C.sand, 0.6, 0.6); P.marks('brick', { color: sh(C.sand, -0.4), alpha: 0.45, size: s * 0.035, units: true }); P.layer((g) => { g.beginPath(); g.moveTo(box.x0 + box.w * 0.5 - box.w * 0.08, box.y1 - box.h * 0.12); g.lineTo(box.x0 + box.w * 0.5 + box.w * 0.08, box.y1 - box.h * 0.12); g.lineTo(box.x0 + box.w * 0.5, box.y1 + 1); g.fill(); }, C.gold, { lip: 1 }); P.layer((g) => g.fillRect(box.x0 - 1, box.y0 - 1, box.w + 2, box.h * 0.05), sh(C.sand, -0.15), { lip: 0.5 }); shadeIn(P, C.sand, 0.3); } } });
  return rise(2, node(n, x, z, s * 0.7, { yaw: 0.12, solid: s * 0.5 }), f, true);
}
function sphinx(x, z) {
  const draw = (g, ink) => { g.fillStyle = ink(C.sand); D.rect(g, -2.2, 0, 4.4, 0.5); D.ell(g, -0.6, 0.9, 1.7, 0.6); D.rect(g, 0.5, 0, 1.8, 0.45); g.fillStyle = ink('#d8bf86'); D.rect(g, 0.6, 0.5, 0.9, 1.4, 0.15); g.fillStyle = ink('#3d6a8a'); D.poly(g, [[0.45, 1.9], [1.65, 1.9], [1.5, 1.2], [0.6, 1.2]]); g.fillStyle = ink(C.gold); D.rect(g, 0.75, 1.0, 0.6, 0.6, 0.15); g.fillStyle = ink('#3a2614', 'print'); D.ell(g, 0.95, 1.35, 0.05, 0.04); D.ell(g, 1.15, 1.35, 0.05, 0.04); };
  return popup(cut(4.8, 2.0, draw, 'sphinx'), (P) => { P.fill(C.sand); P.parts(draw, { depth: 0.5 }); P.marks('brick', { color: sh(C.sand, -0.4), alpha: 0.3, size: 0.3, units: true }); }, { x, z, cross: 'half', yaw: 0.2 });
}
function obelisk(x, z) { return prismB(x, z, { fp: rect(0.7, 0.7), h: 4.4, roof: 'pyramid', roofH: 0.6, wallP: (P) => { tone(P, '#d9c08a', 0.5, 0.5); P.layer((g) => { for (let k = 0; k < 6; k++) { g.fillRect(-0.12, 0.8 + k * 0.5, 0.24, 0.24); } }, '#a8432e', { lip: 0.6 }); shadeIn(P, '#d9c08a'); }, roofP: (P) => P.fill(C.gold), glow: false }); }
// ---- 铁器：石墙茅顶长屋、铁匠铺、木栅栏、马车
function longhouse(x, z, smithy) {
  const w = R(3.8, 4.8), d = R(2.8, 3.4), wallH = R(1.8, 2.3), roofH = R(1.8, 2.3);
  return boxB(x, z, { w, d, wallH, roofH, front: wall('stone', C.stone, { win: [2, 1, { y0: 0.4, w: 0.36 }], doorAt: 0.5, lit: 0.7 }), gable: wall('stone', sh(C.stone, -0.05), { win: [1, 1, { y0: 0.25, y1: 0.6, w: 0.3 }] }), roofP: roof('thatch', sh(C.thatch, -0.08)), yaw: yawOf(), chimney: smithy ? '#7a6a5a' : null });
}
function palisade(x, z, n = 9) {
  const pts = cut(n * 0.5 + 0.8, 2.5, (g) => { for (let k = 0; k < n; k++) D.poly(g, [[-n * 0.25 + k * 0.5, 0], [-n * 0.25 + k * 0.5 + 0.44, 0], [-n * 0.25 + k * 0.5 + 0.44, 1.7 + (k % 2) * 0.2], [-n * 0.25 + k * 0.5 + 0.22, 2.1 + (k % 2) * 0.2], [-n * 0.25 + k * 0.5, 1.7 + (k % 2) * 0.2]]); D.rect(g, -n * 0.25, 0.9, n * 0.5, 0.2); }, 'palisade');
  return popup(pts, (P) => { tone(P, '#9a6a44', 0.5, 0.6); P.marks('hatch', { color: '#5a3a22', alpha: 0.35, size: 0.12, units: true, angle: 1.5 }); P.layer((g) => g.fillRect(-n * 0.25 - 0.1, 0.85, n * 0.5 + 0.2, 0.3), '#6a4a2c', { lip: 0.6 }); shadeIn(P, '#9a6a44'); }, { x, z, yaw: R(-0.3, 0.3) });
}
// ---- 古典：神庙、别墅、斗兽场
function villa(x, z) {
  const w = R(3.8, 4.6), d = R(3, 3.6), col = pick([C.plaster, '#efd8b4', '#e8cfa8']);
  return boxB(x, z, { w, d, wallH: R(2.4, 2.9), roofH: 1.2, front: wall('plaster', col, { win: [3, 1, { y0: 0.42, w: 0.36, h: 0.48 }], doorAt: 0.5, doorCol: '#7a3a26', lit: 0.7, arch: true, cross: false }), gable: wall('plaster', sh(col, -0.04), { win: [1, 1, { y0: 0.4, w: 0.3 }] }), roofP: roof('tile', C.tile), yaw: yawOf() });
}
function temple(x, z) {
  const w = 7.4, wallH = 3.4, col = '#efe6d2';
  const front = (P) => { const { box } = P; tone(P, sh(col, -0.08), 0.5, 0.5); P.layer((g) => { g.fillRect(box.x0, 0, box.w, 0.28); g.fillRect(box.x0 + 0.2, 0.28, box.w - 0.4, 0.22); }, col, { lip: 0.8, depth: 0.5 }); P.layer((g) => { for (let k = 0; k < 6; k++) g.fillRect(box.x0 + 0.5 + k * (box.w - 1.5) / 5, 0.5, 0.5, wallH - 1.1); }, '#f6efe0', { lip: 1, depth: 0.8 }); P.marks('stripe', { color: sh(col, -0.25), alpha: 0.3, size: 0.12, units: true, region: { x0: box.x0, x1: box.x1, y0: 0.5, y1: wallH - 0.6 } }); P.layer((g) => g.fillRect(box.x0, wallH - 0.6, box.w, 0.6), col, { lip: 0.9 }); P.layer((g) => { for (let k = 0; k < 14; k++) g.fillRect(box.x0 + 0.2 + k * box.w / 14, wallH - 0.45, 0.2, 0.3); }, C.terra, { lip: 0.5 }); shadeIn(P, col, 0.2); };
  const gable = (P) => { tone(P, col, 0.5, 0.5); P.layer((g) => { g.beginPath(); g.moveTo(P.box.x0 + 0.3, wallH + 0.1); g.lineTo(P.box.x1 - 0.3, wallH + 0.1); g.lineTo((P.box.x0 + P.box.x1) / 2, P.box.y1 - 0.25); g.fill(); }, C.terra, { lip: 0.6 }); P.marks('stripe', { color: sh(col, -0.25), alpha: 0.3, size: 0.12, units: true, region: { ...P.box, y1: wallH } }); shadeIn(P, col, 0.2); };
  return rise(4, boxB(x, z, { w, d: 5, wallH, roofH: 1.5, front, gable, roofP: roof('tile', C.tile), yaw: 0.1, glow: false }), 0.3, true);
}
function colosseum(x, z) {
  const rx = 6.4, rz = 4.6, n = 16, h = 5.2;
  const outer = (P) => { const { box } = P; tone(P, '#dcc8a2', 0.5, 0.6); for (let t = 0; t < 3; t++) { const y0 = 0.3 + t * 1.6; P.layer((g) => g.fillRect(box.x0 - 1, y0 + 1.35, box.w + 2, 0.22), '#efe2c6', { lip: 0.8 }); wins(P, [[box.x0 + box.w * 0.22, y0 + 0.2, box.w * 0.56, 1.05]], { frame: '#b89a70', pane: '#4a3424', lit: 0, cross: false, sill: false, arch: true }); } P.marks('brick', { color: '#8a7050', alpha: 0.25, size: 0.35, units: true }); shadeIn(P, '#dcc8a2', 0.25); };
  const n1 = prismFold(ngon(n, rx, rz), { paper: H.paper, seed: seed(), h, roof: 'none', center: true, paints: { wall: outer }, print: H.cardOpts(x, z) });
  const seats = (P) => { tone(P, '#c9b08a', 0.5, 0.5); P.marks('stripe', { color: '#8a7050', alpha: 0.45, size: 0.22, units: true }); };
  const n2 = prismFold(ngon(n, rx * 0.66, rz * 0.62), { paper: H.paper, seed: seed(), h: 3.0, roof: 'none', center: true, paints: { wall: seats }, print: H.cardOpts(x, z) });
  rise(4, node(n2, x, z, 3, { solid: 3 }), 0.5);
  return rise(4, node(n1, x, z, h, { solid: 5 }), 0.55, true);
}
// ---- 中世纪：木筋房、城堡、风车
function halfTimber(x, z) {
  const w = R(3.0, 3.8), col = pick([C.plaster, '#efdcb6', '#e8d4b0']), rc = pick(['#8a4a32', '#6a5a58', C.tile]);
  return boxB(x, z, { w, d: R(2.8, 3.2), wallH: R(3.0, 3.6), roofH: R(2.4, 3.0), front: wall('timber', col, { win: [2, 2, { y0: 0.38, w: 0.34, h: 0.48 }], doorAt: 0.5, doorCol: '#5a3a26', lit: 0.75, band: false }), gable: wall('timber', sh(col, -0.04), { win: [1, 1, { y0: 0.55, y1: 0.9, w: 0.3 }], band: false }), roofP: roof(rc === '#6a5a58' ? 'slate' : 'tile', rc), yaw: yawOf(), chimney: rnd() < 0.5 ? '#8a5a44' : null });
}
function castle(x, z) {
  const S = 13, hw = S / 2, wallH = 3.8, stone = '#cdbf9e';
  const crenel = (L) => cut(L, wallH + 0.6, (g) => { D.rect(g, -L / 2, 0, L, wallH); for (let k = 0; k < Math.floor(L / 0.9); k++) D.rect(g, -L / 2 + k * 0.9 + 0.1, wallH - 0.1, 0.5, 0.7); }, 'wall');
  const wallPaint = (gate) => (P) => { tone(P, stone, 0.5, 0.7); P.marks('brick', { color: sh(stone, -0.4), alpha: 0.4, size: 0.4, units: true }); P.layer((g) => g.fillRect(P.box.x0, wallH - 0.5, P.box.w, 0.25), sh(stone, 0.1), { lip: 0.8 });
    wins(P, [-3.5, -1.5, 1.5, 3.5].map((u) => [u - 0.1, 2.0, 0.2, 0.7]), { frame: sh(stone, -0.3), pane: '#3a2a20', lit: 0, cross: false, sill: false });
    if (gate) { door(P, 0, 2.0, 2.8, '#6a4a2c'); P.draw((g) => { g.strokeStyle = '#3a2a1a'; g.lineWidth = 0.08; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(k * 0.35, 0); g.lineTo(k * 0.35, 2.2); g.stroke(); } }); P.layer((g) => { g.fillRect(-1.6, 3.0, 0.7, 1.1); g.fillRect(0.9, 3.0, 0.7, 1.1); }, C.red, { lip: 0.7 }); P.marks('dot', { color: C.gold, alpha: 0.9, size: 0.4, units: true, density: 0.4, region: { x0: -1.6, x1: 1.6, y0: 3.1, y1: 4.0 } }); }
    shadeIn(P, stone, 0.28); };
  // 四面墙：后面先立，前面（带城门）最后立
  const sides = [[0, -hw, 0, false], [-hw, 0, Math.PI / 2, false], [hw, 0, -Math.PI / 2, false], [0, hw, 0, true]];
  sides.forEach(([dx, dz, yaw, gate], i) => rise(5, popup(crenel(S - 1.2), wallPaint(gate), { x: x + dx, z: z + dz, yaw, edge: 0.06 }), 0.35 + i * 0.03, i === 3));
  const towerWall = (P) => { tone(P, sh(stone, -0.04), 0.5, 0.7); P.marks('brick', { color: sh(stone, -0.4), alpha: 0.4, size: 0.4, units: true }); P.layer((g) => g.fillRect(P.box.x0 - 1, P.box.y1 - 0.45, P.box.w + 2, 0.3), sh(stone, 0.12), { lip: 0.8 }); wins(P, [[P.box.x0 + P.box.w * 0.3, P.box.h * 0.6, P.box.w * 0.4, 0.8]], { frame: '#5a3a24', lit: 0.6, cross: false, arch: true }); shadeIn(P, stone, 0.28); };
  for (const [dx, dz] of [[-hw, -hw], [hw, -hw], [-hw, hw], [hw, hw]]) rise(5, prismB(x + dx, z + dz, { fp: ngon(8, 1.5), h: 5.6, roof: 'pyramid', roofH: 2.8, wallP: towerWall, roofP: roof('slate', '#4f5f7a') }), 0.42);
  rise(5, prismB(x + 0.5, z - 1.5, { fp: rect(5, 4.4), h: 7.6, roof: 'pyramid', roofH: 3.2, wallP: wall('stone', stone, { win: [2, 3, { y0: 0.25, w: 0.3, h: 0.5 }], lit: 0.7, arch: true, cross: false }), roofP: roof('slate', '#4f5f7a') }), 0.5, true);
  for (const [dx, dz, c] of [[-hw, -hw, C.red], [hw, hw, '#3d5a8a'], [0.5, -1.5, C.gold]]) {
    const fh = dx === 0.5 ? 13.3 : 10.2;
    const flag = cut(3.4, fh + 0.2, (g) => { D.rect(g, -0.07, 0, 0.14, fh); D.poly(g, [[0.05, fh - 0.1], [1.5, fh - 0.45], [1.3, fh - 0.75], [1.5, fh - 1.1], [0.05, fh - 1.2]]); }, 'flag');
    rise(5, popup(flag, (P) => { P.fill('#5a3a24'); P.layer((g) => D.poly(g, [[0.05, fh - 0.1], [1.5, fh - 0.45], [1.3, fh - 0.75], [1.5, fh - 1.1], [0.05, fh - 1.2]]), c, { lip: 0.8 }); P.marks('dot', { color: C.cream, alpha: 0.9, size: 0.3, units: true, density: 0.3, region: { x0: 0.2, x1: 1.2, y0: fh - 1.1, y1: fh - 0.2 } }); }, { x: x + dx, z: z + dz + 0.2, sway: 1.2 }), 0.6);
  }
}
const SPIN = [];      // 转动的风车叶、风机叶片：{ mesh, speed, from }
function windmill(x, z, e) {
  const n = prismFold(ngon(8, 1.5), { paper: H.paper, seed: seed(), h: 5, roof: 'pyramid', roofH: 2, center: false, paints: { wall: wall('plaster', '#efe2c6', { win: [1, 2, { y0: 0.3, w: 0.3 }], doorAt: 0.5, doorCol: '#5a3a26' }), roof: roof('thatch', C.thatch) }, print: H.cardOpts(x, z) });
  const blade = cut(9.4, 9.4, (g) => { g.translate(0, 4.7); for (let k = 0; k < 4; k++) { g.save(); g.rotate(k * Math.PI / 2); D.rect(g, -0.12, 0, 0.24, 4.3); D.rect(g, 0.12, 1.1, 0.95, 3.1); g.restore(); } D.ell(g, 0, 0, 0.4, 0.4); }, 'sails').map(([px, py]) => [px, py - 0]);
  const sails = makeCard(blade, { paper: H.paper, thickness: 0.06, edgeWidth: 0.05, back: 'kraft', seed: seed(), folds: [], pxPerUnit: 36, effects: 1,
    paint: (P) => { P.fill('#6a4a2c'); P.layer((g) => { g.translate(0, 4.7); for (let k = 0; k < 4; k++) { g.save(); g.rotate(k * Math.PI / 2); g.fillRect(0.14, 1.12, 0.9, 3.06); g.restore(); } }, C.cream, { lip: 0.8 }); P.marks('hatch', { color: '#8a6a4a', alpha: 0.4, size: 0.4, units: true, angle: 0 }); } });
  // fromDrawing 以 y=0 为底：叶轮的中心在高度 4.5 处，平移回来让它绕中心转
  sails.geometry?.translate?.(0, -4.7, 0); const hub = new T3.Group(); hub.position.set(0, 5.6, 0.45); hub.add(sails); n.add(hub);
  SPIN.push({ obj: hub, speed: 0.9, from: T0(e) });
  return node(n, x, z, 7, { solid: 1.5 });
}
// ---- 大航海：彩色窄楼、仓库、灯塔、帆船
function merchant(x, z) {
  const col = pick(['#e3b04b', '#c0643c', '#6f9a94', '#efe2c6', '#d98a6a']);
  return boxB(x, z, { w: R(2.6, 3.2), d: 3, wallH: R(3.8, 4.8), roofH: 1.8, front: wall('plaster', col, { win: [2, 3, { y0: 0.3, w: 0.36, h: 0.5 }], doorAt: 0.5, doorCol: '#3a4a5a', lit: 0.75 }), gable: wall('plaster', sh(col, -0.06), { win: [1, 2, { w: 0.3 }] }), roofP: roof('tile', '#a8503a'), yaw: yawOf() });
}
function warehouse(x, z) { return boxB(x, z, { w: R(4.6, 5.6), d: 3.6, wallH: 2.8, roofH: 1.6, front: wall('brick', '#b0604a', { win: [3, 1, { y0: 0.5, w: 0.3, h: 0.4 }], doorAt: 0.5, doorCol: '#4a5a4a', lit: 0.5 }), gable: wall('brick', '#a85a44'), roofP: roof('slate', '#6a6a72'), yaw: yawOf() }); }
function lighthouse(x, z) {
  const h = 11, stripes = (P) => { const { box } = P; tone(P, C.cream, 0.5, 0.6); P.layer((g) => { for (let k = 0; k < 4; k++) g.fillRect(box.x0 - 1, 1.2 + k * 2.4, box.w + 2, 1.2); }, C.red, { lip: 0.8 }); wins(P, [[box.x0 + box.w * 0.3, 4, box.w * 0.4, 0.8]], { lit: 0.8, cross: false }); P.layer((g) => g.fillRect(box.x0 - 1, h - 1.6, box.w + 2, 1.3), '#fff0b8', { lip: 0.5 }); P.glow((g) => g.fillRect(box.x0 - 1, h - 1.6, box.w + 2, 1.3)); P.layer((g) => g.fillRect(box.x0 - 1, h - 1.9, box.w + 2, 0.3), '#3a3a42', { lip: 0.6 }); shadeIn(P, C.cream, 0.3); };
  const t = rise(6, prismB(x, z, { fp: ngon(10, 1.35), h, roof: 'pyramid', roofH: 1.8, wallP: stripes, roofP: roof('slate', '#a8432e') }), 0.45, true);
  rise(6, boxB(x + 3.4, z + 1.2, { w: 2.6, d: 2.2, wallH: 1.8, roofH: 1.2, front: wall('plaster', C.cream, { win: [1, 1, { y0: 0.4, w: 0.4 }], doorAt: 0.75, doorCol: C.red }), gable: wall('plaster', C.cream), roofP: roof('tile', C.red), yaw: -0.2 }), 0.5);
  return t;
}
const SHIPS = [];
function ship(x, z, k) {
  const draw = (g, ink) => { g.fillStyle = ink('#7a4a2c'); D.poly(g, [[-2.2, 0.9], [2.4, 0.9], [1.8, 0], [-1.6, 0]]); g.fillStyle = ink('#5a3a22'); D.rect(g, -0.08, 0.8, 0.16, 4.2); D.rect(g, -1.3, 0.8, 0.12, 3.0); g.fillStyle = ink(C.cream); D.poly(g, [[0.12, 1.4], [0.12, 4.6], [1.9, 1.6]]); D.poly(g, [[-0.12, 1.5], [-0.12, 4.3], [-1.2, 1.5]]); D.poly(g, [[-1.2, 1.3], [-1.2, 3.4], [-2.2, 1.3]]); g.fillStyle = ink(k % 2 ? C.red : '#3d5a8a'); D.poly(g, [[0.08, 4.9], [0.9, 4.75], [0.08, 4.55]]); g.fillStyle = ink(C.gold, 'print'); D.rect(g, -1.5, 0.45, 3.4, 0.12); g.fillStyle = ink('#3a2614', 'print'); for (let q = 0; q < 4; q++) D.ell(g, -1 + q * 0.7, 0.62, 0.09, 0.09); };
  const h = popup(cut(5, 5.1, draw, 'ship'), (P) => { P.fill(C.cream); P.parts(draw, { depth: 0.5 }); P.marks('stripe', { color: '#a8432e', alpha: 0.25, size: 0.3, units: true, region: { x0: -2, x1: 2, y0: 2, y1: 4 } }); }, { x, z, yaw: 0 });
  SHIPS.push({ h, x0: x, z0: z, k, sp: R(0.8, 1.3) * (k % 2 ? 1 : -1) });
  return h;
}
// ---- 工业：砖排屋、工厂、大烟囱、火车
function rowhouse(x, z) {
  const col = pick([C.brick, '#9a4a36', '#b25e44']);
  return boxB(x, z, { w: R(3.0, 3.6), d: 3.2, wallH: R(3.4, 4.0), roofH: 1.6, front: wall('brick', col, { win: [2, 2, { y0: 0.34, w: 0.32, h: 0.5 }], doorAt: 0.5, doorCol: '#2f3f4f', lit: 0.8, frame: '#efe2c6' }), gable: wall('brick', sh(col, -0.05), { win: [1, 1, { y0: 0.5, w: 0.3 }] }), roofP: roof('slate', C.slate), yaw: yawOf(), chimney: '#7a3a2a' });
}
function factory(x, z, e) {
  const w = R(6.5, 8), col = '#a85a40';
  const f = boxB(x, z, { w, d: 4.6, wallH: 3.6, roofH: 1.5, front: wall('brick', col, { win: (box) => grid(box, 4, 1, { y0: 0.25, y1: 0.85, w: 0.5, h: 0.8 }), lit: 0.85, frame: '#3a3a3a', arch: true }), gable: wall('brick', sh(col, -0.05), { win: [1, 1, { w: 0.4 }] }), roofP: roof('slate', '#5a5f6a'), yaw: R(-0.2, 0.2) });
  rise(e, f, 0);
  const chH = R(10, 13);
  const ch = prismB(x + w * 0.42, z - 3.2, { fp: ngon(8, 0.75), h: chH, roof: 'none', wallP: (P) => { tone(P, '#9a4a34', 0.5, 0.6); P.marks('brick', { color: '#f0d8b8', alpha: 0.25, size: 0.2, units: true }); P.layer((g) => { for (const y of [chH * 0.3, chH * 0.6, chH - 0.6]) g.fillRect(P.box.x0 - 1, y, P.box.w + 2, 0.35); }, '#5a2a1e', { lip: 0.7 }); shadeIn(P, '#9a4a34'); }, glow: false });
  SMOKE.push({ object: ch.pivot, offset: [0, chH + 0.3, 0] }, { object: ch.pivot, offset: [0.2, chH + 0.8, 0] });
  return ch;
}
// ---- 电气：公寓楼、路灯、电线杆、汽车
function apartment(x, z) {
  const w = R(4, 5), d = R(3.6, 4.2), h = R(6.5, 9.5), col = pick(['#e8dcc0', '#d9c6a8', '#cfa98a', '#e0d0b4']);
  const front = (P) => { const { box } = P; wall('concrete', col, { win: (b) => grid({ ...b, y0: 2.2, h: b.h - 2.2 }, 4, Math.round((h - 2.4) / 1.5), { y0: 0.02, y1: 0.95, w: 0.5, h: 0.55 }), lit: 0.6, frame: '#5a4a3a' })(P);
    P.layer((g) => g.fillRect(box.x0 - 1, 0, box.w + 2, 2.0), '#4a5a5a', { lip: 0.8 }); wins(P, [[box.x0 + 0.4, 0.3, box.w * 0.35, 1.3], [box.x1 - 0.4 - box.w * 0.35, 0.3, box.w * 0.35, 1.3]], { frame: '#2f3a3a', pane: '#ffd27a', lit: 1, cross: false, sill: false });
    P.layer((g) => { g.beginPath(); g.moveTo(box.x0, 2.3); g.lineTo(box.x1, 2.3); g.lineTo(box.x1 - 0.3, 1.8); g.lineTo(box.x0 + 0.3, 1.8); g.fill(); }, pick([C.red, '#3d7a6a', C.ochre]), { lip: 0.8 }); P.marks('stripe', { color: C.cream, alpha: 0.7, size: 0.18, units: true, region: { x0: box.x0, x1: box.x1, y0: 1.8, y1: 2.3 }, angle: 0 });
    P.layer((g) => g.fillRect(box.x0 - 1, box.y1 - 0.4, box.w + 2, 0.4), sh(col, -0.2), { lip: 0.8 }); };
  return prismB(x, z, { fp: rect(w, d), h, wallP: [front, wall('concrete', sh(col, -0.05), { win: (b) => grid({ ...b, y0: 2.2, h: b.h - 2.2 }, 3, Math.round((h - 2.4) / 1.5), { y0: 0.02, y1: 0.95 }), lit: 0.5 })], roofP: roof('flat', '#9a948a'), yaw: R(-0.25, 0.25) });
}
function streetlamp(x, z, e) {
  const pts = cut(1.2, 3.6, (g) => { D.rect(g, -0.07, 0, 0.14, 3.2); D.rect(g, -0.3, 3.0, 0.6, 0.45, 0.15); D.rect(g, -0.25, 0, 0.5, 0.2); }, 'lamp');
  const h = popup(pts, (P) => { P.fill('#3a3a40'); P.layer((g) => g.fillRect(-0.26, 3.05, 0.52, 0.32), '#ffe3a0', { lip: 0.5 }); P.glow((g) => g.fillRect(-0.3, 3.0, 0.6, 0.45)); }, { x, z });
  H.glowing(h.group); return h;
}
const CARS = [];
function car(k) {
  const col = [C.red, '#3d5a8a', C.ochre, '#4f9a94', '#e8e0d0', '#2f3f4f'][k % 6], modern = k >= 3;
  const draw = (g, ink) => { g.fillStyle = ink(col); D.rect(g, -1.3, 0.3, 2.6, 0.6, 0.2); D.rect(g, modern ? -0.9 : -0.7, 0.8, modern ? 1.6 : 1.3, 0.55, 0.22); g.fillStyle = ink('#bfe0ec'); D.rect(g, (modern ? -0.75 : -0.55), 0.88, (modern ? 1.3 : 1.0), 0.38, 0.12); g.fillStyle = ink('#2a2a2e'); D.ell(g, -0.75, 0.3, 0.3, 0.3); D.ell(g, 0.8, 0.3, 0.3, 0.3); g.fillStyle = ink('#c0c0c0', 'print'); D.ell(g, -0.75, 0.3, 0.12, 0.12); D.ell(g, 0.8, 0.3, 0.12, 0.12); g.fillStyle = ink('#ffe3a0', 'print'); D.rect(g, 1.15, 0.55, 0.14, 0.14); };
  const h = popup(cut(2.8, 1.5, draw, 'car'), (P) => { P.fill(col); P.parts(draw, { depth: 0.4 }); P.glow((g) => g.fillRect(1.1, 0.5, 0.2, 0.22)); }, { x: EX(8), z: roadZ(EX(8)), yaw: 0 });
  H.glowing(h.group);
  const c = { h, k, dir: k % 2 ? 1 : -1, u: (k * 0.17) % 1, sp: R(5, 7.5) }; CARS.push(c); return c;
}
function pylon(x, z) {
  const pts = cut(3, 8.5, (g) => { D.poly(g, [[-1.3, 0], [-1.0, 0], [0, 8], [1.0, 0], [1.3, 0], [0.15, 8.4], [-0.15, 8.4]]); D.rect(g, -1.4, 6.4, 2.8, 0.25); D.rect(g, -1.0, 5.0, 2.0, 0.22); D.rect(g, -0.8, 2.5, 1.6, 0.18); }, 'pylon');
  return popup(pts, (P) => { P.fill('#6a6e78'); P.marks('hatch', { color: '#3a3e48', alpha: 0.5, size: 0.35, units: true, angle: 0.8 }); P.marks('hatch', { color: '#3a3e48', alpha: 0.5, size: 0.35, units: true, angle: -0.8 }); }, { x, z, cross: true });
}
// ---- 信息：玻璃塔、裙楼、电视塔
function glassTower(x, z) {
  const w = R(4, 5.2), d = R(3.6, 4.6), h = R(9, 15), col = pick([C.glass, '#8ab0b8', '#6f98a8']);
  const gw = wall('glass', col, { win: (b) => grid(b, Math.round(b.w / 0.9), Math.round(b.h / 0.9), { x0: 0.04, x1: 0.96, y0: 0.02, y1: 0.98, w: 0.82, h: 0.74 }), lit: 0.32, pane: '#ffe2a0', frame: '#35566a', cross: false });
  const hd = prismB(x, z, { fp: rect(w, d), h, wallP: [gw, wall('glass', sh(col, -0.08), { win: (b) => grid(b, Math.round(b.w / 0.9), Math.round(b.h / 0.9), { x0: 0.04, x1: 0.96, y0: 0.02, y1: 0.98, w: 0.82, h: 0.74 }), lit: 0.3, pane: '#ffe2a0', frame: '#35566a', cross: false })], roofP: roof('flat', '#8a9098'), yaw: R(-0.2, 0.2) });
  if (hd.node.userData.top && rnd() < 0.6) { const ant = cut(0.8, 3.4, (g) => { D.rect(g, -0.06, 0, 0.12, 3); D.ell(g, 0, 3, 0.15, 0.15); }, 'antenna'); popup(ant, (P) => { P.fill('#d8d8d8'); P.layer((g) => D.ell(g, 0, 3, 0.15, 0.15), C.red, { lip: 0.5 }); P.glow((g) => D.ell(g, 0, 3, 0.15, 0.15)); }, { parent: hd.node.userData.top, x: 0.6, z: 0.4, yaw: 0, order: hd.order + 0.5 }); }
  return hd;
}
function tvTower(x, z) {
  const hh = 24, draw = (g, ink) => { g.fillStyle = ink('#d8d2c6'); D.poly(g, [[-1.4, 0], [1.4, 0], [0.35, 14], [-0.35, 14]]); g.fillStyle = ink('#e8e2d4'); D.rect(g, -0.3, 13, 0.6, 3); D.ell(g, 0, 16.2, 1.9, 1.3); D.rect(g, -0.9, 16.8, 1.8, 1.0, 0.3); g.fillStyle = ink(C.red); D.rect(g, -0.12, 17.6, 0.24, 6.2); g.fillStyle = ink('#3d5a7a'); D.rect(g, -1.8, 15.9, 3.6, 0.5, 0.2); g.fillStyle = ink(C.cream, 'print'); for (let k = 0; k < 6; k++) D.rect(g, -0.12, 18 + k, 0.24, 0.45); };
  const h = popup(cut(4, hh, draw, 'tv'), (P) => { P.fill('#d8d2c6'); P.parts(draw, { depth: 0.6 }); P.marks('stripe', { color: '#8a8478', alpha: 0.25, size: 0.6, units: true, region: { x0: -1.4, x1: 1.4, y0: 0, y1: 13 } }); P.glow((g) => g.fillRect(-1.7, 15.95, 3.4, 0.4)); }, { x, z, cross: true, solid: 1 });
  H.glowing(h.group); return rise(9, h, 0.45, true);
}
function dish(x, z) { const pts = cut(2.4, 2.6, (g) => { D.rect(g, -0.12, 0, 0.24, 1.2); D.ell(g, 0, 1.7, 1.1, 0.85, 0.5); }, 'dish'); return popup(pts, (P) => { P.fill('#ece8de'); P.layer((g) => D.ell(g, 0.05, 1.68, 0.75, 0.55, 0.5), '#d6d0c2', { lip: 0.8 }); P.layer((g) => D.ell(g, 0.05, 1.7, 0.12, 0.12), C.red, { lip: 0.5 }); shadeIn(P, '#ece8de'); }, { x, z, cross: 'half' }); }
// ---- 智能：带空中花园的塔、风机、航天港
function greenTower(x, z) {
  const r = R(2.0, 2.5), h = R(9, 14.5), col = pick(['#f0ede4', '#e6eee6', '#e8e4d8']);
  const wp = (P) => { const { box } = P; tone(P, col, 0.5, 0.4); wins(P, grid(box, Math.max(1, Math.round(box.w / 0.9)), Math.round(h / 1.1), { x0: 0.06, x1: 0.94, y0: 0.02, y1: 0.98, w: 0.8, h: 0.6 }), { frame: '#9ab0b0', pane: '#bfe6ec', lit: 0.35, cross: false, sill: false });
    for (let k = 1; k < 5; k++) { const y = h * k / 5; P.layer((g) => g.fillRect(box.x0 - 1, y - 0.25, box.w + 2, 0.5), '#e8f0ea', { lip: 0.9 }); P.layer((g) => { const rr = P2.rng(k * 7 + Math.round(x)); for (let q = 0; q < box.w / 0.35; q++) P2.fillLeaf(g, box.x0 + q * 0.35, y + 0.2, 0.55 + rr() * 0.3, Math.PI / 2 + (rr() - 0.5) * 0.9, 0.38); }, '#6f9a5a', { lip: 0.8, depth: 0.4 }); }
    P.layer((g) => g.fillRect(box.x0 - 1, 0, box.w + 2, 0.18), C.teal, { lip: 0.6 }); P.glow((g) => g.fillRect(box.x0 - 1, 0, box.w + 2, 0.18)); };
  const hd = prismB(x, z, { fp: ngon(8, r, r, Math.PI / 8), h, wallP: wp, roofP: roof('green', '#7aa060'), yaw: R(-0.3, 0.3) });
  if (hd.node.userData.top) { const K = KINDS.tree[0]; popup(K.pts, null, { materials: K.mat, cross: true, parent: hd.node.userData.top, x: 0, z: 0, yaw: 0.5, scale: 0.55, order: hd.order + 0.6 }); }
  return hd;
}
function turbine(x, z, e) {
  const post = cut(1, 9.5, (g) => { D.poly(g, [[-0.3, 0], [0.3, 0], [0.12, 9.3], [-0.12, 9.3]]); D.rect(g, -0.35, 9.0, 0.7, 0.5, 0.2); }, 'turbine');
  const h = popup(post, (P) => { tone(P, '#f0ede4', 0.5, 0.4); P.layer((g) => g.fillRect(-0.3, 1.5, 0.6, 0.3), C.teal, { lip: 0.6 }); shadeIn(P, '#f0ede4'); }, { x, z, yaw: 0 });
  const bl = cut(9.4, 9.4, (g) => { g.translate(0, 4.7); for (let k = 0; k < 3; k++) { g.save(); g.rotate(k * Math.PI * 2 / 3); P2.fillLeaf(g, 0, 0, 4.2, Math.PI / 2, 0.11); g.restore(); } D.ell(g, 0, 0, 0.35, 0.35); }, 'blades');
  const blades = makeCard(bl, { paper: H.paper, thickness: 0.05, edgeWidth: 0.05, back: 'mirror', seed: seed(), folds: [], pxPerUnit: 30, effects: 1, paint: (P) => { tone(P, '#f6f3ec', 0.5, 0.3); P.layer((g) => { g.translate(0, 4.7); for (let k = 0; k < 3; k++) { g.save(); g.rotate(k * Math.PI * 2 / 3); g.fillRect(-0.08, 3.4, 0.16, 0.7); g.restore(); } }, C.red, { lip: 0.4 }); } });
  blades.geometry?.translate?.(0, -4.7, 0); const hub = new T3.Group(); hub.position.set(0, 9.25, 0.32); hub.add(blades); h.pivot.children[0].add(hub);
  SPIN.push({ obj: hub, speed: 1.6, from: T0(e) });
  return h;
}
let ROCKET = null;
function spaceport(x, z) {
  const domeP = [0, 1, 2, 3, 4].map((k) => (P) => { tone(P, sh('#cfe4e6', -0.04 * Math.abs(k - 2)), 0.6, 0.3); P.marks('panel', { color: '#7a9aa0', alpha: 0.4, size: 0.9, units: true }); P.layer((g) => g.fillRect(P.box.x0 - 1, 0, P.box.w + 2, 0.3), C.teal, { lip: 0.6 }); P.glow((g) => g.fillRect(P.box.x0 - 1, 0, P.box.w + 2, 0.3)); });
  const dome = H.dome(x - 2, z + 1, { r: 4.2, h: 3.6, n: 5, paint: domeP });
  dome.forEach((h, i) => { H.glowing(h.group); rise(10, h, 0.4 + i * 0.02, i === 2); });
  const tower = cut(3.4, 15, (g) => { D.rect(g, -1.4, 0, 0.5, 14); D.rect(g, 0.9, 0, 0.5, 14); for (let k = 0; k < 9; k++) D.rect(g, -1.4, 1 + k * 1.5, 2.8, 0.22); D.rect(g, -1.6, 14, 3.2, 0.6); }, 'gantry');
  rise(10, popup(tower, (P) => { P.fill(C.red); P.marks('hatch', { color: '#5a1a12', alpha: 0.5, size: 0.4, units: true, angle: 0.7 }); }, { x: x + 4.6, z: z - 1.6, yaw: 0.2 }), 0.5);
  const rk = (g, ink) => { g.fillStyle = ink('#f2efe8'); D.rect(g, -0.55, 1.2, 1.1, 9, 0.3); D.poly(g, [[-0.55, 10.1], [0.55, 10.1], [0, 12.2]]); g.fillStyle = ink(C.red); D.poly(g, [[-0.55, 1.2], [-1.4, 0.2], [-1.4, 1.6], [-0.55, 3.2]]); D.poly(g, [[0.55, 1.2], [1.4, 0.2], [1.4, 1.6], [0.55, 3.2]]); D.poly(g, [[-0.55, 10.1], [0.55, 10.1], [0.3, 10.9], [-0.3, 10.9]]); g.fillStyle = ink('#2f3f4f'); D.rect(g, -0.4, 0.4, 0.8, 0.9, 0.1); g.fillStyle = ink('#5fb0c8'); D.ell(g, 0, 8.2, 0.3, 0.3); g.fillStyle = ink('#3a3a42', 'print'); D.rect(g, -0.55, 5, 1.1, 0.12); };
  ROCKET = { h: popup(cut(3, 12.4, rk, 'rocket'), (P) => { P.fill('#f2efe8'); P.parts(rk, { depth: 0.6 }); P.glow((g) => D.ell(g, 0, 8.2, 0.3, 0.3)); }, { x: x + 2.4, z: z - 1.4, cross: true, yaw: 0.35 }), x: x + 2.4, z: z - 1.4 };
  const flame = cut(1.6, 3, (g) => { P2.fillLeaf(g, 0, 3, 3, -Math.PI / 2, 0.36); }, 'exhaust');
  ROCKET.flame = makeCard(flame, { paper: H.paper, thickness: 0.04, edgeWidth: 0.04, back: 'mirror', seed: seed(), folds: [], pxPerUnit: 30, effects: 1, paint: (P) => { tone(P, '#f2a040', 0, 0.2); P.layer((g) => P2.fillLeaf(g, 0, 3, 2, -Math.PI / 2, 0.36), '#ffe7a0', { lip: 0 }); P.glow((g) => g.fillRect(-1, 0, 2, 3)); } });
  ROCKET.flame.position.set(0, -2.8, 0.05); ROCKET.flame.visible = false; ROCKET.h.pivot.children[0].add(ROCKET.flame);
  rise(10, ROCKET.h, 0.58, true); H.glowing(ROCKET.h.group);
}

// ---- 摆放：每个时代的房子 + 小物件；房子按离中心由近及远立起
const BUILD = [
  (x, z) => tent(x, z), (x, z, i) => i % 4 === 3 ? granary(x, z) : roundHut(x, z), (x, z) => mudHouse(x, z), (x, z, i) => longhouse(x, z, i === 1 || i === 5),
  (x, z) => villa(x, z), (x, z) => halfTimber(x, z), (x, z, i) => i % 3 === 2 ? warehouse(x, z) : merchant(x, z), (x, z, i) => i === 0 || i === 6 ? null : rowhouse(x, z),
  (x, z) => apartment(x, z), (x, z) => glassTower(x, z), (x, z) => greenTower(x, z)];
const ANIMALS = [], JOBS = [];
const job = (e, fn) => JOBS.push({ e, fn });
const herd = (e, name, w, hh, draw, pts, f, beh, roam) => pts.forEach(([x, z], k) => job(e, () => { const h = animal(name, w, hh, draw, x, z); rise(e, h, f + k * 0.03); life.critter(h.group, { behaviour: beh, roam, speed: 0.35 }); }));
let TRAIN = null;
for (const d of DIST) {
  const e = d.e;
  d.spots.forEach(([x, z], i) => job(e, () => {
    const f = 0.08 + 0.72 * i / Math.max(1, d.spots.length - 1);
    if (e === 7 && (i === 0 || i === 6)) { rise(e, factory(x, z, e), f + 0.04, true); return; }
    const h = BUILD[e](x, z, i);
    if (h) rise(e, h, f, i % 3 === 0);
    // 门前的人和小物件
    const a = R(0, 6.28), px = x + Math.cos(a) * SP[e] * 0.55, pz = z + Math.abs(Math.sin(a)) * SP[e] * 0.4 + 1.2;
    if (rnd() < 0.7 && offRoad(px, pz, 1.2) && !inSea(px, pz)) rise(e, person(e, px, pz), f + 0.04);
    if (e <= 3 && rnd() < 0.5) { const qx = x + R(-2, 2), qz = z + R(1.6, 2.6); if (offRoad(qx, qz, 1.4)) rise(e, popup(HAY, hayPaint, { x: qx, z: qz, scale: R(0.6, 0.85) }), f + 0.06); }
  }));
  // 路边走路的人
  job(e, () => { for (let k = 0; k < 3; k++) { const x = d.x + R(-12, 12), z = roadZ(x) + R(-1.2, 1.2) * (e >= 8 ? 0 : 1) + (e >= 8 ? (k % 2 ? 2.9 : -2.9) : 0); rise(e, person(e, x, z), 0.2 + k * 0.2); } });
}
// 每个时代的标志物和动物
job(0, () => campfire(EX(0) + 1, -5, 0));
herd(0, 'mammoth', 4.6, 2.3, MAMMOTH, [[EX(0) + 6, 12], [EX(0) + 9.5, 14.2], [EX(0) + 13, 16.4]], 0.15, 'graze', 2.2);
herd(0, 'deer', 1.8, 2.1, DEER, [[EX(0) - 9, -18], [EX(0) - 6, -16]], 0.3, 'shy', 1.6);
job(0, () => rise(0, popup(cut(2.6, 2.4, (g) => { D.rect(g, -1.2, 0, 0.16, 2.3); D.rect(g, 1.04, 0, 0.16, 2.3); D.rect(g, -1.3, 2.0, 2.6, 0.16); D.rect(g, -0.9, 0.7, 1.8, 1.3); }, 'rack'), (P) => { P.fill('#6a4a2c'); P.layer((g) => g.fillRect(-0.9, 0.7, 1.8, 1.3), '#c79a68', { lip: 0.8 }); P.marks('dab', { color: '#8a5a34', alpha: 0.4, size: 0.3, units: true, region: { x0: -0.9, x1: 0.9, y0: 0.7, y1: 2 } }); }, { x: EX(0) - 4, z: -2 }), 0.3));
herd(1, 'sheep', 1.9, 1.1, SHEEP, [0, 1, 2, 3, 4].map((k) => [EX(1) - 9 + k * 1.8, 10 + (k % 2) * 1.6]), 0.3, 'graze', 1.2);
job(2, () => { pyramid(WONDER[2][0], WONDER[2][1], 11, 0.4); pyramid(WONDER[2][0] - 9.5, WONDER[2][1] - 4, 7, 0.48); pyramid(WONDER[2][0] + 8.5, WONDER[2][1] - 5, 5.5, 0.55); });
job(2, () => { rise(2, sphinx(WONDER[2][0] - 2, WONDER[2][1] + 8.6), 0.6, true); rise(2, obelisk(WONDER[2][0] + 5.6, WONDER[2][1] + 8.4), 0.65); rise(2, obelisk(WONDER[2][0] - 6.4, WONDER[2][1] + 8.4), 0.66); });
herd(2, 'camel', 2.9, 2.1, CAMEL, [[EX(2) - 6, 13], [EX(2) - 2.6, 14]], 0.5, 'graze', 1.6);
job(3, () => { for (let k = 0; k < 2; k++) rise(3, palisade(EX(3) - 6 + k * 11, 16.5 - k * 1.5), 0.6); });
herd(3, 'horse', 2.4, 1.9, HORSE, [[EX(3) + 3, 13], [EX(3) + 6, 13]], 0.5, 'graze', 1.2);
job(4, () => temple(EX(4) - 9, -18)); job(4, () => colosseum(WONDER[4][0], WONDER[4][1]));
job(5, () => castle(WONDER[5][0], WONDER[5][1])); job(5, () => rise(5, windmill(EX(5) + 11, 14, 5), 0.7, true));
herd(5, 'horse', 2.4, 1.9, HORSE, [[EX(5) - 4, 16], [EX(5) - 1, 16]], 0.65, 'graze', 1.2);
job(6, () => lighthouse(WONDER[6][0], WONDER[6][1]));
job(6, () => { for (let k = 0; k < 3; k++) rise(6, ship(EX(6) - 8 + k * 9, -17 - k * 4, k), 0.3 + k * 0.12, k === 0); });
job(7, () => {
  const draw = (g, ink) => { g.fillStyle = ink('#2f3a34'); D.rect(g, -3.2, 0.35, 2.6, 1.3, 0.1); D.rect(g, -1.0, 0.35, 1.8, 1.0, 0.2); D.rect(g, 0.4, 1.0, 0.36, 1.1); g.fillStyle = ink(C.red); D.rect(g, -3.4, 1.6, 3.0, 0.3); g.fillStyle = ink('#7a3a2a'); D.rect(g, 1.0, 0.35, 2.6, 1.0, 0.1); D.rect(g, 3.8, 0.35, 2.6, 1.0, 0.1); g.fillStyle = ink('#2a2a2e'); for (const x of [-2.6, -1.6, -0.4, 0.4, 1.6, 3.0, 4.4, 5.8]) D.ell(g, x, 0.32, 0.3, 0.3); g.fillStyle = ink(C.gold, 'print'); D.rect(g, -3.2, 0.9, 2.6, 0.08); g.fillStyle = ink('#ffd27a', 'print'); D.rect(g, -2.8, 1.1, 0.5, 0.35); D.rect(g, 1.4, 0.75, 0.5, 0.3); D.rect(g, 2.6, 0.75, 0.5, 0.3); D.rect(g, 4.2, 0.75, 0.5, 0.3); D.rect(g, 5.4, 0.75, 0.5, 0.3); };
  const h = popup(cut(14, 2.4, (g, ink) => { draw(g, ink); g.fillStyle = ink('#2a2a2e'); D.rect(g, -3.2, 0.45, 9.6, 0.22); }, 'train'), (P) => { P.fill('#2f3a34'); P.parts(draw, { depth: 0.45 }); P.glow((g) => { g.fillRect(-2.8, 1.1, 0.5, 0.35); for (const x of [1.4, 2.6, 4.2, 5.4]) g.fillRect(x, 0.75, 0.5, 0.3); }); }, { x: EX(7), z: railZ(EX(7)), yaw: 0 });
  H.glowing(h.group); rise(7, h, 0.35, true);
  SMOKE.push({ object: h.pivot, offset: [0.6, 2.4, 0] });
  TRAIN = { h, u: 0 };
});
job(8, () => { for (let k = 0; k < 4; k++) { const x = EX(8) - 12 + k * 8, z = roadZ(x) - 3.2; rise(8, streetlamp(x, z), 0.15 + k * 0.05); } });
job(8, () => { for (let k = 0; k < 3; k++) { const x = EX(8) - 15 + k * 14, z = -27; rise(8, pylon(x, z), 0.2); } });
job(8, () => { for (let k = 0; k < 3; k++) { const c = car(k); rise(8, c.h, 0.3 + k * 0.15); } });
job(9, () => { for (let k = 0; k < 3; k++) { const x = EX(9) - 10 + k * 9, z = roadZ(x) - 3.2; rise(9, streetlamp(x, z), 0.2 + k * 0.05); } });
job(9, () => { tvTower(WONDER[9][0], WONDER[9][1]); rise(9, dish(EX(9) + 12, -24), 0.5); rise(9, dish(EX(9) + 9, -26), 0.52); });
job(9, () => { for (let k = 3; k < 6; k++) { const c = car(k); rise(9, c.h, 0.3 + (k % 3) * 0.15); } });
job(10, () => spaceport(WONDER[10][0], WONDER[10][1]));
job(10, () => { for (let k = 0; k < 3; k++) rise(10, turbine(EX(10) - 12 + k * 5, -28 + k * 1.5, 10), 0.3 + k * 0.06); });
// 每个时代搭完，把它的烟囱交给烟雾
for (let e = 0; e < NE; e++) job(e, () => { if (SMOKE.length) life.puffs({ at: SMOKE.splice(0), perEmitter: 3, life: 3.6, colors: ['#efe7d8', '#ddd4c4'], rise: 0.4, size: [0.08, 0.22], drift: 0.25 }); });
JOBS.sort((a, b) => a.e - b.e);   // 稳定排序：同一时代按写的顺序

// ---- 荒野：时代没到之前，那里先是树林；时代一到，挡着房子的树先倒下
const WILD = [];
{
  rnd = P2.rng(77);
  const kindAt = (e) => { const r = rnd(); return [
    r < 0.42 ? 'pine' : r < 0.66 ? 'tree' : r < 0.84 ? 'bush' : r < 0.93 ? 'rock' : 'tuft',
    r < 0.42 ? 'tree' : r < 0.6 ? 'bush' : r < 0.72 ? 'pine' : r < 0.86 ? 'tuft' : 'rock',
    r < 0.36 ? 'palm' : r < 0.52 ? 'dry' : r < 0.74 ? 'rock' : 'tuft',
    r < 0.36 ? 'tree' : r < 0.56 ? 'pine' : r < 0.78 ? 'bush' : r < 0.9 ? 'rock' : 'tuft',
    r < 0.34 ? 'cypress' : r < 0.6 ? 'olive' : r < 0.8 ? 'bush' : 'tuft',
    r < 0.4 ? 'tree' : r < 0.58 ? 'pine' : r < 0.8 ? 'bush' : r < 0.9 ? 'rock' : 'tuft',
    r < 0.34 ? 'tree' : r < 0.46 ? 'palm' : r < 0.72 ? 'bush' : r < 0.86 ? 'rock' : 'tuft',
    r < 0.5 ? 'tree' : r < 0.8 ? 'bush' : 'tuft', r < 0.55 ? 'tree' : r < 0.9 ? 'bush' : 'tuft', r < 0.55 ? 'tree' : 'bush', r < 0.5 ? 'tree' : r < 0.85 ? 'bush' : 'tuft'][e]; };
  const STEP = 3.6, grove = (x, z) => 0.5 + 0.28 * Math.sin(x * 0.11 + 1.3) * Math.cos(z * 0.16 - 0.4) + 0.22 * Math.sin(x * 0.27 + z * 0.19 + 2.1) + 0.12 * Math.sin(x * 0.53 - z * 0.41);
  for (let gx = H.bounds.x0 + 3; gx < H.bounds.x1 - 3; gx += STEP) for (let gz = -44; gz < 34; gz += STEP) {
    const x = gx + R(-1.6, 1.6), z = gz + R(-1.6, 1.6), e = eraOfX(x), gv = grove(x, z);
    if (rnd() > (gv > 0.62 ? 0.85 : gv > 0.45 ? 0.32 : 0.06)) continue;   // 成片的树林、零星的树、空地
    if (!offRoad(x, z, 2.6) || inSea(x, z) || inPond(x, z, 1.4)) continue;
    if (FIELDS.some(([fx, fz, fw, fd]) => Math.abs(x - fx) < fw / 2 + 0.8 && Math.abs(z - fz) < fd / 2 + 0.8)) continue;
    // 这块地后来要盖房子：先长着野树，时代来了再倒下
    let clearT = null;
    for (const d of DIST) for (let i = 0; i < d.spots.length; i++) { const [sx, sz] = d.spots[i]; if (Math.hypot(x - sx, z - sz) < SP[d.e] * 0.5 + 1.6) clearT = Math.min(clearT ?? 1e9, T0(d.e) + DUR * (0.08 + 0.72 * i / Math.max(1, d.spots.length - 1)) - 0.5); }
    for (const [we, [wx, wz, wr]] of Object.entries(WONDER)) if (Math.hypot(x - wx, z - wz) < wr + 1.5) clearT = Math.min(clearT ?? 1e9, T0(+we) + DUR * 0.3);
    if (Math.abs(x - EX(4) + 9) < 5 && Math.abs(z + 18) < 4) clearT = T0(4) + DUR * 0.25;
    if (clearT != null && clearT < T0(0) + 2) continue;
    if (clearT == null && e >= 8 && Math.abs(x - EX(e)) < 14 && z > -26 && rnd() < 0.75) continue;     // 城市里树少
    if (clearT == null && e === 2 && rnd() < 0.45) continue;                                          // 沙漠稀疏
    const near = z > 24 ? 1.25 : 1;
    const hs = [].concat(plant(clearT != null && e >= 7 ? 'tree' : kindAt(e), x, z, { scale: near }));
    const tUp = 0.3 + Math.min(1, Math.max(0, (x - EX(0) + 40) / 80)) * 1.6 + rnd() * 0.3;
    for (const h of hs) { at(tUp, h, 1, false); WILD.push(h); if (clearT != null) at(clearT, h, 0, false); }
  }
}
// 远处的背景山：叠起来的几层纸（缩远时盖住纸页的远边）
{
  rnd = P2.rng(31);
  const hill = (w, hh) => P2.roughen(P2.shape.hill(rnd, { w, h: hh, bumps: 3 }), rnd);
  const hillP = (col) => (P) => { tone(P, col, 0.5, 0.6); P.layer((g) => { g.beginPath(); for (let x = P.box.x0; x <= P.box.x1; x += 0.6) g.lineTo(x, P.box.y1 * (0.55 + 0.12 * Math.sin(x * 0.4))); g.lineTo(P.box.x1, 0); g.lineTo(P.box.x0, 0); g.fill(); }, sh(col, -0.1), { lip: 0.6 }); P.marks('dab', { color: sh(col, 0.15), alpha: 0.35, size: 0.8, units: true, density: 0.3 }); shadeIn(P, col, 0.3); };
  for (let x = H.bounds.x0 + 8; x < H.bounds.x1; x += R(20, 26)) {
    const e = eraOfX(x), col = e === 2 ? '#d6b98a' : e >= 8 ? '#9aa6a8' : '#8f9e74';
    const hs = H.stack(x, -50, [{ pts: hill(R(20, 28), R(9, 13)), paint: hillP(sh(col, -0.12)), d: -2 }, { pts: hill(R(16, 22), R(6, 9)), paint: hillP(col), d: 0 }, { pts: hill(R(12, 18), R(3.5, 5.5)), paint: hillP(sh(col, 0.12)), d: 2 }], { yaw: 0, res: 0.35 });
    hs.forEach((h) => at(0.2 + rnd() * 0.4, h, 1));
  }
}
for (const L of LAMPS) H.lamp(...L);

// ---------------------------------------------------------------- 生命 ----------------------------------------------
const life = createLife({ scene: H.scene, camera: H.camera, heroHeight: 3.6, seed: 9, wind: [0.9, -0.3] });
life.flock({ every: 12, size: 5, colors: ['#f6f1e6', '#e9e2d4'] });
life.cloudShadows({ count: 4, alpha: 0.12 });
life.flyers({ count: 18, colors: ['#ffe28a'], glow: 1.4, size: 0.1, day: 0, night: 1, height: [0.3, 1.2] });
// 开场只搭前两个时代，后面的在播放时趁空裁好
const runJobs = (maxEra, budget = Infinity) => { const t0 = performance.now(); while (JOBS.length && (JOBS[0].e <= maxEra || performance.now() - t0 < budget)) JOBS.shift().fn(); };
runJobs(1, 0);

// ---------------------------------------------------------------- 时间 ----------------------------------------------
const FIRED = [];
const S = { st: 0, dz: -2, speed: 1, playing: true, lastLoud: -9, techK: 0, era: -1, follow: true, camX: EX(0) - 6, manualX: EX(0), dist: 60, goalDist: 60, ended: false };
const eraAt = (st) => Math.max(0, Math.min(NE - 1, Math.floor((st - OPEN) / DUR)));
const eraFrac = (st) => Math.max(0, Math.min(1, (st - T0(eraAt(st))) / DUR));
const yearAt = (st) => { if (st >= TOTAL) return 2025; if (st < OPEN) return ERA_Y[0]; const e = eraAt(st), f = eraFrac(st); return Math.round(ERA_Y[e] + (ERA_Y[e + 1] - ERA_Y[e]) * f); };
const fy = (y) => (y < 0 ? `公元前 ${(-y).toLocaleString('zh-CN')} 年` : `公元 ${y} 年`);
function fire(ev, late) {
  if (late > 1.2) { ev.h.reset(ev.open); return; }   // 跳转时间轴：早就该立好的，直接摆好
  ev.h.set(ev.open, Math.random() * 0.06);
  if (ev.loud && S.st - S.lastLoud > 0.6) { S.lastLoud = S.st; H.recordFlap({ size: ev.h.size, up: !!ev.open, key: ev.h.id }); }
}
function rewind(st) {   // 倒回去：全部放平，事件放回待办，下一步按时间一次摆好
  for (const h of H.hinges) h.reset(0);
  EV.push(...FIRED.splice(0)); S.st = st; S.techK = 0; S.era = -1; S.ended = false; UI.log.innerHTML = '';
  while (S.techK < TECH.length && TECH[S.techK][1] <= yearAt(st)) S.techK++;
}
function due(st) {
  const out = [];
  for (let i = EV.length - 1; i >= 0; i--) if (EV[i].t <= st) { out.push(EV[i]); EV[i] = EV[EV.length - 1]; EV.pop(); }
  out.sort((a, b) => a.t - b.t);
  for (const ev of out) { fire(ev, st - ev.t); FIRED.push(ev); }
}
// 一天：白天 → 黄昏 → 夜 → 黎明
const DAYLEN = 18, sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let lastMood = '';
function sky(st) {
  const p = ((st + 2) / DAYLEN) % 1;
  let a = 'day', b = 'day', k = 0, night = 0;
  if (p < 0.56) { a = b = 'day'; }
  else if (p < 0.66) { a = 'day'; b = 'dusk'; k = sm(0.56, 0.66, p); }
  else if (p < 0.74) { a = 'dusk'; b = 'night'; k = sm(0.66, 0.74, p); night = k; }
  else if (p < 0.86) { a = b = 'night'; night = 1; }
  else if (p < 0.93) { a = 'night'; b = 'dusk'; k = sm(0.86, 0.93, p); night = 1 - k; }
  else { a = 'dusk'; b = 'day'; k = sm(0.93, 1, p); }
  const key = `${a}${b}${k.toFixed(3)}`;
  if (key !== lastMood) { H.mixMood(a, b, k); lastMood = key; }
  life.setNight(night);
  return { p, night };
}
H.onStep((t, dt) => {
  if (S.playing && !S.ended) S.st += dt * S.speed;
  const st = S.st, sdt = S.playing ? dt * S.speed : 0;
  runJobs(st < OPEN ? 1 : Math.min(NE - 1, eraAt(st + DUR * 0.12)), 7);
  due(st);
  const e = st < OPEN ? 0 : eraAt(st);
  if (e !== S.era && st >= OPEN) { S.era = e; note(`进入${ERAS[e]}，${NAMES[e]}开始兴建`, true); }
  while (S.techK < TECH.length && TECH[S.techK][1] <= yearAt(st)) { note(`${NAMES[eraAt(st)]}发明了「${TECH[S.techK][0]}」`); S.techK++; }
  if (st >= TOTAL && !S.ended) { S.ended = true; S.goalDist = 118; note('抵达 2025 年', true); UI.done.classList.add('on'); }
  sky(st);
  life.update(sdt, H.target);
  // 动起来的东西
  for (const s of SPIN) if (st > s.from) s.obj.rotation.z -= sdt * s.speed;
  for (const s of SHIPS) { const x = s.x0 + Math.sin(st * 0.06 * s.sp + s.k) * 7; s.h.group.position.x = x; s.h.group.position.z = s.z0 + Math.sin(st * 0.11 + s.k) * 1.2; s.h.group.position.y = Math.sin(st * 1.4 + s.k) * 0.06; s.h.group.rotation.z = Math.sin(st * 1.1 + s.k) * 0.04; s.h.pivot.scale.x = Math.cos(st * 0.06 * s.sp + s.k) * s.sp > 0 ? 1 : -1; }
  if (TRAIN && st > T0(7)) { TRAIN.u = (TRAIN.u + sdt * 6) % (H.bounds.x1 - RAIL0 + 20); const x = RAIL0 - 10 + TRAIN.u; TRAIN.h.group.position.set(x, 0.02, railZ(x)); }
  const ca = EX(8) - 16, cb = H.bounds.x1 - 4;
  for (const c of CARS) { if (st < T0(8)) continue; c.u = (c.u + sdt * c.sp / (cb - ca)) % 1; const x = c.dir > 0 ? ca + c.u * (cb - ca) : cb - c.u * (cb - ca), z = roadZ(x) + c.dir * 0.95; c.h.group.position.set(x, 0.02, z); c.h.pivot.scale.x = c.dir; }
  if (ROCKET && st > TOTAL - 3) { const k = st - (TOTAL - 3); ROCKET.flame.visible = true; ROCKET.h.group.position.y = Math.max(0, k - 0.6) ** 2 * 1.8; ROCKET.flame.scale.setScalar(0.9 + Math.sin(st * 30) * 0.1); }
  else if (ROCKET) { ROCKET.flame.visible = false; ROCKET.h.group.position.y = 0; }
  ui(st);
});
H.onRestart(() => { rewind(0); UI.done.classList.remove('on'); life.reset(H.target); if (TRAIN) TRAIN.u = 0; });

// ---------------------------------------------------------------- 镜头 ----------------------------------------------
H.setCameraController((t, dt, ctx) => {
  const st = S.st, e = st < OPEN ? 0 : eraAt(st);
  const goal = S.follow ? (S.ended ? EX(NE - 1) - 10 : EX(e) - 4 + eraFrac(st) * 8) : S.manualX;
  const kx = dt > 0 ? 1 - Math.exp(-dt / 0.9) : 1, kd = dt > 0 ? 1 - Math.exp(-dt / 0.6) : 1;
  S.camX += (goal - S.camX) * kx; S.dist += (S.goalDist - S.dist) * kd;
  const yaw = Math.sin(t * 0.05) * 0.05, pit = THREE.MathUtils.degToRad(46 + Math.sin(t * 0.07) * 1.2 + (S.dist - 60) * 0.03);
  const hz = Math.max(0, 1 - Math.abs(S.camX - EX(6) - 4) / 22); S.dz += ((-2 - 7 * hz) - S.dz) * kx; const dz = S.dz;
  ctx.target.set(S.camX, 1.5, dz);
  ctx.camera.position.set(S.camX + Math.sin(yaw) * Math.cos(pit) * S.dist, 1.5 + Math.sin(pit) * S.dist, dz + Math.cos(yaw) * Math.cos(pit) * S.dist);
  ctx.camera.lookAt(ctx.target);
  ctx.post.o.focusBand = 0.34 + Math.max(0, S.dist - 60) * 0.004; ctx.post.o.maxBlur = Math.max(8, 16 - Math.max(0, S.dist - 60) * 0.1);
  ctx.fitShadow(ctx.lights, ctx.target);
});

// ---------------------------------------------------------------- 界面 ----------------------------------------------
const $ = (id) => document.getElementById(id);
const UI = { year: $('year'), era: $('era'), log: $('log'), tl: $('tl'), done: $('done'), play: $('play'), follow: $('follow'), pano: $('pano') };
UI.tl.innerHTML = ERAS.map((n, i) => `<button data-e="${i}"><i></i><span>${n.replace('时代', '')}</span></button>`).join('');
let lastNote = '';
function note(text, big = false) {
  if (text === lastNote) return; lastNote = text;
  const li = document.createElement('li'); if (big) li.className = 'big';
  li.innerHTML = `<time>${fy(yearAt(S.st))}</time>${text}`; UI.log.prepend(li);
  while (UI.log.children.length > 3) UI.log.lastChild.remove();
}
let lastY = null;
function ui(st) {
  const y = yearAt(st); if (y !== lastY) { UI.year.textContent = fy(y); lastY = y; }
  const e = st < OPEN ? 0 : eraAt(st); UI.era.textContent = `${ERAS[e]} · ${NAMES[e]}`;
  [...UI.tl.children].forEach((b, i) => { const p = st >= TOTAL || i < e ? 1 : i > e ? 0 : eraFrac(st); b.querySelector('i').style.width = (st < OPEN && i === 0 ? 0 : p * 100) + '%'; b.classList.toggle('cur', i === e && !S.ended); });
}
UI.tl.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; const e = +b.dataset.e, t = T0(e) + 0.01; jump(t); UI.log.innerHTML = ''; note(`翻到${ERAS[e]}：${NAMES[e]}`, true); S.follow = true; S.camX = EX(e) - 4; S.goalDist = 60; UI.done.classList.remove('on'); syncButtons(); });
UI.play.addEventListener('click', () => { S.playing = !S.playing; syncButtons(); });
$('speeds').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; S.speed = +b.dataset.s; syncButtons(); });
UI.follow.addEventListener('click', () => { S.follow = true; S.goalDist = 60; syncButtons(); });
UI.pano.addEventListener('click', () => { S.goalDist = S.goalDist > 90 ? 60 : 120; syncButtons(); });
$('again').addEventListener('click', () => { rewind(0); S.follow = true; S.camX = EX(0) - 6; S.goalDist = 60; S.playing = true; UI.done.classList.remove('on'); syncButtons(); });
$('goOn').addEventListener('click', () => { UI.done.classList.remove('on'); S.goalDist = 120; });
function syncButtons() {
  UI.play.textContent = S.playing ? '暂停' : '继续'; UI.follow.classList.toggle('on', S.follow); UI.pano.classList.toggle('on', S.goalDist > 90);
  [...$('speeds').children].forEach((b) => b.classList.toggle('on', +b.dataset.s === S.speed));
}
syncButtons();
// 拖动平移、滚轮缩放
const cv = H.renderer.domElement; let drag = null;
cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX }; });
addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x; drag.x = e.clientX; if (Math.abs(dx) > 0 && S.follow) { S.follow = false; S.manualX = S.camX; syncButtons(); } S.manualX = Math.max(H.bounds.x0 + 20, Math.min(H.bounds.x1 - 20, S.manualX - dx * S.dist * 0.0016)); });
addEventListener('pointerup', () => { drag = null; });
cv.addEventListener('wheel', (e) => { e.preventDefault(); S.goalDist = Math.max(26, Math.min(140, S.goalDist * Math.exp(e.deltaY * 0.0012))); syncButtons(); }, { passive: false });
addEventListener('keydown', (e) => { if (e.code === 'Space') { S.playing = !S.playing; syncButtons(); e.preventDefault(); } });
function jump(st) { if (st < S.st) rewind(st); else S.st = st; S.era = st < OPEN ? 0 : eraAt(st); while (S.techK < TECH.length && TECH[S.techK][1] <= yearAt(st)) S.techK++; }
window.MW = { S, EX, T0, rewind, TOTAL, go: (st) => { jump(st); S.camX = EX(eraAt(st)) - 4 + eraFrac(st) * 8; } };
$('load')?.remove();
H.start();
