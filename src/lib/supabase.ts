import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
const supabaseAnonKey = import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined;

if (!supabaseUrl || !supabaseAnonKey) {
  // Don't crash the build or the tests; every request will fail with a clear message instead.
  console.error(
    "VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY doivent être définis dans .env (voir .env.example).",
  );
}

const isBrowser = typeof window !== "undefined";

// The anon/publishable key is public by design: every table is protected by RLS.
// Never put the service_role key in browser code; it lives only in the Edge Function.
export const supabase = createClient(
  supabaseUrl ?? "http://localhost:54321",
  supabaseAnonKey ?? "missing-key",
  {
    auth: { persistSession: isBrowser, autoRefreshToken: isBrowser, detectSessionInUrl: isBrowser },
  },
);
