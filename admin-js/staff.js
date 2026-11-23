// M Coffee Admin — Staff Management (Owner/Admin controls via secured Edge Function)
const STAFF_TABLE='employees';
const STAFF_TIMEZONE='Asia/Kuching';
let staffList=[];
let activeTab='all';
let staffChannel=null;
let currentActor=null;
let viewedStaffId=null;

function staffClient(){return window.supabaseClient||window.supabase;}
function escapeHtml(value){return String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function normalizeStatus(value){const s=String(value||'active').toLowerCase();if(s==='approved')return 'active';if(s==='pending')return 'invited';if(s==='deleted')return 'archived';return ['active','invited','suspended','archived'].includes(s)?s:'unknown';}
function normalizePhone(value){return String(value||'').trim().replace(/[^\d+]/g,'').replace(/(?!^)\+/g,'');}
function normalizeStaff(row){return {...row,id:String(row.id),name:String(row.name||'').trim(),email:String(row.email||'').trim().toLowerCase(),phone_number:String(row.phone_number||''),status:normalizeStatus(row.status),role:String(row.role||'staff').toLowerCase(),dashboard_access:row.dashboard_access===true,last_setup_email_sent_at:row.last_setup_email_sent_at||null};}
function staffMessage(message,type='success'){showToast(message,type);}
function isOwner(){return String(currentActor?.role||'').toLowerCase()==='owner';}
function formatKuchingDateTime(value){if(!value)return 'Not sent yet';const d=new Date(value);if(Number.isNaN(d.getTime()))return '—';return new Intl.DateTimeFormat('en-MY',{timeZone:STAFF_TIMEZONE,day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}).format(d);}
function statusLabel(status){return ({active:'Active',invited:'Invited',suspended:'Suspended',archived:'Archived'})[status]||'Unknown';}
function roleBadge(role){const r=String(role||'staff').toLowerCase();return '<span class="staff-role-badge '+escapeHtml(r)+'">'+escapeHtml(r)+'</span>';}

async function requireAdminAccess(){
 await window.supabaseAuthReady;
 const employee=await requireActiveAdmin();
 if(!employee)return null;
 currentActor={...employee,role:String(employee.role||'').toLowerCase()};
 window.currentUser={...(window.currentUser||{}),role:currentActor.role,employeeId:employee.id,name:employee.name};
 const header=document.querySelector('.header-user');if(header)header.lastChild.textContent=employee.name||currentActor.role;
 return employee;
}
async function loadStaff(){
 const {data,error}=await staffClient().from(STAFF_TABLE)
  .select('id,auth_id,name,email,phone_number,role,status,date_added,date_suspended,date_reactivated,password_setup_required,created_at,updated_at,dashboard_access,last_setup_email_sent_at')
  .order('date_added',{ascending:false});
 if(error)throw error;
 staffList=(data||[]).map(normalizeStaff);renderKPIs();renderStaff();
}
function renderKPIs(){
 const active=staffList.filter(x=>x.role==='staff'&&x.status==='active');
 const suspended=staffList.filter(x=>x.role==='staff'&&x.status==='suspended');
 const invited=staffList.filter(x=>x.role==='staff'&&x.status==='invited');
 const enabled=active.filter(x=>x.dashboard_access).length;
 document.getElementById('kpi-approved').textContent=active.length;
 document.getElementById('kpi-suspended').textContent=suspended.length;
 document.getElementById('kpi-invited').textContent=invited.length;
 document.getElementById('kpi-dashboard-enabled').textContent=enabled+'/'+active.length;
 document.getElementById('kpi-dashboard-label').textContent=enabled+' of '+active.length+' Active Staff Enabled';
}
function setTab(tab){activeTab=tab;document.querySelectorAll('#staff-tabs .tab-btn').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));renderStaff();}
function getVisibleStaff(){
 const q=String(document.getElementById('staff-search')?.value||'').trim().toLowerCase();
 return staffList.filter(x=>(activeTab==='all'?x.status!=='archived':x.status===activeTab)&&[x.name,x.email,x.phone_number,x.id,x.role,x.status].join(' ').toLowerCase().includes(q));
}
function accessToggleMarkup(person){
 const canToggle=person.role==='staff'&&['active','invited'].includes(person.status),enabled=person.dashboard_access===true;
 return '<button type="button" class="staff-access-toggle" data-staff-action="dashboard_access" aria-checked="'+(enabled?'true':'false')+'" aria-label="'+(enabled?'Disable':'Enable')+' dashboard access for '+escapeHtml(person.name)+'" '+(canToggle?'':'disabled')+'><span class="staff-switch" aria-hidden="true"></span><span class="staff-access-label">'+(enabled?'Enabled':'Disabled')+'</span></button>';
}
function renderStaff(){
 const body=document.getElementById('staff-tbody');if(!body)return;
 const rows=getVisibleStaff();
 if(!rows.length){body.innerHTML='<tr><td colspan="8"><div class="empty-state"><div class="empty-title">No staff found</div><div class="empty-desc">No records match this filter.</div></div></td></tr>';return;}
 body.innerHTML=rows.map(x=>{
  const initials=x.name.split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase()||'NA';
  const statusClass=x.status==='active'?'badge-success':x.status==='invited'?'badge-warning':x.status==='suspended'?'badge-danger':'badge-muted';
  const canManageTarget=isOwner()||x.role==='staff';
  const action=!canManageTarget?'':x.status==='active'?'<button class="btn btn-danger btn-sm" data-staff-action="suspend">Suspend</button>'
   :x.status==='suspended'?'<button class="btn btn-success btn-sm" data-staff-action="reactivate">Reactivate</button><button class="btn btn-danger btn-sm" data-staff-action="archive">Archive</button>'
   :x.status==='invited'?'<button class="btn btn-primary btn-sm" data-staff-action="invite">Send Setup Email</button><button class="btn btn-danger btn-sm" data-staff-action="archive">Cancel Invite</button>'
   :'<button class="btn btn-success btn-sm" data-staff-action="restore">Restore</button>';
  return '<tr data-staff-id="'+escapeHtml(x.id)+'">'+
   '<td><div style="display:flex;align-items:center;gap:10px"><div class="staff-avatar">'+escapeHtml(initials)+'</div><div><div style="font-weight:700">'+escapeHtml(x.name)+'</div><div style="font-size:.72rem;color:var(--text-muted)">'+escapeHtml(x.id)+'</div></div></div></td>'+
   '<td>'+escapeHtml(x.email)+'</td><td>'+escapeHtml(x.phone_number||'—')+'</td><td>'+roleBadge(x.role)+'</td>'+
   '<td><span class="badge '+statusClass+'">'+statusLabel(x.status)+'</span><div style="font-size:.7rem;color:var(--text-muted);margin-top:4px">'+(x.status==='invited'?'Password setup pending':x.status==='active'?'Login enabled':x.status==='suspended'?'Login blocked':'Archived for audit')+'</div></td>'+
   '<td>'+accessToggleMarkup(x)+'</td><td><div class="staff-invite-time">'+(x.status==='invited'?escapeHtml(formatKuchingDateTime(x.last_setup_email_sent_at)):'—')+'</div></td>'+
   '<td><div class="staff-action-group"><button class="btn btn-secondary btn-sm" data-staff-action="view">View</button>'+action+'</div></td></tr>';
 }).join('');
 body.querySelectorAll('[data-staff-action]').forEach(button=>button.addEventListener('click',()=>{
  const row=button.closest('[data-staff-id]'),person=staffList.find(x=>x.id===row?.dataset.staffId);if(!person)return;
  const action=button.dataset.staffAction;
  if(action==='view')openViewStaff(person.id);
  else if(action==='dashboard_access')manageStaff(person.id,action,{dashboard_access:!person.dashboard_access});
  else manageStaff(person.id,action);
 }));
}
function openAddStaff(){
 ['sf-name','sf-phone','sf-email'].forEach(id=>{const e=document.getElementById(id);if(e)e.value='';});
 const role=document.getElementById('sf-role'),wrap=document.getElementById('sf-role-wrap');
 if(role){role.value='staff';role.disabled=!isOwner();role.onchange=()=>{const access=document.getElementById('sf-dashboard-access');if(access){access.disabled=role.value!=='staff';if(role.value!=='staff')access.checked=false;}};}if(wrap)wrap.hidden=!isOwner();
 const access=document.getElementById('sf-dashboard-access');if(access){access.checked=false;access.disabled=false;}
 openModal('add-staff-modal');
}
async function invokeStaffAction(body){
 const {data,error}=await staffClient().functions.invoke('admin-staff',{body});
 if(error){
  let payload=data;
  try{if(!payload&&error.context&&typeof error.context.json==='function')payload=await error.context.json();}catch(_){}
  const e=new Error(payload?.error||error.message||'Staff service request failed');
  e.code=payload?.code;e.employee=payload?.employee;e.allowed_action=payload?.allowed_action;
  throw e;
 }
 if(data?.error){const e=new Error(data.error);e.code=data.code;e.employee=data.employee;e.allowed_action=data.allowed_action;throw e;}
 return data;
}
async function resolveDuplicate(email){
 const existing=staffList.find(x=>x.email===email);if(!existing)return false;
 if(existing.status==='invited'){if(confirm(existing.name+' already has an invitation. Resend the setup email to '+email+'?'))await manageStaff(existing.id,'invite');return true;}
 if(existing.status==='suspended'){if(confirm(existing.name+' already has a suspended account. Reactivate this existing record instead of creating a duplicate?'))await manageStaff(existing.id,'reactivate');return true;}
 if(existing.status==='archived'){if(confirm(existing.name+' is archived. Restore the existing record?'))await manageStaff(existing.id,'restore');return true;}
 staffMessage('An active employee already uses this email. Open the existing record instead.','error');return true;
}
async function saveStaff(){
 const name=document.getElementById('sf-name').value.trim(),phone=normalizePhone(document.getElementById('sf-phone').value),email=document.getElementById('sf-email').value.trim().toLowerCase();
 const role=isOwner()?document.getElementById('sf-role').value:'staff',dashboardAccess=role==='staff'&&document.getElementById('sf-dashboard-access').checked;
 if(!name||!email){staffMessage('Name and email are required.','error');return;}
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){staffMessage('Enter a valid email address.','error');return;}
 if(await resolveDuplicate(email))return;
 const button=document.getElementById('save-add-staff-btn');if(button)button.disabled=true;
 try{const result=await invokeStaffAction({action:'create',name,email,phone,role,dashboard_access:dashboardAccess});closeModal('add-staff-modal');staffMessage(result.message||'Invitation email sent.','success');await loadStaff();}
 catch(e){staffMessage(e.message,'error');if(e.code==='EMPLOYEE_EXISTS')await loadStaff();}
 finally{if(button)button.disabled=false;}
}
function openViewStaff(id){
 const p=staffList.find(x=>x.id===id);if(!p)return;viewedStaffId=id;
 const roleField=isOwner()&&p.role!=='owner'?'<select class="form-input" id="vf-role"><option value="staff" '+(p.role==='staff'?'selected':'')+'>Staff</option><option value="admin" '+(p.role==='admin'?'selected':'')+'>Admin</option></select>':'<div style="padding:10px 0">'+roleBadge(p.role)+'</div>';
 const accessAllowed=p.role==='staff'&&['active','invited'].includes(p.status);
 document.getElementById('view-staff-body').innerHTML=
 '<form id="view-staff-form" onsubmit="event.preventDefault();saveViewedStaff();"><div class="form-row">'+
 '<div class="form-group"><label class="form-label" for="vf-name">Full Name</label><input class="form-input" id="vf-name" value="'+escapeHtml(p.name)+'" required></div>'+
 '<div class="form-group"><label class="form-label" for="vf-phone">Phone Number</label><input class="form-input" id="vf-phone" value="'+escapeHtml(p.phone_number)+'"></div></div>'+
 '<div class="form-group"><label class="form-label">Email Address</label><input class="form-input" value="'+escapeHtml(p.email)+'" disabled></div>'+
 '<div class="form-row"><div class="form-group"><label class="form-label">Role</label>'+roleField+'</div><div class="form-group"><label class="form-label">Account Status</label><div style="padding:10px 0"><span class="badge">'+statusLabel(p.status)+'</span></div></div></div>'+
 '<label class="staff-form-toggle" for="vf-dashboard-access"><input type="checkbox" id="vf-dashboard-access" '+(p.dashboard_access?'checked':'')+' '+(accessAllowed?'':'disabled')+'><span><strong>Dashboard Access</strong><small>'+(accessAllowed?'Allows staff to use Dashboard, Orders and Menu availability tools.':'Available only for active or invited Staff accounts.')+'</small></span></label>'+
 '<div class="staff-modal-note" style="margin-top:14px">Last setup email: <strong>'+escapeHtml(formatKuchingDateTime(p.last_setup_email_sent_at))+'</strong> (Asia/Kuching)</div></form>';
 const save=document.getElementById('save-view-staff-btn');
 if(save)save.hidden=p.role==='owner'||(currentActor?.role==='admin'&&p.role!=='staff')||p.auth_id===currentActor?.auth_id;
 openModal('view-staff-modal');
}
async function saveViewedStaff(){
 const p=staffList.find(x=>x.id===viewedStaffId);if(!p)return;
 const name=document.getElementById('vf-name')?.value.trim()||'',phone=normalizePhone(document.getElementById('vf-phone')?.value||''),role=document.getElementById('vf-role')?.value||p.role;
 const dashboardAccess=p.role==='staff'&&document.getElementById('vf-dashboard-access')?.checked===true;
 if(!name){staffMessage('Full name is required.','error');return;}
 const save=document.getElementById('save-view-staff-btn');if(save)save.disabled=true;
 try{await invokeStaffAction({action:'update',employee_id:p.id,name,phone,role,dashboard_access:dashboardAccess});closeModal('view-staff-modal');staffMessage('Staff details updated.','success');await loadStaff();}
 catch(e){staffMessage(e.message,'error');}finally{if(save)save.disabled=false;}
}
async function manageStaff(id,action,extra={}){
 const p=staffList.find(x=>x.id===id);if(!p)return;
 const prompts={
  suspend:'Suspend '+p.name+'? Dashboard access will be revoked and active sessions blocked.',
  reactivate:'Reactivate '+p.name+'? Dashboard access will remain disabled until enabled again.',
  archive:'Archive '+p.name+'? Active accounts must be suspended first. Historical order records are retained.',
  restore:'Restore '+p.name+' as Suspended? You can reactivate separately.'
 };
 if(action!=='invite'&&action!=='dashboard_access'&&!confirm(prompts[action]||'Continue?'))return;
 try{
  const payload=action==='dashboard_access'?{action,employee_id:id,dashboard_access:extra.dashboard_access}:{action,employee_id:id};
  const result=await invokeStaffAction(payload);staffMessage(result.message||p.name+' updated.','success');await loadStaff();
  if(action==='dashboard_access'&&viewedStaffId===id)openViewStaff(id);
 }catch(e){staffMessage(e.message,'error');}
}
document.addEventListener('DOMContentLoaded',async()=>{
 createSidebar('staff');setHeaderDate();
 document.getElementById('open-add-staff-btn')?.addEventListener('click',openAddStaff);
 document.getElementById('add-staff-form')?.addEventListener('submit',e=>{e.preventDefault();saveStaff();});
 document.getElementById('staff-search')?.addEventListener('input',renderStaff);
 try{const admin=await requireAdminAccess();if(!admin)return;await loadStaff();staffChannel=staffClient().channel('admin-staff-live').on('postgres_changes',{event:'*',schema:'public',table:'employees'},()=>loadStaff().catch(e=>staffMessage(e.message,'error'))).subscribe();}
 catch(e){console.error('[Admin Staff]',e);staffMessage('Unable to load staff: '+e.message,'error');}
});
