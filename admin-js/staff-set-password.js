// Page to force staff to set a new permanent password when temp_password_flag is true

document.addEventListener('DOMContentLoaded', async () => {
  // Wait for Firebase to be ready
  const waitForFirebase = () => new Promise(resolve => {
    const t = setInterval(() => { if (window.firebaseReady && window.firebaseServices && window.firebaseServices.auth) { clearInterval(t); resolve(); } }, 100);
  });
  await waitForFirebase();

  const auth = window.firebaseServices.auth;
  auth.onAuthStateChanged(async user => {
    if (!user) {
      // Not signed in; redirect to staff login
      window.location.href = 'staff-login.html';
      return;
    }

    const email = user.email;
    // Find staff record by email
    const db = window.firebaseServices.db;
    const snap = await db.ref('staff').once('value');
    const staffObj = snap.val() || {};
    const staffEntries = Object.entries(staffObj);
    const found = staffEntries.find(([id, s]) => (s.email || '').toLowerCase() === (email || '').toLowerCase());
    if (!found) {
      document.getElementById('message').textContent = 'Staff record not found.';
      return;
    }
    const [staffId, staff] = found;
    if (!staff.temp_password_flag) {
      // Nothing to do; redirect to staff dashboard
      window.location.href = 'staff-dashboard.html';
      return;
    }

    // Wire up form
    document.getElementById('btn-submit').addEventListener('click', async () => {
      const newPw = document.getElementById('new-password').value;
      const confirmPw = document.getElementById('confirm-password').value;
      const msgEl = document.getElementById('message');
      msgEl.style.color = 'crimson';
      if (!newPw || newPw.length < 8) { msgEl.textContent = 'Password must be at least 8 characters.'; return; }
      if (newPw !== confirmPw) { msgEl.textContent = 'Passwords do not match.'; return; }

      try {
        await user.updatePassword(newPw);
        // Update DB flags
        await db.ref(`staff/${staffId}`).update({ temp_password_flag: false, status: 'approved' });
        msgEl.style.color = 'green';
        msgEl.textContent = 'Password updated. Redirecting...';
        setTimeout(() => { window.location.href = 'staff-dashboard.html'; }, 1200);
      } catch (err) {
        console.error('Failed to update password:', err);
        msgEl.textContent = 'Failed to update password. Try logging in again and retrying.';
      }
    });

    document.getElementById('cancel-link').addEventListener('click', e => { e.preventDefault(); window.location.href = 'staff-login.html'; });
  });
});
