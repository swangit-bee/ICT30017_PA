document.addEventListener('DOMContentLoaded', async () => {
  const msgEl = document.getElementById('message');
  const submitBtn = document.getElementById('btn-submit');
  const cancelLink = document.getElementById('cancel-link');

  const setMessage = (message, type = 'error') => {
    if (!msgEl) return;
    msgEl.textContent = message;
    msgEl.style.color = type === 'success' ? 'green' : 'crimson';
  };

  try {
    if (window.supabaseAuthReady) {
      await window.supabaseAuthReady;
    }

    const client = window.supabaseClient || window.supabase;
    if (!client?.auth) {
      throw new Error('Supabase could not be initialized. Please refresh the page.');
    }

    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw sessionError;

    const user = sessionData?.session?.user;
    if (!user) {
      window.location.replace('Login.html');
      return;
    }

    // Match the authenticated account using Auth UUID first.
    let { data: employee, error: employeeError } = await client
      .from('employees')
      .select('id, email, role, status, auth_id, password_setup_required')
      .eq('auth_id', user.id)
      .maybeSingle();

    if (employeeError) throw employeeError;

    if (!employee) {
      const fallback = await client
        .from('employees')
        .select('id, email, role, status, auth_id, password_setup_required')
        .ilike('email', String(user.email || '').trim().toLowerCase())
        .maybeSingle();

      if (fallback.error) throw fallback.error;
      employee = fallback.data;
    }

    if (!employee) {
      await client.auth.signOut();
      throw new Error('Staff record not found. Please contact the administrator.');
    }

    if (employee.auth_id && employee.auth_id !== user.id) {
      await client.auth.signOut();
      throw new Error('This employee profile is linked to a different login account.');
    }

    const role = String(employee.role || '').toLowerCase();
    const status = String(employee.status || '').toLowerCase();

    if (status === 'active') {
      window.location.replace(role === 'admin' ? 'admin-dashboard.html' : 'staff-ordermanagement.html');
      return;
    }

    if (status !== 'invited' || role !== 'staff') {
      await client.auth.signOut();
      throw new Error(`This account cannot complete password setup (status: ${status || 'unknown'}). Please contact the administrator.`);
    }

    if (employee.auth_id !== user.id) {
      await client.auth.signOut();
      throw new Error('This staff invitation is not linked to your Auth account. Please ask the administrator to link the account before setting a password.');
    }

    if (submitBtn) {
      submitBtn.addEventListener('click', async () => {
        const newPassword = document.getElementById('new-password')?.value || '';
        const confirmPassword = document.getElementById('confirm-password')?.value || '';

        if (newPassword.length < 8) {
          setMessage('Password must be at least 8 characters.');
          return;
        }

        if (newPassword !== confirmPassword) {
          setMessage('Passwords do not match.');
          return;
        }

        submitBtn.disabled = true;
        setMessage('Updating your password...', 'success');

        try {
          const { error: passwordError } = await client.auth.updateUser({
            password: newPassword
          });
          if (passwordError) throw passwordError;

          // This trusted database function changes an invited staff profile
          // to active only when auth.uid() matches employees.auth_id.
          const { error: completionError } = await client.rpc('complete_staff_password_setup');
          if (completionError) throw completionError;

          if (typeof fetchUserRole === 'function') {
            await fetchUserRole(user.id);
          }

          setMessage('Password updated. Redirecting to Staff Order Management...', 'success');
          setTimeout(() => {
            window.location.replace('staff-ordermanagement.html');
          }, 700);
        } catch (error) {
          console.error('[Staff Password Setup] Failed:', error);
          setMessage(error.message || 'Unable to complete password setup.');
          submitBtn.disabled = false;
        }
      });
    }

    if (cancelLink) {
      cancelLink.addEventListener('click', async event => {
        event.preventDefault();
        await client.auth.signOut();
        window.location.replace('Login.html');
      });
    }
  } catch (error) {
    console.error('[Staff Password Setup] Initialization failed:', error);
    setMessage(error.message || 'Unable to initialize password setup.');
  }
});
