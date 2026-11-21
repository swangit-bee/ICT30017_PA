document.addEventListener('DOMContentLoaded',async()=>{
 const client=window.supabaseClient||window.supabase;
 const message=document.getElementById('message');
 const button=document.getElementById('btn-submit');
 const cancel=document.getElementById('cancel-link');
 try{
  await window.supabaseAuthReady;
  const {data:{session},error}=await client.auth.getSession();
  if(error)throw error;
  if(!session?.user){window.location.href='Login.html';return;}
  const {data:employee,error:profileError}=await client.from('employees')
   .select('id,name,email,role,status,password_setup_required').eq('auth_id',session.user.id).maybeSingle();
  if(profileError)throw profileError;
  if(!employee||employee.role!=='staff'){message.textContent='No invited staff profile found for this account.';return;}
  if(employee.status==='active'&&!employee.password_setup_required){window.location.href='staff-ordermanagement.html';return;}
  if(employee.status!=='invited'){message.textContent='This invitation is no longer active. Contact the administrator.';return;}
  button.addEventListener('click',async()=>{
   const password=document.getElementById('new-password').value;
   const confirm=document.getElementById('confirm-password').value;
   if(password.length<8){message.textContent='Password must be at least 8 characters.';return;}
   if(password!==confirm){message.textContent='Passwords do not match.';return;}
   button.disabled=true;
   try{
    const {error:updateError}=await client.auth.updateUser({password,data:{display_name:employee.name}});
    if(updateError)throw updateError;
    const {error:completeError}=await client.rpc('complete_staff_password_setup');
    if(completeError)throw completeError;
    try{sessionStorage.setItem('mcoffee-staff-session',JSON.stringify({user:{id:session.user.id,email:employee.email,role:'staff'}}));}catch(_){}
    message.style.color='green';message.textContent='Password set successfully. Redirecting…';
    setTimeout(()=>window.location.href='staff-ordermanagement.html',800);
   }catch(error){message.textContent=error.message||'Unable to set password.';button.disabled=false;}
  });
  cancel.addEventListener('click',async e=>{e.preventDefault();await client.auth.signOut();window.location.href='Login.html';});
 }catch(error){message.textContent=error.message||'Unable to verify invitation.';}
});