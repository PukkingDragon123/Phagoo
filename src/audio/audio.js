// PHAGOO — procedural audio system.
// Everything is synthesized with WebAudio: no audio files, no dependencies.
//
//   import audio from './audio/audio.js';
//   audio.init();                       // lazily creates the AudioContext, resumes on first gesture
//   audio.play('punch_hit', { pitch: 1, vol: 1, pan: 0 });
//   const h = audio.loop('swim'); h.setParam(0.7); h.stop(0.3);
//   audio.music('explore', { fade: 2 });
//   audio.ambience('bloodstream', { fade: 3 });
//   audio.voice('phagoo', 'Hi dad!');   // -> duration in seconds
//
// Graph:  [music moods] -> musicBus --\
//         [sfx shots]   -> sfxBus   ----> mix -> lowpass(muffle) -> compressor -> master -> limiter -> softclip -> out
//         [ambience]    -> ambBus   --/      ^
//         each bus also feeds a shared procedural convolution reverb ----/

/* ------------------------------------------------------------------ */
/* utilities                                                           */
/* ------------------------------------------------------------------ */

let ctx = null;              // the AudioContext (module-level for terse synth helpers)
const NOISE = {};            // shared noise buffers: white, pink, brown
const WAVES = {};            // shared PeriodicWaves
const CURVES = {};           // shared WaveShaper curves

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const rndi = (a, b) => Math.floor(rnd(a, b + 1));
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const chance = (p) => Math.random() < p;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const semi = (s) => Math.pow(2, s / 12);
const EPS = 0.0001;

const NOTE_IDX = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
/** 'C4' -> 60 */
function n2m(s) {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(s);
  if (!m) throw new Error('bad note ' + s);
  return 12 * (+m[2] + 1) + NOTE_IDX[m[1]];
}
/** 'A3 D4 F4' -> [57, 62, 65] */
const ch = (s) => s.trim().split(/\s+/).map(n2m);

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harm: [0, 2, 3, 5, 7, 8, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixo: [0, 2, 4, 5, 7, 9, 10],
  pentaMaj: [0, 2, 4, 7, 9],
  pentaMin: [0, 3, 5, 7, 10],
};
/** scale degree (can be negative / > 7) -> midi */
function deg(root, scale, d) {
  const n = scale.length;
  const o = Math.floor(d / n);
  const i = ((d % n) + n) % n;
  return root + o * 12 + scale[i];
}

/* ------------------------------------------------------------------ */
/* node helpers (all use the module ctx)                               */
/* ------------------------------------------------------------------ */

function G(v = 1, dest) {
  const g = ctx.createGain();
  g.gain.value = v;
  if (dest) g.connect(dest);
  return g;
}
function F(type, freq, Q = 0.707, dest) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = Q;
  if (dest) f.connect(dest);
  return f;
}
function O(type, freq, dest) {
  const o = ctx.createOscillator();
  if (typeof type === 'string') o.type = type;
  else o.setPeriodicWave(type);
  o.frequency.value = Math.min(freq, ctx.sampleRate * 0.45);
  if (dest) o.connect(dest);
  return o;
}
function N(kind = 'white', dest, rate = 1) {
  const s = ctx.createBufferSource();
  s.buffer = NOISE[kind];
  s.loop = true;
  s.playbackRate.value = rate;
  if (dest) s.connect(dest);
  return s;
}
function P(pan, dest) {
  const p = ctx.createStereoPanner();
  p.pan.value = clamp(pan, -1, 1);
  if (dest) p.connect(dest);
  return p;
}
function WS(curveName, dest) {
  const w = ctx.createWaveShaper();
  w.curve = CURVES[curveName];
  w.oversample = '2x';
  if (dest) w.connect(dest);
  return w;
}
/** start/stop a source (noise gets a random buffer offset for variety) */
function run(src, t, end) {
  if (src.buffer) src.start(t, Math.random() * (src.buffer.duration - 0.1));
  else src.start(t);
  src.stop(end);
  return src;
}
/** percussive envelope on a gain node; returns the end time */
function perc(g, t, a, d, peak = 1) {
  const p = g.gain;
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  p.exponentialRampToValueAtTime(Math.max(EPS, peak * 0.001), t + a + d);
  p.linearRampToValueAtTime(0, t + a + d + 0.01);
  return t + a + d + 0.02;
}
/** attack / hold / release envelope (sustained notes); returns end time */
function ahr(g, t, a, hold, r, peak = 1, sus = 1) {
  const p = g.gain;
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  if (sus !== 1) p.setTargetAtTime(peak * sus, t + a, Math.max(0.02, hold * 0.3));
  p.setTargetAtTime(0, t + a + hold, r / 4);
  p.setValueAtTime(0, t + a + hold + r * 1.5);
  return t + a + hold + r * 1.5 + 0.02;
}
function sweep(param, t, from, to, dur, lin = false) {
  param.setValueAtTime(from, t);
  if (lin) param.linearRampToValueAtTime(to, t + dur);
  else param.exponentialRampToValueAtTime(Math.max(EPS, to), t + dur);
}

/* ------------------------------------------------------------------ */
/* shared buffers / waves / curves                                     */
/* ------------------------------------------------------------------ */

function buildShared() {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 2.5);
  const white = ctx.createBuffer(1, len, sr);
  const pink = ctx.createBuffer(1, len, sr);
  const brown = ctx.createBuffer(1, len, sr);
  const w = white.getChannelData(0), pk = pink.getChannelData(0), br = brown.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const x = Math.random() * 2 - 1;
    w[i] = x * 0.9;
    // Paul Kellet's pink filter
    b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759;
    b2 = 0.969 * b2 + x * 0.153852; b3 = 0.8665 * b3 + x * 0.3104856;
    b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898;
    pk[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11;
    b6 = x * 0.115926;
    last = (last + 0.02 * x) / 1.02;
    br[i] = last * 3.5;
  }
  // smooth loop seams (crossfade the last 20ms into the start)
  const xf = Math.floor(sr * 0.02);
  for (const d of [w, pk, br]) {
    for (let i = 0; i < xf; i++) {
      const k = i / xf;
      d[len - xf + i] = d[len - xf + i] * (1 - k) + d[i] * k;
    }
  }
  NOISE.white = white; NOISE.pink = pink; NOISE.brown = brown;

  const mk = (amps) => {
    const re = new Float32Array(amps.length + 1), im = new Float32Array(amps.length + 1);
    amps.forEach((a, i) => { im[i + 1] = a; });
    return ctx.createPeriodicWave(re, im);
  };
  WAVES.piano = mk([1, 0.55, 0.32, 0.22, 0.12, 0.09, 0.05, 0.035, 0.02, 0.012]);
  WAVES.harp = mk([1, 0.35, 0.12, 0.06, 0.03, 0.015]);
  WAVES.reed = mk([1, 0.7, 0.55, 0.42, 0.3, 0.25, 0.18, 0.14, 0.1, 0.08, 0.06, 0.04]);
  WAVES.organ = mk([1, 0.5, 0.0, 0.25, 0.0, 0.12, 0.0, 0.06]);
  WAVES.hollow = mk([1, 0, 0.33, 0, 0.2, 0, 0.14, 0, 0.11]);
  WAVES.uke = mk([1, 0.6, 0.45, 0.2, 0.15, 0.08, 0.05]);

  const curve = (fn, n = 2048) => {
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = fn((i / (n - 1)) * 2 - 1);
    return c;
  };
  CURVES.soft = curve((x) => Math.tanh(x * 2) / Math.tanh(2));
  CURVES.drive = curve((x) => Math.tanh(x * 5) / Math.tanh(5));
  CURVES.fuzz = curve((x) => Math.sign(x) * (1 - Math.exp(-Math.abs(x) * 9)));
  // master safety clipper: input pre-scaled by 0.5, so u in [-1,1] represents x in [-2,2].
  // linear below 0.7, smooth knee to an asymptote of 0.985.
  CURVES.master = curve((u) => {
    const x = u * 2, ax = Math.abs(x), k = 0.7;
    if (ax <= k) return x;
    return Math.sign(x) * (k + (0.985 - k) * Math.tanh((ax - k) / (0.985 - k)));
  }, 8192);
}

/** procedural stereo impulse response: pre-delay, early reflections, darkening diffuse tail */
function makeIR(seconds = 2.6, decayPow = 2.4, bright = 0.85) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const pre = Math.floor(sr * 0.014);
  const buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const x = (i - pre) / (len - pre);
      const alpha = bright * (1 - 0.82 * Math.sqrt(x)); // high-frequency damping over time
      lp += (Math.random() * 2 - 1 - lp) * alpha;
      d[i] = lp * Math.pow(1 - x, decayPow) * (x < 0.04 ? x / 0.04 : 1);
    }
    for (let k = 0; k < 14; k++) {
      const idx = pre + Math.floor(rnd(0.002, 0.09) * sr);
      if (idx < len) d[idx] += rnd(-0.6, 0.6) * (1 - k / 16);
    }
  }
  return buf;
}

/* ------------------------------------------------------------------ */
/* SFX building blocks — each takes an output node and a start time    */
/* ------------------------------------------------------------------ */

/** pitched oscillator with percussive envelope and optional glide */
function tone(o, t, { type = 'sine', f = 440, f2 = 0, glide = 0, dur = 0.2, a = 0.004, vol = 0.5, lin = false, detune = 0, lp = 0, vib = 0, vibRate = 6 } = {}) {
  const g = G(0);
  let dest = g;
  if (lp) { const fl = F('lowpass', lp, 0.8); fl.connect(g); dest = fl; }
  g.connect(o);
  const os = O(type, f, dest);
  os.detune.value = detune;
  if (f2) sweep(os.frequency, t, f, f2, glide || dur, lin);
  let lfo = null;
  if (vib) {
    lfo = O('sine', vibRate);
    const lg = G(f * vib, os.frequency);
    lfo.connect(lg);
  }
  const end = perc(g, t, a, dur, vol);
  run(os, t, end);
  if (lfo) run(lfo, t, end);
  return os;
}
/** filtered noise burst with optional filter sweep */
function noise(o, t, { kind = 'white', ft = 'bandpass', f = 1000, f2 = 0, q = 1, dur = 0.2, a = 0.004, vol = 0.5, rate = 1, glide = 0, lin = false } = {}) {
  const g = G(0, o);
  const fl = F(ft, f, q, g);
  const s = N(kind, fl, rate);
  if (f2) sweep(fl.frequency, t, f, f2, glide || dur, lin);
  const end = perc(g, t, a, dur, vol);
  run(s, t, end);
  return fl;
}
/** sustained noise with attack/hold/release (whooshes, hiss) */
function noiseSus(o, t, { kind = 'white', ft = 'bandpass', f = 1000, f2 = 0, q = 1, a = 0.05, hold = 0.2, r = 0.2, vol = 0.4, lin = false } = {}) {
  const g = G(0, o);
  const fl = F(ft, f, q, g);
  const s = N(kind, fl);
  if (f2) sweep(fl.frequency, t, f, f2, a + hold + r * 0.5, lin);
  const end = ahr(g, t, a, hold, r, vol);
  run(s, t, end);
  return fl;
}
/** 2-operator FM tone */
function fm(o, t, { f = 440, f2 = 0, ratio = 2, index = 2, index2 = 0.1, dur = 0.5, a = 0.003, vol = 0.4, type = 'sine', mtype = 'sine' } = {}) {
  const g = G(0, o);
  const car = O(type, f, g);
  const mod = O(mtype, f * ratio);
  const mg = G(f * index);
  mod.connect(mg); mg.connect(car.frequency);
  sweep(mg.gain, t, f * index + EPS, f * index2 + EPS, dur);
  if (f2) { sweep(car.frequency, t, f, f2, dur); sweep(mod.frequency, t, f * ratio, f2 * ratio, dur); }
  const end = perc(g, t, a, dur, vol);
  run(car, t, end); run(mod, t, end);
  return end;
}
/** liquid bubble: sine with a fast upward chirp */
function bubble(o, t, f = 600, dur = 0.06, vol = 0.3) {
  const g = G(0, o);
  const os = O('sine', f, g);
  sweep(os.frequency, t, f, f * rnd(1.8, 2.6), dur);
  perc(g, t, 0.002, dur, vol);
  run(os, t, t + dur + 0.05);
}
function click(o, t, vol = 0.3, f = 4000, dur = 0.012) {
  noise(o, t, { ft: 'highpass', f, q: 0.7, dur, a: 0.0008, vol });
}
/** low body thump with pitch drop */
function thud(o, t, f0 = 130, f1 = 45, dur = 0.3, vol = 0.6, type = 'sine') {
  const g = G(0, o);
  const os = O(type, f0, g);
  sweep(os.frequency, t, f0, f1, dur * 0.7);
  const end = perc(g, t, 0.002, dur, vol);
  run(os, t, end);
}
/** wet squelch: resonant band-passed noise with a swept centre + low wobble */
function squish(o, t, { dur = 0.15, vol = 0.4, f0 = 1600, f1 = 300, q = 4, wob = 0 } = {}) {
  noise(o, t, { kind: 'pink', ft: 'bandpass', f: f0, f2: f1, q, dur, a: 0.003, vol });
  noise(o, t, { kind: 'white', ft: 'lowpass', f: f0 * 0.6, f2: f1 * 0.5, q: 1, dur: dur * 0.7, vol: vol * 0.35 });
  if (wob) tone(o, t, { type: 'sine', f: wob, f2: wob * 0.55, dur: dur * 0.9, vol: vol * 0.6, vib: 0.15, vibRate: 32 });
}
/** inharmonic bell / chime */
function bell(o, t, f, dur = 1, vol = 0.25, bright = 1) {
  const parts = [[1, 1, 1], [2.0, 0.42, 0.6], [3.01, 0.22 * bright, 0.4], [4.17, 0.12 * bright, 0.25], [5.43, 0.07 * bright, 0.16]];
  for (const [r, a, dd] of parts) {
    if (f * r > 16000) continue;
    tone(o, t, { type: 'sine', f: f * r, dur: dur * dd, a: 0.002, vol: vol * a });
  }
}
/** band-pass sweep "whoosh" */
function whoosh(o, t, { dur = 0.3, vol = 0.3, f0 = 500, f1 = 2500, q = 1.5, kind = 'pink' } = {}) {
  const g = G(0, o);
  const fl = F('bandpass', f0, q, g);
  const s = N(kind, fl);
  fl.frequency.setValueAtTime(f0, t);
  fl.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.55);
  fl.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + dur * 0.45);
  g.gain.exponentialRampToValueAtTime(EPS, t + dur);
  run(s, t, t + dur + 0.02);
}
/** run of tiny high sparkle chimes */
function sparkles(o, t, n = 6, base = 2400, spread = 0.5, vol = 0.12) {
  const pent = [0, 2, 4, 7, 9, 12, 14, 16, 19];
  for (let i = 0; i < n; i++) {
    const tt = t + i * (spread / n) + rnd(0, 0.02);
    const f = base * semi(pick(pent));
    tone(o, tt, { type: 'sine', f, dur: rnd(0.12, 0.3), vol: vol * rnd(0.5, 1) });
    if (f * 2.76 < 15000) tone(o, tt, { type: 'sine', f: f * 2.76, dur: 0.06, vol: vol * 0.25 });
  }
}
/** formant "voice" vowel through a saw/pulse source */
const VOWELS = {
  a: [800, 1150, 2900], e: [480, 2000, 2700], i: [300, 2300, 3000], o: [480, 820, 2600], u: [330, 700, 2500],
  aw: [600, 950, 2500], ah: [700, 1220, 2600], oo: [350, 800, 2300],
};
function formantBank(dest, vowel, scale = 1, q = 9) {
  const v = VOWELS[vowel] || VOWELS.a;
  const input = G(1);
  const lv = [1, 0.55, 0.22];
  input.filters = v.map((fr, i) => {
    const fl = F('bandpass', fr * scale, q, G(lv[i] * (q / 3), dest));
    input.connect(fl);
    return fl;
  });
  return input;
}
/** tremolo stage: a gain whose level is modulated between (1-depth) and 1 */
function trem(dest, t, end, rate, depth = 0.5, type = 'sine') {
  const g = G(1 - depth / 2, dest);
  const l = O(type, rate);
  l.connect(G(depth / 2, g.gain));
  run(l, t, end);
  g.lfo = l;
  return g;
}

/* ------------------------------------------------------------------ */
/* SFX library                                                         */
/*   fn(out, t, pitch) -> duration (s).  wet = reverb send,            */
/*   stable = no random pitch variance, duck = auto music duck amount  */
/* ------------------------------------------------------------------ */

const SFX = {};
function def(name, opts, fn) {
  SFX[name] = Object.assign({ wet: 0.18, stable: false, duck: 0, gain: 1 }, opts, { fn });
}

/* ---------- UI ---------- */
// (loudness trims for the definitions below are applied in SFX_TRIM after the library)

def('ui_hover', { wet: 0.08 }, (o, t, p) => {
  tone(o, t, { f: 1300 * p, f2: 1750 * p, dur: 0.045, vol: 0.1 });
  tone(o, t, { type: 'triangle', f: 2600 * p, dur: 0.025, vol: 0.025 });
  return 0.08;
});
def('ui_click', { wet: 0.1 }, (o, t, p) => {
  bubble(o, t, 480 * p, 0.045, 0.32);
  click(o, t, 0.08, 6000, 0.008);
  tone(o, t + 0.003, { type: 'triangle', f: 1500 * p, f2: 950 * p, dur: 0.035, vol: 0.07 });
  return 0.1;
});
def('ui_back', { wet: 0.1 }, (o, t, p) => {
  tone(o, t, { type: 'triangle', f: 900 * p, f2: 620 * p, dur: 0.07, vol: 0.2 });
  tone(o, t + 0.065, { type: 'triangle', f: 640 * p, f2: 390 * p, dur: 0.1, vol: 0.18 });
  bubble(o, t + 0.065, 300 * p, 0.06, 0.12);
  return 0.2;
});
def('ui_open', { wet: 0.3 }, (o, t, p) => {
  whoosh(o, t, { dur: 0.25, vol: 0.12, f0: 400 * p, f1: 2400 * p, q: 2 });
  bubble(o, t, 380 * p, 0.08, 0.2);
  fm(o, t + 0.04, { f: mtof(76) * p, ratio: 3, index: 1, dur: 0.35, vol: 0.09 });
  fm(o, t + 0.11, { f: mtof(83) * p, ratio: 3, index: 1, dur: 0.5, vol: 0.09 });
  return 0.7;
});
def('ui_close', { wet: 0.3 }, (o, t, p) => {
  whoosh(o, t, { dur: 0.22, vol: 0.12, f0: 2400 * p, f1: 500 * p, q: 2 });
  fm(o, t, { f: mtof(83) * p, ratio: 3, index: 1, dur: 0.25, vol: 0.08 });
  fm(o, t + 0.07, { f: mtof(76) * p, ratio: 3, index: 1, dur: 0.4, vol: 0.08 });
  bubble(o, t + 0.1, 260 * p, 0.07, 0.15);
  return 0.6;
});
def('ui_error', { wet: 0.1 }, (o, t, p) => {
  for (let i = 0; i < 2; i++) {
    const tt = t + i * 0.13;
    tone(o, tt, { type: 'square', f: 220 * p, f2: 185 * p, dur: 0.1, vol: 0.09, lp: 1100 });
    tone(o, tt, { type: 'sawtooth', f: 233 * p, f2: 192 * p, dur: 0.1, vol: 0.05, lp: 900 });
  }
  squish(o, t, { dur: 0.08, vol: 0.08, f0: 900, f1: 300, q: 3 });
  return 0.35;
});
def('ui_upgrade', { wet: 0.3, stable: true }, (o, t, p) => {
  [72, 76, 79, 84].forEach((m, i) => {
    fm(o, t + i * 0.06, { f: mtof(m) * p, ratio: 2, index: 1.2, dur: 0.35, vol: 0.11 });
    tone(o, t + i * 0.06, { type: 'triangle', f: mtof(m) * p, dur: 0.25, vol: 0.07 });
  });
  sparkles(o, t + 0.22, 5, 2600 * p, 0.3, 0.06);
  bubble(o, t, 500 * p, 0.05, 0.15);
  return 0.9;
});
def('ui_tick', { wet: 0.05 }, (o, t, p) => {
  tone(o, t, { f: 2100 * p, dur: 0.018, vol: 0.12, a: 0.001 });
  click(o, t, 0.05, 7000, 0.005);
  return 0.05;
});
def('notify', { wet: 0.35, stable: true }, (o, t, p) => {
  fm(o, t, { f: mtof(79) * p, ratio: 3, index: 1.2, dur: 0.5, vol: 0.12 });
  fm(o, t + 0.11, { f: mtof(86) * p, ratio: 3, index: 1.2, dur: 0.8, vol: 0.12 });
  bubble(o, t, 600 * p, 0.05, 0.12);
  return 1.0;
});
def('levelup', { wet: 0.4, stable: true, duck: 0.45 }, (o, t, p) => {
  [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => {
    const tt = t + i * 0.055;
    fm(o, tt, { f: mtof(m) * p, ratio: 3.5, index: 1.5, dur: 0.6, vol: 0.08 });
    tone(o, tt, { type: 'triangle', f: mtof(m) * p, dur: 0.3, vol: 0.06 });
  });
  [72, 76, 79].forEach((m) => tone(o, t + 0.4, { type: 'sawtooth', f: mtof(m) * p, dur: 1.0, a: 0.03, vol: 0.035, lp: 2500, vib: 0.006, vibRate: 5.5 }));
  thud(o, t, 110, 55, 0.4, 0.35);
  noiseSus(o, t + 0.3, { ft: 'highpass', f: 6000, a: 0.3, hold: 0.2, r: 0.8, vol: 0.05 });
  sparkles(o, t + 0.45, 8, 2000 * p, 0.8, 0.07);
  return 1.8;
});
def('mutation', { wet: 0.6, stable: true, duck: 0.35 }, (o, t, p) => {
  [0, 2, 4, 6, 8, 10, 12, 14].forEach((s, i) => fm(o, t + i * 0.07, { f: mtof(67 + s) * p, ratio: 1.41, index: 1.6, dur: 0.7, vol: 0.06 }));
  [2093, 2349, 2794, 3136].forEach((f, i) => tone(o, t + 0.1 + i * 0.05, { f: f * p, dur: 1.2, a: 0.35, vol: 0.025, vib: 0.012, vibRate: 6 + i }));
  tone(o, t, { f: 80 * p, f2: 170 * p, dur: 0.9, a: 0.2, vol: 0.2 });
  noiseSus(o, t, { ft: 'bandpass', f: 800, f2: 6000, q: 6, a: 0.8, hold: 0.2, r: 0.6, vol: 0.1 });
  sparkles(o, t + 0.7, 10, 2400 * p, 0.9, 0.06);
  return 2.0;
});
def('trophy', { wet: 0.5, stable: true, duck: 0.45 }, (o, t, p) => {
  thud(o, t, 120, 50, 0.4, 0.4);
  [72, 76, 79, 84].forEach((m, i) => {
    bell(o, t + i * 0.04, mtof(m) * p, 1.6, 0.06);
    tone(o, t + i * 0.04, { type: 'sawtooth', f: mtof(m - 12) * p, dur: 1.2, a: 0.02, vol: 0.03, lp: 2200 });
  });
  noiseSus(o, t, { ft: 'highpass', f: 7000, a: 0.01, hold: 0.1, r: 1.2, vol: 0.06 });
  sparkles(o, t + 0.2, 12, 2600 * p, 1.2, 0.06);
  return 2.2;
});

/* ---------- combat ---------- */

def('punch_whoosh', { wet: 0.08 }, (o, t, p) => {
  whoosh(o, t, { dur: 0.17, vol: 0.32, f0: 500 * p, f1: 2600 * p, q: 1.8 });
  whoosh(o, t + 0.01, { dur: 0.14, vol: 0.1, f0: 1200 * p, f1: 5000 * p, q: 3, kind: 'white' });
  return 0.2;
});
def('punch_hit', { wet: 0.15 }, (o, t, p) => {
  click(o, t, 0.35, 2500, 0.01);
  thud(o, t, 220 * p, 70 * p, 0.14, 0.55);
  squish(o, t + 0.004, { dur: 0.12, vol: 0.32, f0: 1800 * p, f1: 350 * p, q: 3.5 });
  tone(o, t + 0.01, { type: 'triangle', f: 330 * p, f2: 190 * p, dur: 0.16, vol: 0.14, vib: 0.06, vibRate: 28 });
  return 0.25;
});
def('punch_heavy', { wet: 0.25, duck: 0.3 }, (o, t, p) => {
  click(o, t, 0.45, 1800, 0.015);
  thud(o, t, 160 * p, 38 * p, 0.38, 0.75);
  thud(o, t, 90 * p, 30, 0.5, 0.35, 'triangle');
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 1400, f2: 150, dur: 0.35, vol: 0.45 });
  squish(o, t + 0.006, { dur: 0.22, vol: 0.38, f0: 1400 * p, f1: 220 * p, q: 3, wob: 120 * p });
  tone(o, t + 0.02, { type: 'triangle', f: 260 * p, f2: 120 * p, dur: 0.25, vol: 0.12, vib: 0.08, vibRate: 22 });
  return 0.6;
});
def('stretch', { wet: 0.1 }, (o, t, p) => {
  const d = 0.45;
  const g = G(0, o);
  const fl = F('lowpass', 300, 9, g);
  const os = O('sawtooth', 90 * p, fl);
  sweep(os.frequency, t, 85 * p, 150 * p, d);
  sweep(fl.frequency, t, 280 * p, 1500 * p, d);
  const lfo = O('sine', 18);
  lfo.connect(G(14 * p, os.frequency));
  ahr(g, t, 0.04, d - 0.1, 0.12, 0.16);
  run(os, t, t + d + 0.2); run(lfo, t, t + d + 0.2);
  noiseSus(o, t, { kind: 'pink', ft: 'bandpass', f: 600, f2: 1800, q: 5, a: 0.05, hold: d - 0.15, r: 0.1, vol: 0.05 });
  return d + 0.25;
});
def('charge_release', { wet: 0.2 }, (o, t, p) => {
  click(o, t, 0.4, 3000, 0.012);
  tone(o, t, { type: 'triangle', f: 900 * p, f2: 180 * p, dur: 0.22, vol: 0.2, vib: 0.04, vibRate: 30 });
  whoosh(o, t, { dur: 0.28, vol: 0.35, f0: 400 * p, f1: 3500 * p, q: 1.4 });
  thud(o, t + 0.01, 140 * p, 50, 0.25, 0.4);
  return 0.4;
});
def('spin', { wet: 0.25 }, (o, t, p) => {
  const d = 0.6;
  const g = G(0, o);
  const fl = F('bandpass', 800 * p, 4, g);
  const s = N('pink', fl);
  const lfo = O('sine', 9);
  lfo.connect(G(650 * p, fl.frequency));
  sweep(lfo.frequency, t, 7, 16, d);
  ahr(g, t, 0.06, d - 0.2, 0.2, 0.45);
  run(s, t, t + d + 0.2); run(lfo, t, t + d + 0.2);
  tone(o, t, { type: 'sawtooth', f: 180 * p, f2: 420 * p, dur: d, a: 0.05, vol: 0.05, lp: 1200, vib: 0.05, vibRate: 12 });
  for (let i = 0; i < 5; i++) bubble(o, t + 0.08 + i * 0.09, rnd(400, 900) * p, 0.05, 0.12);
  return d + 0.25;
});
def('shockwave', { wet: 0.35, duck: 0.4 }, (o, t, p) => {
  thud(o, t, 100 * p, 28, 0.9, 0.8);
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 3000, f2: 120, dur: 1.0, vol: 0.5 });
  noise(o, t, { ft: 'bandpass', f: 2500, f2: 300, q: 0.8, dur: 0.5, vol: 0.16 });
  fm(o, t, { f: 160 * p, f2: 70 * p, ratio: 1.41, index: 3, dur: 0.8, vol: 0.11 });
  return 1.3;
});
def('shield_up', { wet: 0.35 }, (o, t, p) => {
  tone(o, t, { f: 300 * p, f2: 620 * p, dur: 0.35, a: 0.02, vol: 0.18 });
  fm(o, t + 0.05, { f: 620 * p, ratio: 2, index: 1.5, dur: 0.5, vol: 0.08 });
  fm(o, t + 0.1, { f: 930 * p, ratio: 2, index: 1, dur: 0.5, vol: 0.06 });
  noiseSus(o, t, { ft: 'bandpass', f: 1000, f2: 5000, q: 3, a: 0.2, hold: 0.05, r: 0.3, vol: 0.08 });
  bubble(o, t, 300 * p, 0.12, 0.15);
  return 0.8;
});
def('shield_block', { wet: 0.25 }, (o, t, p) => {
  click(o, t, 0.3, 3500, 0.01);
  fm(o, t, { f: 340 * p, ratio: 1.48, index: 2.5, dur: 0.45, vol: 0.18 });
  tone(o, t, { f: 170 * p, f2: 150 * p, dur: 0.35, vol: 0.25, vib: 0.03, vibRate: 14 });
  thud(o, t, 120, 60, 0.15, 0.3);
  noise(o, t, { ft: 'bandpass', f: 3000, q: 2, dur: 0.12, vol: 0.1 });
  return 0.55;
});
def('shield_break', { wet: 0.35, duck: 0.35 }, (o, t, p) => {
  for (let i = 0; i < 7; i++) noise(o, t + i * rnd(0.008, 0.02), { ft: 'highpass', f: rnd(2500, 6000), dur: rnd(0.02, 0.05), vol: rnd(0.15, 0.28) });
  [1, 1.48, 2.13, 2.97, 3.84].forEach((r, i) => tone(o, t + 0.01 * i, { f: 900 * r * p, f2: 650 * r * p, dur: 0.4 + 0.1 * i, vol: 0.05 }));
  thud(o, t, 180 * p, 50, 0.3, 0.45);
  squish(o, t + 0.02, { dur: 0.25, vol: 0.25, f0: 2200, f1: 500, q: 2 });
  for (let i = 0; i < 8; i++) tone(o, t + 0.08 + i * rnd(0.03, 0.07), { f: rnd(2500, 6000) * p, dur: rnd(0.05, 0.15), vol: rnd(0.03, 0.06) });
  return 1.0;
});
def('stun', { wet: 0.3 }, (o, t, p) => {
  thud(o, t, 400 * p, 200 * p, 0.1, 0.2, 'triangle');
  for (let i = 0; i < 4; i++) {
    const tt = t + 0.08 + i * 0.17;
    tone(o, tt, { f: 2100 * p, f2: 1500 * p, dur: 0.12, vol: 0.08, vib: 0.03, vibRate: 22 });
    tone(o, tt + 0.06, { f: 2500 * p, f2: 1900 * p, dur: 0.08, vol: 0.06 });
  }
  return 0.9;
});
def('dash', { wet: 0.12 }, (o, t, p) => {
  whoosh(o, t, { dur: 0.22, vol: 0.32, f0: 700 * p, f1: 4000 * p, q: 1.2, kind: 'white' });
  whoosh(o, t, { dur: 0.3, vol: 0.2, f0: 300 * p, f1: 1200 * p, q: 2 });
  tone(o, t, { f: 300 * p, f2: 600 * p, dur: 0.1, vol: 0.1 });
  for (let i = 0; i < 3; i++) bubble(o, t + 0.1 + i * 0.05, rnd(700, 1200) * p, 0.04, 0.08);
  return 0.4;
});
def('hurt', { wet: 0.15, duck: 0.25 }, (o, t, p) => {
  thud(o, t, 170 * p, 60, 0.18, 0.5);
  squish(o, t, { dur: 0.14, vol: 0.25, f0: 1500, f1: 400, q: 3 });
  const g = G(0, o);
  const fb = formantBank(g, 'i', 1.25, 7);
  const os = O('sawtooth', 720 * p, fb);
  os.frequency.setValueAtTime(720 * p, t + 0.02);
  os.frequency.linearRampToValueAtTime(980 * p, t + 0.06);
  os.frequency.exponentialRampToValueAtTime(560 * p, t + 0.24);
  perc(g, t + 0.02, 0.01, 0.22, 0.2);
  run(os, t + 0.02, t + 0.3);
  return 0.4;
});
def('death', { wet: 0.4, duck: 0.6 }, (o, t, p) => {
  thud(o, t, 160 * p, 40, 0.4, 0.5);
  tone(o, t + 0.05, { type: 'triangle', f: 700 * p, f2: 110 * p, glide: 1.2, dur: 1.3, a: 0.02, vol: 0.2, vib: 0.03, vibRate: 7 });
  tone(o, t + 0.05, { type: 'square', f: 350 * p, f2: 55 * p, glide: 1.2, dur: 1.3, vol: 0.03, lp: 1000 });
  noiseSus(o, t + 0.1, { kind: 'pink', ft: 'bandpass', f: 1500, f2: 300, q: 3, a: 0.1, hold: 0.8, r: 0.4, vol: 0.08 });
  [69, 65, 62].forEach((m, i) => bell(o, t + 0.7 + i * 0.25, mtof(m) * p, 1.2, 0.07));
  return 2.4;
});
def('revive', { wet: 0.5, stable: true, duck: 0.3 }, (o, t, p) => {
  [62, 65, 69, 74, 77, 81].forEach((m, i) => fm(o, t + i * 0.08, { f: mtof(m) * p, ratio: 2, index: 1.2, dur: 0.6, vol: 0.08 }));
  tone(o, t, { f: 150 * p, f2: 600 * p, dur: 0.8, a: 0.2, vol: 0.15 });
  noiseSus(o, t, { ft: 'bandpass', f: 500, f2: 6000, q: 2.5, a: 0.5, hold: 0.1, r: 0.5, vol: 0.08 });
  sparkles(o, t + 0.5, 10, 2200 * p, 0.9, 0.07);
  bubble(o, t + 0.55, 500 * p, 0.08, 0.2);
  return 1.8;
});

/* ---------- engulf / digest / pickups ---------- */

def('engulf_start', { wet: 0.18 }, (o, t, p) => {
  const d = 0.35;
  const g = G(0, o);
  const fl = F('lowpass', 250, 7, g);
  const os = O('sawtooth', 110 * p, fl);
  sweep(fl.frequency, t, 250, 1400 * p, d * 0.7);
  fl.frequency.exponentialRampToValueAtTime(500, t + d);
  sweep(os.frequency, t, 100 * p, 140 * p, d);
  ahr(g, t, 0.03, d - 0.12, 0.1, 0.13);
  run(os, t, t + d + 0.15);
  noise(o, t, { kind: 'pink', ft: 'bandpass', f: 400, f2: 2400, q: 5, dur: d, a: 0.1, vol: 0.18 });
  squish(o, t + d * 0.7, { dur: 0.12, vol: 0.2, f0: 1200, f1: 300, q: 4 });
  return d + 0.2;
});
def('engulf_mash', { wet: 0.12 }, (o, t, p) => {
  const f0 = rnd(900, 1700);
  squish(o, t, { dur: rnd(0.08, 0.14), vol: 0.35, f0: f0 * p, f1: f0 * 0.25 * p, q: rnd(3, 6), wob: rnd(90, 140) * p });
  thud(o, t, 150 * p, 60, 0.12, 0.35);
  if (chance(0.6)) bubble(o, t + rnd(0.03, 0.08), rnd(300, 700) * p, 0.05, 0.12);
  return 0.25;
});
def('engulf_done', { wet: 0.18 }, (o, t, p) => {
  const g = G(0, o);
  const fb = formantBank(g, 'u', 1, 6);
  const os = O('sawtooth', 170 * p, fb);
  os.frequency.setValueAtTime(170 * p, t);
  os.frequency.exponentialRampToValueAtTime(95 * p, t + 0.16);
  perc(g, t, 0.008, 0.15, 0.3);
  run(os, t, t + 0.2);
  tone(o, t, { f: 420 * p, f2: 180 * p, dur: 0.12, vol: 0.25 });
  tone(o, t + 0.14, { f: 220 * p, f2: 520 * p, dur: 0.09, vol: 0.3 });
  thud(o, t + 0.2, 110 * p, 40, 0.25, 0.45);
  squish(o, t + 0.16, { dur: 0.15, vol: 0.15, f0: 900, f1: 200, q: 3 });
  return 0.5;
});
def('digest_done', { wet: 0.3 }, (o, t, p) => {
  bubble(o, t, 600 * p, 0.07, 0.4);
  click(o, t, 0.2, 3000, 0.008);
  tone(o, t, { type: 'triangle', f: 1200 * p, f2: 2200 * p, dur: 0.06, vol: 0.12 });
  sparkles(o, t + 0.06, 6, 2600 * p, 0.4, 0.08);
  bell(o, t + 0.05, mtof(84) * p, 0.6, 0.06);
  return 0.8;
});
def('burp', { wet: 0.2 }, (o, t, p) => {
  const d = rnd(0.9, 1.2);
  const g = G(0, F('lowpass', 2000, 0.7, o)); // round, throaty
  const fb = formantBank(g, 'aw', 0.9, 5);
  const ag = G(0.7, fb);
  const sh = WS('drive', ag);
  const os = O('sawtooth', 110 * p, sh);
  sweep(os.frequency, t, 118 * p, 72 * p, d);
  const j1 = O('sine', 23); j1.connect(G(14 * p, os.frequency));
  const j2 = O('square', 7.3); j2.connect(G(5 * p, os.frequency));
  const rough = N('brown', G(0.45, ag.gain));
  sweep(fb.filters[0].frequency, t, 650, 420, d);
  sweep(fb.filters[1].frequency, t, 1050, 760, d);
  ahr(g, t, 0.05, d - 0.25, 0.22, 0.3);
  noiseSus(o, t, { kind: 'pink', ft: 'bandpass', f: 700, f2: 450, q: 2, a: 0.05, hold: d - 0.3, r: 0.2, vol: 0.05 });
  const end = t + d + 0.3;
  run(os, t, end); run(j1, t, end); run(j2, t, end); run(rough, t, end);
  tone(o, t + d - 0.05, { type: 'triangle', f: 380 * p, f2: 520 * p, dur: 0.08, vol: 0.06 }); // satisfied little "ah"
  return d + 0.35;
});
def('heal', { wet: 0.45, stable: true }, (o, t, p) => {
  [65, 69, 72, 77].forEach((m, i) => {
    tone(o, t + i * 0.07, { f: mtof(m) * p, dur: 0.9, a: 0.03, vol: 0.09 });
    tone(o, t + i * 0.07, { type: 'triangle', f: mtof(m + 12) * p, dur: 0.4, vol: 0.03 });
  });
  noiseSus(o, t, { ft: 'bandpass', f: 2000, f2: 7000, q: 3, a: 0.3, hold: 0.1, r: 0.5, vol: 0.05 });
  sparkles(o, t + 0.25, 6, 3000 * p, 0.6, 0.05);
  return 1.4;
});
def('glucose_pickup', { wet: 0.3, stable: true }, (o, t, p) => {
  const f = mtof(81) * p;
  fm(o, t, { f, ratio: 4, index: 1.6, dur: 0.35, vol: 0.12 });
  tone(o, t, { type: 'triangle', f, dur: 0.25, vol: 0.1 });
  tone(o, t + 0.05, { f: f * 1.5, dur: 0.3, vol: 0.05 });
  bubble(o, t, 700 * p, 0.04, 0.1);
  return 0.5;
});
def('glucose_break', { wet: 0.35 }, (o, t, p) => {
  for (let i = 0; i < 5; i++) noise(o, t + i * 0.012, { ft: 'highpass', f: rnd(3000, 7000), dur: rnd(0.03, 0.08), vol: rnd(0.12, 0.2) });
  for (let i = 0; i < 12; i++) tone(o, t + rnd(0.0, 0.35) * (i / 12 + 0.2), { f: rnd(2000, 7000) * p, dur: rnd(0.08, 0.3), vol: rnd(0.03, 0.06) });
  bell(o, t, mtof(88) * p, 0.4, 0.06);
  thud(o, t, 300 * p, 150, 0.08, 0.2, 'triangle');
  return 0.8;
});
def('pickup_item', { wet: 0.25 }, (o, t, p) => {
  tone(o, t, { type: 'triangle', f: mtof(76) * p, dur: 0.1, vol: 0.14 });
  tone(o, t + 0.07, { type: 'triangle', f: mtof(83) * p, dur: 0.25, vol: 0.14 });
  fm(o, t + 0.07, { f: mtof(83) * p, ratio: 2, index: 1, dur: 0.3, vol: 0.06 });
  bubble(o, t, 500 * p, 0.05, 0.18);
  sparkles(o, t + 0.12, 3, 3200 * p, 0.2, 0.05);
  return 0.5;
});
def('save', { wet: 0.5, stable: true }, (o, t, p) => {
  [65, 72, 77, 81].forEach((m, i) => fm(o, t + i * 0.09, { f: mtof(m) * p, ratio: 3, index: 0.8, dur: 1.4, vol: 0.08 }));
  [53, 60, 65].forEach((m) => tone(o, t, { type: 'triangle', f: mtof(m) * p, dur: 1.6, a: 0.15, vol: 0.05 }));
  sparkles(o, t + 0.35, 4, 3200 * p, 0.4, 0.04);
  return 2.0;
});
def('sparkle', { wet: 0.45 }, (o, t, p) => {
  sparkles(o, t, 7, 2800 * p, 0.45, 0.08);
  return 0.8;
});

/* ---------- enemies ---------- */

def('enemy_hit', { wet: 0.15 }, (o, t, p) => {
  click(o, t, 0.25, 2000, 0.01);
  squish(o, t, { dur: 0.13, vol: 0.33, f0: 1300 * p, f1: 280 * p, q: 3, wob: 100 * p });
  thud(o, t, 180 * p, 70, 0.12, 0.4);
  tone(o, t + 0.02, { type: 'square', f: 520 * p, f2: 780 * p, dur: 0.07, vol: 0.04, lp: 2000 });
  return 0.25;
});
def('enemy_die', { wet: 0.3 }, (o, t, p) => {
  squish(o, t, { dur: 0.35, vol: 0.42, f0: 2000 * p, f1: 150 * p, q: 4, wob: 140 * p });
  noise(o, t + 0.05, { kind: 'pink', ft: 'lowpass', f: 900, f2: 120, dur: 0.4, vol: 0.25 });
  tone(o, t + 0.02, { type: 'triangle', f: 500 * p, f2: 90 * p, dur: 0.4, vol: 0.12, vib: 0.05, vibRate: 20 });
  for (let i = 0; i < 6; i++) bubble(o, t + 0.08 + rnd(0, 0.35), rnd(250, 800) * p, rnd(0.04, 0.08), rnd(0.08, 0.16));
  thud(o, t, 140 * p, 40, 0.3, 0.4);
  return 0.8;
});
def('enemy_alert', { wet: 0.2 }, (o, t, p) => {
  tone(o, t, { type: 'square', f: 620 * p, f2: 1240 * p, glide: 0.06, dur: 0.14, vol: 0.07, lp: 3000 });
  tone(o, t, { f: 1240 * p, dur: 0.18, a: 0.06, vol: 0.1 });
  tone(o, t + 0.1, { type: 'triangle', f: 1660 * p, dur: 0.18, vol: 0.08 });
  noise(o, t, { ft: 'bandpass', f: 2000, q: 3, dur: 0.05, vol: 0.05 });
  return 0.35;
});
def('poison_spit', { wet: 0.15 }, (o, t, p) => {
  noise(o, t, { kind: 'pink', ft: 'bandpass', f: 1800 * p, f2: 600, q: 1.5, dur: 0.12, vol: 0.4 });
  tone(o, t, { f: 500 * p, f2: 250 * p, dur: 0.08, vol: 0.18 });
  bubble(o, t + 0.03, 450 * p, 0.06, 0.18);
  bubble(o, t + 0.07, 700 * p, 0.05, 0.1);
  return 0.25;
});
def('poison_hit', { wet: 0.2 }, (o, t, p) => {
  squish(o, t, { dur: 0.12, vol: 0.3, f0: 1500, f1: 400, q: 3 });
  const g = G(0, o);
  const am = trem(g, t, t + 0.6, rnd(28, 40), 0.8, 'square');
  const fl = F('highpass', 3500, 0.8, am);
  const s = N('white', fl);
  ahr(g, t, 0.01, 0.25, 0.25, 0.12);
  run(s, t, t + 0.6);
  for (let i = 0; i < 5; i++) bubble(o, t + 0.05 + rnd(0, 0.3), rnd(800, 1600) * p, 0.03, 0.08);
  return 0.65;
});
def('toxin_cloud', { wet: 0.35 }, (o, t, p) => {
  noiseSus(o, t, { ft: 'bandpass', f: 3000, f2: 900, q: 1.2, a: 0.05, hold: 0.5, r: 0.6, vol: 0.16 });
  noiseSus(o, t, { kind: 'brown', ft: 'lowpass', f: 500, f2: 200, a: 0.1, hold: 0.4, r: 0.6, vol: 0.25 });
  for (let i = 0; i < 10; i++) bubble(o, t + 0.1 + rnd(0, 1.0), rnd(200, 600) * p, rnd(0.05, 0.1), rnd(0.06, 0.13));
  tone(o, t, { type: 'sawtooth', f: 90 * p, f2: 70 * p, dur: 1.1, a: 0.2, vol: 0.04, lp: 400 });
  return 1.5;
});
def('crab_snap', { wet: 0.18 }, (o, t, p) => {
  click(o, t, 0.45, 1500, 0.006);
  noise(o, t, { ft: 'bandpass', f: 2300 * p, q: 12, dur: 0.05, vol: 0.5 });
  noise(o, t + 0.03, { ft: 'bandpass', f: 1600 * p, q: 12, dur: 0.06, vol: 0.45 });
  click(o, t + 0.03, 0.35, 1500, 0.006);
  tone(o, t + 0.03, { type: 'triangle', f: 900 * p, f2: 500 * p, dur: 0.05, vol: 0.12 });
  return 0.15;
});
def('crab_skitter', { wet: 0.1 }, (o, t, p) => {
  let tt = t;
  for (let i = 0; i < 9; i++) {
    tt += rnd(0.022, 0.05);
    noise(o, tt, { ft: 'bandpass', f: rnd(2500, 4200) * p, q: 8, dur: 0.018, vol: rnd(0.15, 0.3) });
  }
  return tt - t + 0.1;
});

/* ---------- big / cinematic ---------- */

def('explosion_big', { wet: 0.45, duck: 0.75 }, (o, t, p) => {
  thud(o, t, 75 * p, 22, 2.0, 0.9);
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 900, f2: 60, q: 0.9, dur: 2.8, a: 0.01, vol: 0.75 });
  noise(o, t, { ft: 'lowpass', f: 4000, f2: 300, dur: 0.35, vol: 0.4 });
  noise(o, t + 0.05, { kind: 'pink', ft: 'bandpass', f: 300, f2: 80, q: 1.2, dur: 2.2, vol: 0.3 });
  squish(o, t + 0.02, { dur: 0.5, vol: 0.35, f0: 1200, f1: 120, q: 2.5, wob: 60 });
  const g = G(0, o);
  const tr = trem(g, t, t + 3.2, 9, 0.7);
  const fl = F('lowpass', 160, 1, tr);
  const s = N('brown', fl);
  ahr(g, t + 0.2, 0.3, 0.8, 1.6, 0.5);
  run(s, t, t + 3.2);
  for (let i = 0; i < 14; i++) bubble(o, t + 0.4 + rnd(0, 1.6), rnd(150, 500), rnd(0.06, 0.14), rnd(0.05, 0.11));
  return 3.4;
});
def('scream_crowd', { wet: 0.35, duck: 0.3 }, (o, t, p) => {
  const d = 1.6;
  for (let i = 0; i < 7; i++) {
    const tt = t + rnd(0, 0.25);
    const base = rnd(480, 950) * p;
    const dd = d * rnd(0.6, 1);
    const g = G(0, P(rnd(-0.8, 0.8), o));
    const fb = formantBank(g, pick(['a', 'ah', 'e', 'aw']), rnd(1.1, 1.35), 6);
    const os = O(chance(0.5) ? 'sawtooth' : 'square', base, fb);
    os.frequency.setValueAtTime(base * 0.85, tt);
    os.frequency.linearRampToValueAtTime(base * 1.15, tt + 0.12);
    os.frequency.linearRampToValueAtTime(base * rnd(0.8, 1.25), tt + dd);
    const l = O('sine', rnd(6, 11));
    l.connect(G(base * 0.05, os.frequency));
    ahr(g, tt, 0.06, dd - 0.3, 0.25, 0.05);
    run(os, tt, tt + dd + 0.2); run(l, tt, tt + dd + 0.2);
  }
  for (let i = 0; i < 12; i++) noise(o, t + rnd(0, 1.3), { ft: 'bandpass', f: rnd(800, 2000), q: 4, dur: 0.03, vol: 0.06 });
  return d + 0.4;
});
def('cry', { wet: 0.3 }, (o, t, p) => {
  const sob = (tt, f, dd, vol) => {
    const g = G(0, o);
    const fb = formantBank(g, 'u', 1.3, 6);
    const os = O('triangle', f, fb);
    os.frequency.setValueAtTime(f * 1.08, tt);
    os.frequency.exponentialRampToValueAtTime(f * 0.82, tt + dd);
    const l = O('sine', 9);
    l.connect(G(f * 0.04, os.frequency));
    ahr(g, tt, 0.02, dd * 0.6, dd * 0.4, vol);
    run(os, tt, tt + dd + 0.2); run(l, tt, tt + dd + 0.2);
  };
  sob(t, 720 * p, 0.16, 0.4);
  sob(t + 0.22, 760 * p, 0.14, 0.4);
  sob(t + 0.42, 700 * p, 0.18, 0.4);
  noise(o, t + 0.62, { ft: 'bandpass', f: 1500, q: 2, dur: 0.1, a: 0.03, vol: 0.04 });
  sob(t + 0.75, 820 * p, 0.9, 0.35);
  return 1.8;
});
def('hammer_smash', { wet: 0.35, duck: 0.45 }, (o, t, p) => {
  click(o, t, 0.5, 1200, 0.015);
  thud(o, t, 140 * p, 35, 0.6, 0.8);
  fm(o, t, { f: 210 * p, ratio: 2.76, index: 4, dur: 0.5, vol: 0.13 });
  fm(o, t, { f: 530 * p, ratio: 1.53, index: 3, dur: 0.35, vol: 0.06 });
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 2500, f2: 100, dur: 0.7, vol: 0.55 });
  squish(o, t + 0.01, { dur: 0.25, vol: 0.3, f0: 1000, f1: 200, q: 2 });
  for (let i = 0; i < 6; i++) noise(o, t + 0.12 + rnd(0, 0.4), { ft: 'bandpass', f: rnd(1000, 3000), q: 5, dur: 0.03, vol: 0.08 });
  return 1.0;
});
def('needle_pierce', { wet: 0.25 }, (o, t, p) => {
  noise(o, t, { ft: 'highpass', f: 3000, f2: 9000, dur: 0.12, a: 0.03, vol: 0.16 });
  bell(o, t + 0.06, 3200 * p, 0.4, 0.07);
  tone(o, t + 0.06, { f: 4700 * p, dur: 0.25, vol: 0.04 });
  squish(o, t + 0.07, { dur: 0.12, vol: 0.3, f0: 2200, f1: 600, q: 4 });
  thud(o, t + 0.07, 240 * p, 120, 0.08, 0.2);
  return 0.5;
});
def('roar', { wet: 0.4, duck: 0.65 }, (o, t, p) => {
  const d = 2.0;
  const g = G(0, o);
  const fb = formantBank(g, 'aw', 0.75, 4);
  const [f1, f2] = fb.filters;
  f1.frequency.setValueAtTime(450, t); f1.frequency.linearRampToValueAtTime(800, t + 0.4); f1.frequency.linearRampToValueAtTime(380, t + d);
  f2.frequency.setValueAtTime(700, t); f2.frequency.linearRampToValueAtTime(1250, t + 0.4); f2.frequency.linearRampToValueAtTime(650, t + d);
  const ag = trem(fb, t, t + d + 0.3, 31, 0.6, 'sawtooth');
  const sh = WS('fuzz', G(0.5, ag));
  const base = 62 * p;
  const end = t + d + 0.3;
  for (const dt of [0, -14, 11, 1195]) {
    const os = O('sawtooth', base, sh);
    os.detune.value = dt;
    os.frequency.setValueAtTime(base * 0.8, t);
    os.frequency.linearRampToValueAtTime(base * 1.12, t + 0.3);
    os.frequency.exponentialRampToValueAtTime(base * 0.68, t + d);
    run(os, t, end);
  }
  ahr(g, t, 0.15, d - 0.6, 0.5, 0.32);
  tone(o, t, { f: 45 * p, f2: 30, dur: d, a: 0.15, vol: 0.35 });
  noiseSus(o, t, { kind: 'pink', ft: 'bandpass', f: 800, f2: 400, q: 1.5, a: 0.15, hold: d - 0.6, r: 0.5, vol: 0.16 });
  return d + 0.6;
});
def('boss_slam', { wet: 0.45, duck: 0.6 }, (o, t, p) => {
  thud(o, t, 95 * p, 25, 1.2, 0.9);
  click(o, t, 0.5, 900, 0.02);
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 1800, f2: 70, dur: 1.4, vol: 0.7 });
  squish(o, t + 0.01, { dur: 0.45, vol: 0.4, f0: 900, f1: 100, q: 2, wob: 55 });
  fm(o, t, { f: 70 * p, ratio: 1.41, index: 5, dur: 0.8, vol: 0.14 });
  for (let i = 0; i < 8; i++) noise(o, t + 0.15 + rnd(0, 0.7), { kind: 'pink', ft: 'bandpass', f: rnd(300, 1200), q: 3, dur: rnd(0.04, 0.1), vol: 0.12 });
  return 1.8;
});
def('boss_spit', { wet: 0.3 }, (o, t, p) => {
  noise(o, t, { kind: 'pink', ft: 'bandpass', f: 900 * p, f2: 300, q: 1.4, dur: 0.25, vol: 0.5 });
  tone(o, t, { type: 'sawtooth', f: 140 * p, f2: 70 * p, dur: 0.2, vol: 0.12, lp: 700 });
  squish(o, t + 0.04, { dur: 0.3, vol: 0.35, f0: 1200, f1: 200, q: 3, wob: 80 });
  for (let i = 0; i < 5; i++) bubble(o, t + 0.08 + i * 0.05, rnd(200, 450) * p, 0.08, 0.15);
  return 0.6;
});
def('armor_break', { wet: 0.35, duck: 0.4 }, (o, t, p) => {
  click(o, t, 0.5, 2000, 0.012);
  for (let i = 0; i < 5; i++) noise(o, t + i * 0.015, { ft: 'highpass', f: rnd(1500, 4000), dur: rnd(0.03, 0.07), vol: 0.24 });
  fm(o, t, { f: 320 * p, ratio: 2.31, index: 5, dur: 0.6, vol: 0.12 });
  fm(o, t + 0.02, { f: 470 * p, ratio: 1.73, index: 4, dur: 0.45, vol: 0.08 });
  thud(o, t, 150 * p, 45, 0.4, 0.6);
  for (let i = 0; i < 7; i++) fm(o, t + 0.15 + i * rnd(0.05, 0.1), { f: rnd(900, 2200) * p, ratio: 2.76, index: 2, dur: 0.12, vol: 0.05 });
  return 1.0;
});
def('bulk_up', { wet: 0.25, duck: 0.35 }, (o, t, p) => {
  const d = 0.75;
  [0, 4, 7].forEach((s) => tone(o, t, { type: 'sawtooth', f: mtof(48 + s) * p, f2: mtof(60 + s) * p, glide: d, dur: d, a: 0.1, vol: 0.055, lp: 1800, vib: 0.012, vibRate: 8 }));
  tone(o, t, { type: 'square', f: 110 * p, f2: 440 * p, glide: d, dur: d, vol: 0.035, lp: 1200, vib: 0.04, vibRate: 14 });
  noiseSus(o, t, { kind: 'pink', ft: 'bandpass', f: 300, f2: 1500, q: 4, a: d * 0.8, hold: 0.05, r: 0.1, vol: 0.08 });
  const tt = t + d;
  thud(o, tt, 130 * p, 40, 0.45, 0.75);
  click(o, tt, 0.35, 1500, 0.012);
  squish(o, tt, { dur: 0.2, vol: 0.3, f0: 900, f1: 200, q: 3, wob: 90 });
  tone(o, tt, { type: 'triangle', f: mtof(72) * p, dur: 0.4, vol: 0.08 });
  tone(o, tt, { type: 'triangle', f: mtof(79) * p, dur: 0.4, vol: 0.06 });
  return d + 0.6;
});
def('flex_pose', { wet: 0.25 }, (o, t, p) => {
  const g = G(0, o);
  const fb = formantBank(g, 'u', 0.8, 5);
  const os = O('sawtooth', 120 * p, fb);
  sweep(os.frequency, t, 115 * p, 150 * p, 0.45);
  const l = O('sine', 13);
  l.connect(G(4 * p, os.frequency));
  ahr(g, t, 0.05, 0.3, 0.1, 0.25);
  run(os, t, t + 0.6); run(l, t, t + 0.6);
  for (let i = 0; i < 6; i++) noise(o, t + 0.05 + i * 0.05, { ft: 'bandpass', f: rnd(500, 900), q: 10, dur: 0.03, vol: 0.15 });
  bell(o, t + 0.45, mtof(88) * p, 0.9, 0.11);
  sparkles(o, t + 0.48, 5, 3000 * p, 0.3, 0.06);
  return 1.4;
});
def('alarm', { wet: 0.3, stable: true }, (o, t, p) => {
  const hi = mtof(81) * p, lo = mtof(76) * p, seg = 0.38;
  const g = G(0, o);
  const fl = F('lowpass', 3000, 1, g);
  const os = O('square', hi, fl);
  const os2 = O('triangle', hi * 2, G(0.4, fl));
  const l = O('sine', 7);
  l.connect(G(hi * 0.012, os.frequency));
  for (let i = 0; i < 4; i++) {
    const f = i % 2 ? lo : hi;
    os.frequency.setTargetAtTime(f, t + i * seg, 0.025);
    os2.frequency.setTargetAtTime(f * 2, t + i * seg, 0.025);
  }
  ahr(g, t, 0.02, seg * 4 - 0.1, 0.1, 0.07);
  const end = t + seg * 4 + 0.2;
  run(os, t, end); run(os2, t, end); run(l, t, end);
  bell(o, t, mtof(93) * p, 0.3, 0.04);
  return seg * 4 + 0.3;
});

/* ---------- body / environment ---------- */

def('heartbeat', { wet: 0.15 }, (o, t, p) => {
  const beat = (tt, v) => {
    thud(o, tt, 62 * p, 38, 0.22, v);
    noise(o, tt, { kind: 'brown', ft: 'lowpass', f: 180, dur: 0.15, vol: v * 0.6 });
  };
  beat(t, 0.8);
  beat(t + 0.28, 0.55);
  return 0.6;
});
def('bubble', { wet: 0.25 }, (o, t, p) => {
  bubble(o, t, rnd(350, 800) * p, rnd(0.05, 0.09), 0.35);
  if (chance(0.4)) bubble(o, t + rnd(0.04, 0.1), rnd(500, 1100) * p, 0.05, 0.15);
  return 0.25;
});
def('splash', { wet: 0.3 }, (o, t, p) => {
  noise(o, t, { ft: 'lowpass', f: 5000, f2: 600, dur: 0.4, a: 0.005, vol: 0.33 });
  noise(o, t, { kind: 'pink', ft: 'bandpass', f: 1200, f2: 400, q: 1, dur: 0.3, vol: 0.25 });
  thud(o, t, 200 * p, 80, 0.12, 0.25);
  for (let i = 0; i < 8; i++) bubble(o, t + 0.04 + rnd(0, 0.4), rnd(400, 1400) * p, rnd(0.03, 0.07), rnd(0.06, 0.14));
  return 0.7;
});
def('door', { wet: 0.35 }, (o, t, p) => {
  const d = 1.0;
  const g = G(0, o);
  const fl = F('lowpass', 150, 6, g);
  const os = O('sawtooth', 55 * p, fl);
  const os2 = O('sawtooth', 58 * p, fl);
  sweep(fl.frequency, t, 150, 900, d * 0.8);
  const l = O('sine', 11);
  l.connect(G(5, os.frequency));
  ahr(g, t, 0.15, d - 0.4, 0.3, 0.22);
  run(os, t, t + d + 0.2); run(os2, t, t + d + 0.2); run(l, t, t + d + 0.2);
  noiseSus(o, t + 0.1, { kind: 'pink', ft: 'bandpass', f: 400, f2: 2500, q: 2, a: 0.4, hold: 0.2, r: 0.4, vol: 0.12 });
  squish(o, t, { dur: 0.3, vol: 0.25, f0: 600, f1: 200, q: 4 });
  squish(o, t + 0.5, { dur: 0.35, vol: 0.22, f0: 1500, f1: 400, q: 4 });
  thud(o, t + 0.85, 90 * p, 40, 0.3, 0.4);
  return d + 0.4;
});
def('footstep_wet', { wet: 0.08 }, (o, t, p) => {
  squish(o, t, { dur: rnd(0.05, 0.08), vol: 0.18, f0: rnd(900, 1500) * p, f1: 300, q: 3 });
  thud(o, t, 110 * p, 60, 0.06, 0.15);
  return 0.12;
});
def('current_whoosh', { wet: 0.3 }, (o, t, p) => {
  noiseSus(o, t, { kind: 'pink', ft: 'bandpass', f: 300 * p, f2: 1400 * p, q: 1.2, a: 0.3, hold: 0.3, r: 0.6, vol: 0.33 });
  noiseSus(o, t, { kind: 'brown', ft: 'lowpass', f: 300, f2: 700, a: 0.25, hold: 0.3, r: 0.5, vol: 0.3 });
  for (let i = 0; i < 8; i++) bubble(o, t + 0.1 + rnd(0, 0.9), rnd(300, 900) * p, rnd(0.04, 0.08), rnd(0.05, 0.11));
  return 1.4;
});
def('membrane_tear', { wet: 0.25 }, (o, t, p) => {
  const d = 0.55;
  let tt = t;
  for (let i = 0; i < 22; i++) {
    tt += 0.035 * (1 - i / 26) + rnd(0, 0.01);
    noise(o, tt, { kind: 'pink', ft: 'bandpass', f: rnd(600, 2500) * p, q: rnd(2, 5), dur: rnd(0.015, 0.04), vol: rnd(0.12, 0.26) });
  }
  noiseSus(o, t, { kind: 'pink', ft: 'bandpass', f: 500, f2: 2200, q: 2, a: 0.1, hold: d - 0.2, r: 0.15, vol: 0.12 });
  tone(o, t, { type: 'sawtooth', f: 80 * p, f2: 140 * p, dur: d, vol: 0.05, lp: 600, vib: 0.1, vibRate: 25 });
  squish(o, tt, { dur: 0.2, vol: 0.3, f0: 1600, f1: 300, q: 3 });
  return tt - t + 0.3;
});
def('fat_dissolve', { wet: 0.3 }, (o, t, p) => {
  noiseSus(o, t, { ft: 'highpass', f: 4000, f2: 2000, q: 0.7, a: 0.05, hold: 0.6, r: 0.5, vol: 0.07 });
  for (let i = 0; i < 18; i++) bubble(o, t + rnd(0, 1.1), rnd(300, 1400) * p, rnd(0.03, 0.07), rnd(0.05, 0.12));
  tone(o, t, { f: 500 * p, f2: 120 * p, dur: 1.0, a: 0.05, vol: 0.1 });
  squish(o, t, { dur: 0.3, vol: 0.2, f0: 800, f1: 200, q: 3 });
  return 1.5;
});
def('wall_bonk', { wet: 0.2 }, (o, t, p) => {
  click(o, t, 0.3, 2000, 0.008);
  tone(o, t, { f: 820 * p, f2: 560 * p, dur: 0.16, vol: 0.28 });
  tone(o, t, { type: 'triangle', f: 410 * p, f2: 300 * p, dur: 0.12, vol: 0.14 });
  tone(o, t + 0.02, { f: 300 * p, f2: 420 * p, dur: 0.25, vol: 0.1, vib: 0.08, vibRate: 18 });
  thud(o, t, 150 * p, 80, 0.1, 0.25);
  return 0.35;
});

/* ---------- guns (bio-ops arsenal) ---------- */
// shared: a short bright transient + band-limited noise "crack" + a pitched body thump + a filtered room tail
def('gun_rifle', { wet: 0.22 }, (o, t, p) => {         // AB-47: tight crack with a chesty punch
  click(o, t, 0.5, 2600, 0.008);
  noise(o, t, { ft: 'bandpass', f: 2400 * p, f2: 700 * p, q: 1.1, dur: 0.075, a: 0.0008, vol: 0.62 });
  thud(o, t, 190 * p, 62, 0.11, 0.62);
  tone(o, t, { type: 'square', f: 820 * p, f2: 190 * p, dur: 0.035, vol: 0.07, lp: 3200 });
  noise(o, t + 0.012, { kind: 'pink', ft: 'lowpass', f: 1500, f2: 260, dur: 0.22, vol: 0.18 });
  return 0.3;
});
def('gun_pistol', { wet: 0.18 }, (o, t, p) => {        // P9: snappy pop
  click(o, t, 0.4, 3400, 0.006);
  thud(o, t, 280 * p, 95, 0.08, 0.5);
  noise(o, t, { ft: 'bandpass', f: 2800 * p, f2: 1200 * p, q: 1.6, dur: 0.055, a: 0.0008, vol: 0.45 });
  tone(o, t, { type: 'triangle', f: 1500 * p, f2: 520 * p, dur: 0.04, vol: 0.11 });
  noise(o, t + 0.01, { kind: 'pink', ft: 'lowpass', f: 1800, f2: 400, dur: 0.14, vol: 0.1 });
  return 0.22;
});
def('gun_smg', { wet: 0.14 }, (o, t, p) => {           // CYTO-9: buzzy little brrt
  click(o, t, 0.35, 4200, 0.005);
  noise(o, t, { ft: 'bandpass', f: 3300 * p, f2: 1400 * p, q: 1.8, dur: 0.042, a: 0.0006, vol: 0.46 });
  thud(o, t, 240 * p, 110, 0.05, 0.36);
  tone(o, t, { type: 'sawtooth', f: 640 * p, f2: 300 * p, dur: 0.03, vol: 0.05, lp: 2600 });
  return 0.12;
});
def('gun_shotgun', { wet: 0.35, duck: 0.15 }, (o, t, p) => { // LYS-12: wide chesty boom
  click(o, t, 0.6, 1800, 0.012);
  thud(o, t, 120 * p, 34, 0.34, 0.95);
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 2600, f2: 180, dur: 0.42, vol: 0.75 });
  noise(o, t, { ft: 'bandpass', f: 1500 * p, f2: 320 * p, q: 0.8, dur: 0.16, a: 0.001, vol: 0.55 });
  tone(o, t, { type: 'square', f: 300 * p, f2: 70 * p, dur: 0.09, vol: 0.06, lp: 1400 });
  noise(o, t + 0.03, { kind: 'pink', ft: 'lowpass', f: 900, f2: 140, dur: 0.5, vol: 0.2 });
  return 0.6;
});
def('gun_pump', { wet: 0.12 }, (o, t, p) => {          // shotgun rack: "chk-CHAK"
  noise(o, t, { ft: 'bandpass', f: 1900 * p, q: 4, dur: 0.035, a: 0.001, vol: 0.45 });
  tone(o, t, { type: 'square', f: 320 * p, f2: 240 * p, dur: 0.025, vol: 0.05, lp: 2000 });
  noise(o, t + 0.015, { ft: 'bandpass', f: 1200 * p, f2: 2200 * p, q: 2, dur: 0.08, vol: 0.14 });
  click(o, t + 0.12, 0.5, 2200, 0.01);
  noise(o, t + 0.12, { ft: 'bandpass', f: 1300 * p, q: 5, dur: 0.045, a: 0.001, vol: 0.55 });
  thud(o, t + 0.12, 320 * p, 200, 0.05, 0.3);
  fm(o, t + 0.125, { f: 900 * p, ratio: 3.5, index: 1.2, dur: 0.1, vol: 0.05 });
  return 0.3;
});
def('gun_marksman', { wet: 0.5, duck: 0.2 }, (o, t, p) => { // MAC-50: whip-crack THWACK + long valley tail
  click(o, t, 0.75, 4200, 0.006);
  noise(o, t, { ft: 'bandpass', f: 4200 * p, f2: 800 * p, q: 1.2, dur: 0.07, a: 0.0006, vol: 0.7 });
  tone(o, t, { f: 2300 * p, f2: 380 * p, dur: 0.055, vol: 0.16 });
  thud(o, t, 155 * p, 38, 0.3, 0.85);
  whoosh(o, t + 0.01, { dur: 0.26, vol: 0.12, f0: 3000 * p, f1: 600 * p, q: 1.5, kind: 'white' });
  noise(o, t + 0.04, { kind: 'pink', ft: 'lowpass', f: 1300, f2: 160, dur: 0.75, vol: 0.24 });
  return 0.9;
});
def('gun_launcher', { wet: 0.28 }, (o, t, p) => {      // H2O2: hollow "thoomp" + fizz
  thud(o, t, 95 * p, 38, 0.26, 0.95);
  tone(o, t, { f: 150 * p, f2: 60 * p, dur: 0.22, vol: 0.42 });
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 700, f2: 160, dur: 0.26, vol: 0.55 });
  click(o, t, 0.25, 1200, 0.012);
  bubble(o, t + 0.04, 260 * p, 0.09, 0.22);
  noiseSus(o, t + 0.05, { ft: 'highpass', f: 5200, q: 0.7, a: 0.02, hold: 0.12, r: 0.18, vol: 0.05 });
  return 0.4;
});
def('gun_boom', { wet: 0.45, duck: 0.3 }, (o, t, p) => { // peroxide grenade: fizzing blast
  click(o, t, 0.5, 1500, 0.015);
  thud(o, t, 85 * p, 26, 0.75, 0.95);
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 3200, f2: 110, dur: 0.9, vol: 0.75 });
  noise(o, t, { ft: 'bandpass', f: 2200 * p, f2: 380, q: 0.8, dur: 0.3, vol: 0.32 });
  fm(o, t, { f: 120 * p, f2: 55 * p, ratio: 1.41, index: 3, dur: 0.6, vol: 0.1 });
  for (let i = 0; i < 12; i++) bubble(o, t + rnd(0.06, 0.6), rnd(500, 1700) * p, rnd(0.03, 0.06), rnd(0.04, 0.09));
  noiseSus(o, t + 0.08, { ft: 'highpass', f: 4800, q: 0.7, a: 0.05, hold: 0.25, r: 0.45, vol: 0.07 });
  return 1.1;
});
def('gun_magout', { wet: 0.1 }, (o, t, p) => {         // release + slide out
  click(o, t, 0.35, 3000, 0.006);
  noise(o, t, { ft: 'bandpass', f: 2300 * p, q: 6, dur: 0.03, a: 0.0008, vol: 0.42 });
  tone(o, t, { type: 'square', f: 720 * p, f2: 520 * p, dur: 0.025, vol: 0.05, lp: 2600 });
  noise(o, t + 0.02, { ft: 'bandpass', f: 1500 * p, f2: 800 * p, q: 2.5, dur: 0.09, vol: 0.12 });
  return 0.15;
});
def('gun_magin', { wet: 0.1 }, (o, t, p) => {          // seat the mag: "clack"
  click(o, t, 0.45, 2200, 0.008);
  noise(o, t, { ft: 'bandpass', f: 1450 * p, q: 5, dur: 0.045, a: 0.0008, vol: 0.55 });
  thud(o, t, 260 * p, 175, 0.05, 0.32);
  tone(o, t, { type: 'triangle', f: 920 * p, dur: 0.03, vol: 0.08 });
  click(o, t + 0.055, 0.2, 3600, 0.005);
  return 0.15;
});
def('gun_bolt', { wet: 0.12 }, (o, t, p) => {          // charging handle: slide back, slam forward
  noise(o, t, { ft: 'bandpass', f: 2600 * p, f2: 1200 * p, q: 3, dur: 0.06, vol: 0.32 });
  click(o, t + 0.085, 0.45, 2800, 0.008);
  noise(o, t + 0.085, { ft: 'bandpass', f: 1800 * p, q: 6, dur: 0.035, a: 0.0008, vol: 0.5 });
  fm(o, t + 0.09, { f: 1200 * p, ratio: 2.76, index: 1.1, dur: 0.12, vol: 0.05 });
  thud(o, t + 0.085, 300 * p, 190, 0.04, 0.2);
  return 0.24;
});
def('gun_dry', { wet: 0.05 }, (o, t, p) => {           // empty: tiny hollow click
  click(o, t, 0.3, 5200, 0.005);
  tone(o, t, { type: 'square', f: 1900 * p, dur: 0.012, vol: 0.05, lp: 4200 });
  noise(o, t + 0.004, { ft: 'bandpass', f: 1100 * p, q: 6, dur: 0.02, vol: 0.18 });
  return 0.06;
});
def('gun_swap', { wet: 0.1 }, (o, t, p) => {           // holster whoosh + grip clack
  whoosh(o, t, { dur: 0.13, vol: 0.14, f0: 500 * p, f1: 1800 * p, q: 1.8 });
  click(o, t + 0.11, 0.3, 2600, 0.008);
  noise(o, t + 0.11, { ft: 'bandpass', f: 1300 * p, q: 5, dur: 0.035, vol: 0.35 });
  thud(o, t + 0.11, 240 * p, 170, 0.04, 0.2);
  return 0.2;
});
def('gun_shell', { wet: 0.15 }, (o, t, p) => {         // brass tink on the floor
  const f = rnd(3800, 5200) * p;
  tone(o, t, { f, dur: 0.07, a: 0.001, vol: 0.07 });
  tone(o, t, { f: f * 1.48, dur: 0.045, a: 0.001, vol: 0.035 });
  click(o, t, 0.05, 8000, 0.004);
  return 0.1;
});
def('gun_shell_in', { wet: 0.08 }, (o, t, p) => {      // thumbing a shell into the tube
  click(o, t, 0.3, 2400, 0.006);
  noise(o, t, { ft: 'bandpass', f: 1050 * p, q: 4, dur: 0.04, vol: 0.38 });
  thud(o, t, 210 * p, 140, 0.04, 0.26);
  return 0.08;
});
def('gun_hit', { wet: 0.08 }, (o, t, p) => {           // round smacks into a germ membrane
  click(o, t, 0.22, 3000, 0.006);
  squish(o, t, { dur: 0.06, vol: 0.26, f0: 2300 * p, f1: 620 * p, q: 3 });
  thud(o, t, 320 * p, 130, 0.05, 0.24);
  return 0.1;
});
def('gun_crit', { wet: 0.15 }, (o, t, p) => {          // crit: hit + bright ding
  click(o, t, 0.3, 3000, 0.006);
  squish(o, t, { dur: 0.07, vol: 0.28, f0: 2400 * p, f1: 600 * p, q: 3 });
  fm(o, t + 0.005, { f: 1900 * p, ratio: 3, index: 1.4, dur: 0.14, vol: 0.08 });
  tone(o, t, { type: 'triangle', f: 2600 * p, dur: 0.05, vol: 0.06 });
  return 0.18;
});
def('gun_ric', { wet: 0.2 }, (o, t, p) => {            // round slaps tissue wall / ricochet whine
  click(o, t, 0.2, 2400, 0.006);
  squish(o, t, { dur: 0.05, vol: 0.18, f0: 1600 * p, f1: 500 * p, q: 2.5 });
  if (chance(0.35)) tone(o, t + 0.01, { f: 2600 * p, f2: 1500 * p, dur: 0.16, vol: 0.035, vib: 0.03, vibRate: 30 });
  return 0.18;
});
def('gun_tag', { wet: 0.25 }, (o, t, p) => {           // antibody tag lands: germ is now dizzy & edible
  tone(o, t, { type: 'triangle', f: 1180 * p, f2: 1780 * p, dur: 0.09, vol: 0.13 });
  tone(o, t + 0.06, { type: 'triangle', f: 1780 * p, dur: 0.08, vol: 0.08 });
  bubble(o, t, 720 * p, 0.05, 0.12);
  return 0.2;
});
def('ammo_pickup', { wet: 0.2 }, (o, t, p) => {        // chunky crate grab + 8-bit arpeggio
  thud(o, t, 210 * p, 120, 0.08, 0.38);
  click(o, t, 0.35, 2600, 0.008);
  noise(o, t, { ft: 'bandpass', f: 1500 * p, q: 4, dur: 0.05, vol: 0.3 });
  [660, 880, 1320].forEach((f, i) => tone(o, t + 0.05 + i * 0.05, { type: 'square', f: f * p, dur: 0.06, vol: 0.05, lp: 3400 }));
  return 0.3;
});

/* ---------- masks / focus / shade / skills (Hollow-Knight layer) ---------- */
def('mask_break', { wet: 0.35, stable: true, duck: 0.4 }, (o, t, p) => {   // a mask cracks: glassy shatter over a deep body blow
  thud(o, t, 120 * p, 42, 0.32, 0.7);
  click(o, t, 0.45, 5200, 0.01);
  noise(o, t, { ft: 'highpass', f: 3200 * p, q: 0.8, dur: 0.22, vol: 0.32 });
  noise(o, t + 0.01, { ft: 'bandpass', f: 1800 * p, f2: 700 * p, q: 3, dur: 0.18, vol: 0.22 });
  [3520, 4186, 2794, 4699, 3136].forEach((f, i) => tone(o, t + 0.015 + i * 0.022 + rnd(0, 0.01), { type: 'triangle', f: f * p, f2: f * p * 0.82, dur: 0.12 + i * 0.03, vol: 0.05 }));
  bell(o, t + 0.02, 1046 * p, 0.6, 0.06, 1.4);
  tone(o, t, { type: 'sawtooth', f: 220 * p, f2: 70 * p, dur: 0.35, vol: 0.12, lp: 900 });
  return 0.8;
});
def('focus_heal', { wet: 0.55, stable: true, duck: 0.2 }, (o, t, p) => {   // FOCUS completes: a mask regrows (swell + bright chime)
  tone(o, t, { f: 160 * p, f2: 320 * p, dur: 0.35, a: 0.02, vol: 0.18 });
  [76, 79, 84, 88].forEach((m, i) => bell(o, t + 0.03 + i * 0.045, mtof(m) * p, 1.1, 0.07, 1.1));
  fm(o, t, { f: mtof(64) * p, ratio: 2, index: 1.2, dur: 0.6, a: 0.01, vol: 0.06 });
  noiseSus(o, t, { ft: 'bandpass', f: 2400, f2: 7000, q: 4, a: 0.02, hold: 0.05, r: 0.4, vol: 0.06 });
  sparkles(o, t + 0.12, 6, 2600 * p, 0.5, 0.05);
  return 1.2;
});
def('vessel_full', { wet: 0.45, stable: true }, (o, t, p) => {            // vessel brimming: liquid gulp + soft rising chime
  bubble(o, t, 420 * p, 0.08, 0.3); bubble(o, t + 0.06, 700 * p, 0.06, 0.22);
  [72, 79, 84].forEach((m, i) => bell(o, t + 0.05 + i * 0.06, mtof(m) * p, 0.8, 0.05, 0.9));
  return 0.9;
});
def('shade_pop', { wet: 0.6, stable: true, duck: 0.4 }, (o, t, p) => {    // the husk bursts and the glucose comes home
  thud(o, t, 90 * p, 36, 0.5, 0.6);
  squish(o, t, { dur: 0.25, vol: 0.35, f0: 900 * p, f1: 160 * p, q: 3 });
  noise(o, t, { kind: 'pink', ft: 'lowpass', f: 1600, f2: 200, dur: 0.6, vol: 0.25 });
  whoosh(o, t + 0.05, { dur: 0.6, vol: 0.18, f0: 300 * p, f1: 3000 * p, q: 1.4 });
  [67, 71, 74, 79, 83, 86].forEach((m, i) => bell(o, t + 0.12 + i * 0.05, mtof(m) * p, 1.2, 0.05, 1.1));
  sparkles(o, t + 0.25, 10, 2400 * p, 0.8, 0.05);
  return 1.6;
});
def('skill_get', { wet: 0.7, stable: true, duck: 0.7 }, (o, t, p) => {     // permanent skill: low boom, rising choir, big major chord
  thud(o, t, 70 * p, 28, 0.9, 0.8);
  noise(o, t, { kind: 'brown', ft: 'lowpass', f: 300, dur: 1, vol: 0.4 });
  noiseSus(o, t, { ft: 'bandpass', f: 400, f2: 5000, q: 3, a: 0.7, hold: 0.1, r: 0.5, vol: 0.12 });
  [55, 62, 67, 71, 74].forEach((m, i) => tone(o, t + 0.05, { type: 'sawtooth', f: mtof(m) * p, dur: 2.2, a: 0.5, vol: 0.035, lp: 1800, vib: 0.006, vibRate: 5 + i }));
  [79, 83, 86, 91].forEach((m, i) => bell(o, t + 0.75 + i * 0.07, mtof(m) * p, 2, 0.08, 1.2));
  tone(o, t + 0.75, { f: 98 * p, dur: 1.6, a: 0.02, vol: 0.25 });
  sparkles(o, t + 0.9, 16, 2800 * p, 1.4, 0.06);
  return 3.0;
});

/** loudness balancing measured from offline renders (peak-matched) */
const SFX_TRIM = {
  punch_whoosh: 3, crab_skitter: 4, membrane_tear: 4, sparkle: 2, enemy_alert: 2.5, spin: 2, dash: 1.8, alarm: 2,
  stun: 1.5, shield_up: 1.6, heal: 1.5, mutation: 1.6, revive: 1.6, save: 1.4, flex_pose: 1.5, burp: 2.2,
  scream_crowd: 1.6, poison_hit: 1.8, poison_spit: 1.8, boss_spit: 2, glucose_pickup: 1.3, pickup_item: 1.3,
  engulf_start: 1.8, toxin_cloud: 1.4, needle_pierce: 1.6, fat_dissolve: 1.4, current_whoosh: 1.5, ui_open: 1.3,
  ui_close: 1.3, ui_error: 1.5, notify: 1.3, glucose_break: 1.6, ui_upgrade: 1.2,
  gun_rifle: 0.8, gun_smg: 0.7, gun_pistol: 0.85, gun_shotgun: 0.9, gun_marksman: 0.95, gun_launcher: 1, gun_boom: 1, gun_shell: 1.4, gun_dry: 1.6, gun_hit: 1.1, gun_ric: 1.1,
};
for (const k in SFX_TRIM) SFX[k].gain = SFX_TRIM[k];

/* ------------------------------------------------------------------ */
/* continuous loops                                                    */
/*   factory(out, t) -> { set(v, t), tick(now, horizon), srcs[] }      */
/* ------------------------------------------------------------------ */

const LOOPS = {
  focus(out, t) {                                // FOCUS channel: breathy rising hum + shimmer; param = progress 0..1
    const fl = F('bandpass', 500, 5, out);
    const s = N('pink', fl);
    const o1 = O('sine', 196, G(0.35, out));
    const o2 = O('triangle', 294, G(0.12, out));
    const sh = O('sine', 1568), shG = G(0, out); sh.connect(shG);
    const trm = O('sine', 7); trm.connect(G(0.12, shG.gain));
    return {
      srcs: [s, o1, o2, sh, trm],
      set(v, tt) {
        fl.frequency.setTargetAtTime(500 + 2600 * v, tt, 0.06);
        o1.frequency.setTargetAtTime(196 * Math.pow(2, v), tt, 0.06);
        o2.frequency.setTargetAtTime(294 * Math.pow(2, v), tt, 0.06);
        sh.frequency.setTargetAtTime(1568 * Math.pow(2, v * 0.5), tt, 0.06);
        shG.gain.setTargetAtTime(0.05 + 0.12 * v, tt, 0.06);
        out.gain.setTargetAtTime(0.12 + 0.16 * v, tt, 0.06);
      },
      def: 0,
    };
  },
  swim(out, t) {
    const st = G(0.5, out);                      // stroke amplitude (LFO-modulated)
    const fl = F('bandpass', 600, 1.2, st);
    const s1 = N('pink', fl);
    const fl2 = F('lowpass', 380, 0.7, G(0.8, st));
    const s2 = N('brown', fl2);
    const lfo = O('sine', 2);
    lfo.connect(G(0.5, st.gain));
    lfo.connect(G(320, fl.frequency));
    return {
      srcs: [s1, s2, lfo],
      set(v, tt) {
        out.gain.setTargetAtTime(0.06 + 0.6 * v, tt, 0.08);
        lfo.frequency.setTargetAtTime(1.1 + 3.6 * v, tt, 0.1);
        fl.frequency.setTargetAtTime(450 + 950 * v, tt, 0.1);
      },
      def: 0.5,
    };
  },
  charge(out, t) {
    const fl = F('lowpass', 800, 6, out);
    const o1 = O('sawtooth', 180, fl);
    const o2 = O('square', 181, G(0.25, fl));
    const sub = O('sine', 90, G(0.45, out));
    const shimmer = O('sine', 1440);
    const shG = G(0, out);
    shimmer.connect(shG);
    const vib = O('sine', 5);
    const vg = G(2, o1.frequency); vib.connect(vg);
    const vg2 = G(2, o2.frequency); vib.connect(vg2);
    return {
      srcs: [o1, o2, sub, shimmer, vib],
      set(v, tt) {
        const f = 170 * Math.pow(2, v * 2.1);
        o1.frequency.setTargetAtTime(f, tt, 0.05);
        o2.frequency.setTargetAtTime(f * 1.006, tt, 0.05);
        sub.frequency.setTargetAtTime(f / 2, tt, 0.05);
        shimmer.frequency.setTargetAtTime(f * 8, tt, 0.05);
        fl.frequency.setTargetAtTime(600 + 3800 * v, tt, 0.05);
        out.gain.setTargetAtTime(0.1 + 0.22 * v, tt, 0.05);
        shG.gain.setTargetAtTime(0.25 * v * v, tt, 0.05);
        vib.frequency.setTargetAtTime(5 + 16 * v, tt, 0.05);
        vg.gain.setTargetAtTime(f * (0.006 + 0.02 * v), tt, 0.05);
        vg2.gain.setTargetAtTime(f * (0.006 + 0.02 * v), tt, 0.05);
      },
      def: 0,
    };
  },
  digest(out, t) {
    const fl = F('lowpass', 260, 3, G(0.5, out));
    const s = N('brown', fl);
    const l = O('sine', 0.7);
    l.connect(G(110, fl.frequency));
    const bub = G(1, out);
    let next = t, level = 0.5;
    return {
      srcs: [s, l],
      set(v, tt) { level = v; out.gain.setTargetAtTime(0.25 + 0.5 * v, tt, 0.1); },
      tick(now, h) {
        while (next < h) {
          if (next >= now) bubble(bub, next, rnd(130, 480), rnd(0.05, 0.13), rnd(0.12, 0.3));
          if (chance(0.15)) squish(bub, next, { dur: 0.1, vol: 0.08, f0: 700, f1: 200, q: 5 });
          next += rnd(0.05, 0.32) / (0.6 + level);
        }
      },
      def: 0.5,
    };
  },
  shield(out, t) {
    const hum = G(1, out);
    const wob = trem(hum, t, t + 3600, 3.1, 0.25);
    const a = O('sine', 220, G(0.35, wob));
    const b = O('sine', 221.7, G(0.3, wob));
    const c = O('triangle', 440, G(0.06, wob));
    const m = O('sine', 660);
    m.connect(G(60, c.frequency));
    const fl = F('bandpass', 3200, 4, G(0.05, out));
    const n = N('white', fl);
    return {
      srcs: [a, b, c, m, n],
      stops: [wob.lfo],
      set(v, tt) { out.gain.setTargetAtTime(0.16 + 0.24 * v, tt, 0.1); fl.frequency.setTargetAtTime(2200 + 3000 * v, tt, 0.1); },
      def: 0.5,
    };
  },
  current(out, t) {
    const fl = F('bandpass', 600, 0.9, G(0.6, out));
    const s1 = N('pink', fl);
    const fl2 = F('lowpass', 400, 0.8, G(0.9, out));
    const s2 = N('brown', fl2);
    const l = O('sine', 0.23);
    l.connect(G(250, fl.frequency));
    const bub = G(0.8, out);
    let next = t, level = 0.5;
    return {
      srcs: [s1, s2, l],
      set(v, tt) {
        level = v;
        out.gain.setTargetAtTime(0.05 + 0.4 * v, tt, 0.15);
        fl.frequency.setTargetAtTime(400 + 1600 * v, tt, 0.15);
        fl2.frequency.setTargetAtTime(250 + 600 * v, tt, 0.15);
        l.frequency.setTargetAtTime(0.2 + 0.8 * v, tt, 0.2);
      },
      tick(now, h) {
        while (next < h) {
          if (next >= now) bubble(bub, next, rnd(300, 1100), rnd(0.03, 0.07), rnd(0.05, 0.12));
          next += rnd(0.08, 0.5) / (0.3 + level);
        }
      },
      def: 0.5,
    };
  },
};

/* ------------------------------------------------------------------ */
/* ambience beds  factory(out, wet, t) -> { srcs, tick, extra }        */
/* ------------------------------------------------------------------ */

function heartThump(dest, t, f, v) {
  thud(dest, t, f, f * 0.6, 0.26, v);
  noise(dest, t, { kind: 'brown', ft: 'lowpass', f: 220, dur: 0.16, vol: v * 0.5 });
}

const AMB = {
  bloodstream(out, wet, t) {
    const hb = F('lowpass', 170, 0.9, G(1, out));
    const flow = F('lowpass', 380, 0.8, G(0.15, out));
    const s1 = N('brown', flow);
    const l1 = O('sine', 0.13); l1.connect(G(140, flow.frequency));
    const hiss = F('bandpass', 900, 0.8, G(0.05, out));
    const s2 = N('pink', hiss);
    const l2 = O('sine', 0.071); l2.connect(G(400, hiss.frequency));
    const far = F('lowpass', 1600, 0.7, G(0.6, out));
    far.connect(wet);
    let nextBeat = t + 0.1, nextBub = t + 0.5;
    const period = 60 / 70;
    return {
      srcs: [s1, l1, s2, l2],
      tick(now, h) {
        while (nextBeat < h) {
          if (nextBeat >= now) { heartThump(hb, nextBeat, 58, 0.55); heartThump(hb, nextBeat + 0.27, 52, 0.35); }
          nextBeat += period * rnd(0.985, 1.015);
        }
        while (nextBub < h) {
          if (nextBub >= now) {
            const n = chance(0.3) ? rndi(2, 4) : 1;
            for (let i = 0; i < n; i++) bubble(far, nextBub + i * rnd(0.04, 0.12), rnd(250, 900), rnd(0.05, 0.1), rnd(0.06, 0.14));
          }
          nextBub += rnd(0.3, 1.5);
        }
      },
    };
  },
  deep(out, wet, t) {
    const hb = F('lowpass', 115, 0.9, G(1, out));
    const flow = F('lowpass', 220, 0.8, G(0.17, out));
    const s1 = N('brown', flow);
    const l1 = O('sine', 0.07); l1.connect(G(70, flow.frequency));
    const dr = trem(G(0.08, out), t, t + 36000, 0.09, 0.6);
    const d1 = O('sine', 41.2, dr);
    const d2 = O('sine', 61.7, G(0.6, dr));
    const far = F('lowpass', 900, 0.7, G(0.5, out));
    far.connect(wet);
    let nextBeat = t + 0.2, nextBub = t + 1, nextGroan = t + rnd(4, 9);
    const period = 60 / 54;
    return {
      srcs: [s1, l1, d1, d2],
      stops: [dr.lfo],
      tick(now, h) {
        while (nextBeat < h) {
          if (nextBeat >= now) { heartThump(hb, nextBeat, 50, 0.4); heartThump(hb, nextBeat + 0.3, 45, 0.25); }
          nextBeat += period * rnd(0.98, 1.02);
        }
        while (nextBub < h) {
          if (nextBub >= now) bubble(far, nextBub, rnd(150, 450), rnd(0.08, 0.15), rnd(0.05, 0.1));
          nextBub += rnd(1.5, 4.5);
        }
        while (nextGroan < h) {
          if (nextGroan >= now) {
            const f = rnd(70, 110);
            tone(far, nextGroan, { type: 'sawtooth', f, f2: f * rnd(0.7, 0.85), dur: rnd(1.5, 2.5), a: 0.6, vol: 0.05, lp: 300, vib: 0.02, vibRate: 3 });
          }
          nextGroan += rnd(8, 16);
        }
      },
    };
  },
  wound(out, wet, t) {
    const hb = F('lowpass', 180, 0.9, G(1, out));
    const tg = G(0.09, out);
    const turb = F('bandpass', 500, 0.7, tg);
    const s1 = N('pink', turb);
    const l1 = O('triangle', 0.6); l1.connect(G(300, turb.frequency));
    const l1b = O('sine', 0.17); l1b.connect(G(0.1, tg.gain)); // surging turbulence
    const flow = F('lowpass', 600, 1, G(0.16, out));
    const s2 = N('brown', flow);
    const l2 = O('sine', 0.31); l2.connect(G(250, flow.frequency));
    const dfl = F('lowpass', 300, 2, G(0.05, out));
    const d1 = O('sawtooth', 55, dfl);
    const d2 = O('sawtooth', 58.27, dfl);
    const l3 = O('sine', 0.05); l3.connect(G(150, dfl.frequency));
    const far = F('lowpass', 1800, 0.7, G(0.6, out));
    far.connect(wet);
    let nextBeat = t + 0.1, nextBub = t + 0.3, nextEv = t + rnd(2, 5);
    const period = 60 / 96;
    return {
      srcs: [s1, l1, l1b, s2, l2, d1, d2, l3],
      tick(now, h) {
        while (nextBeat < h) {
          if (nextBeat >= now) { heartThump(hb, nextBeat, 60, 0.6); heartThump(hb, nextBeat + 0.22, 54, 0.4); }
          nextBeat += period * rnd(0.97, 1.03);
        }
        while (nextBub < h) {
          if (nextBub >= now) bubble(far, nextBub, rnd(200, 1000), rnd(0.03, 0.09), rnd(0.06, 0.15));
          nextBub += rnd(0.1, 0.6);
        }
        while (nextEv < h) {
          if (nextEv >= now) {
            if (chance(0.5)) {
              const f = rnd(60, 95);
              tone(far, nextEv, { type: 'sawtooth', f, f2: f * 0.7, dur: rnd(1.2, 2), a: 0.4, vol: 0.06, lp: 400, vib: 0.03, vibRate: 4 });
            } else {
              for (let i = 0; i < 5; i++) noise(far, nextEv + i * rnd(0.02, 0.06), { ft: 'highpass', f: rnd(1500, 4000), dur: 0.03, vol: 0.05 });
            }
          }
          nextEv += rnd(3, 8);
        }
      },
    };
  },
  gym(out, wet, t) {
    const room = F('lowpass', 700, 0.7, G(0.15, out));
    const s1 = N('pink', room);
    const hum = G(0.035, out);
    const h1 = O('sine', 60, hum);
    const h2 = O('sine', 120, G(0.5, hum));
    const buzz = F('bandpass', 2400, 6, G(0.012, out));
    const h3 = O('sawtooth', 120, buzz);
    // echo for distant clanks
    const echoIn = G(1);
    const dl = ctx.createDelay(1);
    dl.delayTime.value = 0.23;
    const fb = G(0.42);
    const efl = F('lowpass', 2500, 0.7);
    echoIn.connect(dl); dl.connect(efl); efl.connect(fb); fb.connect(dl);
    const eo = G(1.3, out);
    efl.connect(eo); echoIn.connect(eo);
    eo.connect(wet);
    let nextEv = t + rnd(1, 3);
    return {
      srcs: [s1, h1, h2, h3],
      extra: [echoIn, dl, fb, efl, eo],
      tick(now, h) {
        while (nextEv < h) {
          if (nextEv >= now) {
            const r = Math.random();
            if (r < 0.45) {
              fm(echoIn, nextEv, { f: rnd(300, 600), ratio: 2.76, index: 3, dur: 0.25, vol: 0.05 });
              thud(echoIn, nextEv, 120, 50, 0.2, 0.15);
            } else if (r < 0.75) {
              thud(echoIn, nextEv, 90, 40, 0.3, 0.25);
              noise(echoIn, nextEv, { kind: 'brown', ft: 'lowpass', f: 400, dur: 0.2, vol: 0.2 });
            } else {
              const f = rnd(180, 260);
              tone(echoIn, nextEv, { type: 'sawtooth', f, f2: f * 1.3, dur: 0.18, vol: 0.02, lp: 1200 });
            }
          }
          nextEv += rnd(2.5, 7);
        }
      },
    };
  },
};

/* ------------------------------------------------------------------ */
/* character babble voices                                             */
/* ------------------------------------------------------------------ */

const VOICES = {
  phagoo: { base: 640, type: 'square', syl: 0.068, steps: [0, 2, 4, 7, 9, 12], fs: 1.38, q: 5, vol: 0.16, chirp: 1.07, lp: 4200 },
  dad: { base: 118, type: 'sawtooth', syl: 0.115, steps: [0, 2, 3, 5, 7], fs: 0.82, q: 6, vol: 0.32, chirp: 0.97, lp: 2200 },
  mom: { base: 245, type: 'triangle', syl: 0.095, steps: [0, 2, 4, 5, 7, 9], fs: 1.08, q: 5, vol: 0.28, chirp: 1.02, lp: 3200 },
  firefighter: { base: 96, type: 'sawtooth', syl: 0.105, steps: [0, 3, 5, 7, 10, 12], fs: 0.78, q: 5, vol: 0.32, chirp: 0.9, bend: true, lp: 2000 },
  nurse: { base: 480, type: 'triangle', syl: 0.078, steps: [0, 2, 4, 7, 9, 12, 14], fs: 1.22, q: 5, vol: 0.26, chirp: 1.15, lp: 4500 },
  boss: { base: 52, type: 'sawtooth', syl: 0.16, steps: [0, 1, 3, 6], fs: 0.68, q: 4, vol: 0.55, chirp: 0.92, growl: true, lp: 1500 },
  crab: { base: 1150, click: true, syl: 0.066, steps: [0, 3, 5, 7, 10], vol: 1.4 },
  npc: { base: 300, type: 'square', syl: 0.086, steps: [0, 2, 4, 5, 7, 9], fs: 1.0, q: 5, vol: 0.15, chirp: 1.0, lp: 2800 },
};
const VOWEL_OF = { a: 'a', e: 'e', i: 'i', o: 'o', u: 'u', y: 'i', w: 'oo' };

/** turn text into a list of { vowel, gapAfter, accent } syllables */
function syllabify(text) {
  const out = [];
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  for (const w of words) {
    const letters = w.replace(/[^a-zA-Z0-9À-ɏ]/g, '');
    const vow = (letters.toLowerCase().match(/[aeiouyw]/g) || ['a']).map((c) => VOWEL_OF[c] || 'a');
    const n = clamp(Math.round(letters.length / 2.6), 1, 5);
    for (let i = 0; i < n; i++) out.push({ vowel: vow[i % vow.length], gap: 0, accent: i === 0 && n > 1 });
    if (out.length) {
      const last = out[out.length - 1];
      last.gap = /[.!?…]$/.test(w) ? 3 : /[,;:\-]$/.test(w) ? 1.8 : 0.5;
      if (/!$/.test(w)) last.excl = true;
      if (/\?$/.test(w)) last.quest = true;
    }
  }
  if (!out.length) out.push({ vowel: 'a', gap: 0 });
  return out;
}

/* ------------------------------------------------------------------ */
/* music: instruments                                                  */
/*   every instrument takes the running mood `m` and routes through    */
/*   m.bus(reverbSend) (+ optional tempo-synced delay send)            */
/* ------------------------------------------------------------------ */

const MV = { n: 0, max: 120 };            // music voice budget (counts notes, not oscillators)
function track(src) { MV.n++; src.onended = () => { MV.n--; }; }
function room(prio = 0) { return MV.n < MV.max - (prio ? 0 : 24); }
function mr(m, node, send = 0.25, dly = 0) {
  node.connect(m.bus(send));
  if (dly > 0 && m.dIn) node.connect(m.dsend(dly));
}

const INS = {
  /** string-ish pad: detuned saws (+sine body) through a shared lowpass */
  pad(m, t, notes, dur, vel = 0.5, o = {}) {
    const { cut = 1400, cut2 = 0, a = 0.8, r = 1.6, send = 0.5, type = 'sawtooth', det = 9, q = 0.6, sine = 0.3, dly = 0, tremRate = 0 } = o;
    if (!room()) return;
    const g = G(0);
    mr(m, g, send, dly);
    const end = ahr(g, t, a, Math.max(0.05, dur - a), r, (vel * 0.11) / Math.sqrt(notes.length));
    const tg = tremRate ? trem(g, t, end, tremRate, 0.85) : g;
    const fl = F('lowpass', cut, q, tg);
    if (cut2) sweep(fl.frequency, t, cut, cut2, dur);
    let first = null;
    for (const n of notes) {
      const f = mtof(n);
      for (const d of [-det, det]) {
        const os = O(type, f, fl);
        os.detune.value = d + rnd(-3, 3);
        run(os, t, end);
        first = first || os;
      }
      if (sine) run(O('sine', f, G(sine, fl)), t, end);
    }
    track(first);
  },
  /** choir: detuned saws with vibrato through a shared vowel formant bank */
  choir(m, t, notes, dur, vel = 0.5, o = {}) {
    const { vowel = 'ah', a = 1.2, r = 1.8, send = 0.7, fs = 1, voices = 2 } = o;
    if (!room()) return;
    const g = G(0);
    mr(m, g, send);
    const fb = formantBank(g, vowel, fs, 7);
    const end = ahr(g, t, a, Math.max(0.05, dur - a), r, (vel * 0.3) / Math.sqrt(notes.length));
    const vib = O('sine', 5.1 + rnd(-0.3, 0.3));
    run(vib, t, end);
    let first = null;
    for (const n of notes) {
      const f = mtof(n);
      for (const d of voices > 1 ? [-7, 6] : [rnd(-9, 9)]) {
        const os = O('sawtooth', f, fb);
        os.detune.value = d;
        vib.connect(G(f * 0.007, os.frequency));
        run(os, t, end);
        first = first || os;
      }
    }
    track(first);
  },
  piano(m, t, n, vel = 0.5, o = {}) {
    const { dur = 2, send = 0.35, dly = 0, bright = 1 } = o;
    if (!room()) return;
    const f = mtof(n);
    const dec = clamp(3.4 - (n - 48) * 0.045, 0.7, 3.6);
    const g = G(0);
    const fl = F('lowpass', 1000, 0.5, g);
    mr(m, g, send, dly);
    sweep(fl.frequency, t, Math.min(12000, (900 + 4500 * vel) * bright + f * 2), Math.max(300, f * 1.5), dec);
    const os = O(WAVES.piano, f, fl);
    os.detune.value = rnd(-3, 3);
    const os2 = O('sine', f * 1.0015, G(0.4, fl));
    const pk = vel * 0.17;
    const p = g.gain;
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(pk, t + 0.003);
    p.setTargetAtTime(pk * 0.45, t + 0.003, 0.12);
    p.setTargetAtTime(0, t + 0.15, dec / 5);
    let end = t + dec * 1.2;
    if (dur < dec) { p.setTargetAtTime(0, t + dur, 0.08); end = t + dur + 0.5; }
    run(os, t, end); run(os2, t, end);
    track(os);
  },
  harp(m, t, n, vel = 0.5, o = {}) {
    const { dec = 1.8, send = 0.45, dly = 0, cut = 3500 } = o;
    if (!room()) return;
    const f = mtof(n);
    const g = G(0);
    const fl = F('lowpass', cut, 0.6, g);
    mr(m, g, send, dly);
    sweep(fl.frequency, t, cut, Math.max(400, f * 2), dec * 0.6);
    const os = O(WAVES.harp, f, fl);
    const end = perc(g, t, 0.002, dec, vel * 0.2);
    run(os, t, end);
    track(os);
  },
  /** music-box tine: FM sine with fast decaying index + a short metallic partial */
  mbox(m, t, n, vel = 0.5, o = {}) {
    const { dec = 1.4, send = 0.4, dly = 0 } = o;
    if (!room()) return;
    const f = mtof(n);
    const g = G(0);
    mr(m, g, send, dly);
    const car = O('sine', f, g);
    const mod = O('sine', f * 5);
    const mg = G(f * 1.2, car.frequency);
    mod.connect(mg);
    sweep(mg.gain, t, f * 1.2, f * 0.04, 0.25);
    const hg = G(0, g);
    const h = O('sine', f * 3.01, hg);
    perc(hg, t, 0.001, dec * 0.3, 0.15);
    const end = perc(g, t, 0.0015, dec, vel * 0.16);
    run(car, t, end); run(mod, t, end); run(h, t, end);
    track(car);
  },
  /** celesta / glockenspiel FM bell */
  bell(m, t, n, vel = 0.5, o = {}) {
    const { dec = 1.6, send = 0.5, dly = 0, ratio = 3.5, index = 1.5 } = o;
    if (!room()) return;
    const f = mtof(n);
    const g = G(0);
    mr(m, g, send, dly);
    const car = O('sine', f, g);
    const mod = O('sine', f * ratio);
    const mg = G(f * index, car.frequency);
    mod.connect(mg);
    sweep(mg.gain, t, f * index, f * 0.05, dec * 0.5);
    const end = perc(g, t, 0.002, dec, vel * 0.14);
    run(car, t, end); run(mod, t, end);
    track(car);
  },
  uke(m, t, n, vel = 0.5, o = {}) {
    const { dec = 0.55, send = 0.25 } = o;
    if (!room()) return;
    const f = mtof(n);
    const g = G(0);
    const fl = F('lowpass', 3200, 1, g);
    mr(m, g, send);
    sweep(fl.frequency, t, 2800 + 1800 * vel, 700, dec * 0.8);
    const os = O(WAVES.uke, f * 1.004, fl);
    os.frequency.setTargetAtTime(f, t, 0.012);
    const end = perc(g, t, 0.002, dec, vel * 0.1);
    run(os, t, end);
    track(os);
  },
  /** generic synth pluck / clav */
  pluck(m, t, n, vel = 0.5, o = {}) {
    const { dec = 0.3, cut = 2500, type = 'sawtooth', send = 0.2, q = 2, dly = 0, level = 0.12 } = o;
    if (!room()) return;
    const f = mtof(n);
    const g = G(0);
    const fl = F('lowpass', cut, q, g);
    mr(m, g, send, dly);
    sweep(fl.frequency, t, cut, Math.max(200, f), dec);
    const os = O(type, f, fl);
    const end = perc(g, t, 0.002, dec, vel * level);
    run(os, t, end);
    track(os);
  },
  bass(m, t, n, dur, vel = 0.6, kind = 'sub', o = {}) {
    if (!room(1)) return;
    const f = mtof(n);
    const g = G(0);
    mr(m, g, o.send ?? 0.04);
    const hold = Math.max(0.02, dur - 0.04);
    let end, main;
    if (kind === 'sub') {
      const fl = F('lowpass', 520, 0.7, g);
      main = O('sine', f, fl);
      const b = O('triangle', f, G(0.35, fl));
      end = ahr(g, t, 0.012, hold, 0.15, vel * 0.42);
      run(b, t, end);
    } else if (kind === 'warm') {
      const fl = F('lowpass', 900, 0.8, g);
      sweep(fl.frequency, t, 1100, 350, Math.max(0.1, dur));
      main = O('triangle', f, fl);
      const b = O('sine', f, G(0.7, fl));
      end = ahr(g, t, 0.006, hold, 0.1, vel * 0.42, 0.7);
      run(b, t, end);
    } else if (kind === 'funk' || kind === 'pluck') {
      const fl = F('lowpass', 300, kind === 'funk' ? 5 : 2.5, g);
      sweep(fl.frequency, t, 500 + 2600 * vel, 220, Math.max(0.08, dur * 0.9));
      main = O('sawtooth', f, fl);
      const s = O('sine', f, G(0.9, g));
      end = ahr(g, t, 0.004, hold, 0.06, vel * 0.26);
      run(s, t, end);
    } else if (kind === 'drive') {
      // per-note filter/envelope, distortion shared per mood (bass is monophonic)
      if (!m._drive) {
        m._drive = G(0.6);
        const ws = WS('drive', G(0.22, m.bus(o.send ?? 0.04)));
        ws.oversample = 'none';
        m._drive.connect(ws);
      }
      g.disconnect();
      g.connect(m._drive);
      const fl = F('lowpass', 900, 1.8, g);
      sweep(fl.frequency, t, 400 + 2200 * vel, 450, Math.max(0.08, dur));
      main = O('sawtooth', f, fl);
      main.detune.value = 5;
      const s = O('sine', f, G(0.8, g));
      end = ahr(g, t, 0.004, hold, 0.06, vel * 0.7);
      run(s, t, end);
    } else { // 'synth' — pumping saw bass
      const fl = F('lowpass', 700, 3, g);
      sweep(fl.frequency, t, 600 + 1600 * vel, 260, Math.max(0.08, dur));
      main = O('sawtooth', f, fl);
      const s = O('sine', f, G(0.8, g));
      end = ahr(g, t, 0.006, hold, 0.05, vel * 0.2);
      run(s, t, end);
      if (dur > 0.25) { const b = O('sawtooth', f, fl); b.detune.value = 12; run(b, t, end); }
    }
    run(main, t, end);
    track(main);
  },
  /** brass section: scooped detuned saws, filter opens with velocity */
  brass(m, t, notes, dur, vel = 0.6, o = {}) {
    const { stab = false, cut = 2600, send = 0.3, scoop = 0.035, det = 7, glide = 0 } = o;
    const a = o.a ?? (stab ? 0.012 : 0.06), r = o.r ?? (stab ? 0.09 : 0.25);
    if (!room()) return;
    const g = G(0);
    const fl = F('lowpass', 300, 1.2, g);
    mr(m, g, send);
    const pc = 400 + cut * (0.4 + 0.6 * vel);
    fl.frequency.setValueAtTime(250, t);
    fl.frequency.linearRampToValueAtTime(pc, t + a + 0.04);
    fl.frequency.setTargetAtTime(pc * 0.6, t + a + 0.05, 0.25);
    const hold = Math.max(0.03, dur - a);
    const end = ahr(g, t, a, hold, r, (vel * 0.13 * (notes.length > 2 ? 1.35 : 1)) / Math.sqrt(notes.length));
    let first = null;
    const dets = notes.length > 2 ? [0] : [-det, det];
    for (const n of notes) {
      const f = mtof(n);
      for (const d0 of dets) {
        const d = d0 || rnd(-det, det);
        const os = O('sawtooth', f, fl);
        os.detune.value = d;
        os.frequency.setValueAtTime(f * (1 - scoop), t);
        os.frequency.exponentialRampToValueAtTime(f, t + 0.06);
        if (glide) {
          os.frequency.setValueAtTime(f, t + dur * 0.3);
          os.frequency.exponentialRampToValueAtTime(f * semi(glide), t + dur);
        }
        run(os, t, end);
        first = first || os;
      }
    }
    track(first);
  },
  /** monophonic lead (flute, whistle, horn, synth) with delayed vibrato and optional glide */
  lead(m, t, n, dur, vel = 0.5, o = {}) {
    const { type = 'triangle', vib = 0.01, vibDelay = 0.2, cut = 3000, a = 0.03, r = 0.18, send = 0.35, dly = 0, glide = 0, scoop = 0, det = 0, q = 0.7, sine = 0, breath = 0, level = 0.15 } = o;
    if (!room()) return;
    const f = mtof(n);
    const g = G(0);
    const fl = F('lowpass', cut, q, g);
    mr(m, g, send, dly);
    const end = ahr(g, t, a, Math.max(0.02, dur - a), r, vel * level);
    const oscs = [O(type, f, fl)];
    if (det) { const o2 = O(type, f, fl); o2.detune.value = det; oscs[0].detune.value = -det; oscs.push(o2); }
    if (sine) oscs.push(O('sine', f, G(sine, fl)));
    const lfo = O('sine', 5.3 + rnd(-0.3, 0.3));
    const lg = G(0);
    lfo.connect(lg);
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(f * vib, t + vibDelay + 0.25);
    for (const os of oscs) {
      lg.connect(os.frequency);
      if (scoop) { os.frequency.setValueAtTime(f * semi(-scoop), t); os.frequency.exponentialRampToValueAtTime(f, t + 0.07); }
      if (glide) { os.frequency.setValueAtTime(f, t + dur * 0.35); os.frequency.exponentialRampToValueAtTime(f * semi(glide), t + dur); }
      run(os, t, end);
    }
    run(lfo, t, end);
    if (breath) {
      const bg = G(0, fl);
      const bf = F('bandpass', f * 2, 1.5, bg);
      run(N('pink', bf), t, end);
      ahr(bg, t, a, Math.max(0.02, dur - a), r, breath);
    }
    track(oscs[0]);
  },
  /** staccato strings */
  stacc(m, t, notes, vel = 0.5, o = {}) {
    const { dur = 0.12, cut = 3200, send = 0.3 } = o;
    if (!room()) return;
    const g = G(0);
    const fl = F('lowpass', cut, 0.8, g);
    mr(m, g, send);
    const end = perc(g, t, 0.006, dur, (vel * 0.18) / Math.sqrt(notes.length));
    let first = null;
    for (const n of notes) {
      const os = O('sawtooth', mtof(n), fl);
      os.detune.value = rnd(-8, 8);
      run(os, t, end);
      first = first || os;
    }
    track(first);
  },
};

/* percussion — all built from the SFX blocks, routed through m.bus() */
const DR = {
  kick(m, t, vel = 0.8, o = {}) {
    const { f0 = 150, f1 = 46, dec = 0.32, ck = 0.5, send = 0.04 } = o;
    const b = m.bus(send);
    const g = G(0, b);
    const os = O('sine', f0, g);
    os.frequency.setValueAtTime(f0, t);
    os.frequency.exponentialRampToValueAtTime(f1, t + 0.09);
    run(os, t, perc(g, t, 0.002, dec, vel * 0.7));
    if (ck) click(b, t, ck * vel * 0.25, 3000, 0.006);
  },
  snare(m, t, vel = 0.7, o = {}) {
    const { dec = 0.16, send = 0.25 } = o;
    const b = m.bus(send);
    noise(b, t, { ft: 'highpass', f: 1400, dur: dec, vol: vel * 0.3 });
    noise(b, t, { ft: 'bandpass', f: 3500, q: 0.8, dur: dec * 0.6, vol: vel * 0.12 });
    tone(b, t, { type: 'triangle', f: 195, f2: 165, dur: 0.08, vol: vel * 0.28 });
  },
  hat(m, t, vel = 0.5, open = false) {
    const b = m.bus(0.12);
    noise(b, t, { ft: 'highpass', f: 7500, dur: open ? 0.22 : 0.035, vol: vel * (open ? 0.13 : 0.16) });
    if (open) noise(b, t, { ft: 'bandpass', f: 10500, q: 1, dur: 0.15, vol: vel * 0.06 });
  },
  clap(m, t, vel = 0.6) {
    const b = m.bus(0.3);
    for (let i = 0; i < 3; i++) noise(b, t + i * 0.011, { ft: 'bandpass', f: 1150, q: 1.3, dur: 0.012, vol: vel * 0.32 });
    noise(b, t + 0.033, { ft: 'bandpass', f: 1100, q: 1.1, dur: 0.13, vol: vel * 0.26 });
  },
  shaker(m, t, vel = 0.4) {
    noise(m.bus(0.1), t, { ft: 'bandpass', f: 6200, q: 1, a: 0.012, dur: 0.05, vol: vel * 0.09 });
  },
  snap(m, t, vel = 0.5) {
    const b = m.bus(0.25);
    noise(b, t, { ft: 'bandpass', f: 2300, q: 2.2, dur: 0.035, vol: vel * 0.4 });
    click(b, t, vel * 0.15, 4000, 0.004);
  },
  tick(m, t, vel = 0.4) {
    const b = m.bus(0.2);
    tone(b, t, { f: 2500, dur: 0.02, vol: vel * 0.12, a: 0.001 });
    noise(b, t, { ft: 'bandpass', f: 4200, q: 6, dur: 0.015, vol: vel * 0.12 });
  },
  rim(m, t, vel = 0.4) {
    const b = m.bus(0.2);
    tone(b, t, { type: 'triangle', f: 1700, dur: 0.03, vol: vel * 0.18 });
    noise(b, t, { ft: 'bandpass', f: 2600, q: 3, dur: 0.02, vol: vel * 0.14 });
  },
  taiko(m, t, vel = 0.8, f = 72) {
    const b = m.bus(0.35);
    thud(b, t, f * 1.5, f, 0.6, vel * 0.7);
    noise(b, t, { kind: 'brown', ft: 'lowpass', f: 700, dur: 0.14, vol: vel * 0.35 });
    click(b, t, vel * 0.12, 1500, 0.01);
  },
  tom(m, t, vel = 0.6, f = 110) {
    const b = m.bus(0.3);
    thud(b, t, f * 1.5, f, 0.35, vel * 0.55);
    noise(b, t, { ft: 'bandpass', f: f * 5, q: 1.5, dur: 0.06, vol: vel * 0.08 });
  },
  timp(m, t, n, vel = 0.7, dec = 1.4) {
    const b = m.bus(0.45);
    const f = mtof(n);
    [[1, 1], [1.5, 0.45], [1.98, 0.25], [2.44, 0.12]].forEach(([r, a]) => tone(b, t, { f: f * r, f2: f * r * 0.985, dur: dec * (1.1 - r * 0.2), vol: vel * 0.34 * a }));
    noise(b, t, { kind: 'brown', ft: 'lowpass', f: 450, dur: 0.12, vol: vel * 0.2 });
  },
  crash(m, t, vel = 0.6) {
    const b = m.bus(0.3);
    noise(b, t, { ft: 'highpass', f: 5000, dur: 1.6, vol: vel * 0.13 });
    noise(b, t, { ft: 'bandpass', f: 9000, q: 0.6, dur: 1.0, vol: vel * 0.07 });
  },
  swell(m, t, dur, vel = 0.5) {
    noiseSus(m.bus(0.4), t, { ft: 'highpass', f: 4500, a: dur * 0.95, hold: 0.01, r: 0.04, vol: vel * 0.1 });
  },
  boom(m, t, vel = 0.8) {
    const b = m.bus(0.55);
    thud(b, t, 62, 27, 1.6, vel * 0.75);
    noise(b, t, { kind: 'brown', ft: 'lowpass', f: 420, f2: 60, dur: 1.4, vol: vel * 0.4 });
  },
  pulse(m, t, vel = 0.6, f = 55) {
    const b = m.bus(0.15);
    thud(b, t, f, f * 0.62, 0.3, vel * 0.6);
    noise(b, t, { kind: 'brown', ft: 'lowpass', f: 200, dur: 0.16, vol: vel * 0.3 });
  },
};

/* helpers for composed parts */
/** [[step, note, durSteps, glideSemis?], ...] -> Map(step -> {n, d, g}) */
function seq(arr) {
  const mp = new Map();
  for (const [s, n, d, g] of arr) mp.set(s, { n: typeof n === 'string' ? n2m(n) : n, d, g: g || 0 });
  return mp;
}
const chords = (arr) => arr.map(ch);

/* ------------------------------------------------------------------ */
/* music: moods (composed generative pieces)                           */
/*   step(m, t, stepInBar, bar, cycle, stepDur) is called per 16th     */
/* ------------------------------------------------------------------ */

const H = (t, a = 0.007) => t + Math.random() * a;            // humanized timing (never early)
const V = (v, a = 0.12) => clamp(v * (1 + rnd(-a, a)), 0, 1);   // humanized velocity
/** move a note k diatonic steps inside a scale */
function dshift(n, k, root, scale) {
  const rel = n - root;
  const o = Math.floor(rel / 12);
  const pc = ((rel % 12) + 12) % 12;
  let i = scale.findIndex((x) => x >= pc);
  if (i < 0) i = 0;
  return deg(root, scale, o * scale.length + i + k);
}

const MOODS = {};

/* ---- loading: soft ambient shimmer ---- */
const LOAD_CH = chords(['C3 G3 D4 E4', 'A2 E3 B3 C4', 'F2 A3 C4 E4', 'G2 D3 A3 B3']);
const LOAD_B = ch('C2 A1 F1 G1');
const LOAD_PENT = ch('C5 D5 E5 G5 A5 C6 D6 E6');
MOODS.loading = {
  bpm: 70, spb: 16, bars: 8, gain: 1.3,
  setup(m) { m.useDelay(m.sd * 6, 0.45, 2600); },
  step(m, t, st, bar, cyc, d) {
    const ci = bar >> 1;
    if (st === 0 && bar % 2 === 0) {
      INS.pad(m, t, LOAD_CH[ci], d * 32 + 0.5, 0.55, { cut: 800, cut2: 1300, a: 2.2, r: 3, send: 0.8, sine: 0.5 });
      INS.bass(m, t, LOAD_B[ci], d * 32, 0.3, 'sub');
    }
    if (st % 2 === 0 && chance(0.12 + m.I * 0.1)) INS.bell(m, H(t), pick(LOAD_PENT), V(0.22), { dec: 2.2, send: 0.85, dly: 0.5, ratio: 3.5, index: 0.8 });
    if (m.I > 0.5 && st % 4 === 2) INS.harp(m, H(t), LOAD_CH[ci][(st >> 2) % 4] + 12, V(0.16), { dly: 0.3 });
  },
};

/* ---- menu: epic melancholic title theme (D minor) ---- */
const MENU_PAD = chords(['A3 D4 F4', 'Bb3 D4 F4', 'A3 C4 F4', 'G3 C4 E4', 'G3 Bb3 D4', 'F3 Bb3 D4', 'F3 A3 D4', 'E3 A3 C#4']);
const MENU_SUS = ch('E3 A3 D4');
const MENU_BASS = ch('D2 Bb1 F2 C2 G1 Bb1 D2 A1');
const MENU_MEL = seq([
  [0, 'A4', 8], [8, 'F4', 4], [12, 'E4', 4], [16, 'D4', 12], [28, 'F4', 4],
  [32, 'C5', 8], [40, 'A4', 4], [44, 'G4', 4], [48, 'G4', 12], [60, 'E4', 4],
  [64, 'D5', 8], [72, 'Bb4', 4], [76, 'A4', 4], [80, 'F4', 8], [88, 'G4', 4], [92, 'A4', 4],
  [96, 'A4', 6], [102, 'G4', 2], [104, 'F4', 4], [108, 'E4', 4], [112, 'E4', 8], [120, 'A4', 8],
]);
MOODS.menu = {
  bpm: 72, spb: 16, bars: 8,
  setup(m) { m.useDelay(m.sd * 3, 0.33, 2200); },
  step(m, t, st, bar, cyc, d) {
    const c = bar === 7 && st < 8 ? MENU_SUS : MENU_PAD[bar];
    const choirOn = cyc >= 2 || m.I > 0.6;
    if (st === 0 || (bar === 7 && st === 8)) {
      const len = bar === 7 ? d * 8 : d * 16;
      INS.pad(m, t, c, len + 0.3, 0.6, { cut: 1100 + m.I * 900, a: bar === 0 && cyc === 0 ? 1.5 : 0.45, r: 1.4, send: 0.6 });
      if (choirOn) INS.choir(m, t, c, len + 0.3, 0.6, { vowel: bar % 4 < 2 ? 'ah' : 'oo', a: 0.8, r: 1.6 });
    }
    if (st === 0) {
      INS.bass(m, t, MENU_BASS[bar], d * 16, 0.45, 'sub');
      if (cyc >= 1) INS.pad(m, t, [MENU_BASS[bar] + 12], d * 16, 0.45, { cut: 700, a: 0.5, r: 1.2, send: 0.4, sine: 0 });
    }
    // harp arpeggio in 8ths
    if (st % 2 === 0) {
      const tones = [MENU_BASS[bar] + 12, c[0], c[1], c[2], c[0] + 12, c[1] + 12, c[2] + 12];
      const pat = cyc % 2 ? [0, 2, 4, 6, 5, 3, 4, 2] : [0, 1, 2, 3, 4, 5, 6, 4];
      INS.harp(m, H(t), tones[pat[st >> 1]], V(st === 0 ? 0.42 : 0.32), { dly: 0.25, send: 0.5 });
    }
    // melody from the second cycle on, re-orchestrated each pass
    const mel = MENU_MEL.get(bar * 16 + st);
    if (mel && cyc >= 1) {
      const variant = cyc % 3;
      const n = mel.n + (variant === 2 ? 12 : 0);
      INS.piano(m, H(t, 0.01), n, V(0.5), { dur: mel.d * d, dly: 0.2, send: 0.4 });
      if (variant === 2) INS.lead(m, t, n, mel.d * d, 0.5, { type: 'sawtooth', det: 6, cut: 2200, a: 0.12, r: 0.5, vib: 0.008, level: 0.09, send: 0.6 });
      if (variant === 0) INS.lead(m, t, mel.n, mel.d * d, 0.45, { type: 'triangle', sine: 0.5, cut: 2500, a: 0.08, r: 0.4, vib: 0.01, level: 0.12, send: 0.6, breath: 0.02 });
      if (mel.d >= 8 && chance(0.3)) INS.piano(m, t + d * (mel.d - 2), dshift(n, pick([1, -1]), 62, SCALES.minor), V(0.3), { dur: d * 2 });
    }
    // cinematic percussion
    if ((cyc >= 2 || m.I > 0.5) && st === 0 && (bar === 0 || bar === 4)) DR.timp(m, t, 38, 0.7, 1.8);
    if (cyc >= 1 && bar === 7 && st >= 8) DR.timp(m, t, 33, 0.18 + 0.06 * (st - 8), 0.5);
    if (cyc >= 1 && bar === 7 && st === 0) DR.swell(m, t, d * 16, 0.6);
    if (cyc >= 2 && bar === 0 && st === 0) DR.crash(m, t, 0.4);
    if (m.I > 0.7 && st % 4 === 0) DR.taiko(m, t, st === 0 ? 0.5 : 0.3, 64);
  },
};

/* ---- family: warm music box + ukulele bounce (C major) ---- */
const FAM_UKE = { C: ch('G4 C4 E4 C5'), Am: ch('A4 C4 E4 A4'), F: ch('A4 C4 F4 A4'), G: ch('G4 D4 G4 B4'), Em: ch('G4 E4 G4 B4') };
const FAM_PROG = [['C'], ['Am'], ['F'], ['G'], ['C'], ['Em'], ['F', 'G'], ['C']];
const FAM_ROOT = { C: 36, Am: 45, F: 41, G: 43, Em: 40 };
const FAM_MEL = seq([
  [0, 'E5', 4], [4, 'G5', 4], [8, 'C6', 4], [12, 'G5', 4], [16, 'A5', 4], [20, 'G5', 2], [22, 'E5', 2], [24, 'C5', 8],
  [32, 'F5', 4], [36, 'A5', 4], [40, 'C6', 6], [46, 'A5', 2], [48, 'G5', 6], [54, 'F5', 2], [56, 'E5', 4], [60, 'D5', 4],
  [64, 'E5', 4], [68, 'G5', 4], [72, 'C6', 4], [76, 'E6', 4], [80, 'D6', 4], [84, 'B5', 4], [88, 'G5', 6], [94, 'E5', 2],
  [96, 'F5', 4], [100, 'A5', 4], [104, 'G5', 4], [108, 'B5', 4], [112, 'C6', 8], [124, 'G5', 4],
]);
const FAM_STRUM = { 0: 1, 4: 1, 6: -1, 10: -1, 12: 1, 14: -1 };
MOODS.family = {
  bpm: 112, spb: 16, bars: 8, swing: 0.14,
  setup(m) { m.useDelay(m.sd * 3, 0.25, 3000); },
  step(m, t, st, bar, cyc, d) {
    const prog = FAM_PROG[bar];
    const cn = prog.length > 1 && st >= 8 ? prog[1] : prog[0];
    const strum = FAM_STRUM[st];
    if (strum) {
      const ns = strum > 0 ? FAM_UKE[cn] : [...FAM_UKE[cn]].reverse();
      const acc = (st === 0 ? 0.6 : st === 12 ? 0.5 : 0.38) * (strum > 0 ? 1 : 0.8);
      ns.forEach((n, i) => INS.uke(m, t + i * 0.011 + rnd(0, 0.004), n, V(acc)));
    }
    const r = FAM_ROOT[cn];
    if (st === 0 || (st === 8 && prog.length > 1)) INS.bass(m, t, r, d * 6, V(0.6), 'warm');
    else if (st === 8) INS.bass(m, t, r + 7, d * 6, V(0.55), 'warm');
    else if (st === 14 && chance(0.5)) {
      const nx = FAM_ROOT[FAM_PROG[(bar + 1) % 8][0]];
      if (nx !== r) INS.bass(m, t, nx - 1, d * 2, 0.45, 'warm');
    }
    const mel = FAM_MEL.get(bar * 16 + st);
    if (mel) {
      if (cyc % 2 === 0) {
        INS.mbox(m, H(t, 0.004), mel.n, V(0.55), { dec: 1.2, dly: 0.15 });
      } else {
        INS.lead(m, H(t, 0.004), mel.n, mel.d * d * 0.9, V(0.5), { type: 'sine', sine: 0, cut: 4000, a: 0.02, r: 0.08, vib: 0.015, vibDelay: 0.1, level: 0.13, send: 0.3 });
        INS.mbox(m, t, dshift(mel.n, -2, 60, SCALES.major), V(0.35), { dec: 1.0, dly: 0.15 });
      }
    }
    if (st === 0 || st === 8) DR.kick(m, t, 0.45, { f0: 120, dec: 0.25, ck: 0.2 });
    if (st === 4 || st === 12) DR.snap(m, H(t), V(0.55));
    if (st % 2 === 0) DR.shaker(m, H(t, 0.005), V(st % 4 === 2 ? 0.6 : 0.35));
    if (m.I > 0.6 && st % 4 === 2) DR.hat(m, t, 0.3);
    if (bar === 7 && st === 12 && cyc % 2 === 0) [84, 88, 91, 96].forEach((n, i) => INS.bell(m, t + i * d * 0.5, n, 0.25, { dec: 1 }));
  },
};

/* ---- panic: fast urgent percussion + staccato strings (C harmonic minor) ---- */
const PAN_CH = chords(['C4 Eb4 G4', 'C4 Eb4 Ab4', 'C4 F4 Ab4', 'B3 D4 G4']);
const PAN_ROOT = ch('C2 Ab1 F1 G1');
const PAN_MEL = seq([
  [0, 'G5', 2], [2, 'G5', 2], [4, 'Ab5', 4], [8, 'G5', 2], [10, 'F5', 2], [12, 'Eb5', 4],
  [16, 'C6', 4], [20, 'Bb5', 2], [22, 'Ab5', 2], [24, 'G5', 8],
  [32, 'F5', 2], [34, 'Ab5', 2], [36, 'C6', 4], [40, 'Bb5', 4], [44, 'Ab5', 4],
  [48, 'G5', 4], [52, 'B5', 4], [56, 'D6', 6], [62, 'B5', 2],
]);
const PAN_TAIKO = [0, 3, 6, 8, 11, 14];
MOODS.panic = {
  bpm: 160, spb: 16, bars: 4,
  step(m, t, st, bar, cyc, d) {
    const c = PAN_CH[bar], r = PAN_ROOT[bar];
    const pat = [0, 2, 1, 2];
    INS.stacc(m, H(t, 0.004), [c[pat[st % 4]] + (bar % 2 && st >= 8 ? 12 : 0)], V(st % 4 === 0 ? 0.75 : 0.45), { dur: 0.09 });
    if (st % 2 === 0) INS.bass(m, t, r + (st % 4 === 2 ? 12 : 0), d * 1.6, V(0.6), 'synth');
    if (PAN_TAIKO.includes(st)) DR.taiko(m, t, V(st === 0 ? 0.85 : 0.55), st === 0 ? 70 : 88);
    if (st === 4 || st === 12) DR.snare(m, H(t, 0.003), V(0.6));
    DR.hat(m, H(t, 0.003), V(st % 2 ? 0.22 : 0.42));
    if (bar === 3 && st >= 8) DR.snare(m, t, 0.2 + 0.06 * (st - 8), { dec: 0.08 });
    if (bar === 0 && st === 0) DR.crash(m, t, 0.5);
    if (st === 0 || st === 10) INS.brass(m, t, [r + 24, ...c], d * (st === 0 ? 3 : 2), V(0.7), { stab: true, cut: 3000 });
    const mel = PAN_MEL.get(bar * 16 + st);
    if (mel && (cyc % 2 === 1 || m.I > 0.6)) INS.lead(m, t, mel.n, mel.d * d, V(0.6), { type: 'square', cut: 2600, det: 5, a: 0.01, r: 0.08, vib: 0.006, level: 0.06, send: 0.3 });
  },
};

/* ---- lonely: sparse piano + soft pad (A minor) ---- */
const LON_LH = [['A2', 'E3 B3 C4'], ['F2', 'C3 E3 A3'], ['C3', 'G3 C4 E4'], ['B2', 'G3 B3 D4'], ['A2', 'E3 B3 C4'], ['F2', 'C3 E3 A3'], ['D3', 'F3 A3 C4'], ['E2', 'A3 B3 E4']]
  .map(([b, c]) => ({ b: n2m(b), c: ch(c) }));
const LON_E = ch('G#3 B3 E4');
const LON_MEL = seq([
  [8, 'E5', 6], [14, 'D5', 2], [16, 'C5', 8], [24, 'A4', 8],
  [72, 'E5', 6], [78, 'D5', 2], [80, 'C5', 8], [88, 'E5', 4], [92, 'D5', 4], [96, 'C5', 8], [104, 'A4', 8], [112, 'B4', 8], [120, 'G#4', 8],
]);
const LON_PC = [9, 0, 2, 4, 7];
MOODS.lonely = {
  bpm: 60, spb: 16, bars: 8, gain: 2.8,
  setup(m) { m.st.last = 76; },
  step(m, t, st, bar, cyc, d) {
    const L = LON_LH[bar];
    const c = bar === 7 && st >= 8 ? LON_E : L.c;
    if (st === 0) {
      INS.piano(m, H(t), L.b, V(0.42), { dur: d * 16, send: 0.45 });
      INS.pad(m, t, L.c, d * (bar === 7 ? 8 : 16) + 0.5, 0.28, { cut: 800, a: 2, r: 2.5, send: 0.7, sine: 0.6 });
      if (m.I > 0.5) INS.lead(m, t, L.b + 12, d * 16, 0.35, { type: 'sawtooth', cut: 900, a: 0.5, r: 0.8, vib: 0.006, level: 0.1, send: 0.5 });
    }
    if (bar === 7 && st === 8) INS.pad(m, t, LON_E, d * 8 + 0.5, 0.28, { cut: 800, a: 0.8, r: 2.5, send: 0.7, sine: 0.6 });
    if (st === 4 && chance(0.85)) INS.piano(m, H(t, 0.02), c[0], V(0.3), { dur: d * 8 });
    if (st === 6 && chance(0.6)) INS.piano(m, H(t, 0.02), c[1], V(0.27), { dur: d * 6 });
    if (st === 8 && chance(0.7)) INS.piano(m, H(t, 0.02), c[2], V(0.27), { dur: d * 8 });
    if (st === 12 && chance(0.4)) INS.piano(m, H(t, 0.02), c[1], V(0.23), { dur: d * 4 });
    const mel = LON_MEL.get(bar * 16 + st);
    if (mel && !(cyc % 2 === 1 && chance(0.25))) {
      const n = mel.n + (cyc % 3 === 2 ? 12 : 0);
      INS.piano(m, H(t, 0.015), n, V(0.42), { dur: mel.d * d, send: 0.5 });
      m.st.last = mel.n;
    }
    if ((bar === 2 || bar === 3) && (st === 4 || st === 10) && chance(0.65)) {
      const cand = [];
      for (let x = 67; x <= 81; x++) {
        const pc = x % 12;
        if (!LON_PC.includes(pc) || x === m.st.last || Math.abs(x - m.st.last) > 5) continue;
        cand.push(x);
        if (c.some((y) => y % 12 === pc)) cand.push(x, x);
      }
      if (cand.length) {
        const nn = pick(cand);
        m.st.last = nn;
        INS.piano(m, H(t, 0.02), nn, V(0.36), { dur: d * 6, send: 0.5 });
      }
    }
    if (st === 12 && bar % 4 === 3 && chance(0.5)) INS.bell(m, t, pick([88, 91, 93]), 0.12, { dec: 3, send: 0.9 });
  },
};

/* ---- firefighter: goofy confident brass funk (F mixolydian) ---- */
const FF_PROG = ['F', 'F', 'Bb', 'Bb', 'F', 'F', 'C', 'Bb'];
const FF_ROOT = { F: 41, Bb: 46, C: 36 };
const FF_STAB = { F: ch('C4 Eb4 A4'), Bb: ch('D4 F4 Ab4'), C: ch('E4 G4 Bb4') };
const FF_BASS = [[0, 0, 2], [3, 12, 1], [6, 0, 1], [7, 10, 1], [8, 12, 2], [10, 0, 1], [11, 7, 1], [14, 10, 1]];
const FF_LEAD = seq([
  [0, 'F4', 2], [2, 'Ab4', 1], [3, 'A4', 3], [6, 'C5', 2], [8, 'F5', 4], [12, 'Eb5', 2], [14, 'C5', 2],
  [16, 'D5', 4], [22, 'C5', 2], [24, 'A4', 6],
  [32, 'F4', 2], [34, 'Ab4', 2], [36, 'Bb4', 4], [40, 'D5', 2], [42, 'F5', 4], [46, 'D5', 2],
  [48, 'Ab4', 6], [56, 'F4', 8],
  [64, 'F4', 2], [66, 'Ab4', 1], [67, 'A4', 3], [70, 'C5', 2], [72, 'F5', 4], [76, 'Eb5', 2], [78, 'C5', 2],
  [80, 'D5', 2], [82, 'F5', 2], [84, 'G5', 4], [88, 'F5', 2], [90, 'D5', 2], [92, 'C5', 4],
  [96, 'E5', 4], [100, 'G5', 2], [102, 'Bb5', 6], [108, 'G5', 4],
  [112, 'F5', 2], [114, 'D5', 2], [116, 'Bb4', 4], [120, 'C5', 8, -7],
]);
MOODS.firefighter = {
  bpm: 100, spb: 16, bars: 8, swing: 0.08,
  step(m, t, st, bar, cyc, d) {
    const cn = FF_PROG[bar], r = FF_ROOT[cn];
    for (const [s, off, len] of FF_BASS) if (s === st) INS.bass(m, H(t, 0.004), r + off, d * len * 0.9, V(s % 4 === 0 ? 0.85 : 0.6), 'funk');
    if (st === 15) {
      const nx = FF_ROOT[FF_PROG[(bar + 1) % 8]];
      INS.bass(m, t, nx - 1 + (nx - 1 < r ? 12 : 0), d * 0.9, 0.55, 'funk');
    }
    if (st === 0 || st === 7 || st === 10) DR.kick(m, t, V(0.75));
    if (st === 4 || st === 12) DR.snare(m, H(t, 0.004), V(0.65));
    if ((st === 9 || st === 15) && chance(0.5)) DR.snare(m, H(t), 0.15, { dec: 0.06 });
    DR.hat(m, H(t, 0.004), V(st % 4 === 0 ? 0.5 : st % 2 === 0 ? 0.38 : 0.2), st === 14);
    const stabs = bar % 2 === 0 ? [2, 10] : [6, 13];
    if (stabs.includes(st)) INS.brass(m, t, FF_STAB[cn], d * 1.5, V(0.75), { stab: true, cut: 3200, send: 0.2 });
    if (m.I > 0.5 && st % 4 === 1) INS.pluck(m, H(t), FF_STAB[cn][1] + 12, V(0.4), { type: 'square', cut: 2200, dec: 0.08, level: 0.07 });
    const mel = FF_LEAD.get(bar * 16 + st);
    if (mel) {
      INS.lead(m, t, mel.n, mel.d * d, V(0.7), { type: 'sawtooth', det: 5, cut: 1800, q: 2, a: 0.02, r: 0.1, scoop: 1.5, vib: 0.012, vibDelay: 0.15, level: 0.085, glide: mel.g, send: 0.25 });
      if (cyc % 2 === 1) INS.lead(m, t, mel.n - 12, mel.d * d, V(0.6), { type: 'square', cut: 900, a: 0.02, r: 0.1, scoop: 1, vib: 0.01, level: 0.06, glide: mel.g, send: 0.2 });
    }
  },
};

/* ---- training: upbeat pumping gym beat (E minor) ---- */
const TR_CH = chords(['G3 B3 E4', 'G3 C4 E4', 'G3 B3 D4', 'F#3 A3 D4']);
const TR_ROOT = ch('E2 C2 G2 D2');
const TR_LEAD = seq([
  [0, 'E5', 2], [2, 'G5', 2], [4, 'A5', 2], [6, 'B5', 4], [10, 'A5', 2], [12, 'G5', 2], [14, 'E5', 2],
  [16, 'E5', 2], [18, 'G5', 2], [20, 'A5', 2], [22, 'G5', 4], [26, 'E5', 2], [28, 'D5', 4],
  [32, 'D5', 2], [34, 'E5', 2], [36, 'G5', 4], [40, 'B5', 4], [44, 'A5', 2], [46, 'G5', 2],
  [48, 'F#5', 4], [52, 'A5', 2], [54, 'B5', 2], [56, 'A5', 4], [60, 'F#5', 4],
]);
MOODS.training = {
  bpm: 126, spb: 16, bars: 4,
  setup(m) { m.useDelay(m.sd * 3, 0.3, 3000); },
  step(m, t, st, bar, cyc, d) {
    const c = TR_CH[bar], r = TR_ROOT[bar];
    if (st % 4 === 0) DR.kick(m, t, V(0.85, 0.05), { f0: 160, f1: 48, dec: 0.28 });
    if (st === 4 || st === 12) DR.clap(m, H(t, 0.004), V(0.6));
    if (st % 4 === 2) DR.hat(m, t, V(0.5), true);
    if (m.I > 0.35 && st % 2 === 1) DR.hat(m, H(t, 0.003), V(0.25));
    if (st % 4 === 2) INS.bass(m, t, r, d * 1.8, V(0.7), 'synth');
    if (m.I > 0.6 && st % 4 === 3) INS.bass(m, t, r + 12, d * 0.8, 0.4, 'synth');
    if (st % 4 === 0) INS.pad(m, t + d * 0.5, c, d * 3, 0.75, { cut: 2600, a: d * 1.4, r: 0.06, send: 0.25, sine: 0, det: 12 });
    const mel = TR_LEAD.get(bar * 16 + st);
    if (mel && (cyc % 2 === 1 || m.I > 0.7)) INS.lead(m, t, mel.n, mel.d * d, V(0.7), { type: 'square', det: 6, cut: 3200, a: 0.005, r: 0.06, vib: 0.005, level: 0.055, send: 0.2, dly: 0.2 });
    if (bar === 3 && st === 0 && cyc % 2 === 0) DR.swell(m, t, d * 16, 0.6);
    if (bar === 0 && st === 0 && cyc > 0) DR.crash(m, t, 0.45);
  },
};

/* ---- explore: mysterious liquid ambient (D dorian) ---- */
const EX_CH = chords(['F3 A3 C4 E4', 'F3 A3 B3 E4', 'G3 A3 B3 D4', 'G3 A3 D4 E4']);
const EX_ROOT = ch('D2 F2 E2 A1');
const EX_RHY = [0, 3, 6, 8, 11, 14];
const EX_PAT = [0, 2, 1, 3, 2, 4, 3, 5, 4, 2];
const EX_DROPS = ch('D6 E6 F6 A6 C7');
MOODS.explore = {
  bpm: 84, spb: 16, bars: 8,
  setup(m) { m.useDelay(m.sd * 3, 0.42, 2400); m.st.ai = 0; m.st.md = 7; },
  step(m, t, st, bar, cyc, d) {
    const ci = bar >> 1;
    const c = EX_CH[ci], r = EX_ROOT[ci];
    if (st === 0 && bar % 2 === 0) {
      INS.pad(m, t, c, d * 32 + 0.4, 0.5, { cut: 700, cut2: 1400, a: 2, r: 2.5, send: 0.75, sine: 0.4 });
      INS.bass(m, t, r, d * 32, 0.4, 'sub');
    }
    if (st === 0 || st === 8) DR.pulse(m, t, 0.5, 52);
    if (st === 2 || st === 10) DR.pulse(m, t, 0.3, 48);
    if (EX_RHY.includes(st)) {
      const tones = [c[0] + 12, c[1] + 12, c[2] + 12, c[3] + 12, c[1] + 24, c[2] + 24];
      INS.bell(m, H(t), tones[EX_PAT[m.st.ai++ % EX_PAT.length]], V(st === 0 ? 0.28 : 0.22), { dec: 1.2, ratio: 2, index: 0.9, send: 0.5, dly: 0.45 });
    }
    if (st % 2 === 1 && chance(0.05)) INS.bell(m, t, pick(EX_DROPS), 0.12, { dec: 0.6, ratio: 1.5, index: 2.5, send: 0.9, dly: 0.6 });
    if ((cyc % 2 === 1 || m.I > 0.6) && (st === 0 || st === 6 || st === 10) && chance(0.55)) {
      m.st.md = clamp(m.st.md + pick([-2, -1, -1, 1, 1, 2, 0]), 4, 11);
      const n = deg(62, SCALES.dorian, m.st.md);
      INS.lead(m, t, n, d * rndi(4, 8), 0.45, { type: 'sine', cut: 2400, a: 0.12, r: 0.6, vib: 0.012, vibDelay: 0.3, level: 0.12, send: 0.6, dly: 0.4, breath: 0.015 });
    }
    if (m.I > 0.55 && st % 2 === 0) DR.shaker(m, H(t), V(st % 4 === 0 ? 0.4 : 0.25));
    if (m.I > 0.55 && st === 12) DR.rim(m, t, 0.3);
    if (m.I > 0.8 && (st === 6 || st === 14)) DR.tom(m, t, 0.35, 95);
  },
};

/* ---- danger: tense drones + dissonant swells ---- */
const DG_CL = chords(['C3 Db3 G3 C4', 'B2 C3 F#3 B3', 'C3 Eb3 Gb3 A3', 'Db3 C4 G4 Ab4']);
const DG_HI = ch('C6 Db6');
const DG_STING = ch('C2 Gb2 C3 Db3');
MOODS.danger = {
  bpm: 90, spb: 16, bars: 8, gain: 1.4,
  setup(m) {
    const t = m.t0;
    const g = G(0);
    mr(m, g, 0.3);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09, t + 3);
    const fl = F('lowpass', 220, 2, g);
    const l = O('sine', 0.07);
    l.connect(G(120, fl.frequency));
    const a = O('sawtooth', mtof(24), fl);
    const b = O('sawtooth', mtof(36), fl);
    b.detune.value = 7;
    const c = O('sine', mtof(42), G(0.25, g));
    for (const s of [l, a, b, c]) { s.start(t); m.persist.push(s); }
  },
  step(m, t, st, bar, cyc, d) {
    if (st === 0 && bar % 2 === 0) INS.pad(m, t, DG_CL[(bar >> 1) % 4], d * 28, 0.55 + m.I * 0.25, { cut: 500, cut2: 2200, a: d * 26, r: 0.25, send: 0.6, det: 14, sine: 0 });
    if (st === 0 && bar % 4 === 0) DR.boom(m, t, 0.7);
    if (m.I > 0.3 && st % 4 === 0) DR.tick(m, t, V(st === 0 ? 0.5 : 0.3));
    if (m.I > 0.5 && (st === 0 || st === 3 || st === 8 || st === 11)) DR.pulse(m, t, st % 8 === 3 ? 0.35 : 0.55, 50);
    if (m.I > 0.75 && (st === 0 || st === 6 || st === 10)) DR.taiko(m, t, V(0.5), 62);
    if (st === 0 && bar % 4 === 2) INS.pad(m, t, DG_HI, d * 32, 0.25 + 0.2 * m.I, { type: 'triangle', cut: 5000, a: 2, r: 2, send: 0.7, tremRate: 11, det: 5, sine: 0 });
    if (m.I > 0.6 && st === 8 && bar % 4 === 3) INS.brass(m, t, DG_STING, d * 6, 0.7, { cut: 1200, a: 0.05, r: 0.6, send: 0.5 });
  },
};

/* ---- boss1 / boss2: driving percussion, ostinato bass, brass (E minor / phrygian) ---- */
const BS_PROG = ['Em', 'Em', 'C', 'D', 'Em', 'F', 'D', 'B'];
const BS_ROOT = { Em: 40, C: 36, D: 38, F: 41, B: 35 };
const BS_STAB = { Em: ch('E3 B3 E4 G4'), C: ch('E3 C4 E4 G4'), D: ch('D3 A3 D4 F#4'), F: ch('F3 C4 F4 A4'), B: ch('D#3 B3 D#4 F#4') };
const BS_UP = { Em: ch('E4 G4 B4'), C: ch('E4 G4 C5'), D: ch('D4 F#4 A4'), F: ch('F4 A4 C5'), B: ch('D#4 F#4 B4') };
const BS_THEME = seq([
  [0, 'E4', 6], [6, 'G4', 2], [8, 'B4', 6], [14, 'A4', 2], [16, 'G4', 4], [20, 'F#4', 4], [24, 'E4', 8],
  [32, 'E4', 4], [36, 'G4', 4], [40, 'C5', 6], [46, 'B4', 2], [48, 'A4', 6], [54, 'F#4', 2], [56, 'D4', 8],
  [64, 'E4', 6], [70, 'G4', 2], [72, 'B4', 6], [78, 'C5', 2], [80, 'C5', 6], [86, 'A4', 2], [88, 'F4', 8],
  [96, 'F#4', 4], [100, 'A4', 4], [104, 'D5', 8], [112, 'D#5', 4], [116, 'F#5', 4], [120, 'B4', 8],
]);
const GALLOP = [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15];
const TOMS = [160, 140, 120, 110, 95, 85, 75, 70];
function bossMood(heavy) {
  return {
    bpm: heavy ? 158 : 140, spb: 16, bars: 8,
    step(m, t, st, bar, cyc, d) {
      const cn = BS_PROG[bar], r = BS_ROOT[cn];
      if (GALLOP.includes(st)) {
        const off = st === 8 ? 12 : st === 14 ? (cn === 'Em' ? 1 : 7) : 0;
        INS.bass(m, t, r + off, d * (st % 4 === 0 ? 1.6 : 0.9), V(st % 4 === 0 ? 0.85 : 0.6), 'drive');
      }
      if (st === 0 || st === 8 || st === 10 || (heavy && (st === 3 || st === 11 || st === 14))) DR.kick(m, t, V(0.9), { f0: 140, f1: 42, dec: 0.3 });
      if (st === 4 || st === 12) DR.snare(m, H(t, 0.003), V(0.8));
      if (st === 0 || st === 6 || st === 8 || st === 14) DR.taiko(m, t, V(st === 0 ? 0.8 : 0.55), st === 0 ? 66 : 80);
      if (heavy || st % 2 === 0) DR.hat(m, H(t, 0.003), V(st % 2 ? 0.22 : 0.4));
      if (st === 0 && (bar === 0 || (heavy && bar % 2 === 0))) DR.crash(m, t, 0.55);
      if (bar === 7 && st >= 8) DR.tom(m, t, V(0.5 + 0.04 * (st - 8)), TOMS[st - 8]);
      if (st === 0 || st === 6 || st === 12 || (heavy && st === 14)) INS.brass(m, t, BS_STAB[cn], d * (st === 0 ? 3 : 1.5), V(0.8), { stab: true, cut: 3500, send: 0.25 });
      if ((m.I > 0.45 || heavy) && st % 2 === 1) INS.stacc(m, t, [BS_UP[cn][(st >> 1) % 3] + 12], V(0.45), { dur: 0.07 });
      if (heavy && m.I > 0.75 && st % 4 === 2) DR.taiko(m, t, V(0.35), 96);
      if (heavy && st === 0) INS.choir(m, t, BS_UP[cn], d * 16 + 0.2, 0.95, { vowel: bar % 2 ? 'oo' : 'ah', a: 0.3, r: 0.6, send: 0.6, voices: 1 });
      const mel = BS_THEME.get(bar * 16 + st);
      if (mel && (cyc >= 1 || heavy)) {
        INS.brass(m, t, [mel.n], mel.d * d, V(0.8), { cut: 3000, a: 0.03, r: 0.15, send: 0.35 });
        if (heavy || cyc % 2 === 0) INS.brass(m, t, [mel.n + 12], mel.d * d, V(0.6), { cut: 2500, a: 0.03, r: 0.15, send: 0.35 });
      }
    },
  };
}
MOODS.boss1 = bossMood(false);
MOODS.boss2 = bossMood(true);

/* ---- victory: fanfare, then a calm loop (C major) ---- */
const VIC_FAN = seq([
  [0, 'G4', 2], [2, 'C5', 2], [4, 'E5', 2], [6, 'G5', 10],
  [16, 'A5', 6], [22, 'G5', 2], [24, 'F5', 4], [28, 'A5', 4],
  [32, 'G5', 6], [38, 'E5', 2], [40, 'D5', 4], [44, 'G5', 4],
  [48, 'C6', 16],
]);
const VIC_FAN_CH = chords(['C4 E4 G4', 'C4 F4 A4', 'B3 D4 G4', 'C4 E4 G4 C5']);
const VIC_FAN_B = ch('C2 F2 G2 C2');
const VIC_CH = chords(['E3 G3 C4', 'D3 G3 B3', 'E3 A3 C4', 'F3 A3 C4', 'E3 G3 C4', 'D3 G3 B3', 'F3 A3 C4', 'D3 G3 C4']);
const VIC_G = ch('D3 G3 B3');
const VIC_B = ch('C2 B1 A1 F1 C2 B1 F1 G1');
const VIC_MEL = seq([
  [0, 'E5', 8], [8, 'D5', 4], [12, 'C5', 4], [16, 'D5', 12], [28, 'G4', 4],
  [32, 'C5', 8], [40, 'B4', 4], [44, 'A4', 4], [48, 'A4', 8], [56, 'C5', 8],
  [64, 'E5', 8], [72, 'G5', 8], [80, 'D5', 8], [88, 'B4', 8],
  [96, 'C5', 8], [104, 'A5', 8], [112, 'G5', 12], [124, 'F5', 4],
]);
const VIC_SPARK = [84, 88, 91, 96];
MOODS.victory = {
  bpm: 108, spb: 16, bars: 8, fastIn: true,
  setup(m) { m.useDelay(m.sd * 3, 0.3, 2500); },
  step(m, t, st, bar, cyc, d) {
    const ab = Math.floor(m.s / 16);
    if (ab < 4) {
      const mel = VIC_FAN.get(ab * 16 + st);
      if (mel) {
        INS.brass(m, t, [mel.n], mel.d * d, V(0.85), { cut: 3500, a: 0.02, r: 0.3, send: 0.4 });
        INS.brass(m, t, [mel.n - 12], mel.d * d, V(0.6), { cut: 2200, a: 0.02, r: 0.3, send: 0.4 });
      }
      if (st === 0) {
        INS.brass(m, t, VIC_FAN_CH[ab], d * (ab === 3 ? 16 : 6), V(0.7), { cut: 2600, a: 0.03, r: ab === 3 ? 1.2 : 0.3, send: 0.45 });
        INS.bass(m, t, VIC_FAN_B[ab], d * (ab === 3 ? 16 : 8), 0.6, 'sub');
        DR.timp(m, t, VIC_FAN_B[ab], 0.75);
        if (ab === 0 || ab === 3) { DR.crash(m, t, 0.6); DR.taiko(m, t, 0.7, 70); }
      }
      if (ab === 1 && (st === 8 || st === 12)) DR.snare(m, t, 0.4);
      if (ab === 2 && st === 0) DR.swell(m, t, d * 16, 0.5);
      if (ab === 2 && st >= 8) DR.timp(m, t, 43, 0.25 + 0.05 * (st - 8), 0.4);
      if (ab === 3 && st === 0) VIC_SPARK.forEach((n, i) => INS.bell(m, t + i * d, n, 0.3, { dec: 1.5 }));
      return;
    }
    const cb = (ab - 4) % 8;
    const c = VIC_CH[cb];
    if (st === 0) {
      INS.pad(m, t, c, d * (cb === 7 ? 8 : 16) + 0.4, 0.45, { cut: 1200, a: ab === 4 ? 1.5 : 0.6, r: 1.5, send: 0.6, sine: 0.5 });
      INS.bass(m, t, VIC_B[cb], d * 16, 0.4, 'sub');
    }
    if (cb === 7 && st === 8) INS.pad(m, t, VIC_G, d * 8 + 0.4, 0.45, { cut: 1200, a: 0.3, r: 1.5, send: 0.6, sine: 0.5 });
    if (st % 2 === 0) {
      const cc = cb === 7 && st >= 8 ? VIC_G : c;
      const tones = [VIC_B[cb] + 24, cc[0] + 12, cc[1] + 12, cc[2] + 12, cc[0] + 24];
      INS.harp(m, H(t), tones[[0, 1, 2, 3, 4, 3, 2, 1][st >> 1]], V(0.26), { dly: 0.2 });
    }
    const mel = VIC_MEL.get(cb * 16 + st);
    if (mel) INS.lead(m, H(t), mel.n, mel.d * d, V(0.5), { type: 'triangle', sine: 0.6, cut: 2600, a: 0.07, r: 0.4, vib: 0.01, level: 0.13, send: 0.55, dly: 0.2, breath: 0.015 });
  },
};

/* ---- nurse: sweet gentle lullaby in 3/4 (G major) ---- */
const NU_PROG = [['G'], ['D/F#'], ['Em'], ['C'], ['G'], ['Em'], ['Am', 'D'], ['G']];
const NU_CH = { G: ch('G3 B3 D4'), 'D/F#': ch('F#3 A3 D4'), Em: ch('G3 B3 E4'), C: ch('G3 C4 E4'), Am: ch('A3 C4 E4'), D: ch('F#3 A3 D4') };
const NU_B = { G: 43, 'D/F#': 42, Em: 40, C: 36, Am: 45, D: 38 };
const NU_MEL = seq([
  [0, 'B4', 4], [4, 'A4', 2], [6, 'B4', 2], [8, 'D5', 4], [12, 'A4', 8], [20, 'F#4', 4],
  [24, 'G4', 4], [28, 'B4', 4], [32, 'E5', 4], [36, 'E5', 6], [42, 'D5', 2], [44, 'C5', 4],
  [48, 'B4', 4], [52, 'D5', 4], [56, 'G5', 4], [60, 'G5', 6], [66, 'F#5', 2], [68, 'E5', 4],
  [72, 'C5', 4], [76, 'A4', 4], [80, 'D5', 4], [84, 'B4', 12],
]);
const NU_BELLS = [86, 91, 93, 98];
MOODS.nurse = {
  bpm: 84, spb: 12, bars: 8, gain: 1.25,
  setup(m) { m.useDelay(m.sd * 2, 0.3, 2600); },
  step(m, t, st, bar, cyc, d) {
    const prog = NU_PROG[bar];
    const cn = prog.length > 1 && st >= 8 ? prog[1] : prog[0];
    const c = NU_CH[cn], b = NU_B[cn];
    if (st === 0) {
      INS.pad(m, t, NU_CH[prog[0]], d * 12 + 0.3, 0.3, { cut: 900, a: 0.8, r: 1.5, send: 0.7, type: 'triangle', sine: 0.6 });
      INS.bass(m, t, NU_B[prog[0]], d * 10, 0.32, 'sub');
    }
    if (st === 8 && prog.length > 1) INS.bass(m, t, b, d * 4, 0.3, 'sub');
    if (st % 2 === 0) {
      const tones = [b + 12, c[1], c[2], c[0] + 12, c[2], c[1]];
      INS.harp(m, H(t, 0.01), tones[st >> 1], V(st === 0 ? 0.3 : 0.22), { dec: 1.6, send: 0.5, cut: 2500 });
    }
    const mel = NU_MEL.get(bar * 12 + st);
    if (mel) {
      if (cyc % 2 === 0) INS.mbox(m, H(t, 0.008), mel.n + 12, V(0.5), { dec: 1.6, dly: 0.3 });
      else {
        INS.lead(m, H(t), mel.n, mel.d * d, V(0.5), { type: 'sine', cut: 2400, a: 0.06, r: 0.35, vib: 0.012, level: 0.17, send: 0.55, breath: 0.02 });
        INS.mbox(m, t, mel.n + 24, 0.2, { dec: 1, dly: 0.4 });
      }
    }
    if (st === 6 && chance(0.15)) INS.bell(m, t, pick(NU_BELLS), 0.1, { dec: 1.5, send: 0.9 });
    if (m.I > 0.6 && mel && cyc % 2 === 0) INS.bell(m, t + 0.01, mel.n + 24, 0.12, { dec: 1.2, ratio: 3, index: 0.6, dly: 0.3 });
    if (m.I > 0.75 && st % 4 === 2) DR.shaker(m, H(t), V(0.25));
  },
};

/* ------------------------------------------------------------------ */
/* engine                                                              */
/* ------------------------------------------------------------------ */

const LOOKAHEAD = 0.16;     // seconds scheduled ahead of ctx.currentTime
const TICK_MS = 25;         // scheduler interval
const MAX_SHOTS = 40;       // concurrent one-shot SFX
const AMB_TRIM = 0.68;      // ambience sits under music/sfx
const MOOD_NAMES = ['loading', 'menu', 'family', 'panic', 'lonely', 'firefighter', 'training', 'explore', 'danger', 'boss1', 'boss2', 'victory', 'nurse'];
const GESTURES = ['pointerdown', 'mousedown', 'touchstart', 'keydown'];

/** perceptual volume curve */
const vcurve = (v) => v * v;

function startSrc(s, t) {
  if (s.buffer) s.start(t, Math.random() * (s.buffer.duration - 0.1));
  else s.start(t);
}
function safeStop(s, t) { try { s.stop(t); } catch (e) { /* already stopped */ } }
function safeDisc(n) { try { n.disconnect(); } catch (e) { /* not connected */ } }

class PhagooAudio {
  constructor() {
    this.ctx = null;
    this.vol = { master: 0.85, music: 0.7, sfx: 0.85 };
    this.intensity = 0.5;
    this.suspendOnHidden = true;
    this.moods = [];          // running mood instances (incl. fading-out ones)
    this._mood = null;
    this._amb = null;
    this._ambName = null;
    this._loops = new Set();
    this._shots = [];
    this._last = {};
    this._voices = {};
    this._duckState = { until: 0, amount: 0 };
    this._timer = null;
    this._lp = 0;
    this._onGesture = this._onGesture.bind(this);
    this._onVis = this._onVis.bind(this);
    this._warned = new Set();
  }

  /* ---------------- lifecycle ---------------- */

  /** Create the AudioContext (lazily) and try to resume it. Safe to call repeatedly.
   *  opts.context: supply an existing (e.g. Offline) AudioContext — used for testing. */
  init(opts = {}) {
    if (!this.ctx) {
      if (opts.context) ctx = opts.context;
      else {
        const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        if (!AC) return null;
        try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); }
      }
      this.ctx = ctx;
      this._offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
      buildShared();
      this._buildGraph();
      if (!this._offline) {
        this._startTimer();
        if (typeof window !== 'undefined') GESTURES.forEach((g) => window.addEventListener(g, this._onGesture, { capture: true, passive: true }));
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this._onVis);
      }
    }
    this._resume();
    return this.ctx;
  }
  _ensure() { return !!(this.ctx || this.init()); }
  /** one-shots are dropped while audio can't start yet (no gesture) or the tab is hidden,
   *  so they don't burst out all at once when the context resumes */
  _canPlay() {
    if (this._offline) return true;
    if (this._suspendedByHide) return false;
    return this.ctx.state === 'running' || !!this._gestured;
  }
  _resume() {
    if (!this.ctx || this._offline) return;
    if (this.ctx.state !== 'running' && !(typeof document !== 'undefined' && document.hidden)) {
      const p = this.ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
  }
  _onGesture() {
    this._gestured = true;
    this._resume();
    if (this.ctx && this.ctx.state === 'running') GESTURES.forEach((g) => window.removeEventListener(g, this._onGesture, { capture: true }));
  }
  _onVis() {
    if (!this.ctx) return;
    if (document.hidden) {
      this._stopTimer();
      if (this.suspendOnHidden && this.ctx.state === 'running') { this._suspendedByHide = true; this.ctx.suspend().catch(() => {}); }
    } else {
      if (this._suspendedByHide) { this._suspendedByHide = false; this.ctx.resume().catch(() => {}); }
      this._startTimer();
    }
  }
  _startTimer() {
    if (this._timer || this._offline) return;
    this._timer = setInterval(() => this._tick(), TICK_MS);
  }
  _stopTimer() { if (this._timer) { clearInterval(this._timer); this._timer = null; } }

  _buildGraph() {
    const v = this.vol;
    this.mix = G(1);
    this.lpf = F('lowpass', 20000, 0.6);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16; this.comp.knee.value = 10; this.comp.ratio.value = 3.5;
    this.comp.attack.value = 0.005; this.comp.release.value = 0.22;
    this.master = G(vcurve(v.master) * 0.9);
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -4; this.limiter.knee.value = 2; this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
    this.clipPre = G(0.5);
    this.clip = WS('master');
    this.clip.oversample = '4x';
    this.mix.connect(this.lpf); this.lpf.connect(this.comp); this.comp.connect(this.master);
    this.master.connect(this.limiter); this.limiter.connect(this.clipPre); this.clipPre.connect(this.clip);
    this.clip.connect(ctx.destination);

    // shared reverb (high-passed input keeps the low end dry and tight)
    this.verbIn = F('highpass', 220, 0.6);
    this.verb = ctx.createConvolver();
    this.verb.buffer = makeIR(2.8, 2.3, 0.85);
    this.verbRet = G(0.7, this.mix);
    this.verbIn.connect(this.verb); this.verb.connect(this.verbRet);

    const mk = (level) => {
      const b = { in: G(1), vol: G(level), duck: G(1), wet: G(1), wvol: G(level), wduck: G(1) };
      b.in.connect(b.vol); b.vol.connect(b.duck); b.duck.connect(this.mix);
      b.wet.connect(b.wvol); b.wvol.connect(b.wduck); b.wduck.connect(this.verbIn);
      return b;
    };
    this.bus = {
      music: mk(vcurve(v.music)),
      sfx: mk(vcurve(v.sfx)),
      amb: mk(vcurve(v.sfx) * AMB_TRIM),
    };
  }

  /* ---------------- volumes / global FX ---------------- */

  setVolumes({ master, music, sfx } = {}) {
    if (master != null) this.vol.master = clamp(+master || 0, 0, 1);
    if (music != null) this.vol.music = clamp(+music || 0, 0, 1);
    if (sfx != null) this.vol.sfx = clamp(+sfx || 0, 0, 1);
    if (!this.ctx) return this.getVolumes();
    const t = ctx.currentTime;
    const set = (p, v) => { p.cancelScheduledValues(t); p.setTargetAtTime(v, t, 0.03); };
    set(this.master.gain, vcurve(this.vol.master) * 0.9);
    set(this.bus.music.vol.gain, vcurve(this.vol.music)); set(this.bus.music.wvol.gain, vcurve(this.vol.music));
    set(this.bus.sfx.vol.gain, vcurve(this.vol.sfx)); set(this.bus.sfx.wvol.gain, vcurve(this.vol.sfx));
    set(this.bus.amb.vol.gain, vcurve(this.vol.sfx) * AMB_TRIM); set(this.bus.amb.wvol.gain, vcurve(this.vol.sfx) * AMB_TRIM);
    return this.getVolumes();
  }
  getVolumes() { return { master: this.vol.master, music: this.vol.music, sfx: this.vol.sfx }; }

  /** global muffling: 0 = clear, 1 = heavily muffled (underwater / pause / low HP) */
  setLowpass(v = 0) {
    this._lp = clamp(+v || 0, 0, 1);
    if (!this._ensure()) return;
    const t = ctx.currentTime;
    const f = 20000 * Math.pow(320 / 20000, this._lp);
    this.lpf.frequency.cancelScheduledValues(t);
    this.lpf.frequency.setTargetAtTime(f, t, 0.08);
    this.lpf.Q.cancelScheduledValues(t);
    this.lpf.Q.setTargetAtTime(0.6 + this._lp * 0.6, t, 0.08);
  }

  /** temporarily lower the music by `amount` (0..1) for `dur` seconds */
  duck(amount = 0.5, dur = 0.5) {
    if (!this._ensure()) return;
    const now = ctx.currentTime;
    const ds = this._duckState;
    let amt = clamp(+amount || 0, 0, 1);
    let until = now + Math.max(0, +dur || 0);
    if (ds.until > now) { amt = Math.max(amt, ds.amount); until = Math.max(until, ds.until); }
    this._duckState = { until, amount: amt };
    for (const p of [this.bus.music.duck.gain, this.bus.music.wduck.gain]) {
      p.cancelScheduledValues(now);
      p.setTargetAtTime(1 - amt * 0.9, now, 0.03);
      p.setTargetAtTime(1, until, 0.25);
    }
  }

  setMusicIntensity(v = 0.5) { this.intensity = clamp(+v || 0, 0, 1); }

  /* ---------------- one-shot SFX ---------------- */

  play(name, { pitch = 1, vol = 1, pan = 0, delay = 0 } = {}) {
    const d = SFX[name];
    if (!d) { this._warn('sfx', name); return 0; }
    if (!this._ensure() || !this._canPlay()) return 0;
    const now = ctx.currentTime;
    if (now - (this._last[name] ?? -1) < 0.02 && delay === 0) return 0; // collapse identical same-frame triggers
    this._last[name] = now;
    if (this._shots.length >= MAX_SHOTS) {             // voice stealing: fade the oldest
      const old = this._shots.shift();
      old.g.gain.cancelScheduledValues(now);
      old.g.gain.setTargetAtTime(0, now, 0.01);
      setTimeout(() => { safeDisc(old.g); safeDisc(old.pn); }, 120);
    }
    const p = clamp(+pitch || 1, 0.1, 8) * (d.stable ? 1 : 1 + rnd(-0.035, 0.035));
    const t = now + 0.004 + Math.max(0, +delay || 0);
    const g = G(clamp(+vol || 0, 0, 2) * d.gain);
    const pn = P(+pan || 0, this.bus.sfx.in);
    g.connect(pn);
    if (d.wet > 0) pn.connect(G(d.wet, this.bus.sfx.wet));
    let dur = 0.5;
    try { dur = d.fn(g, t, p) || 0.5; } catch (e) { console.warn('[audio] sfx failed', name, e); }
    if (d.duck && vol > 0.05) this.duck(d.duck * Math.min(1, vol), Math.min(dur * 0.6, 1.5));
    this._shots.push({ g, pn, end: t + dur + 0.25 });
    return dur;
  }

  /* ---------------- continuous loops ---------------- */

  loop(name, { pan = 0, param } = {}) {
    const dummy = { name, playing: false, stop() {}, setParam() {} };
    if (!LOOPS[name]) { this._warn('loop', name); return dummy; }
    if (!this._ensure()) return dummy;
    const t = ctx.currentTime + 0.01;
    const env = G(0);
    const pn = P(pan, this.bus.sfx.in);
    env.connect(pn);
    pn.connect(G(0.15, this.bus.sfx.wet));
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + 0.12);
    const out = G(0, env);
    const L = LOOPS[name](out, t);
    L.srcs.forEach((s) => startSrc(s, t));
    L.set(param != null ? clamp(param, 0, 1) : L.def, t);
    const self = this;
    const h = {
      name,
      playing: true,
      setParam(v) {
        if (!h.playing) return;
        L.set(clamp(+v || 0, 0, 1), ctx.currentTime);
      },
      setPan(v) { if (h.playing) pn.pan.setTargetAtTime(clamp(+v || 0, -1, 1), ctx.currentTime, 0.05); },
      stop(fade = 0.2) {
        if (!h.playing) return;
        h.playing = false;
        self._loops.delete(h);
        const n = ctx.currentTime;
        const f = Math.max(0.01, +fade || 0);
        env.gain.cancelScheduledValues(n);
        env.gain.setValueAtTime(env.gain.value, n);
        env.gain.linearRampToValueAtTime(0, n + f);
        const end = n + f + 0.05;
        L.srcs.forEach((s) => safeStop(s, end));
        (L.stops || []).forEach((s) => safeStop(s, end));
        setTimeout(() => { safeDisc(env); safeDisc(pn); }, (f + 0.4) * 1000);
      },
      _tick(now, hz) { if (L.tick) L.tick(now, hz); },
    };
    this._loops.add(h);
    return h;
  }

  /* ---------------- ambience ---------------- */

  ambience(type, { fade = 3 } = {}) {
    if (type && !AMB[type]) { this._warn('ambience', type); return; }
    if (!this._ensure()) return;
    type = type || null;
    if (type === this._ambName) return;
    const f = Math.max(0.02, +fade || 0);
    if (this._amb) this._killAmb(this._amb, f);
    this._amb = null;
    this._ambName = type;
    if (!type) return;
    const t = ctx.currentTime + 0.03;
    const env = G(0, this.bus.amb.in);
    const wenv = G(0, this.bus.amb.wet);
    for (const g of [env, wenv]) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + f); }
    const A = AMB[type](env, G(0.7, wenv), t);
    A.srcs.forEach((s) => startSrc(s, t));
    this._amb = { A, env, wenv, type };
  }
  _killAmb(a, fade) {
    const n = ctx.currentTime;
    for (const g of [a.env, a.wenv]) {
      g.gain.cancelScheduledValues(n);
      g.gain.setValueAtTime(g.gain.value, n);
      g.gain.linearRampToValueAtTime(0, n + fade);
    }
    const end = n + fade + 0.05;
    a.A.srcs.forEach((s) => safeStop(s, end));
    (a.A.stops || []).forEach((s) => safeStop(s, end));
    setTimeout(() => { safeDisc(a.env); safeDisc(a.wenv); (a.A.extra || []).forEach(safeDisc); }, (fade + 1.5) * 1000);
  }

  /* ---------------- music ---------------- */

  music(mood, { fade = 2 } = {}) {
    if (mood && !MOODS[mood]) { this._warn('music', mood); return; }
    if (!this._ensure()) return;
    mood = mood || null;
    const cur = this._mood;
    if (cur && cur.name === mood && !cur.stopAt) return;
    const f = Math.max(0.02, +fade || 0);
    if (cur) this._stopMood(cur, f);
    this._mood = mood ? this._startMood(mood, f) : null;
  }
  getMood() { return this._mood ? this._mood.name : null; }

  _startMood(name, fade) {
    const def = MOODS[name];
    const t0 = ctx.currentTime + 0.08;
    const fadeIn = def.fastIn ? Math.min(fade, 0.12) : fade;
    const fadeG = G(0, this.bus.music.in);
    const wetG = G(0, this.bus.music.wet);
    for (const g of [fadeG, wetG]) { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + fadeIn); }
    const out = G(def.gain || 1, fadeG);
    const rev = G(def.gain || 1, wetG);
    const self = this;
    const m = {
      name, def, out, rev, fadeG, wetG, t0,
      nextTime: t0, s: 0, sd: 60 / def.bpm / 4,
      persist: [], st: {}, stopAt: 0, dead: false,
      _bus: {}, _ds: {}, dIn: null,
      get I() { return self.intensity; },
      bus(send) {
        const k = Math.round(clamp(send, 0, 1) * 20);
        if (!m._bus[k]) { const g = G(1, out); if (k > 0) g.connect(G(k / 20, rev)); m._bus[k] = g; }
        return m._bus[k];
      },
      dsend(level) {
        const k = Math.round(clamp(level, 0, 1) * 20);
        if (!m._ds[k]) m._ds[k] = G(k / 20, m.dIn);
        return m._ds[k];
      },
      /** tempo-synced ping-pong delay */
      useDelay(time, fb = 0.35, cut = 2500) {
        const inp = G(1);
        const d1 = ctx.createDelay(2), d2 = ctx.createDelay(2);
        d1.delayTime.value = time; d2.delayTime.value = time;
        const lp = F('lowpass', cut, 0.5);
        const fbg = G(fb);
        inp.connect(d1); d1.connect(lp);
        lp.connect(P(-0.7, out)); lp.connect(d2);
        d2.connect(P(0.7, out)); d2.connect(fbg); fbg.connect(d1);
        lp.connect(G(0.3, rev));
        m.dIn = inp;
        m._delayNodes = [inp, d1, d2, lp, fbg];
      },
    };
    if (def.setup) def.setup(m);
    this.moods.push(m);
    if (this._offline) this._pump(t0 + 0.01);
    return m;
  }
  _stopMood(m, fade) {
    if (m.stopAt) return;
    const n = ctx.currentTime;
    for (const g of [m.fadeG, m.wetG]) {
      g.gain.cancelScheduledValues(n);
      g.gain.setValueAtTime(g.gain.value, n);
      g.gain.linearRampToValueAtTime(0, n + fade);
    }
    m.stopAt = n + fade + 0.05;
  }
  _killMood(m) {
    m.dead = true;
    m.persist.forEach((s) => safeStop(s, ctx.currentTime + 0.05));
    setTimeout(() => {
      safeDisc(m.fadeG); safeDisc(m.wetG);
      (m._delayNodes || []).forEach(safeDisc);
    }, 4000);
  }

  /* ---------------- character voices ---------------- */

  /** cute babble for a line of dialogue; returns its duration in seconds */
  voice(charId = 'npc', text = '') {
    if (!this._ensure()) return 0;
    const Vc = VOICES[charId] || VOICES.npc;
    const syl = syllabify(text);
    const n = syl.length;
    const sd = Vc.syl * clamp(42 / n, 0.62, 1);       // long lines speak faster
    const now = ctx.currentTime;
    const t0 = now + 0.02;
    // build the timeline
    const tl = [];
    let t = t0, idx = rndi(0, Vc.steps.length - 1);
    for (let i = 0; i < n; i++) {
      const s = syl[i];
      idx = clamp(idx + pick([-2, -1, -1, 0, 1, 1, 2]), 0, Vc.steps.length - 1);
      let semis = Vc.steps[idx] - Math.min(2, i * 0.12);
      let vol = 1;
      if (s.accent) { semis += 1; vol = 1.15; }
      if (s.excl) { semis += 3; vol = 1.25; }
      const dur = sd * rnd(0.85, 1.15) * (s.excl || s.quest ? 1.4 : 1);
      tl.push({ t, dur, f: Vc.base * semi(semis), vowel: s.vowel, vol, quest: !!s.quest });
      t += dur + sd * 0.15 + s.gap * sd * 0.6;
    }
    const total = tl[tl.length - 1].t + tl[tl.length - 1].dur - now + 0.05;
    if (!this._canPlay()) return total;
    // cut off the same character's previous line
    const prev = this._voices[charId];
    if (prev && prev.end > now) {
      prev.g.gain.cancelScheduledValues(now);
      prev.g.gain.setTargetAtTime(0, now, 0.015);
      prev.srcs.forEach((s) => safeStop(s, now + 0.1));
    }
    const out = G(1, this.bus.sfx.in);
    out.connect(G(0.12, this.bus.sfx.wet));
    const end = now + total + 0.2;
    const g = G(0, out);
    const srcs = [];
    if (Vc.click) {
      g.gain.value = 1;
      for (const e of tl) {
        noise(g, e.t, { ft: 'bandpass', f: rnd(2600, 4200), q: 8, dur: 0.014, vol: Vc.vol * e.vol });
        noise(g, e.t + e.dur * 0.45, { ft: 'bandpass', f: rnd(1800, 3000), q: 8, dur: 0.012, vol: Vc.vol * 0.7 * e.vol });
        tone(g, e.t + 0.01, { type: 'triangle', f: e.f, f2: e.f * 0.8, dur: e.dur * 0.5, vol: 0.06 * e.vol });
      }
    } else {
      const lp = F('lowpass', Vc.lp, 0.7, g);
      const fb = formantBank(lp, 'a', Vc.fs, Vc.q);
      let src = fb;
      let lfo = null;
      if (Vc.growl) {
        const tr = trem(fb, t0, end, 29, 0.7, 'sawtooth');
        src = WS('fuzz', G(0.6, tr));
        lfo = tr.lfo;
      }
      const os = O(Vc.type, tl[0].f, src);
      srcs.push(os);
      let sub = null;
      if (Vc.growl) { sub = O('sawtooth', tl[0].f * 0.5, src); sub.detune.value = 9; srcs.push(sub); }
      const p = g.gain;
      p.setValueAtTime(0, now);
      for (const e of tl) {
        const f0 = Vc.bend ? e.f * 0.88 : e.f;
        const f1 = e.quest ? e.f * 1.35 : e.f * Vc.chirp;
        for (const o of sub ? [os, sub] : [os]) {
          const k = o === sub ? 0.5 : 1;
          o.frequency.setValueAtTime(f0 * k, e.t);
          if (Vc.bend) o.frequency.exponentialRampToValueAtTime(e.f * k, e.t + e.dur * 0.3);
          o.frequency.linearRampToValueAtTime(f1 * k, e.t + e.dur);
        }
        const fv = VOWELS[e.vowel] || VOWELS.a;
        fb.filters.forEach((fl, i) => fl.frequency.setTargetAtTime(fv[i] * Vc.fs, e.t, 0.012));
        const pk = Vc.vol * e.vol;
        p.setValueAtTime(0, e.t);
        p.linearRampToValueAtTime(pk, e.t + 0.01);
        p.linearRampToValueAtTime(pk * 0.75, e.t + e.dur * 0.6);
        p.linearRampToValueAtTime(0, e.t + e.dur);
      }
      srcs.forEach((s) => run(s, t0 - 0.01, end));
      if (lfo) srcs.push(lfo);
    }
    this._voices[charId] = { g, srcs, end };
    setTimeout(() => safeDisc(out), (total + 1) * 1000);
    this.duck(0.2, total);
    return total;
  }

  /* ---------------- misc ---------------- */

  /** stop everything (music, ambience, loops) */
  stopAll(fade = 0.5) {
    if (!this.ctx) return;
    this.music(null, { fade });
    this.ambience(null, { fade });
    [...this._loops].forEach((h) => h.stop(fade));
  }

  get names() {
    return { sfx: Object.keys(SFX), loops: Object.keys(LOOPS), moods: MOOD_NAMES.slice(), ambience: Object.keys(AMB), voices: Object.keys(VOICES) };
  }

  _warn(kind, name) {
    const k = kind + ':' + name;
    if (this._warned.has(k)) return;
    this._warned.add(k);
    console.warn(`[audio] unknown ${kind} "${name}"`);
  }

  _tick() {
    if (!this.ctx) return;
    this._pump(ctx.currentTime + LOOKAHEAD);
  }

  /** schedule everything due before `horizon` (also used directly with an OfflineAudioContext) */
  _pump(horizon) {
    const now = ctx.currentTime;
    for (const m of this.moods) {
      if (m.dead) continue;
      if (m.nextTime < now - 0.2) {                       // timer starved: skip ahead, stay on the grid
        const skip = Math.ceil((now - m.nextTime) / m.sd);
        m.s += skip; m.nextTime += skip * m.sd;
      }
      const def = m.def;
      while (m.nextTime < horizon) {
        const st = m.s % def.spb;
        const barAbs = Math.floor(m.s / def.spb);
        let t = m.nextTime;
        if (def.swing && st % 2 === 1) t += def.swing * m.sd;
        try { def.step(m, Math.max(t, now), st, barAbs % def.bars, Math.floor(barAbs / def.bars), m.sd); } catch (e) { console.warn('[audio] music step failed', m.name, e); }
        m.s++;
        m.nextTime += m.sd;
      }
      if (m.stopAt && now >= m.stopAt) this._killMood(m);
    }
    if (this.moods.some((m) => m.dead)) this.moods = this.moods.filter((m) => !m.dead);
    if (this._amb && this._amb.A.tick) { try { this._amb.A.tick(now, horizon); } catch (e) { console.warn('[audio] ambience failed', e); } }
    for (const h of this._loops) h._tick(now, horizon);
    if (this._shots.length && !this._offline) {
      const keep = [];
      for (const s of this._shots) {
        if (s.end < now) { safeDisc(s.g); safeDisc(s.pn); } else keep.push(s);
      }
      this._shots = keep;
    }
  }
}

const audio = new PhagooAudio();
export default audio;
export { PhagooAudio, SFX, MOODS, LOOPS, AMB, VOICES, INS, DR };
