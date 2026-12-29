// Sound synthesis and playback scheduling (Web Audio).
// The kalimba is synthesised until real tine samples are recorded; the original MIDI uses
// simple per-family synth voices, enough to recognise the parts by ear.

import { setAudioSession } from "../js/audio/engine.js";

const mtof = (pitch) => 440 * 2 ** ((pitch - 69) / 12);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.voices = new Set();
  }

  // Browsers only allow audio after a user gesture, so the context is created lazily.
  ensure() {
    if (!this.ctx) {
      // iOS treats Web Audio as ambient sound by default, which the ring/silent switch mutes.
      setAudioSession("playback");
      this.ctx = new AudioContext();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.compressor);
      const length = Math.floor(this.ctx.sampleRate * 0.5);
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  _voice(end) {
    const out = this.ctx.createGain();
    out.connect(this.master);
    const voice = { out, sources: [] };
    this.voices.add(voice);
    voice.add = (source, start) => {
      source.start(start);
      source.stop(end);
      voice.sources.push(source);
      return source;
    };
    voice.timer = setTimeout(() => this._release(voice), (end - this.ctx.currentTime) * 1000 + 100);
    return voice;
  }

  _release(voice) {
    clearTimeout(voice.timer);
    for (const s of voice.sources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    voice.out.disconnect();
    this.voices.delete(voice);
  }

  stopAll() {
    for (const voice of [...this.voices]) this._release(voice);
  }

  _osc(type, freq) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    return osc;
  }

  _env(at, peak, attack, decayTo, decayTime) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(Math.max(decayTo, 0.0001), at + attack + decayTime);
    return g;
  }

  kalimba(at, pitch, velocity = 0.8) {
    const f = mtof(pitch);
    const decay = clamp(3.2 - (pitch - 53) * 0.05, 0.9, 3.2);
    const voice = this._voice(at + decay + 0.1);

    const fundamental = this._env(at, 0.55 * velocity, 0.003, 0.0001, decay);
    fundamental.connect(voice.out);
    voice.add(this._osc("sine", f), at).connect(fundamental);

    // A tine is a cantilever: its first overtone sits near 6.27x the fundamental and dies fast.
    if (f * 6.27 < 16000) {
      const overtone = this._env(at, 0.12 * velocity, 0.002, 0.0001, 0.25);
      overtone.connect(voice.out);
      voice.add(this._osc("sine", f * 6.27), at).connect(overtone);
    }

    const click = this.ctx.createBufferSource();
    click.buffer = this.noise;
    const band = this.ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 3000;
    const clickGain = this._env(at, 0.05 * velocity, 0.001, 0.0001, 0.02);
    voice.add(click, at).connect(band).connect(clickGain).connect(voice.out);
  }

  gm(at, duration, pitch, velocity, program, isDrum) {
    const vel = velocity / 127;
    if (isDrum) return this._drum(at, pitch, vel);

    const family = program >> 3;
    const [type, attack, sustain, release, bright] = GM_FAMILIES[family] ?? GM_FAMILIES[0];
    const f = mtof(pitch);
    const end = at + Math.max(duration, 0.05);
    const voice = this._voice(end + release + 0.05);

    const g = this.ctx.createGain();
    const peak = 0.22 * vel;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.setTargetAtTime(peak * sustain, at + attack, 0.3);
    g.gain.setTargetAtTime(0, end, release / 4);

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = Math.min(f * bright, 9000);
    voice.add(this._osc(type, f), at).connect(filter).connect(g).connect(voice.out);
  }

  _drum(at, pitch, vel) {
    const voice = this._voice(at + 0.4);
    if (pitch === 35 || pitch === 36) {
      const osc = this._osc("sine", 150);
      osc.frequency.setValueAtTime(150, at);
      osc.frequency.exponentialRampToValueAtTime(45, at + 0.25);
      const g = this._env(at, 0.6 * vel, 0.002, 0.0001, 0.3);
      voice.add(osc, at).connect(g).connect(voice.out);
      return;
    }
    const hat = [42, 44, 46].includes(pitch);
    const snare = pitch === 38 || pitch === 40;
    const filter = this.ctx.createBiquadFilter();
    filter.type = hat ? "highpass" : "bandpass";
    filter.frequency.value = hat ? 7000 : snare ? 1800 : 900;
    const length = pitch === 46 ? 0.3 : hat ? 0.05 : 0.18;
    const g = this._env(at, (hat ? 0.15 : 0.35) * vel, 0.001, 0.0001, length);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    voice.add(src, at).connect(filter).connect(g).connect(voice.out);
  }
}

// Per General MIDI family (program / 8): waveform, attack, sustain level, release, filter brightness.
const GM_FAMILIES = [
  ["triangle", 0.005, 0.25, 0.3, 8], // piano
  ["sine", 0.002, 0.1, 0.4, 10], // chromatic percussion
  ["square", 0.02, 0.8, 0.1, 4], // organ
  ["triangle", 0.003, 0.2, 0.2, 6], // guitar
  ["sawtooth", 0.005, 0.6, 0.1, 2.5], // bass
  ["sawtooth", 0.08, 0.8, 0.3, 4], // strings
  ["sawtooth", 0.1, 0.8, 0.4, 3], // ensemble
  ["sawtooth", 0.03, 0.8, 0.15, 5], // brass
  ["square", 0.03, 0.8, 0.1, 4], // reed
  ["sine", 0.04, 0.85, 0.15, 6], // pipe
  ["square", 0.01, 0.8, 0.1, 6], // synth lead
  ["sawtooth", 0.2, 0.8, 0.5, 3], // synth pad
  ["triangle", 0.05, 0.6, 0.4, 4], // synth effects
  ["triangle", 0.004, 0.2, 0.3, 6], // ethnic
  ["sine", 0.002, 0.1, 0.2, 8], // percussive
  ["triangle", 0.01, 0.5, 0.2, 4], // sound effects
];

// Schedules timed items a little ahead of the audio clock and reports the position.
export class Player {
  constructor(engine) {
    this.engine = engine;
    this.items = [];
    this.duration = 0;
    this.rate = 1;
    this.playing = false;
    this.offset = 0; // song position (seconds) at startedAt
    this.startedAt = 0;
    this.next = 0;
    this.onPosition = () => {};
    this.onStateChange = () => {};
  }

  load(items, duration) {
    this.stop();
    this.items = items;
    this.duration = duration;
  }

  get position() {
    if (!this.playing) return this.offset;
    return Math.max(0, this.offset + (this.engine.now - this.startedAt) * this.rate);
  }

  play(from = this.offset) {
    if (!this.items.length) return;
    this.engine.ensure();
    this.engine.stopAll();
    this.offset = from >= this.duration ? 0 : from;
    this.startedAt = this.engine.now + 0.05;
    this.next = this.items.findIndex((item) => item.time >= this.offset - 1e-6);
    if (this.next < 0) this.next = this.items.length;
    this.playing = true;
    clearInterval(this.timer);
    this.timer = setInterval(() => this._schedule(), 25);
    this._schedule();
    this._frame();
    this.onStateChange(true);
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.position;
    this._halt();
  }

  stop() {
    this._halt();
    this.offset = 0;
    this.onPosition(0);
  }

  seek(time) {
    if (this.playing) this.play(time);
    else {
      this.offset = time;
      this.onPosition(time);
    }
  }

  setRate(rate) {
    if (this.playing) {
      // Re-anchor so the position stays continuous; already scheduled notes keep their times.
      this.offset = this.position;
      this.startedAt = this.engine.now;
    }
    this.rate = rate;
  }

  _halt() {
    const wasPlaying = this.playing;
    this.playing = false;
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    this.engine.stopAll();
    if (wasPlaying) this.onStateChange(false);
  }

  _schedule() {
    const now = this.engine.now;
    const horizon = now + 0.15;
    while (this.next < this.items.length) {
      const item = this.items[this.next];
      const at = this.startedAt + (item.time - this.offset) / this.rate;
      if (at > horizon) break;
      if (at >= now - 0.02) item.play(Math.max(at, now), this.rate);
      this.next++;
    }
    if (this.position >= this.duration) {
      this._halt();
      this.offset = 0;
      this.onPosition(0);
    }
  }

  _frame() {
    if (!this.playing) return;
    this.onPosition(this.position);
    this.raf = requestAnimationFrame(() => this._frame());
  }
}
