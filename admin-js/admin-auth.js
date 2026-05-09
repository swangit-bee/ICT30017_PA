document.addEventListener('DOMContentLoaded', async () => {
  const emailEl = document.getElementById('admin-email');
  const pwEl = document.getElementById('admin-password');
  const msgEl = document.getElementById('admin-message');
  const btn = document.getElementById('btn-login');
  const ADMIN_EMAIL = 'admin@gmail.com';

  const waitForSupabase = () => new Promise(resolve => {
    const timer = setInterval(() => {
      if (typeof supabase !== 'undefined') {
        clearInterval(timer);
        resolve();
      }
    }, 100);
  });

  await waitForSupabase();

  btn.addEventListener('click', async () => {
    msgEl.style.color = 'crimson';
    msgEl.textContent = '';

    const email = emailEl.value.trim().toLowerCase();
    const pw = pwEl.value;

    if (!email || !pw) {
      msgEl.textContent = 'Enter email and password.';
      return;
    }

    if (email !== ADMIN_EMAIL) {
      msgEl.textContent = 'This account does not have admin privileges.';
      return;
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: pw
      });

      if (error) {
        throw error;
      }

      if (!data.user) {
        msgEl.textContent = 'Sign-in failed. Please try again.';
        return;
      }

      window.location.href = 'admin-dashboard.html';
    } catch (err) {
      console.error('Admin sign-in error:', err);
      msgEl.textContent = 'Sign-in failed: ' + (err.message || err.toString());
    }
  });
});
