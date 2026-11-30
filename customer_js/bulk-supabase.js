// Public browser client for customer bulk-order RPCs. The anon key is intentionally public;
// authorization is enforced by the database functions and tracking token.
(function () {
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.error('[Bulk Orders] Supabase JS library is unavailable.');
    return;
  }
  window.bulkSupabaseClient = window.supabase.createClient(
    'https://oxbsomwdiaojhptewbks.supabase.co',
    'sb_publishable_r904wCgVF2-LjaAWYk6m7Q_phdf5_Wn'
  );
})();
