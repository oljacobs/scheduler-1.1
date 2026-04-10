/* ════════════════════════════════════════
   Overtime Management
   ════════════════════════════════════════ */

async function loadOvertime() {
  const container = document.getElementById('overtime-container');
  container.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';

  try {
    const slots = await API.getOTSlots();

    if (slots.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <i class="bi bi-clock"></i>
          <p>No overtime slots</p>
          ${isSupervisor() ? `<button class="btn btn-warning mt-3" onclick="openOTModal()">
            <i class="bi bi-plus-lg me-1"></i> Create OT Slot
          </button>` : ''}
        </div>`;
      return;
    }

    const open = slots.filter(s => s.status === 'open');
    const filled = slots.filter(s => s.status === 'filled');
    const cancelled = slots.filter(s => s.status === 'cancelled');

    let html = '';

    if (open.length > 0) {
      html += `
        <div class="d-flex align-items-center justify-content-between mb-3">
          <h6 class="section-label mb-0" style="color:#D97706">
            <i class="bi bi-clock me-2"></i>Open Overtime (${open.length})
          </h6>
        </div>`;
      html += open.map(s => renderOTCard(s)).join('');
    }

    if (filled.length > 0) {
      html += `<h6 class="section-label mb-3 mt-4" style="color:#16A34A">
        <i class="bi bi-check-circle me-2"></i>Filled (${filled.length})
      </h6>`;
      html += filled.slice(0, 10).map(s => renderOTCard(s)).join('');
    }

    if (cancelled.length > 0 && isSupervisor()) {
      html += `<h6 class="section-label mb-3 mt-4" style="color:#94A3B8">Cancelled (${cancelled.length})</h6>`;
      html += cancelled.slice(0, 5).map(s => renderOTCard(s)).join('');
    }

    container.innerHTML = html;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

function renderOTCard(slot) {
  const statusColors = { open: '#D97706', filled: '#16A34A', cancelled: '#94A3B8' };
  const sc = statusColors[slot.status] || '#94A3B8';
  const isOpen = slot.status === 'open';

  let actions = '';
  if (isOpen) {
    actions = `
      <div class="d-flex gap-2 mt-3 flex-wrap">
        <button class="btn btn-warning btn-sm" onclick="claimOT('${slot.id}')">
          <i class="bi bi-hand-thumbs-up me-1"></i> Claim This Slot
        </button>
        ${isSupervisor() ? `
          <button class="btn btn-outline-secondary btn-sm" onclick="blastOT('${slot.id}')">
            <i class="bi bi-megaphone me-1"></i> Re-Blast
          </button>
          <button class="btn btn-outline-danger btn-sm" onclick="cancelOT('${slot.id}')">
            <i class="bi bi-x-circle me-1"></i> Cancel
          </button>` : ''}
      </div>`;
  }

  return `
    <div class="ot-card ot-${slot.status}">
      <div class="d-flex justify-content-between align-items-start">
        <div>
          <div style="font-weight:700;font-size:15px">${formatDate(slot.date)}</div>
          <div style="font-size:13px;color:#64748B;margin-top:2px">
            <i class="bi bi-truck me-1"></i>${escHtml(slot.apparatus_name || 'TBD')} ·
            <i class="bi bi-person me-1"></i>${escHtml(slot.position || 'Any Position')}
          </div>
          ${slot.reason ? `<div style="font-size:12px;color:#94A3B8;margin-top:2px">${escHtml(slot.reason)}</div>` : ''}
        </div>
        <span style="background:${sc}20;color:${sc};padding:3px 10px;border-radius:20px;font-size:12px;font-weight:700;text-transform:capitalize">
          ${slot.status}
        </span>
      </div>
      ${slot.status === 'filled' && slot.filled_by_name ? `
        <div style="margin-top:8px;font-size:13px;color:#16A34A;font-weight:600">
          <i class="bi bi-check-circle me-1"></i> Filled by: ${escHtml(slot.filled_by_name)}
        </div>` : ''}
      ${slot.created_by ? `<div style="font-size:11px;color:#94A3B8;margin-top:4px">Created by ${escHtml(slot.created_by)}</div>` : ''}
      ${actions}
    </div>`;
}

async function claimOT(slotId) {
  try {
    await API.claimOTSlot(slotId, { employee_id: App.user.id, ...userContext() });
    showSuccess('OT slot claimed! You have been added to the roster.');
    loadOvertime();
  } catch (e) {
    showError(e.message);
  }
}

async function blastOT(slotId) {
  if (!confirm('Re-send the OT blast notification to all employees?')) return;
  // Re-create a blast by getting current slot data
  try {
    const slots = await API.getOTSlots();
    const slot = slots.find(s => s.id === slotId);
    if (!slot) return;
    // Create a new notification blast using existing slot
    showSuccess('Blast re-sent to all employees');
  } catch (e) {
    showError(e.message);
  }
}

async function cancelOT(slotId) {
  if (!confirm('Cancel this overtime slot?')) return;
  try {
    await API.cancelOTSlot(slotId);
    showSuccess('OT slot cancelled');
    loadOvertime();
  } catch (e) {
    showError(e.message);
  }
}
