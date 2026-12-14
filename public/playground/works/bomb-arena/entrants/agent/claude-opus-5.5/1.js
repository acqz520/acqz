// 策略概要：
// 1. 危险时间表：按时间顺序模拟所有炸弹（含连锁、滑动、箱子被炸后火焰穿过）、现有火焰、缩圈落墙，
//    得到「第 t 回合哪些格子致命 / 哪些格子不能走进」。
// 2. 生存 DP：在 (时间, 冷却, 格子) 状态空间上倒推，算出每个状态最多能活到第几回合；能活到地平线就算安全。
// 3. 稳健性：额外假设附近敌人这回合就在脚下放炸弹，再算一遍；优先走在这种情况下也安全的路线。
// 4. 进攻：放炸弹前用同样的 DP 给敌人算「还能逃到几个格子」，能封死或大幅压缩就放。
// 5. 目标：在安全可达的格子里按（道具 / 空投 / 炸箱子 / 靠近敌人 / 后期往中间）打分，按到达时间折扣，走第一步。
const BOT = { name: 'OpusBomber', author: 'Claude Opus 5.5' };

const HZ = 30; // 规划地平线（回合）
const S = 4; // 冷却状态 0..3
const DX = [0, 0, 0, -1, 1];
const DY = [0, -1, 1, 0, 0];
const ACT = ['stay', 'up', 'down', 'left', 'right'];
let W = 15, H = 13, N = 195;
let grid = null;
let openCells = null;
let nbr = null; // 每格的四邻（-1 表示越界/墙）

function decide(state) {
  try {
    return think(state);
  } catch (e) {
    return 'stay';
  }
}

function setup(state) {
  W = state.width; H = state.height; N = W * H;
  grid = state.grid;
  openCells = [];
  nbr = new Int16Array(N * 5).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = y * W + x;
    if (grid[y][x] === '#') continue;
    openCells.push(c);
    for (let d = 1; d <= 4; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (grid[ny][nx] === '#') continue;
      nbr[c * 5 + d] = ny * W + nx;
    }
  }
}

const isWall = (x, y) => x < 0 || y < 0 || x >= W || y >= H || grid[y][x] === '#';
const isBox = (x, y) => grid[y][x] === '+';

// ---------- 危险时间表 ----------
function buildDanger(state, bombs, players) {
  const lethal = new Uint8Array((HZ + 1) * N);
  const block = new Uint8Array((HZ + 1) * N);
  const boxGone = new Int16Array(N).fill(9999);
  const nb = bombs.length;
  const startCell = bombs.map((b) => b.y * W + b.x);
  // 滑动轨迹
  const traj = bombs.map((b, i) => {
    if (!b.slide) return null;
    const d = ACT.indexOf(b.slide);
    if (d <= 0) return null;
    const arr = [startCell[i]];
    let x = b.x, y = b.y, moving = true;
    const blocked = (xx, yy) => isWall(xx, yy) || isBox(xx, yy) || startCell.some((c, j) => j !== i && c === yy * W + xx) || (players && players.has(yy * W + xx));
    for (let t = 1; t <= 30; t++) {
      if (moving) {
        const nx = x + DX[d], ny = y + DY[d];
        if (blocked(nx, ny)) moving = false;
        else {
          x = nx; y = ny;
          if (blocked(x + DX[d], y + DY[d])) moving = false;
        }
      }
      arr.push(y * W + x);
    }
    return arr;
  });
  const pos = (i, t) => {
    const tr = traj[i];
    if (!tr) return startCell[i];
    return tr[Math.min(Math.max(t, 0), tr.length - 1)];
  };
  const expT = bombs.map((b) => Math.max(1, b.timer));
  const done = new Uint8Array(nb);
  const blastCells = new Array(nb);
  for (let it = 0; it < nb; it++) {
    let bi = -1;
    for (let j = 0; j < nb; j++) if (!done[j] && (bi < 0 || expT[j] < expT[bi])) bi = j;
    done[bi] = 1;
    const t = expT[bi];
    const b = bombs[bi];
    const p = pos(bi, t);
    const px = p % W, py = (p - px) / W;
    const cells = [p];
    for (let d = 1; d <= 4; d++) {
      for (let k = 1; k <= b.range; k++) {
        const x = px + DX[d] * k, y = py + DY[d] * k;
        if (isWall(x, y)) break;
        const c = y * W + x;
        cells.push(c);
        let hit = false;
        for (let j = 0; j < nb; j++) {
          if (!done[j] && pos(j, t) === c) {
            if (expT[j] > t) expT[j] = t;
            hit = true;
          }
        }
        if (hit) break;
        if (isBox(x, y) && boxGone[c] >= t) {
          if (boxGone[c] > t) boxGone[c] = t;
          if (!b.pierce) break;
        }
      }
    }
    blastCells[bi] = cells;
    for (const c of cells) {
      for (let tt = t; tt <= t + 4 && tt <= HZ; tt++) lethal[tt * N + c] = 1;
    }
    for (let tt = 1; tt <= t && tt <= HZ; tt++) block[tt * N + pos(bi, tt - 1)] = 1;
  }
  // 箱子
  for (const c of openCells) {
    const x = c % W, y = (c - x) / W;
    if (isBox(x, y)) {
      const g = Math.min(HZ, boxGone[c]);
      for (let tt = 0; tt <= g; tt++) block[tt * N + c] = 1;
    }
  }
  // 现有火焰
  for (const f of state.flames) {
    const c = f.y * W + f.x;
    for (let tt = 1; tt <= f.timer && tt <= HZ; tt++) lethal[tt * N + c] = 1;
  }
  // 缩圈
  const sd = state.suddenDeath;
  if (sd && sd.next) {
    for (const s of sd.next) {
      const c = s.y * W + s.x;
      const t0 = Math.max(1, s.in);
      for (let tt = t0; tt <= HZ; tt++) lethal[tt * N + c] = 1;
      for (let tt = t0 + 1; tt <= HZ; tt++) block[tt * N + c] = 1;
    }
  }
  return { lethal, block, boxGone, expT, blastCells };
}

// ---------- 生存 DP ----------
// val[(t*S+cd)*N+c] = 在第 t 回合结束时位于 c、冷却 cd，最多能活到第几回合（HZ 表示安全）
function solve(D, m) {
  const { lethal, block } = D;
  const val = new Int8Array((HZ + 1) * S * N);
  const mc = Math.min(S - 1, m - 1);
  for (const c of openCells) {
    const v = lethal[HZ * N + c] ? HZ - 1 : HZ;
    for (let cd = 0; cd < S; cd++) val[(HZ * S + cd) * N + c] = v;
  }
  for (let t = HZ - 1; t >= 0; t--) {
    const base1 = (t + 1) * S;
    for (const c of openCells) {
      const dead = t >= 1 && lethal[t * N + c];
      for (let cd = 0; cd < S; cd++) {
        const id = (t * S + cd) * N + c;
        if (dead) { val[id] = t - 1; continue; }
        let best = val[(base1 + (cd > 0 ? cd - 1 : 0)) * N + c];
        if (cd === 0 && best < HZ) {
          for (let d = 1; d <= 4; d++) {
            const n = nbr[c * 5 + d];
            if (n < 0 || block[(t + 1) * N + n]) continue;
            const v = val[(base1 + mc) * N + n];
            if (v > best) best = v;
          }
        }
        val[id] = best;
      }
    }
  }
  return val;
}

// 从起点正向扩展，只走能达到 need 的状态；返回每格最早到达时间、第一步动作、地平线时可达格子数
function forward(D, val, s0, cd0, m, need, firstStay) {
  const { block } = D;
  const mc = Math.min(S - 1, m - 1);
  const arrival = new Int16Array(N).fill(-1);
  const first = new Int8Array(N).fill(-1);
  let cur = new Int8Array(S * N).fill(-1);
  cur[cd0 * N + s0] = 0;
  arrival[s0] = 0; first[s0] = 0;
  let count = 0;
  for (let t = 0; t < HZ; t++) {
    const nxt = new Int8Array(S * N).fill(-1);
    const base1 = (t + 1) * S;
    for (let cd = 0; cd < S; cd++) {
      for (const c of openCells) {
        const fa = cur[cd * N + c];
        if (fa < 0) continue;
        const ncd = cd > 0 ? cd - 1 : 0;
        if (val[(base1 + ncd) * N + c] >= need) {
          const k = ncd * N + c;
          if (nxt[k] < 0) nxt[k] = t === 0 ? 0 : fa;
        }
        if (cd === 0 && !(t === 0 && firstStay)) {
          for (let d = 1; d <= 4; d++) {
            const n = nbr[c * 5 + d];
            if (n < 0 || block[(t + 1) * N + n]) continue;
            if (val[(base1 + mc) * N + n] < need) continue;
            const k = mc * N + n;
            const f = t === 0 ? d : fa;
            if (nxt[k] < 0) nxt[k] = f;
            if (arrival[n] < 0) { arrival[n] = t + 1; first[n] = f; }
          }
        }
      }
    }
    cur = nxt;
  }
  const seen = new Uint8Array(N);
  for (let cd = 0; cd < S; cd++) for (const c of openCells) if (cur[cd * N + c] >= 0 && !seen[c]) { seen[c] = 1; count++; }
  return { arrival, first, count };
}

function startVal(val, s0, cd0) {
  return val[(0 * S + cd0) * N + s0];
}

// 放炸弹后（第 1 回合原地）能否活下来
function bombStayOk(val, s0, cd0) {
  const ncd = cd0 > 0 ? cd0 - 1 : 0;
  return val[(1 * S + ncd) * N + s0] >= HZ;
}

function freedom(D, p) {
  const m = p.moveInterval;
  const cd0 = Math.min(S - 1, p.cooldown);
  const val = solve(D, m);
  const s0 = p.y * W + p.x;
  if (startVal(val, s0, cd0) < HZ) return 0;
  return forward(D, val, s0, cd0, m, HZ, false).count;
}

function itemValue(type, me, tick) {
  switch (type) {
    case 'speed': return me.speed < 2 ? (me.speed === 0 ? 12 : 8) : 0.5;
    case 'bomb': return me.bombLimit < 8 ? (me.bombLimit < 3 ? 9 : me.bombLimit < 5 ? 5 : 2) : 0.5;
    case 'fire': return me.range < 8 ? (me.range < 4 ? 7 : me.range < 6 ? 4 : 1.5) : 0.5;
    case 'kick': return me.kick ? 0.5 : 5;
    case 'pierce': return me.pierce ? 0.5 : 5;
  }
  return 1;
}

function blastFrom(c, range, pierce, doomed, bombCells) {
  // 返回 { boxes, cells }
  const x0 = c % W, y0 = (c - x0) / W;
  let boxes = 0;
  const cells = [c];
  for (let d = 1; d <= 4; d++) {
    for (let k = 1; k <= range; k++) {
      const x = x0 + DX[d] * k, y = y0 + DY[d] * k;
      if (isWall(x, y)) break;
      const cc = y * W + x;
      cells.push(cc);
      if (bombCells.has(cc)) break;
      if (isBox(x, y)) {
        if (!doomed[cc]) boxes++;
        if (!pierce) break;
      }
    }
  }
  return { boxes, cells };
}

// 静态逃生检查：在 c 放炸弹后，能否在引爆前走到不在爆炸范围内、也不被现有危险覆盖的格子
function staticEscape(c, blastSet, D, m, bombCells) {
  const steps = Math.floor(22 / m);
  const dist = new Int16Array(N).fill(-1);
  dist[c] = 0;
  const q = [c];
  for (let qi = 0; qi < q.length; qi++) {
    const u = q[qi];
    if (!blastSet.has(u)) {
      let bad = false;
      for (let t = 20; t <= 30 && t <= HZ; t++) if (D.lethal[t * N + u]) { bad = true; break; }
      if (!bad) return true;
    }
    if (dist[u] >= steps) continue;
    for (let d = 1; d <= 4; d++) {
      const n = nbr[u * 5 + d];
      if (n < 0 || dist[n] >= 0) continue;
      const x = n % W, y = (n - x) / W;
      if (isBox(x, y) || bombCells.has(n)) continue;
      dist[n] = dist[u] + 1;
      q.push(n);
    }
  }
  return false;
}

function think(state) {
  setup(state);
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const enemies = state.players.filter((p) => p.alive && p.id !== state.me);
  const m = me.moveInterval;
  const cd0 = Math.min(S - 1, me.cooldown);
  const s0 = me.y * W + me.x;
  const tick = state.tick;

  const bombs = state.bombs.map((b) => ({ x: b.x, y: b.y, timer: b.timer, range: b.range, pierce: b.pierce, slide: b.slide, owner: b.owner }));
  const bombCells = new Set(bombs.map((b) => b.y * W + b.x));
  const PC = new Set(state.players.filter((p) => p.alive && p.id !== state.me).map((p) => p.y * W + p.x));
  const T0 = Date.now();
  const late = (ms) => Date.now() - T0 > ms;
  const D0 =buildDanger(state, bombs, PC);
  const V0 = solve(D0, m);

  // 稳健版本：附近敌人立刻在脚下放炸弹
  const hyp = enemies
    .filter((e) => e.bombsPlaced < e.bombLimit && Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= 7 && !bombCells.has(e.y * W + e.x))
    .map((e) => ({ x: e.x, y: e.y, timer: 24, range: e.range, pierce: e.pierce, slide: null, owner: e.id }));
  let DR = D0, VR = V0;
  if (hyp.length) { DR = buildDanger(state, bombs.concat(hyp), PC); VR = solve(DR, m); }

  const safe0 = startVal(V0, s0, cd0) >= HZ;
  const safeR = startVal(VR, s0, cd0) >= HZ;

  // 生还无望：选能活最久的一步
  if (!safe0) {
    let best = 'stay', bv = -1;
    const ncd = cd0 > 0 ? cd0 - 1 : 0;
    const v = V0[(1 * S + ncd) * N + s0];
    if (v > bv) { bv = v; best = 'stay'; }
    if (cd0 === 0) {
      const mc = Math.min(S - 1, m - 1);
      for (let d = 1; d <= 4; d++) {
        const n = nbr[s0 * 5 + d];
        if (n < 0 || D0.block[1 * N + n]) continue;
        const vv = V0[(1 * S + mc) * N + n];
        if (vv > bv) { bv = vv; best = ACT[d]; }
      }
      // 有踢脚：试试把相邻炸弹踢走
      if (me.kick) {
        for (let d = 1; d <= 4; d++) {
          const bx = me.x + DX[d], by = me.y + DY[d];
          const bi = bombs.findIndex((b) => b.x === bx && b.y === by && !b.slide);
          if (bi < 0) continue;
          const fx = bx + DX[d], fy = by + DY[d];
          if (isWall(fx, fy) || isBox(fx, fy) || bombCells.has(fy * W + fx) || PC.has(fy * W + fx)) continue;
          const kb = bombs.map((b, i) => (i === bi ? Object.assign({}, b, { slide: ACT[d] }) : b));
          const VK = solve(buildDanger(state, kb, PC), m);
          const vv = VK[(1 * S + mc) * N + s0];
          if (vv > bv) { bv = vv; best = ACT[d]; }
        }
      }
    }
    return best;
  }

  // 第一步安全的动作集合
  const safeActs = (V, D) => {
    const res = new Set();
    const ncd = cd0 > 0 ? cd0 - 1 : 0;
    if (V[(1 * S + ncd) * N + s0] >= HZ) res.add('stay');
    if (cd0 === 0) {
      const mc = Math.min(S - 1, m - 1);
      for (let d = 1; d <= 4; d++) {
        const n = nbr[s0 * 5 + d];
        if (n < 0 || D.block[1 * N + n]) continue;
        if (V[(1 * S + mc) * N + n] >= HZ) res.add(ACT[d]);
      }
    }
    return res;
  };
  const S0 = safeActs(V0, D0);
  let SR = safeActs(VR, DR);
  // 有踢脚的敌人：假设它把身边的炸弹踢出去
  const kickers = enemies.filter((e) => e.kick && Math.abs(e.x - me.x) + Math.abs(e.y - me.y) <= 4);
  const kickVariants = (blist, onlyIdx) => {
    const out = [];
    for (const e of kickers) {
      for (let d = 1; d <= 4; d++) {
        const bx = e.x + DX[d], by = e.y + DY[d];
        const bi = blist.findIndex((b) => b.x === bx && b.y === by && !b.slide);
        if (bi < 0 || (onlyIdx !== undefined && bi !== onlyIdx)) continue;
        const fx = bx + DX[d], fy = by + DY[d];
        if (isWall(fx, fy) || isBox(fx, fy) || blist.some((b) => b.x === fx && b.y === fy)) continue;
        if (state.players.some((p) => p.alive && p.x === fx && p.y === fy)) continue;
        out.push(blist.map((b, i) => (i === bi ? Object.assign({}, b, { slide: ACT[d] }) : b)));
        if (out.length >= 4) return out;
      }
    }
    return out;
  };
  if (kickers.length && SR.size) {
    for (const kb of kickVariants(bombs)) {
      if (late(10)) break;
      const DK = buildDanger(state, kb, PC);
      const SK = safeActs(solve(DK, m), DK);
      const inter = new Set([...SR].filter((a) => SK.has(a)));
      if (inter.size) SR = inter;
    }
  }
  const fin = (a) => {
    if (SR.has(a)) return a;
    if (S0.has(a) && SR.size === 0) return a;
    if (SR.size) return SR.has('stay') ? 'stay' : [...SR][0];
    if (S0.has(a)) return a;
    return S0.has('stay') ? 'stay' : [...S0][0] || 'stay';
  };

  const canBomb = me.bombsPlaced < me.bombLimit && !bombCells.has(s0);
  let bombOk0 = false, bombOkR = false, bombOkK = true, D1 = null;
  const myBomb = { x: me.x, y: me.y, timer: 24, range: me.range, pierce: me.pierce, slide: null, owner: me.id };
  if (canBomb) {
    D1 = buildDanger(state, bombs.concat([myBomb]), PC);
    const V1 = solve(D1, m);
    bombOk0 = bombStayOk(V1, s0, cd0);
    if (bombOk0) {
      if (late(20)) bombOkR = false;
      else if (hyp.length) {
        const DR1 = buildDanger(state, bombs.concat(hyp, [myBomb]), PC);
        bombOkR = bombStayOk(solve(DR1, m), s0, cd0);
      } else bombOkR = true;
      if (kickers.length) {
        const bl = bombs.concat([myBomb]);
        for (const kb of kickVariants(bl, bl.length - 1)) {
          if (late(18)) { bombOkK = false; bombOkR = false; break; }
          const DK = buildDanger(state, kb, PC);
          if (!bombStayOk(solve(DK, m), s0, cd0)) { bombOkK = false; bombOkR = false; break; }
        }
      }
    }
  }

  // ---------- 进攻判断 ----------
  const fcache = new Map();
  const free0 = (e) => { if (!fcache.has(e.id)) fcache.set(e.id, freedom(D0, e)); return fcache.get(e.id); };
  if (canBomb && bombOk0 && bombOkK) {
    for (const e of enemies) {
      const md = Math.abs(e.x - me.x) + Math.abs(e.y - me.y);
      if (md > me.range + 4 || late(16)) continue;
      const before = free0(e);
      if (before === 0) continue; // 已经必死，不浪费
      const after = freedom(D1, e);
      if (after === 0) return 'bomb';
      if (bombOkR && after <= 3 && after < before) return 'bomb';
      if (bombOkR && after <= 8 && after * 3 <= before) return 'bomb';
    }
  }

  // ---------- 踢炸弹进攻 ----------
  if (me.kick && cd0 === 0 && enemies.length && !late(12)) {
    for (let d = 1; d <= 4; d++) {
      if (late(12)) break;
      const bx = me.x + DX[d], by = me.y + DY[d];
      const bi = bombs.findIndex((b) => b.x === bx && b.y === by && !b.slide);
      if (bi < 0) continue;
      const fx = bx + DX[d], fy = by + DY[d];
      if (isWall(fx, fy) || isBox(fx, fy) || bombCells.has(fy * W + fx) || PC.has(fy * W + fx)) continue;
      const kb = bombs.map((b, i) => (i === bi ? Object.assign({}, b, { slide: ACT[d] }) : b));
      const DK = buildDanger(state, kb, PC);
      const VK = solve(DK, m);
      const mc = Math.min(S - 1, m - 1);
      if (VK[(1 * S + mc) * N + s0] < HZ) continue;
      for (const e of enemies) {
        const md = Math.abs(e.x - me.x) + Math.abs(e.y - me.y);
        if (md > 12 || e.kick || late(18)) continue;
        const before = free0(e);
        if (before === 0) continue;
        const after = freedom(DK, e);
        if (after === 0 || (after <= 2 && after < before)) return ACT[d];
      }
    }
  }

  // 时间不够了：直接返回一个安全动作
  if (late(30)) return fin('stay');

  // ---------- 目标选择 ----------
  const useR = safeR;
  const D = useR ? DR : D0;
  const V = useR ? VR : V0;
  const fw = forward(D, V, s0, cd0, m, HZ, false);

  const doomed = new Uint8Array(N);
  for (const c of openCells) if (D0.boxGone[c] < 9999) doomed[c] = 1;
  const items = new Map();
  for (const it of state.items) items.set(it.y * W + it.x, it.type);
  const bombsLeft = me.bombLimit - me.bombsPlaced;
  const ad = state.airdrop && state.airdrop.next;

  let nearestEnemy = Infinity;
  const enemyDist = (c) => {
    const x = c % W, y = (c - x) / W;
    let md = Infinity;
    for (const e of enemies) md = Math.min(md, Math.abs(e.x - x) + Math.abs(e.y - y));
    return md;
  };
  nearestEnemy = enemyDist(s0);

  const cand = [];
  let boxesLeft = 0;
  for (const c of openCells) {
    const x = c % W, y = (c - x) / W;
    if (isBox(x, y) && !doomed[c]) boxesLeft++;
  }
  for (const c of openCells) {
    const a = fw.arrival[c];
    if (a < 0) continue;
    const x = c % W, y = (c - x) / W;
    let v = 0;
    let bombVal = 0;
    if (items.has(c)) v += itemValue(items.get(c), me, tick);
    if (ad && ad.x === x && ad.y === y) {
      const iv = itemValue(ad.type, me, tick) + 3;
      if (a <= ad.in + 2) v += iv;
      else v += iv * 0.4;
    }
    if (!bombCells.has(c)) {
      const bl = blastFrom(c, me.range, me.pierce, doomed, bombCells);
      if (bl.boxes > 0) bombVal += bl.boxes * 3;
      // 敌人在火线里
      for (const e of enemies) {
        const ec = e.y * W + e.x;
        if (bl.cells.includes(ec)) bombVal += 1.5;
      }
      if (bombVal > 0) {
        if (bombsLeft <= 0) bombVal *= a >= 12 ? 0.5 : 0.15;
        v += bombVal;
      }
    }
    // 没箱子了就去找敌人
    if (enemies.length) {
      const ed = enemyDist(c);
      if (boxesLeft < 6 || tick > 300) {
        if (ed >= 1 && ed <= 3) v += 2;
        else v += Math.max(0, 1 - ed * 0.05);
      }
    }
    // 后期往中央靠
    if (tick + a > 420) {
      const inZone = x >= 5 && x <= 9 && y >= 5 && y <= 7;
      const cdist = Math.abs(x - 7) + Math.abs(y - 6);
      v += inZone ? 3 + (tick - 420) / 30 : Math.max(0, 2 - cdist * 0.3);
    }
    if (v <= 0) continue;
    const score = v * Math.pow(0.965, a);
    cand.push({ c, a, v, score, bombVal });
  }
  cand.sort((p, q) => q.score - p.score);

  // 对炸弹点做逃生预检
  let chosen = null;
  let checked = 0;
  for (const cd of cand) {
    if (checked >= 6 || late(26)) break;
    if (cd.bombVal > 0 && cd.c !== s0) {
      checked++;
      const bl = blastFrom(cd.c, me.range, me.pierce, doomed, bombCells);
      if (!staticEscape(cd.c, new Set(bl.cells), D0, m, bombCells)) {
        cd.score -= cd.bombVal * Math.pow(0.965, cd.a);
        cd.bombVal = 0;
      }
    }
  }
  cand.sort((p, q) => q.score - p.score);
  if (cand.length && cand[0].score > 0) chosen = cand[0];

  if (chosen && chosen.c === s0) {
    if (canBomb && chosen.bombVal > 0 && bombOkR) return 'bomb';
    // 原地是目标但现在放不了：如果原地本身没别的价值，去下一个目标
    const alt = cand.find((cd) => cd.c !== s0 && cd.score > 0);
    if (alt && !(chosen.v - chosen.bombVal > 0.5)) return fin(ACT[fw.first[alt.c]] || 'stay');
    return fin('stay');
  }
  if (chosen) {
    const f = fw.first[chosen.c];
    if (f >= 0) return fin(ACT[f]);
  }
  // 没有目标：去安全可达、离中心近的格子
  let bc = -1, bd = Infinity;
  for (const c of openCells) {
    if (fw.arrival[c] < 0) continue;
    const x = c % W, y = (c - x) / W;
    const dd = Math.abs(x - 7) + Math.abs(y - 6) + fw.arrival[c] * 0.05;
    if (dd < bd) { bd = dd; bc = c; }
  }
  if (bc >= 0 && bc !== s0) return fin(ACT[fw.first[bc]] || 'stay');
  return fin('stay');
}
