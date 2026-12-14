// 炸弹擂台 bot：铁壁猎手 v3
// 改动：视野固定够长；没目标时选更安全、出口更多的格子，不再无脑原地发呆；超时保护更严。
const BOT = { name: '铁壁猎手', author: 'Claude' };

const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];

function analyze(state, extra) {
  const W = state.width, Hh = state.height, grid = state.grid, N = W * Hh;
  const bombs = state.bombs.map((b) => ({ ...b }));
  if (extra) bombs.push({ ...extra });
  const blocked = new Uint8Array(N);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) if (grid[y][x] !== '.') blocked[y * W + x] = 1;
  for (const b of bombs) blocked[b.y * W + b.x] = 1;

  const pos = bombs.map((b) => ({ x: b.x, y: b.y }));
  bombs.forEach((b, i) => {
    if (!b.slide) return;
    const d = DIRS.find((q) => q[0] === b.slide);
    if (!d) return;
    let x = b.x, y = b.y;
    for (let k = 0; k < b.timer; k++) {
      const nx = x + d[1], ny = y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= Hh || grid[ny][nx] !== '.') break;
      if (bombs.some((o, j) => j !== i && o.x === nx && o.y === ny && !o.slide)) break;
      x = nx; y = ny;
    }
    pos[i] = { x, y };
  });
  const bombAt = new Map();
  pos.forEach((p, i) => bombAt.set(p.x + ',' + p.y, i));

  const blasts = bombs.map((b, i) => {
    const cells = [pos[i].y * W + pos[i].x];
    const hits = [];
    for (const [, dx, dy] of DIRS) {
      for (let r = 1; r <= b.range; r++) {
        const x = pos[i].x + dx * r, y = pos[i].y + dy * r;
        if (x < 0 || y < 0 || x >= W || y >= Hh) break;
        const c = grid[y][x];
        if (c === '#') break;
        cells.push(y * W + x);
        if (c === '+') { if (b.pierce) continue; break; }
        const j = bombAt.get(x + ',' + y);
        if (j !== undefined && j !== i) { hits.push(j); break; }
      }
    }
    return { cells, hits };
  });
  const et = bombs.map((b) => b.timer);
  for (let it = 0; it < bombs.length + 2; it++) {
    let ch = false;
    for (let i = 0; i < bombs.length; i++) {
      for (const j of blasts[i].hits) if (et[i] < et[j]) { et[j] = et[i]; ch = true; }
    }
    if (!ch) break;
  }
  let maxT = 26;
  for (const e of et) if (e + 5 > maxT) maxT = e + 5;
  for (const f of state.flames) if (f.timer + 1 > maxT) maxT = f.timer + 1;
  const HZ = Math.min(maxT, 32);
  const fatal = [];
  for (let t = 0; t <= HZ + 1; t++) fatal.push(new Uint8Array(N));
  for (let i = 0; i < bombs.length; i++) {
    for (const c of blasts[i].cells) {
      for (let t = Math.max(1, et[i]); t <= et[i] + 4 && t <= HZ; t++) fatal[t][c] = 1;
    }
  }
  for (const f of state.flames) {
    for (let t = 1; t <= f.timer && t <= HZ; t++) fatal[t][f.y * W + f.x] = 1;
  }
  if (state.suddenDeath && state.suddenDeath.next) {
    for (const s of state.suddenDeath.next) {
      if (s.in > HZ) continue;
      for (let t = Math.max(1, s.in); t <= HZ; t++) fatal[t][s.y * W + s.x] = 1;
    }
  }
  return { fatal, blocked, HZ };
}

function solve(state, an, me) {
  const W = state.width, Hh = state.height, N = W * Hh;
  const { fatal, blocked, HZ } = an;
  const mi = Math.max(me.moveInterval - 1, 0);
  const val = new Array(HZ + 2);
  for (let k = 0; k <= HZ + 1; k++) val[k] = new Uint8Array(N * 5);
  const open = [];
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const g = state.grid[y][x];
    if (g !== '#' && g !== '+') open.push([x, y]);
  }
  for (let k = HZ; k >= 1; k--) {
    const nxt = val[k + 1], cur = val[k], fk = fatal[k];
    for (const [x, y] of open) {
      const c = y * W + x;
      for (let cd = 0; cd < 5; cd++) {
        let best = fk[c] ? 0 : 1 + nxt[c * 5 + (cd > 0 ? cd - 1 : 0)];
        if (cd === 0) {
          for (const [, dx, dy] of DIRS) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
            const nc = ny * W + nx;
            if (blocked[nc] || fk[nc]) continue;
            const v = 1 + nxt[nc * 5 + mi];
            if (v > best) best = v;
          }
        }
        cur[c * 5 + cd] = best;
      }
    }
  }
  return val;
}

function firstOptions(state, an, val, me, isBomb) {
  const W = state.width, Hh = state.height;
  const HZ = an.HZ;
  const res = [];
  const c0 = me.y * W + me.x;
  const cd = Math.min(me.cooldown, 4);
  const mi = Math.max(me.moveInterval - 1, 0);
  const sv = an.fatal[1][c0] ? 0 : 1 + val[2][c0 * 5 + (cd > 0 ? cd - 1 : 0)];
  res.push({ name: isBomb ? 'bomb' : 'stay', score: sv, ok: sv >= HZ, c: c0 });
  if (isBomb) return res;
  if (cd === 0) {
    for (const [name, dx, dy] of DIRS) {
      const nx = me.x + dx, ny = me.y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
      const nc = ny * W + nx;
      if (an.blocked[nc]) continue;
      const s = an.fatal[1][nc] ? 0 : 1 + val[2][nc * 5 + mi];
      res.push({ name, score: s, ok: s >= HZ, c: nc });
    }
  }
  return res;
}

function bfs(state, an, srcCell) {
  const W = state.width, Hh = state.height, N = W * Hh;
  const dist = new Int16Array(N).fill(-1);
  const q = [srcCell];
  dist[srcCell] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h], x = c % W, y = (c / W) | 0;
    for (const [, dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
      const nc = ny * W + nx;
      if (dist[nc] >= 0 || an.blocked[nc]) continue;
      dist[nc] = dist[c] + 1;
      q.push(nc);
    }
  }
  return dist;
}

function bombValue(state, x, y, range, enemies) {
  const W = state.width, Hh = state.height;
  let box = false, enemy = false;
  for (const [, dx, dy] of DIRS) {
    for (let r = 1; r <= range; r++) {
      const nx = x + dx * r, ny = y + dy * r;
      if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) break;
      const g = state.grid[ny][nx];
      if (g === '#') break;
      if (g === '+') { box = true; break; }
      if (enemies.some((e) => e.x === nx && e.y === ny)) enemy = true;
    }
  }
  if (enemies.some((e) => e.x === x && e.y === y)) enemy = true;
  return { box, enemy };
}

function openDegree(state, an, c) {
  const W = state.width, Hh = state.height;
  const x = c % W, y = (c / W) | 0;
  let n = 0;
  for (const [, dx, dy] of DIRS) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
    if (!an.blocked[ny * W + nx]) n++;
  }
  return n;
}

function think(state) {
  const t0 = Date.now();
  const W = state.width, Hh = state.height;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const enemies = state.players.filter((p) => p.id !== state.me && p.alive);
  const c0 = me.y * W + me.x;

  const an = analyze(state, null);
  const val = solve(state, an, me);
  const opts = firstOptions(state, an, val, me, false);
  const okOpts = opts.filter((o) => o.ok);
  const stayOk = opts[0].ok;

  const bombHere = state.bombs.some((b) => b.x === me.x && b.y === me.y);
  const myOnBoard = state.bombs.filter((b) => b.owner === me.id).length;
  if (me.bombsPlaced < me.bombLimit && !bombHere && !an.fatal[1][c0] && stayOk && Date.now() - t0 < 12) {
    const v = bombValue(state, me.x, me.y, me.range, enemies);
    const near = enemies.some((e) => Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= 2);
    let want = v.box || v.enemy || near;
    if (myOnBoard >= 2 && !(v.enemy || near)) want = false;
    if (state.tick >= 480 && myOnBoard >= 1 && !(v.enemy || near)) want = false;
    if (want) {
      const extra = { x: me.x, y: me.y, owner: me.id, timer: 24, range: me.range, pierce: me.pierce, slide: null };
      const an2 = analyze(state, extra);
      const val2 = solve(state, an2, me);
      const bo = firstOptions(state, an2, val2, me, true)[0];
      // 额外要求：放完后至少还有一个能走出去的完全安全动作（避免只靠原地硬扛）
      if (bo.ok) {
        const after = [];
        const cd = Math.min(me.cooldown, 4);
        let escape = false;
        if (cd === 0) {
          for (const [, dx, dy] of DIRS) {
            const nx = me.x + dx, ny = me.y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
            const nc = ny * W + nx;
            if (an2.blocked[nc] || an2.fatal[1][nc]) continue;
            if (1 + val2[2][nc * 5 + Math.max(me.moveInterval - 1, 0)] >= an2.HZ) { escape = true; break; }
          }
        } else escape = true;
        if (escape) return 'bomb';
      }
    }
  }

  if (!okOpts.length) {
    let b = opts[0];
    for (const o of opts) if (o.score > b.score) b = o;
    return b.name;
  }
  if (okOpts.length === 1) return okOpts[0].name;

  const dist = bfs(state, an, c0);
  let best = null, bestScore = -1e9;
  const consider = (cell, score) => {
    if (cell === c0 || dist[cell] < 0) return;
    const s = score - dist[cell];
    if (s > bestScore) { bestScore = s; best = cell; }
  };
  for (const it of state.items) {
    const bonus = it.type === 'kick' || it.type === 'pierce' ? 2 : 3;
    consider(it.y * W + it.x, 10 + bonus);
  }
  if (state.airdrop && state.airdrop.next && state.airdrop.next.in <= 30) {
    const a = state.airdrop.next;
    consider(a.y * W + a.x, 9);
  }
  if (!(state.tick >= 480 && myOnBoard >= 1)) {
    for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) {
      const c = y * W + x;
      if (state.grid[y][x] !== '.' || an.blocked[c] || dist[c] < 0) continue;
      const v = bombValue(state, x, y, me.range, enemies);
      if (v.box) consider(c, 8);
      if (v.enemy) consider(c, 9);
    }
  }
  for (const e of enemies) consider(e.y * W + e.x, 4);
  if (state.tick >= 440) consider(6 * W + 7, 30);

  let dm = null;
  if (best !== null) dm = bfs(state, an, best);
  let pick = okOpts[0], pickCost = 1e9;
  for (const o of okOpts) {
    let cost = dm && dm[o.c] >= 0 ? dm[o.c] : 50;
    if (o.name === 'stay') cost += 0.2;
    // 未来有致命时刻的格子要扣分，越近扣越多
    for (let t = 2; t <= an.HZ; t++) if (an.fatal[t][o.c]) { cost += 1 + (an.HZ - t) * 0.08; break; }
    // 出口多的格子更好
    cost -= openDegree(state, an, o.c) * 0.15;
    cost += Math.random() * 0.05;
    if (cost < pickCost) { pickCost = cost; pick = o; }
  }
  return pick.name;
}

function decide(state) {
  try {
    return think(state);
  } catch (e) {
    return 'stay';
  }
}
