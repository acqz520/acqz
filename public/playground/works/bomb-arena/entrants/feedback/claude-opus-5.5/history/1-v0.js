// 炸弹擂台 bot：ChainHunter
// 策略概要：
// 1. 精确危险图：按连锁规则算出每颗炸弹的实际爆炸回合（含滑动炸弹的终点、箱子被先炸掉后火焰延伸），
//    生成「格子 x 回合」的致命表，缩圈落墙也算进去。
// 2. 每个候选动作都在 (格子, 回合, 下次可走回合) 状态空间里做 BFS，检查是否存在活到所有已知危险结束的路径。
//    分两档：只看现有炸弹（tier1），以及额外假设每个对手此刻在脚下放一颗炸弹（tier2，更稳）。
// 3. 进攻：放炸弹前对附近对手跑同样的生存 BFS，放了以后对手无路可逃就立刻放（必杀），逃生空间很小也放（压迫）。
// 4. 目标选择：按 价值 - 距离 选格子：道具、空投、炸箱子的位置、能炸到对手的位置、后期往中央靠，以及靠近对手。
// 5. 选不到安全动作时，选能活得最久的那个。
const BOT = { name: 'ChainHunter', author: 'Claude Opus 5.5' };

let MEM = { lastTick: -1, bad: new Map() };

function decide(state) {
  try {
    return think(state);
  } catch (e) {
    return 'stay';
  }
}

function think(state) {
  if (state.tick < MEM.lastTick) MEM = { lastTick: -1, bad: new Map() };
  MEM.lastTick = state.tick;

  const W = state.width, HH = state.height, N = W * HH;
  const BIG = 1e9;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';

  const wall = new Uint8Array(N), box = new Uint8Array(N);
  let boxesLeft = 0;
  for (let y = 0; y < HH; y++) {
    const row = state.grid[y];
    for (let x = 0; x < W; x++) {
      const ch = row[x], i = y * W + x;
      if (ch === '#') wall[i] = 1;
      else if (ch === '+') { box[i] = 1; boxesLeft++; }
    }
  }
  // 保证越界当墙（外圈本来就是墙）
  const fallT = new Int32Array(N).fill(BIG);
  const sd = state.suddenDeath;
  if (sd && Array.isArray(sd.next)) {
    for (const s of sd.next) {
      const i = s.y * W + s.x;
      if (s.in < fallT[i]) fallT[i] = Math.max(0, s.in);
    }
  }

  const alive = state.players.filter((p) => p.alive);
  const enemies = alive.filter((p) => p.id !== me.id);
  const playerAt = new Uint8Array(N);
  for (const p of alive) playerAt[p.y * W + p.x] = 1;
  const origBomb = new Uint8Array(N);
  for (const b of state.bombs) origBomb[b.y * W + b.x] = 1;

  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0];
  const OFF = [-W, W, -1, 1];
  const DIRN = ['up', 'down', 'left', 'right'];
  const DV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

  const baseBombs = state.bombs.map((b) => {
    let x = b.x, y = b.y;
    if (b.slide && DV[b.slide]) {
      const [dx, dy] = DV[b.slide];
      for (let k = 0; k < b.timer; k++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= HH) break;
        const ni = ny * W + nx;
        if (wall[ni] || box[ni] || origBomb[ni] || playerAt[ni]) break;
        x = nx; y = ny;
      }
    }
    return { x, y, timer: Math.max(1, b.timer), range: b.range, pierce: !!b.pierce };
  });
  const flames = state.flames || [];

  // ---------- 场景：连锁 + 致命表 ----------
  function build(bombs) {
    const n = bombs.length;
    const pos = new Map();
    bombs.forEach((b, i) => {
      const c = b.y * W + b.x;
      if (!pos.has(c)) pos.set(c, []);
      pos.get(c).push(i);
    });
    const expl = bombs.map((b) => b.timer);
    const flameOf = (i, boxPresent) => {
      const b = bombs[i];
      const c0 = b.y * W + b.x;
      const cells = [c0], hit = [], boxes = [];
      const same = pos.get(c0);
      if (same) for (const j of same) if (j !== i) hit.push(j);
      for (let d = 0; d < 4; d++) {
        for (let k = 1; k <= b.range; k++) {
          const x = b.x + DX[d] * k, y = b.y + DY[d] * k;
          if (x < 0 || y < 0 || x >= W || y >= HH) break;
          const c = y * W + x;
          if (wall[c]) break;
          cells.push(c);
          const pb = pos.get(c);
          if (pb) { for (const j of pb) if (j !== i) hit.push(j); break; }
          if (box[c] && boxPresent(c)) {
            boxes.push(c);
            if (!b.pierce) break;
          }
        }
      }
      return { cells, hit, boxes };
    };
    const hits = [];
    for (let i = 0; i < n; i++) hits.push(flameOf(i, () => true).hit);
    let changed = true, guard = 0;
    while (changed && guard++ < n + 2) {
      changed = false;
      for (let i = 0; i < n; i++)
        for (const j of hits[i])
          if (expl[i] < expl[j]) { expl[j] = expl[i]; changed = true; }
    }
    let maxEnd = 6;
    for (const f of flames) maxEnd = Math.max(maxEnd, f.timer + 1);
    for (const e of expl) maxEnd = Math.max(maxEnd, e + 5);
    const H = Math.min(34, maxEnd);
    const deadly = new Uint8Array(N * (H + 2));
    const mark = (c, a, b) => {
      if (a < 1) a = 1;
      if (b > H + 1) b = H + 1;
      for (let t = a; t <= b; t++) deadly[t * N + c] = 1;
    };
    for (const f of flames) mark(f.y * W + f.x, 1, f.timer);
    for (let c = 0; c < N; c++) if (fallT[c] <= H + 1) mark(c, fallT[c], H + 1);
    const blockUntil = new Int32Array(N);
    for (let i = 0; i < n; i++) {
      const c = bombs[i].y * W + bombs[i].x;
      if (expl[i] > blockUntil[c]) blockUntil[c] = expl[i];
    }
    const order = [...Array(n).keys()].sort((a, b) => expl[a] - expl[b]);
    const boxGone = new Map();
    for (const i of order) {
      const e = expl[i];
      const f = flameOf(i, (c) => !(boxGone.has(c) && boxGone.get(c) < e));
      for (const c of f.cells) mark(c, e, e + 4);
      for (const c of f.boxes) if (!boxGone.has(c)) boxGone.set(c, e);
    }
    return { deadly, blockUntil, boxGone, H, expl };
  }

  // ---------- 生存 BFS ----------
  function bfs(sc, start, t0, r0, mi) {
    const H = sc.H, dl = sc.deadly, bu = sc.blockUntil;
    let cur = new Int32Array(N).fill(BIG);
    cur[start] = r0;
    let list = [start];
    for (let t = t0; t < H; t++) {
      const t1 = t + 1, base = t1 * N;
      const nxt = new Int32Array(N).fill(BIG);
      const nl = [];
      for (const c of list) {
        const r = cur[c];
        if (!dl[base + c] && fallT[c] > t1) {
          if (nxt[c] === BIG) nl.push(c);
          if (r < nxt[c]) nxt[c] = r;
        }
        if (t1 >= r) {
          const rr = t1 + mi;
          for (let d = 0; d < 4; d++) {
            const m = c + OFF[d];
            if (m < 0 || m >= N) continue;
            if (wall[m] || box[m] || bu[m] >= t1 || fallT[m] <= t1 || dl[base + m]) continue;
            if (nxt[m] === BIG) nl.push(m);
            if (rr < nxt[m]) nxt[m] = rr;
          }
        }
      }
      if (!nl.length) return { ok: false, last: t, flex: 0 };
      cur = nxt;
      list = nl;
    }
    let good = 0;
    for (const c of list) if (fallT[c] > sc.H + 4) good++;
    return { ok: good > 0, last: sc.H + (good > 0 ? 1 : 0), flex: good };
  }

  const myC = me.y * W + me.x, cd = me.cooldown, mi = me.moveInterval;
  const FAIL = { ok: false, last: 0, flex: 0 };

  function evalAction(sc, a) {
    if (a === 'stay' || a === 'bomb') {
      if (sc.deadly[N + myC]) return FAIL;
      return bfs(sc, myC, 1, Math.max(cd + 1, 2), mi);
    }
    const d = DIRN.indexOf(a);
    const m = myC + OFF[d];
    if (sc.blockUntil[m] >= 1) return evalAction(sc, 'stay');
    if (sc.deadly[N + m]) return FAIL;
    return bfs(sc, m, 1, 1 + mi, mi);
  }

  // ---------- 场景构建 ----------
  const hyp = [];
  for (const e of enemies) {
    if (e.bombsPlaced < e.bombLimit && !origBomb[e.y * W + e.x]) {
      hyp.push({ x: e.x, y: e.y, timer: 24, range: e.range, pierce: !!e.pierce });
    }
  }
  const myBomb = { x: me.x, y: me.y, timer: 24, range: me.range, pierce: !!me.pierce };
  const canBomb = me.bombsPlaced < me.bombLimit;
  const validBomb = canBomb && !origBomb[myC];

  const sc0 = build(baseBombs);
  const sc1 = hyp.length ? build(baseBombs.concat(hyp)) : sc0;
  let scB0 = null, scB1 = null;
  if (validBomb) {
    scB0 = build(baseBombs.concat([myBomb]));
    scB1 = hyp.length ? build(baseBombs.concat(hyp, [myBomb])) : scB0;
  }

  // ---------- 动作评估 ----------
  const acts = ['stay'];
  if (cd === 0) {
    for (let d = 0; d < 4; d++) {
      const m = myC + OFF[d];
      if (!wall[m] && !box[m] && !origBomb[m] && fallT[m] > 1) acts.push(DIRN[d]);
    }
  }
  const res = {};
  let bestTier = 0;
  for (const a of acts) {
    const r0 = evalAction(sc0, a);
    const r1 = sc1 === sc0 ? r0 : evalAction(sc1, a);
    const tier = r1.ok ? 2 : r0.ok ? 1 : 0;
    const cell = a === 'stay' ? myC : myC + OFF[DIRN.indexOf(a)];
    res[a] = { r0, r1, tier, cell };
    if (tier > bestTier) bestTier = tier;
  }
  let rbTier = 0, rb0 = FAIL;
  if (validBomb) {
    rb0 = evalAction(scB0, 'bomb');
    const rb1 = scB1 === scB0 ? rb0 : evalAction(scB1, 'bomb');
    rbTier = rb1.ok ? 2 : rb0.ok ? 1 : 0;
  }

  // ---------- 辅助 ----------
  function boxesFrom(c) {
    const x0 = c % W, y0 = (c / W) | 0;
    let n = 0;
    for (let d = 0; d < 4; d++) {
      for (let k = 1; k <= me.range; k++) {
        const x = x0 + DX[d] * k, y = y0 + DY[d] * k;
        if (x < 0 || y < 0 || x >= W || y >= HH) break;
        const c2 = y * W + x;
        if (wall[c2]) break;
        if (sc0.blockUntil[c2] > 0) break;
        if (box[c2]) {
          if (!sc0.boxGone.has(c2)) n++;
          if (!me.pierce) break;
        }
      }
    }
    return n;
  }
  function hitsCell(c, target) {
    if (c === target) return true;
    const x0 = c % W, y0 = (c / W) | 0;
    for (let d = 0; d < 4; d++) {
      for (let k = 1; k <= me.range; k++) {
        const x = x0 + DX[d] * k, y = y0 + DY[d] * k;
        if (x < 0 || y < 0 || x >= W || y >= HH) break;
        const c2 = y * W + x;
        if (wall[c2]) break;
        if (c2 === target) return true;
        if (sc0.blockUntil[c2] > 0) break;
        if (box[c2] && !me.pierce) break;
      }
    }
    return false;
  }
  function freeN(e) {
    const c = e.y * W + e.x;
    let n = 0;
    for (let d = 0; d < 4; d++) {
      const m = c + OFF[d];
      if (!wall[m] && !box[m] && !origBomb[m]) n++;
    }
    return n;
  }
  function itemVal(t) {
    switch (t) {
      case 'speed': return me.speed < 2 ? 14 : 0;
      case 'bomb': return me.bombLimit < 8 ? (me.bombLimit < 3 ? 13 : 8) : 0;
      case 'fire': return me.range < 8 ? (me.range < 4 ? 11 : 6) : 0;
      case 'kick': return me.kick ? 0 : 8;
      case 'pierce': return me.pierce ? 0 : 7;
    }
    return 0;
  }

  // ---------- 进攻判断（在脚下放炸弹） ----------
  let kill = false, pressure = false, attackLine = false, minAfterFlex = BIG;
  if (validBomb && rb0.ok) {
    for (const e of enemies) {
      const ec = e.y * W + e.x;
      const md = Math.abs(e.x - me.x) + Math.abs(e.y - me.y);
      if (md > me.range + 6) continue;
      if (hitsCell(myC, ec)) attackLine = true;
      const before = bfs(sc0, ec, 0, e.cooldown + 1, e.moveInterval);
      const after = bfs(scB0, ec, 0, e.cooldown + 1, e.moveInterval);
      if (before.ok && !after.ok) kill = true;
      if (before.ok && after.flex <= 2) pressure = true;
      if (after.flex < minAfterFlex) minAfterFlex = after.flex;
    }
  }
  if (kill) return 'bomb';

  const bombTierOk = validBomb && rbTier >= Math.max(1, bestTier);
  const selfBoxes = validBomb ? boxesFrom(myC) : 0;
  const rawBombish = validBomb && (selfBoxes > 0 || attackLine);
  const desireHere = bombTierOk && (
    selfBoxes > 0 || pressure ||
    (attackLine && (me.bombsPlaced + 1 < me.bombLimit || minAfterFlex <= 6))
  );
  if (rawBombish && !desireHere) MEM.bad.set(myC, state.tick + 20);

  if (bestTier === 0) {
    // 没有确定安全的动作：选活得最久的
    let bestA = 'stay', bk = -1;
    for (const a of acts) {
      const r = res[a].r0;
      const k = r.last * 100 + r.flex;
      if (k > bk) { bk = k; bestA = a; }
    }
    if (validBomb && rb0.last * 100 + rb0.flex > bk && rawBombish) return 'bomb';
    return bestA;
  }

  // ---------- 目标选择 ----------
  const arrT = (k) => (k === 0 ? 0 : cd + 1 + (k - 1) * mi);
  const dist = new Int32Array(N).fill(-1);
  dist[myC] = 0;
  const q = [myC];
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi];
    const k = dist[c] + 1;
    const at = arrT(k);
    for (let d = 0; d < 4; d++) {
      const m = c + OFF[d];
      if (m < 0 || m >= N) continue;
      if (dist[m] >= 0 || wall[m] || box[m]) continue;
      if (sc0.blockUntil[m] >= at) continue;
      if (fallT[m] <= at + 12) continue;
      let bad = false;
      const tEnd = Math.min(at + mi, sc0.H + 1);
      for (let t = Math.max(1, at); t <= tEnd; t++) if (sc0.deadly[t * N + m]) { bad = true; break; }
      if (bad) continue;
      dist[m] = k;
      q.push(m);
    }
  }

  const itemAt = new Map();
  for (const it of state.items || []) itemAt.set(it.y * W + it.x, it.type);
  const ad = state.airdrop && state.airdrop.next;
  const adC = ad ? ad.y * W + ad.x : -1;
  const huntW = boxesLeft < 12 || state.tick > 250 ? 1 : 0.3;

  let best = -BIG, bestC = myC, bestBombish = false;
  for (const c of q) {
    const k = dist[c];
    const x = c % W, y = (c / W) | 0;
    let v = 0, bombish = false;
    const it = itemAt.get(c);
    if (it) v += itemVal(it);
    if (ad && c === adC) {
      const at = arrT(k);
      if (at <= ad.in + 3) v += itemVal(ad.type) * 1.2 + 2;
    }
    if (c === myC) {
      if (desireHere) {
        v += selfBoxes > 0 ? 3 + 2.5 * selfBoxes : 0;
        if (attackLine || pressure) v += 6;
        bombish = true;
      }
    } else if (canBomb && sc0.blockUntil[c] === 0 && !((MEM.bad.get(c) || 0) > state.tick)) {
      const nb = boxesFrom(c);
      if (nb > 0) { v += 3 + 2.5 * nb; bombish = true; }
      for (const e of enemies) {
        if (hitsCell(c, e.y * W + e.x)) {
          v += 4 + Math.max(0, 3 - freeN(e)) * 2;
          bombish = true;
        }
      }
    }
    if (enemies.length) {
      let md = 99;
      for (const e of enemies) md = Math.min(md, Math.abs(e.x - x) + Math.abs(e.y - y));
      v += huntW * Math.max(0, 12 - md) * 0.25;
    }
    if (state.tick > 380) {
      const cm = Math.abs(x - 7) + Math.abs(y - 6);
      v += Math.max(0, 8 - cm) * (state.tick > 450 ? 1.2 : 0.4);
    }
    const s = v - k * 1.0 + Math.random() * 0.05;
    if (s > best) { best = s; bestC = c; bestBombish = bombish; }
  }

  if (bestC === myC && bestBombish && desireHere) return 'bomb';

  // ---------- 朝目标走 ----------
  const tdist = new Int32Array(N).fill(999);
  tdist[bestC] = 0;
  const tq = [bestC];
  for (let qi = 0; qi < tq.length; qi++) {
    const c = tq[qi];
    for (let d = 0; d < 4; d++) {
      const m = c + OFF[d];
      if (m < 0 || m >= N) continue;
      if (tdist[m] !== 999 || wall[m] || box[m]) continue;
      if (origBomb[m] && m !== myC) continue;
      tdist[m] = tdist[c] + 1;
      tq.push(m);
    }
  }

  let bestA = 'stay', bs = -BIG;
  for (const a of acts) {
    const r = res[a];
    if (r.tier !== bestTier) continue;
    const flex = bestTier === 2 ? r.r1.flex : r.r0.flex;
    const s = -tdist[r.cell] * 10 + Math.min(flex, 12) * 0.3 + Math.random() * 0.01;
    if (s > bs) { bs = s; bestA = a; }
  }
  return bestA;
}
