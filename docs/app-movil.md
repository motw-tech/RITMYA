# App móvil (especificación del 20/11/2026)

Especificación: «RITMYA · Especificación de la app móvil para desarrollo» (20/11/2026) y su lienzo (páginas «Creador» y
«Artista»). Solo cambia el panel cuando se abre **desde la app de iOS** (user agent `RitmyaApp/…`, `isAppRequest()` en
`src/lib/in-app.ts`). La web, en el móvil o en el ordenador, sigue igual (CreatorShell). Se implementa por fases
(estructura, creador, artista, funciones de la web que faltan); este documento recoge lo que ya está hecho.

## Fase 1 · Estructura (hecha)

- **Sistema visual:** bloque «App de iOS: sistema visual…» al final de `src/app/globals.css` (`.vz-app`): Papel, azul
  noche, naranja, amarillo solo para el rango óptimo y «En revisión». Sin modo oscuro en la app (lo pide la
  especificación). Tarjetas de radio 18 px, botón principal de 52 px y radio 14 px.
- **Iconos de formato:** `FormatIcon` (`src/components/app/FormatIcon.tsx`), el mismo en las dos apps; `trophy` para la
  bolsa de premios y `banknote` para Ampliar en `icons.tsx`.
- **AppShell** (`src/components/app/creator/AppShell.tsx`, `role="creador" | "artista"`): tres botones abajo, el del
  centro un círculo naranja grande. **No hay pestaña de Avisos** (la página sigue existiendo para las push antiguas).
  - Creador: Mis campañas · **Campañas** · Cuenta. Arriba, pastilla de la cartera (→ Mi dinero, hasta que exista Mi
    cartera) y «+» (hoja Más: Estadísticas, Invita y gana, Cuenta de TikTok, Eventos si están activos, comunidad, Ayuda).
  - Artista: Mis campañas · **Crear** («+», → nueva campaña) · Cuenta. Arriba, solo el logo o volver.
  - Punto naranja en «Mis campañas» si hay algo por hacer, sin números.
- **Barra de apartados:** `SegmentedTabs` (`src/components/app/SegmentedTabs.tsx`): segmentos en un solo contenedor,
  punto naranja, se cambia tocando o deslizando (no cuenta un gesto que empieza sobre un botón, enlace o campo). El
  apartado va en `?apartado=`, para que una push abra uno concreto.
- **Mis campañas del creador** (`/app/creador/mis-campanas`): Solicitudes · Ofertas · Pendientes de publicar ·
  Terminadas, con los datos que ya había en Avisos. El detalle de cada tarjeta es de la fase 2.
- **Cuenta del artista:** en la app es también el menú (`cuenta/AppAccountMenu.tsx`): saldo, campañas pasadas, equipo,
  perfil del sello, invitar, Macroinfluencers y Eventos (hasta el selector de tipo de la fase 3), ayuda y legales.
- En la app no hay Inicio: el creador abre en Campañas y el artista en Mis campañas.

## Diseño anterior (19/11/2026), en proceso de sustitución

### Pantallas

| Diseño | Ruta | Dónde |
| --- | --- | --- |
| Campañas | `/app/creador/campanas` | `campanas/AppCampaigns.tsx` (tarjeta con portada, % completada, precio y «Proponer») |
| Ficha | `/app/creador/campanas/[id]` | cabecera en `campanas/[id]/page.tsx` + `Proposal variant="app"` (tarjeta «Tu precio») |
| Avisos | `/app/creador/avisos` (sin pestaña desde la fase 1; la abren las push antiguas) | `avisos/AppNotices.tsx` |
| Cuenta | `/app/creador/cuenta` | `cuenta/AppAccountHeader.tsx` (cifras, «Actualizar», lo que cobra por formato, invitar); debajo, los formularios de siempre |
| Menú | hoja de «+» | `AppShell.tsx` |
| Invita y gana | `/app/creador/referidos` | rama `isAppRequest()` de `referidos/page.tsx` + `AppShare.tsx` |

- El precio de la tarjeta del listado y el de partida en la ficha son el **centro del rango** del creador (al euro),
  el mismo en los dos sitios.
- «Rechazar» una contraoferta es retirarse de la campaña (el creador no contraoferta), con confirmación.
- Colores y piezas: bloque «App de iOS: diseño…» al final de `src/app/globals.css` (`.vz-app`). Con el iPhone en modo
  oscuro, los mismos tokens pasan a azul noche.

## Verlo sin el iPhone (solo en desarrollo)

`/api/dev/app-preview?on=1` pone una cookie que hace que el servidor trate el navegador como la app;
`?on=0` la quita. En producción esa ruta devuelve 404 y la cookie no se lee.

<!-- Redeploy de producción tras el merge del #530 (23/11/2026). -->
