// Agency authentication is deliberately isolated from passenger authentication.
// A distinct storage key prevents manager/agent sessions from being restored by the passenger app.
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase";

export const agencySupabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storageKey: "urugendo-agency-auth",
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

// Backwards-compatible named export used by existing agency modules.
export const supabase = agencySupabase;
