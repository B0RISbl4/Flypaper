import logging
import threading
import time
from dataclasses import asdict, dataclass, field

from .config import AIRCRAFT_POLL_S, AIRCRAFT_WORKERS, LOCATION_IDLE_S, MAX_LOCATIONS
from .flights import DETAIL_FIELDS, fetch_nearby
from .fr24 import FR24Client, PollingPaused
from .iss import Orbit, poll_iss
from .ratelimit import is_rate_limited, poll_delay

log = logging.getLogger(__name__)


@dataclass
class AircraftFeed:
    last_seen: float
    due: float | None = None
    next_allowed: float = 0
    busy: bool = False
    aircraft: dict | None = None
    updated: float | None = None
    ready: threading.Event = field(default_factory=threading.Event)

    def publish(self, aircraft: dict | None) -> None:
        self.aircraft = aircraft
        self.updated = time.monotonic()
        self.ready.set()


@dataclass
class State:
    orbit: Orbit | None = None
    feeds: dict[tuple[float, float], AircraftFeed] = field(default_factory=dict)
    changed: threading.Condition = field(default_factory=threading.Condition)
    paused_until: float = 0
    rate_limit_streak: int = 0

    def _expire(self, now: float) -> None:
        for point, feed in list(self.feeds.items()):
            if not feed.busy and now - feed.last_seen >= LOCATION_IDLE_S:
                del self.feeds[point]

    def feed_for(self, point: tuple[float, float]) -> AircraftFeed | None:
        with self.changed:
            now = time.monotonic()
            self._expire(now)
            feed = self.feeds.get(point)
            if feed is None:
                if len(self.feeds) >= MAX_LOCATIONS:
                    return None
                feed = self.feeds[point] = AircraftFeed(last_seen=now)
            # Вкладки одной точки делят и запрос, и интервал между обновлениями.
            returning = now - feed.last_seen > 2 * AIRCRAFT_POLL_S
            if not feed.busy and (feed.due is None or returning):
                feed.due = max(now, feed.next_allowed)
                if returning and now >= self.paused_until:
                    feed.ready.clear()
                self.changed.notify()
            feed.last_seen = now
            return feed

    def next_feed(self) -> tuple[tuple[float, float], AircraftFeed]:
        # Повторный опрос нужен только там, откуда по-прежнему приходят запросы.
        with self.changed:
            while True:
                now = time.monotonic()
                self._expire(now)
                if now < self.paused_until:
                    self.changed.wait(self.paused_until - now)
                    continue
                # После 429 сначала проверяем один город, чтобы не повторить всплеск запросов.
                if self.rate_limit_streak and any(f.busy for f in self.feeds.values()):
                    self.changed.wait()
                    continue
                pending = [(feed.due, point) for point, feed in self.feeds.items()
                           if feed.due is not None and now - feed.last_seen <= 2 * AIRCRAFT_POLL_S]
                if not pending:
                    self.changed.wait(LOCATION_IDLE_S if self.feeds else None)
                    continue
                due, point = min(pending)
                if due > now:
                    self.changed.wait(due - now)
                    continue
                feed = self.feeds[point]
                feed.due = None
                feed.busy = True
                feed.next_allowed = now + AIRCRAFT_POLL_S
                return point, feed

    def can_request(self) -> bool:
        with self.changed:
            return time.monotonic() >= self.paused_until

    def finish_feed(self, feed: AircraftFeed, error: Exception | None) -> None:
        with self.changed:
            now = time.monotonic()
            feed.busy = False
            if is_rate_limited(error):
                # Несколько одновременных 429 считаем одной неудачной попыткой.
                if now >= self.paused_until:
                    self.rate_limit_streak += 1
                delay = poll_delay(error, self.rate_limit_streak, AIRCRAFT_POLL_S)
                self.paused_until = max(self.paused_until, now + delay)
                log.warning("FlightRadar24 HTTP 429: pausing all locations for %g seconds",
                            self.paused_until - now)
            elif error is None and now >= self.paused_until:
                self.rate_limit_streak = 0
            if error is not None:
                feed.ready.set()
            self.changed.notify_all()


def carry_over_details(selected: dict | None, previous: dict | None) -> dict | None:
    if not selected or not previous or selected["registration"] != previous.get("registration"):
        return selected
    for field in DETAIL_FIELDS:
        if not selected[field]:
            selected[field] = previous.get(field, "")
    if selected["origin"] == previous.get("origin") and not selected["origin_city"]:
        selected["origin_city"] = previous.get("origin_city", "")
    if selected["dest"] == previous.get("dest") and not selected["dest_city"]:
        selected["dest_city"] = previous.get("dest_city", "")
    return selected


def update_feed(api: FR24Client, point: tuple[float, float], feed: AircraftFeed) -> None:
    previous = feed.aircraft
    nearby = fetch_nearby(
        api, lat=point[0], lon=point[1],
        detailed_registration=previous.get("registration") if previous else None,
        detailed_route=(previous.get("origin", ""), previous.get("dest", "")) if previous else None,
    )
    selected = asdict(nearby[0]) if nearby else None
    feed.publish(carry_over_details(selected, previous))


def poll_aircraft(state: State) -> None:
    api = FR24Client(can_request=state.can_request)
    while True:
        point, feed = state.next_feed()
        error = None
        try:
            update_feed(api, point, feed)
        except Exception as exc:
            error = exc
            if not is_rate_limited(exc) and not isinstance(exc, PollingPaused):
                log.warning("aircraft poll failed for %s: %s", point, exc)
        finally:
            state.finish_feed(feed, error)


def start(state: State) -> None:
    threading.Thread(target=poll_iss, args=(state,), name="poll_iss", daemon=True).start()
    for i in range(AIRCRAFT_WORKERS):
        threading.Thread(target=poll_aircraft, args=(state,), name=f"poll_aircraft_{i}", daemon=True).start()
