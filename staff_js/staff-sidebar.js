function ensureStaffSidebarToggle() {
  const sidebar = document.querySelector('.sidebar');
  const headerRight = document.querySelector('.top-header .header-right');
  const headerCopy = document.querySelector('.top-header .header-copy');

  if (!sidebar || (!headerRight && !headerCopy)) {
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
    const iconSrc = 'assets/Mcafe_logo.png';
    const img = document.createElement('img');
    img.src = iconSrc;
    img.onerror = () => {
      img.onerror = null;
      img.style.display = 'none';
      fallback.style.display = 'inline-flex';
    };
    img.alt = 'menu';
    img.className = 'hamburger-icon-img';
    // Fallback content (screen-reader friendly)
    const fallback = document.createElement('span');
    fallback.className = 'hamburger-icon-fallback';
    fallback.innerHTML = '<i class="material-icons">menu</i>';

    button.appendChild(img);
    button.appendChild(fallback);
    button.addEventListener('click', toggleStaffSidebar);
    // prefer to place the button inside header-copy (left of title) when present
    if (headerCopy) {
      headerCopy.prepend(button);
    } else {
      headerRight.prepend(button);
    }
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

  let currentUser = window.currentUser;
  let client = window.supabase || window.supabaseClient;

  const fallbackName = currentUser?.email || 'Staff Member';
  const fallbackRole = String(currentUser?.role || '').toLowerCase() === 'admin' ? 'Admin' : 'Barista';

  if (!client || !currentUser?.id) {
    if (staffNameEl) staffNameEl.textContent = fallbackName;
    if (staffRoleEl) staffRoleEl.textContent = fallbackRole;

    try {
      if (window.supabaseAuthReady && typeof window.supabaseAuthReady.then === 'function') {
        await window.supabaseAuthReady;
      }
    } catch (e) {
      return;
    }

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
    button.classList.toggle('is-open', isOpen);
    // leave inner nodes (img + fallback) intact; CSS will show the proper one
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
    button.classList.remove('is-open');
  }
}

document.addEventListener('click', event => {
  if (window.innerWidth <= 768 && event.target.closest('.nav-item')) {
    closeStaffSidebar();
  }
});

document.addEventListener('DOMContentLoaded', ensureStaffSidebarToggle);

// If a static logout button exists in the HTML (e.g., in staff-menu.html), attach the same handler
document.addEventListener('DOMContentLoaded', () => {
  const existing = document.getElementById('sidebar-logout-btn');
  if (!existing) return;

  // avoid attaching multiple handlers
  if (existing.dataset.logoutAttached) return;
  existing.dataset.logoutAttached = '1';

  existing.addEventListener('click', async (e) => {
    e.preventDefault();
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
});