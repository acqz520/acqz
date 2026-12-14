const BOT = { name: '稳健炸弹', author: 'Claude' };

const DIRS = [
  ['up', 0, -1],
  ['down', 0, 1],
  ['left', -1, 0],
  ['right', 1, 0],
];

function decide(state) {
  const W = state.width;
  const H0 = state.height;
  const N = W * H0;
  const grid = state.grid;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';

  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H0;
  const floor = (x, y) => inb(x, y) && grid[y][x] === '.';
  const idx = (x, y) => y * W + x;
  const cellX = (c) => c % W;
  const cellY = (c) => (c - (c % W)) / W;
  const INF = 1e9;

  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);
  const enemyCells = new Set(enemies.map((p) => idx(p.x, p.y)));
  const playerCells = new Set(state.players.filter((p) => p.alive).map((p) => idx(p.x, p.y)));
  const t1 = me.cooldown === 0 ? 1 : me.cooldown + 1;
  const mi = Math.max(1, me.moveInterval);

  // 缩圈：每格落墙的回合（in 为第几回合落下，按 1 起算）
  const fallAt = new Array(N).fill(INF);
  let fallMax = 0;
  const sdNext = (state.suddenDeath && state.suddenDeath.next) || [];
  for (const g of sdNext) {
    const t = Math.max(1, g.in);
    const k = idx(g.x, g.y);
    fallAt[k] = Math.min(fallAt[k], t);
    fallMax = Math.max(fallMax, t);
  }

  // 火焰覆盖：从 (x,y) 起算，箱子挡火（穿透除外），炸弹挡火并会连锁
  function blastFrom(x, y, range, pierce, bk) {
    const out = [idx(x, y)];
    for (const [, dx, dy] of DIRS) {
      for (let i = 1; i <= range; i++) {
        const nx = x + dx * i;
        const ny = y + dy * i;
        if (!inb(nx, ny) || grid[ny][nx] === '#') break;
        const k = idx(nx, ny);
        out.push(k);
        if (grid[ny][nx] === '+' && !pierce) break;
        if (bk.has(k)) break;
      }
    }
    return out;
  }

  // 炸弹滑动轨迹：traj[k] 为滑了 k 步之后的格子，被挡住就停在原地
  function trajectory(b, K, blockers) {
    const out = [idx(b.x, b.y)];
    const d = b.slide ? DIRS.find((q) => q[0] === b.slide) : null;
    let cx = b.x;
    let cy = b.y;
    let stopped = !d;
    for (let k = 1; k <= K; k++) {
      if (!stopped) {
        const nx = cx + d[1];
        const ny = cy + d[2];
        if (!floor(nx, ny) || blockers.has(idx(nx, ny))) {
          stopped = true;
        } else {
          cx = nx;
          cy = ny;
        }
      }
      out.push(idx(cx, cy));
    }
    return out;
  }

  // 世界模型：可选再加一颗假想炸弹（extra，即放炸弹），或让第 kickIdx 颗炸弹朝 kickDir 滑（踢炸弹）
  // 返回：静止炸弹格 bk、每颗炸弹的覆盖格 covs 与实际爆炸回合 e、每回合每格是否致命 unsafeAt、模拟的回合数 H
  function world(extra, kickIdx, kickDir) {
    const bs = state.bombs.map((b, i) => ({
      x: b.x,
      y: b.y,
      timer: b.timer,
      range: b.range,
      pierce: b.pierce,
      slide: i === kickIdx ? kickDir : b.slide,
    }));
    if (extra) bs.push({ ...extra, slide: null });
    const bk = new Set(bs.map((b) => idx(b.x, b.y)));
    const blockers = new Set([...bk, ...playerCells]);
    const K = Math.max(1, ...bs.map((b) => b.timer));
    const trajs = bs.map((b) => trajectory(b, K, blockers));
    const e = bs.map((b) => b.timer);
    let covs = [];
    for (let iter = 0; iter <= bs.length + 1; iter++) {
      const pos = bs.map((b, i) => trajs[i][Math.min(e[i], K)]);
      covs = bs.map((b, i) => blastFrom(cellX(pos[i]), cellY(pos[i]), b.range, b.pierce, bk));
      let changed = false;
      for (let j = 0; j < bs.length; j++) {
        for (let i = 0; i < bs.length; i++) {
          if (i === j || e[j] >= e[i]) continue;
          if (covs[j].includes(pos[i])) {
            e[i] = e[j];
            changed = true;
          }
        }
      }
      if (!changed) break;
    }

    const intervals = [];
    let horizon = 2;
    for (const f of state.flames) {
      intervals.push([idx(f.x, f.y), 1, f.timer]);
      horizon = Math.max(horizon, f.timer + 2);
    }
    bs.forEach((b, i) => {
      for (const c of covs[i]) intervals.push([c, e[i], e[i] + 4]);
      horizon = Math.max(horizon, e[i] + 5);
    });
    horizon = Math.max(horizon, fallMax + 2);
    const Hz = Math.min(horizon, 100);

    const unsafeAt = [];
    for (let t = 0; t <= Hz; t++) unsafeAt.push(new Uint8Array(N));
    for (const [c, a, b] of intervals) {
      for (let t = Math.max(a, 1); t <= Math.min(b, Hz); t++) unsafeAt[t][c] = 1;
    }
    for (let c = 0; c < N; c++) {
      if (fallAt[c] >= INF) continue;
      for (let t = Math.max(1, fallAt[c]); t <= Hz; t++) unsafeAt[t][c] = 1;
    }
    return { bk, covs, e, unsafeAt, H: Hz };
  }

  // 从 start（第 1 回合结束时所在格）出发，能活到的最后回合号；> w.H 表示能活到模拟末尾
  // 移动只放在 anchor + k*moveInterval 这些回合，是真实可行移动的子集，所以是保守的
  // firstIsMove：第 1 回合是移动（含踢炸弹）；否则第 1 回合不动，最早第 2 回合才能移动
  function lifeTicks(start, firstIsMove, w) {
    const anchor = firstIsMove ? t1 : Math.max(t1, 2);
    if (w.unsafeAt[1][start]) return 0;
    let list = [start];
    let last = 1;
    for (let t = 2; t <= w.H; t++) {
      const u = w.unsafeAt[t];
      const canMove = t >= anchor && (t - anchor) % mi === 0;
      const seen = new Uint8Array(N);
      const nl = [];
      const add = (k) => {
        if (!seen[k] && !u[k]) {
          seen[k] = 1;
          nl.push(k);
        }
      };
      for (const c of list) {
        add(c);
        if (canMove) {
          const x = cellX(c);
          const y = cellY(c);
          for (const [, dx, dy] of DIRS) {
            const nx = x + dx;
            const ny = y + dy;
            if (floor(nx, ny) && !w.bk.has(idx(nx, ny))) add(idx(nx, ny));
          }
        }
      }
      if (nl.length === 0) return last;
      list = nl;
      last = t;
    }
    return w.H + 1;
  }

  // 从 (sx, sy) 出发的静态 BFS 距离（炸弹格不可走）
  function bfs(sx, sy, blocked) {
    const d = new Array(N).fill(999);
    const s = idx(sx, sy);
    d[s] = 0;
    const q = [s];
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      const x = cellX(c);
      const y = cellY(c);
      for (const [, dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!floor(nx, ny)) continue;
        const k = idx(nx, ny);
        if (d[k] !== 999 || blocked.has(k)) continue;
        d[k] = d[c] + 1;
        q.push(k);
      }
    }
    return d;
  }

  // 两格之间的直线上是否没有墙/箱子（不含端点）
  function lineClear(ax, ay, bx, by) {
    const sx = Math.sign(bx - ax);
    const sy = Math.sign(by - ay);
    let x = ax + sx;
    let y = ay + sy;
    while (x !== bx || y !== by) {
      if (grid[y][x] !== '.') return false;
      x += sx;
      y += sy;
    }
    return true;
  }

  // 敌人威胁：同一直线、在它火力内、且它还能放炸弹 -> 重罚；相邻两格内 -> 轻罚
  function threatPenalty(x, y) {
    let p = 0;
    for (const en of enemies) {
      const dx = Math.abs(en.x - x);
      const dy = Math.abs(en.y - y);
      if (dx + dy <= 2) p -= 6;
      if (
        (dx === 0 || dy === 0) &&
        dx + dy > 0 &&
        en.bombsPlaced < en.bombLimit &&
        dx + dy <= en.range &&
        lineClear(en.x, en.y, x, y)
      ) {
        p -= 30;
      }
    }
    return p;
  }

  const base = world(null, -1, null);
  const myIdx = idx(me.x, me.y);
  const dist = bfs(me.x, me.y, base.bk);

  // 在某格放炸弹的价值：炸到的箱子 +8，炸到的敌人 +60
  const spotValue = (c, r, pierce) => {
    let v = 0;
    for (const k of blastFrom(cellX(c), cellY(c), r, pierce, base.bk)) {
      if (grid[cellY(k)][cellX(k)] === '+') v += 8;
      if (enemyCells.has(k)) v += 60;
    }
    return v;
  };

  // 目标格：放炸弹价值 + 道具 + 空投落点，减去路程
  const ad = state.airdrop && state.airdrop.next;
  const itemSet = new Set((state.items || []).map((it) => idx(it.x, it.y)));
  let target = null;
  let bestS = -Infinity;
  for (let c = 0; c < N; c++) {
    if (dist[c] >= 999) continue;
    const x = cellX(c);
    const y = cellY(c);
    if (!floor(x, y)) continue;
    let v = spotValue(c, me.range, me.pierce);
    if (itemSet.has(c)) v += 30;
    if (ad && ad.x === x && ad.y === y) v += 40;
    if (v <= 0) continue;
    const s = v - dist[c] * 0.6;
    if (s > bestS) {
      bestS = s;
      target = c;
    }
  }
  const distT = target === null ? null : bfs(cellX(target), cellY(target), base.bk);
  const distScore = (c) => (distT === null ? 0 : -distT[c]);

  // 候选动作：{ act, move, x, y（第 1 回合结束时所在格）, score, w（对应的世界模型） }
  const cands = [];
  cands.push({
    act: 'stay',
    move: false,
    x: me.x,
    y: me.y,
    score: distScore(myIdx) + threatPenalty(me.x, me.y),
    w: base,
  });

  if (me.cooldown === 0) {
    for (const [name, dx, dy] of DIRS) {
      const nx = me.x + dx;
      const ny = me.y + dy;
      const k = idx(nx, ny);
      // 普通移动：目标格要是空地且没有炸弹
      if (floor(nx, ny) && !base.bk.has(k)) {
        cands.push({
          act: name,
          move: true,
          x: nx,
          y: ny,
          score: distScore(k) + threatPenalty(nx, ny),
          w: base,
        });
      }
      // 踢炸弹：走向相邻的静止炸弹，炸弹前方一格要是空地、没有炸弹、没有活人
      const bIdx = state.bombs.findIndex((b) => b.x === nx && b.y === ny);
      if (me.kick && bIdx >= 0 && !state.bombs[bIdx].slide) {
        const bx = nx + dx;
        const by = ny + dy;
        if (floor(bx, by) && !base.bk.has(idx(bx, by)) && !playerCells.has(idx(bx, by))) {
          const w = world(null, bIdx, name);
          const hit = w.covs[bIdx].some((c) => enemyCells.has(c));
          cands.push({
            act: name,
            move: true,
            x: me.x,
            y: me.y,
            score: hit ? 90 : -20,
            w,
          });
        }
      }
    }
  }

  // 放炸弹：脚下没有炸弹且炸弹还有余量
  if (me.bombsPlaced < me.bombLimit && !base.bk.has(myIdx)) {
    const v = spotValue(myIdx, me.range, me.pierce);
    const w = world({ x: me.x, y: me.y, timer: 24, range: me.range, pierce: me.pierce }, -1, null);
    cands.push({
      act: 'bomb',
      move: false,
      x: me.x,
      y: me.y,
      score: v > 0 ? v + 5 : -1e6,
      w,
    });
  }

  // 有活路的动作里取分数最高的；都没有活路时，取能活得最久的（不再默认 stay）
  let best = null;
  for (const c of cands) {
    const life = lifeTicks(idx(c.x, c.y), c.move, c.w);
    const ok = life > c.w.H;
    const s = ok ? INF + c.score : life * 1000 + c.score;
    if (best === null || s > best.s) best = { act: c.act, s };
  }
  return best ? best.act : 'stay';
}
