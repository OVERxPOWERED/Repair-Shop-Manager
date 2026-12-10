from datetime import date

from apps.core.time import financial_year_label, financial_year_start, fy_bounds


def test_fy_bounds_april_to_march():
    assert fy_bounds(date(2026, 4, 1)) == (date(2026, 4, 1), date(2027, 3, 31))
    assert fy_bounds(date(2026, 12, 10)) == (date(2026, 4, 1), date(2027, 3, 31))
    assert fy_bounds(date(2027, 1, 1)) == (date(2026, 4, 1), date(2027, 3, 31))
    assert fy_bounds(date(2027, 3, 31)) == (date(2026, 4, 1), date(2027, 3, 31))


def test_fy_bounds_leap_year():
    assert fy_bounds(date(2024, 2, 29)) == (date(2023, 4, 1), date(2024, 3, 31))
    assert financial_year_start(date(2024, 2, 29)) == 2023
    assert financial_year_label(2023) == "23-24"
