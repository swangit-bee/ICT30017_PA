// Staff Menu Management — availability operations only.
// Staff can manage stock but cannot edit catalogue data or categories.
let menuItems = [];
let menuCategories = [];
let activeCategory = 'All';
let activeStatus = 'active';
let searchQuery = '';
let currentPage = 1;
let realtimeRenderTimeout = null;
const STAFF_MENU_PAGE_SIZE = 12;

function updateClock() {
  const el = document.getElementById('clock');
  if (el) el.textContent = new Date().toLocaleTimeString('en-MY', {hour:'2-digit',minute:'2-digit',second:'2-digit'});
}
setInterval(updateClock, 1000);
updateClock();

function staffMenuToast(message) {
  if (typeof showToast === 'function') return showToast(message);
  const el = document.createElement('div');
  el.className = 'toast-notification';
  el.textContent = message;
  Object.assign(el.style,{position:'fixed',top:'20px',right:'20px',background:'#333',color:'#fff',padding:'12px 20px',borderRadius:'6px',zIndex:'10000'});
  document.body.appendChild(el);
  setTimeout(()=>el.remove(),3000);
}
const truthy = value => value === true || value === 'true' || value === 1 || value === '1';
const escapeMenuHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function normalizeMenuItem(row) {
  return {
    ...row,
    available: truthy(row.available),
    is_archived: truthy(row.is_archived),
    available_hot: truthy(row.available_hot),
    available_cold: truthy(row.available_cold),
    available_blended: truthy(row.available_blended),
    price_hot: row.price_hot == null ? null : Number(row.price_hot),
    price_cold: row.price_cold == null ? null : Number(row.price_cold),
    price_blended: row.price_blended == null ? null : Number(row.price_blended)
  };
}
function isThreeVariant(item) {
  return item.category !== 'Add On' && (item.price_hot != null || item.price_cold != null || item.price_blended != null);
}
function itemHasAvailableVariant(item) {
  if (!isThreeVariant(item)) return item.available;
  return ['hot','cold','blended'].some(kind => item['available_'+kind] && Number(item['price_'+kind]) > 0);
}
function getVisibleItems() {
  const q = searchQuery.trim().toLowerCase();
  return menuItems.filter(item => {
    const status = activeStatus === 'archived' ? item.is_archived :
      !item.is_archived && (activeStatus === 'available' ? item.available :
      activeStatus === 'sold-out' ? !item.available : true);
    const category = activeCategory === 'All' || item.category === activeCategory;
    if (item.category && item.category.toLowerCase() === 'add on') return false;
    const outOfStock = !document.getElementById('out-of-stock-filter')?.checked ||
      !item.available || (isThreeVariant(item) && !itemHasAvailableVariant(item));
    const text = !q || [item.name,item.category].some(value => String(value || '').toLowerCase().includes(q));
    return status && category && outOfStock && text;
  });
}
function renderStatusSummary() {
  const active = menuItems.filter(item=>!item.is_archived);
  const values = {
    'count-active':active.length,
    'count-available':active.filter(item=>item.available).length,
    'count-soldout':active.filter(item=>!item.available).length,
    'count-archived':menuItems.filter(item=>item.is_archived).length
  };
  Object.entries(values).forEach(([id,value])=>{const el=document.getElementById(id);if(el)el.textContent=value;});
  document.querySelectorAll('[data-status]').forEach(button=>button.classList.toggle('active',button.dataset.status===activeStatus));
}
async function loadCategories() {
  const {data,error}=await supabase.from('menu_categories').select('name,is_active,display_order').eq('is_active',true).order('display_order').order('name');
  if(error) throw error;
  menuCategories=Array.isArray(data)?data:[];
  const names=getStaffFilterCategories();
  if(activeCategory!=='All'&&!names.includes(activeCategory)) activeCategory='All';
  const box=document.getElementById('category-filter');
  box.innerHTML=['All',...names].map(name=>'<button type="button" class="filter-chip '+(name===activeCategory?'active':'')+'" data-category="'+escapeMenuHtml(name)+'">'+escapeMenuHtml(name)+'</button>').join('');
  box.querySelectorAll('[data-category]').forEach(button=>button.addEventListener('click',()=>{
    activeCategory=button.dataset.category;currentPage=1;renderFilters();renderMenu();
  }));
}
function getStaffFilterCategories() {
  const activeCategoryNames = new Set(menuCategories.filter(c=>c.is_active!==false).map(c=>c.name));
  return [...new Set(menuItems
    .filter(item=>!item.is_archived && item.category && item.category.toLowerCase()!=='add on')
    .filter(item=>activeCategoryNames.size===0 || activeCategoryNames.has(item.category))
    .map(item=>item.category))]
    .sort((a,b)=>a.localeCompare(b));
}
function renderFilters() {
  const box=document.getElementById('category-filter');
  if(!box)return;
  const names=getStaffFilterCategories();
  if(activeCategory!=='All'&&!names.includes(activeCategory))activeCategory='All';
  box.innerHTML=['All',...names].map(name=>'<button type="button" class="filter-chip '+(name===activeCategory?'active':'')+'" data-category="'+escapeMenuHtml(name)+'">'+escapeMenuHtml(name)+'</button>').join('');
  box.querySelectorAll('[data-category]').forEach(button=>button.addEventListener('click',()=>{
    activeCategory=button.dataset.category;currentPage=1;renderMenu();renderFilters();
  }));
}
async function updateAvailability(itemId, patch) {
  const allowed=['available','available_hot','available_cold','available_blended'];
  if(!patch||Object.keys(patch).some(key=>!allowed.includes(key)))throw new Error('Only stock availability fields can be changed.');
  const {data,error}=await supabase.from('menu').update({...patch,updated_at:new Date().toISOString()}).eq('id',itemId).select('id');
  if(error)throw error;
  if(!data?.length)throw new Error('No item was updated. Check staff dashboard access.');
}
async function updateGlobalAvailability(itemId, available) {
  const item=menuItems.find(row=>row.id===itemId);
  if(!item||item.is_archived)return;
  const previous=item.available;
  item.available=available;renderMenu();
  try{await updateAvailability(itemId,{available});staffMenuToast(item.name+' marked '+(available?'available':'out of stock')+'.');}
  catch(error){item.available=previous;renderMenu();staffMenuToast(error.message);}
}
async function updateVariantAvailability(itemId, variant, enabled) {
  const item=menuItems.find(row=>row.id===itemId);
  if(!item||item.is_archived)return;
  const fields={hot:'available_hot',cold:'available_cold',blended:'available_blended'};
  const column=fields[variant];
  if(!column)return;
  if(enabled&&!(Number(item['price_'+variant])>0)){staffMenuToast('This variant cannot be enabled until an administrator adds a price.');renderMenu();return;}
  if(enabled&& !item.available){staffMenuToast('Mark the item available first, then enable its variant.');renderMenu();return;}
  const previous=item[column];item[column]=enabled;renderMenu();
  try{await updateAvailability(itemId,{[column]:enabled});staffMenuToast(item.name+' '+variant+' '+(enabled?'enabled':'disabled')+'.');}
  catch(error){item[column]=previous;renderMenu();staffMenuToast(error.message);}
}
async function restoreArchivedItem(itemId) {
  const item=menuItems.find(row=>row.id===itemId&&row.is_archived);
  if(!item)return;
  if(!window.confirm('Restore '+item.name+' to the active menu?'))return;
  try{
    const {data,error}=await supabase.rpc('staff_restore_menu_item',{p_menu_item_id:itemId});
    if(error)throw error;
    if(data===false)throw new Error('Restore was not completed.');
    item.is_archived=false;item.available=true;
    staffMenuToast(item.name+' restored.');renderMenu();renderStatusSummary();
  }catch(error){staffMenuToast('Restore failed: '+error.message);}
}
function renderMenu() {
  const container=document.getElementById('menuGrid');
  if(!container)return;
  const filtered=getVisibleItems();
  const count=document.getElementById('item-count');
  if(count)count.textContent=filtered.length+' item'+(filtered.length===1?'':'s');
  const pages=Math.max(1,Math.ceil(filtered.length/STAFF_MENU_PAGE_SIZE));
  currentPage=Math.min(Math.max(currentPage,1),pages);
  const rows=filtered.slice((currentPage-1)*STAFF_MENU_PAGE_SIZE,currentPage*STAFF_MENU_PAGE_SIZE);
  container.innerHTML=rows.length?rows.map(item=>{
    const archived=item.is_archived;
    const prices=isThreeVariant(item)
      ? [['Hot',item.price_hot,item.available_hot],['Cold',item.price_cold,item.available_cold],['Blended',item.price_blended,item.available_blended]]
          .filter(([label,price])=>price!=null&&Number(price)>0)
          .map(([label,price,enabled])=>'<span class="menu-price-pill '+(enabled?'':'disabled')+'">'+label+' RM '+Number(price).toFixed(2)+(enabled?'':' · unavailable')+'</span>').join('')
      : '<span class="menu-price-pill">RM '+Number(item.price_cold??item.price_hot??item.price_blended??0).toFixed(2)+'</span>';
    const variants=!archived&&isThreeVariant(item)?'<div class="staff-variant-controls">'+[
      ['hot','Hot'],['cold','Cold'],['blended','Blended']
    ].map(([key,label])=>'<label class="staff-variant-toggle"><input type="checkbox" '+(item['available_'+key]?'checked':'')+
      (Number(item['price_'+key])>0?'':' disabled')+' onchange="updateVariantAvailability(\''+escapeMenuHtml(item.id)+'\',\''+key+'\',this.checked)"><span>'+label+'</span></label>').join('')+'</div>':'';
    const toggle=!archived?'<div class="menu-stock"><span>'+ (item.available?'Available':'Out of Stock')+'</span><label class="stock-toggle '+(item.available?'in-stock':'')+'" title="Toggle overall availability"><input type="checkbox" '+(item.available?'checked':'')+' onchange="updateGlobalAvailability(\''+escapeMenuHtml(item.id)+'\',this.checked)" aria-label="Toggle overall availability for '+escapeMenuHtml(item.name)+'"><span class="knob"></span></label></div>':'';
    const action=archived?'<button class="staff-restore-btn" type="button" onclick="restoreArchivedItem(\''+escapeMenuHtml(item.id)+'\')">Restore item</button>':'';
    const image=item.image_url||item.imageUrl||'';
    const imageHtml=image&&/^https?:\/\//i.test(String(image))?'<img src="'+escapeMenuHtml(image)+'" alt="'+escapeMenuHtml(item.name)+'" class="menu-img">':'<div class="menu-fallback">☕</div>';
    return '<article class="menu-card '+(archived?'archived':'')+(!item.available&&!archived?'out-of-stock':'')+'"><div class="menu-thumb">'+imageHtml+'</div><div class="menu-body"><div class="menu-header"><span class="menu-name">'+escapeMenuHtml(item.name)+'</span><span class="staff-item-status">'+(archived?'Archived':item.available?'Available':'Out of Stock')+'</span></div><div class="menu-category">'+escapeMenuHtml(item.category||'Uncategorised')+'</div>'+(item.description?'<div class="menu-desc">'+escapeMenuHtml(item.description)+'</div>':'')+'<div class="staff-price-list">'+prices+'</div>'+variants+toggle+action+'</div></article>';
  }).join(''):'<div class="empty-state">No menu items match these filters.</div>';
  const info=document.getElementById('staff-menu-page');
  if(info)info.textContent='Page '+currentPage+' of '+pages;
  document.getElementById('staff-menu-prev').disabled=currentPage<=1;
  document.getElementById('staff-menu-next').disabled=currentPage>=pages;
}
async function loadMenu() {
  const {data,error}=await supabase.from('menu').select('id,name,category,image_url,available,is_archived,price_hot,price_cold,price_blended,available_hot,available_cold,available_blended').order('category').order('name');
  if(error)throw error;
  menuItems=(data||[]).map(normalizeMenuItem).filter(item=>String(item.category||'').toLowerCase()!=='add on');
  renderStatusSummary();renderFilters();renderMenu();
}
function startMenuRealtime() {
  watchData('menu',data=>{
    clearTimeout(realtimeRenderTimeout);
    realtimeRenderTimeout=setTimeout(()=>{
      menuItems=(data||[]).map(normalizeMenuItem).filter(item=>String(item.category||'').toLowerCase()!=='add on');
      renderStatusSummary();renderFilters();renderMenu();
    },400);
  });
  const channel=typeof supabase.channel==='function'?supabase.channel('staff-menu-categories-live'):null;
  if(channel)channel.on('postgres_changes',{event:'*',schema:'public',table:'menu_categories'},()=>{
    loadCategories().catch(error=>console.error('[Staff Menu] Category refresh failed:',error));
  }).subscribe();
}
document.addEventListener('DOMContentLoaded',async()=>{
  document.getElementById('menu-search')?.addEventListener('input',event=>{searchQuery=event.target.value||'';currentPage=1;renderMenu();});
  document.getElementById('out-of-stock-filter')?.addEventListener('change',()=>{currentPage=1;renderMenu();});
  document.querySelectorAll('[data-status]').forEach(button=>button.addEventListener('click',()=>{
    activeStatus=button.dataset.status;currentPage=1;renderStatusSummary();renderMenu();
  }));
  document.getElementById('staff-menu-prev')?.addEventListener('click',()=>{currentPage--;renderMenu();});
  document.getElementById('staff-menu-next')?.addEventListener('click',()=>{currentPage++;renderMenu();});
  try{
    await loadMenu();
    await loadCategories();
    startMenuRealtime();
  }catch(error){
    console.error('[Staff Menu] Load failed:',error);
    document.getElementById('menuGrid').innerHTML='<div class="empty-state">Unable to load menu. Please refresh or contact an administrator.</div>';
    staffMenuToast('Menu could not be loaded: '+error.message);
  }
});
