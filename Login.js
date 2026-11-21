// Ensure supabase config is present
if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_ANON_KEY === 'undefined') {
  throw new Error('Supabase configuration missing. Ensure supabase-config.js is loaded before this script.');
}

// Create or reuse a Supabase client depending on how the app initialized the library.
// Use a local `client` variable to avoid colliding with a global `supabaseClient`
let client;
if (window.supabaseClient) {
  client = window.supabaseClient;
} else if (window.supabase && typeof window.supabase.from === 'function') {
  client = window.supabase; // already a client instance
} else if (window.supabase && typeof window.supabase.createClient === 'function') {
  client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
} else {
  throw new Error('Supabase library failed to load. Check your network connection and the CDN script URL.');
}

function isSupabaseNetworkError(error) {
  const message = String(error?.message || error || '');
  return error?.name === 'AuthRetryableFetchError' || /Load failed|network connection was lost|fetch/i.test(message);
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function signInWithRetry(email, password, attempts = 3) {
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    // If the page is served via file:// it's common to hit network issues in some browsers.
    if (window.location && window.location.protocol === 'file:') {
      return { data: null, error: new Error('The app is being served from file://. Serve the site over HTTP(S) (e.g. `npx http-server`) and try again.') };
    }

    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });

      if (!error) return { data, error: null };

      lastError = error;

      if (!isSupabaseNetworkError(error) || attempt === attempts) {
        return { data: null, error };
      }
    } catch (err) {
      // Network-level fetch failures will throw
      lastError = err;
      if (!isSupabaseNetworkError(err) || attempt === attempts) {
        return { data: null, error: err };
      }
    }

    // Exponential backoff between retries
    await wait(500 * Math.pow(2, attempt - 1));
  }

  return { data: null, error: lastError };
}

document.addEventListener('DOMContentLoaded', async () => {
  const loginForm = document.getElementById('loginForm');
  const message = document.getElementById('message');
  const loginBtn = document.getElementById('loginBtn');
  const togglePassword = document.getElementById('togglePassword');
  const passwordInput = document.getElementById('password');
  const forgotLink = document.querySelector('.forgot-link');
  const emailInput = document.getElementById('email');

  const waitForSupabase = () => new Promise(resolve => {
    const timer = setInterval(() => {
      if (typeof supabase !== 'undefined') {
        clearInterval(timer);
        resolve();
      }
    }, 100);
  });

  await waitForSupabase();

  const findStaffProfile = async (email, userId) => {
    const { data, error } = await client.from('employees')
      .select('id, auth_id, role, status, email, name')
      .eq('auth_id', userId).maybeSingle();
    if (error) throw error;
    if (data) return data;
    const { data: byEmail, error: emailError } = await client.from('employees')
      .select('id, auth_id, role, status, email, name')
      .ilike('email', String(email || '').trim().toLowerCase()).maybeSingle();
    if (emailError) throw emailError;
    return byEmail || null;
  };
