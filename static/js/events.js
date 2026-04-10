/* ════════════════════════════════════════
   Events & Special Assignments
   ════════════════════════════════════════ */

let currentEventId = null;

async function loadEventsPage() {
  const container = document.getElementById('events-container');
  container.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';

  try {
    const events = await API.getEvents();

    if (events.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <i class="bi bi-calendar-event"></i>
          <p>No events scheduled</p>
          ${isSupervisor() ? `<button class="btn btn-primary mt-3" onclick="openEventModal()">
            <i class="bi bi-plus-lg me-1"></i> Add Event
          </button>` : ''}
        </div>`;
      return;
    }

    // Group by date
    const byDate = {};
    events.forEach(e => {
      if (!byDate[e.date]) byDate[e.date] = [];
      byDate[e.date].push(e);
    });

    const typeLabels = {
      pr: 'PR / Public Relations',
      wildland: 'Wildland Deployment',
      training: 'Training',
      mutual_aid: 'Mutual Aid',
      other: 'Other'
    };

    let html = '';
    const sortedDates = Object.keys(byDate).sort();
    const todayStr = today();

    // Separate upcoming and past
    const upcoming = sortedDates.filter(d => d >= todayStr);
    const past = sortedDates.filter(d => d < todayStr);

    if (upcoming.length > 0) {
      html += `<h6 class="section-label mb-3">Upcoming Events</h6>`;
      upcoming.forEach(date => {
        html += `<div class="mb-1" style="font-weight:700;font-size:13px;color:#1E3A5F;padding:4px 0">${formatDate(date)}</div>`;
        byDate[date].forEach(e => {
          html += renderFullEventCard(e, typeLabels, true);
        });
      });
    }

    if (past.length > 0) {
      html += `<h6 class="section-label mb-3 mt-4" style="color:#94A3B8">Past Events</h6>`;
      past.slice(-30).reverse().forEach(date => {
        html += `<div class="mb-1" style="font-weight:700;font-size:13px;color:#94A3B8;padding:4px 0">${formatDate(date)}</div>`;
        byDate[date].forEach(e => {
          html += renderFullEventCard(e, typeLabels, false);
        });
      });
    }

    container.innerHTML = html;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

function renderFullEventCard(event, typeLabels, canAct) {
  const ap = App.allApparatus.find(a => a.id === event.apparatus_id);
  return `
    <div class="event-card event-${event.type}" style="margin-bottom:12px;cursor:${isSupervisor() ? 'pointer' : 'default'}"
         onclick="${isSupervisor() ? `openEventModal('${event.date}', null, '${event.id}')` : ''}">
      <div class="d-flex justify-content-between align-items-start">
        <div style="flex:1">
          <div class="event-type-label">${typeLabels[event.type] || event.type}</div>
          <div class="event-title">${escHtml(event.title)}</div>
          <div class="event-meta">
            ${event.time_start ? `<i class="bi bi-clock me-1"></i>${formatTime(event.time_start)}${event.time_end ? ' – ' + formatTime(event.time_end) : ''}` : ''}
            ${ap ? ` · <i class="bi bi-truck me-1"></i>${escHtml(ap.name)}` : ''}
            ${event.location ? ` · <i class="bi bi-geo-alt me-1"></i>${escHtml(event.location)}` : ''}
          </div>
          ${event.description ? `<div style="font-size:12px;color:#64748B;margin-top:4px;font-style:italic">${escHtml(event.description)}</div>` : ''}
          ${event.employees?.length > 0 ? `
            <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:4px">
              ${event.employees.map(e => `<span style="background:rgba(0,0,0,0.08);padding:2px 8px;border-radius:10px;font-size:12px">${escHtml(e.name)}</span>`).join('')}
            </div>` : ''}
        </div>
        ${isSupervisor() ? `
          <button class="btn btn-sm btn-link text-danger ms-2 p-0" onclick="event.stopPropagation();deleteEventById('${event.id}')">
            <i class="bi bi-trash"></i>
          </button>` : ''}
      </div>
    </div>`;
}

/* ── Event Modal ── */
function openEventModal(dateStr = null, eventObj = null, eventId = null) {
  currentEventId = eventId;
  document.getElementById('event-modal-title').innerHTML = '<i class="bi bi-calendar-event me-2"></i>' + (eventId ? 'Edit Event' : 'Add Event');
  document.getElementById('event-delete-btn').style.display = eventId ? 'block' : 'none';
  document.getElementById('event-id').value = eventId || '';

  // Populate apparatus select
  const apSel = document.getElementById('event-apparatus');
  apSel.innerHTML = '<option value="">None / TBD</option>' +
    App.allApparatus.map(a => `<option value="${a.id}">${escHtml(a.name)} (${a.station || ''})</option>`).join('');

  if (eventId) {
    // Load existing event
    loadEventForEdit(eventId);
  } else {
    // Fresh event
    document.getElementById('event-title').value = '';
    document.getElementById('event-type').value = 'pr';
    document.getElementById('event-date').value = dateStr || today();
    document.getElementById('event-start').value = '';
    document.getElementById('event-end').value = '';
    document.getElementById('event-apparatus').value = '';
    document.getElementById('event-location').value = '';
    document.getElementById('event-description').value = '';
    renderEmployeePicker([]);
  }

  new bootstrap.Modal(document.getElementById('eventModal')).show();
}

async function loadEventForEdit(eventId) {
  try {
    const events = await API.getEvents();
    const event = events.find(e => e.id === eventId);
    if (!event) return;

    document.getElementById('event-title').value = event.title || '';
    document.getElementById('event-type').value = event.type || 'other';
    document.getElementById('event-date').value = event.date || '';
    document.getElementById('event-start').value = event.time_start || '';
    document.getElementById('event-end').value = event.time_end || '';
    document.getElementById('event-apparatus').value = event.apparatus_id || '';
    document.getElementById('event-location').value = event.location || '';
    document.getElementById('event-description').value = event.description || '';
    renderEmployeePicker(event.employees?.map(e => e.id) || []);
  } catch (e) {}
}

function renderEmployeePicker(selectedIds = []) {
  const picker = document.getElementById('event-employee-picker');
  picker.innerHTML = App.allEmployees.map(e => `
    <div class="emp-pick-chip ${selectedIds.includes(e.id) ? 'selected' : ''}"
         data-emp-id="${e.id}"
         onclick="toggleEmpPick(this)">
      ${escHtml(e.name)} <span style="opacity:0.6;font-size:10px">${e.rank || ''}</span>
    </div>`).join('');
}

function toggleEmpPick(el) {
  el.classList.toggle('selected');
}

async function submitEvent() {
  const title = document.getElementById('event-title').value.trim();
  const dateVal = document.getElementById('event-date').value;
  if (!title || !dateVal) { showError('Title and date are required'); return; }

  const selectedEmps = [...document.querySelectorAll('.emp-pick-chip.selected')].map(el => el.dataset.empId);
  const eventId = document.getElementById('event-id').value;

  const payload = {
    title,
    date: dateVal,
    type: document.getElementById('event-type').value,
    time_start: document.getElementById('event-start').value,
    time_end: document.getElementById('event-end').value,
    apparatus_id: document.getElementById('event-apparatus').value || null,
    location: document.getElementById('event-location').value,
    description: document.getElementById('event-description').value,
    employee_ids: selectedEmps,
    ...userContext()
  };

  try {
    if (eventId) {
      await API.updateEvent(eventId, payload);
    } else {
      await API.createEvent(payload);
    }
    bootstrap.Modal.getInstance(document.getElementById('eventModal')).hide();
    showSuccess(eventId ? 'Event updated' : 'Event created');

    // Refresh current page
    if (document.getElementById('page-events').style.display !== 'none') loadEventsPage();
    if (document.getElementById('page-roster').style.display !== 'none') loadRoster();
    if (document.getElementById('page-calendar').style.display !== 'none') renderCalendar();
  } catch (e) {
    showError(e.message);
  }
}

async function deleteEvent() {
  const eventId = document.getElementById('event-id').value;
  if (!eventId || !confirm('Delete this event?')) return;
  await deleteEventById(eventId);
  bootstrap.Modal.getInstance(document.getElementById('eventModal')).hide();
}

async function deleteEventById(eventId) {
  try {
    await API.deleteEvent(eventId);
    showSuccess('Event deleted');
    if (document.getElementById('page-events').style.display !== 'none') loadEventsPage();
    if (document.getElementById('page-roster').style.display !== 'none') loadRoster();
    if (document.getElementById('page-calendar').style.display !== 'none') renderCalendar();
  } catch (e) {
    showError(e.message);
  }
}
