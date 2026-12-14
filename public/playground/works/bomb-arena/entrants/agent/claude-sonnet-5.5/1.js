const BOT = { name: '时空躲弹手', author: 'Claude Sonnet' };

// 策略：时间展开搜索（位置x冷却x回合）找出"保证活下来"的首步动作；
// 在安全的前提下放炸弹炸箱子/对手，否则朝道具、箱子、对手移动；后期往中央聚。
const H = 30;
const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];

function decide(state) {
  const T0 = Date.now();
  const W = state.width, HH = state.height;
  const me = state.players.find((p) => p.id === state.me);
  if (!me || !me.alive) return 'stay';
  const grid = state.grid;
  const idx = (x, y) => y * W + x;
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < HH;
  const enemies = state.players.filter((p) => p.alive && p.id !== me.id);

  function dangerTable(bombs) {
    const n = bombs.length;
    const e = bombs.map((b) => b.timer);
    const cells = new Array(n);
    const hit = new Array(n);
    const bombAt = new Map();
    bombs.forEach((b, i) => bombAt.set(idx(b.x, b.y), i));
    for (let i = 0; i < n; i++) {
      const b = bombs[i];
      const cs = [idx(b.x, b.y)];
      const hs = [];
      for (const [, dx, dy] of DIRS) {
        for (let k = 1; k <= b.range; k++) {
          const x = b.x + dx * k, y = b.y + dy * k;
          if (!inb(x, y)) break;
          const c = grid[y][x];
          if (c === '#') break;
          cs.push(idx(x, y));
          if (c === '+') { if (b.pierce) continue; break; }
          const j = bombAt.get(idx(x, y));
          if (j !== undefined) { hs.push(j); break; }
        }
      }
      cells[i] = cs; hit[i] = hs;
    }
    for (let it = 0; it < n + 1; it++) {
      let ch = false;
      for (let i = 0; i < n; i++) for (const j of hit[i]) if (e[i] < e[j]) { e[j] = e[i]; ch = true; }
      if (!ch) break;
    }
    const dang = [];
    for (let t = 0; t <= H + 1; t++) dang.push(new Uint8Array(W * HH));
    for (let i = 0; i < n; i++) {
      for (let t = Math.max(1, e[i]); t <= Math.min(e[i] + 4, H + 1); t++) for (const c of cells[i]) dang[t][c] = 1;
    }
    for (const f of state.flames) for (let t = 1; t <= Math.min(f.timer, H + 1); t++) dang[t][idx(f.x, f.y)] = 1;
    if (state.suddenDeath && state.suddenDeath.next) {
      for (const s of state.suddenDeath.next) for (let t = Math.max(1, s.in); t <= H + 1; t++) dang[t][idx(s.x, s.y)] = 1;
    }
    return { dang, e };
  }

  function passableFn(bombs) {
    const bset = new Set(bombs.map((b) => idx(b.x, b.y)));
    return (x, y) => inb(x, y) && grid[y][x] === '.' && !bset.has(idx(x, y));
  }

  // 返回能存活的首步动作掩码；bit0=stay, bit1..4=四方向
  function search(bombs, forceStay) {
    const { dang } = dangerTable(bombs);
    const pass = passableFn(bombs);
    let cur = new Map();
    cur.set(idx(me.x, me.y) * 4 + Math.min(3, me.cooldown), 0);
    for (let t = 1; t <= H; t++) {
      const nxt = new Map();
      for (const [key, mask] of cur) {
        const cd = key & 3, c = key >> 2;
        const x = c % W, y = (c / W) | 0;
        const opts = [[0, x, y, Math.max(0, cd - 1)]];
        if (cd === 0 && !(forceStay && t === 1)) {
          for (let d = 0; d < 4; d++) {
            const nx = x + DIRS[d][1], ny = y + DIRS[d][2];
            if (pass(nx, ny)) opts.push([d + 1, nx, ny, me.moveInterval - 1]);
          }
        }
        for (const [a, nx, ny, ncd] of opts) {
          if (dang[t][idx(nx, ny)]) continue;
          const m = t === 1 ? (1 << a) : mask;
          const k = idx(nx, ny) * 4 + Math.min(3, ncd);
          nxt.set(k, (nxt.get(k) || 0) | m);
        }
      }
      cur = nxt;
      if (cur.size === 0) return 0;
    }
    let all = 0;
    for (const m of cur.values()) all |= m;
    return all;
  }

  const bombs = state.bombs;
  const safeMask = search(bombs, false);
  const pass0 = passableFn(bombs);

  // 放炸弹评估
  const canBomb = me.bombsPlaced < me.bombLimit && !bombs.some((b) => b.x === me.x && b.y === me.y);
  if (canBomb && Date.now() - T0 < 15 && state.bombs.length < 9) {
    let gain = 0;
    const flame = new Set([idx(me.x, me.y)]);
    for (const [, dx, dy] of DIRS) {
      for (let k = 1; k <= me.range; k++) {
        const x = me.x + dx * k, y = me.y + dy * k;
        if (!inb(x, y)) break;
        const c = grid[y][x];
        if (c === '#') break;
        flame.add(idx(x, y));
        if (c === '+') { if (state.tick < 470) gain += 1; if (me.pierce) continue; break; }
        if (bombs.some((b) => b.x === x && b.y === y)) break;
      }
    }
    for (const en of enemies) {
      if (flame.has(idx(en.x, en.y))) gain += 6;
      else if (state.tick < 470 && Math.abs(en.x - me.x) + Math.abs(en.y - me.y) <= 2) gain += 1;
    }
    if (gain > 0) {
      const nb = bombs.concat([{ x: me.x, y: me.y, owner: me.id, timer: 24, range: me.range, pierce: me.pierce, slide: null }]);
      if (search(nb, true) & 1) return 'bomb';
    }
  }

  if (safeMask === 0) {
    // 无解：挑当前最不危险的走法
    const { dang } = dangerTable(bombs);
    const cand = [];
    if (!dang[1][idx(me.x, me.y)]) cand.push('stay');
    if (me.cooldown === 0) for (const [n, dx, dy] of DIRS) if (pass0(me.x + dx, me.y + dy) && !dang[1][idx(me.x + dx, me.y + dy)]) cand.push(n);
    return cand.length ? cand[Math.floor(Math.random() * cand.length)] : 'stay';
  }

  // 目标距离图（多源 Dijkstra，源带初始偏移）
  const INF = 1e9;
  const dist = new Array(W * HH).fill(INF);
  const late = state.tick >= 430;
  const src = [];
  if (late) {
    for (let y = 5; y <= 7; y++) for (let x = 5; x <= 9; x++) if (grid[y][x] === '.') src.push([idx(x, y), 0]);
  } else {
    for (const it of state.items) src.push([idx(it.x, it.y), it.type === 'fire' ? 1 : 0]);
    const ad = state.airdrop && state.airdrop.next;
    if (ad && ad.in <= 14) src.push([idx(ad.x, ad.y), 1]);
    for (let y = 1; y < HH - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (grid[y][x] !== '.') continue;
      if (DIRS.some(([, dx, dy]) => inb(x + dx, y + dy) && grid[y + dy][x + dx] === '+')) src.push([idx(x, y), 4]);
    }
    for (const en of enemies) src.push([idx(en.x, en.y), 7]);
  }
  for (const [c, d] of src) if (d < dist[c]) dist[c] = d;
  const done = new Uint8Array(W * HH);
  for (;;) {
    let best = -1, bd = INF;
    for (let c = 0; c < W * HH; c++) if (!done[c] && dist[c] < bd) { bd = dist[c]; best = c; }
    if (best < 0) break;
    done[best] = 1;
    const x = best % W, y = (best / W) | 0;
    for (const [, dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!inb(nx, ny) || grid[ny][nx] !== '.') continue;
      const nc = idx(nx, ny);
      if (bd + 1 < dist[nc]) dist[nc] = bd + 1;
    }
  }

  let bestA = 'stay', bestS = INF;
  const here = dist[idx(me.x, me.y)];
  // stay 的得分略差，避免无谓发呆；原地已是目标则留
  if (safeMask & 1) bestS = here + 0.5;
  if (me.cooldown === 0) {
    DIRS.forEach(([n, dx, dy], d) => {
      if (!(safeMask & (1 << (d + 1)))) return;
      const nx = me.x + dx, ny = me.y + dy;
      if (!pass0(nx, ny)) return;
      const s = dist[idx(nx, ny)] + Math.random() * 0.1;
      if (s < bestS) { bestS = s; bestA = n; }
    });
  }
  if (bestS >= INF && !(safeMask & 1)) {
    for (const [n] of DIRS.map((d, i) => [d[0], i])) { /* noop */ }
    for (let d = 0; d < 4; d++) if (safeMask & (1 << (d + 1))) return DIRS[d][0];
  }
  return bestA;
}
