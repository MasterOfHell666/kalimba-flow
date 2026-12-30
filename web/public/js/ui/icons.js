// Icons as 24x24 SVG paths: those drawn for the Android app (ui/Icons.kt) and a few Material icons.

const path = (d) => [{ d }];

export const BackIcon = path("M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z");
export const CloseIcon = path(
  "M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
);
export const EditIcon = path(
  "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z",
);
export const PlayIcon = path("M8 5v14l11-7z");
export const AddIcon = path("M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z");
export const FileIcon = path("M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11z");
export const DeleteIcon = path("M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z");
export const SearchIcon = path(
  "M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z",
);
export const SettingsIcon = path(
  "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z",
);
export const UndoIcon = path(
  "M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z",
);
export const SaveIcon = path(
  "M17 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V7l-4-4zm-5 16c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm3-10H5V5h10v4z",
);

export const FullscreenIcon = path("M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z");
export const FullscreenExitIcon = path("M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z");

export const PauseIcon = path("M6 5H10V19H6Z M14 5H18V19H14Z");
export const ToStartIcon = path("M6 6H8V18H6Z M9.5 12L18 6V18Z");
export const LoopIcon = path("M7 7H17V10L21 6L17 2V5H5V11H7Z M17 17H7V14L3 18L7 22V19H19V13H17Z");

/** A pyramid metronome: the body with a cut-out window and a tilted pendulum. */
export const MetronomeIcon = [
  { d: "M9 2.5H15L19.5 21.5H4.5Z M10.9 6H13.1L15.9 18.5H8.1Z M11.2 17.5H12.8L17.8 6.6L16.6 6Z", evenOdd: true },
];

/** A microphone: the capsule, its holder and the stand. */
export const MicIcon = path(
  "M9 3H15V13H9Z M5 10H7V12C7 14.8 9.2 17 12 17C14.8 17 17 14.8 17 12V10H19V12C19 15.5 16.4 18.4 13 18.9V21H11V18.9C7.6 18.4 5 15.5 5 12Z",
);

/** Kalimba tines over a two-way arrow: fitting the lanes to the tines. */
export const CalibrationIcon = path(
  "M3.2 8H4.8V14H3.2Z M7.2 5.5H8.8V14H7.2Z M11.2 3H12.8V14H11.2Z M15.2 5.5H16.8V14H15.2Z M19.2 8H20.8V14H19.2Z " +
    "M2 19.5L6 16.5V18.75H18V16.5L22 19.5L18 22.5V20.25H6V22.5Z",
);

/** A music note: the MIDI converter. */
export const ConverterIcon = path("M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z");

/** A person: the user's own songs. */
export const PersonIcon = path("M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z");
export const PersonOutlineIcon = path(
  "M12 5.9c1.16 0 2.1.94 2.1 2.1s-.94 2.1-2.1 2.1S9.9 9.16 9.9 8s.94-2.1 2.1-2.1m0 9c2.97 0 6.1 1.46 6.1 2.1v1.1H5.9V17c0-.64 3.13-2.1 6.1-2.1" +
    "M12 4C9.79 4 8 5.79 8 8s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm0 9c-2.67 0-8 1.34-8 4v3h16v-3c0-2.66-5.33-4-8-4z",
);

/** Bars from long to short: the order of a list. */
export const SortIcon = path("M3 6H21V8H3Z M3 11H15V13H3Z M3 16H9V18H3Z");

/** A five-pointed star, its points from the top clockwise. */
function star() {
  let d = "";
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? 10 : 4.2;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = (12 + radius * Math.cos(angle)).toFixed(2);
    const y = (12.8 + radius * Math.sin(angle)).toFixed(2);
    d += `${i === 0 ? "M" : "L"}${x} ${y}`;
  }
  return d + "Z";
}

export const StarIcon = path(star());
export const StarOutlineIcon = [{ d: star(), stroke: 1.8 }];
