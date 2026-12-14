const BOT = { name: '稳健躲炸', author: 'Haiku 5.5' };

// 向后规划的回合数：炸弹 24 回合 + 火焰 5 回合，留余量
const H = 28;
const DX = [0, 0, 0, -1, 1];          // 动作下标 0 stay,1 up,2 down,3 left,4 right
const DY = [0, -1, 1, 0, 0];
const ACTS = ['stay', 'up', 'down', 'left', 'right'];
const DIRS4 = [[0, -1], [0, 1], [-1, 0], [1, 0]];

function inside(state, x, y) {
  return x >= 0 && y >= 0 && x < state.width && y < state.height;
}

// 一颗炸弹的火焰范围：格子下标列表 + 被它连锁引爆的炸弹下标
function raySpread(state, b, bombIdx) {
  const W = state.width;
  const cells = [b.y * W + b.x];
  const chain = [];
  for (const [dx, dy] of DIRS4) {
    for (let i = 1; i <= b.range; i++) {
      const x = b.x + dx * i, y = b.y + dy * i;
      if (!inside(state, x, y)) break;
      const ch = state.grid[y][x];
      if (ch === '#') break;
      const idx = y * W + x;
      cells.push(idx);
      if (bombIdx.has(idx)) { chain.push(bombIdx.get(idx)); break; }
      if (ch === '+' && !b.pierce) break;
    }
  }
  return { cells, chain };
}

// L[t][idx] = 1 表示第 t 回合站在 idx 上会死（t = 0..H）
function buildLethal(state, bombs) {
  const W = state.width, N = state.width * state.height;
  const bombIdx = new Map();
  bombs.forEach((b, i) => bombIdx.set(b.y * W + b.x, i));
  const rays = bombs.map((b) => raySpread(state, b, bombIdx));
  const E = bombs.map((b) => b.timer);
  for (let pass = 0; pass <= bombs.length; pass++) {
    let changed = false;
    rays.forEach((r, i) => r.chain.forEach((j) => {
      if (E[i] < E[j]) { E[j] = E[i]; changed = true; }
    }));
    if (!changed) break;
  }
  const L = [];
  for (let t = 0; t <= H; t++) L.push(new Uint8Array(N));
  bombs.forEach((b, i) => {
    for (const idx of rays[i].cells) {
      for (let t = E[i]; t <= E[i] + 4 && t <= H; t++) if (t >= 1) L[t][idx] = 1;
    }
  });
  for (const f of state.flames) {
    const idx = f.y * W + f.x;
    for (let t = 1; t <= f.timer && t <= H; t++) L[t][idx] = 1;
  }
  // 缩圈的墙：第 in 回合落下，之后这格是墙，站上去（含落下那回合）即死
  const sd = state.suddenDeath;
  if (sd && sd.next) {
    for (const w of sd.next) {
      const idx = w.y * W + w.x;
      for (let t = Math.max(1, w.in); t <= H; t++) L[t][idx] = 1;
    }
  }
  return L;
}

function passable(state, x, y, bombSet) {
  if (!inside(state, x, y)) return false;
  if (state.grid[y][x] !== '.') return false;
  return !bombSet.has(y * state.width + x);
}

function boxAdj(state, x, y) {
  let n = 0;
  for (const [dx, dy] of DIRS4) {
    const nx = x + dx, ny = y + dy;
    if (inside(state, nx, ny) && state.grid[ny][nx] === '+') n++;
  }
  return n;
}

function enemyDist(x, y, enemies) {
  if (!enemies.length) return 0;
  let d = Infinity;
  for (const e of enemies) d = Math.min(d, Math.abs(e.x - x) + Math.abs(e.y - y));
  return d;
}

// 时间展开的动态规划：状态 (回合, 位置, 剩余冷却)，只沿着不致死的路径扩展。
// 只遍历可达状态（前沿表），避免每回合扫全图。
// 返回第一步动作，以及是否能活到 H 回合。
function plan(state, me, L, bombSet, forceStay, itemCells, enemies, centerW) {
  const W = state.width, Hh = state.height, N = W * Hh, CD = 8;
  const layerSize = N * CD;
  const val = new Float64Array((H + 1) * layerSize).fill(-Infinity);
  const par = new Int32Array((H + 1) * layerSize).fill(-1);
  const act = new Int8Array((H + 1) * layerSize);
  const mi = me.moveInterval;
  const layers = [[]];

  const s0 = Math.min(me.cooldown, CD - 1);          // 第 0 层的状态：p=me 的位置，cd=s0
  const start = (me.y * W + me.x) * CD + s0;
  val[start] = 0;
  layers[0].push(start);

  for (let t = 0; t < H; t++) {
    const next = [];
    for (const rel of layers[t]) {
      const s = t * layerSize + rel;
      const v = val[s];
      const p = Math.floor(rel / CD), cd = rel % CD;
      const x = p % W, y = (p - x) / W;
      for (let a = 0; a < 5; a++) {
        if (forceStay && t === 0 && a !== 0) continue;
        let nx = x, ny = y, ncd;
        if (a === 0) {
          ncd = Math.max(cd - 1, 0);
        } else {
          if (cd > 0) continue;                       // 冷却中，移动指令无效
          nx = x + DX[a]; ny = y + DY[a];
          if (!passable(state, nx, ny, bombSet)) continue;
          ncd = mi - 1;                               // 移动后 cooldown=mi，本回合结束再减 1
        }
        const nidx = ny * W + nx;
        if (L[t + 1][nidx]) continue;
        // 移动有一点点正收益：同分时不无故原地不动；拿道具 +10
        const gain = a !== 0 ? 0.01 + (itemCells.has(nidx) ? 10 : 0) : 0;
        const nrel = nidx * CD + ncd;
        const ns = (t + 1) * layerSize + nrel;
        if (val[ns] === -Infinity) next.push(nrel);
        if (v + gain > val[ns]) { val[ns] = v + gain; par[ns] = s; act[ns] = a; }
      }
    }
    layers.push(next);
  }

  // 终点：优先能活到 H 的；否则取能坚持到的最晚回合
  let best = -1, bestT = -1, bestScore = -Infinity;
  for (let t = H; t >= 1 && best < 0; t--) {
    for (const rel of layers[t]) {
      const s = t * layerSize + rel;
      const p = Math.floor(rel / CD);
      const x = p % W, y = (p - x) / W;
      const score = val[s] + 0.5 * boxAdj(state, x, y) - 0.1 * enemyDist(x, y, enemies)
        - centerW * (Math.abs(x - 6) + Math.abs(y - 6));
      if (score > bestScore) { bestScore = score; best = s; bestT = t; }
    }
  }
  if (best < 0) return { action: 'stay', survived: false };
  let cur = best;
  while (Math.floor(cur / layerSize) > 1) cur = par[cur];
  return { action: ACTS[act[cur]], survived: bestT === H };
}

// 在我脚下放炸弹能炸到的箱子数 + 敌人数的加权分
function bombScore(state, me, enemies) {
  const W = state.width;
  const enemyAt = new Set(enemies.map((e) => e.y * W + e.x));
  let score = 0;
  for (const [dx, dy] of DIRS4) {
    for (let i = 1; i <= me.range; i++) {
      const x = me.x + dx * i, y = me.y + dy * i;
      if (!inside(state, x, y)) break;
      const ch = state.grid[y][x];
      if (ch === '#') break;
      if (enemyAt.has(y * W + x)) score += 5;
      if (ch === '+') { score += 1; if (!me.pierce) break; }
    }
  }
  return score;
}

function decide(state) {
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const W = state.width;
  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);
  const itemCells = new Set(state.items.map((it) => it.y * W + it.x));
  const bombs = state.bombs.map((b) => ({
    x: b.x, y: b.y, owner: b.owner, timer: b.timer, range: b.range, pierce: b.pierce,
  }));
  const bombSet = new Set(bombs.map((b) => b.y * W + b.x));
  const myIdx = me.y * W + me.x;

  // 尝试放炸弹：有箱子或敌人可炸，且放完后仍有逃生路线
  if (me.bombsPlaced < me.bombLimit && !bombSet.has(myIdx)) {
    if (bombScore(state, me, enemies) >= 1) {
      const nb = bombs.concat([{ x: me.x, y: me.y, owner: me.id, timer: 24, range: me.range, pierce: me.pierce }]);
      const nbSet = new Set(bombSet);
      nbSet.add(myIdx);
      const L2 = buildLethal(state, nb);
      if (plan(state, me, L2, nbSet, true, itemCells, enemies, 0).survived) return 'bomb';
    }
  }

  const L = buildLethal(state, bombs);
  // 缩圈快到了：终点往决战区中心靠
  const sd = state.suddenDeath;
  const centerW = sd && state.tick + H >= sd.startTick ? 0.3 : 0;
  return plan(state, me, L, bombSet, false, itemCells, enemies, centerW).action;
}
