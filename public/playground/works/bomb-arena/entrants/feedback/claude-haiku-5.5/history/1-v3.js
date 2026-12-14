const BOT = { name: '稳健拆箱', author: 'Claude' };

// 预测的回合数：炸弹 24 回合 + 火焰 5 回合，够覆盖所有已知威胁
const HZ = 30;
const DIRV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const DIR_LIST = Object.keys(DIRV);

function decide(state) {
  try {
    return think(state);
  } catch (e) {
    return 'stay';
  }
}

function think(state) {
  const W = state.width, H = state.height, N = W * H;
  const grid = state.grid;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';

  const idx = (x, y) => y * W + x;
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const isWall = (x, y) => !inb(x, y) || grid[y][x] === '#';
  const isBox = (x, y) => inb(x, y) && grid[y][x] === '+';
  const isFloor = (x, y) => inb(x, y) && grid[y][x] === '.';
  const mi = me.moveInterval;
  const myIdx = idx(me.x, me.y);

  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);
  const enemyCells = new Set(enemies.map((p) => idx(p.x, p.y)));
  const playerCells = new Set(state.players.filter((p) => p.alive).map((p) => idx(p.x, p.y)));

  // 两格是否在同一行/列、距离不超过 range、中间没有墙或箱子
  function inLine(sx, sy, tx, ty, range) {
    if (sx !== tx && sy !== ty) return false;
    const d = Math.abs(sx - tx) + Math.abs(sy - ty);
    if (d === 0 || d > range) return false;
    const dx = Math.sign(tx - sx), dy = Math.sign(ty - sy);
    let x = sx, y = sy;
    for (let k = 1; k < d; k++) {
      x += dx; y += dy;
      if (isWall(x, y) || isBox(x, y)) return false;
    }
    return true;
  }

  // 敌人下一步可能站到的格子（自己所在 + 相邻可走格），都视为它的放炸位置
  // 从这些格子出发一炸能到的格子，作为软危险：逃生目标和日常走位都避开
  const lineArr = new Uint8Array(N);
  for (const e of enemies) {
    const srcs = [[e.x, e.y]];
    for (const d of DIR_LIST) {
      const nx = e.x + DIRV[d][0], ny = e.y + DIRV[d][1];
      if (isFloor(nx, ny)) srcs.push([nx, ny]);
    }
    for (let c = 0; c < N; c++) {
      if (lineArr[c]) continue;
      const x = c % W, y = Math.floor(c / W);
      if (!isFloor(x, y)) continue;
      for (const [sx, sy] of srcs) {
        if (inLine(sx, sy, x, y, e.range || 2)) { lineArr[c] = 1; break; }
      }
    }
  }

  // 分析一组炸弹。L 是扁平数组：L[t*N+c] = 第 t 回合站在 c 上是否致命；
  // last[c] = c 最后一次致命的回合（0 表示之后永远安全）
  function analyze(bombs) {
    const L = new Uint8Array((HZ + 1) * N);
    const last = new Int32Array(N);
    const mark = (t, c) => {
      L[t * N + c] = 1;
      if (t > last[c]) last[c] = t;
    };
    const blocked = new Uint8Array(N);
    const occOrig = new Int32Array(N).fill(-1);
    bombs.forEach((b, i) => {
      blocked[idx(b.x, b.y)] = 1;
      occOrig[idx(b.x, b.y)] = i;
    });

    // 滑动中的炸弹：预测它最终停下的位置（忽略玩家挡路）
    const px = [], py = [];
    bombs.forEach((b) => {
      let x = b.x, y = b.y;
      const v = b.slide && DIRV[b.slide];
      if (v) {
        for (let k = 0; k < b.timer; k++) {
          const nx = x + v[0], ny = y + v[1];
          if (!isFloor(nx, ny) || occOrig[idx(nx, ny)] >= 0) break;
          x = nx; y = ny;
        }
      }
      px.push(x); py.push(y);
    });
    const occ = new Int32Array(N).fill(-1);
    bombs.forEach((b, i) => { occ[idx(px[i], py[i])] = i; });

    // 每颗炸弹的火焰覆盖格子，以及它会连锁引爆的炸弹
    const rays = bombs.map((b, i) => {
      const cells = [idx(px[i], py[i])];
      const hits = [];
      for (const d of DIR_LIST) {
        const [dx, dy] = DIRV[d];
        let x = px[i], y = py[i];
        for (let k = 1; k <= b.range; k++) {
          x += dx; y += dy;
          if (isWall(x, y)) break;
          const c = idx(x, y);
          cells.push(c);
          const j = occ[c];
          if (j >= 0 && j !== i) { hits.push(j); break; }
          if (isBox(x, y) && !b.pierce) break;
        }
      }
      return { cells, hits };
    });

    // 连锁：被引爆的炸弹在同一回合爆炸，取最小的爆炸回合
    const ex = bombs.map((b) => b.timer);
    for (let rep = 0; rep <= bombs.length; rep++) {
      let changed = false;
      rays.forEach((r, i) => r.hits.forEach((j) => {
        if (ex[i] < ex[j]) { ex[j] = ex[i]; changed = true; }
      }));
      if (!changed) break;
    }

    // 炸弹火焰：爆炸回合起 5 回合致命
    rays.forEach((r, i) => {
      const t1 = Math.max(1, ex[i]), t2 = Math.min(HZ, ex[i] + 4);
      for (let t = t1; t <= t2; t++) {
        for (const c of r.cells) mark(t, c);
      }
    });

    // 现有火焰：timer 为 v 时，第 1..v 回合致命
    for (const f of (state.flames || [])) {
      const c = idx(f.x, f.y);
      for (let t = 1; t <= f.timer && t <= HZ; t++) mark(t, c);
    }

    // 缩圈：即将落墙的格子，落下后永久致命
    const sd = (state.suddenDeath && state.suddenDeath.next) || [];
    for (const w of sd) {
      if (w.in <= HZ) {
        const c = idx(w.x, w.y);
        for (let t = Math.max(1, w.in); t <= HZ; t++) mark(t, c);
      }
    }

    return { L, last, blocked };
  }

  // 逃生目标的安全余量：本格和四邻在 t 之后都不致命，且不在敌人火线上
  function safeMargin(c, t, last) {
    if (lineArr[c]) return false;
    const x = c % W, y = Math.floor(c / W);
    for (const d of DIR_LIST) {
      const nx = x + DIRV[d][0], ny = y + DIRV[d][1];
      if (isFloor(nx, ny) && last[idx(nx, ny)] > t) return false;
    }
    return true;
  }

  // 时间展开的 BFS：找到一条路径，最终站到一个之后安全的格子；返回第一步动作，找不到返回 null
  // 动作顺序：先移动、最后才 stay，同样长度的路径优先动起来
  function escape(ctx, cd0, start, moveInt, strict) {
    const { L, last, blocked } = ctx;
    if (last[start] === 0) return 'stay';
    let layer = [{ c: start, cd: cd0, first: null }];
    for (let t = 1; t <= HZ && layer.length; t++) {
      const next = [];
      const seen = new Set();
      const base = t * N;
      for (const s of layer) {
        const sx = s.c % W, sy = Math.floor(s.c / W);
        const opts = [];
        if (s.cd === 0) {
          for (const d of DIR_LIST) opts.push([d, DIRV[d][0], DIRV[d][1], true]);
        }
        opts.push(['stay', 0, 0, false]);
        for (const [act, dx, dy, mv] of opts) {
          let c = s.c, cdAfter = s.cd;
          if (mv) {
            const nx = sx + dx, ny = sy + dy;
            if (!isFloor(nx, ny) || blocked[idx(nx, ny)]) continue;
            c = idx(nx, ny);
            cdAfter = moveInt;
          }
          if (L[base + c]) continue;
          const first = s.first || act;
          if (last[c] <= t && (!strict || safeMargin(c, t, last))) return first;
          const cdNew = Math.max(0, cdAfter - 1);
          const key = c * 8 + cdNew;
          if (seen.has(key)) continue;
          seen.add(key);
          next.push({ c, cd: cdNew, first });
        }
      }
      layer = next;
    }
    return null;
  }

  // 找不到安全格子时：选择致命时间最晚的动作
  function bestEffort(ctx, cd0, start) {
    const { L, blocked } = ctx;
    const firstLethal = (c) => {
      for (let t = 1; t <= HZ; t++) if (L[t * N + c]) return t;
      return HZ + 1;
    };
    const sx = start % W, sy = Math.floor(start / W);
    let best = 'stay', bestScore = firstLethal(start);
    if (cd0 === 0) {
      for (const d of DIR_LIST) {
        const nx = sx + DIRV[d][0], ny = sy + DIRV[d][1];
        if (!isFloor(nx, ny) || blocked[idx(nx, ny)]) continue;
        const sc = firstLethal(idx(nx, ny));
        if (sc > bestScore) { best = d; bestScore = sc; }
      }
    }
    return best;
  }

  // 在 (x,y) 放炸弹能炸到的价值：箱子 +1，敌人 +3
  function spotValue(x, y, range, pierce, blocked) {
    let v = 0;
    for (const d of DIR_LIST) {
      const [dx, dy] = DIRV[d];
      let cx = x, cy = y;
      for (let k = 1; k <= range; k++) {
        cx += dx; cy += dy;
        if (isWall(cx, cy)) break;
        if (isBox(cx, cy)) {
          v += 1;
          if (!pierce) break;
          continue;
        }
        const c = idx(cx, cy);
        if (enemyCells.has(c)) v += 3;
        if (blocked[c]) break;
      }
    }
    return v;
  }

  // ---------- 主决策 ----------
  const base = analyze(state.bombs);

  // 1. 当前位置未来会被炸到：逃生（先找有余量的，找不到再找只求不死的）
  if (base.last[myIdx] > 0) {
    return escape(base, me.cooldown, myIdx, mi, true)
      || escape(base, me.cooldown, myIdx, mi, false)
      || bestEffort(base, me.cooldown, myIdx);
  }

  // 2. 能放炸弹，且放完后仍有带余量的逃生路线：放（只用 strict，避免自爆）
  if (me.bombsPlaced < me.bombLimit && !base.blocked[myIdx]) {
    if (spotValue(me.x, me.y, me.range, me.pierce, base.blocked) > 0) {
      const withBomb = state.bombs.concat([{
        x: me.x, y: me.y, owner: me.id, timer: 24,
        range: me.range, pierce: !!me.pierce, slide: null,
      }]);
      const ctx2 = analyze(withBomb);
      if (escape(ctx2, me.cooldown, myIdx, mi, true) !== null) return 'bomb';
    }
  }

  // 3. 能踢就踢：把相邻的炸弹踢到敌人的火线上，且踢完后自己还有逃生路线
  if (me.cooldown === 0 && me.kick) {
    for (const d of DIR_LIST) {
      const [dx, dy] = DIRV[d];
      const nx = me.x + dx, ny = me.y + dy;
      if (!inb(nx, ny)) continue;
      const bomb = state.bombs.find((b) => b.x === nx && b.y === ny && !b.slide);
      if (!bomb) continue;
      const bx = nx + dx, by = ny + dy;
      if (!isFloor(bx, by) || base.blocked[idx(bx, by)] || playerCells.has(idx(bx, by))) continue;
      // 预测炸弹会滑到哪里停下（忽略玩家挡路以外的变化）
      let rx = nx, ry = ny;
      for (let k = 0; k < bomb.timer; k++) {
        const ax = rx + dx, ay = ry + dy;
        if (!isFloor(ax, ay) || base.blocked[idx(ax, ay)] || playerCells.has(idx(ax, ay))) break;
        rx = ax; ry = ay;
      }
      if (rx === nx && ry === ny) continue;
      const hitsEnemy = enemies.some((e) => inLine(rx, ry, e.x, e.y, bomb.range));
      if (!hitsEnemy) continue;
      const kicked = state.bombs.map((b) => (b === bomb ? { ...b, slide: d } : b));
      const ctx3 = analyze(kicked);
      if (escape(ctx3, Math.max(0, mi - 1), myIdx, mi, true) !== null) return d;
    }
  }

  // 4. 不能动就待着
  if (me.cooldown > 0) return 'stay';

  // 5. 去有价值的格子：能炸到箱子或敌人的位置、道具、空投落点（都要避开敌人火线）
  const itemVal = new Map();
  for (const it of (state.items || [])) {
    itemVal.set(idx(it.x, it.y), (it.type === 'kick' || it.type === 'pierce') ? 6 : 4);
  }
  if (state.airdrop && state.airdrop.next) {
    const a = state.airdrop.next;
    if (isFloor(a.x, a.y) && !itemVal.has(idx(a.x, a.y))) itemVal.set(idx(a.x, a.y), 3);
  }

  const goal = new Int32Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = idx(x, y);
      if (!isFloor(x, y) || base.blocked[c] || base.last[c] > 0 || lineArr[c]) continue;
      let v = spotValue(x, y, me.range, me.pierce, base.blocked);
      if (itemVal.has(c)) v += itemVal.get(c);
      goal[c] = v;
    }
  }

  const prev = new Int32Array(N).fill(-1);
  const seenB = new Uint8Array(N);
  const queue = [myIdx];
  seenB[myIdx] = 1;
  let found = -1;
  for (let qi = 0; qi < queue.length && found < 0; qi++) {
    const c = queue[qi];
    const x = c % W, y = Math.floor(c / W);
    for (const d of DIR_LIST) {
      const nx = x + DIRV[d][0], ny = y + DIRV[d][1];
      if (!isFloor(nx, ny)) continue;
      const n = idx(nx, ny);
      if (seenB[n] || base.blocked[n] || base.last[n] > 0 || lineArr[n]) continue;
      seenB[n] = 1;
      prev[n] = c;
      if (goal[n] > 0) { found = n; break; }
      queue.push(n);
    }
  }
  if (found < 0) return 'stay';

  let step = found;
  while (prev[step] !== myIdx) step = prev[step];
  const dx = (step % W) - me.x, dy = Math.floor(step / W) - me.y;
  return DIR_LIST.find((d) => DIRV[d][0] === dx && DIRV[d][1] === dy) || 'stay';
}
