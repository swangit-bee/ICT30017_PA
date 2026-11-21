// M Coffee Admin — Staff Management (Supabase Auth + secured Edge Function)
const STAFF_TABLE = 'employees';
let staffList = [];
let activeTab = 'all';
let staffChannel = null;

function staffClient(){ return window.supabaseClient || window.supabase; }
function escapeHtml(value){return String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function normalizeStatus(value){
 const status=String(value||'active').toLowerCase();
 if(status==='approved')return 'active';
 if(status==='pending')return 'invited';
 return ['active','invited','suspended','deleted'].includes(status)?status:'unknown';
}
function normalizeStaff(row){
 return {...row,id:String(row.id),name:String(row.name||'').trim(),email:String(row.email||'').trim().toLowerCase(),phone_number:String(row.phone_number||''),status:normalizeStatus(row.status),role:String(row.role||'staff').toLowerCase()};
}
function staffMessage(message,type='success'){showToast(message,type);}
async function requireAdminAccess(){
 await window.supabaseAuthReady;
 const client=staffClient();
 const {data:{session},error}=await client.auth.getSession();
 if(error)throw error;
 if(!session?.user){window.location.href='Login.html';return null;}
 const {data:employee,error:profileError}=await client.from(STAFF_TABLE)
  .select('id,auth_id,name,email,role,status').eq('auth_id',session.user.id).maybeSingle();
 if(profileError)throw profileError;
 if(employee?.role!=='admin'||normalizeStatus(employee.status)!=='active'){
  await client.auth.signOut();window.location.href='Login.html';return null;
 }
 window.currentUser={...session.user,role:'admin',employeeId:employee.id,name:employee.name};
 return employee;
}
async function loadStaff(){
 const {data,error}=await staffClient().from(STAFF_TABLE)
  .select('id,auth_id,name,email,phone_number,role,status,date_added,date_suspended,date_reactivated,password_setup_required,created_at')
  .order('date_added',{ascending:false});
 if(error)throw error;
 staffList=(data||[]).map(normalizeStaff);
 renderKPIs();renderStaff();
}
function renderKPIs(){
 document.getElementById('kpi-approved').textContent=staffList.filter(x=>x.status==='active').length;
 document.getElementById('kpi-invited').textContent=staffList.filter(x=>x.status==='invited').length;
 document.getElementById('kpi-suspended').textContent=staffList.filter(x=>x.status==='suspended').length;
}
function setTab(tab){
 activeTab=tab;
 document.querySelectorAll('#staff-tabs .tab-btn').forEach((button,index)=>{
  button.classList.toggle('active',['all','active','invited','suspended'][index]===tab);
 });
 renderStaff();
}
function renderStaff(){
 const query=String(document.getElementById('staff-search')?.value||'').trim().toLowerCase();
 const rows=staffList.filter(x=>(activeTab==='all'||x.status===activeTab)&&[x.name,x.email,x.phone_number,x.id].join(' ').toLowerCase().includes(query));
 const body=document.getElementById('staff-tbody');if(!body)return;
 if(!rows.length){body.innerHTML='<tr><td colspan="5"><div class="empty-state"><div class="empty-title">No staff found</div></div></td></tr>';return;}
 body.innerHTML=rows.map(x=>{
  const initials=x.name.split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase()||'NA';
  const statusClass=x.status==='active'?'badge-success':x.status==='invited'?'badge-warning':x.status==='suspended'?'badge-danger':'badge-muted';
  const action=x.status==='active'
   ?'<button class="btn btn-danger btn-sm" data-staff-action="suspend">Suspend</button>'
   :x.status==='suspended'
    ?'<button class="btn btn-success btn-sm" data-staff-action="reactivate">Reactivate</button><button class="btn btn-danger btn-sm" data-staff-action="delete">Archive</button>'
    :x.status==='invited'
     ?'<button class="btn btn-primary btn-sm" data-staff-action="invite">Send setup email</button><button class="btn btn-danger btn-sm" data-staff-action="delete">Cancel invite</button>'
     :'';
  return `<tr data-staff-id="${escapeHtml(x.id)}">
   <td><div style="display:flex;align-items:center;gap:10px"><div class="staff-avatar">${escapeHtml(initials)}</div><div><div style="font-weight:700">${escapeHtml(x.name)}</div><div style="font-size:.72rem;color:var(--text-muted)">${escapeHtml(x.id)}</div></div></div></td>
   <td>${escapeHtml(x.email)}</td><td>${escapeHtml(x.phone_number||'—')}</td>
   <td><span class="badge ${statusClass}">${escapeHtml(x.status)}</span><div style="font-size:.7rem;color:var(--text-muted);margin-top:4px">${x.status==='invited'?'Invitation sent — password setup pending':x.status==='active'?'Login enabled':x.status==='suspended'?'Login disabled':'Archived'}</div></td>
   <td><div class="action-group">${action}</div></td></tr>`;
 }).join('');
 body.querySelectorAll('[data-staff-action]').forEach(button=>button.addEventListener('click',()=>{
  const row=button.closest('[data-staff-id]');manageStaff(row.dataset.staffId,button.dataset.staffAction);
 }));
}
function openAddStaff(){
 ['sf-name','sf-phone','sf-email'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
 openModal('add-staff-modal');
}
async function invokeStaffAction(body){
 const {data,error}=await staffClient().functions.invoke('admin-staff',{body});
 if(error)throw new Error(error.message||'Staff service request failed');
 if(data?.error)throw new Error(data.error);
 return data;
}
async function saveStaff(){
 const name=document.getElementById('sf-name').value.trim();
 const phone=document.getElementById('sf-phone').value.trim();
 const email=document.getElementById('sf-email').value.trim().toLowerCase();
 if(!name||!email){staffMessage('Name and email are required.','error');return;}
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){staffMessage('Enter a valid email address.','error');return;}
 if(staffList.some(x=>x.email===email)){staffMessage('This email already has an employee record.','error');return;}
 const button=document.querySelector('#add-staff-form button[type="submit"]');if(button)button.disabled=true;
 try{
  const result=await invokeStaffAction({action:'create',name,email,phone});
  closeModal('add-staff-modal');staffMessage(result.message||'Staff invitation sent.','success');await loadStaff();
 }catch(error){staffMessage(error.message,'error');}
 finally{if(button)button.disabled=false;}
}
async function manageStaff(id,action){
 const record=staffList.find(x=>x.id===id);if(!record)return;
 const prompts={suspend:`Suspend ${record.name}? They will lose login access.`,reactivate:`Reactivate ${record.name}?`,delete:`Archive ${record.name}? Their login will be disabled.`};
 if(action!=='invite'&&!confirm(prompts[action]||'Continue?'))return;
 try{
  const result=action==='suspend'||action==='reactivate'
   ? await invokeStaffAction({action:'status',employee_id:id,status:action==='suspend'?'suspended':'active'})
   : await invokeStaffAction({action:action==='invite'?'invite':'delete',employee_id:id});
  staffMessage(result.message||(`${record.name} updated.`),'success');await loadStaff();
 }catch(error){staffMessage(error.message,'error');}
}
document.addEventListener('DOMContentLoaded',async()=>{
 createSidebar('staff');setHeaderDate();
 document.getElementById('open-add-staff-btn')?.addEventListener('click',openAddStaff);
 document.getElementById('add-staff-form')?.addEventListener('submit',event=>{event.preventDefault();saveStaff();});
 document.getElementById('staff-search')?.addEventListener('input',renderStaff);
 try{
  const admin=await requireAdminAccess();if(!admin)return;
  await loadStaff();
  staffChannel=staffClient().channel('admin-staff-live').on('postgres_changes',{event:'*',schema:'public',table:'employees'},()=>loadStaff().catch(e=>staffMessage(e.message,'error'))).subscribe();
 }catch(error){console.error('[Admin Staff]',error);staffMessage('Unable to load staff: '+error.message,'error');}
});
