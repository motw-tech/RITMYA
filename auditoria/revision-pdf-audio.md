# Independent review: code vs Joan's PDF and voice note

- **Date:** 2026-12-07.
- **Branch reviewed:** `claude/revision-pdf-audio-e62131`, identical to `claude/auditoria-postjoan-7e501c` (PR #579 on #578), HEAD `6ea2e4f`.
- **Review type:** read-only, no repo files touched.

## Sources and method

- **Sources:** the PDF text in `joan-u.txt` (13 pages, every section) and the voice note (`whisper/out.txt`). The voice note makes two requests: the app must not be a mirror of the web, and the question of whether the «+4,17 %» is real.
- **How it was built:** the checklist was built from scratch. Each point was checked in code against the final version of every SQL function (the last migration that redefines it), the server actions and the visible texts.
- **Who checked what:**
  - Four reviewers each covered one area. Their working tables, with more detail, are in `C:\Users\prueb\AppData\Local\Temp\claude\s\104447901454\scratchpad\rev-*.md`.
  - Rows marked **(V)** were re-checked by me directly in the code.
  - The rest come from the reviewers with file:line, unverified by me.
- **Paths:** relative to the repo root. SQL refers to the final version of each function.

## Counts

100 rows (sub-points included): **50 OK**, **12 errors**, **36 partial**, **2 missing (outside the code)**.

The 4 confirmed rules (Reportar only on iOS, no 1.100 € gift, Capacitor, 72 h auto-approval) are not counted as faults.

---

## Voice note

| # | Joan asks | Verdict | Evidence | Fix |
|---|---|---|---|---|
| Au1 | «que la aplicación sea una aplicación como tal y que no es un espejo de la página web» | partial | `capacitor.config.ts:23-25` loads `https://www.ritmya.com/app`. It has its own shell (`AppShell.tsx`: 3 tabs, sheets, Back button). About 17 secondary screens reuse the web interface inside the shell. Creator: ayuda, estadísticas, eventos, premios, ranking, referidos, vídeos, cuentas vinculadas, factura. Artist: avisos, ayuda, editar campaña, informe, eventos, macroinfluencers, organización, referidos. Public pages open with the web header and footer. | App versions of those screens (or take them out of the app). Public pages without the web header and footer inside the app. |
| Au2 | +4,17 %: «me sale que le voy a tener que pagar 100 euros… se restan 100 euros más un 4.17» | OK (V) | `src/lib/economics.ts:230-234` (`toOrgPrice` = net ÷ (1 − %)). Approval deducts that same figure: 100 → 125, 50 → 62,50, 41,67 → 52,09. The cents cases are in A14b/c. | Answer for Joan: it was real but only visual; now what he sees is what is deducted. |

## Creator view

| # | Joan asks | Verdict | Evidence | Fix |
|---|---|---|---|---|
| C1 | Fill in `{cobro_100}`, `{premio_1..3}`, `{referidos_artista_1..3}`; «S.L..» | OK | `src/app/(site)/legal/page.tsx:26-58`; `site-content.ts:599-605`. Every placeholder in `legal-defaults.ts` has a value. | Check in production any legal texts edited by hand in Admin → Web → Legal. |
| C2 | One commission model (10 % management; withdrawal free at 30 days or 7,5 %) | OK | `ApplyButton.tsx:57-59,253`; `legal-defaults.ts:92,96`; `panel-content.ts:93-94,108,114`; migration `20261210100000:27-28`. | Also fix the draft `draft.public.faq`, which still has the old text: publishing it brings that text back. |
| C3a | Birth date mandatory at sign-up, with any method | OK | Asked in step 1 of onboarding for every method (`onboarding/actions.ts:44-67,181-185`). | — |
| C3b | «no aprobar a nadie sin ella ni a menores de 18» | **error** (V) | The trigger `creators_adult_check` (`20261209100000_alta_cumplimiento_cobros.sql:38-47`) only stops a birth date that makes them a minor. With the date empty, approval goes through. Only the admin action stops it (`creadores/actions.ts:114-122`). | New migration: in the trigger, `if new.review_status='approved' and old.review_status is distinct from 'approved' and (new.birth_date is null or not public.is_adult(new.birth_date))` → raise. |
| C3c | Ask accounts that are already approved for the date | partial | Gate in `(panel)/layout.tsx:69`. `applyToEvent` does not check age (`creador/(panel)/eventos/actions.ts:29-36`). | Add the age check to `applyToEvent` (or a trigger on event sign-ups). |
| C4 | «Actualizar cifras» only once every 7 days | **error** (V) | `cuentas-vinculadas/actions.ts:59` only applies the limit to the same, still-linked @. It can be skipped by unlinking and reconnecting (`unlinkAccount` `:198-218`) or by changing @ A→B→A. The only remaining limit is 5 reads a day. | Store `last_manual_refresh_at` per creator and platform (not per account) and apply the 7 days to every `connectAccount`/relink. |
| C5 | Ranking only ≥ ×1,1 of their average; leftover prizes not shared out | OK | `20261208100000:72-80`; `src/lib/prizes.ts:77-80`; leftovers go back to the artist (`20261109100000:177-183`). | — |
| C6a | Help: campaigns, linking TikTok, referrals, commission | OK | `panel-content.ts:87-115`. | — |
| C6b | Names «Mi cartera» and «Cuenta de TikTok» | partial (V) | An SQL error message the creator sees still says «Revisa tu cuenta en Cuentas vinculadas» (`20261208100000_reglas_campana_precio.sql:199`). Admin checklist: «vinculada (código en la bio)» (`src/lib/creator-review.ts:35`). | New migration redefining `campaign_applications_cpm_price` with «Cuenta de TikTok». Remove «código en la bio» from the checklist. |
| C7 | Bar «X de 5 invitados para subir al 5 %»; limited time; WhatsApp TikTok only | OK | `referidos/page.tsx:63-71`; `AppShare.tsx:17`; `ShareLink.tsx:16`. | (Related) The video link field still says «TikTok, Instagram o YouTube» (`videos/PublicationStep.tsx:20`): leave only TikTok. |
| C8 | Remove «Denunciar»/«Bloquear» (buttons and terms) | partial (V) | Gone from the web and the terms. «Reportar» should be iOS only but uses `isAppRequest()` (`src/lib/in-app.ts:16-18`), which is also true on Android (`artista/campanas/[id]/page.tsx:639`, `creador/(panel)/campanas/[id]/page.tsx`). The errors in `report-actions.ts:17-45` say «denuncia». | Condition on `appPlatform(ua)==="ios"`; change «denuncia» to «reporte». |
| C9a | Price as a range: «tú eliges cuánto cobras dentro de tu rango» | OK | `(site)/creadores/page.tsx:13,32,45,73`. | — |
| C9b | One term: «media» | OK | «mediana» only remains in comments and admin. | (Note: the value is really the median; the label is what Joan asked for.) |
| C9c | No «por CPM» campaigns in the FAQ and terms | OK | The terms have no CPM. The artist FAQ has «CPM máximo estimado», which Joan himself asks for. | — |
| CE1 | Price with decimals «12.75» | OK | `money-input.ts:15-46`, `PriceSlider.tsx:66-83`, `eurAmountSchema`. | — |
| CE2 | IBAN error that states the real problem | OK | `src/lib/creator/fiscal.ts:19-23`. | — |
| CE3 | Payout data errors all at once, on each field | OK | `creator/validation.ts:88-131`; `FiscalForm.tsx:76`. | — |
| CE4 | Cuenta: one button and one range | OK | `cuenta/ProfileEditor.tsx:242`; `AppAccountHeader.tsx:66-73`. | — |
| CE5 | Incidents with «Abierta / Respondida / Cerrada» | OK | `src/lib/incidents.ts:17-21`; `MyIncidents.tsx`. | — |
| CE6 | Artist list with search or free text | OK | `ArtistPicker.tsx`; `validation.ts:28-36`. | — |

## Artist view

| # | Joan asks | Verdict | Evidence | Fix |
|---|---|---|---|---|
| A1 | Photo posts add their views («leer las views por el ID… sea vídeo o carrusel») | **error** | Matching by ID is OK (`urls.ts:121-125`). But TikTok is only read from Chartex's list. A photo post that isn't there is a «temporary error» (`chartex-parse.ts:253`), retried every day with no views (`views.ts:413-418`) and marked verified without views after 24 h (`views.ts:165`). Effects: it never competes for prizes (`20261208100000:76`, needs views > 0), and the report counts its cost but not its views (`campaign-report.ts:39-41,82-100`). | For TikTok `/photo/`: fall back to Apify by URL (`apify-posts.ts:148` already parses TikTok). After N failures, alert the admin instead of retrying forever. |
| A2a | Server blocks proposing/counteroffering outside the range | partial | The proposal trigger skips campaigns without `cpm_by_format`/`cpm_eur` (`20261208100000:182`). `counter_floor`/`band_on_accept` only act if `band_min_cents`/`band_max_cents` exist (`:225-272`), and they have no backfill, so Ana's case (60 € against 72–150) is still possible on old proposals. 1 € tolerance when `markup_pct>0`. | Backfill the band on open proposals. In the trigger, compute it with `campaign_format_band_cents` when it is null. Remove the 1 € tolerance. |
| A2b | Store the creator's range when they propose | OK | `band_min_cents/band_max_cents` written in the trigger at insert. | (Only applies to new proposals: see backfill.) |
| A3a | Counteroffer: 24 h; expires → out of the campaign and gone from Propuestas | partial | Expiry OK (`expire_deadlines_queued`, hourly cron `vercel.json:8`). But a `withdrawn` proposal still appears in «Cerradas» inside the Propuestas tab. | Do not list the ones that expired from a counteroffer in the Propuestas tab (or move «Cerradas» out of it). |
| A3b | Notice when 1 h is left | partial | `counters_expiring(1)` with an hourly cron: it arrives 0–60 min before the time it states. Hardcoded at 1 h (not in Ajustes). | Run the warning every 15 min or send it with «queda menos de 1 h»; add `counter_warn_hours` to Ajustes. |
| A3c | Delivery: the campaign deadline to publish and upload the link | partial | `deadline_at = now()+delivery_days` OK. A video in «Cambios pedidos», or an old approved draft, stops the clock forever and the money stays reserved. | Count the deadline even with a video in «Cambios pedidos» (or give that state its own deadline). |
| A3d | Expired: 24 h for the artist to press «Darle 24 h más»; otherwise out and money released | OK | `extend_window_hours` + `remove_creator_from_campaign` (frees the reservation). | — |
| A3e | Extension: notice at that moment and 24 h from the click | OK | `extendDeadlineOrg`: `now()+extend_hours`, push + notice, only once. | — |
| A3f | Review 72 h, then accepted automatically | partial | `review_due_videos` OK, but campaigns that Ritmya reviews («Ritmya elige») never auto-approve. | Apply the 72 h to those videos too (or confirm with Joan). |
| A4a | One click on «Siguiente» does not send | OK | Step button with `key`. | — |
| A4b | Budget and date mandatory (it went out with «Sin tope» and no date) | partial | A team member without money permission can send to review without a budget (publishing then blocks it). The date is not required: on publish it becomes today + 1 month. No DB guard. | Require `budget_cents ≥ 500 €` and `ends_at` when sending to review (server) and add a CHECK/trigger on `status in ('pending_review','active')`. |
| A4c | TikTok sound; artist and song mandatory; minimum 500 € | OK | `campaignRulesProblems` + `publishRulesProblem` on every path. | — |
| A5 | Remove sub-filters; only Propuestas, Creadores dentro, Vídeos, Dinero por creador | partial | Chips gone, but the Vídeos tab still groups videos in sections with headings, and the app names the 4 tabs differently from the web. | A single list in Vídeos (status as a badge); same tab names in app and web. |
| A6a | No prize for 0 views; only ≥ ×1,1 | OK | `20261208100000:76`. | — |
| A6b | Multiplier correct (Carla 27.500 / 16.660 = 1,65×) | partial | The ratio uses the creator's 30-day median frozen when they were accepted, not their «media». That is probably why Carla shows 1,1×. | Use the same figure shown as «Views medias» (current or at acceptance, but one) and show the ratio with 2 decimals; re-check with Carla's data. |
| A6c | One criterion for measuring | partial | There are still 3: views 3 days after close (board, «al cerrar»), «Views a 7 días» in the report and current views. | A single metric «views a los 3 días del cierre» in campaign, board, report and prizes. |
| A6d | Max 1 month; ranking 3 days after close | OK | `campaigns_one_month`, `prize_settle_days`. | Prizes already paid (NOSVAMOSDEAQUÍ) were not recalculated: say so to Joan. |
| A7 | «Cuando el influencer pega el enlace» check the author by ID, and the format | **error** (V) | When the link is pasted, only the @ in the URL is compared (`video-link.ts:19-71`, `20261207100000:40-42`). The author-ID check (`publication.ts:150-160`) only runs in `checkPublicationLink`, which skips anything not `approved` (`views.ts:127`). On an already-approved video a different author ends `verified` with only an internal note (`publication.ts:205`), and the money is already credited. Format at paste time: OK. | When the link is pasted (before the artist reviews it): read the post (Chartex/Apify) and compare `authorId` with `creator_accounts.external_user_id` (backfill the missing IDs). If it doesn't match, reject the link with the message. If it is found later, hold the earning (`earning_on_hold`) instead of leaving a note. |
| A8 | Macroinfluencers «Pronto»; easy to add from admin; same for creadores de contenido | OK | «Pronto» in Crear; checkbox in the admin sign-up/profile; `creators.content_creator`. | (Hardcoded: turning it on needs a deploy.) |
| A9 | Help: paid when you approve it | OK | Artist help texts; `pay_on = approval`. | — |
| A10a | «Bolsa» only for the prize pool | partial (V) | The artist still sees movement reasons «Bolsa de la campaña «X»…» (`20261116120000_bolsa_suma_saldo.sql:55`, `20261116130000:35`) in Saldo (`artista/dinero/page.tsx:126`) and in the CSV (`dinero/export/route.ts:33`). | Migration: `update org_transactions set reason = replace(reason,'Bolsa de la campaña','Presupuesto de la campaña')` and change the `format(...)` in the functions that generate it. |
| A10b | Button «Ampliar presupuesto» | OK | `Decide.tsx:136,175`. | — |
| A10c | When pressing Ampliar: raise, lower, or invest in macro/creators | partial | Raising is in `ExtendBudget`; lowering/moving is a separate `ReduceBudget` control (`campanas/[id]/page.tsx:473-475,510-511`), and moving needs an existing macro campaign. | Put the three options in the one «Ampliar presupuesto» sheet. |
| A11 | Server key names must not reach the browser; «media» storage | OK | Import walk from every `"use client"` file: nothing reaches the keys. `media` policies OK (`20261104090100:328-345`). | Hardening: `import "server-only"` in `payments/adyen.ts`, `payments/redsys.ts`, `account-hint.ts`, `health-checks.ts`. |
| A12 | Remove «Denunciar»/«Bloquear» (artists) | partial | = C8 (Android). | = C8. |
| A13 | Resolve the short vm.tiktok.com link when saving | partial | `resolveSoundUrl` on create/edit/admin (`artista/actions.ts:356,421`). But a failed resolve is saved silently; short links already saved (NOSVAMOSDEAQUÍ) are not fixed; `proposeMacro` does not resolve. | Warn in the form if it couldn't be resolved; backfill the saved ones; resolve in `proposeMacro`. |
| A14a | Price the artist sees = what is deducted (÷ 0,8) | OK (V) | `economics.ts:230-234`; `campanas/[id]/page.tsx:640`. | — |
| A14b | Counteroffer with cents | partial | `artista/actions.ts:771`: 61,02 typed → 48,82 net → shown 61,03. | Choose the net (n, n±1) whose gross equals exactly what was typed. |
| A14c | Range/counteroffer limits | partial (V) | `maxEur` is rounded down to whole euros (`page.tsx:640`): a creator max of 26,25 can only be countered up to 26. | Pass the limits in cents. |
| A14d | Report and balance show the same figure | partial | The report converts the sum of nets (`campaign-report.ts:166-170`); Saldo converts charge by charge: they can differ by cents. | Sum the gross per video in both. |
| A14e | No ×1,2 anywhere | **error** (V, admin) | `admin/(plataforma)/parametros/ParamsForms.tsx:126`: «el artista lo ve a» `100·(1+markup)·(1+artist_pct)` = 120 €. | Show `100 ÷ (1 − pct)` = 125 €; clean the comments in `artista/actions.ts:99,770`, `campaign-flow.ts:154`. |
| A15 | «Quedan 485,13 €» doesn't add up | OK | Explained: the old code scaled by 950/750 (1,2667) instead of 1,25. Now `economics.ts:284-303` gives Quedan 645,41 / Comprometido 166,66 / free 478,75. | Tell Joan: it differs from his 491,24 by 12,50 because the prizes now count 62,50 (50 € to creators). |
| A16 | Committed ≤ what is left; released on leave; show «Quedan» and «Comprometido» | OK | `accept_application` with the row locked; `admin_set_campaign_budget` does not go below what is committed; `application_reserved_cents`; `page.tsx:456-547`. | — |
| A17a | 1 week from launching a campaign for billing data | partial | `fiscal_due_at` = org sign-up + 7 days (`20261209100000:79`), not «desde que lanza una campaña»; overdue only blocks creating campaigns. | `fiscal_due_at` = first `published_at` + 7 days, and block new campaigns/top-ups after that. |
| A17b | Nobody launches without a paid invoice or signed contract | **error** (V) | The contract date can never be saved: `regex(/^d{4}-d{2}-d{2}$/)` without backslashes (`admin/(plataforma)/artistas/actions.ts:46`). Macro campaigns are created `approved` without the billing check (`20261202100000:66-71`). No DB guard. | `/^\d{4}-\d{2}-\d{2}$/`; add `org_billing_status` to `propose_macro_campaign`; trigger on the move to `active`. |

## Admin view

| # | Joan asks | Verdict | Evidence | Fix |
|---|---|---|---|---|
| AD1 | Configurable deadlines in Ajustes; the 7-day expiry did not work | partial | Counteroffer, extension window, extension and review are in Parámetros and used in SQL/TS. The 1 h warning and the default 72 h delivery are not in Ajustes (delivery is per campaign). The old 7-day text is gone. | Add `counter_warn_hours` and `default_delivery_hours` to Ajustes. Warning: the first run will remove the whole backlog of overdue creators at once (notify Joan first). |
| AD2 | Automatically check that the video is from the account, by author ID | **error** (V) | = A7. «Verificado» is still a manual checkbox (`CreatorAdminForms.tsx:207`). | = A7. |
| AD3a | Before each withdrawal, re-check that the videos are still published | OK (V) | `views.ts:466-506` before `creator_request_payout`; `earning_on_hold` (`20261207100000:76-129`). | — |
| AD3b | Joan's exact message | partial (V) | `publication.ts:280` and SQL `20261207100000:102` put «Campaña»: in front and use a plural variant for several campaigns. | If Joan wants it literal: show the text as is, with the campaign name on another line. |
| AD3c | That money cannot be withdrawn (and is not shown as available) | **error** (V) | `creator_money_summary.available_cents` (final version `20261111150000:13`) does not exclude `earning_on_hold`; «Mi cartera» shows it as available. | Redefine `creator_money_summary`: `available` with `and not public.earning_on_hold(id)` and a new `held_cents`; «Retenido» line in Mi cartera (web and app). |
| AD3d | If reading fails | partial | A failed read does not hold the money (`views.ts:487`); without Apify nothing is checked (`views.ts:469`). | Decide with Joan; at least alert the admin when the check could not be done. |
| AD4 | What the artist approves stays approved | OK | The sound is no longer checked; it always ends `verified` (`publication.ts:197-205`). | (Combine with A7: an author mismatch should hold the money, not reopen the approval.) |
| AD5 | Creators below the minimums can apply; admin decides | OK | `creator/profile.ts:63-100`; `creadores/actions.ts:111-140`. | `below_minimum_at` is not shown in the admin queue: show it. |
| AD6 | Remove «si tu audiencia es de España, tu precio sube» | OK | No matches; factors removed in `20261209100000`. | — |
| AD7 | Rename the admin «Prueba» | missing (outside code) | There is no screen; `profiles.full_name`. | Change it in the DB with the person's real name. |
| AD8 | Keys in the admin browser; «privado» storage | OK | = A11; `20261104090100:348-369`. | — |
| AD9 | No double approval of payments; who and when, on the payout and in Actividad | OK | `dinero/actions.ts:96-99`; `paid_by/paid_at` (`20261105180100:63-75`); `activity-labels.ts:62`. | Double approval still applies to adjustments/refunds: confirm with Joan. |
| AD10 | The % is stored per campaign and never recalculated | **error** | `campaign_service` OK for campaigns, but the artist's balance is converted with the organisation's current % (`artista/dinero/page.tsx:68-72`, `campaign-flow.ts:94-97`, `money-ops.ts:466`). Going from 20 % to 15 % moves GOLD MUSIC's balance from 3.172,91 to 2.986,27 with no movement. | Store each movement's gross (or %) and show the balance as their sum; at minimum, free balance with the % at which it was paid in. |
| AD11 | Admin: label «neto para influencers» / «total del artista» | partial | Campaign and organisation profiles OK; the organisation's movement list and `/admin/dinero` have no label. | Label those columns too. |

## Landing (ritmya.com)

| # | Joan asks | Verdict | Evidence | Fix |
|---|---|---|---|---|
| L1 | Key messages; drop «te aseguramos un mínimo» | **error** (V) | `creador/onboarding/StepAccounts.tsx:48` «…para calcular tu mínimo asegurado por vídeo.»; `src/lib/creator/profile.ts:59` «Tu precio no puede bajar de tu mínimo asegurado». `creador/onboarding/Intro.tsx:63` «Cobras un precio fijo por cada vídeo aprobado, haga las views que haga». | «…para calcular tu rango de precio por vídeo.» / «Tu precio no puede bajar de X € (…)». / «Cobras el precio que acordaste por cada vídeo aprobado». |
| L1b | «No hay tope máximo por perfil» | partial (to confirm) | `profile.ts:59` puts a maximum price on the creator according to their reach. | Confirm with Joan whether the creator's maximum is removed. |
| L2 | Home SEO (title, description, H1, keywords) | OK | `src/lib/seo.ts`. | — |
| L3 | /artistas SEO: «…con CPM máximo estimado de 1,5 € · RITMYA» | **error** (V) | `(site)/artistas/page.tsx:22` and `(site)/page.tsx:31` format with 2 decimals: «1,50 €» (title, hero, card, FAQ, JSON-LD). | `formatEur(v, v % 1 ? 1 : 0)` for the CPM (or a fixed «1,5 €»). |
| L4 | FAQPage schema | OK | Valid JSON-LD with the visible questions. | — |
| L5 | Alt text on images | partial | `src/app/opengraph-image.tsx:3` alt «Ritmya: tu sound en decenas de cuentas reales» (old message). | «Ritmya: ahora tú decides cuánto ganas por tus TikToks». |
| L6 | App Store and Google Play links (and socials in the footer) | partial | The 4 URLs are empty (`site-content.ts:445-448`); when empty nothing is shown and there is no `sameAs`. | Fill them in Admin → Web → Menú when they exist (Instagram/TikTok already can be). |
| L7 | Menu and menu button (with/without session) | OK | `site-content.ts`. | — |
| L8 | Hero: label, H1, subtitle, buttons | OK | H1 «Ahora tú decides cuánto ganas por tus TikToks.», label «GANA DINERO HACIENDO CAMPAÑAS DE AUDIO EN TIKTOK». | — |
| L8b | Strip «+5 CAMPAÑAS ACTIVAS · TÚ PONES EL PRECIO · RETIRO GRATIS A 30 DÍAS» | partial | `(site)/page.tsx:125` swaps the strip for «N influencers · N vídeos · N views» if there are figures in Admin → Web. | Always show Joan's strip. |
| L9 | «En cada campaña» | OK | | — |
| L10 | Section 01 and influencer card | OK | | — |
| L11 | Artist card (without the 1.100 € line) | OK | By decision. | — |
| L12 | Section 02: tabs, 6 steps, 24 h / 72 h, no «tope máximo de fee» | OK | | — |
| L13 | Step 03 «…te llevas un premio de la bolsa de premios.» | **error** (V) | `site-content.ts:261` «…un premio de la bolsa.»; and `20261214100000_auditoria_post_joan.sql:113-118` changed the DB on purpose from «bolsa de premios.» to «bolsa.». | Code: «…de la bolsa de premios.»; new migration reversing that `replace` in `public.steps`. |
| L14 | Referrals section (POR TIEMPO LIMITADO, 2,5 %, 5 %, «Lo pagamos nosotros…») | OK | | — |
| L15 | Withdrawal section «…entero a los 30 días o con un 7,5 % si lo quieres antes. A Revolut, gratis.» | partial | Adds «; a otro banco, 2,50 €», which is not in Joan's text for this section (it is in his FAQ 04). | Remove it from this section. |
| L16 | FAQ title «Preguntas frecuentes · ¿No la encuentras? Escríbenos y te respondemos en 24 h.» | OK | | — |
| L17 | FAQ 01, 02, 03, 05, 06 | OK | | — |
| L18 | FAQ 04 «Registrarte es gratis. Ves lo que recibes antes de proponer. Retirar es gratis a los 30 días; antes, un 7,5 % de esa parte. A Revolut, gratis; a otro banco, 2,50 €.» | partial | `site-content.ts:356` and `20261210100000` add «De lo que acuerdas se descuenta un {comision_creador} % de gestión…». | Joan's literal text (or confirm with Joan whether he wants the 10 % mentioned; it fits his point C2). |
| L19 | New artist FAQ «¿Cómo sé lo que pago? …CPM máximo estimado de 1,5 €.» | partial | The question says «Soy artista: ¿cómo sé lo que pago?» and the figure shows «1,50 €». | «¿Cómo sé lo que pago?» and «1,5 €» (L3). |
| L20 | Final CTA, final buttons, footer text | OK | | — |
| L21 | Terms: «influencers», «media», «presupuesto», «bolsa» only for prizes | partial | Web: `artistas/page.tsx:81` «…que siga al creador.», title «Términos para creadores», `casos/page.tsx:62` «Lanzar una campaña». App: `AppWelcome.tsx` «Para creadores e influencers», `BudgetProgress.tsx:6`, «Premios para creadores». ~330 «creador(es)» strings in the artist panel. | At least the web and the app's welcome screens: «influencer(s)». Agree with Joan whether the panels change too. |
| L22 | Fix the artist flyer | missing (outside code) | It is not in the repo. | Joan fixes it. |

## App (iOS and Android)

| # | Joan asks | Verdict | Evidence | Fix |
|---|---|---|---|---|
| App1 | Own app navigation and thumb-friendly screens | OK | `AppShell.tsx` (3-tab bar, sheets, 44 px buttons, safe-area). | — |
| App2 | Not a mirror of the web; shares data, not the interface | partial | = Au1 (17 screens reuse the web; remote WebView; risk under App Store guideline 4.2). | = Au1. |
| App3 | Push notifications | partial | iOS wired (`AppDelegate.swift:39-40`, APNs). Android needs `android/app/google-services.json`, which is not in the repo; without it the build has no push. | Add `google-services.json` to the Android build (CI secret) and check the APNs/FCM credentials in Vercel. |
| App4 | Transitions «como en Instagram» (screen slides in) | OK | `AppShell.tsx:98-116`, `app-transitions.css` (View Transitions; without animation on iOS < 18). | — |
| App5 | Every tap responds instantly even if the data loads later | partial | Pressed state, haptics, prefetch and skeletons in the main sections; optimistic UI only in Review, ApplyButton and MoneyForms. Mis campañas, cartera and cuenta have no skeleton of their own. | `loading.tsx` for those 3 sections; optimistic UI in accept/reject proposal, extension and approve. |

---

## Earlier checklist: «Hecho» rows I disagree with

Earlier checklist: `auditoria/comparacion-pdf-audio-2026-12-06.md`.

| Earlier row | It said | I find |
|---|---|---|
| C3 | Hecho | C3b: the DB lets a creator with no date be approved; C3c: `applyToEvent` has no age check. |
| C4 | Hecho («resquicio») | Error: the 7-day limit can be skipped (unlink/relink or A→B→A). |
| C6 | Hecho | «Cuentas vinculadas» in an SQL error the creator sees; «código en la bio» in admin. |
| C9 / L18 (old) | Hecho | «mínimo asegurado» and «haga las views que haga» in onboarding (L1). |
| A1 | Hecho | Error: TikTok photo posts that Chartex doesn't list stay at 0 views forever. |
| A2 | Hecho | Partial: no band backfill, trigger skipped without CPM, 1 € tolerance. |
| A3 / rules | Hecho | «Cambios pedidos» stops the clock; «Cerradas» inside Propuestas; 1 h warning imprecise; «Ritmya elige» without 72 h. |
| A4 | Hecho | Budget and date can be missing when sending to review; no DB guard. |
| A5 | Hecho | Sections with headings in Vídeos; different tab names in the app. |
| A6 | Hecho | Multiplier from the median frozen at acceptance; 3 measurement criteria. |
| A7 / AD2 | Hecho | Error: the author ID is not checked when the link is pasted; only `@` in the URL. Afterwards it is only a note, money already paid. |
| A10 | Hecho | «Bolsa de la campaña» in the artist's movements; Ampliar does not offer lowering/moving in the same place. |
| A13 | Hecho | Silent failures, short links already saved, macro without resolving. |
| A14 / Cobro +4,17 % | Hecho | Admin Parámetros still shows ×(1+%)(1+%) = 120 €; counteroffer with cents; maximum rounded to whole euros. |
| A17 | Hecho | Error: the contract date cannot be saved (regex without `\`); macro without the billing check. |
| AD1 | Hecho | 1 h warning and delivery default not in Ajustes. |
| AD3 | Hecho | Error: held money counted as available in Mi cartera. |
| AD10 | Hecho | Error: the artist's balance is recalculated with the organisation's current %. |
| AD11 | Hecho | Movements and `/admin/dinero` without the label. |
| L3 / L15 | Hecho | «1,50 €» instead of «1,5 €»; the artist FAQ question has a «Soy artista:» prefix. |
| L5 | Hecho | Old OG alt text. |
| L8 | Hecho | The strip is swapped for figures if they exist. |
| L12 | Hecho | Step 03 says «bolsa.» and not «bolsa de premios.» (a later migration undid it). |
| L15 (FAQ 04) | Hecho | It adds the 10 % sentence, which is not Joan's text. |
| L18 | Hecho | «creador(es)» on the web (`/artistas`, terms) and in the app's welcome screen. |
| App1 | Hecho | Android without `google-services.json`: no push. |
| App4 | Hecho | Optimistic UI only in 3 places; sections without their own skeleton. |
