import os
from pathlib import Path

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))

PROJECT_ROOT = Path(__file__).resolve().parents[3]
PUBLIC_DIR = Path(os.environ.get("FLYPAPER_PUBLIC_DIR", PROJECT_ROOT / "public")).resolve()

LAT, LON = 59.938744, 30.314166
RADIUS_M = 75_000
AIRCRAFT_POLL_S = 10
AIRCRAFT_WORKERS = 5
LOCATION_IDLE_S = 60
MAX_LOCATIONS = 32
ISS_POLL_S = 2 * 3600       # CelesTrak публикует обновления GP каждые два часа
ISS_MAX_AGE_S = 3 * 86400
ISS_CACHE = Path.home() / ".cache" / "flypaper" / "iss.csv"

MAX_RATE_LIMIT_BACKOFF_S = 15 * 60
