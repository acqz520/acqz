// 纸间农场 / farm-map.js: the 20 x 14 tile map of the game (the same layout as the flat 2D version, flat.html), its
// regions and the tile <-> world mapping of the pop-up world. Shared by the world (world.js) and the rules (game.js).
export const COLS = 20, ROWS = 14;
// one tile = 3.2 world units; the hero is 3.6 tall and ~1.5 wide, so he reads as a farmer about one tile across
export const T = 3.2, X0 = -32, Z0 = -30;
export const tileX = (tx) => X0 + (tx + 0.5) * T;           // tile centre on the page (x grows to the right)
export const tileZ = (ty) => Z0 + (ty + 0.5) * T;           // rows grow toward the camera (+z)
export const toTile = (x, z) => [Math.floor((x - X0) / T), Math.floor((z - Z0) / T)];
export const idx = (x, y) => y * COLS + x;

export const FARM = (x, y) => x >= 3 && x <= 12 && y >= 6 && y <= 11;
export const isDoor = (x, y) => x === 2 && y === 3;
export const isShop = (x, y) => x >= 14 && x <= 17 && y >= 1 && y <= 2;
export const isBox = (x, y) => x === 6 && y === 3;
export const isScare = (x, y) => x === 13 && y === 8;
// the pond: an ellipse in tile units (centre 16.6, 10.6; radii 2.4 x 1.9), as in the flat version
export const POND = { cx: 16.6, cy: 10.6, rx: 2.4, ry: 1.9 };
export const POND_W = { x: X0 + POND.cx * T, z: Z0 + POND.cy * T, rx: POND.rx * T, rz: POND.ry * T };

// 0 grass, 1 path, 2 water, 3 blocked (border, house, shop, box, scarecrow)
export const MAP = new Uint8Array(COLS * ROWS);
for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
  let v = 0; const dx = (x + 0.5 - POND.cx) / POND.rx, dy = (y + 0.5 - POND.cy) / POND.ry;
  if (y === 0 || y === ROWS - 1 || x === 0 || x === COLS - 1 || (x >= 1 && x <= 4 && y >= 1 && y <= 3) || isShop(x, y) || isBox(x, y) || isScare(x, y)) v = 3;
  else if (y === 4 || (x === 15 && y >= 5 && y <= 8)) v = 1;
  else if (dx * dx + dy * dy < 1) v = 2;
  MAP[idx(x, y)] = v;
}

// the stream (小溪): a centreline in tile units from the north woods, under the stone bridge on row 4, into the pond.
// Printed into the page (world.js); the tiles it runs through are water (2) in the map, so the can fills there too
const STREAM_T = [[12.6, -7], [12.9, -3.5], [13.25, -0.6], [13.3, 1.4], [13.35, 3.0], [13.4, 4.5], [13.65, 5.5], [14.3, 6.35], [14.65, 7.4], [14.6, 8.5], [14.95, 9.5], [15.5, 10.4]];
function catmull(pts, n) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3))); }
  }
  out.push(pts[pts.length - 1]); return out;
}
export const STREAM = catmull(STREAM_T.map(([x, y]) => [X0 + x * T, Z0 + y * T]), 6);
export const STREAM_HALF = 1.25;                              // half the water's width (the bank is printed past it)
export function streamDist(x, z) {
  let best = Infinity;
  for (let i = 0; i < STREAM.length - 1; i++) {
    const [ax, az] = STREAM[i], [bx, bz] = STREAM[i + 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
export const inStream = (x, z) => streamDist(x, z) < STREAM_HALF;
// the stone bridge carries the row-4 path over the stream: its centre on the stream, its axis on the row's centre line
const zRow4 = Z0 + 4.5 * T;
export const BRIDGE = (() => { for (let i = 0; i < STREAM.length - 1; i++) { const [ax, az] = STREAM[i], [bx, bz] = STREAM[i + 1]; if ((az - zRow4) * (bz - zRow4) <= 0) return { x: ax + (bx - ax) * (zRow4 - az) / (bz - az || 1), z: zRow4, span: 6.4, width: 3.0 }; } return { x: 11, z: zRow4, span: 6.4, width: 3 }; })();
for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) if (MAP[idx(x, y)] === 0 && streamDist(X0 + (x + 0.5) * T, Z0 + (y + 0.5) * T) < 1.75) MAP[idx(x, y)] = 2;
// the cottage you walk into: front wall on the line between rows 3 and 4 (its door on tile 2,3), back wall on row 1;
// the tiles stay blocked in the map (the rules never route through it), the walk field opens its floor (world.js)
export const HOUSE_BOX = { cx: X0 + 3 * T, zf: Z0 + 4 * T - 0.5, w: 12, d: 8.6, wallH: 4.4, roofH: 3.0, doorX: X0 + 2.5 * T, doorW: 2.4 };

export const inMap = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const walkable = (x, y) => inMap(x, y) && MAP[idx(x, y)] < 2;
export const DIRS = [[0, 1], [-1, 0], [1, 0], [0, -1]];      // 0 down (+z, toward the camera), 1 left, 2 right, 3 up
export const HOME = [2, 4];                                  // where the farmer wakes up: in front of the door
