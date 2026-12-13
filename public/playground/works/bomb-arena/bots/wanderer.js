// 随机漫步（示例 bot）：到处乱走，挨着箱子时偶尔放炸弹；只会躲开眼前的火线，不算连锁、不算冷却。最弱的基准线。
const BOT = { name: '随机漫步', author: '示例' };

const MOVES = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];

// 这一格会不会被现有的炸弹或火焰扫到（不算箱子挡火之外的细节）
function threatened(s, x, y) {
  if (s.flames.some((f) => f.x === x && f.y === y)) return true;
  return s.bombs.some((b) => {
    if (b.x === x && b.y === y) return true;
    if (b.x !== x && b.y !== y) return false;
    const d = Math.abs(b.x - x) + Math.abs(b.y - y);
    if (d > b.range) return false;
    const dx = Math.sign(x - b.x), dy = Math.sign(y - b.y);
    for (let k = 1; k < d; k++) if (s.grid[b.y + dy * k][b.x + dx * k] !== '.') return false;
    return true;
  });
}

function decide(s) {
  const me = s.players.find((p) => p.id === s.me);
  const open = (x, y) => s.grid[y][x] === '.' && !s.bombs.some((b) => b.x === x && b.y === y);
  const moves = MOVES.filter(([, dx, dy]) => open(me.x + dx, me.y + dy));
  const safeMoves = moves.filter(([, dx, dy]) => !threatened(s, me.x + dx, me.y + dy));
  if (threatened(s, me.x, me.y)) {
    const pick = safeMoves.length ? safeMoves : moves;
    return pick.length ? pick[Math.floor(Math.random() * pick.length)][0] : 'stay';
  }
  const nearBox = MOVES.some(([, dx, dy]) => s.grid[me.y + dy][me.x + dx] === '+');
  if (nearBox && me.bombsPlaced < me.bombLimit && moves.length && Math.random() < 0.15) return 'bomb';
  if (!safeMoves.length || Math.random() < 0.3) return 'stay';
  return safeMoves[Math.floor(Math.random() * safeMoves.length)][0];
}
