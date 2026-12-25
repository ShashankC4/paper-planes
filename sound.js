(() => {
  'use strict';

  const STORAGE_KEY = 'paper-planes-sound';
  const MASTER_VOLUME = 0.32;

  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let enabled = true;
  let lastBurnAt = 0;
  let lastWhooshAt = 0;
  let crackleTimer = 0;

  try {
    if (localStorage.getItem(STORAGE_KEY) === 'off') enabled = false;
  } catch (_) { /* storage unavailable */ }

  function ensure() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        ctx = new AudioCtx();
      } catch (_) {
        return null;
      }
      master = ctx.createGain();
      master.gain.value = enabled ? MASTER_VOLUME : 0;
      master.connect(ctx.destination);

      const length = ctx.sampleRate;
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function noiseBurst(o) {
    if (!enabled) return;
    const c = ensure();
    if (!c) return;
    const now = c.currentTime + (o.delay || 0);
    const dur = o.duration;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer;
    src.playbackRate.value = o.rate || 1;

    const filter = c.createBiquadFilter();
    filter.type = o.type || 'bandpass';
    filter.frequency.setValueAtTime(o.freq, now);
    if (o.freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, o.freqEnd), now + dur);
    }
    filter.Q.value = o.q || 1;

    const g = c.createGain();
    const peak = o.gain;
    const attack = o.attack || 0.008;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + Math.min(attack, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    const offset = Math.random() * Math.max(0, 1 - dur - 0.1);
    src.start(now, offset, dur + 0.02);
    src.stop(now + dur + 0.03);
  }

  function thump(freqStart, freqEnd, duration, gain) {
    if (!enabled) return;
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  function cracklePop(delay = 0, gain = 0.05) {
    noiseBurst({
      type: 'highpass',
      freq: 2200 + Math.random() * 2200,
      q: 0.7,
      duration: 0.018 + Math.random() * 0.025,
      gain,
      attack: 0.002,
      delay,
    });
  }

  function fireOn() {
    ensure();
    noiseBurst({ type: 'lowpass', freq: 1900, freqEnd: 340, q: 0.8, duration: 0.38, gain: 0.32, attack: 0.025 });
    thump(150, 52, 0.22, 0.13);
    cracklePop(0.06, 0.06);
    cracklePop(0.15, 0.045);
    crackleTimer = 0.2;
  }

  function fireOff() {
    ensure();
    noiseBurst({ type: 'lowpass', freq: 950, freqEnd: 220, q: 0.7, duration: 0.2, gain: 0.12, attack: 0.01 });
  }

  function planeBurn() {
    if (!enabled) return;
    const c = ensure();
    if (!c) return;
    const nowMs = c.currentTime * 1000;
    if (nowMs - lastBurnAt < 75) return;
    lastBurnAt = nowMs;

    // Paper catching: a quick sizzle plus a few sharp crackles.
    noiseBurst({ type: 'bandpass', freq: 2500, freqEnd: 850, q: 1.1, duration: 0.3, gain: 0.26, attack: 0.004 });
    const pops = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < pops; i++) {
      cracklePop(0.02 + Math.random() * 0.26, 0.05 + Math.random() * 0.08);
    }
  }

  function whoosh(intensity) {
    if (!enabled) return;
    const c = ensure();
    if (!c) return;
    const nowMs = c.currentTime * 1000;
    if (nowMs - lastWhooshAt < 190) return;
    lastWhooshAt = nowMs;
    const v = Math.max(0, Math.min(1, intensity));
    noiseBurst({
      type: 'bandpass',
      freq: 700 + v * 500,
      freqEnd: 260,
      q: 0.9,
      duration: 0.15,
      gain: 0.025 + v * 0.045,
      attack: 0.035,
      rate: 0.9 + Math.random() * 0.3,
    });
  }

  function tick(dt, fireActive) {
    if (!enabled || !fireActive || !ctx) return;
    crackleTimer -= dt;
    if (crackleTimer <= 0) {
      cracklePop(0, 0.015 + Math.random() * 0.03);
      crackleTimer = 0.1 + Math.random() * 0.36;
    }
  }

  function setEnabled(value) {
    enabled = !!value;
    try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch (_) { /* ignore */ }
    if (master && ctx) master.gain.setTargetAtTime(enabled ? MASTER_VOLUME : 0, ctx.currentTime, 0.03);
    return enabled;
  }

  window.PaperSound = {
    unlock: ensure,
    fireOn,
    fireOff,
    planeBurn,
    whoosh,
    tick,
    setEnabled,
    toggle: () => setEnabled(!enabled),
    isEnabled: () => enabled,
  };
})();
