import { clamp, mix } from "./color.js";

const MARIA = [146, 152, 172], HIGHLANDS = [252, 249, 240], EARTHSHINE = [128, 150, 196];
const LOW = [255, 178, 118], HIGH = [255, 255, 255];       // у горизонта Луна рыжеет

// Карта поверхности в равнопромежуточной проекции, долгота 0 посередине.
const image = new Image();
image.src = new URL("../../img/moon.png", import.meta.url).href;

// Карта, уменьшенная до подробности диска: без этого мелкие кратеры превращаются в шум.
let map = null, mapFor = 0;
function prepareMap(size) {
  if (mapFor === size || !image.complete || !image.naturalWidth) return;
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(image.naturalWidth, Math.ceil(1.5 * Math.PI * size));
  canvas.height = Math.round(canvas.width / 2);
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  map = context.getImageData(0, 0, canvas.width, canvas.height);
  mapFor = size;
}

// Яркость поверхности в точке диска: среднее четырёх соседних точек карты с весами.
function brightness(n, [toEarth, toEast, toNorth]) {
  if (!map) return 1;
  const { data, width, height } = map;
  const along = a => n[0] * a[0] + n[1] * a[1] + n[2] * a[2];
  const lon = Math.atan2(along(toEast), along(toEarth)), lat = Math.asin(clamp(along(toNorth), -1, 1));
  const u = (lon / (2 * Math.PI) + .5) * width - .5, v = clamp((.5 - lat / Math.PI) * height - .5, 0, height - 1);
  const left = Math.floor(u), top = Math.floor(v), fx = u - left, fy = v - top;
  const at = (x, y) => data[(Math.min(y, height - 1) * width + (x + width) % width) * 4];
  const value = (at(left, top) * (1 - fx) + at(left + 1, top) * fx) * (1 - fy)
    + (at(left, top + 1) * (1 - fx) + at(left + 1, top + 1) * fx) * fy;
  return clamp((value - 60) / 120);
}

// Рисует диск таким, каким он виден: фаза, наклон серпа, моря. Тень прозрачна — сквозь неё видно небо;
// днём (daylight = 1) так же сливаются с небом и моря.
let drawn = "";
export function drawMoon(canvas, radius, moon, daylight, minute) {
  const size = Math.min(512, Math.ceil(radius * 4 * devicePixelRatio));      // вдвое плотнее экрана
  prepareMap(size);
  const key = [size, minute, !!map].join();
  if (key === drawn) return;
  drawn = key;
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d"), pixels = context.createImageData(size, size);
  const { light, axes, illumination, altitude } = moon;
  const tint = mix(LOW, HIGH, clamp(altitude / 12 + daylight * .7));
  const earthshine = .16 * (1 - illumination) ** 2;
  for (let row = 0, i = 0; row < size; row++) {
    for (let column = 0; column < size; column++, i += 4) {
      const x = (column + .5) * 2 / size - 1, y = 1 - (row + .5) * 2 / size, rr = x * x + y * y;
      const edge = clamp((1 - Math.sqrt(rr)) * size / 2 + .5);                // сглаженный край
      if (!edge) continue;
      const z = Math.sqrt(Math.max(0, 1 - rr)), sun = x * light[0] + y * light[1] + z * light[2];
      const lit = sun > 0 ? Math.min(1, 2 * sun / (sun + z)) ** .6 : 0;      // закон Ломмеля — Зеелигера
      const ground = brightness([x, y, z], axes);
      const color = mix(EARTHSHINE, mix(MARIA, HIGHLANDS, clamp(ground + daylight)), clamp(lit * 4));
      for (let c = 0; c < 3; c++) pixels.data[i + c] = color[c] * tint[c] / 255;
      pixels.data[i + 3] = 255 * edge * Math.max(lit * (1 - daylight * .8 * (1 - ground)), earthshine);
    }
  }
  context.putImageData(pixels, 0, 0);
}
