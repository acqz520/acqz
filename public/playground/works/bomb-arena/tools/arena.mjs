#!/usr/bin/env node
// 炸弹擂台 · 命令行循环赛：让一堆 bot 批量对打，出排行榜和回放。
//
//   node tools/arena.mjs                       # bots/ 目录下所有 bot，两两 1v1，每对 10 局
//   node tools/arena.mjs bots/a.js bots/b.js --games 40
//   node tools/arena.mjs --mode ffa --games 20 # 四人混战
//
// 选项：--mode 1v1|ffa  --games N  --seed 文本  --timeout 每回合毫秒上限（默认 50）  --out 结果目录（默认 results/）
// 结果写到 results/<时间>.json 和 results/latest.json，网页「擂台」页点「导入结果」可以看排行榜、看任意一局回放。
//
// 每个 bot 在独立的 node:vm 上下文里跑，进出都是 JSON 字符串，Math.random 换成按种子的随机数。
// vm 不是安全沙箱，只用来跑你自己让 AI 写的 bot，别跑来路不明的代码。

import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGame, step, botView, standings, encodeAction, hashSeed } from '../src/engine.js';
import { schedule, tally } from '../src/league.js';
import { wrapBot, seededRandomSource, botLabel } from '../src/botwrap.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function parseArgs(argv) {
  const o = { files: [], mode: '1v1', games: 10, seed: 'arena', timeout: 50, out: path.join(ROOT, 'results') };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    if (a === '--mode') o.mode = argv[++k];
    else if (a === '--games') o.games = Number(argv[++k]);
    else if (a === '--seed') o.seed = argv[++k];
    else if (a === '--timeout') o.timeout = Number(argv[++k]);
    else if (a === '--out') o.out = path.resolve(argv[++k]);
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 12).join('\n')); process.exit(0); }
    else o.files.push(a);
  }
  if (!['1v1', 'ffa'].includes(o.mode)) throw new Error('--mode 只能是 1v1 或 ffa');
  if (!(o.games >= 1)) throw new Error('--games 要是正整数');
  if (!o.files.length) o.files.push(path.join(ROOT, 'bots'));
  return o;
}

function collectBots(files) {
  const out = [];
  for (const f of files) {
    const p = path.resolve(f);
    if (fs.statSync(p).isDirectory()) {
      for (const name of fs.readdirSync(p).sort()) if (name.endsWith('.js')) out.push(path.join(p, name));
    } else out.push(p);
  }
  return out;
}

// 一个 bot 实例：每局每个座位新开一个上下文，模块级变量在一局内保留，局与局之间清空。
function spawnBot(code, seed, timeout) {
  const ctx = vm.createContext({});
  vm.runInContext(seededRandomSource(seed) + 'var console = { log() {}, warn() {}, error() {} };', ctx);
  vm.runInContext('globalThis.__bot = ' + wrapBot(code) + ';', ctx, { timeout: 1000 });
  const ok = vm.runInContext('typeof __bot.decide === "function"', ctx);
  const info = JSON.parse(vm.runInContext('JSON.stringify(__bot.info || null)', ctx) || 'null');
  const call = new vm.Script('__out = JSON.stringify(__bot.decide(JSON.parse(__in)) ?? null);');
  return {
    ok, info,
    decide(view) {
      ctx.__in = JSON.stringify(view);
      const t0 = performance.now();
      try {
        call.runInContext(ctx, { timeout });
        return { action: JSON.parse(ctx.__out), ms: performance.now() - t0 };
      } catch (err) {
        return { error: err, timeout: err && err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT', ms: performance.now() - t0 };
      }
    },
  };
}

function playMatch(bots, m, opt) {
  const seats = m.seats.map((b) => b != null);
  const g = createGame({ seed: m.seed, seats });
  const inst = {}, errors = [0, 0, 0, 0], timeouts = [0, 0, 0, 0], slowest = [0, 0, 0, 0], firstError = {};
  m.seats.forEach((b, s) => {
    if (b == null) return;
    inst[s] = spawnBot(bots[b].code, hashSeed(`${m.seed}:seat${s}`), opt.timeout);
  });
  const replay = ['', '', '', ''];
  while (!g.over) {
    const acts = {};
    for (const p of g.players) {
      if (!p.alive) continue;
      const r = inst[p.id].decide(botView(g, p.id));
      slowest[p.id] = Math.max(slowest[p.id], r.ms);
      if (r.error) {
        if (r.timeout) timeouts[p.id]++; else errors[p.id]++;
        if (!firstError[p.id]) firstError[p.id] = `回合 ${g.tick + 1}：${r.timeout ? '超时' : String(r.error && r.error.message || r.error)}`;
        acts[p.id] = 'stay';
      } else acts[p.id] = r.action;
    }
    step(g, acts);
    for (const p of g.players) replay[p.id] += encodeAction(p.lastAction);
  }
  const ranks = standings(g);
  const pick = (fn) => [0, 1, 2, 3].map((s) => { const p = g.players.find((q) => q.id === s); return p ? fn(p) : null; });
  return {
    seed: m.seed, seats: m.seats, ticks: g.tick, winner: g.winner,
    ranks: pick((p) => ranks[p.id]), kills: pick((p) => p.kills), suicide: pick((p) => p.suicide),
    deathTick: pick((p) => p.deathTick ?? g.tick), deathCause: pick((p) => p.deathCause), killedBy: pick((p) => p.killedBy),
    errors, timeouts, slowestMs: slowest.map((v) => Math.round(v * 10) / 10), firstError, replay,
  };
}

// 中文按两格宽对齐
const width = (s) => [...String(s)].reduce((w, c) => w + (c.codePointAt(0) > 0x2e80 ? 2 : 1), 0);
const pad = (s, n, right) => { s = String(s); const f = ' '.repeat(Math.max(0, n - width(s))); return right ? f + s : s + f; };

function main() {
  const opt = parseArgs(process.argv.slice(2));
  const files = collectBots(opt.files);
  const bots = [];
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8');
    const fallback = path.basename(file, '.js');
    try {
      const b = spawnBot(code, 1, opt.timeout);
      if (!b.ok) { console.error(`跳过 ${fallback}：没有找到顶层的 function decide(state)`); continue; }
      bots.push({ file: path.relative(ROOT, file), code, ...botLabel(b.info, fallback) });
    } catch (err) {
      console.error(`跳过 ${fallback}：加载出错 ${err.message}`);
    }
  }
  // 名字重复时加上文件名区分
  for (const b of bots) if (bots.filter((x) => x.name === b.name).length > 1) b.name += `（${path.basename(b.file, '.js')}）`;
  if (bots.length < 2) { console.error('至少要两个能加载的 bot'); process.exit(1); }

  const plan = schedule(bots.length, opt);
  console.error(`${bots.length} 个 bot，${opt.mode === '1v1' ? '两两 1v1' : '四人混战'}，共 ${plan.length} 局`);
  const t0 = Date.now();
  const matches = [];
  plan.forEach((m, k) => {
    matches.push(playMatch(bots, m, opt));
    if (process.stderr.isTTY) process.stderr.write(`\r  ${k + 1}/${plan.length}`);
  });
  if (process.stderr.isTTY) process.stderr.write('\n');
  const { table, pairScore, pairGames } = tally(bots, matches);

  console.log(`\n排行榜（${opt.mode}，${matches.length} 局，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒）\n`);
  const head = ['#', 'bot', '评分', '胜', '平', '负', '胜率', '击杀', '自爆', '出错', '超时'];
  const wd = [3, 18, 6, 5, 5, 5, 7, 6, 6, 6, 6];
  console.log(head.map((h, k) => pad(h, wd[k], k > 1)).join(' '));
  table.forEach((r, k) => {
    console.log([k + 1, r.name, r.rating, r.wins, r.draws, r.losses, (r.winRate * 100).toFixed(1) + '%', r.kills, r.suicides, r.errors, r.timeouts]
      .map((v, c) => pad(v, wd[c], c > 1)).join(' '));
  });
  console.log('\n两两得分（行对列，赢 1 平 0.5）');
  const order = table.map((r) => r.index);
  console.log(pad('', 18) + order.map((j) => pad(bots[j].name.slice(0, 6), 10, true)).join(''));
  for (const i of order) {
    console.log(pad(bots[i].name, 18) + order.map((j) => pad(i === j ? '—' : pairGames[i][j] ? `${pairScore[i][j]}/${pairGames[i][j]}` : '', 10, true)).join(''));
  }
  const errs = [];
  for (const m of matches) for (const [s, msg] of Object.entries(m.firstError)) errs.push(`${bots[m.seats[s]].name} @ ${m.seed}：${msg}`);
  if (errs.length) console.log(`\n出错 / 超时（前 5 条，共 ${errs.length} 局有）\n  ` + errs.slice(0, 5).join('\n  '));

  fs.mkdirSync(opt.out, { recursive: true });
  const d = new Date(), two = (v) => String(v).padStart(2, '0');
  const stamp = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  const result = {
    kind: 'bomb-arena-results', version: 1, createdAt: new Date().toISOString(),
    options: { mode: opt.mode, games: opt.games, seed: opt.seed, timeout: opt.timeout },
    bots: bots.map(({ name, author, file }) => ({ name, author, file })),
    table, pairScore, pairGames, matches,
  };
  const file = path.join(opt.out, `${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(result));
  fs.writeFileSync(path.join(opt.out, 'latest.json'), JSON.stringify(result));
  const shown = path.relative(process.cwd(), file);
  console.log(`\n结果：${shown.startsWith('../..') ? file : shown}（网页「擂台」→「导入结果」可看回放）`);
}

main();
