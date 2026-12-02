# 作品短片

好玩代码铺作品的竖屏短片（1080×1920，60fps，40 秒上下）。不是实时录屏，分三步做：

1. **逐帧渲染素材**：作品目录下的 `tools/render.cjs`（如 `public/playground/works/popup-workday/tools/render.cjs`）。
   - 用 Playwright 打开作品页，注入 `vclock.cjs` 接管页面时间：`performance.now`、定时器、`requestAnimationFrame`、CSS 动画、Web Audio 都只在脚本推一帧时往前走。
   - 每推 1/60 秒截一张 2 倍像素的图，直接送进 ffmpeg，所以截图再慢也不掉帧。
   - 音效换成 `OfflineAudioContext`，离线合成，和画面帧对帧对齐。
   - 作品页本来只按当前这间房定书的大小、两侧书页堆会出画；渲染时按整本书的横向跨度重新定宽，整本书都在画面里。
   - 鼠标照分镜操作，同时记下每个动作的起止帧和落点、每帧整本书在视口里的包围盒（`take.json`）。
   - 产出 `raw.mp4`、`sfx.wav`、`take.json`。
   - `DEBUG=1` 时不截每一帧，只在每个动作前后各存一张图，几秒钟就能把分镜走一遍。
2. **配乐**：`tools/music.cjs` 用代码合成，120 BPM，C–Am–F–G。
3. **剪辑**：`src/<作品>/` 下的 Remotion 工程。
   - `edl.ts` 按 `take.json` 自动出剪辑表：留下每个动作的精彩段，剪掉光标挪动的空档；翻页加速；每间房的时长凑整到节拍。
   - 取景按每间房书的包围盒定（`FRAME`：宽 960、高 900），整本书始终在画面里，点物件时只轻推 4%。
   - `Short.tsx` 叠镜头推拉、光标、时间卡、字幕、片尾。

## 出一遍立体书的短片

先在 `public/playground` 下起静态服务：

```bash
python3 -m http.server 8862
```

再依次跑下面几步（`NODE_PATH` 指向任何装了 playwright 的 node_modules）：

```bash
NODE_PATH=<node_modules> node ../public/playground/works/popup-workday/tools/render.cjs public/popup-workday
NODE_PATH=<node_modules> node tools/music.cjs public/popup-workday/music.wav 44
npx remotion render src/index.ts popup-workday out/popup-workday-raw.mp4 --codec=h264 --crf=18
ffmpeg -i out/popup-workday-raw.mp4 -c:v libx264 -preset slow -crf 22 -maxrate 3M -bufsize 6M -pix_fmt yuv420p \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11" -c:a aac -b:a 160k -movflags +faststart out/popup-workday.mp4
cp out/popup-workday.mp4 ../public/playground/assets/
```

- 第一步约 10 分钟（3000 多帧）。配乐的时长按 `npx remotion compositions src/index.ts` 打出来的总时长填。
- `public/` 下的素材和 `out/` 都能重新生成，不进仓库。
- 改了作品里的物件名，要同步改 `render.cjs` 里的分镜。
