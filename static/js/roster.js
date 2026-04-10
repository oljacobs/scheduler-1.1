/* ════════════════════════════════════════
   Daily Roster — Drag-and-Drop Management
   ════════════════════════════════════════ */

let rosterData = null;
let sortableInstances = [];

function rosterNav(dir) {
  const picker = document.getElementById('roster-date-picker');
  const d = new Date(picker.value + 'T12:00:00');
  d.setDate(d.getDate() + dir);
  picker.value = d.toISOString().split('T')[0];
  loadRoster();
}

async function loadRoster(dateStr) {
  const picker = document.getElementById('roster-date-picker');
  if (!picker.value) picker.value = today();
  if (dateStr) picker.value = dateStr;
  const date = picker.value;

  const container = document.getElementById('roster-container');
  container.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';

  try {
    rosterData = await API.getScheduleDay(date);
    renderRoster(rosterData);
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error loading roster: ${e.message}</p></div>`;
  }
}

function renderRoster(data) {
  const container = document.getElementById('roster-container');
  const shift = data.shift || '?';
  const shiftColors = { A: '#3B82F6', B: '#EF4444', C: '#22C55E' };
  const sc = shiftColors[shift] || '#94A3B8';

  // Update shift badge
  const badge = document.getElementById('roster-shift-badge');
  badge.className = `shift-badge shift-${shift}`;
  badge.innerHTML = `<i class="bi bi-circle-fill" style="font-size:8px"></i> Shift ${shift} Working`;

  const canEdit = isSupervisor();

  // Destroy previous sortable instances
  sortableInstances.forEach(s => s.destroy());
  sortableInstances = [];

  let html = '';

  // ── Announcements ──────────────────────
  html += '<div id="roster-announcements" class="mb-3"></div>';

  // ── Vacations ─────────────────────────
  if (data.vacations?.length > 0) {
    html += `<div class="card mb-3">
      <div class="card-header-custom" style="background:#FEF3C7">
        <span><i class="bi bi-calendar-x me-2" style="color:#D97706"></i> On Vacation Today</span>
      </div>
      <div style="padding:12px;display:flex;flex-wrap:wrap;gap:8px">
        ${data.vacations.map(v => `
          <span class="badge" style="background:#FEF3C7;color:#92400E;font-size:12px;padding:6px 10px;font-weight:600">
            ${escHtml(v.employee_name)}
            ${canEdit ? `<button onclick="deleteVacation('${v.id}')" style="background:none;border:none;margin-left:4px;cursor:pointer;color:#92400E" title="Remove">×</button>` : ''}
          </span>`).join('')}
      </div>
    </div>`;
  }

  // ── Events ────────────────────────────
  if (data.events?.length > 0) {
    html += `<div class="card mb-3">
      <div class="card-header-custom">
        <span><i class="bi bi-calendar-event me-2"></i> Events & Special Assignments</span>
        ${canEdit ? `<button class="btn btn-sm btn-outline-primary" onclick="openEventModal('${data.date}')">+ Add Event</button>` : ''}
      </div>
      <div style="padding:12px">
        ${data.events.map(e => renderEventCard(e, canEdit)).join('')}
      </div>
    </div>`;
  } else if (canEdit) {
    html += `<div class="mb-3 text-end">
      <button class="btn btn-sm btn-outline-secondary" onclick="openEventModal('${data.date}')">
        <i class="bi bi-plus-lg me-1"></i> Add Event
      </button>
    </div>`;
  }

  // ── Open OT Slots ─────────────────────
  const openOT = (data.overtime_slots || []).filter(o => o.status === 'open');
  if (openOT.length > 0) {
    html += `<div class="card mb-3" style="border-left:4px solid #D97706">
      <div class="card-header-custom" style="background:#FEF3C7">
        <span><i class="bi bi-clock me-2" style="color:#D97706"></i> Open Overtime Slots</span>
      </div>
      <div style="padding:12px">
        ${openOT.map(o => `
          <div class="d-flex align-items-center justify-content-between mb-2 p-2" style="background:#FFFBEB;border-radius:6px;border:1px solid #FDE68A">
            <div>
              <strong>${escHtml(o.apparatus_name || 'TBD')}</strong> · ${escHtml(o.position || 'Any Position')}
              ${o.reason ? `<span style="color:#92400E;font-size:12px"> · ${escHtml(o.reason)}</span>` : ''}
            </div>
            <button class="btn btn-sm btn-warning" onclick="claimOT('${o.id}')">
              <i class="bi bi-hand-thumbs-up me-1"></i> Claim
            </button>
          </div>`).join('')}
      </div>
    </div>`;
  }

  // ── Unassigned Pool ────────────────────
  if (canEdit || data.unassigned?.length > 0) {
    html += `
      <div class="unassigned-pool mb-3">
        <div class="unassigned-title"><i class="bi bi-person-dash me-1"></i> Unassigned (${data.unassigned?.length || 0})</div>
        <div id="unassigned-pool" class="unassigned-chips employee-drop-zone">
          ${(data.unassigned || []).map(e => renderEmployeeChip(e, null, canEdit)).join('')}
        </div>
      </div>`;
  }

  // ── Apparatus Grid ────────────────────
  html += '<div class="roster-grid" id="roster-grid">';

  (data.apparatus || []).forEach(ap => {
    const staffCount = ap.employees?.length || 0;
    const minStaff = ap.min_staffing || 2;
    const staffClass = staffCount >= minStaff ? 'staffing-ok' : staffCount === 0 ? 'staffing-low' : 'staffing-warn';
    const staffMsg = staffCount >= minStaff ? `✓ ${staffCount}/${minStaff} staffed` : `⚠ ${staffCount}/${minStaff} staffed`;

    html += `
      <div class="apparatus-card" data-ap-id="${ap.id}">
        <div class="apparatus-header">
          <div>
            <div class="apparatus-name">${escHtml(ap.name)}</div>
            ${ap.station ? `<div class="apparatus-station">${escHtml(ap.station)}</div>` : ''}
          </div>
          ${ap.type ? `<span class="apparatus-type-tag">${escHtml(ap.type)}</span>` : ''}
        </div>
        <div class="apparatus-staffing ${staffClass}">${staffMsg}</div>
        <div class="employee-drop-zone" id="drop-${ap.id}">
          ${(ap.employees || []).map(e => renderEmployeeChip(e, ap.id, canEdit)).join('')}
          ${canEdit && ap.employees?.length === 0 ? '<div class="drop-hint text-center text-muted py-3" style="font-size:12px"><i class="bi bi-arrow-down-circle me-1"></i>Drop employees here</div>' : ''}
        </div>
      </div>`;
  });

  html += '</div>';

  container.innerHTML = html;

  // Load announcements
  loadRosterAnnouncements();

  // ── Set up drag-and-drop (supervisors only) ──
  if (canEdit) {
    setupDragDrop(data.date);
  }
}

function renderEmployeeChip(emp, apId, canEdit) {
  const shift = emp.shift || emp.employee_shift || 'OT';
  const isOT = !emp.shift || emp.position === 'OT';
  const avatarClass = isOT ? 'avatar-OT' : `avatar-${shift}`;
  const name = emp.name || emp.employee_name || 'Unknown';
  const rank = emp.rank || emp.employee_rank || '';
  const empId = emp.id;
  const assignId = emp.assignment_id || '';
  const onVac = emp.on_vacation;

  let actions = '';
  if (canEdit && !onVac) {
    if (apId) {
      actions = `
        <div class="chip-actions">
          <button title="Mark vacation" onclick="openVacationModal('${empId}', '${escHtml(name)}')">
            <i class="bi bi-calendar-x"></i>
          </button>
          <button title="Remove from apparatus" onclick="removeFromApparatus('${assignId}', '${apId}', '${empId}')">
            <i class="bi bi-x-lg"></i>
          </button>
        </div>`;
    }
  }

  return `
    <div class="employee-chip ${onVac ? 'on-vacation' : ''}"
         data-emp-id="${empId}"
         data-assign-id="${assignId}"
         data-shift="${shift}"
         draggable="${canEdit && !onVac ? 'true' : 'false'}">
      <div class="employee-avatar ${avatarClass}">${getInitials(name)}</div>
      <div style="flex:1;min-width:0">
        <div class="employee-chip-name">${escHtml(name)}</div>
        <div class="employee-chip-rank">${escHtml(rank)}${isOT ? ' <span style="color:#D97706;font-weight:700">OT</span>' : ''}</div>
      </div>
      ${actions}
      ${onVac ? '<span style="font-size:11px;color:#92400E">On Vacation</span>' : ''}
    </div>`;
}

function renderEventCard(event, canEdit) {
  const typeLabels = { pr: 'PR / Public Relations', wildland: 'Wildland', training: 'Training', mutual_aid: 'Mutual Aid', other: 'Other' };
  return `
    <div class="event-card event-${event.type}" onclick="${canEdit ? `openEventModal('${event.date}', ${JSON.stringify(event).replace(/"/g,"'")})` : ''}">
      <div class="d-flex justify-content-between align-items-start">
        <div>
          <div class="event-type-label">${typeLabels[event.type] || event.type}</div>
          <div class="event-title">${escHtml(event.title)}</div>
          <div class="event-meta">
            ${event.time_start ? `<i class="bi bi-clock me-1"></i>${formatTime(event.time_start)}${event.time_end ? ' – ' + formatTime(event.time_end) : ''}` : ''}
            ${event.apparatus_name ? ` · <i class="bi bi-truck me-1"></i>${escHtml(event.apparatus_name)}` : ''}
            ${event.location ? ` · <i class="bi bi-geo-alt me-1"></i>${escHtml(event.location)}` : ''}
            ${event.employees?.length > 0 ? ` · <i class="bi bi-people me-1"></i>${event.employees.map(e => e.name).join(', ')}` : ''}
          </div>
        </div>
        ${canEdit ? `<button class="btn btn-sm btn-link text-danger p-0 ms-2" onclick="event.stopPropagation();deleteEventDirect('${event.id}')"><i class="bi bi-trash"></i></button>` : ''}
      </div>
    </div>`;
}

/* ── Drag and Drop ── */
function setupDragDrop(dateStr) {
  // SortableJS on each apparatus drop zone and unassigned pool
  const zones = document.querySelectorAll('.employee-drop-zone');
  zones.forEach(zone => {
    const s = Sortable.create(zone, {
      group: 'employees',
      animation: 150,
      ghostClass: 'dragging',
      onEnd: async (evt) => {
        const empChip = evt.item;
        const empId = empChip.dataset.empId;
        const assignId = empChip.dataset.assignId;
        const newZone = evt.to;
        const apCard = newZone.closest('.apparatus-card');
        const newApId = apCard ? apCard.dataset.apId : null;

        // Update hint visibility
        updateDropHints(apCard, newZone);

        try {
          await API.upsertAssignment({
            date: dateStr,
            employee_id: empId,
            apparatus_id: newApId,
            position: empChip.dataset.shift === 'OT' ? 'OT' : '',
            ...userContext()
          });
          // Refresh staffing indicators
          await refreshStaffingIndicators(dateStr);
        } catch (e) {
          showError('Could not save assignment: ' + e.message);
          loadRoster(); // reload on error
        }
      }
    });
    sortableInstances.push(s);
  });
}

function updateDropHints(apCard, zone) {
  if (apCard) {
    const hint = zone.querySelector('.drop-hint');
    const hasChips = zone.querySelectorAll('.employee-chip').length > 0;
    if (hint) hint.style.display = hasChips ? 'none' : 'block';
  }
}

async function refreshStaffingIndicators(dateStr) {
  try {
    const data = await API.getScheduleDay(dateStr);
    data.apparatus.forEach(ap => {
      const card = document.querySelector(`[data-ap-id="${ap.id}"]`);
      if (!card) return;
      const staffEl = card.querySelector('.apparatus-staffing');
      if (!staffEl) return;
      const cnt = ap.employees?.length || 0;
      const min = ap.min_staffing || 2;
      staffEl.className = `apparatus-staffing ${cnt >= min ? 'staffing-ok' : cnt === 0 ? 'staffing-low' : 'staffing-warn'}`;
      staffEl.textContent = cnt >= min ? `✓ ${cnt}/${min} staffed` : `⚠ ${cnt}/${min} staffed`;
    });
  } catch (e) {}
}

async function removeFromApparatus(assignId, apId, empId) {
  if (!assignId) return;
  try {
    await API.deleteAssignment(assignId);
    showSuccess('Removed from apparatus');
    loadRoster();
  } catch (e) {
    showError(e.message);
  }
}

async function claimOT(slotId) {
  try {
    await API.claimOTSlot(slotId, { employee_id: App.user.id, ...userContext() });
    showSuccess('OT slot claimed! You have been added to the roster.');
    loadRoster();
  } catch (e) {
    showError(e.message);
  }
}

async function deleteVacation(vacId) {
  if (!confirm('Remove this vacation record?')) return;
  try {
    await API.deleteVacation(vacId);
    showSuccess('Vacation removed');
    loadRoster();
  } catch (e) {
    showError(e.message);
  }
}

async function deleteEventDirect(eventId) {
  if (!confirm('Delete this event?')) return;
  try {
    await API.deleteEvent(eventId);
    showSuccess('Event deleted');
    loadRoster();
  } catch (e) {
    showError(e.message);
  }
}

async function loadRosterAnnouncements() {
  try {
    const announcements = await API.getAnnouncements();
    const container = document.getElementById('roster-announcements');
    if (!container || announcements.length === 0) return;
    container.innerHTML = announcements.slice(0,3).map(a => `
      <div class="announcement-card ${a.pinned ? 'pinned' : ''} mb-2">
        ${a.pinned ? '<i class="bi bi-pin-angle-fill pin-icon"></i>' : ''}
        <div class="announcement-title">${escHtml(a.title)}</div>
        <div class="announcement-body" style="font-size:13px">${escHtml(a.body)}</div>
      </div>`).join('');
  } catch (e) {}
}

/* ── Print Roster ── */
function printRoster() {
  window.print();
}
