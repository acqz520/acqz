// 炸弹擂台 bot：ChainHunter v2
// 策略：
// 1. 危险图：按连锁规则算每颗炸弹的实际爆炸回合（含滑动炸弹终点、先炸掉的箱子让后爆的火焰走更远），
//    得到「格子 x 回合」的致命表，缩圈落墙也算进去。滑动炸弹会被活人挡停，按我这一步之后站的位置分别模拟。
// 2. 每个候选动作（停、四向走、踢炸弹、放炸弹）都在 (格子, 回合, 下次可走回合) 上跑 BFS，看能不能活到已知危险全部结束。
//    分两档：只看现有炸弹必须能活（tier1）；再加上「每个对手此刻在脚下放一颗」也能活（tier2）。
// 3. 进攻：对附近对手跑同样的生存 BFS，放炸弹或踢炸弹后对手无路可逃就立刻做（必杀）；逃生空间很小也放（压迫）。
// 4. 目标：按 价值 - 距离 选格子：道具、空投、炸箱位置、能炸到对手的位置，后期往中央靠，平时向对手靠近。
// 5. 炸弹雨阶段放炸弹更保守；没有安全动作时选活得最久的。设有时间预算，接近超时就跳过可选计算。
const BOT = { name: 'ChainHunter', author: 'Claude Opus 5.5' };

let MEM = { lastTick: -1, bad: new Map() };
let BUF_A = null, BUF_B = null;
const BIG = 1000000000;

function decide(state) {
  try {
    return think(state);
  } catch (e) {
    return 'stay';
  }
}

function think(state) {
  const T0 = Date.now();
  const late = (ms) => Date.now() - T0 > ms;
  if (state.tick < MEM.lastTick) MEM = { lastTick: -1, bad: new Map() };
  MEM.lastTick = state.tick;

  const W = state.width, HH = state.height, N = W * HH;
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
  const fallT = new Int32Array(N).fill(BIG);
  const sd = state.suddenDeath;
  if (sd && Array.isArray(sd.next)) {
    for (const s of sd.next) {
      const i = s.y * W + s.x;
      const v = Math.max(0, s.in);
      if (v < fallT[i]) fallT[i] = v;
    }
  }
  const rainPhase = !!(sd && sd.rainStartTick && state.tick >= sd.rainStartTick - 10);

  const alive = state.players.filter((p) => p.alive);
  const enemies = alive.filter((p) => p.id !== me.id);
  const enemyCells = enemies.map((e) => e.y * W + e.x);
  const playerAt = new Uint8Array(N);
  for (const p of alive) playerAt[p.y * W + p.x] = 1;
  const origBomb = new Uint8Array(N);
  const bombIdxAt = new Map();
  state.bombs.forEach((b, i) => {
    const c = b.y * W + b.x;
    origBomb[c] = 1;
    bombIdxAt.set(c, i);
  });
  const hasSlide = state.bombs.some((b) => b.slide);

  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0];
  const OFF = [-W, W, -1, 1];
  const DIRN = ['up', 'down', 'left', 'right'];
  const DV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const flames = state.flames || [];
  const myC = me.y * W + me.x, cd = me.cooldown, mi = me.moveInterval;

  // ---------- 炸弹列表（含滑动/踢出模拟） ----------
  function makeBombs(myCell, kickIdx, kickDir) {
    const pl = new Uint8Array(N);
    for (const c of enemyCells) pl[c] = 1;
    pl[myCell] = 1;
    return state.bombs.map((b, i) => {
      let x = b.x, y = b.y;
      const dir = i === kickIdx ? kickDir : b.slide;
      if (dir && DV[dir]) {
        const [dx, dy] = DV[dir];
        for (let k = 0; k < b.timer; k++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= HH) break;
          const ni = ny * W + nx;
          if (wall[ni] || box[ni] || origBomb[ni] || pl[ni]) break;
          x = nx; y = ny;
        }
      }
      return { x, y, timer: Math.max(1, b.timer), range: b.range, pierce: !!b.pierce };
    });
  }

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

  // ---------- 生存 BFS（复用缓冲区） ----------
  function bfs(sc, start, t0, r0, mv) {
    const H = sc.H, dl = sc.deadly, bu = sc.blockUntil;
    if (!BUF_A || BUF_A.length !== N) {
      BUF_A = new Int32Array(N).fill(BIG);
      BUF_B = new Int32Array(N).fill(BIG);
    }
    let cur = BUF_A, nxt = BUF_B;
    cur[start] = r0;
    let list = [start];
    for (let t = t0; t < H; t++) {
      const t1 = t + 1, base = t1 * N;
      const nl = [];
      for (const c of list) {
        const r = cur[c];
        if (!dl[base + c] && fallT[c] > t1) {
          if (nxt[c] === BIG) nl.push(c);
          if (r < nxt[c]) nxt[c] = r;
        }
        if (t1 >= r) {
          const rr = t1 + mv;
          for (let d = 0; d < 4; d++) {
            const m = c + OFF[d];
            if (m < 0 || m >= N) continue;
            if (wall[m] || box[m] || bu[m] >= t1 || fallT[m] <= t1 || dl[base + m]) continue;
            if (nxt[m] === BIG) nl.push(m);
            if (rr < nxt[m]) nxt[m] = rr;
          }
        }
      }
      for (const c of list) cur[c] = BIG;
      const tmp = cur; cur = nxt; nxt = tmp;
      list = nl;
      if (!list.length) return { ok: false, last: t, flex: 0 };
    }
    let good = 0;
    for (const c of list) {
      if (fallT[c] > H + 4) good++;
      cur[c] = BIG;
    }
    return { ok: good > 0, last: H + (good > 0 ? 1 : 0), flex: good };
  }

  // ---------- 场景缓存 ----------
  const hyp = [];
  const hypAt = new Uint8Array(N);
  for (const e of enemies) {
    const c = e.y * W + e.x;
    if (e.bombsPlaced < e.bombLimit && !origBomb[c]) {
      hyp.push({ x: e.x, y: e.y, timer: 24, range: e.range, pierce: !!e.pierce });
      hypAt[c] = 1;
    }
  }
  const myBomb = { x: me.x, y: me.y, timer: 24, range: me.range, pierce: !!me.pierce };
  const canBomb = me.bombsPlaced < me.bombLimit;
  const validBomb = canBomb && !origBomb[myC];

  const cache = new Map();
  function scen(myCell, kickIdx, kickDir, withHyp, withMine) {
    withHyp = withHyp && hyp.length > 0;
    const mc = hasSlide || kickIdx >= 0 ? myCell : myC;
    const key = mc + '|' + kickIdx + '|' + kickDir + '|' + (withHyp ? 1 : 0) + (withMine ? 1 : 0);
    let s = cache.get(key);
    if (s) return s;
    let bombs = makeBombs(mc, kickIdx, kickDir);
    if (withHyp) bombs = bombs.concat(hyp);
    if (withMine) bombs = bombs.concat([myBomb]);
    s = build(bombs);
    cache.set(key, s);
    return s;
  }
  const sc0 = scen(myC, -1, null, false, false);
  const FAIL = { ok: false, last: 0, flex: 0 };

  // ---------- 候选动作 ----------
  const STAY = { name: 'stay', kind: 'stay', cell: myC };
  const acts = [STAY];
  if (cd === 0) {
    for (let d = 0; d < 4; d++) {
      const m = myC + OFF[d];
      if (wall[m] || box[m] || fallT[m] <= 1) continue;
      if (origBomb[m]) {
        const bi = bombIdxAt.get(m);
        const b = state.bombs[bi];
        if (me.kick && b && !b.slide) {
          const b2 = m + OFF[d];
          if (b2 >= 0 && b2 < N && !wall[b2] && !box[b2] && !origBomb[b2] && !playerAt[b2]) {
            acts.push({ name: DIRN[d], kind: 'kick', cell: myC, kickIdx: bi, kickDir: DIRN[d] });
          }
        }
        continue;
      }
      acts.push({ name: DIRN[d], kind: 'move', cell: m });
    }
  }
  const BOMB = { name: 'bomb', kind: 'bomb', cell: myC };

  function evalA(act, withHyp) {
    if (act.kind === 'stay' || act.kind === 'bomb') {
      const sc = scen(myC, -1, null, withHyp, act.kind === 'bomb');
      if (sc.deadly[N + myC]) return FAIL;
      return bfs(sc, myC, 1, Math.max(cd + 1, 2), mi);
    }
    if (act.kind === 'kick') {
      const sc = scen(myC, act.kickIdx, act.kickDir, withHyp, false);
      if (sc.deadly[N + myC]) return FAIL;
      return bfs(sc, myC, 1, 1 + mi, mi);
    }
    const m = act.cell;
    if (withHyp && hyp.length && hypAt[m]) return evalA(STAY, withHyp);
    const sc = scen(m, -1, null, withHyp, false);
    if (sc.deadly[N + m]) return FAIL;
    return bfs(sc, m, 1, 1 + mi, mi);
  }

  let bestTier = 0;
  for (const a of acts) {
    a.r0 = evalA(a, false);
    a.r1 = a.r0.ok ? (hyp.length ? evalA(a, true) : a.r0) : FAIL;
    a.tier = a.r0.ok ? (a.r1.ok ? 2 : 1) : 0;
    a.flex = a.tier === 2 ? a.r1.flex : a.r0.flex;
    if (a.tier > bestTier) bestTier = a.tier;
  }
  if (validBomb) {
    BOMB.r0 = evalA(BOMB, false);
    BOMB.r1 = BOMB.r0.ok ? (hyp.length ? evalA(BOMB, true) : BOMB.r0) : FAIL;
    BOMB.tier = BOMB.r0.ok ? (BOMB.r1.ok ? 2 : 1) : 0;
    BOMB.flex = BOMB.tier === 2 ? BOMB.r1.flex : BOMB.r0.flex;
  } else {
    BOMB.r0 = FAIL; BOMB.r1 = FAIL; BOMB.tier = 0; BOMB.flex = 0;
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

  // ---------- 必杀 / 压迫判断 ----------
  const nearEnemies = enemies.filter(
    (e) => Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= Math.max(me.range, 6) + 6
  );
  const beforeOk = new Map();
  const enemyBefore = (e) => {
    if (!beforeOk.has(e.id)) beforeOk.set(e.id, bfs(sc0, e.y * W + e.x, 0, e.cooldown + 1, e.moveInterval).ok);
    return beforeOk.get(e.id);
  };

  let pressure = false, attackLine = false, minAfterFlex = BIG;
  if (!late(28)) {
    // 踢炸弹必杀
    let killKick = null;
    for (const a of acts) {
      if (a.kind !== 'kick' || !a.r0.ok) continue;
      const sc = scen(myC, a.kickIdx, a.kickDir, false, false);
      for (const e of nearEnemies) {
        if (!enemyBefore(e)) continue;
        if (!bfs(sc, e.y * W + e.x, 0, e.cooldown + 1, e.moveInterval).ok) {
          if (!killKick || a.tier > killKick.tier) killKick = a;
        }
      }
    }
    // 放炸弹必杀
    let killBomb = false;
    if (validBomb && BOMB.r0.ok) {
      const scB = scen(myC, -1, null, false, true);
      for (const e of nearEnemies) {
        const ec = e.y * W + e.x;
        if (hitsCell(myC, ec)) attackLine = true;
        const before = enemyBefore(e);
        const after = bfs(scB, ec, 0, e.cooldown + 1, e.moveInterval);
        if (before && !after.ok) killBomb = true;
        if (before && after.flex <= 2) pressure = true;
        if (after.flex < minAfterFlex) minAfterFlex = after.flex;
      }
    }
    if (killBomb && killKick) return BOMB.tier >= killKick.tier ? 'bomb' : killKick.name;
    if (killBomb) return 'bomb';
    if (killKick) return killKick.name;
  }

  const needFlex = rainPhase ? 4 : 2;
  const bombTierOk = validBomb && BOMB.tier >= Math.max(1, bestTier) && BOMB.flex >= needFlex;
  const selfBoxes = validBomb ? boxesFrom(myC) : 0;
  const rawBombish = validBomb && (selfBoxes > 0 || attackLine);
  const desireHere = bombTierOk && (
    (selfBoxes > 0 && !rainPhase) || pressure ||
    (attackLine && !rainPhase && (me.bombsPlaced + 1 < me.bombLimit || minAfterFlex <= 6))
  );
  if (rawBombish && !desireHere) MEM.bad.set(myC, state.tick + 20);

  if (bestTier === 0) {
    // 没有确定安全的动作：选活得最久的
    let best = STAY, bk = -1;
    for (const a of acts) {
      const k = a.r0.last * 100 + a.r0.flex;
      if (k > bk) { bk = k; best = a; }
    }
    return best.name;
  }

  if (late(38)) {
    let best = STAY, bs = -BIG;
    for (const a of acts) {
      if (a.tier !== bestTier) continue;
      const s = a.flex - (a.kind === 'kick' ? 5 : 0);
      if (s > bs) { bs = s; best = a; }
    }
    return best.name;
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
    } else if (canBomb && !rainPhase && sc0.blockUntil[c] === 0 && !((MEM.bad.get(c) || 0) > state.tick)) {
      const nb = boxesFrom(c);
      if (nb > 0) { v += 3 + 2.5 * nb; bombish = true; }
      for (const e of enemies) {
        if (hitsCell(c, e.y * W + e.x)) {
          v += 4 + Math.max(0, 3 - freeN(e)) * 2;
          bombish = true;
        }
      }
    }
    if (enemies.length && !rainPhase) {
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

  let bestA = STAY, bs = -BIG;
  for (const a of acts) {
    if (a.tier !== bestTier) continue;
    const s = -tdist[a.cell] * 10 + Math.min(a.flex, 12) * 0.3
      - (a.kind === 'kick' ? 5 : 0) + Math.random() * 0.01;
    if (s > bs) { bs = s; bestA = a; }
  }
  return bestA.name;
}
