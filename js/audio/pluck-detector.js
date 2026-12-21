// A port of the Android app's audio/PluckDetector.kt. It runs inside the engine worklet; its tables
// are worked out on the screen's thread (PluckDetector.tables), which a worklet must not hold up.

const HISTORY = 512; // hops of levels kept, about half a second
const RESPONSE_HOPS = 300;

/** A click is a hop with this many times the energy of the hops [CLICK_GAP] to [CLICK_REF] before it, */
const CLICK_JUMP = 4;
const CLICK_REF = 10;
const CLICK_GAP = 2;
/** looked for this many hops before and after the start found from a band (after: a finger damps a ringing tine before plucking it). */
const CLICK_BEFORE = 40;
const CLICK_AFTER = 40;

/** A band reaches this share of the distance to the nearest tine in pitch. */
const GAP_SHARE = 0.3;
const MIN_CUTOFF = 4;
const MAX_CUTOFF = 40;

/** A rise is measured over this many time constants of the band filter. */
const RISE_TAUS = 2.5;
const MIN_LOOKBACK = 15;
const MAX_LOOKBACK = 150;

/** Hops after the first rise during which other tines join the same pluck, e.g. a chord. */
const CLUSTER = 50;
const WARMUP = 100;
const MAX_WAIT = 300;

/** A tine plucked is heard again no sooner than this many hops later. */
const MIN_REARM = 60;
const PEAK_DROP = 0.95;

/** The noise floor moves up 4 dB a second, down 1 dB; a level this far above it is a signal and doesn't move it. */
const FLOOR_UP = 10 ** (4 / 20 / 1000);
const FLOOR_DOWN = 10 ** (-1 / 20 / 1000);
const SIGNAL = 3;

/** A pluck rises this many times above the noise floor, */
const NOISE_MULT = 4;
/** by this share of the level it rises from (a ringing tine plucked again), */
const REL_RISE = 0.5;
/**
 * and by this much at the middle sensitivity, in input amplitude. The phone's own speaker at a
 * low volume, heard through its unprocessed microphone, comes in at about 0.002.
 */
const MIN_LEVEL = 0.0012;

/** A rise this share of the threshold counts only where the song expects the tine. */
const WEAK = 0.5;
/** A rise must be this many times what other tines can leak into its band. */
const LEAK_MARGIN = 2.5;
const LEAK_SPREAD = 12;
/** A rise may be an overtone when a lower tine was plucked more than twice as loud. */
const OVERTONE_SHARE = 0.5;
/** A band's own rise is taken as at least this share when it estimates how loud the pluck was. */
const MIN_SHAPE = 0.1;

/**
 * Finds plucked tines in microphone input (REQUIREMENTS.md, section 12). The tines' pitches are
 * known, so instead of guessing an arbitrary pitch every tine's frequency is followed by a band
 * filter of its own, as narrow as its nearest neighbor in pitch requires; a pluck is a fast rise of
 * a band's level above what it was before. A ringing or decaying tine doesn't count again.
 *
 * The start of a sound reaches every band for a moment, and a pluck keeps leaking into the bands
 * close to it: a rise is dropped when the plucks around it explain it. How much a pluck of one tine
 * shows in the band of another, moment by moment after it begins, is worked out in advance by
 * running the filters on a pure tone. A rise that may be an overtone of a lower tine is reported
 * as not sure.
 *
 * Input goes through [process] in blocks of any size; the bands are measured once per millisecond.
 * A tine heard: { tine, frame (the input frame where its sound began), amplitude (how loud, in
 * input amplitude), sure }. Not sure: a pluck too soft to be taken on its own, or one that may be
 * an overtone of a lower tine; such a tine counts only where the song expects it.
 */
export class PluckDetector {
  constructor(sampleRate, pitches, tables = PluckDetector.tables(sampleRate, pitches)) {
    /** 0..1: the higher, the softer a pluck is heard. */
    this.sensitivity = 0.5;
    const count = (this.count = pitches.length);
    const { hop, freq, coef } = setup(sampleRate, pitches);
    this.hop = hop;
    this.pitch = Int32Array.from(pitches);
    this.freq = freq;
    /** The band filter's time constant in hops. */
    this.tauHops = Float64Array.from(coef, (a) => -1000 / (sampleRate * Math.log(a)));
    /** Hops a rise is measured over: about the band filter's rise time. */
    this.lookback = Int32Array.from(this.tauHops, (tau) => clamp(Math.round(RISE_TAUS * tau), MIN_LOOKBACK, MAX_LOOKBACK));
    this.bands = Array.from({ length: count }, (_, t) => new Band(freq[t], coef[t], sampleRate));
    this.response = tables.response;
    this.leakBound = tables.leakBound;
    /** How much a ringing tone of tine u shows in the band of c once its start has passed: [c * count + u]. */
    this.steadyLeak = new Float32Array(count * count);
    for (let c = 0; c < count; c++) {
      for (let u = 0; u < count; u++) if (u !== c) this.steadyLeak[c * count + u] = this.response[(c * count + u) * RESPONSE_HOPS + RESPONSE_HOPS - 1];
    }

    /** Each band's level per hop. */
    this.levels = Array.from({ length: count }, () => new Float32Array(HISTORY));
    this.floor = new Float32Array(count);
    /** Per hop, the energy of the input's second difference: the click of a finger on a tine, above the tones. */
    this.click = new Float32Array(HISTORY);
    this.x1 = 0;
    this.x2 = 0;

    // After a pluck a tine waits for its level to peak; the next rise is measured from there.
    this.waiting = new Uint8Array(count);
    this.peak = new Float32Array(count);
    this.peakHop = new Float64Array(count);
    this.triggerHop = new Float64Array(count);
    this.armedFrom = new Float64Array(count);

    /** Rises waiting for their cluster to close: { tine, hop, from, base, threshold }. */
    this.candidates = [];
    this.clusterEnd = -1;
    /** Plucks found lately: { tine, start (the hop where it began), amplitude }. */
    this.recent = [];

    this.block = new Float32Array(hop);
    this.filled = 0;
    this.hops = 0;
  }

  /**
   * response[(c * count + u) * RESPONSE_HOPS + h]: the level in the band of tine c, h hops after a
   * tone of tine u with amplitude 1 began; c = u is how a band rises on its own tine.
   * leakBound, laid out alike: the most a tone of tine u leaks into the band of c around h hops
   * after it began. A leak swings with the difference of the frequencies, and a real tone doesn't
   * follow the pure one exactly: the highest of the nearby moments is taken.
   */
  static tables(sampleRate, pitches) {
    const count = pitches.length;
    const { hop, freq, coef } = setup(sampleRate, pitches);
    const response = new Float32Array(count * count * RESPONSE_HOPS);
    const block = new Float32Array(hop);
    for (let u = 0; u < count; u++) {
      const w = (2 * Math.PI * freq[u]) / sampleRate;
      const tone = new Float32Array(RESPONSE_HOPS * hop);
      for (let n = 0; n < tone.length; n++) tone[n] = Math.sin(w * n);
      for (let c = 0; c < count; c++) {
        const band = new Band(freq[c], coef[c], sampleRate);
        const at = (c * count + u) * RESPONSE_HOPS;
        for (let h = 0; h < RESPONSE_HOPS; h++) {
          block.set(tone.subarray(h * hop, (h + 1) * hop));
          band.filter(block);
          response[at + h] = band.level;
        }
      }
    }
    const leakBound = new Float32Array(response.length);
    for (let pair = 0; pair < count * count; pair++) {
      const at = pair * RESPONSE_HOPS;
      for (let h = 0; h < RESPONSE_HOPS; h++) {
        let m = 0;
        for (let k = Math.max(0, h - LEAK_SPREAD); k <= Math.min(RESPONSE_HOPS - 1, h + LEAK_SPREAD); k++) m = Math.max(m, response[at + k]);
        leakBound[at + h] = m;
      }
    }
    return { response, leakBound };
  }

  /** Feeds [n] samples of [input]; returns the tines found to have been plucked, if any. */
  process(input, n = input.length) {
    let found = null;
    let i = 0;
    while (i < n) {
      const take = Math.min(this.hop - this.filled, n - i);
      this.block.set(input.subarray(i, i + take), this.filled);
      this.filled += take;
      i += take;
      if (this.filled === this.hop) {
        this.filled = 0;
        const heard = this.analyzeHop();
        if (heard) (found ??= []).push(...heard);
      }
    }
    return found ?? [];
  }

  analyzeHop() {
    const now = this.hops++;
    const at = slot(now);
    let energy = 0;
    for (const x of this.block) {
      const d = x - 2 * this.x1 + this.x2;
      energy += d * d;
      this.x2 = this.x1;
      this.x1 = x;
    }
    this.click[at] = energy;
    for (let t = 0; t < this.count; t++) {
      this.bands[t].filter(this.block);
      this.levels[t][at] = this.bands[t].level;
    }
    if (now < WARMUP) {
      for (let t = 0; t < this.count; t++) this.floor[t] = Math.max(this.floor[t], this.levels[t][at]);
      return null;
    }
    const softest = MIN_LEVEL * 10 ** ((0.5 - this.sensitivity) * 2);

    for (let t = 0; t < this.count; t++) {
      const level = this.levels[t][at];
      // The noise floor: about the level exceeded a fifth of the time, not moved by plucks.
      if (level < this.floor[t]) {
        this.floor[t] *= FLOOR_DOWN;
      } else if (level < this.floor[t] * SIGNAL) {
        this.floor[t] *= FLOOR_UP;
      }
      if (this.waiting[t]) {
        // Rearmed once the level has peaked, or after a while for a pluck that kept rising.
        if (level > this.peak[t]) {
          this.peak[t] = level;
          this.peakHop[t] = now;
        } else if ((now - this.triggerHop[t] >= MIN_REARM && level < this.peak[t] * PEAK_DROP) || now - this.triggerHop[t] > MAX_WAIT) {
          this.waiting[t] = 0;
          this.armedFrom[t] = this.peakHop[t];
        }
        continue;
      }
      const from = Math.max(now - this.lookback[t], this.armedFrom[t]);
      const base = this.lowest(this.levels[t], from, now);
      const threshold = Math.max(Math.max(REL_RISE * base, this.floor[t] * NOISE_MULT), softest);
      const rise = level - base;
      // Leaks of other ringing tines beat in the band, going up and down by up to twice their sum.
      if (rise > WEAK * threshold && rise > LEAK_MARGIN * this.ringingLeak(t, at)) {
        if (this.candidates.length === 0) this.clusterEnd = now + CLUSTER;
        this.candidates.push({ tine: t, hop: now, from, base, threshold });
        this.waiting[t] = 1;
        this.peak[t] = level;
        this.peakHop[t] = now;
        this.triggerHop[t] = now;
      }
    }
    if (this.candidates.length === 0 || now < this.clusterEnd) return null;
    const heard = this.judge(now);
    this.candidates = [];
    return heard;
  }

  /**
   * Decides on the rises of a closed cluster, measured now: the loudest pluck first (how loud,
   * from the rise and how far the band has risen by now), each against the plucks taken before it.
   * (Not the largest rise first: a finger damping a ringing tine to pluck it again holds back its
   * own band's rise, while the neighbors' bands catch the change at once.)
   */
  judge(now) {
    const at = slot(now);
    const count = this.count;
    this.recent = this.recent.filter((o) => now - o.start < RESPONSE_HOPS - 1);
    const rises = [];
    for (const c of this.candidates) {
      const rise = this.levels[c.tine][at] - c.base;
      if (rise < WEAK * c.threshold) {
        this.rearm(c); // a flicker that didn't keep rising
        continue;
      }
      const start = this.onset(c, now);
      const shape = this.response[(c.tine * count + c.tine) * RESPONSE_HOPS + age(now, start)];
      rises.push({ c, rise, start, amplitude: rise / Math.max(shape, MIN_SHAPE) });
    }
    rises.sort((a, b) => b.amplitude - a.amplitude);

    const heard = [];
    const fresh = new Float32Array(count);
    for (const r of rises) {
      const t = r.c.tine;
      fresh.fill(0);
      for (const o of this.recent) {
        if (o.tine !== t) fresh[o.tine] = Math.max(fresh[o.tine], o.amplitude * this.leakBound[(t * count + o.tine) * RESPONSE_HOPS + age(now, o.start)]);
      }
      let leak = 0;
      for (let u = 0; u < count; u++) leak += Math.max(fresh[u], this.levels[u][at] * this.steadyLeak[t * count + u]);
      if (r.rise < LEAK_MARGIN * leak) {
        this.rearm(r.c);
        continue;
      }
      const overtone = this.recent.some(
        (o) => this.pitch[o.tine] < this.pitch[t] && isOvertone(this.freq[t] / this.freq[o.tine]) && o.amplitude * OVERTONE_SHARE > r.amplitude,
      );
      this.recent.push({ tine: t, start: r.start, amplitude: r.amplitude });
      heard.push({ tine: t, frame: this.startFrame(r.start, now), amplitude: r.amplitude, sure: r.rise >= r.c.threshold && !overtone });
    }
    return heard;
  }

  /**
   * A rise not taken may still be the start of a pluck that a neighbor's start hid: the tine
   * goes on measuring its rise from where it was.
   */
  rearm(c) {
    this.waiting[c.tine] = 0;
    this.armedFrom[c.tine] = c.from;
  }

  /**
   * The hop where a sound began: the band's level rises fastest one time constant after a tone
   * starts. (The lowest point before the rise would do no better: the start of a neighbor's sound,
   * or a finger damping the tine, makes a dip before it.)
   */
  onset(c, now) {
    const history = this.levels[c.tine];
    let steepest = c.hop;
    let slope = -Infinity;
    for (let h = c.from + 1; h <= now; h++) {
      const d = history[slot(h)] - history[slot(h - 1)];
      if (d > slope) {
        slope = d;
        steepest = h;
      }
    }
    return clamp(steepest - this.tauHops[c.tine], c.from, now);
  }

  /**
   * The frame where a sound began: at the click of the pluck when there is one near the start
   * found from the band's level, which a ringing neighbor can shift by tens of milliseconds.
   */
  startFrame(start, now) {
    let best = -1;
    const from = Math.max(Math.trunc(start) - CLICK_BEFORE, Math.max(CLICK_REF, this.hops - HISTORY + CLICK_REF));
    const to = Math.min(Math.trunc(start) + CLICK_AFTER, now);
    for (let h = from; h <= to; h++) {
      let ref = 0;
      for (let k = h - CLICK_REF; k < h - CLICK_GAP; k++) ref += this.click[slot(k)];
      ref /= CLICK_REF - CLICK_GAP;
      // The click nearest to that start: in a strummed chord every tine has its own.
      if (this.click[slot(h)] > CLICK_JUMP * Math.max(ref, 1e-12) && (best < 0 || Math.abs(h - start) < Math.abs(best - start))) best = h;
    }
    return best >= 0 ? best * this.hop + Math.floor(this.hop / 2) : Math.trunc((start + 1) * this.hop);
  }

  lowest(history, from, to) {
    let m = Infinity;
    for (let h = Math.max(from, Math.max(0, to - HISTORY + 1)); h <= to; h++) m = Math.min(m, history[slot(h)]);
    return m;
  }

  /** The most the other tines ringing now can show in the band of [t]. */
  ringingLeak(t, at) {
    let sum = 0;
    for (let u = 0; u < this.count; u++) sum += this.levels[u][at] * this.steadyLeak[t * this.count + u];
    return sum;
  }
}

/** The hop and the band filters of the tines, the same for the detector and its tables. */
function setup(sampleRate, pitches) {
  const count = pitches.length;
  const hop = Math.max(1, Math.floor(sampleRate / 1000));
  const freq = Float64Array.from(pitches, (p) => 440 * 2 ** ((p - 69) / 12));
  /** One-pole low-pass coefficient per tine, applied twice: the band around the tine's frequency. */
  const coef = Float64Array.from({ length: count }, (_, t) => {
    let gap = Infinity;
    for (let u = 0; u < count; u++) if (pitches[u] !== pitches[t]) gap = Math.min(gap, Math.abs(freq[u] - freq[t]));
    if (gap === Infinity) gap = 100;
    const cutoff = clamp(GAP_SHARE * gap, MIN_CUTOFF, MAX_CUTOFF);
    return Math.exp((-2 * Math.PI * cutoff) / sampleRate);
  });
  return { hop, freq, coef };
}

function slot(h) {
  return h % HISTORY;
}

function age(now, start) {
  return clamp(Math.round(now - start), 0, RESPONSE_HOPS - 1);
}

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

/** Whether a frequency ratio is an overtone of a tine: harmonics 2 to 4, or the tine's own bending mode near 6.3. */
function isOvertone(ratio) {
  return [2, 3, 4].some((k) => Math.abs(ratio / k - 1) < 0.03) || (ratio >= 5.8 && ratio <= 6.8);
}

/**
 * One tine's band: the input shifted by the tine's frequency down to 0 Hz with a rotating
 * phasor, then low-passed twice. [level] is the amplitude of the tine's frequency.
 */
class Band {
  constructor(frequency, a, sampleRate) {
    this.a = a;
    this.cw = Math.cos((2 * Math.PI * frequency) / sampleRate);
    this.sw = Math.sin((2 * Math.PI * frequency) / sampleRate);
    this.pr = 1;
    this.pi = 0;
    this.r1 = 0;
    this.i1 = 0;
    this.r2 = 0;
    this.i2 = 0;
    this.level = 0;
  }

  filter(block) {
    const b = 1 - this.a;
    const { cw, sw } = this;
    let { pr, pi, r1, i1, r2, i2 } = this;
    for (let k = 0; k < block.length; k++) {
      const x = block[k];
      r1 += b * (x * pr - r1);
      i1 += b * (x * pi - i1);
      r2 += b * (r1 - r2);
      i2 += b * (i1 - i2);
      // The phasor turns by -w: e^(-iw(k+1)) = e^(-iwk) * (cos w - i sin w).
      const nr = pr * cw + pi * sw;
      pi = pi * cw - pr * sw;
      pr = nr;
    }
    // Rounding errors would slowly change the phasor's length.
    const norm = 1 / Math.sqrt(pr * pr + pi * pi);
    this.pr = pr * norm;
    this.pi = pi * norm;
    this.r1 = r1;
    this.i1 = i1;
    this.r2 = r2;
    this.i2 = i2;
    // A sine of amplitude A shifted to 0 Hz is A/2.
    this.level = Math.fround(2 * Math.sqrt(r2 * r2 + i2 * i2));
  }
}
