// 逐帧渲染这本书的一遍操作，给短视频当素材（成片在 ../../../video/ 的 Remotion 工程里剪）。
// 用法（在 public/playground 下先起静态服务：python3 -m http.server 8862）：
//   NODE_PATH=<装了 playwright 的 node_modules> node works/popup-workday/tools/render.cjs <输出目录>
// 产出：raw.mp4（60fps，2 倍像素，界面上的标题、手账卡、时间轴都藏掉，只留书）、sfx.wav（页面音效离线合成，和画面帧对齐）、
//       take.json（每帧光标位置和按下状态、每帧整本书的包围盒、每个动作的起止帧和落点，后期按它取景、剪掉空等）。
// 原理见 vclock.cjs：页面时间只在这里一帧一帧推，截图多慢都不影响节奏。需要本机装了 Chrome 和 ffmpeg。
// 分镜写死了物件名（.hot 的 data-act），改了房间里的物件要同步改下面的分镜。
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const install = require('./vclock.cjs');
const OUT = path.resolve(process.argv[2] || 'popup-take'); fs.mkdirSync(OUT, { recursive: true });
const W = 1080, H = 1500, DPR = 2, FPS = 60, DT = 1000 / FPS;
// DEBUG=1：不截每一帧，只在每个动作开头和结尾各存一张 dbg-*.jpg，几秒钟就能把分镜走一遍
const DEBUG = !!process.env.DEBUG;

(async () => {
  const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal'] });
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  await ctx.addInitScript(install, { maxSec: 240 });
  // 只留书：标题、状态栏、手账卡、底部时间轴都不显示，舞台占满整个视口
  await ctx.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style'); s.textContent = 'header.top,.hud,#card,#mini,#foot,#mute{display:none!important}'
      // 对话气泡在手机竖屏里太小：录制时放大（不改作品本身）
      + '.bubble{font-size:30px!important;padding:12px 22px!important;border-width:3px!important;border-radius:22px!important}'; document.head.appendChild(s);
    try { localStorage.clear(); } catch (e) {}
  }));
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://127.0.0.1:8862/works/popup-workday/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  // 作品页的 fit 只按当前这间房定书的大小，两侧书页堆允许出画；短片要整本书都在画面里，按 EXT.wide（含书页堆的横向跨度）重新定宽。
  // 顶层的 function 声明挂在全局上，换掉 window.fit 后页面里再调 fit() 也走新的
  await page.evaluate(margin => {
    const f0 = window.fit;
    window.fit = () => { f0(); const o = EXT.o; view.w = (view.W - 2 * margin) * (o.x1 - o.x0) / EXT.wide; kick(); };
    window.fit();
  }, 50);
  await page.keyboard.press('Shift');                      // 解锁页面音效（页面要等一次按键或点击才出声）

  const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-g', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT + '/raw.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ffDone = new Promise(r => ff.on('close', r));

  let frame = 0, mx = W / 2, my = H * .85, down = false;
  const cursor = [], marks = [], box = [];
  async function step(){
    // 推一帧，顺便量这一帧整本书在视口里的包围盒（所有看得见的面取并集），后期据此让整本书留在画面里
    box.push(await page.evaluate(dt => {
      __vt.advance(dt);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const el of document.querySelectorAll('#scene > .face:not(.ground)')){
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < .05) continue;
        const m = new DOMMatrix(cs.transform); if (m.a * m.d - m.b * m.c <= 0) continue;   // 背面朝镜头的（backface-visibility: hidden）看不见
        x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
      }
      return [x0, y0, x1, y1].map(Math.round);
    }, DT));
    // CDP 的 captureScreenshot 直接截拿不到 2 倍像素，Playwright 的截图能，每帧约 170ms
    if (!DEBUG){
      const jpg = await page.screenshot({ type: 'jpeg', quality: 93 });
      if (!ff.stdin.write(jpg)) await new Promise(res => ff.stdin.once('drain', res));
    }
    cursor.push([Math.round(mx * 10) / 10, Math.round(my * 10) / 10, down ? 1 : 0]);
    frame++;
    if (frame % 300 === 0) console.log('frame', frame);
  }
  const wait = async ms => { for (let k = Math.round(ms / DT); k > 0; k--) await step(); };
  const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  async function glide(x, y, ms = 500){
    const x0 = mx, y0 = my, k = Math.max(1, Math.round(ms / DT));
    for (let s = 1; s <= k; s++){ const t = ease(s / k); mx = x0 + (x - x0) * t; my = y0 + (y - y0) * t; await page.mouse.move(mx, my); await step(); }
  }
  const press = async () => { down = true; await page.mouse.down(); };
  const release = async () => { down = false; await page.mouse.up(); };
  const ev = (fn, a) => page.evaluate(fn, a);
  const room = () => ev(() => curSp().key);
  // 每个动作记一条：起止帧、落点（视口坐标），后期据此推镜头
  async function act(kind, label, fn){
    const k = await room(), f0 = frame, n = marks.length;
    if (DEBUG) await page.screenshot({ path: `${OUT}/dbg-${String(n).padStart(2, '0')}a-${kind}-${label}.jpg`, quality: 70, type: 'jpeg', scale: 'css' });
    const at = await fn();
    marks.push({ kind, label, room: k, f0, hit: at?.hit ?? null, f1: frame, at: at?.p ?? null });
    console.log(n, k, kind, label, f0, '→', frame, '现在', await room());
    if (DEBUG) await page.screenshot({ path: `${OUT}/dbg-${String(n).padStart(2, '0')}b-${kind}-${label}.jpg`, quality: 70, type: 'jpeg', scale: 'css' });
  }
  async function hot(name, dwell = 1300, nth = 0){
    await act('hot', name, async () => {
      const p = await ev(([a, n]) => { const g = curSp().qa(`.hot[data-act="${a}"]`)[n]; if (!g) return null; const r = g.getBoundingClientRect(); return r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; }, [name, nth]);
      if (!p){ console.log('找不到物件', name); return null; }
      await glide(p[0], p[1], 450); await wait(80); const hit = frame; await press(); await wait(90); await release(); await wait(dwell);
      return { p, hit };
    });
  }
  async function pullTab(dwell = 1500){
    await act('tab', 'tab', async () => {
      const t = await ev(() => { const sp = curSp(), m = new DOMMatrix(getComputedStyle(sp.tabEl).transform), q = new DOMPoint(TAB.len - 40, TAB.h / 2).matrixTransform(m), sr = stage.getBoundingClientRect(); return { x: sr.left + q.x, y: sr.top + q.y, dir: sp.tabDir, max: TAB.max }; });
      const L = Math.hypot(...t.dir), d = t.max * L * 1.08, ux = t.dir[0] / L, uy = t.dir[1] / L;
      await glide(t.x, t.y, 450); await wait(80); const hit = frame; await press(); await wait(100);
      await glide(t.x + ux * d, t.y + uy * d, 800); await wait(500); await release(); await wait(dwell);
      return { p: [t.x + ux * d * .5, t.y + uy * d * .5], hit };
    });
  }
  async function flip(dist = 105){            // 页面上拖 CAM.drag（170px）算一间，松手还会按速度多带一点，拖 0.6 间刚好落到下一间
    await act('flip', 'flip', async () => {
      const y = H * .62; await glide(W * .66, y, 350); await press(); await wait(60);
      const hit = frame; await glide(W * .66 - dist, y, 380); await release(); await wait(1500);
      return { p: [W / 2, H / 2], hit };
    });
  }

  // ---------- 分镜 ----------
  await page.mouse.move(mx, my);
  await act('open', 'open', async () => { await wait(3300); return { p: [W / 2, H / 2], hit: 40 }; });   // 加载后书自己翻开
  // 07:00 卧室：闹钟在响 → 按掉；拉开窗帘
  await hot('alarm', 1400); await pullTab(1400);
  await flip();
  // 08:15 地铁：拉一下，整节车厢晃
  await pullTab(1900); await hot('person', 1200, 2);
  await flip();
  // 09:30 工位：拉杆倒咖啡，看看电脑
  await pullTab(1500); await hot('pc', 1200);
  await flip();
  // 11:00 会议室：翻 PPT，戳醒打盹的同事
  await pullTab(1200); await hot('mate', 1500, 1);
  await flip();
  // 20:00 加班：吃口外卖，关灯下班
  await hot('food', 1200); await pullTab(1800);
  await flip();
  // 23:30 卧室：再刷五分钟，躺平
  await hot('phone', 1200); await pullTab(1800);
  // 再往后翻：这一天结束，书合上
  await act('end', 'end', async () => {
    const y = H * .62; await glide(W * .68, y, 350); await press(); await wait(60); const hit = frame;
    await glide(W * .68 - 200, y, 420); await release(); await glide(W * .5, H * .95, 600); await wait(3600);
    return { p: [W / 2, H / 2], hit };
  });

  ff.stdin.end();
  const wav = await ev(sec => __vt.audio(sec), frame / FPS);
  if (wav) fs.writeFileSync(OUT + '/sfx.wav', Buffer.from(wav, 'base64'));
  fs.writeFileSync(OUT + '/take.json', JSON.stringify({ fps: FPS, width: W, height: H, dpr: DPR, frames: frame, marks, cursor, box }));
  await ffDone; await b.close();
  console.log('frames', frame, (frame / FPS).toFixed(1) + 's', 'errors', errs.join(' | ') || 'none');
  console.log(marks.map(m => `${m.room} ${m.kind}:${m.label} ${m.f0}-${m.f1}`).join('\n'));
})();
