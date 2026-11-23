// Shared admin-only route guard. Server-side RPCs and RLS remain the final authority.
async function requireActiveAdmin(redirect=true){
 const client=window.supabaseClient||window.supabase;
 if(!client?.auth)throw new Error('Supabase client is unavailable.');
 await window.supabaseAuthReady;
 const {data:{session},error}=await client.auth.getSession();
 if(error)throw error;
 if(!session?.user){if(redirect)window.location.href='Login.html';return null;}
 const {data:employee,error:profileError}=await client.from('employees')
  .select('id,auth_id,name,email,role,status').eq('auth_id',session.user.id).maybeSingle();
 if(profileError)throw profileError;
 if(!['admin','owner'].includes(String(employee?.role||'').toLowerCase())||!['active','approved'].includes(String(employee?.status||'').toLowerCase())){
  if(redirect){await client.auth.signOut();window.location.href='Login.html';}
  return null;
 }
 window.currentUser={...session.user,role:String(employee.role).toLowerCase(),employeeId:employee.id,name:employee.name};
 return employee;
}
