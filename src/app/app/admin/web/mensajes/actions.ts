"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function markHandled(formData: FormData) {
  await requireRole("admin");
  const id = String(formData.get("id") || "");
  if (!id) return;
  const admin = createAdminClient();
  await admin.from("contact_messages").update({ handled: true }).eq("id", id);
  revalidatePath("/app/admin/web/mensajes");
}
