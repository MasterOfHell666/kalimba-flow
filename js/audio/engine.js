import { endBeat } from "../core/song.js";
import { MarkLog } from "./engine-core.js";
import { PluckDetector } from "./pluck-detector.js";
import { accentTone, clickTone, renderKalimba } from "./tones.js";

/**
 * Plays songs through the engine worklet (engine-worklet.js, engine-core.js): the screen's side of
 * the Android app's AudioEngine. Its methods answer at once, as the Android engine's do: a command
 * the worklet has not taken yet stands for its result.
 *
 * One engine serves the app: Safari allows a page only a few audio contexts, and the worklet and
 * the tones are made once (rendered here, handed over to the worklet). The context starts suspended; browsers let it sound only from a user's
 * touch, so the touch handlers call [resume] (play does).
 */
export class AudioEngine {
  constructor() {
    // iOS treats Web Audio as ambient sound by default, which the ring/silent switch mutes.
    setAudioSession("playback");
    this.ctx = new AudioContext({ latencyHint: "interactive" });
    this.sampleRate = this.ctx.sampleRate;
    /** Pitches whose tones the worklet has. */
    this.sent = new Set();
    this.clicksSent = false;
    this.node = null;
    /** Messages waiting for the worklet to load: [message, transfer]. */
    this.queue = [];
    this.seq = 0;
    this.marks = new MarkLog();
    this.state = { ack: 0, playing: false, atEnd: false, seeks: 0, seekBeat: 0, seekFrame: 0, awaited: -1 };
    /** Commands sent and not taken yet: { value, seq }. */
    this.pendingPlaying = null;
    this.pendingSeek = null;
    /** The microphone while it listens: its stream and the node bringing it to the worklet. */
    this.stream = null;
    this.source = null;
    /** Grows with every start and stop of listening, so a start the user called off ends there. */
    this.listening = 0;
    /** The detector's tables by the tines' pitches: they take a moment to work out. */
    this.tables = new Map();
    /** Tines heard and not polled yet: [tine, frame, sure]. */
    this.heard = [];

    this.ready = this.ctx.audioWorklet.addModule(new URL("./engine-worklet.js", import.meta.url)).then(() => {
      const node = new AudioWorkletNode(this.ctx, "kalimba-engine", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      node.port.onmessage = (e) => this.receive(e.data);
      node.connect(this.ctx.destination);
      this.node = node;
      for (const [message, transfer] of this.queue) node.port.postMessage(message, transfer);
      this.queue = null;
    });
  }

  send(message, transfer = []) {
    message.seq = ++this.seq;
    if (this.node) this.node.port.postMessage(message, transfer);
    else this.queue.push([message, transfer]);
    return message.seq;
  }

  receive(data) {
    this.state = data.state;
    for (const [frame, beat, rate, end] of data.marks) this.marks.add(frame, beat, rate, end);
    if (this.stream) this.heard.push(...data.heard);
  }

  /** Lets the sound start: call from a user's touch. */
  resume() {
    if (this.ctx.state !== "running") this.ctx.resume();
  }

  /** Renders the tones of the instrument's tines the worklet doesn't have yet, and hands them over. */
  prepare(instrument) {
    const tones = [];
    for (const tine of instrument.tines) {
      if (this.sent.has(tine.pitch)) continue;
      this.sent.add(tine.pitch);
      tones.push([tine.pitch, renderKalimba(tine.pitch, this.sampleRate)]);
    }
    const message = { type: "tones", tones };
    if (!this.clicksSent) {
      message.click = clickTone(this.sampleRate);
      message.accent = accentTone(this.sampleRate);
      this.clicksSent = true;
    }
    if (tones.length === 0 && !message.click) return;
    const transfer = tones.map(([, data]) => data.buffer);
    if (message.click) transfer.push(message.click.buffer, message.accent.buffer);
    this.send(message, transfer);
  }

  /** [loaded]: a LoadedSong; its instrument's tones are made first. */
  load(loaded) {
    this.prepare(loaded.instrument);
    const song = loaded.song;
    const seq = this.send({ type: "load", song: { events: song.events, tempo: song.tempo, endBeat: endBeat(song) } });
    this.pendingPlaying = { value: false, seq };
    this.pendingSeek = { beat: 0, seq };
  }

  play() {
    this.resume();
    this.pendingPlaying = { value: true, seq: this.send({ type: "play" }) };
  }

  pause() {
    this.pendingPlaying = { value: false, seq: this.send({ type: "pause" }) };
  }

  /** Leaving the song: it stops, and so does what still sounds. */
  stop() {
    this.pendingPlaying = { value: false, seq: this.send({ type: "stop" }) };
  }

  seek(beat) {
    this.pendingSeek = { beat, seq: this.send({ type: "seek", beat }) };
  }

  setTempoFactor(factor) {
    this.send({ type: "tempoFactor", factor });
  }

  /** Plays events [first]..[last] in a circle, with [gap] silent beats before each repeat. */
  setLoop(first, last, gap) {
    this.send({ type: "loop", first, last, gap });
  }

  clearLoop() {
    this.send({ type: "clearLoop" });
  }

  setStartBeat(beat) {
    this.send({ type: "startBeat", beat });
  }

  /** [sync]: clicks on the song's beats from [setClickGrid]; otherwise at [bpm]. */
  setMetronome(on, bpm, sync) {
    this.send({ type: "metronome", on, bpm, sync });
  }

  setClickGrid(grid) {
    this.send({ type: "clickGrid", beats: grid.beats, accents: grid.accents });
  }

  setSongMuted(muted) {
    this.send({ type: "songMuted", muted });
  }

  setWaiting(on) {
    this.send({ type: "waiting", on });
  }

  /** In waiting mode, the event the song waits for (or will, once it gets there); -1 otherwise. */
  awaitedEvent() {
    return this.state.awaited;
  }

  /** Lets the song go on through event [event]: it was played. */
  release(event) {
    this.send({ type: "release", event });
  }

  taken(pending) {
    return !pending || this.state.ack >= pending.seq;
  }

  isPlaying() {
    return this.taken(this.pendingPlaying) ? this.state.playing : this.pendingPlaying.value;
  }

  /** Whether the song has played to its end (not a loop, which has none). */
  isAtEnd() {
    return this.taken(this.pendingPlaying) && this.taken(this.pendingSeek) && this.state.atEnd;
  }

  /** Grows with every seek, a loop's repeat included: the song goes on from another place. */
  seekCount() {
    return this.state.seeks;
  }

  /**
   * The beat being heard now. Right after a seek it is the new place already, though the speaker
   * still plays the last few milliseconds before it.
   */
  position() {
    if (!this.taken(this.pendingSeek)) return this.pendingSeek.beat;
    const frame = this.heardFrame();
    if (frame < this.state.seekFrame) return this.state.seekBeat;
    return this.marks.beatAt(frame) ?? this.state.seekBeat;
  }

  /** The beat the speaker was playing at context frame [frame]: where a tine heard was plucked. */
  beatAtFrame(frame) {
    return this.marks.beatAt(frame) ?? this.state.seekBeat;
  }

  /**
   * The frame the speaker plays now: from the output timestamp, which Safari has had since iOS 14.5
   * (its outputLatency only since 18.4), carried on to this moment while the audio runs. The
   * speaker can't be ahead of what was rendered.
   */
  heardFrame() {
    const ctx = this.ctx;
    const stamp = ctx.getOutputTimestamp();
    let time = stamp.contextTime ?? ctx.currentTime;
    if (ctx.state === "running" && stamp.performanceTime) time += (performance.now() - stamp.performanceTime) / 1000;
    return Math.min(time, ctx.currentTime) * this.sampleRate;
  }

  // --- The microphone and the recognition of plucked tines (REQUIREMENTS.md, section 12) ---

  /**
   * Starts listening for the instrument's tines; call from a user's touch. Rejects as getUserMedia
   * does (NotAllowedError: the user refused), or without mediaDevices on a page that isn't secure.
   */
  async startListening(instrument, sensitivity) {
    this.resume();
    const token = ++this.listening;
    // On iOS a page that records needs the session that records and plays.
    setAudioSession("play-and-record");
    let stream;
    try {
      // Unprocessed input: noise suppression would take ringing tines for noise.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      await this.ready;
    } catch (e) {
      if (token === this.listening) setAudioSession("playback");
      throw e;
    }
    if (token !== this.listening) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.stream = stream;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.source.connect(this.node);
    const pitches = instrument.tines.map((tine) => tine.pitch);
    const key = pitches.join(",");
    if (!this.tables.has(key)) this.tables.set(key, PluckDetector.tables(this.sampleRate, pitches));
    this.send({ type: "listen", pitches, tables: this.tables.get(key), sensitivity });
  }

  stopListening() {
    this.listening++;
    if (!this.stream) return;
    this.send({ type: "stopListening" });
    this.source.disconnect();
    for (const track of this.stream.getTracks()) track.stop();
    this.stream = null;
    this.source = null;
    this.heard = [];
    setAudioSession("playback");
  }

  /** 0..1: the higher, the softer a pluck is heard. */
  setSensitivity(value) {
    this.send({ type: "sensitivity", value });
  }

  /**
   * Hands over the tines heard since the last call: { tine, sure, beat, time }. [beat] is where in
   * the song the tine was plucked: the beat the speaker was playing then, the output being heard
   * that much after it is rendered. [time] is that moment in performance.now().
   */
  poll(onTine) {
    if (this.heard.length === 0) return;
    const behind = this.ctx.currentTime * this.sampleRate - this.heardFrame();
    const stamp = this.ctx.getOutputTimestamp();
    const heard = this.heard;
    this.heard = [];
    for (const [tine, frame, sure] of heard) {
      const at = frame - behind;
      onTine({ tine, sure, beat: this.beatAtFrame(at), time: stamp.performanceTime + (at / this.sampleRate - stamp.contextTime) * 1000 });
    }
  }
}

/** Safari's Audio Session API (iOS 17); other browsers have none and need none. */
export function setAudioSession(type) {
  if (navigator.audioSession) navigator.audioSession.type = type;
}

let engine = null;

/** The app's engine, made at the first need: open a song from a user's touch. */
export function getEngine() {
  return (engine ??= new AudioEngine());
}
