#!/usr/bin/env node
// 炸弹擂台 · 模型评测：把 entrants/<档>/ 下各个模型写的 bot 和三个示例 bot 放在一起循环对打，按模型出排行榜和 95% 置信区间。
//
//   node tools/eval.mjs --tier oneshot                 # 一次写成档
//   node tools/eval.mjs --tier feedback --games 40     # 反馈迭代档，1v1 每对 40 局
//   node tools/eval.mjs --tier all                     # 三档所有 bot 混在一起打（看档与档之间差多少）
//
// 选项：--games N（1v1 每对局数，默认 30，一半换边）  --ffa N（四人混战轮数，默认 30）  --seed 文本（默认 eval-v<规则版本>）
//       --workers N（并行线程数，默认 CPU 核数的一半）  --timeout 毫秒（单回合硬上限，默认 150）  --boot N（置信区间的自助抽样次数，默认 300）  --out 目录（默认 reports/）
//
// 目录约定（见 entrants/README.md）：entrants/<档>/<模型>/<第几份>.js，同目录 meta.json 写模型全名、版本、日期、有没有开深度思考。
// 计时：规格写的上限是 50 毫秒。并行跑的时候线程之间抢 CPU、垃圾回收都会让个别回合变慢，所以这里硬上限放宽到 150 毫秒（超过才按 stay），
// 超过 50 毫秒的回合单独计数（「慢回合」列），不影响胜负。要严格按 50 毫秒比，加 --timeout 50 --workers 1。
// 输出：reports/<档>-<日期>.md（排行榜）和同名 .json（完整结果，网页「擂台」→「导入结果」能看每一局回放）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { RULES, mulberry32, hashSeed } from '../src/engine.js';
import { schedule, tally } from '../src/league.js';
import { botLabel } from '../src/botwrap.js';
import { SCENARIOS, buildScenario } from '../src/scenarios.js';
import { scenarioAnswer } from '../src/kit.js';
import { botView, normalizeAction } from '../src/engine.js';
import { makeNodeBot } from './nodebot.mjs';
import { playMatch } from './match.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TIERS = { oneshot: '一次写成', feedback: '反馈迭代', agent: 'Agent 自测' };
const REFS = ['cautious.js', 'hunter.js', 'wanderer.js'];

// ---------------- 工作线程：只管打比赛 ----------------
if (!isMainThread) {
  const { bots, timeout } = workerData;
  parentPort.on('message', ({ id, m }) => parentPort.postMessage({ id, r: playMatch(bots, m, { timeout }) }));
}

function parseArgs(argv) {
  const o = { tier: 'oneshot', games: 30, ffa: 30, seed: `eval-v${RULES.version}`, workers: Math.max(1, Math.floor(os.availableParallelism() / 2)), boot: 300, timeout: 150, out: path.join(ROOT, 'reports') };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k], v = () => argv[++k];
    if (a === '--tier') o.tier = v();
    else if (a === '--games') o.games = Number(v());
    else if (a === '--ffa') o.ffa = Number(v());
    else if (a === '--seed') o.seed = v();
    else if (a === '--workers') o.workers = Number(v());
    else if (a === '--boot') o.boot = Number(v());
    else if (a === '--timeout') o.timeout = Number(v());
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 14).join('\n')); process.exit(0); }
  }
  if (o.tier !== 'all' && !TIERS[o.tier]) throw new Error(`--tier 只能是 ${Object.keys(TIERS).join(' / ')} / all`);
  return o;
}

// 收集参赛 bot：示例 bot 当参照，加上 entrants/<档>/<模型>/*.js
function collect(tier) {
  const bots = [];
  for (const f of REFS) {
    const code = fs.readFileSync(path.join(ROOT, 'bots', f), 'utf8');
    bots.push({ code, file: `bots/${f}`, model: '示例：' + botLabel(makeNodeBot(code, 1).info, f).name, ref: true, tier: 'ref', run: '1' });
  }
  const tiers = tier === 'all' ? Object.keys(TIERS) : [tier];
  for (const t of tiers) {
    const dir = path.join(ROOT, 'entrants', t);
    if (!fs.existsSync(dir)) continue;
    for (const m of fs.readdirSync(dir).sort()) {
      const md = path.join(dir, m);
      if (!fs.statSync(md).isDirectory()) continue;
      const meta = fs.existsSync(path.join(md, 'meta.json')) ? JSON.parse(fs.readFileSync(path.join(md, 'meta.json'), 'utf8')) : {};
      for (const f of fs.readdirSync(md).sort()) {
        if (!f.endsWith('.js')) continue;
        const code = fs.readFileSync(path.join(md, f), 'utf8');
        const label = (meta.model || m) + (tier === 'all' ? ` · ${TIERS[t]}` : '');
        bots.push({ code, file: path.relative(ROOT, path.join(md, f)), model: label, modelId: meta.id || m, meta, tier: t, run: f.replace(/\.js$/, '') });
      }
    }
  }
  for (const b of bots) b.name = b.ref ? b.model : `${b.model} #${b.run}`;
  return bots;
}

// 并行跑完整个赛程
function runAll(bots, plan, o) {
  return new Promise((resolve, reject) => {
    const results = new Array(plan.length), lite = bots.map((b) => ({ code: b.code }));
    let next = 0, done = 0;
    const n = Math.min(o.workers, plan.length);
    const ws = [];
    const feed = (w) => { if (next < plan.length) { const id = next++; w.postMessage({ id, m: plan[id] }); } };
    for (let k = 0; k < n; k++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { bots: lite, timeout: o.timeout } });
      w.on('message', ({ id, r }) => {
        results[id] = r; done++;
        if (process.stderr.isTTY) process.stderr.write(`\r  ${done}/${plan.length}`);
        if (done === plan.length) { ws.forEach((x) => x.terminate()); if (process.stderr.isTTY) process.stderr.write('\n'); resolve(results); }
        else feed(w);
      });
      w.on('error', reject);
      ws.push(w); feed(w);
    }
  });
}

// 按模型汇总：模型分 = 它几份 bot 评分的平均。置信区间：对局重抽样（自助法）后重新拟合，取 2.5% 和 97.5% 分位。
function byModel(bots, matches, o) {
  const groups = new Map();
  bots.forEach((b, i) => { const k = b.model; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
  const score = (table) => {
    const r = new Array(bots.length); for (const row of table) r[row.index] = row.rating;
    const out = {}; for (const [k, idx] of groups) out[k] = idx.reduce((s, i) => s + r[i], 0) / idx.length;
    return out;
  };
  const main = tally(bots, matches);
  const point = score(main.table);
  const rng = mulberry32(hashSeed(o.seed + ':boot'));
  const samples = {}; for (const k of groups.keys()) samples[k] = [];
  for (let it = 0; it < o.boot; it++) {
    const res = matches.map(() => matches[Math.floor(rng() * matches.length)]);
    const s = score(tally(bots, res).table);
    for (const k of groups.keys()) samples[k].push(s[k]);
  }
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };
  const rows = [...groups.entries()].map(([k, idx]) => {
    const st = idx.map((i) => main.table.find((r) => r.index === i));
    const sum = (f) => st.reduce((s, r) => s + r[f], 0);
    // 对三个示例 bot 的 1v1 胜率
    let vsW = 0, vsN = 0;
    for (const m of matches) {
      const seated = m.seats.map((b, s) => (b == null ? null : { b, s })).filter(Boolean);
      if (seated.length !== 2) continue;
      const mine = seated.find((x) => idx.includes(x.b)), other = seated.find((x) => !idx.includes(x.b));
      if (!mine || !other || !bots[other.b].ref) continue;
      vsN++; vsW += m.ranks[mine.s] < m.ranks[other.s] ? 1 : m.ranks[mine.s] === m.ranks[other.s] ? 0.5 : 0;
    }
    return {
      model: k, ref: !!bots[idx[0]].ref, tier: bots[idx[0]].tier, meta: bots[idx[0]].meta || null, runs: idx.length,
      rating: Math.round(point[k]), lo: Math.round(q(samples[k], 0.025)), hi: Math.round(q(samples[k], 0.975)),
      runRatings: st.map((r) => ({ run: bots[r.index].run, rating: r.rating })),
      games: sum('games'), winRate: sum('games') ? (sum('wins') + sum('draws') / 2) / sum('games') : 0,
      vsRefRate: vsN ? vsW / vsN : null, kills: sum('kills'), suicides: sum('suicides'), errors: sum('errors'), timeouts: sum('timeouts'),
      slow: matches.reduce((s, m) => s + m.seats.reduce((a, b, st) => a + (idx.includes(b) ? m.slow?.[st] || 0 : 0), 0), 0),
    };
  }).sort((a, b) => b.rating - a.rating);
  // 名次：置信区间和上一名重叠的算并列
  rows.forEach((r, k) => { r.place = k === 0 ? 1 : (r.hi >= rows[k - 1].lo ? rows[k - 1].place : k + 1); });
  return { rows, table: main.table, pairScore: main.pairScore, pairGames: main.pairGames };
}

// 每个 bot 做一遍情景题（只是诊断，不计入成绩）
function scenarioScores(bots) {
  return bots.map((b) => {
    let pass = 0;
    for (const def of SCENARIOS) {
      const { g, me } = buildScenario(def);
      const bot = makeNodeBot(b.code, hashSeed('kit:' + def.id));
      const a = bot.ok ? normalizeAction(bot.decide(botView(g, me))) : 'stay';
      if (scenarioAnswer(def).includes(a)) pass++;
    }
    return pass;
  });
}

function report(o, bots, agg, matches, scen, secs) {
  const L = [], tierName = o.tier === 'all' ? '三档混合' : TIERS[o.tier];
  const n1 = matches.filter((m) => m.seats.filter((s) => s != null).length === 2).length;
  L.push(`# 炸弹擂台 · 模型评测：${tierName}`, '');
  L.push(`规则 v${RULES.version}，${new Date().toISOString().slice(0, 10)}，单回合硬上限 ${o.timeout} 毫秒、${o.workers} 个线程并行。参赛 ${bots.length} 个 bot（${bots.filter((b) => !b.ref).length} 个模型写的 + 3 个示例 bot 当参照），1v1 ${n1} 局（每对 ${o.games} 局，同一组地图两边各坐一次），四人混战 ${matches.length - n1} 局，种子 \`${o.seed}\`，用时 ${secs.toFixed(0)} 秒。`, '');
  L.push('评分是把每局名次拆成两两胜负后用 Bradley–Terry 拟合的 Elo 尺度分（平均 1500）；一个模型写了几份 bot 就取几份的平均。区间是对局重抽样 ' + o.boot + ' 次得到的 95% 置信区间，和上一名的区间重叠就算并列。', '');
  L.push('| 名次 | 模型 | 评分 | 95% 区间 | 各份 bot | 对示例 bot 1v1 胜率 | 总胜率 | 击杀 / 局 | 自爆 / 局 | 出错 | 超时 | 慢回合 |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of agg.rows) {
    L.push(`| ${r.place} | ${r.ref ? '*' + r.model + '*' : '**' + r.model + '**'} | ${r.rating} | ${r.lo}–${r.hi} | ${r.runRatings.map((x) => x.rating).join(' / ')} | ${r.vsRefRate == null ? '—' : Math.round(r.vsRefRate * 100) + '%'} | ${Math.round(r.winRate * 100)}% | ${(r.kills / r.games).toFixed(2)} | ${(r.suicides / r.games).toFixed(2)} | ${r.errors} | ${r.timeouts} | ${r.slow} |`);
  }
  L.push('', '## 每份 bot', '', '| bot | 文件 | 评分 | 胜率 | 情景题 | 出错 | 超时 | 最慢一回合 |', '|---|---|---|---|---|---|---|---|');
  for (const row of agg.table) {
    const b = bots[row.index];
    const slow = Math.max(0, ...matches.flatMap((m) => m.seats.map((x, s) => (x === row.index ? m.slowestMs[s] : 0))));
    L.push(`| ${b.name} | \`${b.file}\` | ${row.rating} | ${Math.round(row.winRate * 100)}% | ${scen[row.index]}/${SCENARIOS.length} | ${row.errors} | ${row.timeouts} | ${slow} ms |`);
  }
  const metas = agg.rows.filter((r) => r.meta);
  if (metas.length) {
    L.push('', '## 参赛记录', '');
    for (const r of metas) {
      const m = r.meta;
      if (!m.id && !m.date && !m.how && !m.runs) continue;
      L.push(`- **${r.model}**：${[m.id && `模型 \`${m.id}\``, m.date && `日期 ${m.date}`, m.thinking && `思考：${m.thinking}`, m.how && m.how].filter(Boolean).join('，')}`);
      if (m.runs) for (const [k, v] of Object.entries(m.runs)) L.push(`  - #${k}：${v}`);
    }
  }
  const errs = [];
  for (const m of matches) for (const [s, msg] of Object.entries(m.firstError || {})) errs.push(`${bots[m.seats[s]].name}：${msg}`);
  if (errs.length) L.push('', `## 出错示例（共 ${errs.length} 条，列前 8 条）`, '', ...[...new Set(errs)].slice(0, 8).map((e) => '- ' + e));
  L.push('', '情景题只用来找 bug，不计入评分。示例 bot（斜体）是固定参照：稳健派、猎手是会躲会炸的中等水平，随机漫步是最低基准线。');
  return L.join('\n') + '\n';
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const bots = collect(o.tier);
  if (bots.length < 4) { console.error(`entrants/${o.tier}/ 下还没有 bot，见 entrants/README.md`); process.exit(1); }
  const plan = [...schedule(bots.length, { mode: '1v1', games: o.games, seed: o.seed }), ...schedule(bots.length, { mode: 'ffa', games: o.ffa, seed: o.seed })];
  console.error(`${bots.length} 个 bot，共 ${plan.length} 局，${o.workers} 个线程`);
  const t0 = Date.now();
  const matches = await runAll(bots, plan, o);
  const secs = (Date.now() - t0) / 1000;
  const agg = byModel(bots, matches, o);
  const scen = scenarioScores(bots);
  const md = report(o, bots, agg, matches, scen, secs);
  fs.mkdirSync(o.out, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const base = path.join(o.out, `${o.tier}-${stamp}`);
  fs.writeFileSync(base + '.md', md);
  fs.writeFileSync(base + '.json', JSON.stringify({
    kind: 'bomb-arena-results', version: 1, eval: { tier: o.tier, rulesVersion: RULES.version, games: o.games, ffa: o.ffa, seed: o.seed, models: agg.rows },
    createdAt: new Date().toISOString(), options: { mode: 'mixed', games: o.games, seed: o.seed, timeout: o.timeout },
    bots: bots.map(({ name, model, file, tier, run }) => ({ name, author: model, file, tier, run })),
    table: agg.table, pairScore: agg.pairScore, pairGames: agg.pairGames, matches,
  }));
  console.log(md);
  console.error(`报告：${path.relative(process.cwd(), base)}.md / .json`);
}

if (isMainThread) main();
