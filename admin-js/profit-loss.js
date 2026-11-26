const FINANCE_CATEGORIES=['Utilities','Rent','Staff Wages','Packaging','Marketing','Maintenance','Other'];
let menuCostRows=[];
let menuCostFilter='all';
let menuCostSearch='';
let menuCostPage=1;
const MENU_COST_PAGE_SIZE=5;
const financeClient=()=>window.supabaseClient||window.supabase;
const rm=value=>'RM '+Number(value||0).toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2});
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kuchingToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuching',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function financeRange(){return {start:document.getElementById('finance-start').value,end:document.getElementById('finance-end').value};}
function validateFinanceRange(){const {start,end}=financeRange();if(!start||!end||start>end)throw new Error('Choose a valid start and end date.');if(end>kuchingToday())throw new Error('Future dates are not available for financial reports.');return {start,end};}
function financeError(message){const el=document.getElementById('finance-error');el.textContent=message;el.hidden=!message;}
async function financeRpc(name,args={}){const client=financeClient();if(!client)throw new Error('Supabase client is unavailable.');const {data,error}=await client.rpc(name,args);if(error){console.error('[P&L] RPC failed:',{name,args,code:error.code,message:error.message,details:error.details,hint:error.hint});if(error.code==='PGRST202')throw new Error('The Supabase API schema cache cannot find '+name+'. Confirm the finance migrations are installed, then refresh the Supabase API schema cache with NOTIFY pgrst, \'reload schema\';. Original error: '+error.message);throw error;}return data;}
async function loadFinanceReport(){
  financeError('');
  let range;
  try{
    range=validateFinanceRange();
    const {start,end}=range;
    const [report,expenses,breakdown]=await Promise.all([
      financeRpc('finance_get_report_with_bulk',{p_start:start,p_end:end}),
      financeRpc('finance_list_expenses',{p_start:start,p_end:end}),
      financeRpc('finance_get_expense_breakdown',{p_start:start,p_end:end})
    ]);
    const bulkEnd = new Date(end + 'T00:00:00Z');
    bulkEnd.setUTCDate(bulkEnd.getUTCDate()+1);
    const bulkStartIso = new Date(start + 'T00:00:00+08:00').toISOString();
    const bulkEndIso = new Date(bulkEnd.toISOString().slice(0,10) + 'T00:00:00+08:00').toISOString();
    try {
      const bulk = await financeRpc('get_admin_bulk_sales_report',{p_start_date:bulkStartIso,p_end_date:bulkEndIso});
      const bulkSummary = bulk?.summary || {};
      document.getElementById('pl-bulk-revenue').textContent = rm(bulkSummary.revenue);
      document.getElementById('pl-bulk-orders').textContent = Number(bulkSummary.paid_orders || 0);
      document.getElementById('pl-bulk-cups').textContent = Number(bulkSummary.total_cups || 0);
      document.getElementById('pl-bulk-note').textContent = 'Verified paid bulk sales are included in revenue and cost coverage. Historical items without snapshots remain missing; no current-price backfill is used.';
    } catch (bulkError) {
      console.warn('[P&L] Separate Bulk Sales unavailable:',bulkError.message);
      document.getElementById('pl-bulk-revenue').textContent = '—';
      document.getElementById('pl-bulk-orders').textContent = '—';
      document.getElementById('pl-bulk-cups').textContent = '—';
      document.getElementById('pl-bulk-note').textContent = 'Bulk Sales reporting is unavailable. Apply the separate Bulk Sales reporting migration.';
    }
    document.getElementById('pl-revenue').textContent=rm(report.completed_order_value);
    document.getElementById('pl-cogs').textContent=rm(report.cogs);
    document.getElementById('pl-gross').textContent=report.gross_profit==null?'Incomplete':rm(report.gross_profit);
    document.getElementById('pl-gross').closest('.kpi-card').querySelector('.kpi-label').textContent=report.gross_profit==null?'Gross Profit — Incomplete':'Gross Profit';
    document.getElementById('pl-expenses').textContent=rm(report.operating_expenses);
    document.getElementById('pl-net').textContent=report.net_profit==null?'Incomplete':rm(report.net_profit);
    document.getElementById('pl-net').closest('.kpi-card').querySelector('.kpi-label').textContent=report.net_profit==null?'Net Profit — Incomplete':'Net Profit';
    const coverage=Number(report.cost_coverage_percent||0);
    document.getElementById('pl-coverage').textContent=coverage.toFixed(1)+'%';
    document.getElementById('pl-coverage-bar').style.width=Math.max(0,Math.min(100,coverage))+'%';
    document.getElementById('pl-coverage-detail').textContent=
      report.costed_item_count+' of '+report.item_count+' normal and bulk cost components have recorded snapshots; '+report.missing_cost_count+' are missing.';
    const historicalNote=document.getElementById('finance-historical-note');
    if(historicalNote){
      const message=report.missing_cost_count>0
        ? report.missing_cost_count+' cost component(s) have no historical snapshot. This includes historical bulk orders created before bulk cost capture. Adding a current menu cost does not backfill those older orders.'
        : 'All completed-order cost components in this date range have snapshots. Historical orders are never assigned invented costs.';
      historicalNote.querySelector('span').textContent=message;
    }
    renderExpenses(expenses||[]);
    renderExpenseCategorySummary(breakdown||[]);
  }catch(error){financeError(error.message||'Unable to load financial data.');}
}
function renderExpenses(rows){
 const body=document.getElementById('expenses-body');
 if(!rows.length){body.innerHTML='<tr><td colspan="5">No operating expenses for this period.</td></tr>';return;}
 body.innerHTML=rows.map(row=>'<tr><td>'+esc(row.expense_date)+'</td><td>'+esc(row.category)+'</td><td>'+esc(row.description)+'</td><td>'+rm(row.amount)+'</td><td><button class="btn btn-secondary btn-sm" data-edit-expense="'+Number(row.id)+'">Edit</button> <button class="finance-delete" data-delete-expense="'+Number(row.id)+'" aria-label="Delete expense"><i class="fas fa-trash"></i></button></td></tr>').join('');
}
function getFilteredMenuCostRows(){
 const query=menuCostSearch.trim().toLocaleLowerCase();
 return menuCostRows.filter(row=>{
  const matchesFilter=menuCostFilter!=='missing'||row.cost_price==null;
  const matchesSearch=!query||String(row.item_name||'').toLocaleLowerCase().includes(query);
  return matchesFilter&&matchesSearch;
 });
}
function renderMenuCosts(){
 const body=document.getElementById('menu-costs-body');
 const count=document.getElementById('menu-costs-count');
 const pagination=document.getElementById('menu-costs-pagination');
 const empty=document.getElementById('menu-costs-empty');
 if(!body||!count||!pagination)return;
 const rows=getFilteredMenuCostRows();
 const total=rows.length;
 const pages=Math.ceil(total/MENU_COST_PAGE_SIZE);
 menuCostPage=Math.min(Math.max(1,menuCostPage),Math.max(1,pages));
 const first=total?(menuCostPage-1)*MENU_COST_PAGE_SIZE+1:0;
 const last=Math.min(menuCostPage*MENU_COST_PAGE_SIZE,total);
 count.textContent=total?`Showing ${first}–${last} of ${total} menu items`:'0 menu items found';
 const pageRows=rows.slice((menuCostPage-1)*MENU_COST_PAGE_SIZE,menuCostPage*MENU_COST_PAGE_SIZE);
 if(!pageRows.length){
  const message=menuCostRows.length===0?'No menu items are available.':menuCostFilter==='missing'&&!menuCostSearch?'All menu items have a recorded current cost.':'No menu items match your search.';
  body.innerHTML='<tr><td colspan="5">'+esc(message)+'</td></tr>';
 }else{
  body.innerHTML=pageRows.map(row=>'<tr><td>'+esc(row.item_name)+'</td><td>'+esc(row.category)+'</td><td>'+rm(row.selling_price)+'</td><td><input class="form-input finance-cost-input" type="number" min="0" step="0.01" value="'+(row.cost_price==null?'':Number(row.cost_price).toFixed(2))+'" data-cost-input="'+esc(row.menu_item_id)+'" aria-label="Unit cost for '+esc(row.item_name)+'"></td><td><button class="btn btn-secondary btn-sm" data-save-cost="'+esc(row.menu_item_id)+'">Save</button></td></tr>').join('');
 }
 if(empty)empty.hidden=menuCostRows.length>0;
 pagination.innerHTML=pages>1?`<button type="button" class="pagination-btn" data-menu-cost-page="${menuCostPage-1}" ${menuCostPage===1?'disabled':''}>Previous</button><span>Page ${menuCostPage} of ${pages}</span><button type="button" class="pagination-btn" data-menu-cost-page="${menuCostPage+1}" ${menuCostPage===pages?'disabled':''}>Next</button>`:'';
}

async function loadMenuCosts(){
 const body=document.getElementById('menu-costs-body');
 try{
  menuCostRows=await financeRpc('finance_get_menu_costs')||[];
  document.getElementById('menu-costs-empty').hidden=menuCostRows.length>0;
  renderMenuCosts();
 }catch(error){body.innerHTML='<tr><td colspan="5">Unable to load menu costs: '+esc(error.message)+'</td></tr>';}
}
function renderExpenseCategorySummary(rows){
 const host=document.getElementById('expense-category-grid');if(!host)return;
 const totals=new Map(FINANCE_CATEGORIES.map(category=>[category,0]));
 (rows||[]).forEach(row=>{if(totals.has(row.category))totals.set(row.category,Number(row.amount||0));});
 host.innerHTML=FINANCE_CATEGORIES.map(category=>'<div class="expense-category-item"><span>'+esc(category)+'</span><strong>'+rm(totals.get(category))+'</strong></div>').join('');
}
function openExpenseModal(open){const modal=document.getElementById('expense-modal');modal.classList.toggle('open',open);modal.setAttribute('aria-hidden',String(!open));}
document.addEventListener('DOMContentLoaded',async()=>{
 createSidebar('profit-loss');if(typeof setHeaderDate==='function')setHeaderDate();
 const today=kuchingToday();document.getElementById('finance-start').value=today.slice(0,8)+'01';document.getElementById('finance-end').value=today;
 document.getElementById('finance-start').max=today;document.getElementById('finance-end').max=today;document.getElementById('expense-date').max=today;
 await window.supabaseAuthReady;
 if(!await requireActiveAdmin())return;
 document.getElementById('finance-refresh').addEventListener('click',loadFinanceReport);
 const costFilter=document.getElementById('menu-cost-filter');
 if(costFilter)costFilter.addEventListener('change',()=>{menuCostFilter=costFilter.value==='missing'?'missing':'all';menuCostPage=1;renderMenuCosts();});
 const costSearch=document.getElementById('menu-cost-search');
 if(costSearch)costSearch.addEventListener('input',()=>{menuCostSearch=costSearch.value||'';menuCostPage=1;renderMenuCosts();});
 const costPagination=document.getElementById('menu-costs-pagination');
 if(costPagination)costPagination.addEventListener('click',event=>{const button=event.target.closest('[data-menu-cost-page]');if(!button||button.disabled)return;menuCostPage=Number(button.dataset.menuCostPage)||1;renderMenuCosts();});
 document.getElementById('add-expense').addEventListener('click',()=>{document.getElementById('expense-form').reset();document.getElementById('expense-id').value='';document.getElementById('expense-modal-title').textContent='Add operating expense';document.getElementById('expense-date').value=financeRange().end;openExpenseModal(true);});
 ['close-expense','cancel-expense'].forEach(id=>document.getElementById(id).addEventListener('click',()=>openExpenseModal(false)));
 document.getElementById('expense-form').addEventListener('submit',async event=>{
  event.preventDefault();
  try{
   const expenseId=Number(document.getElementById('expense-id').value||0);
   const payload={p_expense_date:document.getElementById('expense-date').value,p_category:document.getElementById('expense-category').value,p_description:document.getElementById('expense-description').value.trim(),p_amount:Number(document.getElementById('expense-amount').value)};
   if(!payload.p_expense_date||!payload.p_description||!Number.isFinite(payload.p_amount)||payload.p_amount<=0)throw new Error('Enter a valid date, description and positive amount.');
   if(expenseId)await financeRpc('finance_update_expense',{p_expense_id:expenseId,...payload});else await financeRpc('finance_save_expense',payload);
   event.target.reset();document.getElementById('expense-id').value='';openExpenseModal(false);await loadFinanceReport();
  }catch(error){financeError(error.message);}
 });
 document.getElementById('expenses-body').addEventListener('click',async event=>{
  const editButton=event.target.closest('[data-edit-expense]');
  if(editButton){
   try{
    const range=financeRange();const rows=await financeRpc('finance_list_expenses',{p_start:range.start,p_end:range.end});
    const row=(rows||[]).find(item=>Number(item.id)===Number(editButton.dataset.editExpense));if(!row)return;
    document.getElementById('expense-id').value=row.id;document.getElementById('expense-date').value=row.expense_date;
    document.getElementById('expense-category').value=row.category;document.getElementById('expense-description').value=row.description;
    document.getElementById('expense-amount').value=Number(row.amount).toFixed(2);document.getElementById('expense-modal-title').textContent='Edit operating expense';openExpenseModal(true);
   }catch(error){financeError(error.message);}
   return;
  }
  const button=event.target.closest('[data-delete-expense]');if(!button)return;
  if(!confirm('Delete this expense entry?'))return;
  try{await financeRpc('finance_delete_expense',{p_expense_id:Number(button.dataset.deleteExpense)});await loadFinanceReport();}
  catch(error){financeError(error.message);}
 });
 document.getElementById('menu-costs-body').addEventListener('click',async event=>{
  const button=event.target.closest('[data-save-cost]');if(!button)return;
  const id=button.dataset.saveCost;const input=document.querySelector('[data-cost-input="'+CSS.escape(id)+'"]');
  const value=Number(input?.value);
  if(!input||input.value.trim()===''||!Number.isFinite(value)||value<0){financeError('Enter a valid non-negative unit cost.');return;}
  try{await financeRpc('finance_save_menu_cost',{p_menu_item_id:id,p_cost_price:value});financeError('');button.textContent='Saved';await loadFinanceReport();}
  catch(error){financeError(error.message);}
 });
 await Promise.all([loadFinanceReport(),loadMenuCosts()]);
});
