import json
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

import pytest

from flypaper.fr24 import FR24Client
from flypaper.pollers import AircraftFeed, update_feed
from flypaper.ratelimit import poll_delay


def response(data):
    return BytesIO(json.dumps(data).encode())


def row(lat=0):
    return ["ABCDEF", lat, 0, 0, 10000, 250, "", "", "B738", "RA-73313", 0,
            "OMS", "LED", "N4308", 0, 0, "NWS308", "", "NWS"]


def test_feed_ignores_metadata_and_bad_rows_and_keeps_zeroes():
    data = {"full_count": 45, "version": 4, "short": [], "bad": row(None),
            "outside": row(95), "a123": row()[:17]}
    with patch("flypaper.fr24.urlopen", return_value=response(data)) as get:
        flight, = FR24Client().get_flights("1,-1,-1,1")
    query = parse_qs(urlsplit(get.call_args.args[0].full_url).query)
    assert query["bounds"] == ["1,-1,-1,1"]
    assert flight.id == "a123"
    assert flight.latitude == flight.longitude == flight.heading == 0
    assert flight.airline_icao == ""
    assert flight.airline_iata == "N4"


def test_only_nearest_flight_needs_details_and_reuses_them():
    data = {"1234": row(0.5), "5678": row(0.1)}
    details = {
        "aircraft": {"model": {"text": "Boeing 737"}, "age": 12},
        "airport": {"origin": {"position": {"region": {"city": "Omsk"}}}},
    }
    feed = AircraftFeed(last_seen=0)
    client = FR24Client()
    with patch("flypaper.fr24.urlopen", side_effect=[response(data), response(details), response(data)]) as get:
        update_feed(client, (0, 0), feed)
        update_feed(client, (0, 0), feed)
    assert get.call_count == 3
    assert parse_qs(urlsplit(get.call_args_list[1].args[0].full_url).query) == {"flight": ["5678"]}
    assert feed.aircraft["callsign"] == "NWS308"
    assert feed.aircraft["airline"] == "NWS"
    assert feed.aircraft["registration_country"] == "Russia"
    assert feed.aircraft["registration_country_iso2"] == "RU"
    assert feed.aircraft["model_name"] == "Boeing 737"
    assert feed.aircraft["aircraft_age"] == "12"
    assert feed.aircraft["origin_city"] == "Omsk"
    assert feed.aircraft["alt_m"] == 3048


def test_invalid_response_is_not_an_empty_sky():
    with patch("flypaper.fr24.urlopen", return_value=response(None)), pytest.raises(ValueError):
        FR24Client().get_flights("1,-1,-1,1")


def test_429_reaches_poller_without_client_retries():
    error = HTTPError("https://example.test", 429, "Too Many Requests", {"Retry-After": "45"}, None)
    with patch("flypaper.fr24.urlopen", side_effect=error) as get, pytest.raises(HTTPError) as caught:
        FR24Client().get_flights("1,-1,-1,1")
    get.assert_called_once()
    assert poll_delay(caught.value, 1, 10) == 45
