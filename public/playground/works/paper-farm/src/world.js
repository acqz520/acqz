/* 纸间农场 / world.js: the pop-up papercraft world of the farm game (three.js, built on the papercraft harness).

PAPER SPEC
BRIEF      a small Chinese farmstead (农家小院) as a pop-up book diorama: a whitewashed cottage with grey-blue tiles, red
           couplets and a red lantern, a timber seed stall (种子铺), a shipping crate (出货), a scarecrow, a pond, a
           stitched field, a stream under a stone arch bridge, a 四角亭 on the pond reached by a 九曲桥, a cottage you walk
           into (it opens like a pop-up page); four seasons, seven weathers, dawn to night; calm, handmade, a little playful. Must keep every
           rule of the flat game (flat.html). No references from the user: the spec is the target.
SUBJECT    the farmer's own field of crops that rise on hinges as they grow, framed by the cottage, the stall and the
           pond; what only this world has: 斗笠 + 蓑衣 farmer, couplets and lanterns, lotus pads, persimmon and plum trees
STOCK      cream cardstock (#f7f0e2; winter a cool #eef1f6), quiet fibre (kit default), kraft backs
PALETTE    per season (SEASONS below): ground pale & muted (spring #c4c98f, summer #a9b475, autumn #cdb175, winter snow
           #dde2e7); lead family = the farmstead: cottage plaster #efe3c8, tiles #6c7a86, couplet red #b8392c, timber
           #a8703e; accents: lantern amber #ffc45a, peach #eaa2b6 / lotus / persimmon #e06a24 / plum #c8303e; ink #3a2618;
           shadow leak warm amber #9a6234 by day, lilac-blue #6a72aa on snow, navy at night
LIGHT      key from the upper left, ~55 deg off the camera axis, 45-50 deg up (20-30 at dawn and golden hour), fill ~0.27,
           blended dawn / day / golden / dusk / night by the game clock, then toward overcast, rain, storm (+ lightning
           flashes in the key), fog (near haze + mist sheets) and snow moods by the weather; lanterns + windows at night
LENS       fov 26, pitch 48, dist 66; harness tilt-shift (band 0.3, ramp 0.3, blur 18 px@1080); low bushes and fences
           overlap the bottom edge; the camera drifts with the farmer inside a small box (camBox)
FORMAT     a live game in the browser window (any size; authored 16:9, a phone frame keeps the short side)
GROUND     one printed sheet: seasonal washes, a torn pale path along row 4 and down to the pond, a stitched meadow-soil
           field (x3-12, y6-11), a pond with a pebble bank (lotus pads / ice), a stream band from the north woods into
           the pond (flow ripples, pebble bank; frozen and snowed in winter), the cottage floor (earth, rug, cat mat),
           far crop strips beyond the woods
LAYOUT     tile T = 3.2 (map 64 x 45 units); cottage top-left, stall top-right, crate by the path, scarecrow at the field
           edge, pond bottom-right with the pavilion on its east side, the stream crossing row 4 under the bridge; ring of trees on the map border; dense woods, hill sails and far fields outside
MOTION     everything rises from the page at start (nearest first); crops rise on planting and step up through 4 stages
           (re-rise per stage), wither as a drooped card, fold down on harvest; idle sway 1-2 deg; hero puppet walks.
           The cottage is a hinged mechanism (builds.js): walking through the door folds the roof slopes and gables open
           and lays the front wall flat (springy, staggered), the camera eases into a nook, then the furniture rises
           nearest-first and the 年画 and calendar flip down onto the wall; walking out reverses it. (A deliberate,
           requested exception to look.md 12: the house does not vanish, it opens on its creases like a pop-up page.)
           A second camera nook frames the pavilion while he stands in it
LIFE       rain streaks / snowfall / petals (spring) / leaves blown by wind, cloud shadows, chimney smoke, birds,
           butterflies by day, fireflies on summer nights, mist on fog days; hens peck, a cat naps on its mat indoors,
           ducks float; rain rings on the pond and stream; an oil lamp glows in the opened cottage at night
TYPES      card (props, crops, critters, tufts), layered (bushes), stack of sails (hills), full cross (trees, pines),
           half cross (scarecrow), box fold (stall), hinged walls + gables + two-slope lid (cottage), prism (crate, kang,
           stove, cupboard, chimney), platform (table, zigzag bridge, pavilion plinth), built arch (stone bridge: ramp
           and crown decks, arched side cards, parapets), printed (field, path, pond, stream, soil patches).
           WALK (law 9): the bridge decks, zigzag decks, plinth and cottage floor are what the WalkField reads; rails,
           parapets, walls, columns, benches and furniture are walls / solids; stream and pond water block elsewhere
SOUND      off by default; the kit's paper flaps + footsteps and the old soft synth cues, under one toggle
BANNED     look.md 12; also: neon greens, white UI, a flat sprite hero, raised terrain, a colour filter for weather
QA         spring day overview, rain, storm flash, fog, winter snow, night, autumn golden hour, crop row mid-rise / settled,
           house opening mid-fold, rooms rising, interior day / night, bridge over the stream, pavilion in rain, winter
           stream frozen
*/
import * as THREE from 'three';
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { makeCard, layeredCard, paperMaterial, boxFold, prismFold } from 'papercraft/lib/paperkit-3d.js';
import { createLife } from 'papercraft/lib/paper-life.js';
import { createHarness } from './harness.js';
import { COLS, ROWS, T, X0, Z0, tileX, tileZ, toTile, idx, MAP, FARM, POND, POND_W, walkable, inMap, STREAM, STREAM_HALF, streamDist, inStream, BRIDGE, HOUSE_BOX } from './farm-map.js';
import { buildHouse, archBridge, buildPond, PAV } from './builds.js';

const D = P2.draw2;
const INK = '#3a2618';
// ---- 1. palettes, one per season (derived from the brief; nothing from the example world) ------------------------
const SEASONS = [
  { name: 'spring', ground: '#c4c98f', wash: ['#b3bd80', '#d3d4a2', '#bcc58a', '#c9c48e'], path: '#ecdfbf', field: '#c9b47e', fieldMark: '#9a8250',
    water: ['#7fb2bb', '#5c8f9b'], bank: '#e8dcbc', leak: '#94603a', stock: '#f7f0e2',
    crown: ['#eaa2b6', '#f2c6d0', '#7fa25a'], crownAcc: ['#fbe3e8', '#c75a78'], leafy: '#86a85c', pine: '#4f7a52', bush: ['#6a9a5a', '#7fa866'], bushAcc: ['#f6e08a', '#f0b8c8'],
    hill: '#9cae78', far: ['#e9cf55', '#a9c06a'], flower: ['#f0b8c8', '#f6e08a', '#c8a4d8'], tuft: '#7c9a52', rock: '#a9a08e' },
  { name: 'summer', ground: '#a9b475', wash: ['#98a865', '#b8c084', '#a2b06c', '#b0b577'], path: '#e6d7b0', field: '#c1ad76', fieldMark: '#8a7448',
    water: ['#5fa3ae', '#3f808e'], bank: '#e2d5b0', leak: '#8a5a30', stock: '#f7f0e2',
    crown: ['#4f8a3e', '#6a9e48', '#3f7034'], crownAcc: ['#f3e6c0', '#e0582e'], leafy: '#5d9244', pine: '#3f6b48', bush: ['#4e8048', '#5f9050'], bushAcc: ['#f5c842', '#e86a3a'],
    hill: '#7b9a5a', far: ['#8fb055', '#d9c060'], flower: ['#f5c842', '#e86a3a', '#f3e6c8'], tuft: '#5f8a42', rock: '#a29a86' },
  { name: 'autumn', ground: '#cdb175', wash: ['#c0a062', '#d8c08a', '#b99c5e', '#cdb27a'], path: '#efe0bc', field: '#cfae72', fieldMark: '#9a7440',
    water: ['#6a9ca8', '#4c7c88'], bank: '#eadcb8', leak: '#8e5228', stock: '#f7f0e2',
    crown: ['#d9772f', '#b8482a', '#dfa83c'], crownAcc: ['#a82c1c', '#5e6a32'], leafy: '#c8652c', pine: '#5a7a46', bush: ['#4f8a7a', '#b8632c'], bushAcc: ['#f2e3c0', '#e0a03a'],
    hill: '#b08a50', far: ['#e0b850', '#c88a40'], flower: ['#e8a030', '#d8642c', '#f2d16b'], tuft: '#a8904a', rock: '#a8987c' },
  { name: 'winter', ground: '#dde2e7', wash: ['#d0d7df', '#e8ecf0', '#c7cfda', '#dfe4ea'], path: '#cbc5ba', field: '#d6d8da', fieldMark: '#a8acb4',
    water: ['#b9d3df', '#9cbfd2'], bank: '#e6e8ea', leak: '#6a72aa', stock: '#eef1f6',
    crown: ['#7a5a46', '#c8303e', '#e8edf2'], crownAcc: ['#c8303e', '#f4f6f8'], leafy: '#7a6a5a', pine: '#3f6252', bush: ['#5d7f72', '#6f8a7c'], bushAcc: ['#c8303e', '#f4f6f8'],
    hill: '#b6c2ce', far: ['#e4e8ec', '#cfd6de'], flower: ['#c8303e'], tuft: '#a89a78', rock: '#9a9aa4' },
];
const HOUSE = { wall: '#efe3c8', wall2: '#e2d2b2', stone: '#a8a294', tile: '#6c7a86', tile2: '#58656f', tile3: '#7f8c96', door: '#9a3a2a', red: '#b8392c', gold: '#e8b84a', wood: '#7a4a2c', glass: '#ffc45a' };
const TIMBER = { wall: '#a8703e', wall2: '#8e5a30', roof: '#a8543a', roof2: '#8a4230', cloth: '#3f6f8f', cream: '#f3e6c8' };

// ---- small print helpers ------------------------------------------------------------------------------------------
const rngOf = (s) => P2.rng(s);
// text printed in shape units (the print's y is up, so flip it for the glyphs)
function inkText(g, text, x, y, size, color, font = '"Kaiti SC","STKaiti","KaiTi","Songti SC",serif') {
  g.save(); g.translate(x, y); g.scale(1, -1); g.fillStyle = color; g.font = `600 ${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 0, 0); g.restore();
}
const mound = (r, w, h, lobes = 7, depth = 0.18) => P2.shape.mound(r, { w, h, lobes, depth });
const peak = (w, h, lean = 0.15) => { const p = [[w / 2, 0]]; for (let i = 1; i < 28; i++) { const t = i / 28, x = w / 2 - t * w, k = Math.min(1, Math.abs(x / (w / 2) - lean)); p.push([x, h * (1 - Math.pow(k, 1.7)) * (0.95 + 0.05 * Math.sin(t * 11))]); } p.push([-w / 2, 0]); return p; };
const shade = P2.shade, rgba = P2.rgba, mix = P2.mix;

export function createWorld({ season = 0, tiles = [], heroAt = [2, 4], dir0 = 0, debug = {} } = {}) {
  const PAL = SEASONS[season], WINTER = season === 3;
  // overview: the cottage, the path and the field; the camera drifts with the farmer inside camBox
  const START = [tileX(heroAt[0]), tileZ(heroAt[1])];
  const H = createHarness({
    ground: PAL.ground, stock: PAL.stock, play: true, autoOpen: false,
    view: { pitch: 48, dist: 58, target: [-8, 1.5, -11], follow: [0, -2] },
    bounds: { x0: -72, x1: 72, z0: -80, z1: 40 },
    camBox: { x0: -12, x1: 12, z0: -16, z1: 4 }, subject: START,
    light: { leak: PAL.leak, target: new THREE.Vector3(-4, 0, -9), shadowExtent: 52, distance: 110 },
    lens: { haze: WINTER ? '#c9cfdc' : '#d8c79a', focusBand: 0.46, ramp: 0.34, maxBlur: 10 },
    walk: { step: 0.75, radius: 0.55 },
    flapVoicing: null,
  });
  const { walk, flags } = H;
  // the walk reads the tile map (buildings, the border ring, the pond and everything off the map stop the farmer) and
  // the printed stream itself (the grass beside it is walkable); the cottage opens its own floor (builds.js), the
  // bridges and the pavilion are decks that carry him over the water (they beat the blocks)
  let house = null;
  const pondTile = (tx, ty) => { const dx = (tx + 0.5 - POND.cx) / POND.rx, dy = (ty + 0.5 - POND.cy) / POND.ry; return dx * dx + dy * dy < 1; };
  walk.block((x, z) => {
    if (house && house.floor(x, z)) return false;
    const [tx, tz] = toTile(x, z); if (!inMap(tx, tz)) return true;
    const v = MAP[idx(tx, tz)];
    if (v === 3 || (v === 2 && pondTile(tx, tz))) return true;
    return inStream(x, z);
  });

  // ---- 2. the printed ground ---------------------------------------------------------------------------------------
  const PW = POND_W;
  const pondPts = (k, wob = 1) => Array.from({ length: 48 }, (_, i) => { const a = i / 48 * Math.PI * 2, w = 1 + wob * (0.05 * Math.sin(a * 3 + 1) + 0.035 * Math.sin(a * 5 + 2)); return [PW.x + Math.cos(a) * PW.rx * k * w, PW.z + Math.sin(a) * PW.rz * k * w]; });
  const pathMain = Array.from({ length: 60 }, (_, i) => { const x = X0 + 0.6 * T + i * (18.8 * T / 59); return [x, tileZ(4) + Math.sin(x * 0.09 + 1) * 0.45 + Math.sin(x * 0.23) * 0.25]; });
  const pathPond = Array.from({ length: 16 }, (_, i) => { const z = tileZ(4) + i * ((PW.z - PW.rz * 0.8) - tileZ(4)) / 15; return [tileX(15) + Math.sin(z * 0.3) * 0.4, z]; });
  const stubs = [[[tileX(2), tileZ(4)], [tileX(2) + 0.2, tileZ(3) + 1.0]], [[tileX(15.5), tileZ(4)], [tileX(15.5) - 0.3, tileZ(3) - 0.4]], [[tileX(6), tileZ(4)], [tileX(6) + 0.3, tileZ(3) + 0.4]]];
  const FIELD = { x0: X0 + 3 * T, x1: X0 + 13 * T, z0: Z0 + 6 * T, z1: Z0 + 12 * T };
  H.printGround(({ g, ppu, X, Z, rnd, washes, torn, bandOf, line, drifts, water }) => {
    washes(PAL.wash);
    // far crop strips beyond the woods (rape flowers, paddies, stubble, snow-covered terraces), torn paper
    for (const [fx, fz, fw, fd, col] of [[-40, -58, 30, 9, PAL.far[0]], [-6, -63, 34, 10, PAL.far[1]], [32, -57, 30, 9, PAL.far[0]], [52, -40, 18, 12, PAL.far[1]], [-56, -36, 16, 12, PAL.far[1]]]) {
      torn([[fx - fw / 2, fz - fd / 2], [fx + fw / 2, fz - fd / 2 + 1], [fx + fw / 2 - 1, fz + fd / 2], [fx - fw / 2 + 1, fz + fd / 2 - 0.6]], rgba(col, 0.78));
      g.strokeStyle = rgba(shade(col, -0.3), 0.35); g.lineWidth = 0.2 * ppu;
      for (let k = -fd / 2 + 0.8; k < fd / 2 - 0.4; k += 1.1) { g.beginPath(); g.moveTo(X(fx - fw / 2 + 1), Z(fz + k)); g.lineTo(X(fx + fw / 2 - 1), Z(fz + k + 0.3)); g.stroke(); }
    }
    // the field: a torn patch of meadow-soil paper with a stitched thread border (缝线) and faint old furrows
    const fpts = [[FIELD.x0 - 0.5, FIELD.z0 - 0.5], [FIELD.x1 + 0.5, FIELD.z0 - 0.4], [FIELD.x1 + 0.4, FIELD.z1 + 0.5], [FIELD.x0 - 0.4, FIELD.z1 + 0.4]];
    torn(fpts, PAL.field);
    g.strokeStyle = rgba(PAL.fieldMark, 0.28); g.lineWidth = 0.16 * ppu;
    for (let z = FIELD.z0 + 0.8; z < FIELD.z1 - 0.3; z += 1.05) { g.beginPath(); g.moveTo(X(FIELD.x0 + 0.4), Z(z)); for (let x = FIELD.x0 + 0.4; x < FIELD.x1 - 0.3; x += 1.5) g.lineTo(X(x), Z(z + Math.sin(x * 0.7 + z) * 0.08)); g.stroke(); }
    // pencil registration marks at the plot corners: where one plot ends and the next begins (the game's tiles)
    g.strokeStyle = rgba(PAL.fieldMark, 0.5); g.lineWidth = 0.07 * ppu; g.lineCap = 'round';
    for (let tz = 7; tz <= 11; tz++) for (let tx = 4; tx <= 12; tx++) { const x = X0 + tx * T, z = Z0 + tz * T, q = 0.28 + rnd() * 0.08; g.beginPath(); g.moveTo(X(x - q), Z(z)); g.lineTo(X(x + q), Z(z)); g.moveTo(X(x), Z(z - q)); g.lineTo(X(x), Z(z + q)); g.stroke(); }
    g.save(); g.setLineDash([0.55 * ppu, 0.4 * ppu]); g.lineWidth = 0.13 * ppu; g.strokeStyle = rgba(WINTER ? '#b8303c' : '#f6ecd4', 0.9);
    g.beginPath(); g.rect(X(FIELD.x0 - 0.05), Z(FIELD.z0 - 0.05), (FIELD.x1 - FIELD.x0 + 0.1) * ppu, (FIELD.z1 - FIELD.z0 + 0.1) * ppu); g.stroke(); g.restore();
    // the path (the leading line: along the yard, a fork down to the pond, stubs to the door, the stall and the crate)
    for (const pl of [pathMain, pathPond]) { torn(bandOf(pl, 1.45), shade(PAL.path, -0.06), 'rgba(250,242,222,0.5)'); torn(bandOf(pl, 1.25), PAL.path); }
    for (const st of stubs) torn(bandOf(st, 0.9), PAL.path);
    for (const pl of [pathMain, pathPond]) for (let k = 0; k < pl.length * 9; k++) {
      const [px, pz] = pl[Math.floor(rnd() * pl.length)], x = px + (rnd() - 0.5) * 2.2, z = pz + (rnd() - 0.5) * 2.2, r = (0.05 + rnd() * 0.07) * ppu;
      g.fillStyle = rnd() < 0.6 ? rgba(shade(PAL.path, -0.32), 0.5) : 'rgba(252,246,230,0.7)'; g.beginPath(); g.ellipse(X(x), Z(z), r * 1.3, r, rnd() * 3, 0, 7); g.fill();
    }
    // stepping stones on the path
    for (let k = 3; k < pathMain.length - 2; k += 4) { const [x, z] = pathMain[k]; g.fillStyle = rgba(shade(PAL.path, -0.14), 0.9); g.beginPath(); g.ellipse(X(x + (rnd() - 0.5) * 0.6), Z(z + (rnd() - 0.5) * 0.6), 0.42 * ppu, 0.3 * ppu, rnd() * 3, 0, 7); g.fill(); }
    // the stream (小溪) from the north woods under the stone bridge into the pond: the same printed water (a pebble bank
    // past a torn rim, a deeper middle, ripples along the flow; ice and cracks in winter), stones on its banks
    water(bandOf(STREAM, STREAM_HALF), { colors: PAL.water, rim: PAL.bank, rimPts: bandOf(STREAM, STREAM_HALF + 0.42), deepPts: bandOf(STREAM, STREAM_HALF * 0.45), marks: WINTER ? 'cracks' : 'ripples', markColor: WINTER ? 'rgba(120,150,175,0.55)' : 'rgba(250,244,228,0.8)', flow: 1.45, density: 1.6 });
    for (let k = 0; k < STREAM.length * 2; k++) { const i = Math.floor(rnd() * (STREAM.length - 1)), [ax, az] = STREAM[i], [bx, bz] = STREAM[i + 1], l = Math.hypot(bx - ax, bz - az) || 1, sd = rnd() < 0.5 ? -1 : 1, o = STREAM_HALF + 0.1 + rnd() * 0.3, x = ax + (-(bz - az) / l) * o * sd, z = az + ((bx - ax) / l) * o * sd; g.fillStyle = rgba(rnd() < 0.5 ? '#a49c8c' : '#c8beac', 0.9); g.beginPath(); g.ellipse(X(x), Z(z), (0.1 + rnd() * 0.14) * ppu, (0.08 + rnd() * 0.08) * ppu, rnd() * 3, 0, 7); g.fill(); }
    // the cottage's floor (seen when it opens): packed earth inside a brick sill, a straw mat for the cat, a rug under the table
    { const { cx, zf, w, d } = HOUSE_BOX;
      g.fillStyle = '#9a8a74'; g.fillRect(X(cx - w / 2 - 0.1), Z(zf - d - 0.1), (w + 0.2) * ppu, (d + 0.2) * ppu);
      g.fillStyle = '#c4a47c'; g.fillRect(X(cx - w / 2 + 0.25), Z(zf - d + 0.25), (w - 0.5) * ppu, (d - 0.5) * ppu);
      for (let k = 0; k < 700; k++) { const x = cx - w / 2 + 0.3 + rnd() * (w - 0.6), z = zf - d + 0.3 + rnd() * (d - 0.6); g.fillStyle = rgba(rnd() < 0.5 ? '#a88a62' : '#d8bc94', 0.55); g.beginPath(); g.ellipse(X(x), Z(z), (0.05 + rnd() * 0.08) * ppu, 0.05 * ppu, rnd() * 3, 0, 7); g.fill(); }
      g.fillStyle = '#b8402e'; g.fillRect(X(cx - 0.6), Z(zf - 5.9), 3.6 * ppu, 2.6 * ppu); g.strokeStyle = '#e8b84a'; g.lineWidth = 0.08 * ppu; g.strokeRect(X(cx - 0.45), Z(zf - 5.75), 3.3 * ppu, 2.3 * ppu);
      g.fillStyle = '#d8b46a'; g.beginPath(); g.ellipse(X(cx - 3.6), Z(zf - 2.0), 1.1 * ppu, 0.7 * ppu, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(140,100,40,0.6)'; g.lineWidth = 0.06 * ppu; for (const k of [0.75, 0.5, 0.25]) { g.beginPath(); g.ellipse(X(cx - 3.6), Z(zf - 2.0), 1.1 * k * ppu, 0.7 * k * ppu, 0, 0, 7); g.stroke(); } }
    // the pond: a pebble bank, the water, a deeper middle, ripples (or ice and cracks in winter)
    water(pondPts(1.0), { colors: PAL.water, rim: PAL.bank, rimPts: pondPts(1.17, 1.3), marks: WINTER ? 'cracks' : 'ripples', markColor: WINTER ? 'rgba(120,150,175,0.55)' : 'rgba(250,244,228,0.8)', flow: 0.2 });
    for (let k = 0; k < 40; k++) { const a = rnd() * 6.283, rr = 1.06 + rnd() * 0.1, x = PW.x + Math.cos(a) * PW.rx * rr, z = PW.z + Math.sin(a) * PW.rz * rr; g.fillStyle = rgba(rnd() < 0.5 ? '#a49c8c' : '#c8beac', 0.9); g.beginPath(); g.ellipse(X(x), Z(z), (0.12 + rnd() * 0.14) * ppu, (0.09 + rnd() * 0.08) * ppu, rnd() * 3, 0, 7); g.fill(); }
    if (WINTER) { g.fillStyle = rgba('#3f6f8a', 0.85); g.beginPath(); g.ellipse(X(PW.x - PW.rx * 0.45), Z(PW.z + PW.rz * 0.4), 0.9 * ppu, 0.55 * ppu, 0.3, 0, 7); g.fill(); g.strokeStyle = 'rgba(240,246,250,0.9)'; g.lineWidth = 0.12 * ppu; g.stroke(); }
    else if (season < 2) for (let k = 0; k < 11; k++) {    // lotus pads (and a few pink buds in summer)
      const a = rnd() * 6.283, rr = 0.25 + rnd() * 0.55, x = PW.x + Math.cos(a) * PW.rx * rr, z = PW.z + Math.sin(a) * PW.rz * rr, r = (0.45 + rnd() * 0.35) * ppu;
      g.fillStyle = shade('#5f8f4a', (rnd() - 0.5) * 0.2); g.beginPath(); g.moveTo(X(x), Z(z)); g.arc(X(x), Z(z), r, a, a + 5.7); g.closePath(); g.fill();
      g.strokeStyle = rgba('#3e6a34', 0.6); g.lineWidth = 0.05 * ppu; for (let q = 0; q < 5; q++) { const t = a + 0.4 + q * 1.1; g.beginPath(); g.moveTo(X(x), Z(z)); g.lineTo(X(x) + Math.cos(t) * r * 0.85, Z(z) + Math.sin(t) * r * 0.85); g.stroke(); }
      if (season === 1 && k % 3 === 0) { g.fillStyle = '#f2b6c4'; g.beginPath(); g.ellipse(X(x) + r * 0.3, Z(z) - r * 0.2, r * 0.32, r * 0.24, 0, 0, 7); g.fill(); g.fillStyle = '#e0849a'; g.beginPath(); g.ellipse(X(x) + r * 0.3, Z(z) - r * 0.2, r * 0.14, r * 0.12, 0, 0, 7); g.fill(); }
    }
    // marks gathered in drifts, never on the path, the field or the pond
    const clearOf = (x, z) => streamDist(x, z) > STREAM_HALF + 0.6 && !(x > HOUSE_BOX.cx - HOUSE_BOX.w / 2 - 0.3 && x < HOUSE_BOX.cx + HOUSE_BOX.w / 2 + 0.3 && z > HOUSE_BOX.zf - HOUSE_BOX.d - 0.3 && z < HOUSE_BOX.zf + 0.2) && !(x > FIELD.x0 - 1 && x < FIELD.x1 + 1 && z > FIELD.z0 - 1 && z < FIELD.z1 + 1) && Math.hypot((x - PW.x) / (PW.rx * 1.25), (z - PW.z) / (PW.rz * 1.25)) > 1 && Math.abs(z - tileZ(4)) > 2;
    drifts((px, py) => {
      const x = H.bounds.x0 + px / ppu, z = H.bounds.z0 + py / ppu; if (!clearOf(x, z)) return;
      const u = rnd();
      if (WINTER) { if (u < 0.55) { g.fillStyle = 'rgba(248,250,252,0.85)'; g.beginPath(); g.ellipse(px, py, 4 + rnd() * 5, 1.6 + rnd() * 1.4, 0, 0, 7); g.fill(); } else { g.strokeStyle = rgba(PAL.tuft, 0.6); g.lineWidth = 1.3; g.beginPath(); g.moveTo(px, py); g.lineTo(px + (rnd() - 0.5) * 3, py - 4 - rnd() * 4); g.stroke(); } return; }
      if (u < 0.7) { g.strokeStyle = rgba(rnd() < 0.5 ? shade(PAL.tuft, -0.12) : shade(PAL.tuft, 0.1), 0.7); g.lineWidth = 1.5; g.beginPath(); g.moveTo(px, py); g.lineTo(px + (rnd() - 0.5) * 3, py - 5 - rnd() * 5); g.stroke(); }
      else { g.fillStyle = PAL.flower[Math.floor(rnd() * PAL.flower.length)]; for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; g.beginPath(); g.arc(px + Math.cos(t) * 2.2, py + Math.sin(t) * 2.2, 1.6, 0, 7); g.fill(); } g.fillStyle = '#f2d36a'; g.beginPath(); g.arc(px, py, 1.1, 0, 7); g.fill(); }
    });
  });

  // ---- 3. printed overlays laid on the page: tilled soil, puddles, fresh snow, the target mark ----------------------
  const overlayTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const tornRect = (g, w, h, r, inset = 6) => { g.beginPath(); const n = 9; const pts = []; for (let i = 0; i < n; i++) pts.push([inset + (w - 2 * inset) * i / n, inset + (r() - 0.5) * 4]); for (let i = 0; i < n; i++) pts.push([w - inset + (r() - 0.5) * 4, inset + (h - 2 * inset) * i / n]); for (let i = 0; i < n; i++) pts.push([w - inset - (w - 2 * inset) * i / n, h - inset + (r() - 0.5) * 4]); for (let i = 0; i < n; i++) pts.push([inset + (r() - 0.5) * 4, h - inset - (h - 2 * inset) * i / n]); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const soilTex = (wet, seed) => overlayTex(128, 128, (g, w, h) => {
    const r = rngOf(seed), base = WINTER ? (wet ? '#6a5a50' : '#8f7a68') : (wet ? '#5a3a26' : '#8d5c3c');
    tornRect(g, w, h, r); g.fillStyle = base; g.fill();
    g.strokeStyle = 'rgba(250,236,210,0.5)'; g.lineWidth = 2.5; g.stroke();
    for (let k = 0; k < 4; k++) { const y = 26 + k * 25; g.fillStyle = shade(base, 0.16); g.beginPath(); g.ellipse(w / 2, y - 3, w * 0.36, 6, (r() - 0.5) * 0.05, 0, 7); g.fill(); g.fillStyle = rgba(shade(base, -0.4), 0.55); g.fillRect(16, y + 3, w - 32, 3); }
    for (let k = 0; k < 40; k++) { g.fillStyle = rgba(r() < 0.5 ? shade(base, 0.3) : shade(base, -0.35), 0.6); g.beginPath(); g.arc(12 + r() * (w - 24), 12 + r() * (h - 24), 1 + r() * 1.6, 0, 7); g.fill(); }
    if (wet) for (let k = 0; k < 3; k++) { g.fillStyle = 'rgba(170,205,225,0.45)'; g.beginPath(); g.ellipse(25 + r() * 70, 25 + r() * 70, 7 + r() * 5, 3, 0, 0, 7); g.fill(); }
  });
  const soilMats = [false, true].map((wet) => [1, 2, 3].map((s) => { const m = paperMaterial({ map: soilTex(wet, s * 7 + (wet ? 3 : 0)), alphaTest: 0.5 }); return m; }));
  const soilGeo = new THREE.PlaneGeometry(T * 0.96, T * 0.96);
  const soil = new Map();   // tile index -> mesh
  function setSoil(k, tile) {
    let m = soil.get(k);
    if (!tile) { if (m) { H.scene.remove(m); soil.delete(k); } return; }
    if (!m) { m = new THREE.Mesh(soilGeo, soilMats[0][0]); m.rotation.x = -Math.PI / 2; m.rotation.z = ((k * 7919) % 5 - 2) * 0.02; m.position.set(tileX(k % COLS), 0.03, tileZ(Math.floor(k / COLS))); m.receiveShadow = true; H.scene.add(m); soil.set(k, m); }
    m.material = soilMats[tile.w ? 1 : 0][k % 3];
  }
  // puddles (wet ground) and fresh snow, faded in with the weather
  const puddleMat = paperMaterial({ map: overlayTex(1024, 1024, (g, w, h) => { const r = rngOf(55); for (let k = 0; k < 60; k++) { const x = r() * w, y = r() * h, rx = 10 + r() * 26; g.fillStyle = 'rgba(96,122,148,0.55)'; g.beginPath(); g.ellipse(x, y, rx, rx * 0.45, r() * 0.4, 0, 7); g.fill(); g.strokeStyle = 'rgba(232,240,246,0.7)'; g.lineWidth = 2; g.beginPath(); g.ellipse(x - rx * 0.2, y - 2, rx * 0.5, rx * 0.15, 0, 3.4, 5.2); g.stroke(); } }) });
  puddleMat.transparent = true; puddleMat.depthWrite = false; puddleMat.opacity = 0;
  const puddles = new THREE.Mesh(new THREE.PlaneGeometry(COLS * T, ROWS * T), puddleMat); puddles.rotation.x = -Math.PI / 2; puddles.position.set(0, 0.02, Z0 + ROWS * T / 2); puddles.receiveShadow = true; puddles.renderOrder = 1; H.scene.add(puddles);
  const snowMat = paperMaterial({ map: overlayTex(1024, 1024, (g, w, h) => { const r = rngOf(77); g.fillStyle = 'rgba(246,248,251,0.9)'; for (let k = 0; k < 260; k++) { const x = r() * w, y = r() * h, rx = 14 + r() * 60; g.beginPath(); g.ellipse(x, y, rx, rx * (0.3 + r() * 0.3), r() * 0.5, 0, 7); g.fill(); } g.fillStyle = 'rgba(200,212,232,0.6)'; for (let k = 0; k < 400; k++) g.fillRect(r() * w, r() * h, 2, 2); }) });
  snowMat.transparent = true; snowMat.depthWrite = false; snowMat.opacity = 0;
  const notIndoors = (mat, W, Hd, zc) => { const c = mat.map.image, g = c.getContext('2d'), { cx, zf, w, d } = HOUSE_BOX; g.clearRect((cx - w / 2 - 0.2 + W / 2) / W * c.width, (zf - d - 0.2 - (zc - Hd / 2)) / Hd * c.height, (w + 0.4) / W * c.width, (d + 0.4) / Hd * c.height); mat.map.needsUpdate = true; };
  notIndoors(snowMat, COLS * T + 30, ROWS * T + 24, Z0 + ROWS * T / 2); notIndoors(puddleMat, COLS * T, ROWS * T, Z0 + ROWS * T / 2);
  const snowCover = new THREE.Mesh(new THREE.PlaneGeometry(COLS * T + 30, ROWS * T + 24), snowMat); snowCover.rotation.x = -Math.PI / 2; snowCover.position.set(0, 0.025, Z0 + ROWS * T / 2); snowCover.receiveShadow = true; snowCover.renderOrder = 2; H.scene.add(snowCover);
  // the target mark (paper-ui: a hand-inked dashed ring with a small cross, printed flat on the ground)
  const markTex = (col) => overlayTex(256, 256, (g, w) => {
    const r = rngOf(9), R = w * 0.4; g.strokeStyle = col; g.lineCap = 'round';
    for (let i = 0; i < 12; i++) { const a0 = i / 12 * Math.PI * 2 + (r() - 0.5) * 0.06, a1 = a0 + Math.PI * 2 / 12 * (0.5 + r() * 0.16); g.lineWidth = w * 0.03 * (0.8 + r() * 0.5); g.beginPath();
      for (let s = 0; s <= 3; s++) { const a = a0 + (a1 - a0) * s / 3, rr = R * (0.97 + r() * 0.06), sq = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.55; const x = w / 2 + Math.cos(a) * rr * sq, y = w / 2 + Math.sin(a) * rr * sq; s ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
    g.lineWidth = w * 0.025; g.beginPath(); g.moveTo(w / 2 - w * 0.07, w / 2); g.lineTo(w / 2 + w * 0.07, w / 2); g.stroke(); g.lineWidth = w * 0.035; g.beginPath(); g.moveTo(w / 2, w / 2 - w * 0.07); g.lineTo(w / 2, w / 2 + w * 0.07); g.stroke();
  });
  const markMats = { act: new THREE.MeshBasicMaterial({ map: markTex('rgba(150,40,26,0.85)'), transparent: true, depthWrite: false }), walk: new THREE.MeshBasicMaterial({ map: markTex('rgba(58,38,24,0.45)'), transparent: true, depthWrite: false }) };
  for (const m of Object.values(markMats)) { m.polygonOffset = true; m.polygonOffsetFactor = -2; }
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(T * 1.02, T * 1.02), markMats.act); mark.rotation.x = -Math.PI / 2; mark.position.y = 0.05; mark.visible = false; mark.renderOrder = 3; H.scene.add(mark);

  // ---- 4. the pieces: silhouettes + layered prints, designed for this farmstead ----------------------------------
  let rnd = rngOf(101);
  const between = (a, b) => a + rnd() * (b - a);
  // broadleaf tree per season: spring peach blossom, summer deep green, autumn persimmon/maple, winter plum on bare wood
  function treePrint(kind, seed) {
    const r0 = rngOf(seed), h = 7.2 + r0() * 1.8, w = h * (0.74 + r0() * 0.1);
    const pts = P2.roughen(P2.shape.radial(r0, { cx: 0, cy: h * 0.62, rx: w / 2, ry: h * 0.37, lobes: 7 + Math.floor(r0() * 3), depth: 0.13, stalk: { w: w * 0.15, base: 0 } }), r0);
    const col = PAL.crown[kind % PAL.crown.length];
    const paint = (P) => {
      const { box, r } = P, cx = 0, cy = h * 0.62, rx = w / 2, ry = h * 0.37, bark = WINTER ? '#5a3e2c' : '#6e4428';
      const crownBase = WINTER ? '#c9d1db' : season === 0 && kind < 2 ? mix(col, '#f6e8ec', 0.25) : col;
      P.gradient(shade(crownBase, 0.12), shade(crownBase, -0.12), 0.6); P.felt(0.8);
      const tips = [], T0 = w * 0.13, sy = cy - ry * 0.55;
      P.layer((g) => {
        P2.fillLimb(g, cx, 0, cx, sy * 0.5, cx + (r() - 0.5) * 0.3, sy, T0, T0 * 0.55);
        for (let i = 0; i < 6; i++) { const t = i / 5 - 0.5, a = t * 2.3 + (r() - 0.5) * 0.25, len = 0.72 + r() * 0.14, ex = cx + Math.sin(a) * rx * len, ey = sy + Math.cos(a) * (ry * 1.55) * len, mx = cx + (ex - cx) * 0.3, my = sy + (ey - sy) * 0.7;
          P2.fillLimb(g, cx, sy, mx, my, ex, ey, T0 * 0.38, T0 * 0.1); tips.push([ex, ey, Math.atan2(ey - my, ex - mx)]);
          const [bx, by] = P2.limbPoint(cx, sy, mx, my, ex, ey, 0.55), ta = Math.atan2(ey - my, ex - mx) + (a > 0 ? 0.8 : -0.8), tl = rx * 0.28;
          P2.fillLimb(g, bx, by, bx + Math.cos(ta) * tl * 0.5, by + Math.sin(ta) * tl * 0.5, bx + Math.cos(ta) * tl, by + Math.sin(ta) * tl, T0 * 0.15, T0 * 0.06); tips.push([bx + Math.cos(ta) * tl, by + Math.sin(ta) * tl, ta]); }
      }, bark, { lip: 0.8 });
      const L = w * 0.15, placed = [];
      for (const [x, y, a] of tips) placed.push([x, y, a + (r() - 0.5) * 0.4]);
      for (let k = 0; placed.length < (WINTER ? 12 : 22) && k < 600; k++) { const an = r() * 6.283, rr = Math.sqrt(r()) * 0.86, x = cx + Math.cos(an) * rx * rr, y = cy + Math.sin(an) * ry * rr; if (placed.some((q) => Math.hypot(q[0] - x, q[1] - y) < L * 0.85)) continue; placed.push([x, y, Math.atan2(y - sy, x - cx) + (r() - 0.5) * 1.2]); }
      if (WINTER) {
        // plum blossoms on bare twigs, then snow resting on the crown's top
        P.layer((g) => { placed.forEach(([x, y]) => { for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; g.beginPath(); g.arc(x + Math.cos(t) * L * 0.16, y + Math.sin(t) * L * 0.16, L * 0.13, 0, 7); g.fill(); } }); }, kind === 1 ? '#c8303e' : '#e7a0ae', { lip: 0.8, depth: 0.7 });
        P.draw((g) => { g.fillStyle = '#f2d36a'; placed.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, L * 0.06, 0, 7); g.fill(); }); });
        P.layer((g) => { g.beginPath(); for (let i = 0; i <= 30; i++) { const a = Math.PI * (0.12 + 0.76 * i / 30), x = cx + Math.cos(a) * rx * 0.98, y = cy + Math.sin(a) * ry * 1.0; i ? g.lineTo(x, y) : g.moveTo(x, y); } for (let i = 30; i >= 0; i--) { const a = Math.PI * (0.12 + 0.76 * i / 30), x = cx + Math.cos(a) * rx * 0.86, y = cy + Math.sin(a) * ry * 0.8 - Math.abs(Math.sin(i * 1.7)) * ry * 0.08; g.lineTo(x, y); } g.closePath(); g.fill(); }, '#f6f8fa', { lip: 1, rim: 0.6 });
      } else {
        const tones = season === 0 && kind < 2 ? [shade(col, 0.1), PAL.crownAcc[0], '#8aa860'] : season === 0 ? ['#9cbc6a', '#6f9448', '#f2c6d0'] : season === 1 ? [shade(col, 0.16), shade(col, -0.2), '#86a84e'] : [shade(col, 0.1), PAL.crownAcc[0], '#d9a23a'];
        P.layer((g) => { placed.forEach(([x, y, a], i) => { g.fillStyle = tones[i % 10 < 6 ? 0 : i % 10 < 9 ? 1 : 2]; if (season === 0 && kind < 2) { for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283 + a; g.beginPath(); g.arc(x + Math.cos(t) * L * 0.2, y + Math.sin(t) * L * 0.2, L * 0.17, 0, 7); g.fill(); } } else P2.fillLeaf(g, x, y, L, a); }); }, tones[0], { lip: 0.7, depth: 0.8 });
        if (season === 0 && kind < 2) P.draw((g) => { g.fillStyle = '#c75a78'; placed.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, L * 0.07, 0, 7); g.fill(); }); });
        // fruit: summer green apricots, autumn persimmons (柿子)
        if (season === 2 && kind !== 1) P.layer((g) => { for (let i = 0; i < 9; i++) { const q = placed[Math.floor(r() * placed.length)]; g.beginPath(); g.arc(q[0] + (r() - 0.5) * L * 0.5, q[1] - L * 0.2, L * 0.17, 0, 7); g.fill(); } }, '#e86a20', { lip: 0.9, depth: 0.6 });
        if (season === 1 && kind === 1) P.layer((g) => { for (let i = 0; i < 7; i++) { const q = placed[Math.floor(r() * placed.length)]; g.beginPath(); g.arc(q[0], q[1], L * 0.13, 0, 7); g.fill(); } }, '#f0b23a', { lip: 0.9, depth: 0.6 });
      }
      P.innerShade(shade(crownBase, -0.65), { alpha: 0.3, blurPx: 12 });
    };
    return { pts, paint, h };
  }
  function pinePrint(seed) {
    const r0 = rngOf(seed), h = 8 + r0() * 2, w = h * 0.58, tiers = 4;
    const pts = P2.fromDrawing((g) => { D.rect(g, -w * 0.06, 0, w * 0.12, h * 0.3); for (let i = 0; i < tiers; i++) { const y0 = h * (0.18 + i * 0.19), tw = w * (1 - i * 0.2) / 2, th = h * 0.34; D.poly(g, [[-tw, y0], [tw, y0], [tw * 0.15, y0 + th], [0, y0 + th + h * 0.03], [-tw * 0.15, y0 + th]]); } }, { w: w * 1.12 + 0.4, h: h * 1.16, name: 'pine' });
    const paint = (P) => {
      const c = PAL.pine; P.gradient(shade(c, 0.08), shade(c, -0.14), 0.5); P.felt(0.6);
      P.layer((g) => { g.fillRect(-w * 0.06, 0, w * 0.12, h * 0.22); }, '#6a4428', { lip: 0.8 });
      for (let i = 0; i < tiers; i++) {
        const y0 = h * (0.18 + i * 0.19), tw = w * (1 - i * 0.2) / 2, th = h * 0.34, tc = shade(c, -0.08 + i * 0.07);
        P.layer((g) => { g.beginPath(); g.moveTo(-tw, y0); for (let s = 0; s <= 6; s++) g.quadraticCurveTo(-tw + (s - 0.5) * tw / 3, y0 - h * 0.025, -tw + s * tw / 3, y0); g.lineTo(0, y0 + th); g.closePath(); g.fill(); }, tc, { rim: 0.8, lip: 0.8 });
        P.marks('tick', { color: shade(tc, -0.35), alpha: 0.4, size: 0.05, region: { x0: -tw * 0.7, x1: tw * 0.7, y0: y0 + th * 0.1, y1: y0 + th * 0.55 } });
        if (WINTER) P.layer((g) => { g.beginPath(); g.moveTo(-tw * 0.62, y0 + th * 0.28); for (let s = 0; s <= 4; s++) g.quadraticCurveTo(-tw * 0.62 + (s - 0.5) * tw * 0.31, y0 + th * 0.2, -tw * 0.62 + s * tw * 0.31, y0 + th * 0.28); g.lineTo(0, y0 + th * 0.96); g.closePath(); g.fill(); }, '#f4f6f9', { lip: 1, rim: 0.4 });
      }
      P.innerShade(shade(c, -0.6), { alpha: 0.3, blurPx: 10 });
    };
    return { pts, paint, h };
  }
  const bushPaint = (col, acc, { snow = WINTER, dots = true } = {}) => (P) => {
    const { box, r } = P; P.gradient(shade(col, 0.12), shade(col, -0.14), 0.5); P.felt(0.7);
    P.layer((g) => { for (let i = 0; i < 9; i++) { const x = box.x0 + box.w * (0.1 + 0.8 * i / 8), a = Math.PI / 2 + (x / box.w) * 1.2; P2.fillLeaf(g, x * 0.9, box.y0, box.h * (0.5 + r() * 0.35), a + (r() - 0.5) * 0.3, 0.26); } }, shade(col, 0.16), { lip: 0.8, depth: 0.8 });
    if (dots && acc) P.layer((g) => { for (let i = 0; i < 9; i++) { const x = box.x0 + box.w * (0.15 + r() * 0.7), y = box.y0 + box.h * (0.35 + r() * 0.5); for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; g.beginPath(); g.arc(x + Math.cos(t) * box.h * 0.04, y + Math.sin(t) * box.h * 0.04, box.h * 0.035, 0, 7); g.fill(); } } }, acc, { lip: 0.9, depth: 0.6 });
    if (snow) P.layer((g) => { g.beginPath(); g.moveTo(box.x0 + box.w * 0.1, box.y0 + box.h * 0.6); for (let i = 0; i <= 10; i++) { const x = box.x0 + box.w * (0.1 + 0.8 * i / 10); g.lineTo(x, box.y0 + box.h * (0.98 - Math.abs(i - 5) * 0.06) ); } for (let i = 10; i >= 0; i--) { const x = box.x0 + box.w * (0.1 + 0.8 * i / 10); g.lineTo(x, box.y0 + box.h * (0.72 - Math.abs(i - 5) * 0.04 - (i % 2) * 0.05)); } g.closePath(); g.fill(); }, '#f5f7fa', { lip: 1, rim: 0.5 });
    P.innerShade(shade(col, -0.6), { alpha: 0.3, blurPx: 8 });
  };
  const rockPaint = (col) => (P) => {
    const { box } = P; P.gradient(shade(col, 0.16), shade(col, -0.12), 0.5); P.felt(0.5);
    P.layer((g) => { g.beginPath(); g.moveTo(box.x0 + box.w * 0.55, box.y1 + 0.1); g.lineTo(box.x1 + 0.1, box.y0 - 0.1); g.lineTo(box.x0 + box.w * 0.4, box.y0 - 0.1); g.closePath(); g.fill(); }, shade(col, -0.2), { lip: 0.7 });
    P.marks('dot', { color: shade(col, -0.4), alpha: 0.35, size: 0.04, density: 0.5 });
    P.layer((g) => { g.beginPath(); g.ellipse(box.x0 + box.w * 0.4, box.y1 - box.h * 0.08, box.w * 0.32, box.h * 0.13, 0, 0, 7); g.fill(); }, WINTER ? '#f5f7fa' : '#7f9a5a', { lip: 0.9 });
    P.innerShade(shade(col, -0.6), { alpha: 0.35, blurPx: 8 });
  };
  const tuftPaint = (col) => (P) => {
    const { box, r } = P; P.gradient(shade(col, 0.1), shade(col, -0.15), 0.3);
    P.layer((g) => { for (let i = 0; i < 7; i++) P2.fillLeaf(g, box.x0 + box.w * (0.15 + 0.7 * i / 6), 0, box.h * (0.6 + r() * 0.3), Math.PI / 2 + (i - 3) * 0.2, 0.2); }, shade(col, 0.18), { lip: 0.8, depth: 0.6 });
    if (!WINTER && PAL.flower.length) P.layer((g) => { for (let i = 0; i < 3; i++) { const x = box.x0 + box.w * (0.25 + r() * 0.5), y = box.h * (0.6 + r() * 0.3); for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; g.beginPath(); g.arc(x + Math.cos(t) * box.h * 0.06, y + Math.sin(t) * box.h * 0.06, box.h * 0.055, 0, 7); g.fill(); } } }, PAL.flower[Math.floor(r() * PAL.flower.length)], { lip: 0.9, depth: 0.5 });
  };
  const hillPaint = (col) => (P) => {
    const { box, r } = P; P.gradient(shade(col, 0.1), shade(col, -0.1), 0.2); P.felt(0.7);
    P.layer((g) => { g.beginPath(); g.moveTo(box.x0, box.y0 + box.h * 0.6); for (let i = 0; i <= 20; i++) g.lineTo(box.x0 + box.w * i / 20, box.y0 + box.h * (0.66 + 0.1 * Math.sin(i * 0.9 + r() * 2))); g.lineTo(box.x1, box.y0 + box.h * 0.5); for (let i = 20; i >= 0; i--) g.lineTo(box.x0 + box.w * i / 20, box.y0 + box.h * (0.52 + 0.06 * Math.sin(i * 1.3))); g.closePath(); g.fill(); }, WINTER ? '#f3f5f8' : shade(col, 0.2), { lip: 0.9, rim: 0.5 });
    if (season === 0) P.marks('dab', { color: '#e9cf55', alpha: 0.75, size: 0.05, region: { ...box, y1: box.y0 + box.h * 0.45 } });
    else P.marks('tick', { color: shade(col, -0.35), alpha: 0.35, size: 0.05, region: { ...box, y1: box.y0 + box.h * 0.45 } });
    P.innerShade(shade(col, -0.6), { alpha: 0.28, blurPx: 10 });
  };

  // ---- stamps: one print, many cards (the fill outside the farm) ----------------------------------------------------
  const stampTree = [0, 1, 2, 0, 1].map((k, i) => { const t = treePrint(k, 300 + i * 17); return { ...t, m: H.printed(t.pts, t.paint, { cross: true }) }; });
  const stampPine = [0, 1, 2].map((i) => { const t = pinePrint(400 + i * 13); return { ...t, m: H.printed(t.pts, t.paint, { cross: true }) }; });
  const stampBush = [0, 1, 2, 3].map((i) => { const r0 = rngOf(500 + i), w = 4 + r0() * 1.6, pts = P2.roughen(mound(r0, w, w * 0.5, 7, 0.16), r0), paint = bushPaint(PAL.bush[i % 2], PAL.bushAcc[i % 2]); return { pts, paint, m: H.printed(pts, paint) }; });
  const stampRock = [0, 1, 2].map((i) => { const r0 = rngOf(600 + i), w = 3 + r0() * 1.8, pts = P2.roughen(mound(r0, w, w * 0.55, 4, 0.1), r0), paint = rockPaint(PAL.rock); return { pts, paint, m: H.printed(pts, paint) }; });
  const stampTuft = [0, 1, 2].map((i) => { const r0 = rngOf(700 + i), pts = P2.shape.mound(r0, { w: 2.4, h: 1.5, lobes: 7, depth: 0.42 }), paint = tuftPaint(PAL.tuft); return { pts, paint, m: H.printed(pts, paint, { res: 0.8 }) }; });
  const popStamp = (s, o) => H.popup(s.pts, null, { materials: s.m, ...o });

  // ---- 5. landmarks by hand: the cottage, the stall, the crate, the scarecrow, lanterns, the yard -----------------
  const LIFE = { chimneys: [], flowers: [], creatures: [], floaters: [] };
  const housePaints = {
    front: (P) => {
      const { box, r } = P, W = box.w, Hh = box.h;
      P.gradient(shade(HOUSE.wall, 0.05), HOUSE.wall2, 0.4); P.felt(0.6);
      P.marks('dab', { color: shade(HOUSE.wall, -0.12), alpha: 0.35, size: 0.04, density: 0.4 });
      P.layer((g) => { g.fillRect(box.x0 - 0.1, 0, W + 0.2, Hh * 0.17); }, HOUSE.stone, { lip: 0.8, rim: 0.4 });
      P.marks('brick', { color: shade(HOUSE.stone, -0.35), alpha: 0.5, size: 0.05, region: { x0: box.x0, x1: box.x1, y0: 0, y1: Hh * 0.16 } });
      // door (left of centre, where the door tile is), red with couplets and a 福 square
      const dx = -1.6, dw = 1.9, dh = Hh * 0.68;
      P.layer((g) => { g.fillRect(dx - dw / 2 - 0.25, 0, dw + 0.5, dh + 0.25); }, '#4e3424', { lip: 0.7 });
      P.layer((g) => { g.fillRect(dx - dw / 2, 0, dw / 2 - 0.03, dh); g.fillRect(dx + 0.03, 0, dw / 2 - 0.03, dh); }, HOUSE.door, { lip: 0.9 });
      P.draw((g) => { g.fillStyle = HOUSE.gold; for (const s of [-1, 1]) { g.beginPath(); g.arc(dx + s * 0.18, dh * 0.5, 0.07, 0, 7); g.fill(); } });
      P.layer((g) => { for (const s of [-1, 1]) g.fillRect(dx + s * (dw / 2 + 0.55) - 0.22, dh * 0.15, 0.44, dh * 0.78); g.fillRect(dx - dw / 2 - 0.1, dh + 0.35, dw + 0.2, 0.4); }, HOUSE.red, { lip: 1 });
      P.draw((g) => { for (const s of [-1, 1]) for (let k = 0; k < 5; k++) inkText(g, ['春', '满', '田', '园', '绿'][(k + (s > 0 ? 2 : 0)) % 5], dx + s * (dw / 2 + 0.55), dh * (0.85 - k * 0.15), 0.3, '#2a1a10'); inkText(g, '五谷丰登', dx, dh + 0.55, 0.28, '#2a1a10'); });
      P.layer((g) => { g.save(); g.translate(dx + dw * 0.25, dh * 0.62); g.rotate(Math.PI / 4); g.fillRect(-0.3, -0.3, 0.6, 0.6); g.restore(); }, HOUSE.red, { lip: 1, depth: 0.6 });
      P.draw((g) => inkText(g, '福', dx + dw * 0.25, dh * 0.62, 0.42, '#2a1a10'));
      // a lattice window with a red paper-cut, lit at night
      const wx = 2.6, wy = Hh * 0.38, ww = 2.4, wh = 1.6;
      P.layer((g) => { g.fillRect(wx - ww / 2 - 0.2, wy - 0.2, ww + 0.4, wh + 0.4); }, HOUSE.wood, { lip: 0.8 });
      P.layer((g) => { g.fillRect(wx - ww / 2, wy, ww, wh); }, '#f0c070', { lip: 0.4, shadow: 0.5 });
      P.glow((g) => { g.fillRect(wx - ww / 2, wy, ww, wh); });
      P.draw((g) => { g.fillStyle = HOUSE.wood; for (let k = 1; k < 4; k++) g.fillRect(wx - ww / 2 + ww * k / 4 - 0.04, wy, 0.08, wh); for (let k = 1; k < 3; k++) g.fillRect(wx - ww / 2, wy + wh * k / 3 - 0.04, ww, 0.08); g.fillStyle = HOUSE.red; for (const ox of [-0.62, 0.62]) { g.save(); g.translate(wx + ox, wy + wh / 2); for (let q = 0; q < 6; q++) { g.rotate(Math.PI / 3); g.beginPath(); g.ellipse(0, 0.2, 0.09, 0.2, 0, 0, 7); g.fill(); } g.restore(); } });
      P.layer((g) => { g.fillRect(wx - ww / 2 - 0.35, wy - 0.42, ww + 0.7, 0.24); }, HOUSE.wood, { lip: 1 });
      // dried corn and chillies hanging by the window (a lived-in story detail)
      P.layer((g) => { for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(wx + ww / 2 + 0.45, wy + wh - k * 0.42, 0.17, 0.24, 0, 0, 7); g.fill(); } }, season === 2 ? '#e8b030' : '#c8352a', { lip: 0.9, depth: 0.6 });
    },
    gable: (P) => { const { box } = P; P.gradient(shade(HOUSE.wall, 0.02), shade(HOUSE.wall2, -0.05), 0.5); P.felt(0.6); P.layer((g) => { g.fillRect(box.x0 - 0.1, 0, box.w + 0.2, box.h * 0.12); }, HOUSE.stone, { lip: 0.8 }); P.marks('brick', { color: shade(HOUSE.stone, -0.35), alpha: 0.5, size: 0.05, region: { ...box, y1: box.h * 0.12 } }); P.innerShade('#5a4030', { alpha: 0.25, blurPx: 10 }); },
    roof: (P) => {
      const { box } = P; P.fill(HOUSE.tile2);
      const rows = 7, rh = box.h / rows;
      for (let i = rows - 1; i >= 0; i--) { const y = box.y0 + i * rh, c = [HOUSE.tile, HOUSE.tile3, shade(HOUSE.tile, -0.08)][i % 3];
        P.layer((g) => { g.beginPath(); g.moveTo(box.x0 - 0.1, y + rh * 1.05); g.lineTo(box.x1 + 0.1, y + rh * 1.05); g.lineTo(box.x1 + 0.1, y); for (let x = box.x1; x > box.x0 - 0.3; x -= 0.45) g.arc(x - 0.225, y, 0.225, 0, Math.PI, true); g.closePath(); g.fill(); }, c, { lip: 0.8, rim: 0.6 }); }
      P.marks('stripe', { color: shade(HOUSE.tile, -0.3), alpha: 0.12, size: 0.04, angle: 0 });
      if (WINTER) P.layer((g) => { g.beginPath(); g.moveTo(box.x0 - 0.1, box.y1 + 0.1); g.lineTo(box.x1 + 0.1, box.y1 + 0.1); for (let x = box.x1; x > box.x0; x -= 0.5) g.lineTo(x, box.y1 - box.h * (0.38 + 0.08 * Math.sin(x * 2.1))); g.closePath(); g.fill(); }, '#f5f7fa', { lip: 1, rim: 0.6 });
      P.innerShade('#2a2430', { alpha: 0.25, blurPx: 10 });
    },
  };
  const placeConstruct = (node, x, z, height, o = {}) => H.popup(null, null, { node, height, x, z, yaw: 0, level: true, ...o });
  { // the cottage you walk into (builds.js): front wall on the line between rows 3 and 4, the door on tile (2, 3); a lamp
    // over the door; the chimney stands on its own against the east gable (it must not ride the roof lid that opens)
    const { cx, zf, w, d } = HOUSE_BOX;
    H.lamp(tileX(2) + 1.6, 3.2, zf + 1.4, 1, 11);
    house = buildHouse({ H, walk, WINTER, season, inkText, HC: HOUSE, roofPaint: housePaints.roof, gablePaint: housePaints.gable });
    const chW = 1.0, chH = 6.6, chX = cx + w / 2 + 0.6, chZ = zf - d * 0.38;
    const brick = (P) => { P.gradient('#b8aa94', '#8f826e', 0.5); P.felt(0.5); P.marks('brick', { color: '#4a3a2c', alpha: 0.5, size: 0.12 }); P.layer((g) => { g.fillRect(P.box.x0 - 0.1, P.box.y1 - 0.4, P.box.w + 0.2, 0.4); }, '#5a4e44', { lip: 1 }); if (WINTER) P.layer((g) => { g.fillRect(P.box.x0 - 0.1, P.box.y1 - 0.14, P.box.w + 0.2, 0.14); }, '#f4f6f9', { lip: 1 }); P.innerShade('#2a2018', { alpha: 0.3, blurPx: 6 }); };
    const chim = prismFold([[-chW / 2, 0], [chW / 2, 0], [chW / 2, -chW], [-chW / 2, -chW]], { h: chH, roof: 'flat', paper: H.paper, seed: 75, paints: { wall: brick, roof: (P) => P.fill('#2a2420') }, print: H.cardOpts(chX, chZ) });
    placeConstruct(chim, chX, chZ, chH);
    walk.solid(chX, chZ - chW / 2, 0.75);
    LIFE.chimneys.push({ object: chim, offset: [0, chH + 0.15, -chW / 2] });
  }
  const stallPaints = {
    front: (P) => { const { box } = P; P.gradient(shade(TIMBER.wall, 0.08), TIMBER.wall2, 0.4); P.felt(0.5); P.layer((g) => { for (let x = box.x0; x < box.x1; x += 0.7) g.fillRect(x + 0.03, 0, 0.64, box.h); }, TIMBER.wall, { lip: 0.7, shadow: 0.6 }); P.marks('tick', { color: shade(TIMBER.wall, -0.4), alpha: 0.3, size: 0.06, angle: 1.5 });
      P.layer((g) => { g.fillRect(-2.3, box.h * 0.3, 4.6, box.h * 0.5); }, '#4a2e1a', { lip: 0.6 }); P.layer((g) => { g.fillRect(-2.1, box.h * 0.33, 4.2, box.h * 0.44); }, '#f0c070', { lip: 0.3, shadow: 0.6 }); P.glow((g) => g.fillRect(-2.1, box.h * 0.33, 4.2, box.h * 0.44)); P.innerShade('#3a2010', { alpha: 0.3, blurPx: 10 }); },
    gable: (P) => { P.gradient(shade(TIMBER.wall, 0.02), TIMBER.wall2, 0.5); P.felt(0.5); P.layer((g) => { for (let x = P.box.x0; x < P.box.x1; x += 0.7) g.fillRect(x + 0.03, 0, 0.64, P.box.h); }, shade(TIMBER.wall, -0.05), { lip: 0.6, shadow: 0.5 }); P.innerShade('#3a2010', { alpha: 0.3, blurPx: 10 }); },
    roof: (P) => { const { box } = P; P.fill(TIMBER.roof2); const rows = 6, rh = box.h / rows; for (let i = rows - 1; i >= 0; i--) { const y = box.y0 + i * rh; P.layer((g) => { g.beginPath(); g.moveTo(box.x0 - 0.1, y + rh * 1.05); g.lineTo(box.x1 + 0.1, y + rh * 1.05); g.lineTo(box.x1 + 0.1, y); for (let x = box.x1; x > box.x0 - 0.3; x -= 0.5) g.arc(x - 0.25, y, 0.25, 0, Math.PI, true); g.closePath(); g.fill(); }, [TIMBER.roof, shade(TIMBER.roof, 0.1), shade(TIMBER.roof, -0.08)][i % 3], { lip: 0.8, rim: 0.5 }); }
      if (WINTER) P.layer((g) => { g.beginPath(); g.moveTo(box.x0 - 0.1, box.y1 + 0.1); g.lineTo(box.x1 + 0.1, box.y1 + 0.1); for (let x = box.x1; x > box.x0; x -= 0.5) g.lineTo(x, box.y1 - box.h * (0.4 + 0.08 * Math.sin(x * 2.3))); g.closePath(); g.fill(); }, '#f5f7fa', { lip: 1, rim: 0.6 }); P.innerShade('#2a1408', { alpha: 0.25, blurPx: 10 }); },
  };
  { // the seed stall (种子铺): a timber box fold and, standing in front of it, its shopfront card: awning, counter,
    // seed sacks and the hanging sign
    const w = 10.4, d = 5.2, wallH = 3.8, roofH = 2.4, x = tileX(15.5), z = Z0 + 3 * T - 0.55;
    const h = placeConstruct(boxFold({ w, d, wallH, roofH, overhang: 0.4, paper: H.paper, seed: 81, paints: stallPaints, print: H.cardOpts(x, z) }), x, z, wallH + roofH);
    H.glowing(h.group);
    const seedCols = Object.values(SEASON_SEEDS[season]);
    const [pts, paint] = P2.drawnPiece((g, ink) => {
      g.fillStyle = ink('#6a4428'); D.rect(g, -4.3, 0, 0.32, 3.6); D.rect(g, 3.98, 0, 0.32, 3.6);
      g.fillStyle = ink('#8e5a30'); D.rect(g, -3.9, 0, 7.8, 1.5, 0.08);
      g.fillStyle = ink('#b27a4c'); D.rect(g, -4.1, 1.42, 8.2, 0.26, 0.06);
      for (let k = 0; k < 4; k++) { g.fillStyle = ink(['#e8d8b0', '#dcc89a', '#e8d8b0', '#d4bf90'][k]); D.rect(g, -3.3 + k * 1.75, 1.6, 1.15, 0.85, 0.3); g.fillStyle = ink(seedCols[k % seedCols.length], 'print'); D.ell(g, -2.72 + k * 1.75, 2.38, 0.42, 0.14); }
      for (let i = 0; i < 9; i++) { g.fillStyle = ink(i % 2 ? TIMBER.cream : '#c8452d'); g.beginPath(); g.moveTo(-4.6 + i * 1.022, 3.55); g.lineTo(-4.6 + (i + 1) * 1.022, 3.55); g.lineTo(-4.6 + (i + 1) * 1.022, 3.05); g.arc(-4.6 + (i + 0.5) * 1.022, 3.05, 0.511, 0, Math.PI, true); g.closePath(); g.fill(); }
      g.fillStyle = ink('#8a3a22'); D.rect(g, -4.7, 3.5, 9.4, 0.3, 0.05);
    }, { w: 9.8, h: 4.0, name: 'stall front' });
    const paintFront = (P) => { paint(P); P.draw((g) => { inkText(g, '种子铺', 0, 0.8, 0.62, '#f6e8c8'); }); };
    H.popup(pts, paintFront, { x, z: z + 0.45, yaw: 0, level: true });
    // the hanging sign board beside the stall
    const [sp, spaint] = P2.drawnPiece((g, ink) => { g.save(); g.translate(-0.55, 0); g.fillStyle = ink('#5a3a24'); D.rect(g, -0.1, 0, 0.2, 3.4); D.rect(g, -0.1, 3.2, 1.3, 0.16); g.fillStyle = ink('#f3e6c8'); D.rect(g, 0.3, 1.5, 0.8, 1.76, 0.06); g.fillStyle = ink(TIMBER.cloth, 'print'); D.rect(g, 0.36, 1.56, 0.68, 1.56); g.restore(); }, { w: 1.6, h: 3.6, name: 'banner' });
    H.popup(sp, (P) => { spaint(P); P.draw((g) => { inkText(g, '种', 0.15, 2.7, 0.38, '#f6e8c8'); inkText(g, '子', 0.15, 2.25, 0.38, '#f6e8c8'); inkText(g, '铺', 0.15, 1.8, 0.38, '#f6e8c8'); }); }, { x: x + w / 2 + 0.9, z: z + 0.6 });
    H.lamp(x, 3, z + 1.8, 0.8, 10);
  }
  { // the shipping crate (出货): a lidded prism box and its label card
    const x = tileX(6), z = tileZ(3) + 0.4, wood = (P) => { P.gradient('#b07a48', '#8a5a34', 0.4); P.felt(0.5); P.layer((g) => { for (let y = 0.05; y < P.box.y1; y += 0.5) g.fillRect(P.box.x0 - 0.1, y, P.box.w + 0.2, 0.44); }, '#a8703e', { lip: 0.8, shadow: 0.6 }); P.layer((g) => { g.fillRect(P.box.x0 + 0.08, 0, 0.22, P.box.h); g.fillRect(P.box.x1 - 0.3, 0, 0.22, P.box.h); }, '#6e4426', { lip: 0.9 }); P.innerShade('#3a2010', { alpha: 0.3, blurPx: 8 }); };
    const node = prismFold([[-1.4, 0], [1.4, 0], [1.4, -2.0], [-1.4, -2.0]], { h: 1.7, roof: 'flat', paper: H.paper, seed: 91, paints: { wall: wood, roof: (P) => { wood(P); if (WINTER) P.layer((g) => g.fillRect(P.box.x0, P.box.y0 + P.box.h * 0.2, P.box.w, P.box.h * 0.6), '#f5f7fa', { lip: 1 }); } }, print: H.cardOpts(x, z) });
    placeConstruct(node, x, z + 1.0, 1.7);
    const [pts, paint] = P2.drawnPiece((g, ink) => { g.fillStyle = ink('#5a3a24'); D.rect(g, -0.08, 0, 0.16, 1.9); g.fillStyle = ink('#f3e6c8'); D.rect(g, -0.75, 1.2, 1.5, 0.8, 0.08); g.fillStyle = ink('#c8452d', 'print'); D.rect(g, -0.7, 1.25, 1.4, 0.08); }, { w: 1.7, h: 2.2, name: 'crate sign' });
    H.popup(pts, (P) => { paint(P); P.draw((g) => inkText(g, '出货', 0, 1.62, 0.42, '#3a2618')); }, { x: x + 1.95, z: z + 1.1 });
  }
  { // the scarecrow (稻草人): a figure card with a half cross behind for depth
    const x = tileX(13), z = tileZ(8) + 0.4;
    const [pts, paint] = P2.drawnPiece((g, ink) => {
      g.fillStyle = ink('#7a5233'); D.rect(g, -0.12, 0, 0.24, 3.2); D.rect(g, -1.5, 2.2, 3.0, 0.2);
      g.fillStyle = ink('#d9b85a'); D.poly(g, [[-1.75, 2.1], [-1.35, 2.5], [-1.2, 2.1]]); D.poly(g, [[1.75, 2.1], [1.35, 2.5], [1.2, 2.1]]);
      g.fillStyle = ink('#5f8fb0'); D.poly(g, [[-1.2, 2.5], [1.2, 2.5], [0.8, 1.1], [-0.8, 1.1]]);
      g.fillStyle = ink('#e0a44a'); D.rect(g, -0.5, 1.5, 0.4, 0.4);
      g.fillStyle = ink('#e3cf9b'); D.ell(g, 0, 2.9, 0.48, 0.48);
      g.fillStyle = ink('#3a2618', 'print'); D.ell(g, -0.16, 2.95, 0.06, 0.07); D.ell(g, 0.16, 2.95, 0.06, 0.07); D.rect(g, -0.18, 2.72, 0.36, 0.05);
      g.fillStyle = ink('#d8a84a'); D.poly(g, [[-1.0, 3.2], [1.0, 3.2], [0, 3.85]]);
      g.fillStyle = ink('#c8452d', 'print'); D.rect(g, -0.55, 3.25, 1.1, 0.08);
    }, { w: 3.8, h: 4.1, name: 'scarecrow' });
    H.popup(pts, paint, { x, z, cross: 'half', sway: 0.4 });
  }
  // a red lantern post by the cottage (clear of its front wall, which folds down across the path) and one by the pond
  // path (lit at night, a warm pool)
  const lanternPiece = P2.drawnPiece((g, ink) => { g.save(); g.translate(-0.3, 0); g.fillStyle = ink('#4a3020'); D.rect(g, -0.09, 0, 0.18, 3.1); D.rect(g, -0.09, 2.95, 0.75, 0.13); D.rect(g, 0.5, 2.6, 0.06, 0.4); g.fillStyle = ink('#c8302a'); D.ell(g, 0.53, 2.25, 0.36, 0.42); g.fillStyle = ink('#e8b84a'); D.rect(g, 0.33, 2.62, 0.4, 0.1); D.rect(g, 0.33, 1.8, 0.4, 0.1); g.fillStyle = ink('#e8b84a', 'print'); D.rect(g, 0.5, 1.5, 0.06, 0.32); g.restore(); }, { w: 1.6, h: 3.3, name: 'lantern' });
  const lanternPaint = (P) => { lanternPiece[1](P); P.glow((g) => { g.beginPath(); g.ellipse(0.23, 2.25, 0.3, 0.36, 0, 0, 7); g.fill(); }); };
  for (const [x, z] of [[X0 + 2.4, tileZ(4) - 0.6], [tileX(16) + 0.6, tileZ(7)]]) { const h = H.popup(lanternPiece[0], lanternPaint, { x, z, yaw: -0.1 }); H.glowing(h.group); H.lamp(x + 0.25, 2.4, z + 0.5, 0.7, 9); }

  // the yard: a water vat, a woodpile, a haystack, a cart, a snowman in winter; small scenes on blocked tiles or tucked
  // against the buildings
  const prop = {
    vat: () => P2.drawnPiece((g, ink) => { g.save(); g.translate(0, 0.06); g.fillStyle = ink('#4a5a5e'); D.ell(g, 0, 0.75, 0.85, 0.78); D.rect(g, -0.7, 0, 1.4, 0.8, 0.2); g.fillStyle = ink('#8a6a44'); D.ell(g, 0, 1.45, 0.92, 0.18); g.fillStyle = ink('#c8452d', 'print'); D.rect(g, -0.8, 1.0, 1.6, 0.06); g.fillStyle = ink('#6f8488', 'print'); D.ell(g, -0.35, 0.85, 0.16, 0.3); g.restore(); }, { w: 2.0, h: 1.9, name: 'vat' }),
    woodpile: () => P2.drawnPiece((g, ink) => { for (let row = 0; row < 3; row++) for (let k = 0; k < 4 - row; k++) { g.fillStyle = ink(row % 2 ? '#a8703e' : '#946036'); D.ell(g, -0.9 + row * 0.3 + k * 0.6, 0.3 + row * 0.5, 0.3, 0.28); g.fillStyle = ink('#e0b880', 'print'); D.ell(g, -0.9 + row * 0.3 + k * 0.6, 0.3 + row * 0.5, 0.15, 0.13); } g.fillStyle = ink('#6e4426'); D.rect(g, -1.3, 0, 2.6, 0.1); }, { w: 2.8, h: 1.8, name: 'woodpile' }),
    hay: () => P2.drawnPiece((g, ink) => { g.fillStyle = ink('#d8b055'); D.ell(g, 0, 0.8, 1.3, 1.1); D.rect(g, -1.3, 0, 2.6, 0.8); g.fillStyle = ink('#b88a3a'); D.poly(g, [[-0.3, 1.8], [0.3, 1.8], [0.12, 2.3], [-0.12, 2.3]]); g.fillStyle = ink('#8a6a30', 'print'); D.rect(g, -1.3, 0.7, 2.6, 0.08); if (WINTER) { g.fillStyle = ink('#f5f7fa'); D.ell(g, 0, 1.6, 1.0, 0.4); } }, { w: 2.9, h: 2.5, name: 'hay' }),
    cart: () => P2.drawnPiece((g, ink) => { g.fillStyle = ink('#9a6a3c'); D.rect(g, -1.4, 0.7, 2.8, 0.55, 0.06); D.rect(g, 1.3, 0.85, 1.0, 0.12); g.fillStyle = ink('#5a3a24'); D.ell(g, -0.6, 0.5, 0.48, 0.48); g.fillStyle = ink('#c09060', 'print'); D.ell(g, -0.6, 0.48, 0.15, 0.15); g.fillStyle = ink(season === 2 ? '#e8862d' : '#8fbf5a'); D.ell(g, 0.2, 1.4, 0.45, 0.32); D.ell(g, -0.5, 1.35, 0.4, 0.3); }, { w: 4.8, h: 2.0, name: 'cart' }),
    snowman: () => P2.drawnPiece((g, ink) => { g.fillStyle = ink('#f2f4f8'); D.ell(g, 0, 0.6, 0.7, 0.62); D.ell(g, 0, 1.55, 0.48, 0.45); g.fillStyle = ink('#c8302a'); D.rect(g, -0.5, 1.12, 1.0, 0.18, 0.06); D.rect(g, 0.2, 0.7, 0.2, 0.5, 0.05); g.fillStyle = ink('#3a2618', 'print'); D.ell(g, -0.15, 1.65, 0.05, 0.05); D.ell(g, 0.15, 1.65, 0.05, 0.05); g.fillStyle = ink('#e8862d', 'print'); D.poly(g, [[0, 1.52], [0.32, 1.48], [0, 1.44]]); g.fillStyle = ink('#3a3a44'); D.rect(g, -0.35, 1.95, 0.7, 0.4, 0.04); D.rect(g, -0.48, 1.92, 0.96, 0.1); }, { w: 1.6, h: 2.5, name: 'snowman' }),
    sign: () => P2.drawnPiece((g, ink) => { g.fillStyle = ink('#6a4428'); D.rect(g, -0.1, 0, 0.2, 2.4); g.fillStyle = ink('#b8844f'); D.poly(g, [[-0.9, 1.6], [0.7, 1.6], [1.0, 1.85], [0.7, 2.1], [-0.9, 2.1]]); }, { w: 2.2, h: 2.6, name: 'signpost' }),
  };
  const putProp = (k, x, z, o = {}) => { const [pts, paint] = prop[k](); return H.popup(pts, paint, { x, z, ...o }); };
  putProp('vat', X0 + 1.9, HOUSE_BOX.zf - 2.2, { yaw: 0.15 });
  putProp('woodpile', HOUSE_BOX.cx + HOUSE_BOX.w / 2 + 2.0, HOUSE_BOX.zf - 0.9, { yaw: -0.1 }); walk.wall(HOUSE_BOX.cx + HOUSE_BOX.w / 2 + 0.8, HOUSE_BOX.zf - 0.9, HOUSE_BOX.cx + HOUSE_BOX.w / 2 + 3.2, HOUSE_BOX.zf - 0.9, { r: 0.35, name: 'woodpile' });
  if (season !== 0) putProp('hay', tileX(18) - 0.2, tileZ(1), {});
  putProp('cart', tileX(18) - 0.3, tileZ(2) + 0.6, { yaw: -0.2 });
  if (WINTER) putProp('snowman', tileX(13) - 0.4, tileZ(12) + 0.6, {});
  { const [pts, paint] = prop.sign(); H.popup(pts, (P) => { paint(P); P.draw((g) => inkText(g, '池塘', -0.05, 1.85, 0.34, '#3a2618')); }, { x: tileX(16) + 0.8, z: tileZ(5) - 0.6 }); }
  // reeds and bulrushes along the pond bank, on the water tiles' edge
  for (let k = 0; k < 7; k++) {
    const a = 0.4 + k * 0.85, x = PW.x + Math.cos(a) * PW.rx * 0.98, z = PW.z + Math.sin(a) * PW.rz * 0.95;
    const [tx, tz] = toTile(x, z); if (!inMap(tx, tz) || walkable(tx, tz)) continue;
    const [pts, paint] = P2.drawnPiece((g, ink) => { for (let i = 0; i < 5; i++) { g.fillStyle = ink(WINTER ? '#b8a478' : i % 2 ? '#6f8f4a' : '#86a055'); P2.fillLeaf(g, -0.5 + i * 0.25, 0, 1.6 + (i % 3) * 0.35, Math.PI / 2 + (i - 2) * 0.12, 0.12); } g.fillStyle = ink('#7a8a4a'); D.rect(g, -0.17, 0, 0.04, 1.6); D.rect(g, 0.28, 0, 0.04, 1.8); g.fillStyle = ink('#6a4428'); D.ell(g, -0.15, 1.7, 0.09, 0.25); D.ell(g, 0.3, 1.9, 0.09, 0.25); }, { w: 1.8, h: 2.4, name: 'reeds' });
    H.popup(pts, paint, { x, z, sway: 0.7 });
  }

  // ---- 6. critters (paper cards that flip to face the way they go) --------------------------------------------------
  const critterPiece = {
    hen: (c) => P2.drawnPiece((g, ink) => { g.fillStyle = ink(c); D.ell(g, 0, 0.5, 0.42, 0.32); D.poly(g, [[-0.35, 0.55], [-0.62, 0.9], [-0.42, 0.45]]); D.ell(g, 0.32, 0.85, 0.18, 0.2); g.fillStyle = ink('#c8302a'); D.ell(g, 0.32, 1.06, 0.08, 0.07); g.fillStyle = ink('#e8a030'); D.poly(g, [[0.48, 0.88], [0.62, 0.84], [0.48, 0.8]]); D.rect(g, -0.08, 0, 0.05, 0.25); D.rect(g, 0.1, 0, 0.05, 0.25); g.fillStyle = ink('#2a1a10', 'print'); D.ell(g, 0.36, 0.9, 0.03, 0.03); g.fillStyle = ink(shade(c, -0.15), 'print'); D.ell(g, -0.05, 0.52, 0.2, 0.12); }, { w: 1.4, h: 1.2, name: 'hen' }),
    cat: (c) => P2.drawnPiece((g, ink) => { g.fillStyle = ink(c); D.ell(g, 0, 0.42, 0.5, 0.26); D.rect(g, -0.42, 0, 0.12, 0.35); D.rect(g, 0.3, 0, 0.12, 0.35); D.ell(g, 0.48, 0.72, 0.24, 0.22); D.poly(g, [[0.32, 0.86], [0.36, 1.06], [0.46, 0.9]]); D.poly(g, [[0.58, 0.9], [0.66, 1.06], [0.7, 0.86]]); D.poly(g, [[-0.45, 0.45], [-0.82, 0.85], [-0.72, 0.9], [-0.4, 0.55]]); g.fillStyle = ink('#2a1a10', 'print'); D.ell(g, 0.42, 0.74, 0.03, 0.04); D.ell(g, 0.58, 0.74, 0.03, 0.04); g.fillStyle = ink(shade(c, -0.25), 'print'); for (let k = 0; k < 3; k++) D.rect(g, -0.25 + k * 0.2, 0.5, 0.06, 0.16); }, { w: 1.8, h: 1.2, name: 'cat' }),
    duck: () => P2.drawnPiece((g, ink) => { g.fillStyle = ink('#f3eee2'); D.ell(g, 0, 0.3, 0.5, 0.28); D.poly(g, [[-0.42, 0.32], [-0.68, 0.55], [-0.4, 0.45]]); D.ell(g, 0.34, 0.7, 0.2, 0.2); g.fillStyle = ink('#e8a030'); D.poly(g, [[0.5, 0.72], [0.72, 0.66], [0.5, 0.62]]); g.fillStyle = ink('#2a1a10', 'print'); D.ell(g, 0.38, 0.75, 0.03, 0.03); g.fillStyle = ink('#c8c0b0', 'print'); D.ell(g, -0.05, 0.32, 0.22, 0.1); }, { w: 1.5, h: 1.0, name: 'duck' }),
  };
  const putCritter = (kind, x, z, behaviour, scale, colour) => { const [pts, paint] = critterPiece[kind](colour); const h = H.popup(pts, paint, { x, z, scale, yaw: 0 }); LIFE.creatures.push([h, behaviour]); return h; };
  putCritter('hen', tileX(5) + 0.5, tileZ(5) - 0.6, 'peck', 1.1, '#e9dcc0');
  putCritter('hen', tileX(7), tileZ(5) + 0.2, 'peck', 1.0, '#b8743a');
  putCritter('hen', tileX(8) + 0.8, tileZ(5) - 0.4, 'peck', 0.95, '#f2ead8');
  if (!WINTER) { for (const [x, z, s] of [[16.6, 5.6, 1.25], [20.4, 8.4, 1.1]]) { const [pts, paint] = critterPiece.duck(); LIFE.floaters.push([H.popup(pts, paint, { x, z, scale: s, yaw: 0 }), 0.5]); } }
  // ---- 6b. the built ways over the water: the stone arch bridge on the path, the zigzag bridge out to the pavilion -------
  const bridge = archBridge({ H, WINTER, season });
  const hBridge = H.popup(null, null, { node: bridge.g, height: 2, x: BRIDGE.x, z: BRIDGE.z, yaw: Math.PI / 2, self: true });
  walk.add(bridge.g);
  for (const s of [-1, 1]) walk.wall(BRIDGE.x - bridge.ext, BRIDGE.z + s * (bridge.hw + 0.1), BRIDGE.x + bridge.ext, BRIDGE.z + s * (bridge.hw + 0.1), { r: 0.22, name: 'bridge parapet' });
  const pond = buildPond({ H, walk, WINTER, inkText });

  // ---- 7. the fill: woods, hills, rocks and bushes beyond the farm (stamped prints), low dressing in the yard ------
  const MAPX0 = X0, MAPX1 = X0 + COLS * T, MAPZ0 = Z0, MAPZ1 = Z0 + ROWS * T;
  const inside = (x, z, m = 0) => x > MAPX0 + T - m && x < MAPX1 - T + m && z > MAPZ0 + T - m && z < MAPZ1 - T + m;
  const cellSeed = (gx, gz, salt) => (Math.imul(Math.round(gx * 10), 73856093) ^ Math.imul(Math.round(gz * 10), 19349663) ^ Math.imul(salt, 83492791)) >>> 0;
  const ph = [1.3, 4.1, 2.2, 5.0];
  const lush = (x, z) => 0.55 + 0.22 * Math.sin(x * 0.12 + ph[0]) * Math.sin(z * 0.14 + ph[1]) + 0.14 * Math.sin(x * 0.21 + z * 0.15 + ph[2]) + 0.1 * Math.sin(x * 0.05 - z * 0.31 + ph[3]);
  const trees = [], placed = [];
  const see = (x, z, m = 0.1, y = 3) => H.inReach(x, z, m, y);
  // hill sails beyond the north woods (layered flats, the back one tallest and darkest)
  for (const [hx, hz, hw] of [[-34, -52, 22], [2, -56, 26], [36, -51, 22]]) {
    if (!see(hx, hz, 0.3, 6)) continue;
    for (let k = 0; k < 3; k++) { const r0 = rngOf(800 + hx + k), pts = P2.roughen(P2.shape.hill(r0, { w: hw * (1 - k * 0.12), h: 7 - k * 1.6, bumps: 2 }), r0); H.popup(pts, hillPaint(shade(PAL.hill, -0.14 + k * 0.12)), { x: hx + (k - 1) * 1.2, z: hz + k * 1.6, yaw: 0, res: 0.6 }); }
    placed.push([hx, hz + 1.6, hw * 0.45]);
  }
  // the woods: crossed trees and pines where the noise is high, groups of bushes, rocks and tufts between them
  const near = (x, z, r) => placed.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < r + (pr || 0));
  for (let gz = -66; gz <= 30; gz += 3.3) for (let gx = -64; gx <= 64; gx += 3.3) {
    rnd = rngOf(cellSeed(gx, gz, 19));
    const x = gx + (rnd() - 0.5) * 2.4, z = gz + (rnd() - 0.5) * 2.4;
    if (inside(x, z, 0.6) || !see(x, z, 0.12, 4) || streamDist(x, z) < STREAM_HALF + 1.6) continue;
    const l = lush(x, z), south = z > MAPZ1 - T - 0.5;   // the near rows stay low: they must never hide the field
    if (l < 0.3 || near(x, z, 2.6)) continue;
    if (!south && l > 0.52 && trees.every(([tx, tz]) => Math.hypot(x - tx, z - tz) > 4.4)) {
      trees.push([x, z]); placed.push([x, z, 0.6]);
      const usePine = WINTER ? rnd() < 0.55 : rnd() < 0.25, s = usePine ? stampPine[Math.floor(rnd() * 3)] : stampTree[Math.floor(rnd() * 5)];
      popStamp(s, { x, z, cross: true, sway: 0.6, scale: 0.85 + rnd() * 0.3, res: 0.75 });
    } else {
      placed.push([x, z, 0.4]);
      const n = 2 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const a = rnd() * 6.28, rr = rnd() * 1.4, px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr * 0.6, k = rnd();
        if (inside(px, pz, 0.3) || streamDist(px, pz) < STREAM_HALF + 0.9) continue;
        if (k < 0.4) popStamp(stampBush[Math.floor(rnd() * 4)], { x: px, z: pz, sway: 0.4, scale: (south ? 0.8 : 0.9) + rnd() * 0.3, res: 0.75 });
        else if (k < 0.65) popStamp(stampRock[Math.floor(rnd() * 3)], { x: px, z: pz, scale: 0.7 + rnd() * 0.35, res: 0.75 });
        else popStamp(stampTuft[Math.floor(rnd() * 3)], { x: px, z: pz, sway: 0.6, scale: 0.8 + rnd() * 0.4, res: 0.75 });
      }
    }
  }
  // the border ring of the map (blocked tiles): bushes and tufts along the near edge, trees on the far sides
  for (let tx = 0; tx < COLS; tx++) for (let ty = 0; ty < ROWS; ty++) {
    if (!(tx === 0 || ty === 0 || tx === COLS - 1 || ty === ROWS - 1)) continue;
    rnd = rngOf(cellSeed(tx, ty, 41)); const x = tileX(tx) + (rnd() - 0.5) * 1.2, z = tileZ(ty) + (rnd() - 0.5) * 0.8;
    if (streamDist(x, z) < STREAM_HALF + 1.4) continue;
    if (ty === 0 && tx <= 5) { const s = WINTER || rnd() < 0.3 ? stampPine[Math.floor(rnd() * 3)] : stampTree[Math.floor(rnd() * 5)]; if (tx % 2) popStamp(s, { x, z: z - 3.2, cross: true, sway: 0.6, scale: 0.85 + rnd() * 0.25 }); continue; }   // behind the cottage: back, clear of its open roof
    if (ty === ROWS - 1) { if (rnd() < 0.7) popStamp(stampBush[Math.floor(rnd() * 4)], { x, z: z + 0.5, sway: 0.4, scale: 0.7 + rnd() * 0.2 }); else popStamp(stampTuft[Math.floor(rnd() * 3)], { x, z, sway: 0.6 }); continue; }
    if (ty === 0 && tx > 0 && tx < COLS - 1 && (tx + ty) % 2) { const s = WINTER || rnd() < 0.3 ? stampPine[Math.floor(rnd() * 3)] : stampTree[Math.floor(rnd() * 5)]; popStamp(s, { x, z: z - 0.4, cross: true, sway: 0.6, scale: 0.85 + rnd() * 0.25 }); continue; }
    if ((tx === 0 || tx === COLS - 1) && ty % 3 === 1 && !(tx === 0 && ty <= 5)) { const s = WINTER || rnd() < 0.3 ? stampPine[Math.floor(rnd() * 3)] : stampTree[Math.floor(rnd() * 5)]; popStamp(s, { x, z, cross: true, sway: 0.6, scale: 0.8 + rnd() * 0.2 }); continue; }
    popStamp(rnd() < 0.5 ? stampBush[Math.floor(rnd() * 4)] : stampRock[Math.floor(rnd() * 3)], { x, z, sway: 0.3, scale: 0.75 + rnd() * 0.25 });
  }
  // low dressing on open grass inside the yard (walk-through tufts and flowers, never on the path, field or pond)
  for (let ty = 1; ty < ROWS - 1; ty++) for (let tx = 1; tx < COLS - 1; tx++) {
    if (MAP[idx(tx, ty)] !== 0 || FARM(tx, ty) || (tx === 13 && ty === 8)) continue;
    rnd = rngOf(cellSeed(tx, ty, 61)); if (rnd() > 0.32) continue;
    const x = tileX(tx) + (rnd() - 0.5) * 1.8, z = tileZ(ty) + (rnd() - 0.5) * 1.6;
    if (streamDist(x, z) < STREAM_HALF + 0.7) continue;
    popStamp(stampTuft[Math.floor(rnd() * 3)], { x, z, sway: 0.6, scale: 0.55 + rnd() * 0.2 }); LIFE.flowers.push([x, z]);
  }
  // the field corners: stakes with a twist of red thread (the stitched border's knots)
  for (const [x, z] of [[FIELD.x0, FIELD.z0], [FIELD.x1, FIELD.z0], [FIELD.x0, FIELD.z1], [FIELD.x1, FIELD.z1]]) {
    const [pts, paint] = P2.drawnPiece((g, ink) => { g.fillStyle = ink('#8a5a34'); D.poly(g, [[-0.12, 0], [0.12, 0], [0.12, 1.1], [0, 1.25], [-0.12, 1.1]]); g.fillStyle = ink('#c8302a'); D.rect(g, -0.16, 0.8, 0.32, 0.14); }, { w: 0.5, h: 1.4, name: 'stake' });
    H.popup(pts, paint, { x, z }); walk.solid(x, z, 0.2);
  }
  // big blurred pieces along the near bottom edge sell the miniature (low, so the field stays in view)
  for (const [x, z, s] of [[-30, 19, 1.6], [-12, 21, 1.5], [8, 20, 1.7], [27, 19.5, 1.5]]) popStamp(stampBush[Math.floor(Math.abs(x) % 4)], { x, z, scale: s, sway: 0.3 });

  // ---- 8. the hero: a Chinese farmer as a small 3D paper model (斗笠 hat; 蓑衣 straw cape in rain; knit cap and scarf
  // in the cold; the tool in hand changes with the selected tool) -----------------------------------------------------
  const outfit = { rain: null, cold: null, hat: null }, tools = {};
  // alternatives (hats, tools) switch their meshes, so the hero's clip check sees only what is worn
  const show = (g, on) => g.traverse((o) => { if (o.isMesh) o.visible = on; });
  const showOnly = (set, key) => { for (const [k, g] of Object.entries(set)) show(g, k === key); };
  let actionT = 0;
  const heroDoll = () => {
    const g = new THREE.Group(), turnG = new THREE.Group(), body = new THREE.Group(); g.add(turnG); turnG.add(body);
    const PROFILE = -Math.PI / 2, TH = 0.05, GAP = 0.03, SIDE = 0.01;
    const card = ([pts, paint], seed, { x = 0, y = 0, z = 0, ry = 0, parent = body, back = 'mirror', name = '', cut = null } = {}) => {
      const m = makeCard(pts, { paint, paper: H.paper, thickness: TH, edgeWidth: 0.04, pxPerUnit: 64, seed, back, folds: [], geomPts: cut });
      m.position.set(x, y, z); m.rotation.y = ry; m.name = name; parent.add(m); return m;
    };
    const ext = ([pts]) => pts.reduce((e, [x, y]) => ({ x0: Math.min(e.x0, x), x1: Math.max(e.x1, x), y0: Math.min(e.y0, y), y1: Math.max(e.y1, y) }), { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity });
    const behind = (piece, z0) => z0 - TH / 2 - GAP - ext(piece).x1;
    const band = (pts, lo, hi, k = 1) => [[lo, 1], [hi, -1]].reduce((poly, [v, s]) => { const out = [], ok = (p) => s * (p[k] - v) >= 0; poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length]; if (ok(a)) out.push(a); if (ok(a) !== ok(b)) { const t = (v - a[k]) / (b[k] - a[k]); out.push(k ? [a[0] + (b[0] - a[0]) * t, v] : [v, a[1] + (b[1] - a[1]) * t]); } }); return out; }, pts);
    const plain = (c) => (P) => { P.gradient(shade(c, 0.08), shade(c, -0.1), 0.5); P.felt(); P.innerShade(shade(c, -0.5), { alpha: 0.25, blurPx: 8 }); };
    const jacket = '#34588a', jacketSide = '#2c4c78', trousers = '#4a3a2e', skin = '#f2d8b8', hair = '#2e2420', straw = '#e2c27a', cream = '#efe2c4';
    const Z = { hat: 0.16, face: 0.08, jacket: 0, legs: -0.16 };
    // torso: an indigo jacket with a side-fastened placket (斜襟) and cloth frog buttons (盘扣)
    const jacketFront = P2.drawnPiece((gg, ink) => {
      gg.fillStyle = ink(jacket); D.rect(gg, -0.4, 0, 0.8, 1.28, 0.2);
      gg.fillStyle = ink(cream); D.poly(gg, [[-0.2, 1.28], [0.2, 1.28], [0.06, 1.12], [-0.06, 1.12]]);
      gg.fillStyle = ink('#24406a', 'print'); D.poly(gg, [[-0.1, 1.2], [0.28, 0.9], [0.3, 0.05], [0.24, 0.05], [0.22, 0.88], [-0.12, 1.14]]); D.rect(gg, -0.4, 0.14, 0.8, 0.05);
      gg.fillStyle = ink('#e8d8a8', 'print'); for (const [x, y] of [[0.0, 1.06], [0.16, 0.92], [0.26, 0.7], [0.26, 0.48]]) D.rect(gg, x - 0.06, y - 0.02, 0.12, 0.04, 0.02);
    }, { w: 0.9, h: 1.3, name: 'jacket' });
    const jacketY = 0.78, jx = ext(jacketFront), jacketTop = jacketY + jx.y1;
    card(jacketFront, 301, { y: jacketY, z: Z.jacket, back: plain(shade(jacket, -0.06)), name: 'jacket' });
    const jacketSidePiece = P2.drawnPiece((gg, ink) => { gg.fillStyle = ink(jacketSide); D.rect(gg, -0.24, 0, 0.48, 1.24, 0.16); gg.fillStyle = ink('#1f3a60', 'print'); D.rect(gg, -0.02, 0.05, 0.04, 1.1); }, { w: 0.55, h: 1.3, name: 'jacket side' });
    const TORSO = 0.32, jacketSideZ = behind(jacketSidePiece, Z.jacket), jacketBack = Z.jacket - TH / 2 - GAP - TORSO;
    card(jacketSidePiece, 302, { y: 0.8, z: jacketSideZ, ry: PROFILE, name: 'jacket side', cut: band(jacketSidePiece[0], jacketBack - jacketSideZ, 9, 0) });
    // legs: rolled-up trousers and cloth shoes
    const legFront = (i) => P2.drawnPiece((gg, ink) => { gg.fillStyle = ink(trousers); D.rect(gg, -0.11, 0.3, 0.22, 0.68, 0.05); gg.fillStyle = ink('#7a6a58'); D.rect(gg, -0.12, 0.26, 0.24, 0.1, 0.03); gg.fillStyle = ink(skin); D.rect(gg, -0.08, 0.14, 0.16, 0.14); gg.fillStyle = ink('#2a2018'); D.rect(gg, -0.12, 0, 0.24, 0.18, 0.07); }, { w: 0.3, h: 1.0, name: `leg ${i}` });
    const legSide = (i) => P2.drawnPiece((gg, ink) => { gg.fillStyle = ink(shade(trousers, -0.08)); D.rect(gg, -0.1, 0.3, 0.2, 0.68, 0.05); gg.fillStyle = ink('#7a6a58'); D.rect(gg, -0.11, 0.26, 0.22, 0.1, 0.03); gg.fillStyle = ink(skin); D.rect(gg, -0.07, 0.14, 0.14, 0.14); gg.fillStyle = ink('#2a2018'); D.rect(gg, -0.1, 0, 0.3, 0.18, 0.08); }, { w: 0.45, h: 1.0, name: `leg ${i} side` });
    const hipX = ext(legFront(0)).x1 + TH / 2 + SIDE;
    const legs = [-hipX, hipX].map((x, i) => { const hip = new THREE.Group(); hip.position.set(x, 0.95, Z.legs); body.add(hip); const side = legSide(i); card(legFront(i), 310 + i, { y: -0.97, parent: hip, name: `leg ${i}` }); card(side, 320 + i, { y: -0.97, z: behind(side, 0), ry: PROFILE, parent: hip, name: `leg ${i} side` }); return hip; });
    // head: a round face with black bangs, rosy cheeks
    const face = P2.drawnPiece((gg, ink) => { gg.fillStyle = ink(skin); D.ell(gg, 0, 0.38, 0.36, 0.38); gg.fillStyle = ink(hair, 'print'); D.rect(gg, -0.32, 0.56, 0.64, 0.12, 0.06); gg.fillStyle = ink('#2a1608', 'print'); D.ell(gg, -0.12, 0.38, 0.04, 0.055); D.ell(gg, 0.12, 0.38, 0.04, 0.055); gg.fillStyle = ink('#e08a7a', 'print'); D.ell(gg, -0.2, 0.25, 0.06, 0.035); D.ell(gg, 0.2, 0.25, 0.06, 0.035); gg.fillStyle = ink('#8a3a22', 'print'); D.rect(gg, -0.07, 0.17, 0.14, 0.03, 0.015); }, { w: 0.8, h: 0.8, name: 'face' });
    card(face, 304, { y: 1.88, z: Z.face, back: plain(hair), name: 'face' });
    const hatY = 2.42, headY = 1.86;
    const headSide = P2.drawnPiece((gg, ink) => { gg.fillStyle = ink(shade(skin, -0.04)); D.ell(gg, 0, 0.38, 0.34, 0.38); gg.fillStyle = ink(hair); D.ell(gg, -0.12, 0.46, 0.24, 0.3); gg.fillStyle = ink('#2a1608', 'print'); D.ell(gg, 0.22, 0.37, 0.03, 0.045); }, { w: 0.75, h: 0.8, name: 'head side' });
    const headSideZ = behind(headSide, Z.face), headBack = headSideZ + ext(headSide).x0;
    card(headSide, 305, { y: headY, z: headSideZ, ry: PROFILE, name: 'head side', cut: band(headSide[0], jacketTop + GAP - headY, hatY - GAP - headY) });
    // headgear: the conical bamboo hat (斗笠) for sun and rain, a red knit cap in the cold
    const douli = new THREE.Group(); body.add(douli);
    const hatPiece = (c) => P2.drawnPiece((gg, ink) => { gg.fillStyle = ink(c); D.poly(gg, [[-0.62, 0.0], [0.62, 0.0], [0.08, 0.5], [0, 0.54], [-0.08, 0.5]]); gg.fillStyle = ink(shade(c, -0.25), 'print'); for (let k = 1; k < 4; k++) D.rect(gg, -0.62 + k * 0.14, 0.04 + k * 0.1, 1.24 - k * 0.28, 0.025); gg.fillStyle = ink('#8a5a30'); D.rect(gg, -0.6, 0, 1.2, 0.06); }, { w: 1.35, h: 0.6, name: 'hat' });
    card(hatPiece(straw), 306, { y: hatY - 0.04, z: Z.hat, name: 'hat', parent: douli });
    const hatSide = hatPiece(shade(straw, -0.06));
    card(hatSide, 307, { y: hatY - 0.04, x: TH + SIDE, z: behind(hatSide, Z.face), ry: PROFILE, name: 'hat side', parent: douli, cut: band(hatSide[0], -0.6, 0.62, 0) });
    const cap = new THREE.Group(); body.add(cap);
    const capPiece = (c) => P2.drawnPiece((gg, ink) => { gg.fillStyle = ink(c); D.rect(gg, -0.34, 0, 0.68, 0.36, 0.16); gg.fillStyle = ink(shade(c, -0.2)); D.rect(gg, -0.35, 0, 0.7, 0.1, 0.04); gg.fillStyle = ink('#f3e6c8', 'print'); D.rect(gg, -0.34, 0.18, 0.68, 0.05); gg.fillStyle = ink('#f3e6c8'); D.ell(gg, 0, 0.42, 0.13, 0.12); }, { w: 0.75, h: 0.6, name: 'cap' });
    card(capPiece('#c0392b'), 308, { y: hatY, z: Z.hat, name: 'cap', parent: cap });
    const capSide = capPiece('#a83226'); card(capSide, 309, { y: hatY, z: behind(capSide, Z.face), ry: PROFILE, name: 'cap side', parent: cap });
    // the scarf (cold) and the straw cape 蓑衣 (rain): front cards in front of the jacket, below the face
    const scarf = new THREE.Group(); body.add(scarf);
    const scarfPiece = P2.drawnPiece((gg, ink) => { gg.save(); gg.translate(0, 0.45); gg.fillStyle = ink('#c8452d'); D.rect(gg, -0.36, 0.14, 0.72, 0.2, 0.08); D.rect(gg, 0.08, -0.4, 0.18, 0.6, 0.06); gg.fillStyle = ink('#f3e6c8', 'print'); D.rect(gg, 0.08, -0.25, 0.18, 0.05); D.rect(gg, 0.08, -0.12, 0.18, 0.05); gg.restore(); }, { w: 0.8, h: 0.85, name: 'scarf' });
    card(scarfPiece, 312, { y: jacketTop - 0.42 - 0.45, z: Z.hat, name: 'scarf', parent: scarf });
    const cape = new THREE.Group(); body.add(cape);
    const capeFront = P2.drawnPiece((gg, ink) => { gg.save(); gg.translate(0, 0.08); gg.fillStyle = ink('#a8844a'); D.poly(gg, [[-0.36, 1.0], [0.36, 1.0], [0.4, 0.1], [-0.4, 0.1]]); gg.fillStyle = ink('#8a6a36'); for (let k = 0; k < 8; k++) D.poly(gg, [[-0.4 + k * 0.1, 0.12], [-0.33 + k * 0.1, 0.12], [-0.37 + k * 0.1, -0.06]]); gg.fillStyle = ink('#6e5228', 'print'); for (let r = 0; r < 4; r++) D.rect(gg, -0.36, 0.3 + r * 0.2, 0.72, 0.03); gg.restore(); }, { w: 0.9, h: 1.2, name: 'cape' });
    card(capeFront, 313, { y: jacketY - 0.03, z: Z.face, name: 'cape', parent: cape });
    const capeBack = P2.drawnPiece((gg, ink) => { gg.fillStyle = ink('#9a7842'); D.poly(gg, [[-0.44, 1.2], [0.44, 1.2], [0.5, 0.05], [-0.5, 0.05]]); gg.fillStyle = ink('#6e5228', 'print'); for (let r = 0; r < 5; r++) D.rect(gg, -0.44, 0.2 + r * 0.2, 0.88, 0.03); }, { w: 1.05, h: 1.3, name: 'cape back' });
    card(capeBack, 314, { y: jacketY - 0.05, z: Math.min(jacketBack - GAP - TH, headBack - TH / 2 - GAP), name: 'cape back', parent: cape });
    // arms on shoulder pivots just outside the jacket; the right hand carries the selected tool
    const armArt = (c, name) => P2.drawnPiece((gg, ink) => { gg.fillStyle = ink(c); D.rect(gg, -0.1, 0.14, 0.2, 0.66, 0.09); gg.fillStyle = ink(cream); D.rect(gg, -0.1, 0.12, 0.2, 0.08, 0.04); gg.fillStyle = ink(skin); D.ell(gg, 0, 0.08, 0.09, 0.08); }, { w: 0.3, h: 0.85, name });
    const shoulderX = jx.x1 + ext(armArt(jacket, 'arm')).x1 + SIDE;
    const arms = [-shoulderX, shoulderX].map((x, i) => { const sh = new THREE.Group(); sh.position.set(x, 1.98, Z.jacket); body.add(sh); const side = armArt(jacketSide, `arm ${i} side`); card(armArt(jacket, `arm ${i}`), 330 + i, { y: -0.8, parent: sh, name: `arm ${i}` }); card(side, 340 + i, { y: -0.8, z: behind(side, 0), ry: PROFILE, parent: sh, name: `arm ${i} side` }); return sh; });
    const TOOL_LIFT = { hoe: 1.06, can: 0.53, hand: 0.58, seed: 0.55 };
    const toolArt = {
      hoe: P2.drawnPiece((gg, ink) => { gg.save(); gg.translate(0, 1.06); gg.fillStyle = ink('#9a6a3c'); D.rect(gg, -0.04, -0.95, 0.08, 1.15); gg.fillStyle = ink('#8f979c'); D.poly(gg, [[-0.04, -0.95], [0.34, -1.02], [0.36, -0.82], [-0.04, -0.82]]); gg.restore(); }, { w: 0.9, h: 1.3, name: 'hoe' }),
      can: P2.drawnPiece((gg, ink) => { gg.save(); gg.translate(0, 0.53); gg.fillStyle = ink('#5f8fa8'); D.rect(gg, -0.2, -0.5, 0.4, 0.36, 0.05); D.poly(gg, [[0.16, -0.38], [0.24, -0.34], [0.48, -0.06], [0.44, -0.02]]); gg.fillStyle = ink('#3f6f88'); D.rect(gg, -0.12, -0.16, 0.24, 0.14, 0.04); gg.fillStyle = ink('#d8e8f0', 'print'); D.rect(gg, -0.2, -0.36, 0.4, 0.03); gg.restore(); }, { w: 1.1, h: 0.75, name: 'can' }),
      hand: P2.drawnPiece((gg, ink) => { gg.save(); gg.translate(0, 0.58); gg.fillStyle = ink('#c09060'); D.poly(gg, [[-0.3, -0.2], [0.3, -0.2], [0.22, -0.55], [-0.22, -0.55]]); gg.fillStyle = ink('#8a6038'); D.rect(gg, -0.03, -0.22, 0.06, 0.2); gg.fillStyle = ink('#e0566e'); D.ell(gg, -0.1, -0.18, 0.09, 0.08); gg.fillStyle = ink('#8fbf5a'); D.ell(gg, 0.1, -0.17, 0.09, 0.08); gg.restore(); }, { w: 0.8, h: 0.7, name: 'basket' }),
      seed: P2.drawnPiece((gg, ink) => { gg.save(); gg.translate(0, 0.55); gg.fillStyle = ink('#e8d8b0'); D.ell(gg, 0, -0.32, 0.2, 0.2); D.poly(gg, [[-0.08, -0.16], [0.08, -0.16], [0.06, -0.04], [-0.06, -0.04]]); gg.fillStyle = ink('#c8452d', 'print'); D.rect(gg, -0.09, -0.16, 0.18, 0.04); gg.fillStyle = ink('#7a6a40', 'print'); D.ell(gg, 0, -0.34, 0.07, 0.07); gg.restore(); }, { w: 0.6, h: 0.6, name: 'seed bag' }),
    };
    for (const [k, art] of Object.entries(toolArt)) { const tg = new THREE.Group(); arms[1].add(tg); card(art, 350 + Object.keys(toolArt).indexOf(k), { x: 0.13, y: -0.8 - GAP - TOOL_LIFT[k], ry: PROFILE, parent: tg, name: `tool ${k}` }); tools[k] = tg; }
    showOnly(tools, 'hoe');
    Object.assign(outfit, { rain: cape, cold: scarf, hat: douli, cap });
    show(cape, false); show(scarf, false); show(cap, false);
    const legLen = 0.97 * 1.25, stepLen = 1.2, R = stepLen / (2 * legLen);
    const leg = (p, gait) => { const u = (p / Math.PI) % 2, A = gait * R; if (u >= 1) return A * (3 - 2 * u); const e = u * u * (3 - 2 * u); return A * (2 * e - 1); };
    g.userData.stride = (walked, gait) => {
      const p = walked / stepLen * Math.PI, l0 = leg(p, gait), l1 = leg(p + Math.PI, gait);
      legs[0].rotation.x = -l0; legs[1].rotation.x = -l1;
      arms[0].rotation.x = l0 * 0.7;
      const sw = actionT > 0 ? Math.sin(Math.min(1, (0.42 - actionT) / 0.42) * Math.PI) : 0;   // the tool arm: a chop / pour / reach
      arms[1].rotation.x = l1 * 0.7 * 0.35 - sw * 1.25;
      body.position.y = Math.abs(Math.sin(p)) * 0.05 * gait;
    };
    g.userData.turn = turnG;
    return g;
  };
  const doll = heroDoll();
  const hero = H.popup(null, null, { node: doll, height: 3.1, x: START[0], z: START[1], sway: 0.2, scale: 1.25 });
  H.setHero(hero, { stride: doll.userData.stride, surface: (x, z, s) => (s && s.y > 0.15 ? 'wood' : house.inside ? 'wood' : WINTER ? 'snow' : 'grass') });

  // ---- 9. crops: printed per kind and stage once (cached), stamped on cards that rise from their tile ----------------
  const cropCache = new Map(), cropCards = new Map();   // tile index -> { h, key, tag }
  function cropArt(id, stage) {
    const key = id + ':' + stage; if (cropCache.has(key)) return cropCache.get(key);
    const art = drawCrop(id, stage); art.m = H.printed(art.pts, art.paint, { res: 0.9 }); cropCache.set(key, art); return art;
  }
  const tagArt = (() => { const [pts, paint] = P2.drawnPiece((g, ink) => { g.save(); g.translate(-0.36, 0); g.fillStyle = ink('#8a5a34'); D.rect(g, -0.05, 0, 0.1, 1.1); g.fillStyle = ink('#f3e6c8'); D.poly(g, [[0, 0.75], [0.6, 0.75], [0.75, 0.95], [0.6, 1.15], [0, 1.15]]); g.fillStyle = ink('#c8302a', 'print'); D.ell(g, 0.32, 0.95, 0.11, 0.11); g.restore(); }, { w: 0.9, h: 1.3, name: 'ripe tag' }); return { pts, paint, m: null }; })();
  const removeHinge = (h) => { H.scene.remove(h.group); const i = H.hinges.indexOf(h); if (i >= 0) H.hinges.splice(i, 1); };
  const pendingRemove = [];
  let started = false;
  function cropStage(crop, def) { if (crop.dead) return 'dead'; if (crop.age >= def.days) return 3; const p = crop.age / def.days; return p < 0.25 ? 0 : p < 0.6 ? 1 : 2; }
  function setCrop(k, tile, defs, { animate = true } = {}) {
    const cur = cropCards.get(k), crop = tile && tile.crop;
    const key = crop ? crop.id + ':' + cropStage(crop, defs[crop.id]) : null;
    if (cur && cur.key === key) return;
    const tx = k % COLS, ty = Math.floor(k / COLS), x = tileX(tx), z = tileZ(ty) + 0.55;
    if (cur) { if (started && animate) { H.fold(cur.h, false, 0); if (cur.tag) H.fold(cur.tag, false, 0); pendingRemove.push([(H.__time || 0) + 0.9, cur.h], ...(cur.tag ? [[(H.__time || 0) + 0.9, cur.tag]] : [])); } else { removeHinge(cur.h); if (cur.tag) removeHinge(cur.tag); } cropCards.delete(k); }
    if (!crop) return;
    const st = cropStage(crop, defs[crop.id]), art = cropArt(crop.id, st);
    const h = H.popup(art.pts, null, { materials: art.m, x: x + ((k * 37) % 7 - 3) * 0.06, z, sway: 0.5, scale: st === 0 ? 1.3 : 1.55, cross: crop.id === 'corn' && st >= 1 ? true : false, yaw: crop.id === 'corn' && st >= 1 ? 0.42 : ((k * 13) % 5 - 2) * 0.07 });
    let tag = null;
    if (st === 3) { if (!tagArt.m) tagArt.m = H.printed(tagArt.pts, tagArt.paint); tag = H.popup(tagArt.pts, null, { materials: tagArt.m, x: x + 1.05, z: z - 0.25, sway: 0.3, scale: 1.3, yaw: -0.2 }); }
    if (started) { h.reset(0); H.fold(h, true, animate ? 0.15 : 0); if (tag) { tag.reset(0); H.fold(tag, true, animate ? 0.45 : 0); } }
    cropCards.set(k, { h, key, tag });
  }
  function drawCrop(id, st) {
    const G1 = season === 3 ? '#6f9a6a' : '#5d9a43', G2 = '#86b85a', G3 = '#4a7a32';
    const leaf = (g, ink, x, y, L, a, c, wf = 0.32) => { g.fillStyle = ink(c); P2.fillLeaf(g, x, y, L, a, wf); };
    if (st === 'dead') return pieceOf((g, ink) => { g.fillStyle = ink('#9a7a4a'); P2.fillLimb(g, 0, 0, 0.1, 0.5, 0.55, 0.6, 0.12, 0.05); P2.fillLimb(g, 0, 0, -0.2, 0.4, -0.6, 0.35, 0.1, 0.04); g.fillStyle = ink('#b89860'); P2.fillLeaf(g, 0.5, 0.6, 0.45, -0.6, 0.3); P2.fillLeaf(g, -0.55, 0.38, 0.4, -2.4, 0.3); g.fillStyle = ink('#6e5432'); D.ell(g, 0, 0.04, 0.5, 0.07); }, 1.5, 0.9, 'withered');
    if (st === 0) return pieceOf((g, ink) => { g.fillStyle = ink('#6e4a30'); D.ell(g, 0, 0.06, 0.45, 0.1); leaf(g, ink, 0, 0.05, 0.55, 1.0, G2, 0.38); leaf(g, ink, 0, 0.05, 0.55, 2.15, G1, 0.38); g.fillStyle = ink(G3); D.rect(g, -0.03, 0, 0.06, 0.25); }, 1.2, 0.7, 'sprout');
    const k = st === 1 ? 0.62 : 1, ripe = st === 3;
    const D2 = CROP_LOOK[id];
    switch (D2.shape) {
      case 'root': return pieceOf((g, ink) => { for (let i = 0; i < 6; i++) leaf(g, ink, 0, 0.15, 1.15 * k, Math.PI / 2 + (i - 2.5) * 0.33, i % 2 ? G1 : G2, 0.3); if (ripe || st === 2) { g.fillStyle = ink(ripe ? D2.color : '#e8c8c8'); D.ell(g, 0, 0.22, ripe ? 0.38 : 0.24, ripe ? 0.3 : 0.2); g.fillStyle = ink('#fbe8ea', 'print'); D.ell(g, -0.12, 0.28, 0.08, 0.05); } }, 2.4, 1.5 * k + 0.4, 'root');
      case 'bush': return pieceOf((g, ink) => { g.fillStyle = ink(G1); D.ell(g, 0, 0.55 * k, 0.85 * k, 0.55 * k); D.rect(g, -0.7 * k, 0, 1.4 * k, 0.5 * k); for (let i = 0; i < 7; i++) leaf(g, ink, (i - 3) * 0.22 * k, 0.4 * k, 0.6 * k, Math.PI / 2 + (i - 3) * 0.35, i % 2 ? G2 : G1, 0.4); if (id === 'tomato') { g.fillStyle = ink('#8a6a40'); D.rect(g, 0.75 * k, 0, 0.08, 1.6 * k); }
        if (st >= 2) for (let i = 0; i < (ripe ? 6 : 3); i++) { const a = i * 2.4, x = Math.cos(a) * 0.5 * k, y = 0.5 * k + Math.sin(a) * 0.3 * k; g.fillStyle = ink(ripe ? D2.color : st === 2 && id === 'strawberry' ? '#f6f1e0' : '#a8cc78'); D.ell(g, x, y, 0.16, ripe && id !== 'frostberry' ? 0.18 : 0.15); } }, 2.4, 1.6 * k, 'bush');
      case 'long': return pieceOf((g, ink) => { g.fillStyle = ink(G3); D.rect(g, -0.05, 0, 0.1, 1.5 * k); for (let i = 0; i < 6; i++) leaf(g, ink, 0, (0.3 + i * 0.2) * k, 0.65 * k, i % 2 ? 0.5 : Math.PI - 0.5, i % 2 ? G1 : G2, 0.42); if (st >= 2) for (let i = 0; i < (ripe ? 3 : 2); i++) { g.fillStyle = ink(ripe ? D2.color : '#9a7ab0'); D.ell(g, -0.35 + i * 0.35, 0.55, 0.13, ripe ? 0.36 : 0.24, 0.25); g.fillStyle = ink('#4a7a32'); D.ell(g, -0.35 + i * 0.35, ripe ? 0.9 : 0.78, 0.1, 0.07); } }, 2.2, 1.9 * k, 'eggplant');
      case 'tall': return pieceOf((g, ink) => { g.fillStyle = ink('#6a9c3a'); D.rect(g, -0.08, 0, 0.16, 3.4 * k); for (let i = 0; i < 6; i++) leaf(g, ink, 0, (0.4 + i * 0.45) * k, 1.0 * k, i % 2 ? 0.55 : Math.PI - 0.55, i % 2 ? G1 : G2, 0.18); g.fillStyle = ink(ripe ? '#d8b850' : '#b8d080'); D.poly(g, [[-0.12, 3.35 * k], [0.12, 3.35 * k], [0, 3.8 * k]]); if (st >= 2) { g.fillStyle = ink(ripe ? D2.color : '#c8dc90'); D.ell(g, 0.28, 1.6 * k, 0.17, 0.42, -0.3); g.fillStyle = ink('#8cbf5a'); P2.fillLeaf(g, 0.12, 1.2 * k, 0.6, 1.2, 0.3); } }, 2.4, 4.0 * k, 'corn');
      case 'vine': return pieceOf((g, ink) => { for (let i = 0; i < 5; i++) { g.fillStyle = ink(i % 2 ? G1 : G2); D.ell(g, (i - 2) * 0.42 * k, 0.45 * k + (i % 2) * 0.2 * k, 0.38 * k, 0.3 * k); } g.fillStyle = ink(G3); D.rect(g, -1.0 * k, 0.05, 2.0 * k, 0.08); if (st >= 2) { const r = ripe ? 0.62 : 0.36; g.fillStyle = ink(ripe ? D2.color : '#a9c26a'); D.ell(g, 0.2, r * 0.8, r, r * 0.8); g.fillStyle = ink(ripe ? '#b8601a' : '#7a9a4a', 'print'); for (const o of [-0.25, 0, 0.25]) D.rect(g, 0.2 + o * r * 1.4 - 0.02, 0.1, 0.04, r * 1.3); g.fillStyle = ink('#5a7a2a'); D.rect(g, 0.15, r * 1.5, 0.1, 0.22); } }, 2.6, 1.6 * k, 'pumpkin');
      case 'head': return pieceOf((g, ink) => { g.fillStyle = ink('#7fb35a'); D.ell(g, 0, 0.5 * k, 0.6 * k, 0.5 * k); D.rect(g, -0.55 * k, 0, 1.1 * k, 0.5 * k); g.fillStyle = ink('#a3cc72'); D.ell(g, 0, 0.62 * k, 0.42 * k, 0.55 * k); if (st >= 2) { g.fillStyle = ink(ripe ? D2.color : '#c8e0a0'); D.ell(g, 0, 0.7 * k, 0.3 * k, 0.6 * k); g.fillStyle = ink('#f6f4e0', 'print'); D.rect(g, -0.02, 0.3 * k, 0.04, 0.8 * k); } }, 2.0, 1.5 * k, 'cabbage');
    }
  }
  const pieceOf = (draw, w, h, name) => { const [pts, paint] = P2.drawnPiece(draw, { w, h: h + 0.2, name }); return { pts, paint }; };

  // ---- 10. a living world: weather, flyers, smoke and creatures ----------------------------------------------------
  const life = createLife({ scene: H.scene, camera: H.camera, heroHeight: H.heroHeight, seed: 41, wind: [0.94, 0.34], box: { w: 26, d: 22, h: 7.5 } });
  const L = {
    rain: life.fallers({ count: 1500, cut: 'streak', streak: true, colors: ['#dfe6ee', '#c4cfdc'], size: [0.3, 0.5], fall: [11, 13], wind: 2.8, land: 0.12, day: 0, night: 0 }),
    snow: life.fallers({ count: 460, cut: 'flake', colors: ['#fbfcfe', '#eef2f8'], size: [0.07, 0.12], fall: [0.8, 1.4], sway: 0.27, land: 2.6, day: 0, night: 0 }),
    petals: life.fallers({ count: 90, cut: 'petal', colors: ['#f3c6d2', '#fbe3e8', '#eaa2b6'], size: [0.14, 0.2], fall: [0.55, 1.0], sway: 0.65, land: 4.5, day: 0, night: 0 }),
    leaves: life.fallers({ count: 60, cut: 'leaf', colors: season === 2 ? ['#d9772f', '#b8482a', '#dfa83c'] : season === 1 ? ['#5d9244', '#86a84e'] : ['#86a85c', '#f3c6d2'], size: [0.22, 0.32], land: 9, day: 0, night: 0 }),
    birds: life.flock({ size: 5, height: 3.6, colors: ['#f2ede2', '#e4dccc'], day: 0, night: 0 }),
    butterflies: life.flyers({ count: 10, colors: ['#fff4dc', '#f6c64a', '#ef8a3c', '#c8a4d8'], anchors: LIFE.flowers.slice(0, 10), roam: 1.6, day: 0, night: 0 }),
    fireflies: life.flyers({ count: 40, glow: 1.6, colors: ['#e6ff9a', '#fff2a0'], size: 0.09, anchors: [[PW.x, PW.z], [tileX(8), tileZ(9)], [tileX(4), tileZ(11)]], roam: 2.2, height: [0.3, 1.4], day: 0, night: 0 }),
    smoke: life.puffs({ at: LIFE.chimneys, perEmitter: 3, life: 4.5, rise: 0.45, size: [0.2, 0.45], colors: ['#f0e8da', '#e4dccc'] }),
    clouds: life.cloudShadows({ count: 5, day: 0, night: 0 }),
    mist: life.mist({ count: 24, size: [6, 9], alpha: 0.13, y: 0.6, color: '#e6e9e4', day: 0, night: 0 }),
  };
  for (const [h, behaviour] of LIFE.creatures) life.critter(h.group, { behaviour, hero: hero.group.position, walk, roam: 1.2 });
  for (const [h, roam] of LIFE.floaters) life.critter(h.group, { behaviour: 'float', roam });
  H.onStep((t, dt) => life.update(dt, H.target));
  // rain on the water: printed rings that step outward on the stream and the pond (three ring prints swapped in turn,
  // never scaled or faded), as many as the rain is heavy
  let rainNow = 0;
  const ringMats = [0.3, 0.58, 0.86].map((k) => { const m = new THREE.MeshBasicMaterial({ map: overlayTex(64, 64, (g, w) => { g.strokeStyle = 'rgba(238,244,248,0.9)'; g.lineWidth = 2.6 - k; g.beginPath(); g.arc(w / 2, w / 2, w / 2 * k, 0, 7); g.stroke(); }), transparent: true, depthWrite: false }); m.polygonOffset = true; m.polygonOffsetFactor = -1; return m; });
  const rippleSites = [], rr0 = rngOf(303);
  while (rippleSites.length < 180) {
    if (rr0() < 0.5) { const i = Math.floor(rr0() * (STREAM.length - 1)), [ax, az] = STREAM[i], [bx, bz] = STREAM[i + 1], u = rr0(), l = Math.hypot(bx - ax, bz - az) || 1, o = (rr0() - 0.5) * 1.6, x = ax + (bx - ax) * u - (bz - az) / l * o, z = az + (bz - az) * u + (bx - ax) / l * o; if (z > -40 && !(Math.abs(x - BRIDGE.x) < bridge.ext && Math.abs(z - BRIDGE.z) < bridge.hw + 0.4)) rippleSites.push([x, z]); }
    else { const a = rr0() * 6.283, q = Math.sqrt(rr0()) * 0.85, x = PW.x + Math.cos(a) * PW.rx * q, z = PW.z + Math.sin(a) * PW.rz * q; if (!pond.onDeck(x, z) && Math.hypot(x - PAV.x, z - PAV.z) > PAV.s * 0.75) rippleSites.push([x, z]); }
  }
  const ringGeo = new THREE.PlaneGeometry(1.1, 1.1), rings = Array.from({ length: 30 }, (_, i) => { const m = new THREE.Mesh(ringGeo, ringMats[0]); m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 2; H.scene.add(m); return { m, t: -rr0() * 1.2, i }; });
  if (!WINTER) H.onStep((t, dt) => {
    const n = Math.round(rings.length * Math.min(1, rainNow * 1.2));
    for (const r of rings) {
      r.t += dt;
      if (r.t < 0) { r.m.visible = false; continue; }
      const st = Math.floor(r.t / 0.16);
      if (st > 2) { r.t = -rr0() * 0.7; r.m.visible = false; continue; }
      if (st === 0 && !r.m.visible) { if (r.i >= n) { r.t = -0.3; continue; } const [x, z] = rippleSites[Math.floor(rr0() * rippleSites.length)]; r.m.position.set(x, 0.035, z); }
      r.m.visible = true; r.m.material = ringMats[st];
    }
  });
  H.onRestart(() => life.reset(H.target));

  // ---- 11. light over time: the clock's mood blended with the weather's ---------------------------------------------
  const C = (h) => new THREE.Color(h);
  const DAYS = [
    { key: '#ffe0bc', ki: 3.0, dir: [-0.8, 0.95, 0.55], fill: '#f2dcc8', fi: 0.8, sky: '#fff0dc', skyG: '#a8a078', si: 0.42, leak: PAL.leak, wrap: 0.3, glow: 0.35, lamp: 0.001 },
    { key: '#ffe2b4', ki: 3.2, dir: [-0.75, 1.15, 0.5], fill: '#f0dcc0', fi: 0.75, sky: '#fff2d6', skyG: '#98a070', si: 0.42, leak: PAL.leak, wrap: 0.3, glow: 0.35, lamp: 0.001 },
    { key: '#ffd8a8', ki: 3.0, dir: [-0.85, 0.85, 0.55], fill: '#f0d6bc', fi: 0.8, sky: '#ffeccc', skyG: '#b09068', si: 0.42, leak: PAL.leak, wrap: 0.3, glow: 0.35, lamp: 0.001 },
    { key: '#fff0e0', ki: 2.8, dir: [-0.8, 0.95, 0.55], fill: '#b8c4dc', fi: 0.85, sky: '#eef2f8', skyG: '#9aa2b8', si: 0.45, leak: '#6a72aa', wrap: 0.3, glow: 0.35, lamp: 0.001 },
  ];
  const postDay = (s) => ({ exposure: s === 3 ? 0.8 : 0.82, contrast: 1.18, tint: s === 3 ? [1.0, 0.99, 1.0] : [1.03, 0.985, 0.98], saturation: s === 3 ? 0.9 : 0.96, haze: s === 3 ? '#c9cfdc' : '#d8c79a', hazeStart: 34, hazeEnd: 95, hazeAmount: 0.3, vignette: 0.03, vignetteColor: '#2a170b', shadowTint: s === 3 ? '#283050' : '#3a200c', shadowLift: 0.03 });
  const M = {
    day: { ...DAYS[season], post: postDay(season) },
    dawn: { key: '#ffc6a0', ki: 2.4, dir: [-0.9, 0.45, 0.5], fill: '#a8a2d0', fi: 1.0, sky: '#e8d0dc', skyG: '#76688a', si: 0.6, leak: '#7a5080', wrap: 0.32, glow: 0.9, lamp: 2.5,
      post: { exposure: 0.9, contrast: 1.14, tint: [1.02, 0.98, 1.0], saturation: 0.94, haze: '#d6b8c4', hazeStart: 30, hazeEnd: 90, hazeAmount: 0.35, vignette: 0.08, vignetteColor: '#1e1630', shadowTint: '#2a2048', shadowLift: 0.03 } },
    golden: { key: '#ffc890', ki: 3.4, dir: [-0.85, 0.52, 0.5], fill: '#b9bcd8', fi: 0.8, sky: '#ffe6c8', skyG: '#8a7a70', si: 0.4, leak: '#8f5034', wrap: 0.3, glow: 0.5, lamp: 0.001,
      post: { exposure: 0.86, contrast: 1.18, tint: [1.02, 0.99, 0.98], saturation: 1.0, haze: '#e6c08a', hazeStart: 34, hazeEnd: 95, hazeAmount: 0.3, vignette: 0.05, vignetteColor: '#2a170b', shadowTint: '#3a200c', shadowLift: 0.03 } },
    dusk: { key: '#ffb38a', ki: 3.0, dir: [-0.866, 0.45, 0.5], fill: '#6f63a8', fi: 1.3, sky: '#a898d0', skyG: '#5a4a78', si: 1.0, leak: '#6a4a8a', wrap: 0.32, glow: 1.1, lamp: 6,
      post: { exposure: 1.0, contrast: 1.15, tint: [1.02, 0.97, 1.0], saturation: 0.95, haze: WINTER ? '#a9a6c8' : '#b88fa8', hazeStart: 24, hazeEnd: 80, hazeAmount: 0.4, vignette: 0.12, vignetteColor: '#1a1430', shadowTint: '#1e2050', shadowLift: 0.03 } },
    night: { key: '#c8d6ff', ki: 1.6, dir: [-0.8, 0.95, 0.55], fill: '#7890d0', fi: 0.7, sky: '#3a56b0', skyG: '#22243a', si: 0.85, leak: '#26368a', wrap: 0.4, glow: 1.4, lamp: 4.5,
      post: { exposure: 0.95, contrast: 1.12, tint: [0.98, 0.98, 1.03], saturation: 1.12, haze: '#0e1a44', hazeStart: 14, hazeEnd: 55, hazeAmount: 0.9, vignette: 0.12, vignetteColor: '#0a0c24', shadowTint: '#141c48', shadowLift: 0.04 } },
  };
  const W = {   // weather moods (daylight versions; at night they mostly yield to the night)
    cloud: { key: '#ece6dc', ki: 2.0, fill: '#c0c6d0', fi: 1.0, sky: '#dfe2e4', skyG: '#8c8a80', si: 0.7, leak: '#5e5a6e', post: { exposure: 0.86, saturation: 0.86, contrast: 1.12, haze: '#c8c6be' } },
    rain: { key: '#cdd5e0', ki: 1.4, fill: '#8a9ab0', fi: 1.0, sky: '#a8b4c4', skyG: '#5a6070', si: 0.85, leak: '#3e4a66', glow: 0.8, lamp: 1.5, post: { exposure: 0.86, saturation: 0.78, contrast: 1.1, haze: '#97a3b2', hazeStart: 24, hazeEnd: 80, hazeAmount: 0.45, vignette: 0.1, vignetteColor: '#141c2c', shadowTint: '#1e2838' } },
    storm: { key: '#aeb8d4', ki: 0.85, fill: '#56628a', fi: 0.9, sky: '#56648a', skyG: '#262c3c', si: 0.85, leak: '#262e50', glow: 1.2, lamp: 3.5, post: { exposure: 0.84, saturation: 0.74, contrast: 1.12, haze: '#46526c', hazeStart: 18, hazeEnd: 70, hazeAmount: 0.55, vignette: 0.16, vignetteColor: '#0a0c1c', shadowTint: '#101830' } },
    fog: { key: '#f0e8dc', ki: 1.5, fill: '#c6d0cc', fi: 1.2, sky: '#e4e6e0', skyG: '#a0a49c', si: 0.85, leak: '#6a7a78', post: { exposure: 0.92, saturation: 0.6, contrast: 0.96, haze: '#d6d9d0', hazeStart: 1, hazeEnd: 26, hazeAmount: 0.82, vignette: 0.02 } },
    snow: { key: '#f4f0ec', ki: 2.0, fill: '#a8b8d8', fi: 1.0, sky: '#dde4f0', skyG: '#8a90a8', si: 0.72, leak: '#6870a8', post: { exposure: 0.86, saturation: 0.82, contrast: 1.1, haze: '#c6cede', hazeStart: 26, hazeEnd: 80, hazeAmount: 0.42, shadowTint: '#283050' } },
  };
  const _a = new THREE.Color(), _b = new THREE.Color();
  const lerpN = (a, b, k) => a + (b - a) * k;
  const lerpC = (a, b, k) => '#' + _a.set(a).lerp(_b.set(b), k).getHexString();   // THREE.Color is linear: mixes in linear light
  function blend(A, B, k) {
    if (k <= 0) return A; if (k >= 1 && B.post && Object.keys(B).length > 8) return B;
    const out = { ...A, post: { ...A.post } };
    for (const key in B) { if (key === 'post') continue; const va = A[key], vb = B[key]; if (vb == null || va == null) continue; out[key] = typeof va === 'number' ? lerpN(va, vb, k) : Array.isArray(va) ? va.map((v, i) => lerpN(v, vb[i], k)) : lerpC(va, vb, k); }
    for (const key in (B.post || {})) { const va = A.post[key], vb = B.post[key]; if (va == null) continue; out.post[key] = typeof va === 'number' ? lerpN(va, vb, k) : Array.isArray(va) ? va.map((v, i) => lerpN(v, vb[i], k)) : lerpC(va, vb, k); }
    return out;
  }
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function clockMood(h) {
    if (h < 5) return [M.night, 0];
    if (h < 6.6) return [blend(M.night, M.dawn, sm(5, 6, h)), 0.6];
    if (h < 8.5) return [blend(M.dawn, M.day, sm(6.6, 8.5, h)), 0.2];
    if (h < 16) return [M.day, 0];
    if (h < 17.6) return [blend(M.day, M.golden, sm(16, 17.6, h)), 0];
    if (h < 19) return [blend(M.golden, M.dusk, sm(17.6, 19, h)), 0.35];
    if (h < 20.5) return [blend(M.dusk, M.night, sm(19, 20.5, h)), 0.7];
    return [M.night, 1];
  }
  const nightOf = (h) => (h < 5 ? 1 : h < 7 ? 1 - sm(5, 7, h) : h < 18.5 ? 0 : sm(18.5, 20.5, h));
  let flash = 0, envCache = '';
  /** env: { hour, vis: { dark, rain, snow, fog, wind, cloud }, storm, wxName, snowCover, wet, season } */
  function setEnv(env, dt = 0) {
    const { hour, vis } = env, night = nightOf(hour); rainNow = vis.rain;
    let [mood] = clockMood(hour);
    const day = 1 - night * 0.75;
    const storm = sm(0.24, 0.42, vis.dark);
    const wts = [['cloud', Math.max(0, vis.cloud - 0.35) * 1.2 * (1 - vis.rain) * (1 - vis.snow)], ['rain', Math.min(1, vis.rain * 1.7) * (1 - storm)], ['storm', storm], ['fog', vis.fog], ['snow', vis.snow]];
    for (const [k, w] of wts) if (w > 0.01) mood = blend(mood, W[k], Math.min(1, w) * day * (k === 'storm' || k === 'fog' ? 0.95 : 0.85));
    if (flash > 0) mood = blend(mood, { key: '#eef2ff', ki: mood.ki + 4.5, sky: '#dde6ff', si: mood.si + 1.2, post: { exposure: (mood.post.exposure || 0.85) + 0.14 } }, Math.min(1, flash));
    const sig = JSON.stringify([mood.ki, mood.key, mood.si, mood.post.exposure, mood.post.haze, mood.glow, mood.lamp]);
    if (sig !== envCache) { H.mixMood(mood); envCache = sig; }
    // the life of the hour and the weather
    life.setNight(night);
    const fine = (1 - vis.rain) * (1 - vis.snow) * (1 - vis.fog * 0.7) * (1 - storm);
    L.rain.day = L.rain.night = Math.min(1, vis.rain * (0.55 + storm * 0.45) * 1.25);
    L.snow.day = L.snow.night = vis.snow;
    L.petals.day = L.petals.night = season === 0 ? (0.45 + vis.wind * 0.6) * (1 - vis.rain) : 0;
    L.leaves.day = L.leaves.night = season === 3 ? 0 : Math.max(0, vis.wind - (season === 2 ? 0 : 0.3)) * (season === 2 ? 1 : 0.8) + (season === 2 ? 0.35 : 0);
    L.birds.day = fine * (season === 3 ? 0.5 : 1); L.birds.night = 0.2 * fine;
    L.butterflies.day = season < 2 ? fine * (1 - vis.wind * 0.6) : 0; L.butterflies.night = 0;
    L.fireflies.day = 0; L.fireflies.night = season === 1 ? (1 - vis.rain) : season === 0 ? 0.3 * (1 - vis.rain) : 0;
    L.clouds.day = Math.min(1, vis.cloud * 1.6) * (1 - vis.fog); L.clouds.night = 0;
    L.mist.day = L.mist.night = vis.fog * 3.5 + vis.rain * 0.6;
    snowMat.opacity = WINTER ? Math.max(0.25, env.snowCover) * 0.95 : env.snowCover * 0.95;
    puddleMat.opacity = Math.min(0.9, env.wet * 0.85) * (WINTER ? 0.3 : 1);
  }
  function lightning() { flash = 1; }
  H.onStep((t, dt) => { if (flash > 0) flash = Math.max(0, flash - dt * 3.2); H.__time = t; for (let i = pendingRemove.length - 1; i >= 0; i--) if (t >= pendingRemove[i][0]) { removeHinge(pendingRemove[i][1]); pendingRemove.splice(i, 1); } });

  // ---- 12. the hero's facing, steering, picking, the tool and the outfit --------------------------------------------
  const turnG = doll.userData.turn;
  let faceWant = null, faceAt = null;
  const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const DIRA = [0, -Math.PI / 2, Math.PI / 2, Math.PI];   // heading for dirs 0 down, 1 left, 2 right, 3 up (+z = 0)
  H.onStep((t, dt) => {
    actionT = Math.max(0, actionT - dt);
    const p = hero.group.position;
    if (faceWant !== null && faceAt && Math.hypot(p.x - faceAt[0], p.z - faceAt[1]) > 0.08) faceWant = null;
    const want = faceWant === null ? 0 : wrapA(faceWant - hero.group.rotation.y);
    turnG.rotation.y += wrapA(want - turnG.rotation.y) * (1 - Math.exp(-dt * 14));
  });
  const heroAngle = () => hero.group.rotation.y + turnG.rotation.y;
  function heroDir() { const a = faceWant !== null ? faceWant : heroAngle(), fx = Math.sin(a), fz = Math.cos(a); return Math.abs(fx) > Math.abs(fz) ? (fx < 0 ? 1 : 2) : (fz > 0 ? 0 : 3); }
  function face(dir) { faceWant = DIRA[dir]; faceAt = [hero.group.position.x, hero.group.position.z]; }
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  function pick(cx, cy) {
    const r = H.renderer.domElement.getBoundingClientRect();
    ray.setFromCamera({ x: ((cx - r.left) / r.width) * 2 - 1, y: -((cy - r.top) / r.height) * 2 + 1 }, H.camera);
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    const [tx, tz] = toTile(hit.x, hit.z); return inMap(tx, tz) ? [tx, tz] : null;
  }
  function setMark(tile, ok) { if (!tile) { mark.visible = false; return; } mark.visible = true; mark.material = ok ? markMats.act : markMats.walk; mark.position.set(tileX(tile[0]), 0.05, tileZ(tile[1])); mark.scale.setScalar(1); mark.rotation.z = ((tile[0] * 7 + tile[1] * 3) % 5 - 2) * 0.05; }
  /** the mark on a thing in the house (the kang's mat, the stove top): smaller, at its height */
  function setMarkAt(x, y, z, ok) { mark.visible = true; mark.material = ok ? markMats.act : markMats.walk; mark.position.set(x, y + 0.05, z); mark.scale.setScalar(0.5); mark.rotation.z = 0.04; }
  function pickPoint(cx, cy) {
    const r = H.renderer.domElement.getBoundingClientRect();
    ray.setFromCamera({ x: ((cx - r.left) / r.width) * 2 - 1, y: -((cy - r.top) / r.height) * 2 + 1 }, H.camera);
    for (const y of [0.5, 0]) { plane.constant = -y; if (ray.ray.intersectPlane(plane, hit) && (y === 0 || pond.onDeck(hit.x, hit.z))) { plane.constant = 0; return { x: hit.x, z: hit.z }; } }
    plane.constant = 0; return null;
  }
  const facing = () => (faceWant !== null ? faceWant : heroAngle());
  // the camera's two close-ups (a controller while either is in): over the open cottage (builds.js eases house.cam) and
  // lower under the pavilion's eaves while he sits in it; both critically damped, so they never overshoot
  const PAV_VIEW = { target: new THREE.Vector3(PAV.x, 2.6, PAV.z + 0.9), dist: 40, pitch: 34, yaw: 0 };
  const pavCam = { k: 0, v: 0 }, camT = new THREE.Vector3(), _f = new THREE.Vector3(), _g = new THREE.Vector3(), RAD = Math.PI / 180;
  const ease = (c, goal, dt, T) => { const om = 2 / T, ex = Math.exp(-om * dt), dd = c.k - goal, tmp = (c.v + om * dd) * dt; c.v = (c.v - om * tmp) * ex; c.k = goal + (dd + tmp) * ex; if (Math.abs(c.k - goal) < 1e-4 && Math.abs(c.v) < 1e-4) { c.k = goal; c.v = 0; } };
  function nook(time, dt, { camera, target, view, setFocus }) {
    const hk = house.cam, Z = hk >= pavCam.k ? house.VIEW : PAV_VIEW, k = Math.max(hk, pavCam.k), e = k * k * (3 - 2 * k);
    const dist = view.dist + (Z.dist - view.dist) * e, pit = (view.pitch + Math.sin(time * 0.17) * 0.3 + (Z.pitch - view.pitch) * e) * RAD, yaw = (view.yaw + Math.sin(time * 0.21) * 0.5 + Z.yaw * e) * RAD;
    camT.lerpVectors(target, Z.target, e);
    camera.position.set(camT.x + Math.sin(yaw) * Math.cos(pit) * dist, camT.y + Math.sin(pit) * dist, camT.z + Math.cos(yaw) * Math.cos(pit) * dist);
    camera.lookAt(camT);
    const hp = hero.group.position, kd = view.dist / 66;   // the lens: on him, as the walking camera has it, then on the room
    _g.set(hp.x, 1.6 + hp.y, hp.z - 0.6).lerp(Z.target, 0.35);
    _f.set(hp.x - 3 * kd, 1.8 + hp.y, hp.z - 4 * kd).lerp(_g, e);
    setFocus(_f.x, _f.y, _f.z);
  }
  H.onStep((t, dt) => {
    const p = hero.group.position; ease(pavCam, pond.inPavilion(p.x, p.z, p.y) ? 1 : 0, dt, 0.7);
    H.setCameraController(house.cam > 0 || pavCam.k > 0 ? nook : null);
  });
  /** water right in front of him: the printed stream, the pond (from its bank or a bridge) */
  function waterAhead() {
    const p = hero.group.position, a = facing();
    for (const k of [1.1, 1.7]) { const x = p.x + Math.sin(a) * k, z = p.z + Math.cos(a) * k, [tx, tz] = toTile(x, z); if (inStream(x, z) || (inMap(tx, tz) && MAP[idx(tx, tz)] === 2 && pondTile(tx, tz) && !pond.onDeck(x, z) && !(Math.abs(x - BRIDGE.x) < bridge.ext && Math.abs(z - BRIDGE.z) < bridge.hw + 0.3))) return true; }
    return false;
  }
  let outfitKey = '';
  function setOutfit({ rain, cold }) { const k = `${!!rain}${!!cold}`; if (k === outfitKey) return; outfitKey = k; show(outfit.rain, !!rain); show(outfit.cold, !!cold && !rain); show(outfit.hat, !cold || !!rain); show(outfit.cap, !!cold && !rain); }
  function setTool(kind) { showOnly(tools, kind); }
  function swing() { actionT = 0.42; }
  function heroTile() { return toTile(hero.group.position.x, hero.group.position.z); }

  // ---- 13. start: everything rises from the page (the nearest first), the farmer stands at his door ------------------
  function start(defs) {
    tiles.forEach((t, k) => { if (t) { setSoil(k, t); setCrop(k, t, defs, { animate: false }); } });
    H.cue(0, () => { H.setOpen(true); house.fold(); });   // the rooms stay folded flat inside until he walks in
    H.start(); started = true;
    face(dir0);
  }
  // the paper sounds of the harness play only when the player turned sound on
  let soundOn = false;
  const wrapSound = () => { const rf = H.recordFlap, rs = H.recordStep; H.recordFlap = (e) => { if (soundOn) rf(e); }; H.recordStep = (e) => { if (soundOn) rs(e); }; };
  return {
    H, life, start: (defs) => { start(defs); wrapSound(); }, setSoil, setCrop, setEnv, lightning, pick, setMark, setOutfit, setTool, swing, face, heroDir, heroTile,
    heroPos: () => hero.group.position, setSound: (on) => { soundOn = on; },
    place: (tx, ty, dir = 0) => { window.__papercraft.place(tileX(tx), tileZ(ty)); window.__papercraft.steer(null); face(dir); },
    steer: (dx, dz) => window.__papercraft.steer(dx, dz),
    tileCenter: (tx, ty) => [tileX(tx), tileZ(ty)],
    cropCards, crops: { stage: cropStage },
    house, pond, bridge, hBridge, pickPoint, setMarkAt, facing, waterAhead,
    inPavilion: () => { const p = hero.group.position; return pond.inPavilion(p.x, p.z, p.y); },
    wakeAtBed: () => { house.wake(); window.__papercraft.place(...house.bedside); window.__papercraft.steer(null); face(0); },
  };
}

// the seeds the stall shows on its sacks, by season (colours only)
const SEASON_SEEDS = [{ a: '#e0566e', b: '#d8344a' }, { a: '#e5532f', b: '#f2c641' }, { a: '#e8862d', b: '#6d3f8f' }, { a: '#c4e09a', b: '#7fb6e0' }];
// the crops' looks (shape families and ripe colours; the rules live in game.js)
export const CROP_LOOK = {
  radish: { shape: 'root', color: '#e0566e' }, strawberry: { shape: 'bush', color: '#d8344a' },
  tomato: { shape: 'bush', color: '#e5532f' }, corn: { shape: 'tall', color: '#f2c641' },
  pumpkin: { shape: 'vine', color: '#e8862d' }, eggplant: { shape: 'long', color: '#6d3f8f' },
  cabbage: { shape: 'head', color: '#e4eec0' }, frostberry: { shape: 'bush', color: '#7fb6e0' },
};
