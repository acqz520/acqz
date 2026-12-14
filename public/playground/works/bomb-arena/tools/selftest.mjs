#!/usr/bin/env node
// 炸弹擂台 · 自测：给一个 bot 跑合规检查、情景题、和示例 bot 的练习赛、输局死因分析，输出一份可以直接发回给 AI 的报告。
//
//   node tools/selftest.mjs my-bot.js                 # 报告打印到终端
//   node tools/selftest.mjs my-bot.js --out report.md # 写到文件
//   node tools/selftest.mjs my-bot.js --games 10 --ffa 6 --json result.json
//
// 练习赛的对手是 bots/ 里公开的三个示例 bot。正式比赛的对手是别的 AI 写的 bot，事先看不到。
// 网页「bot」页的「试跑」按钮跑的是同一套（src/kit.js）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runKit, formatReport, kitSummary } from '../src/kit.js';
import { makeNodeBot } from './nodebot.mjs';
import { botLabel } from '../src/botwrap.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLES = ['cautious.js', 'hunter.js', 'wanderer.js'];

export function exampleOpponents() {
  return EXAMPLES.map((f) => {
    const code = fs.readFileSync(path.join(ROOT, 'bots', f), 'utf8');
    return { code, name: botLabel(makeNodeBot(code, 1).info, f).name };
  });
}

export async function selftest(code, { games = 6, ffa = 4, timeout = 50, onProgress } = {}) {
  return runKit((c, seed) => makeNodeBot(c, seed, { timeout }), code, { opponents: exampleOpponents(), games, ffaGames: ffa, onProgress });
}

async function main() {
  const argv = process.argv.slice(2), o = { games: 6, ffa: 4, out: null, json: null, file: null };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    if (a === '--games') o.games = Number(argv[++k]);
    else if (a === '--ffa') o.ffa = Number(argv[++k]);
    else if (a === '--out') o.out = argv[++k];
    else if (a === '--json') o.json = argv[++k];
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 9).join('\n')); return; }
    else o.file = a;
  }
  if (!o.file) { console.error('用法：node tools/selftest.mjs <bot.js> [--games N] [--ffa N] [--out report.md] [--json result.json]'); process.exit(1); }
  const code = fs.readFileSync(o.file, 'utf8');
  // 评测用的 Agent 工作目录里放了 .count-runs 标记：每跑一次记一行，方便核对用了几次
  if (fs.existsSync(path.join(ROOT, '.count-runs'))) fs.appendFileSync(path.join(ROOT, '.selftest-runs'), new Date().toISOString() + ' ' + o.file + '\n');
  const t0 = Date.now();
  const res = await selftest(code, { games: o.games, ffa: o.ffa, onProgress: (m) => process.stderr.isTTY && process.stderr.write(`\r  ${m}      `) });
  if (process.stderr.isTTY) process.stderr.write('\n');
  const report = formatReport(res);
  if (o.out) fs.writeFileSync(o.out, report); else console.log(report);
  if (o.json) fs.writeFileSync(o.json, JSON.stringify(res));
  const s = kitSummary(res);
  console.error(`情景题 ${s.passed}/${s.total}，练习赛胜率 ${(s.winRate * 100).toFixed(0)}%，合规问题 ${s.problems} 项，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
