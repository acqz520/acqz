// 炸弹擂台 · 规则引擎
// 纯函数、确定性：同一个种子 + 同一串动作，结果一定相同。不碰 DOM，网页和 Node 擂台（tools/arena.mjs）共用这一份。
// 规则改了，要同步改 BOT_SPEC.md 里的「每回合怎么结算」，bot 是照那份文档写的。

export const RULES = Object.freeze({
  version: 4,            // 规则版本：bot 规格 BOT_SPEC.md 和评测成绩都按版本号对应（v4：加护盾和遥控引爆；v3：地图布局随机、空投落点随机、缩圈推迟到 720）
  width: 15,
  height: 13,
  bombFuse: 24,          // 放下后第 24 个回合爆炸
  flameTicks: 5,         // 火焰持续 5 个回合（含爆炸那一回合）
  startBombs: 1, maxBombs: 8,
  startRange: 2, maxRange: 8,
  maxSpeed: 2,
  moveInterval: [4, 3, 2], // 速度等级 0/1/2：走一格之后要隔几个回合才能再走
  boxDensity: [0.55, 0.8], // 箱子密度：每张图在这个范围里随机
  itemChance: 0.5,
  itemWeights: [['bomb', 4], ['fire', 4], ['speed', 2], ['kick', 1.5], ['pierce', 1], ['shield', 2]], // 遥控（remote）只从空投来
  // 踢脚（kick）：走向相邻的炸弹时把它踢出去，炸弹每回合滑一格直到被挡住。穿透（pierce）：之后放的炸弹火焰穿过箱子。
  guardTicks: 10,        // 护盾（shield，最多一层）：被火烧到时破掉、人不死，从那一回合起 10 个回合不怕火；挡不住缩圈的墙
  remoteFuse: 48,        // 遥控（remote）：之后放的炸弹是遥控弹，引信 48 回合；动作 detonate 让自己所有遥控弹的倒计时
  remoteDelay: 4,        //   压到 4，也就是从按下那回合数起第 4 回合爆（那回合算第 1 回合），给对手留一点反应时间
  airdropStart: 120,     // 空投：第 120 回合起每 70 回合空投一个道具，提前 40 回合公布落点；缩圈开始后停止
  airdropEvery: 70,      // 落点全图随机，但一定是有人走得到的空地（见 planAirdrop）
  airdropWarn: 40,
  airdropItems: [['kick', 1], ['pierce', 1], ['bomb', 1], ['fire', 1], ['shield', 1.5], ['remote', 1.5]],
  suddenDeathTick: 720,  // 从第 720 回合起缩圈：每 8 回合从外往里落一组（四向对称的）墙
  suddenDeathEvery: 8,
  shrinkRings: 4,        // 只缩外面 4 圈，中间留一块 5×3 的决战区
  rainEvery: 5,          // 缩圈结束后开始下炸弹雨：每 5 回合往决战区随机空地掉一颗无主炸弹
  rainFuse: 18,
  rainRange: 3,
  maxTicks: 1600,
});

export const ACTIONS = ['stay', 'up', 'down', 'left', 'right', 'bomb', 'detonate'];
export const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
export const FLOOR = 0, WALL = 1, BOX = 2;
// 四个出生角，座位号 = 玩家 id。两人对战用 0 和 3（对角）。
export const SPAWNS = [[1, 1], [RULES.width - 2, 1], [1, RULES.height - 2], [RULES.width - 2, RULES.height - 2]];
export const SEAT_ORDER = [0, 3, 1, 2];

const CODE = { stay: 's', up: 'u', down: 'd', left: 'l', right: 'r', bomb: 'b', detonate: 'x' };
const UNCODE = { s: 'stay', u: 'up', d: 'down', l: 'left', r: 'right', b: 'bomb', x: 'detonate' };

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

// 空投计划：第 n 次空投在哪个回合落地、落在哪、是什么。落点在公布时（落地前 airdropWarn 回合）按种子和回合号决定：
// 从全图的空地里挑，只挑至少一个活人现在就走得到（只走空地，不穿箱子）、最近的人离它 3–10 步的格子；
// 有两个人以上都走得到的格子，就只在这些格子里挑，好让大家去抢。都没有就放宽条件。快被缩圈压掉的格子不挑。
// 空投的道具火烧不掉（普通道具被火扫到就没了），只会被人捡走或者被缩圈的墙压掉。
export function airdropTicks() {
  const out = [];
  for (let t = RULES.airdropStart; t < RULES.suddenDeathTick; t += RULES.airdropEvery) out.push(t);
  return out;
}
function walkDist(g, sx, sy) {
  const W = g.width, d = new Int16Array(W * g.height).fill(-1), q = [sy * W + sx];
  d[q[0]] = 0;
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of Object.values(DIRS)) {
      const j = (y + dy) * W + x + dx;
      if (d[j] < 0 && g.tiles[j] === FLOOR) { d[j] = d[i] + 1; q.push(j); }
    }
  }
  return d;
}
function planAirdrop(g, tick) {
  const W = g.width, N = W * g.height;
  const dists = g.players.filter((p) => p.alive).map((p) => walkDist(g, p.x, p.y));
  const doomed = new Set(); // 落地后 80 回合内就要被缩圈压掉的格子不当落点
  g.shrink.forEach((grp, k) => { if (RULES.suddenDeathTick + k * RULES.suddenDeathEvery < tick + 80) for (const i of grp) doomed.add(i); });
  const tiers = [[], [], []]; // 0：两人以上走得到且远近合适；1：一人走得到且远近合适；2：任何空地
  for (let i = 0; i < N; i++) {
    if (g.tiles[i] !== FLOOR || doomed.has(i)) continue;
    const ds = dists.map((d) => d[i]).filter((v) => v >= 0);
    const near = ds.length ? Math.min(...ds) : -1;
    if (near >= 3 && near <= 10) (ds.length >= 2 ? tiers[0] : tiers[1]).push(i);
    tiers[2].push(i);
  }
  const free = tiers.find((t) => t.length);
  if (!free) return null;
  const rng = mulberry32(hashSeed(g.seed + ':drop') ^ Math.imul(tick, 2654435761));
  const i = free[Math.floor(rng() * free.length)];
  return { tick, x: i % W, y: (i / W) | 0, type: pickItem(rng, RULES.airdropItems) };
}

// 地图布局：每个种子先抽一种风格，再在风格里随机拆石柱、把石柱连成墙、撒碎石。
//   remove：每根石柱被拆掉的概率；join：石柱往右或往下连一格成墙的概率；add：空格变成碎石墙的概率。
export const MAP_STYLES = [
  { name: '经典棋盘', remove: 0, join: 0, add: 0 },
  { name: '开阔草场', remove: 0.6, join: 0, add: 0.03 },
  { name: '长廊', remove: 0.1, join: 0.6, add: 0 },
  { name: '碎石滩', remove: 0.4, join: 0.1, add: 0.14 },
  { name: '迷宫', remove: 0, join: 0.7, add: 0.05 },
  { name: '残垣', remove: 0.3, join: 0.35, add: 0.07 },
];

// 地图四向对称：只随机左上四分之一，其余镜像过去，箱子里藏的道具也一样，四个角机会均等。
// 不管什么风格，这些格子都不会是墙：出生点和旁边两格、出生点往外的两条路口，以及最后的 5×3 决战区（只留 (6,6)、(8,6) 两根石柱）。
// 生成后检查：所有非墙格子连成一片（箱子算通的），走不到的空格填成墙；四个出生角互相连不通就换一张重来。
function generate(seed, style) {
  const W = RULES.width, H = RULES.height, cx = (W - 1) / 2, cy = (H - 1) / 2, QW = cx + 1;
  const rng = mulberry32(hashSeed(seed));
  const forced = typeof style === 'string' ? MAP_STYLES.find((m) => m.name === style) : null;
  const pillar = (x, y) => x >= 2 && y >= 2 && x % 2 === 0 && y % 2 === 0;
  const keepOpen = (x, y) => (x <= 3 && y === 1) || (x === 1 && y <= 3) || (x >= cx - 2 && y >= cy - 1 && !(x === cx - 1 && y === cy));
  const mirror = (q) => {
    const full = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) full[y * W + x] = q[Math.min(y, H - 1 - y) * QW + Math.min(x, W - 1 - x)];
    return full;
  };
  for (let attempt = 0; ; attempt++) {
    const st = forced || (attempt < 30 ? MAP_STYLES[Math.floor(rng() * MAP_STYLES.length)] : MAP_STYLES[0]);
    const q = new Uint8Array(QW * (cy + 1));
    for (let y = 0; y <= cy; y++) for (let x = 0; x <= cx; x++) {
      if (x === 0 || y === 0) q[y * QW + x] = WALL;
      else if (pillar(x, y) && !(rng() < st.remove)) q[y * QW + x] = WALL;
    }
    for (let y = 2; y <= cy; y += 2) for (let x = 2; x <= cx; x += 2) {
      if (q[y * QW + x] !== WALL || !(rng() < st.join)) continue;
      const [jx, jy] = rng() < 0.5 ? [x + 1, y] : [x, y + 1];
      if (jx <= cx && jy <= cy) q[jy * QW + jx] = WALL;
    }
    for (let y = 1; y <= cy; y++) for (let x = 1; x <= cx; x++) if (rng() < st.add) q[y * QW + x] = WALL;
    for (let y = 1; y <= cy; y++) for (let x = 1; x <= cx; x++) {
      if (keepOpen(x, y)) q[y * QW + x] = FLOOR;
      if (x === cx - 1 && y === cy) q[y * QW + x] = WALL;
    }
    // 连通：从左上出生点往外走（箱子算通），走不到的格子填墙；四个出生点都要走得到
    const tiles = mirror(q), seen = new Uint8Array(W * H), stack = [W + 1];
    seen[W + 1] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of Object.values(DIRS)) {
        const j = (y + dy) * W + x + dx;
        if (!seen[j] && tiles[j] !== WALL) { seen[j] = 1; stack.push(j); }
      }
    }
    if (!SPAWNS.every(([x, y]) => seen[y * W + x]) && !forced && attempt < 40) continue;
    for (let i = 0; i < W * H; i++) if (!seen[i]) tiles[i] = WALL;
    // 箱子和箱子里的道具：同样只随机四分之一再镜像
    const density = RULES.boxDensity[0] + rng() * (RULES.boxDensity[1] - RULES.boxDensity[0]);
    const qi = new Array(QW * (cy + 1)).fill(null), qb = new Uint8Array(QW * (cy + 1));
    for (let y = 1; y <= cy; y++) for (let x = 1; x <= cx; x++) {
      if (tiles[y * W + x] === WALL || (y === 1 && x <= 2) || (x === 1 && y <= 2)) continue;
      if (rng() < density) { qb[y * QW + x] = 1; if (rng() < RULES.itemChance) qi[y * QW + x] = pickItem(rng); }
    }
    const hidden = new Array(W * H).fill(null);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = Math.min(y, H - 1 - y) * QW + Math.min(x, W - 1 - x), i = y * W + x;
      if (tiles[i] !== WALL && qb[k]) { tiles[i] = BOX; hidden[i] = qi[k]; }
    }
    return { tiles, hidden, style: st.name };
  }
}

// 缩圈顺序：一圈圈从外往里。每次落一组墙，一组是四向对称的几格（同一格的四个镜像），四个角同时受压，谁都不吃亏。
// 每圈从角上开始往边的中点推进。本来就是墙的格子跳过（传了 tiles 就按这张图算，不传按经典棋盘）。只缩 RULES.shrinkRings 圈，中间留决战区。返回 [[格子序号…], …]
export function shrinkOrder(W = RULES.width, H = RULES.height, rings = RULES.shrinkRings, tiles = null) {
  const cx = (W - 1) / 2, cy = (H - 1) / 2, groups = [];
  const pillar = tiles ? (x, y) => tiles[y * W + x] === WALL : (x, y) => x % 2 === 0 && y % 2 === 0;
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

// map：指定布局风格的名字（MAP_STYLES 里的 name），不传就按种子随机。
export function createGame({ seed = 'arena', seats = [true, true, true, true], map = null } = {}) {
  const W = RULES.width, H = RULES.height;
  const { tiles, hidden, style } = generate(seed, map);
  const rock = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) rock[i] = tiles[i] === WALL ? 1 : 0;
  const players = [];
  SPAWNS.forEach(([x, y], id) => {
    if (!seats[id]) return;
    players.push({
      id, x, y, alive: true,
      bombLimit: RULES.startBombs, bombsPlaced: 0, range: RULES.startRange, speed: 0, cooldown: 0, kick: false, pierce: false,
      shield: false, guard: 0, remote: false, // guard：破盾后还有几个回合不怕火
      kills: 0, suicide: false, deathTick: null, deathCause: null, killedBy: null,
      lastAction: 'stay', dir: 'down',
    });
  });
  return {
    seed: String(seed), tick: 0, width: W, height: H,
    mapName: style, rock, // rock：开局就有的墙（画面用来区分石墙和缩圈落下的砖）
    tiles, hidden, items: new Array(W * H).fill(null), armored: new Uint8Array(W * H), // armored：空投的道具，火烧不掉
    bombs: [], flames: new Uint8Array(W * H), flameOwner: new Int8Array(W * H).fill(-1), flameBy: new Int8Array(W * H).fill(-1), // flameOwner：烧到这格的炸弹是谁的；flameBy：那次连锁是谁的炸弹起的头
    players, shrink: shrinkOrder(W, H, RULES.shrinkRings, tiles), shrinkDone: 0,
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

// 这格的火算谁的：先看连锁是谁起的头，再看炸弹是谁的，都不是别人才算自己炸自己；只跟炸弹雨有关时是 -1
function flameCredit(g, i, id) {
  const by = [g.flameBy[i], g.flameOwner[i]];
  const other = by.find((o) => o >= 0 && o !== id);
  return other !== undefined ? other : by.includes(id) ? id : -1;
}

// 推进一个回合。actions[id] 是该座位这回合的动作字符串。返回这回合发生的事件（给画面和音效用）。
export function step(g, actions) {
  if (g.over) return [];
  const W = g.width, ev = [];
  g.tick++;
  const alive = g.players.filter((p) => p.alive);
  for (const p of alive) p.lastAction = normalizeAction(actions ? actions[p.id] : null);

  // 0. 遥控引爆：自己所有遥控弹的倒计时压到 remoteDelay（已经更短的不变），人这回合不动
  for (const p of alive) {
    if (p.lastAction !== 'detonate') continue;
    const mine = g.bombs.filter((b) => b.owner === p.id && b.remote && b.timer > RULES.remoteDelay);
    for (const b of mine) b.timer = RULES.remoteDelay;
    if (mine.length) ev.push({ type: 'detonate', id: p.id, x: p.x, y: p.y, bombs: mine.map((b) => [b.x, b.y]) });
  }

  // 1. 放炸弹（按座位号顺序；脚下已有炸弹或已到上限则无效）
  for (const p of alive) {
    if (p.lastAction !== 'bomb' || p.bombsPlaced >= p.bombLimit || bombAt(g, p.x, p.y)) continue;
    g.bombs.push({ id: g.nextBombId++, x: p.x, y: p.y, owner: p.id, timer: p.remote ? RULES.remoteFuse : RULES.bombFuse, range: p.range, pierce: p.pierce, remote: p.remote, slide: null });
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
  const starter = new Map(queue.map((b) => [b, b.owner])); // 每颗炸弹是被谁起头引爆的
  const exploded = new Set(), boxes = new Set();
  while (queue.length) {
    const b = queue.shift();
    if (exploded.has(b)) continue;
    exploded.add(b);
    const owner = g.players.find((p) => p.id === b.owner);
    if (owner) owner.bombsPlaced--;
    const lit = [[b.x, b.y]];
    const ignite = (x, y) => { const i = y * W + x; g.flames[i] = RULES.flameTicks; g.flameOwner[i] = b.owner; g.flameBy[i] = starter.get(b); if (!g.armored[i]) g.items[i] = null; };
    ignite(b.x, b.y);
    for (const [dx, dy] of Object.values(DIRS)) {
      for (let k = 1; k <= b.range; k++) {
        const x = b.x + dx * k, y = b.y + dy * k, i = y * W + x;
        if (g.tiles[i] === WALL) break;
        ignite(x, y); lit.push([x, y]);
        if (g.tiles[i] === BOX) { boxes.add(i); if (b.pierce) continue; break; }   // 箱子挡住火焰（穿透炸弹不挡），本回合结束时才消失
        const other = bombAt(g, x, y);
        if (other && !exploded.has(other)) { if (!starter.has(other)) starter.set(other, starter.get(b)); queue.push(other); break; } // 火焰停在被引爆的炸弹上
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
      g.tiles[i] = WALL; g.items[i] = null; g.armored[i] = 0; g.hidden[i] = null; g.flames[i] = 0; g.flameOwner[i] = -1; g.flameBy[i] = -1;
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
      g.bombs.push({ id: g.nextBombId++, x: i % W, y: (i / W) | 0, owner: -1, timer: RULES.rainFuse, range: RULES.rainRange, pierce: false, remote: false, slide: null });
      ev.push({ type: 'rain', x: i % W, y: (i / W) | 0 });
    }
  }

  // 4c. 空投：落地前 airdropWarn 回合公布落点（g.airdrop），到点道具落在那一格（不管那里有什么，同格的人第 6 步就捡到）
  for (const t of airdropTicks()) {
    if (g.tick === t - RULES.airdropWarn) { g.airdrop = planAirdrop(g, t); if (g.airdrop) ev.push({ type: 'airdropWarn', x: g.airdrop.x, y: g.airdrop.y, tick: t, item: g.airdrop.type }); }
    if (g.tick === t && g.airdrop) {
      const a = g.airdrop, i = a.y * W + a.x;
      if (g.tiles[i] === FLOOR) { g.items[i] = a.type; g.armored[i] = 1; ev.push({ type: 'airdrop', x: a.x, y: a.y, item: a.type }); }
      g.airdrop = null;
    }
  }

  // 5. 站在火里的人出局（击杀归属见 flameCredit）；有护盾的破盾不死，接着 guardTicks 回合（含这回合）不怕火
  for (const p of alive) {
    const i = p.y * W + p.x;
    if (!p.alive || g.flames[i] === 0 || p.guard > 0) continue;
    if (p.shield) { p.shield = false; p.guard = RULES.guardTicks; ev.push({ type: 'shield', id: p.id, x: p.x, y: p.y, by: flameCredit(g, i, p.id) }); continue; }
    kill(g, p, 'flame', flameCredit(g, i, p.id), ev);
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
    else if (it === 'shield') p.shield = true;
    else if (it === 'remote') p.remote = true;
    taken.add(i);
    ev.push({ type: 'pickup', id: p.id, item: it, x: p.x, y: p.y });
  }
  for (const i of taken) { g.items[i] = null; g.armored[i] = 0; }

  // 7. 火焰减一、移动冷却减一、破盾后的无敌回合减一
  for (let i = 0; i < g.flames.length; i++) if (g.flames[i] > 0 && --g.flames[i] === 0) { g.flameOwner[i] = -1; g.flameBy[i] = -1; }
  for (const p of g.players) { if (p.cooldown > 0) p.cooldown--; if (p.guard > 0) p.guard--; }

  // 8. 只剩一人（或没人）就结束。最后几个人同归于尽、或到回合上限还有几个人活着：
  //    击杀多的胜；击杀一样，道具攒得多的胜（炸弹上限 + 火力 + 速度 + 踢脚 + 穿透 + 护盾 + 遥控）；还一样才算平局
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

export const power = (p) => p.bombLimit + p.range + p.speed + (p.kick ? 1 : 0) + (p.pierce ? 1 : 0) + (p.shield ? 1 : 0) + (p.remote ? 1 : 0);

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
    if (g.items[i]) items.push({ x: i % W, y: (i / W) | 0, type: g.items[i], airdrop: !!g.armored[i] });
  }
  const next = [];
  for (let k = 0; k < 12 && g.shrinkDone + k < g.shrink.length; k++) {
    const tick = RULES.suddenDeathTick + (g.shrinkDone + k) * RULES.suddenDeathEvery;
    for (const i of g.shrink[g.shrinkDone + k]) next.push({ x: i % W, y: (i / W) | 0, tick, in: tick - g.tick });
  }
  return {
    tick: g.tick, me, width: W, height: H, grid, mapName: g.mapName,
    players: g.players.map((p) => ({
      id: p.id, x: p.x, y: p.y, alive: p.alive, bombLimit: p.bombLimit, bombsPlaced: p.bombsPlaced,
      range: p.range, speed: p.speed, cooldown: p.cooldown, moveInterval: RULES.moveInterval[p.speed],
      kick: p.kick, pierce: p.pierce, shield: p.shield, guard: p.guard, remote: p.remote,
    })),
    bombs: g.bombs.map((b) => ({ x: b.x, y: b.y, owner: b.owner, timer: b.timer, range: b.range, pierce: !!b.pierce, remote: !!b.remote, slide: b.slide || null })),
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
