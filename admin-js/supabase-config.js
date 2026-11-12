// supabase-config.js

// ── Supabase Configuration ───────────────────────────────────────────────────
// Replace with your actual Supabase project URL and anon key
const SUPABASE_URL = 'https://oxbsomwdiaojhptewbks.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_r904wCgVF2-LjaAWYk6m7Q_phdf5_Wn';
// Admin email used for direct Supabase-authenticated admin access.
// Change this value to the email of the admin user in Supabase Auth.
const ADMIN_EMAIL = 'admin@gmail.com';

// ── Cloudinary Configuration ─────────────────────────────────────────────────
// Replace with your actual Cloudinary credentials
const CLOUDINARY_CLOUD_NAME = 'dpvlplgif';
const CLOUDINARY_API_KEY = '234343389358435';
const CLOUDINARY_UPLOAD_PRESET = 'm-coffee-uploads'; // We will create this preset in Cloudinary

// NOTE: The API Secret should NOT be stored on the client-side.
// For direct uploads from the browser, we will use an "unsigned" upload preset.
// This is a secure method that doesn't expose your API Secret.
