import json
import re
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs

from .config import AIRCRAFT_POLL_S, LAT, LON
from .iss import track
from .pollers import State

# Типы задаём явно: на Windows mimetypes берёт их из реестра, и там .js бывает
# text/plain — браузер с таким типом не загружает ES-модули.
MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
}


def observer_point(query: str) -> tuple[float, float] | None:
    params = parse_qs(query, keep_blank_values=True)
    lat = params.get("lat", []) + params.get("latitude", [])
    lon = params.get("lon", []) + params.get("lng", []) + params.get("longitude", [])
    if not lat and not lon:
        return None

    def coordinate(values: list[str], limit: int) -> float:
        if len(values) != 1:
            raise ValueError
        text = values[0].strip().replace(",", ".")
        if not re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", text):
            raise ValueError
        value = float(text)
        if not -limit <= value <= limit:
            raise ValueError
        return value

    return coordinate(lat, 90), coordinate(lon, 180)


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, **MIME_TYPES}

    def __init__(self, *args, state: State, public_dir: Path, **kwargs):
        self.state = state
        self.public_dir = public_dir
        super().__init__(*args, directory=str(public_dir), **kwargs)


    def do_GET(self):
        path, _, query = self.path.partition("?")

        if path == "/api/aircraft":
            return self.send_aircraft(query)
        if path == "/api/iss":
            return self.send_json({"iss": track(self.state.orbit, time.time())})

        return super().do_GET()

    def send_aircraft(self, query: str):
        try:
            point = observer_point(query)
        except ValueError:
            return self.send_json({"error": "Expected lat (-90…90) and lon (-180…180)"}, 400)
        feed = self.state.feed_for(point or (LAT, LON))
        if feed is None:
            return self.send_json({"error": "Too many active locations"}, 503)
        # На первом запросе даём опросу время завершиться. Пустое небо и ожидание различаются.
        ready = feed.ready.wait(timeout=4)
        if ready and (feed.updated is None or time.monotonic() - feed.updated > 6 * AIRCRAFT_POLL_S):
            return self.send_json({"error": "Flight data unavailable"}, 503)
        data = {"aircraft": feed.aircraft}
        if point is not None:
            data["location"] = {"lat": point[0], "lon": point[1]}
        return self.send_json(data, 200 if ready else 202)

    def send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass


    def send_head(self):
        target = Path(self.translate_path(self.path)).resolve()   # %xx и ../ уже разобраны
        if not target.is_relative_to(self.public_dir) or \
                any(part.startswith(".") for part in target.relative_to(self.public_dir).parts):
            self.send_error(404)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None


def make_server(host: str, port: int, state: State, public_dir: Path) -> ThreadingHTTPServer:
    handler = partial(Handler, state=state, public_dir=Path(public_dir).resolve())
    return ThreadingHTTPServer((host, port), handler)
