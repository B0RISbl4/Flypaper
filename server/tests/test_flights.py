from types import SimpleNamespace
from unittest.mock import Mock
from urllib.error import HTTPError

import pytest

from flypaper.flights import fetch_nearby, search_bounds


def flight(name, lat, lon, ground=False):
    return SimpleNamespace(
        id="aaa123", callsign=name, on_ground=ground, latitude=lat, longitude=lon, altitude=10000,
        heading=90, aircraft_code="A320", registration="", airline_icao="", airline_iata="",
        origin_airport_iata="", destination_airport_iata="", ground_speed=300,
    )


def test_distance_direction_and_order_follow_observer():
    api = Mock()
    api.get_flights.return_value = [
        flight("WEST", 0, -80.3), flight("EAST", 0, -79.9),
        flight("GROUND", 0, -80, True), flight("OUTSIDE", .6, -79.4),
    ]
    nearby = fetch_nearby(api, lat=0, lon=-80)
    assert [a.callsign for a in nearby] == ["EAST", "WEST"]
    assert nearby[0].dist_m == pytest.approx(11119.5, abs=.1)
    assert nearby[0].bearing == pytest.approx(90)
    assert nearby[0].elevation == pytest.approx(15.33, abs=.01)
    assert fetch_nearby(api, lat=0, lon=-80.2)[0].callsign == "WEST"


def test_nearest_can_be_across_the_date_line():
    api = Mock()
    api.get_flights.side_effect = [[flight("FAR", 0, 179.5)], [flight("NEAR", 0, -179.95)]]
    closest = fetch_nearby(api, lat=0, lon=179.95)[0]
    assert closest.callsign == "NEAR"
    assert closest.dist_m == pytest.approx(11119.5, abs=.1)
    assert api.get_flights.call_count == 2


@pytest.mark.parametrize("previous", [None, "UP-B3733"])
def test_country_available_with_failed_or_skipped_details(previous):
    api = Mock()
    aircraft = flight("NEAR", 0, 0)
    aircraft.registration = "UP-B3733"
    api.get_flights.return_value = [aircraft]
    api.get_flight_details.side_effect = TimeoutError()
    selected, = fetch_nearby(api, detailed_registration=previous, lat=0, lon=0)
    assert (selected.registration_country, selected.registration_country_iso2) == ("Kazakhstan", "KZ")
    assert api.get_flight_details.call_count == (1 if previous is None else 0)


def test_rate_limit_on_details_reaches_poller():
    api = Mock()
    aircraft = flight("NEAR", 0, 0)
    aircraft.registration = "TEST"
    api.get_flights.return_value = [aircraft]
    api.get_flight_details.side_effect = HTTPError("https://example.test", 429, "Too Many Requests", {}, None)
    with pytest.raises(HTTPError, match="HTTP Error 429"):
        fetch_nearby(api, lat=0, lon=0)


@pytest.mark.parametrize("lat,lon", [(90, 180), (-90, -180), (0, 180), (10, -179.9), (-33, 151)])
def test_search_bounds_are_valid(lat, lon):
    bounds = search_bounds(lat, lon)
    for box in bounds:
        north, south, west, east = map(float, box.split(","))
        assert -90 <= south <= lat <= north <= 90
        assert -180 <= west < east <= 180
