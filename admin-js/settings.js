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
let settingsSavedAt={};
const dirtySettingsSections=new Set();
let settingsSaving=false;
function settingsClient(){return window.supabaseClient||window.supabase;}
function settingsToast(message,type='success'){if(typeof showToast==='function')showToast(message,type);else alert(message);}
function settingsError(error,action){console.error('[Settings]',action,error);settingsToast(action+': '+(error?.message||'Unknown error'),'error');}
async function requireSettingsAdmin(){return Boolean(await requireActiveAdmin());}
async function readSettings(){
 const {data,error}=await settingsClient().from('admin_settings').select('setting_key,setting_value,updated_at');
 if(error)throw error;
 settingsCache=Object.fromEntries((data||[]).map(row=>[row.setting_key,row.setting_value]));
 settingsSavedAt=Object.fromEntries((data||[]).map(row=>[row.setting_key,row.updated_at]));
}
async function saveSetting(key,value){
 const client=settingsClient();const {data:{user}}=await client.auth.getUser();
 const {error}=await client.from('admin_settings').upsert({setting_key:key,setting_value:value,updated_by:user?.id||null,updated_at:new Date().toISOString()},{onConflict:'setting_key'});
 if(error)throw error;settingsCache[key]=value;settingsSavedAt[key]=new Date().toISOString();
}
function formatSettingsSaved(value){
 if(!value)return 'Not saved yet';
 const date=new Date(value);
 return Number.isNaN(date.getTime())?'Not saved yet':date.toLocaleString('en-MY',{timeZone:'Asia/Kuching',dateStyle:'medium',timeStyle:'short'});
}
function updateSavedLabel(id,value){
 const el=document.getElementById(id);if(el)el.textContent='Last saved: '+formatSettingsSaved(value);
}
function markSettingsSaved(section,key){
 const card=document.getElementById('card-'+section);
 if(card)dirtySettingsSections.delete(card.id);
 updateSavedLabel('saved-'+section,settingsSavedAt[key]||new Date().toISOString());
 const notice=document.getElementById('settings-unsaved');
 if(notice)notice.hidden=dirtySettingsSections.size===0;
}
function markSettingsDirty(event){
 const card=event.target.closest?.('.settings-card');
 if(!card)return;
 dirtySettingsSections.add(card.id||'settings');
 const notice=document.getElementById('settings-unsaved');if(notice)notice.hidden=false;
}
document.addEventListener('input',markSettingsDirty);
document.addEventListener('change',markSettingsDirty);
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
 for(const [id,key] of [['cafe-name','name'],['cafe-tagline','tagline'],['cafe-address','address'],['cafe-phone','phone'],['cafe-email','email'],['cafe-desc','description']]){
  const el=document.getElementById(id);if(el&&cafe[key]!=null)el.value=cafe[key];
 }
 hoursData=Array.isArray(settingsCache.hours)?settingsCache.hours:DEFAULT_HOURS.map(d=>({...d}));renderHoursGrid();
 updateSavedLabel('saved-cafe',settingsSavedAt.cafe);
 updateSavedLabel('saved-hours',settingsSavedAt.hours);
 updateSavedLabel('saved-orders',settingsSavedAt.orders);
 updateSavedLabel('saved-storefront',settingsSavedAt.storefront);
 updateSavedLabel('saved-profile',settingsSavedAt.adminProfile);
 const storefront=settingsCache.storefront||{};
 const accepting=document.getElementById('toggle-store-open'),pauseMessage=document.getElementById('pause-message');
 if(accepting)accepting.checked=storefront.status!=='paused';
 if(pauseMessage)pauseMessage.value=storefront.pauseMessage||'';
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
 try{
  await window.supabaseAuthReady;
  if(!await requireSettingsAdmin())return;
  await readSettings();
  populateSettings();
  let goal,goalError;
  const details=await settingsClient().rpc('get_dashboard_sales_goal_details');
  if(!details.error)goal=details.data;
  else{
   const fallback=await settingsClient().rpc('get_dashboard_sales_goal');
   if(fallback.error)throw fallback.error;
   goal=fallback.data;
  }
  const goalInput=document.getElementById('daily-sales-goal');
  if(goalInput)goalInput.value=Number(goal?.goal??1500);
  settingsSavedAt.daily_sales_goal=goal?.updated_at||null;
  updateSavedLabel('saved-goal',settingsSavedAt.daily_sales_goal);
 }catch(error){settingsError(error,'Unable to load settings');}
});
async function saveCafeInfo(){
 const value={name:document.getElementById('cafe-name').value.trim(),address:document.getElementById('cafe-address').value.trim(),tagline:document.getElementById('cafe-tagline').value.trim(),phone:document.getElementById('cafe-phone').value.trim(),email:document.getElementById('cafe-email').value.trim(),description:document.getElementById('cafe-desc').value.trim()};
 if(!value.name){settingsToast('Cafe name is required.','error');return;}
 if(value.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)){settingsToast('Enter a valid cafe contact email.','error');return;}
 try{await saveSetting('cafe',value);markSettingsSaved('cafe','cafe');settingsToast('Cafe information saved. Customer-facing cafe details are now updated.');}
 catch(error){settingsError(error,'Unable to save cafe information');}
}
async function resetCafeInfo(){
 const defaults={name:'M Coffee',address:'Ground Floor, Swinburne University Sarawak Campus, Jalan Simpang Tiga, 93350 Kuching',tagline:'Your daily brew at Swinburne',phone:'082-000000',email:'mcoffee@swinburne.edu.my',description:''};
 for(const [id,key] of [['cafe-name','name'],['cafe-tagline','tagline'],['cafe-address','address'],['cafe-phone','phone'],['cafe-email','email'],['cafe-desc','description']])document.getElementById(id).value=defaults[key];
 await saveCafeInfo();
}
async function saveHours(){
 const expected=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
 if(expected.some(day=>!hoursData.some(row=>row.day===day))){settingsToast('Operating hours must include Monday through Sunday.','error');return;}
 for(const day of hoursData){
  if(day.open&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(day.from||'')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(day.to||'')||day.from>=day.to)){
   settingsToast(`Check the opening and closing time for ${day.day}. Closing must be later than opening.`,'error');return;
  }
 }
 try{await saveSetting('hours',hoursData);markSettingsSaved('hours','hours');settingsToast('Operating hours saved and applied to checkout availability.');}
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
 try{await saveSetting('orders',value);markSettingsSaved('orders','orders');settingsToast('Order settings saved and applied to checkout validation.');}
 catch(error){settingsError(error,'Unable to save order settings');}
}
async function saveStorefrontSettings(){
 const accepting=document.getElementById('toggle-store-open').checked;
 const pauseMessage=document.getElementById('pause-message').value.trim();
 const value={status:accepting?'open':'paused',pauseMessage};
 try{await saveSetting('storefront',value);markSettingsSaved('storefront','storefront');settingsToast(accepting?'Online orders are accepting again.':'Online orders have been paused for customers.');}
 catch(error){settingsError(error,'Unable to save storefront status');}
}
async function saveDailySalesGoal(){
 const goal=Number(document.getElementById('daily-sales-goal').value);
 if(!Number.isFinite(goal)||goal<100||goal>1000000){settingsToast('Daily sales target must be between RM100 and RM1,000,000.','error');return;}
 try{
  const {error}=await settingsClient().rpc('save_dashboard_sales_goal',{p_goal:goal});
  if(error)throw error;
  settingsSavedAt.daily_sales_goal=new Date().toISOString();
  markSettingsSaved('goal','daily_sales_goal');
  settingsToast('Daily sales target saved. Dashboard (Page 01) uses this same target.');
 }catch(error){settingsError(error,'Unable to save daily sales target');}
}
async function saveProfile(){
 const client=settingsClient(),displayName=document.getElementById('admin-name').value.trim(),email=document.getElementById('admin-email').value.trim().toLowerCase();
 const currentPassword=document.getElementById('curr-pw').value,newPassword=document.getElementById('new-pw').value,confirmPassword=document.getElementById('confirm-pw').value;
 const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
 if(!displayName||!email||!emailPattern.test(email)){settingsToast('Enter a valid display name and email.','error');return;}
 if((newPassword||confirmPassword)&&(!currentPassword||newPassword.length<8||newPassword!==confirmPassword)){settingsToast('Enter your current password and a matching new password of at least 8 characters.','error');return;}
 try{
  const {data:{user},error:userError}=await client.auth.getUser();if(userError||!user)throw userError||new Error('Your admin session has expired. Sign in again.');
  const emailChanged=email!==String(user.email||'').toLowerCase();
  if(newPassword||emailChanged){
   if(!currentPassword)throw new Error('Enter your current password to change your password or login email.');
   const {error:verifyError}=await client.auth.signInWithPassword({email:user.email,password:currentPassword});
   if(verifyError)throw new Error('Current password is incorrect. No profile changes were saved.');
  }
  const updates={data:{...(user.user_metadata||{}),display_name:displayName,full_name:displayName}};
  if(emailChanged)updates.email=email;
  if(newPassword)updates.password=newPassword;
  const {error:updateError}=await client.auth.updateUser(updates);if(updateError)throw updateError;
  const {error:syncError}=await client.rpc('sync_admin_profile',{p_display_name:displayName,p_email:email});
  if(syncError)throw new Error('Supabase Auth was updated, but employee profile sync failed. Contact an Owner/Admin before signing out. Details: '+syncError.message);
  await saveSetting('adminProfile',{displayName,email});
  ['curr-pw','new-pw','confirm-pw'].forEach(id=>document.getElementById(id).value='');
  markSettingsSaved('profile','adminProfile');
  settingsToast(emailChanged?'Profile saved. Supabase Auth may require you to confirm the new email before it becomes your login email. Your employee admin link remains tied to your Auth user ID.':'Admin profile saved.');
 }catch(error){settingsError(error,'Unable to save admin profile');}
}
