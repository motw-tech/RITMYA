# Viralizamos

Marketplace que conecta artistas y sellos con creadores de contenido con cara. Fase 1: web pública, registro, onboarding de creadores con precio sugerido y panel de administración.

Stack: Next.js 16 (App Router) · Supabase (Postgres, Auth, Storage) · Tailwind 4 · Vercel · Apify (opcional).

## Puesta en marcha (una vez)

### 1. Supabase
1. Crea un proyecto en [supabase.com](https://supabase.com) (región Frankfurt).
2. SQL Editor → pega el contenido de `supabase/migrations/0001_fase1.sql` → Run.
3. Authentication → Providers → Email: deja activado. En **Authentication → URL Configuration** pon:
   - Site URL: `https://viralizamos.es` (o la URL de Vercel mientras tanto)
   - Redirect URLs: `https://viralizamos.es/auth/callback`, `http://localhost:3000/auth/callback`
4. Project Settings → API: copia `Project URL`, `anon key` y `service_role key`.

> Opcional en pruebas: Authentication → Providers → Email → desactiva "Confirm email" para entrar sin confirmar el correo.

### 2. Variables de entorno
Copia `.env.example` a `.env.local` y rellena. En Vercel, Project Settings → Environment Variables (las mismas).

| Variable | Qué es |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL de Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (solo servidor) |
| `NEXT_PUBLIC_SITE_URL` | URL pública, sin barra final |
| `ADMIN_EMAILS` | Emails que serán admin al entrar (coma) |
| `APIFY_TOKEN` | Opcional. Sin él, el alta pide las cifras a mano |

### 3. Vercel
1. Importa el repositorio de GitHub.
2. Añade las variables de entorno.
3. Deploy. Luego Settings → Domains → añade `viralizamos.es` y sigue las instrucciones de DNS.

### 4. Primer admin
Regístrate en la web con un email que esté en `ADMIN_EMAILS` (como creador o artista, da igual). Al entrar, la app te convierte en admin y te manda a `/app/admin`.

## Desarrollo local
```bash
npm install
cp .env.example .env.local   # y rellena
npm run dev                  # http://localhost:3000
```

## Despliegue
Cada push a `main` lanza el workflow `.github/workflows/deploy-main.yml`, que llama al Deploy Hook de Vercel (secreto `VERCEL_DEPLOY_HOOK_MAIN`) y despliega producción, sin depender de quién hizo el commit. También se puede lanzar a mano desde GitHub → Actions → «Despliegue de main en Vercel» → Run workflow.

## Estructura
```
src/app/(site)        páginas públicas
src/app/(auth)        entrar, registro, callbacks de email
src/app/app/creador   área del creador (onboarding, perfil, campañas)
src/app/app/artista   área del artista (perfil; campañas en fase 2)
src/app/app/admin     administración (creadores, artistas, mensajes, contenido)
src/lib/pricing.ts    regla del precio sugerido (mediana 30 días × CPM)
src/lib/scraping      lectura de métricas vía Apify
supabase/migrations   esquema SQL
```

## Reglas de negocio implementadas
- Precio sugerido = mediana de views de los vídeos de los últimos 30 días × `cpm_eur` / 1000, redondeado a `round_to_eur`, entre `min_eur` y `max_eur`. Si hay menos de `min_videos`, se usan los últimos `min_videos`; si ni así, queda "sin verificar".
- El creador fija su precio entre `creator_min_pct` y `creator_max_pct` del sugerido.
- Parámetros editables en Admin → Contenido y parámetros (tabla `config`).

## Próximas fases
- Fase 2: campañas, solicitudes, shortlist, confirmación, borradores, aprobación, verificación de links.
- Fase 3: cobros (Redsys/SEPA), pagos a creadores, bonus a 30 días, informes.
