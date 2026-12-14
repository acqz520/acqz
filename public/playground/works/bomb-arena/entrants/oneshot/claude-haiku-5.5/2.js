const BOT = { name: '稳健炸弹', author: 'Claude' };

const DIRS = [
  ['up', 0, -1],
  ['down', 0, 1],
  ['left', -1, 0],
  ['right', 1, 0],
];

function decide(state) {
  const W = state.width;
  const H = state.height;
  const grid = state.grid;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';

  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const floor = (x, y) => inb(x, y) && grid[y][x] === '.';
  const idx = (x, y) => y * W + x;
  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);
  const enemyCells = new Set(enemies.map((p) => idx(p.x, p.y)));
  const t1 = me.cooldown === 0 ? 1 : me.cooldown + 1;
  const mi = Math.max(1, me.moveInterval);

  // 一颗炸弹的火焰覆盖的格子（返回 idx 列表）
  function blast(b, bk) {
    const out = [idx(b.x, b.y)];
    for (const [, dx, dy] of DIRS) {
      for (let i = 1; i <= b.range; i++) {
        const x = b.x + dx * i;
        const y = b.y + dy * i;
        if (!inb(x, y) || grid[y][x] === '#') break;
        out.push(idx(x, y));
        if (grid[y][x] === '+' && !b.pierce) break;
        if (bk.has(idx(x, y))) break;
      }
    }
    return out;
  }

  // 当前局面（可选再加一颗假想炸弹）：每颗炸弹的实际爆炸回合（含连锁），以及每格的致命区间
  // 注意：滑动中的炸弹按静止处理，踢炸弹没有建模（保守的近似）
  function world(extra) {
    const bs = state.bombs.map((b) => ({ x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: b.pierce }));
    if (extra) bs.push(extra);
    const bk = new Set(bs.map((b) => idx(b.x, b.y)));
    const cov = bs.map((b) => blast(b, bk));
    const e = bs.map((b) => b.timer);
    for (let iter = 0; iter < bs.length; iter++) {
      let changed = false;
      for (let j = 0; j < bs.length; j++) {
        for (let i = 0; i < bs.length; i++) {
          if (i === j || e[j] >= e[i]) continue;
          if (cov[j].includes(idx(bs[i].x, bs[i].y))) {
            e[i] = e[j];
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
    const danger = Array.from({ length: W * H }, () => []);
    let horizon = 2;
    for (const f of state.flames) {
      danger[idx(f.x, f.y)].push([1, f.timer]);
      horizon = Math.max(horizon, f.timer + 1);
    }
    bs.forEach((b, i) => {
      for (const c of cov[i]) danger[c].push([e[i], e[i] + 4]);
      horizon = Math.max(horizon, e[i] + 5);
    });
    return { bk, danger, horizon: Math.min(horizon, 80) };
  }

  // 从 start（第 1 回合结束时所在格）出发，是否存在一条路径活到 horizon
  // 移动只放在 anchor + k*moveInterval 这些回合，是真实可行移动的一个子集，所以是保守的
  function survives(start, firstIsMove, w) {
    const anchor = firstIsMove ? t1 : Math.max(t1, 2);
    const safe = (c, t) => !w.danger[c].some(([a, b]) => t >= a && t <= b);
    if (!safe(start, 1)) return false;
    let cur = new Set([start]);
    for (let t = 2; t <= w.horizon; t++) {
      const canMove = t >= anchor && (t - anchor) % mi === 0;
      const nxt = new Set();
      for (const c of cur) {
        const cands = [c];
        if (canMove) {
          const x = c % W;
          const y = (c - x) / W;
          for (const [, dx, dy] of DIRS) {
            const nx = x + dx;
            const ny = y + dy;
            if (floor(nx, ny) && !w.bk.has(idx(nx, ny))) cands.push(idx(nx, ny));
          }
        }
        for (const n of cands) if (safe(n, t)) nxt.add(n);
      }
      if (nxt.size === 0) return false;
      cur = nxt;
    }
    return true;
  }

  // 从 (sx, sy) 出发的静态 BFS 距离（炸弹格不可走）
  function bfs(sx, sy, blocked) {
    const d = new Array(W * H).fill(999);
    const s = idx(sx, sy);
    d[s] = 0;
    const q = [s];
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      const x = c % W;
      const y = (c - x) / W;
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

  const base = world(null);
  const dist = bfs(me.x, me.y, base.bk);

  // 在某格放炸弹的价值：炸到的箱子 +8，炸到的敌人 +60
  const spotValue = (c, r, pierce) => {
    const x = c % W;
    const y = (c - x) / W;
    let v = 0;
    for (const k of blast({ x, y, range: r, pierce }, base.bk)) {
      const kx = k % W;
      const ky = (k - kx) / W;
      if (grid[ky][kx] === '+') v += 8;
      if (enemyCells.has(k)) v += 60;
    }
    return v;
  };

  // 选目标格：放炸弹价值 + 道具 + 空投落点，减去路程
  const ad = state.airdrop && state.airdrop.next;
  const itemSet = new Set((state.items || []).map((it) => idx(it.x, it.y)));
  let target = null;
  let bestS = -Infinity;
  for (let c = 0; c < W * H; c++) {
    if (dist[c] >= 999) continue;
    const x = c % W;
    const y = (c - x) / W;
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
  const distT = target === null ? null : bfs(target % W, Math.floor(target / W), base.bk);
  const distScore = (c) => (distT === null ? 0 : -distT[c]);

  const myIdx = idx(me.x, me.y);
  const placedHere = base.bk.has(myIdx);
  const cands = [];
  cands.push({ act: 'stay', x: me.x, y: me.y, move: false, score: distScore(myIdx), w: base });
  if (me.cooldown === 0) {
    for (const [name, dx, dy] of DIRS) {
      const nx = me.x + dx;
      const ny = me.y + dy;
      if (!floor(nx, ny) || base.bk.has(idx(nx, ny))) continue;
      cands.push({ act: name, x: nx, y: ny, move: true, score: distScore(idx(nx, ny)), w: base });
    }
  }
  if (me.bombsPlaced < me.bombLimit && !placedHere) {
    const v = spotValue(myIdx, me.range, me.pierce);
    const bomb = { x: me.x, y: me.y, timer: 24, range: me.range, pierce: me.pierce };
    cands.push({ act: 'bomb', x: me.x, y: me.y, move: false, score: v > 0 ? v + 5 : -1e6, w: world(bomb) });
  }

  // 先筛掉走不出去的动作（致命），剩下的取分数最高的；平手时 stay 优先
  let best = null;
  for (const c of cands) {
    const ok = survives(idx(c.x, c.y), c.move, c.w);
    const s = ok ? c.score : -1e9;
    if (best === null || s > best.s) best = { act: c.act, s };
  }
  return best ? best.act : 'stay';
}
