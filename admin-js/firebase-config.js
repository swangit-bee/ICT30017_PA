// Firebase web app config.
// 1) Copy values from Firebase Console > Project settings > Your apps > SDK setup and configuration.
// 2) Keep this file out of public repos if you later add secrets (client config is usually safe, service keys are not).
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyCmlIITDDAYPZF-f9s3U8YiTdvcZ0n7BSY",
  authDomain: "fypa30017.firebaseapp.com",
  projectId: "fypa30017",
  storageBucket: "fypa30017.firebasestorage.app",
  messagingSenderId: "563118532239",
  appId: "1:563118532239:web:d27443dc6fe895f964f2fa",
  measurementId: "G-Y751VD076X"
};

window.FIREBASE_ENABLED = Boolean(
  window.FIREBASE_CONFIG &&
  window.FIREBASE_CONFIG.apiKey &&
  !window.FIREBASE_CONFIG.apiKey.includes('YOUR_')
);
