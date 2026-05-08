/**
 * db.js — Supabase Client
 * ========================
 * Creates and exports a single Supabase client instance
 * using the SERVICE ROLE key (full DB access, server-side only).
 *
 * This file is imported by all route handlers that need DB access.
 * Never expose SUPABASE_SERVICE_KEY to the browser.
 */

const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌  Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in .env');
  process.exit(1);
}

// createClient with service role key bypasses Row Level Security
const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false }
});

module.exports = supabase;
