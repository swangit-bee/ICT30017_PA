if (!window.supabase || !window.supabase.createClient) {
  throw new Error('Supabase library failed to load. Check your network connection and the CDN script URL.');
}

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function isSupabaseNetworkError(error) {
  const message = String(error?.message || error || '');
  return error?.name === 'AuthRetryableFetchError' || /Load failed|network connection was lost|fetch/i.test(message);
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function signInWithRetry(email, password, attempts = 2) {
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });

    if (!error) {
      return { data, error: null };
    }

    lastError = error;
    if (!isSupabaseNetworkError(error) || attempt === attempts) {
      return { data: null, error };
    }

    await wait(500 * attempt);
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
    const lowerEmail = String(email || '').toLowerCase();

    const { data: byId, error: byIdError } = await supabaseClient
      .from('employees')
      .select('id, role, status, email')
      .eq('id', userId)
      .maybeSingle();

    if (byIdError) {
      throw byIdError;
    }

    if (byId) {
      return byId;
    }

    const { data: byEmail, error: byEmailError } = await supabaseClient
      .from('employees')
      .select('id, role, status, email')
      .ilike('email', lowerEmail)
      .maybeSingle();

    if (byEmailError) {
      throw byEmailError;
    }

    return byEmail || null;
  };

  const { data: sessionData } = await supabaseClient.auth.getSession();
  const existingUser = sessionData?.session?.user;

  // If there's an existing session, keep admin on the login page and do not autofill.
  if (existingUser) {
    try {
      const userEmail = String(existingUser.email || '').toLowerCase();
      const adminEmail = (typeof ADMIN_EMAIL !== 'undefined') ? String(ADMIN_EMAIL).toLowerCase() : 'admin@gmail.com';
      if (userEmail === adminEmail) {
        message.textContent = '';
      } else {
        // For non-admins, try to redirect staff who are already approved/active
        const profile = await findStaffProfile(existingUser.email, existingUser.id);
        if (profile && (profile.status === 'approved' || profile.status === 'active')) {
          // Redirect staff users to the staff dashboard (not admin staff page)
          window.location.href = 'staff-menu.html';
          return;
        }
      }
    } catch (err) {
      console.warn('[Login] Failed to resolve existing user profile:', err);
    }
  }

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
      const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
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

      // If this is the configured admin email, skip employees table and redirect
      const adminEmail = (typeof ADMIN_EMAIL !== 'undefined') ? String(ADMIN_EMAIL).toLowerCase() : 'admin@gmail.com';
      if (loginEmail === adminEmail) {
        message.classList.add('success');
        message.textContent = 'Admin login successful. Redirecting...';
        setTimeout(() => { window.location.href = 'admin-dashboard.html'; }, 700);
        return;
      }

      const staffProfile = await findStaffProfile(loginEmail, data.user.id);

      if (!staffProfile) {
        await supabaseClient.auth.signOut();
        throw new Error('No employee profile found for this account yet. Ask the admin to add your email in the employees table.');
      }

      if (staffProfile.status === 'pending' || staffProfile.status === 'suspended') {
        await supabaseClient.auth.signOut();
        throw new Error(`Your staff account is currently ${staffProfile.status}. Please contact the admin.`);
      }

      message.classList.add('success');
      message.textContent = 'Login successful. Redirecting...';

      setTimeout(() => {
        if (staffProfile.status === 'invited') {
          window.location.href = 'staff-set-password.html';
        } else {
          // Send active/approved staff to the staff dashboard
          window.location.href = 'staff-menu.html';
        }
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
