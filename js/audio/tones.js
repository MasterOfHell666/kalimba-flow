// Ready-to-mix mono sounds: one per pitch, plus the metronome's click and its accented click.

const CLICK_HZ = 3000;
const ACCENT_HZ = 3600;
const CLICK_ATTACK = 0.003;

// The kalimba is synthesised until real tine samples are recorded (REQUIREMENTS.md, section 11);
// the recipe is the converter's web/audio.js and the Android app's SynthToneBank, so all sound
// alike. Sample-based tones will replace these functions without changes to the engine.

export function clickTone(sampleRate) {
  return renderClick(CLICK_HZ, 0.35, sampleRate);
}

/** The first beat of a measure: higher and louder. */
export function accentTone(sampleRate) {
  return renderClick(ACCENT_HZ, 0.5, sampleRate);
}

export function renderKalimba(pitch, sampleRate, velocity = 0.8) {
  const f = 440 * 2 ** ((pitch - 69) / 12);
  const decay = Math.min(3.2, Math.max(0.9, 3.2 - (pitch - 53) * 0.05));
  const out = new Float32Array(Math.floor((decay + 0.1) * sampleRate));

  addDecayingSine(out, sampleRate, f, 0.55 * velocity, 0.003, decay);
  // A tine is a cantilever: its first overtone sits near 6.27x the fundamental and dies fast.
  if (f * 6.27 < 16000) addDecayingSine(out, sampleRate, f * 6.27, 0.12 * velocity, 0.002, 0.25);

  // The pluck: a short band-passed noise burst around 3 kHz.
  const clickEnv = envelope(0.05 * velocity, 0.001, 0.02);
  const band = bandPass(3000, 1, sampleRate);
  const noise = seededRandom(pitch);
  const clickLength = Math.min(out.length, Math.floor(0.03 * sampleRate));
  for (let i = 0; i < clickLength; i++) out[i] += band(noise() * 2 - 1) * clickEnv(i / sampleRate);
  return out;
}

/**
 * A short beep high above the tines, starting softly: an abrupt start would sound in every
 * band of the note recognition for a moment.
 */
function renderClick(frequency, peak, sampleRate) {
  const out = new Float32Array(Math.floor(0.06 * sampleRate));
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    const attack = t < CLICK_ATTACK ? 0.5 - 0.5 * Math.cos((Math.PI * t) / CLICK_ATTACK) : 1;
    out[i] = peak * Math.sin(2 * Math.PI * frequency * t) * attack * Math.exp(-t / 0.012);
  }
  return out;
}

/** A sine under [envelope]'s shape, computed incrementally instead of sin() and pow() per sample. */
function addDecayingSine(out, sampleRate, f, peak, attack, decay) {
  const w = (2 * Math.PI * f) / sampleRate;
  const k = 2 * Math.cos(w);
  let y1 = Math.sin(-w); // sine recurrence: sin(n w) = 2 cos(w) sin((n-1) w) - sin((n-2) w)
  let y2 = Math.sin(-2 * w);
  const attackN = Math.max(1, Math.floor(attack * sampleRate));
  const decayN = Math.max(1, Math.floor(decay * sampleRate));
  const ratio = (0.0001 / peak) ** (1 / decayN);
  let env = peak;
  for (let i = 0; i < out.length; i++) {
    const y = k * y1 - y2;
    y2 = y1;
    y1 = y;
    let e;
    if (i < attackN) {
      e = (peak * i) / attackN;
    } else if (i < attackN + decayN) {
      e = env;
      env *= ratio;
    } else {
      e = 0.0001;
    }
    out[i] += y * e;
  }
}

/**
 * Web Audio's envelope from audio.js, used for the short pluck noise: a linear rise to [peak]
 * over [attack] seconds, then an exponential fall to 0.0001 over [decay] seconds.
 */
function envelope(peak, attack, decay) {
  return (t) => {
    if (t < attack) return (peak * t) / attack;
    if (t < attack + decay) return peak * (0.0001 / peak) ** ((t - attack) / decay);
    return 0.0001;
  };
}

/** RBJ band-pass with 0 dB peak gain, as Web Audio's BiquadFilterNode "bandpass". */
function bandPass(frequency, q, sampleRate) {
  const w0 = (2 * Math.PI * frequency) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w0)) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** The same noise for a pitch every time (mulberry32), as the Android bank seeds its noise by pitch. */
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
