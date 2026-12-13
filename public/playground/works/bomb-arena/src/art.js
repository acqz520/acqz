// 炸弹擂台 · 素材：art.gen.js 里的 data URL 解成图片。
// p_* 是 Kenney Particle Pack 的白图黑底，载入时按亮度转成透明度（白色 + alpha），之后可以随意上色。
import { ART } from './art.gen.js';

export const IMG = {};
let ready = false;
export const artReady = () => ready;

function lumaMask(im) {
  const c = document.createElement('canvas');
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  const x = c.getContext('2d');
  x.drawImage(im, 0, 0);
  try {
    const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const l = Math.max(p[i], p[i + 1], p[i + 2]);
      p[i] = p[i + 1] = p[i + 2] = 255; p[i + 3] = l;
    }
    x.putImageData(d, 0, 0);
    c.masked = true;
  } catch { /* 画布被判定跨源时读不了像素：保留黑底原图，只能用叠加混合 */ }
  return c;
}

export function loadArt() {
  return Promise.all(Object.entries(ART).map(([k, src]) => new Promise((res) => {
    const im = new Image();
    im.onload = () => { IMG[k] = k.startsWith('p_') ? lumaMask(im) : im; res(); };
    im.onerror = () => res();
    im.src = src;
  }))).then(() => {
    // 素材里的灰墙太浅，压暗一层再用，跟草地拉开层次
    shade('wall', 'rgba(30,40,70,.32)');
    shade('rim', 'rgba(18,24,44,.5)');
    shade('doom', 'rgba(70,10,20,.22)');
    ready = true;
  });
}
function shade(name, color) {
  const im = IMG[name];
  if (!im) return;
  const c = document.createElement('canvas');
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  const x = c.getContext('2d');
  x.drawImage(im, 0, 0);
  x.globalCompositeOperation = 'source-atop';
  x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  IMG[name] = c;
}

// 上过色的粒子图，按「图名 + 颜色」缓存
const tintCache = new Map();
export function tinted(name, color) {
  const key = name + color;
  let c = tintCache.get(key);
  if (c) return c;
  const src = IMG[name];
  if (!src) return null;
  if (!src.masked) return src;
  c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  tintCache.set(key, c);
  return c;
}

// 斜条纹（危险区、缩圈预警用）
const patCache = new Map();
export function stripes(ctx, color, size) {
  const key = color + size;
  let p = patCache.get(key);
  if (p) return p;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  x.strokeStyle = color; x.lineWidth = size * 0.28; x.lineCap = 'square';
  x.beginPath();
  for (let k = -1; k <= 1; k++) { x.moveTo(k * size, size); x.lineTo(k * size + size, 0); }
  x.stroke();
  p = ctx.createPattern(c, 'repeat');
  patCache.set(key, p);
  return p;
}
