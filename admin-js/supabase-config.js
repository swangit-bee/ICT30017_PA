// supabase-config.js

// ── Supabase Configuration ───────────────────────────────────────────────────
// Replace with your actual Supabase project URL and anon key
const SUPABASE_URL = 'https://oxbsomwdiaojhptewbks.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94YnNvbXdkaWFvamhwdGV3YmtzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgxNjIxNDAsImV4cCI6MjA5MzczODE0MH0.QVvFL7QqM1Ln2GiGfNhwKnF5D6WwFNvV24ddLtMv_E0';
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
