// supabase-client.js

// Initialize the Supabase client
const supabaseLib = window.supabase;
const supabase = supabaseLib.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window.supabase = supabase;
window.supabaseClient = supabase;

// ── Global State ───────────────────────────────────────────────────────────────
window.supabaseAuthenticated = false;
window.currentUser = null;

// ── Authentication Management ────────────────────────────────────────────────
supabase.auth.onAuthStateChange((event, session) => {
  console.info(`[Supabase] Auth state changed. Event: ${event}`);
  
  if (event === 'SIGNED_IN' && session) {
    window.currentUser = session.user;
    window.supabaseAuthenticated = true;
    console.info(`[Supabase] ✓ User signed in:`, window.currentUser.email);
    // Optionally, fetch user role from 'employees' table and store it globally
    fetchUserRole(window.currentUser.id);
  } else if (event === 'SIGNED_OUT') {
    window.currentUser = null;
    window.supabaseAuthenticated = false;
    console.info('[Supabase] User signed out.');
    // Redirect to login page if not already there
    if (!window.location.pathname.includes('admin-login.html')) {
      // window.location.href = 'admin-login.html';
    }
  }
});

/**
 * Fetches the user's role from the 'employees' table.
 * @param {string} userId - The UUID of the logged-in user.
 */
async function fetchUserRole(userId) {
  try {
    const { data, error } = await supabase
      .from('employees')
      .select('role')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (data) {
      window.currentUser.role = data.role;
      console.info(`[Supabase] ✓ User role loaded: '${data.role}'`);
    } else {
      console.warn(`[Supabase] No role found for user ID: ${userId}`);
      window.currentUser.role = 'public';
    }
  } catch (error) {
    console.error('[Supabase] Error fetching user role:', error.message);
    window.currentUser.role = 'public';
  }
}

/**
 * Signs in a user with email and password.
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{user: object, error: object}>}
 */
async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  return { user: data?.user, error };
}

/**
 * Signs out the current user.
 */
async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error('[Supabase] Error signing out:', error.message);
  }
}

console.info('[Supabase] Supabase client initialized.');
