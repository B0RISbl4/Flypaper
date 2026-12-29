import re

from .registration_marks import MARKS, NUMERIC_SERIES

UNKNOWN = ("", "")
_PLACEHOLDERS = {"", "UNKNOWN", "UNK", "BLOCKED", "PRIVATE", "NONE", "NULL", "NIL",
                 "NA", "N/A", "NOREG", "INVALID", "ZZZZ"}

# Дефис задаёт границу знака (D-2… и D2-… — разные страны), но может быть
# частью самого знака, как в VP-B. Для номеров без дефиса строим отдельный индекс.
_SEPARATED = {mark if "-" in mark else mark + "-": country for mark, country in MARKS.items()}
_COMPACT = {mark.replace("-", ""): country for mark, country in MARKS.items()}
_MAX_PREFIX = max(map(len, _SEPARATED))


def registration_country(registration: str | None) -> tuple[str, str]:
    """Определяет реестр по наиболее длинному знаку, не проверяя формат всего номера."""
    number = (registration or "").strip().upper()
    if number in _PLACEHOLDERS or number.isdigit():
        return UNKNOWN
    number = re.sub(r"\s*[-‐‑–—−]\s*|\s+", "-", number)
    if not re.fullmatch(r"[A-Z0-9]+(?:-[A-Z0-9]+)*", number):
        return UNKNOWN

    index = _SEPARATED if "-" in number else _COMPACT
    for size in range(min(len(number), _MAX_PREFIX), 0, -1):
        prefix = number[:size]
        if prefix not in index:
            continue
        suffix = number[size:]
        if not suffix:
            return UNKNOWN
        country = index[prefix]
        if suffix.isdigit():
            return NUMERIC_SERIES.get((prefix.rstrip("-"), len(suffix)), country)
        return country
    return UNKNOWN
