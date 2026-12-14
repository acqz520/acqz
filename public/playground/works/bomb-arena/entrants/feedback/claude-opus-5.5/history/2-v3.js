// 策略说明（v3）：
// 1. 危险时间表：按事件顺序模拟所有炸弹，包括滑动位置（活着的玩家会挡住滑动；我这一步之后站在
//    哪一格，就按我挡在那一格来算）、连锁引爆、箱子在本步结束才消失、穿透火，以及现有火焰和缩圈落墙。
// 2. 生存 DP：状态是 (回合 t, 格子, 剩余冷却 w)，从时间视界往回推，得到每个状态还能活到第几回合。
// 3. 场景：基础 / 加上我的新炸弹 / 稳健（附近敌人可能放的炸弹，有踢脚的敌人可能把相邻炸弹踢出去）/
//    我踢出某颗炸弹。
// 4. 击杀：放炸弹或踢炸弹之后敌人无路可逃（而不这么做时它能活）就立刻执行。
//    施压：放炸弹后敌人可活动的格子不超过 2 个时也放。
// 5. 逃生优先：只要脚下这格之后会着火，就立刻沿最快的路线走到彻底安全的格子，不拖延。
// 6. 放炸弹前要求放完之后我还有足够的活动空间（多人混战要求更高）；决战区里只为击杀或施压放炸弹，
//    并且待在活动空间大的格子，好躲炸弹雨。
// 7. 缩圈：从 360 回合起按「圈层」往里靠；很快要落墙的格子不当目标；进不去内圈时优先炸箱子开路。
// 8. 目标：沿安全路径做按时间展开的 BFS，给每格打分（道具、空投、能炸的箱子数、敌人、缩圈），
//    分数按到达时间折减。
// 9. 性能：大数组放进全局缓冲池复用，减少 GC；可选计算都有时间保护。
const BOT = { name: 'Claude爆破手', author: 'Claude Opus 5.5' };

const MEM = { lastTarget: -1, bad: new Map(), lastTick: -1 };
const POOL = Object.create(null);
function buf(name, Ctor, size) {
  let b = POOL[name];
  if (!b || b.length < size) { b = new Ctor(Math.max(size, 1)); POOL[name] = b; }
  return b;
}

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
  const over = (ms) => Date.now() - T0 > (ms || 30);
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
  const ringOf = (c) => { const x = c % w, y = (c / w) | 0; return Math.min(x, w - 1 - x, y, h - 1 - y); };
  const bombIdx = new Int16Array(n).fill(-1);
  S.bombs.forEach((b, i) => { bombIdx[b.y * w + b.x] = i; });
  const itemAt = new Array(n).fill(null);
  for (const it of S.items || []) itemAt[it.y * w + it.x] = it.type;
  const doomAt = new Int16Array(n).fill(32000);
  const sd = S.suddenDeath;
  if (sd && sd.next) for (const s of sd.next) {
    const c = s.y * w + s.x;
    if (s.in == null || s.in < 0) continue;
    const v = Math.max(1, s.in | 0);
    if (v < doomAt[c]) doomAt[c] = v;
  }
  const HM = 40;
  const enemies = S.players.filter((p) => p.alive && p.id !== S.me);
  const playerAt = new Uint8Array(n);
  for (const p of S.players) if (p.alive) playerAt[p.y * w + p.x] = 1;
  const c0 = me.y * w + me.x;
  const mi = me.moveInterval || [4, 3, 2][me.speed] || 4;
  const w0 = me.cooldown | 0;
  const Wc = Math.max(mi, w0 + 1);
  const wStay0 = w0 > 0 ? w0 - 1 : 0;
  const man = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  let arena = false;
  if (sd) {
    if (S.tick >= (sd.startTick || 480) && (!sd.next || sd.next.length === 0)) arena = true;
    if (sd.rainStartTick && S.tick >= sd.rainStartTick - 40) arena = true;
  }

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

  // ---------- 危险时间表（meCell：假设我站在哪一格挡滑动炸弹） ----------
  function computeDanger(blist, key, meCell) {
    const nb = blist.length;
    const stopCell = new Set();
    for (const b of blist) stopCell.add(b.y * w + b.x);
    for (const p of S.players) if (p.alive && p.id !== S.me) stopCell.add(p.y * w + p.x);
    if (meCell >= 0) stopCell.add(meCell);
    const paths = new Array(nb);
    for (let i = 0; i < nb; i++) {
      const b = blist[i];
      const p = [b.y * w + b.x];
      if (b.slide) {
        const d = NAMES.indexOf(String(b.slide).toLowerCase());
        let cur = p[0], moving = d >= 0;
        const lim = Math.min(Math.max(1, b.timer | 0), HM);
        for (let t = 1; t <= lim; t++) {
          if (moving) {
            const x = (cur % w) + DX[d], y = ((cur / w) | 0) + DY[d];
            const q = y * w + x;
            if (x < 0 || y < 0 || x >= w || y >= h || wall[q] || box[q] || stopCell.has(q)) moving = false;
            else {
              cur = q;
              const x2 = x + DX[d], y2 = y + DY[d], q2 = y2 * w + x2;
              if (x2 < 0 || y2 < 0 || x2 >= w || y2 >= h || wall[q2] || box[q2] || stopCell.has(q2)) moving = false;
            }
          }
          p.push(cur);
        }
      }
      paths[i] = p;
    }
    const posAt = (i, t) => { const p = paths[i]; return p[Math.min(t, p.length - 1)]; };
    const T = blist.map((b) => Math.max(1, b.timer | 0));
    const done = new Uint8Array(nb);
    const sz = (HM + 2) * n;
    const lethal = buf('L' + key, Uint8Array, sz); lethal.fill(0, 0, sz);
    const block = buf('K' + key, Uint8Array, sz); block.fill(0, 0, sz);
    const boxGone = buf('G' + key, Int16Array, n); boxGone.fill(32000, 0, n);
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
    for (let i = 0; i < nb; i++) {
      const lim = Math.min(T[i], HM);
      for (let t = 1; t <= lim; t++) block[t * n + posAt(i, t - 1)] = 1;
    }
    const H = Math.min(HM, Math.max(last + 1, 2));
    return { lethal, block, boxGone, H };
  }

  // ---------- 生存 DP ----------
  function survDP(dz, pmi, pWc, key) {
    const H = dz.H, L = dz.lethal, B = dz.block, bg = dz.boxGone;
    const D = buf('D' + key, Int16Array, (H + 1) * n * pWc);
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

  // 从某个状态出发，沿可存活路径在视界内能到达的不同格子数
  function spaceCount(dz, D, pmi, pWc, sc, sw, st) {
    const H = dz.H;
    if (st >= H) return 99;
    if (D[(st * n + sc) * pWc + sw] < H) return 0;
    const L = dz.lethal, B = dz.block, bg = dz.boxGone;
    const total = (H + 1) * n * pWc;
    const vis = buf('SV', Uint8Array, total); vis.fill(0, 0, total);
    const seen = buf('SS', Uint8Array, n); seen.fill(0, 0, n);
    const cap = total + 4;
    const qt = buf('SQt', Int16Array, cap), qc = buf('SQc', Int16Array, cap), qw = buf('SQw', Int8Array, cap);
    let head = 0, tail = 1, cnt = 1;
    qt[0] = st; qc[0] = sc; qw[0] = sw;
    vis[(st * n + sc) * pWc + sw] = 1; seen[sc] = 1;
    while (head < tail) {
      const t = qt[head], c = qc[head], wv = qw[head]; head++;
      const t1 = t + 1;
      if (t1 > H) continue;
      for (let a = 0; a < 5; a++) {
        let q, nw;
        if (a === 0) { q = c; nw = wv > 0 ? wv - 1 : 0; }
        else {
          if (wv !== 0) break;
          q = nbr[c * 4 + a - 1];
          if (q < 0) continue;
          if (box[q] && bg[q] >= t1) continue;
          if (B[t1 * n + q]) continue;
          nw = pmi - 1;
        }
        if (L[t1 * n + q]) continue;
        const k = (t1 * n + q) * pWc + nw;
        if (vis[k] || D[k] < H) continue;
        vis[k] = 1;
        if (!seen[q]) { seen[q] = 1; cnt++; }
        qt[tail] = t1; qc[tail] = q; qw[tail] = nw; tail++;
      }
    }
    return cnt;
  }

  // 动作结果：-1 = 无效，0 = 立刻死，其余 = D 值。a: 0 停留（或放炸弹），1-4 移动
  function evalA(dz, D, a) {
    if (a === 0) {
      if (dz.lethal[n + c0]) return 0;
      return D[(n + c0) * Wc + wStay0];
    }
    if (w0 !== 0) return -1;
    const q = nbr[c0 * 4 + a - 1];
    if (q < 0 || box[q] || dz.block[n + q]) return -1;
    if (dz.lethal[n + q]) return 0;
    return D[(n + q) * Wc + mi - 1];
  }
  function evalKick(dz, D) {
    if (dz.lethal[n + c0]) return 0;
    return D[(n + c0) * Wc + mi - 1];
  }

  // ---------- 场景 ----------
  const bombsBase = S.bombs.map((b) => ({ x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: !!b.pierce, slide: b.slide || null }));
  const hasSlide = bombsBase.some((b) => b.slide);
  const canBomb = me.bombsPlaced < me.bombLimit && bombIdx[c0] < 0;
  const myB = { x: me.x, y: me.y, timer: 24, range: me.range, pierce: !!me.pierce, slide: null };
  const hyp = enemies
    .filter((e) => e.bombsPlaced < e.bombLimit && man(e, me) <= 8 && bombIdx[e.y * w + e.x] < 0)
    .map((e) => ({ x: e.x, y: e.y, timer: 24, range: e.range, pierce: !!e.pierce, slide: null }));
  const kickers = enemies.filter((e) => e.kick && man(e, me) <= 7);

  // 稳健场景：有踢脚的敌人把紧挨着的炸弹踢出去
  function robustify(list) {
    if (!kickers.length) return list;
    const out = list.slice();
    const cellIdx = new Map();
    out.forEach((b, i) => cellIdx.set(b.y * w + b.x, i));
    let changed = false;
    for (const e of kickers) {
      const ec = e.y * w + e.x;
      for (let d = 0; d < 4; d++) {
        const q = nbr[ec * 4 + d];
        if (q < 0 || !cellIdx.has(q)) continue;
        const i = cellIdx.get(q);
        if (out[i].slide) continue;
        const rx = (q % w) + DX[d], ry = ((q / w) | 0) + DY[d];
        if (rx < 0 || ry < 0 || rx >= w || ry >= h) continue;
        const r = ry * w + rx;
        if (wall[r] || box[r] || cellIdx.has(r) || playerAt[r]) continue;
        out[i] = Object.assign({}, out[i], { slide: NAMES[d] });
        changed = true;
      }
    }
    return changed ? out : list;
  }
  const robustList = robustify(bombsBase.concat(hyp));
  const robustDiff = hyp.length > 0 || robustList !== bombsBase;
  const robustHasSlide = robustList.some((b) => b.slide);

  const dzB = computeDanger(bombsBase, 'B', c0);
  const DB = survDP(dzB, mi, Wc, 'B');
  let dzR = dzB, DR = DB;
  if (robustDiff) { dzR = computeDanger(robustList, 'R', c0); DR = survDP(dzR, mi, Wc, 'R'); }
  let dzM = null, DM = null, dzRM = null, DRM = null;
  if (canBomb) {
    dzM = computeDanger(bombsBase.concat([myB]), 'M', c0);
    DM = survDP(dzM, mi, Wc, 'M');
    const rml = robustify(bombsBase.concat([myB], hyp));
    if (hyp.length || rml.some((b) => b.slide)) { dzRM = computeDanger(rml, 'RM', c0); DRM = survDP(dzRM, mi, Wc, 'RM'); }
    else { dzRM = dzM; DRM = DM; }
  }

  const lvl = new Int8Array(6);
  const vBa = new Int16Array(5), vRa = new Int16Array(5);
  for (let a = 0; a < 5; a++) {
    let dzb = dzB, db = DB, dzr = dzR, dr = DR;
    if ((hasSlide || robustHasSlide) && a > 0 && w0 === 0) {
      const q = nbr[c0 * 4 + a - 1];
      if (q >= 0 && !box[q] && bombIdx[q] < 0) {
        if (hasSlide) { dzb = computeDanger(bombsBase, 'Ba', q); db = survDP(dzb, mi, Wc, 'Ba'); }
        if (robustDiff) { dzr = computeDanger(robustList, 'Ra', q); dr = survDP(dzr, mi, Wc, 'Ra'); }
        else { dzr = dzb; dr = db; }
      }
    }
    const vB = evalA(dzb, db, a), vR = evalA(dzr, dr, a);
    vBa[a] = vB; vRa[a] = vR;
    lvl[a] = (vB >= dzb.H && vR >= dzr.H) ? 2 : (vB >= dzb.H ? 1 : 0);
  }
  if (canBomb) {
    const vM = evalA(dzM, DM, 0), vRM = evalA(dzRM, DRM, 0);
    lvl[5] = (vM >= dzM.H && vRM >= dzRM.H) ? 2 : (vM >= dzM.H ? 1 : 0);
  }
  const needBombLvl = (hyp.length || kickers.length) ? 2 : 1;
  const minSpace = arena ? 5 : (enemies.length >= 2 ? 4 : 3);
  let bombSpaceCache = -1;
  const bombSpace = () => {
    if (bombSpaceCache < 0) bombSpaceCache = canBomb ? spaceCount(dzM, DM, mi, Wc, c0, wStay0, 1) : 0;
    return bombSpaceCache;
  };

  // ---------- 踢炸弹 ----------
  const kicks = [];
  if (me.kick && w0 === 0) {
    for (let d = 0; d < 4; d++) {
      const q = nbr[c0 * 4 + d];
      if (q < 0) continue;
      const bi = bombIdx[q];
      if (bi < 0 || S.bombs[bi].slide) continue;
      const rx = (q % w) + DX[d], ry = ((q / w) | 0) + DY[d];
      if (rx < 0 || ry < 0 || rx >= w || ry >= h) continue;
      const r = ry * w + rx;
      if (wall[r] || box[r] || bombIdx[r] >= 0 || playerAt[r]) continue;
      const bl = bombsBase.map((b, i) => (i === bi ? Object.assign({}, b, { slide: NAMES[d] }) : b));
      const dzK = computeDanger(bl, 'k' + d, c0);
      const DK = survDP(dzK, mi, Wc, 'k' + d);
      let dzKR = dzK, DKR = DK;
      if (hyp.length) { dzKR = computeDanger(bl.concat(hyp), 'kr' + d, c0); DKR = survDP(dzKR, mi, Wc, 'kr' + d); }
      const vB = evalKick(dzK, DK), vR = evalKick(dzKR, DKR);
      kicks.push({ a: d + 1, dz: dzK, vB, lvl: (vB >= dzK.H && vR >= dzKR.H) ? 2 : (vB >= dzK.H ? 1 : 0) });
    }
  }

  // ---------- 击杀 / 施压 ----------
  let killAction = null, pressure = false;
  for (const e of enemies) {
    if (over(22)) break;
    const dist = man(e, me);
    const emi = e.moveInterval || [4, 3, 2][e.speed] || 4;
    const ew0 = e.cooldown | 0, eWc = Math.max(emi, ew0 + 1), ec = e.y * w + e.x;
    const survIn = (dz, key) => { const D = survDP(dz, emi, eWc, key); return { D, ok: D[ec * eWc + ew0] >= dz.H }; };
    let baseRes = null;
    const getBase = () => baseRes || (baseRes = survIn(dzB, 'EB'));
    if (canBomb && lvl[5] >= 1 && dist <= me.range + 4) {
      const r = survIn(dzM, 'EM');
      if (!r.ok) {
        if (getBase().ok) { killAction = 'bomb'; break; }
      } else if (lvl[5] >= needBombLvl && dist <= me.range + 2) {
        const sm = spaceCount(dzM, r.D, emi, eWc, ec, ew0, 0);
        if (sm <= 2) {
          const b = getBase();
          if (b.ok) {
            const sb = spaceCount(dzB, b.D, emi, eWc, ec, ew0, 0);
            if (sb > sm + 1) pressure = true;
          }
        }
      }
    }
    for (const k of kicks) {
      if (k.lvl < 1 || dist > 12 || over(26)) continue;
      const r = survIn(k.dz, 'EK');
      if (!r.ok && getBase().ok) { killAction = NAMES[k.a - 1]; break; }
    }
    if (killAction) break;
  }
  if (killAction) return killAction;
  if (pressure && bombSpace() >= minSpace) return 'bomb';

  // ---------- 走投无路：尽量多活几回合（包括踢炸弹） ----------
  const startB = DB[c0 * Wc + w0] >= dzB.H;
  const startR = DR[c0 * Wc + w0] >= dzR.H;
  const anySafeAct = lvl[0] >= 1 || lvl[1] >= 1 || lvl[2] >= 1 || lvl[3] >= 1 || lvl[4] >= 1;
  if (!startB || !anySafeAct) {
    let bestName = 'stay', bv = -9, br = -9;
    for (let a = 0; a < 5; a++) {
      const v = vBa[a];
      if (v < 0) continue;
      const r = vRa[a];
      if (v > bv || (v === bv && r > br)) { bv = v; br = r; bestName = a === 0 ? 'stay' : NAMES[a - 1]; }
    }
    for (const k of kicks) {
      const v = k.vB >= k.dz.H ? 999 : k.vB;
      if (v > bv) { bv = v; br = -9; bestName = NAMES[k.a - 1]; }
    }
    if (canBomb && lvl[5] >= 1 && bv < 999) return 'bomb';
    return bestName;
  }
  let dzF, DF, needLvl;
  if (startR) { dzF = dzR; DF = DR; needLvl = 2; }
  else { dzF = dzB; DF = DB; needLvl = 1; }
  let stayOk0 = lvl[0] >= needLvl;
  if (needLvl === 2 && !(lvl[0] >= 2 || lvl[1] >= 2 || lvl[2] >= 2 || lvl[3] >= 2 || lvl[4] >= 2)) {
    dzF = dzB; DF = DB; needLvl = 1; stayOk0 = lvl[0] >= 1;
  }

  function lastDangerAt(c) {
    for (let t = dzB.H; t >= 1; t--) if (dzB.lethal[t * n + c]) return t;
    return 0;
  }
  function fallback() {
    let maxL = -1;
    for (let a = 0; a < 5; a++) if (lvl[a] > maxL) maxL = lvl[a];
    let kickBest = null;
    for (const k of kicks) if (k.lvl > maxL) { maxL = k.lvl; kickBest = k; }
    if (kickBest) return NAMES[kickBest.a - 1];
    if (lastDangerAt(c0) > 0) for (let a = 1; a < 5; a++) if (lvl[a] === maxL) return NAMES[a - 1];
    if (lvl[0] === maxL) return 'stay';
    for (let a = 1; a < 5; a++) if (lvl[a] === maxL) return NAMES[a - 1];
    return 'stay';
  }
  if (over(32)) return fallback();

  const lastL = new Int16Array(n);
  for (let t = 1; t <= dzF.H; t++) { const o = t * n; for (let c = 0; c < n; c++) if (dzF.lethal[o + c]) lastL[c] = t; }

  // ---------- 按时间展开的前向 BFS ----------
  function forward(dz, D) {
    const H = dz.H, L = dz.lethal, B = dz.block, bg = dz.boxGone;
    const arrive = buf('FA', Int16Array, n); arrive.fill(-1, 0, n);
    const first = buf('FF', Int8Array, n); first.fill(-1, 0, n);
    const total = (H + 1) * n * Wc;
    const vis = buf('FV', Uint8Array, total); vis.fill(0, 0, total);
    const visL = buf('FVL', Uint8Array, n * Wc); visL.fill(0, 0, n * Wc);
    const cap = total + n * Wc + 16;
    const qt = buf('FQt', Int16Array, cap), qc = buf('FQc', Int16Array, cap);
    const qw = buf('FQw', Int8Array, cap), qf = buf('FQf', Int8Array, cap);
    let head = 0, tail = 1, goalFirst = -1;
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
        if (goalFirst < 0 && lastL[q] <= t1 && doomAt[q] > t1 + 12) goalFirst = nf;
        if (arrive[q] < 0) { arrive[q] = t1; first[q] = nf; }
        qt[tail] = t1; qc[tail] = q; qw[tail] = nw; qf[tail] = nf; tail++;
      }
    }
    first[c0] = stayOk0 ? 0 : -1;
    return { arrive, first, goalFirst };
  }
  const fwd = forward(dzF, DF);

  // ---------- 逃生优先：脚下之后会着火（或很快落墙）就马上走 ----------
  if (lastDangerAt(c0) > 0 || doomAt[c0] <= 30) {
    const a = fwd.goalFirst;
    if (a >= 0 && lvl[a] >= needLvl && (a !== 0 || lastDangerAt(c0) > 0)) {
      MEM.lastTarget = -1;
      return a === 0 ? 'stay' : NAMES[a - 1];
    }
  }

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

  const qeVis = new Uint8Array(n);
  function quickEscape(c, blastSet) {
    const K = Math.max(2, Math.min(6, Math.floor(20 / mi)));
    qeVis.fill(0);
    qeVis[c] = 1;
    let frontier = [c];
    for (let depth = 0; depth <= K && frontier.length; depth++) {
      const nxt = [];
      for (const p of frontier) {
        if (depth >= 1 && !blastSet.has(p) && !anyL[p] && doomAt[p] > 60) return true;
        for (let d = 0; d < 4; d++) {
          const q = nbr[p * 4 + d];
          if (q < 0 || qeVis[q]) continue;
          if (box[q] && dzB.boxGone[q] > 30000) continue;
          if (bombIdx[q] >= 0) continue;
          qeVis[q] = 1;
          nxt.push(q);
        }
      }
      frontier = nxt;
    }
    return false;
  }

  function reach2(c) {
    let cnt = 0;
    const seen = new Set([c]);
    let fr = [c];
    for (let d1 = 0; d1 < 2; d1++) {
      const nx = [];
      for (const p of fr) for (let d = 0; d < 4; d++) {
        const q = nbr[p * 4 + d];
        if (q < 0 || seen.has(q) || box[q] || bombIdx[q] >= 0) continue;
        seen.add(q); nx.push(q); cnt++;
      }
      fr = nx;
    }
    return cnt;
  }

  // ---------- 目标打分 ----------
  const ad = S.airdrop && S.airdrop.next;
  const adc = ad ? ad.y * w + ad.x : -1;
  const shrinkPull = !arena && S.tick >= 360;
  const pullW = S.tick >= 440 ? 9 : 5;
  const hunting = boxCount <= 6 || S.tick >= 300;
  const enemyBombVal = arena ? 0 : (hunting || S.tick >= 420 ? 25 : 14);
  // 缩圈前进不了内圈：炸箱子开路
  let innerReachable = true;
  if (shrinkPull && ringOf(c0) < 5) {
    innerReachable = false;
    for (let c = 0; c < n; c++) if (fwd.arrive[c] >= 0 && ringOf(c) >= 5) { innerReachable = true; break; }
  }
  const scores = new Float64Array(n);
  const isBombSpot = new Uint8Array(n);
  let best = -1, bestScore = 0;

  for (let c = 0; c < n; c++) {
    const at = fwd.arrive[c];
    if (at < 0) continue;
    if (c !== c0 && fwd.first[c] < 0) continue;
    if (doomAt[c] <= at + 25) continue;
    if (over(40)) break;
    const x = c % w, y = (c / w) | 0;
    let val = 0, waitVal = 0, bombSpot = false;
    if (c !== c0 && itemAt[c]) val += itemVal(itemAt[c]);
    if (ad && c === adc && at <= ad.in + 1 && ad.in - at <= 20) waitVal += itemVal(ad.type) + 10;
    const badUntil = MEM.bad.get(c) || -1;
    if (badUntil <= S.tick && bombIdx[c] < 0 && (c !== c0 || canBomb)) {
      const bi = blastInfo(c);
      let bv = bi.boxes * 10 + bi.en * enemyBombVal - bi.burn;
      if (!innerReachable && bi.boxes > 0) bv = bv * 2 + 15;
      if (bv > 0) {
        let ok;
        if (c === c0) {
          ok = lvl[5] >= needBombLvl && bombSpace() >= minSpace;
          if (!ok) MEM.bad.set(c, S.tick + 20);
        } else ok = quickEscape(c, bi.set);
        if (ok) { val += bv; bombSpot = true; }
      }
    }
    if (hunting && !arena) for (const e of enemies) {
      const d = Math.abs(e.x - x) + Math.abs(e.y - y);
      waitVal += Math.max(0, 7 - d) * 1.5;
    }
    if (arena) {
      waitVal += 4 + reach2(c) * 2.5 - (anyL[c] ? 8 : 0) - (lastL[c] > 0 ? 4 : 0);
      for (const e of enemies) if (e.x === x || e.y === y) waitVal -= 2;
    } else if (shrinkPull) {
      waitVal += Math.min(ringOf(c), 5) * pullW;
    }
    if (c === c0 && !stayOk0) waitVal = 0;
    const tot = val + waitVal;
    if (tot <= 0) continue;
    const sc = tot / (1 + at / 12);
    scores[c] = sc;
    isBombSpot[c] = bombSpot ? 1 : 0;
    if (sc > bestScore) { bestScore = sc; best = c; }
  }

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
  return fallback();
}
