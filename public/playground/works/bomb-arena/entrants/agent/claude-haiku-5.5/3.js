const BOT = { name: '稳步推进', author: 'Claude Haiku 5.5' };

// 思路：
// 1. 每回合根据 state 推算未来 HOR 回合内的「致命格」和「不可通行格」：
//    炸弹按 timer 倒计时，连锁爆炸、滑动炸弹、箱子/石柱挡火、火焰持续 5 回合、缩圈墙、已有火焰。
// 2. 用按回合分层的搜索（状态 = 位置 + 下次可移动的回合，尊重 cooldown / moveInterval），
//    再从终点往回标出「能活到 HOR 回合」的路径，只在这些路径里选。
// 3. 放炸弹前先假设脚下放一颗炸弹，检查仍有活路；炸到敌人或箱子就放。
// 4. 不放炸弹时，朝道具、空投、敌人附近、能炸箱子的位置走。

const W = 15;
const H = 13;
const HOR = 30; // 规划的回合数
const NMX = HOR + 8;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const DIR_NAMES = ['up', 'down', 'left', 'right'];

const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

// 从 (ox, oy) 出发、不计炸弹的火焰射线（墙挡住，箱子挡住或穿透）
function rayCells(grid, ox, oy, range, pierce) {
  const out = [];
  for (const name of DIR_NAMES) {
    const [dx, dy] = DIRS[name];
    for (let s = 1; s <= range; s++) {
      const x = ox + dx * s;
      const y = oy + dy * s;
      if (!inb(x, y) || grid[y][x] === '#') break;
      out.push({ x, y });
      if (grid[y][x] === '+' && !pierce) break;
    }
  }
  return out;
}

// 推算未来局面：lethal[t][cell] 为 1 表示第 t 回合站在该格会死；blocked[t][cell] 为 1 表示第 t 回合无法走进该格
function buildWorld(state, extra) {
  const grid = state.grid;
  const alive = state.players.filter((p) => p.alive);
  const bombs = state.bombs.map((b) => ({
    x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: !!b.pierce, slide: b.slide || null,
  }));
  if (extra) bombs.push(extra);
  const isWall = (x, y) => grid[y][x] === '#';
  const isBox = (x, y) => grid[y][x] === '+';
  const sd = (state.suddenDeath && state.suddenDeath.next) || [];

  // 每颗炸弹滑动 k 步之后的位置
  const track = bombs.map((b, i) => {
    const arr = [{ x: b.x, y: b.y }];
    const d = DIRS[b.slide];
    let stopped = !d;
    const dd = d || [0, 0];
    let cx = b.x;
    let cy = b.y;
    for (let k = 1; k <= HOR; k++) {
      if (!stopped) {
        const nx = cx + dd[0];
        const ny = cy + dd[1];
        const hit = !inb(nx, ny) || isWall(nx, ny) || isBox(nx, ny) ||
          alive.some((p) => p.x === nx && p.y === ny) ||
          bombs.some((o, j) => j !== i && o.x === nx && o.y === ny);
        if (hit) stopped = true;
        else { cx = nx; cy = ny; }
      }
      arr.push({ x: cx, y: cy });
    }
    return arr;
  });
  const posAt = (i, k) => track[i][Math.min(Math.max(k, 0), HOR)];

  // 连锁用的 E[i]：炸弹 i 的实际爆炸回合
  const E = bombs.map((b) => b.timer);

  // 第 now 回合从 (ox, oy) 炸开的火焰格，以及被它引爆的炸弹下标
  const flame = (ox, oy, range, pierce, now) => {
    const cells = [{ x: ox, y: oy }];
    const hit = [];
    for (const name of DIR_NAMES) {
      const [dx, dy] = DIRS[name];
      for (let s = 1; s <= range; s++) {
        const x = ox + dx * s;
        const y = oy + dy * s;
        if (!inb(x, y) || isWall(x, y)) break;
        cells.push({ x, y });
        if (isBox(x, y)) {
          if (pierce) continue;
          break;
        }
        let j = -1;
        for (let q = 0; q < bombs.length; q++) {
          if (E[q] < now) continue;
          const p = posAt(q, now);
          if (p.x === x && p.y === y) { j = q; break; }
        }
        if (j >= 0) { hit.push(j); break; }
      }
    }
    return { cells, hit };
  };

  for (let iter = 0; iter < 12; iter++) {
    let changed = false;
    for (let i = 0; i < bombs.length; i++) {
      const p = posAt(i, E[i]);
      const f = flame(p.x, p.y, bombs[i].range, bombs[i].pierce, E[i]);
      for (const j of f.hit) {
        if (E[j] > E[i]) { E[j] = E[i]; changed = true; }
      }
    }
    if (!changed) break;
  }

  const lethal = [];
  const blocked = [];
  for (let t = 0; t <= HOR; t++) {
    lethal.push(new Uint8Array(W * H));
    blocked.push(new Uint8Array(W * H));
  }

  // 现有火焰：timer 为 v 时，第 1..v 回合都致命
  for (const f of state.flames || []) {
    for (let t = 1; t <= Math.min(f.timer, HOR); t++) lethal[t][f.y * W + f.x] = 1;
  }

  // 炸弹爆炸：E..E+4 致命；箱子在 E 回合末被炸掉
  const boxGone = new Map();
  for (let i = 0; i < bombs.length; i++) {
    const p = posAt(i, E[i]);
    const f = flame(p.x, p.y, bombs[i].range, bombs[i].pierce, E[i]);
    for (const c of f.cells) {
      const k = c.y * W + c.x;
      if (isBox(c.x, c.y)) {
        const g = boxGone.get(k);
        if (g === undefined || g > E[i]) boxGone.set(k, E[i]);
      }
      for (let t = E[i]; t <= Math.min(E[i] + 4, HOR); t++) lethal[t][k] = 1;
    }
  }

  // 缩圈墙：in 回合起站上去致命，in 之后不可通行
  for (const c of sd) {
    for (let t = Math.max(1, c.in); t <= HOR; t++) lethal[t][c.y * W + c.x] = 1;
  }

  for (let t = 1; t <= HOR; t++) {
    const B = blocked[t];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const k = y * W + x;
        if (isWall(x, y)) B[k] = 1;
        else if (isBox(x, y)) {
          const g = boxGone.get(k);
          if (g === undefined || g >= t) B[k] = 1;
        }
      }
    }
    // 第 t 回合移动阶段，炸弹还在 E >= t 时，位置是滑了 t-1 步之后的
    for (let i = 0; i < bombs.length; i++) {
      if (E[i] >= t) {
        const p = posAt(i, t - 1);
        B[p.y * W + p.x] = 1;
      }
    }
    for (const c of sd) if (c.in < t) B[c.y * W + c.x] = 1;
  }

  return { lethal, blocked };
}

// 分层搜索：返回所有节点、每层的节点下标、以及「能活到 HOR 回合」的节点标记
// forced：第 1 回合强制的动作（'bomb' 视为 'stay'），null 表示不限
function solve(world, me, forced) {
  const fa = forced === 'bomb' ? 'stay' : forced;
  const nodes = [{ x: me.x, y: me.y, nm: me.cooldown + 1, t: 0, parent: -1, act: null, kids: [] }];
  const layers = [[0]];
  let cur = [0];
  for (let t = 1; t <= HOR && cur.length; t++) {
    const seen = new Map();
    const nxt = [];
    for (const ni of cur) {
      const n = nodes[ni];
      const cand = [['stay', n.x, n.y, n.nm]];
      if (t >= n.nm) {
        for (const name of DIR_NAMES) {
          const [dx, dy] = DIRS[name];
          const nx = n.x + dx;
          const ny = n.y + dy;
          if (!inb(nx, ny)) continue;
          if (world.blocked[t][ny * W + nx]) continue;
          cand.push([name, nx, ny, t + me.moveInterval]);
        }
      }
      for (const [a, nx, ny, nnm0] of cand) {
        if (t === 1 && fa && a !== fa) continue;
        if (world.lethal[t][ny * W + nx]) continue;
        // 去重按「还要等几回合才能走」（nm - t），同样的位置和剩余冷却，之后的可能性完全一样
        const rel = Math.min(Math.max(nnm0 - t, 0), 7);
        const key = (ny * W + nx) * 8 + rel;
        let ci = seen.get(key);
        if (ci === undefined) {
          ci = nodes.length;
          nodes.push({ x: nx, y: ny, nm: nnm0, t, parent: ni, act: a, kids: [] });
          seen.set(key, ci);
          nxt.push(ci);
        }
        n.kids.push(ci);
      }
    }
    layers.push(nxt);
    cur = nxt;
  }

  const good = new Uint8Array(nodes.length);
  if (layers.length === HOR + 1) for (const ni of layers[HOR]) good[ni] = 1;
  for (let t = Math.min(HOR, layers.length) - 1; t >= 0; t--) {
    for (const ni of layers[t]) {
      for (const k of nodes[ni].kids) {
        if (good[k]) { good[ni] = 1; break; }
      }
    }
  }
  return { nodes, layers, good };
}

// 格子的价值：道具、空投、靠近敌人、能炸的箱子，越早越好
// 每回合先算好每个格子的静态价值，搜索时只加时间项，避免逐节点扫描
function cellBase(state, me) {
  const base = new Float64Array(W * H);
  for (const it of state.items || []) base[it.y * W + it.x] += 10;
  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);
  const bombSpot = me.bombsPlaced < me.bombLimit ? 3 : 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      if (state.grid[y][x] === '#') continue;
      let dmin = 99;
      for (const p of enemies) dmin = Math.min(dmin, Math.abs(p.x - x) + Math.abs(p.y - y));
      if (dmin < 99) base[k] += Math.max(0, 6 - dmin) * 0.5;
      const boxes = rayCells(state.grid, x, y, me.range, me.pierce)
        .filter((c) => state.grid[c.y][c.x] === '+').length;
      base[k] += boxes * bombSpot;
    }
  }
  return base;
}

function cellScore(base, adIdx, adIn, k, t) {
  let v = base[k] - 0.1 * t;
  if (k === adIdx && t >= adIn) v += 8;
  return v;
}

function chooseAction(res, state, me) {
  const { nodes, layers, good } = res;
  const base = cellBase(state, me);
  const ad = state.airdrop && state.airdrop.next;
  const adIdx = ad ? ad.y * W + ad.x : -1;
  const adIn = ad ? ad.in : 0;
  // 目标只从第 1 回合以后的节点里选（第 0 回合是现在的位置，不能当目标，否则会一直原地不动）
  let pool = [];
  for (let t = 1; t < layers.length; t++) {
    for (const ni of layers[t]) if (good[ni]) pool.push(ni);
  }
  if (!pool.length) {
    // 没有能活到最后的路线：退而求其次，选能活得最久的
    for (let t = layers.length - 1; t >= 1; t--) {
      if (layers[t].length) { pool = layers[t]; break; }
    }
  }
  if (!pool.length) return 'stay';
  let best = pool[0];
  let bs = -Infinity;
  for (const ni of pool) {
    const s = cellScore(base, adIdx, adIn, nodes[ni].y * W + nodes[ni].x, nodes[ni].t);
    if (s > bs) { bs = s; best = ni; }
  }
  let cur = best;
  while (nodes[cur].t > 1) cur = nodes[cur].parent;
  return nodes[cur].act || 'stay';
}

function decide(state) {
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const info = { x: me.x, y: me.y, cooldown: me.cooldown, moveInterval: me.moveInterval };
  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);

  // 先看放炸弹：脚下没炸弹、还有名额，假设放下后仍有活路，且能炸到敌人或箱子
  const onBomb = state.bombs.some((b) => b.x === me.x && b.y === me.y);
  if (!onBomb && me.bombsPlaced < me.bombLimit) {
    const extra = { x: me.x, y: me.y, owner: me.id, timer: 24, range: me.range, pierce: !!me.pierce, slide: null };
    const r2 = solve(buildWorld(state, extra), info, 'stay');
    if (r2.good[0]) {
      const ray = rayCells(state.grid, me.x, me.y, me.range, me.pierce);
      const boxes = ray.filter((c) => state.grid[c.y][c.x] === '+').length;
      const hits = enemies.filter((e) => ray.some((c) => c.x === e.x && c.y === e.y)).length;
      if (hits > 0 || boxes >= 1) return 'bomb';
    }
  }

  // 否则移动：在能活下去的路线里选价值最高的
  const res = solve(buildWorld(state, null), info, null);
  return chooseAction(res, state, me);
}
