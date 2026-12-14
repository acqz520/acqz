// 策略说明：
// 1. 危险时间表：按事件顺序模拟所有炸弹，包括滑动位置、连锁引爆、箱子在本步结束才消失、穿透火，
//    以及现有火焰和缩圈落墙。算出每一格在第 t 回合是否致命、是否被炸弹挡住。
// 2. 生存 DP：状态是 (回合 t, 格子, 剩余冷却 w)，从时间视界往回推，得到每个状态还能活到第几回合，
//    据此判断每个动作做完后是否还有活路。
// 3. 四种场景：基础 / 加上我这颗新炸弹 / 加上附近敌人可能放的炸弹（稳健）/ 两者都加。优先选稳健安全的动作。
// 4. 击杀检测：用敌人的速度和冷却跑同样的 DP。如果我放下炸弹后敌人无路可逃，而不放时它能活，就立刻放。
// 5. 目标选择：沿安全路径做按时间展开的 BFS，给每个可达格打分（道具、空投、能炸到的箱子数、
//    炸弹十字线上的敌人、后期追敌、缩圈时往中心靠），分数按到达时间折减，最后走向最优目标。
const BOT = { name: 'Claude爆破手', author: 'Claude Opus 5.5' };

const MEM = { lastTarget: -1, bad: new Map(), lastTick: -1 };

function decide(state) {
  try {
    if (state.tick < MEM.lastTick) { MEM.lastTarget = -1; MEM.bad = new Map(); }
    MEM.lastTick = state.tick;
    return think(state);
  } catch (e) {
    return 'stay';
  }
}

function think(S) {
  const T0 = Date.now();
  const w = S.width, h = S.height, n = w * h;
  const me = S.players.find((p) => p.id === S.me);
  if (!me || !me.alive) return 'stay';

  const wall = new Uint8Array(n), box = new Uint8Array(n);
  let boxCount = 0;
  for (let y = 0; y < h; y++) {
    const row = S.grid[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x], c = y * w + x;
      if (ch === '#') wall[c] = 1;
      else if (ch === '+') { box[c] = 1; boxCount++; }
    }
  }
  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0], NAMES = ['up', 'down', 'left', 'right'];
  const nbr = new Int16Array(n * 4).fill(-1);
  for (let c = 0; c < n; c++) {
    if (wall[c]) continue;
    const x = c % w, y = (c / w) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (!wall[q]) nbr[c * 4 + d] = q;
    }
  }
  const bombIdx = new Int16Array(n).fill(-1);
  S.bombs.forEach((b, i) => { bombIdx[b.y * w + b.x] = i; });
  const itemAt = new Array(n).fill(null);
  for (const it of S.items || []) itemAt[it.y * w + it.x] = it.type;
  const doomAt = new Int16Array(n).fill(32000);
  const sd = S.suddenDeath;
  if (sd && sd.next) for (const s of sd.next) {
    const c = s.y * w + s.x;
    const v = Math.max(1, s.in | 0);
    if (v < doomAt[c]) doomAt[c] = v;
  }
  const HM = 40;
  const enemies = S.players.filter((p) => p.alive && p.id !== S.me);
  const c0 = me.y * w + me.x;
  const mi = me.moveInterval || [4, 3, 2][me.speed] || 4;
  const w0 = me.cooldown | 0;
  const Wc = Math.max(mi, w0 + 1);
  const man = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  function itemVal(type) {
    switch (type) {
      case 'bomb': return me.bombLimit < 8 ? (me.bombLimit < 3 ? 40 : 25) : 5;
      case 'fire': return me.range < 8 ? (me.range < 4 ? 35 : 18) : 5;
      case 'speed': return me.speed < 2 ? 45 : 5;
      case 'kick': return me.kick ? 5 : 22;
      case 'pierce': return me.pierce ? 5 : 20;
    }
    return 5;
  }

  // ---------- 危险时间表 ----------
  function computeDanger(blist) {
    const nb = blist.length;
    const initCells = new Set(blist.map((b) => b.y * w + b.x));
    const paths = new Array(nb);
    for (let i = 0; i < nb; i++) {
      const b = blist[i];
      const p = [b.y * w + b.x];
      if (b.slide) {
        const d = NAMES.indexOf(String(b.slide).toLowerCase());
        let cur = p[0], moving = d >= 0;
        const lim = Math.min(Math.max(1, b.timer), HM);
        for (let t = 1; t <= lim; t++) {
          if (moving) {
            const x = (cur % w) + DX[d], y = ((cur / w) | 0) + DY[d];
            const q = y * w + x;
            if (x < 0 || y < 0 || x >= w || y >= h || wall[q] || box[q] || initCells.has(q)) moving = false;
            else cur = q;
          }
          p.push(cur);
        }
      }
      paths[i] = p;
    }
    const posAt = (i, t) => { const p = paths[i]; return p[Math.min(t, p.length - 1)]; };
    const T = blist.map((b) => Math.max(1, b.timer | 0));
    const done = new Uint8Array(nb);
    const lethal = new Uint8Array((HM + 2) * n);
    const boxGone = new Int16Array(n).fill(32000);
    let last = 0;
    const mark = (c, a, b2) => {
      if (b2 > HM) b2 = HM;
      for (let t = Math.max(1, a); t <= b2; t++) lethal[t * n + c] = 1;
      if (b2 > last) last = b2;
    };
    for (const f of S.flames || []) if (f.timer > 0) mark(f.y * w + f.x, 1, f.timer);
    for (let k = 0; k < nb; k++) {
      let bi = -1;
      for (let i = 0; i < nb; i++) if (!done[i] && (bi < 0 || T[i] < T[bi])) bi = i;
      if (bi < 0) break;
      done[bi] = 1;
      const te = T[bi];
      if (te > HM) continue;
      const b = blist[bi];
      const pc = posAt(bi, te);
      mark(pc, te, te + 4);
      const px = pc % w, py = (pc / w) | 0;
      for (let d = 0; d < 4; d++) {
        for (let r = 1; r <= b.range; r++) {
          const x = px + DX[d] * r, y = py + DY[d] * r;
          if (x < 0 || y < 0 || x >= w || y >= h) break;
          const q = y * w + x;
          if (wall[q]) break;
          mark(q, te, te + 4);
          let hit = false;
          for (let j = 0; j < nb; j++) {
            if (!done[j] && posAt(j, te) === q) { if (T[j] > te) T[j] = te; hit = true; }
          }
          if (hit) break;
          if (box[q] && boxGone[q] >= te) {
            if (boxGone[q] > te) boxGone[q] = te;
            if (!b.pierce) break;
          }
        }
      }
    }
    for (let c = 0; c < n; c++) if (doomAt[c] <= HM) mark(c, doomAt[c], HM);
    const block = new Uint8Array((HM + 2) * n);
    for (let i = 0; i < nb; i++) {
      const lim = Math.min(T[i], HM);
      for (let t = 1; t <= lim; t++) block[t * n + posAt(i, t - 1)] = 1;
    }
    const H = Math.min(HM, Math.max(last + 1, 2));
    return { lethal, block, boxGone, H };
  }

  // ---------- 生存 DP：D[t][c][w] = 最多能活到第几回合 ----------
  function survDP(dz, pmi, pWc) {
    const H = dz.H, L = dz.lethal, B = dz.block, bg = dz.boxGone;
    const D = new Int16Array((H + 1) * n * pWc);
    const oH = H * n * pWc;
    for (let c = 0; c < n; c++) {
      if (wall[c]) continue;
      const v = doomAt[c] <= H + 12 ? H - 1 : H;
      for (let k = 0; k < pWc; k++) D[oH + c * pWc + k] = v;
    }
    for (let t = H - 1; t >= 0; t--) {
      const t1 = t + 1, o = t * n * pWc, o1 = t1 * n * pWc, l1 = t1 * n;
      for (let c = 0; c < n; c++) {
        if (wall[c]) continue;
        let mv = t;
        for (let d = 0; d < 4; d++) {
          const q = nbr[c * 4 + d];
          if (q < 0) continue;
          if (box[q] && bg[q] >= t1) continue;
          if (B[l1 + q] || L[l1 + q]) continue;
          const v = D[o1 + q * pWc + pmi - 1];
          if (v > mv) mv = v;
        }
        const stayOk = !L[l1 + c];
        for (let k = 0; k < pWc; k++) {
          let best = t;
          if (stayOk) { const v = D[o1 + c * pWc + (k > 0 ? k - 1 : 0)]; if (v > best) best = v; }
          if (k === 0 && mv > best) best = mv;
          D[o + c * pWc + k] = best;
        }
      }
    }
    return D;
  }

  // 动作结果：-1 = 无效，0 = 立刻死，其余 = D 值。a: 0 停留（或放炸弹），1-4 移动
  function evalA(dz, D, a) {
    if (a === 0) {
      if (dz.lethal[n + c0]) return 0;
      return D[(n + c0) * Wc + (w0 > 0 ? w0 - 1 : 0)];
    }
    if (w0 !== 0) return -1;
    const q = nbr[c0 * 4 + a - 1];
    if (q < 0 || box[q] || dz.block[n + q]) return -1;
    if (dz.lethal[n + q]) return 0;
    return D[(n + q) * Wc + mi - 1];
  }

  // ---------- 场景 ----------
  const bombsBase = S.bombs.map((b) => ({ x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: !!b.pierce, slide: b.slide || null }));
  const canBomb = me.bombsPlaced < me.bombLimit && bombIdx[c0] < 0;
  const myB = { x: me.x, y: me.y, timer: 24, range: me.range, pierce: !!me.pierce, slide: null };
  const hyp = enemies
    .filter((e) => e.bombsPlaced < e.bombLimit && man(e, me) <= 8 && bombIdx[e.y * w + e.x] < 0)
    .map((e) => ({ x: e.x, y: e.y, timer: 24, range: e.range, pierce: !!e.pierce, slide: null }));

  const dzB = computeDanger(bombsBase);
  const DB = survDP(dzB, mi, Wc);
  let dzR = dzB, DR = DB;
  if (hyp.length) { dzR = computeDanger(bombsBase.concat(hyp)); DR = survDP(dzR, mi, Wc); }
  let dzM = null, DM = null, dzRM = null, DRM = null;
  if (canBomb) {
    dzM = computeDanger(bombsBase.concat([myB]));
    DM = survDP(dzM, mi, Wc);
    if (hyp.length) { dzRM = computeDanger(bombsBase.concat([myB], hyp)); DRM = survDP(dzRM, mi, Wc); }
    else { dzRM = dzM; DRM = DM; }
  }

  const lvl = new Int8Array(6);
  for (let a = 0; a < 5; a++) {
    const vB = evalA(dzB, DB, a), vR = evalA(dzR, DR, a);
    lvl[a] = (vB >= dzB.H && vR >= dzR.H) ? 2 : (vB >= dzB.H ? 1 : 0);
  }
  if (canBomb) {
    const vM = evalA(dzM, DM, 0), vRM = evalA(dzRM, DRM, 0);
    lvl[5] = (vM >= dzM.H && vRM >= dzRM.H) ? 2 : (vM >= dzM.H ? 1 : 0);
  }

  // ---------- 击杀检测 ----------
  function enemySurvives(e, dz) {
    const emi = e.moveInterval || [4, 3, 2][e.speed] || 4;
    const ew0 = e.cooldown | 0;
    const eWc = Math.max(emi, ew0 + 1);
    const D = survDP(dz, emi, eWc);
    return D[(e.y * w + e.x) * eWc + ew0] >= dz.H;
  }
  if (canBomb && lvl[5] >= 1) {
    for (const e of enemies) {
      if (Date.now() - T0 > 25) break;
      if (man(e, me) > me.range + 4) continue;
      if (!enemySurvives(e, dzM) && enemySurvives(e, dzB)) return 'bomb';
    }
  }

  // ---------- 选择场景 / 走投无路 ----------
  let dzF, DF, needLvl;
  if (DR[c0 * Wc + w0] >= dzR.H && DB[c0 * Wc + w0] >= dzB.H) { dzF = dzR; DF = DR; needLvl = 2; }
  else if (DB[c0 * Wc + w0] >= dzB.H) { dzF = dzB; DF = DB; needLvl = 1; }
  else {
    let bestA = 0, bv = -9, br = -9;
    for (let a = 0; a < 5; a++) {
      const v = evalA(dzB, DB, a);
      if (v < 0) continue;
      const r = evalA(dzR, DR, a);
      if (v > bv || (v === bv && r > br)) { bv = v; br = r; bestA = a; }
    }
    return bestA === 0 ? 'stay' : NAMES[bestA - 1];
  }
  const stayOk0 = lvl[0] >= needLvl;

  // ---------- 按时间展开的前向 BFS ----------
  function forward(dz, D) {
    const H = dz.H, L = dz.lethal, B = dz.block, bg = dz.boxGone;
    const arrive = new Int16Array(n).fill(-1), first = new Int8Array(n).fill(-1);
    const vis = new Uint8Array((H + 1) * n * Wc), visL = new Uint8Array(n * Wc);
    const cap = (H + 1) * n * Wc + n * Wc + 16;
    const qt = new Int16Array(cap), qc = new Int16Array(cap), qw = new Int8Array(cap), qf = new Int8Array(cap);
    let head = 0, tail = 1;
    qt[0] = 0; qc[0] = c0; qw[0] = w0; qf[0] = -1;
    vis[c0 * Wc + w0] = 1;
    arrive[c0] = 0;
    const TMAX = H + 150;
    while (head < tail) {
      const t = qt[head], c = qc[head], wv = qw[head], f = qf[head]; head++;
      const t1 = t + 1;
      if (t1 > TMAX) continue;
      for (let a = 0; a < 5; a++) {
        let q, nw;
        if (a === 0) { q = c; nw = wv > 0 ? wv - 1 : 0; }
        else {
          if (wv !== 0) break;
          q = nbr[c * 4 + a - 1];
          if (q < 0) continue;
          if (box[q] && bg[q] >= t1) continue;
          nw = mi - 1;
        }
        if (t1 <= H) {
          if (a > 0 && B[t1 * n + q]) continue;
          if (L[t1 * n + q]) continue;
          const k = (t1 * n + q) * Wc + nw;
          if (vis[k] || D[k] < H) continue;
          vis[k] = 1;
        } else {
          if (doomAt[q] <= t1 + 6) continue;
          if (a > 0 && t1 <= HM && B[t1 * n + q]) continue;
          const k = q * Wc + nw;
          if (visL[k]) continue;
          visL[k] = 1;
        }
        const nf = f < 0 ? a : f;
        if (arrive[q] < 0) { arrive[q] = t1; first[q] = nf; }
        qt[tail] = t1; qc[tail] = q; qw[tail] = nw; qf[tail] = nf; tail++;
      }
    }
    first[c0] = stayOk0 ? 0 : -1;
    return { arrive, first };
  }
  const fwd = forward(dzF, DF);

  // ---------- 打分辅助 ----------
  const anyL = new Uint8Array(n);
  for (let t = 1; t <= dzB.H; t++) { const o = t * n; for (let c = 0; c < n; c++) if (dzB.lethal[o + c]) anyL[c] = 1; }

  function blastInfo(c) {
    const set = new Set([c]);
    let boxes = 0, burn = 0;
    const x0 = c % w, y0 = (c / w) | 0;
    for (let d = 0; d < 4; d++) {
      for (let r = 1; r <= me.range; r++) {
        const x = x0 + DX[d] * r, y = y0 + DY[d] * r;
        if (x < 0 || y < 0 || x >= w || y >= h) break;
        const q = y * w + x;
        if (wall[q]) break;
        set.add(q);
        if (itemAt[q]) burn += itemVal(itemAt[q]);
        if (bombIdx[q] >= 0) break;
        if (box[q]) {
          const doomed = dzB.boxGone[q] < 30000;
          if (!doomed) boxes++;
          if (!me.pierce && !doomed) break;
        }
      }
    }
    let en = 0;
    for (const e of enemies) if (set.has(e.y * w + e.x)) en++;
    return { set, boxes, burn, en };
  }

  function quickEscape(c, blastSet) {
    const K = Math.max(2, Math.min(6, Math.floor(20 / mi)));
    const vis = new Uint8Array(n);
    vis[c] = 1;
    let frontier = [c];
    for (let depth = 0; depth <= K && frontier.length; depth++) {
      const nxt = [];
      for (const p of frontier) {
        if (!blastSet.has(p) && !anyL[p] && doomAt[p] > 60) return true;
        for (let d = 0; d < 4; d++) {
          const q = nbr[p * 4 + d];
          if (q < 0 || vis[q]) continue;
          if (box[q] && dzB.boxGone[q] > 30000) continue;
          if (bombIdx[q] >= 0) continue;
          vis[q] = 1;
          nxt.push(q);
        }
      }
      frontier = nxt;
    }
    return false;
  }

  // ---------- 目标打分 ----------
  const ad = S.airdrop && S.airdrop.next;
  const adc = ad ? ad.y * w + ad.x : -1;
  const late = S.tick >= 420;
  const hunting = boxCount <= 6 || S.tick >= 300;
  const enemyBombVal = hunting || late ? 25 : 14;
  const needBombLvl = hyp.length ? 2 : 1;
  const scores = new Float64Array(n);
  const isBombSpot = new Uint8Array(n);
  let best = -1, bestScore = 0;

  for (let c = 0; c < n; c++) {
    const at = fwd.arrive[c];
    if (at < 0) continue;
    if (c !== c0 && fwd.first[c] < 0) continue;
    const x = c % w, y = (c / w) | 0;
    let val = 0, waitVal = 0, bombSpot = false;
    if (c !== c0 && itemAt[c]) val += itemVal(itemAt[c]);
    if (ad && c === adc && at <= ad.in + 1 && ad.in - at <= 20) waitVal += itemVal(ad.type) + 10;
    const badUntil = MEM.bad.get(c) || -1;
    if (badUntil <= S.tick && bombIdx[c] < 0 && (c !== c0 || canBomb)) {
      const bi = blastInfo(c);
      const bv = bi.boxes * 10 + bi.en * enemyBombVal - bi.burn;
      if (bv > 0) {
        let ok;
        if (c === c0) {
          ok = lvl[5] >= needBombLvl;
          if (!ok) MEM.bad.set(c, S.tick + 20);
        } else ok = quickEscape(c, bi.set);
        if (ok) { val += bv; bombSpot = true; }
      }
    }
    if (hunting) for (const e of enemies) {
      const d = Math.abs(e.x - x) + Math.abs(e.y - y);
      waitVal += Math.max(0, 7 - d) * 1.5;
    }
    if (late) {
      const d = Math.abs(x - 7) + Math.abs(y - 6);
      waitVal += Math.max(0, 9 - d) * 3;
    }
    if (c === c0 && !stayOk0) waitVal = 0;
    const tot = val + waitVal;
    if (tot <= 0) continue;
    const sc = tot / (1 + at / 12);
    scores[c] = sc;
    isBombSpot[c] = bombSpot ? 1 : 0;
    if (sc > bestScore) { bestScore = sc; best = c; }
  }

  // 防抖：上次的目标仍然不错就继续追
  if (best >= 0 && best !== c0 && MEM.lastTarget >= 0 && MEM.lastTarget !== best &&
      scores[MEM.lastTarget] >= 0.8 * bestScore && (MEM.lastTarget !== c0 || stayOk0)) {
    best = MEM.lastTarget;
  }

  if (best === c0) {
    MEM.lastTarget = -1;
    if (isBombSpot[c0] && canBomb && lvl[5] >= needBombLvl) return 'bomb';
    if (stayOk0) return 'stay';
  } else if (best >= 0) {
    const a = fwd.first[best];
    if (a >= 0 && lvl[a] >= needLvl) {
      MEM.lastTarget = best;
      return a === 0 ? 'stay' : NAMES[a - 1];
    }
  }

  // 兜底：在安全等级最高的动作里选，优先停留
  let maxL = -1;
  for (let a = 0; a < 5; a++) if (lvl[a] > maxL) maxL = lvl[a];
  if (lvl[0] === maxL) return 'stay';
  for (let a = 1; a < 5; a++) if (lvl[a] === maxL) return NAMES[a - 1];
  return 'stay';
}
