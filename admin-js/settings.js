// M Coffee Admin Settings — Supabase-backed
const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const DEFAULT_HOURS = [
  {day:'Monday',open:true,from:'08:00',to:'18:00'},
  {day:'Tuesday',open:true,from:'08:00',to:'18:00'},
  {day:'Wednesday',open:true,from:'08:00',to:'18:00'},
  {day:'Thursday',open:true,from:'08:00',to:'18:00'},
  {day:'Friday',open:true,from:'08:00',to:'17:00'},
  {day:'Saturday',open:true,from:'09:00',to:'15:00'},
  {day:'Sunday',open:false,from:'09:00',to:'13:00'}
];
let hoursData = DEFAULT_HOURS.map(day=>({...day}));
let settingsCache = {};

function settingsClient(){ return window.supabaseClient || window.supabase; }
function settingsToast(message,type='success'){ if(typeof showToast==='function') showToast(message,type); else alert(message); }
function settingsError(error,action){ console.error('[Settings]',action,error); settingsToast(action+': '+(error?.message||'Unknown error'),'error'); }

async function requireSettingsAdmin(){
  const client=settingsClient();
  if(!client) throw new Error('Supabase client is unavailable.');
  const {data:{session},error}=await client.auth.getSession();
  if(error) throw error;
  if(!session?.user){ window.location.href='Login.html'; return false; }
  const email=String(session.user.email||'').toLowerCase();
  if(email==='admin@gmail.com') return true;
  const {data,error:roleError}=await client.from('employees').select('role,status').eq('email',email).maybeSingle();
  if(roleError) throw roleError;
  if(String(data?.role||'').toLowerCase()!=='admin'||String(data?.status||'active').toLowerCase()==='suspended'){
    await client.auth.signOut(); window.location.href='Login.html'; return false;
  }
  return true;
}

async function readSettings(){
  const {data,error}=await settingsClient().from('admin_settings').select('setting_key,setting_value');
  if(error) throw error;
  settingsCache=Object.fromEntries((data||[]).map(row=>[row.setting_key,row.setting_value]));
}
async function saveSetting(key,value){
  const {data:{user}}=await settingsClient().auth.getUser();
  const {error}=await settingsClient().from('admin_settings').upsert({
    setting_key:key,setting_value:value,updated_by:user?.id||null,updated_at:new Date().toISOString()
  },{onConflict:'setting_key'});
  if(error) throw error;
  settingsCache[key]=value;
}
function renderHoursGrid(){
  const grid=document.getElementById('hours-grid'); if(!grid)return;
  grid.innerHTML=hoursData.map((day,index)=>`
    <div class="hours-row">
      <div class="hours-day">${day.day}</div>
      <label class="toggle" style="flex-shrink:0">
        <input type="checkbox" ${day.open?'checked':''} onchange="toggleDay(${index},this.checked)">
        <span class="toggle-slider"></span>
      </label>
      <div class="hours-time" id="hours-time-${index}" style="${day.open?'':'opacity:.35;pointer-events:none'}">
        <input type="time" class="time-input" value="${day.from}" onchange="hoursData[${index}].from=this.value">
        <span class="time-sep">to</span>
        <input type="time" class="time-input" value="${day.to}" onchange="hoursData[${index}].to=this.value">
      </div>
      ${day.open?'':'<span class="hours-closed-label">Closed</span>'}
    </div>`).join('');
}
function toggleDay(index,open){hoursData[index].open=open;renderHoursGrid();}
function showPanel(id){
  document.querySelectorAll('.settings-panel').forEach(panel=>panel.classList.remove('active'));
  document.querySelectorAll('.settings-nav-item').forEach(item=>item.classList.remove('active'));
  document.getElementById('panel-'+id)?.classList.add('active');
  document.getElementById('snav-'+id)?.classList.add('active');
}
function populateSettings(){
  const cafe=settingsCache.cafe||{};
  for(const [id,key] of [['cafe-name','name'],['cafe-tagline','tagline'],['cafe-phone','phone'],['cafe-email','email'],['cafe-desc','description']]){
    const el=document.getElementById(id); if(el&&cafe[key]!=null)el.value=cafe[key];
  }
  hoursData=Array.isArray(settingsCache.hours)?settingsCache.hours:DEFAULT_HOURS.map(day=>({...day}));
  renderHoursGrid();
  const orders=settingsCache.orders||{};
  for(const [id,key,defaultValue] of [['toggle-asap','enableASAP',true],['toggle-scheduled','enableScheduled',true],['toggle-approval','requireApproval',true]]){
    const el=document.getElementById(id);if(el)el.checked=orders[key]??defaultValue;
  }
  for(const [id,key,defaultValue] of [['min-lead','minLead',60],['max-advance','maxAdvance',7],['max-slot','maxPerSlot',10]]){
    const el=document.getElementById(id);if(el)el.value=orders[key]??defaultValue;
  }
  const profile=settingsCache.adminProfile||{};
  const name=document.getElementById('admin-name'),email=document.getElementById('admin-email');
  if(name&&profile.displayName)name.value=profile.displayName;
  if(email&&profile.email)email.value=profile.email;
}
document.addEventListener('DOMContentLoaded',async()=>{
  createSidebar('settings');if(typeof setHeaderDate==='function')setHeaderDate();
  try{await window.supabaseAuthReady; if(!await requireSettingsAdmin())return; await readSettings();populateSettings();}
  catch(error){settingsError(error,'Unable to load settings');}
});
async function saveCafeInfo(){
  const name=document.getElementById('cafe-name').value.trim();
  if(!name){settingsToast('Cafe name is required.','error');return;}
  const value={name,tagline:document.getElementById('cafe-tagline').value.trim(),phone:document.getElementById('cafe-phone').value.trim(),email:document.getElementById('cafe-email').value.trim(),description:document.getElementById('cafe-desc').value.trim()};
  try{await saveSetting('cafe',value);settingsToast('Cafe information saved.');}catch(error){settingsError(error,'Unable to save cafe information');}
}
function resetCafeInfo(){
  const defaults={name:'M Coffee',tagline:'Your daily brew at Swinburne',phone:'082-000000',email:'mcoffee@swinburne.edu.my',description:''};
  for(const [id,key] of [['cafe-name','name'],['cafe-tagline','tagline'],['cafe-phone','phone'],['cafe-email','email'],['cafe-desc','description']])document.getElementById(id).value=defaults[key];
}
async function saveHours(){
  try{await saveSetting('hours',hoursData);settingsToast('Operating hours saved.');}catch(error){settingsError(error,'Unable to save operating hours');}
}
async function saveOrderSettings(){
  const value={enableASAP:document.getElementById('toggle-asap').checked,enableScheduled:document.getElementById('toggle-scheduled').checked,requireApproval:document.getElementById('toggle-approval').checked,minLead:Math.max(0,Number(document.getElementById('min-lead').value)||0),maxAdvance:Math.max(1,Number(document.getElementById('max-advance').value)||1),maxPerSlot:Math.max(1,Number(document.getElementById('max-slot').value)||1)};
  try{await saveSetting('orders',value);settingsToast('Order settings saved.');}catch(error){settingsError(error,'Unable to save order settings');}
}
async function saveProfile(){
  const client=settingsClient(),newPassword=document.getElementById('new-pw').value,confirmPassword=document.getElementById('confirm-pw').value,currentPassword=document.getElementById('curr-pw').value;
  const displayName=document.getElementById('admin-name').value.trim(),email=document.getElementById('admin-email').value.trim().toLowerCase();
  if(!displayName||!email){settingsToast('Display name and email are required.','error');return;}
  if(newPassword||confirmPassword||currentPassword){
    if(!currentPassword||!newPassword||newPassword!==confirmPassword||newPassword.length<8){settingsToast('Enter your current password and a matching new password of at least 8 characters.','error');return;}
    try{
      const {data:{user}}=await client.auth.getUser();
      const {error:verifyError}=await client.auth.signInWithPassword({email:user.email,password:currentPassword});
      if(verifyError)throw new Error('Current password is incorrect.');
      const {error:updateError}=await client.auth.updateUser({password:newPassword});
      if(updateError)throw updateError;
    }catch(error){settingsError(error,'Unable to change password');return;}
  }
  try{
    await client.auth.updateUser({data:{display_name:displayName}});
    await saveSetting('adminProfile',{displayName,email});
    ['curr-pw','new-pw','confirm-pw'].forEach(id=>document.getElementById(id).value='');
    settingsToast('Admin profile saved.');
  }catch(error){settingsError(error,'Unable to save admin profile');}
}
