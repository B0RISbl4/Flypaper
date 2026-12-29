// Солнце, Луна и звёзды на небе наблюдателя. Формулы: J. Meeus, «Astronomical Algorithms», гл. 22, 25, 47, 53.
// Погрешность до 0,03° — в двадцать раз меньше лунного диска.
const RAD = Math.PI / 180;
const AU = 149597870.7, EARTH_RADIUS = 6378.137, FLATTENING = 1 / 298.257;   // км
const SUN_RADIUS = 695700, MOON_RADIUS = 1737.4;
const DELTA_T = 69;                    // с: насколько равномерное время эфемерид впереди всемирного
const MOON_AXIS_TILT = 1.54242 * RAD;  // наклон лунного экватора к эклиптике
const OBLIQUITY_J2000 = 23.4392911 * RAD;
const PRECESSION = 1.396971;           // градусов в столетие вдоль эклиптики

// Главные возмущения орбиты Луны. Множители D, M, M′, F; амплитуда долготы, 1e-6°; расстояния, м.
const MOON_LONGITUDE = [
  [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925], [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138], [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661], [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208], [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403],
];
// То же для широты: D, M, M′, F; амплитуда, 1e-6°.
const MOON_LATITUDE = [
  [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200], [2, 1, 0, -1, -3359],
];

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const minus = (a, b) => a.map((v, i) => v - b[i]);
const unit = a => a.map(v => v / Math.hypot(...a));
export const spherical = (lon, lat, r) =>
  [r * Math.cos(lat) * Math.cos(lon), r * Math.cos(lat) * Math.sin(lon), r * Math.sin(lat)];
export const rotateX = ([x, y, z], a) =>
  [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
export const rotateZ = ([x, y, z], a) =>
  [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];

// Геоцентрическое положение Солнца в эклиптических координатах, км.
function sunPosition(T, nutation) {
  const meanLongitude = 280.46646 + 36000.76983 * T;
  const M = (357.52911 + 35999.05029 * T) * RAD;
  const eccentricity = .016708634 - .000042037 * T;
  const center = (1.914602 - .004817 * T) * Math.sin(M) + .019993 * Math.sin(2 * M) + .000289 * Math.sin(3 * M);
  const distance = 1.000001018 * (1 - eccentricity ** 2) / (1 + eccentricity * Math.cos(M + center * RAD));
  return spherical((meanLongitude + center - .00569 + nutation) * RAD, 0, distance * AU);
}

// Геоцентрическое положение Луны там же и аргумент широты F, рад.
function moonPosition(T, nutation) {
  const meanLongitude = 218.3164477 + 481267.88123421 * T;
  const D = (297.8501921 + 445267.1114034 * T) * RAD;
  const M = (357.5291092 + 35999.0502909 * T) * RAD;
  const anomaly = (134.9633964 + 477198.8675055 * T) * RAD;
  const F = (93.272095 + 483202.0175233 * T) * RAD;
  const E = 1 - .002516 * T;           // убывание эксцентриситета земной орбиты
  let longitude = 0, latitude = 0, distance = 385000560;
  for (const [d, m, a, f, l, r] of MOON_LONGITUDE) {
    const angle = d * D + m * M + a * anomaly + f * F, k = m ? E : 1;
    longitude += k * l * Math.sin(angle);
    distance += k * r * Math.cos(angle);
  }
  for (const [d, m, a, f, b] of MOON_LATITUDE)
    latitude += (m ? E : 1) * b * Math.sin(d * D + m * M + a * anomaly + f * F);
  return [spherical((meanLongitude + longitude / 1e6 + nutation) * RAD, latitude / 1e6 * RAD, distance / 1000), F];
}

// Атмосфера приподнимает светила: у горизонта на полградуса, то есть на целый диск.
function refraction(altitude) {
  const h = Math.max(altitude, -1);
  return 1.02 / 60 / Math.tan((h + 10.3 / (h + 5.11)) * RAD);
}

// Высота (видимая и геометрическая), азимут от севера через восток и угловой радиус, градусы.
function appearance([east, north, up], radius) {
  const distance = Math.hypot(east, north, up);
  const altitude = Math.asin(up / distance) / RAD;
  return {
    altitude: altitude + refraction(altitude),
    trueAltitude: altitude,
    azimuth: (Math.atan2(east, north) / RAD + 360) % 360,
    radius: Math.asin(radius / distance) / RAD,
  };
}

// Земля в заданный момент: прецессия, нутация, суточное вращение и горизонт наблюдателя.
function earthFrame(date, lat, lon) {
  const days = date.getTime() / 86400000 - 10957.5;                          // от эпохи J2000.0
  const T = (days + DELTA_T / 86400) / 36525;
  const node = (125.0445479 - 1934.1362891 * T) * RAD;                       // восходящий узел орбиты Луны
  const nutation = (-17.2 * Math.sin(node) - 1.32 * Math.sin(2 * (280.4665 + 36000.7698 * T) * RAD)) / 3600;
  const obliquity = (23.4392911 - .0130042 * T + 9.2 / 3600 * Math.cos(node)) * RAD;
  const meanSidereal = (280.46061837 + 360.98564736629 * days + lon) * RAD;
  const siderealTime = meanSidereal + nutation * Math.cos(obliquity) * RAD;

  // Эклиптика → экватор → меридиан наблюдателя → горизонт (восток, север, зенит).
  const latitude = lat * RAD, sinLat = Math.sin(latitude), cosLat = Math.cos(latitude);
  const toMeridian = v => rotateZ(rotateX(v, obliquity), -siderealTime);
  const toHorizon = ([x, y, z]) => [y, z * cosLat - x * sinLat, x * cosLat + z * sinLat];
  const curvature = EARTH_RADIUS / Math.hypot(cosLat, (1 - FLATTENING) * sinLat);
  const observer = [curvature * cosLat, 0, curvature * (1 - FLATTENING) ** 2 * sinLat];
  return { T, node, nutation, meanSidereal, observer, toMeridian, toHorizon };
}

// В системе TEME угол вращения Земли отсчитывается от среднего равноденствия.
export function observeISS(date, lat, lon, teme) {
  const { T, nutation, meanSidereal, observer, toMeridian, toHorizon } = earthFrame(date, lat, lon);
  const station = rotateZ(teme, -meanSidereal);
  const sight = toHorizon(minus(station, observer));
  if (sight[2] <= 0) return null;
  const sun = toMeridian(sunPosition(T, nutation));
  const sunAltitude = appearance(toHorizon(minus(sun, observer)), SUN_RADIUS).trueAltitude;
  if (sunAltitude >= -4) return null;

  // Вид с МКС: насколько солнечный диск поднялся над краем Земли.
  // Растянем полярную ось эллипсоида до экваториального радиуса.
  const stretch = ([x, y, z]) => [x, y, z / (1 - FLATTENING)];
  const earth = stretch(station), sunlight = stretch(minus(sun, station));
  const separation = Math.atan2(Math.hypot(...cross(earth, sunlight)), -dot(earth, sunlight));
  const clearance = separation - Math.asin(EARTH_RADIUS / Math.hypot(...earth));
  const solarRadius = Math.asin(SUN_RADIUS / Math.hypot(...sunlight));
  if (clearance <= -solarRadius) return null;
  const lit = Math.min(1, .5 + clearance / (2 * solarRadius));
  return { ...appearance(sight, 0), distance: Math.hypot(...sight), sunAltitude, lit };
}

// Направление на звезду (прямое восхождение и склонение J2000, градусы) в эклиптических координатах.
export const equatorialVector = (ra, dec) => rotateX(spherical(ra * RAD, dec * RAD, 1), -OBLIQUITY_J2000);

// Видимая высота и азимут звёзд, градусы. Повороты у всех общие, поэтому сводим их к одной матрице.
export function observeStars(date, lat, lon, vectors) {
  const { T, nutation, toMeridian, toHorizon } = earthFrame(date, lat, lon);
  const shift = (PRECESSION * T + nutation) * RAD;
  const [a, b, c] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => toHorizon(toMeridian(rotateZ(v, shift))));
  return vectors.map(([x, y, z]) => {
    const [east, north, up] = [0, 1, 2].map(i => a[i] * x + b[i] * y + c[i] * z);
    const altitude = Math.asin(up) / RAD;
    return { altitude: altitude + refraction(altitude), azimuth: (Math.atan2(east, north) / RAD + 360) % 360 };
  });
}

export function observe(date, lat, lon) {
  const { T, node, nutation, observer, toMeridian, toHorizon } = earthFrame(date, lat, lon);

  // Луна близко: с поверхности Земли она видна на величину до градуса в стороне от «геоцентрической».
  const fromObserver = v => toHorizon(minus(toMeridian(v), observer));

  const [moonEcliptic, F] = moonPosition(T, nutation);
  const sun = fromObserver(sunPosition(T, nutation)), moon = fromObserver(moonEcliptic);

  // Картинная плоскость Луны: вправо, вверх (к зениту), на наблюдателя.
  const forward = unit(moon), right = unit(cross(forward, [0, 0, 1])), top = cross(right, forward);
  const toView = v => [dot(v, right), dot(v, top), -dot(v, forward)];
  const light = toView(unit(minus(sun, moon)));

  // Оси селенографической сетки (к Земле, к восточному краю, к северному полюсу) — законы Кассини.
  const axis = v => toView(toHorizon(toMeridian(
    rotateZ(rotateX(rotateZ(v, F + Math.PI), -MOON_AXIS_TILT), node + nutation * RAD))));

  return {
    sun: appearance(sun, SUN_RADIUS),
    moon: {
      ...appearance(moon, MOON_RADIUS),
      light,                                                                 // направление на Солнце
      illumination: (1 + light[2]) / 2,                                      // освещённая доля диска
      axes: [axis([1, 0, 0]), axis([0, 1, 0]), axis([0, 0, 1])],
    },
  };
}
