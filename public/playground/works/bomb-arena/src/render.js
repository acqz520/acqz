// 炸弹擂台 · 画面（Canvas 2D 现画，没有图片素材）
import { WALL, BOX, RULES } from './engine.js';

export const SEAT_COLORS = ['#ff6b6b', '#4dabf7', '#69db7c', '#ffd43b'];
export const SEAT_DARK = ['#c92a2a', '#1864ab', '#2b8a3e', '#e67700'];
const ITEM_STYLE = {
  bomb: { bg: '#364fc7', ring: '#91a7ff', label: '炸弹+1' },
  fire: { bg: '#d9480f', ring: '#ffc078', label: '火力+1' },
  speed: { bg: '#2b8a3e', ring: '#8ce99a', label: '速度+1' },
};

// view: { tile, ox, oy, now, anims, fx, deadFx, shrinkSet, warn }
export function drawBoard(ctx, g, v) {
  const T = v.tile, W = g.width, H = g.height, now = v.now;
  ctx.save();
  ctx.translate(v.ox + (v.shake ? (Math.random() - 0.5) * v.shake : 0), v.oy + (v.shake ? (Math.random() - 0.5) * v.shake : 0));

  // 地面
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    ctx.fillStyle = (x + y) % 2 ? '#1d2833' : '#212e3a';
    ctx.fillRect(x * T, y * T, T, T);
  }
  // 将要落墙的格子闪红
  if (v.warn) {
    const a = 0.18 + 0.16 * Math.sin(now / 110);
    ctx.fillStyle = `rgba(255,70,70,${a})`;
    for (const i of v.warn) ctx.fillRect((i % W) * T, ((i / W) | 0) * T, T, T);
  }
  // 方块投影
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = g.tiles[y * W + x];
    if (t !== 0) ctx.fillRect(x * T + T * 0.12, y * T + T * 0.18, T, T);
  }
  // 道具
  for (let i = 0; i < W * H; i++) if (g.items[i]) drawItem(ctx, g.items[i], (i % W) * T, ((i / W) | 0) * T, T, now + i * 97);
  // 火焰（叠加发光）
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < W * H; i++) {
    const f = g.flames[i];
    if (f > 0) drawFlame(ctx, (i % W) * T, ((i / W) | 0) * T, T, f / RULES.flameTicks, now + i * 31);
  }
  ctx.restore();
  // 炸弹
  for (const b of g.bombs) drawBomb(ctx, b, T, now);
  // 墙和箱子：按行从上往下画，下面一行的方块盖住上面的人脚
  const actors = g.players.filter((p) => p.alive).map((p) => ({ p, pos: actorPos(p, v.anims[p.id], now) }));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, t = g.tiles[i];
      if (t === WALL) drawWall(ctx, x * T, y * T, T, v.shrinkSet && v.shrinkSet.has(i) ? v.shrinkSet.get(i) : null, now);
      else if (t === BOX) drawBox(ctx, x * T, y * T, T);
    }
    for (const a of actors) if (Math.round(a.pos.y) === y) drawBomber(ctx, a.p, a.pos, T, now, v.anims[a.p.id]);
  }
  // 箱子碎片、爆炸闪光、捡道具的字、出局的鬼魂
  drawFx(ctx, v.fx, T, now);
  ctx.restore();
}

function actorPos(p, anim, now) {
  if (!anim || now >= anim.t0 + anim.dur) return { x: p.x, y: p.y, walking: false };
  const k = Math.max(0, (now - anim.t0) / anim.dur);
  return { x: anim.fx + (p.x - anim.fx) * k, y: anim.fy + (p.y - anim.fy) * k, walking: true, k };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawWall(ctx, x, y, T, fall, now) {
  let dy = 0, red = false;
  if (fall) { red = true; const k = Math.min(1, (now - fall) / 260); dy = -(1 - k * k) * T * 1.4; }
  const lift = T * 0.16;
  ctx.fillStyle = red ? '#5c2f35' : '#3b4556';
  ctx.fillRect(x, y + dy - lift + T * 0.02, T, T + lift * 0.4);
  ctx.fillStyle = red ? '#8a414a' : '#5d6b80';
  ctx.fillRect(x, y + dy - lift, T, T * 0.86);
  ctx.fillStyle = red ? 'rgba(255,190,190,.18)' : 'rgba(255,255,255,.1)';
  ctx.fillRect(x, y + dy - lift, T, T * 0.08);
  ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = Math.max(1, T * 0.03);
  ctx.beginPath();
  ctx.moveTo(x, y + dy - lift + T * 0.43); ctx.lineTo(x + T, y + dy - lift + T * 0.43);
  ctx.moveTo(x + T * 0.5, y + dy - lift); ctx.lineTo(x + T * 0.5, y + dy - lift + T * 0.43);
  ctx.moveTo(x + T * 0.25, y + dy - lift + T * 0.43); ctx.lineTo(x + T * 0.25, y + dy - lift + T * 0.86);
  ctx.moveTo(x + T * 0.75, y + dy - lift + T * 0.43); ctx.lineTo(x + T * 0.75, y + dy - lift + T * 0.86);
  ctx.stroke();
}

function drawBox(ctx, x, y, T) {
  const p = T * 0.06, lift = T * 0.12, w = T - p * 2;
  ctx.fillStyle = '#8a5a2b';
  roundRect(ctx, x + p, y + p - lift, w, w + lift * 0.6, T * 0.08); ctx.fill();
  ctx.fillStyle = '#c98b4f';
  roundRect(ctx, x + p, y + p - lift, w, w * 0.9, T * 0.08); ctx.fill();
  ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = Math.max(1.5, T * 0.07);
  const ix = x + p + T * 0.14, iy = y + p - lift + T * 0.14, iw = w - T * 0.28, ih = w * 0.9 - T * 0.28;
  ctx.strokeRect(ix, iy, iw, ih);
  ctx.beginPath(); ctx.moveTo(ix, iy); ctx.lineTo(ix + iw, iy + ih); ctx.stroke();
  ctx.fillStyle = 'rgba(255,235,200,.25)';
  ctx.fillRect(x + p + T * 0.06, y + p - lift + T * 0.03, w - T * 0.12, T * 0.05);
}

function drawItem(ctx, type, x, y, T, t) {
  const s = ITEM_STYLE[type], cx = x + T / 2, cy = y + T / 2 + Math.sin(t / 260) * T * 0.05, r = T * 0.32;
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.ellipse(cx, y + T * 0.84, r * 0.8, r * 0.25, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = s.bg; ctx.strokeStyle = s.ring; ctx.lineWidth = Math.max(1.5, T * 0.06);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
  if (type === 'bomb') {
    ctx.beginPath(); ctx.arc(cx - r * 0.08, cy + r * 0.12, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(1, T * 0.04);
    ctx.beginPath(); ctx.moveTo(cx + r * 0.18, cy - r * 0.22); ctx.quadraticCurveTo(cx + r * 0.4, cy - r * 0.6, cx + r * 0.55, cy - r * 0.5); ctx.stroke();
  } else if (type === 'fire') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.62);
    ctx.bezierCurveTo(cx + r * 0.62, cy - r * 0.1, cx + r * 0.45, cy + r * 0.55, cx, cy + r * 0.55);
    ctx.bezierCurveTo(cx - r * 0.45, cy + r * 0.55, cx - r * 0.55, cy, cx - r * 0.12, cy - r * 0.25);
    ctx.quadraticCurveTo(cx - r * 0.05, cy, cx, cy - r * 0.62);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.12, cy - r * 0.62); ctx.lineTo(cx - r * 0.38, cy + r * 0.08); ctx.lineTo(cx - r * 0.02, cy + r * 0.08);
    ctx.lineTo(cx - r * 0.14, cy + r * 0.62); ctx.lineTo(cx + r * 0.38, cy - r * 0.1); ctx.lineTo(cx + r * 0.02, cy - r * 0.1);
    ctx.closePath(); ctx.fill();
  }
}

function drawFlame(ctx, x, y, T, k, t) {
  const cx = x + T / 2, cy = y + T / 2, flick = 0.9 + 0.1 * Math.sin(t / 37);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, T * 0.75 * flick);
  g.addColorStop(0, `rgba(255,255,230,${0.95 * k})`);
  g.addColorStop(0.35, `rgba(255,212,59,${0.85 * k})`);
  g.addColorStop(0.7, `rgba(255,107,26,${0.6 * k})`);
  g.addColorStop(1, 'rgba(255,60,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - T * 0.25, y - T * 0.25, T * 1.5, T * 1.5);
}

function drawBomb(ctx, b, T, now) {
  const cx = b.x * T + T / 2, cy = b.y * T + T / 2 + T * 0.04;
  const urgency = 1 - b.timer / RULES.bombFuse;
  const pulse = 1 + 0.07 * Math.sin(now / (160 - urgency * 120));
  const r = T * 0.33 * pulse;
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(cx, b.y * T + T * 0.86, r * 0.95, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = SEAT_COLORS[b.owner]; ctx.lineWidth = Math.max(1.5, T * 0.05);
  ctx.beginPath(); ctx.ellipse(cx, b.y * T + T * 0.86, r * 1.05, r * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  g.addColorStop(0, b.timer < 8 && Math.floor(now / 90) % 2 ? '#ff8787' : '#5c6370');
  g.addColorStop(1, '#0d0f14');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b2f38';
  ctx.fillRect(cx + r * 0.25, cy - r * 1.05, r * 0.38, r * 0.3);
  ctx.strokeStyle = '#c9a26b'; ctx.lineWidth = Math.max(1, T * 0.035);
  const fx = cx + r * 0.75, fy = cy - r * 1.35;
  ctx.beginPath(); ctx.moveTo(cx + r * 0.44, cy - r * 1.0); ctx.quadraticCurveTo(cx + r * 0.5, fy, fx, fy); ctx.stroke();
  const sp = T * (0.08 + 0.05 * Math.random());
  ctx.fillStyle = Math.random() < 0.5 ? '#ffe066' : '#ff922b';
  ctx.beginPath(); ctx.arc(fx, fy, sp, 0, Math.PI * 2); ctx.fill();
}

function drawBomber(ctx, p, pos, T, now, anim) {
  const cx = pos.x * T + T / 2;
  const bob = pos.walking ? Math.abs(Math.sin(pos.k * Math.PI)) * T * 0.08 : Math.sin(now / 300 + p.id) * T * 0.015;
  const cy = pos.y * T + T * 0.48 - bob, r = T * 0.33;
  const col = SEAT_COLORS[p.id], dark = SEAT_DARK[p.id];
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(cx, pos.y * T + T * 0.86, r * 0.85, r * 0.28, 0, 0, Math.PI * 2); ctx.fill();
  // 脚
  const step = pos.walking ? Math.sin(pos.k * Math.PI * 2) * r * 0.25 : 0;
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.ellipse(cx - r * 0.42, cy + r * 0.92 + step * 0.3, r * 0.3, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + r * 0.42, cy + r * 0.92 - step * 0.3, r * 0.3, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  // 身体
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.45, r * 0.1, cx, cy, r * 1.1);
  g.addColorStop(0, '#fff'); g.addColorStop(0.25, col); g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  // 头顶的小引信
  ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1, T * 0.04);
  ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.quadraticCurveTo(cx + r * 0.1, cy - r * 1.35, cx + r * 0.35, cy - r * 1.4); ctx.stroke();
  ctx.fillStyle = '#ffe066';
  ctx.beginPath(); ctx.arc(cx + r * 0.38, cy - r * 1.42, r * (0.14 + 0.04 * Math.sin(now / 80 + p.id)), 0, Math.PI * 2); ctx.fill();
  // 眼睛朝移动方向看
  const [lx, ly] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[p.dir] || [0, 1];
  for (const s of [-1, 1]) {
    const ex = cx + s * r * 0.36 + lx * r * 0.18, ey = cy - r * 0.08 + ly * r * 0.14;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.22, r * 0.28, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(ex + lx * r * 0.08, ey + ly * r * 0.1, r * 0.11, 0, Math.PI * 2); ctx.fill();
  }
  // 座位号
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.font = `700 ${Math.round(T * 0.22)}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(p.id + 1), cx, cy + r * 0.5);
}

function drawFx(ctx, fx, T, now) {
  for (let k = fx.length - 1; k >= 0; k--) {
    const e = fx[k], age = now - e.t0;
    if (age > e.life) { fx.splice(k, 1); continue; }
    const q = age / e.life;
    if (e.kind === 'flash') {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,250,220,${0.7 * (1 - q)})`;
      ctx.beginPath(); ctx.arc(e.x * T + T / 2, e.y * T + T / 2, T * (0.4 + q * 1.4), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (e.kind === 'debris') {
      for (const d of e.parts) {
        const px = (e.x + 0.5 + d.vx * q) * T, py = (e.y + 0.5 + d.vy * q + 1.6 * q * q) * T;
        ctx.fillStyle = `rgba(201,139,79,${1 - q})`;
        ctx.fillRect(px - d.s * T / 2, py - d.s * T / 2, d.s * T, d.s * T);
      }
    } else if (e.kind === 'text') {
      ctx.fillStyle = `rgba(255,255,255,${1 - q})`;
      ctx.font = `700 ${Math.round(T * 0.34)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(e.text, e.x * T + T / 2, e.y * T - q * T * 0.8);
    } else if (e.kind === 'ghost') {
      const cx = e.x * T + T / 2, cy = e.y * T + T / 2 - q * T * 1.2, r = T * 0.3;
      ctx.globalAlpha = 1 - q;
      ctx.fillStyle = SEAT_COLORS[e.id];
      ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, 0); ctx.lineTo(cx + r, cy + r);
      for (let s = 0; s < 4; s++) ctx.lineTo(cx + r - (s + 0.5) * r / 2, cy + r * (s % 2 ? 1 : 0.7));
      ctx.lineTo(cx - r, cy + r); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1.5, T * 0.05);
      for (const s of [-1, 1]) {
        const ex = cx + s * r * 0.38, ey = cy - r * 0.1, d = r * 0.14;
        ctx.beginPath(); ctx.moveTo(ex - d, ey - d); ctx.lineTo(ex + d, ey + d); ctx.moveTo(ex + d, ey - d); ctx.lineTo(ex - d, ey + d); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }
}

export function itemLabel(type) { return ITEM_STYLE[type] ? ITEM_STYLE[type].label : type; }
