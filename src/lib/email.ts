import "server-only";

/**
 * Envío de correos transaccionales con Resend (API REST, sin SDK).
 * Variables: RESEND_API_KEY (obligatoria para enviar) y EMAIL_FROM ("Viralizamos <hola@viralizamos.es>").
 * Sin clave no falla nada: se registra en consola y se devuelve { skipped: true }.
 */

const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL || "https://viralizamos.vercel.app";
const from = () => process.env.EMAIL_FROM || "Viralizamos <onboarding@resend.dev>";

export interface Mail {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

export async function sendEmail(mail: Mail): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.warn("[email] RESEND_API_KEY no configurada; no se envía:", mail.subject, "→", mail.to);
    return { ok: false, skipped: true };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: from(), to: Array.isArray(mail.to) ? mail.to : [mail.to], subject: mail.subject, html: mail.html, text: mail.text, reply_to: mail.replyTo }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error("[email] Resend respondió", res.status, body);
      return { ok: false, error: `Resend ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    console.error("[email] error", e);
    return { ok: false, error: e instanceof Error ? e.message : "error" };
  }
}

/* ---------- Plantilla base ---------- */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function layout(opts: { title: string; paragraphs: string[]; cta?: { label: string; href: string }; footer?: string }) {
  const brand = "#ff5a36";
  const body = opts.paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#2b3347">${p}</p>`).join("");
  const cta = opts.cta
    ? `<p style="margin:22px 0 6px"><a href="${opts.cta.href}" style="display:inline-block;background:${brand};color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;font-size:15px">${esc(opts.cta.label)}</a></p>`
    : "";
  return `<!doctype html><html lang="es"><body style="margin:0;background:#fbf8f3;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;padding:32px 20px">
    <p style="margin:0 0 22px;font-size:22px;font-weight:800;color:#14213d;letter-spacing:-.02em">viralizamos<span style="color:${brand}">s</span></p>
    <div style="background:#fff;border:1px solid #e6e1d8;border-radius:14px;padding:26px 24px">
      <h1 style="margin:0 0 14px;font-size:22px;line-height:1.2;color:#14213d">${esc(opts.title)}</h1>
      ${body}${cta}
    </div>
    <p style="margin:18px 4px 0;font-size:12px;color:#5b6475">${opts.footer ?? `Viralizamos · <a href="${siteUrl()}" style="color:#5b6475">${siteUrl().replace(/^https?:\/\//, "")}</a>`}</p>
  </div></body></html>`;
}

const plain = (title: string, paragraphs: string[], cta?: { label: string; href: string }) => [title, "", ...paragraphs.map((p) => p.replace(/<[^>]+>/g, "")), cta ? `\n${cta.label}: ${cta.href}` : "", "", "Viralizamos"].join("\n");

/* ---------- Correos a creadores ---------- */

export function creatorSubmittedMail(to: string, name: string): Mail {
  const title = "Hemos recibido tu perfil";
  const ps = [`Hola ${esc(name)}, tu perfil de creador ya está en revisión. Comprobamos que tu cuenta es real, que sales en tus vídeos y que tus cifras cuadran.`, "Normalmente tardamos menos de 24 horas en días laborables. Te avisamos por email en cuanto esté aprobado.", "Mientras tanto, vincula tu TikTok y sube tus estadísticas desde el panel: así vas más rápido."];
  const cta = { label: "Ir a mi panel", href: `${siteUrl()}/app/creador` };
  return { to, subject: title, html: layout({ title, paragraphs: ps, cta }), text: plain(title, ps, cta) };
}

export function creatorApprovedMail(to: string, name: string): Mail {
  const title = "Tu perfil está aprobado";
  const ps = [`Hola ${esc(name)},`, "Hemos revisado tu perfil y ya formas parte de Viralizamos. A partir de ahora verás las campañas abiertas y podrás solicitar las que te encajen.", "Recuerda: tu precio por vídeo es fijo y lo cobras a las 48 horas de que el vídeo publicado quede verificado."];
  const cta = { label: "Ver campañas", href: `${siteUrl()}/app/creador` };
  return { to, subject: "Tu perfil en Viralizamos está aprobado", html: layout({ title, paragraphs: ps, cta }), text: plain(title, ps, cta) };
}

export function creatorChangesMail(to: string, name: string, note: string): Mail {
  const title = "Necesitamos algunos cambios en tu perfil";
  const ps = [`Hola ${esc(name)},`, "Hemos revisado tu perfil y antes de aprobarlo necesitamos que ajustes lo siguiente:", `<strong>${esc(note)}</strong>`, "Cuando lo tengas, vuelve a tu perfil y guárdalo; lo revisamos de nuevo lo antes posible."];
  const cta = { label: "Ir a mi perfil", href: `${siteUrl()}/app/creador/cuenta` };
  return { to, subject: "Necesitamos algunos cambios en tu perfil de Viralizamos", html: layout({ title, paragraphs: ps, cta }), text: plain(title, ps, cta) };
}

export function creatorRejectedMail(to: string, name: string): Mail {
  const title = "No hemos podido aprobar tu perfil";
  const ps = [`Hola ${esc(name)},`, "Hemos revisado tu perfil y, por ahora, no encaja con lo que buscan las campañas activas. Esto puede cambiar: si tu cuenta crece o cambias de tipo de contenido, escríbenos y lo volvemos a mirar.", "Gracias por registrarte."];
  const cta = { label: "Escribirnos", href: `${siteUrl()}/contacto` };
  return { to, subject: "Sobre tu perfil en Viralizamos", html: layout({ title, paragraphs: ps, cta }), text: plain(title, ps, cta) };
}

export function creatorSuspendedMail(to: string, name: string, note: string): Mail {
  const title = "Tu perfil ha sido suspendido";
  const ps = [`Hola ${esc(name)},`, "Hemos suspendido tu perfil en Viralizamos.", ...(note ? [`Motivo: <strong>${esc(note)}</strong>`] : []), "Si crees que es un error, responde a este correo o escríbenos desde la web."];
  const cta = { label: "Escribirnos", href: `${siteUrl()}/contacto` };
  return { to, subject: "Tu perfil en Viralizamos ha sido suspendido", html: layout({ title, paragraphs: ps, cta }), text: plain(title, ps, cta) };
}

/* ---------- Aviso al admin ---------- */

export function contactNotificationMail(to: string[], d: { name: string; email: string; kind: string; message: string }): Mail {
  const title = `Nuevo mensaje de contacto (${d.kind})`;
  const ps = [`<strong>${esc(d.name)}</strong> · ${esc(d.email)}`, esc(d.message).replace(/\n/g, "<br>")];
  const cta = { label: "Ver en el admin", href: `${siteUrl()}/app/admin/mensajes` };
  return { to, subject: `[Viralizamos] ${title}`, html: layout({ title, paragraphs: ps, cta }), text: plain(title, ps, cta), replyTo: d.email };
}

export const adminEmails = () => (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim()).filter(Boolean);

/** Correo sencillo con la plantilla de la marca y un botón al panel. */
export function simpleMail(to: string, title: string, text: string, cta: { label: string; href: string } = { label: "Ir a mi panel", href: `${siteUrl()}/app/creador` }): Mail {
  const ps = [esc(text)];
  return { to, subject: title, html: layout({ title, paragraphs: ps, cta }), text: plain(title, ps, cta) };
}
