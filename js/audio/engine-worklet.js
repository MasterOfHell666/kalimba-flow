import { EngineCore } from "./engine-core.js";
import { PluckDetector } from "./pluck-detector.js";

/**
 * The song engine on the audio thread: renders every block of the output with [EngineCore], so the
 * screen's work never delays a note. Commands come from the screen (engine.js) between blocks; back
 * go the engine's new marks and its state whenever it changes, with the last command taken.
 *
 * While the microphone listens, its input comes in on the same frames as the output goes out, and
 * a [PluckDetector] finds the tines plucked in it: they go back with the frame their sound began.
 */
class EngineProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = new EngineCore(sampleRate);
    this.marks = [];
    this.core.onMark = (frame, beat, rate, end) => this.marks.push([frame, beat, rate, end]);
    this.ack = 0;
    this.sent = null;
    this.detector = null;
    /** The frame of the detector's first sample: the microphone's input goes on without a break. */
    this.detectorStart = -1;
    /** Tines heard and not sent yet: [tine, frame, sure]. */
    this.heard = [];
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
      case "listen":
        this.detector = new PluckDetector(sampleRate, m.pitches, m.tables);
        this.detector.sensitivity = m.sensitivity;
        this.detectorStart = -1;
        break;
      case "sensitivity":
        if (this.detector) this.detector.sensitivity = m.value;
        break;
      case "stopListening":
        this.detector = null;
        break;
    }
    this.ack = m.seq;
  }

  process(inputs, outputs) {
    this.core.render(outputs[0][0], currentFrame);
    const input = inputs[0][0];
    if (this.detector && input) {
      if (this.detectorStart < 0) this.detectorStart = currentFrame;
      for (const h of this.detector.process(input)) this.heard.push([h.tine, this.detectorStart + h.frame, h.sure]);
    }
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
    if (!changed && this.marks.length === 0 && this.heard.length === 0) return;
    this.port.postMessage({ state, marks: this.marks, heard: this.heard });
    this.marks = [];
    this.heard = [];
    this.sent = state;
  }
}

registerProcessor("kalimba-engine", EngineProcessor);
