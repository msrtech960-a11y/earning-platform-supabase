// ---------------------------------------------------------------------------
// Supabase client — the ONLY key the frontend may use is the ANON
// (publishable) key, read from VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
// The service role key NEVER goes into frontend code, the APK, or git.
// Row Level Security on all 28 tables protects the data; the anon key
// alone cannot read or write anything the policies do not allow.
// ---------------------------------------------------------------------------
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

if (!url || !anonKey) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env and fill them in.',
  )
}

export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

export const SUPABASE_URL = url
