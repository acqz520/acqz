// 炸弹擂台 · 画面
// 地面、墙、箱子用 Kenney 的 CC0 素材（art/，见 art/LICENSE.txt）；角色、炸弹、火焰、道具是代码现画；粒子见 fx.js。
import { WALL, BOX, RULES, DIRS } from './engine.js';
import { IMG, tinted, stripes } from './art.js';
import { SEAT_COLORS, SEAT_DARK, SEAT_LIGHT, ITEM_STYLE } from './palette.js';
import { fuseSpark } from './fx.js';

export { SEAT_COLORS };
export const itemLabel = (t) => (ITEM_STYLE[t] ? ITEM_STYLE[t].label : t);
export const itemColor = (t) => (ITEM_STYLE[t] ? ITEM_STYLE[t].glow : '#fff');

// ---------------- 爆炸范围预测（含连锁），给危险预警和悬停提示用 ----------------
function bombIndex(g) {
  const m = new Map();
  for (const b of g.bombs) m.set(b.y * g.width + b.x, b);
  return m;
}
export function blastCells(g, b, idx = bombIndex(g)) {
  const W = g.width, out = [b.y * W + b.x];
  for (const [dx, dy] of Object.values(DIRS)) {
    for (let k = 1; k <= b.range; k++) {
      const x = b.x + dx * k, y = b.y + dy * k, i = y * W + x;
      if (g.tiles[i] === WALL) break;
      out.push(i);
      if (g.tiles[i] === BOX) break;
      const o = idx.get(i);
      if (o && o !== b) break;
    }
  }
  return out;
}
// 每格「再过几回合会着火」（没有炸弹威胁是 Infinity）
export function dangerMap(g) {
  const idx = bombIndex(g), eff = new Map(g.bombs.map((b) => [b, b.timer])), cells = new Map(g.bombs.map((b) => [b, blastCells(g, b, idx)]));
  for (let changed = true, n = 0; changed && n < 64; n++) {
    changed = false;
    for (const b of g.bombs) for (const i of cells.get(b)) {
      const o = idx.get(i);
      if (o && eff.get(o) > eff.get(b)) { eff.set(o, eff.get(b)); changed = true; }
    }
  }
  const d = new Float32Array(g.width * g.height).fill(Infinity);
  for (const b of g.bombs) for (const i of cells.get(b)) d[i] = Math.min(d[i], eff.get(b));
  return d;
}

// ---------------- 小工具 ----------------
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = (k) => 1 - (1 - k) * (1 - k);
const easeBack = (k) => { const c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function sprite(ctx, src, x, y, w, h, rot = 0) {
  if (!src) return;
  if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(src, -w / 2, -h / 2, w, h); ctx.restore(); }
  else ctx.drawImage(src, x - w / 2, y - h / 2, w, h);
}

// ---------------- 主画面 ----------------
// v: { tile, ox, oy, now, anims, fx, shrinkFx, warn, danger, hover, focus, names, winner, cam, cw, ch }
export function drawBoard(ctx, g, v) {
  const T = v.tile, W = g.width, H = g.height, now = v.now, fx = v.fx;
  ctx.save();
  // 震屏 + 镜头
  const sh = fx.shake * T * 0.1;
  ctx.translate(v.ox + (sh ? Math.sin(now * 0.091) * sh * (0.6 + Math.random() * 0.4) : 0), v.oy + (sh ? Math.cos(now * 0.077) * sh * (0.6 + Math.random() * 0.4) : 0));
  if (v.cam && v.cam.z > 1.001) {
    const scx = (W * T) / 2, scy = (H * T) / 2, k = v.cam.k;
    ctx.translate(scx, scy); ctx.scale(v.cam.z, v.cam.z);
    ctx.translate(-lerp(scx, (v.cam.x + 0.5) * T, k), -lerp(scy, (v.cam.y + 0.5) * T, k));
  }

  drawGround(ctx, W, H, T);
  // 焦痕
  for (const d of fx.decals) {
    const a = d.a * (1 - clamp01((now - d.t0 - d.life * 0.6) / (d.life * 0.4)));
    ctx.globalAlpha = a;
    sprite(ctx, tinted(d.img, '#1a120c'), d.x * T, d.y * T, d.s * T, d.s * T, d.rot);
  }
  ctx.globalAlpha = 1;
  // 危险预警：炸弹将要炸到的格子
  if (v.danger) drawDanger(ctx, g, v.danger, T, now);
  // 缩圈：将要落墙的格子
  if (v.warn) {
    const a = 0.35 + 0.25 * Math.sin(now / 90);
    for (const i of v.warn) {
      const x = (i % W) * T, y = ((i / W) | 0) * T;
      ctx.fillStyle = `rgba(255,60,60,${a * 0.5})`; ctx.fillRect(x, y, T, T);
      ctx.globalAlpha = a; ctx.fillStyle = stripes(ctx, 'rgba(255,90,90,.85)', Math.max(8, Math.round(T * 0.4))); ctx.fillRect(x, y, T, T);
      ctx.globalAlpha = 1;
    }
  }
  // 方块投影
  ctx.fillStyle = 'rgba(10,30,15,.28)';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g.tiles[y * W + x] !== 0) { roundRect(ctx, x * T + T * 0.14, y * T + T * 0.12, T, T * 0.98, T * 0.16); ctx.fill(); }
  }
  // 悬停的炸弹：预览它的爆炸范围
  if (v.hover) drawHover(ctx, g, v.hover, T, now);
  drawParts(ctx, fx, T, now, 'under');
  // 道具
  for (let i = 0; i < W * H; i++) if (g.items[i] && g.tiles[i] === 0) drawItem(ctx, g.items[i], (i % W) * T, ((i / W) | 0) * T, T, now + i * 97);
  if (g.airdrop) {   // 空投落点：转圈的虚线框 + 道具颜色
    const a = g.airdrop, c = ITEM_STYLE[a.type] ? ITEM_STYLE[a.type].glow : '#ffe066';
    ctx.save(); ctx.strokeStyle = c; ctx.lineWidth = Math.max(2, T * 0.08); ctx.setLineDash([T * 0.2, T * 0.12]); ctx.lineDashOffset = -now / 30;
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(now / 120);
    ctx.beginPath(); ctx.arc(a.x * T + T / 2, a.y * T + T / 2, T * 0.42, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  // 火焰（结束后半秒内熄灭）
  const fade = v.overAt != null ? clamp01(1 - (now - v.overAt) / 500) : 1;
  if (fade > 0) { ctx.globalAlpha = fade; drawFlames(ctx, g, T, now); ctx.globalAlpha = 1; }
  // 炸弹
  for (const b of g.bombs) drawBomb(ctx, b, T, now, fx);
  // 墙、箱子、角色：一行一行从上往下画，下一行的方块盖住上一行的人脚
  const actors = g.players.filter((p) => p.alive).map((p) => ({ p, pos: actorPos(p, v.anims[p.id], now) }));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, t = g.tiles[i];
      if (t === WALL) {
        const fall = v.shrinkFx && v.shrinkFx.get(i);
        if (fall != null) drawFalling(ctx, x * T, y * T, T, now - fall);
        else drawBlock(ctx, x === 0 || y === 0 || x === W - 1 || y === H - 1 ? 'rim' : 'wall', x * T, y * T, T);
      } else if (t === BOX) drawBlock(ctx, (x * 7 + y * 13) % 5 === 0 ? 'crate2' : 'crate', x * T, y * T, T, 0.06);
    }
    for (const a of actors) if (Math.round(a.pos.y) === y) drawBomber(ctx, a.p, a.pos, T, now, { winner: v.winner === a.p.id, focus: v.focus === a.p.id });
  }
  drawParts(ctx, fx, T, now, 'over');
  // 名牌
  if (v.names && T >= 22) for (const a of actors) if (v.winner !== a.p.id) drawNameTag(ctx, v.names[a.p.id] || '', a.p.id, a.pos, T, v.focus === a.p.id);
  drawParts(ctx, fx, T, now, 'top');
  drawTexts(ctx, fx, T, now);
  ctx.restore();

  // 屏幕空间：暗角、缩圈时的红边、闪白
  const cw = v.cw, ch = v.ch;
  const vg = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.42, cw / 2, ch / 2, Math.max(cw, ch) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, cw, ch);
  if (g.tick >= RULES.suddenDeathTick && !g.over) {
    const a = 0.22 + 0.12 * Math.sin(now / 160) + fx.pulse * 0.4;
    const rg = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.35, cw / 2, ch / 2, Math.max(cw, ch) * 0.72);
    rg.addColorStop(0, 'rgba(255,40,40,0)'); rg.addColorStop(1, `rgba(255,40,40,${a})`);
    ctx.fillStyle = rg; ctx.fillRect(0, 0, cw, ch);
  }
  if (fx.flash > 0.01) { ctx.fillStyle = `rgba(${fx.flashColor},${fx.flash})`; ctx.fillRect(0, 0, cw, ch); }
}

function actorPos(p, anim, now) {
  if (!anim || now >= anim.t0 + anim.dur) return { x: p.x, y: p.y, walking: false, k: 0 };
  const k = Math.max(0, (now - anim.t0) / anim.dur);
  return { x: anim.fx + (p.x - anim.fx) * k, y: anim.fy + (p.y - anim.fy) * k, walking: true, k };
}

// ---------------- 地面和方块 ----------------
function drawGround(ctx, W, H, T) {
  const img = IMG.grass;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (img) ctx.drawImage(img, x * T, y * T, T, T);
    else { ctx.fillStyle = '#5bb85d'; ctx.fillRect(x * T, y * T, T, T); }
    if ((x + y) % 2) { ctx.fillStyle = 'rgba(0,40,10,.09)'; ctx.fillRect(x * T, y * T, T, T); }
  }
}

const BLOCK_FALLBACK = { wall: '#9aa5b1', rim: '#7d8793', doom: '#e8594a', crate: '#c98b4f', crate2: '#c98b4f' };
function drawBlock(ctx, name, x, y, T, inset = 0, dy = 0) {
  const lift = T * (name.startsWith('crate') ? 0.08 : 0.13), p = T * inset * 0.5, img = IMG[name];
  if (img) ctx.drawImage(img, x + p, y - lift + dy + p, T - p * 2, T + lift - p * 2);
  else { ctx.fillStyle = BLOCK_FALLBACK[name]; ctx.fillRect(x + p, y - lift + dy + p, T - p * 2, T + lift - p * 2); }
}

// 缩圈的红墙从天而降
function drawFalling(ctx, x, y, T, age) {
  const k = clamp01(age / 260);
  const dy = -(1 - k * k) * T * 2.6;
  if (k < 1) {
    ctx.fillStyle = `rgba(0,0,0,${0.15 + 0.35 * k})`;
    ctx.beginPath(); ctx.ellipse(x + T / 2, y + T * 0.6, T * (0.25 + 0.3 * k), T * (0.15 + 0.2 * k), 0, 0, Math.PI * 2); ctx.fill();
  }
  // 落地后压扁回弹一下
  const sq = age > 260 && age < 420 ? Math.sin(((age - 260) / 160) * Math.PI) * 0.1 : 0;
  ctx.save();
  ctx.translate(x + T / 2, y + T);
  ctx.scale(1 + sq, 1 - sq);
  drawBlock(ctx, 'doom', -T / 2, -T, T, 0, dy);
  ctx.restore();
}

// ---------------- 危险区和悬停 ----------------
function drawDanger(ctx, g, d, T, now) {
  const W = g.width, fuse = RULES.bombFuse, pat = stripes(ctx, 'rgba(255,160,60,.9)', Math.max(8, Math.round(T * 0.36)));
  for (let i = 0; i < d.length; i++) {
    const t = d[i];
    if (t === Infinity || g.tiles[i] !== 0 || g.flames[i] > 0) continue;
    const u = 1 - clamp01((t - 1) / fuse), hot = t <= 8;
    const x = (i % W) * T, y = ((i / W) | 0) * T;
    const blink = hot ? 0.75 + 0.25 * Math.sin(now / 60) : 1;
    ctx.fillStyle = hot ? `rgba(255,70,50,${(0.18 + 0.22 * u) * blink})` : `rgba(255,170,60,${0.05 + 0.1 * u})`;
    ctx.fillRect(x, y, T, T);
    ctx.globalAlpha = hot ? (0.2 + 0.3 * u) * blink : 0.06 + 0.16 * u;
    ctx.fillStyle = pat; ctx.fillRect(x, y, T, T);
    ctx.globalAlpha = 1;
  }
}

function drawHover(ctx, g, h, T, now) {
  const W = g.width, i = h.y * W + h.x;
  const b = g.bombs.find((q) => q.x === h.x && q.y === h.y);
  if (b) {
    const col = (SEAT_COLORS[b.owner] || '#ff3b3b');
    ctx.fillStyle = col; ctx.globalAlpha = 0.28;
    for (const c of blastCells(g, b)) { roundRect(ctx, (c % W) * T + 2, ((c / W) | 0) * T + 2, T - 4, T - 4, T * 0.15); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  if (g.tiles[i] === WALL) return;
  const a = 0.6 + 0.3 * Math.sin(now / 150);
  ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = Math.max(2, T * 0.06);
  ctx.setLineDash([T * 0.18, T * 0.12]); ctx.lineDashOffset = -now / 40;
  roundRect(ctx, h.x * T + 2, h.y * T + 2, T - 4, T - 4, T * 0.16); ctx.stroke();
  ctx.setLineDash([]);
}

// ---------------- 道具 ----------------
function drawItem(ctx, type, x, y, T, t) {
  const s = ITEM_STYLE[type], cx = x + T / 2, bob = Math.sin(t / 260) * T * 0.06, cy = y + T * 0.46 + bob, r = T * 0.3;
  // 地上的光晕
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.5 + 0.2 * Math.sin(t / 200);
  sprite(ctx, tinted('p_light_01', s.glow), cx, y + T * 0.55, T * 1.5, T * 1.5);
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath(); ctx.ellipse(cx, y + T * 0.86, r * (0.85 - bob / T), r * 0.24, 0, 0, Math.PI * 2); ctx.fill();
  // 徽章
  const g = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.5, r * 0.1, cx, cy, r * 1.1);
  g.addColorStop(0, s.hi); g.addColorStop(0.55, s.bg); g.addColorStop(1, '#141826');
  ctx.fillStyle = g;
  roundRect(ctx, cx - r, cy - r, r * 2, r * 2, r * 0.55); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(1.5, T * 0.05);
  roundRect(ctx, cx - r, cy - r, r * 2, r * 2, r * 0.55); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.ellipse(cx - r * 0.25, cy - r * 0.6, r * 0.55, r * 0.18, -0.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
  const ir = r * 0.95;
  if (type === 'bomb') {
    ctx.beginPath(); ctx.arc(cx - ir * 0.08, cy + ir * 0.12, ir * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(1, T * 0.04);
    ctx.beginPath(); ctx.moveTo(cx + ir * 0.18, cy - ir * 0.22); ctx.quadraticCurveTo(cx + ir * 0.4, cy - ir * 0.6, cx + ir * 0.55, cy - ir * 0.5); ctx.stroke();
  } else if (type === 'fire') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - ir * 0.62);
    ctx.bezierCurveTo(cx + ir * 0.62, cy - ir * 0.1, cx + ir * 0.45, cy + ir * 0.55, cx, cy + ir * 0.55);
    ctx.bezierCurveTo(cx - ir * 0.45, cy + ir * 0.55, cx - ir * 0.55, cy, cx - ir * 0.12, cy - ir * 0.25);
    ctx.quadraticCurveTo(cx - ir * 0.05, cy, cx, cy - ir * 0.62);
    ctx.fill();
  } else if (type === 'kick' || type === 'pierce' || type === 'shield' || type === 'remote') {
    ctx.font = `${Math.round(ir * 1.05)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText({ kick: '🦶', pierce: '⚡', shield: '🛡️', remote: '📡' }[type], cx, cy + ir * 0.06);
  } else {
    ctx.beginPath();
    ctx.moveTo(cx + ir * 0.12, cy - ir * 0.62); ctx.lineTo(cx - ir * 0.38, cy + ir * 0.08); ctx.lineTo(cx - ir * 0.02, cy + ir * 0.08);
    ctx.lineTo(cx - ir * 0.14, cy + ir * 0.62); ctx.lineTo(cx + ir * 0.38, cy - ir * 0.1); ctx.lineTo(cx + ir * 0.02, cy - ir * 0.1);
    ctx.closePath(); ctx.fill();
  }
  // 一闪一闪的星
  const ph = (t / 900) % 1;
  if (ph < 0.35) {
    const k = ph / 0.35;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.sin(k * Math.PI);
    sprite(ctx, tinted('p_star_07', '#ffffff'), cx + r * 0.7, cy - r * 0.7, T * 0.5, T * 0.5, k * 2);
    ctx.restore();
  }
}

// ---------------- 火焰：相邻着火的格子连成十字火柱 ----------------
function drawFlames(ctx, g, T, now) {
  const W = g.width, H = g.height, F = g.flames, on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && F[y * W + x] > 0;
  const list = [];
  for (let i = 0; i < W * H; i++) if (F[i] > 0) list.push(i);
  if (!list.length) return;
  // 外圈光晕（叠加）
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const glow = tinted('p_light_01', '#ff5a14');
  const base = ctx.globalAlpha;
  for (const i of list) {
    const k = F[i] / RULES.flameTicks;
    ctx.globalAlpha = 0.38 * k * base;
    sprite(ctx, glow, (i % W + 0.5) * T, (((i / W) | 0) + 0.5) * T, T * 2.1, T * 2.1);
  }
  ctx.restore();
  // 三层火柱：橙、黄、白
  const layers = [['#d9480f', 1], ['#ff8c1a', 0.8], ['#ffd43b', 0.52], ['#fffbe6', 0.24]];
  for (const [col, w] of layers) {
    ctx.fillStyle = col; ctx.strokeStyle = col;
    for (const i of list) {
      const x = i % W, y = (i / W) | 0, k = F[i] / RULES.flameTicks;
      const fl = 0.85 + 0.15 * Math.sin(now / 35 + i * 1.7);
      const th = T * (0.34 + 0.56 * k) * fl * w, cx = (x + 0.5) * T, cy = (y + 0.5) * T;
      const L = on(x - 1, y), R = on(x + 1, y), U = on(x, y - 1), D = on(x, y + 1);
      ctx.lineWidth = th; ctx.lineCap = 'butt';
      if (L || R) { ctx.beginPath(); ctx.moveTo(L ? x * T : cx, cy); ctx.lineTo(R ? (x + 1) * T : cx, cy); ctx.stroke(); }
      if (U || D) { ctx.beginPath(); ctx.moveTo(cx, U ? y * T : cy); ctx.lineTo(cx, D ? (y + 1) * T : cy); ctx.stroke(); }
      // 端头和中心是圆的
      const ends = (!L && R) || (L && !R) || (!U && D) || (U && !D) || (!L && !R && !U && !D) || ((L || R) && (U || D));
      if (ends) { ctx.beginPath(); ctx.arc(cx, cy, th * (((L || R) && (U || D)) ? 0.72 : 0.5), 0, Math.PI * 2); ctx.fill(); }
    }
  }
}

// ---------------- 炸弹 ----------------
function drawBomb(ctx, b, T, now, fx) {
  const cx = (b.x + 0.5) * T, base = (b.y + 0.86) * T;
  const left = Math.min(1, b.timer / RULES.bombFuse), urgency = 1 - left;
  const freq = 150 - urgency * 115;
  const wob = Math.sin(now / freq);
  const r = T * 0.32 * (1 + 0.06 * wob + (b.timer < 8 ? 0.06 : 0));
  const cy = base - r * 1.02;
  // 影子 + 主人颜色的倒计时圈
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(cx, base, r * 0.95, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = Math.max(2, T * 0.07);
  ctx.beginPath(); ctx.ellipse(cx, base, r * 1.25, r * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = (SEAT_COLORS[b.owner] || '#ff3b3b'); ctx.lineWidth = Math.max(1.5, T * 0.05);
  ctx.beginPath(); ctx.ellipse(cx, base, r * 1.25, r * 0.45, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
  // 快炸了：红光
  if (b.timer < 10) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (0.4 + 0.4 * Math.sin(now / 45)) * (1 - b.timer / 10);
    sprite(ctx, tinted('p_light_01', '#ff3b30'), cx, cy, T * 1.8, T * 1.8);
    ctx.restore();
  }
  // 球体（压扁拉伸）
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 + 0.05 * wob, 1 - 0.05 * wob);
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.08, 0, 0, r);
  const hot = b.timer < 8 && Math.floor(now / 80) % 2;
  g.addColorStop(0, hot ? '#ffb3b3' : '#6b7385'); g.addColorStop(0.6, hot ? '#c92a2a' : '#262b38'); g.addColorStop(1, '#0b0d12');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  // 主人颜色的腰带
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = (SEAT_COLORS[b.owner] || '#ff3b3b'); ctx.globalAlpha = 0.85;
  ctx.beginPath(); ctx.ellipse(0, r * 0.18, r * 1.1, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ctx.beginPath(); ctx.ellipse(-r * 0.38, -r * 0.42, r * 0.22, r * 0.13, -0.6, 0, Math.PI * 2); ctx.fill();
  // 引信座 + 越烧越短的引信
  ctx.fillStyle = '#3a4050';
  roundRect(ctx, r * 0.18, -r * 1.12, r * 0.44, r * 0.32, r * 0.08); ctx.fill();
  ctx.restore();
  const fl = 0.25 + 0.75 * left;
  const sx = cx + r * 0.42, sy = cy - r * 1.05;
  const ex = sx + r * 0.55 * fl, ey = sy - r * 0.55 * fl;
  ctx.strokeStyle = '#d9b07a'; ctx.lineWidth = Math.max(1.2, T * 0.04); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(sx + r * 0.05, ey, ex, ey); ctx.stroke();
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  sprite(ctx, tinted('p_light_01', '#ffb347'), ex, ey, T * 0.7, T * 0.7);
  sprite(ctx, tinted('p_star_04', '#fff3bf'), ex, ey, T * (0.4 + 0.15 * Math.random()), T * (0.4 + 0.15 * Math.random()), now / 90);
  ctx.restore();
  if (fx && Math.random() < 0.35) fuseSpark(fx, ex / T, ey / T, now);
}

// ---------------- 角色：圆滚滚的小炸弹兵（原创造型） ----------------
const DIRV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
function drawBomber(ctx, p, pos, T, now, o) {
  const cx = (pos.x + 0.5) * T, foot = (pos.y + 0.84) * T, r = T * 0.32;
  const col = SEAT_COLORS[p.id], dark = SEAT_DARK[p.id], light = SEAT_LIGHT[p.id];
  const [lx, ly] = DIRV[p.dir] || [0, 1];
  let hop = pos.walking ? Math.abs(Math.sin(pos.k * Math.PI)) * T * 0.1 : 0;
  let sy = 1 + (pos.walking ? 0 : Math.sin(now / 320 + p.id * 1.7) * 0.03);
  if (o.winner) { const w = Math.abs(Math.sin(now / 170)); hop = w * T * 0.32; sy = 1 + (w < 0.2 ? -0.12 : 0.06); }
  const sx = 2 - sy, tilt = pos.walking ? lx * 0.14 : 0;
  // 影子
  ctx.fillStyle = 'rgba(0,0,0,.32)';
  ctx.beginPath(); ctx.ellipse(cx, foot - T * 0.02, r * 0.9 * (1 - hop / T * 0.8), r * 0.26, 0, 0, Math.PI * 2); ctx.fill();
  // 护盾（蓝圈）、破盾后的无敌（金圈闪烁）
  if (p.shield || p.guard > 0) {
    ctx.strokeStyle = p.shield ? '#74c0fc' : '#ffd43b'; ctx.globalAlpha = p.shield ? 0.8 : 0.5 + 0.4 * Math.sin(now / 40); ctx.lineWidth = Math.max(2, T * 0.06);
    ctx.beginPath(); ctx.arc(cx, foot - T * 0.4, T * 0.52, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // 被选中：脚下光圈
  if (o.focus) {
    const a = 0.6 + 0.4 * Math.sin(now / 120);
    ctx.strokeStyle = col; ctx.globalAlpha = a; ctx.lineWidth = Math.max(2, T * 0.07);
    ctx.beginPath(); ctx.ellipse(cx, foot - T * 0.02, r * 1.35, r * 0.48, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.save();
  ctx.translate(cx, foot - hop); ctx.rotate(tilt); ctx.scale(sx, sy);
  const step = pos.walking ? Math.sin(pos.k * Math.PI * 2) : 0;
  // 脚
  ctx.fillStyle = '#1d2230';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * r * 0.42 + lx * r * 0.1, -r * 0.13 - Math.max(0, s * step) * r * 0.25, r * 0.3, r * 0.2, 0, 0, Math.PI * 2); ctx.fill(); }
  // 手
  ctx.fillStyle = dark;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * r * 0.98, -r * 0.85 + s * step * r * 0.18, r * 0.2, 0, Math.PI * 2); ctx.fill(); }
  // 身体
  const by = -r * 1.08;
  const g = ctx.createRadialGradient(-r * 0.4, by - r * 0.45, r * 0.1, 0, by, r * 1.15);
  g.addColorStop(0, light); g.addColorStop(0.35, col); g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, by, r, r * 0.98, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(15,18,28,.55)'; ctx.lineWidth = Math.max(1, T * 0.035); ctx.stroke();
  // 头盔上的一道
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = Math.max(1, T * 0.04);
  ctx.beginPath(); ctx.arc(0, by, r * 0.8, Math.PI * 1.15, Math.PI * 1.45); ctx.stroke();
  if (ly < 0) {
    // 背面：散热格栅
    ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = Math.max(1, T * 0.03);
    for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(-r * 0.3, by + k * r * 0.2); ctx.lineTo(r * 0.3, by + k * r * 0.2); ctx.stroke(); }
  } else {
    // 面罩 + 眼睛（会眨眼）
    const vx = lx * r * 0.24, vy = by - r * 0.02;
    ctx.fillStyle = '#161a26';
    roundRect(ctx, vx - r * 0.66, vy - r * 0.36, r * 1.32, r * 0.7, r * 0.34); ctx.fill();
    const blink = (now + p.id * 997) % 3400 < 110;
    ctx.fillStyle = '#ffffff';
    for (const s of [-1, 1]) {
      const ex = vx + s * r * 0.27 + lx * r * 0.06, eh = blink ? r * 0.06 : r * 0.36;
      roundRect(ctx, ex - r * 0.1, vy - eh / 2, r * 0.2, eh, r * 0.1); ctx.fill();
    }
    if (!blink) {
      ctx.fillStyle = light;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(vx + s * r * 0.27 + lx * r * 0.09, vy - r * 0.08, r * 0.05, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  // 天线
  ctx.strokeStyle = '#1d2230'; ctx.lineWidth = Math.max(1, T * 0.04); ctx.lineCap = 'round';
  const ax = r * 0.18, ay = by - r * 0.95, sway = Math.sin(now / 200 + p.id) * r * 0.12 - lx * r * 0.2 * (pos.walking ? 1 : 0);
  ctx.beginPath(); ctx.moveTo(ax * 0.3, by - r * 0.92); ctx.quadraticCurveTo(ax, ay - r * 0.2, ax + sway, ay - r * 0.42); ctx.stroke();
  ctx.restore();
  // 天线球（叠加发光，不跟着缩放）
  const tipx = cx + (r * 0.18 + Math.sin(now / 200 + p.id) * r * 0.12) * sx, tipy = foot - hop + (by - r * 0.95 - r * 0.42) * sy;
  ctx.fillStyle = light;
  ctx.beginPath(); ctx.arc(tipx, tipy, r * 0.13, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6 + 0.3 * Math.sin(now / 150 + p.id);
  sprite(ctx, tinted('p_light_01', col), tipx, tipy, T * 0.6, T * 0.6);
  ctx.restore();
  if (o.winner) drawCrown(ctx, cx, foot - hop - r * 2.55, r);
}

function drawCrown(ctx, cx, cy, r) {
  const w = r * 1.1, h = r * 0.7;
  ctx.fillStyle = '#ffd43b'; ctx.strokeStyle = '#a86b00'; ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, cy + h / 2); ctx.lineTo(cx - w / 2, cy - h / 3); ctx.lineTo(cx - w / 4, cy + h / 8);
  ctx.lineTo(cx, cy - h / 2); ctx.lineTo(cx + w / 4, cy + h / 8); ctx.lineTo(cx + w / 2, cy - h / 3); ctx.lineTo(cx + w / 2, cy + h / 2);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ff6b6b';
  ctx.beginPath(); ctx.arc(cx, cy + h * 0.15, r * 0.1, 0, Math.PI * 2); ctx.fill();
}

function drawNameTag(ctx, name, id, pos, T, focus) {
  if (!name) return;
  const cx = (pos.x + 0.5) * T, y = (pos.y - 0.42) * T;
  const fs = Math.max(10, Math.round(T * 0.26));
  ctx.font = `700 ${fs}px -apple-system,"PingFang SC",system-ui,sans-serif`;
  const label = name.length > 8 ? name.slice(0, 7) + '…' : name;
  const w = ctx.measureText(label).width + fs * 0.9, h = fs * 1.35;
  ctx.globalAlpha = focus ? 1 : 0.82;
  ctx.fillStyle = 'rgba(14,17,26,.78)';
  roundRect(ctx, cx - w / 2, y - h / 2, w, h, h / 2); ctx.fill();
  ctx.fillStyle = SEAT_COLORS[id];
  roundRect(ctx, cx - w / 2, y + h / 2 - Math.max(2, fs * 0.16), w, Math.max(2, fs * 0.16), 1); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, y + 0.5);
  ctx.globalAlpha = 1;
}

// ---------------- 粒子 ----------------
function drawParts(ctx, fx, T, now, layer) {
  for (const p of fx.parts) {
    if (p.layer !== layer || now < p.t0) continue;
    const q = clamp01((now - p.t0) / p.life);
    const s = lerp(p.s0, p.s1, easeOut(q)) * T, a = lerp(p.a0, p.a1, q);
    if (a <= 0.01 || s <= 0.2) continue;
    ctx.globalAlpha = a;
    if (p.add) ctx.globalCompositeOperation = 'lighter';
    const x = p.x * T, y = p.y * T;
    if (p.kind === 'chip') {
      ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot);
      ctx.fillStyle = p.color; ctx.fillRect(-s / 2, -s * 0.3, s, s * 0.6);
      ctx.restore();
    } else if (p.kind === 'ghost') {
      drawGhost(ctx, p.id, x + Math.sin((now - p.t0) / 160) * T * 0.12, y, s);
    } else {
      sprite(ctx, p.color ? tinted(p.img, p.color) : IMG[p.img], x, y, s, s, p.rot);
    }
    if (p.add) ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalAlpha = 1;
}

function drawGhost(ctx, id, cx, cy, size) {
  const r = size * 0.5;
  ctx.fillStyle = SEAT_LIGHT[id];
  ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, 0); ctx.lineTo(cx + r, cy + r);
  for (let s = 0; s < 4; s++) ctx.lineTo(cx + r - (s + 0.5) * r / 2, cy + r * (s % 2 ? 1 : 0.7));
  ctx.lineTo(cx - r, cy + r); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = SEAT_DARK[id]; ctx.lineWidth = Math.max(1.5, r * 0.12);
  ctx.stroke();
  ctx.strokeStyle = '#111';
  for (const s of [-1, 1]) {
    const ex = cx + s * r * 0.38, ey = cy - r * 0.1, d = r * 0.14;
    ctx.beginPath(); ctx.moveTo(ex - d, ey - d); ctx.lineTo(ex + d, ey + d); ctx.moveTo(ex + d, ey - d); ctx.lineTo(ex - d, ey + d); ctx.stroke();
  }
}

function drawTexts(ctx, fx, T, now) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const t of fx.texts) {
    const q = clamp01((now - t.t0) / t.life);
    const pop = q < 0.18 ? easeBack(q / 0.18) : 1;
    const fs = Math.round(T * t.size * pop);
    if (fs < 2) continue;
    ctx.globalAlpha = q > 0.7 ? 1 - (q - 0.7) / 0.3 : 1;
    ctx.font = `900 ${fs}px -apple-system,"PingFang SC",system-ui,sans-serif`;
    const x = t.x * T, y = t.y * T - easeOut(q) * T * 0.7;
    ctx.strokeStyle = 'rgba(12,14,22,.85)'; ctx.lineWidth = Math.max(2, fs * 0.22);
    ctx.strokeText(t.text, x, y);
    ctx.fillStyle = t.color; ctx.fillText(t.text, x, y);
  }
  ctx.globalAlpha = 1;
}
