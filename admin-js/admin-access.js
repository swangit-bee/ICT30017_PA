// Shared role-aware access checks. Database RPCs/RLS remain the final authority.
async function getAuthenticatedEmployee(){
 const client=window.supabaseClient||window.supabase;
 if(!client?.auth)throw new Error('Supabase client is unavailable.');
 await window.supabaseAuthReady;
 const {data:{session},error}=await client.auth.getSession();
 if(error)throw error;
 if(!session?.user)return {client,session:null,employee:null};
 const {data:employee,error:profileError}=await client.from('employees')
  .select('id,auth_id,name,email,role,status,dashboard_access')
  .eq('auth_id',session.user.id).maybeSingle();
 if(profileError)throw profileError;
 return {client,session,employee};
}

async function requireActiveAdmin(redirect=true){
 const {client,session,employee}=await getAuthenticatedEmployee();
 if(!session?.user){if(redirect)window.location.href='Login.html';return null;}
 const role=String(employee?.role||'').toLowerCase();
 const status=String(employee?.status||'').toLowerCase();
 if(!employee||!['admin','owner'].includes(role)||!['active','approved'].includes(status)){
  if(redirect)window.location.href='Login.html';
  return null;
 }
 window.currentUser={...session.user,role,employeeId:employee.id,name:employee.name,dashboardAccess:employee.dashboard_access===true};
 return employee;
}

async function requireOperationalPageAccess(pageId,redirect=true){
 const client=window.supabaseClient||window.supabase;
 if(!client?.auth)throw new Error('Supabase client is unavailable.');
 await window.supabaseAuthReady;
 const {data:{session},error}=await client.auth.getSession();
 if(error)throw error;
 if(!session?.user){if(redirect)window.location.href='Login.html';return null;}
 const {data:profile,error:accessError}=await client.rpc('get_dashboard_access');
 if(accessError){
  if(redirect)window.location.href='Login.html';
  throw accessError;
 }
 const role=String(profile?.role||'').toLowerCase();
 const isAdmin=['owner','admin'].includes(role);
 const isAuthorizedStaff=role==='staff'&&profile?.dashboard_access===true;
 const allowedPages=['dashboard','orders','menu'];
 if(!profile?.employee_id||(!isAdmin&&(!isAuthorizedStaff||!allowedPages.includes(pageId)))){
  if(redirect)window.location.href='Login.html';
  return null;
 }
 const employee={...profile,role};
 window.currentUser={...session.user,role,employeeId:profile.employee_id,name:profile.name,dashboardAccess:profile.dashboard_access===true};
 if(typeof applySidebarAccess==='function')applySidebarAccess(employee);
 return employee;
}
