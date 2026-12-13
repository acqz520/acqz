// 炸弹擂台 · 赛程和排行榜（网页和 Node 擂台共用）
import { SEAT_ORDER, mulberry32, hashSeed } from './engine.js';

// 排赛程。n 个 bot，返回 [{ seed, seats: [bot 序号或 null ×4] }]
// 1v1：每两个 bot 打 games 局，每张地图两边各坐一次对角（换边消除出生点差异），所有对子用同一组地图。
// ffa：四人混战打 games 轮；不超过 4 个 bot 就全员上场、轮换座位，多于 4 个每轮随机分组。
export function schedule(n, { mode = '1v1', games = 10, seed = 'league' } = {}) {
  const out = [];
  if (n < 2) return out;
  if (mode === '1v1') {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        for (let g = 0; g < games; g++) {
          const seats = [null, null, null, null];
          const [a, b] = g % 2 === 0 ? [i, j] : [j, i];
          seats[0] = a; seats[3] = b;
          out.push({ seed: `${seed}:${g >> 1}`, seats });
        }
      }
    }
    return out;
  }
  for (let g = 0; g < games; g++) {
    const ids = [...Array(n).keys()];
    let groups;
    if (n <= 4) {
      groups = [ids.map((_, k) => ids[(k + g) % n])];
    } else {
      const rng = mulberry32(hashSeed(`${seed}:groups:${g}`));
      for (let k = ids.length - 1; k > 0; k--) { const r = Math.floor(rng() * (k + 1)); [ids[k], ids[r]] = [ids[r], ids[k]]; }
      groups = [];
      for (let k = 0; k < ids.length; k += 4) groups.push(ids.slice(k, k + 4));
      const last = groups[groups.length - 1];
      if (last.length === 1) last.unshift(groups[groups.length - 2].pop());
    }
    groups.forEach((grp, gi) => {
      const seats = [null, null, null, null];
      grp.forEach((bot, k) => { seats[SEAT_ORDER[k]] = bot; });
      out.push({ seed: `${seed}:${g}:${gi}`, seats });
    });
  }
  return out;
}

// 汇总成排行榜。matches 里每局要有 seats、ranks（{座位: 名次}），可选 kills、suicide、errors、timeouts、deathTick、ticks。
// 评分：把每局的名次拆成两两胜负（名次高的赢，并列算平），用 Bradley–Terry 拟合，换算成 Elo 尺度（平均 1500）。
export function tally(bots, matches) {
  const n = bots.length;
  const stat = bots.map((b, i) => ({
    index: i, name: b.name, author: b.author || '', games: 0, wins: 0, draws: 0, losses: 0,
    kills: 0, suicides: 0, errors: 0, timeouts: 0, survived: 0, placeSum: 0,
  }));
  const pw = [...Array(n)].map(() => new Array(n).fill(0));   // pw[i][j]：i 对 j 的得分（赢 1 平 0.5）
  const pn = [...Array(n)].map(() => new Array(n).fill(0));   // 交手次数
  for (const m of matches) {
    const seated = m.seats.map((b, s) => (b == null ? null : { b, s })).filter(Boolean);
    const best = Math.min(...seated.map(({ s }) => m.ranks[s]));
    const nBest = seated.filter(({ s }) => m.ranks[s] === best).length;
    for (const { b, s } of seated) {
      const st = stat[b];
      st.games++;
      const r = m.ranks[s];
      if (r === best && nBest === 1) st.wins++;
      else if (r === best) st.draws++;
      else st.losses++;
      st.placeSum += r;
      st.kills += m.kills?.[s] || 0;
      st.suicides += m.suicide?.[s] ? 1 : 0;
      st.errors += m.errors?.[s] || 0;
      st.timeouts += m.timeouts?.[s] || 0;
      st.survived += m.deathTick?.[s] ?? m.ticks ?? 0;
    }
    for (const x of seated) {
      for (const y of seated) {
        if (x.b === y.b || x.s >= y.s) continue;
        const rx = m.ranks[x.s], ry = m.ranks[y.s];
        const sx = rx < ry ? 1 : rx > ry ? 0 : 0.5;
        pw[x.b][y.b] += sx; pw[y.b][x.b] += 1 - sx;
        pn[x.b][y.b]++; pn[y.b][x.b]++;
      }
    }
  }
  // Bradley–Terry（MM 迭代），每对之间加一局虚拟平局做先验，避免全胜时发散。
  const s = new Array(n).fill(1);
  for (let it = 0; it < 500; it++) {
    let delta = 0;
    for (let i = 0; i < n; i++) {
      let w = 0, d = 0;
      for (let j = 0; j < n; j++) {
        if (i === j || pn[i][j] === 0) continue;
        w += pw[i][j] + 0.5;
        d += (pn[i][j] + 1) / (s[i] + s[j]);
      }
      if (d > 0) { const ns = w / d; delta = Math.max(delta, Math.abs(ns - s[i])); s[i] = ns; }
    }
    const gm = Math.exp(s.reduce((a, v) => a + Math.log(v), 0) / n);
    for (let i = 0; i < n; i++) s[i] /= gm;
    if (delta < 1e-9) break;
  }
  for (const st of stat) {
    const i = st.index;
    st.rating = Math.round(1500 + 400 * Math.log10(s[i]));
    st.winRate = st.games ? (st.wins + st.draws / 2) / st.games : 0;
    st.avgPlace = st.games ? st.placeSum / st.games : 0;
    st.avgSurvive = st.games ? Math.round(st.survived / st.games) : 0;
  }
  const table = [...stat].sort((a, b) => b.rating - a.rating || b.winRate - a.winRate);
  return { table, pairScore: pw, pairGames: pn };
}
