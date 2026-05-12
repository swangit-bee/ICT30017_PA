function ensureStaffSidebarToggle() {
  const sidebar = document.querySelector('.sidebar');
  const headerRight = document.querySelector('.top-header .header-right');

  if (!sidebar || !headerRight) {
    return;
  }

  if (!document.getElementById('staff-sidebar-overlay')) {
    const overlay = document.createElement('div');
    overlay.id = 'staff-sidebar-overlay';
    overlay.className = 'sidebar-overlay';
    overlay.addEventListener('click', closeStaffSidebar);
    document.body.appendChild(overlay);
  }

  if (!document.getElementById('staff-hamburger-btn')) {
    const button = document.createElement('button');
    button.id = 'staff-hamburger-btn';
    button.className = 'hamburger-btn';
    button.setAttribute('aria-label', 'Toggle sidebar');
    button.innerHTML = '<i class="material-icons">menu</i>';
    button.addEventListener('click', toggleStaffSidebar);
    headerRight.prepend(button);
  }

  ensureStaffLogoutButton();
  loadStaffIdentity().catch(error => {
    console.warn('Failed to load staff identity:', error);
  });
}

async function loadStaffIdentity() {
  const staffNameEl = document.getElementById('staffName');
  const staffRoleEl = document.getElementById('staffRole');

  if (!staffNameEl && !staffRoleEl) {
    return;
  }

  const currentUser = window.currentUser;
  const client = window.supabase || window.supabaseClient;

  const fallbackName = currentUser?.email || 'Staff Member';
  const fallbackRole = String(currentUser?.role || '').toLowerCase() === 'admin' ? 'Admin' : 'Barista';

  if (!client || !currentUser?.id) {
    if (staffNameEl) staffNameEl.textContent = fallbackName;
    if (staffRoleEl) staffRoleEl.textContent = fallbackRole;

    // Retry briefly in case auth/session is still initializing.
    try {
      await waitForAuth(5000, 250);
    } catch (e) {
      return;
    }

    // Re-read values after auth becomes available
    const refreshedUser = window.currentUser;
    const refreshedClient = window.supabase || window.supabaseClient;
    if (!refreshedClient || !refreshedUser?.id) {
      return;
    }

    // replace locals so lookup below runs with refreshed values
    currentUser = refreshedUser; // eslint-disable-line no-unused-vars
    client = refreshedClient; // eslint-disable-line no-unused-vars
  }

  const { data, error } = await client
    .from('employees')
    .select('name, role, email')
    .eq('auth_id', currentUser.id)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (staffNameEl) {
    staffNameEl.textContent = currentUser.email || data?.email || data?.name || 'Staff Member';
  }

  if (staffRoleEl) {
    staffRoleEl.textContent = data?.role
      ? String(data.role).charAt(0).toUpperCase() + String(data.role).slice(1)
      : fallbackRole;
  }
}

function waitForAuth(timeoutMs = 5000, intervalMs = 250) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if ((window.currentUser && window.currentUser.id) && (window.supabase || window.supabaseClient)) {
        resolve();
        return;
      }

      if (Date.now() - start > timeoutMs) {
        reject(new Error('auth timeout'));
        return;
      }

      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

function ensureStaffLogoutButton() {
  const sidebarFooter = document.querySelector('.sidebar-footer');
  if (!sidebarFooter || document.getElementById('sidebar-logout-btn')) {
    return;
  }

  const button = document.createElement('button');
  button.className = 'logout-btn';
  button.id = 'sidebar-logout-btn';
  button.innerHTML = '<i class="material-icons">logout</i><span>Logout</span>';
  button.addEventListener('click', async () => {
    const ok = confirm('Are you sure you want to logout?');
    if (!ok) return;

    try {
      if (typeof signOut === 'function') {
        await signOut();
      } else if (window.supabase && supabase.auth && supabase.auth.signOut) {
        await supabase.auth.signOut();
      }
    } catch (error) {
      console.error('Logout error', error);
    }

    window.location.href = 'Login.html';
  });

  sidebarFooter.appendChild(button);
}

function toggleStaffSidebar() {
  const isOpen = document.body.classList.toggle('sidebar-mobile-open');
  const overlay = document.getElementById('staff-sidebar-overlay');
  const button = document.getElementById('staff-hamburger-btn');

  if (overlay) {
    overlay.classList.toggle('visible', isOpen);
  }

  if (button) {
    button.innerHTML = isOpen
      ? '<i class="material-icons">close</i>'
      : '<i class="material-icons">menu</i>';
  }
}

function closeStaffSidebar() {
  document.body.classList.remove('sidebar-mobile-open');
  const overlay = document.getElementById('staff-sidebar-overlay');
  const button = document.getElementById('staff-hamburger-btn');

  if (overlay) {
    overlay.classList.remove('visible');
  }

  if (button) {
    button.innerHTML = '<i class="material-icons">menu</i>';
  }
}

document.addEventListener('click', event => {
  if (window.innerWidth <= 768 && event.target.closest('.nav-item')) {
    closeStaffSidebar();
  }
});

document.addEventListener('DOMContentLoaded', ensureStaffSidebarToggle);