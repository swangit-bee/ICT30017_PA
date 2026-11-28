// Public browser client for customer bulk-order RPCs. The publishable key is
// intentionally public; access is restricted by database RPCs and tracking tokens.
(function () {
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.error('[Bulk Orders] Supabase JS library is unavailable.');
    return;
  }
  if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_ANON_KEY === 'undefined') {
    console.error('[Bulk Orders] Supabase configuration is unavailable.');
    return;
  }
  window.bulkSupabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );
})();
