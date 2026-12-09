/* stickman.js — 火柴人动画 kit（canvas 2D，确定性，可内联进单文件 HTML）
 *
 * 一切画面都是时间 t 的纯函数：同一个 t 永远画出同一帧，所以能拖进度、能逐帧导出。
 * 禁止 Math.random() 和 Date.now()；随机用 SM.RNG(seed)，噪声用 SM.noise(x, seed)。
 *
 * 模块：数学/缓动 · 关键帧 · 骨骼与绘制 · 动作库（走跑跳坐打字……）· 表情 · 情绪符号与特效
 *       · 通用道具 · 镜头 · 转场 · 字幕 · 合成音效 · 播放器（播放/暂停/拖进度/分段跳转/导出接口）
 *
 * 角度约定（全部用度）：
 *   肢体 0° = 竖直向下，正值 = 朝角色面朝的方向（向前）摆。
 *   躯干 lean 0° = 竖直向上，正值 = 前倾。rot = 整个人绕髋部旋转（摔倒、躺下、飞扑用）。
 *   肘 e 正值 = 小臂再往前/往上折；膝 k 正值 = 小腿往后折（正常膝盖方向）。
 *   dir = 1 面朝右，-1 面朝左。1 号肢体（a1/e1/t1/k1）是靠近镜头的那一侧，最后画。
 */
(function (root) {
  'use strict';
  const W = 1920, H = 1080;
  const D2R = Math.PI / 180;
  const TAU = Math.PI * 2;

  // ───────────────────────── 数学 ─────────────────────────
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const inv = (a, b, v) => (b === a ? 0 : clamp((v - a) / (b - a)));
  function RNG(seed) { // mulberry32
    let s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let r = Math.imul(s ^ (s >>> 15), 1 | s);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  // 1D 值噪声，-1..1，平滑
  function noise(x, seed = 0) {
    const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    return lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) * 2 - 1;
  }

  // ───────────────────────── 缓动 ─────────────────────────
  const E = {
    linear: t => t,
    in: t => t * t * t,
    out: t => 1 - Math.pow(1 - t, 3),
    inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    sine: t => 0.5 - Math.cos(Math.PI * t) / 2,
    snap: t => 1 - Math.pow(1 - t, 5),           // 起步极快、长时间落定：甩头、抬手指
    back: t => { const s = 1.9; return 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2); }, // 过冲约 10%
    backIn: t => { const s = 1.7; return (s + 1) * t * t * t - s * t * t; },   // 先往反方向退一点（自带预备）
    elastic: t => (t === 0 || t === 1 ? t : Math.pow(2, -9 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1),
    bounce: t => { const n = 7.5625, d = 2.75;
      if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
      if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; },
    hold: t => (t >= 1 ? 1 : 0),                  // 定格到下一个关键帧再跳
  };
  const ease = e => (typeof e === 'function' ? e : E[e || 'inOut']);
  // 事件进度：从 t0 开始、持续 d 秒，返回 0..1（已缓动）
  const ev = (t, t0, d, e = 'inOut') => ease(e)(clamp((t - t0) / d));
  // 在 [t0, t0+d] 内从 a 变到 b
  const tween = (t, t0, d, a, b, e = 'inOut') => lerp(a, b, ev(t, t0, d, e));

  // ───────────────────────── 关键帧 ─────────────────────────
  // keys: [[时间, 值, 进入这一帧用的缓动], ...]，值可以是数字或对象（逐字段插值；
  // 非数字字段如 face 在到达下一帧时才切换）。时间必须递增。
  function mix(a, b, u) {
    if (typeof a === 'number') return lerp(a, typeof b === 'number' ? b : a, u);
    const o = {};
    for (const k in a) o[k] = a[k];
    for (const k in b) {
      if (typeof b[k] === 'number' && typeof a[k] === 'number') o[k] = lerp(a[k], b[k], u);
      else if (!(k in a)) o[k] = b[k];
      else o[k] = u >= 1 ? b[k] : a[k];
    }
    return o;
  }
  // 分段动作的接缝：fn(t) 是用 if/else 分段写的姿势函数，bounds 是各段分界时刻。
  // 每个分界后 d 秒内，从「上一段在分界处的姿势」平滑过渡到当前段，消掉一帧突跳。
  // 故意的硬切（定格笑点、瞬间弹起）不要列进 bounds。
  function seams(fn, bounds, d = 0.1) {
    return t => {
      const p = fn(t);
      for (const b of bounds) if (t >= b && t < b + d) { const q = fn(b - 1e-4); return q && p ? mix(q, p, E.inOut((t - b) / d)) : p; }
      return p;
    };
  }
  function key(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      const [t1, v1, e] = keys[i];
      if (t < t1) {
        const [t0, v0] = keys[i - 1];
        return mix(v0, v1, ease(e)((t - t0) / (t1 - t0)));
      }
    }
    return keys[keys.length - 1][1];
  }
  // 弹簧（解析解，确定性）：从 a 弹到 b，频率 f Hz、阻尼 z（0.35≈明显过冲，0.7≈稳）
  function spring(t, t0, a, b, f = 3, z = 0.45) {
    if (t <= t0) return a;
    const x = t - t0, w = TAU * f, wd = w * Math.sqrt(1 - z * z);
    const env = Math.exp(-z * w * x);
    return b + (a - b) * env * (Math.cos(wd * x) + (z * w / wd) * Math.sin(wd * x));
  }

  // ───────────────────────── 骨骼 ─────────────────────────
  // 比例全部是身高 h 的倍数（h = 脚底到头顶）。头大 = 表情读得清；四肢等长 = 动作好算。
  const PROP = {
    headR: 0.12, neck: 0.03, torso: 0.30, shoulderAt: 0.86, // 肩膀挂在躯干 86% 处
    upperArm: 0.17, foreArm: 0.16, thigh: 0.21, shin: 0.21, foot: 0.065,
    line: 0.042,                                            // 线宽
  };
  const BASE = { x: 0, y: 0, h: 260, dir: 1, rot: 0, lean: 0, neck: 0,
    a1: 8, e1: 8, a2: -8, e2: 8, t1: 3, k1: 2, t2: -3, k2: 2, f1: 0, f2: 0, face: 'neutral', look: 0 };
  const P = (...os) => Object.assign({}, BASE, ...os);

  function vdown(deg, dir) { const r = deg * D2R; return [Math.sin(r) * dir, Math.cos(r)]; }
  // 正向运动学：返回所有关节的世界坐标
  function fk(p) {
    const h = p.h, d = p.dir, R = p.rot || 0;
    const hip = [p.x, p.y];
    const seg = (from, deg, len) => { const v = vdown(deg, d); return [from[0] + v[0] * len * h, from[1] + v[1] * len * h]; };
    const tdeg = 180 - (p.lean + R); // 躯干朝上
    const neckB = seg(hip, tdeg, PROP.torso);
    const shoulder = seg(hip, tdeg, PROP.torso * PROP.shoulderAt);
    const hdeg = 180 - (p.lean + R + (p.neck || 0));
    const head = seg(neckB, hdeg, PROP.neck + PROP.headR);
    // 整体旋转 rot 时四肢跟着刚体转：肢体角要减 R（躯干是朝上的，加 R）
    const arm = (a, e, s) => { const el = seg(shoulder, a - R, PROP.upperArm * s); return [el, seg(el, a + e - R, PROP.foreArm * s)]; };
    const leg = (th, k, f) => { const kn = seg(hip, th - R, PROP.thigh); const sh = th - k - R; const an = seg(kn, sh, PROP.shin); return [kn, an, seg(an, sh + 90 + (f || 0), PROP.foot)]; };
    const [el1, ha1] = arm(p.a1, p.e1, p.armS || 1), [el2, ha2] = arm(p.a2, p.e2, p.armS2 || 1);
    const [kn1, an1, to1] = leg(p.t1, p.k1, p.f1), [kn2, an2, to2] = leg(p.t2, p.k2, p.f2);
    return { hip, neckB, shoulder, head, el1, ha1, el2, ha2, kn1, an1, to1, kn2, an2, to2, headR: PROP.headR * h, headDeg: hdeg };
  }
  // 让一只手（1 近 / 2 远）指向目标点。够不着时 stretch=true 就把手臂拉长（橡皮手臂，只给笑点用）
  // bend = 肘部弯折角（正值 = 正常方向弯，负值是反折），手仍落在目标上；手臂要绕开头时用 bend 让肘拱过去
  // near = 要从哪个角度插值过来（比如静止位 a1）；rot 很大（躺着）时 atan 给的角可能差 360°，不给 near 插值会绕圈
  // 返回要合并进姿势的字段：{a1, e1, armS} 或 {a2, e2, armS2}
  function aim(p, target, which = 1, o = {}) {
    const j = fk(p), s = j.shoulder, dx = target[0] - s[0], dy = target[1] - s[1];
    const th = Math.atan2(dx * p.dir, dy) / D2R, a = th + (p.rot || 0);
    const U = PROP.upperArm * p.h, F = PROP.foreArm * p.h, bend = o.bend || 0, br = bend * D2R;
    const chord = Math.sqrt(U * U + F * F + 2 * U * F * Math.cos(br));      // 弯着时肩到手的直线距离
    const off = Math.atan2(F * Math.sin(br), U + F * Math.cos(br)) / D2R;   // 大臂偏离「肩→目标」连线的角度
    const sc = o.stretch ? Math.max(1, Math.hypot(dx, dy) / chord) : 1;
    let ang = a - off;
    if (o.near != null) ang -= 360 * Math.round((ang - o.near) / 360);   // 取离 near 最近的等价角，跟它插值才不会绕一大圈扫过脸
    return which === 1 ? { a1: ang, e1: bend, armS: sc } : { a2: ang, e2: bend, armS2: sc };
  }
  // 落地：把髋部 y 调到「最低的脚 = gy」，走路的上下起伏由此自动产生，脚不会陷进地面
  function plant(p, gy) {
    const j = fk(Object.assign({}, p, { y: 0 }));
    const low = Math.max(j.an1[1], j.an2[1], j.to1[1], j.to2[1]) + PROP.line * p.h * 0.5;
    return Object.assign({}, p, { y: gy - low });
  }

  // 线条「沸腾」：每 2 帧（12fps）抖一次，幅度很小，给手绘感
  const STYLE = { ink: '#1d1d22', paper: '#f4f1ea', boil: 0.7, boilFps: 12 };
  function jit(pt, t, seed, amt) {
    if (!amt) return pt;
    const b = Math.floor(t * STYLE.boilFps);
    return [pt[0] + (hash(b * 13.1 + seed) - 0.5) * 2 * amt, pt[1] + (hash(b * 7.7 + seed * 3.1) - 0.5) * 2 * amt];
  }

  // 画一个火柴人。opt: {t, color, fill(头内填充), seed, boil, alpha, width(线宽倍数), face:false 不画脸, acc:{tie:色, badge:色}}
  function drawMan(ctx, p, opt = {}) {
    const t = opt.t || 0, h = p.h, seed = opt.seed || 1;
    const amt = (opt.boil == null ? STYLE.boil : opt.boil) * (h / 260);
    const j = fk(p);
    const rec = root.SM && root.SM.TRACE ? traceMan(ctx, p, j, opt) : null;
    const J = k => jit(j[k], t, seed * 31 + k.length * 7 + k.charCodeAt(0) + k.charCodeAt(k.length - 1) * 3, amt);
    const col = opt.color || STYLE.ink;
    ctx.save();
    if (opt.alpha != null) ctx.globalAlpha *= opt.alpha;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = col; ctx.lineWidth = PROP.line * h * (opt.width || 1);
    const line = (...pts) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); };
    // 远侧肢体颜色稍淡，前后关系一眼可读
    ctx.save(); ctx.globalAlpha *= opt.farAlpha == null ? 0.82 : opt.farAlpha;
    line(J('shoulder'), J('el2'), J('ha2'));
    line(J('hip'), J('kn2'), J('an2'), J('to2'));
    ctx.restore();
    line(J('hip'), J('neckB'));
    line(J('hip'), J('kn1'), J('an1'), J('to1'));
    if (opt.acc && opt.acc.tie) drawTie(ctx, j, h, opt.acc.tie, p);
    if (opt.acc && opt.acc.badge) drawBadge(ctx, j, h, opt.acc.badge, p);
    // 头：先填纸色盖住后面的线，再描边
    const hc = J('head'), r = j.headR;
    ctx.beginPath(); ctx.arc(hc[0], hc[1], r, 0, TAU);
    ctx.fillStyle = opt.fill || STYLE.paper; ctx.fill(); ctx.stroke();
    if (opt.face !== false) drawFace(ctx, hc, r, p.dir, p.face, t, { look: p.look, tilt: j.headDeg, color: col, seed, blink: opt.blink });
    if (opt.hat) opt.hat(ctx, hc, r, p);
    line(J('shoulder'), J('el1'), J('ha1'));
    ctx.restore();
    if (rec && root.SM.TRACE.after) root.SM.TRACE.after(ctx, rec);   // 质检：画完这个人时的像素快照
    return j;
  }
  // 质检钩子：SM.TRACE 是数组时，每次 drawMan 把关节的画布像素坐标记进去（scripts/motioncheck.mjs 用）。
  // opt.id 给角色起名，跨帧对得上；opt.ok:['face','elbow',...] 标明这个镜头里是故意的，质检跳过。
  function traceMan(ctx, p, j, opt) {
    const m = ctx.getTransform(), sc = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    const J = {};
    for (const k in j) if (Array.isArray(j[k])) { const q = m.transformPoint({ x: j[k][0], y: j[k][1] }); J[k] = [q.x, q.y]; }
    const rec = { id: opt.id, h: p.h * sc, r: j.headR * sc, j: J, e1: p.e1, e2: p.e2, k1: p.k1, k2: p.k2,
      alpha: ctx.globalAlpha * (opt.alpha == null ? 1 : opt.alpha), ok: opt.ok || [] };
    root.SM.TRACE.push(rec);
    return rec;
  }
  function drawTie(ctx, j, h, color, p) {
    const a = j.neckB, b = j.hip, len = h * 0.13;
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const s = [a[0] + ux * h * 0.015 + p.dir * h * 0.012, a[1] + uy * h * 0.015];
    const e = [s[0] + ux * len, s[1] + uy * len], w = h * 0.028;
    ctx.save(); ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(s[0] - uy * w * 0.5, s[1] + ux * w * 0.5); ctx.lineTo(s[0] + uy * w * 0.5, s[1] - ux * w * 0.5);
    ctx.lineTo(e[0] + uy * w, e[1] - ux * w); ctx.lineTo(e[0] + ux * w, e[1] + uy * w); ctx.lineTo(e[0] - uy * w, e[1] + ux * w);
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  function drawBadge(ctx, j, h, color, p) {
    const a = j.neckB, b = j.hip, u = 0.45;
    const x = lerp(a[0], b[0], u) + p.dir * h * 0.035, y = lerp(a[1], b[1], u);
    ctx.save(); ctx.lineWidth = h * 0.008; ctx.strokeStyle = color;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(x, y - h * 0.02); ctx.stroke();
    ctx.fillStyle = color; ctx.fillRect(x - h * 0.025, y - h * 0.02, h * 0.05, h * 0.065);
    ctx.restore();
  }

  // ───────────────────────── 表情 ─────────────────────────
  // 脸由 眼 / 眉 / 嘴 三件组成；五官整体朝 dir 方向偏 0.28r（3/4 侧脸），所以朝向一眼可读。
  const FACES = {
    neutral: { eyes: 'dot', mouth: 'flat' },
    happy: { eyes: 'dot', mouth: 'smile' },
    joy: { eyes: 'arc', mouth: 'grin' },
    sad: { eyes: 'dot', brows: 'worried', mouth: 'frown' },
    cry: { eyes: 'arc', brows: 'worried', mouth: 'wail', tears: true },
    shock: { eyes: 'wide', brows: 'up', mouth: 'O' },
    panic: { eyes: 'wide', brows: 'worried', mouth: 'wavy', sweat: true },
    angry: { eyes: 'dot', brows: 'angry', mouth: 'frown' },
    yell: { eyes: 'dot', brows: 'angry', mouth: 'yell' },
    sleepy: { eyes: 'half', mouth: 'flat' },
    asleep: { eyes: 'closed', mouth: 'o' },
    dead: { eyes: 'x', mouth: 'wavy' },
    smug: { eyes: 'half', brows: 'up1', mouth: 'smirk' },
    tired: { eyes: 'half', brows: 'worried', mouth: 'flat', bags: true },
    blank: { eyes: 'dot', mouth: 'none' },
    focus: { eyes: 'dot', brows: 'angry', mouth: 'flat' },
    eat: { eyes: 'arc', mouth: 'chew' },
    whistle: { eyes: 'closed', brows: 'up', mouth: 'o' },
  };
  function drawFace(ctx, c, r, dir, face, t, o = {}) {
    const f = typeof face === 'string' ? (FACES[face] || FACES.neutral) : Object.assign({}, FACES.neutral, face);
    const col = o.color || STYLE.ink;
    ctx.save();
    ctx.translate(c[0], c[1]);
    const tilt = o.tilt != null ? (180 - o.tilt) * dir : 0; // 头歪了五官跟着歪
    ctx.rotate(tilt * D2R);
    ctx.scale(dir, 1);
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const lw = Math.max(1.5, r * 0.13); ctx.lineWidth = lw;
    const cx = r * 0.28, ey = -r * 0.08, ex = r * 0.3, my = r * 0.42;
    const look = (o.look || 0) * r * 0.12;
    // 自动眨眼：每 2.6–4.2 秒闭眼 0.1 秒（确定性）
    let eyes = f.eyes;
    if (o.blink !== false && (eyes === 'dot' || eyes === 'wide')) {
      const per = 2.6 + hash((o.seed || 1) * 9.1) * 1.6, ph = (t + hash(o.seed || 1) * 3) % per;
      if (ph < 0.1) eyes = 'closed';
    }
    const E2 = [cx - ex, cx + ex * 0.9];
    E2.forEach((x, i) => {
      x += look;
      const rr = r * 0.085;
      ctx.beginPath();
      switch (eyes) {
        case 'dot': ctx.arc(x, ey, rr, 0, TAU); ctx.fill(); break;
        case 'wide': ctx.lineWidth = lw * 0.8; ctx.arc(x, ey, rr * 2.2, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.arc(x + look * 0.5, ey, rr * 0.9, 0, TAU); ctx.fill(); ctx.lineWidth = lw; break;
        case 'arc': ctx.arc(x, ey + rr, rr * 1.6, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); break;
        case 'closed': ctx.moveTo(x - rr * 1.5, ey); ctx.lineTo(x + rr * 1.5, ey); ctx.stroke(); break;
        case 'half': ctx.moveTo(x - rr * 1.6, ey - rr * 0.2); ctx.lineTo(x + rr * 1.6, ey - rr * 0.2); ctx.stroke();
          ctx.beginPath(); ctx.arc(x, ey + rr * 0.2, rr * 0.8, 0, Math.PI); ctx.fill(); break;
        case 'x': { const s = rr * 1.6; ctx.moveTo(x - s, ey - s); ctx.lineTo(x + s, ey + s); ctx.moveTo(x + s, ey - s); ctx.lineTo(x - s, ey + s); ctx.stroke(); break; }
        case 'spiral': for (let a = 0; a < 12; a++) { const q = a / 12 * TAU * 2, rad = rr * 0.2 + a * rr * 0.15; ctx.lineTo(x + Math.cos(q + t * 8) * rad, ey + Math.sin(q + t * 8) * rad); } ctx.stroke(); break;
      }
      if (f.bags) { ctx.save(); ctx.lineWidth = lw * 0.6; ctx.globalAlpha *= 0.6; ctx.beginPath(); ctx.arc(x, ey + rr * 1.2, rr * 1.4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); ctx.restore(); }
    });
    // 眉毛
    const by = ey - r * 0.25;
    ctx.beginPath();
    switch (f.brows) {
      case 'angry': ctx.moveTo(E2[0] - r * 0.13, by - r * 0.06); ctx.lineTo(E2[0] + r * 0.12, by + r * 0.05); ctx.moveTo(E2[1] + r * 0.12, by - r * 0.06); ctx.lineTo(E2[1] - r * 0.12, by + r * 0.05); break;
      case 'worried': ctx.moveTo(E2[0] - r * 0.13, by + r * 0.05); ctx.lineTo(E2[0] + r * 0.12, by - r * 0.06); ctx.moveTo(E2[1] + r * 0.12, by + r * 0.05); ctx.lineTo(E2[1] - r * 0.12, by - r * 0.06); break;
      case 'up': ctx.moveTo(E2[0] - r * 0.12, by - r * 0.1); ctx.lineTo(E2[0] + r * 0.12, by - r * 0.12); ctx.moveTo(E2[1] - r * 0.12, by - r * 0.12); ctx.lineTo(E2[1] + r * 0.12, by - r * 0.1); break;
      case 'up1': ctx.moveTo(E2[0] - r * 0.12, by); ctx.lineTo(E2[0] + r * 0.12, by); ctx.moveTo(E2[1] - r * 0.12, by - r * 0.12); ctx.lineTo(E2[1] + r * 0.12, by - r * 0.08); break;
    }
    ctx.stroke();
    // 嘴
    const mx = cx + look * 0.5;
    ctx.beginPath();
    switch (f.mouth) {
      case 'flat': ctx.moveTo(mx - r * 0.16, my); ctx.lineTo(mx + r * 0.16, my); ctx.stroke(); break;
      case 'smile': ctx.arc(mx, my - r * 0.16, r * 0.22, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); break;
      case 'grin': ctx.moveTo(mx - r * 0.24, my - r * 0.06); ctx.lineTo(mx + r * 0.24, my - r * 0.06); ctx.arc(mx, my - r * 0.06, r * 0.24, 0, Math.PI); ctx.fill(); break;
      case 'frown': ctx.arc(mx, my + r * 0.16, r * 0.2, 1.2 * Math.PI, 1.8 * Math.PI); ctx.stroke(); break;
      case 'O': ctx.ellipse(mx, my, r * 0.11, r * 0.16, 0, 0, TAU); ctx.fill(); break;
      case 'o': ctx.arc(mx, my, r * 0.06, 0, TAU); ctx.stroke(); break;
      case 'wail': ctx.ellipse(mx, my, r * 0.18, r * 0.12 + Math.abs(Math.sin(t * 9)) * r * 0.05, 0, 0, TAU); ctx.fill(); break;
      case 'yell': ctx.moveTo(mx - r * 0.2, my - r * 0.1); ctx.lineTo(mx + r * 0.22, my - r * 0.12); ctx.lineTo(mx + r * 0.05, my + r * 0.18); ctx.closePath(); ctx.fill(); break;
      case 'wavy': for (let i = 0; i <= 8; i++) { const x = mx - r * 0.2 + i * r * 0.05; const y = my + Math.sin(i * 1.6 + t * 6) * r * 0.035; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); break;
      case 'smirk': ctx.moveTo(mx - r * 0.14, my + r * 0.02); ctx.quadraticCurveTo(mx + r * 0.08, my + r * 0.04, mx + r * 0.2, my - r * 0.08); ctx.stroke(); break;
      case 'chew': { const o2 = Math.abs(Math.sin(t * 10)) * r * 0.08; ctx.ellipse(mx, my, r * 0.12, r * 0.03 + o2, 0, 0, TAU); ctx.fill(); break; }
    }
    if (f.tears) { ctx.save(); ctx.strokeStyle = '#5aa7d6'; ctx.lineWidth = lw * 0.9; const k = (t * 1.6) % 1; ctx.beginPath(); ctx.moveTo(E2[1], ey + r * 0.1); ctx.lineTo(E2[1] + r * 0.04, ey + r * 0.1 + k * r * 0.6); ctx.stroke(); ctx.restore(); }
    ctx.restore();
    if (f.sweat) emote(ctx, 'sweat', c[0] - dir * r * 0.9, c[1] - r * 0.6, t, r / 30);
  }

  // ───────────────────────── 动作库 ─────────────────────────
  // 每个函数返回一个姿势（对象），可以直接 drawMan，也可以再叠加。
  const POSE = {
    stand: {},
    slump: { lean: 12, neck: 14, a1: 3, e1: 4, a2: -2, e2: 4, face: 'tired' },
    proud: { lean: -4, neck: -6, a1: -25, e1: -40, a2: 20, e2: -30, face: 'smug' },
    shrug: { a1: 35, e1: 95, a2: -35, e2: 140, neck: 6, face: 'blank' },
    cheer: { a1: 140, e1: 15, a2: -140, e2: -15, lean: -6, neck: -10, face: 'joy' },
    facepalm: { lean: 10, neck: 20, a1: 30, e1: 140, a2: -5, e2: 10, face: 'sad' },
    point: { a1: 95, e1: 0, a2: -10, e2: 15 },
    reach: { a1: 80, e1: 10, a2: 60, e2: 20, lean: 18 },
    thumbsUp: { a1: 60, e1: 80, a2: -8, e2: 10, face: 'joy' },
    hide: { t1: 70, k1: 120, t2: 50, k2: 110, lean: 40, neck: 25, a1: 150, e1: 70, a2: 130, e2: 80, face: 'panic' },
    sit: { t1: 88, k1: 88, t2: 84, k2: 86, lean: 2, a1: 12, e1: 30, a2: 8, e2: 30 },     // 椅面高 ≈ 0.25h
    sitType: { t1: 88, k1: 88, t2: 84, k2: 86, lean: 10, neck: 4, a1: 40, e1: 55, a2: 36, e2: 58, face: 'focus' },
    sitSlouch: { t1: 80, k1: 70, t2: 76, k2: 66, lean: -14, neck: 10, a1: 10, e1: 20, a2: 6, e2: 22 },
    lieBack: { rot: -90, a1: 5, e1: 5, a2: -5, e2: 5, t1: 2, k1: 0, t2: -2, k2: 0, face: 'asleep' },  // 仰躺，头朝面向的反方向
    lieFace: { rot: 90, lean: 0, a1: 10, e1: 0, a2: -10, e2: 0, t1: 3, k1: 0, t2: -3, k2: 0, face: 'dead' },
    crouch: { t1: 70, k1: 120, t2: 50, k2: 110, lean: 30, a1: -30, e1: 20, a2: -40, e2: 20 },
    hold: { a1: 55, e1: 60, a2: 50, e2: 65 },        // 双手在身前捧东西
    phone: { a1: 35, e1: 105, a2: -5, e2: 10, neck: 22, face: 'blank' },
    carry: { a1: -8, e1: 4, a2: -6, e2: 4 },
  };
  const pose = (name, over) => P(POSE[name] || {}, over || {});

  // 走路：用「走过的距离」驱动相位，所以 x 怎么动腿就怎么迈，脚不打滑。
  // 一个循环（两步）前进 stride = 4·L·sin(A)，L = 腿长。opts: {amp:25, knee:35, arm:20, lean:3, tired:0..1}
  function legLen(h) { return (PROP.thigh + PROP.shin) * h; }
  function walk(dist, h, o = {}) {
    const A = o.amp || 24, K = o.knee || 36, B = o.arm == null ? 22 : o.arm, tired = o.tired || 0;
    const stride = 4 * legLen(h) * Math.sin(A * D2R);
    const ph = (dist / stride) * TAU;
    const s = Math.sin(ph), c = Math.cos(ph);
    return {
      t1: A * s, k1: 4 + K * Math.max(0, c), t2: -A * s, k2: 4 + K * Math.max(0, -c),
      a1: -B * s, e1: 14 + 10 * Math.max(0, -c), a2: B * s, e2: 14 + 10 * Math.max(0, c),
      lean: (o.lean == null ? 3 : o.lean) + tired * 12, neck: tired * 16 + Math.sin(ph * 2) * 1.5,
      _stride: stride,
    };
  }
  // 跑：腿抬更高、小腿后踢、手臂 90° 摆、前倾 14°、带腾空。stride ≈ 走路的 1.5 倍
  function run(dist, h, o = {}) {
    const A = o.amp || 40, K = o.knee || 100, B = o.arm || 55;
    const stride = 4 * legLen(h) * Math.sin(A * D2R) * 1.5;
    const ph = (dist / stride) * TAU;
    const s = Math.sin(ph), c = Math.cos(ph);
    return {
      t1: A * s + 8, k1: 10 + K * Math.max(0, c) * 0.9 + 25 * Math.max(0, -s), t2: -A * s + 8, k2: 10 + K * Math.max(0, -c) * 0.9 + 25 * Math.max(0, s),
      a1: -B * s + 10, e1: 85, a2: B * s + 10, e2: 85, lean: o.lean == null ? 14 : o.lean, neck: -4,
      _lift: Math.abs(Math.sin(ph)) * 0.05 * h, // 腾空高度：y 减去它
      _stride: stride,
    };
  }
  // 跳：u = 跳开始后的秒数。返回 {pose 覆盖, dy(向上为负)}。默认：预备蹲 0.18s，空中 0.55s，落地缓冲 0.22s
  function jump(u, h, o = {}) {
    const c = o.crouch || 0.18, air = o.air || 0.55, land = o.land || 0.22, hgt = (o.height || 0.5) * h;
    if (u < 0) return { pose: {}, dy: 0 };
    if (u < c) { const k = E.out(u / c); return { pose: { t1: 50 * k, k1: 95 * k, t2: 40 * k, k2: 90 * k, lean: 25 * k, a1: -35 * k, a2: -45 * k, e1: 10, e2: 10 }, dy: 0 }; }
    if (u < c + air) {
      const k = (u - c) / air, y = -4 * hgt * k * (1 - k);
      const up = k < 0.5;
      return { pose: up ? { t1: 10, k1: 10, t2: -12, k2: 30, a1: 160, e1: 10, a2: 150, e2: 15, lean: -4 }
                         : { t1: 45, k1: 60, t2: 25, k2: 70, a1: 110, e1: 30, a2: 95, e2: 40, lean: 8 }, dy: y };
    }
    if (u < c + air + land) { const k = 1 - E.out((u - c - air) / land); return { pose: { t1: 55 * k, k1: 100 * k, t2: 45 * k, k2: 95 * k, lean: 22 * k, a1: 30 * k, a2: 20 * k }, dy: 0 }; }
    return { pose: {}, dy: 0 };
  }
  // 打字：坐姿上叠加，双手交替快速点按（8Hz），speed 倍数可调到「狂打」
  function typing(t, speed = 1, seed = 1) {
    const f = 8 * speed;
    return { e1: 55 + Math.max(0, Math.sin(t * f * TAU / 2 + seed)) * 18, e2: 58 + Math.max(0, Math.sin(t * f * TAU / 2 + 2.1 + seed)) * 18,
      a1: 40 + noise(t * f, seed) * 4, a2: 36 + noise(t * f, seed + 3) * 4 };
  }
  // 呼吸/待机：任何不动的人都叠上它，静止超过 0.5 秒的人看起来像死机
  function idle(t, seed = 1, amt = 1) {
    return { lean: Math.sin(t * TAU * 0.25 + seed) * 1.2 * amt, neck: Math.sin(t * TAU * 0.25 + seed + 0.8) * 1.5 * amt,
      a1: Math.sin(t * TAU * 0.25 + seed) * 1.5 * amt, a2: -Math.sin(t * TAU * 0.25 + seed) * 1.5 * amt };
  }
  // 犯困点头：u 秒内低头再猛地抬起
  function nod(u, depth = 35) { if (u < 0 || u > 1.2) return 0; return u < 0.9 ? E.sine(u / 0.9) * depth : depth * (1 - E.snap((u - 0.9) / 0.3)); }
  // 把多份姿势按字段相加（第一个是底，后面的数值字段做加法，非数值字段覆盖）
  function add(base, ...ds) {
    const o = Object.assign({}, base);
    for (const d of ds) for (const k in d) { if (k[0] === '_') continue; if (typeof d[k] === 'number' && typeof o[k] === 'number') o[k] += d[k]; else o[k] = d[k]; }
    return o;
  }

  // ───────────────────────── 情绪符号 / 特效 ─────────────────────────
  // 都画在头顶附近；s = 缩放（1 ≈ 身高 260 的人）
  function emote(ctx, kind, x, y, t, s = 1, col) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.strokeStyle = col || STYLE.ink; ctx.fillStyle = col || STYLE.ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 5;
    switch (kind) {
      case '!': ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(0, -46); ctx.lineTo(0, -8); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 8, 5.5, 0, TAU); ctx.fill(); break;
      case '!!': emote(ctx, '!', -14, 0, t, 1, col); emote(ctx, '!', 14, 0, t, 1, col); break;
      case '?': ctx.font = 'bold 64px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('?', 0, 12); break;
      case 'zzz': { ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; for (let i = 0; i < 3; i++) { const k = (t * 0.6 + i / 3) % 1; ctx.globalAlpha = Math.sin(k * Math.PI); ctx.fillText('Z', 10 + k * 40 + Math.sin(k * 6) * 6, -k * 70); } break; }
      case 'sweat': ctx.fillStyle = '#5aa7d6'; ctx.beginPath(); ctx.moveTo(0, -14); ctx.quadraticCurveTo(10, 4, 0, 8); ctx.quadraticCurveTo(-10, 4, 0, -14); ctx.fill(); break;
      case 'anger': { ctx.strokeStyle = col || '#d8342c'; ctx.lineWidth = 6; const p = 1 + Math.sin(t * 14) * 0.08; ctx.scale(p, p);
        for (let i = 0; i < 4; i++) { ctx.save(); ctx.rotate(i * Math.PI / 2 + Math.PI / 4); ctx.beginPath(); ctx.moveTo(6, -4); ctx.quadraticCurveTo(14, 0, 6, 4); ctx.stroke(); ctx.beginPath(); ctx.moveTo(4, -14); ctx.lineTo(4, -5); ctx.stroke(); ctx.restore(); } break; }
      case 'sparkle': for (let i = 0; i < 3; i++) { const a = i * 2.1 + t * 2, r = 26 + i * 8, k = 0.6 + 0.4 * Math.sin(t * 8 + i); ctx.save(); ctx.translate(Math.cos(a) * r, Math.sin(a) * r * 0.6); ctx.scale(k, k); star4(ctx, 9); ctx.restore(); } break;
      case 'lines': for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 18, -8); ctx.lineTo(i * 24, -30); ctx.stroke(); } break; // 「惊」的竖线
      case 'gloom': ctx.globalAlpha *= 0.55; ctx.lineWidth = 3; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(-40 + i * 16, -20); ctx.lineTo(-40 + i * 16, 30 + (i % 2) * 10); ctx.stroke(); } break; // 头上一片阴影竖线
      case 'heart': ctx.fillStyle = col || '#e4572e'; ctx.beginPath(); ctx.moveTo(0, 10); ctx.bezierCurveTo(-24, -6, -10, -26, 0, -12); ctx.bezierCurveTo(10, -26, 24, -6, 0, 10); ctx.fill(); break;
      case 'note': ctx.beginPath(); ctx.ellipse(-6, 8, 8, 6, -0.4, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.moveTo(1, 6); ctx.lineTo(1, -22); ctx.lineTo(14, -16); ctx.stroke(); break;
    }
    ctx.restore();
  }
  function star4(ctx, r) { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * 0.3 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); }
  // 速度线：在 (x,y) 身后画 n 条，dir = 运动方向
  function speedLines(ctx, x, y, dir, t, o = {}) {
    const n = o.n || 6, len = o.len || 120, spread = o.spread || 160;
    ctx.save(); ctx.strokeStyle = o.color || STYLE.ink; ctx.lineCap = 'round'; ctx.globalAlpha *= o.alpha || 0.55;
    for (let i = 0; i < n; i++) {
      const k = hash(i * 3.7 + Math.floor(t * 12)), yy = y + (i / (n - 1) - 0.5) * spread + (k - 0.5) * 20;
      const x0 = x - dir * (30 + k * 40); ctx.lineWidth = 3 + k * 3;
      ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x0 - dir * len * (0.6 + k * 0.6), yy); ctx.stroke();
    }
    ctx.restore();
  }
  // 冲击星（撞击、拍闹钟）：u = 撞击后的秒数，0.25 秒内炸开消失
  function impact(ctx, x, y, u, s = 1, col) {
    if (u < 0 || u > 0.3) return;
    const k = E.out(u / 0.3);
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = col || STYLE.ink; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.globalAlpha *= 1 - k * 0.8;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.3; ctx.beginPath(); ctx.moveTo(Math.cos(a) * (20 + k * 30), Math.sin(a) * (20 + k * 30)); ctx.lineTo(Math.cos(a) * (40 + k * 50), Math.sin(a) * (40 + k * 50)); ctx.stroke(); }
    ctx.restore();
  }
  // 尘土团（落地、急停）
  function dust(ctx, x, y, u, s = 1) {
    if (u < 0 || u > 0.6) return;
    const k = u / 0.6;
    ctx.save(); ctx.fillStyle = '#cfc8b8'; ctx.globalAlpha *= 1 - k;
    for (let i = -2; i <= 2; i++) { if (!i) continue; ctx.beginPath(); ctx.arc(x + i * (18 + k * 50) * s, y - 10 * s - k * 12 * s, (14 + k * 10) * s * (1 - Math.abs(i) * 0.15), 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  // 抖动线（响铃、震动的物体两侧）
  function ringLines(ctx, x, y, r, t, col) {
    ctx.save(); ctx.strokeStyle = col || STYLE.ink; ctx.lineWidth = 4; ctx.lineCap = 'round';
    const k = Math.floor(t * 16) % 2;
    for (const sgn of [-1, 1]) for (let i = 0; i < 3; i++) {
      const a = (-0.5 + i * 0.5) * 0.7, rr = r + 10 + k * 6;
      ctx.beginPath(); ctx.arc(x, y, rr + i * 0, sgn < 0 ? Math.PI - a - 0.18 : a - 0.18, sgn < 0 ? Math.PI - a + 0.18 : a + 0.18); ctx.stroke();
    }
    ctx.restore();
  }
  // 拖影：把过去几个时刻的姿势淡淡画出来（快速动作的「残影」）
  function smear(ctx, poseAt, t, o = {}) {
    const n = o.n || 3, dt = o.dt || 0.03;
    for (let i = n; i >= 1; i--) drawMan(ctx, poseAt(t - i * dt), { t, alpha: 0.12 + 0.06 * (n - i), face: false, boil: 0, color: o.color });
  }

  // ───────────────────────── 字与气泡 ─────────────────────────
  const FONT = '"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
  // 对话气泡：tail = 尾巴指向的世界坐标；k = 出现进度 0..1（back 缓动弹出）
  function bubble(ctx, x, y, text, o = {}) {
    const k = o.k == null ? 1 : o.k; if (k <= 0) return;
    const size = o.size || 40;
    ctx.save(); ctx.font = `${o.weight || 600} ${size}px ${FONT}`;
    const lines = String(text).split('\n');
    const tw = Math.max(...lines.map(l => ctx.measureText(l).width)), pw = size * 0.7, ph = size * 0.5;
    const bw = tw + pw * 2, bh = lines.length * size * 1.25 + ph * 2 - size * 0.25;
    ctx.translate(x, y); const sc = E.back(clamp(k)); ctx.scale(sc, sc);
    ctx.lineWidth = o.lw || 5; ctx.strokeStyle = o.stroke || STYLE.ink; ctx.fillStyle = o.fill || '#fff';
    ctx.beginPath();
    if (o.think) { ctx.ellipse(0, 0, bw * 0.62, bh * 0.75, 0, 0, TAU); }
    else roundRect(ctx, -bw / 2, -bh / 2, bw, bh, Math.min(28, bh / 2));
    ctx.fill(); ctx.stroke();
    if (o.tail) {
      const tx = o.tail[0] - x, ty = o.tail[1] - y, bx = clamp(tx * 0.3, -bw / 2 + 30, bw / 2 - 30), by = ty > 0 ? bh / 2 : -bh / 2;
      ctx.beginPath(); ctx.moveTo(bx - 16, by - Math.sign(ty) * 3); ctx.lineTo(tx / sc * 0.6, ty / sc * 0.6); ctx.lineTo(bx + 16, by - Math.sign(ty) * 3); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 13, by - Math.sign(ty) * 4); ctx.lineTo(bx + 13, by - Math.sign(ty) * 4); ctx.lineWidth = 8; ctx.strokeStyle = o.fill || '#fff'; ctx.stroke();
    }
    ctx.fillStyle = o.color || STYLE.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * size * 1.25 + size * 0.04));
    ctx.restore();
  }
  // 拟声词：弹出 + 轻微抖动 + 可选描边（「叮铃铃」「咚」「嘀——」）
  function sfxText(ctx, text, x, y, u, o = {}) {
    const d = o.d || 0.8; if (u < 0 || u > d) return;
    const k = E.back(clamp(u / 0.14)), fade = 1 - inv(d - 0.15, d, u);
    ctx.save(); ctx.translate(x + (o.shake ? Math.sin(u * 60) * o.shake : 0), y); ctx.rotate((o.rot || -6) * D2R); ctx.scale(k, k);
    ctx.globalAlpha *= fade; ctx.font = `900 ${o.size || 90}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = (o.size || 90) * 0.16; ctx.strokeStyle = o.stroke || STYLE.paper; ctx.strokeText(text, 0, 0);
    ctx.fillStyle = o.color || STYLE.ink; ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  function label(ctx, text, x, y, o = {}) {
    ctx.save(); ctx.font = `${o.weight || 700} ${o.size || 40}px ${o.mono ? 'Menlo,monospace' : FONT}`; ctx.textAlign = o.align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = o.color || STYLE.ink; if (o.alpha != null) ctx.globalAlpha *= o.alpha; ctx.fillText(text, x, y); ctx.restore();
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  // ───────────────────────── 通用道具 ─────────────────────────
  // 道具一律：墨色描边 5px + 纯色填充，不画渐变和阴影；颜色只用调色板里的。
  const PAL = { ink: '#1d1d22', paper: '#f4f1ea', grey: '#9b9aa3', light: '#dedad0', wood: '#c99a6b', red: '#e4572e', blue: '#3a7bd5', yellow: '#f2c14e', green: '#5fae6e', night: '#24304a' };
  function box(ctx, x, y, w, h, fill, o = {}) { ctx.save(); ctx.lineWidth = o.lw || 5; ctx.strokeStyle = o.stroke || PAL.ink; ctx.fillStyle = fill; ctx.lineJoin = 'round'; ctx.beginPath(); roundRect(ctx, x, y, w, h, o.r || 4); if (fill) ctx.fill(); if (o.lw !== 0) ctx.stroke(); ctx.restore(); }
  const PROPS = {
    // 桌子：x 是左沿，y 是地面，w 宽，top 桌面高
    desk(ctx, x, gy, w = 420, top = 120) { box(ctx, x, gy - top, w, 18, PAL.wood); for (const lx of [x + 20, x + w - 34]) box(ctx, lx, gy - top + 18, 14, top - 18, PAL.wood); },
    chair(ctx, x, gy, dir = 1, seat = 66) { box(ctx, x - 40, gy - seat, 80, 12, PAL.grey); box(ctx, x - dir * 40 - 6, gy - seat - 100, 12, 100, PAL.grey); box(ctx, x - 4, gy - seat + 12, 8, seat - 22, PAL.ink); box(ctx, x - 34, gy - 12, 68, 8, PAL.ink); },
    monitor(ctx, x, y, w = 200, screen = '#cfe3f5', draw) { const h = w * 0.62; box(ctx, x - w / 2, y - h, w, h, PAL.ink, { r: 8 }); box(ctx, x - w / 2 + 9, y - h + 9, w - 18, h - 18, screen, { lw: 0 }); if (draw) { ctx.save(); ctx.beginPath(); ctx.rect(x - w / 2 + 9, y - h + 9, w - 18, h - 18); ctx.clip(); draw(x - w / 2 + 9, y - h + 9, w - 18, h - 18); ctx.restore(); } box(ctx, x - 8, y, 16, 22, PAL.ink); box(ctx, x - 40, y + 20, 80, 8, PAL.ink); },
    keyboard(ctx, x, y, w = 150) { box(ctx, x - w / 2, y - 10, w, 12, PAL.light); },
    phone(ctx, x, y, ang = 0, s = 1, screen = '#cfe3f5') { ctx.save(); ctx.translate(x, y); ctx.rotate(ang * D2R); ctx.scale(s, s); box(ctx, -16, -28, 32, 56, PAL.ink, { r: 6 }); box(ctx, -12, -23, 24, 44, screen, { lw: 0 }); ctx.restore(); },
    cup(ctx, x, gy, s = 1, steam = 0, t = 0) { ctx.save(); ctx.translate(x, gy); ctx.scale(s, s); box(ctx, -16, -40, 32, 40, '#fff', { r: 5 }); ctx.lineWidth = 5; ctx.strokeStyle = PAL.ink; ctx.beginPath(); ctx.arc(18, -22, 9, -1.3, 1.3); ctx.stroke();
      if (steam) { ctx.globalAlpha *= steam * 0.6; ctx.lineWidth = 3; for (let i = -1; i <= 1; i += 2) { ctx.beginPath(); for (let k = 0; k < 8; k++) ctx.lineTo(i * 6 + Math.sin(k * 0.9 + t * 4 + i) * 5, -48 - k * 6); ctx.stroke(); } } ctx.restore(); },
    // 数字钟：text 如 "07:00"，blink 让冒号闪
    clock(ctx, x, y, text, o = {}) { const w = o.w || 200, h = w * 0.5; ctx.save(); ctx.translate(x, y); if (o.rot) ctx.rotate(o.rot * D2R); box(ctx, -w / 2, -h / 2, w, h, o.body || PAL.red, { r: 18 }); box(ctx, -w / 2 + 14, -h / 2 + 14, w - 28, h - 28, '#1b1f24', { lw: 0, r: 8 });
      ctx.font = `700 ${h * 0.5}px Menlo,monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = o.digit || '#ff6b5b'; ctx.fillText(text, 0, h * 0.03);
      if (o.feet !== false) { box(ctx, -w / 2 + 16, h / 2 - 2, 18, 12, PAL.ink); box(ctx, w / 2 - 34, h / 2 - 2, 18, 12, PAL.ink); } ctx.restore(); },
    bed(ctx, x, gy, w = 520) { box(ctx, x, gy - 110, w, 50, '#fff'); box(ctx, x - 16, gy - 200, 24, 200, PAL.wood); box(ctx, x + w - 8, gy - 150, 24, 150, PAL.wood); box(ctx, x, gy - 60, w, 26, PAL.wood); box(ctx, x + 14, gy - 145, 110, 38, '#fff', { r: 16 }); },
    window(ctx, x, y, w, h, sky = '#bfe0f2', draw) { box(ctx, x, y, w, h, sky); if (draw) { ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); draw(x, y, w, h); ctx.restore(); } ctx.save(); ctx.lineWidth = 8; ctx.strokeStyle = PAL.ink; ctx.strokeRect(x, y, w, h); ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); ctx.lineWidth = 6; ctx.stroke(); ctx.restore(); },
    door(ctx, x, gy, w = 160, h = 300, fill = PAL.wood) { box(ctx, x, gy - h, w, h, fill); ctx.save(); ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(x + w - 24, gy - h / 2, 8, 0, TAU); ctx.fill(); ctx.restore(); },
    plant(ctx, x, gy, s = 1) { ctx.save(); ctx.translate(x, gy); ctx.scale(s, s); ctx.fillStyle = PAL.green; ctx.strokeStyle = PAL.ink; ctx.lineWidth = 5; for (const [a, l] of [[-0.5, 70], [0, 90], [0.5, 70], [-0.25, 60], [0.25, 60]]) { ctx.save(); ctx.translate(0, -50); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, -l / 2, 13, l / 2, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.restore(); } box(ctx, -28, -54, 56, 54, PAL.red, { r: 6 }); ctx.restore(); },
    floor(ctx, gy, x0 = -4000, x1 = 6000, col = PAL.ink) { ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x0, gy); ctx.lineTo(x1, gy); ctx.stroke(); ctx.restore(); },
  };

  // ───────────────────────── 镜头 ─────────────────────────
  // cam = {x, y, z, r}：(x,y) 是画面中心对准的世界坐标，z 是缩放，r 是旋转（度）。
  // 景别：按「画面高度装下几个身高 h」定 —— 远景 4–6h，全景 1.6h，中景 1.1h（半身+手），近景 0.6h（头+肩），特写 0.35h（只有脸）
  const SHOT = { wide: 5, full: 1.6, medium: 1.1, close: 0.6, xclose: 0.35 };
  function shot(kind, cx, cy, h) { return { x: cx, y: cy, z: H / ((SHOT[kind] || kind) * h), r: 0 }; }
  function applyCam(ctx, cam) { ctx.translate(W / 2, H / 2); if (cam.r) ctx.rotate(cam.r * D2R); ctx.scale(cam.z || 1, cam.z || 1); ctx.translate(-cam.x, -cam.y); }
  // 震屏：amp 像素，u = 冲击后秒数，dur 内衰减到 0
  function shake(u, amp = 18, dur = 0.35, seed = 1) {
    if (u < 0 || u > dur) return { x: 0, y: 0, r: 0 };
    const k = Math.pow(1 - u / dur, 2) * amp;
    return { x: noise(u * 40, seed) * k, y: noise(u * 40, seed + 9) * k, r: noise(u * 30, seed + 5) * k * 0.05 };
  }
  const camAdd = (c, s) => ({ x: c.x + s.x / (c.z || 1), y: c.y + s.y / (c.z || 1), z: c.z, r: (c.r || 0) + (s.r || 0) });

  // ───────────────────────── 转场 ─────────────────────────
  // 在场景画完之后叠加。p: 0 = 完全露出，1 = 完全盖住。
  const TRANS = {
    fade(ctx, p, o) { ctx.fillStyle = o.color || '#000'; ctx.globalAlpha = p; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; },
    iris(ctx, p, o) { const c = o.at || [W / 2, H / 2]; const R = Math.hypot(W, H) * (1 - E.inOut(p)); ctx.fillStyle = o.color || '#000'; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(c[0], c[1], Math.max(0, R), 0, TAU, true); ctx.fill('evenodd'); },
    wipe(ctx, p, o) { ctx.fillStyle = o.color || STYLE.ink; const x = W * E.inOut(p); if (o.reverse) ctx.fillRect(W - x, 0, x, H); else ctx.fillRect(0, 0, x, H); },
    whip(ctx, p, o) { // 甩镜：配合场景内 ctx 横移；这里只画横向模糊条
      const k = Math.sin(Math.PI * Math.min(1, p)); ctx.save(); ctx.globalAlpha = 0.85 * k; ctx.fillStyle = o.color || STYLE.paper; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 0.5 * k; ctx.strokeStyle = STYLE.ink; ctx.lineCap = 'round';
      for (let i = 0; i < 22; i++) { const y = hash(i * 5.3) * H, l = 300 + hash(i * 2.1) * 900, x = hash(i * 8.8) * W; ctx.lineWidth = 2 + hash(i) * 6; ctx.beginPath(); ctx.moveTo(x - l / 2, y); ctx.lineTo(x + l / 2, y); ctx.stroke(); } ctx.restore(); },
  };
  // 字卡：全屏纸色底 + 大字（时间跳转「08:59」「三小时后」）
  function card(ctx, text, sub, u, o = {}) {
    ctx.save(); ctx.fillStyle = o.bg || STYLE.ink; ctx.fillRect(0, 0, W, H);
    const k = E.back(clamp(u / 0.3));
    ctx.translate(W / 2, H / 2); ctx.scale(k, k);
    label(ctx, text, 0, sub ? -40 : 0, { size: o.size || 150, color: o.color || STYLE.paper, weight: 900, mono: o.mono });
    if (sub) label(ctx, sub, 0, 90, { size: 48, color: o.subColor || PAL.grey, weight: 600 });
    ctx.restore();
  }

  // ───────────────────────── 合成音效 ─────────────────────────
  // 一律 WebAudio 现场合成：播放时按时间触发，导出时用 OfflineAudioContext 整条渲染成 WAV。
  // 音量：对白级效果 0.5，强调 0.8，背景 0.2；同一时刻最多叠 3 个。
  let noiseBuf = null;
  function getNoise(ac) {
    if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf;
    const len = ac.sampleRate * 2, b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0), r = RNG(7);
    for (let i = 0; i < len; i++) d[i] = r() * 2 - 1;
    return (noiseBuf = b);
  }
  function env(ac, g, t, a, peak, d, sus = 0) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sus || 0.0001), t + a + d); }
  function osc(ac, out, t, type, f0, f1, dur, vol, a = 0.005) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(ac, g, t, a, vol, dur); o.connect(g).connect(out); o.start(t); o.stop(t + a + dur + 0.05);
  }
  function nz(ac, out, t, dur, vol, type = 'bandpass', f0 = 1000, f1 = 1000, q = 1) {
    const s = ac.createBufferSource(); s.buffer = getNoise(ac); const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain(); env(ac, g, t, 0.01, vol, dur); s.connect(f).connect(g).connect(out); s.start(t, hash(t) * 1.5); s.stop(t + dur + 0.05);
  }
  const SFX = {
    alarm(ac, o, t, v = 1, dur = 1.6) { for (let i = 0; i < dur / 0.25; i++) { if (i % 4 === 3) continue; osc(ac, o, t + i * 0.25, 'square', 1760, 1760, 0.12, 0.12 * v, 0.002); } },
    ding(ac, o, t, v = 1) { osc(ac, o, t, 'sine', 1318, 1318, 0.5, 0.35 * v); osc(ac, o, t + 0.09, 'sine', 1760, 1760, 0.6, 0.3 * v); },
    pop(ac, o, t, v = 1) { osc(ac, o, t, 'sine', 400, 900, 0.08, 0.4 * v, 0.002); },
    thud(ac, o, t, v = 1) { osc(ac, o, t, 'sine', 140, 45, 0.25, 0.8 * v, 0.003); nz(ac, o, t, 0.08, 0.3 * v, 'lowpass', 600, 200); },
    slap(ac, o, t, v = 1) { nz(ac, o, t, 0.07, 0.7 * v, 'highpass', 1500, 900); osc(ac, o, t, 'sine', 220, 80, 0.08, 0.4 * v, 0.002); },
    whoosh(ac, o, t, v = 1, dur = 0.35) { nz(ac, o, t, dur, 0.45 * v, 'bandpass', 300, 3000, 1.5); },
    beep(ac, o, t, v = 1) { osc(ac, o, t, 'square', 2093, 2093, 0.09, 0.12 * v, 0.002); },
    buzz(ac, o, t, v = 1, dur = 0.6) { osc(ac, o, t, 'sawtooth', 110, 105, dur, 0.18 * v, 0.004); osc(ac, o, t, 'square', 116, 112, dur, 0.08 * v, 0.004); },
    type(ac, o, t, v = 1, dur = 1) { const r = RNG(Math.floor(t * 1000)); for (let x = 0; x < dur; x += 0.06 + r() * 0.05) nz(ac, o, t + x, 0.02, 0.18 * v * (0.6 + r() * 0.4), 'bandpass', 3000 + r() * 2000, 2500, 4); },
    snore(ac, o, t, v = 1) { nz(ac, o, t, 0.9, 0.22 * v, 'bandpass', 180, 260, 3); osc(ac, o, t, 'sawtooth', 70, 85, 0.9, 0.05 * v, 0.3); },
    step(ac, o, t, v = 1) { nz(ac, o, t, 0.05, 0.25 * v, 'lowpass', 900, 300); },
    tick(ac, o, t, v = 1) { nz(ac, o, t, 0.02, 0.3 * v, 'highpass', 4000, 4000, 2); },
    slurp(ac, o, t, v = 1) { nz(ac, o, t, 0.4, 0.3 * v, 'bandpass', 600, 2400, 6); },
    boing(ac, o, t, v = 1) { const n = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain(); n.type = 'sine'; n.frequency.setValueAtTime(180, t); n.frequency.exponentialRampToValueAtTime(420, t + 0.3); lfo.frequency.value = 18; lg.gain.value = 40; lfo.connect(lg).connect(n.frequency); env(ac, g, t, 0.005, 0.3 * v, 0.4); n.connect(g).connect(o); n.start(t); lfo.start(t); n.stop(t + 0.5); lfo.stop(t + 0.5); },
    door(ac, o, t, v = 1) { nz(ac, o, t, 0.25, 0.3 * v, 'lowpass', 500, 120); osc(ac, o, t + 0.02, 'triangle', 90, 60, 0.15, 0.3 * v); },
    train(ac, o, t, v = 1, dur = 3) { nz(ac, o, t, dur, 0.18 * v, 'lowpass', 300, 250, 0.7); for (let x = 0; x < dur; x += 0.45) { nz(ac, o, t + x, 0.06, 0.2 * v, 'bandpass', 900, 600, 2); nz(ac, o, t + x + 0.12, 0.06, 0.16 * v, 'bandpass', 900, 600, 2); } },
    tada(ac, o, t, v = 1) { [523, 659, 784, 1046].forEach((f, i) => osc(ac, o, t + i * 0.07, 'triangle', f, f, 0.5, 0.18 * v)); },
    sad(ac, o, t, v = 1) { [392, 370, 349, 330].forEach((f, i) => osc(ac, o, t + i * 0.35, 'triangle', f, f * (i === 3 ? 0.94 : 1), i === 3 ? 0.9 : 0.32, 0.2 * v, 0.02)); },
    bell(ac, o, t, v = 1) { osc(ac, o, t, 'sine', 880, 880, 1.2, 0.25 * v); osc(ac, o, t, 'sine', 2217, 2217, 0.6, 0.08 * v); },
  };

  // ───────────────────────── 播放器 ─────────────────────────
  // film({ title, fps, bg, scenes: [{id, title, dur, draw(ctx, t, info), sfx:[[t,'name',vol,dur]], subs:[[t0,t1,'字幕']], out:{type,d,at}}] })
  // info = { T(全片时间), dur, k(场景内进度0..1), id }
  // 转场 out：在本场景最后 d 秒盖住（iris/fade/wipe），下一场景前 d 秒反向揭开；whip 只在交界 ±d/2 叠加。
  function film(spec) {
    const fps = spec.fps || 30;
    let acc = 0;
    const scenes = spec.scenes.map(s => { const o = Object.assign({}, s, { start: acc }); acc += s.dur; return o; });
    const duration = acc;
    const cue = [];
    scenes.forEach(s => (s.sfx || []).forEach(([t, name, v, d]) => cue.push({ t: s.start + t, name, v: v == null ? 1 : v, d })));
    cue.sort((a, b) => a.t - b.t);

    // ── DOM ──
    const host = spec.mount || document.body;
    const css = `
      .smv{--ink:#1d1d22;--paper:#f4f1ea;max-width:min(100vw,calc((100vh - 86px)*16/9));margin:0 auto;font-family:${FONT};color:#eee}
      .smv canvas{width:100%;aspect-ratio:16/9;display:block;background:${spec.bg || STYLE.paper};border-radius:6px}
      .smv .bar{display:flex;align-items:center;gap:12px;padding:10px 4px 2px}
      .smv button{background:#2a2a30;color:#eee;border:0;border-radius:8px;height:36px;min-width:44px;font-size:16px;cursor:pointer}
      .smv button:hover{background:#3a3a42}
      .smv .tm{font:14px Menlo,monospace;white-space:nowrap;opacity:.85}
      .smv .track{position:relative;flex:1;height:36px;cursor:pointer}
      .smv .rail{position:absolute;left:0;right:0;top:15px;height:6px;background:#3a3a42;border-radius:3px}
      .smv .fill{position:absolute;left:0;top:15px;height:6px;background:#e4572e;border-radius:3px}
      .smv .knob{position:absolute;top:9px;width:18px;height:18px;margin-left:-9px;border-radius:50%;background:#fff}
      .smv .tick{position:absolute;top:11px;width:2px;height:14px;background:#8a8a95}
      .smv .chips{display:flex;flex-wrap:wrap;gap:6px;padding:6px 4px}
      .smv .chip{font-size:12px;padding:3px 8px;border-radius:999px;background:#2a2a30;cursor:pointer;opacity:.75}
      .smv .chip.on{background:#e4572e;opacity:1}
    `;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const wrap = document.createElement('div'); wrap.className = 'smv';
    wrap.innerHTML = `<canvas width="${W}" height="${H}"></canvas>
      <div class="bar"><button class="pp" title="空格">▶</button><button class="mute" title="M">🔊</button>
      <div class="track"><div class="rail"></div><div class="fill"></div><div class="knob"></div></div>
      <span class="tm">00:00.0 / 00:00.0</span></div><div class="chips"></div>`;
    host.appendChild(wrap);
    const cv = wrap.querySelector('canvas'), ctx = cv.getContext('2d');
    const ppB = wrap.querySelector('.pp'), muteB = wrap.querySelector('.mute'), track = wrap.querySelector('.track');
    const fill = wrap.querySelector('.fill'), knob = wrap.querySelector('.knob'), tm = wrap.querySelector('.tm'), chips = wrap.querySelector('.chips');
    scenes.forEach((s, i) => {
      if (i) { const tk = document.createElement('div'); tk.className = 'tick'; tk.style.left = (s.start / duration * 100) + '%'; track.appendChild(tk); }
      const c = document.createElement('span'); c.className = 'chip'; c.textContent = `${i + 1}. ${s.title || s.id}`; c.onclick = () => seek(s.start + 0.001); chips.appendChild(c); s.chip = c;
    });

    function sceneAt(T) { for (let i = scenes.length - 1; i >= 0; i--) if (T >= scenes[i].start) return i; return 0; }
    function drawScene(i, T) {
      const s = scenes[i], t = T - s.start;
      ctx.save(); s.draw(ctx, t, { T, dur: s.dur, k: t / s.dur, id: s.id }); ctx.restore();
    }
    function render(T) {
      T = clamp(T, 0, duration - 1e-6);
      const i = sceneAt(T), s = scenes[i], t = T - s.start;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = spec.bg || STYLE.paper; ctx.fillRect(0, 0, W, H);
      drawScene(i, T);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // 转场
      const out = s.out, prevOut = i > 0 ? scenes[i - 1].out : null;
      if (out && out.type !== 'whip' && TRANS[out.type] && t > s.dur - out.d) TRANS[out.type](ctx, inv(s.dur - out.d, s.dur, t), out);
      if (prevOut && prevOut.type !== 'whip' && TRANS[prevOut.type] && t < prevOut.d) TRANS[prevOut.type](ctx, 1 - inv(0, prevOut.d, t), prevOut);
      if (out && out.type === 'whip' && t > s.dur - out.d / 2) TRANS.whip(ctx, inv(s.dur - out.d / 2, s.dur + out.d / 2, t), out);
      if (prevOut && prevOut.type === 'whip' && t < prevOut.d / 2) TRANS.whip(ctx, inv(-prevOut.d / 2, prevOut.d / 2, t), prevOut);
      // 字幕
      (s.subs || []).forEach(([a, b, text, o]) => { if (t >= a && t < b) caption(ctx, text, t - a, b - t, o); });
      if (spec.overlay) { ctx.save(); spec.overlay(ctx, T, i); ctx.restore(); }
      return i;
    }
    // ── 播放循环 ──
    let T = 0, playing = false, last = 0, ac = null, master = null, muted = false;
    function ensureAudio() { if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination); } if (ac.state === 'suspended') ac.resume(); }
    function fire(t0, t1) { if (!ac || muted) return; for (const c of cue) if (c.t >= t0 && c.t < t1 && SFX[c.name]) SFX[c.name](ac, master, ac.currentTime + 0.01, c.v, c.d); }
    function ui(i) {
      const p = T / duration * 100; fill.style.width = p + '%'; knob.style.left = p + '%';
      tm.textContent = `${fmt(T)} / ${fmt(duration)}`; ppB.textContent = playing ? '⏸' : '▶';
      scenes.forEach((s, j) => s.chip.classList.toggle('on', j === i));
    }
    function frame(now) {
      if (playing) {
        const dt = Math.min(0.5, (now - last) / 1000); last = now; // 低帧率也按真实时间走；切走标签页回来最多跳 0.5 秒
        const T0 = T; T += dt; fire(T0, T);
        if (T >= duration) { T = duration - 1e-6; playing = false; }
      }
      ui(render(T)); requestAnimationFrame(frame);
    }
    function seek(t) { T = clamp(t, 0, duration - 1e-6); ui(render(T)); }
    function toggle() { playing = !playing; if (playing) { ensureAudio(); if (T >= duration - 0.05) T = 0; last = performance.now(); } }
    ppB.onclick = toggle;
    muteB.onclick = () => { muted = !muted; muteB.textContent = muted ? '🔇' : '🔊'; };
    cv.onclick = toggle;
    let drag = false;
    const scrub = e => { const r = track.getBoundingClientRect(); seek((clamp((e.clientX - r.left) / r.width)) * duration); };
    track.addEventListener('pointerdown', e => { drag = true; track.setPointerCapture(e.pointerId); scrub(e); });
    track.addEventListener('pointermove', e => drag && scrub(e));
    track.addEventListener('pointerup', () => (drag = false));
    addEventListener('keydown', e => {
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      else if (e.code === 'ArrowRight') seek(T + (e.shiftKey ? 1 : 1 / fps));
      else if (e.code === 'ArrowLeft') seek(T - (e.shiftKey ? 1 : 1 / fps));
      else if (e.code === 'KeyM') muteB.onclick();
      else if (/^Digit[1-9]$/.test(e.code)) { const s = scenes[+e.code.slice(5) - 1]; if (s) seek(s.start + 0.001); }
    });
    const q = new URLSearchParams(location.search);
    if (q.has('t')) T = +q.get('t') || 0;
    if (q.has('scene')) { const s = scenes.find(x => x.id === q.get('scene')) || scenes[+q.get('scene') - 1]; if (s) T = s.start + (+q.get('at') || 0); }
    if (q.has('clean')) wrap.querySelector('.bar').style.display = chips.style.display = 'none';
    requestAnimationFrame(frame);

    // ── 导出接口（scripts/export.mjs 和 stills.mjs 用）──
    async function renderAudio(sampleRate = 48000) {
      const oac = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
      const m = oac.createGain(); m.gain.value = 0.8; m.connect(oac.destination);
      for (const c of cue) if (SFX[c.name]) SFX[c.name](oac, m, Math.max(0.001, c.t), c.v, c.d);
      const buf = await oac.startRendering();
      return wavBase64(buf);
    }
    const api = {
      duration, fps, width: W, height: H, canvas: cv,
      scenes: scenes.map(s => ({ id: s.id, title: s.title, start: s.start, dur: s.dur, keys: s.keys || [], out: s.out || null, ok: s.ok || [] })),
      seek, render: t => { render(t); return true; },
      frame: (t, type = 'image/jpeg', q2 = 0.92) => { render(t); return cv.toDataURL(type, q2); },
      renderAudio, cues: cue,
    };
    root.__film = api;
    return api;
  }
  function caption(ctx, text, u, left, o = {}) {
    const a = Math.min(1, u / 0.12, left / 0.12);
    ctx.save(); ctx.globalAlpha = a; ctx.font = `700 ${o.size || 50}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 56, y = o.y || H - 92;
    ctx.fillStyle = 'rgba(20,20,24,.78)'; ctx.beginPath(); roundRect(ctx, W / 2 - w / 2, y - 40, w, 80, 16); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(text, W / 2, y + 2); ctx.restore();
  }
  function fmt(t) { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`; }
  function wavBase64(buf) {
    const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate, bytes = 44 + len * ch * 2;
    const dv = new DataView(new ArrayBuffer(bytes)); let p = 0;
    const s = str => { for (let i = 0; i < str.length; i++) dv.setUint8(p++, str.charCodeAt(i)); };
    s('RIFF'); dv.setUint32(p, bytes - 8, true); p += 4; s('WAVEfmt '); dv.setUint32(p, 16, true); p += 4; dv.setUint16(p, 1, true); p += 2; dv.setUint16(p, ch, true); p += 2;
    dv.setUint32(p, sr, true); p += 4; dv.setUint32(p, sr * ch * 2, true); p += 4; dv.setUint16(p, ch * 2, true); p += 2; dv.setUint16(p, 16, true); p += 2; s('data'); dv.setUint32(p, len * ch * 2, true); p += 4;
    const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { const v = clamp(data[c][i], -1, 1); dv.setInt16(p, v < 0 ? v * 0x8000 : v * 0x7fff, true); p += 2; }
    let bin = ''; const u8 = new Uint8Array(dv.buffer); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  root.SM = {
    W, H, D2R, TAU, clamp, lerp, inv, RNG, hash, noise, E, ev, tween, key, mix, seams, spring,
    PROP, BASE, P, POSE, pose, fk, aim, plant, drawMan, drawFace, FACES, STYLE, PAL,
    walk, run, jump, typing, idle, nod, add, legLen,
    emote, speedLines, impact, dust, ringLines, smear, bubble, sfxText, label, roundRect, box, PROPS, FONT,
    SHOT, shot, applyCam, shake, camAdd, TRANS, card, caption,
    SFX, film,
  };
})(typeof window !== 'undefined' ? window : globalThis);
