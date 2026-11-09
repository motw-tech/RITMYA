/** Denuncias (App Store 1.2): tipos y textos compartidos entre el botón, la acción y la bandeja del admin. */
export const REPORT_REASONS = [
  { value: "inapropiado", label: "Contenido ofensivo o inapropiado" },
  { value: "fraude", label: "Fraude, métricas falsas o engaño" },
  { value: "spam", label: "Spam" },
  { value: "derechos", label: "Infringe derechos (música, imagen…)" },
  { value: "otro", label: "Otro motivo" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["value"];
export type ReportTarget = "campaign" | "creator";

export const reportReasonLabel = (v: string) => REPORT_REASONS.find((r) => r.value === v)?.label ?? v;
export const isReportReason = (v: unknown): v is ReportReason => REPORT_REASONS.some((r) => r.value === v);
