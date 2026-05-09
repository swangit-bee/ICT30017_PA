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
    window.location.href = 'admin-staff.html';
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
      const { error: updateError } = await supabase.auth.updateUser({ password: newPw });
      if (updateError) throw updateError;

      const { error: dbError } = await supabase
        .from('employees')
        .update({ status: 'approved' })
        .eq('id', employee.id);

      if (dbError) throw dbError;

      msgEl.style.color = 'green';
      msgEl.textContent = 'Password updated. Redirecting...';
      setTimeout(() => { window.location.href = 'admin-staff.html'; }, 1200);
    } catch (err) {
      console.error('Failed to update password:', err);
      msgEl.textContent = 'Failed to update password. Try again.';
    }
  });

  cancelLink.addEventListener('click', e => {
    e.preventDefault();
    supabase.auth.signOut().then(() => { window.location.href = 'login.html'; });
  });
});
