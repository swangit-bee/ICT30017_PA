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
    const section = document.querySelector('.staff-bulk-section');
    if (!section) return;
    const completed = section.dataset.bulkCompleted === 'true';
    const list = section.querySelector('.staff-bulk-list');
    const message = section.querySelector('.staff-bulk-message');
    const refreshButton = section.querySelector('.staff-bulk-refresh');
    let busy = false;
    let db;
    let allRows = [];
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
        const searchable = [order.request_number, order.customer_name, order.customer_email, order.customer_phone, itemNames].join(' ').toLowerCase();
        return (!query || searchable.includes(query)) &&
          (!status || String(order.preparation_status || '').toLowerCase() === status) &&
          (!date || String(order.pickup_date || '').slice(0, 10) === date);
      });
    }
    function renderFiltered() { render(filterRows(allRows)); }
    [searchInput, statusInput, dateInput].forEach(input => {
      if (input) input.addEventListener(input === searchInput ? 'input' : 'change', renderFiltered);
    });
    if (clearButton) clearButton.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (statusInput) statusInput.value = '';
      if (dateInput) dateInput.value = '';
      renderFiltered();
    });
    function render(rows) {
      list.replaceChildren();
      const total = allRows.length;
      if (countLabel) countLabel.textContent = rows.length + ' of ' + total + ' orders';
      message.textContent = rows.length ? rows.length + (rows.length === 1 ? ' bulk order' : ' bulk orders') :
        (total ? 'No bulk orders match these filters.' : completed ? 'No completed bulk orders yet.' : 'No approved and paid bulk orders yet.');
      const summary = section.querySelector('.staff-bulk-summary');
      if (summary) {
        const counts = { scheduled: 0, preparing: 0, ready: 0 };
        for (const row of rows) {
          const status = String(row.preparation_status || '').toLowerCase();
          if (Object.prototype.hasOwnProperty.call(counts, status)) counts[status] += 1;
        }
        summary.replaceChildren();
        for (const [key, label] of [['scheduled', 'Upcoming'], ['preparing', 'Preparing'], ['ready', 'Ready']]) {
          const tile = node('div', null, 'staff-bulk-summary-tile');
          tile.append(node('span', label), node('strong', counts[key]));
          summary.append(tile);
        }
      }
      for (const order of rows) {
        const card = node('article', null, 'staff-bulk-card');
        const top = node('div', null, 'staff-bulk-card-top');
        top.append(node('strong', order.request_number), node('span', 'Verified Paid', 'staff-bulk-paid'));
        card.append(top, node('p', order.customer_name + ' · ' + order.total_cups + ' cups', 'staff-bulk-customer'));
        const timing = completed ? '' : pickupTiming(order.pickup_date, order.pickup_time);
        const pickup = node('div', null, 'staff-bulk-pickup');
        pickup.append(node('strong', 'Pickup: ' + pickupText(order.pickup_date, order.pickup_time)));
        if (timing) pickup.append(node('span', timing, 'staff-bulk-timing' + (timing === 'Past pickup time' ? ' staff-bulk-overdue' : '')));
        card.append(pickup);
        const details = node('details', null, 'staff-bulk-details');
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
        card.append(details, progress);
        const bottom = node('div', null, 'staff-bulk-card-bottom');
        bottom.append(node('strong', statusLabels[order.preparation_status] || 'Unknown status'));
        if (completed && order.completed_at) bottom.append(node('span', 'Collected: ' + localDateTime.format(new Date(order.completed_at))));
        const next = nextStatus[order.preparation_status];
        if (!completed && next) {
          const button = node('button', actionLabels[order.preparation_status], 'staff-bulk-action');
          button.type = 'button';
          button.addEventListener('click', async () => {
            if (busy) return;
            busy = true;
            button.disabled = true;
            refreshButton.disabled = true;
            try {
              const { error } = await db.rpc('set_staff_bulk_order_status', { p_request_number: order.request_number, p_expected_status: order.preparation_status, p_status: next });
              if (error) throw error;
              await fetchOrders();
            } catch (error) {
              // Clear stale controls and reload the authoritative state.
              list.replaceChildren();
              message.textContent = 'Unable to update bulk order: ' + (error.message || 'Please refresh and retry.');
            } finally {
              busy = false;
              refreshButton.disabled = false;
              button.disabled = false;
            }
          });
          bottom.append(button);
        }
        card.append(bottom);
        list.append(card);
      }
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
