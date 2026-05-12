// supabase-auth.js - Admin Login

document.addEventListener('DOMContentLoaded', async () => {
  const emailEl = document.getElementById('admin-email');
  const pwEl = document.getElementById('admin-password');
  const msgEl = document.getElementById('admin-message');
  const btn = document.getElementById('btn-login');

  // Wait for Supabase to be initialized
  const waitForSupabase = () => new Promise(resolve => {
    const t = setInterval(() => {
      if (typeof supabase !== 'undefined') {
        clearInterval(t);
        resolve();
      }
    }, 100);
  });

  await waitForSupabase();

  btn.addEventListener('click', async () => {
    msgEl.style.color = 'crimson';
    msgEl.textContent = '';
    
    const email = emailEl.value.trim();
    const pw = pwEl.value;
    
    if (!email || !pw) {
      msgEl.textContent = 'Enter email and password.';
      return;
    }

    try {
      // Sign in with Supabase Auth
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

      // Fetch user role from employees table
      const { data: employee, error: roleError } = await supabase
        .from('employees')
        .select('role')
        .eq('id', data.user.id)
        .single();

      if (roleError || !employee) {
        msgEl.textContent = 'User record not found. Contact your administrator.';
        await supabase.auth.signOut();
        return;
      }

      if (employee.role !== 'admin') {
        msgEl.textContent = 'This account does not have admin privileges.';
        await supabase.auth.signOut();
        return;
      }

      // Redirect to admin dashboard on success
      window.location.href = 'admin-dashboard.html';
    } catch (err) {
      console.error('[Supabase Auth] Sign-in error:', err);
      msgEl.textContent = 'Sign-in failed: ' + (err.message || err.toString());
    }
  });
});
