// 猎手（示例 bot）：和稳健派同一套保命逻辑，但更爱炸人：会追着敌人走，算准对方逃不掉时优先下手。
// 一个 bot 就是一个文件：顶层定义 function decide(state)，返回 'up' | 'down' | 'left' | 'right' | 'stay' | 'bomb'。
const BOT = { name: '猎手', author: '示例' };

const CONFIG = {
  boxValue: 1,      // 一次能炸掉的每个箱子
  enemyValue: 3,    // 炸弹火线上的每个敌人
  trapValue: 8,     // 敌人逃不掉时额外加分（猎手才开）
  itemValue: 2.5,
  chase: true,     // 没事做时去追人
};

const MOVES = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
const HORIZON = 45;

// ---- 危险区：每格在哪些回合会有火 ----
function analyze(s, extraBombs) {
  const W = s.width, H = s.height, F = s.rules.flameTicks;
  const solid = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = s.grid[y][x];
    solid[y * W + x] = c === '#' ? 1 : c === '+' ? 2 : 0;
  }
  const bombs = s.bombs.concat(extraBombs || []);
  const bombIdx = new Map();
  bombs.forEach((b, i) => bombIdx.set(b.y * W + b.x, i));
  const blast = bombs.map((b) => {
    const out = [b.y * W + b.x];
    for (const [, dx, dy] of MOVES) {
      for (let k = 1; k <= b.range; k++) {
        const x = b.x + dx * k, y = b.y + dy * k, i = y * W + x;
        if (solid[i] === 1) break;
        out.push(i);
        if (solid[i] === 2 || bombIdx.has(i)) break;
      }
    }
    return out;
  });
  // 连锁：被别的炸弹火焰扫到的炸弹，提前到那颗的爆炸时间
  const t = bombs.map((b) => b.timer);
  for (let changed = true; changed;) {
    changed = false;
    blast.forEach((tiles, i) => {
      for (const c of tiles) {
        const j = bombIdx.get(c);
        if (j !== undefined && t[j] > t[i]) { t[j] = t[i]; changed = true; }
      }
    });
  }
  const danger = [...Array(W * H)].map(() => []);
  blast.forEach((tiles, i) => { for (const c of tiles) danger[c].push([t[i], t[i] + F - 1]); });
  for (const f of s.flames) danger[f.y * W + f.x].push([1, f.timer]);
  for (const n of s.suddenDeath.next) if (n.in >= 1 && n.in <= HORIZON) danger[n.y * W + n.x].push([n.in, Infinity]);
  const lethal = (i, step) => danger[i].some(([a, b]) => step >= a && step <= b);
  const safeFrom = (i, step) => danger[i].every(([, b]) => b < step);
  const passable = (i) => solid[i] === 0 && !bombIdx.has(i);
  return { W, H, solid, bombIdx, blast, danger, lethal, safeFrom, passable };
}

// ---- 逃生搜索：按回合展开，考虑移动冷却；找到一格「之后再也不会着火」的地方 ----
function escape(A, p) {
  const W = A.W, interval = p.moveInterval;
  const start = p.y * W + p.x;
  const seen = new Set();
  let frontier = [{ i: start, t: 0, nm: p.cooldown + 1, first: null }];
  while (frontier.length) {
    const next = [];
    for (const n of frontier) {
      if (n.t > 0 && A.safeFrom(n.i, n.t)) return n;
      if (n.t >= HORIZON) return n;
      const t1 = n.t + 1;
      const opts = [];
      if (!A.lethal(n.i, t1)) opts.push({ i: n.i, nm: n.nm, act: 'stay' });
      if (n.nm <= t1) {
        for (const [act, dx, dy] of MOVES) {
          const j = n.i + dx + dy * W;
          if (A.passable(j) && !A.lethal(j, t1)) opts.push({ i: j, nm: t1 + interval, act });
        }
      }
      for (const o of opts) {
        const key = o.i * 64 + Math.min(Math.max(o.nm - t1, 0), 63) + t1 * 1e5;
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ i: o.i, t: t1, nm: o.nm, first: n.first || o.act });
      }
    }
    frontier = next;
  }
  return null;
}

// 在 (x,y) 放一颗射程 range 的炸弹，火线能扫到哪些格
function blastFrom(A, x, y, range) {
  const W = A.W, out = [y * W + x];
  for (const [, dx, dy] of MOVES) {
    for (let k = 1; k <= range; k++) {
      const i = (y + dy * k) * W + (x + dx * k);
      if (A.solid[i] === 1) break;
      out.push(i);
      if (A.solid[i] === 2 || A.bombIdx.has(i)) break;
    }
  }
  return out;
}

function bombValue(s, A, me, x, y) {
  const W = A.W, tiles = blastFrom(A, x, y, me.range);
  let v = 0;
  for (const i of tiles) if (A.solid[i] === 2) v += CONFIG.boxValue;
  for (const e of s.players) {
    if (!e.alive || e.id === me.id) continue;
    if (tiles.includes(e.y * W + e.x)) v += CONFIG.enemyValue;
  }
  return v;
}

function canBombSafely(s, me) {
  if (me.bombsPlaced >= me.bombLimit) return false;
  const A2 = analyze(s, [{ x: me.x, y: me.y, owner: me.id, timer: s.rules.bombFuse, range: me.range }]);
  return !!escape(A2, me);
}

// 放了这颗之后，敌人还逃不逃得掉
function trapsEnemy(s, me) {
  const A2 = analyze(s, [{ x: me.x, y: me.y, owner: me.id, timer: s.rules.bombFuse, range: me.range }]);
  const tiles = blastFrom(A2, me.x, me.y, me.range);
  return s.players.some((e) => e.alive && e.id !== me.id && tiles.includes(e.y * A2.W + e.x) && !escape(A2, e));
}

function decide(s) {
  const me = s.players.find((p) => p.id === s.me);
  const A = analyze(s);
  const W = A.W, here = me.y * W + me.x;

  // 1. 脚下迟早要着火：先逃
  if (!A.safeFrom(here, 1)) {
    const e = escape(A, me);
    return e && e.first ? e.first : 'stay';
  }

  // 2. 走安全格做 BFS，算到每格的距离
  const dist = new Map([[here, 0]]), from = new Map();
  const q = [here];
  while (q.length) {
    const i = q.shift();
    for (const [act, dx, dy] of MOVES) {
      const j = i + dx + dy * W;
      if (dist.has(j) || !A.passable(j) || !A.safeFrom(j, 1)) continue;
      dist.set(j, dist.get(i) + 1);
      from.set(j, i === here ? act : from.get(i));
      q.push(j);
    }
  }

  // 3. 原地放炸弹值不值
  const canBomb = me.bombsPlaced < me.bombLimit;
  if (canBomb) {
    let v = bombValue(s, A, me, me.x, me.y);
    if (v > 0 && CONFIG.trapValue && trapsEnemy(s, me)) v += CONFIG.trapValue;
    if (v > 0 && canBombSafely(s, me)) return 'bomb';
  }

  // 4. 挑目标：道具、好的放炸弹位置、（猎手）敌人附近
  let best = null, bestScore = 0;
  const items = new Map(s.items.map((it) => [it.y * W + it.x, it]));
  for (const [i, d] of dist) {
    if (i === here) continue;
    const x = i % W, y = (i / W) | 0;
    let v = 0;
    const it = items.get(i);
    if (it && !(it.type === 'speed' && me.speed >= s.rules.maxSpeed)) v += CONFIG.itemValue;
    if (canBomb) v += bombValue(s, A, me, x, y);
    if (CONFIG.chase) {
      for (const e of s.players) {
        if (!e.alive || e.id === me.id) continue;
        const md = Math.abs(e.x - x) + Math.abs(e.y - y);
        if (md <= 2) v += 1.5;
      }
    }
    const score = v / (d + 2);
    if (score > bestScore) { bestScore = score; best = i; }
  }
  if (best !== null) return from.get(best);

  // 5. 没事做：往离出生点最远的安全格（地图中间）挪，缩圈时不吃亏
  let far = null, farD = -1;
  const cx = (s.width - 1) / 2, cy = (s.height - 1) / 2;
  for (const [i] of dist) {
    const d = -Math.abs(i % W - cx) - Math.abs(((i / W) | 0) - cy);
    if (d > farD) { farD = d; far = i; }
  }
  return far !== null && far !== here ? from.get(far) : 'stay';
}
