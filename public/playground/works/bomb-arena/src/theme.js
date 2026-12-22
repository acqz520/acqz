// 炸弹擂台 · 六种地图各配一套环境（只管画面，不影响对局）。名字和 engine.js 的 MAP_STYLES 一一对应。
// 颜色成对的是 [亮, 暗]：模型共用一张调色板贴图，草色、土色按明暗换成这里的颜色。
//   floor 地砖、hedge 外圈围墙、leaf 树和草、dirt 土、stone 场内石墙、brick 缩圈砖
//   check 棋盘两种格子的明暗；bloom 辉光强度、glowAt 多亮才发光（默认 1.3）、expo 曝光（默认 0.66）；air 空气里飘的东西：pollen / petal / dust / snow / firefly / ember
export const THEMES = {
  经典棋盘: {
    label: '盛夏', sky: ['#2f8fe8', '#8fd0ff', '#dff3ff'], fog: '#bfe3ff', ground: '#6fae58', cliff: '#a8683c', sea: '#2f9fe0',
    floor: ['#b4d67c', '#6f9f4c'], hedge: ['#4c9c55', '#1f5f42'], leaf: ['#4a9f5a', '#17604a'], dirt: ['#d08a55', '#7d4526'], stone: ['#aab4c8', '#5c667e'], brick: ['#e0503f', '#8c2a26'],
    check: [1, 0.8], sun: '#fff0cf', sunI: 3.1, sunPos: [7, 15, 9], hemi: ['#d9efff', '#6a8a4a'], hemiI: 0.95, env: 0.4, bloom: 0.42, air: 'pollen',
  },
  开阔草场: {
    label: '黄昏', sky: ['#5b4a9c', '#ff9a6a', '#ffe0a0'], fog: '#ffc493', ground: '#b9a85a', cliff: '#8c4f35', sea: '#e07a5f',
    floor: ['#e6d28a', '#a8985a'], hedge: ['#93a052', '#4c5a34'], leaf: ['#e88a4a', '#a03c30'], dirt: ['#b86f45', '#643020'], stone: ['#b49a9c', '#6a5058'], brick: ['#d8443c', '#7c2024'],
    check: [1, 0.82], sun: '#ffc48c', sunI: 3.5, sunPos: [-13, 9, 6], hemi: ['#e8c8e8', '#8a6a60'], hemiI: 0.95, env: 0.32, bloom: 0.5, air: 'petal',
  },
  长廊: {
    label: '峡谷', sky: ['#3aa0d8', '#a8dcec', '#fff0d0'], fog: '#f4d9ae', ground: '#e3b673', cliff: '#b0583a', sea: '#e0a860',
    floor: ['#f4d79a', '#c99656'], hedge: ['#c98058', '#84442f'], leaf: ['#7fae4a', '#3f6b34'], dirt: ['#c4643c', '#7a3222'], stone: ['#9c8c94', '#5c4c58'], brick: ['#5a6b8c', '#2e3850'],
    check: [1, 0.86], sun: '#ffe9c0', sunI: 3.3, sunPos: [10, 14, 4], hemi: ['#e8f0ff', '#b08050'], hemiI: 0.85, env: 0.34, bloom: 0.42, air: 'dust',
  },
  碎石滩: {
    label: '雪原', sky: ['#5f8fd0', '#b8d4f0', '#f0f7ff'], fog: '#d8e8f8', ground: '#dbe8f4', cliff: '#7088a8', sea: '#7fc0e0',
    floor: ['#e6f0fa', '#a8c0dc'], hedge: ['#c4dcf2', '#6f94c0'], leaf: ['#5f9a94', '#20505c'], dirt: ['#7f92b4', '#48587c'], stone: ['#6f86ac', '#38486c'], brick: ['#e0504c', '#88282c'],
    check: [0.92, 0.72], sun: '#fff4e4', sunI: 2.5, sunPos: [-8, 14, 9], hemi: ['#d0e4ff', '#8098b8'], hemiI: 0.8, env: 0.35, bloom: 0.38, glowAt: 2.6, expo: 0.6, air: 'snow',
  },
  迷宫: {
    label: '月夜', sky: ['#050a20', '#14245a', '#34509a'], fog: '#1c2c60', ground: '#24506a', cliff: '#2c2c50', sea: '#102050',
    floor: ['#4a86a0', '#28506e'], hedge: ['#2a6478', '#123048'], leaf: ['#2f8f8a', '#0f3c50'], dirt: ['#4a4478', '#241f48'], stone: ['#8088c0', '#3c4078'], brick: ['#c0407c', '#601c48'],
    check: [1, 0.74], sun: '#a8c4ff', sunI: 2.3, sunPos: [-7, 15, 7], hemi: ['#6080d0', '#203050'], hemiI: 1.0, env: 0.22, bloom: 0.75, air: 'firefly',
  },
  残垣: {
    label: '余烬', sky: ['#180a12', '#5a1c1c', '#e0602c'], fog: '#4a1c1c', ground: '#6a585c', cliff: '#3c2c30', sea: '#ff5a1a', lava: true,
    floor: ['#b0a0a2', '#6c5c62'], hedge: ['#7c5c60', '#40282e'], leaf: ['#6a4a48', '#33222a'], dirt: ['#8a4030', '#401c1c'], stone: ['#5c5a70', '#2e2c40'], brick: ['#e85a2c', '#8c2414'],
    check: [1, 0.78], sun: '#ffd0b0', sunI: 3.1, sunPos: [8, 13, 8], hemi: ['#d0a8a8', '#a04028'], hemiI: 1.25, env: 0.32, bloom: 0.65, air: 'ember',
  },
};
export const themeOf = (name) => THEMES[name] || THEMES['经典棋盘'];
