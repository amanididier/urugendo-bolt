// Passenger authentication client. Agency credentials use a separate storage key/client.
import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = "https://zrvcqlyowqfrqdidozrk.supabase.co";
export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "sb_publishable_0_K8ivC1kuXNMg2k74Jt9g_KhvZ-71Y";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storageKey: "sb-zrvcqlyowqfrqdidozrk-auth-token",
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    // Explicit browser storage keeps the passenger session across reloads and browser restarts.
    storage: typeof window !== "undefined" ? window.localStorage : undefined,
  },
});
