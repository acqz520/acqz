// 在 Node 里跑一个 bot：独立的 node:vm 上下文，进出都是 JSON 字符串，Math.random 换成按种子的随机数。
// 接口和网页的 runner.js 对齐（ok / error / info / decide / stat / dispose），自测工具包（src/kit.js）两边通用。
// vm 不是安全沙箱，只用来跑你自己让 AI 写的 bot，别跑来路不明的代码。
import vm from 'node:vm';
import { wrapBot, seededRandomSource } from '../src/botwrap.js';

// timeout：一回合的硬上限（超过按 stay）；slowMs：超过它的回合记一次「慢」（stat.slow），规格里写的上限是 50 毫秒。
export function makeNodeBot(code, seed, { timeout = 50, slowMs = 50 } = {}) {
  const stat = { errors: 0, timeouts: 0, slowest: 0, slow: 0, firstError: null };
  const api = { ok: false, error: null, info: null, stat, dispose() {} };
  let ctx, call;
  try {
    ctx = vm.createContext({});
    vm.runInContext(seededRandomSource(seed) + 'var console = { log() {}, warn() {}, error() {} };', ctx);
    vm.runInContext('globalThis.__bot = ' + wrapBot(code) + ';', ctx, { timeout: 1000 });
    api.ok = vm.runInContext('typeof __bot.decide === "function"', ctx);
    api.info = JSON.parse(vm.runInContext('JSON.stringify(__bot.info || null)', ctx) || 'null');
    if (!api.ok) api.error = '没有找到顶层的 function decide(state)';
    call = new vm.Script('__out = JSON.stringify(__bot.decide(JSON.parse(__in)) ?? null);');
  } catch (err) {
    api.error = String(err && err.message || err);
    return api;
  }
  api.decide = (state) => {
    ctx.__in = JSON.stringify(state);
    const t0 = performance.now();
    try {
      call.runInContext(ctx, { timeout });
      const ms = performance.now() - t0;
      stat.slowest = Math.max(stat.slowest, ms);
      if (ms > slowMs) stat.slow++;
      return JSON.parse(ctx.__out);
    } catch (err) {
      const to = err && err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT';
      if (to) stat.timeouts++; else stat.errors++;
      if (!stat.firstError) stat.firstError = `回合 ${state.tick + 1}：${to ? '超时' : String(err && err.message || err)}`;
      return null;
    }
  };
  return api;
}
