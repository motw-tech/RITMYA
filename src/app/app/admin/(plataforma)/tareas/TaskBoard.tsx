"use client";
import { useState, useTransition } from "react";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { placeTask, TASK_COLUMNS, type AdminTask } from "@/lib/admin-tasks";
import type { AdminTaskStatus } from "@/lib/database.types";
import { createTask, deleteTask, moveTask, updateTask, type TaskInput } from "./actions";

type Admin = { id: string; name: string };
type Drop = { col: AdminTaskStatus; beforeId: string | null };

const sorted = (tasks: AdminTask[], col: AdminTaskStatus) => tasks.filter((t) => t.status === col).sort((a, b) => a.position - b.position);

/**
 * Tablero de tareas. Arrastrar y soltar con la API nativa de HTML5 (sin dependencias): al pasar por encima de una
 * columna se calcula el hueco según la altura del cursor y se marca con una línea. Los cambios se ven al momento y
 * se guardan después; si fallan, se deshacen. En móvil o con teclado: «Mover a…» y las flechas de cada tarjeta.
 */
/** `readOnly`: admin sin «Gestionar» (las acciones lo exigen): ve el tablero sin editar, mover ni crear. */
export function TaskBoard({ initial, admins, me, readOnly = false }: { initial: AdminTask[]; admins: Admin[]; me: string; readOnly?: boolean }) {
  const [tasks, setTasks] = useState(initial);
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    // El servidor ha vuelto a pintar la página (revalidatePath): sus datos mandan.
    setPrevInitial(initial);
    setTasks(initial);
  }
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [error, setError] = useState("");
  const [, start] = useTransition();

  /** Cambio optimista: se aplica ya y se deshace si la acción falla. */
  function apply(next: AdminTask[], save: () => Promise<{ error?: string }>) {
    const before = tasks;
    setTasks(next);
    setError("");
    start(async () => {
      const r = await save();
      if (r?.error) {
        setTasks(before);
        setError(r.error);
      }
    });
  }

  function move(id: string, col: AdminTaskStatus, beforeId: string | null) {
    const position = placeTask(tasks, id, col, beforeId);
    if (position == null) return;
    apply(
      tasks.map((t) => (t.id === id ? { ...t, status: col, position } : t)),
      () => moveTask(id, col, position),
    );
  }

  /** Sube o baja una tarjeta un puesto dentro de su columna (teclado / móvil). */
  function nudge(task: AdminTask, dir: -1 | 1) {
    const col = sorted(tasks, task.status);
    const i = col.findIndex((t) => t.id === task.id);
    if (dir === -1 && i > 0) move(task.id, task.status, col[i - 1].id);
    if (dir === 1 && i < col.length - 1) move(task.id, task.status, col[i + 2]?.id ?? null);
  }

  function onDragOver(e: React.DragEvent<HTMLElement>, col: AdminTaskStatus) {
    if (!dragId || readOnly) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    // Primera tarjeta cuya mitad queda por debajo del cursor: el hueco va delante de ella.
    const cards = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-task-id]")).filter((el) => el.dataset.taskId !== dragId);
    const next = cards.find((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    const beforeId = next?.dataset.taskId ?? null;
    if (drop?.col !== col || drop.beforeId !== beforeId) setDrop({ col, beforeId });
  }

  function onDrop(e: React.DragEvent<HTMLElement>, col: AdminTaskStatus) {
    e.preventDefault();
    if (readOnly) return setDragId(null);
    const id = dragId ?? e.dataTransfer.getData("text/plain");
    if (id && drop?.col === col) move(id, col, drop.beforeId);
    setDragId(null);
    setDrop(null);
  }

  const nameOf = (id: string | null) => admins.find((a) => a.id === id)?.name ?? null;

  return (
    <div>
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}
      {readOnly && <p className="mb-3 text-xs text-muted">Solo lectura: cambiar las tareas exige el permiso «Gestionar campañas, creadores y vinculaciones».</p>}
      <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {TASK_COLUMNS.map((c) => {
          const list = sorted(tasks, c.key);
          const showLine = (beforeId: string | null) => dragId && drop?.col === c.key && drop.beforeId === beforeId;
          return (
            <section
              key={c.key}
              aria-label={c.label}
              onDragOver={(e) => onDragOver(e, c.key)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
              }}
              onDrop={(e) => onDrop(e, c.key)}
              className={`flex min-h-40 flex-col rounded-[var(--radius-card)] border bg-background/60 p-2 transition-colors ${drop?.col === c.key ? "border-brand/60 bg-brand-soft" : "border-border"}`}
            >
              <h2 className="flex items-center justify-between px-1 pb-2 text-sm font-semibold">
                {c.label}
                <span className="text-xs font-normal text-muted tabular-nums">{list.length}</span>
              </h2>
              <ul className="flex flex-1 flex-col gap-2">
                {list.map((t) => (
                  <li key={t.id}>
                    {showLine(t.id) && <DropLine />}
                    <TaskCard
                      task={t}
                      admins={admins}
                      assigneeName={nameOf(t.assignee)}
                      dragging={dragId === t.id}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", t.id);
                        e.dataTransfer.effectAllowed = "move";
                        setDragId(t.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setDrop(null);
                      }}
                      onMove={(col) => move(t.id, col, null)}
                      onNudge={(dir) => nudge(t, dir)}
                      onSave={(input) =>
                        new Promise((resolve) =>
                          apply(
                            tasks.map((x) => (x.id === t.id ? { ...x, title: input.title.trim(), notes: input.notes.trim() || null, assignee: input.assignee || null } : x)),
                            async () => {
                              const r = await updateTask(t.id, input);
                              resolve(r.error ?? "");
                              return r;
                            },
                          ),
                        )
                      }
                      onDelete={() => apply(tasks.filter((x) => x.id !== t.id), () => deleteTask(t.id))}
                    />
                  </li>
                ))}
                {showLine(null) && <DropLine />}
              </ul>
              {!readOnly && <NewTask
                col={c.key}
                admins={admins}
                me={me}
                onCreated={(task) => setTasks((prev) => (prev.some((x) => x.id === task.id) ? prev : [...prev, task]))}
              />}
            </section>
          );
        })}
      </div>
      </fieldset>
    </div>
  );
}

function DropLine() {
  return <div aria-hidden className="mb-2 h-0.5 rounded-full bg-brand" />;
}

function TaskFields({ value, onChange, admins, idPrefix }: { value: TaskInput; onChange: (v: TaskInput) => void; admins: Admin[]; idPrefix: string }) {
  return (
    <div className="space-y-2">
      <label className="sr-only" htmlFor={`${idPrefix}-title`}>Tarea</label>
      <input id={`${idPrefix}-title`} className="input text-sm" autoFocus required maxLength={200} placeholder="¿Qué hay que hacer?" value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} />
      <label className="sr-only" htmlFor={`${idPrefix}-notes`}>Notas</label>
      <textarea id={`${idPrefix}-notes`} className="input min-h-16 text-sm" maxLength={4000} placeholder="Notas (opcional)" value={value.notes} onChange={(e) => onChange({ ...value, notes: e.target.value })} />
      <label className="sr-only" htmlFor={`${idPrefix}-assignee`}>Responsable</label>
      <select id={`${idPrefix}-assignee`} className="input text-sm" value={value.assignee} onChange={(e) => onChange({ ...value, assignee: e.target.value })}>
        <option value="">Sin responsable</option>
        {admins.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function NewTask({ col, admins, me, onCreated }: { col: AdminTaskStatus; admins: Admin[]; me: string; onCreated: (t: AdminTask) => void }) {
  const empty: TaskInput = { title: "", notes: "", assignee: "" };
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(empty);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button type="button" className="mt-2 rounded-md px-2 py-1.5 text-left text-sm text-muted hover:bg-surface hover:text-foreground" onClick={() => setOpen(true)}>
        + Añadir tarea
      </button>
    );
  }
  return (
    <form
      className="mt-2 rounded-lg border border-border bg-surface p-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createTask(value, col);
          if (r.error || !r.task) return setError(r.error ?? "No se ha podido crear.");
          onCreated(r.task);
          setValue(empty);
          setError("");
        });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <TaskFields value={value} onChange={setValue} admins={admins} idPrefix={`new-${col}`} />
      {admins.some((a) => a.id === me) && !value.assignee && (
        <button type="button" className="mt-1 text-xs text-muted underline" onClick={() => setValue({ ...value, assignee: me })}>
          Asignármela
        </button>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
      <div className="mt-2 flex gap-2">
        <button className="btn-primary text-xs" disabled={pending || !value.title.trim()}>
          {pending ? "Añadiendo…" : "Añadir"}
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>
          Cerrar
        </button>
      </div>
    </form>
  );
}

function TaskCard({
  task,
  admins,
  assigneeName,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
  onNudge,
  onSave,
  onDelete,
}: {
  task: AdminTask;
  admins: Admin[];
  assigneeName: string | null;
  dragging: boolean;
  onDragStart: (e: React.DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onMove: (col: AdminTaskStatus) => void;
  onNudge: (dir: -1 | 1) => void;
  onSave: (input: TaskInput) => Promise<string>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<TaskInput>({ title: "", notes: "", assignee: "" });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  if (editing) {
    return (
      <form
        data-task-id={task.id}
        className="rounded-lg border border-brand/40 bg-surface p-2 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const err = await onSave(value);
            if (err) setError(err);
            else setEditing(false);
          });
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setEditing(false);
        }}
      >
        <TaskFields value={value} onChange={setValue} admins={admins} idPrefix={`edit-${task.id}`} />
        {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button className="btn-primary text-xs" disabled={pending || !value.title.trim()}>
            {pending ? "Guardando…" : "Guardar"}
          </button>
          <button type="button" className="btn-ghost text-xs" onClick={() => setEditing(false)}>
            Cancelar
          </button>
          <span className="ml-auto">
            <ConfirmButton label="Borrar" danger effect="Se borra la tarea. No se puede deshacer." confirmLabel="Sí, borrar" onConfirm={onDelete} />
          </span>
        </div>
      </form>
    );
  }

  return (
    <article
      data-task-id={task.id}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`group cursor-grab rounded-lg border border-border bg-surface p-3 shadow-sm active:cursor-grabbing ${dragging ? "opacity-40" : ""} ${task.status === "done" ? "text-muted" : ""}`}
    >
      <button
        type="button"
        className="block w-full text-left text-sm font-medium hover:underline"
        title="Editar"
        onClick={() => {
          setValue({ title: task.title, notes: task.notes ?? "", assignee: task.assignee ?? "" });
          setError("");
          setEditing(true);
        }}
      >
        <span className={`[overflow-wrap:anywhere] ${task.status === "done" ? "line-through" : ""}`}>{task.title}</span>
      </button>
      {task.notes && <p className="mt-1 line-clamp-3 whitespace-pre-line text-xs text-muted">{task.notes}</p>}
      <div className="mt-2 flex items-center gap-1">
        {assigneeName && <span className="badge mr-auto truncate">{assigneeName}</span>}
        <span className={`flex items-center gap-1 ${assigneeName ? "" : "ml-auto"}`}>
          <button type="button" className="rounded px-1.5 text-xs text-muted hover:bg-background hover:text-foreground" aria-label={`Subir «${task.title}»`} onClick={() => onNudge(-1)}>
            ↑
          </button>
          <button type="button" className="rounded px-1.5 text-xs text-muted hover:bg-background hover:text-foreground" aria-label={`Bajar «${task.title}»`} onClick={() => onNudge(1)}>
            ↓
          </button>
          <label className="sr-only" htmlFor={`move-${task.id}`}>Mover «{task.title}» a</label>
          <select
            id={`move-${task.id}`}
            className="rounded border border-border bg-surface px-1 py-0.5 text-xs text-muted"
            value=""
            onChange={(e) => e.target.value && onMove(e.target.value as AdminTaskStatus)}
          >
            <option value="">Mover a…</option>
            {TASK_COLUMNS.filter((c) => c.key !== task.status).map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </span>
      </div>
    </article>
  );
}
