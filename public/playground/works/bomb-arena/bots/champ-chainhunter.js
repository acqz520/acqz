// 冠军 bot：第一轮评测（2026-12-14，规则 v2）里 Claude Opus 5.5 反馈迭代档第 1 份，评分前二。在原稿上做了 v4 适配（见「v4：」注释：护盾、遥控引爆、缩圈时间）；
// 原稿 entrants/feedback/claude-opus-5.5/1.js，成绩见 reports/round1-2026-12-14.md。命令行试跑和正式评测不拿它当参照。
// 炸弹擂台 bot：ChainHunter v4
// 策略：
// 1. 危险图：按连锁规则算每颗炸弹的实际爆炸回合。滑动/被踢的炸弹按「每回合一格」算出随时间变化的位置，
//    连锁判断用的是火焰到达那一刻炸弹所在的格子；先炸掉的箱子让后爆的火焰走更远；缩圈落墙也算进去。
// 2. 每个候选动作（停、四向走、踢炸弹、放炸弹）都在 (格子, 回合, 下次可走回合) 上跑 BFS，看能不能活到已知危险结束。
//    tier1：只看现有炸弹能活；tier2：再假设对手此刻在脚下放炸弹、或立刻踢身边的炸弹，也都能活。
// 3. 风险分：对手走一步后放炸弹、走一步后踢炸弹（含踢进火线引发连锁）这些两步内的威胁，逐个检查会不会把我堵死，
//    同档动作里优先选风险小、退路多、能更早站到「之后一直安全」格子上的动作（不拖到最后一刻才逃）。
// 4. 进攻：放炸弹或踢炸弹后对手无路可逃就立刻做（必杀）；逃生空间很小也放（压迫）。
// 5. 目标：按 价值 - 距离 选格子：道具、空投、炸箱位置、能炸到对手的位置，后期往中央靠、看重机动性。
// 6. 炸弹雨阶段放炸弹更保守；没有安全动作时选活得最久的。有时间预算，接近超时就跳过可选计算。
const BOT = { name: 'ChainHunter', author: 'Claude Opus 5.5' };

let MEM = { lastTick: -1, bad: new Map() };
let BUF_A = null, BUF_B = null;
const BIG = 1000000000;
const NOK = [];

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
  const sdT = (sd && sd.startTick) || 720;                    // v4：几个时间点按缩圈开始的回合推算
  const lateGame = rainPhase || state.tick > sdT - 40;
  const DELAY = (state.rules && state.rules.remoteDelay) || 4;
  const myGuard = me.guard || 0;
  const isMineRemote = (b) => b.remote && b.owner === me.id && b.timer > DELAY;
  const foeRemote = state.bombs.some((b) => b.remote && b.owner !== me.id && b.timer > DELAY);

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

  // ---------- 炸弹列表（含滑动/踢出路径） ----------
  // kicks: [[bombIndex, dir, startTick], ...]
  // press：'foe' 假设对手这回合引爆遥控弹，'me' 假设我这回合引爆
  function makeBombs(myCell, kicks, press) {
    const pl = new Uint8Array(N);
    for (const c of enemyCells) pl[c] = 1;
    pl[myCell] = 1;
    const km = new Map();
    for (const k of kicks) km.set(k[0], k);
    return state.bombs.map((b0, i) => {
      let b = b0;
      if (b0.remote && b0.timer > DELAY && ((press === 'foe' && b0.owner !== me.id) || (press === 'me' && b0.owner === me.id))) b = { ...b0, timer: DELAY };
      const c0 = b.y * W + b.x;
      let dir = null, s = 1;
      const kk = km.get(i);
      if (kk) { dir = kk[1]; s = kk[2]; }
      else if (b.slide) { dir = b.slide; s = 1; }
      const path = [c0];
      if (dir && DV[dir]) {
        const [dx, dy] = DV[dir];
        let x = b.x, y = b.y;
        const maxSteps = Math.max(0, b.timer - s + 1);
        for (let k = 0; k < maxSteps; k++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= HH) break;
          const ni = ny * W + nx;
          if (wall[ni] || box[ni] || origBomb[ni] || pl[ni]) break;
          x = nx; y = ny;
          path.push(ni);
        }
      }
      return { path, s, timer: Math.max(1, b.timer), range: b.range, pierce: !!b.pierce };
    });
  }

  // ---------- 场景：连锁 + 致命表 ----------
  function build(bombs) {
    const n = bombs.length;
    const posAt = (i, t) => {
      const p = bombs[i].path, L = p.length;
      if (L === 1) return p[0];
      let k = t - bombs[i].s + 1;
      if (k < 0) k = 0;
      else if (k > L - 1) k = L - 1;
      return p[k];
    };
    const expl = bombs.map((b) => b.timer);
    const occAt = (t) => {
      const m = new Map();
      for (let k = 0; k < n; k++) {
        if (expl[k] < t) continue;
        const c = posAt(k, t);
        const a = m.get(c);
        if (a) a.push(k); else m.set(c, [k]);
      }
      return m;
    };
    const flameAt = (i, t, occ, boxPresent) => {
      const b = bombs[i];
      const c0 = posAt(i, t);
      const x0 = c0 % W, y0 = (c0 / W) | 0;
      const cells = [c0], hit = [], boxes = [];
      const same = occ.get(c0);
      if (same) for (const j of same) if (j !== i) hit.push(j);
      for (let d = 0; d < 4; d++) {
        for (let k = 1; k <= b.range; k++) {
          const x = x0 + DX[d] * k, y = y0 + DY[d] * k;
          if (x < 0 || y < 0 || x >= W || y >= HH) break;
          const c = y * W + x;
          if (wall[c]) break;
          cells.push(c);
          const pb = occ.get(c);
          if (pb) {
            let any = false;
            for (const j of pb) if (j !== i) { hit.push(j); any = true; }
            if (any) break;
          }
          if (box[c] && boxPresent(c)) {
            boxes.push(c);
            if (!b.pierce) break;
          }
        }
      }
      return { cells, hit, boxes };
    };
    for (let round = 0; round < n + 2; round++) {
      let changed = false;
      const oc = new Map();
      for (let i = 0; i < n; i++) {
        const t = expl[i];
        let occ = oc.get(t);
        if (!occ) { occ = occAt(t); oc.set(t, occ); }
        const f = flameAt(i, t, occ, () => true);
        for (const j of f.hit) if (t < expl[j]) { expl[j] = t; changed = true; }
      }
      if (!changed) break;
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
      const c = posAt(i, expl[i]);
      if (expl[i] > blockUntil[c]) blockUntil[c] = expl[i];
    }
    const order = [...Array(n).keys()].sort((a, b) => expl[a] - expl[b]);
    const boxGone = new Map();
    const oc2 = new Map();
    for (const i of order) {
      const e = expl[i];
      let occ = oc2.get(e);
      if (!occ) { occ = occAt(e); oc2.set(e, occ); }
      const f = flameAt(i, e, occ, (c) => !(boxGone.has(c) && boxGone.get(c) < e));
      for (const c of f.cells) mark(c, e, e + 4);
      for (const c of f.boxes) if (!boxGone.has(c)) boxGone.set(c, e);
    }
    // safeFrom[c]：从这个回合起到视野结束这一格一直不致命
    const safeFrom = new Int32Array(N);
    for (let c = 0; c < N; c++) {
      if (wall[c]) { safeFrom[c] = BIG; continue; }
      if (fallT[c] <= H + 4) { safeFrom[c] = BIG; continue; }
      let s = 0;
      for (let t = H + 1; t >= 1; t--) {
        if (deadly[t * N + c]) { s = t + 1; break; }
      }
      safeFrom[c] = s;
    }
    return { deadly, blockUntil, boxGone, H, expl, safeFrom };
  }

  // ---------- 生存 BFS（复用缓冲区） ----------
  // guard：前 guard 个回合不怕火（破盾后的无敌），缩圈的墙照样算
  function bfs(sc, start, t0, r0, mv, guard = 0) {
    const H = sc.H, dl = sc.deadly, bu = sc.blockUntil, sf = sc.safeFrom;
    if (!BUF_A || BUF_A.length !== N) {
      BUF_A = new Int32Array(N).fill(BIG);
      BUF_B = new Int32Array(N).fill(BIG);
    }
    let cur = BUF_A, nxt = BUF_B;
    cur[start] = r0;
    let list = [start];
    let safeAt = sf[start] <= t0 ? t0 : BIG;
    for (let t = t0; t < H; t++) {
      const t1 = t + 1, base = t1 * N;
      const nl = [];
      for (const c of list) {
        const r = cur[c];
        if ((t1 <= guard || !dl[base + c]) && fallT[c] > t1) {
          if (nxt[c] === BIG) nl.push(c);
          if (r < nxt[c]) nxt[c] = r;
        }
        if (t1 >= r) {
          const rr = t1 + mv;
          for (let d = 0; d < 4; d++) {
            const m = c + OFF[d];
            if (m < 0 || m >= N) continue;
            if (wall[m] || box[m] || bu[m] >= t1 || fallT[m] <= t1 || (t1 > guard && dl[base + m])) continue;
            if (nxt[m] === BIG) nl.push(m);
            if (rr < nxt[m]) nxt[m] = rr;
          }
        }
      }
      for (const c of list) cur[c] = BIG;
      const tmp = cur; cur = nxt; nxt = tmp;
      list = nl;
      if (!list.length) return { ok: false, last: t, flex: 0, safeAt: BIG };
      if (safeAt === BIG) {
        for (const c of list) if (sf[c] <= t1) { safeAt = t1; break; }
      }
    }
    let good = 0;
    for (const c of list) {
      if (fallT[c] > H + 4) good++;
      cur[c] = BIG;
    }
    if (safeAt === BIG) safeAt = H;
    return { ok: good > 0, last: H + (good > 0 ? 1 : 0), flex: good, safeAt };
  }

  // ---------- 假设炸弹与场景缓存 ----------
  const hyp = [];
  const hypAt = new Uint8Array(N);
  for (const e of enemies) {
    const c = e.y * W + e.x;
    if (e.bombsPlaced < e.bombLimit && !origBomb[c]) {
      hyp.push({ path: [c], s: 1, timer: 24, range: e.range, pierce: !!e.pierce });
      hypAt[c] = 1;
    }
  }
  const myBomb = { path: [myC], s: 1, timer: 24, range: me.range, pierce: !!me.pierce };
  const canBomb = me.bombsPlaced < me.bombLimit;
  const validBomb = canBomb && !origBomb[myC];

  const cache = new Map();
  function scen(myCell, kicks, hypOn, mine, extra, press) {
    hypOn = hypOn && (hyp.length > 0 || foeRemote);
    const mc = hasSlide || kicks.length ? myCell : myC;
    let kk = '';
    for (const k of kicks) kk += k[0] + ',' + k[1] + ',' + k[2] + ';';
    const key = mc + '|' + kk + '|' + (hypOn ? 1 : 0) + (mine ? 1 : 0) + '|' + (extra ? extra.key : '') + '|' + (press || '');
    let s = cache.get(key);
    if (s) return s;
    let bombs = makeBombs(mc, kicks, press || (hypOn ? 'foe' : null));
    if (hypOn) bombs = bombs.concat(hyp);
    if (mine) bombs.push(myBomb);
    if (extra) bombs.push(extra.bomb);
    s = build(bombs);
    cache.set(key, s);
    return s;
  }
  const sc0 = scen(myC, NOK, false, false, null);
  const FAIL = { ok: false, last: 0, flex: 0, safeAt: BIG };

  // ---------- 对手威胁 ----------
  const kickNow = [];      // 对手立刻能踢的（计入 tier2）
  const riskThreats = [];  // 两步内的威胁（计入风险分）
  const seenK = new Set();
  for (const e of enemies) {
    const ec = e.y * W + e.x;
    const md = Math.abs(e.x - me.x) + Math.abs(e.y - me.y);
    if (md > 9) continue;
    if (e.kick) {
      const spots = [[ec, e.cooldown + 1]];
      for (let d = 0; d < 4; d++) {
        const nb = ec + OFF[d];
        if (!wall[nb] && !box[nb] && !origBomb[nb] && fallT[nb] > e.cooldown + 2) {
          spots.push([nb, e.cooldown + 1 + e.moveInterval]);
        }
      }
      for (const [p, st] of spots) {
        for (let d = 0; d < 4; d++) {
          const a = p + OFF[d];
          if (a < 0 || a >= N || !origBomb[a]) continue;
          const bi = bombIdxAt.get(a);
          const b = state.bombs[bi];
          if (!b || b.slide) continue;
          if (st > b.timer) continue;
          const b2 = a + OFF[d];
          if (b2 < 0 || b2 >= N || wall[b2] || box[b2] || origBomb[b2]) continue;
          if (playerAt[b2] && b2 !== myC) continue;
          const key = bi + ',' + d + ',' + st;
          if (seenK.has(key)) continue;
          seenK.add(key);
          const th = { kicks: [[bi, DIRN[d], st]] };
          if (p === ec) kickNow.push(th);
          riskThreats.push(th);
        }
      }
    }
    if (e.bombsPlaced < e.bombLimit && md <= 7) {
      for (let d = 0; d < 4; d++) {
        const nb = ec + OFF[d];
        if (wall[nb] || box[nb] || origBomb[nb]) continue;
        riskThreats.push({
          extra: {
            c: nb,
            key: 'x' + nb + '_' + e.id,
            bomb: { path: [nb], s: 1, timer: 25 + e.cooldown, range: e.range, pierce: !!e.pierce },
          },
        });
      }
    }
  }
  if (riskThreats.length > 28) riskThreats.length = 28;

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

  function evalA(act, mode) {
    const hypOn = !!mode.hyp && (hyp.length > 0 || foeRemote);
    const extra = mode.extra || null;
    const kicks = mode.kicks || NOK;
    if (act.kind === 'move') {
      const m = act.cell;
      if ((hypOn && hypAt[m]) || (extra && extra.c === m)) return evalA(STAY, mode);
      const sc = scen(m, kicks, hypOn, false, extra);
      if (sc.deadly[N + m] && myGuard < 1) return FAIL;
      return bfs(sc, m, 1, 1 + mi, mi, myGuard);
    }
    if (act.kind === 'kick') {
      const sc = scen(myC, [[act.kickIdx, act.kickDir, 1]].concat(kicks), hypOn, false, extra);
      if (sc.deadly[N + myC] && myGuard < 1) return FAIL;
      return bfs(sc, myC, 1, 1 + mi, mi, myGuard);
    }
    const sc = scen(myC, kicks, hypOn, act.kind === 'bomb', extra, act.kind === 'detonate' ? 'me' : null);
    if (sc.deadly[N + myC] && myGuard < 1) return FAIL;
    return bfs(sc, myC, 1, Math.max(cd + 1, 2), mi, myGuard);
  }

  function rate(a) {
    a.r0 = evalA(a, {});
    a.safeAt = a.r0.safeAt;
    if (!a.r0.ok) { a.tier = 0; a.flex = 0; a.r1 = FAIL; return; }
    const r1 = hyp.length || foeRemote ? evalA(a, { hyp: true }) : a.r0;
    let ok2 = r1.ok, fl = r1.flex;
    if (ok2 && a.kind !== 'kick') {
      for (const th of kickNow) {
        const r = evalA(a, th);
        if (!r.ok) { ok2 = false; break; }
        if (r.flex < fl) fl = r.flex;
      }
    }
    a.r1 = r1;
    a.tier = ok2 ? 2 : 1;
    a.flex = ok2 ? fl : a.r0.flex;
  }

  function riskOf(a) {
    if (a.risk !== undefined) return a.risk;
    let n = 0;
    if (a.r0 && a.r0.ok) {
      for (const th of riskThreats) {
        if (late(30)) break;
        if (!evalA(a, th).ok) n++;
      }
    }
    a.risk = n;
    return n;
  }

  let bestTier = 0;
  for (const a of acts) {
    rate(a);
    if (a.tier > bestTier) bestTier = a.tier;
  }
  if (validBomb) rate(BOMB);
  else { BOMB.r0 = FAIL; BOMB.r1 = FAIL; BOMB.tier = 0; BOMB.flex = 0; BOMB.safeAt = BIG; }

  // ---------- 辅助 ----------
  // all：不管箱子是不是已经会被场上的炸弹炸掉，都算（算引爆收益用）
  function boxesFrom(c, all) {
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
          if (all || !sc0.boxGone.has(c2)) n++;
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
      case 'shield': return me.shield ? 0 : 14;
      case 'remote': return me.remote ? 0 : 9;
    }
    return 0;
  }

  // ---------- 必杀 / 压迫判断 ----------
  const nearEnemies = enemies.filter(
    (e) => Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= Math.max(me.range, 6) + 6
  );
  const beforeOk = new Map();
  const enemyBefore = (e) => {
    if (!beforeOk.has(e.id)) beforeOk.set(e.id, bfs(sc0, e.y * W + e.x, 0, e.cooldown + 1, e.moveInterval, e.guard || 0).ok);
    return beforeOk.get(e.id);
  };

  let pressure = false, attackLine = false, minAfterFlex = BIG;
  // v4：遥控引爆。按下去我自己还走得掉时：能困死没护盾的对手就按；能逼破护盾、或只剩一点退路也按；
  // 附近没人可困、火线上有箱子就早按早收，腾出炸弹名额
  if (state.bombs.some(isMineRemote) && !late(20)) {
    const DET = { name: 'detonate', kind: 'detonate', cell: myC };
    rate(DET);
    if (DET.tier >= Math.max(1, Math.min(2, bestTier))) {
      const scD = scen(myC, NOK, false, false, null, 'me');
      let lure = false;
      for (const e of nearEnemies) {
        const after = bfs(scD, e.y * W + e.x, 0, e.cooldown + 1, e.moveInterval, e.guard || 0);
        if (enemyBefore(e) && !after.ok) return 'detonate';
        if (enemyBefore(e) && after.flex <= 2) return 'detonate';
        if (state.bombs.some((b) => isMineRemote(b) && Math.abs(b.x - e.x) + Math.abs(b.y - e.y) <= 4)) lure = true;
      }
      let gain = 0;
      state.bombs.forEach((b) => { if (isMineRemote(b)) gain += boxesFrom(b.y * W + b.x, true); });
      if (!lure && gain > 0) return 'detonate';
      if (me.bombsPlaced >= me.bombLimit && !lure) return 'detonate';
    }
  }

  if (!late(25)) {
    let killKick = null;
    for (const a of acts) {
      if (a.kind !== 'kick' || !a.r0.ok) continue;
      const sc = scen(myC, [[a.kickIdx, a.kickDir, 1]], false, false, null);
      for (const e of nearEnemies) {
        if (!enemyBefore(e)) continue;
        if (!e.shield && !bfs(sc, e.y * W + e.x, 0, e.cooldown + 1, e.moveInterval, e.guard || 0).ok) {
          if (!killKick || a.tier > killKick.tier) killKick = a;
        }
      }
    }
    let killBomb = false;
    if (validBomb && BOMB.r0.ok) {
      const scB = scen(myC, NOK, false, true, null);
      for (const e of nearEnemies) {
        const ec = e.y * W + e.x;
        if (hitsCell(myC, ec)) attackLine = true;
        const before = enemyBefore(e);
        const after = bfs(scB, ec, 0, e.cooldown + 1, e.moveInterval, e.guard || 0);
        if (before && !after.ok && !e.shield) killBomb = true;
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
  let desireHere = false;
  if ((bombTierOk && rawBombish) || (bombTierOk && pressure)) {
    const br = late(22) ? 0 : riskOf(BOMB);
    desireHere =
      (pressure && br <= 1) ||
      (br === 0 && !rainPhase && (
        selfBoxes > 0 ||
        (attackLine && (me.bombsPlaced + 1 < me.bombLimit || minAfterFlex <= 6))
      ));
  }
  if (rawBombish && !desireHere) MEM.bad.set(myC, state.tick + 20);

  if (bestTier === 0) {
    let best = STAY, bk = -1;
    for (const a of acts) {
      const k = a.r0.last * 100 + a.r0.flex;
      if (k > bk) { bk = k; best = a; }
    }
    return best.name;
  }

  const safeW = lateGame ? 4 : 2;

  if (late(36)) {
    let best = STAY, bs = -BIG;
    for (const a of acts) {
      if (a.tier !== bestTier) continue;
      const s = a.flex - (a.kind === 'kick' ? 5 : 0) - Math.max(0, a.safeAt - 1) * safeW;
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
    if (state.tick > sdT - 100) {
      const cm = Math.abs(x - 7) + Math.abs(y - 6);
      v += Math.max(0, 8 - cm) * (state.tick > sdT - 30 ? 1.2 : 0.4);
    }
    if (lateGame) {
      // 后期偏好十字路口：开放邻居多的格子；不在未来火线上的格子更好
      let open = 0;
      for (let d = 0; d < 4; d++) {
        const m = c + OFF[d];
        if (!wall[m] && !box[m] && fallT[m] > 20) open++;
      }
      v += open * 0.8;
      if (sc0.safeFrom[c] > 0 && sc0.safeFrom[c] < BIG) v -= 2;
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

  const flexW = lateGame ? 1.0 : 0.3;
  const riskW = 12;
  let bestA = STAY, bs = -BIG;
  const cands = acts.filter((a) => a.tier === bestTier);
  for (const a of cands) {
    const rk = riskThreats.length && !late(30) ? riskOf(a) : 0;
    const s = -tdist[a.cell] * 10 + Math.min(a.flex, 12) * flexW - rk * riskW
      - Math.max(0, a.safeAt - 1) * safeW
      - (a.kind === 'kick' ? 5 : 0) + Math.random() * 0.01;
    if (s > bs) { bs = s; bestA = a; }
  }
  return bestA.name;
}
