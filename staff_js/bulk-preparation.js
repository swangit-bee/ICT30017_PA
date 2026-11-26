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
    const searchInput = section.querySelector('.staff-bulk-search');
    const statusFilter = section.querySelector('.staff-bulk-status-filter');
    const dateFilter = section.querySelector('.staff-bulk-date-filter');
    const sortFilter = section.querySelector('.staff-bulk-sort-filter');
    const resetButton = section.querySelector('.staff-bulk-reset');
    let allRows = [];
    let busy = false;
    let db;
    function render(rows) {
      list.replaceChildren();
      message.textContent = rows.length ? rows.length + (rows.length === 1 ? ' bulk order' : ' bulk orders') + ' · sorted by pickup date and time' : completed ? 'No completed bulk orders yet.' : 'No bulk orders match these filters.';
      for (const order of rows) {
        const card = node('article', null, 'staff-bulk-card staff-order-list-row');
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
              const currentItems = Array.isArray(order.items) ? order.items : [];
              const complete = currentItems.length > 0 && currentItems.every(entry => entry.checklist_checked === true);
              const readyButton = card.querySelector('.staff-bulk-action');
              if (readyButton && order.preparation_status === 'preparing') readyButton.disabled = !complete;
              const done = currentItems.filter(entry => entry.checklist_checked === true).length;
              const progressLabel = card.querySelector('.staff-bulk-progress > span');
              const progressFill = card.querySelector('.staff-bulk-progress-fill');
              if (progressLabel) progressLabel.textContent = currentItems.length ? done + ' / ' + currentItems.length + ' items prepared' : 'No items found';
              if (progressFill) progressFill.style.width = (currentItems.length ? Math.round(done / currentItems.length * 100) : 0) + '%';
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
        card.append(details);
        const bottom = node('div', null, 'staff-bulk-card-bottom');
        bottom.append(node('strong', statusLabels[order.preparation_status] || 'Unknown status'));
        if (completed && order.completed_at) bottom.append(node('span', 'Collected: ' + localDateTime.format(new Date(order.completed_at))));
        const itemRows = Array.isArray(order.items) ? order.items : [];
        const checkedCount = itemRows.filter(item => item.checklist_checked === true).length;
        const progress = itemRows.length ? Math.round(checkedCount / itemRows.length * 100) : 0;
        const progressWrap = node('div', null, 'staff-bulk-progress');
        progressWrap.append(node('span', itemRows.length ? checkedCount + ' / ' + itemRows.length + ' items prepared' : 'No items found'));
        const track = node('div', null, 'staff-bulk-progress-track');
        const fill = node('span', null, 'staff-bulk-progress-fill'); fill.style.width = progress + '%'; track.append(fill); progressWrap.append(track);
        card.insertBefore(progressWrap, bottom);
        const next = nextStatus[order.preparation_status];
        if (!completed && next) {
          const button = node('button', actionLabels[order.preparation_status], 'staff-bulk-action');
          button.type = 'button';
          if (next === 'ready') button.disabled = !itemRows.length || checkedCount !== itemRows.length;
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
    function applyFilters() {
      const query = (searchInput?.value || '').trim().toLowerCase();
      const status = statusFilter?.value || 'all';
      const date = dateFilter?.value || 'all';
      const sort = sortFilter?.value || 'earliest';
      const visible = allRows.filter(order => {
        const haystack = [order.request_number, order.customer_name].join(' ').toLowerCase();
        return (!query || haystack.includes(query))
          && (status === 'all' || order.preparation_status === status)
          && (date === 'all' || order.pickup_date === date);
      });
      visible.sort((a,b) => sort === 'newest'
        ? new Date(b.created_at || 0) - new Date(a.created_at || 0)
        : sort === 'latest'
          ? (String(b.pickup_date)+' '+String(b.pickup_time)).localeCompare(String(a.pickup_date)+' '+String(a.pickup_time))
          : (String(a.pickup_date)+' '+String(a.pickup_time)).localeCompare(String(b.pickup_date)+' '+String(b.pickup_time)));
      render(visible);
    }
    async function fetchOrders() {
      const { data, error } = await db.rpc('get_staff_bulk_orders_live', { p_completed: completed });
      if (error) throw error;
      allRows = Array.isArray(data) ? data : [];
      allRows.sort((a, b) => (String(a.pickup_date) + ' ' + String(a.pickup_time)).localeCompare(String(b.pickup_date) + ' ' + String(b.pickup_time)));
      if (dateFilter) {
        const selected = dateFilter.value || 'all';
        const dates = [...new Set(allRows.map(row => row.pickup_date).filter(Boolean))].sort();
        dateFilter.replaceChildren(new Option('All pickup dates','all'));
        dates.forEach(date => dateFilter.add(new Option(date,date)));
        dateFilter.value = dates.includes(selected) ? selected : 'all';
      }
      applyFilters();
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
    [searchInput,statusFilter,dateFilter,sortFilter].forEach(control => {
      control?.addEventListener('input', applyFilters);
      control?.addEventListener('change', applyFilters);
    });
    resetButton?.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (statusFilter) statusFilter.value = 'all';
      if (dateFilter) dateFilter.value = 'all';
      if (sortFilter) sortFilter.value = 'earliest';
      applyFilters();
    });
    try { if (window.supabaseAuthReady) await window.supabaseAuthReady; } catch (_) { /* RPC enforces authorization. */ }
    await refresh();
    // Poll the private RPC instead of exposing bulk orders/tokens through Realtime.
    window.setInterval(() => { if (!document.hidden) refresh(); }, 15000);
    window.addEventListener('focus', refresh);
  });
})();
