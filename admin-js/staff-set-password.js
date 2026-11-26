document.addEventListener('DOMContentLoaded',async()=>{
 const client=window.supabaseClient||window.supabase;
 const message=document.getElementById('message');
 const button=document.getElementById('btn-submit');
 const cancel=document.getElementById('cancel-link');
 let destination='Login.html';
 try{
  await window.supabaseAuthReady;
  const {data:{session},error}=await client.auth.getSession();
  if(error)throw error;
  if(!session?.user){window.location.href='Login.html';return;}
  const {data:employee,error:profileError}=await client.from('employees')
   .select('id,name,email,role,status,password_setup_required').eq('auth_id',session.user.id).maybeSingle();
  if(profileError)throw profileError;
  if(!employee||!['staff','admin','owner'].includes(String(employee.role||'').toLowerCase())){message.textContent='No staff or administrator profile is linked to this account.';return;}
  const status=String(employee.status||'').toLowerCase();
  const invitedStaff=['staff','admin'].includes(String(employee.role||'').toLowerCase())&&status==='invited';
  const activeAccount=['active','approved'].includes(status);
  if(!invitedStaff&&!activeAccount){message.textContent='This account is not active. Contact the administrator.';return;}
  destination=['owner','admin'].includes(String(employee.role||'').toLowerCase())?'admin-dashboard.html':'staff-ordermanagement.html';
  if(activeAccount&&!employee.password_setup_required)message.textContent='Set a new password for your account.';
  else message.textContent='Create your permanent staff password.';
  button.addEventListener('click',async()=>{
   const password=document.getElementById('new-password').value;
   const confirm=document.getElementById('confirm-password').value;
   if(password.length<8){message.textContent='Password must be at least 8 characters.';return;}
   if(password!==confirm){message.textContent='Passwords do not match.';return;}
   button.disabled=true;
   try{
    const {error:updateError}=await client.auth.updateUser({password,data:{display_name:employee.name}});
    if(updateError)throw updateError;
    if(invitedStaff){
     const {error:completeError}=await client.rpc('complete_staff_password_setup');
     if(completeError)throw completeError;
    }
    message.style.color='green';message.textContent='Password updated successfully. Redirecting…';
    setTimeout(()=>window.location.href=destination,800);
   }catch(error){message.textContent=error.message||'Unable to update password.';button.disabled=false;}
  });
  cancel.addEventListener('click',async event=>{event.preventDefault();await client.auth.signOut();window.location.href='Login.html';});
 }catch(error){message.textContent=error.message||'Unable to verify this account.';}
});