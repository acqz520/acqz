// 打工人的一天 —— 分镜见 ../storyboard.md。每场一个函数，draw(ctx, t) 只依赖场内时间 t。
const {
  P, POSE, pose, drawMan, plant, walk, run, typing, idle, nod, add, key, ev, tween, spring, E, PAL, PROPS,
  applyCam, shake, camAdd, emote, sfxText, bubble, label, box, speedLines, impact, dust, ringLines, card,
  fk, aim, seams, clamp, lerp, inv, RNG, hash, noise, TRANS, roundRect, W, H, TAU, D2R, FONT,
} = SM;

const GY = 860, HH = 300;
const HERO = { seed: 1, acc: { tie: PAL.red } };
const HERO_N = { seed: 1, acc: { tie: PAL.red }, color: '#f4f1ea', fill: '#2b3654' };  // 夜景反色：纸色线条
const BOSS = { seed: 7, color: '#8f8e98', acc: { tie: PAL.blue } };
const GREY = s => ({ seed: s, color: PAL.grey });
const cam = (x, y, z = 1, r = 0) => ({ x, y, z, r });

// ───────── 通用小件 ─────────
function room(ctx, wall, floor, gy = GY) {
  ctx.fillStyle = wall; ctx.fillRect(-3000, -3000, 9000, gy + 3000);
  ctx.fillStyle = floor; ctx.fillRect(-3000, gy, 9000, 3000);
  PROPS.floor(ctx, gy);
}
function hexMix(a, b, u) {
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(lerp(v, B[i], clamp(u))).toString(16).padStart(2, '0')).join('');
}
function keyColor(t, keys) { // [[t, '#hex'], ...]
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return hexMix(keys[i - 1][1], keys[i][1], E.sine((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])));
  return keys[keys.length - 1][1];
}
// 世界坐标 → 屏幕坐标（给 iris、拟声词定位）
const toScreen = (c, x, y) => [W / 2 + (x - c.x) * c.z, H / 2 + (y - c.y) * c.z];
function withCam(ctx, c, fn) { ctx.save(); applyCam(ctx, c); fn(); ctx.restore(); }

// 吐司
function toast(ctx, x, y, ang = 0, s = 1) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang * D2R); ctx.scale(s, s);
  ctx.fillStyle = '#e9b872'; ctx.strokeStyle = '#a0662f'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-20, 18); ctx.lineTo(-20, -6); ctx.arc(-9, -8, 11, Math.PI, 1.5 * Math.PI); ctx.lineTo(9, -19); ctx.arc(9, -8, 11, 1.5 * Math.PI, 0); ctx.lineTo(20, 18); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f7dca8'; ctx.fillRect(-12, -6, 24, 18);
  ctx.restore();
}
function fish(ctx, x, y, s, dir, t, col = '#f29e4c') {
  ctx.save(); ctx.translate(x, y); ctx.scale(s * dir, s);
  const wag = Math.sin(t * 14) * 0.35;
  ctx.fillStyle = col; ctx.strokeStyle = PAL.ink; ctx.lineWidth = 4; ctx.lineJoin = 'round';
  ctx.save(); ctx.translate(-26, 0); ctx.rotate(wag); ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(-20, -16); ctx.lineTo(-20, 16); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  ctx.beginPath(); ctx.ellipse(0, 0, 30, 19, 0, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(14, -5, 3.5, 0, TAU); ctx.fill();
  ctx.restore();
}
// 小聊天气泡（屏幕上的通知）
function chip(ctx, x, y, text, k = 1, o = {}) {
  if (k <= 0) return;
  ctx.save(); ctx.font = `600 ${o.size || 26}px ${FONT}`;
  const w = ctx.measureText(text).width + 64, h = (o.size || 26) * 1.7;
  ctx.translate(x, y); const s = E.back(clamp(k)); ctx.scale(s, s);
  ctx.fillStyle = o.fill || '#fff'; ctx.strokeStyle = PAL.ink; ctx.lineWidth = 4;
  ctx.beginPath(); roundRect(ctx, -w / 2, -h / 2, w, h, 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = o.dot || PAL.grey; ctx.beginPath(); ctx.arc(-w / 2 + 22, 0, 11, 0, TAU); ctx.fill();
  ctx.fillStyle = o.color || PAL.ink; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(text, -w / 2 + 42, 1);
  ctx.restore();
}
function badge(ctx, x, y, text) {
  ctx.save(); ctx.font = `800 22px ${FONT}`; const w = Math.max(34, ctx.measureText(text).width + 18);
  ctx.fillStyle = PAL.red; ctx.beginPath(); roundRect(ctx, x - w / 2, y - 17, w, 34, 17); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 1); ctx.restore();
}

// ───────── 卧室（第 1、9、10 场共用）─────────
const NS = { x0: 240, x1: 400, top: GY - 150 };     // 床头柜
const HEAD_BED = [476, GY - 145];                      // 躺着时头的位置
function bedroom(ctx, t, mood) {
  const night = mood === 'night';
  room(ctx, night ? '#3a4560' : '#ece4d4', night ? '#2f374d' : '#ddd2bd');
  // 窗
  PROPS.window(ctx, 640, GY - 470, 300, 200, night ? '#1b2238' : (mood === 'sat' ? '#bfe3f5' : '#ffd8a8'), (x, y, w, h) => {
    if (night) { ctx.fillStyle = '#f4f1ea'; ctx.beginPath(); ctx.arc(x + w * 0.7, y + h * 0.32, 30, 0, TAU); ctx.fill(); ctx.fillStyle = '#1b2238'; ctx.beginPath(); ctx.arc(x + w * 0.7 + 14, y + h * 0.27, 28, 0, TAU); ctx.fill(); }
    else { ctx.fillStyle = mood === 'sat' ? '#fff3b0' : '#f7a35c'; ctx.beginPath(); ctx.arc(x + w * 0.3, y + h * 0.75, 40, 0, TAU); ctx.fill(); }
  });
  // 墙上的画
  box(ctx, 1080, GY - 430, 150, 110, night ? '#4a5575' : '#f7efe0'); ctx.save(); ctx.strokeStyle = night ? '#7d89a8' : PAL.green; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(1095, GY - 335); ctx.lineTo(1140, GY - 390); ctx.lineTo(1170, GY - 360); ctx.lineTo(1215, GY - 405); ctx.stroke(); ctx.restore();
  // 床头柜
  box(ctx, NS.x0, NS.top, NS.x1 - NS.x0, 150, PAL.wood); box(ctx, NS.x0 + 20, NS.top + 30, NS.x1 - NS.x0 - 40, 50, '#d8ae84'); ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc((NS.x0 + NS.x1) / 2, NS.top + 55, 6, 0, TAU); ctx.fill();
  PROPS.bed(ctx, 420, GY, 520);
}
function blanket(ctx, t, col = '#a9c8e6', lift = 0) {
  const b = Math.sin(t * TAU * 0.25) * 3;
  box(ctx, 520, GY - 162 - b - lift, 370, 60 + b + lift, col, { r: 22 });
  ctx.save(); ctx.strokeStyle = PAL.ink; ctx.globalAlpha = 0.35; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(560, GY - 150 - b); ctx.lineTo(560, GY - 108); ctx.stroke(); ctx.restore();
}
function bedPose(t, o = {}) {
  return add(P(POSE.lieBack, { x: 610, y: GY - 126, h: HH, dir: 1, lean: 8, face: o.face || 'asleep' }), { lean: Math.sin(t * TAU * 0.25) * 1.2 });
}
// 拍闹钟：u = 开始拍后的秒数，spd 越大越快；返回要合进姿势的手臂字段（或 null = 手在被子里）
function slapArm(p, u, target, spd = 1) {
  u *= spd;
  if (u < 0 || u > 1.0) return null;
  const j = fk(p), s = j.shoulder, up = [s[0] - 20, s[1] - 110];
  const A = aim(p, up, 1, { stretch: true, near: 5 }), B = aim(p, target, 1, { stretch: true, bend: 90, near: 5 }); // 肘拱过头顶再拍下去，不从脸上划过
  if (u < 0.18) { const k = E.out(u / 0.18); return { a1: lerp(5, A.a1, k), e1: lerp(5, 0, k), armS: lerp(1, A.armS, k) }; }
  if (u < 0.26) { const k = E.in((u - 0.18) / 0.08); return { a1: lerp(A.a1, B.a1, k), e1: lerp(0, B.e1, k), armS: lerp(A.armS, B.armS, k) }; }
  if (u < 0.7) return B;
  if (u < 0.82) { const k = E.inOut((u - 0.7) / 0.12); return { a1: lerp(B.a1, A.a1, k), e1: lerp(B.e1, 0, k), armS: lerp(B.armS, A.armS, k) }; } // 原路抬回头顶
  const k = E.inOut((u - 0.82) / 0.18); return { a1: lerp(A.a1, 5, k), e1: 5 * k, armS: lerp(A.armS, 1, k) };
}
function drawNearArm(ctx, p, opt) { // 只画近侧手臂（盖在被子上面）
  const j = fk(p); ctx.save(); ctx.strokeStyle = opt.color || PAL.ink; ctx.lineWidth = 0.042 * p.h; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(...j.shoulder); ctx.lineTo(...j.el1); ctx.lineTo(...j.ha1); ctx.stroke(); ctx.restore();
}
function alarmClock(ctx, x, y, text, o = {}) {
  ctx.save(); ctx.translate(x, y); ctx.rotate((o.rot || 0) * D2R); ctx.scale(o.sx || 1, o.sy || 1);
  PROPS.clock(ctx, 0, 0, text, { w: 120 });
  if (o.day) { ctx.font = `800 26px ${FONT}`; ctx.textAlign = 'center'; box(ctx, -38, -62, 76, 34, '#fff', { r: 8, lw: 4 }); ctx.fillStyle = o.dayCol || PAL.ink; ctx.textBaseline = 'middle'; ctx.fillText(o.day, 0, -44); }
  ctx.restore();
  if (o.ring) ringLines(ctx, x, y, 66, o.t || 0, PAL.ink);
}

// ═════════ 1. 闹钟连按 ═════════
function s1(ctx, t) {
  // 闹钟：每响一次往桌边挪；第三次挪到边上掉下去
  const ringing = (t > 0.4 && t < 1.76) || (t > 3.6 && t < 4.11) || (t > 5.6 && t < 6.55);
  let cx = key(t, [[0, 350], [0.4, 350], [1.76, 330, 'linear'], [3.6, 330], [4.11, 308, 'linear'], [5.6, 308], [6.15, 262, 'linear']]);
  let cy = GY - 186, crot = ringing ? Math.sin(t * 100) * 6 : 0;
  if (t > 6.15) { const k = clamp((t - 6.15) / 0.4); cx = lerp(262, 185, k); cy = lerp(GY - 186, GY - 40, E.in(k)); crot = lerp(0, -375, k); }
  const text = t < 3.6 ? '07:00' : t < 5.6 ? '07:10' : t < 8.4 ? '07:20' : '08:30';
  const sq = [1.76, 4.11].map(c => t - c).find(u => u >= 0 && u < 0.12);
  // 主角
  let p = bedPose(t);
  const slaps = [[1.5, [350, GY - 205]], [3.85, [330, GY - 205]], [5.95, [312, GY - 160]]];
  let arm = null; for (const [s, tg] of slaps) { const a = slapArm(p, t - s, tg); if (a) arm = a; }
  if (arm) Object.assign(p, arm);

  let c = cam(590, GY - 215, 2.0);
  if (t >= 3.4 && t < 5.4) c = cam(420, GY - 200, 2.9);   // 第二次拍：切近景（三连同一个动作换景别，单镜头 ≤ 4 秒）
  if (ringing) c = camAdd(c, { x: noise(t * 30) * 5, y: noise(t * 30, 4) * 4, r: 0 });
  if (t >= 8.4 && t < 8.9) c = cam(476, GY - 160, 4.2);
  if (t >= 8.9 && t < 9.5) c = cam(190, GY - 60, 5.2);
  if (t >= 9.5 && t < 10.5) { c = cam(476, GY - 165, lerp(4.0, 5.4, ev(t, 9.5, 0.18, 'snap'))); c = camAdd(c, shake(t - 9.5, 22, 0.5)); }
  if (t >= 10.5) c = cam(590, GY - 260, 1.6);

  if (t >= 8.4) p.face = t < 8.6 ? 'sleepy' : t < 9.5 ? { eyes: 'dot', mouth: 'flat' } : 'shock';
  p.look = t >= 8.6 && t < 9.5 ? -1 : 0;
  // 弹起来
  if (t >= 10.5) { const u = t - 10.5; p = plant(P(POSE.cheer, { x: 620, h: HH, face: 'panic', t1: 20, k1: 40, t2: -15, k2: 30 }), GY - 110); p.y -= 900 * E.in(clamp(u / 0.5)); }

  withCam(ctx, c, () => {
    bedroom(ctx, t, 'day');
    if (t >= 8.9 && t < 9.5) { // 特写：地上的钟
      alarmClock(ctx, 185, GY - 40, Math.floor(t * 4) % 2 ? '08:30' : '08 30', { rot: -15 });
      return;
    }
    if (t < 10.5) {
      drawMan(ctx, p, { t, ...HERO, ok: arm ? ['jump'] : [] }); // 拍闹钟是故意的甩手（0.08 秒），不算突跳
      blanket(ctx, t);
      if (arm) drawNearArm(ctx, p, HERO);
      impact(ctx, 300, GY - 158, t - 6.21, 0.7);
    } else {
      blanket(ctx, t, '#a9c8e6', -20);
      drawMan(ctx, p, { t, ...HERO });
      ctx.save(); ctx.strokeStyle = PAL.ink; ctx.lineWidth = 5; ctx.globalAlpha = 0.5; for (let i = 0; i < 5; i++) { const x = 560 + i * 30; ctx.beginPath(); ctx.moveTo(x, p.y + 120 + i * 9); ctx.lineTo(x, p.y + 260 + i * 9); ctx.stroke(); } ctx.restore();
    }
    alarmClock(ctx, cx, cy, text, { rot: crot, sx: sq != null ? 1.18 : 1, sy: sq != null ? 0.78 : 1, ring: ringing, t });
    if (!ringing && t < 8.4 && t > 2.0 && !(t > 3.5 && t < 4.6) && !(t > 5.5 && t < 7.0)) emote(ctx, 'zzz', HEAD_BED[0] + 20, HEAD_BED[1] - 50, t, 1.1);
    if (t >= 9.5 && t < 10.5) emote(ctx, '!!', HEAD_BED[0] + 10, HEAD_BED[1] - 58, t, 0.55 * E.back(clamp((t - 9.55) / 0.15)));
    impact(ctx, cx, GY - 10, t - 6.55, 0.8);
  });
  if (t < 1.76) sfxText(ctx, '叮铃铃', 560, 250, t - 0.45, { d: 1.2, shake: 6, color: PAL.red, size: 110 });
  if (t >= 9.5 && t < 10.5) sfxText(ctx, '08:30?!', 1380, 300, t - 9.55, { d: 0.95, color: PAL.red, size: 150, rot: -8 });
}

// ═════════ 2. 冲出门 + 挤地铁 ═════════
const CAR = { x0: 760, top: 330 };
function street(ctx, camX, t) {
  // 远处楼（屏幕空间视差 0.4）
  ctx.fillStyle = '#efe8da'; ctx.fillRect(0, 0, W, H);
  const r = RNG(21);
  for (let i = 0; i < 40; i++) {
    const bw = 160 + r() * 140, bh = 260 + r() * 360, bx = i * 230 - camX * 0.4 - 300, by = 760 - bh;
    if (bx < -400 || bx > W + 100) { r(); continue; }
    box(ctx, bx, by, bw, bh + 200, ['#dcd5c6', '#d2cbbb', '#e2dccf'][i % 3], { lw: 4 });
    ctx.fillStyle = '#c4bdad'; for (let wy = by + 30; wy < 720; wy += 60) for (let wx = bx + 22; wx < bx + bw - 30; wx += 48) ctx.fillRect(wx, wy, 24, 30);
  }
}
function crowdMan(ctx, x, h, dir, t, seed, face, lean = 0) {
  const p = plant(add(P({ x, h, dir, face, lean, a1: 6, a2: -6 }), idle(t, seed)), GY - 4);
  drawMan(ctx, p, { t, ...GREY(seed) });
}
function trainCar(ctx, dx, t, doorC, inside) {
  const x0 = CAR.x0 + dx, top = CAR.top, bot = GY - 4, len = 1700;
  // 车厢
  box(ctx, x0, top, len, bot - top, '#dfe6ec', { r: 26, lw: 6 });
  ctx.fillStyle = PAL.green; ctx.fillRect(x0 + 4, top + 240, len - 8, 26);
  // 窗户里塞满人头
  for (let wx = x0 + 380; wx < x0 + len - 150; wx += 330) {
    box(ctx, wx, top + 60, 240, 160, '#cfd9e2', { r: 12 });
    ctx.save(); ctx.beginPath(); ctx.rect(wx + 3, top + 63, 234, 154); ctx.clip();
    const r = RNG(Math.floor(wx - dx));
    for (let k = 0; k < 6; k++) { const hx = wx + 18 + k * 42 + r() * 10, hy = top + 128 + r() * 24 + Math.sin(t * 3 + k) * 2;
      ctx.strokeStyle = PAL.grey; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(hx, hy + 20); ctx.lineTo(hx, hy + 140); ctx.stroke();
      ctx.fillStyle = '#e8edf1'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(hx, hy, 24, 0, TAU); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
  // 门洞
  const d0 = x0 + 60, d1 = d0 + 180;
  box(ctx, d0, top + 50, 180, bot - top - 50, '#c3ccd5', { r: 6 });
  if (inside) { ctx.save(); ctx.beginPath(); ctx.rect(d0 - 400, top + 50, 580 + 400, bot - top - 50); ctx.clip(); inside(d0, d1); ctx.restore(); }
  // 门板（从两边往中间关）
  const c = clamp(doorC);
  for (const [px] of [[d0 - 90 + 90 * c], [d1 - 90 * c]]) { box(ctx, px, top + 50, 90, bot - top - 50, '#e9eef2', { r: 4 }); box(ctx, px + 18, top + 90, 54, 110, '#cfd9e2', { r: 6, lw: 4 }); }
  // 轮子
  for (let wx = x0 + 120; wx < x0 + len; wx += 420) { ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(wx, bot + 6, 16, 0, TAU); ctx.arc(wx + 80, bot + 6, 16, 0, TAU); ctx.fill(); }
}
function s2(ctx, t) {
  if (t < 2.3) { // A. 街上狂奔
    const x = -100 + 950 * t, r = run(x + 100, HH);
    const p = plant(P(r, { x, h: HH, face: 'panic' }), GY); p.y -= r._lift;
    const c = cam(x + 360, GY - 300, 1.1);
    street(ctx, c.x, t);
    withCam(ctx, c, () => {
      ctx.fillStyle = '#d8d0bf'; ctx.fillRect(c.x - 2000, GY, 4000, 600); PROPS.floor(ctx, GY);
      for (let lx = 0; lx < 3000; lx += 700) { box(ctx, lx, GY - 420, 14, 420, PAL.ink, { lw: 0 }); box(ctx, lx - 30, GY - 430, 74, 22, PAL.ink, { r: 8, lw: 0 }); }
      speedLines(ctx, x - 40, GY - HH * 0.55, 1, t, { n: 6, spread: 180 });
      drawMan(ctx, p, { t, ...HERO });
      const j = fk(p); toast(ctx, j.head[0] + 38, j.head[1] + 14, 12 + Math.sin(t * 20) * 4, 1.1);
    });
    if (t > 2.05) TRANS.whip(ctx, inv(2.05, 2.55, t), {});
    return;
  }
  const u = t - 2.3;
  // B. 站台
  const depart = u > 5.0 ? 1500 * E.in(clamp((u - 5.0) / 2.4)) : 0;
  let doorC = 0;
  if (u > 3.5) doorC = u < 3.8 ? lerp(0, 0.74, E.in((u - 3.5) / 0.3)) : u < 4.3 ? spring(u, 3.8, 0.74, 0.6, 3, 0.4) : lerp(0.6, 1, E.out(clamp((u - 4.3) / 0.25)));
  // 主角
  const heroAt = u => { let hp = null;
  if (u < 0.6) { const x = -120 + 1200 * u, r = run(x + 120, HH); hp = plant(P(r, { x, h: HH, face: 'panic' }), GY); hp.y -= r._lift; }
  else if (u < 0.85) { const x = lerp(600, 680, E.out((u - 0.6) / 0.25)); hp = plant(P({ x, h: HH, lean: -16, t1: 32, k1: 4, t2: 18, k2: 8, a1: -30, a2: 40, e1: 20, e2: 20, face: 'panic' }), GY); }
  else if (u < 1.6) { hp = plant(add(P({ x: 680, h: HH, face: u > 0.95 ? 'shock' : 'panic', a1: 40, e1: 70, a2: -20, e2: 60 }), idle(u, 1)), GY); }
  else if (u < 2.1) { const x = lerp(680, 470, E.inOut((u - 1.6) / 0.5)); hp = plant(P(walk(x, HH, { amp: 18 }), { x, h: HH, face: 'focus' }), GY); }
  else if (u < 2.4) { const k = E.out((u - 2.1) / 0.3); hp = plant(P({ x: 470, h: HH, face: 'focus', t1: 55 * k, k1: 100 * k, t2: 30 * k, k2: 95 * k, lean: 35 * k, a1: -50 * k, a2: -60 * k, e1: 20, e2: 20 }), GY); }
  else if (u < 2.9) {
    const k = (u - 2.4) / 0.5, x = lerp(470, 845, E.in(k)), r = run(x - 470, HH);
    const rot = 82 * E.in(clamp((u - 2.55) / 0.3));
    hp = plant(P(r, { x, h: HH, face: 'yell', rot }), GY); if (rot > 1) hp.y = lerp(hp.y, GY - 175, clamp(rot / 82));
    { const k = E.inOut(clamp((rot - 10) / 50)); Object.assign(hp, { a1: lerp(hp.a1, 135, k), e1: lerp(hp.e1, 0, k), a2: lerp(hp.a2, 170, k), e2: lerp(hp.e2, 0, k) }); } // 随身体放平，手臂渐变成前伸；近侧偏开头的轴线，远侧在头后面
  } else if (u < 4.45) {
    const pop = u > 4.3 ? E.in((u - 4.3) / 0.15) : 0;
    const kick = u > 3.8 ? 2.2 : 1;
    hp = P({ x: 845 + pop * 260, y: GY - 175, h: HH, rot: 84, face: 'panic', a1: 135, a2: 170, e1: 0, e2: 0,
      t1: 10 + Math.sin(u * 26 * kick) * 22, k1: 20 + Math.max(0, Math.sin(u * 26 * kick)) * 50, t2: -10 - Math.sin(u * 26 * kick) * 22, k2: 20 + Math.max(0, -Math.sin(u * 26 * kick)) * 50 });
  }
  return hp; };
  const stuck = u >= 2.9 && u < 4.45, hp = seams(heroAt, [0.6, 0.85, 1.6, 2.1, 2.4], 0.15)(u);
  // 吐司：飞扑时掉在地上
  let tx, ty, ta;
  if (u < 2.75 && hp) { const j = fk(hp); tx = j.head[0] + 38; ty = j.head[1] + 14; ta = 12; }
  else { const k = clamp((u - 2.75) / 0.45); tx = lerp(800, 700, k); ty = lerp(GY - 300, GY - 22, E.bounce(k)); ta = lerp(12, 190, k); }

  let c = cam(960, 540, 1);
  if (u > 7.4) c = cam(lerp(960, 760, ev(u, 7.4, 1.4)), lerp(540, GY - 120, ev(u, 7.4, 1.4)), lerp(1, 2.0, ev(u, 7.4, 1.4)));
  if (u >= 1.6 && u < 2.9) c = cam(690, GY - 260, 1.55);   // 后撤助跑：切中景
  if (u >= 5.0 && u < 7.4) c = cam(1180, 470, 1.2);          // 车开走：换机位
  if (u > 5.0 && u < 7.4) c = camAdd(c, { x: noise(u * 20) * 3, y: noise(u * 25, 3) * 3, r: 0 });

  withCam(ctx, c, () => {
    room(ctx, '#e7e1d3', '#d8d0bf');
    // 站台后墙：瓷砖 + 站牌（车开走才露出来）
    ctx.save(); ctx.strokeStyle = '#d3ccbc'; ctx.lineWidth = 3; for (let y = 120; y < GY; y += 70) { ctx.beginPath(); ctx.moveTo(-200, y); ctx.lineTo(2200, y); ctx.stroke(); } ctx.restore();
    box(ctx, 1150, 170, 420, 110, PAL.green, { r: 12 }); label(ctx, '2 号线 → 公司', 1360, 226, { size: 48, color: '#fff', weight: 800 });
    box(ctx, 300, 140, 200, 60, PAL.ink, { r: 8 }); label(ctx, '07:58', 400, 171, { size: 38, color: '#ff6b5b', mono: true });
    // 黄色安全线
    ctx.save(); ctx.strokeStyle = PAL.yellow; ctx.lineWidth = 10; ctx.setLineDash([40, 22]); ctx.beginPath(); ctx.moveTo(-200, GY + 40); ctx.lineTo(2200, GY + 40); ctx.stroke(); ctx.restore();
    trainCar(ctx, depart, u, doorC, (d0, d1) => {
      if (stuck && hp) drawMan(ctx, hp, { t: u, ...HERO, ok: ['cover', 'jump'] }); // 头埋进人堆、「啵」一下弹进车厢，都是笑点
      const squish = u > 2.85 && u < 4.6 ? Math.sin(u * 30) * 6 * (1 - clamp((u - 2.85) / 1.8)) : 0;
      crowdMan(ctx, d0 + 28, 270, -1, u, 3, u > 2.85 ? 'panic' : 'blank', squish);
      crowdMan(ctx, d0 + 88, 285, -1, u, 4, 'tired', -squish);
      crowdMan(ctx, d0 + 150, 265, -1, u, 5, u > 2.85 ? 'shock' : 'sad', squish * 0.8);
    });
    if (stuck && hp && u < 4.3) { // 门外乱蹬的腿（盖在门板外面）
      const j = fk(hp); ctx.save(); ctx.strokeStyle = PAL.ink; ctx.lineWidth = 0.042 * HH; ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(...j.hip); ctx.lineTo(...j.kn1); ctx.lineTo(...j.an1); ctx.lineTo(...j.to1); ctx.moveTo(...j.hip); ctx.lineTo(...j.kn2); ctx.lineTo(...j.an2); ctx.lineTo(...j.to2); ctx.stroke(); ctx.restore();
    }
    if (u > 4.45) { // 领带夹在门缝外
      const sx = CAR.x0 + 60 + 90 + depart, sy = GY - 300, fl = u > 5.0 ? 1 + clamp((u - 5) / 1.5) * 2 : 1;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate((-70 - Math.sin(u * 18 * fl) * 12 * fl) * D2R); ctx.fillStyle = PAL.red; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.lineTo(13, 52); ctx.lineTo(0, 66); ctx.lineTo(-13, 52); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    if (!stuck && hp && u < 2.9) drawMan(ctx, hp, { t: u, ...HERO, ok: u > 2.4 ? ['jump'] : [] }); // 飞扑 0.5 秒冲 375px，本来就快（有速度线）
    if (u < 2.75 && hp) { const j = fk(hp); toast(ctx, j.head[0] + 38, j.head[1] + 14, 12, 1.1); }
    else toast(ctx, tx, ty, ta, 1.1);
    dust(ctx, 640, GY, u - 0.6, 1.2);
    if (u > 0.95 && u < 1.8) emote(ctx, '!', 700, GY - 370, u, 1.2 * E.back(clamp((u - 0.95) / 0.15)));
    impact(ctx, 880, GY - 230, u - 2.88, 1.1);
    if (u > 2.4 && u < 2.9 && hp) speedLines(ctx, hp.x - 60, GY - 180, 1, u, { n: 5, spread: 120 });
  });
  if (u > 4.3 && u < 5.0) sfxText(ctx, '啵', 1120, 300, u - 4.3, { d: 0.7, size: 120 });
}

// ═════════ 3. 打卡差一秒 ═════════
const SC = { x: 1520, y: GY - 400 };
function scanner(ctx, text, late, t) {
  box(ctx, SC.x - 90, SC.y - 30, 180, 250, '#2d3138', { r: 18 });
  box(ctx, SC.x - 74, SC.y - 14, 148, 90, late ? PAL.red : '#1b1f24', { r: 8, lw: 0 });
  label(ctx, text, SC.x, SC.y + 31, { size: text.length > 6 ? 30 : 40, color: late ? '#fff' : '#7ee0a1', mono: text.length > 6, weight: 800 });
  ctx.save(); ctx.strokeStyle = '#7ee0a1'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(SC.x, SC.y + 150, 34, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.arc(SC.x - 12, SC.y + 142, 4, 0, TAU); ctx.arc(SC.x + 12, SC.y + 142, 4, 0, TAU); ctx.fillStyle = '#7ee0a1'; ctx.fill();
  ctx.beginPath(); ctx.arc(SC.x, SC.y + 154, 14, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); ctx.restore();
  label(ctx, '考 勤', SC.x, SC.y - 80, { size: 40, weight: 800 });
}
function s3(ctx, t) {
  const sec = t < 2.7 ? 57 + Math.floor(t) : 59;
  const late = t >= 5.4;
  const text = t < 5.4 ? `08:59:${String(Math.min(59, sec)).padStart(2, '0')}` : t < 5.6 ? '09:00:00' : (t < 6.3 ? '迟到' : '迟到 1 秒');
  let p, c;
  if (t < 2.2) {
    const x = -150 + 545 * t, r = run(x + 150, HH);
    p = plant(P(r, { x, h: HH, face: 'panic' }), GY); p.y -= r._lift;
    c = cam(clamp(x + 380, 900, 1200), GY - 320, 1.1);
  } else if (t < 6.0) {
    const s = clamp((t - 2.7) / 2.9);
    p = P({ x: lerp(1050, 1215, s), y: lerp(GY - 150, GY - 300, E.out(clamp(s * 2))), h: HH, rot: lerp(15, 76, E.out(clamp(s * 2.5))),
      face: { eyes: 'wide', brows: 'angry', mouth: 'yell' }, t1: -25, k1: 50, t2: -45, k2: 25, a1: 30, e1: 15 });
    Object.assign(p, aim(p, [lerp(SC.x - 260, SC.x - 50, s), SC.y + 30], 2, { stretch: true })); // 远侧手臂去够打卡机：画在头后面，不盖脸
    c = cam(lerp(1230, 1360, s), GY - 330, lerp(1.3, 1.55, s));
  } else {
    const k = clamp((t - 6.0) / 0.3);
    p = P({ x: lerp(1215, 1200, k), y: lerp(GY - 300, GY - 30, E.in(k)), h: HH, rot: lerp(76, 90, k), face: k < 1 ? 'shock' : 'dead',
      a1: lerp(30, 140, k), e1: lerp(15, 0, k), a2: lerp(95, 172, k), e2: 0, t1: -10, k1: t > 7.0 && t < 7.15 ? 70 : 10, t2: -20, k2: 10 });
    c = camAdd(cam(1340, GY - 260, 1.3), shake(t - 6.3, 20, 0.4));
  }
  if (t >= 2.2 && t < 2.7) c = cam(SC.x, SC.y + 30, 6.0);
  if (t >= 5.4 && t < 6.0) c = cam(SC.x - 10, SC.y + 40, 3.2);   // 插入特写：屏幕变红
  withCam(ctx, c, () => {
    room(ctx, '#e6ecee', '#d6dcdf');
    label(ctx, '某某科技', 600, GY - 520, { size: 80, color: '#c8d1d5', weight: 900 });
    PROPS.plant(ctx, 1780, GY, 1.4);
    box(ctx, 160, GY - 360, 220, 360, '#cfe3f5'); box(ctx, 380, GY - 360, 220, 360, '#cfe3f5');
    scanner(ctx, text, late, t);
    if (t >= 2.7 && t < 6.0) speedLines(ctx, p.x - 80, p.y - 20, 1, t * 0.2, { n: 5, spread: 160, alpha: 0.35 });
    drawMan(ctx, p, { t, ...HERO });
    impact(ctx, SC.x - 70, SC.y + 30, (t - 5.6) * 0.6, 1.0, PAL.red);
    dust(ctx, 1280, GY, t - 6.3, 1.4);
    if (t > 6.6) emote(ctx, 'gloom', 1470, GY - 120, t, 1.1);
  });
  if (t >= 2.7 && t < 5.6) { // 慢动作提示：画面四角暗一点 + 心跳
    const bar = 110 * Math.min(ev(t, 2.7, 0.25, 'out'), 1 - ev(t, 5.45, 0.2));
    ctx.fillStyle = '#141417'; ctx.fillRect(0, 0, W, bar); ctx.fillRect(0, H - bar, W, bar);
    label(ctx, '慢动作 ×0.2', W - 60, bar / 2, { size: 30, color: '#9b9aa3', align: 'right', alpha: bar / 110 });
  }
  if (t >= 5.6) sfxText(ctx, '嘀——', 1280, 230, t - 5.6, { d: 1.2, color: PAL.red, size: 130 });
}

// ═════════ 4. 开会犯困 ═════════
function s4(ctx, t) {
  // 主角：三次点头，第三次砸桌
  let lean = 4, neck = 0, face = 'neutral';
  lean += 0; neck += nod(t - 0.8, 22) + nod(t - 2.8, 40);
  if (t > 2.4 && t < 4.6) face = t > 3.0 && t < 3.6 ? 'asleep' : 'sleepy';
  if (t >= 4.6) face = 'sleepy';
  if (t >= 4.8 && t < 7.0) {
    const d = E.sine(clamp((t - 4.8) / 0.5)), s = E.in(clamp((t - 5.3) / 0.15));
    lean = 4 + d * 14 + s * 27; neck = d * 26 + s * 26; face = 'asleep';
  }
  if (t >= 7.0) { const k = ev(t, 7.0, 0.15, 'snap'); lean = lerp(45, -4, k); neck = lerp(52, -8, k); face = t < 7.4 ? 'shock' : 'joy'; }
  let hero = P({ x: 380, y: GY - 92, h: HH, dir: 1, t1: 88, k1: 88, t2: 84, k2: 86, a1: 25, e1: 75, a2: 20, e2: 80, lean, neck, face });
  if (t >= 7.4) Object.assign(hero, { a1: 140 + spring(t, 7.4, -40, 0, 3, 0.4), e1: 20 });
  hero = add(hero, idle(t, 1, 0.6));
  const turned = t >= 5.85 && t < 8.8;
  const words = [[0.2, '赋能'], [1.6, '抓手'], [3.0, '闭环'], [4.4, '颗粒度']];

  const C0 = cam(1010, GY - 330, 1.28);
  let c = C0;
  if (t >= 5.45 && t < 5.85) { c = cam(lerp(1010, 470, ev(t, 5.45, 0.12, 'snap')), lerp(GY - 330, GY - 180, ev(t, 5.45, 0.12, 'snap')), lerp(1.28, 2.0, ev(t, 5.45, 0.12, 'snap'))); c = camAdd(c, shake(t - 5.45, 16)); }
  if (t >= 2.6 && t < 4.4) c = cam(800, GY - 330, 1.6);   // 第二次点头：切中景
  if (t >= 7.0 && t < 8.3) c = cam(560, GY - 250, 2.1);

  withCam(ctx, c, () => {
    room(ctx, '#ece6da', '#ddd4c2');
    // 白板 + 上涨的曲线
    box(ctx, 1260, GY - 600, 490, 320, '#fff', { r: 6 });
    ctx.save(); ctx.strokeStyle = PAL.ink; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(1300, GY - 560); ctx.lineTo(1300, GY - 320); ctx.lineTo(1730, GY - 320); ctx.stroke();
    ctx.strokeStyle = PAL.blue; ctx.lineWidth = 8; ctx.beginPath(); [[1310, GY - 340], [1400, GY - 380], [1470, GY - 360], [1560, GY - 450], [1620, GY - 430], [1700, GY - 530]].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    ctx.fillStyle = PAL.blue; ctx.beginPath(); ctx.moveTo(1718, GY - 552); ctx.lineTo(1680, GY - 540); ctx.lineTo(1706, GY - 512); ctx.fill(); ctx.restore();
    label(ctx, '增长！', 1420, GY - 545, { size: 40, color: PAL.blue, weight: 900 });
    // 老板
    let boss = plant(add(P({ x: 1460, h: 330, dir: -1, a2: -110, e2: -10, a1: 40 + Math.sin(t * 5) * 14, e1: 70, face: t > 8.4 ? 'happy' : 'smug' }), idle(t, 7)), GY);
    if (t > 8.4) boss.neck = spring(t, 8.4, 18, 0, 2.5, 0.35);
    if (t > 5.85 && t < 7.0) Object.assign(boss, { a2: -10, e2: 10, a1: 95, e1: 0 }); // 指着主角
    drawMan(ctx, boss, { t, ...BOSS });
    // 同事（灰）和主角坐一排，桌子挡住腿
    [[600, 2], [820, 3], [1040, 4]].forEach(([x, s], i) => {
      const dir = turned ? -1 : 1;
      const p = add(P({ x, y: GY - 92, h: 285, dir, t1: 88, k1: 88, t2: 84, k2: 86, a1: 25, e1: 75, a2: 20, e2: 80, face: turned ? (t < 6.6 ? 'shock' : 'blank') : ['sleepy', 'blank', 'tired'][i] }), idle(t, s));
      drawMan(ctx, p, { t, ...GREY(s), ok: ['jump'] }); // 齐刷刷转头是 dir 翻转，本来就是一帧换向
    });
    drawMan(ctx, hero, { t, ...HERO });
    box(ctx, 240, GY - 128, 960, 128, PAL.wood, { r: 6 }); box(ctx, 240, GY - 140, 960, 18, '#b78659', { r: 6 });
    for (const x of [420, 660, 900]) PROPS.cup(ctx, x + 60, GY - 140, 0.9);
    // 黑话气泡
    for (const [w0, w] of words) if (t >= w0 && t < w0 + 1.3 && t < 5.4) bubble(ctx, 1180, GY - 520, w, { k: (t - w0) / 0.15, tail: [1400, GY - 420], size: 52 });
    if (t >= 6.0 && t < 7.3) bubble(ctx, 1120, GY - 520, '小王，你怎么看？', { k: (t - 6.0) / 0.15, tail: [1400, GY - 420], size: 46 });
    if (t >= 7.4 && t < 9.6) bubble(ctx, 760, GY - 430, '闭环！对齐！', { k: (t - 7.4) / 0.15, tail: [470, GY - 300], size: 50 });
    if (t >= 8.4) bubble(ctx, 1200, GY - 520, '很好。', { k: (t - 8.4) / 0.15, tail: [1400, GY - 420], size: 50 });
    if (t >= 5.3 && t < 6.9) emote(ctx, 'zzz', 540, GY - 210, t, 1);
    impact(ctx, 520, GY - 150, t - 5.45, 0.9);
    if (t >= 7.0 && t < 7.4) emote(ctx, '!', 400, GY - 330, t, 0.9);
    if (t >= 7.4 && t < 9.0) emote(ctx, 'sparkle', 420, GY - 290, t, 1);
  });
  if (t >= 5.45) sfxText(ctx, '咚', 1240, 300, t - 5.45, { d: 0.7, size: 140 });
}

// ═════════ 工位（第 5、6、7 场共用）═════════
const DESK = { x0: 650, w: 560, top: GY - 120, mon: 900 };
function office(ctx, t, o = {}) {
  room(ctx, o.wall || '#ece6da', '#ddd4c2');
  PROPS.window(ctx, 1240, GY - 640, 360, 260, o.sky || '#bfe0f2', (x, y, w, h) => { ctx.fillStyle = '#d6e6ef'; for (let i = 0; i < 6; i++) ctx.fillRect(x + i * 65, y + h - 60 - (i % 3) * 40, 50, 200); });
  box(ctx, 300, GY - 560, 140, 70, '#fff', { r: 8 }); label(ctx, o.poster || '奋斗', 370, GY - 524, { size: 40, weight: 900, color: PAL.red });
  if (o.behind) o.behind();
  PROPS.chair(ctx, 600, GY, 1, 66);
  PROPS.desk(ctx, DESK.x0, GY, DESK.w, 120);
  PROPS.monitor(ctx, DESK.mon, GY - 148, 260, o.screenBg || '#e8f1f8', o.screen);
  PROPS.keyboard(ctx, 720, DESK.top);
  PROPS.plant(ctx, 1150, DESK.top, 0.7);
}
const sitHero = (t, over) => add(P(POSE.sitType, { x: 600, y: GY - 72, h: HH }, over || {}), idle(t, 1, 0.7));
const DCAM = cam(820, GY - 250, 1.75);

// ═════════ 5. 被 @ ═════════
const MSG = ['@你 在吗', '@所有人 紧急', '@你 看下群', '@你 ？', '@所有人 开会', '@你 方案呢', '[语音 60″]', '@你 急', '@你 在吗在吗', '@所有人 收到回复', '@你 +1', '@你 改一下', '@你 ？？', '@你 速回', '@所有人 周报', '@你 再改一版', '@你 在？'];
const MSG_T = (() => { const a = []; let t = 1.4, d = 0.8; while (t < 5.8) { a.push(t); t += d; d = Math.max(0.08, d * 0.72); } return a; })();
function s5(ctx, t) {
  const n = MSG_T.filter(x => x <= t).length;
  const sp = 1 + 2.2 * inv(2.0, 5.2, t);
  const frozen = t >= 5.9;
  let p = sitHero(t, frozen ? { face: t >= 6.5 ? 'dead' : 'blank', look: 0.6, lean: 6, neck: -4 } : typing(t, sp, 1));
  if (!frozen) p.face = t < 3.4 ? 'focus' : 'panic';
  let c = cam(lerp(820, 860, ev(t, 1.4, 4.4)), lerp(GY - 250, GY - 420, ev(t, 2.5, 3.4)), lerp(1.75, 1.05, ev(t, 2.5, 3.4)));
  if (t >= 6.1) c = cam(800, GY - 280, 2.3);
  withCam(ctx, c, () => {
    office(ctx, t, { screen: (x, y, w, h) => { ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w * 0.3, h); for (let i = 0; i < 5; i++) { ctx.fillStyle = '#d7dde3'; ctx.fillRect(x + w * 0.35, y + 12 + i * 26, w * (0.3 + hash(i) * 0.3), 12); } } });
    // 手机：震 + 红点
    const vib = t > 2.2 && t < 5.9 ? Math.sin(t * 90) * 3 : 0;
    PROPS.phone(ctx, 1110 + vib, DESK.top - 10, 90, 1.3);
    if (n) badge(ctx, 1140 + vib, DESK.top - 46, n < 5 ? String(n) : n < 10 ? String(n * 7) : '99+');
    drawMan(ctx, p, { t, ...HERO });
    // 通知塔：从显示器里往上堆
    for (let i = 0; i < n; i++) chip(ctx, DESK.mon + (hash(i * 3.1) - 0.5) * 70, GY - 340 - i * 50, MSG[i % MSG.length], (t - MSG_T[i]) / 0.15, { dot: i % 3 ? PAL.grey : PAL.blue });
    if (t > 3.4 && !frozen) emote(ctx, 'sweat', 540, GY - 320, t, 1.4);
    if (t >= 6.2) bubble(ctx, 980, GY - 420, '@你 下班前给我', { k: (t - 6.2) / 0.2, tail: [900, GY - 320], size: 40, fill: '#fff' });
  });
}

// ═════════ 6. 外卖 ═════════
function noodles(ctx, a, b, t, sway = 0) { // 三根面条从 a 垂到 b
  ctx.save(); ctx.strokeStyle = '#e8b93c'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(a[0] + i * 4, a[1]); const mx = (a[0] + b[0]) / 2 + Math.sin(t * 3 + i) * sway + i * 6, my = (a[1] + b[1]) / 2 + 20; ctx.quadraticCurveTo(mx, my, b[0] + i * 7, b[1]); ctx.stroke(); }
  ctx.restore();
}
function takeout(ctx, x, y) {
  ctx.save(); ctx.fillStyle = '#fff'; ctx.strokeStyle = PAL.ink; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x - 50, y - 70); ctx.lineTo(x + 50, y - 70); ctx.lineTo(x + 38, y); ctx.lineTo(x - 38, y); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = PAL.yellow; ctx.fillRect(x - 24, y - 50, 48, 22); ctx.restore();
}
function s6(ctx, t) {
  if (t < 0.9) { card(ctx, '12:30', '午饭时间', t, { mono: true }); return; }
  const BOX = [800, DESK.top];
  let p = sitHero(t, { lean: 16, neck: 8, face: 'eat', a2: 30, e2: 60 });
  const head = fk(p).head, mouth = [head[0] + 34, head[1] + 18];
  const lifts = [[1.0, 1.4, 2.1], [2.3, 2.6, 3.2]];
  let hand = [BOX[0] - 20, BOX[1] - 90], strand = null, slurp = 0;
  for (const [a, b, d] of lifts) {
    if (t >= a && t < b) { const k = E.out((t - a) / (b - a)); hand = [lerp(BOX[0] - 20, mouth[0] + 40, k), lerp(BOX[1] - 90, mouth[1] - 70, k)]; strand = [hand, BOX]; }
    if (t >= b && t < d) { slurp = (t - b) / (d - b); hand = [mouth[0] + 30, mouth[1] - 10]; strand = [mouth, [lerp(BOX[0], mouth[0], E.in(slurp)), lerp(BOX[1] - 60, mouth[1], E.in(slurp))]]; }
  }
  const atT = 3.4, sighT = 4.3;
  if (t >= 3.2 && t < sighT) { hand = [mouth[0] + 40, mouth[1] - 30]; strand = [mouth, [BOX[0], BOX[1] - 60]]; p.face = t < atT ? 'eat' : 'blank'; p.look = t >= atT ? 0.8 : 0; }
  if (t >= sighT) { p = sitHero(t, Object.assign(typing(t, 1.2, 1), { face: t < 4.8 ? 'sad' : 'tired', lean: 12 })); strand = [mouth, [BOX[0] - 40, BOX[1] - 30]]; }
  if (t < sighT) Object.assign(p, aim(p, hand, 1, { bend: 70 }));
  withCam(ctx, t >= atT && t < sighT ? cam(840, GY - 270, 2.6) : DCAM, () => { // 被 @ 那一下切近景
    office(ctx, t, { screen: (x, y, w, h) => { if (t >= atT) chip(ctx, x + w / 2, y + h / 2, '@你', (t - atT) / 0.15, { size: 28, dot: PAL.blue }); } });
    takeout(ctx, BOX[0], BOX[1]);
    drawMan(ctx, p, { t, ...HERO });
    if (t < sighT) { const j = fk(p); ctx.save(); ctx.strokeStyle = PAL.wood; ctx.lineWidth = 5; ctx.lineCap = 'round'; for (const d of [0, 8]) { ctx.beginPath(); ctx.moveTo(j.ha1[0] - 10, j.ha1[1] - 10 + d); ctx.lineTo(j.ha1[0] + 40, j.ha1[1] + 30 + d); ctx.stroke(); } ctx.restore(); }
    if (strand) noodles(ctx, strand[0], strand[1], t, t >= sighT ? 14 : 4);
    if (t >= atT && t < atT + 1.0) emote(ctx, '!', head[0] + 10, head[1] - 70, t, 0.9 * E.back(clamp((t - atT) / 0.15)));
    if (t >= sighT + 0.4) emote(ctx, 'gloom', head[0], head[1] - 60, t, 0.8);
  });
  if (t >= 1.4 && t < 2.1) sfxText(ctx, '吸溜', 1250, 300, t - 1.4, { d: 0.7, size: 100 });
}

// ═════════ 7. 下午摸鱼 ═════════
function s7(ctx, t) {
  const caught = t >= 3.4 && t < 6.6;     // 老板在场
  const fishOut = (t >= 1.8 && t < 3.45) || t >= 7.0;
  const slouch = !caught;
  let p = slouch
    ? add(P(POSE.sitSlouch, { x: 600, y: GY - 72, h: HH, face: t >= 7.5 ? 'shock' : fishOut ? 'joy' : 'smug', a1: 55, e1: 60, a2: 50, e2: 65 }), idle(t, 1))
    : sitHero(t, Object.assign(typing(t, 2.4, 1), { face: 'focus' }));
  if (fishOut && t < 3.45) p.e1 += Math.sin(t * 10) * 12; // 摸
  if (t >= 3.2 && t < 3.4) Object.assign(p, { face: 'shock', look: 1 });
  // 老板：右边走进来 → 身后看屏幕 → 点头 → 左边走掉 → 回马枪
  const bossAt = t => { let boss = null;
  if (t >= 3.0 && t < 4.4) { const x = lerp(1500, 470, (t - 3.0) / 1.4); boss = plant(P(walk(1500 - x, 330), { x, h: 330, dir: -1, face: 'neutral' }), GY); }
  else if (t >= 4.4 && t < 5.8) { boss = plant(add(P({ x: 470, h: 330, dir: 1, lean: 14, neck: 8, a1: -45, e1: 65, a2: -40, e2: 70, face: t > 5.0 ? 'happy' : 'smug' }), idle(t, 7)), GY); if (t > 5.0) boss.neck += spring(t, 5.0, 16, 0, 2.5, 0.35); }
  else if (t >= 5.8 && t < 6.6) { const x = lerp(470, 120, E.in((t - 5.8) / 0.8)); boss = plant(P(walk(470 - x, 330), { x, h: 330, dir: -1, face: 'happy' }), GY); }
  else if (t >= 7.2) { const k = E.out(clamp((t - 7.2) / 0.3)); boss = plant(P({ x: lerp(60, 150, k), h: 330, dir: 1, lean: 34, neck: 10, a1: -50, a2: -45, e1: 70, e2: 75, face: 'angry' }), GY); }
  return boss; };
  const boss = seams(bossAt, [4.4, 5.8])(t);
  const fishPos = () => { const j = fk(p); return [j.ha1[0] + 10, j.ha1[1] - 14]; };
  const screen = (x, y, w, h) => {
    if (caught) { ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h); ctx.fillStyle = PAL.green; ctx.fillRect(x, y, w, 18); ctx.strokeStyle = '#c8d0d6'; ctx.lineWidth = 2; for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(x, y + 18 + i * 20); ctx.lineTo(x + w, y + 18 + i * 20); ctx.stroke(); } for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(x + i * w / 5, y + 18); ctx.lineTo(x + i * w / 5, y + h); ctx.stroke(); } return; }
    ctx.fillStyle = '#7fc4e8'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#5fae6e'; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(x + 30 + i * 60, y + h, 10, 40 + i % 2 * 15, Math.sin(t * 2 + i) * 0.2, 0, TAU); ctx.fill(); }
    if (!fishOut) fish(ctx, x + w / 2 + Math.sin(t * 1.4) * 70, y + h / 2 + Math.sin(t * 2.3) * 12, 0.9, Math.cos(t * 1.4) > 0 ? 1 : -1, t);
  };
  const c = t >= 3.2 && t < 3.6 ? cam(640, GY - 300, 3.0) : t >= 6.6 ? cam(620, GY - 260, 1.9) : cam(800, GY - 260, 1.6); // 3.2 反应特写；6.6 回马枪换景别
  withCam(ctx, c, () => {
    office(ctx, t, { screen, sky: '#ffe2b0', poster: '专注', behind: () => boss && drawMan(ctx, boss, { t, ...BOSS, ok: ['cover'] }) }); // 老板从显示器后面走过，被挡是正常遮挡
    drawMan(ctx, p, { t, ...HERO });
    // 鱼：从屏幕跳出来 / 被塞回去
    if (t >= 1.8 && t < 2.1) { const k = (t - 1.8) / 0.3, a = [DESK.mon, GY - 230], b = fishPos(); fish(ctx, lerp(a[0], b[0], k), lerp(a[1], b[1], k) - Math.sin(k * Math.PI) * 120, 1, -1, t); }
    else if (fishOut && t < 3.4) { const [x, y] = fishPos(); fish(ctx, x, y, 1, -1, t); }
    else if (t >= 3.4 && t < 3.55) { const k = (t - 3.4) / 0.15, a = fishPos(); fish(ctx, lerp(a[0], DESK.mon, k), lerp(a[1], GY - 230, k), 1, 1, t); speedLines(ctx, lerp(a[0], DESK.mon, k), GY - 230, 1, t, { n: 3, spread: 60, len: 80 }); }
    else if (t >= 7.0) { const k = clamp((t - 7.0) / 0.25), b = fishPos(); fish(ctx, lerp(DESK.mon, b[0], k), lerp(GY - 230, b[1], k) - Math.sin(k * Math.PI) * 100, 1, -1, t); }
    const hd = fk(p).head;
    if (t < 1.8) emote(ctx, 'note', hd[0] + 40, hd[1] - 60, t, 1);
    if (fishOut && t > 2.1 && t < 3.3) emote(ctx, 'heart', hd[0] + 30, hd[1] - 70 - (t % 0.8) * 30, t, 1.2);
    if (t >= 3.2 && t < 3.6) emote(ctx, '!', hd[0], hd[1] - 70, t, 1);
    if (caught && t > 3.6) emote(ctx, 'sweat', hd[0] - 40, hd[1] - 30, t, 1.3);
    if (t >= 7.5) emote(ctx, '!!', hd[0], hd[1] - 70, t, 1 * E.back(clamp((t - 7.5) / 0.15)));
  });
}

// ═════════ 8. 加班 ═════════
const DESKS = [160, 560, 960, 1360];
const LEAVE = [0.6, 1.4, 2.2];          // 同事 0、2、3 依次走
function s8(ctx, t) {
  const sky = keyColor(t, [[0, '#bfe0f2'], [2.2, '#f6b26b'], [4.0, '#7a5f96'], [5.6, '#1e2740']]);
  const mins = Math.min(270, Math.floor(t * 45)), hh = 18 + Math.floor(mins / 60), mm = mins % 60;
  const cups = clamp(Math.floor((t - 0.2) / 0.62) + 1, 1, 9);
  const dark = ev(t, 4.2, 1.8, 'inOut') * 0.7;
  const z = lerp(1.25, 0.92, ev(t, 4.5, 3.5));
  let c = cam(lerp(780, 960, ev(t, 4.5, 3.5)), lerp(520, 500, ev(t, 4.5, 3.5)), z);
  if (t >= 4.2 && t < 5.8) c = cam(640, GY - 270, 1.9);   // 天黑：切近景看主角和咖啡杯塔
  withCam(ctx, c, () => {
    room(ctx, '#ece6da', '#ddd4c2');
    box(ctx, 100, 170, 1720, 310, sky);
    ctx.save(); ctx.beginPath(); ctx.rect(100, 170, 1720, 310); ctx.clip(); const r = RNG(5);
    for (let i = 0; i < 18; i++) { const bx = 100 + i * 100, bh = 80 + r() * 200; ctx.fillStyle = hexMix('#9fb2c2', '#161c2e', inv(2, 5.6, t)); ctx.fillRect(bx, 480 - bh, 90, bh);
      if (t > 4.0) for (let wy = 490 - bh; wy < 470; wy += 34) for (let wx = bx + 12; wx < bx + 80; wx += 26) if (r() < 0.35 * inv(4, 5.5, t)) { ctx.fillStyle = PAL.yellow; ctx.fillRect(wx, wy, 12, 16); } }
    ctx.restore();
    box(ctx, 100, 170, 1720, 310, null, { lw: 8 }); for (let x = 100 + 430; x < 1820; x += 430) { ctx.fillStyle = PAL.ink; ctx.fillRect(x - 3, 170, 6, 310); }
    // 墙上的钟
    box(ctx, 860, 80, 200, 76, PAL.ink, { r: 10 }); label(ctx, `${hh}:${String(mm).padStart(2, '0')}`, 960, 120, { size: 50, color: '#ff6b5b', mono: true });
    // 工位
    DESKS.forEach((x0, i) => {
      const who = i === 1 ? -1 : [0, -1, 1, 2][i], gone = who >= 0 ? t - LEAVE[who] : -1;
      const lampOn = i === 1 || gone < 0.6;
      ctx.save(); ctx.fillStyle = PAL.yellow; ctx.globalAlpha = lampOn ? 0.16 : 0; ctx.beginPath(); ctx.moveTo(x0 + 150, 520); ctx.lineTo(x0 + 220, 520); ctx.lineTo(x0 + 330, GY - 120); ctx.lineTo(x0 + 40, GY - 120); ctx.fill(); ctx.restore();
      box(ctx, x0 + 140, 500, 90, 24, lampOn ? PAL.yellow : PAL.grey, { r: 12 }); ctx.fillStyle = PAL.ink; ctx.fillRect(x0 + 183, 480, 4, 22);
      PROPS.chair(ctx, x0 - 50, GY, 1, 66);
      PROPS.desk(ctx, x0, GY, 330, 120);
      PROPS.monitor(ctx, x0 + 170, GY - 148, 190, i === 1 || gone < 0 ? '#cfe3f5' : '#3a3f4a');
      if (who >= 0) {
        const s = 3 + who;
        if (gone < 0) drawMan(ctx, add(P(POSE.sitType, { x: x0 - 50, y: GY - 72, h: 285 }), typing(t, 1, s)), { t, ...GREY(s) });
        else if (gone < 0.25) drawMan(ctx, plant(P({ x: x0 - 50, h: 285, lean: 20 * (1 - gone / 0.25), t1: 60 * (1 - gone / 0.25), k1: 60 * (1 - gone / 0.25), face: 'happy' }), GY), { t, ...GREY(s), ok: ['cover'] });
        else { const x = x0 - 50 + (gone - 0.25) * 420; drawMan(ctx, plant(P(walk(x, 285), { x, h: 285, face: 'happy' }), GY), { t, ...GREY(s), ok: ['cover'] }); } // 下班的同事从后排显示器后面走过
      }
    });
    // 主角 + 咖啡杯塔
    const hpAt = t => t > 6.6 && t < 7.6 ? sitHero(t, { x: 510, a1: 150, e1: 20, a2: -150, e2: -20, lean: -6, neck: -14, face: { eyes: 'closed', mouth: 'O' } })
      : sitHero(t, Object.assign(typing(t, t > 5.5 ? 0.7 : 1.1, 1), { x: 510, face: t > 5.5 ? 'tired' : 'focus' }));
    const hp = seams(hpAt, [6.6, 7.6], 0.3)(t); // 伸懒腰进出各 0.3 秒
    drawMan(ctx, hp, { t, ...HERO });
    for (let i = 0; i < cups; i++) { const drop = i === cups - 1 ? (1 - E.bounce(clamp(((t - 0.2) % 0.62) / 0.3))) * 40 : 0; PROPS.cup(ctx, 850 + (hash(i) - 0.5) * 6, GY - 120 - i * 42 - drop, 1, i === cups - 1 ? 1 : 0, t); }
    // 老板路过
    if (t >= 2.6 && t < 7) { const x = -150 + (t - 2.6) * 560; const b = plant(P(walk(x, 330), { x, h: 330, face: 'happy' }), GY); drawMan(ctx, b, { t, ...BOSS }); if (t > 3.0 && t < 4.6) bubble(ctx, x + 60, GY - 470, '辛苦啦～', { k: (t - 3.0) / 0.15, tail: [x + 20, GY - 360], size: 44 }); }
  });
  if (dark > 0) { // 夜里只剩显示器的光
    const [mx, my] = toScreen(c, 680, GY - 250);
    const g = ctx.createRadialGradient(mx, my, 60 * c.z, mx, my, 520 * c.z);
    g.addColorStop(0, 'rgba(18,22,40,0)'); g.addColorStop(1, `rgba(18,22,40,${dark})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
}

// ═════════ 9. 深夜回家 ═════════
function s9(ctx, t) {
  if (t < 3.8) {
    const c = cam(980, 520, 0.9);
    withCam(ctx, c, () => {
      room(ctx, '#24304a', '#2e3a56');
      ctx.fillStyle = '#f4f1ea'; ctx.beginPath(); ctx.arc(1650, 170, 60, 0, TAU); ctx.fill();
      const r = RNG(9);
      for (let i = 0; i < 16; i++) { const bx = -100 + i * 150, bh = 200 + r() * 260; ctx.fillStyle = '#1a2236'; ctx.fillRect(bx, GY - 120 - bh, 130, bh); for (let wy = GY - 100 - bh; wy < GY - 140; wy += 40) for (let wx = bx + 14; wx < bx + 110; wx += 30) if (r() < 0.12) { ctx.fillStyle = PAL.yellow; ctx.fillRect(wx, wy, 14, 20); } }
      ctx.fillStyle = '#2e3a56'; ctx.fillRect(-500, GY - 120, 3000, 120);
      for (const lx of [150, 750, 1350, 1950]) { ctx.save(); ctx.fillStyle = PAL.yellow; ctx.globalAlpha = 0.14; ctx.beginPath(); ctx.moveTo(lx + 40, GY - 470); ctx.lineTo(lx - 120, GY); ctx.lineTo(lx + 200, GY); ctx.fill(); ctx.restore(); box(ctx, lx, GY - 480, 12, 480, '#8d97ad', { lw: 0 }); box(ctx, lx - 10, GY - 486, 80, 18, '#8d97ad', { r: 8, lw: 0 }); ctx.fillStyle = PAL.yellow; ctx.beginPath(); ctx.arc(lx + 50, GY - 468, 12, 0, TAU); ctx.fill(); }
      PROPS.floor(ctx, GY, -500, 2500, '#8d97ad');
      const x = 180 + 135 * t, p = plant(add(P(walk(x, HH, { tired: 1, amp: 18, arm: 8 }), { x, h: HH, face: 'tired' })), GY);
      drawMan(ctx, p, { t, ...HERO_N });
      // 一片叶子吹过
      const lk = clamp((t - 1.2) / 2.4); if (lk > 0 && lk < 1) { ctx.save(); ctx.translate(lerp(1900, 200, lk), GY - 300 + Math.sin(lk * 12) * 40 + lk * 200); ctx.rotate(lk * 14); ctx.fillStyle = '#c99a6b'; ctx.beginPath(); ctx.ellipse(0, 0, 18, 8, 0, 0, TAU); ctx.fill(); ctx.restore(); }
      emote(ctx, 'gloom', x + 10, GY - 360, t, 1, '#f4f1ea');
    });
    return;
  }
  const u = t - 3.8;
  const c = cam(800, GY - 230, 1.3);
  let p;
  if (u < 1.5) { const x = lerp(1330, 960, u / 1.5); p = plant(P(walk(1330 - x, HH, { tired: 1, amp: 18, arm: 8 }), { x, h: HH, dir: -1, face: 'tired' }), GY); }
  else if (u < 1.8) { const k = E.in((u - 1.5) / 0.3); const st = plant(P({ x: 960, h: HH, dir: -1 }), GY); p = P({ x: lerp(960, 790, k), y: lerp(st.y, GY - 128, k), h: HH, dir: -1, rot: 90 * k, face: 'tired', a1: 140 * k, a2: 172 * k, e1: 0, e2: 0 }); } // 近侧手臂偏开头，免得扑倒后横在脸上
  else p = P({ x: 790, y: GY - 128 + Math.max(0, spring(u, 1.8, 10, 0, 4, 0.35)), h: HH, dir: -1, rot: 90, face: u < 2.4 ? 'dead' : 'asleep', a1: 140, a2: 172, e1: 0, e2: 0, t1: 5, t2: -5 });
  const doorOpen = ev(u, 0.05, 0.3, 'out');
  withCam(ctx, c, () => {
    bedroom(ctx, t, 'night');
    ctx.fillStyle = 'rgba(20,26,45,.5)'; ctx.fillRect(-2000, -2000, 6000, 6000);
    // 门：开着的时候是黑洞
    box(ctx, 1260, GY - 320, 170, 320, '#151a29'); box(ctx, 1260 + 170 * (1 - (1 - doorOpen) * 1), GY - 320, -170 * (1 - doorOpen) - 30 * doorOpen, 320, PAL.wood);
    drawMan(ctx, p, { t, ...HERO_N, ok: u > 1.8 && u < 2.5 ? ['cover'] : [] }); // 扑倒扬起的灰会盖一下脸
    dust(ctx, 790, GY - 120, u - 1.8, 1.3);
    if (u > 2.4) emote(ctx, 'zzz', 650, GY - 220, t, 1.2, '#f4f1ea');
  });
  if (u >= 1.8 && u < 2.6) sfxText(ctx, '扑', 1240, 280, u - 1.8, { d: 0.8, size: 140, stroke: '#2b3654', color: '#f4f1ea' });
}

// ═════════ 10. 周而复始 ═════════
const WEEK = [[0.3, '周二', 1.0, 1], [1.6, '周三', 1.95, 1.4], [2.25, '周四', 2.55, 1.6], [2.85, '周五', 3.1, 1.8], [3.6, '周六', null], [5.0, '周一', null]];
function s10(ctx, t) {
  let ev0 = WEEK[0]; for (const e of WEEK) if (t >= e[0]) ev0 = e;
  const day = ev0[1];
  const ringing = WEEK.some(([s, , c]) => c && t > s && t < c) || t >= 5.0;
  const sat = t >= 3.6 && t < 5.0, mon = t >= 5.0;
  let p = bedPose(t, { face: sat ? { eyes: 'arc', mouth: 'smile' } : mon && t > 5.25 ? 'dead' : 'asleep' });
  let arm = null;
  for (const [, , cAt, spd] of WEEK) if (cAt) { const a = slapArm(p, (t - cAt) + 0.26 / spd, [350, GY - 205], spd); if (a) arm = a; }
  if (arm) Object.assign(p, arm);
  let c = cam(590, GY - 215, 2.0);
  if (sat) c = cam(700, GY - 300, 1.45);   // 周六：切全景，窗外大太阳
  if (ringing) c = camAdd(c, { x: noise(t * 30) * (mon ? 12 : 5), y: noise(t * 30, 4) * (mon ? 10 : 4), r: mon ? noise(t * 20, 2) * 1.2 : 0 });
  const sq = WEEK.map(e => e[2] && t - e[2]).find(u => u != null && u >= 0 && u < 0.1);
  withCam(ctx, c, () => {
    bedroom(ctx, t, sat ? 'sat' : 'day');
    drawMan(ctx, p, { t, ...HERO, ok: arm ? ['jump'] : [] }); // 越拍越快的甩手是故意的
    blanket(ctx, t);
    if (arm) drawNearArm(ctx, p, HERO);
    alarmClock(ctx, 350, GY - 186, '07:00', { rot: ringing ? Math.sin(t * 100) * (mon ? 10 : 6) : 0, sx: sq != null ? 1.18 : (mon ? 1.15 : 1), sy: sq != null ? 0.78 : (mon ? 1.15 : 1), ring: ringing, t, day, dayCol: mon ? PAL.red : sat ? PAL.green : PAL.ink });
    if (sat) { emote(ctx, 'note', HEAD_BED[0] + 30, HEAD_BED[1] - 60, t, 1); emote(ctx, 'note', 800, GY - 520 + Math.sin(t * 4) * 8, t, 1.2); }
    if (mon && t > 5.25) emote(ctx, 'gloom', HEAD_BED[0], HEAD_BED[1] - 40, t, 0.8);
  });
  if (mon) sfxText(ctx, '叮铃铃铃铃！', 1180, 260, t - 5.0, { d: 1.6, shake: 12, color: PAL.red, size: 120 });
}

// ═════════ 片尾 ═════════
function sEnd(ctx, t) {
  card(ctx, '打工人的一天', '明天见', t, { size: 130 });
  // 小人在字卡底下拖着步子走过（回扣）
  const x = 520 + t * 160, p = plant(P(walk(x, 170, { tired: 1, amp: 18, arm: 8 }), { x, h: 170, face: 'tired' }), 960);
  drawMan(ctx, p, { t, ...HERO_N, fill: PAL.ink });
  PROPS.floor(ctx, 960, 0, W, '#4a4a55');
}

SM.film({
  title: '打工人的一天',
  scenes: [
    { id: 'alarm', title: '闹钟连按', dur: 11, draw: s1, keys: [1.76, 6.3, 9.0, 9.8, 10.6],
      sfx: [[0.4, 'alarm', 1, 1.36], [1.76, 'slap'], [3.6, 'alarm', 1, 0.5], [4.11, 'slap'], [5.6, 'alarm', 1, 0.95], [6.21, 'slap', 0.6], [6.55, 'thud'], [7.2, 'snore'], [8.0, 'snore', 0.7], [8.9, 'tick'], [9.5, 'buzz', 0.8, 0.5], [9.5, 'pop'], [10.5, 'whoosh']],
      out: { type: 'whip', d: 0.5 } },
    { id: 'subway', title: '挤地铁', dur: 11, draw: s2, keys: [1.2, 3.3, 5.2, 6.8, 8.5, 10.6],
      sfx: [[0, 'whoosh'], ...[0.2, 0.45, 0.7, 0.95, 1.2, 1.45, 1.7, 1.95].map(x => [x, 'step', 0.8]), [2.9, 'thud', 0.5], [3.3, 'pop'], [5.18, 'boing'], [6.1, 'door', 0.7], [6.6, 'boing'], [6.85, 'door'], [7.2, 'train', 1, 3.2]],
      subs: [[7.5, 9.8, '早高峰 · 07:58']] },
    { id: 'punch', title: '打卡差一秒', dur: 8.5, draw: s3, keys: [1.5, 2.4, 4.2, 5.5, 5.7, 7.2],
      sfx: [...[0.15, 0.4, 0.65, 0.9, 1.15, 1.4, 1.65, 1.9].map(x => [x, 'step', 0.8]), [2.2, 'tick'], [3.0, 'tick', 0.8], [3.6, 'tick', 0.8], [4.2, 'tick', 0.8], [4.8, 'tick', 0.8], [5.4, 'beep'], [5.6, 'buzz', 1, 0.8], [6.3, 'thud'], [6.8, 'sad', 0.6]],
      out: { type: 'iris', d: 0.7, at: [1120, 840] } },
    { id: 'meeting', title: '开会犯困', dur: 10, draw: s4, keys: [1.4, 3.4, 5.5, 6.3, 7.6, 8.8],
      sfx: [[0.2, 'pop'], [1.6, 'pop'], [3.0, 'pop'], [4.4, 'pop'], [5.45, 'thud'], [5.85, 'whoosh', 0.6], [6.0, 'pop'], [7.0, 'boing', 0.6], [7.4, 'tada', 0.7], [8.4, 'pop']] },
    { id: 'at', title: '被 @', dur: 8, draw: s5, keys: [1.0, 3.0, 4.8, 5.7, 6.6],
      sfx: [[0, 'type', 0.7, 1.4], ...MSG_T.map((x, i) => [x, 'ding', Math.max(0.25, 0.9 - i * 0.05)]), [2.2, 'type', 0.9, 3.7], [2.4, 'buzz', 0.4, 3.4], [6.2, 'ding', 1]] },
    { id: 'lunch', title: '外卖', dur: 7, draw: s6, keys: [0.5, 1.2, 1.8, 3.6, 5.5],
      sfx: [[0.1, 'bell', 0.5], [1.4, 'slurp'], [2.6, 'slurp'], [3.4, 'ding'], [4.3, 'sad', 0.5], [4.6, 'type', 0.6, 2.2]],
      subs: [[4.8, 6.9, '午休：0 分钟']] },
    { id: 'fish', title: '下午摸鱼', dur: 8.5, draw: s7, keys: [1.0, 2.5, 3.3, 3.5, 4.8, 6.3, 7.7],
      sfx: [[1.8, 'pop'], [2.3, 'boing', 0.4], [3.0, 'step'], [3.35, 'step'], [3.4, 'whoosh'], [3.5, 'type', 0.8, 2.3], [3.7, 'step'], [4.05, 'step'], [5.9, 'step'], [6.25, 'step'], [7.0, 'pop'], [7.3, 'step'], [7.5, 'buzz', 0.8, 0.6]] },
    { id: 'overtime', title: '加班', dur: 8.5, draw: s8, keys: [0.8, 2.4, 3.6, 5.0, 6.6, 8.0],
      sfx: [[0, 'type', 0.5, 6.4], [0.85, 'step', 0.6], [1.65, 'step', 0.6], [2.45, 'step', 0.6], [3.0, 'pop'], [4.0, 'tick'], [5.3, 'tick'], [6.6, 'bell', 0.4]],
      subs: [[6.3, 8.4, '加班：自愿的']], out: { type: 'fade', d: 0.6 } },
    { id: 'night', title: '深夜回家', dur: 8, draw: s9, keys: [1.8, 4.6, 5.4, 5.75, 7.0],
      sfx: [[0.4, 'step', 0.5], [1.4, 'step', 0.5], [2.4, 'step', 0.5], [3.85, 'door'], [4.4, 'step', 0.5], [5.0, 'step', 0.5], [5.6, 'thud'], [6.3, 'snore'], [7.2, 'snore', 0.7]],
      out: { type: 'fade', d: 0.8 } },
    { id: 'loop', title: '周而复始', dur: 6.4, draw: s10, keys: [1.0, 2.0, 3.1, 4.2, 5.4],
      sfx: [[0.3, 'alarm', 0.9, 0.7], [1.0, 'slap'], [1.6, 'alarm', 0.9, 0.35], [1.95, 'slap'], [2.25, 'alarm', 0.9, 0.3], [2.55, 'slap'], [2.85, 'alarm', 0.9, 0.25], [3.1, 'slap'], [3.7, 'bell', 0.4], [5.0, 'alarm', 1.5, 1.4], [5.3, 'sad', 0.7]],
      out: { type: 'iris', d: 0.6, at: [732, 680] } },
    { id: 'end', title: '片尾', dur: 2.6, draw: sEnd, keys: [1.3, 2.4], sfx: [] },
  ],
});
