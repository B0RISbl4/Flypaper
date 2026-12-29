import io
from unittest.mock import patch

import pytest

from flypaper import iss
from flypaper.pollers import State


# Элементы CelesTrak для МКС от 27 декабря 2026 года. Тесты не обращаются к сети.
CSV = """OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT
ISS (ZARYA),1998-067A,2026-12-27T15:16:57.428256,15.50019224,.00065181,51.6323,62.5970,173.8499,186.2571,0,U,25544,999,60174,.99677441E-4,.5241E-4,0
"""


def test_track_is_utc_and_expires():
    orbit = iss.parse_orbit(CSV)
    now = 1798430910  # 28 декабря, 04:08:30 UTC
    result = iss.track(orbit, now)
    assert result["start"] + result["step"] == now
    assert len(result["positions"]) == 26
    assert result["positions"][1] == pytest.approx([-4649.7132, -223.881, 4938.1919], abs=.001)
    assert iss.track(None, now) is None
    assert iss.track(orbit, orbit.epoch + iss.ISS_MAX_AGE_S) is None


def test_only_iss_is_accepted():
    with pytest.raises(ValueError):
        iss.parse_orbit(CSV.replace("25544", "12345"))


def test_poll_updates_track_and_ignores_invalid_data(tmp_path, monkeypatch):
    cache = tmp_path / "iss.csv"
    monkeypatch.setattr(iss, "ISS_CACHE", cache)
    now = 1798430910
    state = State()
    updated = CSV.replace("15:16:57", "15:16:59")
    responses = [io.BytesIO(data.encode()) for data in (CSV, updated, CSV, "no data")]
    results = []

    def wait(seconds):
        assert seconds == iss.ISS_POLL_S
        results.append(iss.track(state.orbit, now))
        if len(results) == 4:
            raise StopIteration

    with patch.object(iss, "urlopen", side_effect=responses), patch.object(iss, "time") as clock:
        clock.time.return_value = now
        clock.sleep.side_effect = wait
        with pytest.raises(StopIteration):
            iss.poll_iss(state)
    assert results[0]["positions"] != results[1]["positions"]
    assert results[1] == results[2] == results[3]
    assert cache.read_text(encoding="utf-8") == updated


def test_restart_reuses_cache(tmp_path, monkeypatch):
    cache = tmp_path / "iss.csv"
    cache.write_text(CSV, encoding="utf-8")
    monkeypatch.setattr(iss, "ISS_CACHE", cache)
    state = State()
    with patch.object(iss, "urlopen") as request, patch.object(iss, "time") as clock:
        clock.time.return_value = 1798430910
        clock.sleep.side_effect = StopIteration
        with pytest.raises(StopIteration):
            iss.poll_iss(state)
        request.assert_not_called()
    assert state.orbit.epoch == iss.parse_orbit(CSV).epoch
