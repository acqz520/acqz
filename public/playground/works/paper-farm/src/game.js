// 纸间农场 / game.js: the rules, the save, the paper UI, the sounds and the input of the farm game. The rules are the
// flat version's (flat.html) unchanged; the picture is the pop-up world of world.js.
// URL switches (for testing and review frames): ?fresh (start a new farm, ignore the save; nothing is saved),
// ?nosave, ?season=0-3, ?hour=6.5, ?wx=rain|storm|fog|snow|..., ?demo (a planted field), ?ui=0 (no paper UI), ?speed=0
import { createWorld } from './world.js';
import { COLS, ROWS, idx, MAP, FARM, isDoor, isShop, isBox, isScare, walkable, inMap, DIRS, HOME, tileX, tileZ, toTile } from './farm-map.js';
import { ZIGZAG, PAV } from './builds.js';

const Q = new URLSearchParams(location.search);
const SEASON_DAYS = 7, SEASONS = ['春', '夏', '秋', '冬'], WEEK = ['一', '二', '三', '四', '五', '六', '日'];
export const CROPS = {
  radish: { name: '萝卜', season: 0, seed: 20, sell: 45, days: 4, regrow: 0, shape: 'root', color: '#e0566e' },
  strawberry: { name: '草莓', season: 0, seed: 60, sell: 50, days: 6, regrow: 3, shape: 'bush', color: '#d8344a' },
  tomato: { name: '番茄', season: 1, seed: 40, sell: 35, days: 6, regrow: 3, shape: 'bush', color: '#e5532f' },
  corn: { name: '玉米', season: 1, seed: 70, sell: 110, days: 8, regrow: 0, shape: 'tall', color: '#f2c641' },
  pumpkin: { name: '南瓜', season: 2, seed: 80, sell: 190, days: 8, regrow: 0, shape: 'vine', color: '#e8862d' },
  eggplant: { name: '茄子', season: 2, seed: 30, sell: 40, days: 5, regrow: 3, shape: 'long', color: '#6d3f8f' },
  cabbage: { name: '白菜', season: 3, seed: 30, sell: 70, days: 5, regrow: 0, shape: 'head', color: '#c4e09a' },
  frostberry: { name: '霜莓', season: 3, seed: 50, sell: 40, days: 4, regrow: 2, shape: 'bush', color: '#7fb6e0' },
};
const WX = {
  sunny: { name: '晴', dark: 0, rain: 0, snow: 0, fog: 0, wind: 0.12, cloud: 0.09, temp: 3 },
  cloudy: { name: '多云', dark: 0.08, rain: 0, snow: 0, fog: 0, wind: 0.3, cloud: 0.6, temp: 0 },
  rain: { name: '小雨', dark: 0.24, rain: 0.55, snow: 0, fog: 0, wind: 0.3, cloud: 0.8, temp: -3, waters: true },
  storm: { name: '雷暴', dark: 0.46, rain: 1, snow: 0, fog: 0, wind: 0.85, cloud: 1, temp: -2, waters: true },
  windy: { name: '大风', dark: 0.03, rain: 0, snow: 0, fog: 0, wind: 1, cloud: 0.35, temp: -2 },
  fog: { name: '雾', dark: 0.05, rain: 0, snow: 0, fog: 1, wind: 0.06, cloud: 0, temp: -1 },
  snow: { name: '雪', dark: 0.1, rain: 0, snow: 1, fog: 0, wind: 0.25, cloud: 0.75, temp: -3, waters: true },
};
const WX_TABLE = [
  { sunny: 40, cloudy: 20, rain: 25, windy: 10, fog: 5 },
  { sunny: 45, cloudy: 10, rain: 15, storm: 20, windy: 5, fog: 5 },
  { sunny: 30, cloudy: 20, rain: 20, windy: 20, fog: 10 },
  { sunny: 25, cloudy: 20, snow: 40, windy: 5, fog: 10 },
];
const BASE_TEMP = [15, 28, 17, -2];
const SAVE_KEY = 'paper-farm-v1';
const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t, rnd = (a, b) => a + Math.random() * (b - a);
function pick(tb) { let s = 0; for (const k in tb) s += tb[k]; let r = Math.random() * s; for (const k in tb) { r -= tb[k]; if (r <= 0) return k; } return Object.keys(tb)[0]; }
function rollWx(season) { const tb = WX_TABLE[season]; const a = pick(tb); let b = null, at = 0; if (Math.random() < 0.3) { const t2 = { ...tb }; delete t2[a]; b = pick(t2); at = 10 + Math.floor(Math.random() * 7); } return { a, b, at }; }
function newState() { return { v: 1, year: 1, season: 0, day: 1, hour: 6, gold: 250, energy: 120, maxEnergy: 120, can: 25, canMax: 25, tool: 0, seeds: { radish: 12, strawberry: 3 }, produce: {}, ship: {}, tiles: new Array(COLS * ROWS).fill(null), today: { a: 'sunny', b: null, at: 0 }, tomorrow: rollWx(0), forced: null, snow: 0, wet: 0, px: HOME[0], py: HOME[1], dir: 0 }; }
const NOSAVE = Q.has('fresh') || Q.has('nosave') || Q.has('demo');
function load() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && s.v === 1 && Array.isArray(s.tiles) && s.tiles.length === COLS * ROWS) return s; } catch (e) { /* a broken save starts a new farm */ } return null; }

// a reload (season change, reset) carries the farm in window.name too: in a sandboxed iframe localStorage throws
const CARRY = 'paper-farm:';
function carried() { try { const n = window.name || ''; if (!n.startsWith(CARRY)) return null; window.name = ''; const s = JSON.parse(n.slice(CARRY.length)); return s && s.v === 1 && Array.isArray(s.tiles) && s.tiles.length === COLS * ROWS ? s : null; } catch (e) { return null; } }
let S = carried() || (Q.has('fresh') || Q.has('demo') ? null : load());
const fresh = !S; if (!S) S = newState();
// test switches
if (Q.has('season')) { S.season = clamp(+Q.get('season') | 0, 0, 3); S.today = rollWx(S.season); S.tomorrow = rollWx(S.season); if (!Q.has('wx')) S.today = { a: S.season === 3 ? 'snow' : 'sunny', b: null, at: 0 }; }
if (Q.has('hour')) S.hour = clamp(+Q.get('hour'), 0, 23.9);
if (Q.has('wx') && WX[Q.get('wx')]) S.forced = Q.get('wx');
if (Q.has('demo')) {   // a planted field: every stage of this season's two crops, some watered (review frames)
  const ids = Object.keys(CROPS).filter((id) => CROPS[id].season === S.season);
  for (let y = 6; y <= 11; y++) for (let x = 3; x <= 12; x++) {
    if (y === 11 && x > 8) continue;
    const id = ids[(y + (x > 7 ? 1 : 0)) % 2], d = CROPS[id], col = x - 3;
    S.tiles[idx(x, y)] = y === 6 && x > 9 ? { w: false, crop: null } : { w: (x + y) % 3 !== 0, crop: { id, age: Math.min(d.days, Math.round(col / 9 * d.days * 1.1)), dead: false } };
  }
  S.tiles[idx(4, 11)].crop.dead = true;
  S.produce = { [ids[0]]: 4, [ids[1]]: 2 }; S.gold = 480; S.px = 8; S.py = 5; S.dir = 0; S.seeds[ids[0]] = 6; S.seeds[ids[1]] = 4;
}

// ---- the world ----------------------------------------------------------------------------------------------------
const world = createWorld({ season: S.season, tiles: S.tiles, heroAt: walkable(S.px, S.py) ? [S.px, S.py] : HOME, dir0: S.dir | 0 });
const curWx = () => S.forced || (S.today.b && S.hour >= S.today.at ? S.today.b : S.today.a);
let lastWx = curWx();
const vis = { ...WX[lastWx] };
let speed = Q.has('speed') ? Math.max(0, +Q.get('speed')) : 1, paused = speed === 0, sheetOpen = false, lastInput = 'key', hover = null;
if (paused) speed = 1;

function save() {
  if (NOSAVE) return;
  try { const [tx, ty] = world.heroTile(); if (walkable(tx, ty)) { S.px = tx; S.py = ty; } S.dir = world.heroDir(); localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* storage full or blocked: play on */ }
}
const syncTile = (k, animate = true) => { const t = S.tiles[k]; world.setSoil(k, t); world.setCrop(k, t, CROPS, { animate }); };
const syncAll = () => { for (let k = 0; k < S.tiles.length; k++) syncTile(k); };

// ---- rules (as the flat version) ----------------------------------------------------------------------------------
function items() {
  const a = [{ kind: 'hoe', name: '锄头', tip: '在田里翻地，也能清掉枯萎的作物' }, { kind: 'can', name: '水壶', tip: '给翻过的地浇水；空了去池塘边打水' }, { kind: 'hand', name: '收获篮', tip: '收熟了的作物，或看看还要几天' }];
  for (const id in CROPS) { const d = CROPS[id]; if (d.season === S.season || (S.seeds[id] || 0) > 0) a.push({ kind: 'seed', id, name: d.name + '种子', tip: `${SEASONS[d.season]}季 · ${d.days}天成熟${d.regrow ? ` · 收后${d.regrow}天再结` : ''} · 卖 ${d.sell}` }); }
  return a;
}
const curItem = () => { const a = items(); S.tool = clamp(S.tool, 0, a.length - 1); return a[S.tool]; };
function spend(n) { if (S.energy < n) { toast('太累了……回屋上床睡一觉，或去亭子里歇歇'); return false; } S.energy -= n; return true; }
function swing(it) { world.setTool(it.kind); world.swing(); }
const watersNow = () => !!WX[curWx()].waters;
function actionable(x, y) {
  if (!inMap(x, y)) return false;
  if (isDoor(x, y) || isShop(x, y) || isBox(x, y) || isScare(x, y)) return true;
  const it = curItem(), k = idx(x, y), tl = S.tiles[k];
  if (MAP[k] === 2) return it.kind === 'can';
  if (tl && tl.crop && !tl.crop.dead && tl.crop.age >= CROPS[tl.crop.id].days) return true;
  if (it.kind === 'hoe') return FARM(x, y) && (!tl || (tl.crop && tl.crop.dead));
  if (it.kind === 'can') return !!tl && !tl.w;
  if (it.kind === 'seed') return !!tl && !tl.crop;
  return !!(tl && tl.crop);
}
const SCARE = ['稻草人：今天的风是从西边来的。', '稻草人：乌鸦都被我吓跑啦。', '稻草人：下雨天我最开心，不用站着晒太阳。', '稻草人：听说冬天的霜莓特别甜。'];
function act(x, y) {
  if (!inMap(x, y)) return;
  if (isDoor(x, y)) return enterHouse();
  if (isShop(x, y)) return openShop();
  if (isBox(x, y)) return openShip();
  if (isScare(x, y)) return toast(SCARE[Math.random() * SCARE.length | 0]);
  const it = curItem(), k = idx(x, y), tl = S.tiles[k];
  if (tl && tl.crop && !tl.crop.dead && tl.crop.age >= CROPS[tl.crop.id].days) return harvest(x, y, tl);
  if (MAP[k] === 2) return fillCan(it);
  if (it.kind === 'hoe') {
    if (!FARM(x, y)) return toast('只能在缝线围起来的田里开垦');
    if (tl && tl.crop && tl.crop.dead) { if (!spend(2)) return; tl.crop = null; swing(it); Sound.play('hoe'); syncTile(k); return toast('清掉了枯萎的作物'); }
    if (tl) return toast(tl.crop ? '这里已经种上了' : '这块地已经翻好了，换种子播种吧');
    if (!spend(3)) return; S.tiles[k] = { w: watersNow(), crop: null }; swing(it); Sound.play('hoe'); syncTile(k); return;
  }
  if (it.kind === 'can') {
    if (!tl) return toast('先用锄头（1）翻地再浇水');
    if (tl.w) return toast('这块地已经是湿的了');
    if (S.can <= 0) return toast('水壶空了，去小溪或池塘边打水');
    if (!spend(2)) return; S.can--; tl.w = true; swing(it); Sound.play('water'); syncTile(k); renderToolbar(); return;
  }
  if (it.kind === 'hand') {
    if (tl && tl.crop && tl.crop.dead) return toast('枯萎了，用锄头清掉');
    if (tl && tl.crop) { const d = CROPS[tl.crop.id]; return toast(`${d.name}还要 ${d.days - tl.crop.age} 天${tl.w ? '' : '，今天还没浇水'}`); }
    return toast('这里没有能收的东西');
  }
  const d = CROPS[it.id];
  if (!tl) return toast('先用锄头（1）翻地');
  if (tl.crop) return toast('这里已经有作物了');
  if (d.season !== S.season) return toast(`${d.name}只能在${SEASONS[d.season]}天种`);
  if (!(S.seeds[it.id] > 0)) return toast(`没有${d.name}种子了，去种子铺买`);
  if (!spend(1)) return; S.seeds[it.id]--; tl.crop = { id: it.id, age: 0, dead: false }; swing(it); Sound.play('plant'); syncTile(k); renderToolbar();
}
function harvest(x, y, tl) {
  const id = tl.crop.id, d = CROPS[id]; S.produce[id] = (S.produce[id] || 0) + 1;
  if (d.regrow) tl.crop.age = d.days - d.regrow; else tl.crop = null;
  swing({ kind: 'hand' }); Sound.play('harvest'); syncTile(idx(x, y)); toast(`+1 ${d.name}`); renderBag();
}
function fillCan(it = curItem()) { if (it.kind === 'can') { if (S.can >= S.canMax) return toast('水壶已经是满的'); S.can = S.canMax; swing(it); Sound.play('fill'); toast('水壶装满了'); renderToolbar(); } else toast('换成水壶（2）就能在这里打水'); }
// ---- inside the cottage: the door opens the house (world.js folds the front wall and the roof away), the bed sleeps,
// the calendar tells tomorrow's weather, the rest are small things to look at
const HOUSE_SAY = {
  stove: ['灶膛里的火还旺着，锅里温着粥。', '灶台擦得锃亮，墙上挂着一串干辣椒。'],
  cupboard: ['碗柜里摞着青花碗，还有一罐腌萝卜。', '柜门吱呀一声，飘出一股米香。'],
  table: ['八仙桌上一盏油灯，一壶凉茶。', '桌上压着一张字条：「记得给田里浇水」。'],
  cat: ['小猫在草垫上打呼噜，摸了摸它的头。', '小猫睁开一只眼，又睡了。', '喵——'],
};
function enterHouse() { const H0 = world.house; startRoute([[tileX(2), tileZ(4), 0.3], [H0.IN0[0], H0.IN0[1], 0.3]], () => { world.face(3); toast('进屋了：走到炕边按空格睡觉，看看墙上的日历'); }); }
function houseAct(t) {
  if (!t) return toast('屋里很暖和。走到炕边按空格睡觉，看看墙上的日历');
  if (t.id === 'bed') return openSleep();
  if (t.id === 'calendar') return openCalendar();
  const a = HOUSE_SAY[t.id]; toast(a[Math.random() * a.length | 0]);
}
function bfs(start, goals) {
  const gs = new Set(goals.map((g) => g[0] + ',' + g[1])), sk = start[0] + ',' + start[1]; if (gs.has(sk)) return [];
  const prev = new Map([[sk, null]]), q = [start];
  while (q.length) { const [cx, cy] = q.shift(); for (const [dx, dy] of DIRS) { const nx = cx + dx, ny = cy + dy, k = nx + ',' + ny; if (prev.has(k) || !walkable(nx, ny)) continue; prev.set(k, cx + ',' + cy); if (gs.has(k)) { const path = []; let c = k; while (c !== sk) { path.unshift(c.split(',').map(Number)); c = prev.get(c); } return path; } q.push([nx, ny]); } }
  return null;
}
function faceTo(x, y) { const [hx, hy] = world.heroTile(), dx = x - hx, dy = y - hy; if (Math.abs(dx) > Math.abs(dy)) world.face(dx < 0 ? 1 : 2); else if (dy) world.face(dy < 0 ? 3 : 0); }
// clicking: act on a tile when he stands next to it, else walk there (steering the paper puppet through waypoints:
// tile centres outside; inside the cottage and over the zigzag bridge, the world's own aisles)
let route = null;
const tilePts = (path) => path.map(([tx, ty]) => [tileX(tx), tileZ(ty), 1.2]);
const ZZ_END = [15, 8];                                                 // the pond path's last tile, where the zigzag starts
const zigIn = () => { const p = world.heroPos(), pts = ZIGZAG.map(([x, z]) => [x, z, 0.4]), near = pts.reduce((bi, q, i) => (Math.hypot(q[0] - p.x, q[1] - p.z) < Math.hypot(pts[bi][0] - p.x, pts[bi][1] - p.z) ? i : bi), 0); return pts.slice(near); };
const zigOut = () => { const p = world.heroPos(), pts = ZIGZAG.map(([x, z]) => [x, z, 0.4]), near = pts.reduce((bi, q, i) => (Math.hypot(q[0] - p.x, q[1] - p.z) < Math.hypot(pts[bi][0] - p.x, pts[bi][1] - p.z) ? i : bi), pts.length - 1); return pts.slice(0, near + 1).reverse(); };
/** where he is and the waypoints that bring him back to the tile map: [start tile, prefix waypoints] */
function exitPrefix() {
  if (world.house.inside) { const p = world.heroPos(); return [HOME, [...world.house.pathOut([p.x, p.z]).map(([x, z]) => [x, z, 0.4]), [tileX(HOME[0]), tileZ(HOME[1]), 0.4]]]; }
  const p = world.heroPos();
  if (world.pond.onDeck(p.x, p.z)) return [ZZ_END, [...(world.pond.inPavilion(p.x, p.z, p.y) ? [[PAV.x - PAV.a / 2 + 0.2, ZIGZAG[ZIGZAG.length - 1][1], 0.4]] : []), ...zigOut(), [tileX(ZZ_END[0]), tileZ(ZZ_END[1]), 0.5]]];
  return [world.heroTile(), []];
}
const lead = (pre, start) => (pre.length ? pre : tilePts([start]));
function clickTile(x, y) {
  if (!inMap(x, y)) return;
  const [start, pre] = exitPrefix(), [hx, hy] = start;
  if (actionable(x, y)) {
    if (!pre.length && Math.abs(hx - x) + Math.abs(hy - y) === 1) { stopRoute(); faceTo(x, y); act(x, y); return; }
    const goals = DIRS.map(([dx, dy]) => [x + dx, y + dy]).filter(([a, b]) => walkable(a, b));
    const path = bfs([hx, hy], goals); if (path) startRoute([...lead(pre, start), ...tilePts(path)], () => { faceTo(x, y); act(x, y); }); else toast('走不过去');
  } else if (walkable(x, y)) { const path = bfs([hx, hy], [[x, y]]); if (path) startRoute([...lead(pre, start), ...tilePts(path)], null); }
}
/** a click on a world point: something in the open house, or the pavilion and its bridge */
function clickPoint(pt) {
  const H0 = world.house;
  if (H0.open && pt.x > H0.rect.xl && pt.x < H0.rect.xr && pt.z > H0.rect.zb && pt.z < H0.rect.zf) {
    let t = null, bd = 2.2; for (const q of H0.TARGETS) { const d = Math.hypot(q.x - pt.x, q.z - pt.z); if (d < bd) { bd = d; t = q; } }
    if (!t) return true;
    const p = world.heroPos(), r = H0.pathTo(t.id, H0.inside ? [p.x, p.z] : H0.IN0), pre = H0.inside ? [] : [[tileX(2), tileZ(4), 0.3]];
    startRoute([...pre, ...r.pts.map(([x, z]) => [x, z, 0.3])], () => { world.face(r.dir); houseAct(t); });
    return true;
  }
  if (world.pond.onDeck(pt.x, pt.z)) {
    const seat = [PAV.x, PAV.z + 1.3, 0.3], sit = () => world.face(0);   // the south bench, looking out over the pond
    const p = world.heroPos(); if (world.pond.onDeck(p.x, p.z)) { startRoute([...(world.pond.inPavilion(p.x, p.z, p.y) ? [] : zigIn()), [PAV.x, PAV.z, 0.4], seat], sit); return true; }
    const [start, pre] = exitPrefix(), path = bfs(start, [ZZ_END]);
    if (!path) { toast('走不过去'); return true; }
    startRoute([...lead(pre, start), ...tilePts(path), [tileX(ZZ_END[0]), tileZ(ZZ_END[1]), 0.5], ...ZIGZAG.map(([x, z]) => [x, z, 0.4]), [PAV.x, PAV.z, 0.4], seat], sit);
    return true;
  }
  return false;
}
function startRoute(pts, pending) { route = { path: pts.map(([x, z, tol]) => ({ x, z, tol: tol ?? 1.2 })), pending, best: Infinity, stuck: 0 }; }
function stopRoute() { if (route) world.steer(null); route = null; }
function followRoute(dt) {
  if (!route) return;
  if (sheetOpen) { stopRoute(); return; }
  const p = world.heroPos();
  if (route.path.length) {
    const q = route.path[0], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.35 || (route.path.length > 1 && d < q.tol)) { route.path.shift(); route.best = Infinity; route.stuck = 0; if (!route.path.length) world.steer(null); return; }
    world.steer(dx, dz);
    if (d < route.best - 0.03) { route.best = d; route.stuck = 0; } else if ((route.stuck += dt) > 1.2) { stopRoute(); toast('走不过去'); }
    return;
  }
  world.steer(null);
  const pend = route.pending; route = null;
  if (pend) pend();
}
function waterAll() { let n = 0; S.tiles.forEach((tl, k) => { if (tl && !tl.w) { tl.w = true; n++; world.setSoil(k, tl); } }); return n; }
const WX_MSG = { rain: '下雨了，田里不用浇水了', storm: '雷暴来了！作物都喝饱了水', snow: '下雪了，地里盖上了一层白', windy: '起风了，树叶被吹得到处跑', fog: '起雾了', cloudy: '云多起来了', sunny: '放晴了' };
function onWxChange(from, to) { if (WX[to].waters) waterAll(); toast(WX_MSG[to]); renderPanel(); }
function newDay(passed) {
  stopRoute();
  const earned = []; let total = 0; for (const id in S.ship) { const n = S.ship[id]; if (n > 0) { earned.push([id, n]); total += n * CROPS[id].sell; } } S.ship = {}; S.gold += total;
  let grown = 0, ripe = 0, dried = 0;
  for (const tl of S.tiles) { if (!tl || !tl.crop || tl.crop.dead) continue; if (tl.w) { tl.crop.age++; grown++; } else dried++; if (tl.crop.age >= CROPS[tl.crop.id].days) ripe++; }
  const oldSeason = S.season; S.day++; if (S.day > SEASON_DAYS) { S.day = 1; S.season = (S.season + 1) % 4; if (S.season === 0) S.year++; }
  let withered = 0; if (S.season !== oldSeason) for (const tl of S.tiles) if (tl && tl.crop && !tl.crop.dead && CROPS[tl.crop.id].season !== S.season) { tl.crop.dead = true; withered++; }
  for (const tl of S.tiles) if (tl) tl.w = false;
  S.today = S.tomorrow; const nextSeason = S.day === SEASON_DAYS ? (S.season + 1) % 4 : S.season; S.tomorrow = rollWx(nextSeason);
  let lost = 0; if (passed) { lost = Math.min(100, Math.floor(S.gold * 0.1)); S.gold -= lost; }
  S.energy = passed ? Math.round(S.maxEnergy * 0.6) : S.maxEnergy; S.hour = 6;
  lastWx = curWx(); if (WX[lastWx].waters) waterAll();
  S.px = HOME[0]; S.py = HOME[1]; S.dir = 0;
  const dayLabel = `${SEASONS[S.season]} · 第${S.day}天`;
  const html = `<h2>${passed ? '你在田边睡着了……' : '早上好！'}</h2>
    <p class="sub">${dayLabel}，周${WEEK[(S.day - 1) % 7]}${S.season !== oldSeason ? ` · 进入${SEASONS[S.season]}天了` : ''}</p>
    <p>昨晚出货收入 <span class="big">${total}</span></p>
    ${earned.length ? `<p class="sub">${earned.map(([id, n]) => `${CROPS[id].name} ×${n}`).join('，')}</p>` : ''}
    ${lost ? `<p>有人把你背回了家，放在炕上，诊费 ${lost} 纸币。</p>` : ''}
    <p>作物：${grown} 株长大了一天${dried ? `，${dried} 株昨天没喝到水` : ''}${ripe ? `，${ripe} 株可以收了` : ''}${withered ? `；${withered} 株不合季节，枯萎了` : ''}</p>
    <div class="forecast">${wxIcon(S.today.a)}<span>今天 ${wxText(S.today)}</span></div>
    <div class="foot"><button class="btn primary" data-act="close" type="button">出门干活</button></div>`;
  if (S.season !== oldSeason) { S.pendingMorning = html; reloadWorld(); return; }   // a new season: the world is printed again
  world.wakeAtBed();
  syncAll(); renderToolbar(); renderBag(); renderPanel(); save();
  openSheet(html);
}
function reloadWorld() { if (NOSAVE) { S.px = HOME[0]; S.py = HOME[1]; } try { window.name = CARRY + JSON.stringify(S); } catch (e) { /* ignore */ } if (!NOSAVE) try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } const q = new URLSearchParams(location.search); for (const k of ['season', 'hour', 'wx', 'demo', 'fresh']) q.delete(k); if (NOSAVE) q.set('nosave', '1'); location.search = q.toString(); }
const wxText = (d) => WX[d.a].name + (d.b ? `，${d.at}:00 转${WX[d.b].name}` : '');
function temp() { const h = S.hour; return Math.round(BASE_TEMP[S.season] + WX[curWx()].temp + Math.sin((h - 9) / 24 * Math.PI * 2) * 4); }

// ---- paper UI --------------------------------------------------------------------------------------------------------
function toast(msg) { const box = $('#toasts'), el = document.createElement('div'); el.className = 'toast card'; el.textContent = msg; box.appendChild(el); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => el.remove(), 2600); }
function openSheet(html) { $('#sheet').innerHTML = html; $('#backdrop').hidden = false; sheetOpen = true; stopRoute(); dispatchEvent(new Event('blur')); const b = $('#sheet .btn.primary') || $('#sheet .btn'); b && b.focus(); Sound.play('flap'); }
function closeSheet() { $('#backdrop').hidden = true; sheetOpen = false; world.H.renderer.domElement.focus({ preventScroll: true }); }
const clock = () => { const h = Math.floor(S.hour), m = Math.floor((S.hour - h) * 6) * 10; return `${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`; };
function openSleep() { openSheet(`<h2>上炕睡觉？</h2><p>现在是 ${clock()}。睡一觉会恢复体力，出货箱里的东西今晚结账。</p><div class="forecast">${wxIcon(S.tomorrow.a)}<span>明天 ${wxText(S.tomorrow)}</span></div><div class="foot"><button class="btn" data-act="close" type="button">再干会儿</button><button class="btn primary" data-act="sleep" type="button">睡觉</button></div>`); }
// the wall calendar: today, tomorrow's weather (the same forecast the sleep sheet and the panel show), the season's days
function openCalendar() {
  const left = SEASON_DAYS - S.day, next = SEASONS[(S.season + 1) % 4];
  openSheet(`<h2>墙上的日历</h2><p class="sub">第${S.year}年 · ${SEASONS[S.season]} · 第${S.day}天 · 周${WEEK[(S.day - 1) % 7]}</p>
    <div class="forecast">${wxIcon(curWx())}<span>今天 ${wxText(S.today)}</span></div>
    <div class="forecast">${wxIcon(S.tomorrow.a)}<span>明天 ${wxText(S.tomorrow)}</span></div>
    <p>${left > 0 ? `再过 ${left} 天就是${next}天了。` : `明天就是${next}天了，不合季节的作物会枯萎。`}${WX[S.tomorrow.a].waters ? '明天有雨雪，田里不用浇水。' : ''}</p>
    <div class="foot"><button class="btn primary" data-act="close" type="button">知道了</button></div>`);
}
function openShop() {
  const list = Object.entries(CROPS).filter(([, d]) => d.season === S.season);
  openSheet(`<h2>种子铺</h2><p class="sub">${SEASONS[S.season]}季的种子 · 你有 ${S.gold} 纸币</p><div class="list">${list.map(([id, d]) => `<div class="item"><span data-ic="seed:${id}"></span><span><div class="nm">${d.name}种子 · ${d.seed}</div><div class="ds">${d.days}天成熟${d.regrow ? `，收后每${d.regrow}天再结` : ''} · 卖 ${d.sell} · 有 ${S.seeds[id] || 0} 包</div></span><span class="act"><button class="btn small" data-act="buy" data-id="${id}" data-n="1" type="button" ${S.gold < d.seed ? 'disabled' : ''}>买1</button><button class="btn small" data-act="buy" data-id="${id}" data-n="5" type="button" ${S.gold < d.seed * 5 ? 'disabled' : ''}>买5</button></span></div>`).join('')}
  <div class="item"><span data-ic="can"></span><span><div class="nm">大水壶 · 400</div><div class="ds">容量 25 → 45</div></span><span class="act"><button class="btn small" data-act="can" type="button" ${S.canMax > 25 || S.gold < 400 ? 'disabled' : ''}>${S.canMax > 25 ? '已买' : '买'}</button></span></div></div>
  <div class="foot"><button class="btn" data-act="close" type="button">离开</button></div>`);
  fillIcons();
}
function openShip() {
  const inv = Object.entries(S.produce).filter(([, n]) => n > 0), box = Object.entries(S.ship).filter(([, n]) => n > 0);
  const val = (a) => a.reduce((s, [id, n]) => s + n * CROPS[id].sell, 0);
  openSheet(`<h2>出货箱</h2><p class="sub">今晚睡觉时按单价结账</p><div class="list">${inv.length ? inv.map(([id, n]) => `<div class="item"><span data-ic="p:${id}"></span><span><div class="nm">${CROPS[id].name} ×${n}</div><div class="ds">单价 ${CROPS[id].sell} · 共 ${n * CROPS[id].sell}</div></span><span class="act"><button class="btn small" data-act="ship" data-id="${id}" type="button">放进去</button></span></div>`).join('') : '<p class="sub">背包里还没有作物，先去田里收一些。</p>'}</div>
  ${box.length ? `<p>箱子里已有：${box.map(([id, n]) => `${CROPS[id].name}×${n}`).join('，')}，今晚可得 <b>${val(box)}</b></p>` : ''}
  <div class="foot"><button class="btn" data-act="close" type="button">关上</button>${inv.length ? `<button class="btn primary" data-act="shipall" type="button">全部放进去（${val(inv)}）</button>` : ''}</div>`);
  fillIcons();
}
function openHelp() {
  openSheet(`<h2>怎么玩</h2><ul class="howto">
    <li><kbd>WASD</kbd> / 方向键走动，<kbd>空格</kbd> 或 <kbd>E</kbd> 对面前的格子用工具（地上的墨圈就是要干活的那一格）</li>
    <li>直接点地块也行：小人会走过去干活；按住拖动可以稍微转转视角</li>
    <li><kbd>1</kbd>–<kbd>9</kbd> 换工具，<kbd>Q</kbd> / <kbd>R</kbd> 前后切换：锄头翻地 → 种子 → 水壶浇水</li>
    <li>水壶空了去小溪或右下角的池塘打水；下雨、下雪天不用浇</li>
    <li>熟了的作物插着小红旗，点一下就收，放进门口的出货箱，夜里结账</li>
    <li>走进屋门，屋子会像立体书一样打开：走到炕边按空格睡觉，墙上的日历能看明天的天气；过了午夜会累倒在田边</li>
    <li>累了可以走九曲桥去池塘中的亭子坐坐，体力会慢慢恢复</li></ul>
    <div class="foot"><button class="btn primary" data-act="close" type="button">知道了</button></div>`);
}
const fillIcons = () => document.querySelectorAll('#sheet [data-ic]').forEach((el) => { const v = el.dataset.ic; const c = v.startsWith('seed:') ? iconCanvas({ kind: 'seed', id: v.slice(5) }) : v.startsWith('p:') ? produceCanvas(v.slice(2)) : iconCanvas({ kind: v }); el.appendChild(c); });
$('#sheet').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act;
  if (a === 'close') closeSheet();
  else if (a === 'sleep') { closeSheet(); newDay(false); }
  else if (a === 'buy') { const id = b.dataset.id, n = +b.dataset.n, cost = CROPS[id].seed * n; if (S.gold >= cost) { S.gold -= cost; S.seeds[id] = (S.seeds[id] || 0) + n; Sound.play('coin'); renderToolbar(); openShop(); toast(`买了 ${n} 包${CROPS[id].name}种子`); } }
  else if (a === 'can') { if (S.gold >= 400 && S.canMax === 25) { S.gold -= 400; S.canMax = 45; S.can = 45; Sound.play('coin'); renderToolbar(); openShop(); } }
  else if (a === 'ship') { const id = b.dataset.id; S.ship[id] = (S.ship[id] || 0) + S.produce[id]; S.produce[id] = 0; Sound.play('coin'); renderBag(); openShip(); }
  else if (a === 'shipall') { for (const id in S.produce) if (S.produce[id] > 0) { S.ship[id] = (S.ship[id] || 0) + S.produce[id]; S.produce[id] = 0; } Sound.play('coin'); renderBag(); openShip(); }
});
$('#backdrop').addEventListener('click', (e) => { if (e.target.id === 'backdrop') closeSheet(); });

// cut-paper icons: the coloured piece, its cut edge (a pale sliver on the lit upper-left edges, a thin dark line), ink
const DPR = Math.min(2, window.devicePixelRatio || 1);
const INK = '#5a3a28', CORE = '#fbf6ea';
function cut(g, path, fill) {
  g.save(); g.fillStyle = fill; path(); g.fill(); g.clip();
  g.translate(1.1, 1.1); g.strokeStyle = 'rgba(251,246,234,.75)'; g.lineWidth = 2.2; path(); g.stroke(); g.translate(-1.1, -1.1);
  g.strokeStyle = 'rgba(74,44,34,.85)'; g.lineWidth = 2; path(); g.stroke(); g.restore();
}
const ellP = (g, x, y, rx, ry, rot = 0) => () => { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); };
const polyP = (g, pts) => () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
function drawIcon(g, it) {
  if (it.kind === 'hoe') { g.strokeStyle = '#8a5a36'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(-12, 14); g.lineTo(9, -9); g.stroke(); cut(g, polyP(g, [[3, -16], [18, -10], [14, -2], [6, -8]]), '#9aa4ad'); }
  else if (it.kind === 'can') { g.strokeStyle = '#3d6f85'; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(8, 0); g.lineTo(17, -9); g.stroke(); g.beginPath(); g.arc(-2, -8, 7, Math.PI, 0); g.stroke(); cut(g, () => { g.beginPath(); g.roundRect(-13, -6, 22, 18, 4); }, '#4f8fa8'); const lv = S.can / S.canMax; g.fillStyle = 'rgba(200,232,246,.85)'; g.fillRect(-10, 9 - 12 * lv, 16, 12 * lv); }
  else if (it.kind === 'hand') { g.strokeStyle = '#8a6038'; g.lineWidth = 2.5; g.beginPath(); g.arc(0, -3, 11, Math.PI, 0); g.stroke(); cut(g, polyP(g, [[-15, -3], [15, -3], [11, 13], [-11, 13]]), '#c09060'); g.strokeStyle = 'rgba(90,58,40,.6)'; g.lineWidth = 1.2; for (let k = -10; k <= 10; k += 5) { g.beginPath(); g.moveTo(k, -3); g.lineTo(k * 0.75, 13); g.stroke(); } cut(g, ellP(g, -5, -6, 4, 4), '#e0566e'); cut(g, ellP(g, 4, -6, 4, 4), '#f2c641'); }
  else { const d = CROPS[it.id]; cut(g, polyP(g, [[-11, -14], [11, -14], [12, 13], [-12, 14]]), '#f0e2c4'); g.fillStyle = '#c9b48a'; g.fillRect(-10, -13, 21, 5); cut(g, ellP(g, 0, 3, 6.5, 6.5), d.color); g.fillStyle = '#5d9a43'; g.beginPath(); g.ellipse(3, -3, 3, 1.6, -0.6, 0, 7); g.fill(); }
}
function iconCanvas(it, size = 40) { const c = document.createElement('canvas'); c.width = c.height = size * DPR; const g = c.getContext('2d'); g.scale(DPR * size / 40, DPR * size / 40); g.translate(20, 20); drawIcon(g, it); return c; }
function produceCanvas(id, size = 40) {
  const c = document.createElement('canvas'); c.width = c.height = size * DPR; const g = c.getContext('2d'), d = CROPS[id]; g.scale(DPR * size / 40, DPR * size / 40); const m = 20;
  if (d.shape === 'long') cut(g, ellP(g, m, m + 2, 6, 12, 0.4), d.color); else if (d.shape === 'tall') cut(g, ellP(g, m, m, 7, 13, 0.3), d.color); else if (d.shape === 'vine') cut(g, ellP(g, m, m + 2, 15, 11), d.color);
  else if (d.shape === 'head') { cut(g, ellP(g, m, m + 2, 13, 11), '#8fc06a'); cut(g, ellP(g, m, m + 1, 8, 7), d.color); } else cut(g, ellP(g, m, m + 3, 9, 9), d.color);
  cut(g, ellP(g, m + 2, m - 9, 5, 2.5, -0.5), '#5d9a43'); return c;
}
function renderToolbar() {
  const a = items(), bar = $('#toolbar'); bar.innerHTML = '';
  a.forEach((it, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'slot' + (i === S.tool ? ' on' : '') + (it.kind === 'seed' && (CROPS[it.id].season !== S.season || !(S.seeds[it.id] > 0)) ? ' off' : ''); b.title = it.name; b.setAttribute('aria-label', it.name);
    b.appendChild(iconCanvas(it)); if (i < 9) { const k = document.createElement('span'); k.className = 'key'; k.textContent = i + 1; b.appendChild(k); }
    const n = it.kind === 'seed' ? (S.seeds[it.id] || 0) : it.kind === 'can' ? S.can : null; if (n !== null) { const s = document.createElement('span'); s.className = 'cnt'; s.textContent = n; b.appendChild(s); }
    b.addEventListener('click', () => { S.tool = i; renderToolbar(); }); bar.appendChild(b);
  });
  const it = curItem(); $('#itemInfo').innerHTML = `<b>${it.name}</b> · ${it.tip}`; world.setTool(it.kind);
}
function renderBag() { const inv = Object.entries(S.produce).filter(([, n]) => n > 0); $('#bag').innerHTML = inv.length ? '背包：' + inv.map(([id, n]) => `<span class="p">${CROPS[id].name} ×${n}</span>`).join('') : '背包是空的，熟了的作物收下来就会放进这里'; }
function wxIcon(w) {
  const sun = '<circle cx="16" cy="16" r="6" fill="#e8a83a" stroke="#5a3a28" stroke-width="1.2"/><g stroke="#d9952a" stroke-width="2.4" stroke-linecap="round"><path d="M16 3v4M16 25v4M3 16h4M25 16h4M6.8 6.8l2.8 2.8M22.4 22.4l2.8 2.8M6.8 25.2l2.8-2.8M22.4 9.6l2.8-2.8"/></g>';
  const cl = (f = '#f4ead6', y = 0) => `<path d="M9 ${24 + y}h14a5 5 0 0 0 0-10 7 7 0 0 0-13.4 2A4 4 0 0 0 9 ${24 + y}z" fill="${f}" stroke="#5a3a28" stroke-width="1.4"/>`;
  const m = { sunny: sun, cloudy: '<g transform="translate(-5 -5) scale(.75)">' + sun + '</g>' + cl(), rain: cl('#dfe4e6', -4) + '<g stroke="#3f6f8f" stroke-width="2" stroke-linecap="round"><path d="M11 25l-2 4M17 25l-2 4M23 25l-2 4"/></g>',
    storm: cl('#a9b1bd', -4) + '<path d="M17 21l-4 6h4l-2 5 6-8h-4l2-3z" fill="#e8a83a" stroke="#8a6a20" stroke-width=".8"/>',
    windy: '<g fill="none" stroke="#5a3a28" stroke-width="2.4" stroke-linecap="round"><path d="M4 12h16a4 4 0 1 0-4-4"/><path d="M4 18h21a4 4 0 1 1-4 4"/><path d="M4 24h10"/></g>',
    fog: '<g stroke="#7f8a90" stroke-width="2.6" stroke-linecap="round"><path d="M5 11h22M8 16h18M5 21h22M10 26h14"/></g>',
    snow: '<g stroke="#4f7fa8" stroke-width="2.2" stroke-linecap="round"><path d="M16 4v24M5.6 10l20.8 12M5.6 22L26.4 10"/><path d="M13 6l3 3 3-3M13 26l3-3 3 3"/></g>' };
  return `<svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">${m[w]}</svg>`;
}
function renderHud() {
  $('#hDate').textContent = `${SEASONS[S.season]} · 第${S.day}天`; $('#hWeek').textContent = `周${WEEK[(S.day - 1) % 7]} · 第${S.year}年`;
  $('#hClock').textContent = clock(); const w = curWx(); $('#hWxIcon').innerHTML = wxIcon(w); $('#hWx').textContent = WX[w].name; $('#hTemp').textContent = temp() + '°C';
  $('#hGold').textContent = S.gold; $('#hEnergy').style.width = (S.energy / S.maxEnergy * 100) + '%'; $('#hEnergyN').textContent = `${S.energy}/${S.maxEnergy}`;
  $('#mTemp').textContent = temp() + '°C'; $('#mWind').textContent = Math.round(vis.wind * 7) + ' 级';
  $('#mSnow').textContent = S.snow < 0.05 ? '无' : S.snow < 0.4 ? '薄薄一层' : S.snow < 0.8 ? '积了不少' : '厚厚一层';
  $('#mWet').textContent = S.wet > 0.6 ? '湿漉漉' : S.wet > 0.15 ? '有点潮' : '干燥';
  $('#pauseBadge').hidden = !paused;
}
function renderPanel() {
  const w = curWx(); $('#wxBigIcon').innerHTML = wxIcon(w); $('#wxName').textContent = WX[w].name;
  $('#wxLine').textContent = S.forced ? '手动指定中，点「自动」回到天气预报' : '今天 ' + wxText(S.today);
  $('#forecast').innerHTML = `${wxIcon(S.tomorrow.a)}<span>明天 ${wxText(S.tomorrow)}</span>`;
  $('#wxChips').innerHTML = [['auto', '自动']].concat(Object.entries(WX).map(([k, v]) => [k, v.name])).map(([k, n]) => `<button type="button" class="chip${(k === 'auto' ? !S.forced : S.forced === k) ? ' on' : ''}" data-wx="${k}">${k === 'auto' ? '' : wxIcon(k)}${n}</button>`).join('');
  $('#speedChips').innerHTML = [[0, '暂停'], [1, '1×'], [3, '3×'], [8, '8×']].map(([v, n]) => `<button type="button" class="chip${(v === 0 ? paused : !paused && speed === v) ? ' on' : ''}" data-sp="${v}">${n}</button>`).join('');
}
$('#wxChips').addEventListener('click', (e) => { const b = e.target.closest('[data-wx]'); if (!b) return; S.forced = b.dataset.wx === 'auto' ? null : b.dataset.wx; renderPanel(); });
$('#speedChips').addEventListener('click', (e) => { const b = e.target.closest('[data-sp]'); if (!b) return; const v = +b.dataset.sp; if (v === 0) paused = !paused; else { paused = false; speed = v; } renderPanel(); renderHud(); });
const seasonSel = $('#seasonSel'); seasonSel.value = S.season;
seasonSel.addEventListener('change', () => { S.season = +seasonSel.value; S.day = 1; S.tomorrow = rollWx(S.season); S.today = rollWx(S.season); S.forced = null; S.tool = 0; S.pendingToast = `切到${SEASONS[S.season]}天了，种子铺换了新货`; reloadWorld(); });
let resetArm = 0;
$('#resetBtn').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (Date.now() - resetArm < 3000) { S = newState(); try { localStorage.removeItem(SAVE_KEY); } catch (_) { /* ignore */ } S.pendingToast = '新的农场，新的开始'; reloadWorld(); }
  else { resetArm = Date.now(); b.textContent = '再点一次确认'; setTimeout(() => { b.textContent = '重新开始'; }, 3000); }
});
$('#soundBtn').addEventListener('click', (e) => { Sound.toggle(); e.currentTarget.textContent = Sound.on ? '关闭声音' : '打开声音'; world.setSound(Sound.on); });
$('#helpBtn').addEventListener('click', openHelp);

// ---- sound: synthesised on the spot, soft, off until the player turns it on -----------------------------------------
const Sound = { ctx: null, on: false,
  init() {
    const A = new (window.AudioContext || window.webkitAudioContext)(); this.ctx = A; const len = A.sampleRate * 2, buf = A.createBuffer(1, len, A.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; this.buf = buf;
    this.master = A.createGain(); this.master.gain.value = 0.55; const lp = A.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; this.master.connect(lp); lp.connect(A.destination);
    const loop = (type, f, q) => { const s = A.createBufferSource(); s.buffer = buf; s.loop = true; const fl = A.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = A.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.master); s.start(); return g; };
    this.rain = loop('bandpass', 1500, 0.6); this.wind = loop('lowpass', 420, 0.8);
  },
  toggle() { try { if (!this.ctx) this.init(); this.on = !this.on; this.on ? this.ctx.resume() : this.ctx.suspend(); } catch (e) { this.on = false; toast('这个浏览器放不了声音'); } },
  update(t) { if (!this.on) return; const n = this.ctx.currentTime; this.rain.gain.setTargetAtTime(vis.rain * 0.32, n, 0.4); this.wind.gain.setTargetAtTime(vis.wind * 0.18 * (0.65 + 0.35 * Math.sin(t * 0.8)), n, 0.4); },
  noise(dur, type, f, vol) { const A = this.ctx, s = A.createBufferSource(); s.buffer = this.buf; const fl = A.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = A.createGain(), n = A.currentTime; g.gain.setValueAtTime(vol, n); g.gain.exponentialRampToValueAtTime(0.001, n + dur); s.connect(fl); fl.connect(g); g.connect(this.master); s.start(n, Math.random()); s.stop(n + dur); },
  tone(f, dur, type = 'triangle', vol = 0.1, f2) { const A = this.ctx, o = A.createOscillator(), g = A.createGain(), n = A.currentTime; o.type = type; o.frequency.setValueAtTime(f, n); if (f2) o.frequency.exponentialRampToValueAtTime(f2, n + dur); g.gain.setValueAtTime(0.0001, n); g.gain.linearRampToValueAtTime(vol, n + 0.01); g.gain.exponentialRampToValueAtTime(0.001, n + dur); o.connect(g); g.connect(this.master); o.start(n); o.stop(n + dur); },
  play(k) {
    if (!this.on) return;
    ({ hoe: () => { this.noise(0.12, 'lowpass', 500, 0.45); this.tone(110, 0.1, 'triangle', 0.05); }, water: () => this.noise(0.35, 'highpass', 2500, 0.14), fill: () => this.noise(0.6, 'bandpass', 800, 0.25), plant: () => this.tone(420, 0.12, 'triangle', 0.08, 520),
      harvest: () => { this.tone(660, 0.1, 'triangle', 0.08); setTimeout(() => this.tone(880, 0.14, 'triangle', 0.08), 90); }, coin: () => { this.tone(990, 0.08, 'triangle', 0.06); setTimeout(() => this.tone(1320, 0.12, 'triangle', 0.06), 70); },
      flap: () => this.noise(0.18, 'bandpass', 1200, 0.12) })[k]?.();
  },
  thunder() { if (!this.on) return; this.noise(2.8, 'lowpass', 170, 0.9); this.noise(0.6, 'lowpass', 600, 0.4); },
  chirp() { if (!this.on) return; this.tone(2600, 0.09, 'sine', 0.03, 3400); setTimeout(() => this.tone(2900, 0.08, 'sine', 0.025, 3600), 130); } };

// ---- input -------------------------------------------------------------------------------------------------------
const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const canvas = world.H.renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('aria-label', '农场画面：方向键移动，空格使用工具，或直接点击地块');
function hideHint() { const h = $('#hint'); if (h && !h.classList.contains('gone')) h.classList.add('gone'); }
// capture phase: while a sheet is open the farmer stands still (the harness never sees the walking keys)
addEventListener('keydown', (e) => {
  const tg = e.target.tagName; if (tg === 'INPUT' || tg === 'SELECT' || tg === 'TEXTAREA') return;
  if (sheetOpen) { if (MOVE.has(e.code)) { e.stopImmediatePropagation(); } if (e.key === 'Escape') closeSheet(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (MOVE.has(e.code)) { lastInput = 'key'; stopRoute(); hideHint(); if (tg === 'BUTTON') e.target.blur(); return; }
  if (k === ' ' || k === 'e' || k === 'j') { e.preventDefault(); if (tg === 'BUTTON') e.target.blur(); lastInput = 'key'; hideHint(); if (!e.repeat) { stopRoute(); actAhead(); } }
  else if (/^[1-9]$/.test(k)) { const n = +k - 1; if (n < items().length) { S.tool = n; renderToolbar(); } }
  else if (k === 'q') { S.tool = (S.tool + items().length - 1) % items().length; renderToolbar(); }
  else if (k === 'r') { S.tool = (S.tool + 1) % items().length; renderToolbar(); }
}, true);
/** the action key: inside the house the thing he faces; with the can, water right ahead (the stream's bank is grass
 *  tiles, so the printed water decides); else the tile in front of him */
function actAhead() {
  if (world.house.inside) return houseAct(world.house.target(world.facing()));
  if (curItem().kind === 'can' && world.waterAhead()) return fillCan();
  const [x, y] = facingTile(); act(x, y);
}
function facingTile() { const [hx, hy] = world.heroTile(), d = DIRS[world.heroDir()]; return [hx + d[0], hy + d[1]]; }
let down = null;
canvas.addEventListener('pointerdown', (e) => { if (sheetOpen) return; down = { x: e.clientX, y: e.clientY }; hideHint(); });
canvas.addEventListener('pointerup', (e) => {
  if (!down || sheetOpen) { down = null; return; }
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null; if (moved > 8) return;
  const pt = world.pickPoint(e.clientX, e.clientY); if (pt && clickPoint(pt)) { lastInput = 'key'; return; }
  const t = world.pick(e.clientX, e.clientY); if (!t) return; lastInput = 'pointer'; hover = e.pointerType === 'mouse' ? t : null; clickTile(t[0], t[1]);
});
canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; hover = world.pick(e.clientX, e.clientY); lastInput = 'pointer'; canvas.style.cursor = hover ? 'none' : 'default'; });
canvas.addEventListener('pointerleave', () => { hover = null; });
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
addEventListener('pagehide', save);
if (innerWidth >= 1280) { $('#panel').classList.add('open'); $('#panelToggle').setAttribute('aria-expanded', 'true'); }
$('#panelToggle').addEventListener('click', () => { const p = $('#panel'); p.classList.toggle('open'); $('#panelToggle').setAttribute('aria-expanded', p.classList.contains('open')); });

// ---- the loop (driven by the harness clock, so __papercraft.step / paperFarm.step advance the game too) --------------
let hudT = 0, saveT = 0, birdT = 4, boltT = 3, TT = 0, pavMin = 0;
function update(dt) {
  TT += dt;
  const running = !paused && !sheetOpen, gdt = running ? dt * speed : 0;
  if (running) { S.hour += gdt / 6; if (S.hour >= 24) { S.hour = 24; newDay(true); return; } if (S.hour >= 23 && S.hour - gdt / 6 < 23) toast('已经 23 点了，该回屋上炕睡觉了'); }
  // the pavilion: sitting out of the sun restores 1 energy every 10 game minutes (never past the maximum)
  if (running && world.inPavilion()) {
    if (!S.pavTold) { S.pavTold = true; toast('在亭子里歇歇脚：每过 10 分钟恢复 1 点体力'); }
    pavMin += gdt * 10; while (pavMin >= 10) { pavMin -= 10; if (S.energy < S.maxEnergy) S.energy = Math.min(S.maxEnergy, S.energy + 1); }
  } else pavMin = 0;
  const w = curWx(); if (w !== lastWx) { const from = lastWx; lastWx = w; onWxChange(from, w); }
  const tw = WX[w], r = 1 - Math.exp(-dt * 0.9); for (const k of ['dark', 'rain', 'snow', 'fog', 'wind', 'cloud']) vis[k] = lerp(vis[k], tw[k], r);
  if (vis.snow > 0.4) S.snow = Math.min(1, S.snow + gdt * 0.035); else S.snow = Math.max(0, S.snow - gdt * (S.season === 3 ? (w === 'sunny' ? 0.006 : 0.0015) : 0.04));
  if (vis.rain > 0.3) S.wet = Math.min(1, S.wet + gdt * 0.2); else S.wet = Math.max(0, S.wet - gdt * 0.02);
  followRoute(dt);
  // storms: lightning in the key light, thunder a moment later
  if (w === 'storm' && vis.rain > 0.6) { boltT -= dt; if (boltT <= 0) { boltT = rnd(3, 8); world.lightning(); setTimeout(() => Sound.thunder(), rnd(250, 900)); } }
  world.setEnv({ hour: S.hour, vis, snowCover: S.snow, wet: S.wet }, dt);
  const t = temp(); world.setOutfit({ rain: vis.rain > 0.3, cold: t <= 6 });
  // the ink mark: the tile under the mouse, or the tile in front of him
  let mk = null;
  if (!sheetOpen && world.house.inside && lastInput !== 'pointer') { const tg = world.house.target(world.facing()); if (tg) world.setMarkAt(tg.x, tg.y, tg.z, true); else world.setMark(null); }
  else {
    if (!sheetOpen) mk = lastInput === 'pointer' ? hover : facingTile();
    world.setMark(mk && inMap(mk[0], mk[1]) ? mk : null, mk ? actionable(mk[0], mk[1]) || (curItem().kind === 'can' && lastInput !== 'pointer' && world.waterAhead()) : false);
  }
  Sound.update(TT);
  birdT -= dt; if (birdT <= 0) { birdT = rnd(3, 8); if (w === 'sunny' && S.hour < 12 && S.season !== 3) Sound.chirp(); }
  hudT -= dt; if (hudT <= 0) { hudT = 0.25; renderHud(); }
  saveT -= dt; if (saveT <= 0) { saveT = 5; save(); }
}
world.H.onStep((t, dt) => update(Math.min(0.1, dt)));
world.start(CROPS);
if (Q.get('ui') === '0' || Q.has('capture')) document.body.classList.add('noui');
renderToolbar(); renderBag(); renderPanel(); renderHud();

// ---- debug handle --------------------------------------------------------------------------------------------------
window.paperFarm = {
  get state() { return S; }, world, CROPS, WX, act, clickTile, actionable, newDay, save, openShop, openShip, closeSheet, renderToolbar,
  get sheetOpen() { return sheetOpen; }, get route() { return route; }, get vis() { return vis; },
  /** advance the game (and the world) by sec seconds of real time on a fixed clock; stops the real-time loop */
  step(sec, fps = 30) { return window.__papercraft.step(sec, fps); }, resume() { window.__papercraft.resume(); },
  place(tx, ty, dir = 0) { stopRoute(); world.place(tx, ty, dir); }, tool(kind, id) { const i = items().findIndex((it) => it.kind === kind && (!id || it.id === id)); if (i >= 0) { S.tool = i; renderToolbar(); } return i; },
  setHour(h) { S.hour = h; }, setWeather(k) { S.forced = k || null; renderPanel(); }, setSpeed(v) { if (v === 0) paused = true; else { paused = false; speed = v; } renderPanel(); },
  heroTile: () => world.heroTile(), facingTile, sheetText: () => (sheetOpen ? $('#sheet').innerText : null),
  actAhead, clickPoint, enterHouse, openCalendar, get house() { return world.house; }, get pond() { return world.pond; },
  heroPos: () => { const p = world.heroPos(); return { x: p.x, y: p.y, z: p.z }; },
};

// welcome
const pendingMorning = S.pendingMorning, pendingToast = S.pendingToast; delete S.pendingMorning; delete S.pendingToast;
if (pendingMorning) world.H.cue(0.05, () => world.wakeAtBed());   // a new season's first morning: he wakes on the kang too
setTimeout(() => {
  if (pendingMorning) { openSheet(pendingMorning); if (pendingToast) toast(pendingToast); save(); return; }
  if (pendingToast) { toast(pendingToast); save(); return; }
  if (Q.has('capture')) return;
  if (fresh) { toast('欢迎来到纸间农场！'); setTimeout(() => toast('先用锄头在缝线围起来的田里翻地'), 900); setTimeout(() => toast('点地块或用 WASD + 空格都能干活'), 1800); }
  else toast('欢迎回来，农场还是你离开时的样子');
}, 600);
