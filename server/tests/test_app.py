import http.client
import json
import threading

import pytest

from flypaper.app import make_server, observer_point
from flypaper.config import LAT, LON
from flypaper.pollers import State


@pytest.fixture
def site(tmp_path):
    public = tmp_path / "public"
    (public / "assets" / "js").mkdir(parents=True)
    (public / "index.html").write_text("<!doctype html><title>Flypaper</title>", encoding="utf-8")
    (public / "assets" / "js" / "main.js").write_text("export {};", encoding="utf-8")
    (public / ".secret").write_text("hidden", encoding="utf-8")
    (tmp_path / "outside.txt").write_text("outside", encoding="utf-8")

    state = State()
    server = make_server("127.0.0.1", 0, state, public)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    def get(path):
        conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=5)
        conn.request("GET", path)
        response = conn.getresponse()
        return response.status, response.getheader("Content-Type"), response.read()

    yield state, get
    server.shutdown()
    server.server_close()


def test_static_pages_are_served(site):
    _, get = site
    status, ctype, body = get("/")
    assert status == 200 and b"Flypaper" in body
    assert ctype.startswith("text/html")


def test_js_modules_get_javascript_mime_type(site):
    _, get = site
    status, ctype, _ = get("/assets/js/main.js")
    assert status == 200
    assert ctype.startswith("text/javascript")


@pytest.mark.parametrize("path", ["/.secret", "/../outside.txt", "/%2e%2e/outside.txt", "/assets/"])
def test_hidden_files_parent_dirs_and_listings_are_not_served(site, path):
    _, get = site
    assert get(path)[0] == 404


def test_aircraft_api_returns_current_state(site):
    state, get = site
    feed = state.feed_for((LAT, LON))
    feed.publish(None)
    assert json.loads(get("/api/aircraft")[2]) == {"aircraft": None}
    feed.publish({"callsign": "SBI1037"})
    assert json.loads(get("/api/aircraft?t=1")[2]) == {"aircraft": {"callsign": "SBI1037"}}


def test_aircraft_api_keeps_observers_separate(site):
    state, get = site
    for point, callsign in [((LAT, LON), "LED"), ((0, -75), "WEST"), ((-33.86, 151.2), "SYD")]:
        feed = state.feed_for(point)
        feed.publish({"callsign": callsign})
    assert json.loads(get("/api/aircraft?lat=0&lon=-75")[2]) == {
        "aircraft": {"callsign": "WEST"}, "location": {"lat": 0, "lon": -75}
    }
    data = json.loads(get("/api/aircraft?lon=151.20&lat=-33.86")[2])
    assert data["aircraft"]["callsign"] == "SYD"
    assert json.loads(get("/api/aircraft")[2])["aircraft"]["callsign"] == "LED"
    assert len(state.feeds) == 3


def test_failed_and_stale_feeds_are_not_clear_sky(site):
    state, get = site
    feed = state.feed_for((0, 0))
    feed.ready.set()
    assert get("/api/aircraft?lat=0&lon=0")[0] == 503
    feed.publish({"callsign": "OLD"})
    feed.updated -= 120
    assert get("/api/aircraft?lat=0&lon=0")[0] == 503
    feed.publish(None)
    assert get("/api/aircraft?lat=0&lon=0")[0] == 200


def test_bad_locations_are_not_polled(site):
    state, get = site
    for query in ("lat=40", "lon=30", "lat=&lon=", "lat=nan&lon=2", "lat=1&lon=inf",
                  "lat=45&lat=33&lon=0", "lat=-90.01&lon=0", "lat=0&lon=181", "lat=0&lon=1&lng=2"):
        status, _, body = get("/api/aircraft?" + query)
        assert status == 400 and "error" in json.loads(body)
    assert not state.feeds


@pytest.mark.parametrize("query,expected", [
    ("", None), ("t=23", None), ("lat=0&lon=0", (0, 0)),
    ("lat=90&lng=180", (90, 180)), ("lat=-90&lon=-180", (-90, -180)),
    ("latitude=-33,86&longitude=151.20", (-33.86, 151.2)),
])
def test_observer_coordinates(query, expected):
    assert observer_point(query) == expected


def test_iss_api_without_orbit(site):
    _, get = site
    status, ctype, body = get("/api/iss")
    assert status == 200 and ctype.startswith("application/json")
    assert json.loads(body) == {"iss": None}
