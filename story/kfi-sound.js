/* KFI 이야기 — 배경음악과 내레이션.
   소리를 켜면 영상이 보통 속도(1배)로 재생되어 장면마다 내레이션이 다 들어갑니다. 소리가 꺼져 있으면 1.5배로 재생됩니다(window.__svRate).
   소리는 사용자가 '소리 켜기'를 눌러야 시작됩니다(브라우저 자동재생 정책).
   영상 엔진이 공개하는 window.__svState()의 재생 시점(T)을 읽어 음악 위치와 장면별 내레이션을 맞춥니다. */
(() => {
  const D = 76, K = [0, .11, .21, .31, .39, .47, .55, .63, .74, .88];
  const SRC = { music: 'audio/music.mp3', narr: K.map((_, i) => `audio/n${String(i + 1).padStart(2, '0')}.mp3`) };
  const MUSIC = .32, DUCK = .12;
  let ctx = null, master, musicG, narrG, musicBuf = null, narrBufs = [], ready = false, on = false, loading = false;
  let musicSrc = null, musicT0 = 0, musicOff = 0, narrSrc = null, narrEnd = 0, lastBeat = -1, lastT = -1, fading = false;
  const state = () => (window.__svState ? window.__svState() : null);

  const ICON = {
    off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M16 9.2l5 5.6M21 9.2l-5 5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    on: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };
  let btn = null;
  const paint = () => { if (!btn) return; btn.innerHTML = (on ? ICON.on : ICON.off) + `<span>${loading ? '불러오는 중' : on ? '소리 끄기' : '소리 켜기'}</span>`; btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); };
  const mount = () => {
    const bar = document.querySelector('.sv-ctrl'); if (!bar) return setTimeout(mount, 200);
    btn = document.createElement('button'); btn.type = 'button'; btn.className = 'snd'; btn.setAttribute('aria-label', '음악과 내레이션 켜기·끄기');
    btn.addEventListener('click', toggle); bar.appendChild(btn); paint();
  };

  async function load() {
    const get = async (u) => { const r = await fetch(u); return await ctx.decodeAudioData(await r.arrayBuffer()); };
    const all = await Promise.all([get(SRC.music), ...SRC.narr.map(get)]);
    musicBuf = all[0]; narrBufs = all.slice(1); ready = true;
  }
  async function toggle() {
    if (!ctx) { // created inside the click so phones allow it
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC(); master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      musicG = ctx.createGain(); musicG.gain.value = MUSIC; musicG.connect(master); narrG = ctx.createGain(); narrG.connect(master);
    }
    on = !on; ctx.resume(); setRate();
    if (on && !ready && !loading) { loading = true; paint(); try { await load(); } catch (e) { on = false; } loading = false; }
    if (on) { fade(1, .6); lastBeat = -1; lastT = -1; } else { fade(0, .35); setTimeout(() => { if (!on) ctx.suspend(); }, 450); }
    setRate(); paint();
  }
  const setRate = () => { if (on) window.__svRate = 1; else delete window.__svRate; };
  const fade = (v, s) => { const g = master.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + s); };

  const stopMusic = () => { if (musicSrc) { try { musicSrc.stop(); } catch (e) {} musicSrc.disconnect(); musicSrc = null; } };
  const startMusic = (T) => { stopMusic(); if (T > musicBuf.duration - .3) return; const s = ctx.createBufferSource(); s.buffer = musicBuf; s.connect(musicG);
    const t = ctx.currentTime + .03; s.start(t, T); musicSrc = s; musicT0 = t; musicOff = T; };
  const musicPos = () => (musicSrc ? musicOff + (ctx.currentTime - musicT0) : -1);
  const stopNarr = () => { if (narrSrc) { try { narrSrc.stop(); } catch (e) {} narrSrc.disconnect(); narrSrc = null; } narrEnd = 0; duckTo(MUSIC, .5); };
  const duckTo = (v, s, at) => { const g = musicG.gain, t = at ?? ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + s); };
  const playNarr = (i, delay) => {
    const b = narrBufs[i]; if (!b) return;
    const t = Math.max(ctx.currentTime + Math.max(0, delay), narrEnd + .12); // never cut the previous line short
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(narrG); s.start(t); narrSrc = s; narrEnd = t + b.duration;
    const g = musicG.gain; g.cancelScheduledValues(ctx.currentTime); g.setValueAtTime(g.value, ctx.currentTime); g.linearRampToValueAtTime(DUCK, t + .2); g.setValueAtTime(DUCK, narrEnd); g.linearRampToValueAtTime(MUSIC, narrEnd + .9);
    s.onended = () => { if (narrSrc === s) narrSrc = null; };
  };

  function tick() {
    requestAnimationFrame(tick);
    if (!on || !ready || !ctx) return;
    const s = state(); if (!s) return;
    const T = s.T, jumped = lastT >= 0 && Math.abs(T - lastT) > .7;
    if (s.ended) { if (!fading) { fading = true; fade(0, 2.5); } lastT = T; return; }
    if (fading) { fading = false; fade(1, .4); }
    const active = s.playing && s.visible && !document.hidden;
    if (!active) { if (ctx.state === 'running') ctx.suspend(); lastT = T; return; }
    if (ctx.state !== 'running') ctx.resume();
    // music follows the film's clock
    const mp = musicPos(); if ((mp < 0 && T < musicBuf.duration - .3) || (mp >= 0 && Math.abs(mp - T) > .6)) startMusic(T);
    // one line per scene, at the start of the scene
    let b = 0; for (let i = 0; i < K.length; i++) if (T >= K[i] * D) b = i;
    if (jumped) stopNarr();
    if (b !== lastBeat) { const into = T - K[b] * D; if (into < 1.2) playNarr(b, (b === 0 ? .9 : .4) - into); lastBeat = b; }
    lastT = T;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  requestAnimationFrame(tick);
})();
