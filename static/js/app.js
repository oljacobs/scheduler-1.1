/* ════════════════════════════════════════
   Main App — Auth, Navigation, Global State
   ════════════════════════════════════════ */

// ── Global State ──────────────────────────
const App = {
  user: null,           // logged-in employee object
  allEmployees: [],     // cached employee list
  allApparatus: [],     // cached apparatus list
  notifInterval: null,
};

// ── Utility ───────────────────────────────

function today() {
  return new Date().toISOString().split('T')[0];
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTime(timeStr) {
  if (!timeStr) return '';
  const [h, m] = timeStr.split(':');
  const hour = parseInt(h);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12}:${m} ${ampm}`;
}

function shiftColor(shift) {
  return { A: '#3B82F6', B: '#EF4444', C: '#22C55E' }[shift] || '#94A3B8';
}

function getInitials(name) {
  return (name || '').split(' ').map(p => p[0]).join('').toUpperCase().slice(0, 2);
}

function isSupervisor() {
  return App.user && (App.user.effective_role === 'supervisor' || App.user.effective_role === 'admin');
}

function isAdmin() {
  return App.user && App.user.effective_role === 'admin';
}

function userContext() {
  return {
    _user_id: App.user?.id || '',
    _user_name: App.user?.name || 'system',
  };
}

function showToast(message, type = 'success') {
  const id = 'toast-' + Date.now();
  const icons = { success: 'check-circle-fill', danger: 'exclamation-triangle-fill', info: 'info-circle-fill', warning: 'exclamation-circle-fill' };
  const html = `
    <div id="${id}" class="toast align-items-center text-bg-${type} border-0 show" role="alert">
      <div class="d-flex">
        <div class="toast-body">
          <i class="bi bi-${icons[type] || 'info-circle-fill'} me-2"></i>${message}
        </div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" onclick="document.getElementById('${id}').remove()"></button>
      </div>
    </div>`;
  document.getElementById('toast-container').insertAdjacentHTML('beforeend', html);
  setTimeout(() => { const el = document.getElementById(id); if (el) el.remove(); }, 4000);
}

function showError(msg) { showToast(msg, 'danger'); }
function showSuccess(msg) { showToast(msg, 'success'); }

// ── Login ──────────────────────────────────

let selectedEmployee = null;
let siteCodeRequired = false;

async function initLogin() {
  // Load department name
  try {
    const cfg = await API.getConfig();
    document.getElementById('dept-name-display').textContent = cfg.department_name || 'Fire Department';
  } catch (e) {}

  // Probe whether a site code is required by attempting a dummy login
  try {
    await API.login('__probe__', '', '');
  } catch (e) {
    siteCodeRequired = (e.message === 'Invalid site code');
  }

  // Show/hide the site code step indicator
  const scStep = document.getElementById('login-step-sc');
  if (scStep) scStep.style.display = siteCodeRequired ? 'block' : 'none';

  // Load employees for name picker
  try {
    App.allEmployees = await API.getEmployees();
    renderNameList(App.allEmployees);
  } catch (e) {
    console.error('Failed to load employees:', e);
  }

  document.getElementById('login-search').addEventListener('input', function() {
    const q = this.value.toLowerCase();
    const filtered = App.allEmployees.filter(e =>
      e.name.toLowerCase().includes(q) ||
      (e.rank || '').toLowerCase().includes(q)
    );
    renderNameList(filtered);
  });
}

function renderNameList(employees) {
  const list = document.getElementById('login-name-list');
  if (employees.length === 0) {
    list.innerHTML = '<div class="name-list-item text-muted">No employees found</div>';
    return;
  }
  list.innerHTML = employees.map(e => `
    <div class="name-list-item" onclick="selectEmployee('${e.id}', '${escHtml(e.name)}', '${e.shift || ''}', '${e.rank || ''}')">
      <div class="employee-avatar avatar-${e.shift || 'OT'}" style="width:30px;height:30px;font-size:11px">
        ${getInitials(e.name)}
      </div>
      <div style="flex:1">
        <div style="font-weight:600;font-size:14px">${escHtml(e.name)}</div>
        <div style="font-size:12px;color:#64748B">${e.rank || ''}</div>
      </div>
      ${e.shift ? `<span class="emp-shift shift-${e.shift}-tag">${e.shift} Shift</span>` : ''}
    </div>
  `).join('');
}

function selectEmployee(id, name, shift, rank) {
  selectedEmployee = { id, name, shift, rank };
  document.getElementById('selected-name-text').textContent = name;
  document.getElementById('selected-name-text-sc').textContent = name;
  document.getElementById('login-step-1').style.display = 'none';
  if (siteCodeRequired) {
    document.getElementById('login-step-sc').style.display = 'block';
    document.getElementById('login-site-code').value = '';
    document.getElementById('login-sc-error').style.display = 'none';
    document.getElementById('login-site-code').focus();
  } else {
    document.getElementById('login-step-2').style.display = 'block';
    document.getElementById('login-pin').focus();
  }
}

function loginBack() {
  selectedEmployee = null;
  document.getElementById('login-step-1').style.display = 'block';
  document.getElementById('login-step-sc').style.display = 'none';
  document.getElementById('login-step-2').style.display = 'none';
  document.getElementById('login-site-code').value = '';
  document.getElementById('login-sc-error').style.display = 'none';
  document.getElementById('login-pin').value = '';
  document.getElementById('login-error').style.display = 'none';
}

function siteCodeNext() {
  const code = document.getElementById('login-site-code').value.trim();
  const errEl = document.getElementById('login-sc-error');
  if (!code) {
    errEl.textContent = 'Please enter the site code';
    errEl.style.display = 'block';
    return;
  }
  // Store for use in doLogin; we'll validate server-side
  errEl.style.display = 'none';
  document.getElementById('login-step-sc').style.display = 'none';
  document.getElementById('login-step-2').style.display = 'block';
  document.getElementById('login-pin').focus();
}

function siteCodeBack() {
  document.getElementById('login-step-sc').style.display = 'none';
  document.getElementById('login-step-1').style.display = 'block';
  selectedEmployee = null;
}

async function doLogin() {
  if (!selectedEmployee) return;
  const pin = document.getElementById('login-pin').value;
  const siteCode = siteCodeRequired
    ? (document.getElementById('login-site-code').value.trim())
    : '';
  const errEl = document.getElementById('login-error');
  errEl.style.display = 'none';

  try {
    const user = await API.login(selectedEmployee.name, pin, siteCode);
    App.user = user;
    showApp();
  } catch (e) {
    errEl.textContent = e.message || 'Login failed';
    errEl.style.display = 'block';
    // If the site code was rejected, send the user back to the site code step
    if (e.message === 'Invalid site code' && siteCodeRequired) {
      document.getElementById('login-step-2').style.display = 'none';
      document.getElementById('login-step-sc').style.display = 'block';
      document.getElementById('login-sc-error').textContent = 'Invalid site code';
      document.getElementById('login-sc-error').style.display = 'block';
      errEl.style.display = 'none';
    }
  }
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    if (document.getElementById('login-step-sc').style.display !== 'none') {
      siteCodeNext();
    } else if (document.getElementById('login-step-2').style.display !== 'none') {
      doLogin();
    }
  }
});

function logout() {
  App.user = null;
  if (App.notifInterval) clearInterval(App.notifInterval);
  document.getElementById('app').style.display = 'none';
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('login-step-1').style.display = 'block';
  document.getElementById('login-step-sc').style.display = 'none';
  document.getElementById('login-step-2').style.display = 'none';
  document.getElementById('login-site-code').value = '';
  document.getElementById('login-search').value = '';
  selectedEmployee = null;
  initLogin();
}

// ── App Init ──────────────────────────────

async function showApp() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';

  // Update sidebar
  const u = App.user;
  document.getElementById('sidebar-user-name').textContent = u.name;
  document.getElementById('sidebar-user-role').textContent = u.effective_role;
  document.getElementById('user-badge').textContent = getInitials(u.name);

  // Show admin link if supervisor+
  if (isSupervisor()) {
    document.getElementById('nav-admin').style.display = 'block';
    document.getElementById('btn-create-ot').style.display = 'block';
    document.getElementById('btn-add-event').style.display = 'block';
    document.getElementById('btn-add-event-page').style.display = 'block';
  }

  // Load config for dept name
  try {
    const cfg = await API.getConfig();
    const name = cfg.department_name || 'Fire Department';
    document.getElementById('sidebar-dept-name').textContent = name;
    document.title = name + ' Scheduler';
  } catch (e) {}

  // Cache employees and apparatus
  try {
    App.allEmployees = await API.getEmployees();
    App.allApparatus = await API.getApparatus();
  } catch (e) {}

  // Navigate to default page
  navigate('calendar');

  // Poll notifications every 60s
  pollNotifications();
  App.notifInterval = setInterval(pollNotifications, 60000);
}

// ── Navigation ────────────────────────────

function navigate(page) {
  // Hide all pages
  document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
  // Show selected
  const target = document.getElementById(`page-${page}`);
  if (target) target.style.display = 'block';

  // Update sidebar
  document.querySelectorAll('.sidebar-nav .nav-link').forEach(a => {
    a.classList.toggle('active', a.dataset.page === page);
  });

  // Load page content
  switch (page) {
    case 'calendar':    loadCalendar(); break;
    case 'roster':      loadRoster(); break;
    case 'trades':      loadTrades(); break;
    case 'overtime':    loadOvertime(); break;
    case 'events':      loadEventsPage(); break;
    case 'notifications': loadNotifications(); break;
    case 'admin':       loadAdmin(); break;
  }

  // Close mobile sidebar
  document.getElementById('sidebar').classList.remove('open');
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}

// ── Notifications ──────────────────────────

async function pollNotifications() {
  if (!App.user) return;
  try {
    const notifs = await API.getNotifications(App.user.id);
    const unread = notifs.filter(n => !n.read).length;
    ['notif-badge', 'notif-badge-desk'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.textContent = unread;
        el.style.display = unread > 0 ? 'inline' : 'none';
      }
    });
  } catch (e) {}
}

async function loadNotifications() {
  const container = document.getElementById('notifications-container');
  container.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';
  try {
    const notifs = await API.getNotifications(App.user.id);
    if (notifs.length === 0) {
      container.innerHTML = `<div class="empty-state"><i class="bi bi-bell"></i><p>No notifications</p></div>`;
      return;
    }
    const iconMap = {
      ot_available: { cls: 'notif-ot', icon: 'bi-clock-fill' },
      trade_request: { cls: 'notif-trade', icon: 'bi-arrow-left-right' },
      trade_update: { cls: 'notif-trade', icon: 'bi-arrow-left-right' },
      info: { cls: 'notif-info', icon: 'bi-info-circle-fill' },
    };
    container.innerHTML = `
      <div class="card">
        ${notifs.map(n => {
          const style = iconMap[n.type] || iconMap.info;
          return `
            <div class="notif-item ${n.read ? '' : 'unread'}" onclick="markNotifRead('${n.id}', this, '${n.reference_id}', '${n.type}')">
              <div class="notif-icon ${style.cls}"><i class="bi ${style.icon}"></i></div>
              <div style="flex:1">
                <div class="notif-message">${escHtml(n.message)}</div>
                <div class="notif-time">${formatDate(n.created_at?.split('T')[0])}</div>
              </div>
              ${!n.read ? '<div class="ms-2"><span class="badge bg-primary">New</span></div>' : ''}
            </div>`;
        }).join('')}
      </div>`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error loading notifications</p></div>`;
  }
}

async function markNotifRead(id, el, refId, type) {
  el.classList.remove('unread');
  el.querySelector('.badge')?.remove();
  await API.markRead(id).catch(() => {});
  pollNotifications();
  // Navigate to relevant page
  if (type === 'ot_available') navigate('overtime');
  else if (type?.includes('trade')) navigate('trades');
}

async function markAllRead() {
  await API.markAllRead(App.user.id).catch(() => {});
  loadNotifications();
  pollNotifications();
}

// ── Vacation modal (triggered from roster) ──

function openVacationModal(empId, empName) {
  document.getElementById('vac-employee-id').value = empId;
  document.getElementById('vac-employee-name').value = empName;
  const t = today();
  document.getElementById('vac-start').value = t;
  document.getElementById('vac-end').value = t;
  document.getElementById('vac-notes').value = '';
  document.getElementById('vac-create-ot').checked = true;
  new bootstrap.Modal(document.getElementById('vacationModal')).show();
}

async function submitVacation() {
  const empId = document.getElementById('vac-employee-id').value;
  const start = document.getElementById('vac-start').value;
  const end = document.getElementById('vac-end').value;
  if (!empId || !start || !end) { showError('Please fill in all required fields'); return; }
  if (end < start) { showError('End date must be after start date'); return; }

  try {
    const result = await API.createVacation({
      employee_id: empId,
      start_date: start,
      end_date: end,
      notes: document.getElementById('vac-notes').value,
      create_ot: document.getElementById('vac-create-ot').checked,
      ...userContext()
    });
    bootstrap.Modal.getInstance(document.getElementById('vacationModal')).hide();
    const slots = result.created_ot_slots?.length || 0;
    showSuccess(`Vacation saved${slots > 0 ? ` and ${slots} OT slot(s) created` : ''}`);
    loadRoster();
  } catch (e) {
    showError(e.message);
  }
}

// ── Trade modal ────────────────────────────

function openTradeModal() {
  const target = document.getElementById('trade-target');
  target.innerHTML = '<option value="">Select employee...</option>' +
    App.allEmployees
      .filter(e => e.id !== App.user.id)
      .map(e => `<option value="${e.id}">${escHtml(e.name)} (${e.rank || ''} - ${e.shift || ''})</option>`)
      .join('');
  document.getElementById('trade-date').value = today();
  document.getElementById('trade-return-date').value = '';
  document.getElementById('trade-notes').value = '';
  new bootstrap.Modal(document.getElementById('tradeModal')).show();
}

async function submitTrade() {
  const targetId = document.getElementById('trade-target').value;
  const tradeDate = document.getElementById('trade-date').value;
  if (!targetId || !tradeDate) { showError('Please select an employee and date'); return; }

  try {
    await API.createTrade({
      requester_id: App.user.id,
      target_id: targetId,
      trade_date: tradeDate,
      return_date: document.getElementById('trade-return-date').value,
      notes: document.getElementById('trade-notes').value,
      ...userContext()
    });
    bootstrap.Modal.getInstance(document.getElementById('tradeModal')).hide();
    showSuccess('Shift trade request submitted');
    if (document.getElementById('page-trades').style.display !== 'none') loadTrades();
  } catch (e) {
    showError(e.message);
  }
}

// ── OT Modal ──────────────────────────────

function openOTModal(defaultDate = null) {
  const ap = document.getElementById('ot-apparatus');
  ap.innerHTML = '<option value="">Any / TBD</option>' +
    App.allApparatus.map(a => `<option value="${a.id}">${escHtml(a.name)} (${a.station || ''})</option>`).join('');
  document.getElementById('ot-date').value = defaultDate || today();
  document.getElementById('ot-position').value = '';
  document.getElementById('ot-reason').value = '';
  document.getElementById('ot-blast').checked = true;
  new bootstrap.Modal(document.getElementById('otModal')).show();
}

async function submitOTSlot() {
  const dateVal = document.getElementById('ot-date').value;
  if (!dateVal) { showError('Date is required'); return; }

  try {
    const slot = await API.createOTSlot({
      date: dateVal,
      apparatus_id: document.getElementById('ot-apparatus').value || null,
      position: document.getElementById('ot-position').value,
      reason: document.getElementById('ot-reason').value,
      blast: document.getElementById('ot-blast').checked,
      ...userContext()
    });
    bootstrap.Modal.getInstance(document.getElementById('otModal')).hide();
    showSuccess(document.getElementById('ot-blast').checked
      ? 'OT slot created and blast sent'
      : 'OT slot created');
    if (document.getElementById('page-overtime').style.display !== 'none') loadOvertime();
  } catch (e) {
    showError(e.message);
  }
}

// ── Escape HTML helper ─────────────────────

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── Boot ──────────────────────────────────

window.addEventListener('DOMContentLoaded', initLogin);
