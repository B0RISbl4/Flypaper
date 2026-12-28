import os
from pathlib import Path

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))

PROJECT_ROOT = Path(__file__).resolve().parents[3]
PUBLIC_DIR = Path(os.environ.get("FLYPAPER_PUBLIC_DIR", PROJECT_ROOT / "public")).resolve()

LAT, LON = 59.938744, 30.314166
RADIUS_M = 75_000
AIRCRAFT_POLL_S = 10

MAX_RATE_LIMIT_BACKOFF_S = 15 * 60
