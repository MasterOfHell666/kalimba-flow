const STRINGS = {
  ru: {
    appTitle: "Kalimba Flow — конвертер",
    openFile: "Открыть файл",
    dropHint: "Перетащите сюда MIDI-файл или готовую табулатуру (.kalimba.json) либо нажмите «Открыть файл»",
    display: "Отображение",
    songNote: "Готовая табулатура: инструмент и строй заданы в файле, параметры конвертации к ней не применяются.",
    file: "Файл",
    bpm: "Темп",
    timeSig: "Размер",
    duration: "Длительность",
    parts: "Дорожки",
    partsHint: "Отмеченные дорожки идут в табулатуру и звучат при прослушивании оригинала.",
    noName: "Без названия",
    drums: "Ударные",
    notes: "нот",
    kalimba: "Калимба",
    instrument: "Инструмент",
    tuning: "Строй",
    retune: "Перестроить: {list}",
    retuneNone: "Перестраивать ничего не нужно",
    conversion: "Конвертация",
    chords: "Аккорды",
    maxChord: "Нот в аккорде, не больше",
    transpose: "Транспонирование, полутонов",
    auto: "авто",
    outOfScale: "Ноты вне строя",
    nearest: "Заменять соседней",
    drop: "Убирать",
    quantize: "Выравнивание ритма",
    qOff: "выкл",
    labels: "Подписи",
    digits: "Цифры",
    letters: "Буквы",
    solfege: "До Ре Ми",
    report: "Результат",
    rExact: "Как есть",
    rOctave: "Перенесено на октаву",
    rReplaced: "Заменено",
    rDropped: "Убрано",
    rTranspose: "Транспонирование",
    rAuto: "(авто)",
    export: "Экспорт",
    songTitle: "Название песни",
    saveSong: "Песня (.json)",
    saveTab: "Табулатура (.txt)",
    original: "Оригинал",
    tab: "Табулатура",
    play: "Играть",
    pause: "Пауза",
    stop: "Стоп",
    tempo: "Темп",
    noNotes: "В выбранных дорожках нет нот, подходящих для калимбы.",
    legendOctave: "перенесено на октаву",
    legendReplaced: "заменено соседней нотой",
    clickHint: "Клик — играть с этого места · правый клик по ноте или прочерку — заменить · протянуть мышью — выделить отрывок",
    undo: "↶ Отменить",
    redo: "↷ Вернуть",
    resetEdits: "Сбросить правки",
    editedNote: "Табулатура исправлена вручную, поэтому параметры конвертации недоступны: пересчёт стёр бы правки.",
    pickNote: "Заменить на",
    pickChord: "Ноты аккорда",
    chordMode: "Аккорд",
    restNote: "Убрать (пауза)",
    clearRange: "Очистить (оставить паузу)",
    deleteRange: "Удалить (сдвинуть остальное)",
    saved: "Сохранено: {name}",
    soundfont: "Реалистичные инструменты",
    soundfontHint: "Играть оригинал через SoundFont GeneralUser GS. При первом включении загружается файл 32 МБ.",
    loadingSoundfont: "Загрузка звуков инструментов (SoundFont)…",
    soundfontError: "Не удалось загрузить SoundFont",
    error: "Ошибка",
    openError: "Не удалось открыть «{name}»",
    ok: "OK",
  },
  en: {
    appTitle: "Kalimba Flow — converter",
    openFile: "Open file",
    dropHint: "Drop a MIDI file or a ready tab (.kalimba.json) here, or press “Open file”",
    display: "Display",
    songNote: "A ready tab: the instrument and tuning come from the file, conversion settings do not apply.",
    file: "File",
    bpm: "Tempo",
    timeSig: "Time signature",
    duration: "Duration",
    parts: "Parts",
    partsHint: "Checked parts go into the tab and sound when the original plays.",
    noName: "Untitled",
    drums: "Drums",
    notes: "notes",
    kalimba: "Kalimba",
    instrument: "Instrument",
    tuning: "Tuning",
    retune: "Retune: {list}",
    retuneNone: "No retuning needed",
    conversion: "Conversion",
    chords: "Chords",
    maxChord: "Max notes per chord",
    transpose: "Transpose, semitones",
    auto: "auto",
    outOfScale: "Out-of-scale notes",
    nearest: "Replace with neighbour",
    drop: "Remove",
    quantize: "Rhythm grid",
    qOff: "off",
    labels: "Labels",
    digits: "Digits",
    letters: "Letters",
    solfege: "Do Re Mi",
    report: "Result",
    rExact: "As is",
    rOctave: "Moved by an octave",
    rReplaced: "Replaced",
    rDropped: "Removed",
    rTranspose: "Transposition",
    rAuto: "(auto)",
    export: "Export",
    songTitle: "Song title",
    saveSong: "Song (.json)",
    saveTab: "Tab (.txt)",
    original: "Original",
    tab: "Tab",
    play: "Play",
    pause: "Pause",
    stop: "Stop",
    tempo: "Tempo",
    noNotes: "The selected parts have no notes that fit the kalimba.",
    legendOctave: "moved by an octave",
    legendReplaced: "replaced with a neighbour",
    clickHint: "Click to play from there · right-click a note or a dash to change it · drag to select a passage",
    undo: "↶ Undo",
    redo: "↷ Redo",
    resetEdits: "Reset edits",
    editedNote: "The tab has been edited by hand, so conversion settings are locked: converting again would wipe the edits.",
    pickNote: "Replace with",
    pickChord: "Chord notes",
    chordMode: "Chord",
    restNote: "Remove (rest)",
    clearRange: "Clear (leave a rest)",
    deleteRange: "Delete (move the rest back)",
    saved: "Saved: {name}",
    soundfont: "Realistic instruments",
    soundfontHint: "Play the original through the GeneralUser GS SoundFont. The first time, a 32 MB file is loaded.",
    loadingSoundfont: "Loading instrument sounds (SoundFont)…",
    soundfontError: "Could not load the SoundFont",
    error: "Error",
    openError: "Could not open “{name}”",
    ok: "OK",
  },
};

// General MIDI instrument families (program / 8).
const GM_FAMILIES = {
  ru: ["Фортепиано", "Хроматические ударные", "Орган", "Гитара", "Бас", "Струнные", "Ансамбль", "Медные",
    "Язычковые духовые", "Флейты", "Синт. соло", "Синт. пэд", "Синт. эффекты", "Этнические", "Перкуссия", "Звуковые эффекты"],
  en: ["Piano", "Chromatic percussion", "Organ", "Guitar", "Bass", "Strings", "Ensemble", "Brass",
    "Reed", "Pipe", "Synth lead", "Synth pad", "Synth effects", "Ethnic", "Percussive", "Sound effects"],
};

const NOTE_NAMES = {
  ru: { C: "до", D: "ре", E: "ми", F: "фа", G: "соль", A: "ля", B: "си" },
  en: { C: "C", D: "D", E: "E", F: "F", G: "G", A: "A", B: "B" },
};

let lang = localStorage.getItem("lang") === "en" ? "en" : "ru";

export const getLang = () => lang;

export function setLang(value) {
  lang = value;
  localStorage.setItem("lang", value);
  document.documentElement.lang = value;
  applyI18n();
}

export function t(key, vars = {}) {
  const template = STRINGS[lang][key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? "");
}

export const gmFamily = (program) => GM_FAMILIES[lang][program >> 3];
export const noteName = (letter) => NOTE_NAMES[lang][letter];

export function applyI18n(root = document) {
  document.title = t("appTitle");
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll("[data-i18n-title]")) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
}
