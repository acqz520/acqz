const BOT = { name: '算时炸弹', author: 'Claude' };

// 策略：模拟所有炸弹（含连锁）得到每回合的致命格；在 (格, 回合, 冷却) 空间做搜索，
// 只走“能一路活到 T 回合”的第一步；放炸弹前先验证放了之后仍能逃生；
// 目标：道具 > 能炸箱子/对手的格子 > 靠近对手 / 缩圈时去中央。
const W = 15, H = 13, N = W * H, T = 30;
const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];

function analyze(state, extra, meOver) {
  const grid = state.grid;
  const boxes = new Set();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x] === '+') boxes.add(y * W + x);
  const bombs = state.bombs.concat(extra || []).map((b) => ({ x: b.x, y: b.y, t: b.timer, range: b.range, pierce: !!b.pierce, slide: b.slide, done: false }));
  const alive = state.players.filter((p) => p.alive).map((p) => (meOver && p.id === state.me ? { x: meOver.x, y: meOver.y } : p));
  const blockUntil = new Int32Array(N);
  for (const b of bombs) blockUntil[b.y * W + b.x] = Math.max(blockUntil[b.y * W + b.x], b.t);
  // 滑动炸弹：推算终点（忽略玩家以外的随机性）
  for (const b of bombs) {
    if (!b.slide) continue;
    const d = DIRS.find((d) => d[0] === b.slide);
    if (!d) continue;
    let steps = 0;
    while (steps < b.t) {
      const nx = b.x + d[1], ny = b.y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) break;
      if (grid[ny][nx] !== '.') break;
      if (bombs.some((o) => o !== b && o.x === nx && o.y === ny)) break;
      if (alive.some((p) => p.x === nx && p.y === ny)) break;
      b.x = nx; b.y = ny; steps++;
      blockUntil[ny * W + nx] = Math.max(blockUntil[ny * W + nx], b.t);
    }
  }
  const lethal = new Uint8Array((T + 2) * N);
  const mark = (cell, from, to) => {
    for (let t = Math.max(1, from); t <= Math.min(to, T); t++) lethal[t * N + cell] = 1;
  };
  for (const f of state.flames) mark(f.y * W + f.x, 1, f.timer);
  // 连锁模拟
  const e = bombs.map((b) => b.t);
  for (;;) {
    let cur = Infinity;
    for (let i = 0; i < bombs.length; i++) if (!bombs[i].done && e[i] < cur) cur = e[i];
    if (cur === Infinity || cur > T + 5) break;
    const queue = [];
    for (let i = 0; i < bombs.length; i++) if (!bombs[i].done && e[i] === cur) queue.push(i);
    const removed = [];
    while (queue.length) {
      const i = queue.pop();
      if (bombs[i].done) continue;
      bombs[i].done = true;
      const b = bombs[i];
      mark(b.y * W + b.x, cur, cur + 4);
      for (const d of DIRS) {
        for (let s = 1; s <= b.range; s++) {
          const nx = b.x + d[1] * s, ny = b.y + d[2] * s;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) break;
          if (grid[ny][nx] === '#') break;
          const c = ny * W + nx;
          mark(c, cur, cur + 4);
          const bi = bombs.findIndex((o, j) => !o.done && o.x === nx && o.y === ny);
          if (bi >= 0) { e[bi] = cur; queue.push(bi); break; }
          if (bombs.some((o) => o.done && o.x === nx && o.y === ny)) break;
          if (boxes.has(c)) { removed.push(c); if (!b.pierce) break; }
        }
      }
    }
    for (const c of removed) boxes.delete(c);
  }
  // 缩圈落墙
  const wallFrom = new Int32Array(N).fill(9999);
  if (state.suddenDeath && state.suddenDeath.next) {
    for (const n of state.suddenDeath.next) {
      if (n.in <= T) { wallFrom[n.y * W + n.x] = n.in; mark(n.y * W + n.x, n.in, T); }
    }
  }
  return { lethal, blockUntil, wallFrom, bombs };
}

function passable(state, A, cell, k) {
  const x = cell % W, y = (cell / W) | 0;
  return state.grid[y][x] === '.' && k > A.blockUntil[cell] && k < A.wallFrom[cell];
}

// 返回可行第一步的位掩码：bit0-3 方向，bit4 原地
function search(state, A, me, forcedStay, k0, pos) {
  k0 = k0 || 1;
  if (pos) me = { x: pos.x, y: pos.y, cooldown: pos.cd, moveInterval: me.moveInterval };
  const S = 5;
  let cur = new Int32Array(N * S), nxt = new Int32Array(N * S);
  cur[(me.y * W + me.x) * S + Math.min(me.cooldown, 4)] = 1;
  const mi = me.moveInterval;
  for (let k = k0; k <= T; k++) {
    nxt.fill(0);
    let any = false;
    for (let s = 0; s < N * S; s++) {
      let m = cur[s];
      if (!m) continue;
      const cell = (s / S) | 0, cd = s % S;
      const x = cell % W, y = (cell / W) | 0;
      const ncdStay = Math.max(0, cd - 1);
      if (!A.lethal[k * N + cell]) {
        nxt[cell * S + ncdStay] |= k === k0 && k0 === 1 ? 16 : m; any = true;
      }
      if (cd === 0 && !(forcedStay && k === 1)) {
        for (let d = 0; d < 4; d++) {
          const nx = x + DIRS[d][1], ny = y + DIRS[d][2];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const nc = ny * W + nx;
          if (!passable(state, A, nc, k)) continue;
          if (A.lethal[k * N + nc]) continue;
          nxt[nc * S + Math.max(0, mi - 1)] |= k === k0 && k0 === 1 ? (1 << d) : m; any = true;
        }
      }
    }
    if (!any) return 0;
    const t = cur; cur = nxt; nxt = t;
  }
  let mask = 0;
  for (let s = 0; s < N * S; s++) mask |= cur[s];
  return mask;
}

function bombGain(state, x, y, range, pierce, enemies) {
  let g = 0;
  for (const d of DIRS) {
    for (let s = 1; s <= range; s++) {
      const nx = x + d[1] * s, ny = y + d[2] * s;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) break;
      const c = state.grid[ny][nx];
      if (c === '#') break;
      if (c === '+') { g += 1; if (!pierce) break; continue; }
      if (enemies.some((p) => p.x === nx && p.y === ny)) g += 6;
    }
  }
  if (enemies.some((p) => p.x === x && p.y === y)) g += 3;
  return g;
}

function decide(state) {
  try { return decide2(state); } catch (err) { return 'stay'; }
}

function decide2(state) {
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);
  const myCell = me.y * W + me.x;
  const A = analyze(state, null);
  const mask = search(state, A, me, false);
  const hasBombHere = state.bombs.some((b) => b.x === me.x && b.y === me.y);

  // 能否放炸弹
  let gainHere = 0, canBomb = false;
  if (me.bombsPlaced < me.bombLimit && !hasBombHere) {
    gainHere = bombGain(state, me.x, me.y, me.range, me.pierce, enemies);
    if (gainHere > 0 && !A.lethal[1 * N + myCell]) {
      const B = analyze(state, [{ x: me.x, y: me.y, timer: 24, range: me.range, pierce: me.pierce, slide: null }]);
      if (search(state, B, me, true)) canBomb = true;
    }
  }
  if (canBomb && mask) return 'bomb';

  // 踢炸弹进攻：踢出去后炸弹会滑到对手跟前
  if (me.kick && me.cooldown === 0 && mask) {
    for (const d of DIRS) {
      const bx = me.x + d[1], by = me.y + d[2];
      const bomb = state.bombs.find((b) => b.x === bx && b.y === by && !b.slide);
      if (!bomb) continue;
      const fx = bx + d[1], fy = by + d[2];
      if (fx < 0 || fy < 0 || fx >= W || fy >= H || state.grid[fy][fx] !== '.') continue;
      if (state.bombs.some((b) => b.x === fx && b.y === fy) || state.players.some((p) => p.alive && p.x === fx && p.y === fy)) continue;
      // 前方一条线上有对手，路径畅通且在炸弹倒计时内能到
      let hit = false;
      for (let s = 1; s <= 12; s++) {
        const cx = bx + d[1] * (s + 1), cy = by + d[2] * (s + 1);
        if (cx < 0 || cy < 0 || cx >= W || cy >= H || state.grid[cy][cx] !== '.') break;
        if (state.bombs.some((b) => b.x === cx && b.y === cy)) break;
        if (enemies.some((p) => p.x === cx && p.y === cy)) { hit = s <= bomb.timer + 1; break; }
      }
      if (!hit) continue;
      const st2 = Object.assign({}, state, { bombs: state.bombs.map((b) => (b === bomb ? Object.assign({}, b, { slide: d[0] }) : b)) });
      const K = analyze(st2, null);
      if (K.lethal[N + myCell]) continue;
      if (search(st2, K, Object.assign({}, me, { cooldown: me.moveInterval }), true)) return d[0];
    }
  }

  // 目标场
  const INF = 1e9;
  const field = new Array(N).fill(INF);
  const fpass = new Array(N).fill(false);
  const bombCell = new Set(A.bombs.map((b) => b.y * W + b.x));
  for (const b of state.bombs) bombCell.add(b.y * W + b.x);
  for (let c = 0; c < N; c++) {
    const x = c % W, y = (c / W) | 0;
    if (state.grid[y][x] !== '.' || bombCell.has(c)) continue;
    let ok = true;
    for (let t = 1; t <= 12; t++) if (A.lethal[t * N + c]) { ok = false; break; }
    if (A.wallFrom[c] < 40) ok = false;
    fpass[c] = ok;
  }
  const queue = [];
  const src = (c, off) => { if (fpass[c] && off < field[c]) { field[c] = off; queue.push(c); } };
  for (const it of state.items) {
    const w = it.type === 'speed' ? 1 : 0;
    src(it.y * W + it.x, w);
  }
  const ad = state.airdrop && state.airdrop.next;
  if (ad && ad.in <= 25) src(ad.y * W + ad.x, ad.in <= 12 ? 0 : 2);
  if (me.bombsPlaced < me.bombLimit) {
    for (let c = 0; c < N; c++) {
      if (!fpass[c] || c === myCell) continue;
      const x = c % W, y = (c / W) | 0;
      const g = bombGain(state, x, y, me.range, me.pierce, enemies);
      if (g >= 6) src(c, 0);
      else if (g >= 2) src(c, 1);
      else if (g >= 1) src(c, 3);
    }
  }
  if (!queue.length || state.tick >= 440) {
    for (const p of enemies) {
      for (const d of DIRS) { const nx = p.x + d[1], ny = p.y + d[2]; if (nx >= 0 && ny >= 0 && nx < W && ny < H) src(ny * W + nx, 10); }
      src(p.y * W + p.x, 10);
    }
  }
  if (state.tick >= 440) {
    for (let y = 5; y <= 7; y++) for (let x = 5; x <= 9; x++) src(y * W + x, 4);
  }
  // SPFA
  let qi = 0;
  while (qi < queue.length) {
    const c = queue[qi++];
    const x = c % W, y = (c / W) | 0;
    for (const d of DIRS) {
      const nx = x + d[1], ny = y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nc = ny * W + nx;
      if (!fpass[nc]) continue;
      if (field[c] + 1 < field[nc]) { field[nc] = field[c] + 1; queue.push(nc); }
    }
  }

  if (mask) {
    let best = null, bestScore = Infinity;
    const myF = field[myCell] >= INF ? 500 : field[myCell];
    if (mask & 16) { best = 'stay'; bestScore = myF + 0.4; }
    if (me.cooldown === 0) {
      for (let d = 0; d < 4; d++) {
        if (!(mask & (1 << d))) continue;
        const nx = me.x + DIRS[d][1], ny = me.y + DIRS[d][2];
        const nc = ny * W + nx;
        let f = field[nc] >= INF ? 500 : field[nc];
        // 没目标时尽量远离未来危险：略微偏好更晚才危险的格子
        let danger = 0;
        for (let t = 1; t <= 12; t++) if (A.lethal[t * N + nc]) { danger = 13 - t; break; }
        f += danger * 0.05 + Math.random() * 0.01;
        if (f < bestScore) { bestScore = f; best = DIRS[d][0]; }
      }
    }
    return best || 'stay';
  }
  // 无路可逃：用“我留在新位置会挡住滑动炸弹”的模型逐个试第一步
  {
    const cands = [['stay', me.x, me.y, Math.max(0, me.cooldown - 1)]];
    if (me.cooldown === 0) for (const d of DIRS) {
      const nx = me.x + d[1], ny = me.y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (state.grid[ny][nx] !== '.' || state.bombs.some((b) => b.x === nx && b.y === ny)) continue;
      cands.push([d[0], nx, ny, me.moveInterval - 1]);
    }
    for (const [a, x, y, cd] of cands) {
      const C = analyze(state, null, { x, y });
      if (C.lethal[N + y * W + x] || (a !== 'stay' && !passable(state, C, y * W + x, 1))) continue;
      if (search(state, C, me, false, 2, { x, y, cd })) return a;
    }
  }
  // 无路可逃：尽量挑当前不致命、致命来得最晚的格子
  let best = 'stay', bestT = -1;
  const lastSafe = (c) => { for (let t = 1; t <= T; t++) if (A.lethal[t * N + c]) return t; return T + 1; };
  bestT = lastSafe(myCell);
  if (me.cooldown === 0) {
    for (const d of DIRS) {
      const nx = me.x + d[1], ny = me.y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nc = ny * W + nx;
      if (!passable(state, A, nc, 1)) continue;
      const t = lastSafe(nc);
      if (t > bestT) { bestT = t; best = d[0]; }
    }
  }
  return best;
}
