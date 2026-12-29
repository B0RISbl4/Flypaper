"""Два запроса Flypaper к Flightradar24."""

import json
import math
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urlencode
from urllib.request import Request, urlopen

FEED_URL = "https://data-cloud.flightradar24.com/zones/fcgi/feed.js"
DETAILS_URL = "https://data-live.flightradar24.com/clickhandler/"


@dataclass(frozen=True, slots=True)
class Flight:
    id: str
    latitude: float
    longitude: float
    heading: float | None
    altitude: float
    ground_speed: float | None
    aircraft_code: str
    registration: str
    origin_airport_iata: str
    destination_airport_iata: str
    airline_iata: str
    on_ground: bool
    callsign: str
    airline_icao: str


def _number(value) -> float | None:
    return value if type(value) in (int, float) and math.isfinite(value) else None


def _text(value) -> str:
    return value.strip() if isinstance(value, str) and value != "N/A" else ""


class PollingPaused(Exception):
    """Другой поток уже получил 429."""


class FR24Client:
    def __init__(self, timeout: float = 6, *, can_request: Callable[[], bool] | None = None):
        self.timeout = timeout
        self.can_request = can_request

    def _get(self, url: str, **params) -> dict:
        request = Request(f"{url}?{urlencode(params)}", headers={
            "Accept": "application/json", "User-Agent": "Flypaper/0.2",
        })
        # Пока загружался список, другой город мог получить 429.
        if self.can_request and not self.can_request():
            raise PollingPaused
        with urlopen(request, timeout=self.timeout) as response:
            data = json.load(response)
        if not isinstance(data, dict):
            raise ValueError("Unexpected Flightradar24 response")
        return data

    def get_flights(self, bounds: str) -> list[Flight]:
        data = self._get(
            FEED_URL, bounds=bounds, faa=1, satellite=1, mlat=1, flarm=1, adsb=1,
            gnd=0, air=1, vehicles=0, estimated=1, maxage=120, gliders=1, stats=0, limit=5000,
        )
        flights = []
        # В одном объекте приходят служебные поля и массивы рейсов с фиксированным порядком полей.
        for flight_id, row in data.items():
            if not isinstance(row, list) or len(row) < 17:
                continue
            lat, lon, alt = _number(row[1]), _number(row[2]), _number(row[4])
            if lat is None or lon is None or alt is None or abs(lat) > 90 or abs(lon) > 180:
                continue
            flights.append(Flight(
                id=flight_id, latitude=lat, longitude=lon, heading=_number(row[3]),
                altitude=alt, ground_speed=_number(row[5]), aircraft_code=_text(row[8]),
                registration=_text(row[9]), origin_airport_iata=_text(row[11]),
                destination_airport_iata=_text(row[12]), airline_iata=_text(row[13])[:2],
                on_ground=bool(row[14]), callsign=_text(row[16]),
                airline_icao=_text(row[18]) if len(row) > 18 else "",
            ))
        return flights

    def get_flight_details(self, flight_id: str) -> dict:
        return self._get(DETAILS_URL, flight=flight_id)
