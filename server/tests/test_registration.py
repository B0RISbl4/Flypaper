import pytest

from flypaper.registration import registration_country
from flypaper.registration_marks import MARKS


@pytest.mark.parametrize("number, country, iso2", [
    ("UP-B3733", "Kazakhstan", "KZ"),
    (" upb3733 ", "Kazakhstan", "KZ"),
    ("UP – A1234", "Kazakhstan", "KZ"),
    ("RA-73182", "Russia", "RU"),
    ("rf 12345", "Russia", "RU"),
    ("tc-lsa ", "Turkey", "TR"),
    ("9H‑ABC", "Malta", "MT"),
    ("9XR-WP", "Rwanda", "RW"),
    ("RDPL-34188", "Laos", "LA"),
    ("N1", "United States", "US"),
    ("N123AB", "United States", "US"),
    ("JA801A", "Japan", "JP"),
    ("HL8015", "South Korea", "KR"),
    ("VN-A321", "Vietnam", "VN"),
    ("VH-OQA", "Australia", "AU"),
    ("ZS-SAA", "South Africa", "ZA"),
    ("ZK-NZA", "New Zealand", "NZ"),
    ("PR-GTA", "Brazil", "BR"),
    ("PHBXA", "Netherlands", "NL"),
    ("P4-KCA", "Aruba", "AW"),
    ("D-2345", "Germany", "DE"),
    ("D2-ABC", "Angola", "AO"),
    ("D2ABC", "Angola", "AO"),
    ("C-FABC", "Canada", "CA"),
    ("CC-BGA", "Chile", "CL"),
    ("VP-BXY", "Bermuda", "BM"),
    ("VQBXY", "Bermuda", "BM"),
    ("VP-CXY", "Cayman Islands", "KY"),
    ("B-LAB", "Hong Kong", "HK"),
    ("B-MBA", "Macao", "MO"),
    ("B-30AC", "China", "CN"),
    ("B-11101", "Taiwan", "TW"),
    ("HB-JAA", "Switzerland", "CH"),
    ("PJ-WIN", "Curaçao / Sint Maarten", ""),
])
def test_registration_country(number, country, iso2):
    assert registration_country(number) == (country, iso2)


def test_all_marks_support_unfamiliar_suffixes_and_compact_numbers():
    for mark, expected in MARKS.items():
        prefix = mark if "-" in mark else mark + "-"
        for suffix in ("W1", "W1234", "W1234XZ"):
            assert registration_country(prefix + suffix) == expected, mark
            assert registration_country(prefix.replace("-", "") + suffix) == expected, mark


@pytest.mark.parametrize("number", [
    None, "", " ", "N/A", "UNKNOWN", "BLOCKED", "PRIVATE", "XX-0000", "123456",
    "UP", "UP-", "VP-B", "PH", "D2", "D--ABCD", "TC-??", "NOT-REAL",
])
def test_incomplete_or_unrecognized_registration(number):
    assert registration_country(number) == ("", "")
