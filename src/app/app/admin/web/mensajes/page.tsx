import { Empty, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { markHandled } from "./actions";

export default async function AdminMessages() {
  await requireRole("admin");
  const admin = createAdminClient();
  const { data: msgs } = await admin.from("contact_messages").select("*").order("created_at", { ascending: false }).limit(200);
  return (
    <>
      <PageTitle title="Mensajes de contacto" />
      {!msgs?.length ? (
        <Empty title="Sin mensajes" />
      ) : (
        <ul className="space-y-3">
          {msgs.map((m) => (
            <li key={m.id} className={`card ${m.handled ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">
                  {m.name} <span className="text-muted">· {m.email} · {m.kind}</span>
                </p>
                <span className="text-xs text-muted">{new Date(m.created_at).toLocaleString("es-ES")}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm">{m.message}</p>
              <div className="mt-3 flex gap-2">
                <a className="btn-secondary" href={`mailto:${m.email}?subject=Re: tu mensaje a Viralizamos`}>Responder</a>
                {!m.handled && (
                  <form action={markHandled}>
                    <input type="hidden" name="id" value={m.id} />
                    <button className="btn-ghost">Marcar gestionado</button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
