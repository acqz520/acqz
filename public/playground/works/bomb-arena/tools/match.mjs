// 在 Node 里打一局：命令行擂台（arena.mjs）和正式评测（eval.mjs 的工作线程）共用。
import { createGame, step, botView, standings, encodeAction, normalizeAction, hashSeed, ACTIONS } from '../src/engine.js';
import { makeNodeBot } from './nodebot.mjs';

// bots[序号] = { code }；m = { seed, seats: [bot 序号或 null ×4] }。返回这一局的结果（含回放）。
export function playMatch(bots, m, { timeout = 50 } = {}) {
  const g = createGame({ seed: m.seed, seats: m.seats.map((b) => b != null) });
  const inst = {}, errors = [0, 0, 0, 0], timeouts = [0, 0, 0, 0], slow = [0, 0, 0, 0], invalid = [0, 0, 0, 0], slowest = [0, 0, 0, 0], firstError = {};
  m.seats.forEach((b, s) => { if (b != null) inst[s] = makeNodeBot(bots[b].code, hashSeed(`${m.seed}:seat${s}`), { timeout }); });
  const replay = ['', '', '', ''];
  while (!g.over) {
    const acts = {};
    for (const p of g.players) {
      if (!p.alive) continue;
      const b = inst[p.id];
      if (!b.ok) { acts[p.id] = 'stay'; if (!firstError[p.id]) firstError[p.id] = '加载失败：' + b.error; continue; }
      const raw = b.decide(botView(g, p.id));
      if (typeof raw === 'string' && !ACTIONS.includes(raw.trim().toLowerCase())) invalid[p.id]++;
      acts[p.id] = normalizeAction(raw);
    }
    step(g, acts);
    for (const p of g.players) replay[p.id] += encodeAction(p.lastAction);
  }
  for (const [s, b] of Object.entries(inst)) {
    errors[s] = b.stat.errors; timeouts[s] = b.stat.timeouts; slow[s] = b.stat.slow; slowest[s] = Math.round(b.stat.slowest * 10) / 10;
    if (b.stat.firstError && !firstError[s]) firstError[s] = b.stat.firstError;
  }
  const ranks = standings(g);
  const pick = (fn) => [0, 1, 2, 3].map((s) => { const p = g.players.find((q) => q.id === s); return p ? fn(p) : null; });
  return {
    seed: m.seed, seats: m.seats, ticks: g.tick, winner: g.winner,
    ranks: pick((p) => ranks[p.id]), kills: pick((p) => p.kills), suicide: pick((p) => p.suicide),
    deathTick: pick((p) => p.deathTick ?? g.tick), deathCause: pick((p) => p.deathCause), killedBy: pick((p) => p.killedBy),
    errors, timeouts, slow, invalid, slowestMs: slowest, firstError, replay,
  };
}
