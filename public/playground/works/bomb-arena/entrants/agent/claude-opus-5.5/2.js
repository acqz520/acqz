// 策略概要：
// 1. 前向模拟所有已知炸弹（含滑动、连锁、箱子被炸开、缩圈落墙），得到未来每个回合每格是否致命、是否可走。
// 2. 反向 DP 算出「从 (回合, 格子, 冷却) 出发最多能活到第几回合」，活满视野才算安全。
// 3. 悲观情景：假设每个敌人这回合就在脚下放炸弹，也要有退路。
// 4. 目标价值场：道具、空投、能炸到箱子的位置、能炸到敌人的位置；在安全的时空图里做 BFS，选「价值 - 到达时间」最大的路线。
// 5. 放炸弹作为一个候选动作：价值 = 新炸掉的箱子 + 对敌人的威胁（敌人在模拟里无路可逃 = 击杀），再加上放完之后的最佳路线。
const BOT = { name: 'Opus炸弹手', author: 'Claude Opus 5.5' };

const HZ = 31;
const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
let W = 15, H = 13, N = 195;
let grid0 = null;
let blacklist = new Map(); // cell -> expire tick
let stuckCell = -1, stuckCount = 0;
let survPool = [], survIdx = 0, simPool = [], simIdx = 0;
let visArr = null, visGen = 0;
let T0 = 0;
function newVis() {
  const sz = (HZ + 1) * N * 4;
  if (!visArr || visArr.length !== sz || visGen > 2e9) { visArr = new Int32Array(sz); visGen = 0; }
  return ++visGen;
}

let warmTurns = 0;
function decide(state) {
  const start = Date.now();
  let act = 'stay';
  try {
    act = think(state);
  } catch (e) {
    act = 'stay';
  }
  if (warmTurns < 40 && Date.now() - start < 8) {
    warmTurns++;
    try { warmup(state, start); } catch (e) { /* ignore */ }
  }
  return act;
}

// 第一回合用剩余时间预热 JIT：在各种随机局面上跑几遍，减少对局中途的编译卡顿
function warmup(real, start) {
  const saveBl = blacklist, saveSc = stuckCell, saveCnt = stuckCount;
  blacklist = new Map();
  const w = real.width, h = real.height;
  const dirs = ['up', 'down', 'left', 'right'];
  const ri = (n) => Math.floor(Math.random() * n);
  let it = 0;
  while (Date.now() - start < 18 && it < 12) {
    it++;
    const ring = ri(4);
    const grid = [];
    const free = [];
    for (let y = 0; y < h; y++) {
      let row = '';
      for (let x = 0; x < w; x++) {
        let c = real.grid[y][x] === '#' ? '#' : '.';
        if (c === '.' && (x <= ring || x >= w - 1 - ring || y <= ring || y >= h - 1 - ring) && ring > 0) c = '#';
        if (c === '.' && Math.random() < 0.25) c = '+';
        if (c === '.') free.push([x, y]);
        row += c;
      }
      grid.push(row);
    }
    if (free.length < 6) continue;
    const pick = () => free[ri(free.length)];
    const players = [0, 1, 2, 3].map((id) => {
      const [x, y] = pick();
      const sp = ri(3);
      return { id, x, y, alive: id === 0 || Math.random() < 0.85, bombLimit: 1 + ri(6), bombsPlaced: ri(2), range: 2 + ri(5), speed: sp, moveInterval: [4, 3, 2][sp], cooldown: ri([4, 3, 2][sp]), kick: Math.random() < 0.5, pierce: Math.random() < 0.4 };
    });
    const bombs = [];
    for (let i = ri(10); i > 0; i--) {
      const [x, y] = pick();
      if (bombs.some((b) => b.x === x && b.y === y)) continue;
      bombs.push({ x, y, owner: ri(5) - 1, timer: 1 + ri(24), range: 2 + ri(5), pierce: Math.random() < 0.3, slide: Math.random() < 0.15 ? dirs[ri(4)] : null });
    }
    const flames = [];
    for (let i = ri(6); i > 0; i--) { const [x, y] = pick(); flames.push({ x, y, timer: 1 + ri(5) }); }
    const items = [];
    for (let i = ri(5); i > 0; i--) { const [x, y] = pick(); items.push({ x, y, type: ['bomb', 'fire', 'speed', 'kick', 'pierce'][ri(5)] }); }
    const next = [];
    for (let i = 0; i < 12; i++) { const [x, y] = pick(); next.push({ x, y, tick: 480, in: 1 + i * 8 }); }
    const st = {
      tick: ri(900), me: 0, width: w, height: h, grid, players, bombs, flames, items,
      airdrop: { next: Math.random() < 0.3 ? { tick: 180, x: 7, y: 6, type: 'kick', in: 1 + ri(45) } : null, ticks: [180, 280, 380] },
      suddenDeath: { startTick: 480, every: 8, next: Math.random() < 0.5 ? next : [], rainStartTick: 701, rainEvery: 5 },
      rules: real.rules,
    };
    try { think(st); } catch (e) { /* ignore */ }
  }
  blacklist = saveBl; stuckCell = saveSc; stuckCount = saveCnt;
}

function think(state) {
  T0 = Date.now();
  W = state.width; H = state.height; N = W * H;
  survIdx = 0; simIdx = 0;
  grid0 = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = state.grid[y][x];
    grid0[y * W + x] = c === '#' ? 1 : c === '+' ? 2 : 0;
  }
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const myCell = me.y * W + me.x;
  const mi = me.moveInterval;
  const enemies = state.players.filter((p) => p.id !== state.me && p.alive);

  // 缩圈：相对回合 -> 落墙格子
  const sdAt = new Map();
  const sdIn = new Int16Array(N).fill(9999);
  if (state.suddenDeath && state.suddenDeath.next) {
    for (const s of state.suddenDeath.next) {
      const c = s.y * W + s.x;
      sdIn[c] = Math.min(sdIn[c], s.in);
      if (s.in >= 1 && s.in <= HZ) {
        if (!sdAt.has(s.in)) sdAt.set(s.in, []);
        sdAt.get(s.in).push(c);
      }
    }
  }
  const playerCell = new Uint8Array(N);
  for (const p of state.players) if (p.alive) playerCell[p.y * W + p.x] = 1;
  const ctx = { state, sdAt, playerCell };

  const baseBombs = state.bombs.map((b) => ({ ...b }));
  const bombAtMe = state.bombs.some((b) => b.x === me.x && b.y === me.y);
  const canBomb = !bombAtMe && me.bombsPlaced < me.bombLimit;
  const myBomb = { x: me.x, y: me.y, owner: me.id, timer: 24, range: me.range, pierce: me.pierce, slide: null };

  // 悲观：敌人这回合在脚下放炸弹
  const pessExtra = [];
  const canSoon = (e) => e.bombsPlaced < e.bombLimit || state.bombs.some((b) => b.owner === e.id && b.timer <= 3);
  for (const e of enemies) {
    if (!canSoon(e)) continue;
    if (state.bombs.some((b) => b.x === e.x && b.y === e.y)) continue;
    if (Math.abs(e.x - me.x) + Math.abs(e.y - me.y) > 9) continue;
    pessExtra.push({ x: e.x, y: e.y, owner: e.id, timer: 24, range: e.range, pierce: e.pierce, slide: null });
  }

  // 近身的敌人：假设他走一步再放炸弹（每个邻格一个情景）
  const nbScen = [];
  const near = enemies
    .filter((e) => canSoon(e) && Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= 3)
    .sort((a, b) => (Math.abs(a.x - me.x) + Math.abs(a.y - me.y)) - (Math.abs(b.x - me.x) + Math.abs(b.y - me.y)))
    .slice(0, 2);
  for (const e of near) {
    const cells = [];
    for (const [, dx, dy] of DIRS) cells.push([e.x + dx, e.y + dy]);
    for (const [x, y] of cells) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (grid0[y * W + x] !== 0) continue;
      if (state.bombs.some((b) => b.x === x && b.y === y)) continue;
      if (Math.abs(x - me.x) + Math.abs(y - me.y) > 3) continue;
      nbScen.push({ x, y, owner: e.id, timer: 25, range: e.range, pierce: e.pierce, slide: null });
    }
  }
  const scenSurv = (bombs, cx) => {
    const out = [];
    for (const sb of nbScen) {
      if (Date.now() - T0 > 11) break;
      if (bombs.some((b) => b.x === sb.x && b.y === sb.y)) continue;
      out.push(survDP(simulate(bombs.concat([sb]), cx), mi));
    }
    return out;
  };

  const S0 = simulate(baseBombs, ctx);
  const surv0 = survDP(S0, mi);
  const SP = pessExtra.length ? simulate(baseBombs.concat(pessExtra), ctx) : S0;
  const survP = pessExtra.length ? survDP(SP, mi) : surv0;
  const scen0 = scenSurv(baseBombs, ctx);

  let S1 = null, surv1 = null, survP1 = null, bombValue = 0, killBonus = 0;
  if (canBomb) {
    S1 = simulate(baseBombs.concat([myBomb]), ctx);
    surv1 = survDP(S1, mi);
    const pe1 = pessExtra.filter((b) => !(b.x === me.x && b.y === me.y));
    const SP1 = pe1.length ? simulate(baseBombs.concat([myBomb], pe1), ctx) : S1;
    survP1 = pe1.length ? survDP(SP1, mi) : surv1;
    var scen1 = scenSurv(baseBombs.concat([myBomb]), ctx);
    // 新炸掉的箱子
    let nb = 0;
    for (let i = 0; i < N; i++) if (S1.boxBurn[i] && !S0.boxBurn[i]) nb++;
    // 新烧掉的可见道具（扣分）
    let lostItems = 0;
    for (const it of state.items) {
      const c = it.y * W + it.x;
      if (S1.expl[c] && !S0.expl[c]) lostItems++;
    }
    const bl = blacklist.get(myCell);
    const boxW = bl && bl > state.tick ? 0 : boxWorth(state);
    bombValue = nb * boxW - lostItems * 25 - (state.tick >= 600 ? 15 : 0);
    killBonus = threatValue(S1);
    bombValue += killBonus;
  }

  function threatValue(S1) {
    let total = 0;
    for (const e of enemies) {
      const ec = e.y * W + e.x;
      let threatened = false;
      for (let t = 1; t <= HZ; t++) if (S1.danger[t * N + ec] && !S0.danger[t * N + ec]) { threatened = true; break; }
      if (!threatened) continue;
      const late = state.tick >= 560;
      if (Date.now() - T0 > 20) { total += late ? 0 : 6; continue; }
      const emi = e.moveInterval;
      if (!S0.esCache) S0.esCache = {};
      const es0 = S0.esCache[emi] || (S0.esCache[emi] = survDP(S0, emi));
      const es1 = survDP(S1, emi);
      const ecd = Math.min(3, e.cooldown);
      const before = es0[ec * 4 + ecd];
      const after = es1[ec * 4 + ecd];
      if (before >= HZ && after < HZ) {
        total += e.kick ? 150 : 400;
      } else if (after >= HZ) {
        // 逃生空间缩小
        const m0 = mobility(es0, S0, ec, ecd, emi);
        const m1 = mobility(es1, S1, ec, ecd, emi);
        let v = 6;
        if (m1 <= 2) v += 60; else if (m1 <= 4) v += 30; else if (m1 <= 8) v += 12;
        if (m0 > 0 && m1 < m0 * 0.5) v += 15;
        if (late && v < 60) v = 0;
        total += v;
      }
    }
    return total;
  }

  const avail = me.bombLimit - me.bombsPlaced;
  const P0 = valueField(S0, me, enemies, avail, state, sdIn);
  const P1 = canBomb ? valueField(S1, me, enemies, avail - 1, state, sdIn) : null;

  // 候选动作
  const cands = [];
  const cd0 = Math.min(3, me.cooldown);
  const cdN = cd0 > 0 ? cd0 - 1 : 0;
  const anySlide = baseBombs.some((b) => b.slide);
  cands.push({ a: 'stay', cell: myCell, cd: cdN, S: S0, surv: surv0, survP, P: P0, bonus: 0, scen: scen0 });
  if (cd0 === 0) {
    for (const [name, dx, dy] of DIRS) {
      const nx = me.x + dx, ny = me.y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const c = ny * W + nx;
      if (S0.blocked[1 * N + c]) {
        // 踢炸弹
        if (!me.kick || Date.now() - T0 > 18) continue;
        const kb = baseBombs.find((b) => b.x === nx && b.y === ny);
        if (!kb || kb.slide) continue;
        const fx = nx + dx, fy = ny + dy;
        if (fx < 0 || fy < 0 || fx >= W || fy >= H) continue;
        const fc = fy * W + fx;
        if (grid0[fc] !== 0 || playerCell[fc] || baseBombs.some((b) => b.x === fx && b.y === fy)) continue;
        const kbombs = baseBombs.map((b) => (b === kb ? { ...b, slide: name } : b));
        const SK = simulate(kbombs, ctx);
        const survK = survDP(SK, mi);
        let survKP = survK;
        if (pessExtra.length) survKP = survDP(simulate(kbombs.concat(pessExtra), ctx), mi);
        const PK = valueField(SK, me, enemies, avail, state, sdIn);
        cands.push({ a: name, cell: myCell, cd: mi - 1, S: SK, surv: survK, survP: survKP, P: PK, bonus: threatValue(SK) - 3, scen: [] });
        continue;
      }
      if (anySlide && Date.now() - T0 < 22) {
        // 滑动的炸弹会被活人挡住：按我走到新格子的位置重新模拟
        const pc2 = playerCell.slice();
        pc2[myCell] = state.players.some((p) => p.alive && p.id !== me.id && p.x === me.x && p.y === me.y) ? 1 : 0;
        pc2[c] = 1;
        const cx2 = { state, sdAt, playerCell: pc2 };
        const SM = simulate(baseBombs, cx2);
        const survM = survDP(SM, mi);
        const survMP = pessExtra.length ? survDP(simulate(baseBombs.concat(pessExtra), cx2), mi) : survM;
        cands.push({ a: name, cell: c, cd: mi - 1, S: SM, surv: survM, survP: survMP, P: P0, bonus: 0, scen: [] });
        continue;
      }
      cands.push({ a: name, cell: c, cd: mi - 1, S: S0, surv: surv0, survP, P: P0, bonus: 0, scen: scen0 });
    }
  }
  if (canBomb) cands.push({ a: 'bomb', cell: myCell, cd: cdN, S: S1, surv: surv1, survP: survP1, P: P1, bonus: bombValue, scen: scen1 });

  for (const c of cands) {
    c.mcd = Math.min(3, mi - 1);
    const k = (1 * N + c.cell) * 4 + c.cd;
    c.alive = !c.S.danger[1 * N + c.cell];
    c.sb = c.alive ? c.surv[k] : 0;
    c.sp = c.alive ? c.survP[k] : 0;
    c.fails = 0;
    if (c.alive) for (const sv of c.scen) if (sv[k] < HZ) c.fails++;
    c.score = c.sb >= HZ ? bestRoute(c) + c.bonus - 28 * c.fails : -1e9;
  }
  let pool = cands.filter((c) => c.sp >= HZ && c.sb >= HZ);
  if (!pool.length) pool = cands.filter((c) => c.sb >= HZ);
  let best = null;
  if (pool.length) {
    for (const c of pool) if (!best || c.score > best.score + 1e-9) best = c;
  } else {
    // 没有完全安全的：选活得最久的，悲观生存时间作次序
    for (const c of cands) if (!best || c.sb > best.sb || (c.sb === best.sb && c.sp > best.sp)) best = c;
  }

  // 卡住检测：一直站着想炸却不能炸
  if (best.a === 'stay' && P0.goal[myCell] > 0 && avail > 0) {
    if (stuckCell === myCell) stuckCount++; else { stuckCell = myCell; stuckCount = 1; }
    if (stuckCount > 10) { blacklist.set(myCell, state.tick + 60); stuckCount = 0; }
  } else if (best.a !== 'stay') {
    stuckCount = 0;
  }
  return best.a;
}

function boxWorth(state) {
  return state.tick < 300 ? 30 : 18;
}

// 前向模拟已知炸弹
function simulate(bombsIn, ctx) {
  const { state, sdAt } = ctx;
  const pc = ctx.playerCell;
  const g = grid0.slice();
  const bombs = bombsIn.map((b) => ({ c: b.y * W + b.x, timer: b.timer, range: b.range, pierce: b.pierce, slide: b.slide, alive: true }));
  const flameUntil = new Int16Array(N);
  for (const f of state.flames) {
    const c = f.y * W + f.x;
    if (f.timer > flameUntil[c]) flameUntil[c] = f.timer;
  }
  if (!simPool[simIdx] || simPool[simIdx].danger.length !== (HZ + 1) * N) simPool[simIdx] = { danger: new Uint8Array((HZ + 1) * N), blocked: new Uint8Array((HZ + 1) * N) };
  const { danger, blocked } = simPool[simIdx++];
  const boxBurn = new Int16Array(N);
  const expl = new Int16Array(N);
  const sdDone = new Uint8Array(N);
  const bombAt = (c) => {
    for (const b of bombs) if (b.alive && b.c === c) return b;
    return null;
  };
  const step = { up: -W, down: W, left: -1, right: 1 };
  for (let k = 1; k <= HZ; k++) {
    const base = k * N;
    for (let i = 0; i < N; i++) blocked[base + i] = g[i] !== 0 ? 1 : 0;
    for (const b of bombs) if (b.alive) blocked[base + b.c] = 1;
    // 滑动
    for (const b of bombs) {
      if (!b.alive || !b.slide) continue;
      const d = step[b.slide];
      const n1 = b.c + d;
      if (g[n1] !== 0 || bombAt(n1) || pc[n1]) { b.slide = null; continue; }
      b.c = n1;
      const n2 = n1 + d;
      if (g[n2] !== 0 || bombAt(n2) || pc[n2]) b.slide = null;
    }
    // 倒计时
    const queue = [];
    for (const b of bombs) {
      if (!b.alive) continue;
      b.timer--;
      if (b.timer <= 0) queue.push(b);
    }
    const toRemove = [];
    const burn = (c) => {
      if (flameUntil[c] < k + 4) flameUntil[c] = k + 4;
      if (!expl[c]) expl[c] = k;
    };
    while (queue.length) {
      const b = queue.pop();
      if (!b.alive) continue;
      b.alive = false;
      burn(b.c);
      for (const [, dx, dy] of DIRS) {
        let x = b.c % W, y = (b.c / W) | 0;
        for (let s = 1; s <= b.range; s++) {
          x += dx; y += dy;
          if (x < 0 || y < 0 || x >= W || y >= H) break;
          const c = y * W + x;
          if (g[c] === 1) break;
          burn(c);
          if (g[c] === 2) {
            toRemove.push(c);
            if (!b.pierce) break;
            continue;
          }
          const ob = bombAt(c);
          if (ob) { queue.push(ob); break; }
        }
      }
    }
    for (const c of toRemove) { if (g[c] === 2) g[c] = 0; if (!boxBurn[c]) boxBurn[c] = k; }
    const sd = sdAt.get(k);
    if (sd) for (const c of sd) {
      g[c] = 1; sdDone[c] = 1;
      for (const b of bombs) if (b.alive && b.c === c) b.alive = false;
    }
    for (let i = 0; i < N; i++) danger[base + i] = (flameUntil[i] >= k || sdDone[i]) ? 1 : 0;
  }
  return { danger, blocked, boxBurn, expl, gFinal: g };
}

// 反向 DP：surv[(t*N+cell)*4+cd] = 从该状态出发最多活到第几回合
function survDP(S, mi) {
  if (!survPool[survIdx] || survPool[survIdx].length !== (HZ + 1) * N * 4) survPool[survIdx] = new Int16Array((HZ + 1) * N * 4);
  const surv = survPool[survIdx++];
  const { danger, blocked } = S;
  const mcd = Math.min(3, mi - 1);
  for (let i = 0; i < N * 4; i++) surv[HZ * N * 4 + i] = HZ;
  for (let t = HZ - 1; t >= 0; t--) {
    const nb = (t + 1) * N;
    const cur = t * N * 4, nxt = (t + 1) * N * 4;
    for (let i = 0; i < N; i++) {
      if (grid0[i] === 1) continue;
      const stayOk = !danger[nb + i];
      let mv = t;
      for (const d of [-W, W, -1, 1]) {
        const j = i + d;
        if (j < 0 || j >= N) continue;
        if (blocked[nb + j] || danger[nb + j]) continue;
        const v = surv[nxt + j * 4 + mcd];
        if (v > mv) mv = v;
      }
      for (let cd = 0; cd < 4; cd++) {
        let best = t;
        if (stayOk) {
          const v = surv[nxt + i * 4 + (cd > 0 ? cd - 1 : 0)];
          if (v > best) best = v;
        }
        if (cd === 0 && mv > best) best = mv;
        surv[cur + i * 4 + cd] = best;
      }
    }
  }
  return surv;
}

// 敌人在安全路径下能到达的不同格子数
function mobility(surv, S, cell, cd, mi) {
  if (surv[(0 * N + cell) * 4 + cd] < HZ) return 0;
  const mcd = Math.min(3, mi - 1);
  const seen = new Uint8Array(N);
  let layer = [[cell, cd]];
  let count = 0;
  const gen = newVis(), vis = visArr;
  for (let t = 0; t < HZ && layer.length; t++) {
    const next = [];
    for (const [c, k] of layer) {
      if (!seen[c]) { seen[c] = 1; count++; }
      const opts = [[c, k > 0 ? k - 1 : 0]];
      if (k === 0) for (const d of [-W, W, -1, 1]) {
        const j = c + d;
        if (j < 0 || j >= N || S.blocked[(t + 1) * N + j]) continue;
        opts.push([j, mcd]);
      }
      for (const [j, k2] of opts) {
        const id = ((t + 1) * N + j) * 4 + k2;
        if (vis[id] === gen || S.danger[(t + 1) * N + j] || surv[id] < HZ) continue;
        vis[id] = gen;
        next.push([j, k2]);
      }
    }
    layer = next;
    if (count > 30) break;
  }
  return count;
}

function itemValue(type, me) {
  switch (type) {
    case 'bomb': return me.bombLimit >= 8 ? 0 : me.bombLimit < 3 ? 90 : me.bombLimit < 5 ? 60 : 25;
    case 'fire': return me.range >= 8 ? 0 : me.range < 4 ? 80 : me.range < 6 ? 45 : 15;
    case 'speed': return me.speed === 0 ? 130 : me.speed === 1 ? 100 : 0;
    case 'kick': return me.kick ? 0 : 55;
    case 'pierce': return me.pierce ? 0 : 55;
  }
  return 10;
}

// 目标价值场
function valueField(S, me, enemies, avail, state, sdIn) {
  const g = new Uint8Array(N);
  for (let i = 0; i < N; i++) g[i] = grid0[i] === 2 && S.boxBurn[i] ? 0 : grid0[i];
  const goal = new Float32Array(N);
  const mi = me.moveInterval;
  // 道具
  for (const it of state.items) {
    const c = it.y * W + it.x;
    if (S.expl[c]) continue;
    goal[c] = Math.max(goal[c], itemValue(it.type, me));
  }
  // 空投
  const ad = state.airdrop && state.airdrop.next;
  if (ad && ad.in <= 70) {
    const c = ad.y * W + ad.x;
    goal[c] = Math.max(goal[c], itemValue(ad.type, me) + 15);
  }
  // 能炸箱子的位置
  let boxesLeft = 0;
  for (let i = 0; i < N; i++) if (g[i] === 2) boxesLeft++;
  const bw = boxWorth(state) * (avail > 0 ? 1 : 0.5);
  const bombCell = new Uint8Array(N);
  for (const b of state.bombs) bombCell[b.y * W + b.x] = 1;
  for (let i = 0; i < N; i++) {
    if (g[i] !== 0 || bombCell[i]) continue;
    const bl = blacklist.get(i);
    if (bl && bl > state.tick) continue;
    let cnt = 0;
    for (const [, dx, dy] of DIRS) {
      let x = i % W, y = (i / W) | 0;
      for (let s = 1; s <= me.range; s++) {
        x += dx; y += dy;
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        const c = y * W + x;
        if (g[c] === 1) break;
        if (g[c] === 2) { cnt++; if (!me.pierce) break; }
      }
    }
    if (cnt) goal[i] = Math.max(goal[i], cnt * bw);
  }
  // 追击：能把火打到敌人身上的位置
  const hunt = (boxesLeft < 8 || state.tick > 260) ? 45 : 18;
  if (avail > 0) for (const e of enemies) {
    const ec = e.y * W + e.x;
    for (const [, dx, dy] of DIRS) {
      let x = e.x, y = e.y;
      for (let s = 1; s <= Math.min(me.range, 4); s++) {
        x += dx; y += dy;
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        const c = y * W + x;
        if (g[c] !== 0) break;
        const v = hunt - s * 3;
        if (v > goal[c]) goal[c] = v;
      }
    }
    if (hunt > goal[ec]) goal[ec] = Math.max(goal[ec], hunt - 10);
  }
  // 区域项：缩圈、靠中心、开阔
  const lateGame = state.tick > 400;
  const zone = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (g[i] !== 0) continue;
    const x = i % W, y = (i / W) | 0;
    let z = 0;
    if (sdIn[i] < 9999) {
      if (sdIn[i] <= HZ + 24) z -= 80;
      else z -= 10;
    }
    if (lateGame) z -= 1.5 * (Math.max(0, Math.abs(x - 7) - 2) + Math.max(0, Math.abs(y - 6) - 1));
    let open = 0;
    for (const d of [-W, W, -1, 1]) if (g[i + d] === 0) open++;
    z += open * (lateGame ? 1.5 : 0.5);
    zone[i] = z;
  }
  // 传播
  const P = new Float32Array(N);
  for (let i = 0; i < N; i++) P[i] = goal[i] > 0 ? goal[i] + zone[i] : -1e6;
  for (let iter = 0; iter < 60; iter++) {
    let ch = false;
    for (let i = 0; i < N; i++) {
      if (g[i] !== 0) continue;
      for (const d of [-W, W, -1, 1]) {
        const j = i + d;
        if (j < 0 || j >= N || g[j] !== 0) continue;
        const v = P[j] - mi;
        if (v > P[i]) { P[i] = v; ch = true; }
      }
    }
    if (!ch) break;
  }
  for (let i = 0; i < N; i++) {
    if (P[i] < 0) P[i] = 0;
    if (!(goal[i] > 0)) P[i] += zone[i];
  }
  return { P, goal };
}

// 在安全时空图上 BFS，返回最佳「价值 - 时间」
let qA = null, qB = null;
const NB4 = [0, 0, 0, 0];
function bestRoute(c) {
  const { S, surv, P } = c;
  const gen = newVis(), vis = visArr;
  if (!qA || qA.length < N * 4) { qA = new Int32Array(N * 4); qB = new Int32Array(N * 4); }
  let cur = qA, nxt = qB, len = 1;
  cur[0] = c.cell * 4 + c.cd;
  vis[(1 * N + c.cell) * 4 + c.cd] = gen;
  let best = P.P[c.cell] - 1;
  const mcd = c.mcd;
  const PP = P.P, blocked = S.blocked, danger = S.danger;
  NB4[0] = -W; NB4[1] = W; NB4[2] = -1; NB4[3] = 1;
  let t = 1;
  for (; t < HZ && len; t++) {
    if (Date.now() - T0 > 32) break;
    let nlen = 0;
    const nb = (t + 1) * N;
    for (let q = 0; q < len; q++) {
      const s = cur[q];
      const cell = s >> 2, k = s & 3;
      const sc = PP[cell] - t;
      if (sc > best) best = sc;
      // 原地
      let o = cell * 4 + (k > 0 ? k - 1 : 0);
      let id = nb * 4 + o;
      if (vis[id] !== gen && !danger[nb + cell] && surv[id] >= HZ) { vis[id] = gen; nxt[nlen++] = o; }
      if (k === 0) for (let di = 0; di < 4; di++) {
        const j = cell + NB4[di];
        if (j < 0 || j >= N || blocked[nb + j] || danger[nb + j]) continue;
        o = j * 4 + mcd;
        id = nb * 4 + o;
        if (vis[id] === gen || surv[id] < HZ) continue;
        vis[id] = gen;
        nxt[nlen++] = o;
      }
    }
    const tmp = cur; cur = nxt; nxt = tmp; len = nlen;
  }
  for (let q = 0; q < len; q++) {
    const sc = PP[cur[q] >> 2] - t;
    if (sc > best) best = sc;
  }
  return best;
}
