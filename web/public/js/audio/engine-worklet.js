import { EngineCore } from "./engine-core.js";

/**
 * The song engine on the audio thread: renders every block of the output with [EngineCore], so the
 * screen's work never delays a note. Commands come from the screen (engine.js) between blocks; back
 * go the engine's new marks and its state whenever it changes, with the last command taken.
 */
class EngineProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = new EngineCore(sampleRate);
    this.marks = [];
    this.core.onMark = (frame, beat, rate, end) => this.marks.push([frame, beat, rate, end]);
    this.ack = 0;
    this.sent = null;
    this.port.onmessage = (e) => this.command(e.data);
  }

  command(m) {
    const core = this.core;
    switch (m.type) {
      case "tones":
        for (const [pitch, data] of m.tones) core.tones.set(pitch, data);
        if (m.click) {
          core.click = m.click;
          core.accent = m.accent;
        }
        break;
      case "load":
        core.load(m.song);
        break;
      case "play":
        core.play();
        break;
      case "pause":
        core.pause();
        break;
      case "stop":
        core.stop();
        break;
      case "seek":
        core.seek(m.beat);
        break;
      case "tempoFactor":
        core.setTempoFactor(m.factor);
        break;
      case "loop":
        core.setLoop(m.first, m.last, m.gap);
        break;
      case "clearLoop":
        core.clearLoop();
        break;
      case "startBeat":
        core.setStartBeat(m.beat);
        break;
      case "metronome":
        core.setMetronome(m.on, m.bpm, m.sync);
        break;
      case "clickGrid":
        core.setClickGrid(m.beats, m.accents);
        break;
      case "songMuted":
        core.setSongMuted(m.muted);
        break;
      case "waiting":
        core.setWaiting(m.on);
        break;
      case "release":
        core.release(m.event);
        break;
    }
    this.ack = m.seq;
  }

  process(inputs, outputs) {
    this.core.render(outputs[0][0], currentFrame);
    this.report();
    return true;
  }

  report() {
    const core = this.core;
    const state = {
      ack: this.ack,
      playing: core.playing,
      atEnd: core.isAtEnd(),
      seeks: core.seeks,
      seekBeat: core.seekBeat,
      seekFrame: core.seekFrame,
      awaited: core.awaitedEvent(),
    };
    const sent = this.sent;
    const changed = !sent || Object.keys(state).some((key) => state[key] !== sent[key]);
    if (!changed && this.marks.length === 0) return;
    this.port.postMessage({ state, marks: this.marks });
    this.marks = [];
    this.sent = state;
  }
}

registerProcessor("kalimba-engine", EngineProcessor);
