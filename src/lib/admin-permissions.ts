/**
 * Permisos por admin (#264). `profiles.admin_permissions`:
 * - null → todos los permisos (así siguen los admins que ya existían);
 * - lista → solo esos (vacía = solo lectura).
 * Sin "server-only": la lista y las etiquetas las usa también la página de gestión de admins.
 */
export const ADMIN_PERMISSIONS = [
  { id: "platform.manage", label: "Gestionar campañas, creadores y vinculaciones", help: "Crear, editar, duplicar y cambiar de estado campañas, revisar, publicar y cancelar eventos, decidir propuestas, vídeos, revisiones y cambios, revisar perfiles y estadísticas de creadores y vincular sus cuentas; dar de alta creadores y organizaciones y editar sus datos; responder mensajes de contacto y reintentar correos." },
  { id: "money.pay", label: "Pagar cobros", help: "Marcar cobros como pagados o rechazarlos y descargar la exportación contable (CSV)." },
  { id: "money.adjust", label: "Mover dinero", help: "Bonus y ajustes a creadores, ingresos y ajustes de organizaciones, facturas y la exportación contable (CSV). Cada operación se aplica al guardarla, sin una segunda aprobación (desde el 15/12/2026)." },
  { id: "config.edit", label: "Cambiar parámetros", help: "Precios, comisiones, textos del panel y recálculo de precios sugeridos." },
  { id: "creator.delete", label: "Dar de baja creadores", help: "Borrar o anonimizar cuentas de creadores y bloquear su acceso." },
  { id: "org.delete", label: "Organizaciones y equipos", help: "Invitar y quitar personas de los equipos y borrar organizaciones y campañas sin actividad." },
  { id: "access.links", label: "Enlaces de acceso", help: "Generar y ver enlaces de acceso a cuentas de creadores y organizaciones (también al invitar), entrar en su panel con «Ver como»." },
  // Separado de «Enlaces de acceso» (auditoría 01/12/2026): cambiar el email da la cuenta entera (con «¿Olvidaste tu
  // contraseña?» se entra y se puede cambiar el IBAN), así que es un permiso propio.
  { id: "account.email", label: "Cambiar el email de una cuenta", help: "Cambiar el email de acceso de un creador. Quien lo cambia puede entrar en esa cuenta (y cambiar su IBAN): dalo solo a quien lo necesite." },
  { id: "admins.manage", label: "Gestionar admins", help: "Dar y quitar estos permisos y revocar admins." },
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number]["id"];

export const ALL_PERMISSIONS = ADMIN_PERMISSIONS.map((p) => p.id) as AdminPermission[];

export function hasPermission(profile: { role: string; admin_permissions?: string[] | null }, perm: AdminPermission): boolean {
  if (profile.role !== "admin") return false;
  return profile.admin_permissions == null || profile.admin_permissions.includes(perm);
}

export function permissionError(profile: { role: string; admin_permissions?: string[] | null }, perm: AdminPermission): string | null {
  if (hasPermission(profile, perm)) return null;
  const p = ADMIN_PERMISSIONS.find((x) => x.id === perm);
  return `No tienes permiso para esto («${p?.label ?? perm}»). Pídeselo a quien gestiona los admins.`;
}
