import http.client
import json
import threading

import pytest

from flypaper.app import make_server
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
    assert json.loads(get("/api/aircraft")[2]) == {"aircraft": None}
    state.aircraft = {"callsign": "SBI1037"}
    assert json.loads(get("/api/aircraft?t=1")[2]) == {"aircraft": {"callsign": "SBI1037"}}


def test_iss_api_without_orbit(site):
    _, get = site
    status, ctype, body = get("/api/iss")
    assert status == 200 and ctype.startswith("application/json")
    assert json.loads(body) == {"iss": None}
