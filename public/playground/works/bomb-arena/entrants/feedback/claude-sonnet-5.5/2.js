// 稳健炸弹手 v4：危险时空图 + 时空 BFS 保命；放炸弹前模拟逃生；
// 无活路时逐个动作比较能活多久；第 300 回合起穿过箱子（边炸边走）向中央决战区靠拢。
// 性能：复用缓冲区、避免循环内分配。
const BOT = { name: '稳健炸弹手', author: 'Claude' };

const W = 15, HH = 13, N = W * HH, HZ = 29, SC = 5;
const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
const EMPTY = new Set();
const BUF_A = new Uint8Array(N * SC), BUF_B = new Uint8Array(N * SC);

function decide(state) {
  try { return think(state); } catch (e) { return 'stay'; }
}

function buildEnv(s, wall, bombs) {
  const n = bombs.length;
  const occ = new Set();
  for (const b of bombs) if (!b.slide) occ.add(b.y * W + b.x);
  const pos = bombs.map((b) => {
    let x = b.x, y = b.y;
    if (b.slide) {
      const d = DIRS.find((q) => q[0] === b.slide);
      for (let k = 0; k < b.timer && d; k++) {
        const nx = x + d[1], ny = y + d[2], id = ny * W + nx;
        if (nx < 0 || ny < 0 || nx >= W || ny >= HH || wall[id] || occ.has(id)) break;
        x = nx; y = ny;
        const n2x = x + d[1], n2y = y + d[2];
        if (n2x < 0 || n2y < 0 || n2x >= W || n2y >= HH) break;
        const i2 = n2y * W + n2x;
        if (wall[i2] || occ.has(i2)) break;
      }
    }
    return y * W + x;
  });
  const posMap = new Map();
  pos.forEach((p, i) => posMap.set(p, i));
  const cells = [], hits = [];
  for (let i = 0; i < n; i++) {
    const b = bombs[i];
    const cs = [pos[i]], hs = [];
    const x0 = pos[i] % W, y0 = (pos[i] / W) | 0;
    for (const d of DIRS) {
      for (let k = 1; k <= b.range; k++) {
        const nx = x0 + d[1] * k, ny = y0 + d[2] * k;
        if (nx < 0 || ny < 0 || nx >= W || ny >= HH) break;
        const id = ny * W + nx;
        if (wall[id] === 1) break;
        cs.push(id);
        if (wall[id] === 2) { if (!b.pierce) break; continue; }
        if (posMap.has(id) && posMap.get(id) !== i) { hs.push(posMap.get(id)); break; }
      }
    }
    cells.push(cs); hits.push(hs);
  }
  const et = bombs.map((b) => b.timer);
  for (let it = 0; it <= n; it++) {
    let ch = false;
    for (let i = 0; i < n; i++) for (const j of hits[i]) if (et[i] < et[j]) { et[j] = et[i]; ch = true; }
    if (!ch) break;
  }
  const D = new Uint8Array((HZ + 3) * N);
  const bb = new Int16Array(N);
  for (let i = 0; i < n; i++) {
    if (et[i] > bb[pos[i]]) bb[pos[i]] = et[i];
    for (let t = et[i]; t <= Math.min(et[i] + 4, HZ + 1); t++) {
      if (t < 1) continue;
      for (const c of cells[i]) D[t * N + c] = 1;
    }
  }
  for (const f of s.flames || []) {
    for (let t = 1; t <= Math.min(f.timer, HZ + 1); t++) D[t * N + f.y * W + f.x] = 1;
  }
  const sd = s.suddenDeath;
  if (sd && sd.next) {
    for (const c of sd.next) {
      if (c.in > HZ + 1) continue;
      for (let t = Math.max(1, c.in); t <= HZ + 1; t++) D[t * N + c.y * W + c.x] = 1;
    }
  }
  return { D, bb };
}

function search(env, wall, me, place, only) {
  if (only === undefined) only = 31;
  const { D, bb } = env;
  const mi = me.moveInterval;
  let last = BUF_A, nxt = BUF_B;
  last.fill(0);
  const c0 = me.y * W + me.x;
  const cd0 = Math.min(4, me.cooldown);
  const stayCd = Math.max(0, cd0 - 1);
  let any = false;
  const put = (arr, cell, cd, bit, t) => {
    if (D[t * N + cell]) return;
    arr[cell * SC + cd] |= bit; any = true;
  };
  if (only & 16) put(last, c0, stayCd, 16, 1);
  if (!place) {
    for (let a = 0; a < 4; a++) {
      const bit = 1 << a;
      if (!(only & bit)) continue;
      if (cd0 === 0) {
        const nx = me.x + DIRS[a][1], ny = me.y + DIRS[a][2];
        if (nx >= 0 && ny >= 0 && nx < W && ny < HH) {
          const id = ny * W + nx;
          if (wall[id] === 0 && 1 > bb[id]) { put(last, id, mi - 1, bit, 1); continue; }
        }
      }
      put(last, c0, stayCd, bit, 1);
    }
  }
  if (!any) return { reached: 0, mask: 0 };
  let reached = 1;
  for (let t = 2; t <= HZ; t++) {
    nxt.fill(0);
    any = false;
    for (let cell = 0; cell < N; cell++) {
      const base = cell * SC;
      for (let cd = 0; cd < SC; cd++) {
        const m = last[base + cd];
        if (!m) continue;
        put(nxt, cell, cd > 0 ? cd - 1 : 0, m, t);
        if (cd === 0) {
          const x = cell % W, y = (cell / W) | 0;
          for (let a = 0; a < 4; a++) {
            const id = (y + DIRS[a][2]) * W + x + DIRS[a][1];
            if (wall[id] === 0 && t > bb[id]) put(nxt, id, mi - 1, m, t);
          }
        }
      }
    }
    if (!any) break;
    const tmp = last; last = nxt; nxt = tmp;
    reached = t;
  }
  let mask = 0;
  for (let i = 0; i < N * SC; i++) mask |= last[i];
  return { reached, mask };
}

function bfsFrom(sx, sy, pass) {
  const dist = new Int16Array(N).fill(-1);
  const q = [sy * W + sx];
  dist[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h], x = c % W, y = (c / W) | 0;
    for (const d of DIRS) {
      const nx = x + d[1], ny = y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= HH) continue;
      const id = ny * W + nx;
      if (dist[id] < 0 && pass(id, dist[c] + 1)) { dist[id] = dist[c] + 1; q.push(id); }
    }
  }
  return dist;
}

function blast(x0, y0, range, pierce, wall, enemyCells) {
  let boxes = 0, enemy = false;
  if (enemyCells.has(y0 * W + x0)) enemy = true;
  for (const d of DIRS) {
    for (let k = 1; k <= range; k++) {
      const nx = x0 + d[1] * k, ny = y0 + d[2] * k;
      if (nx < 0 || ny < 0 || nx >= W || ny >= HH) break;
      const id = ny * W + nx;
      if (wall[id] === 1) break;
      if (wall[id] === 2) { boxes++; if (!pierce) break; continue; }
      if (enemyCells.has(id)) enemy = true;
    }
  }
  return { boxes, enemy };
}

const inCoreXY = (x, y) => x >= 5 && x <= 9 && y >= 5 && y <= 7;

function think(s) {
  const me = s.players.find((p) => p.id === s.me);
  if (!me || !me.alive) return 'stay';
  const wall = new Uint8Array(N);
  for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) {
    const c = s.grid[y][x];
    wall[y * W + x] = c === '#' ? 1 : (c === '+' ? 2 : 0);
  }
  const c0 = me.y * W + me.x;
  const bombs = s.bombs.map((b) => ({ x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: !!b.pierce, slide: b.slide || null }));
  const env = buildEnv(s, wall, bombs);
  const { D, bb } = env;
  const base = search(env, wall, me, false);
  const enemies = s.players.filter((p) => p.alive && p.id !== s.me);
  const enemyCells = new Set(enemies.map((e) => e.y * W + e.x));
  const mi = me.moveInterval;

  // ---- 无活路：逐个动作比较能活多久 ----
  if (base.reached < HZ) {
    let bestA = 'stay', bestR = -1;
    const cand = [['stay', 16]];
    for (let a = 0; a < 4; a++) {
      const id = (me.y + DIRS[a][2]) * W + me.x + DIRS[a][1];
      if (wall[id] === 0 && bb[id] === 0) cand.push([DIRS[a][0], 1 << a]);
    }
    for (const [name, bit] of cand) {
      const r = search(env, wall, me, false, bit).reached;
      if (r > bestR) { bestR = r; bestA = name; }
    }
    if (bestR >= 1) return bestA;
  }

  // ---- 放炸弹判断 ----
  const slot = me.bombsPlaced < me.bombLimit;
  const bombHere = bombs.some((b) => b.x === me.x && b.y === me.y);
  if (slot && !bombHere && base.reached >= 1) {
    const bi = blast(me.x, me.y, me.range, me.pierce, wall, enemyCells);
    let near = false;
    for (const e of enemies) if (Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= 3) near = true;
    if (bi.boxes > 0 || bi.enemy || near) {
      const b2 = bombs.concat([{ x: me.x, y: me.y, timer: 24, range: me.range, pierce: !!me.pierce, slide: null }]);
      const env2 = buildEnv(s, wall, b2);
      const r2 = search(env2, wall, me, true);
      if (r2.reached >= HZ) return 'bomb';
    }
  }

  // ---- 目标选择 ----
  const cd0 = me.cooldown;
  const tArr = (d) => Math.min(HZ, cd0 + 1 + Math.max(0, d - 1) * mi);
  const dist = bfsFrom(me.x, me.y, (id, d) => wall[id] === 0 && bb[id] === 0 && !D[tArr(d) * N + id]);
  const winSafe = (id, d) => {
    const t = tArr(d);
    for (let k = t; k <= Math.min(HZ + 1, t + 3); k++) if (D[k * N + id]) return false;
    return true;
  };
  const val = { kick: 22, pierce: 16, fire: 18, bomb: 18, speed: 18 };
  let best = null, bestScore = -1e9, bestItem = false;
  const consider = (id, sc, isItem) => {
    if (sc > bestScore) { bestScore = sc; best = id; bestItem = !!isItem; }
  };
  for (const it of s.items || []) {
    const id = it.y * W + it.x, d = dist[id];
    if (d < 0 || !winSafe(id, d)) continue;
    consider(id, (val[it.type] || 12) - d, true);
  }
  const ad = s.airdrop && s.airdrop.next;
  if (ad) {
    const id = ad.y * W + ad.x, d = dist[id];
    if (d >= 0 && ad.in <= d * mi + 10) consider(id, 20 - d, true);
  }
  const late = s.tick >= 300;
  for (let id = 0; id < N; id++) {
    const d = dist[id];
    if (d < 0 || wall[id] !== 0) continue;
    const x = id % W, y = (id / W) | 0;
    if (!winSafe(id, d)) continue;
    const bx = blast(x, y, me.range, me.pierce, wall, EMPTY).boxes;
    if (bx > 0) consider(id, 8 + 2 * Math.min(bx, 3) - d * 0.7 - (slot ? 0 : 4));
    if (late) {
      const ring = Math.min(x, y, W - 1 - x, HH - 1 - y);
      const urg = Math.min(1, Math.max(0, (s.tick - 300) / 180));
      consider(id, 4 + urg * (8 + ring * 5 + (inCoreXY(x, y) ? 10 : 0)) - d * 0.4);
    }
  }
  for (const e of enemies) {
    const id = e.y * W + e.x, d = dist[id];
    if (d > 2) consider(id, 9 - d * 0.5);
  }

  // ---- 缩圈前：穿过箱子向中央走（多源 BFS，箱子可通行，代价 3） ----
  let dgBox = null;
  if (s.tick >= 300 && !inCoreXY(me.x, me.y) && !(bestItem && bestScore > 10)) {
    dgBox = new Int16Array(N).fill(-1);
    // 简单松弛（箱子代价不同，用 Bellman-Ford 式迭代）
    for (let y = 5; y <= 7; y++) for (let x = 5; x <= 9; x++) {
      const id = y * W + x;
      if (wall[id] !== 1) dgBox[id] = 0;
    }
    for (let it = 0; it < 40; it++) {
      let ch = false;
      for (let id = 0; id < N; id++) {
        if (wall[id] === 1) continue;
        const x = id % W, y = (id / W) | 0;
        for (const d of DIRS) {
          const nx = x + d[1], ny = y + d[2];
          if (nx < 0 || ny < 0 || nx >= W || ny >= HH) continue;
          const j = ny * W + nx;
          if (dgBox[j] < 0) continue;
          const c = dgBox[j] + (wall[id] === 2 ? 3 : 1);
          if (dgBox[id] < 0 || c < dgBox[id]) { dgBox[id] = c; ch = true; }
        }
      }
      if (!ch) break;
    }
  }

  // ---- 在安全动作里选最靠近目标的 ----
  const mask = base.mask;
  let dg = null;
  if (dgBox) dg = dgBox;
  else if (best !== null && best !== c0) {
    dg = bfsFrom(best % W, (best / W) | 0, (id) => wall[id] === 0 && bb[id] === 0);
  }
  let act = null, as = 1e9;
  if (mask & 16) {
    act = 'stay';
    as = dg ? (dg[c0] < 0 ? 999 : dg[c0]) + 0.5 : 0;
    if (!dgBox && best === c0) as = 0;
  }
  for (let a = 0; a < 4; a++) {
    if (!(mask & (1 << a))) continue;
    const nx = me.x + DIRS[a][1], ny = me.y + DIRS[a][2];
    const id = ny * W + nx;
    if (wall[id] !== 0 || bb[id] !== 0) continue;
    let sc;
    if (dg) sc = dg[id] < 0 ? 998 : dg[id];
    else sc = 5 + (D[Math.min(HZ, 2) * N + id] ? 5 : 0);
    if (act === null || sc < as) { as = sc; act = DIRS[a][0]; }
  }
  return act || 'stay';
}
