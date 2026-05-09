// Legacy Firebase compatibility shim — maps old Firebase calls to MOCK or Supabase loader
// This file replaces Firebase script includes and provides lightweight compatibility
// so existing admin pages that called loadFirebaseData/watchFirebaseData continue to work.

(function () {
  console.info('[Shim] Firebase removed — using local shim for backward compatibility.');

  function ensureGlobal() {
    if (!window.DATA) window.DATA = {};
  }

  function ensurePath(path, mock) {
    ensureGlobal();
    if (!window.DATA[path]) {
      window.DATA[path] = Array.isArray(mock) ? mock.slice() : (mock || {});
    }
    return window.DATA[path];
  }

  window.loadFirebaseData = function (path, mock, cb) {
    // Prefer supabase-loader if available
    if (typeof loadData === 'function') {
      try {
        loadData(path, mock, cb);
        return;
      } catch (e) {
        console.warn('[Shim] loadData failed, falling back to mock:', e);
      }
    }

    ensurePath(path, mock);
    if (typeof cb === 'function') cb();
  };

  window.watchFirebaseData = function (path, cb) {
    if (typeof watchData === 'function') {
      try {
        watchData(path, cb);
        return function () { /* compat: supabase watcher returns unsubscribe */ };
      } catch (e) {
        console.warn('[Shim] watchData failed, falling back to immediate callback:', e);
      }
    }

    ensurePath(path);
    if (typeof cb === 'function') cb(window.DATA[path]);
    return function () { /* no-op unsubscribe */ };
  };

  window.setFirebaseData = function (path, data, cb) {
    ensureGlobal();
    window.DATA[path] = data;
    console.info('[Shim] setFirebaseData ->', path);
    if (typeof cb === 'function') cb(true);
  };

  window.updateFirebaseData = function (path, data, cb) {
    ensureGlobal();
    if (path.includes('/')) {
      const [root, ...rest] = path.split('/');
      const key = rest.join('/');
      if (!window.DATA[root]) window.DATA[root] = {};
      window.DATA[root][key] = data;
    } else {
      // shallow merge
      window.DATA[path] = Object.assign({}, window.DATA[path] || {}, data);
    }
    console.info('[Shim] updateFirebaseData ->', path);
    if (typeof cb === 'function') cb(true);
  };

  window.removeFirebaseData = function (path, cb) {
    ensureGlobal();
    if (path.includes('/')) {
      const [root, ...rest] = path.split('/');
      const key = rest.join('/');
      if (window.DATA[root]) delete window.DATA[root][key];
    } else {
      delete window.DATA[path];
    }
    console.info('[Shim] removeFirebaseData ->', path);
    if (typeof cb === 'function') cb(true);
  };

  // Provide seedMockData() compatibility used by firebase-seed.js in older flows
  window.seedMockData = function () {
    console.info('[Shim] seedMockData invoked — populating window.DATA from MOCK if available.');
    if (typeof MOCK !== 'undefined') {
      Object.keys(MOCK).forEach(k => { window.DATA[k] = Array.isArray(MOCK[k]) ? MOCK[k].slice() : (MOCK[k]); });
    }
  };

})();
