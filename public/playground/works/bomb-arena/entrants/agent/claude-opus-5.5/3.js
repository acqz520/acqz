// 策略概要：
// 1. 危险图：按时间模拟所有炸弹（含连锁、滑动、箱子被炸后火焰继续延伸、缩圈落墙），
//    得到每格在未来第 t 回合是否致命、是否被炸弹挡住。
// 2. 生存规划：在 (格子, 冷却, 时间) 空间里做前向可达 + 反向“能活到视野末尾”的标记，
//    只走能保证活下来的路线。
// 3. 价值场：道具、炸箱子的位置、能炸到对手的位置、空投、缩圈后中央决战区，
//    用折扣传播成价值场，按真实到达时间挑第一步。
// 4. 放炸弹：只在放完仍有生路时放；如果能把对手逼到无路可逃，优先放。
// 5. 稳健性：假设附近对手这回合在脚下放炸弹，仍能活的动作优先。

const BOT = { name: 'OpusBlast', author: 'Claude Opus 5.5' };

const H = 30;
const T1 = H + 1;
const GAMMA = 0.97;
const BOXV = 3;
const POWG = [];
for (let i = 0; i <= 64; i++) POWG.push(Math.pow(GAMMA, i));

let W = 0, HH = 0, N = 0, DOFF = null, CT = null, PLAYERCELLS = null;
let REACH = null, GOOD = null, GEN = 0, WORK = 0, T0 = 0;
// 时间预算：同时看真实时间和工作量（防止计时不可用或机器很慢）
function busy(ms) { return WORK > ms * 12000 || Date.now() - T0 > ms; }
const DNAME = ['up', 'down', 'left', 'right'];
const DIRIDX = { up: 0, down: 1, left: 2, right: 3 };

function init(st) {
  W = st.width; HH = st.height; N = W * HH;
  DOFF = [-W, W, -1, 1];
}

function buildDanger(st, extra, ignoreExisting, slideOv) {
  const deadly = new Uint8Array(N * T1);
  const bombAt = new Uint8Array(N * T1);
  const boxDest = new Int16Array(N).fill(9999);
  const bs = [];
  if (!ignoreExisting) {
    for (const b of st.bombs) {
      const c = b.y * W + b.x;
      bs.push({ c, timer: b.timer, range: b.range, pierce: b.pierce, slide: slideOv && slideOv.c === c ? slideOv.d : b.slide, t0: 1 });
    }
  }
  for (const b of extra) bs.push(b);
  const nb = bs.length;
  const startOcc = new Uint8Array(N);
  for (const b of bs) startOcc[b.c] = 1;
  if (PLAYERCELLS) for (const c of PLAYERCELLS) startOcc[c] = 1;
  const pos = new Array(nb);
  for (let i = 0; i < nb; i++) {
    const b = bs[i];
    const p = new Int16Array(T1);
    let cur = b.c;
    p[0] = cur;
    let d = b.slide && DIRIDX[b.slide] !== undefined ? DIRIDX[b.slide] : -1;
    for (let t = 1; t <= H; t++) {
      if (d >= 0) {
        const nx = cur + DOFF[d];
        if (CT[nx] === 0 && !startOcc[nx]) cur = nx; else d = -1;
      }
      p[t] = cur;
    }
    pos[i] = p;
  }
  const fire = (q, t) => {
    if (t > H) return;
    const lim = Math.min(t + 4, H);
    const base = q * T1;
    for (let x = t; x <= lim; x++) deadly[base + x] = 1;
  };
  const e = new Int16Array(nb);
  for (let i = 0; i < nb; i++) e[i] = Math.max(1, bs[i].timer);
  const done = new Uint8Array(nb);
  for (let k = 0; k < nb; k++) {
    let bi = -1, bt = 1e9;
    for (let i = 0; i < nb; i++) if (!done[i] && e[i] < bt) { bt = e[i]; bi = i; }
    if (bi < 0) break;
    done[bi] = 1;
    const t = bt;
    const tt = Math.min(t, H);
    const b = bs[bi];
    const p = pos[bi][tt];
    fire(p, t);
    for (let d = 0; d < 4; d++) {
      let q = p;
      for (let r = 1; r <= b.range; r++) {
        q += DOFF[d];
        if (CT[q] === 1) break;
        let hit = -1;
        for (let j = 0; j < nb; j++) if (!done[j] && pos[j][tt] === q && (bs[j].t0 || 1) <= t) { hit = j; break; }
        if (hit >= 0) { fire(q, t); if (e[hit] > t) e[hit] = t; break; }
        if (CT[q] === 2 && boxDest[q] >= t) {
          fire(q, t);
          if (boxDest[q] > t) boxDest[q] = t;
          if (!b.pierce) break;
          continue;
        }
        fire(q, t);
      }
    }
  }
  for (let i = 0; i < nb; i++) {
    const lim = Math.min(e[i], H);
    for (let t = bs[i].t0 || 1; t <= lim; t++) bombAt[pos[i][t - 1] * T1 + t] = 1;
  }
  if (!ignoreExisting) {
    for (const f of st.flames) {
      const c = f.y * W + f.x;
      const lim = Math.min(f.timer, H);
      for (let t = 1; t <= lim; t++) deadly[c * T1 + t] = 1;
    }
  }
  const sd = st.suddenDeath;
  if (sd && sd.next) {
    for (const s of sd.next) {
      if (s.in >= 1 && s.in <= H) {
        const c = s.y * W + s.x;
        for (let t = s.in; t <= H; t++) deadly[c * T1 + t] = 1;
      }
    }
  }
  const passFrom = new Int16Array(N);
  for (let c = 0; c < N; c++) {
    passFrom[c] = CT[c] === 0 ? 0 : CT[c] === 1 ? 32000 : boxDest[c] + 1;
  }
  return { deadly, bombAt, passFrom, boxDest };
}

const SUCC = new Int32Array(5);
function succs(D, s, t, first, mi) {
  const dead = D.deadly, bA = D.bombAt, pf = D.passFrom;
  const c = (s / 5) | 0, cd = s - c * 5;
  const t1 = t + 1;
  let n = 0;
  if (t > 0 || first < 0 || first === 0) {
    if (!dead[c * T1 + t1]) SUCC[n++] = c * 5 + (cd > 0 ? cd - 1 : 0);
  }
  if (cd === 0) {
    for (let d = 0; d < 4; d++) {
      if (t > 0 || first < 0 || first === d + 1) {
        const q = c + DOFF[d];
        if (pf[q] <= t1 && !bA[q * T1 + t1] && !dead[q * T1 + t1]) SUCC[n++] = q * 5 + (mi - 1);
      }
    }
  }
  return n;
}

// 生存规划。okOnly 时只做前向可达（能活到第 H 回合即为 ok）。
function plan(D, sx, sy, cd0, mi, first, okOnly) {
  const S = N * 5;
  if (!REACH) { REACH = new Int32Array(T1 * S); GOOD = new Int32Array(T1 * S); }
  const g = ++GEN;
  const reach = REACH, good = GOOD;
  const layers = new Array(T1);
  const start = (sy * W + sx) * 5 + Math.min(Math.max(cd0 | 0, 0), 4);
  reach[start] = g;
  layers[0] = [start];
  let lastT = 0;
  for (let t = 0; t < H; t++) {
    const L = layers[t];
    const nx = [];
    const base = (t + 1) * S;
    for (let i = 0; i < L.length; i++) {
      const n = succs(D, L[i], t, first, mi);
      for (let k = 0; k < n; k++) {
        const ns = SUCC[k];
        if (reach[base + ns] !== g) { reach[base + ns] = g; nx.push(ns); }
      }
    }
    layers[t + 1] = nx;
    WORK += nx.length;
    if (!nx.length) break;
    lastT = t + 1;
  }
  if (okOnly) return { ok: lastT === H, lastT, g, start };
  if (lastT === H) for (const s of layers[H]) good[H * S + s] = g;
  for (let t = Math.min(lastT, H - 1); t >= 0; t--) {
    const L = layers[t];
    const nb = (t + 1) * S;
    for (let i = 0; i < L.length; i++) {
      const s = L[i];
      const n = succs(D, s, t, first, mi);
      for (let k = 0; k < n; k++) if (good[nb + SUCC[k]] === g) { good[t * S + s] = g; break; }
    }
  }
  const arr = new Int16Array(N).fill(-1);
  let gc = 0;
  for (let t = 0; t <= lastT; t++) {
    const L = layers[t];
    for (let i = 0; i < L.length; i++) {
      const s = L[i];
      if (good[t * S + s] === g) {
        const c = (s / 5) | 0;
        if (arr[c] < 0) { arr[c] = t; gc++; }
      }
    }
  }
  return { ok: good[start] === g, arr, gc, lastT, g, start };
}

function itemValue(t, p) {
  switch (t) {
    case 'bomb': return p.bombLimit >= 8 ? 0.5 : p.bombLimit < 2 ? 14 : p.bombLimit < 4 ? 10 : 5;
    case 'fire': return p.range >= 8 ? 0.5 : p.range < 4 ? 10 : p.range < 6 ? 6 : 3;
    case 'speed': return p.speed >= 2 ? 0.5 : p.speed === 0 ? 14 : 10;
    case 'kick': return p.kick ? 0.5 : 5;
    case 'pierce': return p.pierce ? 0.5 : 6;
  }
  return 1;
}

function staticDist(src) {
  const dist = new Int16Array(N).fill(-1);
  const q = [src];
  dist[src] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i];
    for (let d = 0; d < 4; d++) {
      const n = c + DOFF[d];
      if (CT[n] === 0 && dist[n] < 0) { dist[n] = dist[c] + 1; q.push(n); }
    }
  }
  return dist;
}

function propagate(own, passF, boxPen, stepF) {
  const field = Float64Array.from(own);
  const stepB = stepF * stepF * stepF;
  for (let iter = 0; iter < 80; iter++) {
    let changed = false;
    for (let c = 0; c < N; c++) {
      const pc = passF[c];
      if (!pc && !(boxPen && CT[c] === 2)) continue;
      let m = 0;
      for (let d = 0; d < 4; d++) {
        const n = c + DOFF[d];
        if ((passF[n] || (boxPen && CT[n] === 2)) && field[n] > m) m = field[n];
      }
      m *= pc ? stepF : stepB;
      if (m > field[c] + 1e-9) { field[c] = m; changed = true; }
    }
    if (!changed) break;
  }
  return field;
}

function decide(st) {
  T0 = Date.now(); WORK = 0;
  if (!N) init(st);
  CT = new Uint8Array(N);
  let totalBoxes = 0;
  for (let y = 0; y < HH; y++) {
    const row = st.grid[y];
    for (let x = 0; x < W; x++) {
      const ch = row[x];
      const v = ch === '#' ? 1 : ch === '+' ? 2 : 0;
      CT[y * W + x] = v;
      if (v === 2) totalBoxes++;
    }
  }
  const me = st.players.find((p) => p.id === st.me);
  if (!me || !me.alive) return 'stay';
  const enemies = st.players.filter((p) => p.alive && p.id !== st.me);
  PLAYERCELLS = enemies.map((e) => e.y * W + e.x);
  const myC = me.y * W + me.x;
  const mi = me.moveInterval;
  const D0 = buildDanger(st, [], false);
  const bombCells = new Set(st.bombs.map((b) => b.y * W + b.x));
  const canBomb = me.bombsPlaced < me.bombLimit && !bombCells.has(myC);
  const acts = me.cooldown === 0 ? [0, 1, 2, 3, 4] : [0];
  const P = {};
  for (const a of acts) P[a] = plan(D0, me.x, me.y, me.cooldown, mi, a, false);

  // 对手基线
  const eBase = enemies.map((e) => plan(D0, e.x, e.y, e.cooldown, e.moveInterval, -1, false));

  // 踢炸弹必杀
  if (me.kick && me.cooldown === 0 && !busy(18)) {
    for (let d = 0; d < 4; d++) {
      const q = myC + DOFF[d];
      const b = st.bombs.find((bb) => bb.y * W + bb.x === q && !bb.slide);
      if (!b) continue;
      const bey = q + DOFF[d];
      if (CT[bey] !== 0 || bombCells.has(bey) || PLAYERCELLS.includes(bey)) continue;
      const Dk = buildDanger(st, [], false, { c: q, d: DNAME[d] });
      if (!plan(Dk, me.x, me.y, mi, mi, 0, true).ok) continue;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (eBase[i].ok && !plan(Dk, e.x, e.y, e.cooldown, e.moveInterval, -1, true).ok) return DNAME[d];
      }
    }
  }

  // 踢炸弹作为逃生/走位的备选动作
  const kickAct = {};
  if (me.kick && me.cooldown === 0) {
    for (let d = 0; d < 4; d++) {
      if (P[d + 1].ok) continue;
      const q = myC + DOFF[d];
      const b = st.bombs.find((bb) => bb.y * W + bb.x === q && !bb.slide);
      if (!b) continue;
      const bey = q + DOFF[d];
      if (CT[bey] !== 0 || bombCells.has(bey) || PLAYERCELLS.includes(bey)) continue;
      const Dk = buildDanger(st, [], false, { c: q, d: DNAME[d] });
      const Pk = plan(Dk, me.x, me.y, mi, mi, 0, false);
      if (Pk.ok) { P[d + 1] = Pk; kickAct[d + 1] = true; }
    }
  }

  let myBomb = null, D1 = null, Pb = null;
  if (canBomb) {
    myBomb = { c: myC, timer: 24, range: me.range, pierce: me.pierce, slide: null, t0: 1 };
    D1 = buildDanger(st, [myBomb], false);
    Pb = plan(D1, me.x, me.y, me.cooldown, mi, 0, false);
  }

  // 价值：先算不含炸箱点的价值场（可穿箱，用于“开路”价值）
  const own = new Float64Array(N);
  for (const it of st.items) {
    const c = it.y * W + it.x;
    let burned = false;
    for (let t = 1; t <= 6; t++) if (D0.deadly[c * T1 + t]) { burned = true; break; }
    if (!burned) own[c] += itemValue(it.type, me);
  }
  const ad = st.airdrop && st.airdrop.next;
  if (ad) {
    const c = ad.y * W + ad.x;
    const dist = staticDist(c);
    const myT = dist[myC] >= 0 ? dist[myC] * mi : 999;
    let enT = 999;
    for (const e of enemies) { const dd = dist[e.y * W + e.x]; if (dd >= 0) enT = Math.min(enT, dd * e.moveInterval); }
    if (myT <= ad.in + 40) own[c] += itemValue(ad.type, me) * 1.3 * (myT <= enT + 4 ? 1 : 0.3);
  }
  const avail = me.bombLimit - me.bombsPlaced;
  if (avail > 0) {
    const ATK = totalBoxes > 12 ? 2 : 5;
    for (const e of enemies) {
      const ec = e.y * W + e.x;
      own[ec] += ATK * 0.6;
      for (let d = 0; d < 4; d++) {
        let q = ec;
        for (let r = 1; r <= me.range; r++) {
          q += DOFF[d];
          if (CT[q] !== 0) break;
          own[q] += ATK;
        }
      }
    }
  }
  if (st.tick >= 380) {
    const CB = 16 * Math.min(1, (st.tick - 380) / 80);
    for (let c = 0; c < N; c++) {
      if (CT[c] === 1) continue;
      const x = c % W, y = (c / W) | 0;
      const dz = Math.max(0, 5 - x, x - 9) + Math.max(0, 5 - y, y - 7);
      own[c] += CB * Math.max(0, 1 - dz / 7);
    }
  }
  const blockF = new Uint8Array(N);
  const sd = st.suddenDeath;
  if (sd && sd.next) {
    for (const s of sd.next) {
      if (s.in <= 60) { const c = s.y * W + s.x; own[c] = 0; blockF[c] = 1; }
    }
  }
  const stepF = Math.pow(GAMMA, mi);
  const passF = new Uint8Array(N);
  for (let c = 0; c < N; c++) passF[c] = !blockF[c] && (CT[c] === 0 || (CT[c] === 2 && D0.boxDest[c] < 9999)) ? 1 : 0;
  const field2 = propagate(own, passF, true, stepF);

  // 放炸弹的价值
  let bombVal = 0, killFlag = false;
  if (Pb && Pb.ok) {
    let nbox = 0, openV = 0;
    for (let c = 0; c < N; c++) if (CT[c] === 2 && D1.boxDest[c] < 9999 && D0.boxDest[c] >= 9999) {
      nbox++;
      if (field2[c] > openV) openV = field2[c];
    }
    bombVal += nbox * BOXV + 0.5 * openV;
    for (const it of st.items) {
      const c = it.y * W + it.x;
      let b0 = false, b1 = false;
      for (let t = 1; t <= H; t++) { if (D0.deadly[c * T1 + t]) b0 = true; if (D1.deadly[c * T1 + t]) b1 = true; }
      if (b1 && !b0) bombVal -= itemValue(it.type, me) * 0.5;
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const pe0 = eBase[i];
      const late = busy(22);
      const pe1 = plan(D1, e.x, e.y, e.cooldown, e.moveInterval, -1, late);
      if (late) { if (pe0.ok && !pe1.ok) { bombVal += e.kick ? 60 : 150; killFlag = true; } continue; }
      if (pe0.ok && !pe1.ok) { bombVal += e.kick ? 60 : 150; killFlag = true; }
      else if (pe1.ok) {
        const red = pe0.gc - pe1.gc;
        const pm = avail >= 3 ? 1.6 : avail >= 2 ? 1.25 : 1;
        if (red > 0) bombVal += Math.min(5, red * 0.2) * pm;
        if (red > 0 && pe1.gc <= 6) bombVal += (7 - pe1.gc) * pm;
      }
    }
  }

  // 炸箱点
  const spot = new Float64Array(N);
  const spotMul = avail > 0 ? 1 : 0.35;
  for (let c = 0; c < N; c++) {
    if (CT[c] !== 0) continue;
    let nbox = 0, openV = 0;
    for (let d = 0; d < 4; d++) {
      let q = c;
      for (let r = 1; r <= me.range; r++) {
        q += DOFF[d];
        if (CT[q] === 1) break;
        if (CT[q] === 2) {
          if (D0.boxDest[q] >= 9999) { nbox++; if (field2[q] > openV) openV = field2[q]; }
          if (!me.pierce) break;
        }
      }
    }
    spot[c] = (nbox * BOXV + 0.5 * openV) * spotMul;
  }
  if (canBomb) spot[myC] = Pb && Pb.ok ? Math.max(0, bombVal) : 0;
  {
    const cand = [];
    for (let c = 0; c < N; c++) if (c !== myC && spot[c] > 0) cand.push(c);
    cand.sort((a, b) => spot[b] - spot[a]);
    for (let i = 0; i < cand.length && i < 6; i++) {
      if (busy(12)) break;
      const c = cand[i];
      const Dc = buildDanger(st, [{ c, timer: 24, range: me.range, pierce: me.pierce, slide: null, t0: 1 }], true);
      if (!plan(Dc, c % W, (c / W) | 0, 0, mi, 0, true).ok) spot[c] = 0;
    }
  }
  for (let c = 0; c < N; c++) own[c] += spot[c];
  const field = propagate(own, passF, false, stepF);
  // 放炸弹后的后续价值：不再计入脚下这个炸箱点
  let fieldB = null;
  if (Pb && Pb.ok) {
    const ownB = Float64Array.from(own);
    ownB[myC] -= spot[myC];
    fieldB = propagate(ownB, passF, false, stepF);
  }

  // 稳健性：0 = 对手原地放炸弹就会死；1 = 对手走一步再放会死；2 = 都不怕
  const level = {};
  for (const a of acts) level[a] = kickAct[a] ? 1 : 2;
  let levelB = 2;
  for (const e of enemies) {
    if (e.bombsPlaced >= e.bombLimit) continue;
    const ec = e.y * W + e.x;
    const dme = Math.abs(e.x - me.x) + Math.abs(e.y - me.y);
    if (dme > e.range + 5) continue;
    const places = [];
    if (!bombCells.has(ec)) places.push({ c: ec, t0: 1, lv: 0 });
    if (dme <= e.range + 3) {
      for (let d = 0; d < 4; d++) {
        const q = ec + DOFF[d];
        if (CT[q] !== 0 || bombCells.has(q)) continue;
        const qx = q % W, qy = (q / W) | 0;
        if (Math.abs(qx - me.x) + Math.abs(qy - me.y) >= dme) continue;
        places.push({ c: q, t0: e.cooldown + 2, lv: 1 });
      }
    }
    for (const pl of places) {
      if (busy(pl.lv === 0 ? 28 : 21)) break;
      const eb = { c: pl.c, timer: pl.t0 + 23, range: e.range, pierce: e.pierce, slide: null, t0: pl.t0 };
      const DE0 = buildDanger(st, [eb], false);
      if (acts.some((a) => P[a].ok && level[a] > pl.lv)) {
        const r = plan(DE0, me.x, me.y, me.cooldown, mi, -1, false);
        for (const a of acts) {
          if (!P[a].ok || level[a] <= pl.lv || kickAct[a]) continue;
          const n = succs(DE0, r.start, 0, a, mi);
          let ok = false;
          for (let k = 0; k < n; k++) if (GOOD[N * 5 + SUCC[k]] === r.g) ok = true;
          if (!ok) level[a] = pl.lv;
        }
      }
      if (Pb && Pb.ok && levelB > pl.lv && pl.c !== myC) {
        const DE1 = buildDanger(st, [myBomb, eb], false);
        if (!plan(DE1, me.x, me.y, me.cooldown, mi, 0, true).ok) levelB = pl.lv;
      }
    }
  }
  const MULT = [0.3, 0.6, 1], BON = [0, 0.5, 1];
  const GCW = sd && st.tick >= (sd.rainStartTick || 700) - 40 ? 0.4 : 0.01;

  let bestA = -1, bestF = -1e9;
  for (const a of acts) {
    const p = P[a];
    if (!p.ok) continue;
    let sc = 0;
    for (let c = 0; c < N; c++) {
      const t = p.arr[c];
      if (t >= 0) { const v = field[c] * POWG[t]; if (v > sc) sc = v; }
    }
    const lv = level[a];
    const fin = sc * MULT[lv] + BON[lv] + GCW * MULT[lv] * p.gc;
    if (fin > bestF + 1e-9) { bestF = fin; bestA = a; }
  }

  if (Pb && Pb.ok) {
    let cont = 0;
    for (let c = 0; c < N; c++) {
      const t = Pb.arr[c];
      if (t >= 0) { const v = fieldB[c] * POWG[t]; if (v > cont) cont = v; }
    }
    const finB = (bombVal + cont) * MULT[levelB] + BON[levelB] + GCW * MULT[levelB] * Pb.gc;
    if (killFlag || (bombVal > 0.5 && (bestA < 0 || finB >= bestF))) return 'bomb';
  }

  if (bestA < 0) {
    let bt = -1;
    for (const a of acts) { if (P[a].lastT > bt) { bt = P[a].lastT; bestA = a; } }
    if (Pb && Pb.lastT > bt) return 'bomb';
  }
  return bestA <= 0 ? 'stay' : DNAME[bestA - 1];
}
