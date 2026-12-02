// 按 take.json 里记下的动作自动出剪辑表：留下每个动作从「光标到位前一点」到「效果演完」的那段，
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
const ROOMS = ["bedroom", "subway", "desk", "meeting", "overtime", "night"];
// 书在页面上的中心（视口 1080 × 1500）
export const BOOK_C: [number, number] = [540, 700];
// 合上时封面的中心
const COVER_C: [number, number] = [540, 750];

const lerp2 = (a: number[], b: number[], k: number): [number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

function build(): Seg[] {
  const segs: Seg[] = [];
  const push = (s: Omit<Seg, "out" | "len"> & { end: number }) => {
    const len = Math.round((s.end - s.src) / s.rate);
    segs.push({ ...s, len, out: 0 });
  };
  marks.forEach((m) => {
    const hit = m.hit ?? m.f0;
    if (m.kind === "open") {
      push({ src: 30, end: m.f1, rate: 1, room: "cover", kind: "open", focus: COVER_C, focus2: BOOK_C, zoom: [1.75, 1.0], hit });
    } else if (m.kind === "hot") {
      push({ src: hit - 20, end: m.f1, rate: 1, room: m.room, kind: "hot", focus: lerp2(BOOK_C, m.at!, 0.62), zoom: [1.3, 1.45], hit });
    } else if (m.kind === "tab") {
      push({ src: hit - 20, end: m.f1, rate: 1, room: m.room, kind: "tab", focus: lerp2(BOOK_C, m.at!, 0.3), zoom: [1.06, 1.16], hit });
    } else if (m.kind === "flip") {
      const to = ROOMS[ROOMS.indexOf(m.room) + 1];
      push({ src: hit - 6, end: m.f1 - 24, rate: 1.7, room: to, kind: "flip", focus: BOOK_C, zoom: [1.0, 1.04], hit });
    } else if (m.kind === "end") {
      push({ src: hit - 6, end: m.f1, rate: 1.15, room: "end", kind: "end", focus: BOOK_C, zoom: [1.0, 1.08], hit });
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
