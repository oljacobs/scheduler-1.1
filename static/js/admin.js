/* ════════════════════════════════════════
   Admin Panel — Employees, Apparatus, Config
   ════════════════════════════════════════ */

let adminTab = 'employees';

async function loadAdmin() {
  if (!isSupervisor()) {
    document.getElementById('admin-container').innerHTML =
      '<div class="empty-state"><i class="bi bi-lock"></i><p>Supervisor access required</p></div>';
    return;
  }

  const container = document.getElementById('admin-container');
  container.innerHTML = `
    <div class="admin-tabs">
      <button class="admin-tab-btn active" id="tab-btn-employees" onclick="switchAdminTab('employees')">
        <i class="bi bi-people me-1"></i> Employees
      </button>
      <button class="admin-tab-btn" id="tab-btn-apparatus" onclick="switchAdminTab('apparatus')">
        <i class="bi bi-truck me-1"></i> Apparatus
      </button>
      <button class="admin-tab-btn" id="tab-btn-announcements" onclick="switchAdminTab('announcements')">
        <i class="bi bi-megaphone me-1"></i> Announcements
      </button>
      <button class="admin-tab-btn" id="tab-btn-vacation-list" onclick="switchAdminTab('vacation-list')">
        <i class="bi bi-calendar-x me-1"></i> Vacations
      </button>
      <button class="admin-tab-btn" id="tab-btn-ot-log" onclick="switchAdminTab('ot-log')">
        <i class="bi bi-clock-history me-1"></i> OT Log
      </button>
      ${isAdmin() ? `<button class="admin-tab-btn" id="tab-btn-settings" onclick="switchAdminTab('settings')">
        <i class="bi bi-gear me-1"></i> Settings
      </button>` : ''}
      ${isAdmin() ? `<button class="admin-tab-btn" id="tab-btn-audit" onclick="switchAdminTab('audit')">
        <i class="bi bi-journal-text me-1"></i> Audit Log
      </button>` : ''}
    </div>
    <div id="admin-tab-content"></div>`;

  switchAdminTab('employees');
}

function switchAdminTab(tab) {
  adminTab = tab;
  document.querySelectorAll('.admin-tab-btn').forEach(b => {
    b.classList.toggle('active', b.id === `tab-btn-${tab}`);
  });
  loadAdminTab(tab);
}

async function loadAdminTab(tab) {
  const content = document.getElementById('admin-tab-content');
  content.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';

  switch (tab) {
    case 'employees':     await loadEmployeesTab(content); break;
    case 'apparatus':     await loadApparatusTab(content); break;
    case 'announcements': await loadAnnouncementsTab(content); break;
    case 'vacation-list': await loadVacationListTab(content); break;
    case 'ot-log':        await loadOTLogTab(content); break;
    case 'settings':      await loadSettingsTab(content); break;
    case 'audit':         await loadAuditTab(content); break;
  }
}

/* ── Employees Tab ── */
async function loadEmployeesTab(container) {
  try {
    const employees = await API.getEmployees(false);
    const byShift = { A: [], B: [], C: [], '': [] };
    employees.forEach(e => { (byShift[e.shift || ''] = byShift[e.shift || ''] || []).push(e); });

    container.innerHTML = `
      <div class="d-flex justify-content-between align-items-center mb-3 mt-3">
        <span style="font-size:14px;color:#64748B">${employees.filter(e=>e.active).length} active employees</span>
        <div class="d-flex gap-2">
          <label class="btn btn-outline-secondary btn-sm" style="cursor:pointer">
            <i class="bi bi-upload me-1"></i> Import CSV/Excel
            <input type="file" style="display:none" accept=".csv,.xlsx,.xls" onchange="importEmployees(event)">
          </label>
          <button class="btn btn-primary btn-sm" onclick="openEmployeeModal()">
            <i class="bi bi-plus-lg me-1"></i> Add Employee
          </button>
        </div>
      </div>
      <div class="card">
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>Name</th><th>Rank</th><th>Shift</th><th>Role</th>
                <th>Email</th><th>Phone</th><th>OT Hours</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              ${employees.map(e => `
                <tr>
                  <td style="font-weight:600">${escHtml(e.name)}</td>
                  <td>${escHtml(e.rank || '')}</td>
                  <td>${e.shift ? `<span class="badge badge-shift-${e.shift}">${e.shift}</span>` : '—'}</td>
                  <td><span style="text-transform:capitalize">${e.role}</span></td>
                  <td style="font-size:12px">${escHtml(e.email || '—')}</td>
                  <td style="font-size:12px">${escHtml(e.phone || '—')}</td>
                  <td>${e.ot_hours || 0}h</td>
                  <td>
                    <span class="badge ${e.active ? 'bg-success' : 'bg-secondary'}">
                      ${e.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <button class="btn btn-sm btn-link text-primary p-1" onclick="openEmployeeModal('${e.id}')">
                      <i class="bi bi-pencil"></i>
                    </button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

function openEmployeeModal(empId = null) {
  document.getElementById('emp-modal-title').textContent = empId ? 'Edit Employee' : 'Add Employee';
  document.getElementById('emp-id').value = empId || '';
  document.getElementById('emp-delete-btn').style.display = empId ? 'block' : 'none';

  if (empId) {
    const emp = App.allEmployees.find(e => e.id === empId) || {};
    document.getElementById('emp-name').value = emp.name || '';
    document.getElementById('emp-rank').value = emp.rank || '';
    document.getElementById('emp-shift').value = emp.shift || '';
    document.getElementById('emp-role').value = emp.role || 'employee';
    document.getElementById('emp-active').value = String(emp.active ?? 1);
    document.getElementById('emp-email').value = emp.email || '';
    document.getElementById('emp-phone').value = emp.phone || '';
    document.getElementById('emp-carrier').value = emp.carrier || '';
    const certs = typeof emp.certifications === 'string'
      ? JSON.parse(emp.certifications || '[]')
      : (emp.certifications || []);
    document.getElementById('emp-certs').value = certs.join(', ');
  } else {
    ['emp-name','emp-rank','emp-email','emp-phone','emp-certs'].forEach(id => {
      document.getElementById(id).value = '';
    });
    document.getElementById('emp-shift').value = '';
    document.getElementById('emp-role').value = 'employee';
    document.getElementById('emp-active').value = '1';
    document.getElementById('emp-carrier').value = '';
  }
  new bootstrap.Modal(document.getElementById('employeeModal')).show();
}

async function saveEmployee() {
  const empId = document.getElementById('emp-id').value;
  const name = document.getElementById('emp-name').value.trim();
  if (!name) { showError('Name is required'); return; }

  const certs = document.getElementById('emp-certs').value
    .split(',').map(s => s.trim()).filter(Boolean);

  const payload = {
    name,
    rank: document.getElementById('emp-rank').value.trim(),
    shift: document.getElementById('emp-shift').value,
    role: document.getElementById('emp-role').value,
    active: parseInt(document.getElementById('emp-active').value),
    email: document.getElementById('emp-email').value.trim(),
    phone: document.getElementById('emp-phone').value.trim(),
    carrier: document.getElementById('emp-carrier').value,
    certifications: certs,
    ...userContext()
  };

  try {
    if (empId) {
      await API.updateEmployee(empId, payload);
    } else {
      await API.createEmployee(payload);
    }
    bootstrap.Modal.getInstance(document.getElementById('employeeModal')).hide();
    showSuccess(empId ? 'Employee updated' : 'Employee created');
    App.allEmployees = await API.getEmployees();
    loadEmployeesTab(document.getElementById('admin-tab-content'));
  } catch (e) {
    showError(e.message);
  }
}

async function deleteEmployee() {
  const empId = document.getElementById('emp-id').value;
  if (!empId || !confirm('Deactivate this employee? They will no longer appear on the schedule.')) return;
  try {
    await API.updateEmployee(empId, { active: 0, ...userContext() });
    bootstrap.Modal.getInstance(document.getElementById('employeeModal')).hide();
    showSuccess('Employee deactivated');
    App.allEmployees = await API.getEmployees();
    loadEmployeesTab(document.getElementById('admin-tab-content'));
  } catch (e) {
    showError(e.message);
  }
}

/* ── Import ── */
async function importEmployees(event) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    let rows = [];
    if (file.name.endsWith('.csv')) {
      const text = await file.text();
      const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
      const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/['"]/g, ''));
      for (let i = 1; i < lines.length; i++) {
        const vals = lines[i].split(',').map(v => v.trim().replace(/['"]/g, ''));
        const obj = {};
        headers.forEach((h, idx) => { obj[h] = vals[idx] || ''; });
        rows.push(obj);
      }
    } else {
      // XLSX
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data);
      const ws = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
      // Normalize headers
      rows = rows.map(row => {
        const norm = {};
        Object.entries(row).forEach(([k, v]) => { norm[k.toLowerCase().trim()] = v; });
        return norm;
      });
    }

    if (rows.length === 0) { showError('No data found in file'); return; }

    const result = await API.importEmployees(rows);
    showSuccess(`Imported ${result.created} employees${result.errors?.length > 0 ? ` (${result.errors.length} errors)` : ''}`);
    App.allEmployees = await API.getEmployees();
    loadEmployeesTab(document.getElementById('admin-tab-content'));
    event.target.value = '';
  } catch (e) {
    showError('Import failed: ' + e.message);
  }
}

/* ── Apparatus Tab ── */
async function loadApparatusTab(container) {
  try {
    const apparatus = await API.getApparatus(false);
    container.innerHTML = `
      <div class="d-flex justify-content-end mb-3 mt-3">
        <button class="btn btn-primary btn-sm" onclick="openApparatusModal()">
          <i class="bi bi-plus-lg me-1"></i> Add Apparatus
        </button>
      </div>
      <div class="card">
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead>
              <tr><th>Name</th><th>Station</th><th>Type</th><th>Min Staffing</th><th>Status</th><th>Sort</th><th></th></tr>
            </thead>
            <tbody>
              ${apparatus.map(a => `
                <tr>
                  <td style="font-weight:600">${escHtml(a.name)}</td>
                  <td>${escHtml(a.station || '—')}</td>
                  <td>${escHtml(a.type || '—')}</td>
                  <td>${a.min_staffing}</td>
                  <td><span class="badge ${a.active ? 'bg-success' : 'bg-secondary'}">${a.active ? 'Active' : 'Inactive'}</span></td>
                  <td>${a.sort_order}</td>
                  <td>
                    <button class="btn btn-sm btn-link text-primary p-1" onclick="openApparatusModal('${a.id}')">
                      <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-link text-danger p-1" onclick="toggleApparatusActive('${a.id}', ${a.active})">
                      <i class="bi bi-${a.active ? 'eye-slash' : 'eye'}"></i>
                    </button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

function openApparatusModal(apId = null) {
  document.getElementById('ap-modal-title').textContent = apId ? 'Edit Apparatus' : 'Add Apparatus';
  document.getElementById('ap-id').value = apId || '';
  if (apId) {
    const ap = App.allApparatus.find(a => a.id === apId) || {};
    document.getElementById('ap-name').value = ap.name || '';
    document.getElementById('ap-station').value = ap.station || '';
    document.getElementById('ap-type').value = ap.type || '';
    document.getElementById('ap-min-staff').value = ap.min_staffing || 2;
    document.getElementById('ap-notes').value = ap.notes || '';
  } else {
    ['ap-name','ap-station','ap-type','ap-notes'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('ap-min-staff').value = 2;
  }
  new bootstrap.Modal(document.getElementById('apparatusModal')).show();
}

async function saveApparatus() {
  const apId = document.getElementById('ap-id').value;
  const name = document.getElementById('ap-name').value.trim();
  if (!name) { showError('Name is required'); return; }

  const payload = {
    name,
    station: document.getElementById('ap-station').value.trim(),
    type: document.getElementById('ap-type').value.trim(),
    min_staffing: parseInt(document.getElementById('ap-min-staff').value) || 2,
    notes: document.getElementById('ap-notes').value.trim(),
  };

  try {
    if (apId) {
      await API.updateApparatus(apId, payload);
    } else {
      await API.createApparatus(payload);
    }
    bootstrap.Modal.getInstance(document.getElementById('apparatusModal')).hide();
    showSuccess(apId ? 'Apparatus updated' : 'Apparatus created');
    App.allApparatus = await API.getApparatus();
    loadApparatusTab(document.getElementById('admin-tab-content'));
  } catch (e) {
    showError(e.message);
  }
}

async function toggleApparatusActive(apId, currentActive) {
  try {
    await API.updateApparatus(apId, { active: currentActive ? 0 : 1 });
    App.allApparatus = await API.getApparatus();
    loadApparatusTab(document.getElementById('admin-tab-content'));
  } catch (e) {
    showError(e.message);
  }
}

/* ── Announcements Tab ── */
async function loadAnnouncementsTab(container) {
  try {
    const announcements = await API.getAnnouncements();
    container.innerHTML = `
      <div class="d-flex justify-content-end mb-3 mt-3">
        <button class="btn btn-primary btn-sm" onclick="new bootstrap.Modal(document.getElementById('announcementModal')).show()">
          <i class="bi bi-plus-lg me-1"></i> Post Announcement
        </button>
      </div>
      ${announcements.length === 0
        ? '<div class="empty-state"><i class="bi bi-megaphone"></i><p>No announcements</p></div>'
        : announcements.map(a => `
          <div class="announcement-card ${a.pinned ? 'pinned' : ''}">
            ${a.pinned ? '<i class="bi bi-pin-angle-fill pin-icon" style="color:#B91C1C"></i>' : ''}
            <div class="announcement-title">${escHtml(a.title)}</div>
            <div class="announcement-body">${escHtml(a.body)}</div>
            <div class="d-flex justify-content-between align-items-center mt-2">
              <div class="announcement-meta">
                Posted ${formatDate(a.created_at?.split('T')[0])}
                ${a.expires_at ? ` · Expires ${formatDate(a.expires_at)}` : ''}
              </div>
              <button class="btn btn-sm btn-link text-danger p-0" onclick="deleteAnnouncement('${a.id}')">
                <i class="bi bi-trash"></i>
              </button>
            </div>
          </div>`).join('')}`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

async function submitAnnouncement() {
  const title = document.getElementById('ann-title').value.trim();
  const body = document.getElementById('ann-body').value.trim();
  if (!title || !body) { showError('Title and message are required'); return; }

  try {
    await API.createAnnouncement({
      title, body,
      expires_at: document.getElementById('ann-expires').value || '',
      pinned: document.getElementById('ann-pinned').checked,
      author_id: App.user?.id || '',
    });
    bootstrap.Modal.getInstance(document.getElementById('announcementModal')).hide();
    document.getElementById('ann-title').value = '';
    document.getElementById('ann-body').value = '';
    document.getElementById('ann-expires').value = '';
    document.getElementById('ann-pinned').checked = false;
    showSuccess('Announcement posted');
    if (adminTab === 'announcements') loadAnnouncementsTab(document.getElementById('admin-tab-content'));
  } catch (e) {
    showError(e.message);
  }
}

async function deleteAnnouncement(id) {
  if (!confirm('Delete this announcement?')) return;
  try {
    await API.deleteAnnouncement(id);
    showSuccess('Announcement deleted');
    loadAnnouncementsTab(document.getElementById('admin-tab-content'));
  } catch (e) {
    showError(e.message);
  }
}

/* ── Vacation List Tab ── */
async function loadVacationListTab(container) {
  try {
    const vacations = await API.getVacations();
    if (vacations.length === 0) {
      container.innerHTML = '<div class="empty-state mt-3"><i class="bi bi-calendar-x"></i><p>No vacations on record</p></div>';
      return;
    }
    container.innerHTML = `
      <div class="card mt-3">
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead>
              <tr><th>Employee</th><th>Shift</th><th>Start</th><th>End</th><th>Notes</th><th>OT Created</th><th></th></tr>
            </thead>
            <tbody>
              ${vacations.map(v => `
                <tr>
                  <td style="font-weight:600">${escHtml(v.employee_name)}</td>
                  <td>${v.employee_shift ? `<span class="badge badge-shift-${v.employee_shift}">${v.employee_shift}</span>` : '—'}</td>
                  <td>${formatDate(v.start_date)}</td>
                  <td>${formatDate(v.end_date)}</td>
                  <td style="font-size:12px">${escHtml(v.notes || '—')}</td>
                  <td>${v.create_ot ? '<i class="bi bi-check-circle text-success"></i>' : '—'}</td>
                  <td>
                    <button class="btn btn-sm btn-link text-danger" onclick="deleteVacById('${v.id}')">
                      <i class="bi bi-x-circle"></i>
                    </button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

async function deleteVacById(vacId) {
  if (!confirm('Remove this vacation record?')) return;
  try {
    await API.deleteVacation(vacId);
    showSuccess('Vacation removed');
    loadVacationListTab(document.getElementById('admin-tab-content'));
  } catch (e) {
    showError(e.message);
  }
}

/* ── OT Log Tab ── */
async function loadOTLogTab(container) {
  try {
    const slots = await API.getOTSlots();
    if (slots.length === 0) {
      container.innerHTML = '<div class="empty-state mt-3"><i class="bi bi-clock"></i><p>No overtime records</p></div>';
      return;
    }
    container.innerHTML = `
      <div class="card mt-3">
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead>
              <tr><th>Date</th><th>Apparatus</th><th>Position</th><th>Reason</th><th>Status</th><th>Filled By</th><th>Created By</th></tr>
            </thead>
            <tbody>
              ${slots.map(s => `
                <tr>
                  <td style="font-weight:600">${formatDate(s.date)}</td>
                  <td>${escHtml(s.apparatus_name || 'TBD')}</td>
                  <td>${escHtml(s.position || '—')}</td>
                  <td style="font-size:12px">${escHtml(s.reason || '—')}</td>
                  <td><span style="text-transform:capitalize;font-size:12px;font-weight:600;
                      color:${s.status==='open'?'#D97706':s.status==='filled'?'#16A34A':'#94A3B8'}">${s.status}</span></td>
                  <td>${escHtml(s.filled_by_name || '—')}</td>
                  <td style="font-size:12px">${escHtml(s.created_by || '—')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

/* ── Settings Tab ── */
async function loadSettingsTab(container) {
  try {
    const cfg = await API.getConfig();
    container.innerHTML = `
      <div class="row g-4 mt-1">

        <div class="col-md-6">
          <div class="card p-3">
            <h6 class="fw-bold mb-3"><i class="bi bi-building me-2"></i>Department Settings</h6>
            <div class="mb-3">
              <label class="form-label">Department Name</label>
              <input type="text" id="cfg-dept-name" class="form-control" value="${escHtml(cfg.department_name||'')}">
            </div>
            <div class="mb-3">
              <label class="form-label">Supervisor PIN</label>
              <input type="password" id="cfg-sup-pin" class="form-control" placeholder="Leave blank to keep current">
            </div>
            <div class="mb-3">
              <label class="form-label">Admin PIN</label>
              <input type="password" id="cfg-admin-pin" class="form-control" placeholder="Leave blank to keep current">
            </div>
            <button class="btn btn-primary btn-sm" onclick="saveGeneralSettings()">Save</button>
          </div>
        </div>

        <div class="col-md-6">
          <div class="card p-3">
            <h6 class="fw-bold mb-3"><i class="bi bi-calendar-check me-2"></i>Shift Rotation Reference</h6>
            <p style="font-size:13px;color:#64748B">Set the reference date to calibrate the AA/BB/CC rotation.</p>
            <div class="mb-3">
              <label class="form-label">Reference Date (Shift A starts)</label>
              <input type="date" id="cfg-ref-date" class="form-control" value="${escHtml(cfg.shift_reference_date||'')}">
            </div>
            <div class="mb-3">
              <label class="form-label">Shift Working on Reference Date</label>
              <select id="cfg-ref-shift" class="form-select">
                <option value="A" ${cfg.shift_reference_shift==='A'?'selected':''}>A Shift</option>
                <option value="B" ${cfg.shift_reference_shift==='B'?'selected':''}>B Shift</option>
                <option value="C" ${cfg.shift_reference_shift==='C'?'selected':''}>C Shift</option>
              </select>
            </div>
            <button class="btn btn-primary btn-sm" onclick="saveRotationSettings()">Save</button>
          </div>
        </div>

        <div class="col-12">
          <div class="card p-3">
            <h6 class="fw-bold mb-3"><i class="bi bi-envelope me-2"></i>Email / SMTP Settings</h6>
            <p style="font-size:13px;color:#64748B">Required for email and SMS notifications (SMS uses email-to-SMS gateways).</p>
            <div class="row g-3">
              <div class="col-md-6">
                <label class="form-label">SMTP Host</label>
                <input type="text" id="cfg-smtp-host" class="form-control" value="${escHtml(cfg.smtp_host||'')}" placeholder="smtp.gmail.com">
              </div>
              <div class="col-md-3">
                <label class="form-label">Port</label>
                <input type="number" id="cfg-smtp-port" class="form-control" value="${escHtml(cfg.smtp_port||'587')}">
              </div>
              <div class="col-md-3">
                <label class="form-label">Security</label>
                <select id="cfg-smtp-tls" class="form-select">
                  <option value="1" ${cfg.smtp_tls!=='0'?'selected':''}>STARTTLS (recommended)</option>
                  <option value="0" ${cfg.smtp_tls==='0'?'selected':''}>SSL/TLS</option>
                </select>
              </div>
              <div class="col-md-6">
                <label class="form-label">Username</label>
                <input type="text" id="cfg-smtp-user" class="form-control" value="${escHtml(cfg.smtp_user||'')}">
              </div>
              <div class="col-md-6">
                <label class="form-label">Password</label>
                <input type="password" id="cfg-smtp-pass" class="form-control" placeholder="Leave blank to keep current">
              </div>
              <div class="col-md-6">
                <label class="form-label">From Address</label>
                <input type="email" id="cfg-smtp-from" class="form-control" value="${escHtml(cfg.smtp_from||'')}">
              </div>
              <div class="col-md-6">
                <div class="form-check mt-4">
                  <input class="form-check-input" type="checkbox" id="cfg-sms-enabled" ${cfg.sms_enabled==='1'?'checked':''}>
                  <label class="form-check-label" for="cfg-sms-enabled">Enable SMS via email-to-SMS gateway</label>
                </div>
              </div>
            </div>
            <button class="btn btn-primary btn-sm mt-3" onclick="saveEmailSettings()">Save Email Settings</button>
          </div>
        </div>
      </div>`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

async function saveGeneralSettings() {
  const cfg = { department_name: document.getElementById('cfg-dept-name').value };
  const supPin = document.getElementById('cfg-sup-pin').value;
  const adminPin = document.getElementById('cfg-admin-pin').value;
  if (supPin) cfg.supervisor_pin = supPin;
  if (adminPin) cfg.admin_pin = adminPin;
  try {
    await API.updateConfig(cfg);
    showSuccess('Settings saved');
    document.getElementById('sidebar-dept-name').textContent = cfg.department_name;
    document.title = cfg.department_name + ' Scheduler';
  } catch (e) { showError(e.message); }
}

async function saveRotationSettings() {
  try {
    await API.updateConfig({
      shift_reference_date: document.getElementById('cfg-ref-date').value,
      shift_reference_shift: document.getElementById('cfg-ref-shift').value,
    });
    showSuccess('Rotation calibrated');
  } catch (e) { showError(e.message); }
}

async function saveEmailSettings() {
  const cfg = {
    smtp_host: document.getElementById('cfg-smtp-host').value,
    smtp_port: document.getElementById('cfg-smtp-port').value,
    smtp_tls: document.getElementById('cfg-smtp-tls').value,
    smtp_user: document.getElementById('cfg-smtp-user').value,
    smtp_from: document.getElementById('cfg-smtp-from').value,
    sms_enabled: document.getElementById('cfg-sms-enabled').checked ? '1' : '0',
  };
  const pass = document.getElementById('cfg-smtp-pass').value;
  if (pass) cfg.smtp_password = pass;
  try {
    await API.updateConfig(cfg);
    showSuccess('Email settings saved');
  } catch (e) { showError(e.message); }
}

/* ── Audit Log Tab ── */
async function loadAuditTab(container) {
  try {
    const logs = await API.getAuditLog();
    if (logs.length === 0) {
      container.innerHTML = '<div class="empty-state mt-3"><i class="bi bi-journal"></i><p>No audit entries</p></div>';
      return;
    }
    container.innerHTML = `
      <div class="card mt-3">
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead>
              <tr><th>Time</th><th>User</th><th>Action</th><th>Details</th></tr>
            </thead>
            <tbody>
              ${logs.map(l => `
                <tr>
                  <td style="font-size:12px;white-space:nowrap">${l.timestamp?.replace('T',' ').slice(0,19) || ''}</td>
                  <td style="font-weight:600">${escHtml(l.user_name || '—')}</td>
                  <td><code style="font-size:12px">${escHtml(l.action)}</code></td>
                  <td style="font-size:12px;color:#64748B">${escHtml(l.details || '')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}
