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
    const pageSize = 10;
    const searchInput = section.querySelector('.bulk-order-search');
    const dateRangeInput = section.querySelector('.bulk-order-date-range');
    const clearButton = section.querySelector('.bulk-order-clear');
    const countLabel = section.querySelector('.bulk-order-count');
    function filterRows(rows) {
      const query = String(searchInput?.value || '').trim().toLowerCase();
      const dateRange = String(dateRangeInput?.value || 'all');
      const dateKey = value => {
        if (!value) return '';
        const parts = Object.fromEntries(partsFormat.formatToParts(new Date(value)).map(part => [part.type, part.value]));
        return parts.year + '-' + parts.month + '-' + parts.day;
      };
      const today = dateKey(new Date());
      const yesterdayDate = new Date();
      yesterdayDate.setDate(yesterdayDate.getDate() - 1);
      const yesterday = dateKey(yesterdayDate);
      const now = new Date();
      const todayParts = Object.fromEntries(partsFormat.formatToParts(now).map(part => [part.type, part.value]));
      const todayStart = new Date(Number(todayParts.year), Number(todayParts.month) - 1, Number(todayParts.day));
      const weekStart = new Date(todayStart);
      const day = weekStart.getDay();
      weekStart.setDate(weekStart.getDate() - (day === 0 ? 6 : day - 1));
      return rows.filter(order => {
        const itemNames = (Array.isArray(order.items) ? order.items : []).map(item => itemText(item)).join(' ');
        const searchable = [order.request_number, order.queue_number, order.customer_name, order.customer_email, order.customer_phone, itemNames].join(' ').toLowerCase();
        const completedDate = dateKey(order.completed_at);
        const completedDateValue = order.completed_at ? new Date(order.completed_at) : null;
        const matchesDate = dateRange === 'all' ||
          (dateRange === 'today' && completedDate === today) ||
          (dateRange === 'yesterday' && completedDate === yesterday) ||
          (dateRange === 'week' && completedDateValue && completedDateValue >= weekStart && completedDateValue <= now);
        return (!query || searchable.includes(query)) && matchesDate;
      });
    }
    function renderFiltered(resetPage = false) { if (resetPage) currentPage = 1; render(filterRows(allRows)); }
    [searchInput, dateRangeInput].forEach(input => {
      if (input) input.addEventListener(input === searchInput ? 'input' : 'change', () => renderFiltered(true));
    });
    if (clearButton) clearButton.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (dateRangeInput) dateRangeInput.value = 'all';
      renderFiltered(true);
    });
    function render(rows) {
      const previousPagination = list.nextElementSibling;
      if (previousPagination && previousPagination.classList.contains('staff-bulk-pagination')) {
        previousPagination.remove();
      }
      list.replaceChildren();
      const total = allRows.length;
      const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
      currentPage = Math.min(currentPage, pageCount);
      const startIndex = (currentPage - 1) * pageSize;
      const pageRows = rows.slice(startIndex, startIndex + pageSize);
      if (countLabel) countLabel.textContent = completed
        ? 'Total completed bulk orders: ' + total
        : rows.length + ' of ' + total + ' orders';
      message.textContent = completed && rows.length ? '' : rows.length ? rows.length + (rows.length === 1 ? ' bulk order' : ' bulk orders') :
        (total ? 'No bulk orders match these filters.' : completed ? 'No completed bulk orders yet.' : 'No approved and paid bulk orders yet.');

      // Use the same semantic table structure as Scheduled Orders so the
      // browser keeps every heading and body cell on the exact same column grid.
      const table = node('table', null, 'staff-bulk-table');
      const colgroup = node('colgroup');
      ['18%','16%','28%','18%','10%','10%'].forEach(width => {
        const col = node('col');
        col.style.width = width;
        colgroup.append(col);
      });
      table.append(colgroup);
      const thead = node('thead');
      const tableHeader = node('tr');
      ['Order ID', 'Customer', 'Items', 'Scheduled Time', 'Status', 'Action'].forEach(label => {
        tableHeader.append(node('th', label));
      });
      thead.append(tableHeader);
      const tbody = node('tbody');
      table.append(thead, tbody);

      async function changeStatus(order, next, modal, button) {
        if (busy) return;
        const promptText = next === 'ready'
          ? 'Mark this bulk order as Ready? The customer will receive a WhatsApp notification.'
          : next === 'completed'
            ? 'Confirm that this bulk order has been collected?'
            : 'Start preparation for this bulk order?';
        if (!window.confirm(promptText)) return;
        busy = true;
        button.disabled = true;
        if (refreshButton) refreshButton.disabled = true;
        try {
          const { error } = await db.rpc('set_staff_bulk_order_status', {
            p_request_number: order.request_number,
            p_expected_status: order.preparation_status,
            p_status: next
          });
          if (error) throw error;

          let notificationNotice = '';
          if (next === 'ready') {
            message.textContent = 'Order marked Ready. Sending WhatsApp notification to the customer...';
            try {
              const { data: sessionData, error: sessionError } = await db.auth.getSession();
              if (sessionError) throw sessionError;
              const accessToken = sessionData?.session?.access_token;
              if (!accessToken) throw new Error('Staff session expired. Please sign in again.');
              const apiBaseUrl = getStaffOrderManagementApiBaseUrl();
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
          else if (next === 'preparing') message.textContent = 'Bulk order preparation started.';
          else if (next === 'completed') message.textContent = 'Bulk order marked as collected.';
          const updated = allRows.find(row => row.request_number === order.request_number);
          if (updated && !completed) openDetails(updated);
          else if (modal && modal.isConnected) modal.remove();
        } catch (error) {
          message.textContent = 'Unable to update bulk order: ' + (error.message || 'Please refresh and try again.');
          button.disabled = false;
        } finally {
          busy = false;
          if (refreshButton) refreshButton.disabled = false;
        }
      }

      function openDetails(order) {
        const existing = document.querySelector('.staff-bulk-modal-backdrop');
        if (existing) existing.remove();
        const backdrop = node('div', null, 'staff-bulk-modal-backdrop');
        const modal = node('section', null, 'staff-bulk-modal staff-bulk-asap-style');
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', 'Bulk order details');

        const header = node('div', null, 'staff-bulk-asap-header');
        const title = node('h3', 'Bulk Order Details');
        const close = node('button', '×', 'staff-bulk-asap-close');
        close.type = 'button';
        close.setAttribute('aria-label', 'Close order details');
        close.addEventListener('click', () => backdrop.remove());
        header.append(title, close);
        modal.append(header);

        const details = node('div', null, 'staff-bulk-asap-content');
        const hero = node('section', null, 'staff-detail-hero');
        const heroTop = node('div', null, 'staff-detail-hero-top');
        const identity = node('div');
        identity.append(node('div', 'ORDER REFERENCE', 'staff-detail-eyebrow'));
        identity.append(node('div', '#' + order.request_number, 'staff-detail-order-number'));
        heroTop.append(identity, node('span', statusLabels[order.preparation_status] || 'Unknown', 'staff-detail-status staff-status-' + order.preparation_status));
        hero.append(heroTop);
        const queue = node('div', null, 'staff-detail-queue');
        queue.append(node('span', 'QUEUE NUMBER', 'staff-detail-queue-label'));
        queue.append(node('strong', order.queue_number || 'Pending'));
        hero.append(queue);
        const heroBottom = node('div', null, 'staff-detail-hero-bottom');
        heroBottom.append(node('span', 'Verified Paid', 'staff-detail-payment is-paid'));
        heroBottom.append(node('span', 'Scheduled bulk pickup'));
        hero.append(heroBottom);
        details.append(hero);

        const customer = node('section', null, 'staff-detail-section');
        customer.append(node('h4', 'Customer information', 'staff-bulk-asap-section-title'));
        customer.append(node('div', order.customer_name || 'Customer name unavailable', 'staff-detail-customer-name'));
        const contactGrid = node('div', null, 'staff-detail-contact-grid');
        const email = node('div', null, 'staff-detail-info-cell');
        email.append(node('span', 'Email'));
        email.append(node('strong', order.customer_email || 'Not provided'));
        const phone = node('div', null, 'staff-detail-info-cell');
        phone.append(node('span', 'Phone'));
        phone.append(node('strong', order.customer_phone || 'Not provided'));
        contactGrid.append(email, phone);
        customer.append(contactGrid);
        details.append(customer);

        const pickup = node('section', null, 'staff-detail-section');
        pickup.append(node('h4', 'Pickup information', 'staff-bulk-asap-section-title'));
        const pickupRow = node('div', null, 'staff-detail-pickup-row');
        pickupRow.append(node('span', 'Pickup date and time'));
        pickupRow.append(node('strong', pickupText(order.pickup_date, order.pickup_time)));
        pickup.append(pickupRow);
        const quantityRow = node('div', null, 'staff-detail-pickup-row');
        quantityRow.append(node('span', 'Total quantity'));
        quantityRow.append(node('strong', (order.total_cups ?? '-') + ' cups'));
        pickup.append(quantityRow);
        details.append(pickup);

        const itemsBlock = node('section', null, 'staff-detail-section staff-detail-items-section staff-bulk-asap-checklist');
        const itemHeading = node('div', null, 'staff-detail-section-heading');
        itemHeading.append(node('h4', 'Drink items & preparation checklist'));
        const itemRows = Array.isArray(order.items) ? order.items : [];
        itemHeading.append(node('span', itemRows.length + ' item type(s)', 'staff-detail-items-count'));
        itemsBlock.append(itemHeading);

        const progress = node('div', null, 'staff-bulk-progress');
        const progressLabel = node('div', '', 'staff-bulk-progress-label');
        const progressTrack = node('div', null, 'staff-bulk-progress-track');
        const progressFill = node('span', null, 'staff-bulk-progress-fill');
        progressTrack.append(progressFill);
        function updateProgress() {
          const checked = itemRows.filter(item => item.checklist_checked === true).length;
          progressLabel.textContent = checked + ' of ' + itemRows.length + ' item types checked';
          progressFill.style.width = (itemRows.length ? Math.round(checked / itemRows.length * 100) : 0) + '%';
        }
        updateProgress();
        const items = node('div', null, 'staff-detail-items-list');
        itemRows.forEach(item => {
          const line = node('label', null, 'staff-detail-item staff-bulk-asap-item');
          const main = node('div', null, 'staff-detail-item-main');
          const checkbox = node('input');
          checkbox.type = 'checkbox';
          checkbox.checked = item.checklist_checked === true;
          checkbox.disabled = completed || order.preparation_status === 'ready' || !item.id;
          const copy = node('div', null, 'staff-detail-item-copy');
          copy.append(node('div', item.name || 'Drink item', 'staff-detail-item-name'));
          const options = itemText(item).replace(String(item.quantity) + ' × ' + String(item.name), '').replace(/^\s*[—-]\s*/, '');
          if (options) copy.append(node('div', options, 'staff-detail-item-modifiers'));
          main.append(checkbox, copy);
          line.append(main, node('span', '×' + item.quantity, 'staff-detail-item-qty'));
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
              updateProgress();
            } catch (error) {
              checkbox.checked = !checkbox.checked;
              message.textContent = 'Unable to save checklist item: ' + (error.message || 'Please refresh and retry.');
            } finally {
              checkbox.disabled = completed || order.preparation_status === 'ready' || !item.id;
            }
          });
          items.append(line);
        });
        if (!itemRows.length) items.append(node('p', 'No drink items found for this order.', 'staff-detail-empty'));
        itemsBlock.append(items, progress);
        details.append(itemsBlock);
        modal.append(details);

        const footer = node('div', null, 'staff-bulk-modal-footer staff-bulk-asap-footer');
        if (completed) {
          if (order.completed_at) footer.append(node('span', 'Collected: ' + localDateTime.format(new Date(order.completed_at)), 'staff-bulk-completed-note'));
        } else {
          const next = nextStatus[order.preparation_status];
          if (next) {
            const action = node('button', actionLabels[order.preparation_status], 'staff-bulk-action');
            action.type = 'button';
            action.addEventListener('click', () => changeStatus(order, next, backdrop, action));
            footer.append(action);
          }
        }
        const cancel = node('button', 'Close', 'staff-bulk-modal-cancel');
        cancel.type = 'button';
        cancel.addEventListener('click', () => backdrop.remove());
        footer.append(cancel);
        modal.append(footer);
        backdrop.append(modal);
        backdrop.addEventListener('click', event => { if (event.target === backdrop) backdrop.remove(); });
        document.body.append(backdrop);
        close.focus();
      }

      for (const order of pageRows) {
        const row = node('tr', null, 'staff-bulk-table-row');

        const orderCell = node('td', null, 'staff-bulk-order-cell');
        orderCell.append(node('strong', '#' + order.request_number));
        orderCell.append(node('span', order.queue_number || 'Queue pending', 'staff-bulk-queue-number'));

        const customerCell = node('td', null, 'staff-bulk-customer-cell');
        customerCell.append(node('strong', order.customer_name || 'Customer'));
        customerCell.append(node('span', (order.total_cups ?? '-') + ' cups', 'staff-bulk-muted'));

        const itemsCell = node('td', null, 'staff-bulk-items-cell');
        const orderItems = Array.isArray(order.items) ? order.items : [];
        const itemSummary = orderItems.map(item => {
          const options = item.options || {};
          const modifiers = [options.temperature, options.milk, ...(Array.isArray(options.addons) ? options.addons : [])].filter(Boolean);
          return String(item.quantity) + ' × ' + item.name + (modifiers.length ? ' — ' + modifiers.join(', ') : '');
        }).join('; ');
        itemsCell.append(node('strong', itemSummary || 'Items not available'));

        const pickupCell = node('td', null, 'staff-bulk-pickup-cell');
        pickupCell.append(node('strong', pickupText(order.pickup_date, order.pickup_time)));
        pickupCell.append(node('span', 'Scheduled pickup', 'staff-bulk-muted'));

        const statusCell = node('td', null, 'staff-bulk-status-cell');
        statusCell.append(node('span', statusLabels[order.preparation_status] || 'Unknown', 'staff-bulk-status'));

        const actionCell = node('td', null, 'staff-bulk-action-cell');
        const view = node('button', 'View Details', 'staff-bulk-view-button');
        view.type = 'button';
        view.addEventListener('click', () => openDetails(order));
        view.setAttribute('aria-label', 'View details for bulk order ' + order.request_number);
        actionCell.append(view);

        row.append(orderCell, customerCell, itemsCell, pickupCell, statusCell, actionCell);
        tbody.append(row);
      }
      list.append(table);

      const pagination = node('div', null, 'staff-order-pagination');
      const summary = node('span', rows.length ? 'Showing ' + (startIndex + 1) + '–' + Math.min(startIndex + pageSize, rows.length) + ' of ' + rows.length + ' orders' : 'Showing 0 orders', 'staff-order-pagination-summary');
      const controls = node('div', null, 'staff-order-pagination-controls');
      const previous = node('button', 'Previous'); previous.type = 'button'; previous.disabled = currentPage <= 1;
      previous.addEventListener('click', () => { currentPage--; render(filterRows(allRows)); });
      const page = node('span', 'Page ' + currentPage + ' of ' + pageCount);
      const next = node('button', 'Next'); next.type = 'button'; next.disabled = currentPage >= pageCount;
      next.addEventListener('click', () => { currentPage++; render(filterRows(allRows)); });
      controls.append(previous, page, next);
      pagination.classList.add('staff-bulk-pagination');
      pagination.append(summary, controls);
      list.insertAdjacentElement('afterend', pagination);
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
      if (refreshButton) refreshButton.disabled = true;
      try {
        db = client();
        if (!db) throw new Error('Supabase connection unavailable.');
        await fetchOrders();
      } catch (error) {
        list.replaceChildren();
        message.textContent = 'Unable to load bulk orders: ' + (error.message || 'Please refresh and try again.');
      } finally {
        busy = false;
        if (refreshButton) refreshButton.disabled = false;
      }
    }
    if (refreshButton) refreshButton.addEventListener('click', refresh);
    // Do not let a stalled auth-ready promise leave the panel on "Loading" forever.
    // The secured RPC remains the authority for staff authorization.
    try {
      if (window.supabaseAuthReady) {
        await Promise.race([
          window.supabaseAuthReady,
          new Promise(resolve => window.setTimeout(resolve, 5000))
        ]);
      }
    } catch (authWaitError) {
      console.warn('[Bulk Orders] Auth readiness wait failed; trying the secured RPC:', authWaitError);
    }
    await refresh();
    // Poll the private RPC instead of exposing bulk orders/tokens through Realtime.
    window.setInterval(() => { if (!document.hidden) refresh(); }, 15000);
    window.addEventListener('focus', refresh);
  });
})();
