/**
 * Incidencias del creador (C14 de la auditoría de Joan, 06/12/2026): lo que abre desde Ayuda se guarda en
 * contact_messages con su user_id y un estado; las respuestas de Ritmya, en contact_replies. Aquí, lo que no depende
 * del servidor (estados y tema), para el panel y sus tests.
 */
export type IncidentStatus = "open" | "answered" | "closed";

export type Incident = {
  id: string;
  topic: string;
  message: string;
  status: IncidentStatus;
  created_at: string;
  replies: { body: string; created_at: string }[];
};

export const INCIDENT_STATUS: Record<IncidentStatus, { label: string; tone: "review" | "ok" | "neutral" }> = {
  open: { label: "Pendiente", tone: "review" },
  answered: { label: "Respondida", tone: "ok" },
  closed: { label: "Cerrada", tone: "neutral" },
};

export const incidentStatus = (s: string | null | undefined): IncidentStatus => (s === "answered" || s === "closed" ? s : "open");

/** El tema que eligió: «panel: Cobro o factura» → «Cobro o factura». */
export const incidentTopic = (kind: string) => kind.replace(/^panel:\s*/i, "").trim() || "Incidencia";

/** Para el admin: cómo se ve una incidencia en la lista de mensajes. */
export const ADMIN_STATUS_TEXT: Record<IncidentStatus, string> = { open: "Pendiente", answered: "Respondida", closed: "Cerrada" };
