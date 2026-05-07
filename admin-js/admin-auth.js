document.addEventListener('DOMContentLoaded', () => {
  const emailEl = document.getElementById('admin-email');
  const pwEl = document.getElementById('admin-password');
  const msgEl = document.getElementById('admin-message');
  const btn = document.getElementById('btn-login');

  btn.addEventListener('click', async () => {
    msgEl.style.color = 'crimson';
    const email = emailEl.value.trim();
    const pw = pwEl.value;
    if (!email || !pw) { msgEl.textContent = 'Enter email and password.'; return; }
    if (!window.firebaseServices || !window.firebaseServices.auth) { msgEl.textContent = 'Firebase not initialized.'; return; }

    try {
      const auth = window.firebaseServices.auth;
      await auth.signInWithEmailAndPassword(email, pw);
      // Verify admin claim
      const user = auth.currentUser;
      const token = await user.getIdTokenResult();
      if (!token.claims || !token.claims.admin) {
        msgEl.textContent = 'This account does not have admin privileges.';
        await auth.signOut();
        return;
      }
      // Redirect to staff page on success
      window.location.href = 'admin-staff.html';
    } catch (err) {
      console.error('Admin sign-in error:', err);
      msgEl.textContent = 'Sign-in failed: ' + (err.message || err.toString());
    }
  });
});
