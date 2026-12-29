import math
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError

from .config import MAX_RATE_LIMIT_BACKOFF_S


def is_rate_limited(error: Exception | None) -> bool:
    return isinstance(error, HTTPError) and error.code == 429


def poll_delay(error: Exception | None, rate_limit_streak: int, base_interval: float) -> float:
    if not is_rate_limited(error):
        return base_interval

    exponent = min(max(rate_limit_streak, 1), 10)
    backoff = min(base_interval * 2**exponent, MAX_RATE_LIMIT_BACKOFF_S)

    # Retry-After может только удлинить паузу: FlightRadar24 присылает и 0.
    retry_after = error.headers.get("Retry-After") if error.headers else None
    if retry_after:
        try:
            seconds = float(retry_after)
            if math.isfinite(seconds):
                return max(backoff, seconds)
        except (TypeError, ValueError):
            pass
        try:
            retry_at = parsedate_to_datetime(retry_after)
            if retry_at.tzinfo is None:
                retry_at = retry_at.replace(tzinfo=timezone.utc)
            return max(backoff, (retry_at - datetime.now(timezone.utc)).total_seconds())
        except (TypeError, ValueError, OverflowError):
            pass

    return backoff
