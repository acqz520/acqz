const BOT = { name: '算命先生', author: 'Claude' };

// 策略：先用「炸弹实际爆炸时间（含连锁）」算出每格致命的回合，再对每个候选动作做带冷却的
// 生存搜索；能活下来的动作里，优先放有价值的炸弹（炸箱子/炸对手），其次抢道具，
// 其次走向能炸到箱子或对手的位置。
const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
const H = 32;

function decide(state) {
  const T0 = Date.now();
  const W = state.width, Hh = state.height;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const grid = state.grid;
  const enemies = state.players.filter((p) => p.id !== me.id && p.alive);
  const wall = (x, y) => x < 0 || y < 0 || x >= W || y >= Hh || grid[y][x] === '#';
  const box = (x, y) => !wall(x, y) && grid[y][x] === '+';

  // 缩圈落墙
  const sdWall = new Map(); // key -> tick
  if (state.suddenDeath && state.suddenDeath.next) {
    for (const c of state.suddenDeath.next) sdWall.set(c.y * W + c.x, c.in);
  }

  function buildDanger(bombList) {
    // bombList: [{x,y,timer,range,pierce,slide,owner}]
    const bs = bombList.map((b) => ({ ...b }));
    const occ = new Map();
    bs.forEach((b, i) => occ.set(b.y * W + b.x, i));
    // 滑动炸弹：预测落点
    for (const b of bs) {
      if (!b.slide) continue;
      const d = DIRS.find((q) => q[0] === b.slide);
      let x = b.x, y = b.y;
      for (let s = 0; s < b.timer; s++) {
        const nx = x + d[1], ny = y + d[2];
        if (wall(nx, ny) || box(nx, ny) || bs.some((o) => o !== b && o.x === nx && o.y === ny)) break;
        x = nx; y = ny;
      }
      occ.delete(b.y * W + b.x);
      b.fx = x; b.fy = y;
      occ.set(y * W + x, bs.indexOf(b));
    }
    for (const b of bs) { if (b.fx === undefined) { b.fx = b.x; b.fy = b.y; } b.t = b.timer; }
    const blast = (b) => {
      const cells = [[b.fx, b.fy]];
      for (const [, dx, dy] of DIRS) {
        for (let i = 1; i <= b.range; i++) {
          const x = b.fx + dx * i, y = b.fy + dy * i;
          if (wall(x, y)) break;
          cells.push([x, y]);
          if (box(x, y)) { if (b.pierce) continue; break; }
          if (occ.has(y * W + x)) break;
        }
      }
      return cells;
    };
    const blasts = bs.map(blast);
    let changed = true, guard = 0;
    while (changed && guard++ < 20) {
      changed = false;
      for (let i = 0; i < bs.length; i++) {
        for (const [x, y] of blasts[i]) {
          const j = occ.get(y * W + x);
          if (j !== undefined && j !== i && bs[j].t > bs[i].t) { bs[j].t = bs[i].t; changed = true; }
        }
      }
    }
    // danger[cell] = Uint8Array(H+2) 致命标记
    const danger = new Map();
    const mark = (x, y, from, to) => {
      const k = y * W + x;
      let a = danger.get(k);
      if (!a) { a = new Uint8Array(H + 8); danger.set(k, a); }
      for (let t = from; t <= to && t < a.length; t++) if (t >= 1) a[t] = 1;
    };
    for (let i = 0; i < bs.length; i++) {
      for (const [x, y] of blasts[i]) mark(x, y, bs[i].t, bs[i].t + 4);
    }
    for (const f of state.flames) mark(f.x, f.y, 1, f.timer);
    for (const [k, t] of sdWall) { const x = k % W, y = (k / W) | 0; mark(x, y, t, H + 6); }
    return { danger, bs };
  }

  const baseBombs = state.bombs.map((b) => ({ ...b }));
  const bombCells = new Set(baseBombs.map((b) => b.y * W + b.x));

  function lethal(danger, x, y, t) {
    const a = danger.get(y * W + x);
    return !!(a && a[t]);
  }

  // 生存搜索：第1回合已经确定动作后的状态 (x,y,cd) 在第 1 回合末
  function survives(danger, blockCells, x0, y0, cd0, firstMoved) {
    // 从第 1 回合末的状态出发，检查是否能活到 H
    const memo = new Map();
    const rec = (t, x, y, cd) => {
      if (lethal(danger, x, y, t)) return false;
      if (t >= H) return true;
      if (Date.now() - T0 > 30) return false;
      const key = ((t * W + x) * Hh + y) * 4 + cd;
      const m = memo.get(key);
      if (m !== undefined) return m;
      memo.set(key, false);
      let ok = false;
      const ncdStay = Math.max(0, cd - 1);
      // 先试停留
      if (rec(t + 1, x, y, ncdStay)) ok = true;
      if (!ok && cd === 0) {
        for (const [, dx, dy] of DIRS) {
          const nx = x + dx, ny = y + dy;
          if (wall(nx, ny) || box(nx, ny) || blockCells.has(ny * W + nx)) continue;
          const sd = sdWall.get(ny * W + nx);
          if (sd !== undefined && sd <= t + 1) continue;
          if (rec(t + 1, nx, ny, Math.max(0, me.moveInterval - 1))) { ok = true; break; }
        }
      }
      memo.set(key, ok);
      return ok;
    };
    return rec(1, x0, y0, cd0);
  }

  // 候选动作评估
  const baseD = buildDanger(baseBombs);
  const cd1 = Math.max(0, me.cooldown - 1);
  const evalAction = (act) => {
    let x = me.x, y = me.y, cd = cd1;
    let bombs = baseBombs, D = baseD, block = bombCells;
    if (act === 'bomb') {
      if (me.bombsPlaced >= me.bombLimit || bombCells.has(y * W + x)) return null;
      bombs = baseBombs.concat([{ x, y, owner: me.id, timer: 24, range: me.range, pierce: me.pierce, slide: null }]);
      D = buildDanger(bombs);
      block = new Set(bombCells); block.add(y * W + x);
    } else if (act !== 'stay') {
      if (me.cooldown !== 0) return null;
      const d = DIRS.find((q) => q[0] === act);
      const nx = x + d[1], ny = y + d[2];
      if (wall(nx, ny) || box(nx, ny) || bombCells.has(ny * W + nx)) return null;
      const sd = sdWall.get(ny * W + nx);
      if (sd !== undefined && sd <= 1) return null;
      x = nx; y = ny; cd = Math.max(0, me.moveInterval - 1);
    }
    if (act === 'stay' || act === 'bomb') cd = cd1;
    const ok = survives(D.danger, block, x, y, cd);
    return ok ? { x, y, D } : null;
  };

  // 炸弹价值
  const bombValue = (bx, by, range, pierce) => {
    let v = 0;
    const eCells = enemies;
    for (const [, dx, dy] of DIRS) {
      for (let i = 1; i <= range; i++) {
        const x = bx + dx * i, y = by + dy * i;
        if (wall(x, y)) break;
        if (box(x, y)) { v += 3; if (!pierce) break; continue; }
        if (eCells.some((e) => e.x === x && e.y === y)) v += 15;
        if (bombCells.has(y * W + x)) break;
      }
    }
    if (eCells.some((e) => e.x === bx && e.y === by)) v += 15;
    // 附近敌人（可能逃不掉）略加分
    for (const e of enemies) {
      const dd = Math.abs(e.x - bx) + Math.abs(e.y - by);
      if (dd <= 3) v += 2;
    }
    return v;
  };

  // BFS 距离（不含炸弹格、箱子、墙）
  const bfs = (sx, sy) => {
    const dist = new Int16Array(W * Hh).fill(-1);
    const q = [[sx, sy]];
    dist[sy * W + sx] = 0;
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      for (const [, dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (wall(nx, ny) || box(nx, ny)) continue;
        if (bombCells.has(ny * W + nx)) continue;
        if (sdWall.has(ny * W + nx) && sdWall.get(ny * W + nx) <= dist[y * W + x] + 1) continue;
        if (dist[ny * W + nx] >= 0) continue;
        dist[ny * W + nx] = dist[y * W + x] + 1;
        q.push([nx, ny]);
      }
    }
    return dist;
  };

  const results = {};
  const tl = () => Date.now() - T0;
  for (const a of ['stay', 'up', 'down', 'left', 'right', 'bomb']) {
    if (a === 'bomb' && Date.now() - T0 > 25) break;
    results[a] = evalAction(a);
  }

  // 没有活路：尽力而为（选一个延迟死亡最久/随机的移动）
  const safeActs = Object.keys(results).filter((a) => results[a]);
  if (!safeActs.length) {
    // 选择当前格致命最晚的方向
    let best = 'stay', bt = -1;
    for (const [n, dx, dy] of [['stay', 0, 0], ...DIRS]) {
      const x = me.x + dx, y = me.y + dy;
      if (n !== 'stay' && (wall(x, y) || box(x, y) || bombCells.has(y * W + x) || me.cooldown !== 0)) continue;
      let t = 1;
      while (t < H && !lethal(baseD.danger, x, y, t)) t++;
      if (t > bt) { bt = t; best = n; }
    }
    return best;
  }

  if (Date.now() - T0 > 30) return safeActs.includes('stay') ? 'stay' : safeActs[0];
  // 放炸弹？
  if (results.bomb) {
    const v = bombValue(me.x, me.y, me.range, me.pierce);
    // 避免与自己已有炸弹密集重叠、避免过早在没人处浪费：有价值才放
    if (v >= 3) {
      return 'bomb';
    }
  }

  // 目标：道具 / 炸点 / 敌人
  const dist = bfs(me.x, me.y);
  let goals = [];
  for (const it of state.items) {
    const d = dist[it.y * W + it.x];
    if (d >= 0) goals.push({ x: it.x, y: it.y, score: (it.type === 'kick' || it.type === 'pierce' ? 14 : 10) - d });
  }
  if (state.airdrop && state.airdrop.next && state.airdrop.next.in <= 14) {
    const a = state.airdrop.next;
    const d = dist[a.y * W + a.x];
    if (d >= 0 && d <= a.in + 2) goals.push({ x: a.x, y: a.y, score: 12 - d });
  }
  const canBomb = me.bombsPlaced < me.bombLimit;
  for (let y = 1; y < Hh - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const d = dist[y * W + x];
      if (d < 0) continue;
      if (!canBomb) break;
      const v = bombValue(x, y, me.range, me.pierce);
      if (v >= 3) goals.push({ x, y, score: v * 0.8 - d * 1.2 });
    }
  }
  // 追敌人
  for (const e of enemies) {
    const d = dist[e.y * W + e.x];
    if (d >= 0) goals.push({ x: e.x, y: e.y, score: 4 - d * 0.5 });
  }
  // 缩圈后向中心
  if (state.tick >= state.suddenDeath.startTick - 40) goals.push({ x: 7, y: 6, score: 100 - (dist[6 * W + 7] >= 0 ? dist[6 * W + 7] : 50) });

  let acts = safeActs.filter((a) => a !== 'bomb');
  if (!acts.length) return results.bomb ? 'bomb' : 'stay';
  goals = goals.filter((g) => !(g.x === me.x && g.y === me.y));
  goals.sort((a, b) => b.score - a.score);
  const goal = goals[0];
  if (goal) {
    const gd = bfs(goal.x, goal.y);
    let best = null, bv = 1e9;
    for (const a of acts) {
      const r = results[a];
      let d = gd[r.y * W + r.x];
      if (d < 0) d = 999;
      // 轻微偏好当前格近期不危险
      let pen = 0;
      for (let t = 1; t <= 6; t++) if (lethal(r.D.danger, r.x, r.y, t)) pen += 0.5;
      const v = d + pen + (a === 'stay' ? 0.3 : 0);
      if (v < bv) { bv = v; best = a; }
    }
    return best;
  }
  return acts.includes('stay') ? 'stay' : acts[0];
}
