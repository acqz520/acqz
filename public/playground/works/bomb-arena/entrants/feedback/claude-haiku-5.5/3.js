const BOT = { name: '稳健猎手', author: 'Claude' };

// 地图固定 15x13；向前模拟 HORIZON 个回合（炸弹 24 回合 + 火焰 5 回合 + 连锁余量）
const W = 15;
const H = 13;
const CELLS = W * H;
const HORIZON = 32;
const MAXCD = 8;
const FLAME_TICKS = 5;
const CENTER_X = 7;
const CENTER_Y = 6;
// 放炸弹后的逃生路线必须在这么多回合内找到安全格，否则不放（避免被自己的炸弹堵死）
const BOMB_ESCAPE_DEPTH = 10;
// 每回合 BFS 扩展节点的总预算，防止超过 50 毫秒
const EXPANSION_BUDGET = 15000;
const DIRS = [
  { name: 'up', dx: 0, dy: -1 },
  { name: 'down', dx: 0, dy: 1 },
  { name: 'left', dx: -1, dy: 0 },
  { name: 'right', dx: 1, dy: 0 },
];
const DIR_BY_NAME = { up: DIRS[0], down: DIRS[1], left: DIRS[2], right: DIRS[3] };
const ACT = ['stay', 'up', 'down', 'left', 'right'];

// 复用的 BFS 缓冲区（时间展开 BFS：状态 = (回合层, 格子, 冷却)）
const VISIT_SIZE = (HORIZON + 2) * CELLS * MAXCD;
const visited = new Uint8Array(VISIT_SIZE);
const nKey = new Int32Array(VISIT_SIZE);
const nParent = new Int32Array(VISIT_SIZE);
const nAct = new Int8Array(VISIT_SIZE);

let expansions = 0;

const idx = (x, y) => y * W + x;
const inB = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

// 0 空地 1 墙 2 箱子
function buildCellType(grid) {
  const t = new Uint8Array(CELLS);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = grid[y][x];
      t[idx(x, y)] = ch === '#' ? 1 : ch === '+' ? 2 : 0;
    }
  }
  return t;
}

// 一颗炸弹的火焰覆盖的格子（墙挡火；箱子挡火，穿透除外；别的炸弹停下来连锁）
function footprint(cellType, bombAt, b) {
  const out = [idx(b.x, b.y)];
  for (const d of DIRS) {
    let x = b.x;
    let y = b.y;
    for (let i = 1; i <= b.range; i++) {
      x += d.dx;
      y += d.dy;
      if (!inB(x, y)) break;
      const c = idx(x, y);
      if (cellType[c] === 1) break;
      out.push(c);
      if (bombAt.has(c)) break;
      if (cellType[c] === 2 && !b.pierce) break;
    }
  }
  return out;
}

// 正在滑的炸弹在第 t 回合时的位置（保守：忽略玩家挡路，只被墙、箱子、别的炸弹挡住）
function slidePos(b, t, cellType, bombCells) {
  let x = b.x;
  let y = b.y;
  const d = b.slide ? DIR_BY_NAME[b.slide] : null;
  if (!d) return [x, y];
  for (let s = 0; s < t; s++) {
    const nx = x + d.dx;
    const ny = y + d.dy;
    if (!inB(nx, ny)) break;
    const c = idx(nx, ny);
    if (cellType[c] !== 0 || bombCells.has(c)) break;
    x = nx;
    y = ny;
  }
  return [x, y];
}

// 计算每个回合每个格子是否致命 lethal[k][c]，以及每格最后一次致命的回合 lastLethal[c]
// fall[c] = k 表示这格在第 k 回合开始塌成墙（缩圈），从那以后站上去就死
function makeCtx(cellType, bombs, flames, fall) {
  const bombAt = new Map();
  bombs.forEach((b, i) => bombAt.set(idx(b.x, b.y), i));
  const bombCells = new Set(bombAt.keys());

  // 第一遍：用当前位置算连锁时间
  const fps0 = bombs.map((b) => footprint(cellType, bombAt, b));
  const te = bombs.map((b) => b.timer);
  for (let pass = 0; pass < bombs.length + 1; pass++) {
    let changed = false;
    for (let j = 0; j < bombs.length; j++) {
      for (const c of fps0[j]) {
        const i = bombAt.get(c);
        if (i !== undefined && i !== j && te[j] < te[i]) {
          te[i] = te[j];
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const lethal = [];
  for (let k = 0; k <= HORIZON; k++) lethal.push(new Uint8Array(CELLS));

  // 第二遍：滑动炸弹按爆炸时的预测位置算火焰
  bombs.forEach((b, j) => {
    const tj = te[j];
    if (tj < 1 || tj > HORIZON) return;
    const [px, py] = slidePos(b, tj, cellType, bombCells);
    const fp = footprint(cellType, bombAt, { x: px, y: py, range: b.range, pierce: b.pierce });
    for (let k = tj; k <= tj + FLAME_TICKS - 1; k++) {
      if (k < 1 || k > HORIZON) continue;
      for (const c of fp) lethal[k][c] = 1;
    }
  });

  for (const f of flames) {
    const c = idx(f.x, f.y);
    for (let k = 1; k <= Math.min(f.timer, HORIZON); k++) lethal[k][c] = 1;
  }

  // 缩圈：塌下来的格子从那回合起致命（站上去出局，也不能再走进去）
  if (fall) {
    for (let c = 0; c < CELLS; c++) {
      if (fall[c] >= 1) {
        for (let k = fall[c]; k <= HORIZON; k++) lethal[k][c] = 1;
      }
    }
  }

  const lastLethal = new Int32Array(CELLS);
  for (let c = 0; c < CELLS; c++) {
    for (let k = HORIZON; k >= 1; k--) {
      if (lethal[k][c]) {
        lastLethal[c] = k;
        break;
      }
    }
  }
  const bombBlock = new Uint8Array(CELLS);
  for (const b of bombs) bombBlock[idx(b.x, b.y)] = 1;
  return { cellType, lethal, lastLethal, bombBlock };
}

function firstAction(id) {
  if (id === 0) return 'stay';
  let cur = id;
  while (nParent[cur] !== 0) cur = nParent[cur];
  return ACT[nAct[cur]];
}

// 兜底：在给定的一层节点里，挑最靠近中央的那个（缩圈后中央最后安全），
// 中央格本身可能致命时加罚分，避免选到将要塌的边缘
function fallbackAct(ctx, lo, hi) {
  if (hi <= lo) return 'stay';
  let bestId = lo;
  let bestScore = Infinity;
  for (let id = lo; id < hi; id++) {
    const kk = nKey[id];
    const cd = kk % MAXCD;
    const cell = ((kk - cd) / MAXCD) % CELLS;
    const x = cell % W;
    const y = (cell - x) / W;
    const score = Math.abs(x - CENTER_X) + Math.abs(y - CENTER_Y) + (ctx.lastLethal[cell] > 0 ? 20 : 0);
    if (score < bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return firstAction(bestId);
}

// 从 startLayer 回合开始（startCell, startCd）做时间展开 BFS。
// goalFn(cell, k)：在第 k 回合开始时处于 cell 是否达标。
// 返回 { found, act, depth }：找到达标状态则 found=true，act 为第一步动作，depth 为达标的回合；
// 否则 act 是兜底：在能活到最深层的节点里挑最靠近中央的那条路线的第一步。
function plan(ctx, startLayer, startCell, startCd, mi, goalFn) {
  visited.fill(0);
  const keyOf = (k, c, cd) => (k * CELLS + c) * MAXCD + cd;
  let n = 1;
  nKey[0] = keyOf(startLayer, startCell, Math.min(startCd, MAXCD - 1));
  nParent[0] = -1;
  nAct[0] = 0;
  visited[nKey[0]] = 1;
  let ls = 0;
  let le = 1;
  let deepLs = 0;
  let deepLe = 1;
  for (let k = startLayer; k <= HORIZON && ls < le; k++) {
    deepLs = ls;
    deepLe = le;
    const lethalK = ctx.lethal[k];
    const add = (fromId, nc, ncd, act) => {
      if (lethalK[nc]) return; // 第 k 回合这格致命
      const nk = keyOf(k + 1, nc, ncd);
      if (visited[nk]) return;
      visited[nk] = 1;
      nKey[n] = nk;
      nParent[n] = fromId;
      nAct[n] = act;
      n++;
    };
    for (let id = ls; id < le; id++) {
      expansions++;
      if (expansions > EXPANSION_BUDGET) {
        return { found: false, act: fallbackAct(ctx, ls, le), depth: -1 };
      }
      const kk = nKey[id];
      const cd = kk % MAXCD;
      const cell = ((kk - cd) / MAXCD) % CELLS;
      if (goalFn(cell, k)) return { found: true, act: firstAction(id), depth: k };
      if (k === HORIZON) continue;
      // 原地不动：冷却每回合减 1
      add(id, cell, Math.max(cd - 1, 0), 0);
      // 移动：冷却为 0 时才能走；走后冷却 = moveInterval，本回合结束减 1
      if (cd === 0) {
        const x = cell % W;
        const y = (cell - x) / W;
        for (let d = 0; d < 4; d++) {
          const nx = x + DIRS[d].dx;
          const ny = y + DIRS[d].dy;
          if (!inB(nx, ny)) continue;
          const nc = idx(nx, ny);
          if (ctx.cellType[nc] !== 0 || ctx.bombBlock[nc]) continue;
          add(id, nc, mi - 1, d + 1);
        }
      }
    }
    ls = le;
    le = n;
  }
  // 没找到达标状态：用能活到的最深一层做兜底（deepLs..deepLe 是最后一个有节点的回合层）
  return { found: false, act: fallbackAct(ctx, deepLs, deepLe), depth: -1 };
}

function boxAdjacent(cellType, c) {
  const x = c % W;
  const y = (c - x) / W;
  return DIRS.some((d) => inB(x + d.dx, y + d.dy) && cellType[idx(x + d.dx, y + d.dy)] === 2);
}

function decide(state) {
  expansions = 0;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';

  const cellType = buildCellType(state.grid);
  const bombs = state.bombs.map((b) => ({
    x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: !!b.pierce, slide: b.slide || null,
  }));
  const flames = state.flames.map((f) => ({ x: f.x, y: f.y, timer: f.timer }));
  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);
  const enemyCells = new Set(enemies.map((e) => idx(e.x, e.y)));
  const itemCells = new Set(state.items.map((it) => idx(it.x, it.y)));
  const ad = state.airdrop && state.airdrop.next;
  const adCell = ad ? idx(ad.x, ad.y) : -1;
  const mi = Math.max(1, me.moveInterval);
  const meC = idx(me.x, me.y);

  // 缩圈：即将塌下的墙
  const fall = new Int32Array(CELLS).fill(-1);
  const sdNext = (state.suddenDeath && state.suddenDeath.next) || [];
  for (const w of sdNext) {
    if (w.in >= 1 && w.in <= HORIZON) fall[idx(w.x, w.y)] = w.in;
  }

  const base = makeCtx(cellType, bombs, flames, fall);

  // 1. 放炸弹：火焰里有箱子或敌人（或敌人离得很近），并且放完后能在较短回合内找到安全格
  const onBomb = bombs.some((b) => b.x === me.x && b.y === me.y);
  if (me.bombsPlaced < me.bombLimit && !onBomb) {
    const mine = { x: me.x, y: me.y, timer: 24, range: me.range, pierce: !!me.pierce, slide: null };
    const bombAt = new Map(bombs.map((b, i) => [idx(b.x, b.y), i]));
    let value = 0;
    for (const c of footprint(cellType, bombAt, mine)) {
      if (cellType[c] === 2) value += 1;
      if (enemyCells.has(c)) value += 5;
    }
    for (const e of enemies) {
      if (Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= 2) value += 2;
    }
    if (value > 0) {
      const ctxB = makeCtx(cellType, bombs.concat([mine]), flames, fall);
      if (ctxB.lethal[1][meC] === 0) {
        // 放炸弹的这回合不移动，所以从第 2 回合开始规划，冷却减 1
        const r = plan(ctxB, 2, meC, Math.max(me.cooldown - 1, 0), mi, (c, k) => ctxB.lastLethal[c] < k);
        if (r.found && r.depth <= BOMB_ESCAPE_DEPTH) return 'bomb';
      }
    }
  }

  // 2. 移动：当前位置不安全（包括将要塌、将要被炸）就去安全的地方
  if (base.lastLethal[meC] >= 1) {
    return plan(base, 1, meC, me.cooldown, mi, (c, k) => base.lastLethal[c] < k).act;
  }

  // 当前安全：先去道具 / 空投落点，其次去敌人附近或箱子旁边
  const itemGoal = (c, k) =>
    base.lastLethal[c] < k && (itemCells.has(c) || (c === adCell && k > ad.in));
  let r = plan(base, 1, meC, me.cooldown, mi, itemGoal);
  if (r.found) return r.act;

  const nearGoal = (c, k) => {
    if (base.lastLethal[c] >= k) return false;
    if (boxAdjacent(cellType, c)) return true;
    const x = c % W;
    const y = (c - x) / W;
    return enemies.some((e) => Math.abs(e.x - x) + Math.abs(e.y - y) <= 3);
  };
  r = plan(base, 1, meC, me.cooldown, mi, nearGoal);
  return r.found ? r.act : 'stay';
}
