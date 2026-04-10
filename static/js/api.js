/* ════════════════════════════════════════
   API Layer — all backend calls
   ════════════════════════════════════════ */

const API_BASE = '';  // Same origin

async function apiFetch(path, method = 'GET', body = null) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
  };
  if (body !== null) opts.body = JSON.stringify(body);
  const res = await fetch(API_BASE + path, opts);
  if (!res.ok) {
    let err;
    try { err = await res.json(); } catch { err = { error: res.statusText }; }
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

const API = {
  // Auth
  login: (name, pin, siteCode = '') => apiFetch('/api/auth/login', 'POST', { name, pin, site_code: siteCode }),

  // Employees
  getEmployees: (active = true) => apiFetch(`/api/employees?active=${active ? 1 : 0}`),
  getEmployee: (id) => apiFetch(`/api/employees/${id}`),
  createEmployee: (data) => apiFetch('/api/employees', 'POST', data),
  updateEmployee: (id, data) => apiFetch(`/api/employees/${id}`, 'PUT', data),
  deleteEmployee: (id) => apiFetch(`/api/employees/${id}`, 'DELETE'),

  // Apparatus
  getApparatus: (active = true) => apiFetch(`/api/apparatus?active=${active ? 1 : 0}`),
  createApparatus: (data) => apiFetch('/api/apparatus', 'POST', data),
  updateApparatus: (id, data) => apiFetch(`/api/apparatus/${id}`, 'PUT', data),
  deleteApparatus: (id) => apiFetch(`/api/apparatus/${id}`, 'DELETE'),

  // Schedule
  getScheduleDay: (date) => apiFetch(`/api/schedule?view=day&date=${date}`),
  getScheduleWeek: (date) => apiFetch(`/api/schedule?view=week&date=${date}`),
  getScheduleMonth: (date) => apiFetch(`/api/schedule?view=month&date=${date}`),
  getShiftForDate: (date) => apiFetch(`/api/shift?date=${date}`),

  // Assignments
  getAssignments: (date) => apiFetch(`/api/assignments?date=${date}`),
  upsertAssignment: (data) => apiFetch('/api/assignments', 'POST', data),
  bulkAssignments: (data) => apiFetch('/api/assignments/bulk', 'POST', data),
  deleteAssignment: (id) => apiFetch(`/api/assignments/${id}`, 'DELETE'),

  // Events
  getEvents: (date) => apiFetch(`/api/events?date=${date}`),
  createEvent: (data) => apiFetch('/api/events', 'POST', data),
  updateEvent: (id, data) => apiFetch(`/api/events/${id}`, 'PUT', data),
  deleteEvent: (id) => apiFetch(`/api/events/${id}`, 'DELETE'),

  // Trades
  getTrades: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiFetch(`/api/trades${qs ? '?' + qs : ''}`);
  },
  createTrade: (data) => apiFetch('/api/trades', 'POST', data),
  updateTrade: (id, data) => apiFetch(`/api/trades/${id}`, 'PUT', data),

  // Overtime
  getOTSlots: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiFetch(`/api/overtime${qs ? '?' + qs : ''}`);
  },
  createOTSlot: (data) => apiFetch('/api/overtime', 'POST', data),
  claimOTSlot: (id, data) => apiFetch(`/api/overtime/${id}/claim`, 'POST', data),
  cancelOTSlot: (id) => apiFetch(`/api/overtime/${id}`, 'DELETE'),

  // Vacation
  getVacations: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiFetch(`/api/vacation${qs ? '?' + qs : ''}`);
  },
  createVacation: (data) => apiFetch('/api/vacation', 'POST', data),
  deleteVacation: (id) => apiFetch(`/api/vacation/${id}`, 'DELETE'),

  // Announcements
  getAnnouncements: () => apiFetch('/api/announcements'),
  createAnnouncement: (data) => apiFetch('/api/announcements', 'POST', data),
  deleteAnnouncement: (id) => apiFetch(`/api/announcements/${id}`, 'DELETE'),

  // Notifications
  getNotifications: (empId) => apiFetch(`/api/notifications?employee_id=${empId}`),
  markRead: (id) => apiFetch(`/api/notifications/${id}/read`, 'PUT'),
  markAllRead: (empId) => apiFetch('/api/notifications/read-all', 'POST', { employee_id: empId }),

  // Config
  getConfig: () => apiFetch('/api/config'),
  updateConfig: (data) => apiFetch('/api/config', 'PUT', data),

  // Import
  importEmployees: (employees) => apiFetch('/api/import/employees', 'POST', { employees }),

  // Audit
  getAuditLog: () => apiFetch('/api/audit'),
};
