# Kalimba Flow — Android app

Requirements: [../REQUIREMENTS.md](../REQUIREMENTS.md). Song format: [../shared/SONG_FORMAT.md](../shared/SONG_FORMAT.md).
Instrument profiles and the example song are taken from `../shared` at build time.

From https://kalimba-flow.ru the app takes the published songs (at the start) and the MIDI converter,
a page shown in a WebView. The page and the app talk through `window.KalimbaApp`: `ConverterBridge` in
`ui/ConverterScreen.kt` and `androidApp` in `../web/public/converter/app.js`. Change them together, and
mind that installed apps get the new page at once.

## Build

Toolchain (no Android Studio): JDK 17, Android SDK and Gradle in `C:\Users\Photomechanics\Android`.
On this machine Gradle needs a short temp path for its local sockets, hence `JAVA_TOOL_OPTIONS`.

```powershell
$env:JAVA_HOME = "C:\Users\Photomechanics\Android\jdk-17"
$env:JAVA_TOOL_OPTIONS = "-Djdk.net.unixdomain.tmpdir=C:/Users/Photomechanics/Android/tmp"
.\gradlew testDebugUnitTest assembleDebug
```

The APK: `app\build\outputs\apk\debug\app-debug.apk`. Install on a phone with USB debugging:

```powershell
C:\Users\Photomechanics\Android\sdk\platform-tools\adb install -r app\build\outputs\apk\debug\app-debug.apk
```

## Layout

| Package | Contents |
|---|---|
| `core` | instruments.json, song parsing and validation, the song on another kalimba, the request to Google's AI, tempo map, tab text (the same as the web version's `core/tab.js`); unit-tested |
| `audio` | synthesised kalimba tones (`ToneBank`, to be replaced by tine samples) and the `AudioEngine` playing a song |
| `data` | imported and published songs in app storage, settings |
| `ui` | Compose screens: song list, song (tab and Hero), adding a song, the converter, settings |
