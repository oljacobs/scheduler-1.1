"""
Fire Department Scheduler - Notification System
Handles email and SMS (via email-to-SMS gateways) notifications.
"""
import smtplib
import ssl
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
import db

# Common carrier SMS gateways
SMS_GATEWAYS = {
    'att': '@txt.att.net',
    'tmobile': '@tmomail.net',
    'verizon': '@vtext.com',
    'sprint': '@messaging.sprintpcs.com',
    'metro': '@mymetropcs.com',
    'boost': '@sms.myboostmobile.com',
    'cricket': '@sms.cricketwireless.net',
    'usc': '@email.uscc.net',
    'republic': '@text.republicwireless.com',
    'google': '@msg.fi.google.com',
}


def get_smtp_config():
    return {
        'host': db.get_config('smtp_host'),
        'port': int(db.get_config('smtp_port', '587')),
        'user': db.get_config('smtp_user'),
        'password': db.get_config('smtp_password'),
        'from': db.get_config('smtp_from'),
        'tls': db.get_config('smtp_tls', '1') == '1',
    }


def send_email(to_addresses, subject, body_html, body_text=None):
    """Send an email to one or more addresses. Returns (success, error_message)."""
    cfg = get_smtp_config()
    if not cfg['host'] or not cfg['user']:
        return False, "SMTP not configured"

    if isinstance(to_addresses, str):
        to_addresses = [to_addresses]

    try:
        msg = MIMEMultipart('alternative')
        msg['Subject'] = subject
        msg['From'] = cfg['from'] or cfg['user']
        msg['To'] = ', '.join(to_addresses)

        if body_text:
            msg.attach(MIMEText(body_text, 'plain'))
        msg.attach(MIMEText(body_html, 'html'))

        context = ssl.create_default_context()

        if cfg['tls']:
            with smtplib.SMTP(cfg['host'], cfg['port']) as server:
                server.ehlo()
                server.starttls(context=context)
                server.login(cfg['user'], cfg['password'])
                server.sendmail(cfg['from'] or cfg['user'], to_addresses, msg.as_string())
        else:
            with smtplib.SMTP_SSL(cfg['host'], cfg['port'], context=context) as server:
                server.login(cfg['user'], cfg['password'])
                server.sendmail(cfg['from'] or cfg['user'], to_addresses, msg.as_string())

        return True, None
    except Exception as e:
        return False, str(e)


def get_sms_address(phone, carrier):
    """Converts phone + carrier to email-to-SMS gateway address."""
    if not phone or not carrier:
        return None
    digits = ''.join(filter(str.isdigit, phone))
    if len(digits) == 11 and digits.startswith('1'):
        digits = digits[1:]
    if len(digits) != 10:
        return None
    gateway = SMS_GATEWAYS.get(carrier.lower())
    if not gateway:
        return None
    return f"{digits}{gateway}"


def send_sms(phone, carrier, message):
    """Send an SMS via email-to-SMS gateway."""
    addr = get_sms_address(phone, carrier)
    if not addr:
        return False, "Invalid phone/carrier"
    return send_email([addr], '', message, message)


def notify_ot_blast(slot, employees):
    """
    Send OT blast to all active employees for an open overtime slot.
    slot: dict with date, apparatus_name, position, id
    employees: list of employee dicts
    """
    dept_name = db.get_config('department_name', 'Fire Department')
    subject = f"[{dept_name}] Overtime Available - {slot['date']}"

    apparatus_name = slot.get('apparatus_name', slot.get('apparatus_id', 'TBD'))
    position = slot.get('position', '')

    body_html = f"""
    <html><body style="font-family:Arial,sans-serif;max-width:600px">
    <div style="background:#B91C1C;color:white;padding:20px;border-radius:8px 8px 0 0">
        <h2 style="margin:0">🔥 Overtime Available</h2>
        <p style="margin:5px 0 0">{dept_name}</p>
    </div>
    <div style="border:1px solid #ddd;padding:20px;border-radius:0 0 8px 8px">
        <table style="width:100%;border-collapse:collapse">
            <tr><td style="padding:8px;font-weight:bold;width:40%">Date:</td>
                <td style="padding:8px">{slot['date']}</td></tr>
            <tr style="background:#f9f9f9"><td style="padding:8px;font-weight:bold">Apparatus:</td>
                <td style="padding:8px">{apparatus_name}</td></tr>
            <tr><td style="padding:8px;font-weight:bold">Position:</td>
                <td style="padding:8px">{position or 'Any'}</td></tr>
            <tr style="background:#f9f9f9"><td style="padding:8px;font-weight:bold">Reason:</td>
                <td style="padding:8px">{slot.get('reason', '')}</td></tr>
        </table>
        <p style="margin-top:20px;color:#666">
            <strong>First to respond gets the slot.</strong><br>
            Log in to the scheduling app to accept this overtime slot.
        </p>
        <p style="color:#999;font-size:12px">
            Slot ID: {slot['id']}
        </p>
    </div>
    </body></html>
    """

    body_text = f"""
OVERTIME AVAILABLE - {dept_name}

Date:      {slot['date']}
Apparatus: {apparatus_name}
Position:  {position or 'Any'}
Reason:    {slot.get('reason', '')}

First to respond gets the slot.
Log in to the scheduling app to accept this overtime.

Slot ID: {slot['id']}
    """.strip()

    sms_text = f"OT Available {slot['date']} | {apparatus_name} | {position or 'Any'} | First to respond wins. Log in to scheduler app."

    results = []
    for emp in employees:
        sent_email = False
        sent_sms = False

        if emp.get('email'):
            ok, err = send_email([emp['email']], subject, body_html, body_text)
            sent_email = ok

        sms_enabled = db.get_config('sms_enabled', '0') == '1'
        if sms_enabled and emp.get('phone') and emp.get('carrier'):
            ok, err = send_sms(emp['phone'], emp['carrier'], sms_text)
            sent_sms = ok

        results.append({'employee_id': emp['id'], 'email_sent': sent_email, 'sms_sent': sent_sms})

    return results


def notify_trade_update(employee_id, message):
    """Send an in-app and optionally email notification about a trade status update."""
    import db as database
    conn = database.get_db()
    emp = database.row_to_dict(conn.execute('SELECT * FROM employees WHERE id=?', (employee_id,)).fetchone())
    conn.close()

    if emp and emp.get('email'):
        dept_name = db.get_config('department_name', 'Fire Department')
        body_html = f"""
        <html><body style="font-family:Arial,sans-serif">
        <div style="background:#1E3A5F;color:white;padding:20px">
            <h2>Shift Trade Update — {dept_name}</h2>
        </div>
        <div style="padding:20px">
            <p>{message}</p>
            <p>Log in to the scheduling app for details.</p>
        </div>
        </body></html>
        """
        send_email([emp['email']], f"[{dept_name}] Shift Trade Update", body_html, message)
