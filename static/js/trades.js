/* ════════════════════════════════════════
   Shift Trades
   ════════════════════════════════════════ */

async function loadTrades() {
  const container = document.getElementById('trades-container');
  container.innerHTML = '<div class="loading-spinner"><div class="spinner-border"></div></div>';

  try {
    // Get all trades relevant to this user (or all, for supervisors)
    const params = isSupervisor() ? {} : { employee_id: App.user.id };
    const trades = await API.getTrades(params);

    if (trades.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <i class="bi bi-arrow-left-right"></i>
          <p>No shift trades found</p>
          <button class="btn btn-primary mt-3" onclick="openTradeModal()">
            <i class="bi bi-plus-lg me-1"></i> Request a Trade
          </button>
        </div>`;
      return;
    }

    // Separate by status
    const pending = trades.filter(t => t.status === 'pending' || t.status === 'accepted');
    const resolved = trades.filter(t => !['pending', 'accepted'].includes(t.status));

    let html = '';

    if (pending.length > 0) {
      html += `<h6 class="section-label mb-3">Pending Trades (${pending.length})</h6>`;
      html += pending.map(t => renderTradeCard(t)).join('');
    }

    if (resolved.length > 0) {
      html += `<h6 class="section-label mb-3 mt-4" style="color:#64748B">Resolved Trades</h6>`;
      html += resolved.slice(0, 20).map(t => renderTradeCard(t)).join('');
    }

    container.innerHTML = html;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

function renderTradeCard(t) {
  const isRequester = t.requester_id === App.user?.id;
  const isTarget = t.target_id === App.user?.id;

  const statusHtml = `<span class="trade-status status-${t.status}">${t.status.charAt(0).toUpperCase() + t.status.slice(1)}</span>`;

  let actions = '';

  // Target can accept/reject if pending
  if (t.status === 'pending' && isTarget) {
    actions = `
      <div class="d-flex gap-2 mt-3">
        <button class="btn btn-success btn-sm" onclick="respondTrade('${t.id}', 'accepted')">
          <i class="bi bi-check-lg me-1"></i> Accept
        </button>
        <button class="btn btn-danger btn-sm" onclick="respondTrade('${t.id}', 'rejected')">
          <i class="bi bi-x-lg me-1"></i> Decline
        </button>
      </div>`;
  }

  // Supervisor can approve/deny if accepted
  if (t.status === 'accepted' && isSupervisor()) {
    actions = `
      <div class="d-flex gap-2 mt-3">
        <button class="btn btn-primary btn-sm" onclick="respondTrade('${t.id}', 'approved')">
          <i class="bi bi-check-circle me-1"></i> Approve
        </button>
        <button class="btn btn-outline-danger btn-sm" onclick="respondTrade('${t.id}', 'denied')">
          <i class="bi bi-x-circle me-1"></i> Deny
        </button>
      </div>`;
  }

  return `
    <div class="trade-card">
      <div class="d-flex justify-content-between align-items-start mb-2">
        <div>
          <div style="font-weight:700;font-size:15px">
            <span style="color:#1E3A5F">${escHtml(t.requester_name)}</span>
            <i class="bi bi-arrow-right mx-2 text-muted"></i>
            <span style="color:#1E3A5F">${escHtml(t.target_name)}</span>
          </div>
          <div style="font-size:12px;color:#64748B;margin-top:3px">
            ${t.requester_rank || ''} (${t.requester_shift || '?'} Shift) → ${t.target_rank || ''} (${t.target_shift || '?'} Shift)
          </div>
        </div>
        ${statusHtml}
      </div>
      <div class="row g-2" style="font-size:13px">
        <div class="col-sm-6">
          <i class="bi bi-calendar3 me-1 text-muted"></i>
          <strong>Date off:</strong> ${formatDate(t.trade_date)}
        </div>
        ${t.return_date ? `
        <div class="col-sm-6">
          <i class="bi bi-calendar-check me-1 text-muted"></i>
          <strong>Works in return:</strong> ${formatDate(t.return_date)}
        </div>` : ''}
      </div>
      ${t.notes ? `<p style="font-size:13px;color:#64748B;margin:8px 0 0;font-style:italic">${escHtml(t.notes)}</p>` : ''}
      ${t.approved_by ? `<p style="font-size:12px;color:#64748B;margin:6px 0 0">Reviewed by: ${escHtml(t.approved_by)}</p>` : ''}
      <div style="font-size:11px;color:#94A3B8;margin-top:8px">
        Submitted ${formatDate(t.created_at?.split('T')[0])}
      </div>
      ${actions}
    </div>`;
}

async function respondTrade(tradeId, status) {
  try {
    await API.updateTrade(tradeId, { status, ...userContext() });
    showSuccess(`Trade ${status}`);
    loadTrades();
  } catch (e) {
    showError(e.message);
  }
}
