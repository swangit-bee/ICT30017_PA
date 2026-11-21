// M Coffee Admin Settings — persisted in Supabase, consumed by checkout RPCs.
const DEFAULT_HOURS=[
 {day:'Monday',open:true,from:'08:00',to:'18:00'},
 {day:'Tuesday',open:true,from:'08:00',to:'18:00'},
 {day:'Wednesday',open:true,from:'08:00',to:'18:00'},
 {day:'Thursday',open:true,from:'08:00',to:'18:00'},
 {day:'Friday',open:true,from:'08:00',to:'17:00'},
 {day:'Saturday',open:true,from:'09:00',to:'15:00'},
 {day:'Sunday',open:false,from:'09:00',to:'13:00'}
];
let hoursData=DEFAULT_HOURS.map(day=>({...day}));
let settingsCache={};
let settingsSaving=false;
function settingsClient(){return window.supabaseClient||window.supabase;}
function settingsToast(message,type='success'){if(typeof showToast==='function')showToast(message,type);else alert(message);}
function settingsError(error,action){console.error('[Settings]',action,error);settingsToast(action+': '+(error?.message||'Unknown error'),'error');}
async function requireSettingsAdmin(){return Boolean(await requireActiveAdmin(false));}
async function readSettings(){
 const {data,error}=await settingsClient().from('admin_settings').select('setting_key,setting_value');
 if(error)throw error;
 settingsCache=Object.fromEntries((data||[]).map(row=>[row.setting_key,row.setting_value]));
}
async function saveSetting(key,value){
 const client=settingsClient();const {data:{user}}=await client.auth.getUser();
 const {error}=await client.from('admin_settings').upsert({setting_key:key,setting_value:value,updated_by:user?.id||null,updated_at:new Date().toISOString()},{onConflict:'setting_key'});
 if(error)throw error;settingsCache[key]=value;
}
function renderHoursGrid(){
 const grid=document.getElementById('hours-grid');if(!grid)return;
 grid.innerHTML=hoursData.map((day,index)=>`
 <div class="hours-row"><div class="hours-day">${day.day}</div>
 <label class="toggle" style="flex-shrink:0"><input type="checkbox" ${day.open?'checked':''} onchange="toggleDay(${index},this.checked)"><span class="toggle-slider"></span></label>
 <div class="hours-time" style="${day.open?'':'opacity:.35;pointer-events:none'}">
 <input aria-label="${day.day} opening time" type="time" value="${day.from}" onchange="hoursData[${index}].from=this.value">
 <span class="time-sep">to</span>
 <input aria-label="${day.day} closing time" type="time" value="${day.to}" onchange="hoursData[${index}].to=this.value">
 </div>${day.open?'':'<span class="hours-closed-label">Closed</span>'}</div>`).join('');
}
function toggleDay(index,open){hoursData[index].open=open;renderHoursGrid();}
function showPanel(id){
 document.querySelectorAll('.settings-panel').forEach(p=>p.classList.remove('active'));
 document.querySelectorAll('.settings-nav-item').forEach(p=>p.classList.remove('active'));
 document.getElementById('panel-'+id)?.classList.add('active');
 document.getElementById('snav-'+id)?.classList.add('active');
}
function populateSettings(){
 const cafe=settingsCache.cafe||{};
 for(const [id,key] of [['cafe-name','name'],['cafe-tagline','tagline'],['cafe-phone','phone'],['cafe-email','email'],['cafe-desc','description']]){
  const el=document.getElementById(id);if(el&&cafe[key]!=null)el.value=cafe[key];
 }
 hoursData=Array.isArray(settingsCache.hours)?settingsCache.hours:DEFAULT_HOURS.map(d=>({...d}));renderHoursGrid();
 const orders=settingsCache.orders||{};
 for(const [id,key,def] of [['toggle-asap','enableASAP',true],['toggle-scheduled','enableScheduled',true],['toggle-approval','requireApproval',true]]){
  const el=document.getElementById(id);if(el)el.checked=orders[key]??def;
 }
 for(const [id,key,def] of [['min-lead','minLead',60],['max-advance','maxAdvance',7],['max-slot','maxPerSlot',10]]){
  const el=document.getElementById(id);if(el)el.value=orders[key]??def;
 }
 const profile=settingsCache.adminProfile||{},name=document.getElementById('admin-name'),email=document.getElementById('admin-email');
 const user=window.currentUser||{};
 if(name)name.value=profile.displayName||user.name||user.user_metadata?.display_name||user.user_metadata?.full_name||'Admin';
 if(email)email.value=profile.email||user.email||'';
}
document.addEventListener('DOMContentLoaded',async()=>{
 createSidebar('settings');setHeaderDate();
 try{await window.supabaseAuthReady;if(!await requireSettingsAdmin())return;await readSettings();populateSettings();}
 catch(error){settingsError(error,'Unable to load settings');}
});
async function saveCafeInfo(){
 const value={name:document.getElementById('cafe-name').value.trim(),tagline:document.getElementById('cafe-tagline').value.trim(),phone:document.getElementById('cafe-phone').value.trim(),email:document.getElementById('cafe-email').value.trim(),description:document.getElementById('cafe-desc').value.trim()};
 if(!value.name){settingsToast('Cafe name is required.','error');return;}
 if(value.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)){settingsToast('Enter a valid cafe contact email.','error');return;}
 try{await saveSetting('cafe',value);settingsToast('Cafe information saved. Customer-facing cafe details are now updated.');}
 catch(error){settingsError(error,'Unable to save cafe information');}
}
async function resetCafeInfo(){
 const defaults={name:'M Coffee',tagline:'Your daily brew at Swinburne',phone:'082-000000',email:'mcoffee@swinburne.edu.my',description:''};
 for(const [id,key] of [['cafe-name','name'],['cafe-tagline','tagline'],['cafe-phone','phone'],['cafe-email','email'],['cafe-desc','description']])document.getElementById(id).value=defaults[key];
 await saveCafeInfo();
}
async function saveHours(){
 for(const day of hoursData){
  if(day.open&&(!day.from||!day.to||day.from>=day.to)){settingsToast(`Check the opening and closing time for ${day.day}.`,'error');return;}
 }
 try{await saveSetting('hours',hoursData);settingsToast('Operating hours saved and applied to checkout availability.');}
 catch(error){settingsError(error,'Unable to save operating hours');}
}
async function saveOrderSettings(){
 const minLead=Number(document.getElementById('min-lead').value);
 const maxAdvance=Number(document.getElementById('max-advance').value);
 const maxPerSlot=Number(document.getElementById('max-slot').value);
 if(!Number.isInteger(minLead)||minLead<0||minLead>10080||!Number.isInteger(maxAdvance)||maxAdvance<1||maxAdvance>60||!Number.isInteger(maxPerSlot)||maxPerSlot<1||maxPerSlot>200){
  settingsToast('Lead time must be 0–10080 minutes, booking window 1–60 days, and slot capacity 1–200.','error');return;
 }
 const value={enableASAP:document.getElementById('toggle-asap').checked,enableScheduled:document.getElementById('toggle-scheduled').checked,requireApproval:document.getElementById('toggle-approval').checked,minLead,maxAdvance,maxPerSlot};
 if(!value.enableASAP&&!value.enableScheduled){settingsToast('At least one pickup method must remain enabled.','error');return;}
 try{await saveSetting('orders',value);settingsToast('Order settings saved and applied to checkout validation.');}
 catch(error){settingsError(error,'Unable to save order settings');}
}
async function saveProfile(){
 const client=settingsClient(),displayName=document.getElementById('admin-name').value.trim(),email=document.getElementById('admin-email').value.trim().toLowerCase();
 const currentPassword=document.getElementById('curr-pw').value,newPassword=document.getElementById('new-pw').value,confirmPassword=document.getElementById('confirm-pw').value;
 if(!displayName||!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){settingsToast('Enter a valid display name and email.','error');return;}
 if((newPassword||confirmPassword)&&(!currentPassword||newPassword.length<8||newPassword!==confirmPassword)){settingsToast('Enter your current password and a matching new password of at least 8 characters.','error');return;}
 try{
  const {data:{user},error:userError}=await client.auth.getUser();if(userError)throw userError;
  if(newPassword||email!==String(user.email||'').toLowerCase()){
   const {error:verifyError}=await client.auth.signInWithPassword({email:user.email,password:currentPassword});
   if(verifyError)throw new Error('Current password is incorrect.');
  }
  const updates={data:{...(user.user_metadata||{}),display_name:displayName}};
  if(email!==String(user.email||'').toLowerCase())updates.email=email;
  if(newPassword)updates.password=newPassword;
  const {error:updateError}=await client.auth.updateUser(updates);if(updateError)throw updateError;
  const {error:employeeError}=await client.from('employees').update({name:displayName,email,updated_at:new Date().toISOString()}).eq('auth_id',user.id);
  if(employeeError)throw employeeError;
  await saveSetting('adminProfile',{displayName,email});
  ['curr-pw','new-pw','confirm-pw'].forEach(id=>document.getElementById(id).value='');
  settingsToast(email!==String(user.email||'').toLowerCase()?'Profile saved. Confirm the email change using the message sent to your new address.':'Admin profile saved.');
 }catch(error){settingsError(error,'Unable to save admin profile');}
}
