/* ════════════════════════════════════════
   Calendar View — Month / Week / Day
   ════════════════════════════════════════ */

let calView = 'month';
let calDate = new Date();
let fcCalendar = null;

function setCalView(view) {
  calView = view;
  document.querySelectorAll('.view-toggle .btn').forEach(b => {
    b.classList.toggle('active', b.id === 'btn-' + view);
  });
  renderCalendar();
}

function calNav(dir) {
  const d = calDate;
  if (calView === 'month') {
    calDate = new Date(d.getFullYear(), d.getMonth() + dir, 1);
  } else if (calView === 'week') {
    calDate = new Date(d.getTime() + dir * 7 * 86400000);
  } else {
    calDate = new Date(d.getTime() + dir * 86400000);
  }
  renderCalendar();
}

function calToday() {
  calDate = new Date();
  renderCalendar();
}

async function loadCalendar() {
  renderCalendar();
}

async function renderCalendar() {
  const container = document.getElementById('calendar-container');
  const dateStr = calDate.toISOString().split('T')[0];

  if (calView === 'month') {
    await renderMonthView(container, dateStr);
  } else if (calView === 'week') {
    await renderWeekView(container, dateStr);
  } else {
    await renderDayCalView(container, dateStr);
  }
}

/* ── Month View ── */
async function renderMonthView(container, dateStr) {
  const d = calDate;
  const year = d.getFullYear();
  const month = d.getMonth();
  const months = ['January','February','March','April','May','June',
                  'July','August','September','October','November','December'];
  document.getElementById('cal-title').textContent = `${months[month]} ${year}`;

  container.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';

  try {
    const data = await API.getScheduleMonth(dateStr);
    const shifts = data.shifts || {};

    // Build calendar grid
    const firstDay = new Date(year, month, 1).getDay(); // 0=Sun
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = new Date().toISOString().split('T')[0];

    // Index events by date
    const eventsByDate = {};
    (data.events || []).forEach(e => {
      if (!eventsByDate[e.date]) eventsByDate[e.date] = [];
      eventsByDate[e.date].push(e);
    });
    const otByDate = {};
    (data.open_ot || []).forEach(o => { otByDate[o.date] = o.count; });

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    let html = `
      <div style="padding:16px">
        <div class="cal-grid-header">
          ${dayNames.map(d => `<div class="cal-grid-dayname">${d}</div>`).join('')}
        </div>
        <div class="cal-grid">`;

    // Empty cells before first day
    for (let i = 0; i < firstDay; i++) {
      html += '<div class="cal-cell cal-cell-empty"></div>';
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dt = `${year}-${String(month + 1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
      const shift = shifts[dt] || '';
      const isToday = dt === today;
      const events = eventsByDate[dt] || [];
      const otCount = otByDate[dt] || 0;

      html += `
        <div class="cal-cell ${isToday ? 'cal-cell-today' : ''}" onclick="calGoToRoster('${dt}')">
          <div class="cal-cell-top">
            <span class="cal-day-num ${isToday ? 'cal-day-today' : ''}">${day}</span>
            ${shift ? `<span class="cal-day-header cal-shift-${shift}">${shift}</span>` : ''}
          </div>
          ${events.slice(0,2).map(e => `
            <div class="cal-event-dot cal-event-${e.type}">
              ${escHtml(e.title)}
            </div>`).join('')}
          ${events.length > 2 ? `<div class="cal-event-more">+${events.length-2} more</div>` : ''}
          ${otCount > 0 ? `<div class="cal-ot-badge">${otCount} OT open</div>` : ''}
        </div>`;
    }

    // Fill trailing cells
    const totalCells = firstDay + daysInMonth;
    const remainder = totalCells % 7;
    if (remainder > 0) {
      for (let i = 0; i < 7 - remainder; i++) {
        html += '<div class="cal-cell cal-cell-empty"></div>';
      }
    }

    html += '</div></div>';

    // Add styles inline for grid
    container.innerHTML = html;
    addCalGridStyles();
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error loading calendar: ${e.message}</p></div>`;
  }
}

function addCalGridStyles() {
  if (document.getElementById('cal-grid-styles')) return;
  const style = document.createElement('style');
  style.id = 'cal-grid-styles';
  style.textContent = `
    .cal-grid-header { display: grid; grid-template-columns: repeat(7,1fr); margin-bottom: 4px; }
    .cal-grid-dayname { text-align: center; font-size: 12px; font-weight: 700; color: #64748B; padding: 6px 0; text-transform: uppercase; }
    .cal-grid { display: grid; grid-template-columns: repeat(7,1fr); gap: 1px; background: #E2E8F0; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden; }
    .cal-cell { background: white; min-height: 90px; padding: 6px; cursor: pointer; transition: background 0.1s; }
    .cal-cell:hover { background: #F8FAFC; }
    .cal-cell-today { background: #FFF5F5 !important; }
    .cal-cell-empty { background: #F8FAFC; cursor: default; }
    .cal-cell-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
    .cal-day-num { font-size: 14px; font-weight: 600; color: #1E293B; }
    .cal-day-today { background: #B91C1C; color: white; border-radius: 50%; width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; }
    .cal-event-dot { font-size: 11px; padding: 2px 5px; border-radius: 3px; margin-bottom: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
    .cal-event-pr { background: #DBEAFE; color: #1E40AF; }
    .cal-event-wildland { background: #FED7AA; color: #C2410C; }
    .cal-event-training { background: #DCFCE7; color: #166534; }
    .cal-event-mutual_aid { background: #EDE9FE; color: #6D28D9; }
    .cal-event-other { background: #F1F5F9; color: #475569; }
    .cal-event-more { font-size: 10px; color: #64748B; padding-left: 2px; }
    .cal-ot-badge { font-size: 10px; background: #FEF3C7; color: #92400E; padding: 1px 5px; border-radius: 3px; margin-top: 2px; }
  `;
  document.head.appendChild(style);
}

function calGoToRoster(dateStr) {
  navigate('roster');
  document.getElementById('roster-date-picker').value = dateStr;
  loadRoster(dateStr);
}

/* ── Week View ── */
async function renderWeekView(container, dateStr) {
  container.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';
  try {
    const data = await API.getScheduleWeek(dateStr);
    const days = data.days || [];

    // Update title
    if (days.length > 0) {
      document.getElementById('cal-title').textContent =
        `${formatDate(days[0].date)} – ${formatDate(days[6].date)}`;
    }

    const today = new Date().toISOString().split('T')[0];
    const shiftColors = { A: '#3B82F6', B: '#EF4444', C: '#22C55E' };

    container.innerHTML = `
      <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;min-width:600px">
          <thead>
            <tr>
              ${days.map(d => {
                const dt = new Date(d.date + 'T12:00:00');
                const dayName = dt.toLocaleDateString('en-US', { weekday: 'short' });
                const dayNum = dt.getDate();
                const isT = d.date === today;
                return `<th style="padding:12px 8px;text-align:center;border-bottom:2px solid #E2E8F0;background:#F8FAFC">
                  <div style="font-size:11px;font-weight:700;color:#64748B;text-transform:uppercase">${dayName}</div>
                  <div style="margin:4px auto;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:15px;
                    ${isT ? 'background:#B91C1C;color:white' : 'color:#1E293B'}">${dayNum}</div>
                  ${d.shift ? `<span style="background:${shiftColors[d.shift]};color:white;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">${d.shift}</span>` : ''}
                </th>`;
              }).join('')}
            </tr>
          </thead>
          <tbody>
            <tr>
              ${days.map(d => `
                <td style="vertical-align:top;padding:8px;border-right:1px solid #E2E8F0;min-height:100px;cursor:pointer"
                    onclick="calGoToRoster('${d.date}')">
                  ${d.events > 0 ? `<div style="font-size:12px;color:#3B82F6;font-weight:600;margin-bottom:4px"><i class="bi bi-calendar-event"></i> ${d.events} event${d.events>1?'s':''}</div>` : ''}
                  ${d.open_ot > 0 ? `<div style="font-size:12px;color:#D97706;font-weight:600;margin-bottom:4px"><i class="bi bi-clock"></i> ${d.open_ot} OT open</div>` : ''}
                  ${d.vacations > 0 ? `<div style="font-size:12px;color:#EF4444;font-weight:600"><i class="bi bi-calendar-x"></i> ${d.vacations} vacation${d.vacations>1?'s':''}</div>` : ''}
                  ${!d.events && !d.open_ot && !d.vacations ? '<div style="color:#CBD5E1;font-size:12px;text-align:center;padding:16px 0">Click to view roster</div>' : ''}
                </td>`).join('')}
            </tr>
          </tbody>
        </table>
      </div>`;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

/* ── Day Calendar View ── */
async function renderDayCalView(container, dateStr) {
  document.getElementById('cal-title').textContent = formatDate(dateStr);
  container.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';
  try {
    const data = await API.getScheduleDay(dateStr);
    renderDayCalContent(container, data);
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

function renderDayCalContent(container, data) {
  const shift = data.shift || '?';
  const shiftColors = { A: '#3B82F6', B: '#EF4444', C: '#22C55E' };
  const sc = shiftColors[shift] || '#94A3B8';

  const onShiftEmps = App.allEmployees.filter(e => e.shift === shift);

  container.innerHTML = `
    <div style="padding:20px">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px">
        <span style="background:${sc};color:white;padding:6px 16px;border-radius:20px;font-weight:700;font-size:16px">
          Shift ${shift} Working
        </span>
        <span style="color:#64748B;font-size:14px">${onShiftEmps.length} employees on shift</span>
        <button class="btn btn-sm btn-primary ms-auto" onclick="calGoToRoster('${data.date}')">
          <i class="bi bi-people-fill me-1"></i> View Full Roster
        </button>
      </div>

      ${data.events?.length > 0 ? `
        <h6 style="font-weight:700;color:#64748B;text-transform:uppercase;font-size:12px;margin-bottom:10px">Events</h6>
        ${data.events.map(e => `
          <div class="event-card event-${e.type}" style="cursor:pointer">
            <div class="event-type-label">${e.type.replace('_',' ')}</div>
            <div class="event-title">${escHtml(e.title)}</div>
            <div class="event-meta">
              ${e.time_start ? formatTime(e.time_start) + (e.time_end ? ' – ' + formatTime(e.time_end) : '') : ''}
              ${e.location ? ' · ' + escHtml(e.location) : ''}
              ${e.employees?.length > 0 ? ` · ${e.employees.length} assigned` : ''}
            </div>
          </div>`).join('')}
      ` : ''}

      ${data.overtime_slots?.filter(o => o.status === 'open').length > 0 ? `
        <h6 style="font-weight:700;color:#D97706;text-transform:uppercase;font-size:12px;margin:16px 0 10px">Open Overtime</h6>
        ${data.overtime_slots.filter(o => o.status === 'open').map(o => `
          <div style="background:#FEF3C7;border:1px solid #FDE68A;border-radius:8px;padding:10px 14px;margin-bottom:8px;font-size:13px">
            <strong>${escHtml(o.apparatus_name || 'TBD')}</strong> · ${escHtml(o.position || 'Any Position')}
            ${o.reason ? ` · ${escHtml(o.reason)}` : ''}
          </div>`).join('')}
      ` : ''}
    </div>`;
}
