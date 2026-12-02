// 按 take.json 里记下的动作和每帧书的包围盒自动出剪辑表：留下每个动作从「光标到位前一点」到「效果演完」的那段，
// 中间光标挪过去的空当剪掉；翻页加速；每间房的总长凑整到节拍（120 BPM，半秒一拍），配乐的重拍落在换房间上。
import take from "../../public/popup-workday/take.json";

export const FPS = 60;
export const BEAT = 30; // 帧：120 BPM 一拍 0.5 秒
export const VIEW = { w: take.width, h: take.height };

export type Mark = { kind: string; label: string; room: string; f0: number; f1: number; hit: number | null; at: number[] | null };
export type Seg = {
  src: number; // 素材起始帧
  len: number; // 成片里占多少帧
  rate: number;
  out: number; // 成片里的起始帧
  room: string; // 这段属于哪间房（翻页段算翻过去的那间）
  kind: string;
  focus: [number, number]; // 镜头对准的页面坐标（段首）
  focus2?: [number, number]; // 段尾（不写就和段首一样）
  zoom: [number, number]; // 段首、段尾的缩放
  hit: number; // 素材里按下的那一帧（光标按下的涟漪从这里起）
};

const marks = take.marks as Mark[];
const BOX = take.box as number[][]; // 每帧整本书在视口里的包围盒 [x0, y0, x1, y1]
const ROOMS = ["bedroom", "subway", "desk", "meeting", "overtime", "night"];

// 取景：整本书（含两侧书页堆和拉杆纸条）都留在画面里。成片里给书的框：宽 1080 左右各留 60，高 900（上面时间卡、下面字幕）
export const FRAME = { w: 960, h: 900 };
type Cam = { c: [number, number]; z: number };
const boxOf = (f0: number, f1: number) => {
  const bs = BOX.slice(f0, f1);
  return [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
};
const camOf = (b: number[], zMax = 1.4): Cam => ({
  c: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2],
  z: Math.min(zMax, FRAME.w / (b[2] - b[0]), FRAME.h / (b[3] - b[1])),
});
// 每间房一个固定机位：这间房里所有点物件、拉纸条的动作合起来的包围盒
const ROOM_CAM: Record<string, Cam> = Object.fromEntries(ROOMS.map((r) => {
  const ms = marks.filter((m) => m.room === r && (m.kind === "hot" || m.kind === "tab"));
  return [r, camOf(boxOf(Math.min(...ms.map((m) => m.f0)), Math.max(...ms.map((m) => m.f1))))];
}));
// 开场：从比卧室机位稍近一点慢慢拉开，书翻开的过程中也不出画
const OPEN_PUSH = 1.12;
const PUSH = 1.04; // 点物件时轻轻推近，仍在留白里

function build(): Seg[] {
  const segs: Seg[] = [];
  const push = (s: Omit<Seg, "out" | "len"> & { end: number }) => {
    const len = Math.round((s.end - s.src) / s.rate);
    segs.push({ ...s, len, out: 0 });
  };
  const lastZ = () => segs[segs.length - 1].zoom[1]; // 接着上一段结束时的缩放，剪接处镜头不跳
  marks.forEach((m) => {
    const hit = m.hit ?? m.f0;
    if (m.kind === "open") {
      const to = ROOM_CAM.bedroom;
      push({ src: 30, end: m.f1, rate: 1, room: "cover", kind: "open", focus: to.c, zoom: [to.z * OPEN_PUSH, to.z], hit });
    } else if (m.kind === "hot") {
      const c = ROOM_CAM[m.room];
      push({ src: hit - 20, end: m.f1, rate: 1, room: m.room, kind: "hot", focus: c.c, zoom: [c.z, c.z * PUSH], hit });
    } else if (m.kind === "tab") {
      const c = ROOM_CAM[m.room];
      push({ src: hit - 20, end: m.f1, rate: 1, room: m.room, kind: "tab", focus: c.c, zoom: [c.z * PUSH, c.z], hit });
    } else if (m.kind === "flip") {
      const to = ROOMS[ROOMS.indexOf(m.room) + 1], a = ROOM_CAM[m.room], b = ROOM_CAM[to];
      push({ src: hit - 6, end: m.f1 - 24, rate: 1.7, room: to, kind: "flip", focus: a.c, focus2: b.c, zoom: [lastZ(), b.z], hit });
    } else if (m.kind === "end") {
      const a = ROOM_CAM[m.room], b = camOf(boxOf(m.f1 - 30, m.f1), 1.25);
      push({ src: hit - 6, end: m.f1, rate: 1.15, room: "end", kind: "end", focus: a.c, focus2: b.c, zoom: [lastZ(), b.z], hit });
    }
  });
  // 每间房（含翻进来的那段翻页）凑整到整拍：只加长这一组的最后一段，用素材里紧跟着的帧
  const groups: Seg[][] = [];
  for (const s of segs) {
    const g = groups[groups.length - 1];
    if (g && g[0].room === s.room) g.push(s);
    else groups.push([s]);
  }
  for (const g of groups) {
    const total = g.reduce((a, s) => a + s.len, 0), want = Math.ceil(total / BEAT) * BEAT, last = g[g.length - 1];
    last.len += want - total;
  }
  let out = 0;
  for (const s of segs) { s.out = out; out += s.len; }
  return segs;
}

export const SEGS = build();
export const TOTAL = SEGS.reduce((a, s) => a + s.len, 0);
export const CURSOR = take.cursor as number[][];
export const roomStart = (room: string) => SEGS.find((s) => s.room === room)?.out ?? 0;
