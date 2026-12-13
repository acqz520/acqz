// 把一份 bot 源码包成可以求值的表达式：bot 文件顶层定义 function decide(state)，可选 const BOT = { name, author }。
// 网页（Web Worker）和 Node（vm）都用它，保证两边加载 bot 的方式一样。

export function wrapBot(code) {
  return '(function () {\n' + code +
    '\n;return { decide: typeof decide === "function" ? decide : null, info: (typeof BOT !== "undefined" && BOT) ? BOT : null };\n})()';
}

// 把 Math.random 换成按种子的随机数，同一种子的比赛可以完整重演。
export function seededRandomSource(seed) {
  return 'Math.random = (function (a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0;' +
    ' var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;' +
    ' return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })(' + (seed >>> 0) + ');';
}

export function botLabel(info, fallback) {
  const name = info && typeof info.name === 'string' && info.name.trim() ? info.name.trim().slice(0, 24) : fallback;
  const author = info && typeof info.author === 'string' ? info.author.trim().slice(0, 24) : '';
  return { name, author };
}
