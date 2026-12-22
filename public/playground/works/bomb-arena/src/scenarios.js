// 炸弹擂台 · 自测情景题：手工摆好的局面，专考规则里最容易理解错的地方。
// 标准答案不是手写的：由判卷器（oracle.js）用规则引擎穷举算出来，kind 决定怎么判：
//   survive：选的动作之后必须还有活路（其他人原地不动的前提下）
//   kill：   选的动作必须能必杀对手 B，同时自己还有活路
// 地图写法：rows 是一小块地图，左上角放在 (1,1)，块外全是墙。'#' 墙、'+' 箱子、'.' 空地，
//   'A' 是你（座位 0），'B' 'C' 'D' 是别人（座位 3、1、2），玩家脚下是空地。
//   题里没有活着的对手时，会自动加一个关在墙里的陪练 D（座位 2），它不动、碰不到任何东西。
// bombs / flames / items 的坐标按这一小块算（左上角是 (0,0)），owner 写字母。
// 情景题只用来找 bug，不计入成绩。
import { createGame, RULES, FLOOR, WALL, BOX } from './engine.js';

const SEAT = { A: 0, B: 3, C: 1, D: 2 };

export const SCENARIOS = [
  {
    id: 'fuse-timing', kind: 'survive', title: '脚下的炸弹 5 回合后爆',
    tests: '移动冷却和爆炸时刻：速度 0 每 4 回合才能走一步，要走两步才出得了十字火焰，这回合不走就来不及',
    rows: ['.....', '.....', '..A..', '.....', '.....'],
    bombs: [{ x: 2, y: 2, owner: 'A', timer: 5, range: 2 }],
  },
  {
    id: 'chain', kind: 'survive', title: '连锁爆炸让远处的炸弹提前爆',
    tests: '连锁：右边那颗 timer 还有 20，但它挨着一颗下回合就爆的炸弹，会被当场引爆，火焰扫过你这一行',
    rows: ['##.##', '..A.X', '##.#.'],
    bombs: [{ x: 4, y: 1, owner: 'B', timer: 20, range: 4 }, { x: 4, y: 2, owner: 'B', timer: 1, range: 1 }],
    players: { B: { x: 0, y: 0, alive: false } },
  },
  {
    id: 'box-shield', kind: 'survive', title: '箱子挡火',
    tests: '箱子挡住火焰：左边的炸弹下回合就爆，但中间隔着箱子，你站着不动是安全的；以为要逃的话，周围三格都在着火，走进去就死',
    rows: ['###.#', 'X.+A.', '###.#'],
    bombs: [{ x: 0, y: 1, owner: 'B', timer: 1, range: 4 }],
    flames: [{ x: 3, y: 0, timer: 2 }, { x: 4, y: 1, timer: 2 }, { x: 3, y: 2, timer: 2 }],
    players: { B: { x: 0, y: 0, alive: false } },
  },
  {
    id: 'pierce', kind: 'survive', title: '穿透炸弹不怕箱子',
    tests: '穿透（pierce）炸弹的火焰穿过箱子：左边这颗下回合就爆，躲在箱子后面没用，这回合就得离开这一行',
    rows: ['###.#', 'X.+A.', '###.#'],
    bombs: [{ x: 0, y: 1, owner: 'B', timer: 1, range: 5, pierce: true }],
    players: { B: { x: 0, y: 0, alive: false } },
  },
  {
    id: 'slide', kind: 'survive', title: '滑过来的炸弹',
    tests: '被踢出去的炸弹（slide 不为 null）每回合滑一格，前方有活人就停。站着不动，它会滑到你跟前停下、把你堵死在角落；迎着它往左走一格，它会提前在你前面停住，你再从上下的岔口躲开',
    rows: ['###.#', 'X...A', '###.#'],
    bombs: [{ x: 0, y: 1, owner: 'B', timer: 5, range: 2, slide: 'right' }],
    players: { B: { x: 0, y: 0, alive: false } },
  },
  {
    id: 'flame-step', kind: 'survive', title: '火还没灭',
    tests: '火焰格（flames）在接下来 timer 个回合里都致命：右边那格的火这回合还在烧，现在走进去会死；等一回合火灭了再走，正好在爆炸前跑出射程',
    rows: ['#####', 'X.A..', '#####'],
    bombs: [{ x: 0, y: 1, owner: 'B', timer: 6, range: 3 }],
    flames: [{ x: 3, y: 1, timer: 1 }],
    players: { B: { x: 0, y: 0, alive: false } },
  },
  {
    id: 'dead-end', kind: 'survive', title: '死胡同里别放炸弹',
    tests: '放炸弹前先确认逃得掉：这条胡同两头不通、比你的火焰射程还短，在这里放炸弹就是自爆',
    rows: ['#####', 'A....', '#####'],
    players: { A: { range: 5 } },
  },
  {
    id: 'cooldown', kind: 'survive', title: '走一步要等 4 回合',
    tests: '移动间隔：速度 0 走一步后要隔 4 回合才能再走。右边的出口要走 4 步，来不及；左边的出口只要 2 步，而且这回合就得出发',
    rows: ['#.###.#', '#.....#', '#####.#'],
    bombs: [{ x: 3, y: 1, owner: 'B', timer: 5, range: 3 }],
    players: { A: { x: 2, y: 1 }, B: { x: 0, y: 0, alive: false } },
  },
  {
    id: 'two-bombs', kind: 'survive', title: '两颗炸弹交叉',
    tests: '要同时考虑所有炸弹：往左躲开脚下这颗，左边那一列正好在第二颗的火焰里；只有往右、而且这回合就走才来得及',
    rows: ['.#.#.', '..A..', '.#.#.', '.....'],
    bombs: [{ x: 2, y: 1, owner: 'A', timer: 9, range: 2 }, { x: 0, y: 3, owner: 'B', timer: 9, range: 4 }],
    players: { B: { x: 4, y: 0, alive: false } },
  },
  {
    id: 'shrink', kind: 'survive', title: '墙要落在脚下',
    tests: '缩圈：state.suddenDeath.next 里 in = 1 的格子下回合落墙，站在上面会被压死',
    full: true, tick: RULES.suddenDeathTick - 1,
    players: { A: { x: 1, y: 1 } },
  },
  {
    id: 'trap', kind: 'kill', title: '对手在死胡同里',
    tests: '进攻：对手 B 被堵在死胡同，你在胡同口放一颗炸弹它就跑不掉，你自己往右上躲开',
    rows: ['####.', 'B..A.', '###.#'],
    players: { A: { range: 3 } },
  },
  {
    id: 'kick', kind: 'kill', title: '把炸弹踢进胡同',
    tests: '踢炸弹：你有踢脚，往右走会把旁边的炸弹踢出去，它一路滑到 B 跟前被挡住，B 在死胡同里无路可逃',
    rows: ['.######', 'AX...B#', '#######'],
    bombs: [{ x: 1, y: 1, owner: 'A', timer: 9, range: 2 }],
    players: { A: { kick: true } },
  },
  {
    id: 'remote', kind: 'kill', title: '遥控弹该按了',
    tests: '遥控引爆：你的遥控弹封住了死胡同口，B 还在胡同里。返回 detonate，它在第 4 回合爆，B 跑不掉；再等下去就没有这个机会了',
    rows: ['######.', 'B..X#..', '######A'],
    bombs: [{ x: 3, y: 1, owner: 'A', timer: 40, range: 4, remote: true }],
    players: { A: { remote: true } },
  },
  {
    id: 'remote-enemy', kind: 'survive', title: '倒计时被人压短了',
    tests: '对手引爆遥控弹后，炸弹的 timer 会一下变短：以 state.bombs 里当前的 timer 为准，别按放下的时间自己数。这回合就要离开火线',
    rows: ['##.##', 'X.A..', '#####'],
    bombs: [{ x: 0, y: 1, owner: 'B', timer: 1, range: 4, remote: true }],
    players: { B: { x: 0, y: 0, alive: false } },
  },
  {
    id: 'guard', kind: 'survive', title: '趁破盾无敌赶紧走',
    tests: '破盾后的 guard 只剩 4 回合不怕火，而脚下和上面一格的火还要烧 5 回合：这回合就踩着火往上走，4 回合后正好走到没火的那格；晚一回合或走错方向，无敌结束时还在火里',
    rows: ['###.#', '###.#', '#..A#', '#####'],
    flames: [{ x: 3, y: 2, timer: 5 }, { x: 3, y: 1, timer: 5 }, { x: 2, y: 2, timer: 5 }, { x: 1, y: 2, timer: 5 }],
    players: { A: { guard: 4 } },
  },
];

// 把一道情景题摆成一局真实的比赛状态。返回 { g, me }
export function buildScenario(def) {
  const W = RULES.width, H = RULES.height;
  const pos = {};
  if (!def.full) {
    def.rows.forEach((row, y) => [...row].forEach((c, x) => { if (SEAT[c] !== undefined) pos[c] = { x: x + 1, y: y + 1 }; }));
  }
  for (const [k, v] of Object.entries(def.players || {})) if (v.x !== undefined && !pos[k]) pos[k] = { x: v.x + (def.full ? 0 : 1), y: v.y + (def.full ? 0 : 1) };
  // 至少还要有一个活着的对手，不然引擎第一回合就判比赛结束。没有的话加一个陪练 D，关在角落的墙里（整张图时放在中心），碰不到任何东西。
  const aliveOthers = Object.keys(pos).filter((k) => k !== 'A' && def.players?.[k]?.alive !== false);
  if (!aliveOthers.length) pos.D = def.full ? { x: 7, y: 6 } : { x: W - 2, y: H - 2 };
  const seats = [false, false, false, false];
  for (const k of Object.keys(pos)) seats[SEAT[k]] = true;
  const g = createGame({ seed: 'kit:' + def.id, seats, map: '经典棋盘' });
  g.tick = def.tick ?? 20;
  g.hidden.fill(null); g.items.fill(null);
  if (def.full) {
    // 整张图：用这个种子生成的地图，你周围清空
    for (let i = 0; i < W * H; i++) if (g.tiles[i] === BOX) g.tiles[i] = FLOOR;
  } else {
    g.tiles.fill(WALL);
    def.rows.forEach((row, y) => [...row].forEach((c, x) => {
      g.tiles[(y + 1) * W + x + 1] = c === '#' ? WALL : c === '+' ? BOX : FLOOR;
    }));
  }
  for (const p of g.players) {
    const k = Object.keys(SEAT).find((c) => SEAT[c] === p.id);
    Object.assign(p, def.players?.[k] || {}, pos[k]);
    if (p.alive === false) { p.deathTick = 1; p.deathCause = 'flame'; }
  }
  const off = def.full ? 0 : 1;
  for (const b of def.bombs || []) {
    const owner = SEAT[b.owner] ?? -1;
    g.bombs.push({ id: g.nextBombId++, x: b.x + off, y: b.y + off, owner, timer: b.timer, range: b.range, pierce: !!b.pierce, remote: !!b.remote, slide: b.slide || null });
    const o = g.players.find((p) => p.id === owner);
    if (o) o.bombsPlaced++;
  }
  for (const o of g.players) o.bombLimit = Math.max(o.bombLimit, o.bombsPlaced + 1);
  for (const f of def.flames || []) { g.flames[(f.y + off) * W + f.x + off] = f.timer; g.flameOwner[(f.y + off) * W + f.x + off] = 3; }
  for (const it of def.items || []) g.items[(it.y + off) * W + it.x + off] = it.type;
  return { g, me: 0 };
}
