// 炸弹擂台 · 界面：对战（真人 / bot）、擂台（循环赛 + 排行榜 + 回放）、bot 管理
import { RULES, createGame, step, botView, standings, encodeAction, decodeAction, hashSeed } from './engine.js';
import { schedule, tally } from './league.js';
import { createBot, inspectBot } from './runner.js';
import { drawBoard, SEAT_COLORS, itemLabel } from './render.js';
import { BUILTIN_BOTS, BOT_SPEC } from './builtin.gen.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const params = new URLSearchParams(location.search);
const CLEAN = params.has('clean');
const TPS = 15;                 // 1× 时每秒几个回合
const SPEEDS = [[0.5, '0.5×'], [1, '1×'], [2, '2×'], [4, '4×'], [16, '16×']];
const STORE_KEY = 'bomb-arena-bots';
const HUMAN = [{ label: '真人 1（WASD + 空格）', short: '真人 1' }, { label: '真人 2（方向键 + 回车）', short: '真人 2' }];

let speed = 1;
let muted = false;
const randomSeed = () => Math.random().toString(36).slice(2, 8);

// ---------------- bot 名册 ----------------
const bots = [];   // { key, name, author, code, builtin }
const botByKey = (k) => bots.find((b) => b.key === k);

function loadStored() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); } catch { return []; }
}
function saveStored() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(bots.filter((b) => !b.builtin).map(({ name, author, code }) => ({ name, author, code })))); } catch { /* 沙盒里存不了就算了 */ }
}
async function addBot(code, fallback, builtin = false, key = null) {
  const label = await inspectBot(code, fallback);
  key = key || 'u' + hashSeed(code).toString(36);
  if (botByKey(key)) throw new Error(`这份代码已经加过了（${botByKey(key).name}）`);
  let name = label.name;
  for (let k = 2; bots.some((b) => b.name === name); k++) name = `${label.name} ${k}`;
  const b = { key, name, author: label.author, code, builtin };
  bots.push(b);
  return b;
}

// ---------------- 声音（Web Audio 现合成） ----------------
let actx = null, noise = null;
const lastSfx = {};
function audio() {
  if (muted) return null;
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      noise = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { return null; }
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function throttle(name, ms) {
  const t = performance.now();
  if (lastSfx[name] && t - lastSfx[name] < ms) return false;
  lastSfx[name] = t; return true;
}
function sfxBoom(big) {
  const a = audio(); if (!a || !throttle('boom', 70)) return;
  const t = a.currentTime, src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise; f.type = 'lowpass'; f.frequency.setValueAtTime(big ? 900 : 700, t); f.frequency.exponentialRampToValueAtTime(60, t + 0.5);
  g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
  src.connect(f).connect(g).connect(a.destination); src.start(t); src.stop(t + 0.6);
  const o = a.createOscillator(), og = a.createGain();
  o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
  og.gain.setValueAtTime(0.35, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  o.connect(og).connect(a.destination); o.start(t); o.stop(t + 0.4);
}
function sfxTone(freqs, dur = 0.08, type = 'square', vol = 0.08, name = 'tone', gap = 40) {
  const a = audio(); if (!a || !throttle(name, gap)) return;
  freqs.forEach((fq, k) => {
    const t = a.currentTime + k * dur, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(fq, t);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur * 1.6);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur * 1.8);
  });
}

// ---------------- 真人键盘 ----------------
const SCHEMES = [
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', bomb: ['Space'] },
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', bomb: ['Enter', 'NumpadEnter'] },
];
const held = [[], []], pend = [{ dir: null, bomb: false }, { dir: null, bomb: false }];
function humansInPlay() { return S && S.mode === 'live' && !S.game.over && S.cfg.some((c) => c && c.type === 'human'); }
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input,textarea,select')) return;
  let used = false;
  SCHEMES.forEach((sc, s) => {
    for (const dir of ['up', 'down', 'left', 'right']) {
      if (e.code === sc[dir]) { held[s] = held[s].filter((d) => d !== dir).concat(dir); pend[s].dir = dir; used = true; }
    }
    if (sc.bomb.includes(e.code) && !e.repeat) { pend[s].bomb = true; used = true; }
  });
  if (used && humansInPlay()) e.preventDefault();
  if (e.code === 'KeyP' && S && S.mode !== 'preview') togglePause();
});
addEventListener('keyup', (e) => {
  SCHEMES.forEach((sc, s) => { for (const dir of ['up', 'down', 'left', 'right']) if (e.code === sc[dir]) held[s] = held[s].filter((d) => d !== dir); });
});
addEventListener('blur', () => { held[0] = []; held[1] = []; });
function humanAction(s, p) {
  if (pend[s].bomb) { pend[s].bomb = false; return 'bomb'; }
  const dir = held[s][held[s].length - 1] || pend[s].dir;
  if (!dir) return 'stay';
  if (p.cooldown === 0) pend[s].dir = null;
  return dir;
}

// ---------------- 一局（直播 / 回放） ----------------
// S.mode：preview 摆盘、live 正在打、replay 看回放
let S = null;
const canvas = $('#board'), ctx = canvas.getContext('2d');
let tile = 32;

function seatName(cfg) {
  if (!cfg) return null;
  if (cfg.type === 'human') return HUMAN[cfg.scheme].short;
  return cfg.name || (botByKey(cfg.key) || {}).name || '?';
}

function makeSession(mode, seed, cfg, extra = {}) {
  disposeSession();
  const seats = cfg.map(Boolean);
  S = {
    mode, seed, cfg, names: cfg.map(seatName), game: createGame({ seed, seats }), runners: {},
    log: ['', '', '', ''], paused: mode === 'preview', busy: false, timer: 0,
    anims: {}, fx: [], shrinkFx: new Map(), shake: 0, replay: null, total: 0, ...extra,
  };
  renderCards();
  return S;
}
function disposeSession() {
  if (!S) return;
  clearTimeout(S.timer);
  for (const r of Object.values(S.runners)) r.dispose();
  S.dead = true;
}

async function startLive(seed, cfg) {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // 免得空格 / 回车又点到按钮
  const sess = makeSession('live', seed, cfg);
  sess.paused = true;
  showOverlay('loading');
  for (let s = 0; s < 4; s++) {
    const c = cfg[s];
    if (!c || c.type !== 'bot') continue;
    const b = botByKey(c.key);
    const r = await createBot(b.code, hashSeed(`${seed}:seat${s}`), { timeout: 100 });
    if (sess.dead) { r.dispose(); return; }
    if (!r.ok) { showOverlay('error', `${b.name} 加载失败：${r.error}`); return; }
    sess.runners[s] = r;
  }
  pend.forEach((p) => { p.dir = null; p.bomb = false; });
  sess.paused = false;
  hideOverlay();
  syncButtons();
  audio();
  run();
}

function startReplay(seed, cfg, replay, total, extra = {}) {
  const sess = makeSession('replay', seed, cfg, { replay, total, ...extra });
  sess.paused = false;
  hideOverlay();
  syncButtons();
  run();
}

function run() {
  const sess = S;
  if (!sess || sess.paused || sess.game.over || sess.mode === 'preview') return;
  clearTimeout(sess.timer);
  const t0 = performance.now();
  tickOnce(sess).then(() => {
    if (sess !== S || sess.paused || sess.game.over) return;
    const ms = 1000 / (TPS * speed);
    sess.timer = setTimeout(run, Math.max(0, ms - (performance.now() - t0)));
  });
}

async function tickOnce(sess) {
  if (sess.busy || sess.game.over) return;
  sess.busy = true;
  const g = sess.game, acts = {};
  const aliveBefore = g.players.filter((p) => p.alive);
  if (sess.mode === 'live') {
    await Promise.all(aliveBefore.map(async (p) => {
      const c = sess.cfg[p.id];
      acts[p.id] = c.type === 'human' ? humanAction(c.scheme, p) : await sess.runners[p.id].decide(botView(g, p.id));
    }));
  } else {
    for (const p of aliveBefore) acts[p.id] = decodeAction((sess.replay[p.id] || '')[g.tick]);
  }
  if (sess !== S) return;
  const before = Object.fromEntries(g.players.map((p) => [p.id, { x: p.x, y: p.y, speed: p.speed }]));
  const ev = step(g, acts);
  if (sess.mode === 'live') for (const p of g.players) sess.log[p.id] += aliveBefore.includes(p) ? encodeAction(p.lastAction) : 's';
  handleEvents(sess, ev, before);
  sess.busy = false;
  if (g.over) onOver(sess);
  else if (sess.mode === 'replay') syncScrub();
}

function handleEvents(sess, ev, before) {
  const now = performance.now(), tickMs = 1000 / (TPS * speed), fast = speed >= 16;
  for (const p of sess.game.players) {
    const b = before[p.id];
    if (b && (b.x !== p.x || b.y !== p.y)) sess.anims[p.id] = { fx: b.x, fy: b.y, t0: now, dur: RULES.moveInterval[b.speed] * tickMs * 0.95 };
  }
  for (const e of ev) {
    if (e.type === 'explode') {
      sess.fx.push({ kind: 'flash', x: e.x, y: e.y, t0: now, life: 260 });
      sess.shake = Math.min(7, sess.shake + 3);
      if (!fast) sfxBoom(e.tiles.length > 6);
    } else if (e.type === 'box') {
      sess.fx.push({ kind: 'debris', x: e.x, y: e.y, t0: now, life: 500, parts: [...Array(6)].map(() => ({ vx: (Math.random() - 0.5) * 1.6, vy: -Math.random() * 1.2, s: 0.08 + Math.random() * 0.1 })) });
    } else if (e.type === 'pickup') {
      sess.fx.push({ kind: 'text', x: e.x, y: e.y, text: itemLabel(e.item), t0: now, life: 800 });
      if (!fast) sfxTone([880, 1320], 0.06, 'square', 0.06, 'pick', 60);
    } else if (e.type === 'bomb') {
      if (!fast) sfxTone([220], 0.05, 'triangle', 0.1, 'place', 30);
    } else if (e.type === 'death') {
      sess.fx.push({ kind: 'ghost', id: e.id, x: e.x, y: e.y, t0: now, life: 1100 });
      sfxTone([520, 390, 260], 0.11, 'sawtooth', 0.07, 'death', 100);
    } else if (e.type === 'wall') {
      sess.shrinkFx.set(e.y * sess.game.width + e.x, now);
      if (!fast) sfxTone([90], 0.12, 'sine', 0.25, 'wall', 120);
    }
  }
  renderCards();
  renderStatus();
}

function onOver(sess) {
  syncButtons();
  if (sess.mode === 'live') { sess.replay = sess.log; sess.total = sess.game.tick; }
  if (sess.mode === 'replay') syncScrub();
  const g = sess.game;
  if (g.winner != null) sfxTone([523, 659, 784, 1046], 0.12, 'square', 0.07, 'win', 0);
  if (CLEAN) { setTimeout(() => { if (S === sess) startDemo(); }, 2500); return; }
  showOverlay('over');
}

function togglePause() {
  if (!S || S.mode === 'preview' || S.game.over) return;
  S.paused = !S.paused;
  syncButtons();
  if (!S.paused) run();
}

// 回放拖动：从头重演到第 t 回合
function seek(t) {
  if (!S || S.mode !== 'replay') return;
  clearTimeout(S.timer);
  const g = createGame({ seed: S.seed, seats: S.cfg.map(Boolean) });
  while (g.tick < t && !g.over) {
    const acts = {};
    for (const p of g.players) if (p.alive) acts[p.id] = decodeAction((S.replay[p.id] || '')[g.tick]);
    step(g, acts);
  }
  S.game = g; S.anims = {}; S.fx = []; S.shrinkFx = new Map(); S.busy = false;
  hideOverlay();
  renderCards(); renderStatus(); syncScrub(); syncButtons();
  if (!S.paused) run();
}

// ---------------- 画面 ----------------
function resize() {
  const wrap = $('#board-wrap'), r = wrap.getBoundingClientRect();
  const W = RULES.width, H = RULES.height + 0.25;
  tile = Math.max(14, Math.floor(Math.min(r.width / W, r.height / H)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = tile * W + 'px'; canvas.style.height = Math.round(tile * H) + 'px';
  canvas.width = Math.round(tile * W * dpr); canvas.height = Math.round(tile * H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
new ResizeObserver(resize).observe($('#board-wrap'));

function frame() {
  requestAnimationFrame(frame);
  if (!S) return;
  const now = performance.now();
  ctx.fillStyle = '#10131a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const g = S.game;
  let warn = null;
  const sd = g.tick - RULES.suddenDeathTick + RULES.suddenDeathEvery;
  if (sd >= 0 || RULES.suddenDeathTick - g.tick < TPS * 3) {
    const k = g.shrinkDone, nextTick = RULES.suddenDeathTick + k * RULES.suddenDeathEvery;
    if (k < g.shrink.length && nextTick - g.tick <= RULES.suddenDeathEvery * 2) warn = g.shrink[k];
  }
  drawBoard(ctx, g, { tile, ox: 0, oy: tile * 0.25, now, anims: S.anims, fx: S.fx, shrinkSet: S.shrinkFx, warn, shake: S.shake });
  S.shake *= 0.86; if (S.shake < 0.3) S.shake = 0;
}

function renderCards() {
  const el = $('#cards');
  if (!S) { el.innerHTML = ''; return; }
  const g = S.game;
  el.innerHTML = [0, 1, 2, 3].map((s) => {
    const p = g.players.find((q) => q.id === s), name = S.names[s];
    if (!p) return `<div class="pcard empty"><span class="dot" style="background:${SEAT_COLORS[s]}"></span><div class="who"><div class="nm">空位</div><div class="st">—</div></div></div>`;
    let st;
    if (p.alive) st = `💣 ${p.bombLimit}　🔥 ${p.range}　👟 ${p.speed}`;
    else if (p.deathCause === 'wall') st = `出局 · 被墙压扁`;
    else if (p.suicide) st = `出局 · 自爆`;
    else st = `出局 · 被 ${esc(S.names[p.killedBy] || '?')} 炸`;
    const crown = g.over && g.winner === s ? '🏆 ' : '';
    return `<div class="pcard${p.alive ? '' : ' dead'}"><span class="dot" style="background:${SEAT_COLORS[s]}"></span>
      <div class="who"><div class="nm">${crown}${esc(name)}</div><div class="st">${st}</div></div>
      <div class="kills">击杀 ${p.kills}</div></div>`;
  }).join('');
}

function renderStatus() {
  if (!S) return;
  const g = S.game;
  $('#st-tick').innerHTML = `第 <b>${g.tick}</b> 回合`;
  const left = RULES.suddenDeathTick - g.tick;
  const sec = Math.ceil(left / TPS);
  $('#st-sd').innerHTML = left > 0 ? `缩圈倒计时 <b>${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}</b>` : `<span class="sd">缩圈中</span>`;
}

function showOverlay(kind, msg) {
  const ov = $('#overlay'), card = $('#overlay-card');
  if (CLEAN && kind !== 'error') { ov.hidden = true; return; }
  ov.hidden = false;
  if (kind === 'idle') {
    card.innerHTML = `<h2>炸弹擂台</h2>
      <p>放炸弹炸开箱子、捡道具、把对手炸出局，最后一个站着的赢。座位可以坐真人、示例 bot，或者你让别的 AI 写的 bot。</p>
      <div class="row"><button class="btn primary" data-act="start">开始对战</button><button class="btn" data-act="demo">看 AI 对打</button></div>`;
  } else if (kind === 'loading') {
    card.innerHTML = `<h2>准备中…</h2><p>正在加载 bot</p>`;
  } else if (kind === 'error') {
    card.innerHTML = `<h2>没开成</h2><p class="err">${esc(msg)}</p><div class="row"><button class="btn" data-act="close">知道了</button></div>`;
  } else if (kind === 'over') {
    const g = S.game, w = g.winner;
    const title = w == null ? '平局' : `🏆 ${esc(S.names[w])} 获胜`;
    const how = w == null ? (g.tick >= RULES.maxTicks ? '打到回合上限' : '最后几个人同归于尽') : `坚持到第 ${g.tick} 回合`;
    const btns = S.mode === 'live'
      ? `<button class="btn primary" data-act="again">再来一局</button><button class="btn" data-act="reseed">换张地图</button><button class="btn" data-act="rewatch">回看本局</button>`
      : `<button class="btn primary" data-act="rewatch">从头再看</button><button class="btn" data-act="close">关闭</button>`;
    card.innerHTML = `<h2>${title}</h2><p>${how}</p><div class="row">${btns}</div>`;
  }
}
function hideOverlay() { $('#overlay').hidden = true; }
$('#overlay').addEventListener('click', (e) => {
  const act = e.target.dataset && e.target.dataset.act;
  if (!act) return;
  if (act === 'start' || act === 'again') startFromPanel();
  else if (act === 'demo') startDemo();
  else if (act === 'reseed') { $('#seed').value = randomSeed(); startFromPanel(); }
  else if (act === 'rewatch') {
    const src = S;
    if (src.mode === 'replay') { src.paused = false; seek(0); }
    else startReplay(src.seed, src.cfg, src.replay, src.total);
  } else if (act === 'close') hideOverlay();
});

function syncButtons() {
  const live = S && (S.mode === 'live' || S.mode === 'replay') && !S.game.over;
  $('#btn-pause').disabled = !live;
  $('#btn-step').disabled = !live || !S.paused;
  $('#btn-pause').textContent = S && S.paused && live ? '继续' : '暂停';
  $('#btn-start').textContent = S && S.mode === 'live' && !S.game.over ? '重新开始' : '开始对战';
  const sc = $('#scrub');
  sc.hidden = !(S && S.mode === 'replay');
  $('#scrub-play').textContent = S && S.paused ? '播放' : '暂停';
}
function syncScrub() {
  if (!S || S.mode !== 'replay') return;
  const r = $('#scrub-range');
  r.max = S.total; r.value = S.game.tick;
  $('#scrub-text').textContent = `${S.game.tick} / ${S.total}`;
  $('#scrub-play').textContent = S.paused || S.game.over ? '播放' : '暂停';
}
$('#scrub-range').addEventListener('input', (e) => { if (S) { S.paused = true; seek(Number(e.target.value)); } });
$('#scrub-play').addEventListener('click', () => {
  if (!S || S.mode !== 'replay') return;
  if (S.game.over) { S.paused = false; seek(0); return; }
  togglePause(); syncScrub();
});

// ---------------- 对战页 ----------------
const seatSel = [];
function seatOptions() {
  return `<option value="">空位</option>` +
    HUMAN.map((h, k) => `<option value="h${k}">${h.label}</option>`).join('') +
    bots.map((b) => `<option value="b:${esc(b.key)}">${esc(b.name)}${b.builtin ? '（示例）' : b.author ? ' · ' + esc(b.author) : ''}</option>`).join('');
}
function buildSeats(defaults) {
  const el = $('#seats');
  el.innerHTML = [0, 1, 2, 3].map((s) => `<div class="seat"><span class="dot" style="background:${SEAT_COLORS[s]}"></span><label>${s + 1} 号</label><select data-seat="${s}"></select></div>`).join('');
  $$('select', el).forEach((sel, s) => { seatSel[s] = sel; sel.innerHTML = seatOptions(); sel.value = defaults[s] || ''; sel.addEventListener('change', preview); });
}
function refreshSeatOptions() {
  seatSel.forEach((sel) => { const v = sel.value; sel.innerHTML = seatOptions(); sel.value = [...sel.options].some((o) => o.value === v) ? v : ''; });
}
function readSeats() {
  return seatSel.map((sel) => {
    const v = sel.value;
    if (!v) return null;
    if (v[0] === 'h') return { type: 'human', scheme: Number(v[1]) };
    const b = botByKey(v.slice(2));
    return b ? { type: 'bot', key: b.key } : null;
  });
}
function preview() {
  if (S && S.mode === 'live' && !S.game.over) return;
  makeSession('preview', $('#seed').value.trim() || 'arena', readSeats());
  renderStatus(); syncButtons();
  showOverlay('idle');
}
function startFromPanel() {
  const cfg = readSeats();
  if (cfg.filter(Boolean).length < 2) { showOverlay('error', '至少要坐两个人（真人或 bot）。'); return; }
  if (cfg.filter((c) => c && c.type === 'human' && c.scheme === 0).length > 1 || cfg.filter((c) => c && c.type === 'human' && c.scheme === 1).length > 1) {
    showOverlay('error', '同一套按键只能给一个座位。'); return;
  }
  startLive($('#seed').value.trim() || 'arena', cfg);
}
function startDemo() {
  const pool = [...bots.filter((b) => !b.builtin), ...bots.filter((b) => b.builtin && b.key !== 'builtin:wanderer')];
  const pick = [0, 1, 2, 3].map((k) => pool[k % pool.length].key);
  seatSel.forEach((sel, s) => { sel.value = 'b:' + pick[s]; });
  $('#seed').value = randomSeed();
  startFromPanel();
}
$('#btn-start').addEventListener('click', startFromPanel);
$('#btn-pause').addEventListener('click', togglePause);
$('#btn-step').addEventListener('click', async () => { if (S && S.paused && !S.game.over) { await tickOnce(S); syncScrub(); } });
$('#btn-reseed').addEventListener('click', () => { $('#seed').value = randomSeed(); preview(); });
$('#seed').addEventListener('change', preview);
$('#speed').innerHTML = SPEEDS.map(([v, l]) => `<button data-v="${v}" class="${v === speed ? 'on' : ''}">${l}</button>`).join('');
$('#speed').addEventListener('click', (e) => {
  const v = Number(e.target.dataset.v); if (!v) return;
  speed = v;
  $$('#speed button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === v));
});
$('#btn-sound').addEventListener('click', () => { muted = !muted; $('#btn-sound').textContent = `声音：${muted ? '关' : '开'}`; });
$$('.tab').forEach((t) => t.addEventListener('click', () => {
  $$('.tab').forEach((x) => x.classList.toggle('on', x === t));
  $$('.pane').forEach((p) => p.classList.toggle('on', p.dataset.pane === t.dataset.tab));
}));

// ---------------- 擂台页 ----------------
let leagueMode = '1v1', leagueRun = null, leagueResult = null;
function renderLeagueBots() {
  const el = $('#league-bots');
  const checked = new Set($$('input', el).filter((i) => i.checked).map((i) => i.value));
  const first = !el.children.length;
  el.innerHTML = bots.map((b) => `<label class="botrow"><input type="checkbox" value="${esc(b.key)}" ${first || checked.has(b.key) ? 'checked' : ''}>
    <span class="nm"><b>${esc(b.name)}</b><span>${b.builtin ? '示例' : esc(b.author)}</span></span></label>`).join('');
  describeLeague();
}
function describeLeague() {
  const n = $$('#league-bots input').filter((i) => i.checked).length, g = Number($('#league-games').value) || 0;
  const total = schedule(n, { mode: leagueMode, games: g }).length;
  $('#league-desc').textContent = leagueMode === '1v1'
    ? `每两个 bot 打 ${g} 局，同一张图两边各坐一次对角。${n} 个 bot 共 ${total} 局。`
    : `四人混战打 ${g} 轮，轮换座位；多于 4 个 bot 时每轮随机分组。共 ${total} 局。`;
}
$('#league-bots').addEventListener('change', describeLeague);
$('#league-games').addEventListener('input', describeLeague);
$('#league-mode').addEventListener('click', (e) => {
  const v = e.target.dataset.v; if (!v) return;
  leagueMode = v;
  $$('#league-mode button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  describeLeague();
});

async function playHeadless(roster, m, stopFlag) {
  const g = createGame({ seed: m.seed, seats: m.seats.map((b) => b != null) });
  const runners = {};
  try {
    for (let s = 0; s < 4; s++) {
      if (m.seats[s] == null) continue;
      runners[s] = await createBot(roster[m.seats[s]].code, hashSeed(`${m.seed}:seat${s}`), { timeout: 100 });
    }
    const replay = ['', '', '', ''];
    while (!g.over) {
      if (stopFlag.stop) return null;
      const alive = g.players.filter((p) => p.alive), acts = {};
      await Promise.all(alive.map(async (p) => { acts[p.id] = runners[p.id].ok ? await runners[p.id].decide(botView(g, p.id)) : 'stay'; }));
      step(g, acts);
      for (const p of g.players) replay[p.id] += alive.includes(p) ? encodeAction(p.lastAction) : 's';
    }
    const ranks = standings(g);
    const pick = (fn) => [0, 1, 2, 3].map((s) => { const p = g.players.find((q) => q.id === s); return p ? fn(p) : null; });
    const firstError = {};
    for (const [s, r] of Object.entries(runners)) if (r.stat.firstError || r.error) firstError[s] = r.error || r.stat.firstError;
    return {
      seed: m.seed, seats: m.seats, ticks: g.tick, winner: g.winner,
      ranks: pick((p) => ranks[p.id]), kills: pick((p) => p.kills), suicide: pick((p) => p.suicide),
      deathTick: pick((p) => p.deathTick ?? g.tick), deathCause: pick((p) => p.deathCause), killedBy: pick((p) => p.killedBy),
      errors: pick((p) => runners[p.id].stat.errors), timeouts: pick((p) => runners[p.id].stat.timeouts), firstError, replay,
    };
  } finally {
    for (const r of Object.values(runners)) r.dispose();
  }
}

$('#btn-league').addEventListener('click', async () => {
  const keys = $$('#league-bots input').filter((i) => i.checked).map((i) => i.value);
  const roster = keys.map(botByKey).filter(Boolean);
  if (roster.length < 2) { $('#league-progress').textContent = '至少勾两个 bot。'; return; }
  const games = Math.max(1, Math.min(200, Number($('#league-games').value) || 10));
  const seed = 'web-' + randomSeed();
  const plan = schedule(roster.length, { mode: leagueMode, games, seed });
  const flag = { stop: false };
  leagueRun = flag;
  $('#btn-league').disabled = true; $('#btn-league-stop').disabled = false;
  const matches = new Array(plan.length);
  let done = 0, next = 0;
  const t0 = performance.now();
  const workers = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
  const report = () => {
    $('#league-bar').style.width = (done / plan.length * 100).toFixed(1) + '%';
    $('#league-progress').textContent = `${done} / ${plan.length} 局 · ${((performance.now() - t0) / 1000).toFixed(0)} 秒`;
  };
  report();
  await Promise.all([...Array(workers)].map(async () => {
    while (!flag.stop && next < plan.length) {
      const k = next++;
      const r = await playHeadless(roster, plan[k], flag);
      if (r) { matches[k] = r; done++; report(); }
    }
  }));
  $('#btn-league').disabled = false; $('#btn-league-stop').disabled = true;
  leagueRun = null;
  const finished = matches.filter(Boolean);
  if (!finished.length) { $('#league-progress').textContent = '已停止。'; return; }
  const info = roster.map(({ name, author }) => ({ name, author }));
  const { table, pairScore, pairGames } = tally(info, finished);
  leagueResult = { kind: 'bomb-arena-results', version: 1, createdAt: new Date().toISOString(), options: { mode: leagueMode, games, seed, timeout: 100, source: 'web' }, bots: info, table, pairScore, pairGames, matches: finished };
  $('#league-progress').textContent = `${flag.stop ? '已停止，' : ''}打完 ${finished.length} 局，用时 ${((performance.now() - t0) / 1000).toFixed(0)} 秒。`;
  renderLeagueResult();
});
$('#btn-league-stop').addEventListener('click', () => { if (leagueRun) leagueRun.stop = true; });

function renderLeagueResult() {
  const R = leagueResult;
  $('#league-result').hidden = !R;
  if (!R) return;
  $('#league-table').innerHTML = `<tr><th>#</th><th>bot</th><th>评分</th><th>胜/平/负</th><th>胜率</th><th>击杀</th><th>自爆</th></tr>` +
    R.table.map((r, k) => `<tr><td>${k + 1}</td><td class="nm" title="${esc(r.name)}${r.author ? ' · ' + esc(r.author) : ''}">${esc(r.name)}</td><td><b>${r.rating}</b></td>
      <td>${r.wins}/${r.draws}/${r.losses}</td><td>${(r.winRate * 100).toFixed(0)}%</td><td>${r.kills}</td><td>${r.suicides}${r.errors + r.timeouts ? ` <span title="出错 ${r.errors} · 超时 ${r.timeouts}" style="color:var(--bad)">⚠</span>` : ''}</td></tr>`).join('');
  const order = R.table.map((r) => r.index), short = (s) => esc([...s].slice(0, 4).join(''));
  $('#league-matrix').innerHTML = `<tr><th></th>${order.map((j) => `<th title="${esc(R.bots[j].name)}">${short(R.bots[j].name)}</th>`).join('')}</tr>` +
    order.map((i) => `<tr><td class="nm">${esc(R.bots[i].name)}</td>${order.map((j) => `<td>${i === j ? '—' : R.pairGames[i][j] ? `${R.pairScore[i][j]}/${R.pairGames[i][j]}` : ''}</td>`).join('')}</tr>`).join('');
  $('#league-matches').innerHTML = R.matches.map((m, k) => {
    const seated = m.seats.map((b, s) => (b == null ? null : { b, s })).filter(Boolean);
    const vs = seated.map(({ b, s }) => `<span style="color:${SEAT_COLORS[s]}">●</span> ${esc(R.bots[b].name)}`).join(' vs ');
    const res = m.winner == null ? '平局' : `${esc(R.bots[m.seats[m.winner]].name)} 胜`;
    return `<div class="match" data-k="${k}"><span class="no">${k + 1}</span><span class="vs">${vs}</span><span class="res">${res} · ${m.ticks}</span></div>`;
  }).join('');
}
$('#league-matches').addEventListener('click', (e) => {
  const row = e.target.closest('.match'); if (!row || !leagueResult) return;
  const R = leagueResult, m = R.matches[Number(row.dataset.k)];
  const cfg = m.seats.map((b) => (b == null ? null : { type: 'bot', name: R.bots[b].name }));
  startReplay(m.seed, cfg, m.replay, m.ticks);
  if (innerWidth <= 900) $('#board-wrap').scrollIntoView({ behavior: 'smooth' });
});
$('#league-import').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const R = JSON.parse(await f.text());
    if (R.kind !== 'bomb-arena-results' || !Array.isArray(R.matches)) throw new Error('不是炸弹擂台的结果文件');
    leagueResult = R;
    $('#league-progress').textContent = `已导入：${R.bots.length} 个 bot，${R.matches.length} 局（${R.options ? R.options.mode : ''}）。`;
    renderLeagueResult();
  } catch (err) { $('#league-progress').textContent = '导入失败：' + err.message; }
});
$('#btn-export').addEventListener('click', () => {
  if (!leagueResult) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(leagueResult)], { type: 'application/json' }));
  a.download = `bomb-arena-${Date.now()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
});

// ---------------- bot 页 ----------------
$('#spec').textContent = BOT_SPEC;
$('#btn-copy-spec').addEventListener('click', async () => {
  const msg = $('#copy-msg');
  try { await navigator.clipboard.writeText(BOT_SPEC); msg.textContent = '已复制'; }
  catch {
    $('details').open = true;
    const r = document.createRange(); r.selectNodeContents($('#spec'));
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    msg.textContent = '浏览器不让直接复制，已选中全文，按 ⌘C / Ctrl+C';
  }
  setTimeout(() => { msg.textContent = ''; }, 4000);
});
function renderBotList() {
  $('#bot-list').innerHTML = bots.map((b) => `<div class="botrow"><span class="nm"><b>${esc(b.name)}</b><span>${b.builtin ? '' : esc(b.author)}</span></span>
    ${b.builtin ? '<span class="tag">示例</span>' : `<button class="btn small" data-del="${esc(b.key)}">删除</button>`}</div>`).join('');
}
$('#bot-list').addEventListener('click', (e) => {
  const k = e.target.dataset && e.target.dataset.del; if (!k) return;
  const i = bots.findIndex((b) => b.key === k);
  if (i >= 0) bots.splice(i, 1);
  saveStored(); refreshBots();
});
function refreshBots() { renderBotList(); refreshSeatOptions(); renderLeagueBots(); }
function stripFence(code) {
  const m = code.match(/```(?:js|javascript)?\s*\n([\s\S]*?)```/i);
  return (m ? m[1] : code).trim() + '\n';
}
async function addFromText(code, fallback) {
  const msg = $('#bot-msg');
  try {
    const b = await addBot(stripFence(code), fallback);
    saveStored(); refreshBots();
    msg.innerHTML = `<div class="ok">已加入「${esc(b.name)}」${b.author ? '（' + esc(b.author) + '）' : ''}，可以在座位和擂台里选它了。</div>`;
    return true;
  } catch (err) {
    msg.innerHTML = `<div class="err">${esc(fallback)}：${esc(err.message)}</div>`;
    return false;
  }
}
$('#btn-add-bot').addEventListener('click', async () => {
  const code = $('#bot-code').value;
  if (!code.trim()) return;
  if (await addFromText(code, '未命名 bot')) $('#bot-code').value = '';
});
$('#bot-file').addEventListener('change', async (e) => {
  for (const f of e.target.files) await addFromText(await f.text(), f.name.replace(/\.(js|txt)$/i, ''));
  e.target.value = '';
});

// ---------------- 启动 ----------------
async function boot() {
  if (CLEAN) document.body.classList.add('clean');
  $('#seed').value = params.get('seed') || randomSeed();
  for (const b of BUILTIN_BOTS) {
    try { await addBot(b.code, b.key, true, 'builtin:' + b.key); } catch (err) { console.warn('示例 bot 加载失败', b.key, err); }
  }
  for (const b of loadStored()) { try { await addBot(b.code, b.name || '未命名 bot'); } catch { /* 坏掉的跳过 */ } }
  buildSeats(['h0', 'b:builtin:cautious', 'b:builtin:wanderer', 'b:builtin:hunter']);
  renderBotList(); renderLeagueBots();
  resize();
  requestAnimationFrame(frame);
  if (CLEAN) startDemo(); else preview();
  window.bombArena = { get session() { return S; }, get league() { return leagueResult; }, bots, startDemo, seek };
}
boot();
