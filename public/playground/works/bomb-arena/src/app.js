// 炸弹擂台 · 界面：对战（真人 / bot）、擂台（循环赛 + 排行榜 + 回放）、bot 管理
import { RULES, createGame, step, botView, standings, encodeAction, decodeAction, hashSeed, shrinkEndTick } from './engine.js';
import { schedule, tally } from './league.js';
import { createBot, inspectBot } from './runner.js';
import { drawBoard, dangerMap, SEAT_COLORS, itemLabel, itemColor } from './render.js';
import { createFx, updateFx, explode, boxBreak, pickup, death, wallLand, footDust, firework, confetti, floatText } from './fx.js';
import { loadArt } from './art.js';
import { Arena3D, webglOK } from './scene3d.js';
import { BUILTIN_BOTS, BOT_SPEC } from './builtin.gen.js';
import { runKit, formatReport, kitSummary } from './kit.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const params = new URLSearchParams(location.search);
const CLEAN = params.has('clean');
const TPS = 15;                 // 1× 时每秒几个回合
const SPEEDS = [[0.5, '0.5×'], [1, '1×'], [2, '2×'], [4, '4×'], [16, '16×']];
const STORE_KEY = 'bomb-arena-bots';
const HUMAN = [{ label: '真人 1（WASD + 空格，E 引爆）', short: '真人 1' }, { label: '真人 2（方向键 + 回车，右 Shift 引爆）', short: '真人 2' }];

let speed = 1;
let muted = false;
let showDanger = true;          // 危险预警：把炸弹将要炸到的格子标出来
// 画面时钟：慢动作时走得慢，动画、粒子、回合节奏都跟着它
let clock = 0, timeScale = 1, lastFrame = 0;
const randomSeed = () => Math.random().toString(36).slice(2, 8);

// ---------------- bot 名册 ----------------
const bots = [];   // { key, name, author, code, builtin }
// 内置 bot 分两种：示例 bot（bots/*.js），和收录的冠军 bot（bots/champ-*.js，第一轮评测里 Opus 写的前两名）
const isChamp = (b) => b.builtin && b.key.startsWith('builtin:champ-');
const botTag = (b) => (isChamp(b) ? `冠军 · ${b.author}` : b.builtin ? '示例' : b.author || '');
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
function sfxBoom(big, chain = 1) {
  const a = audio(); if (!a || !throttle('boom', 70)) return;
  const t = a.currentTime, vol = Math.min(1, 0.5 + 0.12 * chain + (big ? 0.1 : 0));
  // 低沉的轰
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise; f.type = 'lowpass'; f.frequency.setValueAtTime(big ? 1100 : 800, t); f.frequency.exponentialRampToValueAtTime(50, t + 0.7);
  g.gain.setValueAtTime(vol * 0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
  src.connect(f).connect(g).connect(a.destination); src.start(t, Math.random() * 0.4); src.stop(t + 0.8);
  // 脆响
  const c = a.createBufferSource(), cf = a.createBiquadFilter(), cg = a.createGain();
  c.buffer = noise; cf.type = 'highpass'; cf.frequency.value = 2200;
  cg.gain.setValueAtTime(vol * 0.35, t); cg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  c.connect(cf).connect(cg).connect(a.destination); c.start(t, Math.random() * 0.5); c.stop(t + 0.15);
  // 胸口一震的低频
  const o = a.createOscillator(), og = a.createGain();
  o.frequency.setValueAtTime(big ? 140 : 110, t); o.frequency.exponentialRampToValueAtTime(32, t + 0.4);
  og.gain.setValueAtTime(vol * 0.6, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
  o.connect(og).connect(a.destination); o.start(t); o.stop(t + 0.5);
}
function sfxNoise(dur, freq, vol, name, gap = 60) {
  const a = audio(); if (!a || !throttle(name, gap)) return;
  const t = a.currentTime, src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(a.destination); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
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
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', bomb: ['Space'], fire: ['KeyE'] },
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', bomb: ['Enter', 'NumpadEnter'], fire: ['ShiftRight'] },
];
const held = [[], []], pend = [{ dir: null, bomb: false, fire: false }, { dir: null, bomb: false, fire: false }];
function humansInPlay() { return S && S.mode === 'live' && !S.game.over && S.cfg.some((c) => c && c.type === 'human'); }
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input,textarea,select')) return;
  let used = false;
  SCHEMES.forEach((sc, s) => {
    for (const dir of ['up', 'down', 'left', 'right']) {
      if (e.code === sc[dir]) { held[s] = held[s].filter((d) => d !== dir).concat(dir); pend[s].dir = dir; used = true; }
    }
    if (sc.bomb.includes(e.code) && !e.repeat) { pend[s].bomb = true; used = true; }
    if (sc.fire.includes(e.code) && !e.repeat) { pend[s].fire = true; used = true; }
  });
  if (used && humansInPlay()) e.preventDefault();
  if (e.code === 'KeyP' && S && S.mode !== 'preview') togglePause();
});
addEventListener('keyup', (e) => {
  SCHEMES.forEach((sc, s) => { for (const dir of ['up', 'down', 'left', 'right']) if (e.code === sc[dir]) held[s] = held[s].filter((d) => d !== dir); });
});
addEventListener('blur', () => { held[0] = []; held[1] = []; });
function humanAction(s, p) {
  if (pend[s].fire) { pend[s].fire = false; if (p.remote) return 'detonate'; }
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
// 画面：优先用 3D（scene3d.js）；WebGL 用不了或模型载入失败时退回 2D canvas（render.js + fx.js）
let R3 = null, canvas3d = null;
const VFX = {
  get fx() { return R3 ? R3.fx : S.fx; },
  explode: (e, now, big) => (R3 ? R3.explode(e, now, big) : explode(S.fx, e, now, big)),
  boxBreak: (x, y, now) => (R3 ? R3.boxBreak(x, y, now) : boxBreak(S.fx, x, y, now)),
  pickup: (x, y, color, text, now) => (R3 ? R3.pickup(x, y, color, text, now) : pickup(S.fx, x, y, color, text, now)),
  death: (id, x, y, now) => (R3 ? R3.death(id, x, y, now) : death(S.fx, id, x, y, now)),
  wallLand: (x, y, now) => (R3 ? R3.wallLand(x, y, now) : wallLand(S.fx, x, y, now)),
  footDust: (x, y, now) => (R3 ? R3.footDust(x, y, now) : footDust(S.fx, x, y, now)),
  firework: (x, y, now, colors) => (R3 ? R3.firework(x, y, now, colors) : firework(S.fx, x, y, now, colors)),
  confetti: (x, y, now, n) => (R3 ? R3.confetti(x, y, now, n) : confetti(S.fx, x, y, now, n)),
  floatText: (text, x, y, color, now, size, life) => (R3 ? R3.floatText(text, x, y, color, now, size, life) : floatText(S.fx, text, x, y, color, now, size, life)),
  rain: (x, y, now) => { if (R3) R3.rain(x, y, now); },
  airdrop: (x, y, item, now) => (R3 ? R3.airdrop(x, y, item, now) : floatText(S.fx, '空投！', x + 0.5, y, itemColor(item), now, 0.5, 1200)),
  kick: (x, y, dir, now) => (R3 ? R3.kick(x, y, dir, now) : floatText(S.fx, '踢！', x + 0.5, y, '#3bc9db', now, 0.42, 800)),
  detonate: (e, now) => (R3 ? R3.detonate(e, now) : floatText(S.fx, '引爆！', e.x + 0.5, e.y, '#ff6b6b', now, 0.42, 800)),
  shieldBreak: (e, now) => (R3 ? R3.shieldBreak(e, now) : floatText(S.fx, '护盾碎了！', e.x + 0.5, e.y, '#74c0fc', now, 0.45, 900)),
  dodge: (p, from, now) => (R3 ? R3.dodge(p, from, now) : floatText(S.fx, '极限闪避！', p.x + 0.5, p.y, '#74c0fc', now + 60, 0.5, 1300)),
  reset: () => { if (R3 && S) R3.reset(S.game, S.names, S.shrinkFx); },
};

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
    anims: {}, fx: createFx(), shrinkFx: new Map(), hover: null, focus: null, cam: null, firstBlood: false, replay: null, total: 0, ...extra,
  };
  $('#feed').innerHTML = ''; $('#announce').innerHTML = ''; hideTip();
  timeScale = 1; slowUntil = 0;
  VFX.reset();
  renderCards();
  return S;
}
function disposeSession() {
  if (!S) return;
  clearTimeout(S.timer);
  clearTimeout(S.overTimer);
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
  pend.forEach((p) => { p.dir = null; p.bomb = p.fire = false; });
  hideOverlay();
  audio();
  await countdown(sess);
  if (sess !== S || sess.dead) return;
  pend.forEach((p) => { p.dir = null; p.bomb = p.fire = false; });
  sess.paused = false;
  syncButtons();
  run();
}

// 3、2、1、开战（按真实时间走）
async function countdown(sess) {
  sess.counting = true;
  const steps = CLEAN ? ['开战！'] : ['3', '2', '1', '开战！'];
  for (const [k, t] of steps.entries()) {
    if (sess !== S || sess.dead) return;
    const last = k === steps.length - 1;
    announce(t, last ? 'go' : 'count', last ? 900 : 650);
    sfxTone(last ? [784, 1175] : [523], last ? 0.12 : 0.09, 'square', 0.07, 'count' + k, 0);
    if (!last) await new Promise((r) => setTimeout(r, 620));
  }
  sess.counting = false;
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
  if (!sess || sess.paused || sess.counting || sess.game.over || sess.mode === 'preview') return;
  clearTimeout(sess.timer);
  const t0 = performance.now();
  tickOnce(sess).then(() => {
    if (sess !== S || sess.paused || sess.game.over) return;
    const ms = 1000 / (TPS * speed);
    sess.timer = setTimeout(run, Math.max(0, ms / timeScale - (performance.now() - t0)));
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
  const now = clock, tickMs = 1000 / (TPS * speed), fast = speed >= 16, calm = speed > 4, fx = VFX.fx, g = sess.game;
  for (const p of g.players) {
    const b = before[p.id];
    if (b && (b.x !== p.x || b.y !== p.y)) {
      sess.anims[p.id] = { fx: b.x, fy: b.y, t0: now, dur: RULES.moveInterval[b.speed] * tickMs * 0.95 };
      if (!fast && Math.random() < 0.6) VFX.footDust(b.x, b.y, now);
    }
  }
  const booms = ev.filter((e) => e.type === 'explode'), deaths = [];
  booms.forEach((e, k) => VFX.explode(e, now + k * 55, e.tiles.length > 6));
  // 极限闪避：爆炸前一回合还站在火线上、这回合刚好走开活下来的人
  if (booms.length) {
    const hot = new Set(booms.flatMap((e) => e.tiles.map(([x, y]) => y * g.width + x)));
    for (const p of g.players) {
      const b = before[p.id];
      if (!p.alive || !b || (b.x === p.x && b.y === p.y) || !hot.has(b.y * g.width + b.x)) continue;
      VFX.dodge(p, b, now);
    }
  }
  if (booms.length && !fast) sfxBoom(booms.some((e) => e.tiles.length > 6), booms.length);
  // 连环爆：被别的炸弹的火焰引爆的才算，按引爆关系分组
  const root = booms.map((_, k) => k);
  booms.forEach((e, k) => {
    const j = booms.findIndex((o, m) => m < k && o.tiles.some(([x, y]) => x === e.x && y === e.y));
    if (j >= 0) root[k] = root[j];
  });
  const groups = {};
  root.forEach((r, k) => (groups[r] = groups[r] || []).push(booms[k]));
  let best = 0;
  for (const grp of Object.values(groups)) {
    if (grp.length < 2) continue;
    best = Math.max(best, grp.length);
    const cx = grp.reduce((s, e) => s + e.x, 0) / grp.length + 0.5, cy = grp.reduce((s, e) => s + e.y, 0) / grp.length;
    VFX.floatText(`连环爆 ×${grp.length}`, cx, cy, '#ffd43b', now + 80, 0.6, 1400);
    fx.flash = Math.min(0.3, fx.flash + 0.04 * grp.length);
  }
  if (best >= 3 && !calm) announce(`连环爆 ×${best}`, 'chain', 1100);
  for (const e of ev) {
    if (e.type === 'box') VFX.boxBreak(e.x, e.y, now);
    else if (e.type === 'pickup') {
      VFX.pickup(e.x, e.y, itemColor(e.item), itemLabel(e.item), now);
      if (!fast) sfxTone([660, 880, 1320], 0.05, 'triangle', 0.08, 'pick', 60);
    } else if (e.type === 'bomb') {
      if (!fast) sfxTone([180, 120], 0.04, 'triangle', 0.12, 'place', 30);
    } else if (e.type === 'death') {
      VFX.death(e.id, e.x, e.y, now);
      deaths.push(e);
      sfxTone([620, 460, 300, 180], 0.09, 'sawtooth', 0.07, 'death', 100);
    } else if (e.type === 'wall') {
      sess.shrinkFx.set(e.y * g.width + e.x, now);
      VFX.wallLand(e.x, e.y, now);
      if (!fast) { sfxTone([70], 0.14, 'sine', 0.3, 'wall', 120); sfxNoise(0.25, 300, 0.25, 'wallN', 120); }
    } else if (e.type === 'detonate') {
      VFX.detonate(e, now);
      if (!fast) sfxTone([1760, 1760, 2349], 0.035, 'square', 0.07, 'deto', 60);
    } else if (e.type === 'shield') {
      VFX.shieldBreak(e, now);
      if (!calm) feed(`🛡️ <b style="color:${SEAT_COLORS[e.id]}">${esc(S.names[e.id] || '?')}</b> 用护盾挡下一次`);
      if (!fast) { sfxTone([2093, 1568, 1046], 0.05, 'triangle', 0.1, 'shield', 60); sfxNoise(0.22, 5200, 0.16, 'shieldN', 60); }
    } else if (e.type === 'kick') {
      VFX.kick(e.x, e.y, e.dir, now);
      if (!fast) sfxTone([240, 520], 0.05, 'square', 0.07, 'kick', 60);
    } else if (e.type === 'airdropWarn') {
      if (!calm) announce(`📦 空投：${itemLabel(e.item)}`, 'drop', 1300);
      feed(`📦 空投 ${itemLabel(e.item)} 3 秒后落到 (${e.x}, ${e.y})`);
      if (!fast) sfxTone([520, 660, 780, 1040], 0.08, 'triangle', 0.06, 'dropW', 0);
    } else if (e.type === 'airdrop') {
      VFX.airdrop(e.x, e.y, e.item, now);
      if (!fast) sfxTone([1040, 780, 520, 260], 0.06, 'sine', 0.08, 'drop', 0);
    } else if (e.type === 'rain') {
      VFX.rain(e.x, e.y, now);
      if (!fast) sfxTone([1400, 1100, 800, 560], 0.06, 'sine', 0.05, 'rain', 80);
    }
  }
  if (deaths.length) onDeaths(sess, deaths, now, fast, calm);
  if (!calm) {
    if (g.tick === RULES.suddenDeathTick - TPS * 5) announce('5 秒后缩圈', 'warn', 1400);
    if (g.tick === RULES.suddenDeathTick) { announce('缩圈开始！', 'warn', 1500); fx.pulse = 1; sfxTone([440, 330, 440, 330], 0.12, 'square', 0.06, 'siren', 0); }
    if (g.tick === shrinkEndTick(g) + RULES.rainEvery) { announce('决战区 · 炸弹雨！', 'warn', 1600); fx.pulse = 1; sfxTone([660, 440, 660, 440], 0.12, 'square', 0.06, 'siren', 0); }
  }
  renderCards();
  renderStatus();
}

// 有人出局：击杀播报、首杀 / 双杀、慢动作
function onDeaths(sess, deaths, now, fast, calm) {
  const g = sess.game, nm = (id) => `<b style="color:${SEAT_COLORS[id]}">${esc(S.names[id] || '?')}</b>`;
  const byKiller = {};
  for (const d of deaths) {
    const p = g.players.find((q) => q.id === d.id);
    if (p.deathCause === 'wall') { feed(`🧱 ${nm(d.id)} 被墙压扁`); VFX.floatText('压扁！', d.x + 0.5, d.y, '#ff8787', now, 0.5); }
    else if (p.suicide) { feed(`💥 ${nm(d.id)} 把自己炸飞了`); VFX.floatText('自爆！', d.x + 0.5, d.y, '#ffa94d', now, 0.5); }
    else if (p.killedBy == null || p.killedBy < 0) { feed(`☄️ ${nm(d.id)} 被炸弹雨炸飞`); VFX.floatText('炸飞！', d.x + 0.5, d.y, '#ff8787', now, 0.5); }
    else {
      feed(`${nm(p.killedBy)} 💣 ${nm(d.id)}`);
      VFX.floatText('击杀！', d.x + 0.5, d.y, SEAT_COLORS[p.killedBy], now, 0.5);
      (byKiller[p.killedBy] = byKiller[p.killedBy] || []).push(d.id);
    }
  }
  if (!calm) {
    const multi = Object.entries(byKiller).find(([, v]) => v.length >= 2);
    if (multi) announce(`${S.names[multi[0]]} ${multi[1].length >= 3 ? '三杀' : '双杀'}！`, 'kill', 1500);
    else if (!sess.firstBlood && Object.keys(byKiller).length) announce(`首杀 · ${S.names[Object.keys(byKiller)[0]]}`, 'kill', 1400);
  }
  if (Object.keys(byKiller).length) sess.firstBlood = true;
  // 还剩几个人：剩两人时特别提示；只剩一人引擎当回合就判结束，由 onOver 播报
  const left = g.players.filter((p) => p.alive).length;
  if (!g.over && left >= 2 && g.players.length > 2) feed(left === 2 ? '⚔️ <b>最后两人！</b>' : `还剩 <b>${left}</b> 人`);
  if (!g.over && left === 2 && g.players.length > 2 && !calm) setTimeout(() => { if (S === sess && !g.over) announce('最后两人！', 'warn', 1300); }, 900);
  if (!fast) slowMo(g.over ? 0.22 : 0.3, g.over ? 1300 : 750);
}

let slowUntil = 0;
function slowMo(scale, ms) { timeScale = Math.min(timeScale, scale); slowUntil = performance.now() + ms; }

function onOver(sess) {
  syncButtons();
  if (sess.mode === 'live') { sess.replay = sess.log; sess.total = sess.game.tick; }
  if (sess.mode === 'replay') syncScrub();
  const g = sess.game, fast = speed >= 16;
  sess.overAt = clock;
  if (g.winner != null) {
    sfxTone([523, 659, 784, 1046, 784, 1046], 0.11, 'square', 0.07, 'win', 0);
    const w = g.players.find((p) => p.id === g.winner);
    if (!fast) {
      sess.cam = { t0: clock, x: w.x, y: w.y };
      announce(`${S.names[g.winner]} 获胜！`, 'win', 2200);
      if (g.tiebreak) feed(`⚖️ 最后同归于尽，按击杀 / 道具数判 <b style="color:${SEAT_COLORS[g.winner]}">${esc(S.names[g.winner])}</b> 胜`);
      VFX.confetti(w.x + 0.5, w.y + 0.3, clock + 300, 70);
      for (let k = 0; k < 6; k++) setTimeout(() => {
        if (S !== sess) return;
        VFX.firework(2 + Math.random() * (g.width - 4), 1.5 + Math.random() * (g.height - 5), clock, [SEAT_COLORS[g.winner], '#ffffff', '#ffd43b']);
        sfxNoise(0.18, 1800, 0.12, 'pop', 40);
      }, 500 + k * 280);
    }
  } else if (!fast) announce('平局', 'warn', 1600);
  if (CLEAN) { sess.overTimer = setTimeout(() => { if (S === sess) startDemo(); }, 3200); return; }
  sess.overTimer = setTimeout(() => { if (S === sess) showOverlay('over'); }, fast ? 0 : 1800);
}

// ---------------- 播报、击杀栏 ----------------
function announce(text, cls = '', ms = 1200) {
  const el = $('#announce'), d = document.createElement('div');
  d.className = 'ann ' + cls; d.textContent = text; d.style.animationDuration = ms + 'ms';
  while (el.children.length > 1) el.firstChild.remove();
  el.appendChild(d);
  setTimeout(() => d.remove(), ms);
}
function feed(html) {
  const el = $('#feed'), d = document.createElement('div');
  d.className = 'kf'; d.innerHTML = html;
  el.prepend(d);
  while (el.children.length > 5) el.lastChild.remove();
  setTimeout(() => d.classList.add('out'), 6000);
  setTimeout(() => d.remove(), 6600);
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
  S.game = g; S.anims = {}; S.fx = createFx(); S.shrinkFx = new Map(); S.busy = false; S.cam = null; S.overAt = null;
  clearTimeout(S.overTimer);
  for (let k = 0; k < g.shrinkDone; k++) for (const i of g.shrink[k]) S.shrinkFx.set(i, -1e9);
  VFX.reset();
  hideOverlay();
  renderCards(); renderStatus(); syncScrub(); syncButtons();
  if (!S.paused) run();
}

// ---------------- 画面 ----------------
let cssW = 0, cssH = 0;
function resize() {
  const wrap = $('#board-wrap'), r = wrap.getBoundingClientRect();
  if (R3) {
    cssW = Math.floor(r.width); cssH = Math.floor(r.height);
    canvas3d.style.width = cssW + 'px'; canvas3d.style.height = cssH + 'px';
    R3.resize(cssW, cssH);
    return;
  }
  const W = RULES.width, H = RULES.height + 0.25;
  tile = Math.max(14, Math.floor(Math.min(r.width / W, r.height / H)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cssW = tile * W; cssH = Math.round(tile * H);
  canvas.style.width = cssW + 'px'; canvas.style.height = cssH + 'px';
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
new ResizeObserver(resize).observe($('#board-wrap'));

let lastTip = 0;
function frame() {
  requestAnimationFrame(frame);
  const rt = performance.now(), dt = lastFrame ? Math.min(100, rt - lastFrame) : 16;
  lastFrame = rt;
  if (rt > slowUntil && timeScale < 1) timeScale = Math.min(1, timeScale + dt / 350);
  clock += dt * timeScale;
  if (!S) return;
  const now = clock, g = S.game;
  if (!R3) {
    ctx.fillStyle = '#0d1016';
    ctx.fillRect(0, 0, cssW, cssH);
    updateFx(S.fx, now);
  }
  let warn = null;
  const sd = g.tick - RULES.suddenDeathTick + RULES.suddenDeathEvery;
  if (sd >= 0 || RULES.suddenDeathTick - g.tick < TPS * 3) {
    const k = g.shrinkDone, nextTick = RULES.suddenDeathTick + k * RULES.suddenDeathEvery;
    if (k < g.shrink.length && nextTick - g.tick <= RULES.suddenDeathEvery * 2) warn = g.shrink[k];
  }
  let cam = null;
  if (S.cam) { const k = Math.min(1, (now - S.cam.t0) / 900); const e = 1 - (1 - k) ** 3; cam = { x: S.cam.x, y: S.cam.y, k: e, z: 1 + 0.4 * e }; }
  const v = {
    tile, ox: 0, oy: tile * 0.25, now, anims: S.anims, fx: S.fx, shrinkFx: S.shrinkFx, warn,
    danger: showDanger && g.bombs.length && !g.over ? dangerMap(g) : null,
    overAt: S.overAt, hover: cam ? null : S.hover, focus: S.focus, names: S.names, winner: g.over ? g.winner : null, cam, cw: cssW, ch: cssH,
  };
  if (R3) {
    R3.render(g, v);
    $('#flash3').style.opacity = Math.min(0.85, R3.fx.flash).toFixed(3);
    $('#ov3').classList.toggle('sd', g.tick >= RULES.suddenDeathTick - RULES.suddenDeathEvery && !g.over);
    $('#ov3').style.setProperty('--pulse', R3.fx.pulse.toFixed(3));
  } else drawBoard(ctx, g, v);
  if (S.hover && rt - lastTip > 120) { lastTip = rt; renderTip(); }
}

// ---------------- 鼠标：悬停看格子，点一下放礼花 ----------------
function cellAt(e) {
  if (R3) {
    const r = canvas3d.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, c = R3.pick(px, py);
    return c ? { ...c, px, py } : null;
  }
  const r = canvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) / tile), y = Math.floor((e.clientY - r.top - tile * 0.25) / tile);
  return x >= 0 && y >= 0 && x < RULES.width && y < RULES.height ? { x, y, px: e.clientX - r.left, py: e.clientY - r.top } : null;
}
// 3D 时：拖动转视角、滚轮缩放、双击复位；没拖动的点击放礼花
function bindPointer(el) {
  let drag = null;
  el.addEventListener('pointerdown', (e) => { drag = { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false }; });
  el.addEventListener('pointermove', (e) => {
    if (!S) return;
    if (drag && R3 && e.buttons) {
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 6) { drag.moved = true; el.classList.add('dragging'); }
      if (drag.moved) {
        R3.orbit(e.clientX - drag.x, e.pointerType === 'touch' ? 0 : e.clientY - drag.y);
        drag.x = e.clientX; drag.y = e.clientY;
        S.hover = null; hideTip();
        return;
      }
    }
    const c = cellAt(e);
    S.hover = c ? { x: c.x, y: c.y } : null;
    S.tipAt = c;
    if (!c) hideTip(); else renderTip();
  });
  el.addEventListener('pointerup', (e) => {
    const d = drag; drag = null; el.classList.remove('dragging');
    if (!S || (d && d.moved)) return;
    if (R3) { const c = cellAt(e); if (!c) return; VFX.firework(c.x + 0.5, c.y + 0.5, clock); }
    else { const r = canvas.getBoundingClientRect(); VFX.firework((e.clientX - r.left) / tile, (e.clientY - r.top) / tile - 0.25, clock); }
    sfxNoise(0.16, 1600 + Math.random() * 800, 0.14, 'pop', 30);
    sfxTone([1200 + Math.random() * 400], 0.05, 'sine', 0.04, 'popT', 30);
  });
  el.addEventListener('pointerleave', () => { drag = null; el.classList.remove('dragging'); if (S) S.hover = null; hideTip(); });
  el.addEventListener('wheel', (e) => { if (!R3) return; e.preventDefault(); R3.zoomBy(e.deltaY > 0 ? 1.07 : 0.935); }, { passive: false });
  el.addEventListener('dblclick', () => { if (R3) R3.resetView(); });
}
function hideTip() { const t = $('#tip'); if (t) t.hidden = true; }
function renderTip() {
  const c = S && S.tipAt, el = $('#tip');
  if (!c || !S.hover) { hideTip(); return; }
  const g = S.game, W = g.width, i = c.y * W + c.x, lines = [];
  const t = g.tiles[i];
  const nm = (id) => `<b style="color:${SEAT_COLORS[id]}">${esc(S.names[id] || '?')}</b>`;
  if (t === 1) lines.push(S.shrinkFx.has(i) ? '🧱 缩圈落下的墙' : '🧱 墙（炸不动）');
  else if (t === 2) lines.push('📦 箱子 · 炸开可能掉道具');
  for (const p of g.players) if (p.alive && p.x === c.x && p.y === c.y) lines.push(`${nm(p.id)}　💣${p.bombLimit - p.bombsPlaced}/${p.bombLimit} 🔥${p.range} 👟${p.speed}${p.kick ? ' 🦶踢脚' : ''}${p.pierce ? ' ⚡穿透' : ''}${p.shield ? ' 🛡️护盾' : ''}${p.remote ? ' 📡遥控' : ''}${p.guard ? ` · 不怕火还剩 ${p.guard} 回合` : ''} · 击杀 ${p.kills}`);
  const b = g.bombs.find((q) => q.x === c.x && q.y === c.y);
  if (b) lines.push(`💣 ${b.owner < 0 ? '☄️ 炸弹雨' : nm(b.owner) + ' 的炸弹'} · <b>${b.timer}</b> 回合后爆 · 火力 ${b.range}${b.pierce ? ' · ⚡穿透' : ''}${b.remote ? ' · 📡遥控' : ''}${b.slide ? ' · 正在滑' : ''}`);
  if (g.airdrop && g.airdrop.x === c.x && g.airdrop.y === c.y) lines.push(`📦 空投落点：<b>${g.airdrop.tick - g.tick}</b> 回合后落下 ${itemLabel(g.airdrop.type)}`);
  if (g.items[i] && t === 0) lines.push(`✨ 道具：${itemLabel(g.items[i])}`);
  if (g.flames[i] > 0) lines.push('🔥 正在燃烧，站上去就出局');
  else if (t !== 1 && g.bombs.length) {
    const d = dangerMap(g)[i];
    if (d !== Infinity) lines.push(`<span style="color:#ffa94d">⚠ ${d} 回合后会被炸到</span>`);
  }
  if (t !== 1) {
    const k = g.shrink.findIndex((grp) => grp.includes(i));
    if (k >= g.shrinkDone && k >= 0) lines.push(`<span style="color:var(--faint)">第 ${RULES.suddenDeathTick + k * RULES.suddenDeathEvery} 回合这里落墙</span>`);
  }
  if (!lines.length) lines.push('空地');
  el.innerHTML = `<div class="tip-h">(${c.x}, ${c.y})</div>` + lines.map((l) => `<div>${l}</div>`).join('');
  el.hidden = false;
  const bw = cssW, tw = el.offsetWidth, th = el.offsetHeight;
  el.style.left = Math.min(bw - tw - 6, c.px + 16) + 'px';
  el.style.top = (c.py + 18 + th > cssH ? c.py - th - 12 : c.py + 18) + 'px';
}
$('#cards').addEventListener('mouseover', (e) => { const c = e.target.closest('.pcard'); if (S && c) S.focus = Number(c.dataset.seat); });
$('#cards').addEventListener('mouseleave', () => { if (S) S.focus = null; });

function renderCards() {
  const el = $('#cards');
  if (!S) { el.innerHTML = ''; return; }
  const g = S.game;
  el.innerHTML = [0, 1, 2, 3].map((s) => {
    const p = g.players.find((q) => q.id === s), name = S.names[s];
    if (!p) return `<div class="pcard empty" data-seat="${s}"><span class="dot" style="background:${SEAT_COLORS[s]}"></span><div class="who"><div class="nm">空位</div><div class="st">—</div></div></div>`;
    let st;
    if (p.alive) st = `💣 ${p.bombLimit}　🔥 ${p.range}　👟 ${p.speed}`;
    else if (p.deathCause === 'wall') st = `出局 · 被墙压扁`;
    else if (p.suicide) st = `出局 · 自爆`;
    else if (p.killedBy == null || p.killedBy < 0) st = `出局 · 被炸弹雨炸飞`;
    else st = `出局 · 被 ${esc(S.names[p.killedBy] || '?')} 炸`;
    const crown = g.over && g.winner === s ? '🏆 ' : '';
    return `<div class="pcard${p.alive ? '' : ' dead'}${crown ? ' win' : ''}" data-seat="${s}" style="--seat:${SEAT_COLORS[s]}"><span class="dot" style="background:${SEAT_COLORS[s]}"></span>
      <div class="who"><div class="nm">${crown}${esc(name)}${p.alive && p.kick ? ' <span class="perk" title="踢脚">🦶</span>' : ''}${p.alive && p.pierce ? ' <span class="perk" title="穿透火">⚡</span>' : ''}${p.alive && p.shield ? ' <span class="perk" title="护盾">🛡️</span>' : ''}${p.alive && p.remote ? ' <span class="perk" title="遥控引爆">📡</span>' : ''}</div><div class="st">${st}</div></div>
      <div class="kills">击杀 ${p.kills}</div></div>`;
  }).join('');
}

function renderStatus() {
  if (!S) return;
  const g = S.game;
  $('#st-map').innerHTML = g.mapName ? `地图 <b>${esc(g.mapName)}</b>` : '';
  $('#st-tick').innerHTML = `第 <b>${g.tick}</b> 回合`;
  const left = RULES.suddenDeathTick - g.tick;
  const sec = Math.ceil(left / TPS);
  $('#st-sd').innerHTML = left > 0 ? `缩圈倒计时 <b>${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}</b>`
    : g.tick <= shrinkEndTick(g) ? `<span class="sd">缩圈中</span>` : `<span class="sd">决战区 · 炸弹雨</span>`;
}

function showOverlay(kind, msg) {
  const ov = $('#overlay'), card = $('#overlay-card');
  ov.classList.toggle('low', kind === 'over');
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
    const how = w == null ? (g.tick >= RULES.maxTicks ? '打到回合上限，击杀和道具都一样' : '最后几个人同归于尽，击杀和道具数也一样')
      : g.tiebreak ? `第 ${g.tick} 回合最后几人同归于尽，按击杀 / 道具数判胜` : `坚持到第 ${g.tick} 回合`;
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
    bots.map((b) => `<option value="b:${esc(b.key)}">${esc(b.name)}${b.builtin ? `（${esc(botTag(b))}）` : b.author ? ' · ' + esc(b.author) : ''}</option>`).join('');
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
function startDemo(seed) {
  // 看 AI 对打：你加的 bot 优先，其余用两个冠军 bot 和两个示例 bot 补满，座位随机
  const pool = [...bots.filter((b) => !b.builtin), ...bots.filter(isChamp), ...bots.filter((b) => b.builtin && !isChamp(b) && b.key !== 'builtin:wanderer')];
  const pick = [0, 1, 2, 3].map((k) => pool[k % pool.length].key);
  for (let k = 3; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [pick[k], pick[j]] = [pick[j], pick[k]]; }
  seatSel.forEach((sel, s) => { sel.value = 'b:' + pick[s]; });
  $('#seed').value = typeof seed === 'string' && seed ? seed : randomSeed();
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
$('#btn-danger').addEventListener('click', () => { showDanger = !showDanger; $('#btn-danger').textContent = `预警：${showDanger ? '开' : '关'}`; });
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
    <span class="nm"><b>${esc(b.name)}</b><span>${esc(botTag(b))}</span></span></label>`).join('');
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
  $('#bot-list').innerHTML = bots.map((b) => `<div class="botrow"><span class="nm"><b>${esc(b.name)}</b><span>${isChamp(b) ? esc(b.author) : b.builtin ? '' : esc(b.author)}</span></span>
    ${b.builtin ? `<span class="tag">${isChamp(b) ? '冠军' : '示例'}</span>` : `<button class="btn small" data-del="${esc(b.key)}">删除</button>`}</div>`).join('');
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
// 试跑：自测工具包（src/kit.js），和命令行 node tools/selftest.mjs 是同一套
let kitReport = '';
$('#btn-kit').addEventListener('click', async () => {
  const code = stripFence($('#bot-code').value || '');
  const btn = $('#btn-kit'), msg = $('#bot-msg');
  if (!code.trim()) { msg.innerHTML = '<div class="err">先把 bot 代码粘到上面</div>'; return; }
  btn.disabled = true; $('#kit-out').hidden = true;
  // 练习赛对手和命令行 selftest 一样，只用三个示例 bot（冠军 bot 不算）
  const opponents = BUILTIN_BOTS.filter((b) => !b.key.startsWith('champ-')).map((b) => ({ code: b.code, name: (botByKey('builtin:' + b.key) || {}).name || b.key }));
  try {
    const res = await runKit((c, seed) => createBot(c, seed, { timeout: 100 }), code, {
      opponents, games: 4, ffaGames: 3,
      onProgress: (m) => { msg.innerHTML = `<div class="hint">试跑中：${esc(m)}…</div>`; },
    });
    kitReport = formatReport(res);
    const s = kitSummary(res);
    msg.innerHTML = '';
    $('#kit-sum').innerHTML = !res.load.ok ? `<div class="k bad" style="grid-column:1/-1"><b>加载失败</b><span>${esc(res.load.error)}</span></div>` : [
      [`${s.passed}/${s.total}`, '情景题', s.passed === s.total ? 'good' : 'bad'],
      [`${Math.round(s.winRate * 100)}%`, '练习赛胜率', ''],
      [s.problems ? `${s.problems} 项` : '没有', '合规问题', s.problems ? 'bad' : 'good'],
    ].map(([v, t, c]) => `<div class="k ${c}"><b>${v}</b><span>${t}</span></div>`).join('');
    $('#kit-report').textContent = kitReport;
    $('#kit-out').hidden = false;
  } catch (err) {
    msg.innerHTML = `<div class="err">试跑出错：${esc(err.message)}</div>`;
  } finally { btn.disabled = false; }
});
$('#btn-kit-copy').addEventListener('click', async () => {
  const m = $('#kit-copy-msg');
  try { await navigator.clipboard.writeText(kitReport); m.textContent = '已复制'; }
  catch { m.textContent = '复制不了，展开报告全文手动复制'; }
  setTimeout(() => (m.textContent = ''), 2500);
});
$('#bot-file').addEventListener('change', async (e) => {
  for (const f of e.target.files) await addFromText(await f.text(), f.name.replace(/\.(js|txt)$/i, ''));
  e.target.value = '';
});

// ---------------- 启动 ----------------
async function init3D() {
  if (params.has('2d') || !webglOK()) return;
  try {
    canvas3d = document.createElement('canvas');
    canvas3d.className = 'b3d';
    canvas.after(canvas3d);
    const r3 = new Arena3D(canvas3d, $('#ov3'));
    await r3.load();
    R3 = r3;
    canvas.hidden = true;
    document.body.classList.add('is3d');
  } catch (err) {
    console.warn('3D 画面载入失败，改用 2D', err);
    if (canvas3d) canvas3d.remove();
    canvas3d = null; R3 = null;
  }
}

async function boot() {
  if (CLEAN) document.body.classList.add('clean');
  $('#seed').value = params.get('seed') || randomSeed();
  for (const b of BUILTIN_BOTS) {
    try { await addBot(b.code, b.key, true, 'builtin:' + b.key); } catch (err) { console.warn('示例 bot 加载失败', b.key, err); }
  }
  for (const b of loadStored()) { try { await addBot(b.code, b.name || '未命名 bot'); } catch { /* 坏掉的跳过 */ } }
  buildSeats(['h0', 'b:builtin:cautious', 'b:builtin:wanderer', 'b:builtin:hunter']);
  renderBotList(); renderLeagueBots();
  await loadArt();
  await init3D();
  bindPointer(R3 ? canvas3d : canvas);
  resize();
  requestAnimationFrame(frame);
  if (CLEAN) startDemo(params.get('seed')); else preview();
  window.bombArena = { get session() { return S; }, get r3() { return R3; }, get league() { return leagueResult; }, bots, startDemo, seek, setTimeScale: (v) => { timeScale = v; slowUntil = v < 1 ? Infinity : 0; } };
}
boot();
