import { PageTitle } from "@/components/app/ui";
import { fetchAll } from "@/lib/paginate";
import { hasPermission } from "@/lib/admin-permissions";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import type { AdminTask } from "@/lib/admin-tasks";
import { TaskBoard } from "./TaskBoard";

export const metadata = { title: "Tareas" };

/** Tablero de tareas del equipo: Backlog, En proceso, Listas y Para más tarde. */
export default async function AdminTasksPage() {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const [tasks, admins] = await Promise.all([
    // Todas, por páginas (PostgREST corta a 1000 filas).
    fetchAll((a, b) => admin.from("admin_tasks").select("id, title, notes, status, position, assignee").order("position").order("id").range(a, b)),
    admin.from("profiles").select("id, full_name").eq("role", "admin").eq("status", "active").order("full_name").then((r) => must(r, "admins") ?? []),
  ]);
  return (
    <>
      <PageTitle title="Tareas" intro="Apunta lo que hay que hacer y muévelo de columna arrastrando la tarjeta (o con «Mover a…»)." />
      <TaskBoard initial={tasks as AdminTask[]} admins={admins.map((a) => ({ id: a.id, name: a.full_name || "Admin" }))} me={s.userId} readOnly={!hasPermission(s.profile, "platform.manage")} />
    </>
  );
}
