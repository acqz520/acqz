// 稳扎稳打：先保命（前瞻 30 回合都有安全路，模拟滑动炸弹和踢炸弹），再去抢箱子、道具和敌人。
const BOT = { name: '稳扎稳打', author: 'Haiku 5.5' };

const W = 15, HT = 13, HOR = 30, MAXK = 40, CDS = 8;
const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
const DV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const ITEM_VAL = { kick: 9, pierce: 9, bomb: 7, speed: 7, fire: 6 };

function inB(x, y) { return x >= 0 && y >= 0 && x < W && y < HT; }
function ci(x, y) { return y * W + x; }

function decide(state) {
  try {
    return think(state);
  } catch (e) {
    return 'stay';
  }
}

// 一颗炸弹在 (x,y) 的火焰覆盖的格子（含自己所在格）
function flameCells(s, x0, y0, range, pierce, bombAt) {
  const out = [ci(x0, y0)];
  for (const [, dx, dy] of DIRS) {
    for (let i = 1; i <= range; i++) {
      const x = x0 + dx * i, y = y0 + dy * i;
      if (!inB(x, y)) break;
      const g = s.grid[y][x];
      if (g === '#') break;
      const c = ci(x, y);
      out.push(c);
      if (g === '+' && !pierce) break;
      if (bombAt.has(c)) break;
    }
  }
  return out;
}

// 危险图。extra：假设我放下的炸弹；kickIdx/kickDir：假设把第 kickIdx 颗炸弹踢向 kickDir
// lethal[格 * MAXK + 回合] = 1 表示该回合站在这格会死
function buildWorld(s, extra, kickIdx, kickDir) {
  const bombs = s.bombs.map((b) => ({
    x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: !!b.pierce,
    dir: b.slide && DV[b.slide] ? DV[b.slide] : null,
  }));
  if (kickIdx !== undefined) bombs[kickIdx].dir = kickDir;
  if (extra) bombs.push(extra);
  // 滑动炸弹假设我会走开，所以不算自己；其它活人会挡住它
  const occ = new Set(s.players.filter((p) => p.alive && p.id !== s.me).map((p) => ci(p.x, p.y)));
  const bombAt = new Map();
  bombs.forEach((b, i) => { bombAt.set(ci(b.x, b.y), i); occ.add(ci(b.x, b.y)); });
  // 滑动炸弹在第 t 回合结束时的位置（活人和其它炸弹会挡住）
  const posAt = (b, t) => {
    let x = b.x, y = b.y;
    if (b.dir) {
      for (let i = 0; i < t; i++) {
        const nx = x + b.dir[0], ny = y + b.dir[1];
        if (!inB(nx, ny) || s.grid[ny][nx] !== '.' || occ.has(ci(nx, ny))) break;
        x = nx; y = ny;
      }
    }
    return [x, y];
  };
  const reachOf = (i) => {
    const b = bombs[i];
    const [px, py] = posAt(b, T[i]);
    return flameCells(s, px, py, b.range, b.pierce, bombAt);
  };
  // 连锁：实际爆炸回合取最小值
  const T = bombs.map((b) => b.timer);
  for (let iter = 0; iter <= bombs.length; iter++) {
    let changed = false;
    for (let i = 0; i < bombs.length; i++) {
      for (const c of reachOf(i)) {
        const j = bombAt.get(c);
        if (j !== undefined && j !== i && T[i] < T[j]) { T[j] = T[i]; changed = true; }
      }
    }
    if (!changed) break;
  }
  const lethal = new Uint8Array(W * HT * MAXK);
  const mark = (c, a, b) => {
    for (let k = Math.max(1, a); k <= Math.min(b, MAXK - 1); k++) lethal[c * MAXK + k] = 1;
  };
  bombs.forEach((_, i) => { for (const c of reachOf(i)) mark(c, T[i], T[i] + 4); });
  for (const f of s.flames || []) mark(ci(f.x, f.y), 1, f.timer);
  if (s.suddenDeath && s.suddenDeath.next) {
    for (const e of s.suddenDeath.next) mark(ci(e.x, e.y), e.in, MAXK - 1);
  }
  const blocked = new Uint8Array(W * HT);
  for (let y = 0; y < HT; y++) for (let x = 0; x < W; x++) blocked[ci(x, y)] = s.grid[y][x] === '.' ? 0 : 1;
  for (const b of bombs) blocked[ci(b.x, b.y)] = 1;
  return {
    blocked,
    isLethal: (c, k) => k < MAXK && lethal[c * MAXK + k] === 1,
  };
}

// 从 (sx,sy)（第 1 回合结束时）出发往后模拟，cd = 第 2 回合开始时的冷却。
// 返回能活到的最大回合，>= HOR 即安全。状态 id = 格 * CDS + 冷却。
function depth(w, sx, sy, cd, mi) {
  let cur = [ci(sx, sy) * CDS + cd];
  for (let k = 2; k <= HOR; k++) {
    const seen = new Uint8Array(W * HT * CDS);
    const nxt = [];
    for (const id of cur) {
      const cell = id >> 3, c = id & 7;
      const x = cell % W, y = (cell - x) / W;
      if (!w.isLethal(cell, k)) {
        const nid = cell * CDS + (c > 0 ? c - 1 : 0);
        if (!seen[nid]) { seen[nid] = 1; nxt.push(nid); }
      }
      if (c === 0) {
        for (const [, dx, dy] of DIRS) {
          const nx = x + dx, ny = y + dy;
          if (!inB(nx, ny)) continue;
          const n = ci(nx, ny);
          if (w.blocked[n] || w.isLethal(n, k)) continue;
          const nid = n * CDS + (mi - 1);
          if (!seen[nid]) { seen[nid] = 1; nxt.push(nid); }
        }
      }
    }
    if (nxt.length === 0) return k - 1;
    cur = nxt;
  }
  return HOR;
}

// 静态 BFS 距离（不管时间），用于找目标和朝目标走
function distField(w, sx, sy) {
  const dist = new Int16Array(W * HT).fill(999);
  if (!inB(sx, sy)) return dist;
  const start = ci(sx, sy);
  const q = [start];
  dist[start] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    const x = c % W, y = (c - x) / W;
    for (const [, dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!inB(nx, ny)) continue;
      const n = ci(nx, ny);
      if (w.blocked[n] || dist[n] !== 999) continue;
      dist[n] = dist[c] + 1;
      q.push(n);
    }
  }
  return dist;
}

// 在 (x,y) 放炸弹能炸到的价值：箱子 2 分，敌人 8 分
function blastValue(s, x, y, range, pierce, enemyAt) {
  let v = enemyAt.has(ci(x, y)) ? 8 : 0;
  for (const [, dx, dy] of DIRS) {
    for (let i = 1; i <= range; i++) {
      const cx = x + dx * i, cy = y + dy * i;
      if (!inB(cx, cy)) break;
      const g = s.grid[cy][cx];
      if (g === '#') break;
      if (g === '+') { v += 2; if (!pierce) break; }
      if (enemyAt.has(ci(cx, cy))) v += 8;
    }
  }
  return v;
}

function think(s) {
  const t0 = Date.now();
  const me = s.players.find((p) => p.id === s.me);
  if (!me || !me.alive) return "stay";
  const base = buildWorld(s, null);
  const mi = me.moveInterval;
  const myI = ci(me.x, me.y);
  const stayCd = me.cooldown > 0 ? me.cooldown - 1 : 0;
  const enemyAt = new Set(s.players.filter((p) => p.alive && p.id !== me.id).map((p) => ci(p.x, p.y)));

  // 候选动作：每个动作算出之后能活到的回合数
  const cands = [];
  if (!base.isLethal(myI, 1)) {
    cands.push({ action: 'stay', x: me.x, y: me.y, d: depth(base, me.x, me.y, stayCd, mi), bomb: false });
  }
  if (me.cooldown === 0) {
    for (const [name, dx, dy] of DIRS) {
      const nx = me.x + dx, ny = me.y + dy;
      if (!inB(nx, ny)) continue;
      const c = ci(nx, ny);
      if (base.blocked[c] || base.isLethal(c, 1)) continue;
      cands.push({ action: name, x: nx, y: ny, d: depth(base, nx, ny, mi - 1, mi), bomb: false });
    }
    // 踢炸弹：人留在原地，炸弹朝这个方向滑一格起
    if (me.kick && Date.now() - t0 < 25) {
      for (const [name, dx, dy] of DIRS) {
        const nx = me.x + dx, ny = me.y + dy;
        const bi = s.bombs.findIndex((b) => b.x === nx && b.y === ny && !b.slide);
        if (bi < 0) continue;
        const fx = nx + dx, fy = ny + dy;
        if (!inB(fx, fy) || s.grid[fy][fx] !== '.') continue;
        if (s.bombs.some((b) => b.x === fx && b.y === fy)) continue;
        if (s.players.some((p) => p.alive && p.x === fx && p.y === fy)) continue;
        const wk = buildWorld(s, null, bi, [dx, dy]);
        if (wk.isLethal(myI, 1)) continue;
        cands.push({ action: name, x: me.x, y: me.y, d: depth(wk, me.x, me.y, mi - 1, mi), bomb: false });
      }
    }
  }
  const onBomb = s.bombs.some((b) => b.x === me.x && b.y === me.y);
  const myBlast = blastValue(s, me.x, me.y, me.range, !!me.pierce, enemyAt);
  if (me.bombsPlaced < me.bombLimit && !onBomb && myBlast >= 4) {
    const wb = buildWorld(s, { x: me.x, y: me.y, timer: 24, range: me.range, pierce: !!me.pierce });
    if (!wb.isLethal(myI, 1)) {
      cands.push({ action: 'bomb', x: me.x, y: me.y, d: depth(wb, me.x, me.y, stayCd, mi), bomb: true });
    }
  }

  // 放炸弹的价值够高、且能跑掉，就直接放
  const bombC = cands.find((c) => c.bomb);
  if (bombC && bombC.d >= HOR && myBlast >= 4) return 'bomb';

  // 找目标格：炸弹能炸到的价值 + 道具 + 空投，减去路程
  const dm = distField(base, me.x, me.y);
  const itemAt = new Map((s.items || []).map((it) => [ci(it.x, it.y), ITEM_VAL[it.type] || 0]));
  const air = s.airdrop && s.airdrop.next ? s.airdrop.next : null;
  // 缩圈快开始时，把决战区中间当目标，别缩在角落里
  const sdSoon = !!(s.suddenDeath && s.tick >= s.suddenDeath.startTick - 40);
  let goal = null, best = -Infinity;
  for (let y = 0; y < HT && Date.now() - t0 < 30; y++) {
    for (let x = 0; x < W; x++) {
      const c = ci(x, y);
      if (base.blocked[c] || dm[c] > 25) continue;
      let tv = blastValue(s, x, y, me.range, !!me.pierce, enemyAt) + (itemAt.get(c) || 0);
      if (air && air.x === x && air.y === y) tv += 8;
      if (sdSoon && x >= 5 && x <= 9 && y >= 5 && y <= 7) tv += 6;
      if (tv < 4) continue;
      const sc = tv - 0.5 * dm[c];
      if (sc > best) { best = sc; goal = c; }
    }
  }
  const dg = goal !== null ? distField(base, goal % W, Math.floor(goal / W)) : null;

  // 选动作：先看能活到多久（安全优先），再看离目标近不近；stay 排第一，平手时保持不动
  let pick = null, pickKey = -Infinity;
  for (const c of cands) {
    if (c.bomb && c.d >= HOR) continue;
    const primary = c.d >= HOR ? HOR + 1 : c.d;
    const gd = dg ? dg[ci(c.x, c.y)] : 0;
    const key = primary * 1000 - gd;
    if (key > pickKey) { pickKey = key; pick = c; }
  }
  if (!pick) return 'stay';
  return pick.action;
}
