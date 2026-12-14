// 炸弹擂台 bot：铁壁猎手
// 策略：
// 1. 精确危险图：算连锁爆炸的实际爆炸回合、火焰、缩圈落墙，得到每个回合每个格子是否致命。
// 2. 在 (格子, 冷却, 回合) 上做逆向动态规划，求出哪些状态能活到视野尽头，每步只走能活的动作。
// 3. 放炸弹前用假想炸弹重算一遍，确认放完自己还有活路才放。
// 4. 目标：道具和空投 > 能炸到箱子的站位 > 追敌人；后期往中央决战区靠。
const BOT = { name: '铁壁猎手', author: 'Claude' };

const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
const HZ = 34; // 规划视野

function analyze(state, extra) {
  const W = state.width, Hh = state.height, grid = state.grid, N = W * Hh;
  const bombs = state.bombs.map((b) => ({ ...b }));
  if (extra) bombs.push({ ...extra });
  const blocked = new Uint8Array(N);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) if (grid[y][x] !== '.') blocked[y * W + x] = 1;
  for (const b of bombs) blocked[b.y * W + b.x] = 1;

  // 滑动炸弹：估算爆炸时的位置
  const orig = new Set(bombs.map((b) => b.x + ',' + b.y));
  const pos = bombs.map((b) => ({ x: b.x, y: b.y }));
  bombs.forEach((b, i) => {
    if (!b.slide) return;
    const d = DIRS.find((q) => q[0] === b.slide);
    if (!d) return;
    let x = b.x, y = b.y;
    for (let k = 0; k < b.timer; k++) {
      const nx = x + d[1], ny = y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= Hh || grid[ny][nx] !== '.') break;
      if (bombs.some((o, j) => j !== i && pos[j] && o.x === nx && o.y === ny && !o.slide)) break;
      x = nx; y = ny;
    }
    pos[i] = { x, y };
  });
  const bombAt = new Map();
  pos.forEach((p, i) => bombAt.set(p.x + ',' + p.y, i));

  const blasts = bombs.map((b, i) => {
    const cells = [pos[i].y * W + pos[i].x];
    const hits = [];
    for (const [, dx, dy] of DIRS) {
      for (let r = 1; r <= b.range; r++) {
        const x = pos[i].x + dx * r, y = pos[i].y + dy * r;
        if (x < 0 || y < 0 || x >= W || y >= Hh) break;
        const c = grid[y][x];
        if (c === '#') break;
        cells.push(y * W + x);
        if (c === '+') { if (b.pierce) continue; break; }
        const j = bombAt.get(x + ',' + y);
        if (j !== undefined && j !== i) { hits.push(j); break; }
      }
    }
    return { cells, hits };
  });
  const et = bombs.map((b) => b.timer);
  for (let it = 0; it < bombs.length + 2; it++) {
    let ch = false;
    for (let i = 0; i < bombs.length; i++) {
      for (const j of blasts[i].hits) if (et[i] < et[j]) { et[j] = et[i]; ch = true; }
    }
    if (!ch) break;
  }
  const fatal = [];
  for (let t = 0; t <= HZ + 1; t++) fatal.push(new Uint8Array(N));
  for (let i = 0; i < bombs.length; i++) {
    for (const c of blasts[i].cells) {
      for (let t = et[i]; t <= et[i] + 4 && t <= HZ; t++) if (t >= 1) fatal[t][c] = 1;
    }
  }
  for (const f of state.flames) {
    for (let t = 1; t <= f.timer && t <= HZ; t++) fatal[t][f.y * W + f.x] = 1;
  }
  if (state.suddenDeath && state.suddenDeath.next) {
    for (const s of state.suddenDeath.next) {
      for (let t = Math.max(1, s.in); t <= HZ; t++) fatal[t][s.y * W + s.x] = 1;
    }
  }
  return { fatal, blocked };
}

function solve(state, fatal, blocked, me) {
  const W = state.width, Hh = state.height, N = W * Hh;
  const mi = me.moveInterval;
  const alive = new Array(HZ + 2);
  for (let k = 0; k <= HZ + 1; k++) alive[k] = new Uint8Array(N * 5);
  alive[HZ + 1].fill(1);
  const open = [];
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const g = state.grid[y][x];
    if (g !== '#' && g !== '+') open.push([x, y]);
  }
  for (let k = HZ; k >= 1; k--) {
    const nxt = alive[k + 1], cur = alive[k], fk = fatal[k];
    for (const [x, y] of open) {
      const c = y * W + x;
      for (let cd = 0; cd < 5; cd++) {
        let ok = 0;
        if (!fk[c] && nxt[c * 5 + (cd > 0 ? cd - 1 : 0)]) ok = 1;
        else if (cd === 0) {
          for (const [, dx, dy] of DIRS) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
            const nc = ny * W + nx;
            if (blocked[nc] || fk[nc]) continue;
            if (nxt[nc * 5 + Math.max(mi - 1, 0)]) { ok = 1; break; }
          }
        }
        cur[c * 5 + cd] = ok;
      }
    }
  }
  return alive;
}

// 第一步各动作是否能活
function firstOptions(state, an, alive, me, isBomb) {
  const W = state.width, Hh = state.height;
  const res = [];
  const c0 = me.y * W + me.x;
  const cd = Math.min(me.cooldown, 4);
  const mi = me.moveInterval;
  const stayOk = !an.fatal[1][c0] && alive[2][c0 * 5 + (cd > 0 ? cd - 1 : 0)] === 1;
  res.push({ name: isBomb ? 'bomb' : 'stay', ok: stayOk, c: c0, ncd: cd > 0 ? cd - 1 : 0 });
  if (isBomb) return res;
  if (cd === 0) {
    for (const [name, dx, dy] of DIRS) {
      const nx = me.x + dx, ny = me.y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
      const nc = ny * W + nx;
      if (an.blocked[nc]) continue;
      const ok = !an.fatal[1][nc] && alive[2][nc * 5 + Math.max(mi - 1, 0)] === 1;
      res.push({ name, ok, c: nc, ncd: Math.max(mi - 1, 0) });
    }
  }
  return res;
}

function bfs(state, an, srcCell) {
  const W = state.width, Hh = state.height, N = W * Hh;
  const dist = new Int16Array(N).fill(-1);
  const q = [srcCell];
  dist[srcCell] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h], x = c % W, y = (c / W) | 0;
    for (const [, dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
      const nc = ny * W + nx;
      if (dist[nc] >= 0 || an.blocked[nc]) continue;
      dist[nc] = dist[c] + 1;
      q.push(nc);
    }
  }
  return dist;
}

// 在 (x,y) 放炸弹，火焰（按射程）能不能碰到箱子 / 敌人
function bombValue(state, x, y, range, enemies) {
  const W = state.width, Hh = state.height;
  let box = false, enemy = false;
  for (const [, dx, dy] of DIRS) {
    for (let r = 1; r <= range; r++) {
      const nx = x + dx * r, ny = y + dy * r;
      if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) break;
      const g = state.grid[ny][nx];
      if (g === '#') break;
      if (g === '+') { box = true; break; }
      if (enemies.some((e) => e.x === nx && e.y === ny)) enemy = true;
    }
  }
  if (enemies.some((e) => e.x === x && e.y === y)) enemy = true;
  return { box, enemy };
}

function think(state) {
  const W = state.width, Hh = state.height;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const enemies = state.players.filter((p) => p.id !== state.me && p.alive);
  const c0 = me.y * W + me.x;

  const an = analyze(state, null);
  const alive = solve(state, an.fatal, an.blocked, me);
  const opts = firstOptions(state, an, alive, me, false);
  const okOpts = opts.filter((o) => o.ok);

  // 1. 能不能放炸弹，值不值得
  const bombHere = state.bombs.some((b) => b.x === me.x && b.y === me.y);
  if (me.bombsPlaced < me.bombLimit && !bombHere && !an.fatal[1][c0]) {
    const v = bombValue(state, me.x, me.y, me.range, enemies);
    const near = enemies.some((e) => Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= 2);
    if (v.box || v.enemy || near) {
      const extra = { x: me.x, y: me.y, owner: me.id, timer: 24, range: me.range, pierce: me.pierce, slide: null };
      const an2 = analyze(state, extra);
      const alive2 = solve(state, an2.fatal, an2.blocked, me);
      const bo = firstOptions(state, an2, alive2, me, true)[0];
      if (bo.ok) return 'bomb';
    }
  }

  if (!okOpts.length) {
    // 没有保证活的路：尽量选当前回合不致命的动作
    const alt = opts.filter((o) => !an.fatal[1][o.c]);
    if (alt.length) return alt[0].name;
    return 'stay';
  }
  if (okOpts.length === 1) return okOpts[0].name;

  // 2. 选目标
  const dist = bfs(state, an, c0);
  let best = null, bestScore = -1e9;
  const consider = (cell, score) => {
    if (cell === c0) return;
    if (dist[cell] < 0) return;
    const s = score - dist[cell];
    if (s > bestScore) { bestScore = s; best = cell; }
  };
  for (const it of state.items) {
    const bonus = it.type === 'kick' || it.type === 'pierce' ? 2 : 3;
    consider(it.y * W + it.x, 10 + bonus);
  }
  if (state.airdrop && state.airdrop.next && state.airdrop.next.in <= 30) {
    const a = state.airdrop.next;
    consider(a.y * W + a.x, 9);
  }
  for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) {
    const c = y * W + x;
    if (state.grid[y][x] !== '.' || an.blocked[c] || dist[c] < 0) continue;
    const v = bombValue(state, x, y, me.range, enemies);
    if (v.box) consider(c, 8);
    if (v.enemy) consider(c, 9);
  }
  for (const e of enemies) consider(e.y * W + e.x, 4);
  if (state.tick >= 440) consider(6 * W + 7, 30);

  let dm = null;
  if (best !== null) dm = bfs(state, an, best);
  let pick = okOpts[0], pickCost = 1e9;
  for (const o of okOpts) {
    let cost = dm && dm[o.c] >= 0 ? dm[o.c] : 500;
    if (o.name === 'stay') cost += 0.2;
    for (let t = 2; t <= 10; t++) if (an.fatal[t][o.c]) { cost += 1.5; break; }
    cost += Math.random() * 0.05;
    if (cost < pickCost) { pickCost = cost; pick = o; }
  }
  return pick.name;
}

function decide(state) {
  try {
    return think(state);
  } catch (e) {
    return 'stay';
  }
}
