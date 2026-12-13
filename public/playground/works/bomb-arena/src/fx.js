// 炸弹擂台 · 特效：粒子、地面焦痕、飘字、震屏、闪白、镜头。
// 坐标都按格子算（x、y 是格子中心为 x+0.5），时间按毫秒，跟棋盘大小无关。纯画面，不影响对局。
import { SEAT_COLORS } from './palette.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const MAX_PARTS = 1400;

export function createFx() {
  return { parts: [], decals: [], texts: [], shake: 0, flash: 0, flashColor: '255,250,235', last: 0, zoom: null, pulse: 0 };
}

// p: { img|kind, x, y, vx, vy, g, drag, rot, vr, s0, s1, a0, a1, life, t0, add, color, layer }
function add(fx, p) {
  if (fx.parts.length >= MAX_PARTS) fx.parts.shift();
  fx.parts.push({ vx: 0, vy: 0, g: 0, drag: 0, rot: 0, vr: 0, a0: 1, a1: 0, layer: 'over', ...p });
}

export function updateFx(fx, now) {
  const dt = fx.last ? Math.min(0.05, (now - fx.last) / 1000) : 0;
  fx.last = now;
  for (let k = fx.parts.length - 1; k >= 0; k--) {
    const p = fx.parts[k];
    if (now - p.t0 > p.life) { fx.parts.splice(k, 1); continue; }
    if (now < p.t0) continue;
    if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; }
    p.vy += p.g * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.flutter) p.x += Math.sin((now - p.t0) / 140 + p.flutter) * dt * 0.6;
  }
  for (let k = fx.decals.length - 1; k >= 0; k--) if (now - fx.decals[k].t0 > fx.decals[k].life) fx.decals.splice(k, 1);
  for (let k = fx.texts.length - 1; k >= 0; k--) if (now - fx.texts[k].t0 > fx.texts[k].life) fx.texts.splice(k, 1);
  fx.shake *= Math.exp(-dt * 9); if (fx.shake < 0.02) fx.shake = 0;
  fx.flash *= Math.exp(-dt * 7); if (fx.flash < 0.01) fx.flash = 0;
  fx.pulse *= Math.exp(-dt * 3);
}

const FIRE = ['#fff3bf', '#ffe066', '#ffd43b', '#ffa94d', '#ff922b'];

// 一颗炸弹爆炸：tiles 是被点着的格子 [[x,y],...]，第一个是炸弹自己
export function explode(fx, e, now, big = false) {
  const cx = e.x + 0.5, cy = e.y + 0.5;
  // 中心：闪光、光晕、冲击波
  add(fx, { img: 'flash' + pick([0, 2, 4, 6, 8]), x: cx, y: cy, s0: 0.8, s1: 2.6, a0: 1, a1: 0, life: 260, t0: now, rot: rnd(0, 6.28), add: true });
  add(fx, { img: 'p_light_01', color: '#ffb347', x: cx, y: cy, s0: 2.5, s1: 4.2, a0: 0.85, a1: 0, life: 420, t0: now, add: true });
  add(fx, { img: 'p_circle_02', color: '#ffd8a8', x: cx, y: cy, s0: 0.4, s1: 2 + e.tiles.length * 0.35, a0: 0.9, a1: 0, life: 380, t0: now, add: true });
  // 每个着火的格子：一团翻滚的爆炸烟火
  for (const [x, y] of e.tiles) {
    const d = Math.abs(x - e.x) + Math.abs(y - e.y);
    const t0 = now + d * 22;
    add(fx, { img: 'boom' + ((Math.random() * 9) | 0), x: x + 0.5 + rnd(-0.08, 0.08), y: y + 0.5 + rnd(-0.08, 0.08), s0: 0.5, s1: rnd(1.25, 1.6), a0: 1, a1: 0, life: rnd(420, 560), t0, rot: rnd(0, 6.28), vr: rnd(-2, 2), vy: -0.25 });
    add(fx, { img: 'p_flame_04', color: pick(FIRE), x: x + 0.5, y: y + 0.5, s0: 0.9, s1: 1.4, a0: 0.9, a1: 0, life: 300, t0, rot: rnd(0, 6.28), add: true });
    // 余烟
    add(fx, { img: 'smoke' + pick(['00', '04', '08', '12', '16']), x: x + 0.5 + rnd(-0.2, 0.2), y: y + 0.5, vy: rnd(-0.7, -0.3), vx: rnd(-0.15, 0.15), s0: 0.5, s1: rnd(1.1, 1.5), a0: 0.55, a1: 0, life: rnd(900, 1400), t0: t0 + 220, rot: rnd(0, 6.28), vr: rnd(-0.6, 0.6), layer: 'over' });
  }
  // 火星四溅
  const n = big ? 26 : 16;
  for (let k = 0; k < n; k++) {
    const a = rnd(0, Math.PI * 2), sp = rnd(3, 9);
    add(fx, { img: 'p_star_04', color: pick(FIRE), x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2, g: 9, drag: 2.2, s0: rnd(0.25, 0.45), s1: 0.05, a0: 1, a1: 0.2, life: rnd(450, 800), t0: now, add: true });
  }
  // 焦痕
  fx.decals.push({ img: pick(['p_scorch_01', 'p_scorch_02']), x: cx, y: cy, s: rnd(1.3, 1.7), rot: rnd(0, 6.28), t0: now, life: 14000, a: 0.6 });
  for (const [x, y] of e.tiles.slice(1)) if (Math.random() < 0.45) fx.decals.push({ img: 'p_scorch_02', x: x + 0.5, y: y + 0.5, s: rnd(0.7, 1), rot: rnd(0, 6.28), t0: now, life: 9000, a: 0.35 });
  if (fx.decals.length > 140) fx.decals.splice(0, fx.decals.length - 140);
  fx.shake = Math.min(1.6, fx.shake + (big ? 0.7 : 0.45));
  fx.flash = Math.min(0.35, fx.flash + (big ? 0.16 : 0.08));
}

// 箱子被炸碎：木屑 + 尘土
export function boxBreak(fx, x, y, now) {
  const cx = x + 0.5, cy = y + 0.4;
  for (let k = 0; k < 10; k++) {
    const a = rnd(-Math.PI, 0), sp = rnd(2, 5.5);
    add(fx, { kind: 'chip', color: pick(['#c98b4f', '#a86b33', '#8a5a2b', '#e0a868']), x: cx + rnd(-0.3, 0.3), y: cy + rnd(-0.2, 0.2), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, g: 16, drag: 0.8, s0: rnd(0.1, 0.2), s1: rnd(0.08, 0.16), a0: 1, a1: 0.6, life: rnd(500, 800), t0: now + 40, rot: rnd(0, 6.28), vr: rnd(-14, 14) });
  }
  for (let k = 0; k < 3; k++) add(fx, { img: 'puff' + pick([0, 3, 6]), x: cx + rnd(-0.3, 0.3), y: cy + rnd(-0.1, 0.2), vx: rnd(-0.6, 0.6), vy: rnd(-0.6, -0.2), s0: 0.5, s1: 1.1, a0: 0.5, a1: 0, life: 650, t0: now + 60, rot: rnd(0, 6.28), tintBox: true });
}

// 捡到道具：星光一圈 + 飘字
export function pickup(fx, x, y, color, text, now) {
  const cx = x + 0.5, cy = y + 0.5;
  add(fx, { img: 'p_circle_02', color, x: cx, y: cy, s0: 0.3, s1: 1.8, a0: 1, a1: 0, life: 360, t0: now, add: true });
  add(fx, { img: 'p_light_01', color, x: cx, y: cy, s0: 1.4, s1: 2.4, a0: 0.8, a1: 0, life: 400, t0: now, add: true });
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2, sp = rnd(2, 3.5);
    add(fx, { img: 'p_star_07', color: k % 2 ? '#ffffff' : color, x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, drag: 4, s0: rnd(0.35, 0.55), s1: 0, a0: 1, a1: 0.3, life: rnd(450, 650), t0: now, add: true, rot: rnd(0, 6.28), vr: rnd(-6, 6) });
  }
  text && fx.texts.push({ text, x: cx, y: y - 0.1, color, t0: now, life: 1000, size: 0.38 });
}

// 出局：白闪、彩色碎片、鬼魂
export function death(fx, id, x, y, now) {
  const cx = x + 0.5, cy = y + 0.5, col = SEAT_COLORS[id];
  add(fx, { img: 'p_light_01', color: '#ffffff', x: cx, y: cy, s0: 2, s1: 4, a0: 1, a1: 0, life: 380, t0: now, add: true });
  add(fx, { img: 'p_circle_05', color: col, x: cx, y: cy, s0: 0.5, s1: 3.2, a0: 0.9, a1: 0, life: 500, t0: now, add: true });
  for (let k = 0; k < 22; k++) {
    const a = rnd(0, Math.PI * 2), sp = rnd(2, 7);
    add(fx, { kind: 'chip', color: k % 3 ? col : '#ffffff', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, g: 12, drag: 1.4, s0: rnd(0.1, 0.18), s1: 0.06, a0: 1, a1: 0, life: rnd(700, 1100), t0: now, rot: rnd(0, 6.28), vr: rnd(-12, 12) });
  }
  add(fx, { kind: 'ghost', id, x: cx, y: cy, vy: -1.1, s0: 0.62, s1: 0.75, a0: 0.95, a1: 0, life: 1500, t0: now + 80, layer: 'top' });
  fx.shake = Math.min(2, fx.shake + 0.9);
  fx.flash = Math.min(0.5, fx.flash + 0.22);
}

// 缩圈的墙砸下来：落地时扬尘（墙本身的下落动画在 render 里画）
export function wallLand(fx, x, y, now) {
  for (const s of [-1, 1]) add(fx, { img: 'puff' + pick([0, 3, 6]), x: x + 0.5 + s * 0.45, y: y + 0.85, vx: s * rnd(0.8, 1.4), vy: rnd(-0.3, 0), drag: 2, s0: 0.4, s1: 0.9, a0: 0.55, a1: 0, life: 600, t0: now + 240, tintDust: true });
  fx.shake = Math.min(1.2, fx.shake + 0.18);
}

// 炸弹引信上的火星（每帧按概率调）
export function fuseSpark(fx, x, y, now) {
  add(fx, { img: 'p_star_04', color: pick(FIRE), x, y, vx: rnd(-1.2, 1.2), vy: rnd(-2.2, -0.6), g: 5, s0: rnd(0.12, 0.22), s1: 0, a0: 1, a1: 0, life: rnd(200, 380), t0: now, add: true, layer: 'top' });
}

// 走路扬起的小灰
export function footDust(fx, x, y, now) {
  add(fx, { img: 'puff' + pick([0, 3, 6]), x: x + 0.5 + rnd(-0.1, 0.1), y: y + 0.82, vx: rnd(-0.3, 0.3), vy: rnd(-0.4, -0.1), s0: 0.22, s1: 0.5, a0: 0.35, a1: 0, life: 420, t0: now, tintDust: true, layer: 'under' });
}

// 礼花（胜利、观众点棋盘）
export function firework(fx, x, y, now, colors = SEAT_COLORS) {
  const col = pick(colors);
  add(fx, { img: 'p_light_01', color: col, x, y, s0: 1, s1: 2.6, a0: 0.9, a1: 0, life: 420, t0: now, add: true, layer: 'top' });
  add(fx, { img: 'p_circle_02', color: col, x, y, s0: 0.2, s1: 2.4, a0: 0.9, a1: 0, life: 420, t0: now, add: true, layer: 'top' });
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2 + rnd(-0.1, 0.1), sp = rnd(3.5, 6);
    add(fx, { img: 'p_star_04', color: k % 4 ? col : '#ffffff', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 3.5, drag: 2.6, s0: rnd(0.3, 0.45), s1: 0.04, a0: 1, a1: 0, life: rnd(800, 1200), t0: now, add: true, layer: 'top' });
  }
}

export function confetti(fx, x, y, now, n = 60) {
  for (let k = 0; k < n; k++) {
    const a = rnd(-Math.PI * 0.95, -Math.PI * 0.05), sp = rnd(4, 11);
    add(fx, { kind: 'chip', color: pick([...SEAT_COLORS, '#ffffff', '#b197fc']), x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 6, drag: 1.8, s0: rnd(0.12, 0.2), s1: rnd(0.1, 0.18), a0: 1, a1: 0.8, life: rnd(1800, 2800), t0: now + rnd(0, 200), rot: rnd(0, 6.28), vr: rnd(-10, 10), flutter: rnd(0, 6), layer: 'top' });
  }
}

export function floatText(fx, text, x, y, color, now, size = 0.42, life = 1100) {
  fx.texts.push({ text, x, y, color, t0: now, life, size });
}
