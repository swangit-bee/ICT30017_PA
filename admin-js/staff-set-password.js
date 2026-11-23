document.addEventListener('DOMContentLoaded', async () => {
  const msgEl = document.getElementById('message');
  const submitBtn = document.getElementById('btn-submit');
  const cancelLink = document.getElementById('cancel-link');

  const setMessage = (message, isError = true) => {
    if (!msgEl) return;
    msgEl.textContent = message;
    msgEl.style.color = isError ? 'crimson' : 'green';
  };

  if (!window.supabase || typeof supabase.auth?.getSession !== 'function') {
    setMessage('The authentication service is unavailable. Please refresh this page.');
    return;
  }

  const { data, error: sessionError } = await supabase.auth.getSession();
  const session = data?.session;

  if (sessionError || !session?.user?.id) {
    setMessage('Your invitation or recovery link is invalid or expired. Please ask an administrator to send a new one.');
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  const { data: employee, error: employeeError } = await supabase
    .from('employees')
    .select('auth_id, email, role, status, password_setup_required')
    .eq('auth_id', session.user.id)
    .maybeSingle();

  if (employeeError || !employee) {
    setMessage('No staff profile is linked to this invitation. Please contact an administrator.');
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  const role = String(employee.role || '').toLowerCase();
  const status = String(employee.status || '').toLowerCase();

  if (!['staff', 'admin'].includes(role)) {
    setMessage('This account is not authorised for staff access.');
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  if (status === 'suspended' || status === 'deleted') {
    setMessage('This staff account is disabled. Please contact an administrator.');
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  if (status !== 'invited') {
    if (status === 'active' || status === 'approved') {
      window.location.replace(role === 'admin' ? 'admin-dashboard.html' : 'staff-ordermanagement.html');
      return;
    }
    setMessage(status === 'pending' ? 'This staff account is pending approval. Please contact an administrator.' : 'This invitation is not awaiting password setup. Please contact an administrator.');
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  if (!submitBtn) return;

  submitBtn.addEventListener('click', async () => {
    const password = document.getElementById('new-password')?.value || '';
    const confirmation = document.getElementById('confirm-password')?.value || '';

    if (password.length < 8) {
      setMessage('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmation) {
      setMessage('Passwords do not match.');
      return;
    }

    submitBtn.disabled = true;
    setMessage('Updating your password...', false);

    try {
      const { error: passwordError } = await supabase.auth.updateUser({ password });
      if (passwordError) throw passwordError;

      // The database function binds activation to auth.uid(); the browser
      // cannot choose which employee row becomes active.
      const { error: setupError } = await supabase.rpc('complete_staff_password_setup');
      if (setupError) throw setupError;

      setMessage('Password updated successfully. Redirecting...', false);
      window.setTimeout(() => {
        window.location.replace(role === 'admin' ? 'admin-dashboard.html' : 'staff-ordermanagement.html');
      }, 900);
    } catch (error) {
      console.error('Staff password setup failed:', error);
      setMessage(error?.message || 'Unable to complete password setup. Please try again.');
      submitBtn.disabled = false;
    }
  });

  if (cancelLink) {
    cancelLink.addEventListener('click', async event => {
      event.preventDefault();
      await supabase.auth.signOut();
      window.location.replace('Login.html');
    });
  }
});
