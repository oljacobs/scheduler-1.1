"""
Fire Department Scheduler - Database Layer
Uses Python's built-in sqlite3 module. No external dependencies.
"""
import sqlite3
import os
import json
from datetime import datetime

# DB_PATH can be overridden by the DB_PATH environment variable.
# On Railway: mount a volume at /data and set DB_PATH=/data/scheduler.db
# Locally: defaults to scheduler.db next to this file.
_default_db = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'scheduler.db')
DB_PATH = os.environ.get('DB_PATH', _default_db)


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def row_to_dict(row):
    if row is None:
        return None
    return dict(row)


def rows_to_list(rows):
    return [dict(r) for r in rows]


def init_db():
    conn = get_db()
    c = conn.cursor()

    c.executescript('''
        CREATE TABLE IF NOT EXISTS config (
            key   TEXT PRIMARY KEY,
            value TEXT
        );

        CREATE TABLE IF NOT EXISTS employees (
            id              TEXT PRIMARY KEY,
            name            TEXT NOT NULL,
            rank            TEXT DEFAULT '',
            shift           TEXT CHECK(shift IN ('A','B','C','')) DEFAULT '',
            phone           TEXT DEFAULT '',
            email           TEXT DEFAULT '',
            carrier         TEXT DEFAULT '',
            pin             TEXT DEFAULT '',
            role            TEXT DEFAULT 'employee' CHECK(role IN ('employee','supervisor','admin')),
            certifications  TEXT DEFAULT '[]',
            ot_hours        REAL DEFAULT 0,
            active          INTEGER DEFAULT 1,
            created_at      TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS apparatus (
            id              TEXT PRIMARY KEY,
            name            TEXT NOT NULL,
            station         TEXT DEFAULT '',
            type            TEXT DEFAULT '',
            min_staffing    INTEGER DEFAULT 2,
            required_certs  TEXT DEFAULT '[]',
            notes           TEXT DEFAULT '',
            active          INTEGER DEFAULT 1,
            sort_order      INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS assignments (
            id          TEXT PRIMARY KEY,
            date        TEXT NOT NULL,
            employee_id TEXT NOT NULL,
            apparatus_id TEXT,
            position    TEXT DEFAULT '',
            modified_by TEXT DEFAULT '',
            created_at  TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
            FOREIGN KEY (apparatus_id) REFERENCES apparatus(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS events (
            id          TEXT PRIMARY KEY,
            date        TEXT NOT NULL,
            type        TEXT NOT NULL DEFAULT 'other',
            title       TEXT NOT NULL,
            apparatus_id TEXT,
            time_start  TEXT DEFAULT '',
            time_end    TEXT DEFAULT '',
            description TEXT DEFAULT '',
            location    TEXT DEFAULT '',
            created_by  TEXT DEFAULT '',
            created_at  TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS event_employees (
            id          TEXT PRIMARY KEY,
            event_id    TEXT NOT NULL,
            employee_id TEXT NOT NULL,
            FOREIGN KEY (event_id)    REFERENCES events(id)    ON DELETE CASCADE,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS shift_trades (
            id              TEXT PRIMARY KEY,
            requester_id    TEXT NOT NULL,
            target_id       TEXT NOT NULL,
            trade_date      TEXT NOT NULL,
            return_date     TEXT DEFAULT '',
            status          TEXT DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','approved','denied')),
            approved_by     TEXT DEFAULT '',
            notes           TEXT DEFAULT '',
            created_at      TEXT DEFAULT (datetime('now')),
            updated_at      TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (requester_id) REFERENCES employees(id),
            FOREIGN KEY (target_id)    REFERENCES employees(id)
        );

        CREATE TABLE IF NOT EXISTS overtime_slots (
            id          TEXT PRIMARY KEY,
            date        TEXT NOT NULL,
            apparatus_id TEXT,
            position    TEXT DEFAULT '',
            reason      TEXT DEFAULT '',
            status      TEXT DEFAULT 'open' CHECK(status IN ('open','filled','cancelled')),
            filled_by   TEXT DEFAULT '',
            created_by  TEXT DEFAULT '',
            created_at  TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (apparatus_id) REFERENCES apparatus(id)
        );

        CREATE TABLE IF NOT EXISTS ot_responses (
            id              TEXT PRIMARY KEY,
            slot_id         TEXT NOT NULL,
            employee_id     TEXT NOT NULL,
            sent_at         TEXT DEFAULT (datetime('now')),
            response        TEXT DEFAULT '',
            responded_at    TEXT DEFAULT '',
            FOREIGN KEY (slot_id)     REFERENCES overtime_slots(id) ON DELETE CASCADE,
            FOREIGN KEY (employee_id) REFERENCES employees(id)
        );

        CREATE TABLE IF NOT EXISTS vacation (
            id          TEXT PRIMARY KEY,
            employee_id TEXT NOT NULL,
            start_date  TEXT NOT NULL,
            end_date    TEXT NOT NULL,
            notes       TEXT DEFAULT '',
            create_ot   INTEGER DEFAULT 0,
            created_by  TEXT DEFAULT '',
            created_at  TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS announcements (
            id          TEXT PRIMARY KEY,
            title       TEXT NOT NULL,
            body        TEXT NOT NULL,
            author_id   TEXT DEFAULT '',
            created_at  TEXT DEFAULT (datetime('now')),
            expires_at  TEXT DEFAULT '',
            pinned      INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS notifications (
            id          TEXT PRIMARY KEY,
            employee_id TEXT NOT NULL,
            type        TEXT DEFAULT 'info',
            message     TEXT NOT NULL,
            reference_id TEXT DEFAULT '',
            read        INTEGER DEFAULT 0,
            created_at  TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_log (
            id          TEXT PRIMARY KEY,
            user_id     TEXT DEFAULT '',
            user_name   TEXT DEFAULT '',
            action      TEXT NOT NULL,
            details     TEXT DEFAULT '',
            timestamp   TEXT DEFAULT (datetime('now'))
        );
    ''')

    # Insert default config values
    defaults = {
        'shift_reference_date': '2026-04-07',
        'shift_reference_shift': 'A',
        'department_name': 'Fire Department',
        'smtp_host': '',
        'smtp_port': '587',
        'smtp_user': '',
        'smtp_password': '',
        'smtp_from': '',
        'smtp_tls': '1',
        'supervisor_pin': '1234',
        'admin_pin': '9999',
        'sms_enabled': '0',
    }
    for key, value in defaults.items():
        c.execute('INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)', (key, value))

    conn.commit()
    conn.close()
    print("[DB] Database initialized.")


def get_config(key, default=''):
    conn = get_db()
    row = conn.execute('SELECT value FROM config WHERE key=?', (key,)).fetchone()
    conn.close()
    return row['value'] if row else default


def set_config(key, value):
    conn = get_db()
    conn.execute('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)', (key, value))
    conn.commit()
    conn.close()


def audit(user_id, user_name, action, details=''):
    import uuid
    conn = get_db()
    conn.execute(
        'INSERT INTO audit_log (id, user_id, user_name, action, details) VALUES (?,?,?,?,?)',
        (str(uuid.uuid4()), user_id, user_name, action, details)
    )
    conn.commit()
    conn.close()


def push_notification(employee_id, msg_type, message, reference_id=''):
    import uuid
    conn = get_db()
    conn.execute(
        'INSERT INTO notifications (id, employee_id, type, message, reference_id) VALUES (?,?,?,?,?)',
        (str(uuid.uuid4()), employee_id, msg_type, message, reference_id)
    )
    conn.commit()
    conn.close()
