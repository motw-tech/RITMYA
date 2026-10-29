import Link from "next/link";
import { Logo, type LogoImage } from "@/components/Logo";

export function Footer({ logo }: { logo?: LogoImage }) {
  return (
    <footer className="mt-24 border-t border-border bg-surface">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4">
        <div className="md:col-span-2">
          <Logo image={logo} />
          <p className="mt-3 max-w-sm text-sm text-muted">
            Artistas y sellos lanzan campañas; creadores con cara publican con su sound y cobran por vídeo aprobado.
          </p>
          <p className="mt-4 text-sm text-muted">
            <a className="hover:text-foreground" href="mailto:hola@viralizamos.es">
              hola@viralizamos.es
            </a>
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Plataforma</h3>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li><Link className="hover:text-foreground" href="/creadores">Para creadores</Link></li>
            <li><Link className="hover:text-foreground" href="/artistas">Para artistas y sellos</Link></li>
            <li><Link className="hover:text-foreground" href="/como-funciona">Cómo funciona</Link></li>
            <li><Link className="hover:text-foreground" href="/precios">Precios</Link></li>
            <li><Link className="hover:text-foreground" href="/casos">Casos</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Empresa</h3>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li><Link className="hover:text-foreground" href="/contacto">Contacto</Link></li>
            <li><Link className="hover:text-foreground" href="/legal">Aviso legal</Link></li>
            <li><Link className="hover:text-foreground" href="/legal#privacidad">Privacidad</Link></li>
            <li><Link className="hover:text-foreground" href="/legal#cookies">Cookies</Link></li>
            <li><Link className="hover:text-foreground" href="/legal#terminos">Términos</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>© {new Date().getFullYear()} Viralizamos. Hecho en Barcelona.</span>
          <span>Creadores reales. Views reales. Sin exclusividad.</span>
        </div>
      </div>
    </footer>
  );
}
