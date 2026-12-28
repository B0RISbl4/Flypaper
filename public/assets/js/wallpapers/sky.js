import { hex, mix } from "./color.js";

const COLORS = [
  [-18, "#04060d", "#0a1024"], [-8, "#0d1733", "#2a2f5a"],
  [-3, "#25356b", "#c76a6a"], [2, "#2f4f92", "#e0a070"],
  [10, "#1d4a8c", "#b9a98f"], [30, "#15407c", "#2a62a6"]
].map(([alt, top, horizon]) => [alt, hex(top), hex(horizon)]);

export function skyAt(alt) {
  if (alt <= COLORS[0][0]) return [COLORS[0][1], COLORS[0][2]];
  for (let i = 1; i < COLORS.length; i++) {
    if (alt <= COLORS[i][0]) {
      const t = (alt - COLORS[i - 1][0]) / (COLORS[i][0] - COLORS[i - 1][0]);
      return [mix(COLORS[i - 1][1], COLORS[i][1], t), mix(COLORS[i - 1][2], COLORS[i][2], t)];
    }
  }
  const last = COLORS[COLORS.length - 1];
  return [last[1], last[2]];
}
