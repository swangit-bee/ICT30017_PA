document.addEventListener('DOMContentLoaded', async () => {
  const emailEl = document.getElementById('admin-email');
  const pwEl = document.getElementById('admin-password');
  const msgEl = document.getElementById('admin-message');
  const btn = document.getElementById('btn-login');

  const setMessage = (message, type = 'error') => {
    if (!msgEl) return;
    msgEl.style.color = type === 'success' ? 'seagreen' : 'crimson';
    msgEl.textContent = message;
  };

  const waitForSupabase = async (timeoutMs = 10000) => {
    const startedAt = Date.now();
    while (typeof supabase === 'undefined') {
      if (Date.now() - startedAt >= timeoutMs) {
        throw new Error('The sign-in service is taking too long to load. Refresh the page and try again.');
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return supabase;
  };

  try {
    await waitForSupabase();
  } catch (error) {
    setMessage(error.message);
    if (btn) btn.disabled = true;
    return;
  }

  if (!btn || !emailEl || !pwEl || !msgEl) {
    console.error('[Admin Login] Required login form elements are missing.');
    return;
  }

  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    setMessage('');

    const email = emailEl.value.trim().toLowerCase();
    const password = pwEl.value;

    if (!email || !password) {
      setMessage('Enter email and password.');
      btn.disabled = false;
      return;
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!data?.user) throw new Error('Sign-in failed. Please try again.');

      // The employee record, not a hard-coded email, is the source of role authority.
      const { data: employee, error: employeeError } = await supabase
        .from('employees')
        .select('id,name,email,role,status')
        .eq('auth_id', data.user.id)
        .maybeSingle();

      if (employeeError) throw employeeError;

      const role = String(employee?.role || '').trim().toLowerCase();
      const status = String(employee?.status || '').trim().toLowerCase();
      const isActiveAdmin = ['admin', 'owner'].includes(role)
        && ['active', 'approved'].includes(status);

      if (!isActiveAdmin) {
        await supabase.auth.signOut();
        setMessage('This account is not an active Admin or Owner account. Please use the correct portal.');
        return;
      }

      window.location.replace('admin-dashboard.html');
    } catch (error) {
      console.error('[Admin Login] Sign-in failed:', error);
      try {
        await supabase.auth.signOut();
      } catch (signOutError) {
        console.warn('[Admin Login] Could not clear rejected session:', signOutError);
      }
      setMessage(error?.message || 'Sign-in failed. Please try again.');
    } finally {
      btn.disabled = false;
    }
  });

  pwEl.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !btn.disabled) btn.click();
  });
});
