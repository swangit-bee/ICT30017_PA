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

let resolveSupabaseAuthReady;
window.supabaseAuthReady = new Promise(resolve => {
  resolveSupabaseAuthReady = resolve;
});

function clearCachedStaffSession() {
  try {
    sessionStorage.removeItem('mcoffee-staff-session');
  } catch (error) {
    console.warn('[Supabase] Failed to clear legacy cached staff session:', error.message);
  }
}

// Legacy cache may exist from earlier versions. It is never used to grant access.
clearCachedStaffSession();

async function fetchUserRole(userId) {
  try {
    if (!userId || !window.currentUser?.email) {
      throw new Error('A valid authenticated user is required.');
    }

    // Prefer the immutable Auth UUID link. Email is a fallback for legacy invited
    // accounts only; role and active status are always read from the database.
    let { data, error } = await supabaseClient
      .from('employees')
      .select('id, name, email, role, status, auth_id, password_setup_required')
      .eq('auth_id', userId)
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      const email = String(window.currentUser.email).trim().toLowerCase();
      const fallback = await supabaseClient
        .from('employees')
        .select('id, name, email, role, status, auth_id, password_setup_required')
        .ilike('email', email)
        .maybeSingle();

      if (fallback.error) throw fallback.error;
      data = fallback.data;
    }

    if (!data) {
      window.currentUser.role = 'public';
      window.currentUser.employee = null;
      window.supabaseAuthenticated = true;
      return null;
    }

    const status = String(data.status || '').toLowerCase();
    const role = String(data.role || '').toLowerCase();

    if (data.auth_id && data.auth_id !== userId) {
      throw new Error('This employee profile is linked to a different Auth account.');
    }

    window.currentUser.role = role;
    window.currentUser.employee = data;
    window.supabaseAuthenticated = true;

    if (status !== 'active') {
      window.currentUser.role = 'inactive';
    }

    return data;
  } catch (error) {
    console.error('[Supabase] Error fetching employee role:', error.message);
    window.currentUser.role = 'public';
    window.currentUser.employee = null;
    window.supabaseAuthenticated = true;
    return null;
  }
}

let authReadyResolved = false;
function resolveAuthReadyOnce() {
  if (authReadyResolved) return;
  authReadyResolved = true;
  if (resolveSupabaseAuthReady) resolveSupabaseAuthReady();
}

function scheduleEmployeeRoleLookup(user) {
  window.currentUser = user;
  window.supabaseAuthenticated = true;

  // Run after the auth callback returns. Supabase advises against making
  // additional Supabase calls while its onAuthStateChange callback is running.
  setTimeout(async () => {
    try {
      await fetchUserRole(user.id);
    } finally {
      resolveAuthReadyOnce();
    }
  }, 0);
}

supabaseClient.auth.onAuthStateChange((event, session) => {
  console.info(`[Supabase] Auth state changed. Event: ${event}`);

  if (session?.user && event !== 'SIGNED_OUT') {
    scheduleEmployeeRoleLookup(session.user);
    return;
  }

  if (event === 'SIGNED_OUT') {
    window.currentUser = null;
    window.supabaseAuthenticated = false;
    clearCachedStaffSession();
  }

  resolveAuthReadyOnce();
});

(async function restoreSupabaseSession() {
  try {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;

    if (data?.session?.user) {
      window.currentUser = data.session.user;
      window.supabaseAuthenticated = true;
      await fetchUserRole(data.session.user.id);
    } else {
      window.currentUser = null;
      window.supabaseAuthenticated = false;
    }
  } catch (error) {
    console.error('[Supabase] Error restoring session:', error.message);
    window.currentUser = null;
    window.supabaseAuthenticated = false;
  } finally {
    resolveAuthReadyOnce();
  }
})();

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
