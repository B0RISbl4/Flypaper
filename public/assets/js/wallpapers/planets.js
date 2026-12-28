// Планеты, видимые глазом. Орбиты: E. M. Standish, «Keplerian Elements for Approximate Positions of the Major Planets»
// (JPL), годятся для 1800–2050 годов. Блеск: J. Meeus, «Astronomical Algorithms», гл. 41.
import { spherical, rotateX, rotateZ, minus, dot } from "./astronomy.js";

const RAD = Math.PI / 180;
const LIGHT_DAYS_PER_AU = .0057755;

// Полуось (а. е.), эксцентриситет, наклон, средняя долгота, долгота перигелия, долгота узла (градусы):
// значения на эпоху J2000 и их изменение за столетие.
const EARTH = [[1.00000261, .01671123, -.00001531, 100.46457166, 102.93768193, 0],
  [.00000562, -.00004392, -.01294668, 35999.37244981, .32327364, 0]];
// phase(i, B) — поправка блеска: фазовый угол и наклон колец Сатурна, градусы.
const PLANETS = [
  { name: "Меркурий", color: "rgb(236,226,212)", brightness: -.42,
    phase: i => .038 * i - .000273 * i ** 2 + .000002 * i ** 3,
    orbit: [[.38709927, .20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
      [.00000037, .00001906, -.00594749, 149472.67411175, .16047689, -.12534081]] },
  { name: "Венера", color: "rgb(255,251,238)", brightness: -4.4,
    phase: i => .0009 * i + .000239 * i ** 2 - .00000065 * i ** 3,
    orbit: [[.72333566, .00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
      [.0000039, -.00004107, -.0007889, 58517.81538729, .00268329, -.27769418]] },
  { name: "Марс", color: "rgb(255,172,122)", brightness: -1.52,
    phase: i => .016 * i,
    orbit: [[1.52371034, .0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
      [.00001847, .00007882, -.00813131, 19140.30268499, .44441088, -.29257343]] },
  { name: "Юпитер", color: "rgb(255,241,216)", brightness: -9.4,
    phase: i => .005 * i,
    orbit: [[5.202887, .04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
      [-.00011607, -.00013253, -.00183714, 3034.74612775, .21252668, .20469106]] },
  { name: "Сатурн", color: "rgb(255,229,184)", brightness: -8.88,
    phase: (i, tilt) => .044 * i - 2.6 * Math.sin(tilt) + 1.25 * Math.sin(tilt) ** 2,
    orbit: [[9.53667594, .05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
      [-.0012506, -.00050991, .00193609, 1222.49362201, -.41897216, -.28867794]] },
];
const SATURN_POLE = spherical((169.50847 - 90) * RAD, (90 - 28.075216) * RAD, 1);   // ось колец

// Положение относительно Солнца в эклиптических координатах J2000, а. е.
function heliocentric([base, rate], T) {
  const [a, e, tilt, longitude, perihelion, node] = base.map((v, i) => v + rate[i] * T);
  const M = (longitude - perihelion) % 360 * RAD;
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 6; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));    // уравнение Кеплера
  const inOrbit = [a * (Math.cos(E) - e), a * Math.sqrt(1 - e * e) * Math.sin(E), 0];
  return rotateZ(rotateX(rotateZ(inOrbit, (perihelion - node) * RAD), tilt * RAD), node * RAD);
}

// Направления на планеты (в той же системе, что у звёзд) и их блеск.
export function planetsAt(date) {
  const days = date.getTime() / 86400000 - 10957.5;
  const earth = heliocentric(EARTH, days / 36525);
  return PLANETS.map(({ name, color, brightness, phase, orbit }) => {
    let position, toPlanet, distance = 0;
    for (let i = 0; i < 2; i++) {            // видим планету там, где она была, когда от неё ушёл свет
      position = heliocentric(orbit, (days - distance * LIGHT_DAYS_PER_AU) / 36525);
      toPlanet = minus(position, earth);
      distance = Math.hypot(...toPlanet);
    }
    const vector = toPlanet.map(v => v / distance), fromSun = Math.hypot(...position);
    const phaseAngle = Math.acos(Math.min(1, dot(position, vector) / fromSun)) / RAD;
    const ringTilt = Math.asin(Math.abs(dot(SATURN_POLE, vector)));
    const magnitude = brightness + 5 * Math.log10(fromSun * distance) + phase(phaseAngle, ringTilt);
    return { name, color, vector, magnitude };
  });
}
