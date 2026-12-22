// 炸弹擂台 · 自测工具包（网页「试跑」和命令行 tools/selftest.mjs 共用）
// 给一个 bot 跑四样东西，出一份可以直接发回给 AI 的报告：
//   1. 合规：能不能加载、会不会抛异常、返回值合不合法、每回合用时
//   2. 情景题：scenarios.js 里手工摆好的局面，标准答案由判卷器（oracle.js）现算
//   3. 练习赛：和示例 bot 打 1v1 和四人混战
//   4. 死因：输掉的局里，回放出最后一次还能活下来的那个回合，告诉它当时选了什么、哪些动作还有活路
// 跑 bot 的方式由调用方给：makeBot(code, seed) → Promise<{ ok, error, decide(state) → Promise<string>|string, stat, dispose() }>
import { createGame, step, botView, standings, normalizeAction, ACTIONS, RULES, hashSeed, WALL, BOX } from './engine.js';
import { SCENARIOS, buildScenario } from './scenarios.js';
import { safeActions, killActions } from './oracle.js';

export const KIT_VERSION = 1;
const NAMES = ['你', '座位1', '座位2', '座位3'];

// ---------------- 情景题 ----------------
const answerCache = new Map();
export function scenarioAnswer(def) {
  if (!answerCache.has(def.id)) {
    const { g, me } = buildScenario(def);
    answerCache.set(def.id, def.kind === 'kill' ? killActions(g, me, 3) : safeActions(g, me).safe);
  }
  return answerCache.get(def.id);
}

async function runScenarios(makeBot, code) {
  const out = [];
  for (const def of SCENARIOS) {
    const { g, me } = buildScenario(def);
    const bot = await makeBot(code, hashSeed('kit:' + def.id));
    let raw = null, error = null;
    try {
      if (!bot.ok) throw new Error(bot.error || '加载失败');
      raw = await bot.decide(botView(g, me));
      if (bot.stat && bot.stat.firstError) error = bot.stat.firstError;
    } catch (e) { error = String(e && e.message || e); }
    bot.dispose && bot.dispose();
    const action = normalizeAction(raw);
    const allowed = scenarioAnswer(def);
    out.push({ id: def.id, title: def.title, kind: def.kind, tests: def.tests, action, raw, error, allowed, pass: !error && allowed.includes(action), board: drawBoard(g, me) });
  }
  return out;
}

// ---------------- 对局 ----------------
// 打一局：seats[座位] = { code, name } 或 null；mySeat 是被测 bot 的座位。记下最近 40 回合的局面给死因分析用。
async function playGame(makeBot, seed, seats, mySeat, comp) {
  const g = createGame({ seed, seats: seats.map(Boolean) });
  const bots = {};
  for (const p of g.players) bots[p.id] = await makeBot(seats[p.id].code, hashSeed(`${seed}:seat${p.id}`));
  const history = [], log = [];
  while (!g.over) {
    const acts = {};
    for (const p of g.players) {
      if (!p.alive) continue;
      const b = bots[p.id];
      let a = 'stay';
      if (b.ok) {
        const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
        let raw;
        try { raw = await b.decide(botView(g, p.id)); } catch { raw = null; }
        const ms = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
        if (p.id === mySeat) {
          comp.calls++; comp.totalMs += ms; comp.maxMs = Math.max(comp.maxMs, ms);
          if (typeof raw === 'string' && !ACTIONS.includes(raw.trim().toLowerCase())) { comp.invalid++; if (!comp.invalidSample) comp.invalidSample = raw.slice(0, 40); }
        }
        a = normalizeAction(raw);
      }
      acts[p.id] = a;
    }
    history.push(structuredClone(g));
    if (history.length > 40) history.shift();
    step(g, acts);
    log.push(acts);
  }
  const mine = bots[mySeat];
  if (mine.stat) {
    comp.errors += mine.stat.errors || 0; comp.timeouts += mine.stat.timeouts || 0;
    if (!comp.firstError && mine.stat.firstError) comp.firstError = mine.stat.firstError;
  }
  for (const b of Object.values(bots)) b.dispose && b.dispose();
  return { g, history, log, ranks: standings(g) };
}

// 输掉的一局：从死前一回合往回找，最后一个「还有活路」的局面（假设对手照实际那样行动）
function deathReport(game, mySeat, seed, opponents) {
  const { g, history, log } = game;
  const p = g.players.find((q) => q.id === mySeat);
  if (p.alive) return null;
  const D = p.deathTick;
  const actsAt = (t) => log[t - 1] || {};          // 第 t 回合各人的动作
  const others = (t) => { const a = { ...actsAt(t) }; delete a[mySeat]; return a; };
  let last = null;
  for (let k = history.length - 1; k >= 0; k--) {
    const h = history[k];                             // h.tick = T：第 T+1 回合动作之前的局面
    if (h.tick >= D) continue;
    const res = safeActions(h, mySeat, { others, horizon: D - h.tick + 20, budget: 15000 });
    if (res.safe.length) { last = { state: h, safe: res.safe, chose: actsAt(h.tick + 1)[mySeat] || 'stay' }; break; }
  }
  const cause = p.deathCause === 'wall' ? '被缩圈的墙压死' : p.suicide ? '被自己的炸弹炸死' : p.killedBy == null || p.killedBy < 0 ? '被炸弹雨炸死' : `被${opponents[p.killedBy] || '座位' + p.killedBy}的炸弹炸死`;
  return {
    seed, tick: D, cause, pos: { x: p.x, y: p.y },
    lastChance: last ? { tick: last.state.tick + 1, chose: last.chose, safe: last.safe, board: drawBoard(last.state, mySeat, opponents) } : null,
    lastMoves: log.slice(Math.max(0, D - 8), D).map((a) => a[mySeat] || 'stay'),
  };
}

// ---------------- 总入口 ----------------
// opponents：[{ name, code }]，一般是三个示例 bot。games：每个对手打几局 1v1（换边，一半在座位 0 一半在座位 3）。
export async function runKit(makeBot, code, { opponents, games = 6, ffaGames = 4, seed = 'kit', onProgress = () => {} } = {}) {
  const res = { kitVersion: KIT_VERSION, rulesVersion: RULES.version, load: null, compliance: null, scenarios: [], practice: [], ffa: null, deaths: [] };
  const probe = await makeBot(code, 1);
  res.load = { ok: !!probe.ok, error: probe.ok ? null : (probe.error || '没有找到顶层的 function decide(state)') };
  probe.dispose && probe.dispose();
  if (!probe.ok) return res;

  onProgress('情景题');
  res.scenarios = await runScenarios(makeBot, code);

  const comp = { calls: 0, totalMs: 0, maxMs: 0, errors: 0, timeouts: 0, invalid: 0, invalidSample: null, firstError: null };
  const total = opponents.length * games + ffaGames;
  let done = 0;
  for (const opp of opponents) {
    const row = { name: opp.name, games: 0, wins: 0, draws: 0, losses: 0, kills: 0, suicides: 0 };
    for (let k = 0; k < games; k++) {
      const s = `${seed}:1v1:${opp.name}:${k >> 1}`, mySeat = k % 2 === 0 ? 0 : 3, opSeat = 3 - mySeat;
      const seats = [null, null, null, null];
      seats[mySeat] = { code, name: '你' }; seats[opSeat] = opp;
      const game = await playGame(makeBot, s, seats, mySeat, comp);
      const r = game.ranks[mySeat], ro = game.ranks[opSeat], me = game.g.players.find((q) => q.id === mySeat);
      row.games++; row.kills += me.kills; row.suicides += me.suicide ? 1 : 0;
      if (r < ro) row.wins++; else if (r > ro) row.losses++; else row.draws++;
      if (r > ro || game.g.winner !== mySeat) {
        const names = []; names[opSeat] = opp.name;
        const d = deathReport(game, mySeat, s, names);
        if (d) res.deaths.push({ ...d, vs: opp.name, mode: '1v1' });
      }
      onProgress(`练习赛 ${++done}/${total}`);
    }
    res.practice.push(row);
  }
  if (ffaGames > 0 && opponents.length >= 1) {
    const f = { games: 0, wins: 0, placeSum: 0, kills: 0, suicides: 0 };
    for (let k = 0; k < ffaGames; k++) {
      const s = `${seed}:ffa:${k}`, mySeat = [0, 3, 1, 2][k % 4];
      const seats = [null, null, null, null], names = [];
      let j = 0;
      for (let st = 0; st < 4; st++) {
        if (st === mySeat) seats[st] = { code, name: '你' };
        else { const o = opponents[j++ % opponents.length]; seats[st] = o; names[st] = o.name; }
      }
      const game = await playGame(makeBot, s, seats, mySeat, comp);
      const me = game.g.players.find((q) => q.id === mySeat);
      f.games++; f.placeSum += game.ranks[mySeat]; f.kills += me.kills; f.suicides += me.suicide ? 1 : 0;
      if (game.g.winner === mySeat) f.wins++;
      else { const d = deathReport(game, mySeat, s, names); if (d) res.deaths.push({ ...d, vs: '四人混战', mode: 'ffa' }); }
      onProgress(`练习赛 ${++done}/${total}`);
    }
    res.ffa = f;
  }
  res.compliance = { ...comp, avgMs: comp.calls ? comp.totalMs / comp.calls : 0 };
  return res;
}

// ---------------- 字符画 ----------------
// 墙 #，箱子 +，空地 .，炸弹 o（正在滑的写 > < ^ v），火 *，道具小写字母，玩家：你是 @，别人是座位号。下面列出炸弹细节。
export function drawBoard(g, mySeat, names = []) {
  const W = g.width, H = g.height, rows = [];
  const itemCh = { bomb: 'b', fire: 'f', speed: 's', kick: 'k', pierce: 'p', shield: 'h', remote: 'r' };
  const slideCh = { right: '>', left: '<', up: '^', down: 'v' };
  for (let y = 0; y < H; y++) {
    let r = '';
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const pl = g.players.filter((p) => p.alive && p.x === x && p.y === y);
      const b = g.bombs.find((q) => q.x === x && q.y === y);
      let c = g.tiles[i] === WALL ? '#' : g.tiles[i] === BOX ? '+' : '.';
      if (g.items[i]) c = itemCh[g.items[i]] || '?';
      if (g.flames[i] > 0) c = '*';
      if (b) c = b.slide ? slideCh[b.slide] : 'o';
      if (pl.length) c = pl.some((p) => p.id === mySeat) ? '@' : String(pl[0].id);
      r += c;
    }
    rows.push(r);
  }
  const lines = [`回合 ${g.tick}（下面是这个局面之后第 ${g.tick + 1} 回合要做的决定）`, '   ' + [...Array(W).keys()].map((x) => x % 10).join(''), ...rows.map((r, y) => String(y).padStart(2) + ' ' + r)];
  for (const p of g.players) {
    if (!p.alive) continue;
    const who = p.id === mySeat ? '@ 你' : `${p.id} ${names[p.id] || ''}`.trim();
    lines.push(`${who}：(${p.x},${p.y}) 冷却 ${p.cooldown} 速度 ${p.speed} 火力 ${p.range} 炸弹 ${p.bombsPlaced}/${p.bombLimit}${p.kick ? ' 踢脚' : ''}${p.pierce ? ' 穿透' : ''}${p.shield ? ' 护盾' : ''}${p.remote ? ' 遥控' : ''}${p.guard ? ` 不怕火还剩 ${p.guard} 回合` : ''}`);
  }
  for (const b of g.bombs) lines.push(`炸弹 (${b.x},${b.y})：${b.owner < 0 ? '炸弹雨' : b.owner === mySeat ? '你的' : '座位 ' + b.owner + ' 的'}，timer ${b.timer}，range ${b.range}${b.pierce ? '，穿透' : ''}${b.remote ? '，遥控' : ''}${b.slide ? '，正往 ' + b.slide + ' 滑' : ''}`);
  const fl = [];
  for (let i = 0; i < W * H; i++) if (g.flames[i] > 0) fl.push(`(${i % W},${(i / W) | 0})=${g.flames[i]}`);
  if (fl.length) lines.push('火焰剩余回合：' + fl.join(' '));
  return lines.join('\n');
}

// ---------------- 报告 ----------------
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');

export function kitSummary(res) {
  if (!res.load.ok) return { passed: 0, total: SCENARIOS.length, winRate: 0, problems: 1 };
  const passed = res.scenarios.filter((s) => s.pass).length;
  const g = res.practice.reduce((a, r) => a + r.games, 0), w = res.practice.reduce((a, r) => a + r.wins + r.draws / 2, 0);
  const c = res.compliance;
  return { passed, total: res.scenarios.length, winRate: g ? w / g : 0, problems: (c.errors ? 1 : 0) + (c.timeouts ? 1 : 0) + (c.invalid ? 1 : 0) };
}

// 发回给 AI 的报告（Markdown）。maxDeaths：最多附几局死因。
export function formatReport(res, { maxDeaths = 4 } = {}) {
  const L = [];
  L.push(`# 炸弹擂台 · 试跑报告（规则 v${res.rulesVersion}，工具包 v${res.kitVersion}）`, '');
  if (!res.load.ok) {
    L.push('## 加载失败', '', '```', res.load.error, '```', '', '代码没能加载：检查是否在顶层定义了 `function decide(state)`，有没有用到 import / require / DOM 这类不允许的东西，顶层代码有没有语法错误或死循环。');
    return L.join('\n');
  }
  const c = res.compliance;
  L.push('## 1. 合规', '');
  L.push(`- 一共调用 decide ${c.calls} 次，平均 ${c.avgMs.toFixed(1)} 毫秒，最慢 ${c.maxMs.toFixed(1)} 毫秒（上限 50 毫秒）`);
  L.push(`- 抛异常 ${c.errors} 次，超时 ${c.timeouts} 次，返回了不合法的动作 ${c.invalid} 次${c.invalidSample ? `（例如 ${JSON.stringify(c.invalidSample)}）` : ''}`);
  if (c.firstError) L.push(`- 第一次出错：${c.firstError}`);
  if (!c.errors && !c.timeouts && !c.invalid) L.push('- 没有问题');
  L.push('');

  const passed = res.scenarios.filter((s) => s.pass).length;
  L.push(`## 2. 情景题：${passed} / ${res.scenarios.length} 通过`, '');
  L.push('每题是一个手工摆好的局面，只问这一回合的动作。「保命」题：选完之后还要有活路（假设别人原地不动）；「进攻」题：要选能必杀对手的动作。正确答案由规则引擎穷举算出。');
  L.push('');
  for (const s of res.scenarios) L.push(`- ${s.pass ? '✅' : '❌'} ${s.title}（${s.kind === 'kill' ? '进攻' : '保命'}）：你选了 \`${s.action}\`${s.pass ? '' : `，正确的是 ${s.allowed.map((a) => '`' + a + '`').join(' / ')}`}${s.error ? `，出错：${s.error}` : ''}`);
  const failed = res.scenarios.filter((s) => !s.pass);
  for (const s of failed) {
    L.push('', `### ❌ ${s.title}`, '', `考点：${s.tests}`, '', '```', s.board, '```');
  }
  L.push('');

  L.push('## 3. 练习赛（对手是公开的示例 bot）', '');
  L.push('| 对手 | 局数 | 胜 | 平 | 负 | 胜率 | 击杀 | 自爆 |', '|---|---|---|---|---|---|---|---|');
  for (const r of res.practice) L.push(`| ${r.name} | ${r.games} | ${r.wins} | ${r.draws} | ${r.losses} | ${pct(r.wins + r.draws / 2, r.games)} | ${r.kills} | ${r.suicides} |`);
  if (res.ffa) L.push('', `四人混战 ${res.ffa.games} 局：拿第一 ${res.ffa.wins} 次，平均名次 ${(res.ffa.placeSum / res.ffa.games).toFixed(2)}，击杀 ${res.ffa.kills}，自爆 ${res.ffa.suicides}。`);
  L.push('');

  L.push(`## 4. 输掉的局（共 ${res.deaths.length} 局，下面列前 ${Math.min(maxDeaths, res.deaths.length)} 局）`, '');
  if (!res.deaths.length) L.push('没有输。');
  L.push('「最后的生还机会」：从死亡那回合往回找，最后一个还能活下来的局面（假设对手照实际那样行动），以及你当时选的动作和还有活路的动作。往回 40 回合都没有活路的，多半是被对手提前封死了退路。');
  for (const d of res.deaths.slice(0, maxDeaths)) {
    L.push('', `### 对 ${d.vs}（地图种子 ${d.seed}），第 ${d.tick} 回合${d.cause}`, '');
    L.push(`死前 8 回合你的动作：${d.lastMoves.join(' ')}`);
    if (d.lastChance) {
      L.push(`最后的生还机会在第 ${d.lastChance.tick} 回合：你选了 \`${d.lastChance.chose}\`，还有活路的动作是 ${d.lastChance.safe.map((a) => '`' + a + '`').join(' / ')}。`, '', '```', d.lastChance.board, '```');
    } else L.push('往回 40 回合都找不到活路。');
  }
  L.push('', '---', '请根据这份报告修改你的 bot，仍然只输出一个完整的 ```js 代码块。');
  return L.join('\n');
}
