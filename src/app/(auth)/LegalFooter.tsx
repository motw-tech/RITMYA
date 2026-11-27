import Link from "next/link";

/**
 * Pie legal de las pantallas claras «Papel» de la web (acceso y onboarding del creador): aviso de edad (Admin → Registro
 * y acceso) con «mayores de 18 años» en negrita y los enlaces Aviso legal, Términos, Privacidad y Cookies.
 */
export function LegalFooter({ ageNote, className = "px-4 pb-10 text-center text-xs text-[#5b6478] sm:pb-8" }: { ageNote?: string; className?: string }) {
  return (
    <footer className={className}>
      {ageNote && (
        <p className="mb-2">
          {ageNote.split(/(mayores de 18 años)/i).map((part, i) => (part.toLowerCase() === "mayores de 18 años" ? <strong key={i} className="text-[#14213d]">{part}</strong> : <span key={i}>{part}</span>))}
        </p>
      )}
      <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1" aria-label="Legal">
        <Link href="/legal" className="hover:text-[#14213d]">Aviso legal</Link>
        <Link href="/legal#terminos" className="hover:text-[#14213d]">Términos y condiciones</Link>
        <Link href="/legal#privacidad" className="hover:text-[#14213d]">Política de privacidad</Link>
        <Link href="/legal#cookies" className="hover:text-[#14213d]">Política de cookies</Link>
      </nav>
    </footer>
  );
}
