/* Procedural audio. No files: everything is oscillators and noise, which is
   also thematically correct for a dungeon built by the lowest bidder.

   Nothing here fetches, decodes or allocates a sample. Every sound is built
   from three primitives (tone / noise / env) at the moment it is asked for,
   so the whole soundtrack for the show costs a few hundred bytes of code.

   Public API other lanes rely on:
     init() resume() setVolume(v) getVolume() play(name, opts)
     startAmbience() setCrowd(level)
   Added for this lane (safe to ignore):
     setTheme(floorIndex) setIntensity(0..1) startMusic() stopMusic()

   Extras added here rather than in main.js (which this lane does not own):
     - a rAF telemetry tick that derives footsteps, the ambience theme and the
       crowd swell from the handle main.js already publishes;
     - window.__AUDIO__ for headless checks. */

import { bus } from '../core/events.js';
import { getMeta } from '../core/save.js';
import { CFG } from '../core/config.js';
import { State } from '../state.js';
import { themeFor } from '../world/themes.js';

/* ------------------------------------------------------------ internals */

let ctx = null;
let master = null;
let musicGain = null;
let noiseBuf = null;
let volume = 0.75;
let started = false;
let wired = false;

/* the ambience is a small persistent graph: two detuned saws through a moving
   lowpass (the drone), two partials for electrical hum, and one looping noise
   band for the audience. setTheme() retunes it instead of rebuilding it, so a
   floor change crossfades rather than clicks. */
const amb = {
  index: 0,
  texture: 'grit',
  dripRate: 0.04,
  droneA: null, droneB: null, droneLp: null, droneGain: null,
  humA: null, humB: null, humGain: null,
  crowdGain: null,
  crowdMul: 1,
};

const crowd = { target: 0, now: 0, kick: 0 };

/* fight music: 8 bars of 16th notes. Layers switch on as hype climbs, so the
   same loop reads as a pulse at DEAD AIR and a drum kit at VIRAL. */
const music = { running: false, timer: 0, next: 0, step: 0, intensity: 0, target: 0 };
const MUSIC_STEP = 0.15;            // 16th at 100bpm
const MUSIC_STEPS = 128;            // 8 bars of 16
const BASS_LINE = [55, 55, 73.42, 65.41];
const ARP = [0, 3, 7, 10, 12, 10, 7, 3];   // minor pentatonic-ish

/* per-floor sonics, keyed by theme id (index is the fallback). root sets the
   drone's pitch, cutoff its brightness, hum/drip/crowd the texture. */
const SONICS = {
  basement: { root: 43, cutoff: 190, hum: 0.000, drip: 0.05, crowd: 0.9, texture: 'grit', drone: 0.055 },
  mall: { root: 46, cutoff: 235, hum: 0.005, drip: 0.02, crowd: 1.0, texture: 'metal', drone: 0.050 },
  sewer: { root: 38, cutoff: 150, hum: 0.000, drip: 0.55, crowd: 0.7, texture: 'water', drone: 0.062 },
  cubicles: { root: 52, cutoff: 265, hum: 0.012, drip: 0.03, crowd: 0.8, texture: 'hum', drone: 0.045 },
  abattoir: { root: 33, cutoff: 165, hum: 0.000, drip: 0.20, crowd: 1.1, texture: 'organic', drone: 0.070 },
  casino: { root: 49, cutoff: 330, hum: 0.004, drip: 0.02, crowd: 2.0, texture: 'crowd', drone: 0.050 },
  garden: { root: 44, cutoff: 300, hum: 0.000, drip: 0.14, crowd: 0.6, texture: 'organic', drone: 0.050 },
  servers: { root: 57, cutoff: 430, hum: 0.018, drip: 0.02, crowd: 0.7, texture: 'hum', drone: 0.040 },
  throne: { root: 36, cutoff: 210, hum: 0.000, drip: 0.02, crowd: 2.3, texture: 'crowd', drone: 0.068 },
};
const SONIC_ORDER = Object.keys(SONICS);

/* telemetry shaping */
const walk = { has: false, x: 0, z: 0, dist: 0 };
const cat = { has: false, attitude: 0, treats: 0 };

function makeNoise(c) {
  const len = Math.floor(c.sampleRate * 1.2);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function sonicFor(index) {
  const i = Math.max(1, Math.min(9, Math.round(index) || 1));
  let id = null;
  try { id = themeFor(i)?.id; } catch { /* themes.js is another lane's file */ }
  const s = (id && SONICS[id]) || SONICS[SONIC_ORDER[i - 1]] || SONICS.basement;
  // deeper is slightly brighter: the show turns the low end up as the floor
  // gets worse, and the drone filter opens with it.
  return { ...s, cutoff: s.cutoff * (1 + (i - 1) * 0.03) };
}

export const Audio = {
  get ready() { return started; },

  init() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
    } catch {
      return;                       // no audio device; the show goes on silently
    }
    const vol = getMeta()?.settings?.volume;
    volume = typeof vol === 'number' ? vol : volume;
    master = ctx.createGain();
    master.gain.value = clamp01(volume);
    master.connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.0;
    musicGain.connect(master);
    noiseBuf = makeNoise(ctx);
    started = true;
    // Only build the ambience once the browser actually lets audio run. Before
    // the first gesture the context is suspended, and starting oscillators
    // then just fills the console with autoplay warnings.
    if (ctx.state === 'running') Audio.startAmbience();
    ctx.onstatechange = () => {
      if (ctx.state === 'running' && !amb.droneA) Audio.startAmbience();
    };
    Audio.wire();
    startTick();
  },

  resume() {
    try {
      if (ctx?.state === 'suspended') ctx.resume();
      if (ctx?.state === 'running' && !amb.droneA) Audio.startAmbience();
    } catch { /* ignore */ }
  },

  setVolume(v) {
    volume = clamp01(v);
    if (master) master.gain.value = volume;
  },

  getVolume() { return master ? master.gain.value : volume; },

  /* test hook: lets a headless check read the context state and tap the mix
     without main.js having to export anything. */
  get context() { return ctx; },
  get mix() { return master; },

  /* ------------------------------------------------------------ helpers */
  env(node, { attack = 0.005, decay = 0.2, peak = 0.5, sustain = 0, at = 0, dest = null } = {}) {
    const g = ctx.createGain();
    const t = ctx.currentTime + at;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain + 0.0001), t + attack + decay);
    node.connect(g);
    g.connect(dest || master);
    return g;
  },

  /* `at` is a scheduling offset in seconds: sequences get sample-accurate
     spacing instead of drifting on setTimeout. */
  tone({ freq = 220, type = 'sine', dur = 0.2, gain = 0.3, slideTo = null, attack = 0.005, detune = 0, at = 0, dest = null }) {
    if (!ctx || !noiseBuf) return;
    const t0 = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    o.detune.value = detune;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    Audio.env(o, { attack, decay: dur, peak: gain, at, dest });
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  },

  noise({ dur = 0.2, gain = 0.3, filter = 1200, q = 1, type = 'bandpass', sweepTo = null, attack = 0.004, at = 0, dest = null }) {
    if (!ctx || !noiseBuf) return;
    const t0 = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 1;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(filter, t0);
    f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t0 + dur);
    src.connect(f);
    Audio.env(f, { attack, decay: dur, peak: gain, at, dest });
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  },

  /* the purr is amplitude modulation, not pitch: a low saw through a lowpass
     with a 22–30Hz tremolo on its gain. That is roughly what a cat does. */
  purr(dur = 0.75) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 42 + Math.random() * 6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.10, t + 0.12);
    g.gain.setValueAtTime(0.10, t + dur - 0.25);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 23 + Math.random() * 8;
    const lg = ctx.createGain();
    lg.gain.value = 0.05;
    lfo.connect(lg);
    lg.connect(g.gain);
    o.connect(lp);
    lp.connect(g);
    g.connect(master);
    o.start(t); lfo.start(t);
    o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
    Audio.noise({ dur, gain: 0.03, filter: 340, q: 1.6, at: 0 });
  },

  /* she does not meow, she registers a formal complaint. */
  yowl() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(760, t);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.62);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1500, t);
    bp.frequency.exponentialRampToValueAtTime(700, t + 0.62);
    bp.Q.value = 2.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    o.connect(bp); bp.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.8);
  },

  /* ------------------------------------------------------------- sounds */
  play(name, opts = {}) {
    // nothing is audible while the context is asleep (autoplay policy), and
    // scheduling into it only fills the console with warnings
    if (!ctx || !started || ctx.state !== 'running') return;
    try {
      Audio._play(name, opts);
    } catch (err) {
      // a bad oscillator must never take a frame down with it
      console.warn('[audio]', name, err);
    }
  },

  _play(name, opts) {
    switch (name) {
      case 'swing':
        Audio.noise({ dur: 0.16, gain: 0.18, filter: 900, sweepTo: 260, q: 0.8 });
        break;
      case 'hit': {
        const heavy = opts.heavy;
        Audio.tone({ freq: heavy ? 90 : 150, type: 'triangle', dur: 0.13, gain: heavy ? 0.42 : 0.28, slideTo: heavy ? 45 : 70 });
        Audio.noise({ dur: 0.09, gain: 0.22, filter: 1800, type: 'lowpass' });
        break;
      }
      case 'crit':
        Audio.tone({ freq: 620, type: 'square', dur: 0.1, gain: 0.16, slideTo: 380 });
        Audio.tone({ freq: 930, type: 'sine', dur: 0.16, gain: 0.1, slideTo: 500 });
        Audio.noise({ dur: 0.14, gain: 0.09, filter: 4200, type: 'highpass' });
        break;
      case 'playerhurt':
        Audio.tone({ freq: 180, type: 'sawtooth', dur: 0.26, gain: 0.3, slideTo: 70 });
        Audio.noise({ dur: 0.18, gain: 0.2, filter: 700, type: 'lowpass' });
        break;
      case 'shoot':
        Audio.tone({ freq: 780, type: 'sine', dur: 0.14, gain: 0.16, slideTo: 320 });
        Audio.noise({ dur: 0.1, gain: 0.1, filter: 2600, q: 3 });
        break;
      case 'enemyshoot':
        Audio.tone({ freq: 320, type: 'square', dur: 0.18, gain: 0.12, slideTo: 120 });
        break;
      case 'impact':
        Audio.noise({ dur: 0.12, gain: 0.14, filter: 3200, type: 'highpass' });
        break;

      /* ---- boxes: rattle first, then the payoff ---------------------- */
      case 'boxrattle':
        for (let i = 0; i < 5; i++) {
          const at = i * 0.055 + Math.random() * 0.02;
          Audio.noise({ dur: 0.05, gain: 0.05 + Math.random() * 0.05, filter: 900 + Math.random() * 1600, q: 2.4, at });
          Audio.tone({ freq: 220 + Math.random() * 420, type: 'triangle', dur: 0.04, gain: 0.05, at });
        }
        break;
      case 'boxopen':
        // something is definitely in there and it wants to get out first
        Audio.play('boxrattle');
        Audio.tone({ freq: 440, type: 'triangle', dur: 0.1, gain: 0.2, at: 0.3 });
        Audio.tone({ freq: 660, type: 'triangle', dur: 0.14, gain: 0.18, at: 0.4 });
        Audio.tone({ freq: 880, type: 'triangle', dur: 0.2, gain: 0.2, at: 0.5 });
        break;
      case 'coinflick':
        Audio.tone({ freq: 1420 + Math.random() * 120, type: 'triangle', dur: 0.05, gain: 0.075 });
        Audio.tone({ freq: 2130, type: 'sine', dur: 0.09, gain: 0.05, at: 0.03 });
        Audio.noise({ dur: 0.04, gain: 0.04, filter: 5200, type: 'highpass' });
        break;

      /* ---- the cat --------------------------------------------------- */
      case 'catpurr':
        Audio.purr(0.7 + Math.random() * 0.25);
        break;
      case 'catyowl':
        Audio.yowl();
        break;

      /* ---- fights ---------------------------------------------------- */
      case 'bossroar':
        Audio.tone({ freq: 74, type: 'sawtooth', dur: 1.1, gain: 0.30, slideTo: 38, detune: -14 });
        Audio.tone({ freq: 78, type: 'sawtooth', dur: 1.1, gain: 0.22, slideTo: 41, detune: 12 });
        Audio.noise({ dur: 1.0, gain: 0.20, filter: 520, sweepTo: 90, type: 'lowpass', q: 1.2 });
        Audio.tone({ freq: 46, type: 'sine', dur: 1.3, gain: 0.26, slideTo: 24 });
        break;
      case 'elslam':
        // the floor the show is built on, arriving all at once
        Audio.tone({ freq: 78, type: 'sine', dur: 1.2, gain: 0.5, slideTo: 22 });
        Audio.noise({ dur: 0.9, gain: 0.26, filter: 640, sweepTo: 60, type: 'lowpass' });
        Audio.tone({ freq: 210, type: 'square', dur: 0.16, gain: 0.09, slideTo: 90 });
        break;
      case 'dodge':
        Audio.noise({ dur: 0.26, gain: 0.16, filter: 380, sweepTo: 3200, q: 0.7 });
        Audio.tone({ freq: 260, type: 'sine', dur: 0.2, gain: 0.06, slideTo: 620 });
        break;
      case 'cast':
        Audio.tone({ freq: 900, type: 'sine', dur: 0.22, gain: 0.10, slideTo: 1700 });
        Audio.noise({ dur: 0.2, gain: 0.07, filter: 2400, sweepTo: 5200, q: 2 });
        break;
      case 'footstep': {
        // body weight, then whatever surface the contractor cheaped out on
        const sprint = !!opts.sprint;
        const pitch = 0.85 + Math.random() * 0.32;
        const t = amb.texture;
        Audio.tone({
          freq: (sprint ? 110 : 84) * pitch, type: 'sine',
          dur: sprint ? 0.07 : 0.11, gain: sprint ? 0.20 : 0.14, slideTo: 42 * pitch,
        });
        if (t === 'metal' || t === 'hum') {
          Audio.noise({ dur: 0.09, gain: 0.075, filter: 2600 + Math.random() * 900, type: 'highpass', q: 2 });
        } else if (t === 'water') {
          Audio.noise({ dur: 0.17, gain: 0.08, filter: 950, q: 1.4, sweepTo: 380 });
        } else if (t === 'organic') {
          Audio.noise({ dur: 0.1, gain: 0.07, filter: 820, q: 1.1, sweepTo: 300 });
        } else if (t === 'crowd') {
          Audio.noise({ dur: 0.07, gain: 0.05, filter: 700, type: 'lowpass' });
        } else {
          Audio.noise({ dur: 0.08, gain: 0.065, filter: 1500 + Math.random() * 600, type: 'bandpass', q: 0.9 });
        }
        break;
      }

      /* ---- stings ---------------------------------------------------- */
      case 'hypeTierUp':
        [523, 659, 784, 1046, 1318].forEach((f, i) => {
          Audio.tone({ freq: f, type: 'triangle', dur: 0.12, gain: 0.10, at: i * 0.055 });
          Audio.tone({ freq: f * 2, type: 'sine', dur: 0.08, gain: 0.045, at: i * 0.055 });
        });
        break;
      case 'sellout':
        Audio.tone({ freq: 220, type: 'square', dur: 0.3, gain: 0.14, slideTo: 110 });
        Audio.noise({ dur: 0.3, gain: 0.12, filter: 900, type: 'lowpass', at: 0.06 });
        break;
      case 'achievement':
        [523, 659, 784, 1046].forEach((f, i) => Audio.tone({ freq: f, type: 'sine', dur: 0.22, gain: 0.16, at: i * 0.07 }));
        break;
      case 'levelup':
        [392, 523, 659, 784, 1046].forEach((f, i) => Audio.tone({ freq: f, type: 'triangle', dur: 0.3, gain: 0.18, at: i * 0.06 }));
        break;
      case 'hypeup':
        Audio.tone({ freq: 300, type: 'sawtooth', dur: 0.3, gain: 0.1, slideTo: 900 });
        Audio.noise({ dur: 0.3, gain: 0.08, filter: 1400, sweepTo: 400 });
        break;
      case 'taunt':
        Audio.tone({ freq: 160, type: 'square', dur: 0.14, gain: 0.16, slideTo: 240 });
        break;
      case 'stairs':
        Audio.tone({ freq: 130, type: 'sine', dur: 0.9, gain: 0.22, slideTo: 60 });
        Audio.tone({ freq: 196, type: 'sine', dur: 1.2, gain: 0.12, slideTo: 98 });
        break;
      case 'death':
        Audio.tone({ freq: 220, type: 'sawtooth', dur: 1.6, gain: 0.3, slideTo: 40 });
        Audio.noise({ dur: 1.4, gain: 0.16, filter: 800, sweepTo: 80, type: 'lowpass' });
        break;
      case 'carnage':
        Audio.tone({ freq: 60, type: 'sine', dur: 0.9, gain: 0.5, slideTo: 30 });
        Audio.noise({ dur: 0.7, gain: 0.3, filter: 2600, sweepTo: 200 });
        break;
      case 'collapsed':
        Audio.tone({ freq: 50, type: 'sine', dur: 2.0, gain: 0.4, slideTo: 25 });
        break;
      case 'waffle':
        Audio.tone({ freq: 700, type: 'sine', dur: 0.1, gain: 0.1, slideTo: 1100 });
        break;
      case 'ui':
        Audio.tone({ freq: 520, type: 'sine', dur: 0.06, gain: 0.08 });
        break;
      case 'uiHover':
        Audio.tone({ freq: 1240, type: 'sine', dur: 0.035, gain: 0.028 });
        break;
      case 'deny':
        Audio.tone({ freq: 160, type: 'square', dur: 0.12, gain: 0.12, slideTo: 110 });
        break;
      case 'permission':
        // one descending tone. The System does not repeat itself.
        Audio.tone({ freq: 520, type: 'triangle', dur: 0.26, gain: 0.16, slideTo: 232 });
        break;
      case 'drip':
        Audio.tone({ freq: 1300 + Math.random() * 700, type: 'sine', dur: 0.09, gain: 0.05, slideTo: 520 });
        Audio.noise({ dur: 0.03, gain: 0.02, filter: 3600, type: 'highpass' });
        break;
      default:
        break;
    }
  },

  /* --------------------------------------------------------- ambience */
  startAmbience() {
    if (!ctx || amb.droneA) return;

    // a low drone that never resolves, because neither will you
    amb.droneLp = ctx.createBiquadFilter();
    amb.droneLp.type = 'lowpass';
    amb.droneLp.frequency.value = 190;
    amb.droneLp.Q.value = 3;
    amb.droneGain = ctx.createGain();
    amb.droneGain.gain.value = 0.055;
    amb.droneLp.connect(amb.droneGain);
    amb.droneGain.connect(master);

    amb.droneA = ctx.createOscillator();
    amb.droneA.type = 'sawtooth';
    amb.droneA.frequency.value = 43;
    amb.droneB = ctx.createOscillator();
    amb.droneB.type = 'sawtooth';
    amb.droneB.frequency.value = 43.5;
    amb.droneB.detune.value = 9;
    amb.droneA.connect(amb.droneLp);
    amb.droneB.connect(amb.droneLp);
    amb.droneA.start();
    amb.droneB.start();

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 60;
    lfo.connect(lfoGain);
    lfoGain.connect(amb.droneLp.frequency);
    lfo.start();

    // mains hum: silent on most floors, dialled in by setTheme()
    amb.humGain = ctx.createGain();
    amb.humGain.gain.value = 0;
    amb.humGain.connect(master);
    amb.humA = ctx.createOscillator();
    amb.humA.type = 'sine';
    amb.humA.frequency.value = 100;
    amb.humB = ctx.createOscillator();
    amb.humB.type = 'triangle';
    amb.humB.frequency.value = 200;
    const humLp = ctx.createBiquadFilter();
    humLp.type = 'lowpass';
    humLp.frequency.value = 420;
    amb.humA.connect(humLp);
    amb.humB.connect(humLp);
    humLp.connect(amb.humGain);
    amb.humA.start();
    amb.humB.start();

    // crowd murmur: filtered noise, tiny, constant, swelling with hype
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700;
    bp.Q.value = 0.6;
    const cg = ctx.createGain();
    cg.gain.value = 0.012;
    src.connect(bp);
    bp.connect(cg);
    cg.connect(master);
    src.start();
    amb.crowdGain = cg;

    Audio.setTheme(State.floor || 1);
  },

  /* Floors sound different. main.js should call this on floor load; if it does
     not, the telemetry tick below notices State.floor changing and calls it
     anyway, so leaving it unwired is safe. */
  setTheme(index) {
    if (!ctx || !amb.droneA) return;
    const i = Math.max(1, Math.min(9, Math.round(index) || 1));
    if (amb.index === i) return;
    amb.index = i;
    const s = sonicFor(i);
    const t = ctx.currentTime;
    amb.texture = s.texture;
    amb.dripRate = s.drip;
    amb.crowdMul = s.crowd;
    amb.droneA.frequency.setTargetAtTime(s.root, t, 1.1);
    amb.droneB.frequency.setTargetAtTime(s.root * 1.012, t, 1.1);
    amb.droneLp.frequency.setTargetAtTime(s.cutoff, t, 1.4);
    amb.droneGain.gain.setTargetAtTime(s.drone, t, 1.4);
    amb.humGain.gain.setTargetAtTime(s.hum, t, 1.6);
  },

  /* main.js already calls this every frame with hype/max; treat it as a target
     so the audience swells and fades instead of snapping. */
  setCrowd(level) {
    crowd.target = Math.max(0, Math.min(1, Number(level) || 0));
  },

  /* 0..1. Hooked to hype:change already; public so other code can drive it. */
  setIntensity(v) {
    music.target = Math.max(0, Math.min(1, Number(v) || 0));
  },

  /* ------------------------------------------------------------ music */
  startMusic() {
    if (!ctx || music.running) return;
    music.running = true;
    music.step = 0;
    music.next = ctx.currentTime + 0.1;
    musicGain.gain.cancelScheduledValues(ctx.currentTime);
    musicGain.gain.value = 0.35;
    music.timer = setInterval(musicPump, 50);
  },

  stopMusic() {
    if (!music.running) return;
    music.running = false;
    clearInterval(music.timer);
    music.timer = 0;
    if (ctx) {
      musicGain.gain.cancelScheduledValues(ctx.currentTime);
      musicGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.5);
    }
  },

  /* ------------------------------------------------------------- wiring */
  wire() {
    if (wired) return;
    wired = true;

    bus.on('sfx', ({ name, ...opts }) => Audio.play(name, opts));

    // audience
    bus.on('hype:change', ({ hype }) => Audio.setIntensity((hype ?? 0) / CFG.hype.max));
    bus.on('hype:tier', ({ tier, prev }) => {
      if (tier > prev) Audio.play('hypeTierUp');
      crowd.kick = Math.min(1, crowd.kick + 0.6);   // the room reacts
    });

    // combat juice
    bus.on('combat:hit', ({ crit }) => { if (crit) Audio.play('crit'); });
    bus.on('player:cast', () => Audio.play('cast'));
    bus.on('player:dodge', () => Audio.play('dodge'));
    bus.on('player:nomana', () => Audio.play('permission'));

    // the cat
    bus.on('donut:down', () => Audio.play('catyowl'));
    bus.on('donut:revive', () => { Audio.play('catpurr'); Audio.play('waffle'); });

    // money, bosses, ground
    bus.on('credits:change', ({ delta }) => { if (delta > 0) Audio.play('coinflick'); });
    bus.on('mob:spawn', ({ mob }) => { if (mob?.def?.boss) Audio.play('bossroar'); });
    bus.on('mob:aggro', ({ mob }) => { if (mob?.def?.boss) Audio.play('bossroar'); });
    bus.on('mob:die', ({ boss }) => { if (boss) Audio.play('elslam'); });
    bus.on('fx:carnage', () => Audio.play('elslam'));

    // menu ticks: the UI lane does not have to lift a finger for this
    document.addEventListener('pointerover', (e) => {
      const t = e.target;
      if (t && t.closest && t.closest('button, .btn')) Audio.play('uiHover');
    }, { passive: true });
  },
};

/* ---------------------------------------------------------- telemetry tick

   main.js owns the frame loop, so it cannot be asked for an audio update. This
   tick is a few float comparisons: it reads the handle main.js already
   publishes and turns movement into footsteps, floor changes into ambience,
   and Waffle's mood into purring. Everything is guarded — audio is optional. */

let tickStarted = false;
let lastMs = 0;
let scoreLive = false;

function startTick() {
  if (tickStarted) return;
  tickStarted = true;
  lastMs = performance.now();
  const loop = () => {
    requestAnimationFrame(loop);
    try { tickBody(); } catch { /* audio may never break a frame */ }
  };
  requestAnimationFrame(loop);
}

function tickBody() {
  const nowMs = performance.now();
  let dt = (nowMs - lastMs) / 1000;
  lastMs = nowMs;
  if (!(dt > 0) || dt > 0.5) dt = 0.016;
  if (!ctx || !started) return;
  if (ctx.state !== 'running') return;      // no clock, no cues

  // ---- the run drives the score ----
  const live = State.phase === 'playing' || State.phase === 'looting' || State.phase === 'transition';
  if (live !== scoreLive) {
    scoreLive = live;
    if (live) Audio.startMusic(); else Audio.stopMusic();
  }
  music.intensity += (music.target - music.intensity) * Math.min(1, dt * 2.5);

  // ---- ambience follows the floor ----
  if ((State.floor || 1) !== amb.index) Audio.setTheme(State.floor || 1);
  if (Math.random() < amb.dripRate * dt) Audio.play('drip');

  // ---- crowd swell / dip ----
  crowd.now += (crowd.target - crowd.now) * Math.min(1, dt * 1.5);
  crowd.kick = Math.max(0, crowd.kick - dt * 1.1);
  if (amb.crowdGain) {
    const g = (0.010 + crowd.now * 0.05) * amb.crowdMul + crowd.kick * 0.03;
    amb.crowdGain.gain.value = Math.max(0.0001, g);
  }

  const handle = window.__DUNGEON_BAIT__;
  if (!handle) return;
  const p = handle.player;
  if (live && p?.pos) footsteps(p);
  watchCat();
}

function footsteps(p) {
  if (!walk.has) { walk.x = p.pos.x; walk.z = p.pos.z; walk.has = true; return; }
  const dx = p.pos.x - walk.x;
  const dz = p.pos.z - walk.z;
  walk.x = p.pos.x;
  walk.z = p.pos.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d > 3) { walk.dist = 0; return; }        // teleport or a floor swap
  if (d < 0.0006) { walk.dist *= 0.94; return; } // standing still: settle
  walk.dist += d;
  const stride = p.sprintHeld ? 2.35 : 1.9;
  if (walk.dist >= stride) {
    walk.dist = 0;
    Audio.play('footstep', { sprint: !!p.sprintHeld });
  }
}

/* A treat pushes her attitude up in one jump; that is the audible one. */
function watchCat() {
  const d = State.donut;
  if (!d) return;
  if (!cat.has) { cat.has = true; cat.attitude = d.attitude; cat.treats = d.treats; return; }
  const jumped = d.attitude - cat.attitude > 8 || d.treats < cat.treats;
  cat.attitude = d.attitude;
  cat.treats = d.treats;
  if (jumped) Audio.play('catpurr');
}

/* ----------------------------------------------------------- the band */

function musicPump() {
  if (!ctx || !music.running) return;
  const ahead = ctx.currentTime + 0.25;
  const now = ctx.currentTime;
  // overall level breathes with hype; individual layers gate below
  musicGain.gain.value = 0.18 + music.intensity * 0.62;

  let guard = 0;
  while (music.next < ahead && guard++ < 8) {
    scheduleStep(music.step, music.next - now);
    music.step = (music.step + 1) % MUSIC_STEPS;
    music.next += MUSIC_STEP;
  }
}

/* one 16th of an 8-bar loop. Kick/hats/snare/lead switch on with intensity so
   the same four bars read calm at DEAD AIR and percussive at VIRAL. */
function scheduleStep(step, at) {
  const I = music.intensity;
  const s = step % 16;
  const bar = Math.floor(step / 16) % 8;
  const root = BASS_LINE[bar % 4];
  const dest = musicGain;

  // always: one low pulse per bar, the heartbeat of the format. The sub is
  // inaudible on laptop speakers, so the octave above it carries the note.
  if (s === 0) {
    Audio.tone({ freq: root, type: 'triangle', dur: 1.1, gain: 0.14, at, dest });
    Audio.tone({ freq: root * 0.5, type: 'sine', dur: 1.2, gain: 0.10, at, dest });
  }

  if (I > 0.14 && (s % 8 === 0 || (I > 0.55 && s === 14))) {
    Audio.tone({ freq: 116, type: 'sine', dur: 0.16, gain: 0.22 + I * 0.22, slideTo: 40, at, dest });
  }
  if (I > 0.34 && s % 2 === 1) {
    Audio.noise({ dur: 0.03, gain: 0.012 + I * 0.035, filter: 7200, type: 'highpass', at, dest });
  }
  if (I > 0.58 && (s === 4 || s === 12)) {
    Audio.noise({ dur: 0.11, gain: 0.03 + I * 0.13, filter: 1900, type: 'bandpass', q: 0.9, at, dest });
    Audio.tone({ freq: 190, type: 'triangle', dur: 0.08, gain: 0.06, at, dest });
  }
  if (s % 4 === 0) {
    Audio.tone({ freq: root, type: 'sawtooth', dur: 0.26, gain: 0.07 + I * 0.09, at, dest });
  }
  if (I > 0.72 && s % 2 === 0) {
    const n = ARP[(step >> 1) % ARP.length];
    Audio.tone({ freq: root * 4 * Math.pow(2, n / 12), type: 'square', dur: 0.09, gain: 0.02 + I * 0.045, at, dest });
  }
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

// headless checks need a handle; main.js does not export Audio, and this lane
// may not edit main.js.
window.__AUDIO__ = Audio;
