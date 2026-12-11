# Third-party files

Used to play the original MIDI file with realistic instruments (`../soundfont.js`).

| Folder | What | Version | License | Source |
|---|---|---|---|---|
| `soundfont/` | GeneralUser GS, General MIDI SoundFont by S. Christian Collins | 2.0.3 | own license, free use in software, see `soundfont/LICENSE.txt` | https://github.com/mrbumpy409/GeneralUser-GS (author's repository) |
| `spessasynth/` | SpessaSynth: SoundFont synthesizer and MIDI sequencer for the browser | spessasynth_lib 4.4.13, spessasynth_core 4.4.16 | Apache-2.0 (fflate: MIT, stb-vorbis: Apache-2.0), see `spessasynth/LICENSE-*.txt` | npm |

## Rebuilding `spessasynth/`

`spessasynth.bundle.js` is spessasynth_lib with its dependencies bundled into one ES module,
because the page loads modules without a build step:

```powershell
mkdir spessa; cd spessa; npm init -y
npm install --ignore-scripts spessasynth_lib esbuild
'export { WorkletSynthesizer, Sequencer } from "spessasynth_lib";' | Set-Content entry.js
npx esbuild entry.js --bundle --format=esm --minify --outfile=spessasynth.bundle.js
```

`spessasynth_processor.min.js` (the audio worklet) is copied as is from `node_modules/spessasynth_lib/dist/`.
