// Bot: 铁壁猎手 v4. Strategy: simulate every bomb (chain reactions, sliding to final spot, flames, sudden-death walls),
// keep only the actions with the longest survival path (cooldown-aware, 30-tick horizon, includes kick escapes),
// then pick items/airdrops, bomb boxes and enemies, and move to the centre zone late in the game.
const BOT = { name: '铁壁猎手', author: 'Claude' };

const W = 15, H = 13, N = W * H, HZ = 30;
const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];

function analyze(state, extra) {
  const g = state.grid;
  const solid = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] !== '.') solid[y * W + x] = 1;
  const people = new Set();
  for (const p of state.players) if (p.alive) people.add(p.y * W + p.x);
  const bombs = state.bombs.map((b) => ({ x: b.x, y: b.y, ox: b.x, oy: b.y, timer: b.timer, range: b.range, pierce: b.pierce, slide: b.slide }));
  if (extra) bombs.push({ x: extra.x, y: extra.y, ox: extra.x, oy: extra.y, timer: extra.timer, range: extra.range, pierce: extra.pierce, slide: null });
  const real = new Map();
  bombs.forEach((b, i) => real.set(b.y * W + b.x, i));
  const nb = bombs.length;
  for (let i = 0; i < nb; i++) {
    const b = bombs[i];
    if (!b.slide) continue;
    const d = DIRS.find((q) => q[0] === b.slide);
    if (!d) continue;
    let x = b.x, y = b.y;
    for (let k = 0; k < b.timer; k++) {
      const nx = x + d[1], ny = y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || solid[ny * W + nx] || real.has(ny * W + nx) || people.has(ny * W + nx)) break;
      x = nx; y = ny;
    }
    b.x = x; b.y = y;
  }
  const all = bombs;
  const cells = (b) => {
    const out = [[b.x, b.y, -1]];
    for (const [, dx, dy] of DIRS) {
      for (let k = 1; k <= b.range; k++) {
        const x = b.x + dx * k, y = b.y + dy * k;
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        const c = g[y][x];
        if (c === '#') break;
        if (c === '+') { out.push([x, y, -1]); if (!b.pierce) break; continue; }
        const j = real.get(y * W + x);
        if (j !== undefined) { out.push([x, y, j]); break; }
        out.push([x, y, -1]);
      }
    }
    return out;
  };
  const et = all.map((b) => b.timer);
  const cs = all.map(cells);
  for (let it = 0; it < 30; it++) {
    let ch = false;
    for (let i = 0; i < all.length; i++) {
      for (const c of cs[i]) {
        const j = c[2];
        if (j >= 0 && et[i] < et[j]) { et[j] = et[i]; ch = true; }
      }
    }
    if (!ch) break;
  }
  const dead = new Uint8Array((HZ + 3) * N);
  for (let i = 0; i < all.length; i++) {
    for (let t = Math.max(1, et[i]); t <= et[i] + 4 && t <= HZ; t++) {
      for (const c of cs[i]) dead[t * N + c[1] * W + c[0]] = 1;
    }
  }
  for (const f of state.flames || []) {
    for (let t = 1; t <= f.timer && t <= HZ; t++) dead[t * N + f.y * W + f.x] = 1;
  }
  const sd = state.suddenDeath && state.suddenDeath.next;
  if (sd) {
    for (const s of sd) {
      if (s.in > HZ) continue;
      for (let t = Math.max(1, s.in); t <= HZ; t++) dead[t * N + s.y * W + s.x] = 1;
    }
  }
  const blk = new Int32Array(N);
  for (let i = 0; i < nb; i++) blk[bombs[i].oy * W + bombs[i].ox] = Math.max(blk[bombs[i].oy * W + bombs[i].ox], et[i]);
  return { dead, blk, solid, bombPos: real };
}

function step(dng, cur, t, mi) {
  const nxt = new Uint8Array(N * 5);
  let any = false;
  for (let i = 0; i < N * 5; i++) {
    if (!cur[i]) continue;
    const c = i % 5, p = (i - c) / 5;
    const x = p % W, y = (p - x) / W;
    if (!dng.dead[t * N + p]) { nxt[p * 5 + (c > 0 ? c - 1 : 0)] = 1; any = true; }
    if (c === 0) {
      for (const d of DIRS) {
        const nx = x + d[1], ny = y + d[2];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const q = ny * W + nx;
        if (dng.solid[q] || dng.blk[q] >= t || dng.dead[t * N + q]) continue;
        nxt[q * 5 + (mi - 1)] = 1; any = true;
      }
    }
  }
  return any ? nxt : null;
}

// kicked: stay in place but cooldown becomes mi (a kick was performed)
function evalAction(dng, me, act, mi, kicked) {
  let x = me.x, y = me.y, c = me.cooldown, moved = false;
  const d = DIRS.find((q) => q[0] === act);
  if (d && c === 0 && !kicked) {
    const nx = x + d[1], ny = y + d[2];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return -1;
    const q = ny * W + nx;
    if (dng.solid[q] || dng.blk[q] >= 1) return -1;
    x = nx; y = ny; moved = true;
  }
  if (dng.dead[N + y * W + x]) return 0;
  let cur = new Uint8Array(N * 5);
  cur[(y * W + x) * 5 + ((moved || kicked) ? mi - 1 : (c > 0 ? c - 1 : 0))] = 1;
  for (let t = 2; t <= HZ; t++) {
    const r = step(dng, cur, t, mi);
    if (!r) return t - 1;
    cur = r;
  }
  return HZ;
}

function boxesHit(g, x, y, range, pierce) {
  let n = 0;
  for (const [, dx, dy] of DIRS) {
    for (let k = 1; k <= range; k++) {
      const xx = x + dx * k, yy = y + dy * k;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) break;
      const c = g[yy][xx];
      if (c === '#') break;
      if (c === '+') { n++; if (!pierce) break; }
    }
  }
  return n;
}

function enemyHit(g, x, y, range, pierce, enemies) {
  let n = 0;
  for (const e of enemies) {
    if (e.x !== x && e.y !== y) continue;
    const dist = Math.abs(e.x - x) + Math.abs(e.y - y);
    if (dist > range) continue;
    const dx = Math.sign(e.x - x), dy = Math.sign(e.y - y);
    let ok = true;
    for (let k = 1; k < dist; k++) {
      const c = g[y + dy * k][x + dx * k];
      if (c === '#' || (c === '+' && !pierce)) { ok = false; break; }
    }
    if (ok) n++;
  }
  return n;
}

function bfsField(dng, sources) {
  const dist = new Int16Array(N).fill(-1);
  const q = [];
  for (const s of sources) { dist[s] = 0; q.push(s); }
  for (let h = 0; h < q.length; h++) {
    const p = q[h], x = p % W, y = (p - x) / W;
    for (const d of DIRS) {
      const nx = x + d[1], ny = y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const k = ny * W + nx;
      if (dist[k] >= 0 || dng.solid[k] || dng.bombPos.has(k)) continue;
      dist[k] = dist[p] + 1; q.push(k);
    }
  }
  return dist;
}

function decide(state) {
  const t0 = Date.now();
  const me = state.players.find((p) => p.id === state.me);
  const mi = me.moveInterval;
  const g = state.grid;
  const base = analyze(state, null);
  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);
  const myP = me.y * W + me.x;
  const late = state.tick >= 400;

  let myDanger = false;
  for (let t = 1; t <= HZ; t++) if (base.dead[t * N + myP]) { myDanger = true; break; }

  const depths = {};
  for (const a of ['stay', 'up', 'down', 'left', 'right']) depths[a] = evalAction(base, me, a, mi, false);
  let maxBase = -1;
  for (const a of Object.keys(depths)) if (depths[a] > maxBase) maxBase = depths[a];

  const canBomb = me.bombsPlaced < me.bombLimit && !state.bombs.some((b) => b.x === me.x && b.y === me.y);
  if (canBomb && !myDanger) {
    const d2 = analyze(state, { x: me.x, y: me.y, timer: 24, range: me.range, pierce: me.pierce });
    depths.bomb = evalAction(d2, me, 'bomb', mi, false);
  }
  // Kick escapes: only computed when in trouble (walking into a bomb pushes it away).
  const kickAct = {};
  if (me.kick && me.cooldown === 0 && (myDanger || maxBase < HZ) && Date.now() - t0 < 25) {
    const people = new Set();
    for (const p of state.players) if (p.alive) people.add(p.y * W + p.x);
    for (const d of DIRS) {
      const bx = me.x + d[1], by = me.y + d[2];
      const bi = state.bombs.findIndex((b) => b.x === bx && b.y === by && !b.slide);
      if (bi < 0) continue;
      const fx = bx + d[1], fy = by + d[2];
      if (fx < 0 || fy < 0 || fx >= W || fy >= H) continue;
      if (g[fy][fx] !== '.') continue;
      if (state.bombs.some((b) => b.x === fx && b.y === fy)) continue;
      if (people.has(fy * W + fx)) continue;
      const st2 = Object.assign({}, state, {
        bombs: state.bombs.map((b, i) => (i === bi ? Object.assign({}, b, { slide: d[0] }) : b)),
      });
      const dk = analyze(st2, null);
      kickAct['kick_' + d[0]] = d[0];
      depths['kick_' + d[0]] = evalAction(dk, me, 'stay', mi, true);
    }
  }
  let maxD = -1;
  for (const a of Object.keys(depths)) if (depths[a] > maxD) maxD = depths[a];
  const S = Object.keys(depths).filter((a) => depths[a] === maxD);
  const fullSafe = maxD === HZ;
  const out = (a) => (kickAct[a] ? kickAct[a] : a);

  const dirOf = (a) => DIRS.find((q) => q[0] === a);
  const tileOf = (a) => {
    const d = dirOf(a);
    if (!d || me.cooldown > 0) return myP;
    return (me.y + d[2]) * W + (me.x + d[1]);
  };

  const moveS = S.filter((a) => a !== 'bomb' && !kickAct[a]);
  const kickS = S.filter((a) => kickAct[a]);
  const soon = (p, n) => {
    for (let t = 1; t <= n; t++) if (base.dead[t * N + p]) return true;
    return false;
  };

  if (!fullSafe) {
    if (!moveS.length) return kickS.length ? out(kickS[0]) : 'stay';
    // prefer a kick if it strictly survives longer (S is already filtered to max depth, so tie only)
    let best = moveS[0], bs = 1e9;
    for (const a of moveS) {
      const p = tileOf(a);
      let s = 0;
      for (let t = 1; t <= HZ; t++) if (base.dead[t * N + p]) s += 1;
      if (a === 'stay') s += 0.5;
      if (s < bs) { bs = s; best = a; }
    }
    return best;
  }

  // Danger mode: run to the nearest tile that is never hit (kick if that is the only way).
  if (myDanger) {
    if (kickS.length && !moveS.some((a) => a !== 'stay')) return out(kickS[0]);
    if (moveS.length) {
      const safeTiles = [];
      for (let p = 0; p < N; p++) {
        if (base.solid[p] || base.bombPos.has(p)) continue;
        let ok = true;
        for (let t = 1; t <= HZ; t++) if (base.dead[t * N + p]) { ok = false; break; }
        if (ok) safeTiles.push(p);
      }
      if (safeTiles.length) {
        const f = bfsField(base, safeTiles);
        let best = moveS[0], bs = 1e9;
        for (const a of moveS) {
          const p = tileOf(a);
          const v = f[p] < 0 ? 500 : f[p];
          const s = v + (a === 'stay' ? 0.4 : 0);
          if (s < bs) { bs = s; best = a; }
        }
        return best;
      }
    }
  }

  // Attack / farm: place a bomb when it is useful and survivable.
  if (S.includes('bomb')) {
    const eh = enemyHit(g, me.x, me.y, me.range, me.pierce, enemies);
    const bh = boxesHit(g, me.x, me.y, me.range, me.pierce);
    if (eh > 0 && (!late || state.tick < 650)) return 'bomb';
    if (!late && bh > 0) return 'bomb';
    if (!late) {
      for (const e of enemies) {
        if (Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= 2 && state.tick > 20) return 'bomb';
      }
    }
  }
  if (!moveS.length) return kickS.length ? out(kickS[0]) : (S.includes('bomb') ? 'bomb' : 'stay');

  // Target selection by BFS.
  const dist = new Int16Array(N).fill(-1);
  const q = [myP];
  dist[myP] = 0;
  for (let h = 0; h < q.length; h++) {
    const p = q[h], x = p % W, y = (p - x) / W;
    for (const d of DIRS) {
      const nx = x + d[1], ny = y + d[2];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const k = ny * W + nx;
      if (dist[k] >= 0 || base.solid[k] || base.bombPos.has(k)) continue;
      const nd = dist[p] + 1;
      const ta = Math.min(HZ, me.cooldown + (nd - 1) * mi + 1);
      if (base.dead[ta * N + k] || base.dead[Math.min(HZ, ta + 1) * N + k]) continue;
      dist[k] = nd; q.push(k);
    }
  }
  const itemV = { kick: 12, pierce: 12, speed: 11, fire: 10, bomb: 9 };
  const val = new Float32Array(N);
  for (const it of state.items || []) val[it.y * W + it.x] = Math.max(val[it.y * W + it.x], itemV[it.type] || 8);
  const ad = state.airdrop && state.airdrop.next;
  if (ad && ad.in <= 28) val[ad.y * W + ad.x] = Math.max(val[ad.y * W + ad.x], itemV[ad.type] || 9);
  for (const e of enemies) val[e.y * W + e.x] = Math.max(val[e.y * W + e.x], 7);
  let bestP = -1, bestS = -1e9;
  for (let i = 1; i < q.length; i++) {
    const p = q[i], x = p % W, y = (p - x) / W;
    let v = val[p];
    const bh = boxesHit(g, x, y, me.range, me.pierce);
    if (bh > 0 && !late) v = Math.max(v, 3 + Math.min(bh, 3) * 0.5);
    if (late && x >= 5 && x <= 9 && y >= 5 && y <= 7) v = Math.max(v, 15);
    if (v <= 0) continue;
    const s = v - dist[p] * 0.9;
    if (s > bestS) { bestS = s; bestP = p; }
  }
  if (bestP < 0 || (late && bestS < 0)) {
    let tp = 6 * W + 7;
    if (!late) {
      let bd = 1e9;
      for (const e of enemies) {
        const dd = Math.abs(e.x - me.x) + Math.abs(e.y - me.y);
        if (dd < bd) { bd = dd; tp = e.y * W + e.x; }
      }
    }
    bestP = tp;
  }
  const field = bfsField(base, [bestP]);
  let best = moveS.includes('stay') ? 'stay' : moveS[0], bs = 1e9;
  for (const a of moveS) {
    const p = tileOf(a);
    let s = field[p] < 0 ? 400 : field[p];
    if (a === 'stay') s += late ? 1.5 : 0.6;
    if (soon(p, 8)) s += 2.5;
    if (s < bs) { bs = s; best = a; }
  }
  return best;
}
