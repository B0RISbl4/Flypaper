import { clamp, mix, rgb } from "./color.js";
import { equatorialVector, observeStars } from "./astronomy.js";
import { planetsAt } from "./planets.js";
import { CATALOG } from "./star-catalog.js";

const FAINTEST = 6;                          // предел зрения в тёмном небе, звёздная величина
const BRIGHTEST = -5;                        // ярче не бывает даже Венера
const FRAME_MS = 50;                         // мерцанию хватает 20 кадров в секунду
const BLUE = [176, 200, 255], WHITE = [255, 255, 255], ORANGE = [255, 196, 140];
const HOUR = 3600000;
const between = (a, b) => a + Math.random() * (b - a);

const stars = [];
for (let i = 0; i < CATALOG.length; i += 4) {
  const [ra, dec, magnitude, bv] = CATALOG.slice(i, i + 4);
  stars.push({
    vector: equatorialVector(ra / 100, dec / 100),
    magnitude: magnitude / 10,
    color: rgb(bv < 3 ? mix(BLUE, WHITE, clamp((bv + 3) / 6)) : mix(WHITE, ORANGE, clamp((bv - 3) / 13))),
    speed: between(.35, 1) / 1000,           // рад/мс, цикл мерцания 6–18 с
    phase: between(0, 2 * Math.PI),
  });
}

let sky, canvas, context, nextMeteor, visible = [], drawnAt = 0;

export function createStars(container) {
  sky = container;
  canvas = document.createElement("canvas");
  context = canvas.getContext("2d");
  sky.replaceChildren(canvas);
  nextMeteor = Date.now() + Math.random() * HOUR;
  requestAnimationFrame(twinkle);
}

// Ослабление света воздухом, звёздные величины: 0,2 в зените, около 1 на высоте 10°, у горизонта звёзды гаснут.
const extinction = altitude => .2 / Math.sin((altitude + 244 / (165 + 47 * altitude ** 1.1)) * Math.PI / 180);

// project(азимут, высота) → [x, y] в пикселях; sunAltitude — высота солнца, градусы;
// moon — [x, y, радиус] в пикселях или null.
export function updateStars(date, lat, lon, project, sunAltitude, moon) {
  // В сумерках первыми загораются планеты и самые яркие звёзды, к концу навигационных — остальные.
  const limit = Math.min(FAINTEST, 1 - (sunAltitude + 6) * .6);
  const W = sky.clientWidth, H = sky.clientHeight, unit = Math.max(.8, Math.min(W, H) / 900);
  visible = [];
  if (limit > BRIGHTEST) {
    const lights = [...stars, ...planetsAt(date)];
    observeStars(date, lat, lon, lights.map(light => light.vector)).forEach(({ altitude, azimuth }, i) => {
      if (altitude <= 0) return;
      const { magnitude, color, speed = 0, phase = 0 } = lights[i];
      const excess = limit - magnitude - extinction(altitude);               // запас яркости над пределом зрения
      if (excess <= 0) return;
      const [x, y] = project(azimuth, altitude);
      if (x < 0 || x > W || y < 0 || y > H || moon && Math.hypot(x - moon[0], y - moon[1]) < moon[2] * 1.1) return;
      visible.push({
        x, y, color, speed, phase,
        light: clamp(.2 + .24 * excess),
        radius: unit * (.8 + .36 * Math.max(0, excess - 1.5)),
        depth: speed && .64 + .2 * clamp(1 - altitude / 30),                  // у горизонта мерцают сильнее, планеты — нет
      });
    });
  }
  const width = Math.round(W * devicePixelRatio), height = Math.round(H * devicePixelRatio);
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  drawnAt = 0;

  if (Date.now() >= nextMeteor) {
    nextMeteor = Date.now() + HOUR * between(.85, 1.15);
    if (sunAltitude < -8.4) flashMeteor();
  }
}

let blank = true;
function twinkle(now) {
  requestAnimationFrame(twinkle);
  if (now - drawnAt < FRAME_MS || blank && !visible.length) return;
  drawnAt = now;
  blank = !visible.length;
  context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (const { x, y, color, speed, phase, light, radius, depth } of visible) {
    const pulse = speed ? Math.sin(now * speed + phase) : 0;
    context.globalAlpha = light * (1 - depth * (.5 - .5 * pulse));
    context.fillStyle = color;
    context.beginPath();
    // У мелких звёзд смена яркости заметнее, если в максимуме растёт и светлая точка.
    const r = speed ? radius * (1.07 + .15 * pulse) : radius;
    context.arc(x, y, r, 0, 2 * Math.PI);
    context.fill();
  }
}

// Метеор: штрих вспыхивает за десятую долю секунды и к концу секунды растворяется.
function flashMeteor() {
  const el = document.createElement("b");
  const slope = between(18, 50), angle = Math.random() < .5 ? slope : 180 - slope;
  el.style.cssText = `left:${between(30, 75)}%;top:${between(6, 32)}%;width:${between(6, 11)}vmax`;
  sky.append(el);
  el.animate([
    { opacity: 0, transform: `rotate(${angle}deg) scaleX(0)` },
    { opacity: 1, transform: `rotate(${angle}deg) scaleX(1)`, offset: .14 },
    { opacity: .45, transform: `rotate(${angle}deg) translateX(9%) scaleX(1)`, offset: .4 },
    { opacity: 0, transform: `rotate(${angle}deg) translateX(14%) scaleX(1)` },
  ], 1000).onfinish = () => el.remove();
}
