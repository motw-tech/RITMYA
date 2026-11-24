/**
 * Quién decidió una propuesta (especificación de RITMYA, fase 4: «Ver quién decidió, artista o RITMYA, en cada
 * aceptación o contraoferta»). `campaign_applications.decided_by` guarda a quien aceptó, contraofertó o rechazó: alguien
 * del equipo de la organización, un admin de Ritmya (con «Elegid los creadores por mí» o en nombre del artista) o el
 * propio creador cuando acepta una contraoferta.
 */
export type Decider = { kind: "me" } | { kind: "member"; name: string } | { kind: "ritmya" } | { kind: "creator" };

export function deciderOf(
  decidedBy: string | null | undefined,
  ctx: { creatorId: string; me: string; members: ReadonlyMap<string, string | null> },
): Decider | null {
  if (!decidedBy) return null;
  if (decidedBy === ctx.creatorId) return { kind: "creator" };
  if (decidedBy === ctx.me) return { kind: "me" };
  if (ctx.members.has(decidedBy)) return { kind: "member", name: ctx.members.get(decidedBy)?.trim() || "alguien de tu equipo" };
  return { kind: "ritmya" };
}

/** «tú», el nombre de la persona del equipo o «Ritmya». Null si lo decidió el creador o no se sabe. */
export function deciderName(d: Decider | null): string | null {
  if (!d) return null;
  if (d.kind === "me") return "ti";
  if (d.kind === "member") return d.name;
  if (d.kind === "ritmya") return "Ritmya";
  return null;
}
