document.addEventListener('DOMContentLoaded', async () => {
  const waitForSupabase = () => new Promise(resolve => {
    const timer = setInterval(() => {
      if (typeof supabase !== 'undefined') {
        clearInterval(timer);
        resolve();
      }
    }, 100);
  });

  await waitForSupabase();

  const msgEl = document.getElementById('message');
  const submitBtn = document.getElementById('btn-submit');
  const cancelLink = document.getElementById('cancel-link');

  const { data: { session } } = await supabase.auth.getSession();

  if (!session || !session.user) {
    // No session — require user to sign in first
    window.location.href = 'login.html';
    return;
  }

  const email = session.user.email;

  const { data: employeeById, error: employeeByIdError } = await supabase
    .from('employees')
    .select('id, email, status')
    .eq('id', session.user.id)
    .maybeSingle();

  let employee = employeeById;

  if (employeeByIdError) {
    msgEl.textContent = 'Staff record not found.';
    return;
  }

  if (!employee) {
    const { data: employeeByEmail, error: employeeByEmailError } = await supabase
      .from('employees')
      .select('id, email, status')
      .eq('email', email)
      .maybeSingle();

    if (employeeByEmailError || !employeeByEmail) {
      msgEl.textContent = 'Staff record not found.';
      return;
    }

    employee = employeeByEmail;
  }

  if (employee.status === 'approved' || employee.status === 'active') {
    // Redirect by role: admins -> admin-staff, staff -> staff-menu
    const dest = (employee.role === 'admin') ? 'admin-staff.html' : 'staff-menu.html';
    window.location.href = dest;
    return;
  }

  if (employee.status === 'suspended') {
    msgEl.textContent = 'This staff account is suspended. Contact the admin.';
    return;
  }

  if (employee.status === 'pending') {
    msgEl.textContent = 'This staff account is pending approval. Contact the admin.';
    return;
  }

  submitBtn.addEventListener('click', async () => {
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
      // Update Supabase Auth password for current user
      const { data: updatedUser, error: updateError } = await supabase.auth.updateUser({ password: newPw });
      if (updateError) {
        console.error('Supabase updateUser error:', updateError);
        msgEl.textContent = 'Auth error: ' + (updateError.message || updateError.description || String(updateError));
        return;
      }

      // Mark employee record as approved (if using employees table for invitation flow)
      const { error: dbError } = await supabase
        .from('employees')
        .update({ status: 'approved', updated_at: new Date().toISOString() })
        .eq('id', employee.id);

      if (dbError) {
        console.error('DB update error:', dbError);
        msgEl.textContent = 'Database error: ' + (dbError.message || String(dbError));
        return;
      }

      msgEl.style.color = 'green';
      msgEl.textContent = 'Password updated. Redirecting...';
      // Redirect by role after successful password set
      const redirectDest = (employee.role === 'admin') ? 'admin-staff.html' : 'staff-ordermanagement.html';
      setTimeout(() => { window.location.href = redirectDest; }, 1200);
    } catch (err) {
      console.error('Unexpected error during password set:', err);
      msgEl.textContent = 'Unexpected error: ' + (err.message || String(err));
    }
  });

  cancelLink.addEventListener('click', e => {
    e.preventDefault();
    supabase.auth.signOut().then(() => { window.location.href = 'login.html'; });
  });
});
