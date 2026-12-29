"""Орбита МКС из CelesTrak, расчёт геоцентрических координат в TEME."""
import io
import logging
import math
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.error import HTTPError
from urllib.request import urlopen

from sgp4 import omm
from sgp4.api import Satrec

from .config import ISS_CACHE, ISS_MAX_AGE_S, ISS_POLL_S

log = logging.getLogger(__name__)
URL = "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=csv"
STEP_S = 5


@dataclass(frozen=True)
class Orbit:
    epoch: float
    satellite: Satrec


def parse_orbit(data: str) -> Orbit:
    row, = omm.parse_csv(io.StringIO(data))
    if row["NORAD_CAT_ID"] != "25544":
        raise ValueError("unexpected satellite")
    epoch = datetime.fromisoformat(row["EPOCH"]).replace(tzinfo=timezone.utc).timestamp()
    satellite = Satrec()
    omm.initialize(satellite, row)
    if satellite.error:
        raise ValueError("invalid ISS elements")
    return Orbit(epoch, satellite)


def track(orbit: Orbit | None, now: float) -> dict | None:
    if orbit is None or not -3600 <= now - orbit.epoch < ISS_MAX_AGE_S:
        return None
    # Две минуты с запасом на задержку запроса. Интерполяция в XYZ, без скачка азимута 360° → 0°.
    start = int(now // STEP_S) * STEP_S - STEP_S
    positions = []
    for t in range(start, start + 120 + 2 * STEP_S, STEP_S):
        if t >= orbit.epoch + ISS_MAX_AGE_S:
            break
        days, seconds = divmod(t, 86400)
        error, xyz, _ = orbit.satellite.sgp4(2440587.5 + days, seconds / 86400)
        if error or not 6500 < math.hypot(*xyz) < 7200:
            return None
        positions.append([round(x, 4) for x in xyz])
    if len(positions) < 3:
        return None
    return {"start": start, "step": STEP_S, "positions": positions, "epoch": orbit.epoch}


def fetch_orbit(previous: Orbit | None) -> Orbit:
    with urlopen(URL, timeout=15) as response:
        data = response.read().decode("utf-8-sig")
    orbit = parse_orbit(data)
    if track(orbit, time.time()) is None:
        raise ValueError("invalid or outdated ISS orbit")
    if previous and previous.epoch > orbit.epoch:
        raise ValueError("older ISS orbit")
    try:
        ISS_CACHE.parent.mkdir(parents=True, exist_ok=True)
        ISS_CACHE.write_text(data, encoding="utf-8")
    except OSError as error:
        log.warning("cannot cache ISS orbit: %s", error)
    return orbit


def poll_iss(state) -> None:
    # После перезапуска не запрашиваем повторно тот же выпуск.
    try:
        cached = parse_orbit(ISS_CACHE.read_text(encoding="utf-8"))
        now = time.time()
        if track(cached, now) is not None:
            state.orbit = cached
        age = max(0, now - ISS_CACHE.stat().st_mtime)
    except FileNotFoundError:
        pass
    except Exception as error:
        log.warning("ISS cache unavailable: %s", error)
    else:
        time.sleep(max(0, ISS_POLL_S - age))

    while True:
        try:
            state.orbit = fetch_orbit(state.orbit)
        except HTTPError as error:
            # CelesTrak просит остановить автоматические запросы при HTTP-ошибке.
            log.error("ISS updates stopped: %s (check %s)", error, URL)
            return
        except Exception as error:
            log.warning("ISS update failed: %s", error)
        time.sleep(ISS_POLL_S)
