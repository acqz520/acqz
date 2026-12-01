// 把这本书的全部交互录成一段带音效的 mp4：翻开、6 间房的拉纸条 / 掀纸片 / 点物件、拖着翻页、时间轴跳转、一天结束。
// 用法（在 public/playground 下先起静态服务：python3 -m http.server 8862）：
//   NODE_PATH=<装了 playwright 的 node_modules> node works/popup-workday/tools/record.cjs [输出.mp4]
// 需要本机装了 Chrome 和 ffmpeg。画面用 CDP screencast 抓帧（约 50 帧/秒），声音是在页面里把 AudioContext 的输出接到
// MediaRecorder 录下来，两边都按墙钟时间戳对齐。光标是注入的一个圆点，按下时变红缩小。
// 分镜写死了物件名（.hot 的 data-act），改了房间里的物件要同步改下面的分镜。
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'popup-rec-')), OUT = TMP + '/frames', MP4 = path.resolve(process.argv[2] || 'popup-workday.mp4'); fs.mkdirSync(OUT);
const W = +(process.env.VW || 1920), H = +(process.env.VH || 1080);
(async () => {
  const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal'] });
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    // 页面音效都接在 ctx.destination 上：换成一条总线，同时送到扬声器和 MediaRecorder
    const AC = window.AudioContext;
    window.AudioContext = function(...a){
      const c = new AC(...a), bus = c.createGain(), md = c.createMediaStreamDestination();
      bus.connect(c.destination); bus.connect(md);
      Object.defineProperty(c, 'destination', { get: () => bus });
      const rec = new MediaRecorder(md.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000 });
      window.__aud = { chunks: [], rec }; rec.ondataavailable = e => window.__aud.chunks.push(e.data);
      rec.onstart = () => { window.__aud.t0 = Date.now(); }; rec.start(500);
      return c;
    };
    window.__stopAud = () => new Promise(res => { const A = window.__aud; if (!A) return res(null); A.rec.onstop = async () => { const buf = await new Blob(A.chunks).arrayBuffer(); let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); res({ t0: A.t0, b64: btoa(s) }); }; A.rec.stop(); });
    addEventListener('DOMContentLoaded', () => {
      const c = document.createElement('div');
      c.style.cssText = 'position:fixed;left:-100px;top:-100px;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:rgba(40,30,24,.22);border:2.5px solid rgba(40,30,24,.75);box-shadow:0 0 0 3px rgba(255,253,245,.7);pointer-events:none;z-index:99999;transition:transform .12s, background .12s';
      document.body.appendChild(c);
      const mv = e => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; };
      addEventListener('pointermove', mv, true); addEventListener('pointerdown', e => { mv(e); c.style.transform = 'scale(.72)'; c.style.background = 'rgba(226,81,63,.45)'; }, true);
      addEventListener('pointerup', () => { c.style.transform = ''; c.style.background = 'rgba(40,30,24,.22)'; }, true);
    });
  });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('about:blank');
  const cdp = await ctx.newCDPSession(page);
  // 有头的 Chrome 窗口里地址栏占了 87px，screencast 只抓窗口内容区，窗口加高才能抓满整个视口
  { const bs = await b.newBrowserCDPSession(), t = await cdp.send('Target.getTargetInfo'), { windowId } = await bs.send('Browser.getWindowForTarget', { targetId: t.targetInfo.targetId });
    await bs.send('Browser.setWindowBounds', { windowId, bounds: { width: W, height: H + 87 } }); await page.waitForTimeout(400); }
  let n = 0; const meta = [];
  cdp.on('Page.screencastFrame', async f => {
    const name = `f${String(n++).padStart(5, '0')}.jpg`;
    fs.writeFileSync(`${OUT}/${name}`, Buffer.from(f.data, 'base64')); meta.push([name, f.metadata.timestamp]);
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await page.goto('http://127.0.0.1:8862/works/popup-workday/index.html', { waitUntil: 'networkidle' });

  const ev = (fn, a) => page.evaluate(fn, a);
  const wait = ms => page.waitForTimeout(ms);
  let mx = W / 2, my = H * .8;
  const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  async function glide(x, y, ms = 600){ const x0 = mx, y0 = my, k = Math.max(2, Math.round(ms / 16)); for (let s = 1; s <= k; s++){ const t = ease(s / k); await page.mouse.move(x0 + (x - x0) * t, y0 + (y - y0) * t); await wait(16); } mx = x; my = y; }
  async function drag(x1, y1, ms = 700, hold = 250){ await page.mouse.down(); await wait(120); await glide(x1, y1, ms); await wait(hold); await page.mouse.up(); }
  async function tap(x, y){ await glide(x, y, 550); await wait(180); await page.mouse.down(); await wait(110); await page.mouse.up(); }
  const hotPt = act => ev(a => { const g = curSp().q(`.hot[data-act="${a}"]`); if (!g) return null; const r = g.getBoundingClientRect(); return r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; }, act);
  async function hot(act, dwell = 1500){ const p = await hotPt(act); if (!p) { console.log('no hot', act); return; } await tap(p[0], p[1]); await wait(dwell); }
  async function pullTab(dwell = 1800, back = false){
    const t = await ev(() => { const sp = curSp(), m = new DOMMatrix(getComputedStyle(sp.tabEl).transform), q = new DOMPoint(TAB.len - 40, TAB.h / 2).matrixTransform(m), sr = stage.getBoundingClientRect(); return { x: sr.left + q.x, y: sr.top + q.y, dir: sp.tabDir, max: TAB.max }; });
    const L = Math.hypot(...t.dir), d = t.max * L * 1.08, ux = t.dir[0] / L, uy = t.dir[1] / L;
    await glide(t.x, t.y, 650); await wait(200); await page.mouse.down(); await wait(150);
    await glide(t.x + ux * d, t.y + uy * d, 1100); await wait(700); await page.mouse.up(); await wait(dwell);
  }
  async function liftFlap(dwell = 1800){
    const f = await ev(() => { const sp = curSp(); const r = sp.flapEl.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * .7, k: Math.max(18, sp.flapK || 30) }; });
    await glide(f.x, f.y, 650); await wait(200); await page.mouse.down(); await wait(150);
    await glide(f.x, f.y - f.k * 1.05, 900); await wait(900); await page.mouse.up(); await wait(dwell);
  }
  async function flipNext(){ const y = H * .62; await glide(W * .6, y, 600); await page.mouse.down(); await wait(100); await glide(W * .6 - 230, y, 520); await page.mouse.up(); mx = W * .6 - 230; await wait(2300); }
  const btn = async sel => { const r = await page.locator(sel).boundingBox(); await tap(r.x + r.width / 2, r.y + r.height / 2); };
  const room = () => ev(() => cur);

  // 1. 加载后书自己翻开
  await page.mouse.move(mx, my); await wait(3600);
  // 2. 卧室
  console.log('room', await room());
  await hot('alarm', 1600); await hot('cat', 1400); await hot('blanket', 1600);
  await liftFlap(); await pullTab(2000);
  // 3. 拖着翻到通勤
  await flipNext(); console.log('room', await room());
  await pullTab(1800); await hot('board', 1500); await hot('strap', 1300); await hot('person', 1600);
  // 4. 下一页按钮 → 工位
  await btn('#next'); await wait(2300); console.log('room', await room());
  await pullTab(2400); await liftFlap(); await hot('pc', 1400); await hot('pc', 1400); await hot('note', 1300); await hot('chair', 1400); await hot('coffee', 1400);
  // 5. 拖 → 会议室
  await flipNext(); console.log('room', await room());
  await pullTab(1800); await hot('ppt', 1300); await hot('wb', 1100); await hot('wb', 1100); await hot('wb', 1300); await hot('mate', 1800);
  // 6. 时间轴点 20:00 → 加班
  await btn('#tl button[data-i="4"]'); await wait(2400); console.log('room', await room());
  await hot('food', 1500); await hot('city', 1500); await hot('worker', 1600); await hot('lamp', 1400); await pullTab(2200);
  // 7. 拖 → 夜里的卧室
  await flipNext(); console.log('room', await room());
  await hot('phone', 1500); await hot('setalarm', 1600); await hot('star', 1800); await pullTab(2600);
  // 8. 再往后翻：这一天结束
  { const y = H * .62; await glide(W * .62, y, 600); await page.mouse.down(); await wait(100); await glide(W * .62 - 300, y, 600); await page.mouse.up(); }
  await glide(W * .5, H * .9, 900); await wait(4500);

  const au = await ev(() => window.__stopAud());
  await cdp.send('Page.stopScreencast');
  console.log('frames', n, 'errors', errs.join(' | ') || 'none');
  await b.close();

  // 合成：帧按时间戳排序（到达顺序偶尔会乱），去掉导航前的空白帧，按真实间隔写进 concat 列表，统一成 30fps；音频按开录时刻延后对齐
  const fr = meta.filter(([f]) => fs.statSync(`${OUT}/${f}`).size > 60000).sort((a, b) => a[1] - b[1]);
  const list = fr.map(([f, t], i) => `file '${OUT}/${f}'\nduration ${(i + 1 < fr.length ? Math.max(0, fr[i + 1][1] - t) : 1).toFixed(4)}`).join('\n') + `\nfile '${OUT}/${fr[fr.length - 1][0]}'\n`;
  fs.writeFileSync(TMP + '/list.txt', list);
  const args = ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', TMP + '/list.txt'];
  if (au){
    fs.writeFileSync(TMP + '/audio.webm', Buffer.from(au.b64, 'base64'));
    const ms = Math.max(0, Math.round(au.t0 - fr[0][1] * 1000));
    args.push('-i', TMP + '/audio.webm', '-filter_complex', `[0:v]fps=30,format=yuv420p[v];[1:a]adelay=${ms}|${ms},volume=9dB,alimiter=limit=0.89,apad[a]`, '-map', '[v]', '-map', '[a]', '-shortest', '-c:a', 'aac', '-b:a', '160k');
  } else args.push('-vf', 'fps=30,format=yuv420p');
  args.push('-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-movflags', '+faststart', MP4);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('写出', MP4);
})();
