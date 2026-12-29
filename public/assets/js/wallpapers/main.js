import { clamp, mix, rgb, rgba } from "./color.js";
import { skyAt } from "./sky.js";
import { observe } from "./astronomy.js";
import { drawMoon } from "./moon.js";
import { createStars, updateStars } from "./stars.js";
import { createISS } from "./iss.js";
import { bank, CLOUD_LAYERS } from "./clouds.js";

function observerPoint(search) {
  const params = new URLSearchParams(search);
  const lat = [...params.getAll("lat"), ...params.getAll("latitude")];
  const lon = [...params.getAll("lon"), ...params.getAll("lng"), ...params.getAll("longitude")];
  const defaults = { lat: 59.938744, lon: 30.314166 };   // server/src/flypaper/config.py
  if (!lat.length && !lon.length) return defaults;

  function coordinate(values, limit) {
    if (values.length !== 1) return null;
    const text = values[0].trim().replace(",", ".");
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return null;
    const value = Number(text);
    return Math.abs(value) <= limit ? value : null;
  }
  const latitude = coordinate(lat, 90), longitude = coordinate(lon, 180);
  if (latitude === null || longitude === null) return { ...defaults, invalid: true };
  return { lat: latitude, lon: longitude, custom: true };
}

const { lat: LAT, lon: LON, custom, invalid } = observerPoint(location.search);
const VIEW = 245, FOV = 110, HOR = 1;         // азимут центра экрана, наименьшая ширина обзора, высота горизонта
const TOP_ALT = 60;                          // высота над горизонтом у верхнего края экрана, градусы
const RAD = Math.PI / 180;
const DISC = .026 / .2666;                   // радиус светила: доля меньшей стороны экрана на градус (≈ ×6 к реальному)

const API = new URL("../../../api/aircraft", import.meta.url);
if (custom) {
  API.search = new URLSearchParams({ lat: LAT, lon: LON });
  document.title = `Flypaper · ${LAT}, ${LON}`;
}
const SHAPE_DIR = new URL("../../img/shapes/", import.meta.url);
const SHAPES = { default: "B738.svg", A109: "EC35.svg" };  // близкий силуэт вертолёта из каталога
const LIVERY_DIR = new URL("../../img/liveries/", import.meta.url);
const EMPTY_TAIL = new URL("empty.png", LIVERY_DIR).href;
const F = { airline: "airline_name", originCity: "origin_city", destCity: "dest_city", heading: "heading" };

const $ = id => document.getElementById(id);
const poster = $("poster");
if (invalid) $("locationNote").hidden = false;

createStars($("stars"));
const drawISS = createISS($("iss"), LAT, LON, project);
poster.style.setProperty("--horizon", `${HOR * 100}%`);

// Небо → экран в пикселях. Стереографическая проекция не искажает созвездия и оставляет горизонт прямым.
// Масштаб такой, чтобы поместились и FOV в ширину, и TOP_ALT в высоту: на широком экране обзор шире FOV.
function project(azimuth, altitude) {
  const W = poster.clientWidth, horizon = poster.clientHeight * HOR;
  const scale = Math.min(W / 2 / Math.tan(FOV / 4 * RAD), horizon / Math.tan(TOP_ALT / 2 * RAD));
  const side = (azimuth - VIEW) * RAD, h = altitude * RAD;
  const k = scale / Math.max(1e-9, 1 + Math.cos(h) * Math.cos(side));
  return [W / 2 + k * Math.cos(h) * Math.sin(side), horizon - k * Math.sin(h)];
}

// Место светила на экране: x и радиус диска, y. Диски увеличены, поэтому у самого горизонта растянута и высота:
// нарисованный диск касается горизонта и уходит за него в те же минуты, что и настоящий. Выше LIFTED поправки нет,
// и светило стоит точно среди своих звёзд.
const LIFTED = 10;
function place({ azimuth, altitude, radius }) {
  const W = poster.clientWidth, H = poster.clientHeight, horizon = H * HOR;
  const side = ((azimuth - VIEW + 540) % 360) - 180, r = radius * DISC * Math.min(W, H);
  const [x, trueY] = project(azimuth, altitude), [, touchY] = project(azimuth, radius);
  const y = altitude < radius
    ? horizon - altitude / radius * r
    : trueY - (r - (horizon - touchY)) * clamp((LIFTED - altitude) / (LIFTED - radius));
  const inFront = Math.abs(side) < 150;      // точку за спиной проекция уводит в бесконечность
  return { x, y, r, side, visible: inFront && altitude > -radius && x > -r && x < W + r && y > -r };
}

function putDisc(el, { x, y, r, visible }) {
  el.style.display = visible ? "block" : "none";
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.width = el.style.height = `${2 * r}px`;
}

for (const [id, [seed, heads, r0]] of Object.entries(CLOUD_LAYERS)) $(id).innerHTML = bank(seed, heads, r0);

let themeKey = "";
function applyTheme(alt, horizon) {
  const day = clamp((alt + 4) / 16);
  const glow = clamp(1 - Math.abs(alt - 2) / 14);
  const lit = mix(mix([40, 52, 90], [243, 230, 203], day), [255, 176, 128], glow * .35);
  const shade = mix(mix([18, 26, 56], [96, 138, 198], day), [120, 80, 120], glow * .25);
  const paints = { cf: mix(shade, horizon, .8), cm: mix(shade, horizon, .5), cc: lit, cn: shade };
  const plane = mix([74, 88, 126], [244, 234, 212], day);
  const bright = (.28 + .72 * day).toFixed(2);
  const key = [plane, ...Object.values(paints)].map(c => c.map(Math.round)).join("|") + bright;
  if (key === themeKey) return;
  themeKey = key;
  for (const [id, c] of Object.entries(paints)) $(id).style.setProperty("--c", rgb(c));
  poster.style.setProperty("--plane", rgb(plane));
  $("tail").style.filter = `brightness(${bright})`;
}

function render(date) {
  const { sun, moon } = observe(date, LAT, LON);
  const alt = sun.trueAltitude;
  const [top, horizon] = skyAt(alt);
  const W = poster.clientWidth, H = poster.clientHeight;

  const sunAt = place(sun);
  const sunColor = mix([255, 110, 40], [255, 246, 220], clamp(alt / 14));
  const glowX = clamp(sunAt.x, -.2 * W, 1.2 * W), glowY = Math.min(sunAt.y, H * HOR);
  const facing = clamp((110 - Math.abs(sunAt.side)) / 45);   // солнце за спиной не подсвечивает этот край неба
  const glow = clamp(1 - Math.abs(alt - 2) / 14) * facing;
  const halo = clamp((alt + 1.5) / 1.5) * facing, haloR = sunAt.r + 50 + glow * 80;
  $("sky").style.background =
    `radial-gradient(circle at ${sunAt.x}px ${glowY}px,${rgba(sunColor, .5 * halo)} ${sunAt.r}px,${rgba(sunColor, .18 * halo)} ${(sunAt.r + haloR) / 2}px,${rgba(sunColor, 0)} ${haloR}px),` +
    `radial-gradient(ellipse 70% 55% at ${glowX}px ${glowY}px,rgba(255,140,60,${glow * .7}),transparent 70%),` +
    `linear-gradient(${rgba(top)} 0%,${rgba(horizon)} ${HOR * 100}%,${rgba(horizon)} 100%)`;
  putDisc($("sun"), sunAt);
  $("sun").style.background = rgba(sunColor);

  const moonAt = place(moon);
  const daylight = clamp((alt + 6) / 12), phase = moon.illumination;
  putDisc($("moon"), moonAt);
  $("moon").style.opacity = 1 - daylight * (1 - .6 * clamp((phase - .06) / .3));   // днём бледная, тонкий серп не виден
  $("moon").style.setProperty("--halo", (1 - daylight) * phase ** 2);
  if (moonAt.visible) drawMoon($("moonDisc"), moonAt.r, moon, daylight, Math.floor(date / 60000));

  updateStars(date, LAT, LON, project, alt, moonAt.visible ? [moonAt.x, moonAt.y, moonAt.r] : null);
  applyTheme(alt, horizon);
}

const layers = [[$("cf"), 10], [$("far"), 12], [$("cm"), 15], [$("cc"), 21], [$("cn"), 28], [$("tail"), 44]];
let targetX = 0, targetY = 0, currentX = 0, currentY = 0;
addEventListener("pointermove", e => {
  targetX = e.clientX / innerWidth * 2 - 1;
  targetY = e.clientY / innerHeight * 2 - 1;
});
addEventListener("deviceorientation", e => {
  if (e.gamma != null) {
    targetX = clamp(e.gamma / 30, -1, 1);
    targetY = clamp((e.beta - 45) / 30, -1, 1);
  }
});
let planeFlight = null;
let planeFlightStarted = null;
const PLANE_FLIGHT_MS = 90000;
(function animate(now = performance.now()) {
  drawISS(now);
  currentX += (targetX - currentX) * .07;
  currentY += (targetY - currentY) * .07;
  layers.forEach(([el, d]) => {
    el.style.transform = `translate3d(${-currentX * d}px,${-currentY * d * .4}px,0)`;
  });
  if (planeFlight) {
    const progress = ((performance.now() - planeFlightStarted) % PLANE_FLIGHT_MS) / PLANE_FLIGHT_MS;
    const x = planeFlight.startX + planeFlight.horizontalTravel * progress;
    const y = planeFlight.startY - planeFlight.horizontalTravel * Math.tan(planeFlight.trajectoryAngle * Math.PI / 180) * progress;
    const { bounds, group, scale, angle } = planeFlight;
    group.setAttribute("transform",
      `translate(${x} ${y}) rotate(${angle}) scale(${scale}) translate(${-(bounds.x + bounds.width / 2)} ${-(bounds.y + bounds.height / 2)})`);
  }
  requestAnimationFrame(animate);
})();

const NS = "http://www.w3.org/2000/svg";
const shapeCache = {};
const shapeFile = a => {
  const type = typeof a.type === "string" ? a.type.toUpperCase() : "";
  return /^[A-Z0-9]{1,4}$/.test(type) ? SHAPES[type] || `${type}.svg` : SHAPES.default;
};
function shapeDoc(file) {
  return shapeCache[file] ||= fetch(new URL(file, SHAPE_DIR)).then(r => {
    if (!r.ok) throw new Error(file + ": " + r.status);
    return r.text();
  }).then(t => new DOMParser().parseFromString(t, "image/svg+xml").documentElement);
}

const loadShape = a => shapeDoc(shapeFile(a)).catch(() => shapeDoc(SHAPES.default));

let drawId = 0;
async function drawPlane(a) {
  const id = ++drawId, svg = $("planeSvg");
  const W = poster.clientWidth, H = poster.clientHeight;
  planeFlight = null;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = "";
  if (!a) return;
  if (planeFlightStarted === null) planeFlightStarted = performance.now();

  const span = W * .015;
  const trajectoryAngle = 55;
  const ang = 90 - trajectoryAngle;                             // SVG изначально направлен вверх

  const g = document.createElementNS(NS, "g");
  g.setAttribute("class", "plane");
  svg.appendChild(g);
  let b = { x: -span / 2, y: -span / 2, width: span, height: span };
  try {
    const doc = await loadShape(a);
    if (id !== drawId) return;
    [...doc.children].filter(n => /^(g|path)$/.test(n.localName))
      .forEach(n => g.appendChild(document.importNode(n, true)));
    g.querySelectorAll("path").forEach(p =>
      p.setAttribute("style", "fill:currentColor;stroke:currentColor;stroke-width:.35;stroke-linejoin:round"));
    b = g.getBBox();
  } catch (e) { console.warn("silhouette:", e.message); }
  const startX = W * .28;
  const startY = H * 0.95;
  const horizontalTravel = W + span - startX;
  planeFlight = {
    group: g,
    bounds: b,
    scale: span / b.width,
    angle: ang,
    trajectoryAngle,
    startX,
    startY,
    horizontalTravel,
  };
}

const FADE_MS = 1500;               // как transition у .dyn в wallpapers.css
const LOAD_LIMIT_MS = 8000;         // дольше картинок не ждём: опоздавшая проявится сама
const info = $("info"), tail = $("tail"), flag = $("countryFlag");
const wait = ms => new Promise(done => setTimeout(done, ms));
const within = (promise, ms) => Promise.race([promise, wait(ms)]);

async function firstLoaded(sources) {
  for (const src of sources) {
    const image = new Image();
    image.src = src;
    try {
      await image.decode();
      return src;
    } catch (e) {}
  }
}

// Меняет картинку, пока её не видно: класс .off снимается только с загруженной и раскодированной.
const jobs = new Map();
async function swapImage(img, sources, faded) {
  const job = {};
  jobs.set(img, job);
  const src = await firstLoaded(sources);
  await faded;
  if (!src || jobs.get(img) !== job) return;
  img.src = src;
  await img.decode().catch(() => {});
  if (jobs.get(img) === job) img.classList.remove("off");
}

function tailSources(a) {
  const code = typeof a?.airline_iata === "string" ? a.airline_iata.toUpperCase() : "";
  return /^[A-Z0-9]{2}$/.test(code) ? [new URL(`${code}.png`, LIVERY_DIR).href, EMPTY_TAIL] : [];
}

function flagSources(a) {
  const code = (a?.registration_country_iso2 || "").toLowerCase();
  return /^[a-z]{2}$/.test(code) ? [`https://flagcdn.com/w40/${code}.png`] : [];
}

const COMPASS = ["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"];
const fmt = n => Math.round(n).toLocaleString("ru-RU");
const dash = v => (v === undefined || v === null || v === "") ? "—" : v;

function showText(a) {
  poster.classList.toggle("empty", !a);
  if (!a) return;
  $("airline").textContent = a.callsign || a[F.airline] || a.airline || a.airline_iata || "";
  $("from").textContent = a.origin || "—";
  $("to").textContent = a.dest || "—";
  $("fromCity").textContent = a[F.originCity] || "";
  $("toCity").textContent = a[F.destCity] || "";

  $("vModel").textContent = dash(a.model_name || a.type);
  $("registrationText").textContent = [a.registration, a.registration_country].filter(Boolean).join(" ") || "—";
  flag.alt = a.registration_country ? `${a.registration_country} flag` : "";
}

function showTelemetry(a) {
  if (!a) return;
  $("vAlt").textContent = Number.isFinite(a.alt_m) ? `${fmt(a.alt_m / 0.3048)} ft` : "—";
  $("vSpd").textContent = Number.isFinite(a.speed_kt) ? `${fmt(a.speed_kt)} kt` : "—";
  const h = a[F.heading];
  $("vHdg").textContent = Number.isFinite(h) ? `${Math.round(h)}° (${COMPASS[Math.round(h / 22.5) % 16]})` : "—";
  $("vDst").textContent = Number.isFinite(a.dist_m) ? `${(a.dist_m / 1000).toFixed(a.dist_m < 10000 ? 1 : 0)} km` : "—";
}

const flightKey = a => a && [a.callsign, a.registration, a.airline_iata].join("|");
const textKey = a => a && [flightKey(a), a.origin, a.dest, a[F.originCity], a[F.destCity],
  a.model_name, a.registration_country].join("|");

let latest, shown;                  // последний ответ сервера и то, что на экране; undefined — ещё ничего
let changing = false;

// Прячет старое, в темноте готовит новое и проявляет его, только когда всё загружено.
async function change(a) {
  const newFlight = shown === undefined || flightKey(a) !== flightKey(shown);
  (newFlight ? poster : info).classList.add("swap");          // у того же рейса уточнились данные — меняем только текст
  const faded = wait(shown === undefined ? 0 : FADE_MS).then(() => {
    flag.classList.add("off");
    if (newFlight) tail.classList.add("off");
  });
  // Флаг грузится со стороннего сайта — из-за него задерживать смену не будем.
  const assets = [within(swapImage(flag, flagSources(a), faded), 2 * FADE_MS)];
  if (newFlight) {
    assets.push(swapImage(tail, tailSources(a), faded));
    if (a) assets.push(loadShape(a).catch(() => {}));
  }
  await faded;
  await within(Promise.all(assets), LOAD_LIMIT_MS);
  if (flightKey(a) !== flightKey(latest)) return;             // пока грузилось, рейс сменился: сразу готовим следующий

  if (newFlight) {
    planeFlightStarted = performance.now();
    drawPlane(a);
  }
  showText(a);
  showTelemetry(a);
  shown = a;
  void info.offsetWidth;                                      // применить стили до проявления и запросить шрифты
  await within(document.fonts.ready, 2 * FADE_MS);
  poster.classList.remove("swap");
  info.classList.remove("swap");
  await wait(FADE_MS);
}

async function update(aircraft) {
  latest = aircraft;
  if (changing) return;                                       // идущая смена сама подхватит latest
  changing = true;
  try {
    while (shown === undefined || textKey(latest) !== textKey(shown)) await change(latest);
    showTelemetry(latest);
  } finally {
    changing = false;
  }
}

async function fetchAircraft() {
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 8000);
  try {
    const response = await fetch(API, { cache: "no-store", signal: request.signal });
    if (response.status === 202) return undefined;
    if (response.status !== 200) return null;
    const { aircraft, location } = await response.json();
    // Старый сервер игнорирует координаты и всегда отдаёт рейс из Петербурга.
    if (custom && (location?.lat !== LAT || location?.lon !== LON)) return null;
    return aircraft ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

let nextAircraftPoll = 0, aircraftTimer;
async function tick() {
  clearTimeout(aircraftTimer);
  const delay = nextAircraftPoll - performance.now();
  if (delay > 0) {
    aircraftTimer = setTimeout(tick, delay);
    return;
  }
  nextAircraftPoll = performance.now() + 10000;
  aircraftTimer = setTimeout(tick, 10000);
  const aircraft = await fetchAircraft();
  if (aircraft === undefined) {
    // Сервер ещё ждёт первый результат. Проверяем локальный кэш раньше обычного.
    clearTimeout(aircraftTimer);
    nextAircraftPoll = performance.now() + 1000;
    aircraftTimer = setTimeout(tick, 1000);
    return update(null);
  }
  await update(aircraft);
}

addEventListener("resize", () => { render(new Date()); drawPlane(shown); });
render(new Date());
setInterval(() => render(new Date()), 1000);
tick();
document.addEventListener("visibilitychange", tick);
