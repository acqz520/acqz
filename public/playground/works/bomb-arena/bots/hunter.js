// 猎手（示例 bot）：和稳健派同一套保命逻辑，但更爱炸人：会追着敌人走，算准对方逃不掉时优先下手。
// 一个 bot 就是一个文件：顶层定义 function decide(state)，返回 'up' | 'down' | 'left' | 'right' | 'stay' | 'bomb'。
const BOT = { name: '猎手', author: '示例' };

const CONFIG = {
  boxValue: 1,      // 一次能炸掉的每个箱子
  enemyValue: 3,    // 炸弹火线上的每个敌人
  trapValue: 8,     // 敌人逃不掉时额外加分（猎手才开）
  itemValue: 2.5,
  chase: true,      // 没事做时去追人
  kick: true,       // 有踢脚时踢炸弹困人
};

const MOVES = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
const HORIZON = 45;

// ---- 危险区：每格在哪些回合会有火 ----
function analyze(s, extraBombs) {
  const W = s.width, H = s.height, F = s.rules.flameTicks;
  const solid = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = s.grid[y][x];
    solid[y * W + x] = c === '#' ? 1 : c === '+' ? 2 : 0;
  }
  // 正在滑的炸弹（被踢了）：按「一路滑到被墙、箱子、别的炸弹或别的活人（按现在的位置算）挡住，或者先爆炸」估计它爆炸时的位置
  const DV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const still = new Set(s.bombs.filter((b) => !b.slide).map((b) => b.y * W + b.x));
  for (const p of s.players) if (p.alive && p.id !== s.me) still.add(p.y * W + p.x);   // 自己不算：自己会动
  const bombs = s.bombs.map((b) => {
    if (!b.slide) return b;
    const [dx, dy] = DV[b.slide];
    let x = b.x, y = b.y;
    for (let k = 0; k < b.timer; k++) {
      const i = (y + dy) * W + (x + dx);
      if (solid[i] || still.has(i)) break;
      x += dx; y += dy;
    }
    return { ...b, x, y };
  }).concat(extraBombs || []);
  const bombIdx = new Map();
  bombs.forEach((b, i) => bombIdx.set(b.y * W + b.x, i));
  const blast = bombs.map((b) => {
    const out = [b.y * W + b.x];
    for (const [, dx, dy] of MOVES) {
      for (let k = 1; k <= b.range; k++) {
        const x = b.x + dx * k, y = b.y + dy * k, i = y * W + x;
        if (solid[i] === 1) break;
        out.push(i);
        if ((solid[i] === 2 && !b.pierce) || bombIdx.has(i)) break;
      }
    }
    return out;
  });
  // 连锁：被别的炸弹火焰扫到的炸弹，提前到那颗的爆炸时间
  // 对手的遥控弹随时可能被引爆：按「现在就按」估计
  const quick = s.rules.remoteDelay || 4;
  const t = bombs.map((b) => (b.remote && b.owner !== s.me ? Math.min(b.timer, quick + 2) : b.timer));
  for (let changed = true; changed;) {
    changed = false;
    blast.forEach((tiles, i) => {
      for (const c of tiles) {
        const j = bombIdx.get(c);
        if (j !== undefined && t[j] > t[i]) { t[j] = t[i]; changed = true; }
      }
    });
  }
  const danger = [...Array(W * H)].map(() => []);
  blast.forEach((tiles, i) => { for (const c of tiles) danger[c].push([t[i], t[i] + F - 1]); });
  for (const f of s.flames) danger[f.y * W + f.x].push([1, f.timer]);
  for (const n of s.suddenDeath.next) if (n.in >= 1 && n.in <= HORIZON) danger[n.y * W + n.x].push([n.in, Infinity]);
  // guard：破盾后还有几个回合不怕火（缩圈的墙照样压死人）
  const lethal = (i, step, guard = 0) => danger[i].some(([a, b]) => step >= a && step <= b && (step > guard || b === Infinity));
  const safeFrom = (i, step) => danger[i].every(([, b]) => b < step);
  const passable = (i) => solid[i] === 0 && !bombIdx.has(i);
  return { W, H, solid, bombIdx, blast, danger, lethal, safeFrom, passable };
}

// ---- 逃生搜索：按回合展开，考虑移动冷却；找到一格「之后再也不会着火」的地方 ----
function escape(A, p) {
  const W = A.W, interval = p.moveInterval;
  const start = p.y * W + p.x;
  const seen = new Set();
  let frontier = [{ i: start, t: 0, nm: p.cooldown + 1, first: null }];
  while (frontier.length) {
    const next = [];
    for (const n of frontier) {
      if (n.t > 0 && A.safeFrom(n.i, n.t)) return n;
      if (n.t >= HORIZON) return n;
      const t1 = n.t + 1;
      const opts = [];
      if (!A.lethal(n.i, t1, p.guard)) opts.push({ i: n.i, nm: n.nm, act: 'stay' });
      if (n.nm <= t1) {
        for (const [act, dx, dy] of MOVES) {
          const j = n.i + dx + dy * W;
          if (A.passable(j) && !A.lethal(j, t1, p.guard)) opts.push({ i: j, nm: t1 + interval, act });
        }
      }
      for (const o of opts) {
        const key = o.i * 64 + Math.min(Math.max(o.nm - t1, 0), 63) + t1 * 1e5;
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ i: o.i, t: t1, nm: o.nm, first: n.first || o.act });
      }
    }
    frontier = next;
  }
  return null;
}

// 在 (x,y) 放一颗射程 range 的炸弹，火线能扫到哪些格
function blastFrom(A, x, y, range, pierce) {
  const W = A.W, out = [y * W + x];
  for (const [, dx, dy] of MOVES) {
    for (let k = 1; k <= range; k++) {
      const i = (y + dy * k) * W + (x + dx * k);
      if (A.solid[i] === 1) break;
      out.push(i);
      if ((A.solid[i] === 2 && !pierce) || A.bombIdx.has(i)) break;
    }
  }
  return out;
}

function bombValue(s, A, me, x, y) {
  const W = A.W, tiles = blastFrom(A, x, y, me.range, me.pierce);
  let v = 0;
  for (const i of tiles) if (A.solid[i] === 2) v += CONFIG.boxValue;
  for (const e of s.players) {
    if (!e.alive || e.id === me.id) continue;
    if (tiles.includes(e.y * W + e.x)) v += CONFIG.enemyValue;
  }
  return v;
}

function canBombSafely(s, me) {
  if (me.bombsPlaced >= me.bombLimit) return false;
  const A2 = analyze(s, [{ x: me.x, y: me.y, owner: me.id, timer: s.rules.bombFuse, range: me.range, pierce: me.pierce }]);
  return !!escape(A2, me);
}

// 放了这颗之后，敌人还逃不逃得掉
function trapsEnemy(s, me) {
  const A2 = analyze(s, [{ x: me.x, y: me.y, owner: me.id, timer: s.rules.bombFuse, range: me.range, pierce: me.pierce }]);
  const tiles = blastFrom(A2, me.x, me.y, me.range, me.pierce);
  return s.players.some((e) => e.alive && e.id !== me.id && !e.shield && tiles.includes(e.y * A2.W + e.x) && !escape(A2, e));
}

// 遥控引爆：现在按下去我还走得掉，并且能困死敌人、或者能炸到箱子（早点爆就能早点再放），就按
function shouldDetonate(s, me) {
  const delay = s.rules.remoteDelay || 4;
  const mine = (b) => b.remote && b.owner === me.id && b.timer > delay;
  if (!s.bombs.some(mine)) return false;
  const A2 = analyze({ ...s, bombs: s.bombs.map((b) => (mine(b) ? { ...b, timer: delay } : b)) });
  if (!escape(A2, { ...me, cooldown: Math.max(1, me.cooldown) })) return false;   // 按的这回合人不动
  if (s.players.some((e) => e.alive && e.id !== me.id && !escape(A2, e))) return true;
  return s.bombs.some((b, k) => mine(b) && A2.blast[k].some((i) => A2.solid[i] === 2));
}

// 踢炸弹：我有踢脚、冷却好了、旁边有颗没在滑的炸弹、它前方空着，就算算踢出去以后它停在哪、能不能困死敌人
function kickTarget(s, A, me) {
  if (!me.kick || me.cooldown > 0) return null;
  const W = A.W;
  for (const [act, dx, dy] of MOVES) {
    const b = s.bombs.find((q) => q.x === me.x + dx && q.y === me.y + dy && !q.slide);
    if (!b) continue;
    const occupied = (x, y) => A.solid[y * W + x] || A.bombIdx.has(y * W + x) || s.players.some((p) => p.alive && p.x === x && p.y === y);
    if (occupied(b.x + dx, b.y + dy)) continue;
    const s2 = { ...s, bombs: s.bombs.map((q) => (q === b ? { ...q, slide: act } : q)) };
    const A2 = analyze(s2);
    const victims = s.players.filter((e) => e.alive && e.id !== me.id && !e.shield && !escape(A2, e));
    if (!victims.length) continue;
    if (!A2.safeFrom(me.y * W + me.x, 1) && !escape(A2, { ...me, cooldown: me.moveInterval })) continue; // 踢的这回合人不动，冷却也重置
    return act;
  }
  return null;
}

function decide(s) {
  const me = s.players.find((p) => p.id === s.me);
  const A = analyze(s);
  const W = A.W, here = me.y * W + me.x;

  // 1. 能用踢炸弹困死敌人就踢（踢走的往往正是威胁自己的那颗）
  if (CONFIG.kick) { const k = kickTarget(s, A, me); if (k) return k; }

  // 1a. 遥控弹该按就按
  if (shouldDetonate(s, me)) return 'detonate';

  // 1b. 脚下迟早要着火：先逃
  if (!A.safeFrom(here, 1)) {
    const e = escape(A, me);
    return e && e.first ? e.first : 'stay';
  }

  // 2. 走安全格做 BFS，算到每格的距离
  const dist = new Map([[here, 0]]), from = new Map();
  const q = [here];
  while (q.length) {
    const i = q.shift();
    for (const [act, dx, dy] of MOVES) {
      const j = i + dx + dy * W;
      if (dist.has(j) || !A.passable(j) || !A.safeFrom(j, 1)) continue;
      dist.set(j, dist.get(i) + 1);
      from.set(j, i === here ? act : from.get(i));
      q.push(j);
    }
  }

  // 3. 原地放炸弹值不值
  const canBomb = me.bombsPlaced < me.bombLimit;
  if (canBomb) {
    let v = bombValue(s, A, me, me.x, me.y);
    if (v > 0 && CONFIG.trapValue && trapsEnemy(s, me)) v += CONFIG.trapValue;
    if (v > 0 && canBombSafely(s, me)) return 'bomb';
  }

  // 4. 挑目标：道具、好的放炸弹位置、（猎手）敌人附近
  let best = null, bestScore = 0;
  const items = new Map(s.items.map((it) => [it.y * W + it.x, it]));
  for (const [i, d] of dist) {
    if (i === here) continue;
    const x = i % W, y = (i / W) | 0;
    let v = 0;
    const it = items.get(i);
    const useless = it && ((it.type === 'speed' && me.speed >= s.rules.maxSpeed) || (it.type === 'kick' && me.kick) || (it.type === 'pierce' && me.pierce) || (it.type === 'shield' && me.shield) || (it.type === 'remote' && me.remote));
    if (it && !useless) v += CONFIG.itemValue * (it.airdrop ? 1.6 : 1); // 空投的道具火烧不掉，值得专门跑一趟
    // 空投：落点公布了、赶得及（落地时或之前到）就去抢
    const drop = s.airdrop && s.airdrop.next;
    if (drop && drop.x === x && drop.y === y && d * me.moveInterval <= drop.in + 6) v += CONFIG.itemValue * 1.5;
    if (canBomb) v += bombValue(s, A, me, x, y);
    if (CONFIG.chase) {
      for (const e of s.players) {
        if (!e.alive || e.id === me.id) continue;
        const md = Math.abs(e.x - x) + Math.abs(e.y - y);
        if (md <= 2) v += 1.5;
      }
    }
    const score = v / (d + 2);
    if (score > bestScore) { bestScore = score; best = i; }
  }
  if (best !== null) return from.get(best);

  // 5. 没事做：往离出生点最远的安全格（地图中间）挪，缩圈时不吃亏
  let far = null, farD = -1;
  const cx = (s.width - 1) / 2, cy = (s.height - 1) / 2;
  for (const [i] of dist) {
    const d = -Math.abs(i % W - cx) - Math.abs(((i / W) | 0) - cy);
    if (d > farD) { farD = d; far = i; }
  }
  return far !== null && far !== here ? from.get(far) : 'stay';
}
