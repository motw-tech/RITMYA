"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { dbErrorMessage } from "@/lib/db";

/** Apuntes manuales de la contabilidad (ingresos y gastos fuera de la plataforma). Exige «Mover dinero». */
export type EntryResult = { ok: boolean; error?: string; info?: string };

const entrySchema = z.object({
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pon la fecha."),
  kind: z.enum(["income", "expense"]),
  category: z.string().trim().min(2, "Elige o escribe una categoría.").max(60),
  concept: z.string().trim().min(2, "Escribe el concepto.").max(200),
  amount_eur: z.coerce.number({ message: "Escribe el importe." }).positive("El importe tiene que ser mayor que 0.").max(10_000_000),
  entity: z.enum(["es", "llc", "other"]),
  note: z.string().trim().max(1000).optional(),
});

export async function addAccountingEntry(input: z.input<typeof entrySchema>): Promise<EntryResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { ok: false, error: denied };
  const p = entrySchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos." };
  const d = p.data;
  const amount = Math.round(d.amount_eur * 100);
  const { data, error } = await createAdminClient()
    .from("accounting_entries")
    .insert({ entry_date: d.entry_date, kind: d.kind, category: d.category, concept: d.concept, amount_cents: amount, entity: d.entity, note: d.note || null, created_by: s.userId })
    .select("id")
    .single();
  if (error) return { ok: false, error: dbErrorMessage(error) };
  await audit(s.userId, "accounting.entry_added", "accounting_entry", data.id, { kind: d.kind, cents: amount, concept: d.concept, category: d.category, entity: d.entity });
  revalidatePath("/app/admin/contabilidad");
  return { ok: true, info: d.kind === "income" ? "Ingreso apuntado." : "Gasto apuntado." };
}

/** Anula un apunte (no se borra: queda con el motivo). */
export async function voidAccountingEntry(input: { id: string; reason: string }): Promise<EntryResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ id: z.uuid(), reason: z.string().trim().min(3, "Escribe el motivo.").max(500) }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos." };
  const { data, error } = await createAdminClient()
    .from("accounting_entries")
    .update({ voided_at: new Date().toISOString(), voided_by: s.userId, void_reason: p.data.reason })
    .eq("id", p.data.id)
    .is("voided_at", null)
    .select("id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!data?.length) return { ok: false, error: "Ese apunte ya estaba anulado." };
  await audit(s.userId, "accounting.entry_voided", "accounting_entry", p.data.id, { reason: p.data.reason });
  revalidatePath("/app/admin/contabilidad");
  return { ok: true, info: "Apunte anulado." };
}
