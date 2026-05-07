// supabase-staff-set-password.js - Staff First-Time Password Reset

document.addEventListener('DOMContentLoaded', async () => {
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

  const msgEl = document.getElementById('message');

  // Check if user is logged in
  const { data: { session } } = await supabase.auth.getSession();

  if (!session || !session.user) {
    // Not signed in; redirect to staff login
    window.location.href = 'staff-login.html';
    return;
  }

  const user = session.user;
  const email = user.email;

  // Fetch staff record from employees table
  const { data: employee, error: fetchError } = await supabase
    .from('employees')
    .select('id, name, status, email')
    .eq('email', email)
    .single();

  if (fetchError || !employee) {
    msgEl.style.color = 'crimson';
    msgEl.textContent = 'Employee record not found. Contact your administrator.';
    return;
  }

  // Check if the employee status is 'invited' or account is pending password setup
  // (In Supabase, newly invited users have status 'invited' until they set a password)
  if (employee.status === 'active') {
    // Already activated; redirect to staff dashboard
    window.location.href = 'staff-dashboard.html';
    return;
  }

  // Wire up form
  document.getElementById('btn-submit').addEventListener('click', async () => {
    const newPw = document.getElementById('new-password').value;
    const confirmPw = document.getElementById('confirm-password').value;
    msgEl.style.color = 'crimson';

    if (!newPw || newPw.length < 8) {
      msgEl.textContent = 'Password must be at least 8 characters.';
      return;
    }

    if (newPw !== confirmPw) {
      msgEl.textContent = 'Passwords do not match.';
      return;
    }

    try {
      // Update password in Supabase Auth
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPw
      });

      if (updateError) {
        throw updateError;
      }

      // Update employee status to 'active' in the database
      const { error: dbError } = await supabase
        .from('employees')
        .update({ status: 'active' })
        .eq('id', employee.id);

      if (dbError) {
        throw dbError;
      }

      msgEl.style.color = 'green';
      msgEl.textContent = 'Password updated successfully. Redirecting...';
      setTimeout(() => {
        window.location.href = 'staff-dashboard.html';
      }, 1200);
    } catch (err) {
      console.error('[Supabase] Password update error:', err);
      msgEl.style.color = 'crimson';
      msgEl.textContent = 'Failed to update password: ' + (err.message || err.toString());
    }
  });

  document.getElementById('cancel-link').addEventListener('click', e => {
    e.preventDefault();
    supabase.auth.signOut().then(() => {
      window.location.href = 'staff-login.html';
    });
  });
});
