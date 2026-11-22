# Programa de referidos

Definido el 12/11/2026. Lo paga **Ritmya**: el invitado cobra o paga exactamente lo mismo que si hubiera entrado solo.
Los porcentajes y plazos se cambian en **Admin → Ajustes → Precios y comisiones**; los de abajo son los de producción (22/11/2026).

## Creadores que traen creadores

Cada creador tiene su enlace en **Invita y gana** (`/registro?ref=<código>`).

| Invitado (por orden de alta) | Comisión para quien invita | Sobre qué |
| --- | --- | --- |
| Del 1.º al 5.º | **2,5 %** | Lo que cobra el invitado (neto, ya sin su 10 %) en sus **3 primeras campañas** |
| Del 6.º en adelante | **5 %** | Lo que cobra el invitado en sus **3 primeras campañas** |

- «Primeras campañas»: las primeras en las que el invitado cobra algo, por la fecha de su primer cobro en cada una.
  Todo lo que cobre en esas campañas cuenta (también un segundo vídeo de la primera).
- La comisión aparece en **Mi dinero** de quien invita, con el concepto «2,5 % de Laura (campaña 1 de 3)» o «5 % de
  Pedro (campaña 2 de 3)», y sigue el mismo estado y plazo de cobro que el pago del invitado.
- No hay comisión si las dos cuentas comparten IBAN, NIF o PayPal (autorreferido).
- Parámetros: `referral_creator_pct` (2,5), `referral_creator_first_n` (5), `referral_creator_campaigns` (3),
  `referral_creator_top_pct` (5), `referral_creator_top_campaigns` (3; 0 = sin límite).

## Artistas y sellos que traen artistas y sellos

Cada organización tiene su enlace en **Invita y gana** del panel del artista
(`/registro?ref=<código>&tipo=artista`); quien se da de alta con él queda vinculado durante su **primer año**.

| Meses desde el alta de la cuenta invitada | Abono para quien la trajo |
| --- | --- |
| 1 a 3 | **10 %** de cada ingreso de la invitada |
| 4 a 6 | **5 %** |
| 7 a 12 | **2,5 %** |
| Desde el 13 | Nada |

- «Ingreso» = lo que la invitada paga a Ritmya (su presupuesto total, con el servicio dentro).
- Se abona en el **saldo** de quien la trajo, para sus campañas, como «Ajuste» con el concepto «Referido: 10 % del
  ingreso de X (1.000 €)». El importe es el que ve en su panel: 1.000 € ingresados → 100 € más en su saldo.
- Si el ingreso se anula, el abono también.
- No hay abono si una misma persona está en las dos cuentas.
- Parámetros: `referral_artist_pct_1/2/3` (10 / 5 / 2,5) y `referral_artist_months_1/2/3` (3 / 6 / 12).

## Dónde está

- Base de datos: `supabase/migrations/20261112170000_referidos_nuevos.sql` (`create_referral_commission` para creadores;
  `org_referral_on_deposit` para artistas; `organizations.referral_code`, `referred_by_org`, `referred_at`).
- App: `src/lib/referrals.ts`, `src/app/app/creador/(panel)/referidos`, `src/app/app/artista/referidos`.
- Tests: `supabase/tests/44_referidos_reunion.test.sql` (creadores) y `51_referidos_artistas.test.sql` (artistas).
