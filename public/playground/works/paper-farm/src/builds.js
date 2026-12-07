// 纸间农场 / builds.js: the built things the farmer walks into, onto and across (papercraft law 9, mechanisms.md
// section 14): the cottage that opens like a pop-up page (its front wall and roof fold away on their hinges and the
// rooms rise inside), the stone arch bridge over the stream, the zigzag bridge (九曲桥) and the pavilion (四角亭) on the
// pond. Each one is cards on hinges and the walk field reads the same construction (decks, rails, walls).
import * as THREE from 'three';
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { makeCard, platform, prismFold, FlapSpring } from 'papercraft/lib/paperkit-3d.js';
import { T, X0, Z0, HOUSE_BOX, BRIDGE } from './farm-map.js';

const D = P2.draw2, shade = P2.shade, rgba = P2.rgba;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const atBase = (x0, y0, x1, y1) => Math.abs(y0) < 1e-6 && Math.abs(y1) < 1e-6;
const plain = (c, k = 0.25) => (P) => { P.gradient(shade(c, 0.08), shade(c, -0.1), 0.5); P.felt(0.6); P.innerShade(shade(c, -0.55), { alpha: k, blurPx: 8 }); };
const boards = (c, n, vertical = false) => (P) => {      // planks / slabs: every board its own layer
  const { box } = P; plain(c)(P);
  P.layer((g) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? shade(c, -0.07) : shade(c, 0.05); const f0 = i / n, f1 = (i + 1) / n;
    if (vertical) g.fillRect(box.x0 + box.w * f0 + box.w * 0.01, box.y0 - 1, box.w * (f1 - f0) - box.w * 0.02, box.h + 2);
    else g.fillRect(box.x0 - 1, box.y0 + box.h * f0 + box.h * 0.01, box.w + 2, box.h * (f1 - f0) - box.h * 0.02); } }, c, { lip: 0.7, depth: 0.75 });
};
// a posts face: a beam along the top, posts with the gaps cut down to the base (an open construction)
function postsOutline(w, h, { beam = 0.14, pw = 0.24, step = 1.1 } = {}) {
  const n = Math.max(2, Math.round(w / step) + 1), pts = [[-w / 2, 0]];
  for (let i = 0; i < n; i++) {
    const c = -w / 2 + pw / 2 + (w - pw) * i / (n - 1), x0 = c - pw / 2, x1 = c + pw / 2;
    if (i > 0) pts.push([x0, h - beam], [x0, 0]);
    pts.push([x1, 0]); if (i < n - 1) pts.push([x1, h - beam]);
  }
  pts.push([w / 2, h], [-w / 2, h]); return pts;
}

// ---- 1. the cottage you walk into ------------------------------------------------------------------------------------
// Three hinged parts, not one box: the BACK wall on the page hinge carries the two gables (returns that swing out on its
// edges) and the roof as a lid hinged on its top edge (the rear slope, the front slope folded over it on the ridge); the
// FRONT wall stands on its own page hinge with the door cut through it. Walking in, the front slope flips back onto the
// rear one, the lid lifts and the front wall folds down toward the camera (its plastered inside face up), then the
// rooms rise from the floor in flat-stack order; walking out refolds it all in reverse. Folded at the start of the book,
// the back wall lies flat behind with the gables on its face and the lid beyond its top, the front wall lies forward.
export function buildHouse(ctx) {
  const { H, walk, WINTER, season, inkText, HC, roofPaint, gablePaint } = ctx;
  const { cx, zf, w, d, wallH, roofH } = HOUSE_BOX, OV = 0.45;
  const zb = zf - d, xl = cx - w / 2, xr = cx + w / 2, DX = HOUSE_BOX.doorX - cx, DW = HOUSE_BOX.doorW, DH = 3.1;
  const phi = Math.atan2(roofH, d / 2), S = Math.hypot(d / 2, roofH), L = S + OV;
  const card = (pts, o) => makeCard(pts, { ...H.cardOpts(cx, zf, 1, null, 0.9), ...o });
  const lidPx = H.cardOpts(cx, zf, 1, null, 0.75).pxPerUnit;
  const plaster = '#f2e8d2', plaster2 = '#e4d6b8', beam = '#7a4a2c';

  // the facade: the door is a real opening (its frame printed round the cut), couplets, the lattice window lit at night
  const frontPaint = (P) => {
    const { box } = P, W = box.w, Hh = box.h;
    P.gradient(shade(HC.wall, 0.05), HC.wall2, 0.4); P.felt(0.6);
    P.marks('dab', { color: shade(HC.wall, -0.12), alpha: 0.35, size: 0.04, density: 0.4 });
    P.layer((g) => { g.fillRect(box.x0 - 0.1, 0, W + 0.2, Hh * 0.17); }, HC.stone, { lip: 0.8, rim: 0.4 });
    P.marks('brick', { color: shade(HC.stone, -0.35), alpha: 0.5, size: 0.05, region: { x0: box.x0, x1: box.x1, y0: 0, y1: Hh * 0.16 } });
    P.layer((g) => { g.fillRect(DX - DW / 2 - 0.3, 0, DW + 0.6, DH + 0.3); }, '#4e3424', { lip: 0.7 });
    P.layer((g) => { for (const s of [-1, 1]) g.fillRect(DX + s * (DW / 2 + 0.62) - 0.22, DH * 0.12, 0.44, DH * 0.8); g.fillRect(DX - DW / 2 - 0.1, DH + 0.42, DW + 0.2, 0.4); }, HC.red, { lip: 1 });
    P.draw((g) => { for (const s of [-1, 1]) for (let k = 0; k < 5; k++) inkText(g, (s < 0 ? '春满田园绿' : '五谷又丰登')[k], DX + s * (DW / 2 + 0.62), DH * (0.84 - k * 0.15), 0.3, '#2a1a10'); inkText(g, '家和人兴', DX, DH + 0.62, 0.28, '#2a1a10'); });
    const wx = 2.6, wy = Hh * 0.38, ww = 2.4, wh = 1.6;
    P.layer((g) => { g.fillRect(wx - ww / 2 - 0.2, wy - 0.2, ww + 0.4, wh + 0.4); }, HC.wood, { lip: 0.8 });
    P.layer((g) => { g.fillRect(wx - ww / 2, wy, ww, wh); }, '#f0c070', { lip: 0.4, shadow: 0.5 });
    P.glow((g) => { g.fillRect(wx - ww / 2, wy, ww, wh); });
    P.draw((g) => { g.fillStyle = HC.wood; for (let k = 1; k < 4; k++) g.fillRect(wx - ww / 2 + ww * k / 4 - 0.04, wy, 0.08, wh); for (let k = 1; k < 3; k++) g.fillRect(wx - ww / 2, wy + wh * k / 3 - 0.04, ww, 0.08); g.fillStyle = HC.red; for (const ox of [-0.62, 0.62]) { g.save(); g.translate(wx + ox, wy + wh / 2); for (let q = 0; q < 6; q++) { g.rotate(Math.PI / 3); g.beginPath(); g.ellipse(0, 0.2, 0.09, 0.2, 0, 0, 7); g.fill(); } g.restore(); } });
    P.layer((g) => { g.fillRect(wx - ww / 2 - 0.35, wy - 0.42, ww + 0.7, 0.24); }, HC.wood, { lip: 1 });
    P.layer((g) => { for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(wx + ww / 2 + 0.45, wy + wh - k * 0.42, 0.17, 0.24, 0, 0, 7); g.fill(); } }, season === 2 ? '#e8b030' : '#c8352a', { lip: 0.9, depth: 0.6 });
  };
  // the inside of the plaster (a back print: its x runs mirrored, so the door sits at -DX)
  const insidePaint = ({ door = false, window: win = null, beamY = null } = {}) => (P) => {
    const { box } = P;
    P.gradient(plaster, plaster2, 0.5); P.felt(0.5); P.marks('dab', { color: shade(plaster2, -0.15), alpha: 0.3, size: 0.04, density: 0.35 });
    P.layer((g) => { g.fillRect(box.x0 - 0.1, 0, box.w + 0.2, 0.7); }, '#c9ae84', { lip: 0.7 });
    if (beamY) P.layer((g) => { g.fillRect(box.x0 - 0.1, beamY, box.w + 0.2, 0.28); }, beam, { lip: 0.8 });
    if (door) P.layer((g) => { g.fillRect(-DX - DW / 2 - 0.25, 0, DW + 0.5, DH + 0.25); }, beam, { lip: 0.8 });
    if (win) { const [wx, wy, ww, wh] = win; P.layer((g) => { g.fillRect(wx - ww / 2 - 0.18, wy - 0.18, ww + 0.36, wh + 0.36); }, beam, { lip: 0.8 }); P.layer((g) => { g.fillRect(wx - ww / 2, wy, ww, wh); }, '#f2d9a0', { lip: 0.3 }); P.draw((g) => { g.fillStyle = beam; for (let k = 1; k < 4; k++) g.fillRect(wx - ww / 2 + ww * k / 4 - 0.035, wy, 0.07, wh); for (let k = 1; k < 3; k++) g.fillRect(wx - ww / 2, wy + wh * k / 3 - 0.035, ww, 0.07); }); }
    P.innerShade('#5a4030', { alpha: 0.28, blurPx: 12 });
  };
  // the back wall's face is the room's far wall: plaster, a wainscot, a lit lattice window with paper-cuts
  const WIN = [-0.3, 1.9, 1.8, 1.4];
  const backFace = (P) => {
    const { box } = P, [wx, wy, ww, wh] = WIN;
    P.gradient(plaster, plaster2, 0.5); P.felt(0.5); P.marks('dab', { color: shade(plaster2, -0.15), alpha: 0.3, size: 0.04, density: 0.35 });
    P.layer((g) => { g.fillRect(box.x0 - 0.1, 0, box.w + 0.2, 0.75); }, '#c9ae84', { lip: 0.7 });
    P.layer((g) => { g.fillRect(box.x0 - 0.1, wallH - 0.38, box.w + 0.2, 0.3); }, beam, { lip: 0.8 });
    P.layer((g) => { g.fillRect(wx - ww / 2 - 0.2, wy - 0.2, ww + 0.4, wh + 0.4); }, beam, { lip: 0.8 });
    P.layer((g) => { g.fillRect(wx - ww / 2, wy, ww, wh); }, '#f6d488', { lip: 0.35, shadow: 0.5 });
    P.glow((g) => { g.fillRect(wx - ww / 2, wy, ww, wh); });
    P.draw((g) => { g.fillStyle = beam; for (let k = 1; k < 4; k++) g.fillRect(wx - ww / 2 + ww * k / 4 - 0.035, wy, 0.07, wh); for (let k = 1; k < 3; k++) g.fillRect(wx - ww / 2, wy + wh * k / 3 - 0.035, ww, 0.07);
      g.fillStyle = HC.red; for (const ox of [-0.45, 0.45]) { g.save(); g.translate(wx + ox, wy + wh / 2); for (let q = 0; q < 8; q++) { g.rotate(Math.PI / 4); g.beginPath(); g.ellipse(0, 0.16, 0.07, 0.16, 0, 0, 7); g.fill(); } g.restore(); } });
    P.layer((g) => { g.fillRect(wx - ww / 2 - 0.32, wy - 0.36, ww + 0.64, 0.18); }, beam, { lip: 1 });
    P.innerShade('#5a4030', { alpha: 0.3, blurPx: 14 });
  };
  const rafters = (P) => { const { box } = P; P.gradient('#b8946a', '#8e6a44', 0.5); P.felt(0.5); P.layer((g) => { for (let x = box.x0 + 0.5; x < box.x1; x += 1.1) g.fillRect(x, box.y0 - 1, 0.22, box.h + 2); }, '#6e4a2c', { lip: 0.8 }); P.layer((g) => { for (let y = box.y0 + 0.9; y < box.y1; y += 1.6) g.fillRect(box.x0 - 1, y, box.w + 2, 0.3); }, '#5a3a22', { lip: 0.8 }); P.innerShade('#2a1a10', { alpha: 0.35, blurPx: 12 }); };

  // FRONT: a card turned to face the camera on a hinge turned round (yaw PI): it folds down TOWARD the camera, its
  // printed face to the page and its plastered inside face up; two red door leaves stand open inward on the jambs
  const frontNode = new THREE.Group(), fg = new THREE.Group(); fg.rotation.y = Math.PI; frontNode.add(fg);
  const frontPts = [[-w / 2, 0], [DX - DW / 2, 0], [DX - DW / 2, DH], [DX + DW / 2, DH], [DX + DW / 2, 0], [w / 2, 0], [w / 2, wallH], [-w / 2, wallH]];
  fg.add(card(frontPts, { seed: 701, paint: frontPaint, back: insidePaint({ door: true, window: [-2.6, wallH * 0.38, 2.4, 1.6], beamY: wallH - 0.38 }), backRes: 0.45, folds: atBase }));
  const leafPaint = (s) => (P) => { const { box } = P; P.gradient(shade(HC.door, 0.08), shade(HC.door, -0.1), 0.5); P.felt(0.5); P.layer((g) => { g.fillRect(box.x0 + 0.12, 0.25, box.w - 0.24, box.h - 0.5); }, shade(HC.door, 0.06), { lip: 0.6 }); P.draw((g) => { g.fillStyle = HC.gold; for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) { g.beginPath(); g.arc(box.x0 + 0.28 + c * (box.w - 0.56) / 2, 0.55 + r * 0.5, 0.045, 0, 7); g.fill(); } g.beginPath(); g.arc(s < 0 ? box.x1 - 0.18 : box.x0 + 0.18, box.h * 0.5, 0.1, 0, 7); g.fill(); }); P.innerShade('#3a1008', { alpha: 0.3, blurPx: 6 }); };
  const leaves = [-1, 1].map((s) => { const pv = new THREE.Group(); pv.position.set(DX + s * DW / 2, 0.01, -0.09); const lw = DW / 2 - 0.04; pv.add(card(s < 0 ? [[0, 0], [lw, 0], [lw, DH - 0.04], [0, DH - 0.04]] : [[-lw, 0], [0, 0], [0, DH - 0.04], [-lw, DH - 0.04]], { seed: 705 + s, paint: leafPaint(s), back: 'mirror', folds: [] })); fg.add(pv); return [pv, s]; });
  frontNode.userData.follow = (p) => { const a = 1.3 * sm(0.55, 1, p); for (const [pv, s] of leaves) pv.rotation.y = s < 0 ? a : -a; };
  const hFront = H.popup(null, null, { node: frontNode, height: wallH, x: cx, z: zf, yaw: Math.PI, level: true });

  // BACK: the far wall, its gables (returns) and the roof lid
  const backNode = new THREE.Group();
  backNode.add(card(P2.shape.rect(w, wallH), { seed: 711, paint: backFace, back: 'kraft', folds: ['bottom', 'left', 'right'] }));
  const gd = d - 0.1, gableIn = insidePaint({ beamY: wallH - 0.38 });
  const gR = new THREE.Group(); gR.position.set(w / 2, 0, 0.1);
  gR.add(card([[-gd, 0], [0, 0], [0, wallH], [-gd / 2, wallH + roofH], [-gd, wallH]], { seed: 713, paint: gablePaint, back: gableIn, backRes: 0.45, folds: (x0, y0, x1, y1) => atBase(x0, y0, x1, y1) || (Math.abs(x0) < 1e-6 && Math.abs(x1) < 1e-6) }));
  const gL = new THREE.Group(); gL.position.set(-w / 2, 0, 0.2);
  gL.add(card([[0, 0], [gd, 0], [gd, wallH], [gd / 2, wallH + roofH], [0, wallH]], { seed: 715, paint: gablePaint, back: gableIn, backRes: 0.45, folds: (x0, y0, x1, y1) => atBase(x0, y0, x1, y1) || (Math.abs(x0) < 1e-6 && Math.abs(x1) < 1e-6) }));
  backNode.add(gR, gL);
  // the lid: the rear slope hinged on the wall top, the front slope on the ridge (tiles printed on the face, rafters
  // on the back: the slope cards are turned round so the face looks up)
  const slope = (seed, y0, y1, fold) => { const hold = new THREE.Group(); hold.rotation.y = Math.PI; hold.add(card(P2.shape.rect(w + 2 * OV, y1 - y0).map(([x, y]) => [x, y + y0]), { seed, paint: roofPaint, back: rafters, backRes: 0.3, folds: [fold], pxPerUnit: lidPx })); return hold; };
  const lidA = new THREE.Group(); lidA.position.set(0, wallH, -0.03); lidA.add(slope(721, -OV, S, 'top'));
  const lidB = new THREE.Group(); lidB.position.set(0, S, -0.11); lidB.add(slope(723, 0, L, 'bottom')); lidA.add(lidB);
  backNode.add(lidA);
  // the wall pieces: a New Year print (年画) above the kang and a tear-off calendar, hinged on their bottom edges: folded
  // they hang down flat on the wall (their backs out); they swing up into place last
  // the furniture and the wall pieces are cut after the book has risen, a piece every other frame (they lie folded inside
  // the shut house until he walks in; walking in first cuts the rest at once): the page builds as fast as before
  const furnish = [];
  const wallPieces = [];
  const hangOn = (pts, paint, x, y, seed) => { const pv = new THREE.Group(); pv.position.set(x, y, 0.07); const c = card(pts, { seed, paint, folds: ['bottom'] }); pv.add(c); backNode.add(pv); const s = new FlapSpring({ p: 0, size: 0.3 }); wallPieces.push({ pv, s }); pv.rotation.x = Math.PI; return pv; };
  const [nhPts, nhPaint] = P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#c8302a'); D.rect(g, -0.78, 0, 1.56, 1.85, 0.04);
    g.fillStyle = ink('#f6ead0'); D.rect(g, -0.66, 0.36, 1.32, 1.36);
    g.fillStyle = ink('#f2c8a8', 'print'); D.ell(g, -0.12, 1.3, 0.3, 0.28);
    g.fillStyle = ink('#2a1a10', 'print'); D.ell(g, -0.12, 1.52, 0.22, 0.1); D.ell(g, -0.22, 1.3, 0.035, 0.04); D.ell(g, -0.02, 1.3, 0.035, 0.04);
    g.fillStyle = ink('#e0566e', 'print'); D.ell(g, -0.3, 1.2, 0.07, 0.04); D.ell(g, 0.06, 1.2, 0.07, 0.04);
    g.fillStyle = ink('#c8302a', 'print'); D.poly(g, [[-0.42, 1.04], [0.18, 1.04], [0.1, 0.62], [-0.34, 0.62]]);
    g.fillStyle = ink('#e8862d', 'print'); D.ell(g, 0.18, 0.86, 0.42, 0.2, -0.5); D.poly(g, [[0.5, 1.12], [0.66, 1.3], [0.62, 1.02]]);
    g.fillStyle = ink('#f2c641', 'print'); for (let k = 0; k < 4; k++) D.ell(g, 0.02 + k * 0.12, 0.92 - k * 0.07, 0.05, 0.035);
    g.fillStyle = ink('#5f8f4a', 'print'); D.ell(g, -0.5, 0.56, 0.14, 0.08); D.ell(g, 0.48, 0.5, 0.12, 0.07);
  }, { w: 1.7, h: 1.95, name: 'nianhua' });
  furnish.push(() => hangOn(nhPts, (P) => { nhPaint(P); P.draw((g) => inkText(g, '年年有余', 0, 0.18, 0.22, '#f6e8c8')); }, -3.8, 2.05, 731));
  const [calPts, calPaint] = P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#c8302a'); D.rect(g, -0.5, 0.86, 1.0, 0.34, 0.03);
    g.fillStyle = ink('#f8f2e2'); D.rect(g, -0.46, 0, 0.92, 0.9);
    g.fillStyle = ink('#e8b84a', 'print'); D.rect(g, -0.12, 1.14, 0.24, 0.1);
    g.fillStyle = ink('#9a8a70', 'print'); for (let k = 0; k < 3; k++) D.rect(g, -0.36, 0.1 + k * 0.08, 0.72, 0.025);
  }, { w: 1.1, h: 1.3, name: 'calendar' });
  furnish.push(() => hangOn(calPts, (P) => { calPaint(P); P.draw((g) => { inkText(g, '农历', 0, 1.03, 0.17, '#f6e8c8'); inkText(g, '初八', 0, 0.55, 0.34, '#c8302a'); }); }, 1.75, 2.05, 733));
  const lidSA = new FlapSpring({ p: 0, size: 0.9 }), lidSB = new FlapSpring({ p: 0, size: 0.8 });
  backNode.userData.follow = (p) => {
    const k1 = sm(0.1, 0.6, p);
    gR.rotation.y = (Math.PI / 2) * k1; gL.rotation.y = -(Math.PI / 2) * k1;
    const oA = Math.max(lidSA.p, 1 - sm(0.4, 0.8, p)), oB = Math.min(1, Math.max(lidSB.p, 1 - sm(0.62, 1, p)));
    lidA.rotation.x = (Math.PI / 2 - phi) * (1 - oA) - 0.12 * Math.max(0, lidSA.p);
    lidB.rotation.x = 2 * phi - (Math.PI + 2 * phi) * oB;
    for (const { pv, s } of wallPieces) pv.rotation.x = Math.PI * Math.abs(1 - s.p) * (1 - 0 * p);
  };
  const hBack = H.popup(null, null, { node: backNode, height: wallH + roofH, x: cx, z: zb, yaw: 0, level: true });
  H.glowing(hFront.group); H.glowing(hBack.group);

  // ---- the rooms: a kang (炕) with a quilt, a stove (灶台), a table with stools and an oil lamp, a cupboard, a cat
  // asleep on its mat; each rises on its own hinge from the floor
  const rooms = [];   // [hinge, z] nearest first
  const IN = (x, z) => H.cardOpts(cx + x, zf + z, 1, null, 0.8);
  const placeIn = (node, x, z, height, parent = null) => { const h = H.popup(null, null, { node, height, x: parent ? x : cx + x, z: parent ? z : zf + z, yaw: 0, level: true, parent, order: 60 }); rooms.push([h, parent ? -9 : z]); return h; };
  const brick = (c) => (P) => { plain(c)(P); P.marks('brick', { color: shade(c, -0.38), alpha: 0.5, size: 0.12 }); };
  // the kang: a brick bed with a fire mouth, a woven mat on top, two pillows, a folded quilt (a box of its own)
  const kangFront = (P) => { const { box } = P; brick('#a88e78')(P); P.layer((g) => { g.fillRect(box.x0 - 0.1, box.y1 - 0.18, box.w + 0.2, 0.2); }, '#7a3e24', { lip: 0.9 }); P.layer((g) => { g.beginPath(); g.moveTo(-0.32, 0); g.lineTo(-0.32, 0.32); g.arc(0, 0.32, 0.32, Math.PI, 0, true); g.lineTo(0.32, 0); g.closePath(); g.fill(); }, '#2a1a10', { lip: 0.5 }); P.glow((g) => { g.beginPath(); g.ellipse(0, 0.12, 0.2, 0.1, 0, 0, 7); g.fill(); }); };
  const kangTop = (P) => { const { box } = P; P.gradient('#dcc490', '#c8ac74', 0.5); P.felt(0.5); P.marks('stripe', { color: '#9a7a48', alpha: 0.3, size: 0.06, angle: 0.8 }); P.marks('stripe', { color: '#9a7a48', alpha: 0.25, size: 0.06, angle: -0.8 }); P.layer((g) => { g.fillRect(box.x0, 0, box.w, 0.16); }, '#7a3e24', { lip: 0.9 }); P.layer((g) => { for (const x of [-1.25, -0.45]) { g.beginPath(); g.ellipse(x, 1.25, 0.36, 0.22, 0, 0, 7); g.fill(); } }, '#e8d8b0', { lip: 0.9, depth: 0.8 }); P.draw((g) => { g.fillStyle = '#c8302a'; for (const x of [-1.25, -0.45]) { g.beginPath(); g.arc(x, 1.25, 0.08, 0, 7); g.fill(); } }); };
  furnish.push(() => { const kang = prismFold([[-1.9, 0], [1.9, 0], [1.9, -3.0], [-1.9, -3.0]], { h: 1.2, roof: 'flat', paper: H.paper, seed: 741, paints: { wall: [kangFront, brick('#9a826e')], roof: kangTop }, print: IN(-3.8, -5.6) });
  placeIn(kang, -3.8, -(d - 3.15), 1.2);
  const quiltPaint = (P) => { const { box } = P; P.gradient('#d8453a', '#b8302a', 0.5); P.felt(0.5); P.layer((g) => { for (let i = 0; i < 9; i++) { const x = box.x0 + box.w * (0.08 + 0.84 * ((i * 0.37) % 1)), y = box.y0 + box.h * (0.25 + 0.5 * ((i * 0.61) % 1)); for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; g.beginPath(); g.arc(x + Math.cos(t) * 0.09, y + Math.sin(t) * 0.09, 0.07, 0, 7); g.fill(); } } }, '#f2c641', { lip: 0.8, depth: 0.6 }); P.layer((g) => { for (let y = box.y0 + 0.12; y < box.y1; y += 0.22) g.fillRect(box.x0 - 0.1, y, box.w + 0.2, 0.05); }, '#e8a0a8', { lip: 0.5 }); P.innerShade('#4a1008', { alpha: 0.3, blurPx: 6 }); };
  const quilt = prismFold([[-1.55, 0], [1.55, 0], [1.55, -1.0], [-1.55, -1.0]], { h: 0.55, roof: 'flat', paper: H.paper, seed: 743, paints: { wall: quiltPaint, roof: quiltPaint }, print: IN(-3.8, -7) });
  placeIn(quilt, 0.15, -0.35, 0.55, kang.userData.top); });
  // the stove: brick, a fire mouth that glows, an iron wok and a wooden lid on its tiled top
  const stoveFront = (P) => { const { box } = P; brick('#b49a82')(P); P.layer((g) => { g.fillRect(box.x0 - 0.1, box.y1 - 0.16, box.w + 0.2, 0.18); }, '#e8e0d0', { lip: 0.9 }); P.layer((g) => { g.beginPath(); g.moveTo(-0.38, 0.12); g.lineTo(-0.38, 0.5); g.arc(0, 0.5, 0.38, Math.PI, 0, true); g.lineTo(0.38, 0.12); g.closePath(); g.fill(); }, '#2a1a10', { lip: 0.5 }); P.layer((g) => { g.beginPath(); g.ellipse(0, 0.3, 0.26, 0.16, 0, 0, 7); g.fill(); }, '#e8762a', { lip: 0.3 }); P.glow((g) => { g.beginPath(); g.ellipse(0, 0.3, 0.26, 0.18, 0, 0, 7); g.fill(); }); P.layer((g) => { for (const a of [-0.3, 0.1, 0.35]) { g.save(); g.translate(0, 0.16); g.rotate(a); g.fillRect(-0.55, -0.04, 0.6, 0.08); g.restore(); } }, '#6e4428', { lip: 0.8 }); };
  const stoveTop = (P) => { const { box } = P; P.gradient('#ece4d4', '#d8ccb6', 0.5); P.felt(0.5); P.marks('brick', { color: '#a89a84', alpha: 0.35, size: 0.1 }); P.layer((g) => { g.beginPath(); g.arc(0, 1.45, 0.7, 0, 7); g.fill(); }, '#3a3430', { lip: 0.9 }); P.layer((g) => { g.beginPath(); g.arc(0, 1.45, 0.53, 0, 7); g.fill(); }, '#1e1a18', { lip: 0.4 }); P.layer((g) => { g.beginPath(); g.arc(0.06, 1.48, 0.55, -0.3, Math.PI * 0.85); g.closePath(); g.fill(); }, '#a8703e', { lip: 0.9, depth: 0.7 }); P.layer((g) => { g.beginPath(); g.arc(0, 0.55, 0.32, 0, 7); g.fill(); }, '#4a4440', { lip: 0.9 }); P.layer((g) => { g.fillRect(-0.62, 0.62, 0.62, 0.07); }, '#8a5a34', { lip: 0.9 }); };
  furnish.push(() => { const stove = prismFold([[-1.0, 0], [1.0, 0], [1.0, -2.4], [-1.0, -2.4]], { h: 1.3, roof: 'flat', paper: H.paper, seed: 751, paints: { wall: [stoveFront, brick('#a88e78')], roof: stoveTop }, print: IN(4.8, -4.4) });
  placeIn(stove, 4.85, -3.0, 1.3); });
  // the cupboard: open shelves of blue-and-white bowls over two lattice doors
  const cupFront = (P) => { const { box } = P; P.gradient('#9a6238', '#7a4a2a', 0.5); P.felt(0.5); P.layer((g) => { g.fillRect(-0.95, 1.65, 1.9, 1.2); }, '#4a2c18', { lip: 0.5 }); P.layer((g) => { g.fillRect(-0.95, 2.2, 1.9, 0.08); }, '#8a5634', { lip: 0.8 }); P.layer((g) => { for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(-0.66 + k * 0.44, 1.83, 0.18, 0.14, 0, 0, Math.PI, true); g.closePath(); g.fill(); } for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(-0.5 + k * 0.5, 2.55, 0.21, 0.24, 0, 0, 7); g.fill(); } }, '#eef2f6', { lip: 0.9, depth: 0.7 }); P.draw((g) => { g.strokeStyle = '#3f6f9f'; g.lineWidth = 0.04; for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(-0.82 + k * 0.44, 1.78); g.lineTo(-0.5 + k * 0.44, 1.78); g.stroke(); } for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(-0.5 + k * 0.5, 2.55, 0.11, 0, 7); g.stroke(); } }); for (const s of [-1, 1]) { P.layer((g) => { g.fillRect(s < 0 ? -0.95 : 0.04, 0.22, 0.91, 1.3); }, '#8a5432', { lip: 0.8 }); P.draw((g) => { g.strokeStyle = '#5a3420'; g.lineWidth = 0.05; const x0 = s < 0 ? -0.85 : 0.14; for (let k = 0; k <= 3; k++) { g.beginPath(); g.moveTo(x0 + k * 0.237, 0.32); g.lineTo(x0 + k * 0.237, 1.42); g.stroke(); } for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(x0, 0.32 + k * 0.275); g.lineTo(x0 + 0.71, 0.32 + k * 0.275); g.stroke(); } g.fillStyle = '#e8b84a'; g.beginPath(); g.arc(s * 0.12, 0.85, 0.05, 0, 7); g.fill(); }); } P.layer((g) => { g.fillRect(box.x0 - 0.1, box.y1 - 0.18, box.w + 0.2, 0.2); }, '#6a3c22', { lip: 1 }); P.innerShade('#2a1408', { alpha: 0.3, blurPx: 8 }); };
  furnish.push(() => { const cupboard = prismFold([[-1.1, 0], [1.1, 0], [1.1, -1.0], [-1.1, -1.0]], { h: 3.0, roof: 'flat', paper: H.paper, seed: 761, paints: { wall: [cupFront, plain('#7a4a2a')], roof: plain('#8a5634') }, print: IN(4.6, -8) });
  placeIn(cupboard, 4.6, -(d - 1.15), 3.0); });
  // the table (八仙桌) and stools: decks on legs (a parallel fold: legs face, top, legs support), the lamp on top
  const legs = (w2, h2, inset = 0.16, apron = 0.3) => [[-w2 / 2, 0], [-w2 / 2 + inset, 0], [-w2 / 2 + inset, h2 - apron], [w2 / 2 - inset, h2 - apron], [w2 / 2 - inset, 0], [w2 / 2, 0], [w2 / 2, h2], [-w2 / 2, h2]];
  const wood = (c) => (P) => { plain(c)(P); P.marks('tick', { color: shade(c, -0.35), alpha: 0.3, size: 0.05, angle: 0 }); };
  const STOOLS = [[0.3, -2.6], [3.3, -4.3]];
  furnish.push(() => { const table = platform({ w: 2.6, d: 1.8, h: 1.35, paper: H.paper, seed: 771, facePts: legs(2.6, 1.35), supportPts: legs(2.4, 1.35).map(([x, y]) => [x, y - 1.35]), paints: { face: wood('#8a5232'), deck: boards('#a8703e', 4, true), support: wood('#6e4026') }, print: IN(1.2, -4.6) });
  const hTable = placeIn(table, 1.2, -3.7, 1.35);

  furnish.push(() => STOOLS.map(([x, z], i) => placeIn(platform({ w: 0.8, d: 0.8, h: 0.75, paper: H.paper, seed: 781 + i * 5, facePts: legs(0.8, 0.75, 0.12, 0.16), supportPts: legs(0.72, 0.75, 0.12, 0.16).map(([a, b]) => [a, b - 0.75]), paints: { face: wood('#7a4a2c'), deck: wood('#9a6238'), support: wood('#6a3e24') }, print: IN(x, z) }), x, z, 0.75)));
  const [lampPts, lampPaint] = P2.drawnPiece((g, ink) => { g.fillStyle = ink('#8a6a3a'); D.rect(g, -0.22, 0, 0.44, 0.08, 0.03); D.rect(g, -0.05, 0.06, 0.1, 0.3); D.ell(g, 0, 0.42, 0.2, 0.08); g.fillStyle = ink('#f3e6c8'); D.ell(g, 0, 0.62, 0.14, 0.2); g.fillStyle = ink('#f2a03a', 'print'); D.ell(g, 0, 0.6, 0.05, 0.09); }, { w: 0.6, h: 0.9, name: 'oil lamp' });
  const lampCard = makeCard(lampPts, { ...IN(1, -4.6), seed: 791, paint: (P) => { lampPaint(P); P.glow((g) => { g.beginPath(); g.ellipse(0, 0.62, 0.13, 0.19, 0, 0, 7); g.fill(); }); }, folds: ['bottom'] });
  const lampG = new THREE.Group(); lampG.add(lampCard);
  placeIn(lampG, 0.55, -0.9, 0.9, table.userData.deck);
  const [potPts, potPaint] = P2.drawnPiece((g, ink) => { g.fillStyle = ink('#8a5a34'); D.rect(g, -0.62, 0, 1.24, 0.07, 0.03); g.fillStyle = ink('#eef2f6'); D.ell(g, -0.2, 0.28, 0.26, 0.24); D.poly(g, [[-0.4, 0.3], [-0.6, 0.46], [-0.56, 0.5], [-0.36, 0.4]]); D.ell(g, 0.3, 0.14, 0.1, 0.09); D.ell(g, 0.5, 0.14, 0.1, 0.09); g.fillStyle = ink('#3f6f9f', 'print'); D.rect(g, -0.44, 0.28, 0.48, 0.05); D.ell(g, -0.2, 0.52, 0.08, 0.05); D.rect(g, 0.22, 0.14, 0.16, 0.03); D.rect(g, 0.42, 0.14, 0.16, 0.03); }, { w: 1.3, h: 0.7, name: 'teapot' });
  placeIn((() => { const gg = new THREE.Group(); gg.add(makeCard(potPts, { ...IN(1, -4.6), seed: 793, paint: potPaint, folds: ['bottom'] })); return gg; })(), -0.6, -1.0, 0.6, table.userData.deck); });
  // the cat asleep on its straw mat (the mat is printed on the floor) in front of the warm stove
  const [catPts, catPaint] = P2.drawnPiece((g, ink) => {
    const c = season === 3 ? '#e0a050' : '#d89048';
    g.fillStyle = ink(c); D.ell(g, 0, 0.34, 0.62, 0.32); D.ell(g, 0.5, 0.36, 0.26, 0.24); D.poly(g, [[0.36, 0.5], [0.42, 0.74], [0.52, 0.54]]); D.poly(g, [[0.6, 0.54], [0.7, 0.72], [0.74, 0.48]]);
    g.fillStyle = ink(shade(c, 0.12)); D.ell(g, -0.1, 0.12, 0.66, 0.12);
    g.fillStyle = ink(shade(c, -0.28), 'print'); for (let k = 0; k < 4; k++) D.rect(g, -0.42 + k * 0.2, 0.42, 0.07, 0.2); D.rect(g, 0.4, 0.3, 0.14, 0.025); D.rect(g, 0.56, 0.3, 0.14, 0.025);
    g.fillStyle = ink(shade(c, 0.2), 'print'); D.ell(g, 0.56, 0.24, 0.1, 0.06);
  }, { w: 1.5, h: 0.85, name: 'sleeping cat' });
  furnish.push(() => { const catG = new THREE.Group(); catG.add(makeCard(catPts, { ...IN(-3.6, -2.0), seed: 795, paint: catPaint, folds: ['bottom'] }));
  const hCat = placeIn(catG, -3.6, -2.0, 0.8); });
  const sortRooms = () => rooms.sort((a, b) => b[1] - a[1]);
  const furnishAll = () => { if (!furnish.length) return; while (furnish.length) furnish.shift()(); sortRooms(); };
  let fTick = 0;

  // ---- the walk: the house's own walls (a gap at the door), the furniture; the floor opens only inside ------------------
  const R = 0.22;
  walk.wall(xl, zb, xr, zb, { r: R, name: 'house back wall' });
  walk.wall(xl, zb, xl, zf, { r: R, name: 'house west wall' });
  walk.wall(xr, zb, xr, zf, { r: R, name: 'house east wall' });
  const doorL = cx + DX - DW / 2, doorR = cx + DX + DW / 2;
  walk.wall(xl, zf, doorL, zf, { r: R, name: 'house front' }); const fw1 = walk.solids[walk.solids.length - 1];
  walk.wall(doorR, zf, xr, zf, { r: R, name: 'house front' }); const fw2 = walk.solids[walk.solids.length - 1];
  const box = (x0, z0, x1, z1, name) => { walk.wall(cx + x0, zf + z0, cx + x1, zf + z0, { r: 0.12, name }); walk.wall(cx + x1, zf + z0, cx + x1, zf + z1, { r: 0.12, name }); walk.wall(cx + x1, zf + z1, cx + x0, zf + z1, { r: 0.12, name }); walk.wall(cx + x0, zf + z1, cx + x0, zf + z0, { r: 0.12, name }); };
  box(-5.7, -(d - 0.15), -1.9, -(d - 3.15), 'kang'); box(3.85, -5.4, 5.85, -3.0, 'stove'); box(3.5, -(d - 0.15), 5.7, -(d - 1.15), 'cupboard'); box(-0.1, -5.5, 2.5, -3.7, 'table');
  for (const [x, z] of STOOLS) walk.solid(cx + x, zf + z - 0.4, 0.42);
  walk.solid(cx - 3.6, zf - 2.05, 0.5);
  const frontStands = () => hFront.p > 0.5;
  /** the house's floor for the walk field: inside the walls, the doorway, and the front strip while the wall is down */
  function floor(x, z) {
    if (x > xl && x < xr && z > zb && z < zf) return true;
    const row4 = Z0 + 4 * T;
    if (z >= zf - 0.05 && z < row4 + 0.05) { if (Math.abs(x - (cx + DX)) < DW / 2 + 0.7) return true; if (!frontStands() && x > xl && x < xr) return true; }
    return false;
  }

  // ---- open and close, the camera ---------------------------------------------------------------------------------------
  let open = false, clock = 0, frontDown = false, closedAt = -9;
  const queue = [];
  const later = (t, fn) => queue.push([clock + t, fn]);
  const flap = (size, up, x, z) => H.recordFlap?.({ size, up, pan: 0, distance: 0 });
  function setHouse(on, { instant = false } = {}) {
    if (on === open && !instant) return; open = on; queue.length = 0; furnishAll();
    if (instant) {
      lidSA.reset(on ? 1 : 0); lidSB.reset(on ? 1 : 0); hFront.reset(on ? 0 : 1); frontDown = on;
      for (const [h] of rooms) h.reset(on ? 1 : 0);
      for (const { s } of wallPieces) s.reset(on ? 1 : 0);
      cam.k = on ? 1 : 0; cam.v = 0; return;
    }
    if (on) {   // the front slope flips back, the lid lifts, the front wall drops, then the rooms rise nearest first
      lidSB.set(1); flap(0.7, true);
      later(0.16, () => { lidSA.set(1); flap(0.9, true); });
      H.fold(hFront, false, 0.12); frontDown = true;
      rooms.forEach(([h], i) => H.fold(h, true, 0.62 + i * 0.075));
      wallPieces.forEach(({ s }, i) => later(1.25 + i * 0.1, () => { s.set(1); flap(0.25, true); }));
    } else {    // the reverse: the wall pieces fold down, the rooms lie flat farthest first, the lid shuts, the wall stands
      closedAt = clock;
      wallPieces.forEach(({ s }) => s.set(0));
      rooms.slice().reverse().forEach(([h], i) => H.fold(h, false, 0.08 + i * 0.04));
      later(0.5, () => { lidSA.set(0); flap(0.9, false); });
      later(0.85, () => { lidSB.set(0); flap(0.7, false); });
    }
  }
  // the camera eases in over the open rooms (world.js's camera controller reads cam.k and this view)
  const cam = { k: 0, v: 0 };
  const VIEW = { target: new THREE.Vector3(cx + 0.6, 1.2, zf - d * 0.5), dist: 34, pitch: 58, yaw: 0 };
  // the room lamp: lit by the night like the others, dimmed while the roof is shut
  const LAMP = [cx + 1.0, 2.9, zf - 4.4]; H.lamp(...LAMP, 1.5, 9);
  let lampLight = null;
  H.onStep((t, dt) => {
    clock += dt;
    if (furnish.length && clock > 2.6 && (++fTick & 1)) { furnish.shift()(); if (!furnish.length) sortRooms(); }
    for (let i = queue.length - 1; i >= 0; i--) if (clock >= queue[i][0]) { const f = queue[i][1]; queue.splice(i, 1); f(); }
    lidSA.step(dt); lidSB.step(dt); for (const { s } of wallPieces) s.step(dt);
    for (const f of [fw1, fw2]) f.top = frontStands() ? Infinity : -Infinity;
    // in: past the door line; out: a step past it (the rooms fold, the lid shuts, the camera pulls back). The front wall
    // stands again only once he is off it (it lies across the path while the house is open)
    if (H.hero) {
      const p = H.hero.group.position, inside = p.x > xl && p.x < xr && p.z < zf - 0.15 && p.z > zb;
      const overWall = p.x > xl - 0.8 && p.x < xr + 0.8 && p.z >= zf - 0.15 && p.z < zf + wallH + 0.5;
      if (inside && !open) setHouse(true);
      else if (!inside && open && p.z > zf + 0.3) setHouse(false);
      if (!open && frontDown && !overWall) { frontDown = false; H.fold(hFront, true, Math.max(0, 0.55 - (clock - closedAt))); }
    }
    const goal = open ? 1 : 0, om = 2 / 0.55, ex = Math.exp(-om * dt);   // a critically damped ease (no overshoot)
    const dd = cam.k - goal, tmp = (cam.v + om * dd) * dt; cam.v = (cam.v - om * tmp) * ex; cam.k = goal + (dd + tmp) * ex;
    if (Math.abs(cam.k - goal) < 1e-4 && Math.abs(cam.v) < 1e-4) { cam.k = goal; cam.v = 0; }
    if (!lampLight) lampLight = H.lampLights?.find((P) => Math.abs(P.position.x - LAMP[0]) < 1e-3 && Math.abs(P.position.z - LAMP[2]) < 1e-3) || null;
    const ref = lampLight && H.lampLights.find((P) => P !== lampLight);
    if (ref) { const lv = ref.userData.k ? ref.intensity / ref.userData.k : 0; lampLight.intensity = lv * 1.5 * (0.15 + 0.85 * (1 - hFront.p * 0.9) * Math.min(1, lidSA.p + 0.1)); }
  });

  // what the farmer faces inside: the nearest of these to a point a step ahead of him
  const TARGETS = [
    { id: 'bed', x: cx - 3.8, z: zb + 3.2, y: 1.2 }, { id: 'calendar', x: cx + 1.75, z: zb + 0.25, y: 0 }, { id: 'stove', x: cx + 4.85, z: zf - 3.2, y: 1.3 },
    { id: 'cupboard', x: cx + 4.6, z: zb + 1.2, y: 0 }, { id: 'table', x: cx + 1.2, z: zf - 3.8, y: 1.35 }, { id: 'cat', x: cx - 3.6, z: zf - 2.0, y: 0 },
  ];
  // how he gets round the furniture: a few aisle points clear of everything by his feet, linked where the straight line
  // between them is clear; each thing has the aisle points it is reached from, the spot he stands on and his facing
  const IN0 = [cx + DX, zf - 1.2];
  const NODES = { D: IN0, A: [cx - 1.0, zf - 2.0], L: [cx - 1.0, zf - 3.3], B: [cx - 1.0, zb + 2.0], C: [cx + 1.75, zb + 2.0], E: [cx + 4.6, zb + 2.05], F: [cx + 1.4, zf - 1.4], G: [cx + 4.85, zf - 1.7] };
  const LINKS = {}; for (const [u, v] of ['DA', 'AL', 'LB', 'BC', 'CE', 'AF', 'DF', 'FG']) { (LINKS[u] ||= []).push(v); (LINKS[v] ||= []).push(u); }
  const STANDS = { bed: { from: 'AL', at: [cx - 3.8, zb + 4.25], dir: 3 }, calendar: { from: 'C', at: [cx + 1.75, zb + 1.2], dir: 3 }, cupboard: { from: 'E', at: null, dir: 3 },
    stove: { from: 'G', at: null, dir: 3 }, table: { from: 'F', at: [cx + 1.9, zf - 1.9], dir: 3 }, cat: { from: 'DA', at: [cx - 1.6, zf - 2.0], dir: 1 } };
  const nearestNode = ([x, z]) => Object.keys(NODES).reduce((b, k) => (Math.hypot(NODES[k][0] - x, NODES[k][1] - z) < Math.hypot(NODES[b][0] - x, NODES[b][1] - z) ? k : b), 'D');
  function nodePath(from, goals) {
    const s0 = nearestNode(from), prev = { [s0]: null }, q = [s0];
    while (q.length) { const u = q.shift(); if (goals.includes(u)) { const out = []; for (let c = u; c; c = prev[c]) out.unshift(NODES[c]); return out; } for (const v of LINKS[u]) if (!(v in prev)) { prev[v] = u; q.push(v); } }
    return [NODES[s0]];
  }
  /** waypoints from (x, z) inside (or from the door) to the spot in front of a thing, and the way he faces there */
  const pathTo = (id, from = IN0) => { const st = STANDS[id], pts = nodePath(from, st.from.split('')); if (st.at) pts.push(st.at); return { pts, dir: st.dir }; };
  /** waypoints from (x, z) inside out through the door */
  const pathOut = (from) => nodePath(from, ['D']);
  function target(angle) {
    if (!open || !H.hero) return null;
    const p = H.hero.group.position, ax = p.x + Math.sin(angle) * 1.25, az = p.z + Math.cos(angle) * 1.25;
    let best = null, bd = 1.5;
    for (const t of TARGETS) { if (t.never) continue; const dd = Math.hypot(t.x - ax, t.z - az); if (dd < bd) { bd = dd; best = t; } }
    return best;
  }
  return {
    hFront, hBack, rooms, wallPieces, floor, setHouse, target, pathTo, pathOut, TARGETS, IN0,
    get frontDown() { return frontDown; },
    get open() { return open; }, get cam() { return cam.k; }, VIEW,
    get inside() { if (!H.hero) return false; const p = H.hero.group.position; return p.x > xl && p.x < xr && p.z < zf - 0.15 && p.z > zb; },
    rect: { xl, xr, zb, zf, doorX: cx + DX },
    /** after the book first opens: the rooms and the wall pieces stay folded until he walks in */
    fold() { for (const [h] of rooms) h.reset(0); for (const { s } of wallPieces) s.reset(0); },
    bedside: [cx - 3.8, zb + 4.25],
    /** morning: the house already open around him (no fold), the camera already in */
    wake() { setHouse(true, { instant: true }); },
  };
}

// ---- 2. the stone arch bridge (石拱桥) over the stream --------------------------------------------------------------
// The construction of mechanisms.md section 14 in this world's stone: a deck of two ramps hinged on the banks (rising
// ~28 deg), each with a crown panel bent back to ~8 deg, slabs printed across; a side card along each deck edge with
// its foot on the page, the arch cut under the deck, a parapet above it, leaning out (a trough: both faces show), a
// darker second card outside for thickness, square newel posts at the ends. Folded, the deck lies flat on the water
// and the sides lie flat outward on the banks. Frame: span along local z, width along x; it animates itself.
export function archBridge({ H, WINTER, season }) {
  const span = BRIDGE.span, width = BRIDGE.width, rampAngle = 28, crownAngle = 8, rampShare = 0.55, railH = 0.95, lean = 16, arch = 0.64, thickness = 0.08;
  const STONE = WINTER ? '#c8c6c4' : '#bdb4a2', SLAB = WINTER ? '#b8b4ae' : '#a89c88';
  const g = new THREE.Group(), hs = span / 2, hw = width / 2, Rd = Math.PI / 180, A1 = rampAngle * Rd, A2 = crownAngle * Rd;
  const L1 = rampShare * hs / Math.cos(A1), z1 = hs - L1 * Math.cos(A1), h1 = L1 * Math.sin(A1), L2 = z1 / Math.cos(A2) + thickness;
  const deckH = (u) => { u = Math.abs(u); return u >= hs ? 0 : u >= z1 ? (hs - u) * Math.tan(A1) : h1 + (z1 - u) * Math.tan(A2); };
  const base = { ...H.cardOpts(BRIDGE.x, BRIDGE.z, 1, null, 1.2), thickness };
  const deckPaint = (len) => (P) => { const { box } = P, n = Math.max(3, Math.round(len / 0.55)); boards(SLAB, n)(P); P.marks('dot', { color: shade(SLAB, -0.4), alpha: 0.3, size: 0.03, density: 0.4 }); if (WINTER) P.layer((gg) => { for (const sd of [-1, 1]) { gg.beginPath(); gg.moveTo(sd * (box.w / 2 + 0.2), box.y0 - 0.2); for (let k = 0; k <= 12; k++) { const y = box.y0 + box.h * k / 12; gg.lineTo(sd * (0.55 + 0.08 * Math.sin(k * 1.7 + len)), y); } gg.lineTo(sd * (box.w / 2 + 0.2), box.y1 + 0.2); gg.closePath(); gg.fill(); } }, '#f4f6f9', { lip: 1, rim: 0.5 }); };
  const ramps = [];
  for (const s of [1, -1]) {
    const F = new THREE.Group(); F.position.set(0, 0.012, s * hs); F.rotation.y = s > 0 ? 0 : Math.PI;
    const rp = new THREE.Group(); F.add(rp);
    rp.add(makeCard(P2.shape.rect(width, L1), { ...base, seed: 801 + (s > 0 ? 1 : 2), paint: deckPaint(L1), folds: ['bottom', 'top'], back: 'kraft' }));
    const cp = new THREE.Group(); cp.position.set(0, L1, thickness * 0.6); rp.add(cp);
    cp.add(makeCard(P2.shape.rect(width, L2), { ...base, seed: 803 + (s > 0 ? 1 : 2), paint: deckPaint(L2), folds: ['bottom'], back: 'kraft' }));
    g.add(F); ramps.push({ rp, cp });
  }
  const aw = hs * arch, ah = Math.max(0.1, deckH(0) * 0.72), ext = hs * 1.06;
  const sideOutline = (top) => {
    const pts = [[-ext, 0], [-aw, 0]];
    for (let i = 1; i < 16; i++) { const a = Math.PI - Math.PI * i / 16; pts.push([Math.cos(a) * aw, Math.sin(a) * ah]); }
    pts.push([aw, 0], [ext, 0]);
    for (let i = 0; i <= 24; i++) { const x = ext - 2 * ext * i / 24; pts.push([x, deckH(x) + top * (Math.abs(x) > hs ? 0.85 : 1)]); }
    return pts;
  };
  const sidePaint = (outer) => (P) => {
    const { box } = P, c = outer ? shade(STONE, -0.12) : STONE;
    P.gradient(shade(c, 0.08), shade(c, -0.1), 0.5); P.felt(0.5);
    P.marks('brick', { color: shade(c, -0.42), alpha: 0.4, size: 0.2 });
    P.layer((gg) => { for (let i = 0; i < 11; i++) { const a0 = Math.PI * i / 11 + 0.012, a1 = Math.PI * (i + 1) / 11 - 0.012; gg.beginPath(); gg.moveTo(Math.cos(a0) * aw, Math.sin(a0) * ah); gg.lineTo(Math.cos(a0) * (aw + 0.34), Math.sin(a0) * (ah + 0.26)); gg.lineTo(Math.cos(a1) * (aw + 0.34), Math.sin(a1) * (ah + 0.26)); gg.lineTo(Math.cos(a1) * aw, Math.sin(a1) * ah); gg.closePath(); gg.fill(); } }, shade(c, 0.1), { lip: 0.8 });
    P.layer((gg) => { gg.beginPath(); for (let i = 0; i <= 48; i++) { const x = box.x0 + box.w * i / 48; (i ? gg.lineTo : gg.moveTo).call(gg, x, deckH(x) + 0.05); } gg.lineTo(box.x1 + 1, box.y1 + 1); gg.lineTo(box.x0 - 1, box.y1 + 1); gg.closePath(); gg.fill(); }, shade(c, 0.14), { rim: 0.9, lip: 0.8 });
    if (!outer) P.draw((gg) => { gg.strokeStyle = rgba(shade(c, -0.4), 0.45); gg.lineWidth = 0.035; for (let x = -hs + 0.7; x < hs - 0.4; x += 1.05) { const y0 = deckH(x) + 0.18, y1 = deckH(x + 0.8) + railH - 0.2; gg.strokeRect(x, y0, 0.8, Math.max(0.2, y1 - y0)); } });
    if (WINTER) P.layer((gg) => { gg.beginPath(); for (let i = 0; i <= 48; i++) { const x = box.x0 + box.w * i / 48; (i ? gg.lineTo : gg.moveTo).call(gg, x, deckH(x) + railH * (Math.abs(x) > hs ? 0.85 : 1) - 0.14 - 0.04 * Math.sin(i * 1.3)); } gg.lineTo(box.x1 + 1, box.y1 + 1); gg.lineTo(box.x0 - 1, box.y1 + 1); gg.closePath(); gg.fill(); }, '#f6f8fa', { lip: 1, rim: 0.5 });
    P.innerShade(shade(c, -0.6), { alpha: 0.3, blurPx: 10 });
  };
  const sides = [];
  for (const sg of [1, -1]) for (const outer of [false, true]) {
    const F = new THREE.Group(); F.position.set(sg * (hw + 0.1 + (outer ? 0.26 : 0)), 0, 0); F.rotation.y = sg > 0 ? -Math.PI / 2 : Math.PI / 2;
    const pv = new THREE.Group(); F.add(pv);
    const c = makeCard(sideOutline(outer ? railH * 0.6 : railH), { ...base, seed: 811 + (sg > 0 ? 0 : 5) + (outer ? 2 : 0), paint: sidePaint(outer), back: 'mirror', folds: ['bottom'] });
    pv.add(c);
    if (!outer) for (const ex of [-ext, ext]) {   // square newel posts at both ends, facing along the span
      const post = makeCard(P2.shape.rect(0.5, railH * 1.3), { ...base, seed: 821, paint: (P) => { plain(STONE)(P); P.layer((gg) => gg.fillRect(P.box.x0 - 0.1, P.box.y1 - 0.18, P.box.w + 0.2, 0.18), shade(STONE, 0.12), { lip: 1 }); if (WINTER) P.layer((gg) => gg.fillRect(P.box.x0 - 0.1, P.box.y1 - 0.1, P.box.w + 0.2, 0.1), '#f6f8fa', { lip: 1 }); }, folds: ['bottom'] });
      const pg = new THREE.Group(); pg.position.set(ex, 0, -0.25); pg.rotation.y = ex > 0 ? Math.PI / 2 : -Math.PI / 2; pg.add(post); pv.add(pg);
    }
    g.add(F); sides.push(pv);
  }
  g.userData.follow = (p) => {
    const kr = sm(0, 0.6, p), ks = sm(0.35, 1, p);
    for (const { rp, cp } of ramps) { rp.rotation.x = -Math.PI / 2 + A1 * kr; cp.rotation.x = -(A1 - A2) * kr; }
    for (const pv of sides) pv.rotation.x = -Math.PI / 2 + 0.01 + (Math.PI / 2 - 0.01 - lean * Rd) * ks;
  };
  g.userData.follow(1);
  g.userData.walk = { heightAt: (x, z) => (Math.abs(x) <= hw - 0.12 && Math.abs(z) <= hs + 0.12 ? deckH(z) + thickness : null) };
  g.name = 'stone bridge';
  return { g, hs, hw, ext, deckH };
}

// ---- 3. the zigzag bridge (九曲桥) and the pavilion (四角亭) on the pond ----------------------------------------------
// The bridge: four low decks on posts (each a parallel fold: a posts face along one long side, the plank deck level on
// top, a posts support along the other), joined at the bends with the next deck tucked a hair under the last; red
// railings stand on the decks with the inside of every bend left open. The pavilion: a stone plinth (a platform with
// cheeks) and on its deck a square frame of four walls cut to red columns, a painted lintel and a bench rail (美人靠),
// folding flat like a paper tube, under a pyramid roof of four triangles whose flared eaves turn up at the corners.
export const ZIGZAG = [[17.6, -2.7], [17.6, 1.2], [19.8, 1.2], [19.8, 3.9], [22.4, 3.9]];
export const PAV = { x: 23.7, z: 4.7, s: 5.0, h: 0.5, a: 4.4 };
export function buildPond({ H, walk, WINTER, inkText }) {
  const BW = 2.6, DH = 0.5, RH = 0.95;
  const WOOD = WINTER ? '#a89478' : '#b08858', POST = '#6e4e34', RED = '#a8452f';
  const left = ([dx, dz]) => [dz, -dx];
  const segs = [];
  for (let i = 0; i < ZIGZAG.length - 1; i++) {
    const [ax, az] = ZIGZAG[i], [bx, bz] = ZIGZAG[i + 1], len = Math.hypot(bx - ax, bz - az), dir = [(bx - ax) / len, (bz - az) / len];
    segs.push({ a: [ax, az], b: [bx, bz], len, dir });
  }
  const turn = (i) => { const d0 = segs[i - 1].dir, d1 = segs[i].dir; const l = left(d0); return l[0] * d1[0] + l[1] * d1[1] > 0 ? 1 : -1; };
  const rails = [];
  segs.forEach((s, i) => {
    const t0 = i === 0 ? 0 : -BW / 2, t1 = i === segs.length - 1 ? s.len : s.len + BW / 2;
    s.t0 = t0; s.t1 = t1; s.h = DH - i * 0.012;
    for (const side of [1, -1]) {
      let r0 = i === 0 ? 0.2 : (turn(i) === side ? BW / 2 : -BW / 2), r1 = i === segs.length - 1 ? s.len - (PAV.s / 2 + (s.b[0] - PAV.x)) - 0.15 : (turn(i + 1) === side ? s.len - BW / 2 : s.len + BW / 2);
      if (i === segs.length - 1) r1 = (PAV.x - PAV.s / 2) - s.a[0] - 0.1;
      const off = BW / 2 - 0.14, [lx, lz] = left(s.dir);
      const p0 = [s.a[0] + s.dir[0] * r0 + lx * off * side, s.a[1] + s.dir[1] * r0 + lz * off * side], p1 = [s.a[0] + s.dir[0] * r1 + lx * off * side, s.a[1] + s.dir[1] * r1 + lz * off * side];
      rails.push({ seg: i, p0, p1, r0, r1, side });
      walk.wall(p0[0], p0[1], p1[0], p1[1], { r: 0.16, name: 'zigzag rail' });
    }
  });
  // the decks
  const deckPaint = (n) => (P) => { boards(WOOD, n, true)(P); P.marks('tick', { color: shade(WOOD, -0.4), alpha: 0.3, size: 0.05, angle: 1.57 }); if (WINTER) P.layer((g) => { const { box } = P; g.beginPath(); g.ellipse(box.x0 + box.w * 0.4, box.y0 + box.h * 0.5, box.w * 0.3, box.h * 0.32, 0, 0, 7); g.fill(); }, '#f4f6f9', { lip: 1, rim: 0.5 }); };
  const postsPaint = (P) => { plain(POST)(P); P.marks('tick', { color: shade(POST, -0.4), alpha: 0.3, size: 0.04, angle: 1.57 }); };
  segs.forEach((s, i) => {
    const along = s.t1 - s.t0, alongX = Math.abs(s.dir[0]) > 0.5;
    const mid = (s.t0 + s.t1) / 2, mx = s.a[0] + s.dir[0] * mid, mz = s.a[1] + s.dir[1] * mid;
    const node = platform({ w: along, d: BW, h: s.h, paper: H.paper, seed: 851 + i * 9, facePts: postsOutline(along, s.h, { beam: 0.16, pw: 0.22, step: 1.2 }), supportPts: postsOutline(along * 0.98, s.h, { beam: 0.16, pw: 0.22, step: 1.2 }).map(([x, y]) => [x, y - s.h]), paints: { face: postsPaint, deck: deckPaint(Math.round(along / 0.45)), support: postsPaint }, print: H.cardOpts(mx, mz, 1, null, 0.8) });
    // the face along the long side nearer the camera's side: along x it faces south (yaw 0), along z it faces west
    const yaw = alongX ? 0 : -Math.PI / 2, ox = alongX ? mx : mx - BW / 2, oz = alongX ? mz + BW / 2 : mz;
    const h = H.popup(null, null, { node, height: s.h, x: ox, z: oz, yaw, level: true });
    node.name = 'zigzag bridge'; walk.add(node); s.node = node; s.hinge = h;
    // the railings on this deck (deck frame: x along the bridge, z from the face back)
    const toLocal = (wx, wz) => (alongX ? [wx - ox, wz - oz] : [wz - oz, ox - wx]);
    rails.filter((r) => r.seg === i).forEach((r, k) => {
      const len = Math.abs(r.r1 - r.r0); if (len < 0.3) return;
      const [x0, z0] = toLocal(...r.p0), [x1, z1] = toLocal(...r.p1), n = Math.max(2, Math.round(len / 1.0) + 1), pw = 0.14, holes = [];
      for (let q = 0; q < n - 1; q++) { const a = -len / 2 + pw / 2 + (len - pw) * q / (n - 1) + pw / 2 + 0.02, b = -len / 2 + pw / 2 + (len - pw) * (q + 1) / (n - 1) - pw / 2 - 0.02; if (b - a > 0.12) holes.push([[a, 0.1], [b, 0.1], [b, 0.44], [a, 0.44]], [[a, 0.52], [b, 0.52], [b, RH - 0.15], [a, RH - 0.15]]); }
      const railPaint = (P) => { plain(RED)(P); P.layer((g) => { g.fillRect(P.box.x0 - 0.1, RH - 0.14, P.box.w + 0.2, 0.14); }, shade(RED, 0.12), { lip: 0.9 }); if (WINTER) P.layer((g) => g.fillRect(P.box.x0 - 0.1, RH - 0.07, P.box.w + 0.2, 0.07), '#f6f8fa', { lip: 1 }); };
      H.popup(P2.shape.rect(len, RH), railPaint, { parent: node.userData.deck, x: (x0 + x1) / 2, z: (z0 + z1) / 2, yaw: 0, holes, level: true, order: 30 + i + k * 0.2 });
    });
  });
  // the plinth: a platform with a stone face, a paved deck and two cheeks that swing out on the face's sides
  const STONE = WINTER ? '#c4c2c0' : '#aea692';
  const stone = (P) => { plain(STONE)(P); P.marks('brick', { color: shade(STONE, -0.4), alpha: 0.45, size: 0.18 }); P.layer((g) => g.fillRect(P.box.x0 - 0.1, P.box.y1 - 0.1, P.box.w + 0.2, 0.1), shade(STONE, 0.14), { lip: 0.9 }); };
  const paving = (P) => { const { box } = P; plain(WINTER ? '#d4d2cc' : '#c9c0ac')(P); P.draw((g) => { g.strokeStyle = 'rgba(90,70,50,0.35)'; g.lineWidth = 0.04; for (let x = box.x0 + 0.62; x < box.x1; x += 0.62) { g.beginPath(); g.moveTo(x, box.y0); g.lineTo(x, box.y1); g.stroke(); } for (let y = box.y0 + 0.62; y < box.y1; y += 0.62) { g.beginPath(); g.moveTo(box.x0, y); g.lineTo(box.x1, y); g.stroke(); } }); };
  const plinth = platform({ w: PAV.s, d: PAV.s, h: PAV.h, paper: H.paper, seed: 881, paints: { face: stone, deck: paving, support: stone }, print: H.cardOpts(PAV.x, PAV.z, 1, null, 1.1) });
  const cheeks = [1, -1].map((s) => { const pv = new THREE.Group(); pv.position.set(s * PAV.s / 2, 0, -0.04); pv.add(makeCard(s > 0 ? [[-PAV.s, 0], [0, 0], [0, PAV.h], [-PAV.s, PAV.h]] : [[0, 0], [PAV.s, 0], [PAV.s, PAV.h], [0, PAV.h]], { ...H.cardOpts(PAV.x, PAV.z), seed: 885 + s, paint: stone, back: 'mirror', folds: ['bottom', s > 0 ? 'right' : 'left'] })); plinth.add(pv); return [pv, s]; });
  const f0 = plinth.userData.follow; plinth.userData.follow = (p) => { f0(p); const k = sm(0.2, 0.8, p); for (const [pv, s] of cheeks) pv.rotation.y = s > 0 ? -(Math.PI / 2) * k : (Math.PI / 2) * k; };
  plinth.name = 'pavilion plinth';
  const hPlinth = H.popup(null, null, { node: plinth, height: PAV.h, x: PAV.x, z: PAV.z + PAV.s / 2, yaw: 0, level: true });
  walk.add(plinth);
  // the pavilion frame on the plinth's deck
  const a = PAV.a, colH = 5.6, roofH = 2.5, E = 1.05, C = 0.4, LIN = 0.8;
  const frame = pavilionFrame({ H, a, h: colH, roofH, E, C, LIN, WINTER, inkText, base: H.cardOpts(PAV.x, PAV.z, 1, null, 0.7) });
  const hFrame = H.popup(null, null, { node: frame, parent: plinth.userData.deck, x: 0, z: -(PAV.s - a) / 2, height: colH + roofH, level: true, order: 40 });
  H.glowing(hFrame.group);
  // the walk: the bench rails on three sides, the columns, the open west side toward the bridge
  const x0 = PAV.x - a / 2, x1 = PAV.x + a / 2, z0 = PAV.z - a / 2, z1 = PAV.z + a / 2;
  for (const [ax, az, bx, bz] of [[x0, z1, x1, z1], [x1, z1, x1, z0], [x1, z0, x0, z0]]) walk.wall(ax, az, bx, bz, { r: 0.22, base: DH, name: 'pavilion bench rail' });
  for (const [px, pz] of [[x0, z0], [x0, z1]]) walk.solid(px, pz, 0.42, { base: DH });
  const inPavilion = (x, z, y = 1) => x > x0 && x < x1 && z > z0 && z < z1 && y > 0.25;
  const onDeck = (x, z) => { if (inPavilion(x, z)) return true; if (Math.abs(x - PAV.x) < PAV.s / 2 && Math.abs(z - PAV.z) < PAV.s / 2) return true; return segs.some((s) => { const px = x - s.a[0], pz = z - s.a[1], t = px * s.dir[0] + pz * s.dir[1], n = Math.abs(-px * s.dir[1] + pz * s.dir[0]); return t > s.t0 && t < s.t1 && n < BW / 2; }); };
  return { segs, rails, hPlinth, hFrame, inPavilion, onDeck, centre: [PAV.x, PAV.z] };
}

// the pavilion: a square paper tube of four wall frames (the front on the hinge, each next wall on the last one's far
// edge; the back two fold flat behind the front two) and a roof of four triangles hinged on the wall tops, each with a
// flared eave strip below its hinge whose corners kick up (飞檐), and a gourd finial riding the front triangle's apex
function pavilionFrame({ H, a, h, roofH, E, C, LIN, WINTER, inkText, base }) {
  const g = new THREE.Group(), joints = [], tris = [], sl = Math.hypot(roofH, a / 2), th = Math.atan2(a / 2, roofH), kink = 26 * Math.PI / 180;
  const RED = '#b8392c', TEAL = '#3f6f6a', GOLD = '#e8b84a', TILE = WINTER ? '#7a8288' : '#55636a', BENCH = '#8a4a2c';
  const wallPaint = (i) => (P) => {
    const { box } = P, yb = i === 3 ? 0.1 : 1.0;
    plain(TEAL)(P);
    P.layer((gg) => { gg.fillRect(-0.1, -0.1, C + 0.1, h + 0.2); gg.fillRect(a - C, -0.1, C + 0.1, h + 0.2); }, RED, { lip: 0.9 });
    P.layer((gg) => { gg.fillRect(-0.1, h - LIN, a + 0.2, LIN + 0.1); }, TEAL, { lip: 0.8, rim: 0.5 });
    P.draw((gg) => { gg.fillStyle = GOLD; gg.fillRect(C, h - LIN + 0.06, a - 2 * C, 0.05); gg.fillRect(C, h - 0.1, a - 2 * C, 0.05); gg.fillStyle = '#e8e0c8'; for (let x = C + 0.35; x < a - C - 0.2; x += 0.6) { gg.beginPath(); gg.ellipse(x, h - LIN / 2, 0.16, 0.12, 0, 0, 7); gg.fill(); } gg.fillStyle = '#c8302a'; for (let x = C + 0.35; x < a - C - 0.2; x += 0.6) { gg.beginPath(); gg.arc(x, h - LIN / 2, 0.06, 0, 7); gg.fill(); } });
    if (i !== 3) { P.layer((gg) => { gg.fillRect(-0.1, 0, a + 0.2, yb); }, BENCH, { lip: 0.8 }); P.draw((gg) => { gg.fillStyle = shade(BENCH, -0.3); for (let x = C + 0.12; x < a - C; x += 0.22) gg.fillRect(x, 0.12, 0.08, yb - 0.3); gg.fillStyle = shade(BENCH, 0.15); gg.fillRect(-0.1, yb - 0.16, a + 0.2, 0.16); }); }
    if (i === 0) { P.layer((gg) => { gg.fillRect(a / 2 - 0.75, h - LIN + 0.12, 1.5, LIN - 0.24); }, '#2a2420', { lip: 0.9 }); P.draw((gg) => inkText(gg, '荷风亭', a / 2, h - LIN / 2, 0.34, GOLD)); }
    P.innerShade('#1a1010', { alpha: 0.25, blurPx: 8 });
  };
  const roofPaint = (P) => {
    const { box } = P; P.fill(shade(TILE, -0.1));
    for (let k = 0; k < 9; k++) { const y = k * sl / 9, c = [TILE, shade(TILE, 0.1), shade(TILE, -0.06)][k % 3]; P.layer((gg) => { gg.beginPath(); gg.moveTo(-1, y); gg.lineTo(a + 1, y); gg.lineTo(a + 1, y + sl / 9 * 1.06); gg.lineTo(-1, y + sl / 9 * 1.06); gg.closePath(); gg.fill(); }, c, { lip: 0.7, rim: 0.4 }); }
    P.marks('stripe', { color: shade(TILE, -0.35), alpha: 0.2, size: 0.04, angle: 1.57 });
    P.layer((gg) => { gg.beginPath(); gg.moveTo(0, 0); gg.lineTo(a / 2, sl); gg.lineTo(a / 2 - 0.22, sl); gg.lineTo(0.22, 0); gg.closePath(); gg.moveTo(a, 0); gg.lineTo(a / 2, sl); gg.lineTo(a / 2 + 0.22, sl); gg.lineTo(a - 0.22, 0); gg.closePath(); gg.fill(); }, WINTER ? '#f4f6f9' : '#d8d0c0', { lip: 0.9, rim: 0.5 });
    if (WINTER) P.layer((gg) => { gg.beginPath(); gg.moveTo(a * 0.18, sl * 0.25); gg.lineTo(a * 0.82, sl * 0.25); gg.lineTo(a / 2, sl * 0.85); gg.closePath(); gg.fill(); }, '#f4f6f9', { lip: 1, rim: 0.5 });
    P.innerShade('#141418', { alpha: 0.25, blurPx: 8 });
  };
  const eavePts = [[-E * 0.95, -E], [a + E * 0.95, -E], [a + E * 0.95 + 0.5, -E + 0.75], [a, 0], [0, 0], [-E * 0.95 - 0.5, -E + 0.75]];
  const eavePaint = (P) => { const { box } = P; P.fill(shade(TILE, -0.05)); for (let k = 0; k < 4; k++) { const y = -E + k * E / 4; P.layer((gg) => { gg.fillRect(box.x0 - 1, y, box.w + 2, E / 4 * 1.1); }, [TILE, shade(TILE, 0.1)][k % 2], { lip: 0.7 }); } P.layer((gg) => { gg.fillRect(box.x0 - 1, -E, box.w + 2, 0.18); }, '#c8452d', { lip: 0.9 }); P.layer((gg) => { gg.beginPath(); gg.ellipse(-E * 0.95 - 0.3, -E + 0.55, 0.2, 0.12, 0.6, 0, 7); gg.ellipse(a + E * 0.95 + 0.3, -E + 0.55, 0.2, 0.12, -0.6, 0, 7); gg.fill(); }, GOLD, { lip: 0.9 }); if (WINTER) P.layer((gg) => gg.fillRect(box.x0 - 1, -0.35, box.w + 2, 0.3), '#f4f6f9', { lip: 1 }); P.innerShade('#141418', { alpha: 0.2, blurPx: 6 }); };
  const ok = (x0, y0, x1, y1) => (Math.abs(y0) < 1e-6 && Math.abs(y1) < 1e-6) || (Math.abs(x0 - x1) < 1e-6 && (Math.abs(x0) < 1e-6 || Math.abs(x0 - a) < 1e-6));
  let frameG = g, fin = null, triM = null, eaveM = null, sideM = null;   // one print for the four roof faces, the eaves and the two plain sides
  for (let i = 0; i < 4; i++) {
    const yb = i === 3 ? 0.08 : 1.0;
    const wall = makeCard([[0, 0], [a, 0], [a, h], [0, h]], { ...base, seed: 901 + i * 7, paint: wallPaint(i), back: 'mirror', holes: [[[C, yb], [a - C, yb], [a - C, h - LIN], [C, h - LIN]]], folds: ok, materials: i === 2 ? sideM : null });
    if (i === 1) sideM = wall.material;
    const holder = new THREE.Group(); if (i === 0) holder.position.x = -a / 2; holder.add(wall); frameG.add(holder);
    const tri = makeCard([[0, 0], [a, 0], [a / 2, sl]], { ...base, seed: 931 + i * 7, paint: roofPaint, folds: ['bottom'], materials: triM }); triM ||= tri.material;
    const pv = new THREE.Group(); pv.position.set(0, h, 0); pv.add(tri); holder.add(pv);
    const eave = makeCard(eavePts, { ...base, seed: 961 + i * 7, paint: eavePaint, folds: [], materials: eaveM }); eaveM ||= eave.material;
    const ep = new THREE.Group(); ep.position.z = 0.07; ep.add(eave); pv.add(ep);
    tris.push([pv, ep]);
    if (i === 0) {   // the gourd finial (宝顶) on the apex, kept upright
      const [fp, fpaint] = P2.drawnPiece((gg, ink) => { gg.fillStyle = ink('#c8a040'); D.rect(gg, -0.06, 0, 0.12, 0.3); D.ell(gg, 0, 0.42, 0.2, 0.18); D.ell(gg, 0, 0.72, 0.13, 0.13); D.rect(gg, -0.03, 0.8, 0.06, 0.18); }, { w: 0.5, h: 1.05, name: 'finial' });
      fin = new THREE.Group(); fin.position.set(a / 2, sl - 0.05, 0.02); fin.add(makeCard(fp, { ...base, seed: 991, paint: fpaint, back: 'mirror', folds: ['bottom'] })); pv.add(fin);
    }
    if (i < 3) { const j = new THREE.Group(); j.position.x = a; holder.add(j); joints.push([j, i === 1 ? Math.PI : 0]); frameG = j; }
  }
  g.userData.follow = (p) => {
    const e = sm(0.15, 0.75, p), e2 = sm(0.55, 0.95, p);
    for (const [j, f] of joints) { j.rotation.y = f + (Math.PI / 2 - f) * e; j.position.z = f ? -0.1 * (1 - e) : 0; }
    for (const [pv, ep] of tris) { pv.rotation.x = -th * e2; ep.rotation.x = -kink * e2; }
    if (fin) fin.rotation.x = th * e2;
  };
  g.userData.follow(1);
  g.name = 'pavilion';
  return g;
}
