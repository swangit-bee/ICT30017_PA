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
  const fallbackRole = String(currentUser?.role || '').toLowerCase() === 'owner' ? 'Owner' : String(currentUser?.role || '').toLowerCase() === 'admin' ? 'Admin' : 'Authorized Staff';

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

  // Try to find employee record by auth_id first, then fallback to email lookup
  let data = null;
  try {
    const byId = await client
      .from('employees')
      .select('name, role, email')
      .eq('auth_id', currentUser.id)
      .maybeSingle();
    if (byId && !byId.error && byId.data) {
      data = byId.data;
    } else {
      const currentEmail = String(currentUser?.email || '').toLowerCase();
      // Use exact (case-normalized) email equality to avoid generating malformed REST filters
      const byEmail = await client
        .from('employees')
        .select('name, role, email')
        .eq('email', currentEmail)
        .maybeSingle();
      if (byEmail && !byEmail.error && byEmail.data) data = byEmail.data;
    }
  } catch (err) {
    console.warn('Employee lookup failed:', err?.message || err);
  }

  // Debug: log what we found for troubleshooting
  try { console.debug('Staff sidebar - currentUser:', currentUser, 'employeeRow:', data); } catch (e) {}

  function extractNameFromEmailLocal(local) {
    if (!local) return '';
    let s = String(local || '').toLowerCase();
    // common Malay name connectors
    if (s.includes('binti')) {
      s = s.split('binti')[0];
    } else if (s.includes('bin')) {
      s = s.split('bin')[0];
    }
    // replace separators with spaces
    s = s.replace(/[._-]+/g, ' ');
    // if still concatenated (no spaces), try to split into probable first name by taking prefix up to first vowel cluster after 3-4 letters
    if (!s.includes(' ') && s.length > 10) {
      const match = s.match(/^(.{3,8}?)([aeiouy].*)?$/i);
      if (match && match[1]) s = match[1];
    }
    // capitalize words
    return s.split(' ').filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  // no-op: previously checked an undefined `error` variable here which caused a ReferenceError

  if (staffNameEl) {
    // Prefer the employee name from the employees table, then any profile name, then email as fallback
    // Resolve display name preference: employees.name or employees.full_name -> user_metadata -> email local-part
    const nameFromEmployee = data?.name || data?.full_name || null;
    const metaName = currentUser?.user_metadata?.full_name || null;
    const emailFallback = data?.email || currentUser?.email || '';
    const localPart = (emailFallback || '').split('@')[0] || '';
    const prettyFromEmail = extractNameFromEmailLocal(localPart);
    const finalName = nameFromEmployee || metaName || (prettyFromEmail ? prettyFromEmail : '') || 'Staff Member';
    staffNameEl.textContent = finalName;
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