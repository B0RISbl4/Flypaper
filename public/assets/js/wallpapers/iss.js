import { observeISS } from "./astronomy.js";
import { clamp, mix } from "./color.js";

const API = new URL("../../../api/iss", import.meta.url);

function positionAt(track, now) {
  if (!track) return null;
  const index = (now / 1000 - track.start) / track.step;
  const i = Math.floor(index);
  if (i < 0 || i + 1 >= track.positions.length) return null;
  return mix(track.positions[i], track.positions[i + 1], index - i);
}

export function createISS(el, lat, lon, project) {
  let track = null, nextFrame = 0, pending = false;

  async function refresh() {
    if (pending) return;
    pending = true;
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 10000);
    try {
      const response = await fetch(API, { cache: "no-store", signal: request.signal });
      if (response.ok) {
        const { iss } = await response.json();
        track = iss && Number.isFinite(iss.start) && iss.step > 0 && Array.isArray(iss.positions) &&
          iss.positions.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) ? iss : null;
        nextFrame = 0;
      }
    } catch {
      // При сбое используем только оставшиеся точки последнего прогноза.
    } finally {
      clearTimeout(timeout);
      pending = false;
    }
  }
  refresh();
  setInterval(refresh, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !positionAt(track, Date.now() + 60000)) refresh();
  });

  return function drawISS(now) {
    if (now < nextFrame) return;
    const time = Date.now();
    const position = positionAt(track, time);
    const iss = position && observeISS(new Date(time), lat, lon, position);
    nextFrame = now + (iss ? 40 : 500);
    if (!iss) {
      el.hidden = true;
      return;
    }
    const [x, y] = project(iss.azimuth, iss.altitude);
    el.hidden = x < 0 || x > innerWidth || y < 0 || y > innerHeight;
    if (el.hidden) return;
    const twilight = clamp((-iss.sunAltitude - 4) / 4);
    const haze = clamp(iss.trueAltitude / 8);
    el.style.opacity = iss.lit * twilight * haze * clamp(1500 / iss.distance);
    el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`;
  };
}
