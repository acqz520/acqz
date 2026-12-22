// 炸弹擂台 · 判卷器：直接用规则引擎往后穷举，回答「从这个局面出发，还能不能活下来」「哪些动作还有活路」「这一步能不能必杀对手」。
// 自测工具包（kit.js）的情景题标准答案、输掉的对局里「最后一次还能活的机会」都靠它算，不靠人手推。
// 搜索时只考虑走和停（第一步可以放炸弹），对手的动作由调用方给（缺省是原地不动），所以「能活」是在这个假设下的结论。
import { step, ACTIONS, RULES } from './engine.js';

const MOVES5 = ['stay', 'up', 'down', 'left', 'right'];
const clone = (g) => structuredClone(g);
const me = (g, id) => g.players.find((p) => p.id === id);

class Budget extends Error {}

// 从 g 出发，id 号玩家能不能活到 g.tick + horizon 回合（或比赛结束时还活着）。
// first：第一回合的动作（不给就把 stay 和四个方向都试一遍）；others(tick) 返回那一回合别人的动作 { id: action }，缺省全员 stay。
// 返回 true / false；搜索量超过 budget 返回 null（算不清）。
export function canSurvive(g, id, { first = null, others = null, horizon = 36, budget = 40000 } = {}) {
  const until = g.tick + horizon, memo = new Map();
  let nodes = 0;
  const quiet = !others;
  const key = (h) => {
    const p = me(h, id);
    return `${h.tick}|${p.x},${p.y},${p.cooldown},${p.shield ? 1 : 0},${p.guard}|${h.bombs.map((b) => `${b.x},${b.y},${b.slide || ''}`).join(';')}`;
  };
  const rec = (h, act) => {
    if (++nodes > budget) throw new Budget();
    const n = clone(h);
    const acts = others ? { ...others(n.tick + 1) } : {};
    acts[id] = act;
    step(n, acts);
    const p = me(n, id);
    if (!p.alive) return false;
    if (n.tick >= until || n.over) return true;
    // 场上没有炸弹和火、搜索期内也不缩圈，又没有别人会再放炸弹：已经安全
    if (quiet && !n.bombs.length && !n.flames.some((f) => f > 0) && until < RULES.suddenDeathTick) return true;
    const k = key(n);
    if (memo.has(k)) return memo.get(k);
    memo.set(k, false);
    let ok = false;
    const opts = p.cooldown > 0 ? ['stay'] : MOVES5;   // 冷却中走不动，几个方向等于 stay
    for (const a of opts) if (rec(n, a)) { ok = true; break; }
    memo.set(k, ok);
    return ok;
  };
  try {
    if (first) return rec(g, first);
    const p = me(g, id);
    for (const a of p.cooldown > 0 ? ['stay'] : MOVES5) if (rec(g, a)) return true;
    return false;
  } catch (e) {
    if (e instanceof Budget) return null;
    throw e;
  }
}

// 引爆只在自己有还能提前的遥控弹时才算一个选项，不然它就等于原地不动
const options = (g, id) => ACTIONS.filter((a) => a !== 'detonate' || g.bombs.some((b) => b.owner === id && b.remote && b.timer > RULES.remoteDelay));

// 这回合哪些动作之后还有活路。返回 { safe: [...], unknown: [...] }
export function safeActions(g, id, opts = {}) {
  const safe = [], unknown = [];
  for (const a of options(g, id)) {
    const r = canSurvive(g, id, { ...opts, first: a });
    if (r) safe.push(a); else if (r === null) unknown.push(a);
  }
  return { safe, unknown };
}

// 这回合哪些动作能必杀 victim：动作之后自己还有活路，而 victim 不管怎么走都活不了（其他人原地不动）。
export function killActions(g, id, victim, { horizon = 36 } = {}) {
  const out = [];
  for (const a of options(g, id)) {
    const n = clone(g);
    step(n, { [id]: a });
    if (!me(n, id).alive) continue;
    if (canSurvive(n, id, { horizon }) !== true) continue;
    const v = me(n, victim);
    if (!v.alive || canSurvive(n, victim, { horizon }) === false) out.push(a);
  }
  return out;
}
