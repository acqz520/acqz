// 「打工人的一天」竖屏短视频：逐帧渲染的素材按剪辑表拼起来，镜头推拉、光标、时间卡、字幕、配乐都在这里叠。
import { AbsoluteFill, Audio, Easing, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/ZCOOLKuaiLe";
import { BEAT, CURSOR, SEGS, TOTAL, VIEW, roomStart, type Seg } from "./edl";

const { fontFamily } = loadFont();
const PAPER = "#f3ead9", INK = "#3a2a20", ACCENT = "#e2513f", MUTED = "#8a7a68";
// 书在成片里的落点：整本书包围盒的中心放在 (540, 960)，上面留给时间卡，下面留给字幕（取景框大小见 edl.ts 的 FRAME）
const ANCHOR: [number, number] = [540, 960];
const BASE = 1.0; // 缩放 1 = 页面 1px 对成片 1px（素材是 2 倍像素，推到 2 倍都清楚）

const STORY: Record<string, { time: string; place: string; say: string }> = {
  bedroom: { time: "07:00", place: "卧室", say: "闹钟第一遍，是给你赖床的" },
  subway: { time: "08:15", place: "地铁车厢", say: "人贴人，心贴心" },
  desk: { time: "09:30", place: "工位", say: "先倒杯咖啡续命" },
  meeting: { time: "11:00", place: "会议室", say: "啊？我在听！" },
  overtime: { time: "20:00", place: "加班", say: "整层楼只剩一盏灯" },
  night: { time: "23:30", place: "卧室", say: "再刷五分钟就睡" },
};
const ORDER = Object.keys(STORY);

const segAt = (f: number) => SEGS.find((s) => f >= s.out && f < s.out + s.len) ?? SEGS[SEGS.length - 1];
const srcFrame = (s: Seg, f: number) => s.src + (f - s.out) * s.rate;

function camera(s: Seg, f: number) {
  const k = interpolate(f, [s.out, s.out + s.len], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  const z = BASE * (s.zoom[0] + (s.zoom[1] - s.zoom[0]) * k), f2 = s.focus2 ?? s.focus;
  return { z, fx: s.focus[0] + (f2[0] - s.focus[0]) * k, fy: s.focus[1] + (f2[1] - s.focus[1]) * k };
}
const toOut = (cam: { z: number; fx: number; fy: number }, x: number, y: number) => [ANCHOR[0] + (x - cam.fx) * cam.z, ANCHOR[1] + (y - cam.fy) * cam.z];

const Footage: React.FC = () => {
  const f = useCurrentFrame();
  const s = segAt(f), cam = camera(s, f);
  const [x0, y0] = toOut(cam, 0, 0);
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      {SEGS.map((g, i) => (
        <Sequence key={i} from={g.out} durationInFrames={g.len} layout="none">
          <div style={{ position: "absolute", left: x0, top: y0, width: VIEW.w * cam.z, height: VIEW.h * cam.z }}>
            <OffthreadVideo src={staticFile("popup-workday/raw.mp4")} trimBefore={g.src} playbackRate={g.rate} muted
              style={{ width: "100%", height: "100%" }} />
          </div>
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

// 光标：白底黑边的箭头，按下时缩一下、冒一圈涟漪
const Cursor: React.FC = () => {
  const f = useCurrentFrame();
  const s = segAt(f);
  if (s.kind === "open") return null;
  if (s.kind === "end" && f > s.out + 50) return null;
  const sf = Math.min(CURSOR.length - 1, Math.round(srcFrame(s, f)));
  const [cx, cy, down] = CURSOR[sf];
  const [x, y] = toOut(camera(s, f), cx, cy);
  const since = (sf - s.hit) / 60; // 秒
  const ring = since >= 0 && since < 0.5 ? since / 0.5 : -1;
  const fadeIn = interpolate(f - s.out, [0, 6], [0, 1], { extrapolateRight: "clamp" });
  return (
    <>
      {ring >= 0 && (
        <div style={{ position: "absolute", left: x - 60, top: y - 60, width: 120, height: 120, borderRadius: "50%",
          border: `6px solid ${ACCENT}`, opacity: (1 - ring) * 0.8, transform: `scale(${0.3 + ring * 0.9})` }} />
      )}
      <svg width="64" height="76" viewBox="0 0 32 38" style={{ position: "absolute", left: x - 6, top: y - 4, opacity: fadeIn,
        transform: `scale(${down ? 0.86 : 1})`, transformOrigin: "6px 4px", filter: "drop-shadow(0 4px 6px rgba(58,42,32,.35))" }}>
        <path d="M3 2 L3 30 L10 23.5 L15 34 L20 31.5 L15 21.5 L24.5 21.5 Z" fill="#fffdf6" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
      </svg>
    </>
  );
};

const pop = (f: number, at: number, fps: number) => spring({ frame: f - at, fps, config: { damping: 13, stiffness: 160 } });

// 顶部：开头是大标题，进了房间换成时间卡（时间 + 地点 + 六格进度）
const Top: React.FC = () => {
  const f = useCurrentFrame(), { fps } = useVideoConfig();
  const firstRoom = roomStart("bedroom");
  const titleOut = interpolate(f, [firstRoom - 18, firstRoom - 7], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cur = ORDER.filter((r) => f >= roomStart(r) - 6).pop();
  const end = roomStart("end");
  const endFade = interpolate(f, [end, end + 14], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ fontFamily, color: INK }}>
      {titleOut > 0 && (
        <div style={{ position: "absolute", top: 150, width: "100%", textAlign: "center", opacity: titleOut, transform: `translateY(${(1 - pop(f, 6, fps)) * 40}px)` }}>
          <div style={{ fontSize: 34, letterSpacing: 10, color: ACCENT }}>NINE TO NINE · 立体书</div>
          <div style={{ fontSize: 132, marginTop: 14, letterSpacing: 6 }}>打工人的一天</div>
          <div style={{ fontSize: 44, marginTop: 10, color: MUTED, opacity: pop(f, 24, fps) }}>一本会立起来的书，翻开就是一天</div>
        </div>
      )}
      {cur && endFade > 0 && ORDER.map((r, i) => {
        if (r !== cur) return null;
        const at = roomStart(r) - 6, p = pop(f, at, fps);
        return (
          <div key={r} style={{ position: "absolute", top: 140, width: "100%", textAlign: "center", opacity: endFade }}>
            <div style={{ display: "inline-flex", alignItems: "baseline", gap: 30, transform: `translateY(${(1 - p) * -50}px) scale(${0.85 + p * 0.15})`, opacity: Math.min(1, p * 1.5) }}>
              <span style={{ fontSize: 150, lineHeight: 1, color: ACCENT, letterSpacing: 2 }}>{STORY[r].time}</span>
              <span style={{ fontSize: 96, lineHeight: 1 }}>{STORY[r].place}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 40 }}>
              {ORDER.map((_, j) => (
                <div key={j} style={{ width: j === i ? 56 : 18, height: 18, borderRadius: 9, background: j <= i ? ACCENT : "#d9ccb6", transition: "none" }} />
              ))}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// 底部字幕：一张斜贴的纸条，每间房一句
const Caption: React.FC = () => {
  const f = useCurrentFrame(), { fps } = useVideoConfig();
  const end = roomStart("end");
  return (
    <AbsoluteFill style={{ fontFamily }}>
      {ORDER.map((r, i) => {
        const at = roomStart(r) + BEAT, next = i + 1 < ORDER.length ? roomStart(ORDER[i + 1]) : end;
        if (f < at - 2 || f >= next) return null;
        const p = pop(f, at, fps), out = interpolate(f, [next - 8, next], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        return (
          <div key={r} style={{ position: "absolute", top: 1590, width: "100%", display: "flex", justifyContent: "center", opacity: out }}>
            <div style={{ position: "relative", padding: "22px 46px 26px", background: "#fffdf5", color: INK, fontSize: 64, borderRadius: "6px 12px 8px 10px",
              boxShadow: "0 10px 24px rgba(58,42,32,.16)", transform: `rotate(${i % 2 ? 1.6 : -1.6}deg) scale(${0.7 + p * 0.3})`, opacity: Math.min(1, p * 1.6) }}>
              <div style={{ position: "absolute", left: "50%", top: -16, width: 110, height: 32, marginLeft: -55, background: "rgba(242,155,176,.75)", transform: "rotate(-3deg)" }} />
              {STORY[r].say}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// 结尾：书合上后出片尾
const EndCard: React.FC = () => {
  const f = useCurrentFrame(), { fps } = useVideoConfig();
  const at = roomStart("end") + 40;
  if (f < at) return null;
  const p = pop(f, at, fps), p2 = pop(f, at + 24, fps), p3 = pop(f, at + 44, fps);
  return (
    <AbsoluteFill style={{ fontFamily, color: INK, textAlign: "center" }}>
      <div style={{ position: "absolute", top: 170, width: "100%", opacity: p, transform: `translateY(${(1 - p) * 30}px)` }}>
        <div style={{ fontSize: 120 }}>这一天，结束了。</div>
        <div style={{ fontSize: 50, color: MUTED, marginTop: 18, opacity: p2 }}>明天的闹钟已经定好了</div>
      </div>
      <div style={{ position: "absolute", top: 1560, width: "100%", opacity: p3, transform: `translateY(${(1 - p3) * 30}px)` }}>
        <div style={{ fontSize: 46, color: ACCENT, letterSpacing: 4 }}>好玩代码铺 · 在线可玩</div>
        <div style={{ fontSize: 58, marginTop: 14 }}>acqz.pages.dev/playground</div>
      </div>
    </AbsoluteFill>
  );
};

export const PopupShort: React.FC = () => {
  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <Footage />
      {/* 上下渐隐到纸色，素材的边界看不出来 */}
      <AbsoluteFill style={{ background: `linear-gradient(${PAPER} 0, ${PAPER} 15%, rgba(243,234,217,0) 27%, rgba(243,234,217,0) 74%, ${PAPER} 87%)` }} />
      <Cursor />
      <Top />
      <Caption />
      <EndCard />
      {SEGS.map((g, i) => (
        <Sequence key={i} from={g.out} durationInFrames={g.len} layout="none">
          <Audio src={staticFile("popup-workday/sfx.wav")} trimBefore={g.src} playbackRate={g.rate} volume={1} />
        </Sequence>
      ))}
      <Audio src={staticFile("popup-workday/music.wav")} volume={(fr) => interpolate(fr, [0, 20, TOTAL - 50, TOTAL], [0, 0.85, 0.85, 0], { extrapolateRight: "clamp" })} />
    </AbsoluteFill>
  );
};
