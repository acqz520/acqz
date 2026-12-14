// 炸弹擂台 · 规则引擎
// 纯函数、确定性：同一个种子 + 同一串动作，结果一定相同。不碰 DOM，网页和 Node 擂台（tools/arena.mjs）共用这一份。
// 规则改了，要同步改 BOT_SPEC.md 里的「每回合怎么结算」，bot 是照那份文档写的。

export const RULES = Object.freeze({
  version: 2,            // 规则版本：bot 规格 BOT_SPEC.md 和评测成绩都按版本号对应
  width: 15,
  height: 13,
  bombFuse: 24,          // 放下后第 24 个回合爆炸
  flameTicks: 5,         // 火焰持续 5 个回合（含爆炸那一回合）
  startBombs: 1, maxBombs: 8,
  startRange: 2, maxRange: 8,
  maxSpeed: 2,
  moveInterval: [4, 3, 2], // 速度等级 0/1/2：走一格之后要隔几个回合才能再走
  boxDensity: 0.7,
  itemChance: 0.5,
  itemWeights: [['bomb', 4], ['fire', 4], ['speed', 2], ['kick', 1.5], ['pierce', 1]],
  // 踢脚（kick）：走向相邻的炸弹时把它踢出去，炸弹每回合滑一格直到被挡住。穿透（pierce）：之后放的炸弹火焰穿过箱子。
  airdropStart: 180,     // 空投：第 180 回合起每 100 回合往地图中央空投一个道具，提前 45 回合公布落点；缩圈开始后停止
  airdropEvery: 100,
  airdropWarn: 45,
  airdropItems: [['kick', 1], ['pierce', 1], ['bomb', 1], ['fire', 1]],
  suddenDeathTick: 480,  // 从第 480 回合起缩圈：每 8 回合从外往里落一组（四向对称的）墙
  suddenDeathEvery: 8,
  shrinkRings: 4,        // 只缩外面 4 圈，中间留一块 5×3 的决战区
  rainEvery: 5,          // 缩圈结束后开始下炸弹雨：每 5 回合往决战区随机空地掉一颗无主炸弹
  rainFuse: 18,
  rainRange: 3,
  maxTicks: 1200,
});

export const ACTIONS = ['stay', 'up', 'down', 'left', 'right', 'bomb'];
export const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
export const FLOOR = 0, WALL = 1, BOX = 2;
// 四个出生角，座位号 = 玩家 id。两人对战用 0 和 3（对角）。
export const SPAWNS = [[1, 1], [RULES.width - 2, 1], [1, RULES.height - 2], [RULES.width - 2, RULES.height - 2]];
export const SEAT_ORDER = [0, 3, 1, 2];

const CODE = { stay: 's', up: 'u', down: 'd', left: 'l', right: 'r', bomb: 'b' };
const UNCODE = { s: 'stay', u: 'up', d: 'down', l: 'left', r: 'right', b: 'bomb' };

export function hashSeed(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickItem(rng, table = RULES.itemWeights) {
  const total = table.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [type, w] of table) { if ((r -= w) < 0) return type; }
  return table[0][0];
}

// 空投计划：第 n 次空投在哪个回合落地、落在哪、是什么。落点在公布时（落地前 airdropWarn 回合）按种子和回合号决定，
// 从中央 7×5（x 4–10、y 4–8）里当时既不是墙也不是箱子的格子里挑。
export function airdropTicks() {
  const out = [];
  for (let t = RULES.airdropStart; t < RULES.suddenDeathTick; t += RULES.airdropEvery) out.push(t);
  return out;
}
function planAirdrop(g, tick) {
  const W = g.width, free = [];
  for (let y = 4; y <= 8; y++) for (let x = 4; x <= 10; x++) if (g.tiles[y * W + x] === FLOOR) free.push(y * W + x);
  if (!free.length) return null;
  const rng = mulberry32(hashSeed(g.seed + ':drop') ^ Math.imul(tick, 2654435761));
  const i = free[Math.floor(rng() * free.length)];
  return { tick, x: i % W, y: (i / W) | 0, type: pickItem(rng, RULES.airdropItems) };
}

// 地图四向对称：只随机左上四分之一，其余镜像过去，箱子里藏的道具也一样，四个角机会均等。
function generate(seed) {
  const W = RULES.width, H = RULES.height, cx = (W - 1) / 2, cy = (H - 1) / 2;
  const rng = mulberry32(hashSeed(seed));
  const qt = [], qi = [];
  for (let y = 0; y <= cy; y++) {
    for (let x = 0; x <= cx; x++) {
      let t = FLOOR, item = null;
      if (x === 0 || y === 0 || (x % 2 === 0 && y % 2 === 0)) t = WALL;
      else if ((y === 1 && x <= 2) || (x === 1 && y <= 2)) t = FLOOR; // 出生点和旁边两格留空
      else if (rng() < RULES.boxDensity) { t = BOX; if (rng() < RULES.itemChance) item = pickItem(rng); }
      qt[y * (cx + 1) + x] = t; qi[y * (cx + 1) + x] = item;
    }
  }
  const tiles = new Uint8Array(W * H), hidden = new Array(W * H).fill(null);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const q = Math.min(y, H - 1 - y) * (cx + 1) + Math.min(x, W - 1 - x);
      tiles[y * W + x] = qt[q]; hidden[y * W + x] = qi[q];
    }
  }
  return { tiles, hidden };
}

// 缩圈顺序：一圈圈从外往里。每次落一组墙，一组是四向对称的几格（同一格的四个镜像），四个角同时受压，谁都不吃亏。
// 每圈从角上开始往边的中点推进。本来就是石柱的格子跳过。只缩 RULES.shrinkRings 圈，中间留决战区。返回 [[格子序号…], …]
export function shrinkOrder(W = RULES.width, H = RULES.height, rings = RULES.shrinkRings) {
  const cx = (W - 1) / 2, cy = (H - 1) / 2, groups = [];
  const pillar = (x, y) => x % 2 === 0 && y % 2 === 0;
  for (let r = 1; r <= Math.min(cx, cy, rings); r++) {
    const quad = [];
    for (let x = r; x <= cx; x++) quad.push([x, r]);
    for (let y = r + 1; y <= cy; y++) quad.push([r, y]);
    quad.sort((a, b) => (a[0] - r + a[1] - r) - (b[0] - r + b[1] - r) || a[1] - b[1]);
    for (const [x, y] of quad) {
      const set = new Set();
      for (const [mx, my] of [[x, y], [W - 1 - x, y], [x, H - 1 - y], [W - 1 - x, H - 1 - y]]) if (!pillar(mx, my)) set.add(my * W + mx);
      if (set.size) groups.push([...set].sort((a, b) => a - b));
    }
  }
  return groups;
}

export function createGame({ seed = 'arena', seats = [true, true, true, true] } = {}) {
  const W = RULES.width, H = RULES.height;
  const { tiles, hidden } = generate(seed);
  const players = [];
  SPAWNS.forEach(([x, y], id) => {
    if (!seats[id]) return;
    players.push({
      id, x, y, alive: true,
      bombLimit: RULES.startBombs, bombsPlaced: 0, range: RULES.startRange, speed: 0, cooldown: 0, kick: false, pierce: false,
      kills: 0, suicide: false, deathTick: null, deathCause: null, killedBy: null,
      lastAction: 'stay', dir: 'down',
    });
  });
  return {
    seed: String(seed), tick: 0, width: W, height: H,
    tiles, hidden, items: new Array(W * H).fill(null),
    bombs: [], flames: new Uint8Array(W * H), flameOwner: new Int8Array(W * H).fill(-1),
    players, shrink: shrinkOrder(W, H), shrinkDone: 0,
    over: false, winner: null, nextBombId: 1, airdrop: null,
  };
}

export function normalizeAction(a) {
  if (typeof a !== 'string') return 'stay';
  a = a.trim().toLowerCase();
  return ACTIONS.includes(a) ? a : 'stay';
}

const bombAt = (g, x, y) => g.bombs.find((b) => b.x === x && b.y === y) || null;

// 缩圈落完的那个回合；之后每 rainEvery 回合下一颗炸弹雨
export const shrinkEndTick = (g) => RULES.suddenDeathTick + (g.shrink.length - 1) * RULES.suddenDeathEvery;

function kill(g, p, cause, by, ev) {
  p.alive = false; p.deathTick = g.tick; p.deathCause = cause; p.killedBy = by;
  if (by === p.id) p.suicide = true;
  else if (by != null && by >= 0) { const k = g.players.find((q) => q.id === by); if (k) k.kills++; }
  ev.push({ type: 'death', id: p.id, x: p.x, y: p.y, cause, by });
}

// 推进一个回合。actions[id] 是该座位这回合的动作字符串。返回这回合发生的事件（给画面和音效用）。
export function step(g, actions) {
  if (g.over) return [];
  const W = g.width, ev = [];
  g.tick++;
  const alive = g.players.filter((p) => p.alive);
  for (const p of alive) p.lastAction = normalizeAction(actions ? actions[p.id] : null);

  // 1. 放炸弹（按座位号顺序；脚下已有炸弹或已到上限则无效）
  for (const p of alive) {
    if (p.lastAction !== 'bomb' || p.bombsPlaced >= p.bombLimit || bombAt(g, p.x, p.y)) continue;
    g.bombs.push({ id: g.nextBombId++, x: p.x, y: p.y, owner: p.id, timer: RULES.bombFuse, range: p.range, pierce: p.pierce, slide: null });
    p.bombsPlaced++;
    ev.push({ type: 'bomb', x: p.x, y: p.y, owner: p.id });
  }

  // 2. 移动（冷却为 0 才生效；不能进墙、箱子、炸弹；玩家之间不挡路）。
  //    有踢脚的人走向炸弹：炸弹前方那格空着（空地、没炸弹、没活人）就把它踢出去，人不动，冷却照常重置。
  const blocked = (x, y) => g.tiles[y * W + x] !== FLOOR || bombAt(g, x, y) || g.players.some((q) => q.alive && q.x === x && q.y === y);
  for (const p of alive) {
    const d = DIRS[p.lastAction];
    if (!d) continue;
    p.dir = p.lastAction;
    if (p.cooldown > 0) continue;
    const nx = p.x + d[0], ny = p.y + d[1];
    if (g.tiles[ny * W + nx] !== FLOOR) continue;
    const b = bombAt(g, nx, ny);
    if (b) {
      if (!p.kick || b.slide || blocked(nx + d[0], ny + d[1])) continue;
      b.slide = p.lastAction; p.cooldown = RULES.moveInterval[p.speed];
      ev.push({ type: 'kick', id: p.id, x: nx, y: ny, dir: p.lastAction });
      continue;
    }
    p.x = nx; p.y = ny; p.cooldown = RULES.moveInterval[p.speed];
    ev.push({ type: 'move', id: p.id });
  }

  // 2b. 滑动：每颗正在滑的炸弹往前滑一格（按炸弹放下的先后）；前方是墙、箱子、炸弹或活人就停下（slide 变回 null）
  for (const b of g.bombs) {
    if (!b.slide) continue;
    const d = DIRS[b.slide], nx = b.x + d[0], ny = b.y + d[1];
    if (blocked(nx, ny)) { b.slide = null; ev.push({ type: 'slideStop', x: b.x, y: b.y }); continue; }
    ev.push({ type: 'slide', fromX: b.x, fromY: b.y, x: nx, y: ny });
    b.x = nx; b.y = ny;
    if (blocked(nx + d[0], ny + d[1])) { b.slide = null; ev.push({ type: 'slideStop', x: b.x, y: b.y }); }
  }

  // 3. 炸弹倒计时，到 0 的爆炸；火焰碰到别的炸弹会把它当场引爆（连锁）
  for (const b of g.bombs) b.timer--;
  const queue = g.bombs.filter((b) => b.timer <= 0);
  const exploded = new Set(), boxes = new Set();
  while (queue.length) {
    const b = queue.shift();
    if (exploded.has(b)) continue;
    exploded.add(b);
    const owner = g.players.find((p) => p.id === b.owner);
    if (owner) owner.bombsPlaced--;
    const lit = [[b.x, b.y]];
    const ignite = (x, y) => { const i = y * W + x; g.flames[i] = RULES.flameTicks; g.flameOwner[i] = b.owner; g.items[i] = null; };
    ignite(b.x, b.y);
    for (const [dx, dy] of Object.values(DIRS)) {
      for (let k = 1; k <= b.range; k++) {
        const x = b.x + dx * k, y = b.y + dy * k, i = y * W + x;
        if (g.tiles[i] === WALL) break;
        ignite(x, y); lit.push([x, y]);
        if (g.tiles[i] === BOX) { boxes.add(i); if (b.pierce) continue; break; }   // 箱子挡住火焰（穿透炸弹不挡），本回合结束时才消失
        const other = bombAt(g, x, y);
        if (other && !exploded.has(other)) { queue.push(other); break; } // 火焰停在被引爆的炸弹上
      }
    }
    ev.push({ type: 'explode', x: b.x, y: b.y, owner: b.owner, tiles: lit });
  }
  if (exploded.size) g.bombs = g.bombs.filter((b) => !exploded.has(b));
  for (const i of boxes) {
    g.tiles[i] = FLOOR;
    if (g.hidden[i]) { g.items[i] = g.hidden[i]; g.hidden[i] = null; } // 刚掉出来的道具不会被同一回合的火焰烧掉
    ev.push({ type: 'box', x: i % W, y: (i / W) | 0, item: g.items[i] });
  }

  // 4. 缩圈：落下的墙压扁站在上面的人，压掉那里的炸弹（不爆）和道具
  const sd = g.tick - RULES.suddenDeathTick;
  if (sd >= 0 && sd % RULES.suddenDeathEvery === 0 && g.shrinkDone < g.shrink.length) {
    for (const i of g.shrink[g.shrinkDone++]) {
      const x = i % W, y = (i / W) | 0;
      g.tiles[i] = WALL; g.items[i] = null; g.hidden[i] = null; g.flames[i] = 0; g.flameOwner[i] = -1;
      const b = bombAt(g, x, y);
      if (b) { g.bombs = g.bombs.filter((q) => q !== b); const o = g.players.find((p) => p.id === b.owner); if (o) o.bombsPlaced--; }
      ev.push({ type: 'wall', x, y });
      for (const p of alive) if (p.alive && p.x === x && p.y === y) kill(g, p, 'wall', null, ev);
    }
  }

  // 4b. 炸弹雨：缩圈落完之后，每 rainEvery 回合在随机一块空地（没有炸弹）掉一颗无主炸弹（owner = -1）
  const rt = g.tick - shrinkEndTick(g);
  if (rt > 0 && rt % RULES.rainEvery === 0) {
    const free = [];
    for (let i = 0; i < g.tiles.length; i++) if (g.tiles[i] === FLOOR && !bombAt(g, i % W, (i / W) | 0)) free.push(i);
    if (free.length) {
      const rng = mulberry32(hashSeed(g.seed) ^ Math.imul(g.tick, 2654435761));
      const i = free[Math.floor(rng() * free.length)];
      g.bombs.push({ id: g.nextBombId++, x: i % W, y: (i / W) | 0, owner: -1, timer: RULES.rainFuse, range: RULES.rainRange, pierce: false, slide: null });
      ev.push({ type: 'rain', x: i % W, y: (i / W) | 0 });
    }
  }

  // 4c. 空投：落地前 airdropWarn 回合公布落点（g.airdrop），到点道具落在那一格（不管那里有什么，同格的人第 6 步就捡到）
  for (const t of airdropTicks()) {
    if (g.tick === t - RULES.airdropWarn) { g.airdrop = planAirdrop(g, t); if (g.airdrop) ev.push({ type: 'airdropWarn', x: g.airdrop.x, y: g.airdrop.y, tick: t, item: g.airdrop.type }); }
    if (g.tick === t && g.airdrop) {
      const a = g.airdrop, i = a.y * W + a.x;
      if (g.tiles[i] === FLOOR) { g.items[i] = a.type; ev.push({ type: 'airdrop', x: a.x, y: a.y, item: a.type }); }
      g.airdrop = null;
    }
  }

  // 5. 站在火里的人出局（击杀算给最后点燃这格的炸弹的主人）
  for (const p of alive) {
    const i = p.y * W + p.x;
    if (p.alive && g.flames[i] > 0) kill(g, p, 'flame', g.flameOwner[i], ev);
  }

  // 6. 捡道具（同一格站了几个人，每人都拿到）
  const taken = new Set();
  for (const p of alive) {
    if (!p.alive) continue;
    const i = p.y * W + p.x, it = g.items[i];
    if (!it) continue;
    if (it === 'bomb') p.bombLimit = Math.min(RULES.maxBombs, p.bombLimit + 1);
    else if (it === 'fire') p.range = Math.min(RULES.maxRange, p.range + 1);
    else if (it === 'speed') p.speed = Math.min(RULES.maxSpeed, p.speed + 1);
    else if (it === 'kick') p.kick = true;
    else if (it === 'pierce') p.pierce = true;
    taken.add(i);
    ev.push({ type: 'pickup', id: p.id, item: it, x: p.x, y: p.y });
  }
  for (const i of taken) g.items[i] = null;

  // 7. 火焰减一、移动冷却减一
  for (let i = 0; i < g.flames.length; i++) if (g.flames[i] > 0 && --g.flames[i] === 0) g.flameOwner[i] = -1;
  for (const p of g.players) if (p.cooldown > 0) p.cooldown--;

  // 8. 只剩一人（或没人）就结束。最后几个人同归于尽、或到回合上限还有几个人活着：
  //    击杀多的胜；击杀一样，道具攒得多的胜（炸弹上限 + 火力 + 速度 + 踢脚 + 穿透）；还一样才算平局
  const left = g.players.filter((p) => p.alive);
  if (left.length <= 1 || g.tick >= RULES.maxTicks) {
    g.over = true;
    let pool = left.length ? left : g.players.filter((p) => p.deathTick === g.tick);
    for (const score of [(p) => p.kills, (p) => power(p)]) {
      if (pool.length < 2) break;
      const best = Math.max(...pool.map(score));
      pool = pool.filter((p) => score(p) === best);
    }
    g.winner = pool.length === 1 ? pool[0].id : null;
    g.tiebreak = left.length !== 1 && g.winner != null;
    ev.push({ type: 'over', winner: g.winner, tiebreak: g.tiebreak });
  }
  return ev;
}

export const power = (p) => p.bombLimit + p.range + p.speed + (p.kick ? 1 : 0) + (p.pierce ? 1 : 0);

// 名次：冠军第 1（含同归于尽时按击杀判胜的），其余按出局先后，同一回合出局的并列。返回 { [id]: rank }
export function standings(g) {
  const key = (p) => (p.id === g.winner ? Infinity : p.alive ? 1e9 : p.deathTick);
  const out = {};
  for (const p of g.players) out[p.id] = 1 + g.players.filter((q) => key(q) > key(p)).length;
  return out;
}

// 给 bot 的视图：普通 JSON 对象，bot 拿到的是副本，改了也不影响比赛。字段说明见 BOT_SPEC.md。
export function botView(g, me) {
  const W = g.width, H = g.height;
  const grid = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) { const t = g.tiles[y * W + x]; row += t === WALL ? '#' : t === BOX ? '+' : '.'; }
    grid.push(row);
  }
  const flames = [], items = [];
  for (let i = 0; i < W * H; i++) {
    if (g.flames[i] > 0) flames.push({ x: i % W, y: (i / W) | 0, timer: g.flames[i] });
    if (g.items[i]) items.push({ x: i % W, y: (i / W) | 0, type: g.items[i] });
  }
  const next = [];
  for (let k = 0; k < 12 && g.shrinkDone + k < g.shrink.length; k++) {
    const tick = RULES.suddenDeathTick + (g.shrinkDone + k) * RULES.suddenDeathEvery;
    for (const i of g.shrink[g.shrinkDone + k]) next.push({ x: i % W, y: (i / W) | 0, tick, in: tick - g.tick });
  }
  return {
    tick: g.tick, me, width: W, height: H, grid,
    players: g.players.map((p) => ({
      id: p.id, x: p.x, y: p.y, alive: p.alive, bombLimit: p.bombLimit, bombsPlaced: p.bombsPlaced,
      range: p.range, speed: p.speed, cooldown: p.cooldown, moveInterval: RULES.moveInterval[p.speed],
      kick: p.kick, pierce: p.pierce,
    })),
    bombs: g.bombs.map((b) => ({ x: b.x, y: b.y, owner: b.owner, timer: b.timer, range: b.range, pierce: !!b.pierce, slide: b.slide || null })),
    flames, items,
    airdrop: { next: g.airdrop ? { ...g.airdrop, in: g.airdrop.tick - g.tick } : null, ticks: airdropTicks() },
    suddenDeath: { startTick: RULES.suddenDeathTick, every: RULES.suddenDeathEvery, next,
      rainStartTick: shrinkEndTick(g) + RULES.rainEvery, rainEvery: RULES.rainEvery },
    rules: { ...RULES, moveInterval: [...RULES.moveInterval], itemWeights: undefined, airdropItems: undefined },
  };
}

// 回放：每个座位一串字符，一回合一个字符。配合种子能完整重演一局。
export const encodeAction = (a) => CODE[a] || 's';
export const decodeAction = (c) => UNCODE[c] || 'stay';
