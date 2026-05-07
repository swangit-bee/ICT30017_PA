// Simple seeder to populate your Realtime Database with MOCK data.
// Usage: open any admin page in the browser console and run `seedMockData()`
// WARNING: This will overwrite the paths listed below.

function seedMockData() {
  if (!window.firebaseReady || !window.firebaseServices || !window.firebaseServices.db) {
    console.error('Firebase not ready. Open a page where firebase is initialized and try again.');
    return;
  }

  const db = window.firebaseServices.db;
  if (!window.confirm('Seed Firebase with mock data? This will overwrite /menu, /orders, /staff, /settings.')) {
    console.info('Seeding cancelled.');
    return;
  }

  console.info('Seeding Realtime Database (this will overwrite /menu, /orders, /staff, /settings)');

  // Menu
  const menuObj = {};
  (MOCK.menuItems || []).forEach(item => {
    const menuItem = { ...item };
    if (!menuItem.imageUrl && menuItem.image) {
      menuItem.imageUrl = menuItem.image;
    }
    delete menuItem.image;
    menuObj[menuItem.id] = menuItem;
  });
  db.ref('menu').set(menuObj).then(() => {
    console.info('Seeded /menu');
  }).catch(e => console.error('Failed seeding /menu', e));

  // Orders (use array as object by id if needed)
  // Convert array to object keyed by id to preserve ids in RTDB
  const ordersObj = {};
  (MOCK.orders || []).forEach(o => { ordersObj[o.id] = o; });
  db.ref('orders').set(ordersObj).then(() => {
    console.info('Seeded /orders');
  }).catch(e => console.error('Failed seeding /orders', e));

  // Staff
  const staffObj = {};
  (MOCK.staff || []).forEach(s => { staffObj[s.id] = s; });
  db.ref('staff').set(staffObj).then(() => {
    console.info('Seeded /staff');
  }).catch(e => console.error('Failed seeding /staff', e));

  // Settings (basic)
  db.ref('settings').set({
    cafe: { name: 'M Coffee', tagline: 'Your daily brew at Swinburne' },
    hours: window.DEFAULT_HOURS || [],
    adminProfile: { displayName: 'Admin', email: 'admin@mcoffee.com' }
  }).then(() => {
    console.info('Seeded /settings');
  }).catch(e => console.error('Failed seeding /settings', e));

  console.info('Seeding initiated — check the Firebase Console to verify data.');
}

// Optional auto-seed if URL contains ?seed=true
(function autoSeedFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('seed') === 'true') {
      seedMockData();
    }
  } catch (error) {
    console.warn('Auto-seed check failed:', error);
  }
})();
