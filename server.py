"""
Fire Department Scheduler - Main HTTP Server
Run with: python3 server.py
Access at: http://localhost:5000  (or the PORT set by your hosting platform)
"""
import http.server
import json
import os
import re
import uuid
import sqlite3
from datetime import date, datetime, timedelta
from urllib.parse import urlparse, parse_qs
import threading

import db
import scheduler
import notifications

# Cloud platforms (Railway, Render, etc.) set PORT automatically via environment.
# Falls back to 5000 for local use.
PORT = int(os.environ.get('PORT', 5000))
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'static')

# Optional site-wide access code. Set the SITE_CODE environment variable on Railway
# (e.g. SITE_CODE=fd2025) to require all visitors to enter it before seeing the app.
# Leave blank/unset to allow open access (still protected by the login + supervisor PIN).
SITE_CODE = os.environ.get('SITE_CODE', '').strip()

# ─────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────

def new_id():
    return str(uuid.uuid4())

def json_response(handler, data, status=200):
    body = json.dumps(data, default=str).encode()
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json')
    handler.send_header('Content-Length', len(body))
    handler.send_header('Access-Control-Allow-Origin', '*')
    handler.end_headers()
    handler.wfile.write(body)

def error_response(handler, message, status=400):
    json_response(handler, {'error': message}, status)

def read_body(handler):
    length = int(handler.headers.get('Content-Length', 0))
    if length == 0:
        return {}
    raw = handler.rfile.read(length)
    try:
        return json.loads(raw)
    except Exception:
        return {}

def get_query(handler):
    parsed = urlparse(handler.path)
    return parse_qs(parsed.query)

def qval(query, key, default=None):
    vals = query.get(key, [])
    return vals[0] if vals else default

# ─────────────────────────────────────────────
# Route Handlers
# ─────────────────────────────────────────────

# ── Auth ──────────────────────────────────────

def handle_auth_login(handler, match, body):
    """POST /api/auth/login  { name_or_id, pin, site_code }"""
    name = body.get('name', '').strip()
    pin = body.get('pin', '').strip()

    # Validate site code if one is configured
    if SITE_CODE:
        provided_code = body.get('site_code', '').strip()
        if provided_code != SITE_CODE:
            return error_response(handler, 'Invalid site code', 401)

    conn = db.get_db()

    # Look up by name (case-insensitive)
    emp = db.row_to_dict(conn.execute(
        'SELECT * FROM employees WHERE LOWER(name)=LOWER(?) AND active=1', (name,)
    ).fetchone())
    conn.close()

    if not emp:
        return error_response(handler, 'Employee not found', 404)

    # Check if they want supervisor/admin elevation
    sup_pin = db.get_config('supervisor_pin', '1234')
    admin_pin = db.get_config('admin_pin', '9999')

    effective_role = emp['role']
    if pin == admin_pin:
        effective_role = 'admin'
    elif pin == sup_pin:
        if emp['role'] == 'employee':
            effective_role = 'supervisor'

    emp['effective_role'] = effective_role
    # Don't send pin back
    emp.pop('pin', None)
    return json_response(handler, emp)


# ── Employees ─────────────────────────────────

def handle_get_employees(handler, match, body):
    """GET /api/employees"""
    q = get_query(handler)
    conn = db.get_db()
    active_only = qval(q, 'active', '1')
    if active_only == '1':
        rows = conn.execute('SELECT * FROM employees WHERE active=1 ORDER BY shift, rank, name').fetchall()
    else:
        rows = conn.execute('SELECT * FROM employees ORDER BY shift, rank, name').fetchall()
    conn.close()
    return json_response(handler, db.rows_to_list(rows))


def handle_create_employee(handler, match, body):
    """POST /api/employees"""
    eid = new_id()
    conn = db.get_db()
    conn.execute(
        '''INSERT INTO employees (id,name,rank,shift,phone,email,carrier,pin,role,certifications,ot_hours)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)''',
        (eid, body.get('name',''), body.get('rank',''), body.get('shift',''),
         body.get('phone',''), body.get('email',''), body.get('carrier',''),
         body.get('pin',''), body.get('role','employee'),
         json.dumps(body.get('certifications', [])), 0)
    )
    conn.commit()
    emp = db.row_to_dict(conn.execute('SELECT * FROM employees WHERE id=?', (eid,)).fetchone())
    conn.close()
    db.audit(body.get('_user_id',''), body.get('_user_name','system'), 'create_employee', f"Created {emp['name']}")
    return json_response(handler, emp, 201)


def handle_get_employee(handler, match, body):
    """GET /api/employees/:id"""
    eid = match.group(1)
    conn = db.get_db()
    emp = db.row_to_dict(conn.execute('SELECT * FROM employees WHERE id=?', (eid,)).fetchone())
    conn.close()
    if not emp:
        return error_response(handler, 'Not found', 404)
    return json_response(handler, emp)


def handle_update_employee(handler, match, body):
    """PUT /api/employees/:id"""
    eid = match.group(1)
    conn = db.get_db()
    emp = db.row_to_dict(conn.execute('SELECT * FROM employees WHERE id=?', (eid,)).fetchone())
    if not emp:
        conn.close()
        return error_response(handler, 'Not found', 404)

    fields = ['name','rank','shift','phone','email','carrier','pin','role','active']
    updates = {f: body[f] for f in fields if f in body}
    if 'certifications' in body:
        updates['certifications'] = json.dumps(body['certifications'])

    if updates:
        set_clause = ', '.join(f'{k}=?' for k in updates)
        values = list(updates.values()) + [eid]
        conn.execute(f'UPDATE employees SET {set_clause} WHERE id=?', values)
        conn.commit()

    emp = db.row_to_dict(conn.execute('SELECT * FROM employees WHERE id=?', (eid,)).fetchone())
    conn.close()
    db.audit(body.get('_user_id',''), body.get('_user_name','system'), 'update_employee', f"Updated {emp['name']}")
    return json_response(handler, emp)


def handle_delete_employee(handler, match, body):
    """DELETE /api/employees/:id  (soft delete)"""
    eid = match.group(1)
    conn = db.get_db()
    conn.execute('UPDATE employees SET active=0 WHERE id=?', (eid,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


# ── Apparatus ─────────────────────────────────

def handle_get_apparatus(handler, match, body):
    """GET /api/apparatus"""
    q = get_query(handler)
    conn = db.get_db()
    active_only = qval(q, 'active', '1')
    if active_only == '1':
        rows = conn.execute('SELECT * FROM apparatus WHERE active=1 ORDER BY sort_order, station, name').fetchall()
    else:
        rows = conn.execute('SELECT * FROM apparatus ORDER BY sort_order, station, name').fetchall()
    conn.close()
    return json_response(handler, db.rows_to_list(rows))


def handle_create_apparatus(handler, match, body):
    """POST /api/apparatus"""
    aid = new_id()
    conn = db.get_db()
    conn.execute(
        '''INSERT INTO apparatus (id,name,station,type,min_staffing,required_certs,notes,sort_order)
           VALUES (?,?,?,?,?,?,?,?)''',
        (aid, body.get('name',''), body.get('station',''), body.get('type',''),
         body.get('min_staffing', 2), json.dumps(body.get('required_certs', [])),
         body.get('notes',''), body.get('sort_order', 0))
    )
    conn.commit()
    ap = db.row_to_dict(conn.execute('SELECT * FROM apparatus WHERE id=?', (aid,)).fetchone())
    conn.close()
    return json_response(handler, ap, 201)


def handle_get_apparatus_one(handler, match, body):
    """GET /api/apparatus/:id"""
    aid = match.group(1)
    conn = db.get_db()
    ap = db.row_to_dict(conn.execute('SELECT * FROM apparatus WHERE id=?', (aid,)).fetchone())
    conn.close()
    if not ap:
        return error_response(handler, 'Not found', 404)
    return json_response(handler, ap)


def handle_update_apparatus(handler, match, body):
    """PUT /api/apparatus/:id"""
    aid = match.group(1)
    conn = db.get_db()
    fields = ['name','station','type','min_staffing','notes','active','sort_order']
    updates = {f: body[f] for f in fields if f in body}
    if 'required_certs' in body:
        updates['required_certs'] = json.dumps(body['required_certs'])
    if updates:
        set_clause = ', '.join(f'{k}=?' for k in updates)
        values = list(updates.values()) + [aid]
        conn.execute(f'UPDATE apparatus SET {set_clause} WHERE id=?', values)
        conn.commit()
    ap = db.row_to_dict(conn.execute('SELECT * FROM apparatus WHERE id=?', (aid,)).fetchone())
    conn.close()
    return json_response(handler, ap)


def handle_delete_apparatus(handler, match, body):
    """DELETE /api/apparatus/:id"""
    aid = match.group(1)
    conn = db.get_db()
    conn.execute('UPDATE apparatus SET active=0 WHERE id=?', (aid,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


# ── Schedule / Daily Roster ────────────────────

def build_daily_roster(date_str):
    """Build a complete daily roster dict for a given date."""
    shift = scheduler.get_shift_for_date(date_str)
    conn = db.get_db()

    # Get all apparatus
    apparatus_list = db.rows_to_list(
        conn.execute('SELECT * FROM apparatus WHERE active=1 ORDER BY sort_order, station, name').fetchall()
    )

    # Get assignments for this date (either explicitly set or default shift employees)
    assignments = db.rows_to_list(
        conn.execute(
            '''SELECT a.*, e.name as employee_name, e.rank as employee_rank,
                      e.shift as employee_shift, e.certifications as employee_certs,
                      ap.name as apparatus_name
               FROM assignments a
               JOIN employees e ON e.id = a.employee_id
               LEFT JOIN apparatus ap ON ap.id = a.apparatus_id
               WHERE a.date=?''',
            (date_str,)
        ).fetchall()
    )

    # Get working shift employees (for display even without explicit assignments)
    shift_employees = db.rows_to_list(
        conn.execute(
            'SELECT * FROM employees WHERE shift=? AND active=1 ORDER BY rank, name',
            (shift,)
        ).fetchall()
    )

    # Get vacations for this date
    vacations = db.rows_to_list(
        conn.execute(
            '''SELECT v.*, e.name as employee_name FROM vacation v
               JOIN employees e ON e.id = v.employee_id
               WHERE v.start_date <= ? AND v.end_date >= ?''',
            (date_str, date_str)
        ).fetchall()
    )
    vacation_ids = {v['employee_id'] for v in vacations}

    # Get events for this date
    events = db.rows_to_list(
        conn.execute('SELECT * FROM events WHERE date=? ORDER BY time_start', (date_str,)).fetchall()
    )
    for event in events:
        event_emps = db.rows_to_list(
            conn.execute(
                '''SELECT e.id, e.name, e.rank FROM event_employees ee
                   JOIN employees e ON e.id = ee.employee_id
                   WHERE ee.event_id=?''',
                (event['id'],)
            ).fetchall()
        )
        event['employees'] = event_emps
        if event.get('apparatus_id'):
            ap = db.row_to_dict(conn.execute('SELECT name FROM apparatus WHERE id=?', (event['apparatus_id'],)).fetchone())
            event['apparatus_name'] = ap['name'] if ap else ''

    # Get OT slots for this date
    ot_slots = db.rows_to_list(
        conn.execute(
            '''SELECT o.*, ap.name as apparatus_name,
                      e.name as filled_by_name
               FROM overtime_slots o
               LEFT JOIN apparatus ap ON ap.id = o.apparatus_id
               LEFT JOIN employees e ON e.id = o.filled_by
               WHERE o.date=?''',
            (date_str,)
        ).fetchall()
    )

    # Build per-apparatus assignment map
    ap_map = {}
    for ap in apparatus_list:
        ap_map[ap['id']] = {**ap, 'employees': []}

    assigned_emp_ids = set()
    for asgn in assignments:
        emp_id = asgn['employee_id']
        ap_id = asgn.get('apparatus_id')
        assigned_emp_ids.add(emp_id)
        if ap_id and ap_id in ap_map:
            ap_map[ap_id]['employees'].append({
                'id': emp_id,
                'name': asgn['employee_name'],
                'rank': asgn['employee_rank'],
                'shift': asgn['employee_shift'],
                'position': asgn.get('position',''),
                'assignment_id': asgn['id'],
                'on_vacation': emp_id in vacation_ids,
            })

    # Unassigned shift employees
    unassigned = []
    for emp in shift_employees:
        if emp['id'] not in assigned_emp_ids and emp['id'] not in vacation_ids:
            unassigned.append(emp)

    conn.close()

    return {
        'date': date_str,
        'shift': shift,
        'apparatus': list(ap_map.values()),
        'unassigned': unassigned,
        'vacations': vacations,
        'events': events,
        'overtime_slots': ot_slots,
    }


def handle_get_schedule(handler, match, body):
    """GET /api/schedule?date=YYYY-MM-DD&view=day|week|month"""
    q = get_query(handler)
    view = qval(q, 'view', 'day')
    date_str = qval(q, 'date', date.today().isoformat())

    if view == 'day':
        return json_response(handler, build_daily_roster(date_str))

    elif view == 'week':
        d = date.fromisoformat(date_str)
        # Go to Monday of that week
        monday = d - timedelta(days=d.weekday())
        days = []
        for i in range(7):
            dt = monday + timedelta(days=i)
            shift = scheduler.get_shift_for_date(dt)
            # Count vacations
            conn = db.get_db()
            vac_count = conn.execute(
                'SELECT COUNT(*) as c FROM vacation WHERE start_date<=? AND end_date>=?',
                (dt.isoformat(), dt.isoformat())
            ).fetchone()['c']
            event_count = conn.execute(
                'SELECT COUNT(*) as c FROM events WHERE date=?', (dt.isoformat(),)
            ).fetchone()['c']
            ot_count = conn.execute(
                "SELECT COUNT(*) as c FROM overtime_slots WHERE date=? AND status='open'",
                (dt.isoformat(),)
            ).fetchone()['c']
            conn.close()
            days.append({
                'date': dt.isoformat(),
                'shift': shift,
                'vacations': vac_count,
                'events': event_count,
                'open_ot': ot_count,
            })
        return json_response(handler, {'view': 'week', 'days': days})

    elif view == 'month':
        d = date.fromisoformat(date_str)
        shifts = scheduler.get_month_shifts(d.year, d.month)
        conn = db.get_db()
        # Get events for the month
        month_str = f"{d.year}-{d.month:02d}"
        events = db.rows_to_list(
            conn.execute(
                "SELECT date, type, title FROM events WHERE date LIKE ? ORDER BY date",
                (f"{month_str}%",)
            ).fetchall()
        )
        ot_open = db.rows_to_list(
            conn.execute(
                "SELECT date, COUNT(*) as count FROM overtime_slots WHERE date LIKE ? AND status='open' GROUP BY date",
                (f"{month_str}%",)
            ).fetchall()
        )
        vac = db.rows_to_list(
            conn.execute(
                """SELECT v.start_date, v.end_date, e.name FROM vacation v
                   JOIN employees e ON e.id = v.employee_id
                   WHERE v.start_date LIKE ? OR v.end_date LIKE ?""",
                (f"{month_str}%", f"{month_str}%")
            ).fetchall()
        )
        conn.close()
        return json_response(handler, {
            'view': 'month',
            'year': d.year,
            'month': d.month,
            'shifts': shifts,
            'events': events,
            'open_ot': ot_open,
        })

    return error_response(handler, 'Invalid view')


# ── Assignments ───────────────────────────────

def handle_get_assignments(handler, match, body):
    """GET /api/assignments?date="""
    q = get_query(handler)
    date_str = qval(q, 'date', date.today().isoformat())
    conn = db.get_db()
    rows = db.rows_to_list(
        conn.execute(
            '''SELECT a.*, e.name as employee_name, e.rank as employee_rank,
                      ap.name as apparatus_name
               FROM assignments a
               JOIN employees e ON e.id=a.employee_id
               LEFT JOIN apparatus ap ON ap.id=a.apparatus_id
               WHERE a.date=?''',
            (date_str,)
        ).fetchall()
    )
    conn.close()
    return json_response(handler, rows)


def handle_upsert_assignment(handler, match, body):
    """POST /api/assignments — create or update an assignment for a specific date"""
    date_str = body.get('date')
    emp_id = body.get('employee_id')
    ap_id = body.get('apparatus_id')
    position = body.get('position', '')
    user_id = body.get('_user_id', '')
    user_name = body.get('_user_name', 'system')

    if not date_str or not emp_id:
        return error_response(handler, 'date and employee_id required')

    conn = db.get_db()
    existing = db.row_to_dict(
        conn.execute('SELECT * FROM assignments WHERE date=? AND employee_id=?', (date_str, emp_id)).fetchone()
    )
    if existing:
        conn.execute(
            'UPDATE assignments SET apparatus_id=?, position=?, modified_by=? WHERE id=?',
            (ap_id, position, user_name, existing['id'])
        )
        conn.commit()
        asgn = db.row_to_dict(conn.execute('SELECT * FROM assignments WHERE id=?', (existing['id'],)).fetchone())
    else:
        aid = new_id()
        conn.execute(
            'INSERT INTO assignments (id,date,employee_id,apparatus_id,position,modified_by) VALUES (?,?,?,?,?,?)',
            (aid, date_str, emp_id, ap_id, position, user_name)
        )
        conn.commit()
        asgn = db.row_to_dict(conn.execute('SELECT * FROM assignments WHERE id=?', (aid,)).fetchone())
    conn.close()
    db.audit(user_id, user_name, 'assign_employee', f"Assigned emp={emp_id} to ap={ap_id} on {date_str}")
    return json_response(handler, asgn)


def handle_delete_assignment(handler, match, body):
    """DELETE /api/assignments/:id"""
    aid = match.group(1)
    conn = db.get_db()
    conn.execute('DELETE FROM assignments WHERE id=?', (aid,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


def handle_bulk_assignments(handler, match, body):
    """POST /api/assignments/bulk — set all assignments for a date"""
    date_str = body.get('date')
    assignments = body.get('assignments', [])  # [{employee_id, apparatus_id, position}]
    user_name = body.get('_user_name', 'system')
    user_id = body.get('_user_id', '')

    if not date_str:
        return error_response(handler, 'date required')

    conn = db.get_db()
    conn.execute('DELETE FROM assignments WHERE date=?', (date_str,))
    for a in assignments:
        aid = new_id()
        conn.execute(
            'INSERT INTO assignments (id,date,employee_id,apparatus_id,position,modified_by) VALUES (?,?,?,?,?,?)',
            (aid, date_str, a['employee_id'], a.get('apparatus_id'), a.get('position',''), user_name)
        )
    conn.commit()
    conn.close()
    db.audit(user_id, user_name, 'bulk_assign', f"Set {len(assignments)} assignments for {date_str}")
    return json_response(handler, {'ok': True, 'count': len(assignments)})


# ── Events ────────────────────────────────────

def handle_get_events(handler, match, body):
    """GET /api/events?date="""
    q = get_query(handler)
    date_str = qval(q, 'date')
    conn = db.get_db()
    if date_str:
        rows = db.rows_to_list(conn.execute('SELECT * FROM events WHERE date=? ORDER BY time_start', (date_str,)).fetchall())
    else:
        rows = db.rows_to_list(conn.execute('SELECT * FROM events ORDER BY date, time_start').fetchall())
    for event in rows:
        emps = db.rows_to_list(
            conn.execute(
                'SELECT e.id, e.name, e.rank FROM event_employees ee JOIN employees e ON e.id=ee.employee_id WHERE ee.event_id=?',
                (event['id'],)
            ).fetchall()
        )
        event['employees'] = emps
    conn.close()
    return json_response(handler, rows)


def handle_create_event(handler, match, body):
    """POST /api/events"""
    eid = new_id()
    conn = db.get_db()
    conn.execute(
        '''INSERT INTO events (id,date,type,title,apparatus_id,time_start,time_end,description,location,created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?)''',
        (eid, body.get('date'), body.get('type','other'), body.get('title',''),
         body.get('apparatus_id'), body.get('time_start',''), body.get('time_end',''),
         body.get('description',''), body.get('location',''), body.get('_user_name',''))
    )
    # Assign employees
    for emp_id in body.get('employee_ids', []):
        conn.execute('INSERT INTO event_employees (id,event_id,employee_id) VALUES (?,?,?)',
                     (new_id(), eid, emp_id))
    conn.commit()
    event = db.row_to_dict(conn.execute('SELECT * FROM events WHERE id=?', (eid,)).fetchone())
    conn.close()
    return json_response(handler, event, 201)


def handle_update_event(handler, match, body):
    """PUT /api/events/:id"""
    eid = match.group(1)
    conn = db.get_db()
    fields = ['date','type','title','apparatus_id','time_start','time_end','description','location']
    updates = {f: body[f] for f in fields if f in body}
    if updates:
        set_clause = ', '.join(f'{k}=?' for k in updates)
        values = list(updates.values()) + [eid]
        conn.execute(f'UPDATE events SET {set_clause} WHERE id=?', values)
    if 'employee_ids' in body:
        conn.execute('DELETE FROM event_employees WHERE event_id=?', (eid,))
        for emp_id in body['employee_ids']:
            conn.execute('INSERT INTO event_employees (id,event_id,employee_id) VALUES (?,?,?)',
                         (new_id(), eid, emp_id))
    conn.commit()
    event = db.row_to_dict(conn.execute('SELECT * FROM events WHERE id=?', (eid,)).fetchone())
    conn.close()
    return json_response(handler, event)


def handle_delete_event(handler, match, body):
    """DELETE /api/events/:id"""
    eid = match.group(1)
    conn = db.get_db()
    conn.execute('DELETE FROM events WHERE id=?', (eid,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


# ── Shift Trades ──────────────────────────────

def handle_get_trades(handler, match, body):
    """GET /api/trades?status=&employee_id="""
    q = get_query(handler)
    status = qval(q, 'status')
    emp_id = qval(q, 'employee_id')
    conn = db.get_db()
    where = []
    params = []
    if status:
        where.append('t.status=?')
        params.append(status)
    if emp_id:
        where.append('(t.requester_id=? OR t.target_id=?)')
        params.extend([emp_id, emp_id])
    sql = '''SELECT t.*,
                    r.name as requester_name, r.rank as requester_rank, r.shift as requester_shift,
                    g.name as target_name, g.rank as target_rank, g.shift as target_shift
             FROM shift_trades t
             JOIN employees r ON r.id=t.requester_id
             JOIN employees g ON g.id=t.target_id'''
    if where:
        sql += ' WHERE ' + ' AND '.join(where)
    sql += ' ORDER BY t.created_at DESC'
    rows = db.rows_to_list(conn.execute(sql, params).fetchall())
    conn.close()
    return json_response(handler, rows)


def handle_create_trade(handler, match, body):
    """POST /api/trades"""
    tid = new_id()
    conn = db.get_db()
    conn.execute(
        '''INSERT INTO shift_trades (id,requester_id,target_id,trade_date,return_date,notes)
           VALUES (?,?,?,?,?,?)''',
        (tid, body.get('requester_id'), body.get('target_id'),
         body.get('trade_date'), body.get('return_date',''), body.get('notes',''))
    )
    conn.commit()
    trade = db.row_to_dict(conn.execute('SELECT * FROM shift_trades WHERE id=?', (tid,)).fetchone())
    conn.close()
    # Notify target employee
    db.push_notification(
        body.get('target_id'), 'trade_request',
        f"You have a new shift trade request for {body.get('trade_date')}",
        tid
    )
    return json_response(handler, trade, 201)


def handle_update_trade(handler, match, body):
    """PUT /api/trades/:id — status updates"""
    tid = match.group(1)
    new_status = body.get('status')
    user_id = body.get('_user_id', '')
    user_name = body.get('_user_name', 'system')

    valid = {'accepted','rejected','approved','denied'}
    if new_status not in valid:
        return error_response(handler, f'status must be one of {valid}')

    conn = db.get_db()
    trade = db.row_to_dict(conn.execute('SELECT * FROM shift_trades WHERE id=?', (tid,)).fetchone())
    if not trade:
        conn.close()
        return error_response(handler, 'Not found', 404)

    conn.execute(
        "UPDATE shift_trades SET status=?, approved_by=?, updated_at=datetime('now') WHERE id=?",
        (new_status, user_name if new_status in ('approved','denied') else '', tid)
    )
    conn.commit()
    conn.close()

    # Notify requester
    db.push_notification(
        trade['requester_id'], 'trade_update',
        f"Your shift trade request for {trade['trade_date']} was {new_status}",
        tid
    )
    db.audit(user_id, user_name, 'update_trade', f"Trade {tid} → {new_status}")
    notifications.notify_trade_update(
        trade['requester_id'],
        f"Your shift trade request for {trade['trade_date']} has been {new_status}."
    )

    conn = db.get_db()
    updated = db.row_to_dict(conn.execute('SELECT * FROM shift_trades WHERE id=?', (tid,)).fetchone())
    conn.close()
    return json_response(handler, updated)


# ── Overtime ──────────────────────────────────

def handle_get_ot_slots(handler, match, body):
    """GET /api/overtime?date=&status="""
    q = get_query(handler)
    date_str = qval(q, 'date')
    status = qval(q, 'status')
    conn = db.get_db()
    where = []
    params = []
    if date_str:
        where.append('o.date=?')
        params.append(date_str)
    if status:
        where.append('o.status=?')
        params.append(status)
    sql = '''SELECT o.*, ap.name as apparatus_name,
                    e.name as filled_by_name
             FROM overtime_slots o
             LEFT JOIN apparatus ap ON ap.id=o.apparatus_id
             LEFT JOIN employees e ON e.id=o.filled_by'''
    if where:
        sql += ' WHERE ' + ' AND '.join(where)
    sql += ' ORDER BY o.date, o.created_at'
    rows = db.rows_to_list(conn.execute(sql, params).fetchall())
    conn.close()
    return json_response(handler, rows)


def handle_create_ot_slot(handler, match, body):
    """POST /api/overtime — create a slot and optionally blast notifications"""
    sid = new_id()
    date_str = body.get('date')
    ap_id = body.get('apparatus_id')
    position = body.get('position', '')
    reason = body.get('reason', '')
    user_name = body.get('_user_name', 'system')
    user_id = body.get('_user_id', '')

    conn = db.get_db()
    conn.execute(
        'INSERT INTO overtime_slots (id,date,apparatus_id,position,reason,created_by) VALUES (?,?,?,?,?,?)',
        (sid, date_str, ap_id, position, reason, user_name)
    )
    conn.commit()
    slot = db.row_to_dict(conn.execute(
        '''SELECT o.*, ap.name as apparatus_name
           FROM overtime_slots o
           LEFT JOIN apparatus ap ON ap.id=o.apparatus_id
           WHERE o.id=?''',
        (sid,)
    ).fetchone())
    conn.close()

    # Blast notifications if requested
    if body.get('blast', False):
        conn = db.get_db()
        employees = db.rows_to_list(
            conn.execute('SELECT * FROM employees WHERE active=1 AND role!="admin"').fetchall()
        )
        conn.close()

        # Send in-app notifications
        for emp in employees:
            db.push_notification(emp['id'], 'ot_available',
                f"Overtime available {date_str} — {slot.get('apparatus_name','')} {position}",
                sid)

        # Send email/SMS in background thread
        def send_blast():
            notifications.notify_ot_blast(slot, employees)

        threading.Thread(target=send_blast, daemon=True).start()

    db.audit(user_id, user_name, 'create_ot_slot', f"OT slot created for {date_str}")
    return json_response(handler, slot, 201)


def handle_claim_ot_slot(handler, match, body):
    """POST /api/overtime/:id/claim — employee claims an open slot"""
    sid = match.group(1)
    emp_id = body.get('employee_id')
    user_name = body.get('_user_name', '')

    conn = db.get_db()
    slot = db.row_to_dict(conn.execute('SELECT * FROM overtime_slots WHERE id=?', (sid,)).fetchone())
    if not slot:
        conn.close()
        return error_response(handler, 'Not found', 404)
    if slot['status'] != 'open':
        conn.close()
        return error_response(handler, 'Slot already filled or cancelled', 409)

    conn.execute(
        "UPDATE overtime_slots SET status='filled', filled_by=? WHERE id=?",
        (emp_id, sid)
    )
    # Update OT hours
    conn.execute('UPDATE employees SET ot_hours=ot_hours+24 WHERE id=?', (emp_id,))
    conn.commit()

    # Create assignment for this employee on the slot's apparatus
    if slot.get('apparatus_id') and slot.get('date'):
        aid = new_id()
        conn.execute(
            'INSERT OR IGNORE INTO assignments (id,date,employee_id,apparatus_id,position,modified_by) VALUES (?,?,?,?,?,?)',
            (aid, slot['date'], emp_id, slot['apparatus_id'], slot.get('position','OT'), 'overtime')
        )
        conn.commit()

    slot = db.row_to_dict(conn.execute('SELECT * FROM overtime_slots WHERE id=?', (sid,)).fetchone())
    conn.close()

    db.audit(emp_id, user_name, 'claim_ot', f"Claimed OT slot {sid} on {slot['date']}")
    return json_response(handler, slot)


def handle_cancel_ot_slot(handler, match, body):
    """DELETE /api/overtime/:id"""
    sid = match.group(1)
    conn = db.get_db()
    conn.execute("UPDATE overtime_slots SET status='cancelled' WHERE id=?", (sid,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


# ── Vacation ──────────────────────────────────

def handle_get_vacations(handler, match, body):
    """GET /api/vacation?employee_id=&month="""
    q = get_query(handler)
    emp_id = qval(q, 'employee_id')
    month = qval(q, 'month')
    conn = db.get_db()
    where = []
    params = []
    if emp_id:
        where.append('v.employee_id=?')
        params.append(emp_id)
    if month:
        where.append('(v.start_date LIKE ? OR v.end_date LIKE ?)')
        params.extend([f'{month}%', f'{month}%'])
    sql = '''SELECT v.*, e.name as employee_name, e.rank as employee_rank,
                    e.shift as employee_shift
             FROM vacation v JOIN employees e ON e.id=v.employee_id'''
    if where:
        sql += ' WHERE ' + ' AND '.join(where)
    sql += ' ORDER BY v.start_date'
    rows = db.rows_to_list(conn.execute(sql, params).fetchall())
    conn.close()
    return json_response(handler, rows)


def handle_create_vacation(handler, match, body):
    """POST /api/vacation"""
    vid = new_id()
    emp_id = body.get('employee_id')
    start = body.get('start_date')
    end = body.get('end_date')
    create_ot = 1 if body.get('create_ot') else 0
    user_name = body.get('_user_name', 'system')
    user_id = body.get('_user_id', '')

    conn = db.get_db()
    conn.execute(
        'INSERT INTO vacation (id,employee_id,start_date,end_date,notes,create_ot,created_by) VALUES (?,?,?,?,?,?,?)',
        (vid, emp_id, start, end, body.get('notes',''), create_ot, user_name)
    )
    conn.commit()
    vac = db.row_to_dict(conn.execute('SELECT * FROM vacation WHERE id=?', (vid,)).fetchone())

    created_ot = []
    # Auto-create OT slots if requested
    if create_ot and start and end:
        emp = db.row_to_dict(conn.execute('SELECT * FROM employees WHERE id=?', (emp_id,)).fetchone())
        # Find the apparatus this employee was assigned to on each vacation day
        d = date.fromisoformat(start)
        end_d = date.fromisoformat(end)
        while d <= end_d:
            working_shift = scheduler.get_shift_for_date(d)
            if emp and emp.get('shift') == working_shift:
                # Find their usual apparatus
                existing_ap = db.row_to_dict(
                    conn.execute(
                        'SELECT apparatus_id FROM assignments WHERE date=? AND employee_id=?',
                        (d.isoformat(), emp_id)
                    ).fetchone()
                )
                ap_id = existing_ap['apparatus_id'] if existing_ap else None
                if not ap_id:
                    # Default: check their most recent assignment for this apparatus
                    recent = db.row_to_dict(
                        conn.execute(
                            '''SELECT apparatus_id FROM assignments WHERE employee_id=?
                               ORDER BY date DESC LIMIT 1''',
                            (emp_id,)
                        ).fetchone()
                    )
                    ap_id = recent['apparatus_id'] if recent else None

                ot_id = new_id()
                conn.execute(
                    '''INSERT INTO overtime_slots (id,date,apparatus_id,position,reason,created_by)
                       VALUES (?,?,?,?,?,?)''',
                    (ot_id, d.isoformat(), ap_id, emp.get('rank',''),
                     f"Vacation coverage for {emp.get('name','')}", user_name)
                )
                created_ot.append({'date': d.isoformat(), 'slot_id': ot_id})
            d += timedelta(days=1)
        conn.commit()

    conn.close()
    db.audit(user_id, user_name, 'create_vacation',
             f"Vacation for emp={emp_id} from {start} to {end}, OT slots: {len(created_ot)}")
    return json_response(handler, {**vac, 'created_ot_slots': created_ot}, 201)


def handle_delete_vacation(handler, match, body):
    """DELETE /api/vacation/:id"""
    vid = match.group(1)
    conn = db.get_db()
    conn.execute('DELETE FROM vacation WHERE id=?', (vid,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


# ── Announcements ─────────────────────────────

def handle_get_announcements(handler, match, body):
    """GET /api/announcements"""
    conn = db.get_db()
    today = date.today().isoformat()
    rows = db.rows_to_list(
        conn.execute(
            '''SELECT * FROM announcements
               WHERE (expires_at='' OR expires_at>=?)
               ORDER BY pinned DESC, created_at DESC''',
            (today,)
        ).fetchall()
    )
    conn.close()
    return json_response(handler, rows)


def handle_create_announcement(handler, match, body):
    """POST /api/announcements"""
    aid = new_id()
    conn = db.get_db()
    conn.execute(
        'INSERT INTO announcements (id,title,body,author_id,expires_at,pinned) VALUES (?,?,?,?,?,?)',
        (aid, body.get('title',''), body.get('body',''),
         body.get('author_id',''), body.get('expires_at',''),
         1 if body.get('pinned') else 0)
    )
    conn.commit()
    ann = db.row_to_dict(conn.execute('SELECT * FROM announcements WHERE id=?', (aid,)).fetchone())
    conn.close()
    return json_response(handler, ann, 201)


def handle_delete_announcement(handler, match, body):
    """DELETE /api/announcements/:id"""
    aid = match.group(1)
    conn = db.get_db()
    conn.execute('DELETE FROM announcements WHERE id=?', (aid,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


# ── Notifications ─────────────────────────────

def handle_get_notifications(handler, match, body):
    """GET /api/notifications?employee_id="""
    q = get_query(handler)
    emp_id = qval(q, 'employee_id')
    if not emp_id:
        return error_response(handler, 'employee_id required')
    conn = db.get_db()
    rows = db.rows_to_list(
        conn.execute(
            'SELECT * FROM notifications WHERE employee_id=? ORDER BY created_at DESC LIMIT 50',
            (emp_id,)
        ).fetchall()
    )
    conn.close()
    return json_response(handler, rows)


def handle_mark_notification_read(handler, match, body):
    """PUT /api/notifications/:id/read"""
    nid = match.group(1)
    conn = db.get_db()
    conn.execute('UPDATE notifications SET read=1 WHERE id=?', (nid,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


def handle_mark_all_read(handler, match, body):
    """POST /api/notifications/read-all?employee_id="""
    emp_id = body.get('employee_id')
    if not emp_id:
        return error_response(handler, 'employee_id required')
    conn = db.get_db()
    conn.execute('UPDATE notifications SET read=1 WHERE employee_id=?', (emp_id,))
    conn.commit()
    conn.close()
    return json_response(handler, {'ok': True})


# ── Config ────────────────────────────────────

def handle_get_config(handler, match, body):
    """GET /api/config"""
    conn = db.get_db()
    rows = db.rows_to_list(conn.execute('SELECT * FROM config').fetchall())
    conn.close()
    # Strip sensitive passwords from non-admin responses
    safe = {r['key']: r['value'] for r in rows if 'password' not in r['key']}
    return json_response(handler, safe)


def handle_update_config(handler, match, body):
    """PUT /api/config"""
    for key, value in body.items():
        if key.startswith('_'):
            continue
        db.set_config(key, str(value))
    return json_response(handler, {'ok': True})


# ── Import ────────────────────────────────────

def handle_import_employees(handler, match, body):
    """POST /api/import/employees — import from parsed CSV/Excel data"""
    employees_data = body.get('employees', [])
    conn = db.get_db()
    created = 0
    errors = []
    for row in employees_data:
        name = str(row.get('name', '')).strip()
        if not name:
            continue
        try:
            eid = new_id()
            conn.execute(
                '''INSERT OR IGNORE INTO employees (id,name,rank,shift,phone,email,carrier,role)
                   VALUES (?,?,?,?,?,?,?,?)''',
                (eid, name,
                 str(row.get('rank', '')).strip(),
                 str(row.get('shift', '')).strip().upper()[:1],
                 str(row.get('phone', '')).strip(),
                 str(row.get('email', '')).strip(),
                 str(row.get('carrier', '')).strip().lower(),
                 str(row.get('role', 'employee')).strip())
            )
            created += 1
        except Exception as e:
            errors.append({'name': name, 'error': str(e)})
    conn.commit()
    conn.close()
    return json_response(handler, {'created': created, 'errors': errors})


# ── Audit Log ─────────────────────────────────

def handle_get_audit(handler, match, body):
    """GET /api/audit?limit=50"""
    q = get_query(handler)
    limit = int(qval(q, 'limit', '100'))
    conn = db.get_db()
    rows = db.rows_to_list(
        conn.execute('SELECT * FROM audit_log ORDER BY timestamp DESC LIMIT ?', (limit,)).fetchall()
    )
    conn.close()
    return json_response(handler, rows)


# ── Shift Info ────────────────────────────────

def handle_get_shift_info(handler, match, body):
    """GET /api/shift?date="""
    q = get_query(handler)
    date_str = qval(q, 'date', date.today().isoformat())
    shift = scheduler.get_shift_for_date(date_str)
    return json_response(handler, {'date': date_str, 'shift': shift})


# ─────────────────────────────────────────────
# Router
# ─────────────────────────────────────────────

ROUTES = [
    # (method, pattern, handler)
    ('POST',   r'^/api/auth/login$',               handle_auth_login),
    ('GET',    r'^/api/employees$',                handle_get_employees),
    ('POST',   r'^/api/employees$',                handle_create_employee),
    ('GET',    r'^/api/employees/([^/]+)$',        handle_get_employee),
    ('PUT',    r'^/api/employees/([^/]+)$',        handle_update_employee),
    ('DELETE', r'^/api/employees/([^/]+)$',        handle_delete_employee),
    ('GET',    r'^/api/apparatus$',                handle_get_apparatus),
    ('POST',   r'^/api/apparatus$',               handle_create_apparatus),
    ('GET',    r'^/api/apparatus/([^/]+)$',        handle_get_apparatus_one),
    ('PUT',    r'^/api/apparatus/([^/]+)$',        handle_update_apparatus),
    ('DELETE', r'^/api/apparatus/([^/]+)$',        handle_delete_apparatus),
    ('GET',    r'^/api/schedule$',                 handle_get_schedule),
    ('GET',    r'^/api/assignments$',              handle_get_assignments),
    ('POST',   r'^/api/assignments/bulk$',         handle_bulk_assignments),
    ('POST',   r'^/api/assignments$',              handle_upsert_assignment),
    ('DELETE', r'^/api/assignments/([^/]+)$',      handle_delete_assignment),
    ('GET',    r'^/api/events$',                   handle_get_events),
    ('POST',   r'^/api/events$',                   handle_create_event),
    ('PUT',    r'^/api/events/([^/]+)$',           handle_update_event),
    ('DELETE', r'^/api/events/([^/]+)$',           handle_delete_event),
    ('GET',    r'^/api/trades$',                   handle_get_trades),
    ('POST',   r'^/api/trades$',                   handle_create_trade),
    ('PUT',    r'^/api/trades/([^/]+)$',           handle_update_trade),
    ('GET',    r'^/api/overtime$',                 handle_get_ot_slots),
    ('POST',   r'^/api/overtime$',                 handle_create_ot_slot),
    ('POST',   r'^/api/overtime/([^/]+)/claim$',   handle_claim_ot_slot),
    ('DELETE', r'^/api/overtime/([^/]+)$',         handle_cancel_ot_slot),
    ('GET',    r'^/api/vacation$',                 handle_get_vacations),
    ('POST',   r'^/api/vacation$',                 handle_create_vacation),
    ('DELETE', r'^/api/vacation/([^/]+)$',         handle_delete_vacation),
    ('GET',    r'^/api/announcements$',            handle_get_announcements),
    ('POST',   r'^/api/announcements$',            handle_create_announcement),
    ('DELETE', r'^/api/announcements/([^/]+)$',    handle_delete_announcement),
    ('GET',    r'^/api/notifications$',            handle_get_notifications),
    ('PUT',    r'^/api/notifications/([^/]+)/read$', handle_mark_notification_read),
    ('POST',   r'^/api/notifications/read-all$',   handle_mark_all_read),
    ('GET',    r'^/api/config$',                   handle_get_config),
    ('PUT',    r'^/api/config$',                   handle_update_config),
    ('POST',   r'^/api/import/employees$',         handle_import_employees),
    ('GET',    r'^/api/audit$',                    handle_get_audit),
    ('GET',    r'^/api/shift$',                    handle_get_shift_info),
]

COMPILED_ROUTES = [(m, re.compile(p), h) for m, p, h in ROUTES]


# ─────────────────────────────────────────────
# HTTP Handler
# ─────────────────────────────────────────────

MIME_TYPES = {
    '.html': 'text/html',
    '.css':  'text/css',
    '.js':   'application/javascript',
    '.json': 'application/json',
    '.png':  'image/png',
    '.svg':  'image/svg+xml',
    '.ico':  'image/x-icon',
    '.woff2': 'font/woff2',
}


class FireDeptHandler(http.server.BaseHTTPRequestHandler):

    def log_message(self, format, *args):
        # Suppress default request logging; uncomment to re-enable
        pass
        # print(f"[{datetime.now().strftime('%H:%M:%S')}] {format % args}")

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        self._dispatch('GET', {})

    def do_POST(self):
        self._dispatch('POST', read_body(self))

    def do_PUT(self):
        self._dispatch('PUT', read_body(self))

    def do_DELETE(self):
        self._dispatch('DELETE', read_body(self))

    def _check_site_code(self):
        """If SITE_CODE is set, verify the visitor has authenticated via cookie."""
        if not SITE_CODE:
            return True  # No site code configured — open access
        cookie_header = self.headers.get('Cookie', '')
        # Look for site_auth=<hash of SITE_CODE>
        import hashlib
        expected = hashlib.sha256(SITE_CODE.encode()).hexdigest()[:16]
        return f'site_auth={expected}' in cookie_header

    def _serve_site_gate(self):
        """Serve the site-code entry page."""
        import hashlib
        page = b'''<!DOCTYPE html>
<html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fire Department Scheduler</title>
<style>
body{font-family:system-ui,sans-serif;background:linear-gradient(135deg,#0F172A,#1E3A5F,#991B1B);
min-height:100vh;display:flex;align-items:center;justify-content:center;margin:0}
.box{background:white;border-radius:16px;padding:40px 36px;width:100%;max-width:380px;
box-shadow:0 25px 60px rgba(0,0,0,0.4);text-align:center}
.icon{font-size:52px}.h1{font-size:22px;font-weight:700;margin:8px 0 4px}
.sub{color:#64748B;margin:0 0 24px}
input{width:100%;padding:12px 14px;border:1px solid #E2E8F0;border-radius:8px;
font-size:16px;box-sizing:border-box;margin-bottom:12px;letter-spacing:2px}
button{width:100%;padding:12px;background:#B91C1C;color:white;border:none;border-radius:8px;
font-size:16px;font-weight:600;cursor:pointer}
button:hover{background:#991B1B}.err{color:#B91C1C;font-size:13px;margin-top:8px}
</style></head>
<body><div class="box">
<div class="icon">&#x1F525;</div>
<h1 class="h1">Department Scheduler</h1>
<p class="sub">Enter your department access code</p>
<form method="POST" action="/_site_auth">
<input type="password" name="code" placeholder="Access code" autofocus required>
<button type="submit">Continue</button>
</form>
<p class="err" id="e"></p>
</div></body></html>'''
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.send_header('Content-Length', len(page))
        self.end_headers()
        self.wfile.write(page)

    def _dispatch(self, method, body):
        parsed = urlparse(self.path)
        path = parsed.path

        # Handle site-code auth POST
        if method == 'POST' and path == '/_site_auth':
            import hashlib
            from urllib.parse import parse_qs
            length = int(self.headers.get('Content-Length', 0))
            raw = self.rfile.read(length).decode()
            form = parse_qs(raw)
            submitted = form.get('code', [''])[0].strip()
            if SITE_CODE and submitted == SITE_CODE:
                token = hashlib.sha256(SITE_CODE.encode()).hexdigest()[:16]
                self.send_response(302)
                self.send_header('Location', '/')
                self.send_header('Set-Cookie', f'site_auth={token}; Path=/; HttpOnly; SameSite=Strict')
                self.end_headers()
            else:
                # Wrong code — serve gate page with error
                self._serve_site_gate()
            return

        # Enforce site code on all non-API requests
        if SITE_CODE and not self._check_site_code():
            if path.startswith('/api/'):
                error_response(self, 'Unauthorized', 401)
            else:
                self._serve_site_gate()
            return

        # API routing
        for (m, pattern, handler) in COMPILED_ROUTES:
            if m == method:
                match = pattern.match(path)
                if match:
                    try:
                        handler(self, match, body)
                    except Exception as e:
                        import traceback
                        traceback.print_exc()
                        error_response(self, f'Server error: {str(e)}', 500)
                    return

        # Static file serving (GET only)
        if method == 'GET':
            self._serve_static(path)
            return

        error_response(self, 'Not found', 404)

    def _serve_static(self, path):
        # Map / to index.html
        if path == '/':
            path = '/index.html'

        file_path = os.path.join(STATIC_DIR, path.lstrip('/'))
        file_path = os.path.normpath(file_path)

        # Security: ensure we don't escape static dir
        if not file_path.startswith(os.path.normpath(STATIC_DIR)):
            self.send_response(403)
            self.end_headers()
            return

        if not os.path.isfile(file_path):
            # SPA fallback: serve index.html for non-API, non-static paths
            fallback = os.path.join(STATIC_DIR, 'index.html')
            if os.path.isfile(fallback):
                file_path = fallback
            else:
                self.send_response(404)
                self.end_headers()
                self.wfile.write(b'Not found')
                return

        ext = os.path.splitext(file_path)[1].lower()
        mime = MIME_TYPES.get(ext, 'application/octet-stream')

        with open(file_path, 'rb') as f:
            content = f.read()

        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', len(content))
        self.end_headers()
        self.wfile.write(content)


# ─────────────────────────────────────────────
# Entry Point
# ─────────────────────────────────────────────

def main():
    db.init_db()
    server = http.server.ThreadingHTTPServer(('0.0.0.0', PORT), FireDeptHandler)
    dept = db.get_config('department_name', 'Fire Department')
    print(f"\n{'='*50}")
    print(f"  🔥 {dept} Scheduler")
    print(f"{'='*50}")
    print(f"  Server running at: http://localhost:{PORT}")
    print(f"  On your network:   http://<your-ip>:{PORT}")
    print(f"  Press Ctrl+C to stop")
    print(f"{'='*50}\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == '__main__':
    main()
