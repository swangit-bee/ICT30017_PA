if (!window.supabase || !window.supabase.createClient) {
  throw new Error('Supabase library failed to load. Check your network connection and the CDN script URL.');
}

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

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

  togglePassword.addEventListener('click', () => {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    togglePassword.textContent = isPassword ? 'Hide' : 'Show';
  });

  forgotLink.addEventListener('click', async (event) => {
    event.preventDefault();
    const email = emailInput.value.trim();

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

      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) {
        console.error('[Login] Supabase auth error:', error);
        throw error;
      }
      if (!data.user) throw new Error('Sign in failed.');

      const { data: employee, error: employeeError } = await supabaseClient
        .from('employees')
        .select('role, status, email')
        .eq('email', email)
        .maybeSingle();

      if (employeeError) {
        console.error('[Login] Employee lookup error:', employeeError);
        throw employeeError;
      }

      if (!employee) {
        await supabaseClient.auth.signOut();
        throw new Error('No employee profile found for this account yet. Ask the admin to add your email in the employees table.');
      }

      message.classList.add('success');
      message.textContent = 'Login successful. Redirecting...';

      setTimeout(() => {
        if (employee.status === 'invited') {
          window.location.href = 'staff-set-password.html';
        } else if (employee.role === 'admin') {
          window.location.href = 'admin-dashboard.html';
        } else {
          window.location.href = 'admin-staff.html';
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
