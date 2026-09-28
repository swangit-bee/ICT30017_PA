// ── M Coffee Admin — Settings JS ──

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DEFAULT_HOURS = [
  { day: 'Monday', open: true, from: '08:00', to: '18:00' },
  { day: 'Tuesday', open: true, from: '08:00', to: '18:00' },
  { day: 'Wednesday', open: true, from: '08:00', to: '18:00' },
  { day: 'Thursday', open: true, from: '08:00', to: '18:00' },
  { day: 'Friday', open: true, from: '08:00', to: '17:00' },
  { day: 'Saturday', open: true, from: '09:00', to: '15:00' },
  { day: 'Sunday', open: false, from: '09:00', to: '13:00' },
];
let hoursData = DEFAULT_HOURS.map(d => ({ ...d }));

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('settings');
  setHeaderDate();
  renderHoursGrid();
});

// ── Panel Switching ──
function showPanel(id) {
  document.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.settings-nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('panel-' + id).classList.add('active');
  document.getElementById('snav-' + id).classList.add('active');
}

// ── Operating Hours ──
function renderHoursGrid() {
  const grid = document.getElementById('hours-grid');
  grid.innerHTML = hoursData.map((d, i) => `
    <div class="hours-row">
      <div class="hours-day">${d.day}</div>
      <label class="toggle" style="flex-shrink:0;">
        <input type="checkbox" ${d.open ? 'checked' : ''} onchange="toggleDay(${i}, this.checked)" />
        <span class="toggle-slider"></span>
      </label>
      <div class="hours-time" id="hours-time-${i}" style="${d.open ? '' : 'opacity:0.35;pointer-events:none;'}">
        <input type="time" class="time-input" value="${d.from}" id="from-${i}" onchange="hoursData[${i}].from=this.value" />
        <span class="time-sep">to</span>
        <input type="time" class="time-input" value="${d.to}" id="to-${i}" onchange="hoursData[${i}].to=this.value" />
      </div>
      ${!d.open ? '<span class="hours-closed-label">Closed</span>' : ''}
    </div>`).join('');
}

function toggleDay(i, open) {
  hoursData[i].open = open;
  renderHoursGrid();
}

// ── Save Functions ──
function saveCafeInfo() {
  const name = document.getElementById('cafe-name').value.trim();
  if (!name) { showToast('Cafe name is required.', 'error'); return; }
  const payload = {
    name,
    tagline: document.getElementById('cafe-tagline').value.trim(),
    phone: document.getElementById('cafe-phone').value.trim(),
    email: document.getElementById('cafe-email').value.trim(),
    description: document.getElementById('cafe-desc').value.trim()
  };

  updateFirebaseData('settings/cafe', payload, ok => {
    if (ok) showToast('Cafe information saved successfully!', 'success');
    else showToast('Failed to save cafe information.', 'error');
  });
}

function resetCafeInfo() {
  document.getElementById('cafe-name').value = 'M Coffee';
  document.getElementById('cafe-tagline').value = 'Your daily brew at Swinburne';
  document.getElementById('cafe-phone').value = '082-000000';
  document.getElementById('cafe-email').value = 'mcoffee@swinburne.edu.my';
  showToast('Cafe info reset to defaults.', 'success');
}

function saveHours() {
  updateFirebaseData('settings/hours', hoursData, ok => {
    if (ok) showToast('Operating hours saved successfully!', 'success');
    else showToast('Failed to save operating hours.', 'error');
  });
}

function saveOrderSettings() {
  const payload = {
    enableASAP: document.getElementById('toggle-asap').checked,
    enableScheduled: document.getElementById('toggle-scheduled').checked,
    requireApproval: document.getElementById('toggle-approval').checked,
    minLead: parseInt(document.getElementById('min-lead').value, 10) || 0,
    maxAdvance: parseInt(document.getElementById('max-advance').value, 10) || 1,
    maxPerSlot: parseInt(document.getElementById('max-slot').value, 10) || 1
  };

  updateFirebaseData('settings/orders', payload, ok => {
    if (ok) showToast('Order settings saved successfully!', 'success');
    else showToast('Failed to save order settings.', 'error');
  });
}

function saveProfile() {
  const newPw = document.getElementById('new-pw').value;
  const confirmPw = document.getElementById('confirm-pw').value;
  const currPw = document.getElementById('curr-pw').value;

  if (newPw || confirmPw || currPw) {
    if (!currPw) { showToast('Enter your current password.', 'error'); return; }
    if (newPw !== confirmPw) { showToast('New passwords do not match.', 'error'); return; }
    if (newPw.length < 6) { showToast('Password must be at least 6 characters.', 'error'); return; }
  }
  const payload = {
    displayName: document.getElementById('admin-name').value.trim(),
    email: document.getElementById('admin-email').value.trim()
  };

  updateFirebaseData('settings/adminProfile', payload, ok => {
    if (ok) {
      showToast('Profile updated successfully!', 'success');
      document.getElementById('curr-pw').value = '';
      document.getElementById('new-pw').value = '';
      document.getElementById('confirm-pw').value = '';
    } else {
      showToast('Failed to update profile.', 'error');
    }
  });
}
