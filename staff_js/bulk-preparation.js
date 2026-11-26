/* Bulk-only staff preparation. Never changes individual-order state or timers. */
(() => {
  'use strict';
  const statusLabels = { scheduled: 'Scheduled', preparing: 'Preparing', ready: 'Ready for Pickup', completed: 'Completed' };
  const nextStatus = { scheduled: 'preparing', preparing: 'ready', ready: 'completed' };
  const actionLabels = { scheduled: 'Start Preparation', preparing: 'Mark Ready', ready: 'Mark Collected' };
  const localDateTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuching', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  const partsFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuching', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function pickupTiming(date, time) {
    const parts = Object.fromEntries(partsFormat.formatToParts(new Date()).map(p => [p.type, p.value]));
    const today = parts.year + '-' + parts.month + '-' + parts.day;
    if (!date || !time) return '';
    if (date < today || (date === today && time.slice(0,5) < parts.hour + ':' + parts.minute)) return 'Past pickup time';
    return date === today ? 'Today' : 'Upcoming';
  }
  function pickupText(date, time) {
    const value = new Date(date + 'T' + time + '+08:00');
    return Number.isNaN(value.getTime()) ? date + ' ' + time : localDateTime.format(value);
  }
  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = String(text);
    if (className) el.className = className;
    return el;
  }
  function itemText(item) {
    const o = item.options || {};
    const details = [o.temperature, o.milk, ...(Array.isArray(o.addons) ? o.addons : []), o.notes ? 'Note: ' + o.notes : ''].filter(Boolean);
    return String(item.quantity) + ' × ' + item.name + (details.length ? ' — ' + details.join(', ') : '');
  }
  function client() {
    if (window.supabaseClient && typeof window.supabaseClient.rpc === 'function') return window.supabaseClient;
    if (window.supabase && typeof window.supabase.rpc === 'function') return window.supabase;
    return null;
  }
  document.addEventListener('DOMContentLoaded', async () => {
    const section = document.getElementById('staffBulkOrders');
    if (!section) return;
    const completed = section.dataset.bulkCompleted === 'true';
    const list = section.querySelector('.staff-bulk-list');
    const message = section.querySelector('.staff-bulk-message');
    const refreshButton = section.querySelector('.staff-bulk-refresh');
    let busy = false;
    let db;
    let allRows = [];
    let currentPage = 1;
    const pageSize = 3;
    const searchInput = section.querySelector('.bulk-order-search');
    const statusInput = section.querySelector('.bulk-order-status');
    const dateInput = section.querySelector('.bulk-order-date');
    const clearButton = section.querySelector('.bulk-order-clear');
    const countLabel = section.querySelector('.bulk-order-count');
    function filterRows(rows) {
      const query = String(searchInput?.value || '').trim().toLowerCase();
      const status = String(statusInput?.value || '').toLowerCase();
      const date = String(dateInput?.value || '');
      return rows.filter(order => {
        const itemNames = (Array.isArray(order.items) ? order.items : []).map(item => itemText(item)).join(' ');
        const searchable = [order.request_number, order.queue_number, order.customer_name, order.customer_email, order.customer_phone, itemNames].join(' ').toLowerCase();
        return (!query || searchable.includes(query)) &&
          (!status || String(order.preparation_status || '').toLowerCase() === status) &&
          (!date || String(order.pickup_date || '').slice(0, 10) === date);
      });
    }
    function renderFiltered(resetPage = false) { if (resetPage) currentPage = 1; render(filterRows(allRows)); }
    [searchInput, statusInput, dateInput].forEach(input => {
      if (input) input.addEventListener(input === searchInput ? 'input' : 'change', () => renderFiltered(true));
    });
    if (clearButton) clearButton.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (statusInput) statusInput.value = '';
      if (dateInput) dateInput.value = '';
      renderFiltered(true);
    });
    function render(rows) {
      list.replaceChildren();
      const total = allRows.length;
      const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
      currentPage = Math.min(currentPage, pageCount);
      const startIndex = (currentPage - 1) * pageSize;
      const pageRows = rows.slice(startIndex, startIndex + pageSize);
      if (countLabel) countLabel.textContent = rows.length + ' of ' + total + ' orders';
      message.textContent = rows.length ? rows.length + (rows.length === 1 ? ' bulk order' : ' bulk orders') :
        (total ? 'No bulk orders match these filters.' : completed ? 'No completed bulk orders yet.' : 'No approved and paid bulk orders yet.');
      const wrap = node('div', null, 'staff-bulk-cards');
      for (const order of pageRows) {
        const card = node('article', null, 'staff-bulk-card');
        const top = node('div', null, 'staff-bulk-card-top');
        const identity = node('div', null, 'staff-bulk-card-identity');
        identity.append(node('span', 'BULK ORDER', 'staff-bulk-eyebrow'));
        identity.append(node('strong', '#' + order.request_number, 'staff-bulk-reference'));
        const queue = node('div', null, 'staff-bulk-queue');
        queue.append(node('span', 'QUEUE NUMBER', 'staff-bulk-eyebrow'));
        queue.append(node('strong', order.queue_number || 'Assigning…'));
        const paid = node('span', 'Verified Paid', 'staff-bulk-paid');
        top.append(identity, queue, paid);
        card.append(top);

        const info = node('div', null, 'staff-bulk-info-grid');
        const customer = node('div', null, 'staff-bulk-info-block');
        customer.append(node('span', 'CUSTOMER', 'staff-bulk-eyebrow'));
        customer.append(node('strong', order.customer_name || 'Customer'));
        customer.append(node('span', (order.total_cups ?? '-') + ' cups total', 'staff-bulk-muted'));
        const pickup = node('div', null, 'staff-bulk-info-block');
        pickup.append(node('span', 'SCHEDULED PICKUP', 'staff-bulk-eyebrow'));
        pickup.append(node('strong', pickupText(order.pickup_date, order.pickup_time)));
        const timing = completed ? '' : pickupTiming(order.pickup_date, order.pickup_time);
        if (timing) pickup.append(node('span', timing, 'staff-bulk-timing' + (timing === 'Past pickup time' ? ' staff-bulk-overdue' : '')));
        const state = node('div', null, 'staff-bulk-info-block');
        state.append(node('span', 'PREPARATION STATUS', 'staff-bulk-eyebrow'));
        state.append(node('span', statusLabels[order.preparation_status] || 'Unknown status', 'staff-bulk-status'));
        info.append(customer, pickup, state);
        card.append(info);

        const itemsBlock = node('div', null, 'staff-bulk-items-block');
        const itemsHeading = node('div', 'DRINK ITEMS & PREPARATION CHECKLIST', 'staff-bulk-eyebrow');
        const details = node('details', null, 'staff-bulk-details');
        details.open = true;
        details.append(node('summary', 'View drink items and options'));
        const items = node('ul');
        for (const item of Array.isArray(order.items) ? order.items : []) {
          const line = node('li', null, 'staff-bulk-checklist-item');
          const checkbox = node('input');
          checkbox.type = 'checkbox';
          checkbox.checked = item.checklist_checked === true;
          checkbox.disabled = completed || busy || order.preparation_status === 'ready' || !item.id;
          checkbox.setAttribute('aria-label', 'Mark ' + item.name + ' preparation complete');
          const label = node('span', itemText(item));
          checkbox.addEventListener('change', async () => {
            checkbox.disabled = true;
            try {
              const { error } = await db.rpc('set_staff_bulk_item_checked', {
                p_request_number: order.request_number,
                p_bulk_order_item_id: item.id,
                p_is_checked: checkbox.checked
              });
              if (error) throw error;
              item.checklist_checked = checkbox.checked;
              label.classList.toggle('is-checked', checkbox.checked);
              const checked = (order.items || []).filter(entry => entry.checklist_checked === true).length;
              progressLabel.textContent = checked + ' of ' + (order.items || []).length + ' item types checked';
              progressFill.style.width = ((order.items || []).length ? Math.round(checked / order.items.length * 100) : 0) + '%';
            } catch (error) {
              checkbox.checked = !checkbox.checked;
              message.textContent = 'Unable to save checklist item: ' + (error.message || 'Please refresh and retry.');
            } finally {
              checkbox.disabled = completed || order.preparation_status === 'ready';
            }
          });
          label.classList.toggle('is-checked', checkbox.checked);
          line.append(checkbox, label);
          items.append(line);
        }
        details.append(items);
        const itemRows = Array.isArray(order.items) ? order.items : [];
        const checkedCount = itemRows.filter(item => item.checklist_checked === true).length;
        const progress = node('div', null, 'staff-bulk-progress');
        const progressLabel = node('div', checkedCount + ' of ' + itemRows.length + ' item types checked', 'staff-bulk-progress-label');
        const progressTrack = node('div', null, 'staff-bulk-progress-track');
        const progressFill = node('span', null, 'staff-bulk-progress-fill');
        progressFill.style.width = (itemRows.length ? Math.round(checkedCount / itemRows.length * 100) : 0) + '%';
        progressTrack.append(progressFill);
        progress.append(progressLabel, progressTrack);
        itemsBlock.append(itemsHeading, details, progress);
        card.append(itemsBlock);

        const footer = node('div', null, 'staff-bulk-card-footer');
        if (completed && order.completed_at) {
          footer.append(node('span', 'Collected: ' + localDateTime.format(new Date(order.completed_at)), 'staff-bulk-completed-note'));
        } else {
          const next = nextStatus[order.preparation_status];
          if (next) {
            const action = node('button', actionLabels[order.preparation_status], 'staff-bulk-action');
            action.type = 'button';
            action.addEventListener('click', async () => {
              if (busy) return;
              busy = true;
              action.disabled = true;
              refreshButton.disabled = true;
              try {
                const { error } = await db.rpc('set_staff_bulk_order_status', {
                  p_request_number: order.request_number,
                  p_expected_status: order.preparation_status,
                  p_status: next
                });
                if (error) throw error;
                let notificationNotice = '';
                if (next === 'ready') {
                  try {
                    const { data: sessionData, error: sessionError } = await db.auth.getSession();
                    if (sessionError) throw sessionError;
                    const accessToken = sessionData?.session?.access_token;
                    if (!accessToken) throw new Error('Staff session expired. Please sign in again.');
                    const apiMeta = document.querySelector('meta[name="admin-api-url"]');
                    const apiBaseUrl = (apiMeta?.content || 'http://127.0.0.1:8787').replace(/\/$/, '');
                    const response = await fetch(apiBaseUrl + '/admin-api/notifications/bulk-order-ready', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + accessToken },
                      body: JSON.stringify({ requestNumber: order.request_number })
                    });
                    const result = await response.json().catch(() => ({}));
                    if (!response.ok) throw new Error(result.error || 'WhatsApp notification failed.');
                    notificationNotice = 'Bulk order marked Ready. WhatsApp notification sent.';
                  } catch (notificationError) {
                    notificationNotice = 'Bulk order marked Ready, but WhatsApp notification failed: ' +
                      (notificationError.message || 'Please check the Admin API and Twilio.');
                  }
                }
                await fetchOrders();
                if (notificationNotice) message.textContent = notificationNotice;
              } catch (error) {
                list.replaceChildren();
                message.textContent = 'Unable to update bulk order: ' + (error.message || 'Please refresh and retry.');
              } finally {
                busy = false;
                refreshButton.disabled = false;
                action.disabled = false;
              }
            });
            footer.append(action);
          }
        }
        card.append(footer);
        wrap.append(card);
      }
      list.append(wrap);
      const pagination = node('div', null, 'staff-order-pagination');
      const summary = node('span', rows.length ? 'Showing ' + (startIndex + 1) + '–' + Math.min(startIndex + pageSize, rows.length) + ' of ' + rows.length + ' orders' : 'Showing 0 orders', 'staff-order-pagination-summary');
      const controls = node('div', null, 'staff-order-pagination-controls');
      const previous = node('button', 'Previous'); previous.type = 'button'; previous.disabled = currentPage <= 1;
      previous.addEventListener('click', () => { currentPage--; render(filterRows(allRows)); });
      const page = node('span', 'Page ' + currentPage + ' of ' + pageCount);
      const next = node('button', 'Next'); next.type = 'button'; next.disabled = currentPage >= pageCount;
      next.addEventListener('click', () => { currentPage++; render(filterRows(allRows)); });
      controls.append(previous, page, next); pagination.append(summary, controls); list.append(pagination);
    }
    async function fetchOrders() {
      const { data, error } = await db.rpc('get_staff_bulk_orders_live', { p_completed: completed });
      if (error) throw error;
      // The secured RPC already returns only approved orders with verified successful payment.
      // Keep every eligible pickup date visible so staff can plan bulk production in advance.
      const visible = Array.isArray(data) ? data : [];
      visible.sort((a, b) => (String(a.pickup_date) + ' ' + String(a.pickup_time)).localeCompare(String(b.pickup_date) + ' ' + String(b.pickup_time)));
      allRows = visible;
      renderFiltered();
    }
    async function refresh() {
      if (busy) return;
      busy = true;
      refreshButton.disabled = true;
      try {
        db = client();
        if (!db) throw new Error('Supabase connection unavailable.');
        await fetchOrders();
      } catch (error) {
        list.replaceChildren();
        message.textContent = 'Unable to load bulk orders: ' + (error.message || 'Please refresh and try again.');
      } finally {
        busy = false;
        refreshButton.disabled = false;
      }
    }
    refreshButton.addEventListener('click', refresh);
    try { if (window.supabaseAuthReady) await window.supabaseAuthReady; } catch (_) { /* RPC enforces authorization. */ }
    await refresh();
    // Poll the private RPC instead of exposing bulk orders/tokens through Realtime.
    window.setInterval(() => { if (!document.hidden) refresh(); }, 15000);
    window.addEventListener('focus', refresh);
  });
})();
