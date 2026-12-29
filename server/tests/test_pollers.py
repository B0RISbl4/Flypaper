from unittest.mock import patch
from urllib.error import HTTPError

import pytest

from flypaper.config import AIRCRAFT_POLL_S, AIRCRAFT_WORKERS, LOCATION_IDLE_S, MAX_LOCATIONS
from flypaper.flights import DETAIL_FIELDS
from flypaper.fr24 import FR24Client, PollingPaused
from flypaper.pollers import State, carry_over_details, update_feed


def aircraft(**overrides):
    data = {"registration": "RA-73182", "origin": "LED", "dest": "OVB",
            "origin_city": "", "dest_city": "", **{field: "" for field in DETAIL_FIELDS}}
    return {**data, **overrides}


def test_details_are_carried_over_for_the_same_aircraft():
    previous = aircraft(model_name="Airbus A320-214", origin_city="Saint Petersburg", dest_city="Novosibirsk")
    selected = carry_over_details(aircraft(), previous)
    assert selected["model_name"] == "Airbus A320-214"
    assert selected["origin_city"] == "Saint Petersburg"
    assert selected["dest_city"] == "Novosibirsk"


def test_cities_are_not_carried_over_after_route_change():
    previous = aircraft(dest_city="Novosibirsk")
    assert carry_over_details(aircraft(dest="SVO"), previous)["dest_city"] == ""


def test_other_aircraft_keeps_its_own_data():
    previous = aircraft(model_name="Airbus A320-214")
    assert carry_over_details(aircraft(registration="TC-LSA"), previous)["model_name"] == ""


def test_nothing_to_merge():
    assert carry_over_details(None, aircraft()) is None
    assert carry_over_details(aircraft(), None) == aircraft()


def test_shared_feed_and_idle_expiry():
    state = State()
    with patch("flypaper.pollers.time.monotonic", return_value=100) as now:
        first = state.feed_for((0, 0))
        assert state.next_feed() == ((0, 0), first)
        second = state.feed_for((1, 1))
        assert state.next_feed() == ((1, 1), second)
        state.finish_feed(first, None)
        state.finish_feed(second, None)
        now.return_value += LOCATION_IDLE_S - 1
        assert state.feed_for((0, 0)) is first
        now.return_value += 2
        assert state.feed_for((1, 1)) is not second
        assert state.feed_for((0, 0)) is first


def test_limit_allows_existing_locations():
    state = State()
    for i in range(MAX_LOCATIONS):
        assert state.feed_for((0, i)) is not None
    assert state.feed_for((1, 1)) is None
    assert state.feed_for((0, 0)) is not None


def test_updates_use_only_the_requested_location():
    state = State()
    first = state.feed_for((1, 2))
    first.aircraft = aircraft()
    second = state.feed_for((-3, -4))
    with patch("flypaper.pollers.fetch_nearby", return_value=[]) as fetch:
        update_feed(None, (-3, -4), second)
        fetch.assert_called_once_with(None, lat=-3, lon=-4, detailed_registration=None, detailed_route=None)
    assert first.aircraft == aircraft()
    assert second.ready.is_set() and second.aircraft is None


def test_no_background_requests_after_leaving_a_city():
    state = State()
    with patch("flypaper.pollers.time.monotonic", return_value=100) as now:
        tokyo = state.feed_for((35, 139))
        assert state.feed_for((35, 139)) is tokyo
        assert state.next_feed()[1] is tokyo
        sydney = state.feed_for((-33, 151))
        now.return_value += 3 * AIRCRAFT_POLL_S
        active = state.feed_for((60, 30))
        assert state.next_feed()[1] is active
        assert state.feed_for((-33, 151)) is sydney
        assert state.next_feed()[1] is sydney
        with patch.object(state.changed, "wait", side_effect=StopIteration), pytest.raises(StopIteration):
            state.next_feed()


def test_six_cities_update_independently_and_share_inflight_requests():
    state = State()
    cities = [(i, i) for i in range(6)]
    with patch("flypaper.pollers.time.monotonic", return_value=100) as now:
        for cycle in range(8):
            now.return_value = 100 + cycle * AIRCRAFT_POLL_S
            for point in cities:
                state.feed_for(point)
            for start in range(0, len(cities), AIRCRAFT_WORKERS):
                batch = cities[start:start + AIRCRAFT_WORKERS]
                jobs = [state.next_feed() for _ in batch]
                assert [point for point, _ in jobs] == batch
                now.return_value += .5
                for point, feed in jobs:
                    assert state.feed_for(point) is feed
                    assert feed.due is None
                    feed.publish(None)
                    state.finish_feed(feed, None)
            assert all(now.return_value - f.updated < 1 for f in state.feeds.values())


def test_busy_city_does_not_delay_new_city_and_repeats_are_spaced():
    state = State()
    with patch("flypaper.pollers.time.monotonic", return_value=100) as now:
        first = state.feed_for((1, 1))
        assert state.next_feed()[1] is first
        state.finish_feed(first, None)
        now.return_value += 1
        state.feed_for((1, 1))
        second = state.feed_for((2, 2))
        assert state.next_feed()[1] is second
        with patch.object(state.changed, "wait", side_effect=StopIteration) as wait, pytest.raises(StopIteration):
            state.next_feed()
        wait.assert_called_once_with(AIRCRAFT_POLL_S - 1)
        now.return_value = 100 + AIRCRAFT_POLL_S
        assert state.next_feed()[1] is first


def test_returning_tab_waits_for_a_fresh_result():
    state = State()
    with patch("flypaper.pollers.time.monotonic", return_value=100) as now:
        feed = state.feed_for((1, 1))
        state.next_feed()
        feed.publish(aircraft())
        state.finish_feed(feed, None)
        now.return_value += 50
        assert state.feed_for((1, 1)) is feed
        assert not feed.ready.is_set()
        assert state.next_feed()[1] is feed


def test_shared_rate_limit_blocks_details_and_resumes_with_one_probe():
    state = State()
    limited = HTTPError("https://example.test", 429, "Too Many Requests", {}, None)
    with patch("flypaper.pollers.time.monotonic", return_value=100) as now:
        for i in range(3):
            state.feed_for((i, i))
        first, second, third = [state.next_feed()[1] for _ in range(3)]
        state.finish_feed(first, limited)
        state.finish_feed(second, limited)
        state.finish_feed(third, None)
        assert state.rate_limit_streak == 1
        assert state.paused_until == 120
        client = FR24Client(can_request=state.can_request)
        with patch("flypaper.fr24.urlopen") as get, pytest.raises(PollingPaused):
            client.get_flight_details("abc")
        get.assert_not_called()
        state.feed_for((5, 5))
        with patch.object(state.changed, "wait", side_effect=StopIteration) as wait, pytest.raises(StopIteration):
            state.next_feed()
        wait.assert_called_once_with(20)
        now.return_value = 120
        state.feed_for((6, 6))
        probe = state.next_feed()[1]
        with patch.object(state.changed, "wait", side_effect=StopIteration), pytest.raises(StopIteration):
            state.next_feed()
        state.finish_feed(probe, limited)
        assert state.paused_until == 160
        now.return_value = 160
        for i in range(3):
            state.feed_for((i, i))
        state.finish_feed(state.next_feed()[1], None)
        assert state.rate_limit_streak == 0
        assert state.next_feed()[0] != state.next_feed()[0]
