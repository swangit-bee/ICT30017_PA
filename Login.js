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
    // Resolve the employee using the immutable Auth UUID first.
    const { data: byAuthId, error: byAuthIdError } = await client
      .from('employees')
      .select('id, role, status, email, auth_id, password_setup_required')
      .eq('auth_id', userId)
      .maybeSingle();

    if (byAuthIdError) throw byAuthIdError;
    if (byAuthId) return byAuthId;

    // Email fallback supports legacy invited profiles that are not yet linked.
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const { data: byEmail, error: byEmailError } = await client
      .from('employees')
      .select('id, role, status, email, auth_id, password_setup_required')
      .ilike('email', normalizedEmail)
      .maybeSingle();

    if (byEmailError) throw byEmailError;
    if (byEmail?.auth_id && byEmail.auth_id !== userId) {
      throw new Error('This employee profile is linked to a different login account.');
    }

    return byEmail || null;
  };

  const { data: sessionData } = await client.auth.getSession();
  const existingUser = sessionData?.session?.user;

  // Keep login page visible for all users, even with existing session
  // They must click login button to be redirected to their dashboard

  togglePassword.addEventListener('click', () => {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    togglePassword.textContent = isPassword ? 'Hide' : 'Show';
  });

  forgotLink.addEventListener('click', async (event) => {
    event.preventDefault();
    const email = emailInput.value.trim().toLowerCase();

    if (!email) {
      message.className = 'error';
      message.textContent = 'Enter your email first, then use Forgot Password.';
      return;
    }

    try {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/staff-set-password.html`
      });
      if (error) throw error;
      message.className = 'success';
      message.textContent = 'Password reset email sent. Check your inbox.';
    } catch (error) {
      message.className = 'error';
      message.textContent = error.message || 'Unable to send reset email.';
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const email = emailInput.value.trim();
    const password = passwordInput.value.trim();

    message.textContent = '';
    message.className = '';

    if (!email || !password) {
      message.textContent = 'Please fill in all fields.';
      message.classList.add('error');
      return;
    }

    loginBtn.textContent = 'Logging in...';
    loginBtn.classList.add('loading');
    loginBtn.disabled = true;

    try {
      if (!navigator.onLine) {
        throw new Error('You appear to be offline. Please check your internet connection and try again.');
      }

      const loginEmail = emailInput.value.trim().toLowerCase();
      const { data, error } = await signInWithRetry(loginEmail, password);
      if (error) {
        console.error('[Login] Supabase auth error:', error);
        if (isSupabaseNetworkError(error)) {
          throw new Error('Unable to reach Supabase right now. Check your internet connection and try again.');
        }
        throw error;
      }
      if (!data.user) throw new Error('Sign in failed.');

      const staffProfile = await findStaffProfile(loginEmail, data.user.id);

      if (!staffProfile) {
        await client.auth.signOut();
        throw new Error('No employee profile found for this account yet. Ask the admin to add your email in the employees table.');
      }

      const profileStatus = String(staffProfile.status || '').toLowerCase();
      const profileRole = String(staffProfile.role || '').toLowerCase();

      if (!['staff', 'admin'].includes(profileRole)) {
        await client.auth.signOut();
        throw new Error('This account does not have a valid staff or admin role.');
      }

      if (profileStatus === 'invited' && profileRole === 'staff') {
        if (staffProfile.auth_id !== data.user.id) {
          await client.auth.signOut();
          throw new Error('This invitation is not linked to your Auth account yet. Please contact the administrator.');
        }

        message.classList.add('success');
        message.textContent = 'Login successful. Please set your password...';
        setTimeout(() => {
          window.location.href = 'staff-set-password.html';
        }, 700);
        return;
      }

      if (profileStatus !== 'active') {
        await client.auth.signOut();
        throw new Error(`Your account is currently ${profileStatus || 'inactive'}. Please contact the admin.`);
      }

      message.classList.add('success');
      message.textContent = 'Login successful. Redirecting...';

      const destination = profileRole === 'admin'
        ? 'admin-dashboard.html'
        : 'staff-ordermanagement.html';

      setTimeout(() => {
        window.location.href = destination;
      }, 700);
    } catch (error) {
      message.textContent = error.message || 'Invalid email or password.';
      message.classList.add('error');
      passwordInput.value = '';
      passwordInput.focus();
    } finally {
      loginBtn.textContent = 'Login';
      loginBtn.classList.remove('loading');
      loginBtn.disabled = false;
      passwordInput.type = 'password';
      togglePassword.textContent = 'Show';
    }
  });
});
