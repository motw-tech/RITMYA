import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { serverEnv } from "@/lib/env";

/**
 * Cliente con la clave service_role: salta RLS.
 * Úsalo solo en el servidor y solo tras comprobar que el usuario es admin,
 * o en tareas internas (scraping, cálculos).
 */
export function createAdminClient() {
  const env = serverEnv();
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
}
