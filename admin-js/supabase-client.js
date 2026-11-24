// supabase-client.js

// Initialize the Supabase client
// Note: avoid creating a global `supabase` const that may shadow the library global
const supabaseLib = window.supabase;
const supabaseClient = supabaseLib.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
// Expose the client under a non-conflicting name and also set `window.supabase` to the client
// for compatibility with existing code that expects `supabase.from(...)` to work.
window.supabaseLib = supabaseLib;
window.supabaseClient = supabaseClient;
window.supabase = supabaseClient;
// Also expose globally for backward compatibility
globalThis.supabase = supabaseClient;

// ── Global State ───────────────────────────────────────────────────────────────
window.supabaseAuthenticated = false;
window.currentUser = null;

const STAFF_SESSION_STORAGE_KEY = 'mcoffee-staff-session';

let resolveSupabaseAuthReady;
window.supabaseAuthReady = new Promise(resolve => {
  resolveSupabaseAuthReady = resolve;
});

function readCachedStaffSession() {
  try {
    const rawValue = sessionStorage.getItem(STAFF_SESSION_STORAGE_KEY);
    if (!rawValue) return null;

    const parsed = JSON.parse(rawValue);
    if (!parsed?.user?.id) return null;

    return parsed;
  } catch (error) {
    console.warn('[Supabase] Failed to read cached staff session:', error.message);
    return null;
  }
}

function cacheStaffSession(user, role, employee = {}) {
  if (!user?.id) return;

  try {
    sessionStorage.setItem(STAFF_SESSION_STORAGE_KEY, JSON.stringify({
      user: {
        id: user.id,
        email: user.email || '',
        role: role || user.role || '',
        employeeId: employee.id || user.employeeId || null,
        dashboardAccess: employee.dashboard_access === true
      }
    }));
  } catch (error) {
    console.warn('[Supabase] Failed to cache staff session:', error.message);
  }
}

function clearCachedStaffSession() {
  try {
    sessionStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
  } catch (error) {
    console.warn('[Supabase] Failed to clear cached staff session:', error.message);
  }
}

function hydrateCachedStaffSession() {
  const cached = readCachedStaffSession();
  if (!cached?.user?.id) return false;

  window.currentUser = {
    ...cached.user,
    role: cached.user.role || window.currentUser?.role || 'staff',
    employeeId: cached.user.employeeId || null,
    dashboardAccess: cached.user.dashboardAccess === true
  };
  window.supabaseAuthenticated = true;
  return true;
}

hydrateCachedStaffSession();

// ── Authentication Management ────────────────────────────────────────────────
supabaseClient.auth.onAuthStateChange((event, session) => {
  console.info(`[Supabase] Auth state changed. Event: ${event}`);

  if (session?.user && event !== 'SIGNED_OUT') {
    window.currentUser = session.user;
    window.supabaseAuthenticated = true;
    console.info(`[Supabase] ✓ User signed in:`, window.currentUser.email);
    fetchUserRole(window.currentUser.id).finally(() => {
      if (resolveSupabaseAuthReady) resolveSupabaseAuthReady();
    });
    return;
  }

  if (event === 'SIGNED_OUT') {
    window.currentUser = null;
    window.supabaseAuthenticated = false;
    clearCachedStaffSession();
    console.info('[Supabase] User signed out.');
    if (resolveSupabaseAuthReady) resolveSupabaseAuthReady();
    // Redirect to login page if not already there
    if (!window.location.pathname.includes('admin-login.html')) {
      // window.location.href = 'admin-login.html';
    }
  }
});

// Restore auth state on page load in case the session already exists.
supabaseClient.auth.getSession().then(({ data, error }) => {
  if (error) {
    console.error('[Supabase] Error restoring session:', error.message);
    return;
  }

  const session = data?.session;
  if (session?.user) {
    window.currentUser = session.user;
    window.supabaseAuthenticated = true;
    console.info(`[Supabase] ✓ Restored session for:`, window.currentUser.email);
    fetchUserRole(window.currentUser.id).finally(() => {
      if (resolveSupabaseAuthReady) resolveSupabaseAuthReady();
    });
    return;
  }

  if (resolveSupabaseAuthReady) resolveSupabaseAuthReady();
});

/**
 * Fetches the user's role from the 'employees' table.
 * @param {string} userId - The UUID of the logged-in user.
 */
async function fetchUserRole(userId) {
  try {
    const email=String(window.currentUser?.email||'').trim().toLowerCase();
    const {data,error}=await supabaseClient.from('employees')
      .select('id,auth_id,email,role,status,name,password_setup_required,dashboard_access')
      .eq('auth_id',userId).maybeSingle();
    if(error)throw error;
    const profile=data;
    if(!profile||!['active','approved'].includes(String(profile.status||'').toLowerCase())){
      window.currentUser.role='public';
      clearCachedStaffSession();
      return;
    }
    window.currentUser.role=profile.role;
    window.currentUser.employeeId=profile.id;
    window.currentUser.name=profile.name;
    window.currentUser.dashboardAccess=profile.dashboard_access===true;
    cacheStaffSession(window.currentUser,profile.role,profile);
  } catch(error) {
    console.error('[Supabase] Error fetching active employee profile:',error.message);
    window.currentUser.role='public';
    clearCachedStaffSession();
  }
}

/**
 * Signs in a user with email and password.
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{user: object, error: object}>}
 */
async function signIn(email, password) {
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  return { user: data?.user, error };
}

/**
 * Signs out the current user.
 */
async function signOut() {
  const { error } = await supabaseClient.auth.signOut();
  if (error) {
    console.error('[Supabase] Error signing out:', error.message);
  }
}

console.info('[Supabase] Supabase client initialized.');
