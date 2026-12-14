// Fuse24 —— 炸弹人 bot（规则 v2）
// 策略概要：
// 1. 对现有炸弹做逐回合事件模拟（含连锁、滑动、箱子被炸后火焰穿过、缩圈落墙），
//    得到每格在未来 1..32 回合的「致命」位掩码和「被炸弹挡住」位掩码。
// 2. 在 (回合, 格子, 冷却) 的时间展开图上做反向 DP，算出每个状态最多能活到第几回合；
//    只选能活到视野末尾（32 回合）的动作。
// 3. 双层安全：除现有炸弹外，再假设附近敌人这回合就在脚下放炸弹（防连锁偷袭）；
//    两层都安全的动作优先。
// 4. 进攻：模拟我放炸弹 / 踢炸弹后敌人是否还有活路，能困死就立刻动手；能大幅压缩敌人活动范围也放。
// 5. 平时按价值/距离选目标：道具 > 空投 > 能炸到箱子的放弹点（预判能否逃生）> 后期追人 / 抢占中央。

const BOT = { name: 'Fuse24', author: 'Claude Opus 5.5' };

const DNAME = ['up', 'down', 'left', 'right'];
const HZ = 32;
let banned = {};
let lastTick = -1;

function decide(state) {
  try {
    const a = think(state);
    return typeof a === 'string' ? a : 'stay';
  } catch (e) {
    return 'stay';
  }
}

function rangeBits(a, b) {
  if (a < 1) a = 1;
  if (b > HZ) b = HZ;
  let m = 0;
  for (let k = a; k <= b; k++) m |= 1 << (k - 1);
  return m;
}

function think(state) {
  const T0 = Date.now();
  const late = () => Date.now() - T0 > 30;
  const W = state.width;
  const H = state.height;
  const N = W * H;
  const tick = state.tick;
  if (tick < lastTick) banned = {};
  lastTick = tick;

  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const STEP = [-W, W, -1, 1];

  // ---------- 静态地图 ----------
  const grid = new Uint8Array(N); // 0 空地, 1 墙, 2 箱子
  for (let y = 0; y < H; y++) {
    const row = state.grid[y];
    for (let x = 0; x < W; x++) {
      const ch = row[x];
      grid[y * W + x] = ch === '#' ? 1 : ch === '+' ? 2 : 0;
    }
  }
  for (let x = 0; x < W; x++) { grid[x] = 1; grid[(H - 1) * W + x] = 1; }
  for (let y = 0; y < H; y++) { grid[y * W] = 1; grid[y * W + W - 1] = 1; }

  const wallAt = new Int16Array(N).fill(999);
  const sd = state.suddenDeath;
  if (sd && Array.isArray(sd.next)) {
    for (const c of sd.next) {
      const i = c.y * W + c.x;
      const t = Math.max(1, c.in | 0);
      if (t < wallAt[i]) wallAt[i] = t;
    }
  }
  const flameT = new Int16Array(N);
  for (const f of state.flames || []) {
    const i = f.y * W + f.x;
    if (f.timer > flameT[i]) flameT[i] = f.timer;
  }
  const bombAt = new Int16Array(N).fill(-1);
  state.bombs.forEach((b, k) => { bombAt[b.y * W + b.x] = k; });
  const alive = state.players.filter((p) => p.alive);
  const enemies = alive.filter((p) => p.id !== me.id);
  const playerCells = alive.map((p) => p.y * W + p.x);
  const enemyCells = new Set(enemies.map((p) => p.y * W + p.x));
  const i0 = me.y * W + me.x;

  // ---------- 炸弹事件模拟 ----------
  function simulate(bombs) {
    const nb = bombs.length;
    const occ = new Uint8Array(N);
    for (const b of bombs) occ[b.y * W + b.x] |= 1;
    for (const c of playerCells) occ[c] |= 2;
    const paths = new Array(nb);
    for (let b = 0; b < nb; b++) {
      const B = bombs[b];
      const start = B.y * W + B.x;
      const arr = new Int16Array(HZ + 1).fill(start);
      const d = B.slide ? DNAME.indexOf(B.slide) : -1;
      if (d >= 0) {
        const st = STEP[d];
        let pos = start;
        let sliding = true;
        for (let k = 1; k <= HZ; k++) {
          if (sliding) {
            const nx = pos + st;
            if (grid[nx] !== 0 || occ[nx] !== 0) sliding = false;
            else {
              pos = nx;
              const nn = pos + st;
              if (grid[nn] !== 0 || occ[nn] !== 0) sliding = false;
            }
          }
          arr[k] = pos;
        }
      }
      paths[b] = arr;
    }
    const expl = new Int16Array(nb);
    const boxBreak = new Int16Array(N).fill(999);
    const dmask = new Int32Array(N);
    const bmask = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      if (flameT[i] > 0) dmask[i] |= rangeBits(1, flameT[i]);
      if (wallAt[i] <= HZ) {
        const wm = rangeBits(wallAt[i], HZ);
        dmask[i] |= wm;
        bmask[i] |= wm;
      }
    }
    for (let k = 1; k <= HZ; k++) {
      const queue = [];
      for (let b = 0; b < nb; b++) if (!expl[b] && bombs[b].timer <= k) { expl[b] = k; queue.push(b); }
      if (!queue.length) continue;
      const hit = [];
      while (queue.length) {
        const b = queue.pop();
        const B = bombs[b];
        const pos = paths[b][k];
        hit.push(pos);
        for (let o = 0; o < nb; o++) if (!expl[o] && paths[o][k] === pos) { expl[o] = k; queue.push(o); }
        for (let d = 0; d < 4; d++) {
          const st = STEP[d];
          let c = pos;
          for (let s = 1; s <= B.range; s++) {
            c += st;
            if (grid[c] === 1 || wallAt[c] <= k) break;
            hit.push(c);
            let stop = false;
            if (grid[c] === 2 && boxBreak[c] >= k) {
              boxBreak[c] = k;
              if (!B.pierce) stop = true;
            }
            for (let o = 0; o < nb; o++) {
              if ((expl[o] === 0 || expl[o] === k) && paths[o][k] === c) {
                stop = true;
                if (expl[o] === 0) { expl[o] = k; queue.push(o); }
              }
            }
            if (stop) break;
          }
        }
      }
      const bits = rangeBits(k, k + 4);
      for (const c of hit) dmask[c] |= bits;
    }
    for (let b = 0; b < nb; b++) {
      const lastK = expl[b] || HZ;
      const arr = paths[b];
      for (let k = 1; k <= lastK; k++) bmask[arr[k - 1]] |= 1 << (k - 1);
    }
    return { dmask, bmask, boxBreak };
  }

  // ---------- 时间展开 DP：best[k][cell][cd] = 最多活到第几回合 ----------
  function buildDP(sim, p) {
    const m = Math.max(1, p.moveInterval | 0);
    const C = Math.max(m, (p.cooldown | 0) + 1);
    const NC = N * C;
    const best = new Uint8Array((HZ + 1) * NC);
    best.fill(HZ, HZ * NC);
    const dm = sim.dmask, bm = sim.bmask, bb = sim.boxBreak;
    for (let k = HZ - 1; k >= 0; k--) {
      const t = k + 1;
      const bit = 1 << k;
      const base = k * NC, nbase = t * NC;
      for (let i = 0; i < N; i++) {
        if (grid[i] === 1) continue;
        const deadHere = (dm[i] & bit) !== 0;
        let mv = k;
        for (let d = 0; d < 4; d++) {
          const j = i + STEP[d];
          if (grid[j] === 1) continue;
          if (grid[j] === 2 && bb[j] >= t) continue;
          if ((bm[j] & bit) !== 0 || (dm[j] & bit) !== 0) continue;
          const v = best[nbase + j * C + m - 1];
          if (v > mv) mv = v;
        }
        for (let c = 0; c < C; c++) {
          let b = k;
          if (!deadHere) {
            const v = best[nbase + i * C + (c > 0 ? c - 1 : 0)];
            if (v > b) b = v;
          }
          if (c === 0 && mv > b) b = mv;
          best[base + i * C + c] = b;
        }
      }
    }
    return { best, C, m };
  }

  function firstOptions(dp, sim, p) {
    const { best, C, m } = dp;
    const NC = N * C;
    const ip = p.y * W + p.x;
    const c0 = Math.min(p.cooldown | 0, C - 1);
    const res = [];
    const cs = c0 > 0 ? c0 - 1 : 0;
    res.push({ act: 'stay', cell: ip, c: cs, val: (sim.dmask[ip] & 1) ? 0 : best[NC + ip * C + cs] });
    if (c0 === 0) {
      for (let d = 0; d < 4; d++) {
        const j = ip + STEP[d];
        if (grid[j] === 1 || (grid[j] === 2 && sim.boxBreak[j] >= 1) || (sim.bmask[j] & 1)) continue;
        res.push({ act: DNAME[d], cell: j, c: m - 1, val: (sim.dmask[j] & 1) ? 0 : best[NC + j * C + m - 1] });
      }
    }
    return res;
  }

  function forward(dp, sim, opts) {
    const { best, C, m } = dp;
    const NC = N * C;
    const arrive = new Int16Array(N).fill(-1);
    const first = new Array(N).fill(null);
    const seen = new Uint8Array((HZ + 1) * NC);
    const firstOf = new Int8Array((HZ + 1) * NC);
    const acts = [];
    let cur = [];
    for (const o of opts) {
      if (o.val < HZ) continue;
      const s = o.cell * C + o.c;
      if (seen[NC + s]) continue;
      seen[NC + s] = 1;
      acts.push(o.act);
      firstOf[NC + s] = acts.length - 1;
      cur.push(s);
      if (arrive[o.cell] < 0) { arrive[o.cell] = 1; first[o.cell] = o.act; }
    }
    const dm = sim.dmask, bm = sim.bmask, bb = sim.boxBreak;
    for (let k = 1; k < HZ && cur.length; k++) {
      const t = k + 1;
      const bit = 1 << k;
      const next = [];
      for (const s of cur) {
        const i = (s / C) | 0;
        const c = s - i * C;
        const fa = firstOf[k * NC + s];
        const cand = [];
        if (!(dm[i] & bit)) cand.push(i * C + (c > 0 ? c - 1 : 0));
        if (c === 0) {
          for (let d = 0; d < 4; d++) {
            const j = i + STEP[d];
            if (grid[j] === 1 || (grid[j] === 2 && bb[j] >= t) || (bm[j] & bit) || (dm[j] & bit)) continue;
            cand.push(j * C + m - 1);
          }
        }
        for (const ns of cand) {
          const idx = t * NC + ns;
          if (seen[idx] || best[idx] < HZ) continue;
          seen[idx] = 1;
          firstOf[idx] = fa;
          next.push(ns);
          const j = (ns / C) | 0;
          if (arrive[j] < 0) { arrive[j] = t; first[j] = acts[fa]; }
        }
      }
      cur = next;
    }
    return { arrive, first };
  }

  function enemyStatus(sim, e) {
    const dp = buildDP(sim, e);
    const opts = firstOptions(dp, sim, e);
    let mx = 0;
    for (const o of opts) if (o.val > mx) mx = o.val;
    if (mx < HZ) return { alive: false, free: 0 };
    const f = forward(dp, sim, opts);
    let cnt = 0;
    for (let i = 0; i < N; i++) if (f.arrive[i] >= 0) cnt++;
    return { alive: true, free: cnt };
  }

  function bfsFrom(src) {
    const dist = new Int16Array(N).fill(-1);
    dist[src] = 0;
    const q = [src];
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      for (let d = 0; d < 4; d++) {
        const j = i + STEP[d];
        if (dist[j] >= 0 || grid[j] !== 0 || bombAt[j] >= 0 || wallAt[j] <= 3) continue;
        dist[j] = dist[i] + 1;
        q.push(j);
      }
    }
    return dist;
  }

  function itemVal(type) {
    switch (type) {
      case 'speed': return me.speed < 2 ? 14 : 0.5;
      case 'bomb': return me.bombLimit < 8 ? (me.bombLimit < 3 ? 12 : 7) : 0.5;
      case 'fire': return me.range < 8 ? (me.range < 4 ? 10 : me.range < 6 ? 6 : 2) : 0.5;
      case 'kick': return me.kick ? 0.5 : 6;
      case 'pierce': return me.pierce ? 0.5 : 7;
      default: return 1;
    }
  }

  // ---------- 基础局面 ----------
  const baseBombs = state.bombs.map((b) => ({
    x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: !!b.pierce, slide: b.slide || null,
  }));
  const S0 = simulate(baseBombs);
  const DP0 = buildDP(S0, me);
  const opt0 = firstOptions(DP0, S0, me);

  // 假设附近敌人这回合就在脚下放炸弹
  const hypoMap = new Map();
  for (const e of enemies) {
    const ei = e.y * W + e.x;
    if (e.bombsPlaced >= e.bombLimit || bombAt[ei] >= 0) continue;
    if (Math.abs(e.x - me.x) + Math.abs(e.y - me.y) > e.range + 5) continue;
    const prev = hypoMap.get(ei);
    if (!prev || prev.range < e.range) {
      hypoMap.set(ei, { x: e.x, y: e.y, timer: 24, range: e.range, pierce: !!e.pierce, slide: null });
    }
  }
  const hypo = [...hypoMap.values()];
  let SH = S0, DPH = DP0, optH = opt0;
  if (hypo.length) {
    SH = simulate(baseBombs.concat(hypo));
    DPH = buildDP(SH, me);
    optH = firstOptions(DPH, SH, me);
  }
  const valOf = (opts, act) => { for (const o of opts) if (o.act === act) return o.val; return 0; };
  const tierOf = (act) => {
    if (valOf(opt0, act) !== HZ) return 0;
    return valOf(optH, act) === HZ ? 2 : 1;
  };
  let maxTier = 0;
  for (const o of opt0) maxTier = Math.max(maxTier, tierOf(o.act));

  // ---------- 放炸弹的安全性 ----------
  const canBomb = me.bombsPlaced < me.bombLimit && bombAt[i0] < 0;
  let SB = null, bomb0 = 0, bombH = 0;
  if (canBomb) {
    const myB = { x: me.x, y: me.y, timer: 24, range: me.range, pierce: !!me.pierce, slide: null };
    SB = simulate(baseBombs.concat([myB]));
    const DPB = buildDP(SB, me);
    bomb0 = firstOptions(DPB, SB, me)[0].val;
    const hy = hypo.filter((h) => h.y * W + h.x !== i0);
    if (hy.length && bomb0 === HZ) {
      const SBH = simulate(baseBombs.concat([myB], hy));
      const DPBH = buildDP(SBH, me);
      bombH = firstOptions(DPBH, SBH, me)[0].val;
    } else bombH = bomb0;
  }
  const bombTier = !canBomb ? -1 : bomb0 < HZ ? 0 : bombH < HZ ? 1 : 2;
  const bombOK = bombTier >= 1 && bombTier >= Math.min(2, maxTier);

  // ---------- 进攻评估 ----------
  const st0Cache = new Map();
  const statusBase = (e) => {
    if (!st0Cache.has(e.id)) st0Cache.set(e.id, enemyStatus(S0, e));
    return st0Cache.get(e.id);
  };
  let attackScore = 0;
  if (canBomb && bombTier >= 1) {
    for (const e of enemies) {
      if (late()) break;
      if (Math.abs(e.x - me.x) + Math.abs(e.y - me.y) > me.range + 6) continue;
      const a = statusBase(e);
      if (!a.alive) continue;
      const b = enemyStatus(SB, e);
      if (!b.alive) attackScore += e.kick ? 60 : 100;
      else if (b.free <= 3) attackScore += 25;
      else if (b.free <= 6 && b.free < a.free) attackScore += 12;
      else if (b.free * 2 < a.free) attackScore += 6;
    }
  }

  // 踢炸弹
  const kickOpts = [];
  if (me.kick && (me.cooldown | 0) === 0) {
    for (let d = 0; d < 4; d++) {
      if (late()) break;
      const j = i0 + STEP[d];
      const k = bombAt[j];
      if (k < 0 || state.bombs[k].slide) continue;
      const f = j + STEP[d];
      if (grid[f] !== 0 || bombAt[f] >= 0 || playerCells.includes(f)) continue;
      const bombs2 = baseBombs.map((b, ix) => (ix === k ? Object.assign({}, b, { slide: DNAME[d] }) : b));
      const SK = simulate(bombs2);
      const DPK = buildDP(SK, me);
      const mi = Math.max(1, me.moveInterval | 0);
      const val = (SK.dmask[i0] & 1) ? 0 : DPK.best[N * DPK.C + i0 * DPK.C + (mi - 1)];
      let kill = false;
      if (val === HZ) {
        for (const e of enemies) {
          if (Math.abs(e.x - me.x) + Math.abs(e.y - me.y) > 10) continue;
          if (statusBase(e).alive && !enemyStatus(SK, e).alive) { kill = true; break; }
        }
      }
      kickOpts.push({ act: DNAME[d], val, kill });
    }
  }

  // ---------- 必杀 ----------
  if (canBomb && bombTier >= 1 && attackScore >= 60) return 'bomb';
  for (const k of kickOpts) if (k.kill && k.val === HZ) return k.act;

  // ---------- 紧急：没有完全安全的动作，选活得最久的 ----------
  if (maxTier === 0) {
    let bestA = 'stay', bv = -1;
    for (const o of opt0) if (o.val > bv) { bv = o.val; bestA = o.act; }
    for (const k of kickOpts) if (k.val > bv) { bv = k.val; bestA = k.act; }
    if (canBomb && bomb0 > bv) { bv = bomb0; bestA = 'bomb'; }
    return bestA;
  }

  // ---------- 放弹点评估 ----------
  function crossInfo(i) {
    let boxes = 0, ens = 0;
    if (enemyCells.has(i)) ens++;
    for (let d = 0; d < 4; d++) {
      let c = i;
      for (let s = 1; s <= me.range; s++) {
        c += STEP[d];
        if (grid[c] === 1) break;
        if (grid[c] === 2) {
          if (S0.boxBreak[c] >= 999) boxes++;
          if (!me.pierce) break;
          continue;
        }
        if (bombAt[c] >= 0) break;
        if (enemyCells.has(c)) ens++;
      }
    }
    return { boxes, ens };
  }
  const escLimit = Math.max(2, Math.floor(20 / Math.max(1, me.moveInterval)));
  function hasEscape(i) {
    const cross = new Uint8Array(N);
    cross[i] = 1;
    for (let d = 0; d < 4; d++) {
      let c = i;
      for (let s = 1; s <= me.range; s++) {
        c += STEP[d];
        if (grid[c] === 1) break;
        cross[c] = 1;
        if ((grid[c] === 2 && !me.pierce) || bombAt[c] >= 0) break;
      }
    }
    const dist = new Int16Array(N).fill(-1);
    dist[i] = 0;
    const q = [i];
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      if (!cross[a] && flameT[a] === 0) return true;
      if (dist[a] >= escLimit) continue;
      for (let d = 0; d < 4; d++) {
        const j = a + STEP[d];
        if (dist[j] >= 0 || grid[j] !== 0 || bombAt[j] >= 0) continue;
        dist[j] = dist[a] + 1;
        q.push(j);
      }
    }
    return false;
  }

  let bv0 = 0;
  if (canBomb) {
    const c = crossInfo(i0);
    bv0 = c.boxes * 3 + c.ens * 4;
  }
  if (canBomb && bv0 > 0 && bombTier === 0) banned[i0] = tick + 20;

  // 有富余炸弹时顺手炸；能压缩敌人活动范围时也炸
  if (bombOK && bv0 >= 3 && me.bombLimit - me.bombsPlaced >= 2) return 'bomb';
  if (bombOK && attackScore >= 10) return 'bomb';

  // ---------- 选目标 ----------
  const allowed = opt0.filter((o) => tierOf(o.act) === maxTier);
  const fw = forward(DP0, S0, allowed);

  const distMe = bfsFrom(i0);
  const enemyDist = enemies.map((e) => bfsFrom(e.y * W + e.x));
  const itemsAt = new Map();
  for (const it of state.items || []) itemsAt.set(it.y * W + it.x, it.type);
  let boxesLeft = 0;
  for (let i = 0; i < N; i++) if (grid[i] === 2) boxesLeft++;
  const huntOn = boxesLeft < 12 || tick > 260;
  const bombsAvail = me.bombsPlaced < me.bombLimit;
  const ad = state.airdrop && state.airdrop.next ? state.airdrop.next : null;
  const adCell = ad ? ad.y * W + ad.x : -1;
  const mI = Math.max(1, me.moveInterval);

  let T = -1, bestScore = 0;
  for (let i = 0; i < N; i++) {
    if (grid[i] !== 0) continue;
    const reached = fw.arrive[i] >= 0;
    if (!reached && distMe[i] < 0) continue;
    if (wallAt[i] < 40) continue;
    const x = i % W, y = (i / W) | 0;
    const risky = S0.dmask[i] !== 0;
    let v = 0;
    let de = reached ? fw.arrive[i] / mI : distMe[i] + 3;
    const it = itemsAt.get(i);
    if (it) v += itemVal(it);
    if (i === adCell) {
      const myEta = reached ? fw.arrive[i] : distMe[i] * mI + (me.cooldown | 0) + 2;
      let enEta = 9999;
      enemies.forEach((e, k) => {
        const d = enemyDist[k][i];
        if (d >= 0) enEta = Math.min(enEta, d * e.moveInterval + (e.cooldown | 0));
      });
      if (myEta <= Math.max(ad.in, enEta) + 2) {
        v += itemVal(ad.type) * 1.4 + 3;
        de = Math.max(de, (ad.in - 10) / mI);
      }
    }
    let extra = 0;
    if (bombAt[i] < 0 && !(banned[i] > tick)) {
      const ci = crossInfo(i);
      let bv = ci.boxes * 3 + ci.ens * 4;
      if (bv > 0) {
        if (i === i0) { if (!bombOK) bv = 0; }
        else if (!hasEscape(i)) bv = 0;
        if (!bombsAvail) bv *= 0.35;
        extra += bv;
      }
    }
    if (huntOn) {
      let dE = 999;
      for (const dist of enemyDist) if (dist[i] >= 0 && dist[i] < dE) dE = dist[i];
      if (dE <= 4) extra += 2.5 - dE * 0.4;
    }
    if (tick >= 400 && Math.abs(x - 7) <= 2 && Math.abs(y - 6) <= 1) extra += 5;
    if (risky) extra *= 0.3;
    v += extra;
    if (v <= 0) continue;
    const sc = v / (de + 2);
    if (sc > bestScore) { bestScore = sc; T = i; }
  }

  if (T < 0 && huntOn) {
    let bd = 1e9;
    for (const e of enemies) {
      const c = e.y * W + e.x;
      const d = distMe[c];
      if (d >= 0 && d < bd) { bd = d; T = c; }
    }
  }
  if (T < 0) {
    // 没事做：待在（或走到）最近的安全格
    let bk = 1e9;
    for (let i = 0; i < N; i++) {
      if (fw.arrive[i] < 0) continue;
      const key = (S0.dmask[i] !== 0 ? 1000 : 0) + fw.arrive[i];
      if (key < bk) { bk = key; T = i; }
    }
  }

  if (T === i0 && bombOK && bv0 > 0) return 'bomb';

  let action = 'stay';
  if (T >= 0 && fw.arrive[T] >= 0) {
    action = fw.first[T];
  } else if (T >= 0) {
    const dT = bfsFrom(T);
    let bc = -1, bk = 1e9;
    for (let i = 0; i < N; i++) {
      if (fw.arrive[i] < 0 || dT[i] < 0) continue;
      const key = dT[i] * 100 + fw.arrive[i] + (S0.dmask[i] !== 0 ? 50 : 0);
      if (key < bk) { bk = key; bc = i; }
    }
    if (bc >= 0) action = fw.first[bc];
    else action = allowed.find((o) => o.act === 'stay') ? 'stay' : (allowed.length ? allowed[0].act : 'stay');
  } else {
    action = allowed.find((o) => o.act === 'stay') ? 'stay' : (allowed.length ? allowed[0].act : 'stay');
  }
  return action || 'stay';
}
