// 网页里跑 bot：每个 bot 一个 Web Worker，死循环卡不住页面；Worker 建不出来（个别沙盒环境）就退回主线程直接调用。
import { wrapBot, seededRandomSource, botLabel } from './botwrap.js';

const WORKER_SRC = `
let bot = null;
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'load') {
    try {
      (0, eval)(m.random + 'var console = self.console;');
      bot = (0, eval)(m.wrapped);
      self.postMessage({ type: 'loaded', ok: !!(bot && bot.decide), info: bot && bot.info ? JSON.parse(JSON.stringify(bot.info)) : null });
    } catch (err) {
      self.postMessage({ type: 'loaded', ok: false, error: String(err && err.message || err) });
    }
    return;
  }
  if (m.type === 'tick') {
    let action = null, error = null;
    try { const a = bot.decide(m.state); action = typeof a === 'string' ? a : null; }
    catch (err) { error = String(err && err.message || err); }
    self.postMessage({ type: 'act', id: m.id, action, error });
  }
};`;

let workerUrl = null, workerOk = true;
// 不先建一个试探用的 Worker 再关掉：没加载完就被 terminate 的 Worker 请求会一直挂着，页面永远等不到「网络空闲」。
// 直接建真的，建不出来（个别沙盒环境会抛错）再退回主线程。
function newWorker() {
  if (!workerUrl) workerUrl = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
  return new Worker(workerUrl);
}

// 试加载一次：读出 bot 的名字，检查有没有 decide。
export async function inspectBot(code, fallbackName) {
  const b = await createBot(code, 1, { timeout: 1500 });
  b.dispose();
  if (!b.ok) throw new Error(b.error || '没有找到顶层的 function decide(state)');
  return botLabel(b.info, fallbackName);
}

// timeout：一回合等多久（毫秒），超过按 stay 算；连续卡住超过 hangMs 就判定死机，之后一直 stay。
export async function createBot(code, seed, { timeout = 100, hangMs = 2000 } = {}) {
  const wrapped = wrapBot(code), random = seededRandomSource(seed);
  if (workerOk) {
    let w = null;
    try { w = newWorker(); } catch { workerOk = false; }
    if (w) return createWorkerBot(w, wrapped, random, timeout, hangMs);
  }
  return createInlineBot(wrapped, random);
}

function createWorkerBot(w, wrapped, random, timeout, hangMs) {
  return new Promise((resolve) => {
    let seq = 0, pending = null, dead = false;
    const stat = { errors: 0, timeouts: 0, slowest: 0, firstError: null };
    const fail = (msg) => { if (!stat.firstError) stat.firstError = msg; };
    const api = {
      ok: false, info: null, error: null, stat,
      decide(state) {
        if (dead) return Promise.resolve('stay');
        if (pending) {                         // 上一回合还没算完：这回合按 stay，卡太久就判死机
          stat.timeouts++;
          if (performance.now() - pending.t0 > hangMs) { dead = true; w.terminate(); fail(`回合 ${state.tick + 1}：卡住超过 ${hangMs / 1000} 秒，判定死机`); }
          return Promise.resolve('stay');
        }
        const id = ++seq, t0 = performance.now();
        return new Promise((res) => {
          pending = { id, t0, res };
          pending.timer = setTimeout(() => {
            if (!pending || pending.id !== id) return;
            stat.timeouts++; fail(`回合 ${state.tick + 1}：超时`);
            pending.res = null; res('stay');    // 先按 stay 走，Worker 的迟到回复丢弃
          }, timeout);
          w.postMessage({ type: 'tick', id, state });
        });
      },
      dispose() { dead = true; w.terminate(); },
    };
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'loaded') {
        api.ok = m.ok; api.info = m.info; api.error = m.error || (m.ok ? null : '没有找到顶层的 function decide(state)');
        resolve(api);
        return;
      }
      if (m.type === 'act' && pending && pending.id === m.id) {
        const p = pending; pending = null; clearTimeout(p.timer);
        stat.slowest = Math.max(stat.slowest, performance.now() - p.t0);
        if (m.error) { stat.errors++; fail(m.error); }
        if (p.res) p.res(m.error ? 'stay' : m.action);
      }
    };
    w.onerror = (e) => { e.preventDefault(); if (!api.ok) { api.error = e.message; resolve(api); } };
    const loadTimer = setTimeout(() => { if (!api.ok && !api.error) { api.error = '加载超时（顶层代码可能有死循环）'; w.terminate(); dead = true; resolve(api); } }, 8000);   // 机器很忙时 Worker 起得慢，给宽一点
    w.addEventListener('message', () => clearTimeout(loadTimer), { once: true });
    w.postMessage({ type: 'load', wrapped, random });
  });
}

function createInlineBot(wrapped, random) {
  const stat = { errors: 0, timeouts: 0, slowest: 0, firstError: null };
  const api = { ok: false, info: null, error: null, stat, dispose() {} };
  let bot = null, rand = null;
  try {
    const saved = Math.random;
    rand = new Function(random + 'return Math.random;')();
    Math.random = saved;
    bot = new Function('return ' + wrapped)();
    api.ok = !!(bot && bot.decide); api.info = bot && bot.info;
    if (!api.ok) api.error = '没有找到顶层的 function decide(state)';
  } catch (err) { api.error = String(err && err.message || err); }
  api.decide = async (state) => {
    const saved = Math.random, t0 = performance.now();
    Math.random = rand;
    try { const a = bot.decide(JSON.parse(JSON.stringify(state))); return typeof a === 'string' ? a : 'stay'; }
    catch (err) { stat.errors++; if (!stat.firstError) stat.firstError = String(err && err.message || err); return 'stay'; }
    finally { Math.random = saved; stat.slowest = Math.max(stat.slowest, performance.now() - t0); }
  };
  return Promise.resolve(api);
}
