const FINANCE_CATEGORIES = ['Utilities', 'Rent', 'Staff Wages', 'Packaging', 'Marketing', 'Maintenance', 'Other'];
let currentExpenseRows = [];
const financeClient = () => window.supabaseClient || window.supabase;
const rm = value => 'RM ' + Number(value || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const kuchingToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuching', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function financeRange() {
  return {
    start: document.getElementById('finance-start').value,
    end: document.getElementById('finance-end').value
  };
}

function financeError(message) {
  const element = document.getElementById('finance-error');
  element.textContent = message || '';
  element.hidden = !message;
}

async function financeRpc(name, args = {}) {
  const client = financeClient();
  if (!client) throw new Error('Supabase client is unavailable.');
  const { data, error } = await client.rpc(name, args);
  if (error) {
    console.error('[P&L] RPC failed:', { name, code: error.code, message: error.message, details: error.details, hint: error.hint });
    if (error.code === 'PGRST202') {
      throw new Error('Supabase cannot find ' + name + '. Apply sql/estimated_profit_loss_phase2_migration.sql in the Supabase SQL Editor, then run NOTIFY pgrst, \'reload schema\';. Original error: ' + error.message);
    }
    throw error;
  }
  return data;
}

function validateFinanceRange() {
  const { start, end } = financeRange();
  if (!start || !end || start > end) throw new Error('Choose a valid start and end date.');
  if (end > kuchingToday()) throw new Error('Future dates are not available for financial reports.');
  return { start, end };
}

async function loadFinanceReport() {
  financeError('');
  let range;
  try {
    range = validateFinanceRange();
    const [report, expenses, breakdown] = await Promise.all([
      financeRpc('finance_get_report', { p_start: range.start, p_end: range.end }),
      financeRpc('finance_list_expenses', { p_start: range.start, p_end: range.end }),
      financeRpc('finance_get_expense_breakdown', { p_start: range.start, p_end: range.end })
    ]);

    document.getElementById('pl-revenue').textContent = rm(report.completed_order_value);
    document.getElementById('pl-cogs').textContent = rm(report.cogs);
    document.getElementById('pl-gross').textContent = report.gross_profit == null ? 'Incomplete' : rm(report.gross_profit);
    document.getElementById('pl-expenses').textContent = rm(report.operating_expenses);
    document.getElementById('pl-net').textContent = report.net_profit == null ? 'Incomplete' : rm(report.net_profit);

    const coverage = Number(report.cost_coverage_percent || 0);
    document.getElementById('pl-coverage').textContent = coverage.toFixed(1) + '%';
    document.getElementById('pl-coverage-bar').style.width = Math.max(0, Math.min(100, coverage)) + '%';
    document.getElementById('pl-coverage-detail').textContent =
      Number(report.costed_item_count || 0) + ' of ' + Number(report.item_count || 0)
      + ' completed-order line items have complete recorded costs; '
      + Number(report.missing_cost_count || 0) + ' are missing costs.';

    renderExpenses(expenses || []);
    renderExpenseBreakdown(breakdown || []);
  } catch (error) {
    financeError(error.message || 'Unable to load financial data.');
  }
}

function renderExpenses(rows) {
  currentExpenseRows = Array.isArray(rows) ? rows : [];
  const body = document.getElementById('expenses-body');
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="5">No operating expenses for this period.</td></tr>';
    return;
  }
  body.innerHTML = rows.map(row => `
    <tr>
      <td>${esc(row.expense_date)}</td>
      <td>${row.category === 'Ingredients' ? 'Ingredients (not included in operating expenses)' : esc(row.category)}</td>
      <td>${esc(row.description)}</td>
      <td>${rm(row.amount)}</td>
      <td>
        <div class="finance-row-actions">
          <button class="finance-edit" data-edit-expense="${Number(row.id)}" aria-label="Edit expense"><i class="fas fa-pen"></i></button>
          <button class="finance-delete" data-delete-expense="${Number(row.id)}" aria-label="Delete expense"><i class="fas fa-trash"></i></button>
        </div>
      </td>
    </tr>
  `).join('');
}

function renderExpenseBreakdown(rows) {
  const body = document.getElementById('expense-breakdown-body');
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="3">No operating expenses for this period.</td></tr>';
    return;
  }
  body.innerHTML = rows.map(row => `
    <tr><td>${esc(row.category)}</td><td>${Number(row.expense_count || 0)}</td><td>${rm(row.amount)}</td></tr>
  `).join('');
}

async function loadMenuCosts() {
  const body = document.getElementById('menu-costs-body');
  try {
    const rows = await financeRpc('finance_get_menu_costs');
    if (!rows?.length) {
      body.innerHTML = '';
      document.getElementById('menu-costs-empty').hidden = false;
      return;
    }
    document.getElementById('menu-costs-empty').hidden = true;
    body.innerHTML = rows.map(row => `
      <tr>
        <td>${esc(row.item_name)}</td>
        <td>${esc(row.category)}</td>
        <td>${rm(row.selling_price)}</td>
        <td><input class="form-input finance-cost-input" type="number" min="0" step="0.01"
          value="${row.cost_price == null ? '' : Number(row.cost_price).toFixed(2)}"
          data-cost-input="${esc(row.menu_item_id)}" aria-label="Unit cost for ${esc(row.item_name)}"></td>
        <td><button class="btn btn-secondary btn-sm" data-save-cost="${esc(row.menu_item_id)}">Save</button></td>
      </tr>
    `).join('');
  } catch (error) {
    body.innerHTML = '<tr><td colspan="5">Unable to load menu costs: ' + esc(error.message) + '</td></tr>';
  }
}

function openExpenseModal(open) {
  const modal = document.getElementById('expense-modal');
  modal.classList.toggle('open', open);
  modal.setAttribute('aria-hidden', String(!open));
}

function resetExpenseForm() {
  document.getElementById('expense-form').reset();
  document.getElementById('expense-id').value = '';
  document.getElementById('expense-modal-title').textContent = 'Add operating expense';
}

function openNewExpense() {
  resetExpenseForm();
  const { end } = financeRange();
  document.getElementById('expense-date').value = end || kuchingToday();
  openExpenseModal(true);
}

async function openEditExpense(id) {
  try {
    const expense = currentExpenseRows.find(row => Number(row.id) === id);
    if (!expense) throw new Error('Expense not found.');
    document.getElementById('expense-id').value = String(expense.id);
    document.getElementById('expense-date').value = expense.expense_date;
    document.getElementById('expense-category').value = expense.category;
    document.getElementById('expense-description').value = expense.description;
    document.getElementById('expense-amount').value = Number(expense.amount).toFixed(2);
    document.getElementById('expense-modal-title').textContent = 'Edit operating expense';
    openExpenseModal(true);
  } catch (error) {
    financeError(error.message);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('profit-loss');
  if (typeof setHeaderDate === 'function') setHeaderDate();

  const today = kuchingToday();
  document.getElementById('finance-start').value = today.slice(0, 8) + '01';
  document.getElementById('finance-end').value = today;

  if (window.supabaseAuthReady) await window.supabaseAuthReady;
  const client = financeClient();
  if (!client) {
    financeError('Supabase client is unavailable.');
    return;
  }
  const { data: { session } } = await client.auth.getSession();
  if (!session?.user) {
    window.location.href = 'login.html';
    return;
  }

  document.getElementById('finance-refresh').addEventListener('click', loadFinanceReport);
  document.getElementById('add-expense').addEventListener('click', openNewExpense);
  ['close-expense', 'cancel-expense'].forEach(id =>
    document.getElementById(id).addEventListener('click', () => openExpenseModal(false))
  );

  document.getElementById('expense-form').addEventListener('submit', async event => {
    event.preventDefault();
    const id = document.getElementById('expense-id').value;
    const payload = {
      p_expense_date: document.getElementById('expense-date').value,
      p_category: document.getElementById('expense-category').value,
      p_description: document.getElementById('expense-description').value.trim(),
      p_amount: Number(document.getElementById('expense-amount').value)
    };
    try {
      if (id) {
        await financeRpc('finance_update_expense', { p_expense_id: Number(id), ...payload });
      } else {
        await financeRpc('finance_save_expense', payload);
      }
      resetExpenseForm();
      openExpenseModal(false);
      await loadFinanceReport();
    } catch (error) {
      financeError(error.message);
    }
  });

  document.getElementById('expenses-body').addEventListener('click', async event => {
    const editButton = event.target.closest('[data-edit-expense]');
    if (editButton) {
      await openEditExpense(Number(editButton.dataset.editExpense));
      return;
    }
    const deleteButton = event.target.closest('[data-delete-expense]');
    if (!deleteButton) return;
    if (!confirm('Delete this expense entry?')) return;
    try {
      await financeRpc('finance_delete_expense', { p_expense_id: Number(deleteButton.dataset.deleteExpense) });
      await loadFinanceReport();
    } catch (error) {
      financeError(error.message);
    }
  });

  document.getElementById('menu-costs-body').addEventListener('click', async event => {
    const button = event.target.closest('[data-save-cost]');
    if (!button) return;
    const id = button.dataset.saveCost;
    const input = document.querySelector('[data-cost-input="' + CSS.escape(id) + '"]');
    const rawValue = input?.value.trim();
    const value = Number(rawValue);
    if (!input || rawValue === '' || !Number.isFinite(value) || value < 0) {
      financeError('Enter a valid non-negative unit cost.');
      return;
    }
    try {
      await financeRpc('finance_save_menu_cost', { p_menu_item_id: id, p_cost_price: value });
      financeError('');
      button.textContent = 'Saved';
      await loadFinanceReport();
    } catch (error) {
      financeError(error.message);
    }
  });

  await Promise.all([loadFinanceReport(), loadMenuCosts()]);
});
