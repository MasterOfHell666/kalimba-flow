// Plays the original MIDI file through a General MIDI SoundFont (GeneralUser GS) with SpessaSynth.
// Same interface as Player in audio.js, so the page can switch between them.
// The synth (0.5 MB of code) and the 32 MB SoundFont load when first needed (preload or play), not with the page.

const VENDOR = new URL("./vendor/", import.meta.url);
// The SoundFont is stored in two parts: GitHub's upload page refuses files over 25 MB.
const SOUNDFONT_PARTS = ["soundfont/GeneralUser-GS.sf2.part1", "soundfont/GeneralUser-GS.sf2.part2"];
const CHANNELS = 16;

export class OriginalPlayer {
  constructor(engine) {
    this.engine = engine;
    this.file = null; // the MIDI File to play
    this.loadedFile = null; // the file the sequencer holds
    this.duration = 0;
    this.rate = 1;
    this.offset = 0; // position while paused
    this.playing = false;
    this.audibleChannels = new Set();
    this.onPosition = () => {};
    this.onStateChange = () => {};
    this.onLoading = () => {}; // (isLoading) while the SoundFont loads
    this.onError = () => {};
  }

  load(file, duration) {
    this.stop();
    this.file = file;
    this.duration = duration;
  }

  // Loads the synth and the SoundFont ahead of playback; rejects if they cannot be loaded.
  preload() {
    return this._init();
  }

  setAudibleChannels(channels) {
    this.audibleChannels = channels;
    if (this.synth) this._applyMutes();
  }

  get position() {
    return this.playing && this.seq && !this.starting ? this.seq.currentHighResolutionTime : this.offset;
  }

  play(from = this.offset) {
    if (!this.file) return;
    this.engine.ensure(); // resumes the audio context inside the click
    this.offset = from >= this.duration ? 0 : from;
    this.playing = true;
    const token = (this.token = {});
    this.onStateChange(true);
    this._start(token).catch((e) => {
      this._halt();
      this.onError(e);
    });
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
    if (this.playing && this.seq && !this.starting) this.seq.currentTime = time;
    else this.offset = time;
    if (!this.playing) this.onPosition(time);
  }

  setRate(rate) {
    this.rate = rate;
    if (this.seq) this.seq.playbackRate = rate;
  }

  async _start(token) {
    this.starting = true;
    await this._init();
    if (this.loadedFile !== this.file) {
      const binary = await this.file.arrayBuffer();
      const changed = new Promise((resolve) => this.seq.eventHandler.addEvent("songChange", "kalimba-flow", resolve));
      this.seq.loadNewSongList([{ binary, fileName: this.file.name }]);
      await changed;
      this.loadedFile = this.file;
    }
    this.starting = false;
    if (token !== this.token || !this.playing) return; // paused or restarted while loading
    this.seq.loopCount = 0;
    this.seq.playbackRate = this.rate;
    this.seq.currentTime = this.offset;
    this.seq.play();
    this._frame();
  }

  _init() {
    this.ready ??= (async () => {
      this.onLoading(true);
      try {
        const { Sequencer, WorkletSynthesizer } = await import("./vendor/spessasynth/spessasynth.bundle.js");
        const ctx = this.engine.ensure();
        await ctx.audioWorklet.addModule(new URL("spessasynth/spessasynth_processor.min.js", VENDOR));
        const synth = new WorkletSynthesizer(ctx);
        synth.connect(ctx.destination);
        const parts = await Promise.all(
          SOUNDFONT_PARTS.map(async (path) => {
            const response = await fetch(new URL(path, VENDOR));
            if (!response.ok) throw new Error(`SoundFont: HTTP ${response.status}`);
            return response.blob();
          }),
        );
        await synth.soundBankManager.addSoundBank(await new Blob(parts).arrayBuffer(), "main");
        await synth.isReady;
        this.synth = synth;
        this.seq = new Sequencer(synth);
        this._applyMutes();
      } catch (e) {
        this.ready = null; // allow a retry
        throw e;
      } finally {
        this.onLoading(false);
      }
    })();
    return this.ready;
  }

  _applyMutes() {
    for (let ch = 0; ch < CHANNELS; ch++) {
      this.synth.midiChannels[ch]?.setSystemParameter("isMuted", !this.audibleChannels.has(ch));
    }
  }

  _halt() {
    const wasPlaying = this.playing;
    this.playing = false;
    this.token = null;
    cancelAnimationFrame(this.raf);
    if (this.seq && !this.seq.paused) this.seq.pause();
    if (wasPlaying) this.onStateChange(false);
  }

  _frame() {
    if (!this.playing) return;
    const time = this.position;
    if (time >= this.duration || this.seq.isFinished) {
      this.stop();
      return;
    }
    this.onPosition(time);
    this.raf = requestAnimationFrame(() => this._frame());
  }
}
