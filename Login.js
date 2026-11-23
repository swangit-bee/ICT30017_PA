if(typeof SUPABASE_URL==='undefined'||typeof SUPABASE_ANON_KEY==='undefined')throw new Error('Supabase configuration missing.');
const client=window.supabaseClient||window.supabase?.createClient?.(SUPABASE_URL,SUPABASE_ANON_KEY);
if(!client)throw new Error('Supabase client failed to initialize.');
window.supabaseClient=client;
function isSupabaseNetworkError(error){const message=String(error?.message||error||'');return error?.name==='AuthRetryableFetchError'||/Load failed|network connection was lost|fetch/i.test(message);}
function wait(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
async function signInWithRetry(email,password,attempts=3){
 let lastError=null;
 for(let attempt=1;attempt<=attempts;attempt++){
  if(location.protocol==='file:')return {error:new Error('Serve the site over HTTP(S), not file://.')};
  try{const result=await client.auth.signInWithPassword({email,password});if(!result.error)return result;lastError=result.error;if(!isSupabaseNetworkError(result.error)||attempt===attempts)return result;}
  catch(error){lastError=error;if(!isSupabaseNetworkError(error)||attempt===attempts)return {error};}
  await wait(500*Math.pow(2,attempt-1));
 }
 return {error:lastError};
}
async function findEmployee(user){
 const {data,error}=await client.from('employees').select('id,auth_id,name,email,role,status,password_setup_required,dashboard_access').eq('auth_id',user.id).maybeSingle();
 if(error)throw error;if(data)return data;
 const {data:byEmail,error:emailError}=await client.from('employees').select('id,auth_id,name,email,role,status,password_setup_required').ilike('email',String(user.email||'').toLowerCase()).maybeSingle();
 if(emailError)throw emailError;return byEmail||null;
}
document.addEventListener('DOMContentLoaded',async()=>{
 await window.supabaseAuthReady;
 const form=document.getElementById('loginForm'),message=document.getElementById('message'),button=document.getElementById('loginBtn'),emailInput=document.getElementById('email'),passwordInput=document.getElementById('password'),toggle=document.getElementById('togglePassword'),forgot=document.querySelector('.forgot-link');
 toggle?.addEventListener('click',()=>{const show=passwordInput.type==='password';passwordInput.type=show?'text':'password';toggle.textContent=show?'Hide':'Show';});
 forgot?.addEventListener('click',async event=>{
  event.preventDefault();const email=emailInput.value.trim().toLowerCase();
  if(!email){message.className='error';message.textContent='Enter your email first.';return;}
  try{const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:`${location.origin}/staff-set-password.html`});if(error)throw error;message.className='success';message.textContent='Password reset email sent.';}
  catch(error){message.className='error';message.textContent=error.message||'Unable to send reset email.';}
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();const email=emailInput.value.trim().toLowerCase(),password=passwordInput.value;
  message.textContent='';message.className='';
  if(!email||!password){message.className='error';message.textContent='Enter email and password.';return;}
  button.disabled=true;button.textContent='Logging in…';
  try{
   if(!navigator.onLine)throw new Error('You appear to be offline.');
   const {data,error}=await signInWithRetry(email,password);
   if(error){if(isSupabaseNetworkError(error))throw new Error('Unable to reach Supabase. Check your connection.');throw error;}
   if(!data?.user)throw new Error('Sign in failed.');
   const employee=await findEmployee(data.user);
   if(!employee){await client.auth.signOut();throw new Error('No employee profile is linked to this account. Contact the administrator.');}
   const status=String(employee.status||'').toLowerCase(),role=String(employee.role||'').toLowerCase();
   if(['suspended','deleted','pending'].includes(status)||!['active','approved','invited'].includes(status)){
    await client.auth.signOut();throw new Error(`Your account is ${status||'inactive'}. Contact the administrator.`);
   }
   if(status==='invited'&&!['staff','admin'].includes(role)){await client.auth.signOut();throw new Error('This invitation role is not supported.');}
   if(status==='invited'&&employee.password_setup_required!==false){
    message.className='success';message.textContent='Invitation verified. Set your permanent password…';
    setTimeout(()=>location.href='staff-set-password.html',400);return;
   }
   if(status!=='active'&&status!=='approved'){await client.auth.signOut();throw new Error('Your account is not active.');}
   if(!['owner','admin','staff'].includes(role)){await client.auth.signOut();throw new Error('This account has no valid portal role.');}
   if(role==='staff'&&employee.dashboard_access!==true){await client.auth.signOut();throw new Error('Dashboard access has not been enabled for your staff account. Please contact the Owner/Admin.');}
   try{sessionStorage.setItem('mcoffee-staff-session',JSON.stringify({user:{id:data.user.id,email:data.user.email,role}}));}catch(_){}
   message.className='success';message.textContent='Login successful. Redirecting…';
   setTimeout(()=>location.href=['owner','admin'].includes(role)?'admin-dashboard.html':'admin-orders.html',500);
  }catch(error){message.className='error';message.textContent=error.message||'Unable to sign in.';passwordInput.value='';}
  finally{button.disabled=false;button.textContent='Login';passwordInput.type='password';if(toggle)toggle.textContent='Show';}
 });
});
