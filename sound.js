(() => {
  'use strict';

  const SOUND_KEY = 'paper-planes-sound';
  const MUSIC_KEY = 'paper-planes-music';
  const MASTER_VOLUME = 0.32;
  const MUSIC_VOLUME = 0.68;

  // Warm, airy chord progression: Cmaj9 -> Am9 -> Fmaj7 -> G6add9
  const CHORDS = [
    [130.81, 196.00, 246.94, 293.66, 329.63],
    [110.00, 164.81, 196.00, 246.94, 261.63],
    [87.31, 130.81, 164.81, 220.00, 261.63],
    [98.00, 146.83, 164.81, 246.94, 293.66],
  ];
  const CHORD_LENGTH = 9; // seconds
  const BELL_NOTES = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50];

  let ctx = null;
  let master = null;
  let musicBus = null;
  let noiseBuffer = null;
  let enabled = true;
  let musicEnabled = true;
  let lastBurnAt = 0;
  let lastWhooshAt = 0;
  let crackleTimer = 0;

  let musicStarted = false;
  let chordIndex = 0;
  let nextChordAt = 0;
  let nextBellAt = 0;
  let padVoices = [];

  try {
    if (localStorage.getItem(SOUND_KEY) === 'off') enabled = false;
    if (localStorage.getItem(MUSIC_KEY) === 'off') musicEnabled = false;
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

      musicBus = ctx.createGain();
      musicBus.gain.value = 0;
      musicBus.connect(master);

      const length = ctx.sampleRate;
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function startMusic() {
    if (musicStarted || !ctx) return;
    musicStarted = true;
    const now = ctx.currentTime;

    // Soft low-pass filter with a slow breathing sweep
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 680;
    filter.Q.value = 0.5;
    filter.connect(musicBus);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 220;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start(now);

    // Five sustained pad voices: a sine with a softly detuned triangle layer
    padVoices = CHORDS[0].map((freq, i) => {
      const gain = ctx.createGain();
      gain.gain.value = i === 0 ? 0.06 : 0.045;
      gain.connect(filter);

      const sine = ctx.createOscillator();
      sine.type = 'sine';
      sine.frequency.value = freq;
      sine.connect(gain);
      sine.start(now);

      const tri = ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.value = freq;
      tri.detune.value = (i % 2 ? 1 : -1) * 4;
      const triGain = ctx.createGain();
      triGain.gain.value = 0.28;
      tri.connect(triGain);
      triGain.connect(gain);
      tri.start(now);

      return { sine, tri, freq };
    });

    // Whisper-quiet airy breeze underneath the pad
    const wind = ctx.createBufferSource();
    wind.buffer = noiseBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 280;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.014;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(musicBus);
    wind.start(now);

    nextChordAt = now + CHORD_LENGTH;
    nextBellAt = now + 2.5;
    fadeMusic(musicEnabled);
  }

  function fadeMusic(on) {
    if (!ctx || !musicBus) return;
    musicBus.gain.setTargetAtTime(on ? MUSIC_VOLUME : 0, ctx.currentTime, on ? 1.2 : 0.4);
  }

  function nextChord() {
    chordIndex = (chordIndex + 1) % CHORDS.length;
    const target = CHORDS[chordIndex];
    const now = ctx.currentTime;
    const glide = 3.2;

    // Pair each voice with the closest unused note to keep the glide smooth.
    const remaining = target.slice();
    for (const voice of padVoices) {
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const dist = Math.abs(Math.log2(remaining[i] / voice.freq));
        if (dist < bestDist) { bestDist = dist; best = i; }
      }
      const freq = remaining.splice(best, 1)[0];
      voice.freq = freq;
      voice.sine.frequency.exponentialRampToValueAtTime(freq, now + glide);
      voice.tri.frequency.exponentialRampToValueAtTime(freq, now + glide);
    }
    nextChordAt = now + CHORD_LENGTH;
  }

  function bell() {
    const now = ctx.currentTime;
    const freq = BELL_NOTES[Math.floor(Math.random() * BELL_NOTES.length)];
    const dur = 2.2 + Math.random() * 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const out = g;
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.random() * 1.2 - 0.6;
      g.connect(pan);
      pan.connect(musicBus);
    } else {
      g.connect(musicBus);
    }

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    osc.connect(out);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    const harmonic = ctx.createOscillator();
    harmonic.type = 'sine';
    harmonic.frequency.value = freq * 2;
    const hg = ctx.createGain();
    hg.gain.value = 0.14;
    harmonic.connect(hg);
    hg.connect(out);
    harmonic.start(now);
    harmonic.stop(now + dur + 0.02);

    nextBellAt = now + 2.8 + Math.random() * 4.2;
  }

  function updateMusic() {
    if (!ctx || !musicStarted) return;
    if (ctx.currentTime >= nextChordAt) nextChord();
    if (ctx.currentTime >= nextBellAt) bell();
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
      type: 'bandpass',
      freq: 2200 + Math.random() * 2000,
      q: 1.2,
      duration: 0.025 + Math.random() * 0.025,
      gain,
      attack: 0.005,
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
    if (nowMs - lastBurnAt < 110) return;
    lastBurnAt = nowMs;

    const v = 0.92 + Math.random() * 0.16; // slight variation between burns

    // 1. Ignition flare: swells up smoothly (no tap) with a fuller flame lick.
    noiseBurst({
      type: 'lowpass',
      freq: 560 * v,
      freqEnd: 1500 * v,
      q: 0.7,
      duration: 0.36,
      gain: 0.25,
      attack: 0.04,
    });
    noiseBurst({
      type: 'bandpass',
      freq: 700 * v,
      freqEnd: 2000 * v,
      q: 0.6,
      duration: 0.24,
      gain: 0.11,
      attack: 0.03,
    });
    thump(140 * v, 55, 0.21, 0.085);

    // 2. Paper curling and crinkling as the fold catches.
    noiseBurst({
      type: 'bandpass',
      freq: 1700 * v,
      freqEnd: 3200 * v,
      q: 1.1,
      duration: 0.48,
      gain: 0.20,
      attack: 0.025,
      rate: 0.95 + Math.random() * 0.15,
    });

    // 3. Brighter sizzling tail that fades out like burning paper.
    noiseBurst({
      type: 'highpass',
      freq: 3500 * v,
      q: 0.7,
      duration: 0.65,
      gain: 0.09,
      attack: 0.07,
      delay: 0.05,
    });

    // 4. Denser crackles plus a couple of crisp paper snaps, after the flare onset.
    const pops = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < pops; i++) {
      cracklePop(0.07 + Math.random() * 0.5, 0.04 + Math.random() * 0.05);
    }
    for (let i = 0; i < 2; i++) {
      noiseBurst({
        type: 'bandpass',
        freq: 3600 + Math.random() * 1500,
        q: 1.4,
        duration: 0.022 + Math.random() * 0.015,
        gain: 0.085 + Math.random() * 0.035,
        attack: 0.004,
        delay: 0.12 + Math.random() * 0.28,
      });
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
    if (!ctx) return;
    if (musicEnabled) updateMusic();
    if (!enabled || !fireActive) return;
    crackleTimer -= dt;
    if (crackleTimer <= 0) {
      cracklePop(0, 0.015 + Math.random() * 0.03);
      crackleTimer = 0.1 + Math.random() * 0.36;
    }
  }

  function unlock() {
    const c = ensure();
    if (c) startMusic();
    return c;
  }

  function setEnabled(value) {
    enabled = !!value;
    try { localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off'); } catch (_) { /* ignore */ }
    if (master && ctx) master.gain.setTargetAtTime(enabled ? MASTER_VOLUME : 0, ctx.currentTime, 0.03);
    return enabled;
  }

  function setMusicEnabled(value) {
    musicEnabled = !!value;
    try { localStorage.setItem(MUSIC_KEY, musicEnabled ? 'on' : 'off'); } catch (_) { /* ignore */ }
    fadeMusic(musicEnabled);
    return musicEnabled;
  }

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {});
    else ctx.resume().catch(() => {});
  });

  window.PaperSound = {
    unlock,
    fireOn,
    fireOff,
    planeBurn,
    whoosh,
    tick,
    setEnabled,
    toggle: () => setEnabled(!enabled),
    isEnabled: () => enabled,
    setMusicEnabled,
    toggleMusic: () => setMusicEnabled(!musicEnabled),
    isMusicEnabled: () => musicEnabled,
  };
})();
