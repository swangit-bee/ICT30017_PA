// Firebase Data Loader — Shared across all admin pages
// Loads data from Firebase Realtime Database; falls back to MOCK if unavailable

window.DATA = {}; // Shared global data object

/**
 * Load data from Firebase with fallback to mock data
 * @param {string} path - Firebase path (e.g., 'orders', 'staff', 'menu')
 * @param {any} mockFallback - Fallback data if Firebase fails
 * @param {function} callback - Optional callback(data) when loaded
 */
function loadFirebaseData(path, mockFallback, callback) {
  if (window.firebaseReady && window.firebaseServices && window.firebaseServices.db) {
    // Wait for authentication to complete before reading
    const attemptLoad = () => {
      if (!window.firebaseAuthenticated) {
        // Auth not ready yet, retry
        setTimeout(attemptLoad, 100);
        return;
      }
      
      window.firebaseServices.db.ref(path).once('value', snapshot => {
        const data = snapshot.val();
        console.log(`💾 [Firebase] Raw snapshot for '${path}':`, data);
        window.DATA[path] = data || mockFallback;
        const itemCount = data ? (Array.isArray(data) ? data.length : Object.keys(data).length) : 0;
        console.info(`✓ Loaded ${path} from Firebase (${itemCount} items)`);
        if (callback) callback(window.DATA[path]);
      }).catch(error => {
        console.error(`❌ Firebase load FAILED for '${path}':`, error);
        console.warn(`   Using mock data instead`);
        window.DATA[path] = mockFallback;
        if (callback) callback(window.DATA[path]);
      });
    };
    
    attemptLoad();
  } else {
    // Firebase not ready; use mock data
    window.DATA[path] = mockFallback;
    console.info(`Firebase not ready, using mock data for ${path}`);
    if (callback) callback(window.DATA[path]);
  }
}

/**
 * Load multiple Firebase paths in parallel
 * @param {object} paths - Object { path: mockFallback, ... }
 * @param {function} onAllLoaded - Callback when all paths loaded
 */
function loadFirebaseDataBatch(paths, onAllLoaded) {
  const promises = [];
  for (const [path, mockFallback] of Object.entries(paths)) {
    const p = new Promise(resolve => {
      loadFirebaseData(path, mockFallback, () => resolve());
    });
    promises.push(p);
  }
  Promise.all(promises).then(() => {
    console.info('✓ All Firebase data loaded');
    if (onAllLoaded) onAllLoaded();
  });
}

/**
 * Real-time listener for Firebase data
 * @param {string} path - Firebase path
 * @param {function} callback - Called with data whenever it changes
 */
function watchFirebaseData(path, callback) {
  if (window.firebaseReady && window.firebaseServices && window.firebaseServices.db) {
    // Wait for authentication before setting up listener
    const setupListener = () => {
      if (!window.firebaseAuthenticated) {
        setTimeout(setupListener, 100);
        return;
      }
      
      window.firebaseServices.db.ref(path).on('value', snapshot => {
        const data = snapshot.val();
        console.log(`📡 [Firebase] Real-time snapshot for '${path}':`, data);
        window.DATA[path] = data || [];
        const itemCount = data ? (Array.isArray(data) ? data.length : Object.keys(data).length) : 0;
        console.info(`📡 Real-time update: ${path} (${itemCount} items)`);
        if (callback) callback(window.DATA[path]);
      });
    };
    
    setupListener();
  }
}

/**
 * Push data to Firebase
 * @param {string} path - Firebase path
 * @param {object} data - Data to push
 * @param {function} callback - Optional success callback
 */
function pushFirebaseData(path, data, callback) {
  if (window.firebaseReady && window.firebaseServices && window.firebaseServices.db) {
    window.firebaseServices.db.ref(path).push(data).then(() => {
      console.info(`✓ Pushed to ${path}:`, data);
      if (callback) callback(true);
    }).catch(error => {
      console.error(`Failed to push to ${path}:`, error);
      if (callback) callback(false);
    });
  } else {
    console.warn('Firebase not ready; data not pushed');
    if (callback) callback(false);
  }
}

/**
 * Update data in Firebase
 * @param {string} path - Firebase path
 * @param {object} data - Data to update
 * @param {function} callback - Optional success callback
 */
function updateFirebaseData(path, data, callback) {
  if (window.firebaseReady && window.firebaseServices && window.firebaseServices.db) {
    if (!window.firebaseAuthenticated) {
      console.warn('Not authenticated; waiting for auth before updating...');
      setTimeout(() => updateFirebaseData(path, data, callback), 500);
      return;
    }
    window.firebaseServices.db.ref(path).update(data).then(() => {
      console.info(`✓ Updated ${path}:`, data);
      if (callback) callback(true);
    }).catch(error => {
      console.error(`Failed to update ${path}:`, error);
      if (callback) callback(false);
    });
  } else {
    console.warn('Firebase not ready; data not updated');
    if (callback) callback(false);
  }
}

/**
 * Set data in Firebase (overwrite path)
 * @param {string} path - Firebase path
 * @param {object} data - Data to set
 * @param {function} callback - Optional success callback
 */
function setFirebaseData(path, data, callback) {
  if (window.firebaseReady && window.firebaseServices && window.firebaseServices.db) {
    if (!window.firebaseAuthenticated) {
      console.warn('Not authenticated; waiting for auth before saving...');
      // Retry after a short delay
      setTimeout(() => setFirebaseData(path, data, callback), 500);
      return;
    }
    window.firebaseServices.db.ref(path).set(data).then(() => {
      console.info(`✓ Set ${path}`);
      if (callback) callback(true);
    }).catch(error => {
      console.error(`Failed to set ${path}:`, error);
      if (callback) callback(false);
    });
  } else {
    console.warn('Firebase not ready; data not set');
    if (callback) callback(false);
  }
}

/**
 * Remove a path from Firebase
 * @param {string} path - Firebase path
 * @param {function} callback - Optional success callback
 */
function removeFirebaseData(path, callback) {
  if (window.firebaseReady && window.firebaseServices && window.firebaseServices.db) {    if (!window.firebaseAuthenticated) {
      console.warn('Not authenticated; waiting for auth before deleting...');
      setTimeout(() => removeFirebaseData(path, callback), 500);
      return;
    }    window.firebaseServices.db.ref(path).remove().then(() => {
      console.info(`✓ Removed ${path}`);
      if (callback) callback(true);
    }).catch(error => {
      console.error(`Failed to remove ${path}:`, error);
      if (callback) callback(false);
    });
  } else {
    console.warn('Firebase not ready; data not removed');
    if (callback) callback(false);
  }
}
