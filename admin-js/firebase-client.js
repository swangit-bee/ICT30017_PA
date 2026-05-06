// Shared Firebase initializer for non-module pages.
// Exposes window.firebaseServices = { app, auth, db } when configured.
// Uses Realtime Database (firebase.database()).
(function initFirebaseClient() {
  if (!window.firebase) {
    console.warn('Firebase SDK not loaded. Skipping Firebase init.');
    return;
  }

  if (!window.FIREBASE_ENABLED) {
    console.info('Firebase config not set yet. Using local mock data.');
    return;
  }

  try {
    var app = window.firebase.apps && window.firebase.apps.length
      ? window.firebase.app()
      : window.firebase.initializeApp(window.FIREBASE_CONFIG);

    var auth = window.firebase.auth();
    var db = window.firebase.database();

    window.firebaseServices = { app: app, auth: auth, db: db };
    window.firebaseReady = true;
    console.info('Firebase Realtime Database initialized successfully.');
    
    // Sign in anonymously for write access
    auth.signInAnonymously()
      .then(userCred => {
        window.firebaseAuthenticated = true;
        console.info('✓ Authenticated as:', userCred.user.uid);
      })
      .catch(error => {
        console.warn('Anonymous auth failed:', error.message);
        window.firebaseAuthenticated = false;
      });
  } catch (error) {
    console.error('Firebase initialization failed:', error);
  }
})();
