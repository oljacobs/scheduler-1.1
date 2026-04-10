"""
Fire Department Scheduler - Shift Rotation Logic
Handles AA/BB/CC 48-on/96-off 3-shift rotation.
"""
from datetime import date, timedelta
import db


def get_shift_for_date(target_date):
    """
    Returns 'A', 'B', or 'C' for the given date.
    Uses a reference date + shift stored in config.
    The 48/96 pattern repeats every 6 days:
      Day 0-1: Shift A (or whichever shift is reference)
      Day 2-3: Next shift
      Day 4-5: Last shift
    """
    ref_str = db.get_config('shift_reference_date', '2026-04-07')
    ref_shift = db.get_config('shift_reference_shift', 'A')

    ref = date.fromisoformat(ref_str)
    if isinstance(target_date, str):
        target_date = date.fromisoformat(target_date)

    delta = (target_date - ref).days
    # Normalize to positive range
    offset = delta % 6
    if offset < 0:
        offset += 6

    shifts = ['A', 'B', 'C']
    base_idx = shifts.index(ref_shift)

    if offset in (0, 1):
        return shifts[base_idx % 3]
    elif offset in (2, 3):
        return shifts[(base_idx + 1) % 3]
    else:
        return shifts[(base_idx + 2) % 3]


def get_working_shift_employees(target_date):
    """Returns employees scheduled to work on target_date based on their shift."""
    shift = get_shift_for_date(target_date)
    import sqlite3
    conn = db.get_db()
    rows = conn.execute(
        'SELECT * FROM employees WHERE shift=? AND active=1 ORDER BY rank, name',
        (shift,)
    ).fetchall()
    conn.close()
    return db.rows_to_list(rows), shift


def get_month_shifts(year, month):
    """Returns a dict of {date_str: shift} for every day in a month."""
    from calendar import monthrange
    days = monthrange(year, month)[1]
    result = {}
    for d in range(1, days + 1):
        dt = date(year, month, d)
        result[dt.isoformat()] = get_shift_for_date(dt)
    return result


def get_range_shifts(start_date, end_date):
    """Returns a dict of {date_str: shift} for a date range."""
    if isinstance(start_date, str):
        start_date = date.fromisoformat(start_date)
    if isinstance(end_date, str):
        end_date = date.fromisoformat(end_date)
    result = {}
    current = start_date
    while current <= end_date:
        result[current.isoformat()] = get_shift_for_date(current)
        current += timedelta(days=1)
    return result
