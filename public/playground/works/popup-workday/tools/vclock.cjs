// 逐帧渲染用的虚拟时钟：注入页面后，页面里的时间只在 Node 这边调 __vt.advance(ms) 时才往前走。
// 接管的东西：performance.now、Date.now、setTimeout/setInterval、requestAnimationFrame、CSS 动画和过渡（document.getAnimations()
// 全部暂停，每帧按虚拟时间设 currentTime），Web Audio（换成 OfflineAudioContext，currentTime 读虚拟时间，最后一次性离线合成）。
// 所以截图多慢都不影响画面节奏，60fps 一帧不掉，声音和画面按同一根时间轴对齐。
// 限制：页面不能依赖 animationend / transitionend（暂停的动画不会触发结束事件）。
module.exports = function install({ sampleRate = 48000, maxSec = 300 } = {}){
  let VT = 0, seq = 1, rafSeq = 1;
  const D0 = Date.now(), q = [], rafs = new Map(), starts = new WeakMap();
  performance.now = () => VT;
  Date.now = () => D0 + VT;
  const call = (fn, a) => { try { typeof fn === 'function' ? fn(...a) : (0, eval)(String(fn)); } catch (e) { console.error(e); } };
  window.setTimeout = (fn, ms = 0, ...a) => { const id = seq++; q.push({ id, t: VT + Math.max(0, +ms || 0), fn, a }); return id; };
  window.setInterval = (fn, ms = 0, ...a) => { const iv = Math.max(1, +ms || 0), id = seq++; q.push({ id, t: VT + iv, fn, a, iv }); return id; };
  window.clearTimeout = window.clearInterval = id => { const i = q.findIndex(x => x.id === id); if (i >= 0) q.splice(i, 1); };
  window.requestAnimationFrame = fn => { const id = rafSeq++; rafs.set(id, fn); return id; };
  window.cancelAnimationFrame = id => { rafs.delete(id); };

  // Web Audio：页面 new AudioContext() 拿到的是同一个离线上下文
  let OFF = null;
  const AC = function(){
    if (OFF) return OFF;
    OFF = new OfflineAudioContext(2, Math.ceil(sampleRate * maxSec), sampleRate);
    Object.defineProperty(OFF, 'currentTime', { get: () => VT / 1000 });
    Object.defineProperty(OFF, 'state', { get: () => 'running' });
    OFF.resume = () => Promise.resolve(); OFF.suspend = () => Promise.resolve();
    return OFF;
  };
  window.AudioContext = window.webkitAudioContext = AC;

  function sync(){
    for (const a of document.getAnimations()){
      let s = starts.get(a);
      if (s === undefined){ s = VT; starts.set(a, s); a.pause(); }
      a.currentTime = VT - s;
    }
  }
  window.__vt = {
    now: () => VT,
    advance(ms){
      const end = VT + ms;
      for (;;){
        q.sort((a, b) => a.t - b.t || a.id - b.id);
        const x = q[0]; if (!x || x.t > end) break;
        VT = Math.max(VT, x.t);
        if (x.iv) x.t += x.iv; else q.shift();
        call(x.fn, x.a);
      }
      VT = end;
      const cbs = [...rafs.values()]; rafs.clear();
      for (const fn of cbs) call(fn, [VT]);
      sync();
    },
    // 离线合成整条音轨，截到 sec 秒，转成 16 位立体声 WAV 的 base64
    async audio(sec){
      if (!OFF) return null;
      const buf = await OFF.startRendering(), n = Math.min(buf.length, Math.ceil(sec * sampleRate));
      const L = buf.getChannelData(0), R = buf.getChannelData(1), out = new DataView(new ArrayBuffer(44 + n * 4));
      const ws = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
      ws(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); ws(8, 'WAVE'); ws(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
      out.setUint16(22, 2, true); out.setUint32(24, sampleRate, true); out.setUint32(28, sampleRate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true);
      ws(36, 'data'); out.setUint32(40, n * 4, true);
      for (let i = 0, o = 44; i < n; i++, o += 4){ out.setInt16(o, Math.max(-1, Math.min(1, L[i])) * 32767, true); out.setInt16(o + 2, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
      const u = new Uint8Array(out.buffer); let s = '';
      for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
      return btoa(s);
    }
  };
};
