// 用代码合成一段轻快的配乐（120 BPM，C 大调，C–Am–F–G 循环）：八音盒拨弦琶音 + 贝斯 + 轻鼓 + 沙锤 + 垫底和弦。
// 第 1 小节只有琶音和垫音（钩子段），第 2 小节起鼓进来，最后两小节鼓退掉、落在 C 和弦上。
// 用法：NODE_PATH=<装了 playwright 的 node_modules> node tools/music.cjs <输出.wav> <时长秒>
// 在无头 Chrome 里用 OfflineAudioContext 渲染，结果是确定的（噪声用固定种子）。
const { chromium } = require('playwright');
const fs = require('fs');
const [out = 'music.wav', dur = '40'] = process.argv.slice(2);

(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const page = await b.newPage();
  const b64 = await page.evaluate(async ({ DUR }) => {
    const SR = 48000, BPM = 120, BEAT = 60 / BPM, BAR = BEAT * 4;
    const ac = new OfflineAudioContext(2, Math.ceil((DUR + 2.5) * SR), SR);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const noise = ac.createBuffer(1, SR * 2, SR); { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; }
    const ir = ac.createBuffer(2, SR * 2.2, SR);
    for (let c = 0; c < 2; c++){ const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / d.length, 3.2); }
    const master = ac.createGain(); master.gain.value = .9;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = .005; comp.release.value = .18;
    master.connect(comp).connect(ac.destination);
    const verb = ac.createConvolver(); verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = .32; verb.connect(vg).connect(master);
    const out = (node, pan = 0, send = 0) => { const p = ac.createStereoPanner(); p.pan.value = pan; node.connect(p).connect(master); if (send){ const s = ac.createGain(); s.gain.value = send; node.connect(s).connect(verb); } };
    const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); };
    const hz = m => 440 * 2 ** ((m - 69) / 12);
    function pluck(t, m, vel, pan = 0, d = .45){
      const g = ac.createGain(); env(g, t, .004, vel, d);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(5200, t); lp.frequency.exponentialRampToValueAtTime(900, t + d);
      for (const [mul, v, type] of [[1, 1, 'triangle'], [2, .35, 'sine'], [4.01, .12, 'sine']]){
        const o = ac.createOscillator(), og = ac.createGain(); o.type = type; o.frequency.value = hz(m) * mul; og.gain.value = v;
        o.connect(og).connect(lp); o.start(t); o.stop(t + d + .1);
      }
      lp.connect(g); out(g, pan, .35);
    }
    function bass(t, m, vel, d = .42){
      const g = ac.createGain(); env(g, t, .008, vel, d);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(m); o.connect(lp).connect(g); o.start(t); o.stop(t + d + .1); out(g);
    }
    function kick(t, vel){
      const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(45, t + .16);
      env(g, t, .003, vel, .28); o.connect(g); o.start(t); o.stop(t + .4); out(g);
    }
    function hit(t, d, type, f, q, vel, pan = 0, send = 0){
      const s = ac.createBufferSource(); s.buffer = noise; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = ac.createGain(); env(g, t, .002, vel, d); s.connect(fl).connect(g); out(g, pan, send); s.start(t, rnd() * 1.5); s.stop(t + d + .05);
    }
    function pad(t0, t1, ms, vel){
      const g = ac.createGain(); g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(vel, t0 + .5); g.gain.setValueAtTime(vel, t1 - .3); g.gain.exponentialRampToValueAtTime(.0001, t1 + .4);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
      ms.forEach((m, i) => { for (const det of [-6, 6]){ const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = det + i; o.connect(lp); o.start(t0); o.stop(t1 + .5); } });
      lp.connect(g); out(g, 0, .5);
    }
    // 和弦：C、Am、F、G（MIDI 音高，60 = 中央 C）
    const CH = [[60, 64, 67, 72], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]], ROOT = [36, 33, 41, 43];
    const ARP = [0, 2, 1, 3, 2, 1, 3, 2];
    const MOTIF = [[0, 79], [1.5, 76], [2, 77], [3, 79]];          // 每两小节一次的小乐句（拍，音高）
    const bars = Math.ceil(DUR / BAR), lastBars = 2;
    for (let k = 0; k < bars; k++){
      const t = k * BAR, c = k % 4, end = k >= bars - lastBars, ch = CH[c];
      if (k === bars - 1){                                       // 收尾：C 和弦拨一下，留混响
        [60, 64, 67, 72, 76].forEach((m, i) => pluck(t + i * .05, m + 12, .1, (i - 2) * .2, 1.6));
        pad(t, t + BAR, [48, 55, 64, 67], .03); bass(t, 36, .22, 1.4); continue;
      }
      pad(t, t + BAR, ch, .028);
      ARP.forEach((n, i) => pluck(t + i * BEAT / 2, ch[n] + 12, i % 2 ? .055 : .08, (i % 4 - 1.5) * .25));
      if (k > 0 && !end){
        bass(t, ROOT[c], .28); bass(t + BEAT * 2.5, ROOT[c], .18); bass(t + BEAT * 3, ROOT[c] + 7, .16, .3);
        kick(t, .55); kick(t + BEAT * 2, .45); kick(t + BEAT * 2.75, .25);
        for (const bt of [1, 3]) hit(t + bt * BEAT, .14, 'bandpass', 1900, .9, .22, .1, .2);
        for (let i = 0; i < 8; i++) hit(t + i * BEAT / 2 + (i % 2 ? .02 : 0), .05, 'highpass', 7000, .7, i % 2 ? .05 : .08, -.3);
      }
      if (k % 2 === 1 && k > 1 && !end) MOTIF.forEach(([bt, m]) => pluck(t + bt * BEAT, m, .07, .3, .6));
    }
    const buf = await ac.startRendering(), n = Math.ceil((DUR + 1.5) * SR);
    const L = buf.getChannelData(0), R = buf.getChannelData(1), v = new DataView(new ArrayBuffer(44 + n * 4));
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); ws(8, 'WAVE'); ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, n * 4, true);
    for (let i = 0, o = 44; i < n; i++, o += 4){ v.setInt16(o, Math.max(-1, Math.min(1, L[i])) * 32767, true); v.setInt16(o + 2, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
    const u = new Uint8Array(v.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s);
  }, { DUR: +dur });
  fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  await b.close();
  console.log('写出', out);
})();
