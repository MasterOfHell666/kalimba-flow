import { h } from "./dom.js";

let video = null;

/**
 * Keeps the screen on while a song is open, as the Android app's keepScreenOn: the Screen Wake
 * Lock. A Home Screen web app on iOS before 18.4 has the API, but it does nothing there (WebKit bug
 * 254545, fixed in Safari 18.4); there, and wherever the API is missing or refused, a silent looping
 * video plays instead, which keeps the screen from sleeping. A lock is let go when the page is
 * hidden: it is taken again when the page comes back.
 *
 * Returns the function that lets the screen sleep again.
 */
export function keepScreenOn() {
  let lock = null;
  let released = false;
  const useVideo = !wakeLockWorks();

  async function acquire() {
    if (released || document.hidden) return;
    if (useVideo) {
      playVideo();
      return;
    }
    try {
      lock = await navigator.wakeLock.request("screen");
    } catch {
      playVideo();
    }
  }

  const onVisibility = () => {
    if (!document.hidden) acquire();
  };
  document.addEventListener("visibilitychange", onVisibility);
  acquire();

  return () => {
    released = true;
    document.removeEventListener("visibilitychange", onVisibility);
    lock?.release();
    lock = null;
    video?.pause();
  };
}

/** Whether the Wake Lock API is there and does what it says: not in a Home Screen app before iOS 18.4. */
function wakeLockWorks() {
  if (!("wakeLock" in navigator)) return false;
  if (!navigator.standalone) return true;
  const version = navigator.userAgent.match(/OS (\d+)_(\d+)/);
  if (!version) return true;
  const major = Number(version[1]);
  return major > 18 || (major === 18 && Number(version[2]) >= 4);
}

function playVideo() {
  video ??= h("video", { src: "media/keep-awake.mp4", loop: true, muted: true, playsinline: true });
  video.play().catch((e) => console.warn("The video keeping the screen on doesn't play:", e));
}
