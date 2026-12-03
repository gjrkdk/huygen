# Hoe open-source SaaS-producten hun codebase werkelijk opbouwden, en wat ze ombouwden

Peildatum: 3 december 2026. Input voor de architectuurkeuze van een nieuw open-source product (tijdregistratie + facturatie, TypeScript, klein team, zelf te hosten, web-UI + REST-API + MCP-server).

## Werkwijze en beperkingen

- Repositories zijn bekeken via de GitHub-API op de default branch van die dag: mappenlijsten, `package.json`/`composer.json`, compose-bestanden, README/AGENTS/ARCHITECTURE-docs en losse bronbestanden. Blogposts zijn opgehaald van de eigen sites.
- Een bewering over een map of bestand betekent: die map of dat bestand is gezien. Wat alleen uit een naam is afgeleid, of wat ik niet kon vinden, staat als **niet geverifieerd**.
- Een bestand lezen zegt niet hoe consequent een patroon in de hele codebase wordt gevolgd. Waar ik maar één of twee bestanden las, staat dat erbij.
- Twee feiten kleuren het woord "succesvol" en horen vooraf genoemd:
  - **Cal.com is sinds april 2026 closed source.** De publieke repo heet nu `calcom/cal.diy` (MIT, zonder teams, organisaties, workflows, SSO en zonder API v1). Bron: https://cal.com/blog/cal-com-goes-closed-source-why en https://cal.com/blog/cal-diy-open-source-to-closed-source (15 april 2026), README: https://github.com/calcom/cal.diy/blob/main/README.md
  - **Midday is in mei 2026 overgenomen door Ramp en bouwt het product af.** Bron: https://ramp.com/blog/midday-joining-ramp (7 mei 2026). Laatste commit in de repo: 13 juni 2026, "Wind down billing: bulk cancel script, preserve plans on revoke, in-app sunset banner" (https://github.com/midday-ai/midday/commits/main). De code blijft bruikbaar als referentie, maar het is geen levend project meer.

---

## 1. Cal.com (nu Cal.diy)

Repo: https://github.com/calcom/cal.diy

**1. Deploybare apps.** Twee: `apps/web` (Next.js) en `apps/api/v2` (NestJS). De compose definieert `database`, `redis`, `calcom`, `calcom-api` en `studio` (https://github.com/calcom/cal.diy/blob/main/docker-compose.yml). API v2 kwam er op 20 maart 2024 bij in één PR samen met "platform atoms" (https://github.com/calcom/cal.diy/commit/0a15483c461a6541b1759e499d088b5432390232). API v1 is uitgefaseerd en zit niet meer in Cal.diy ("Cal.diy ships with API v2 only", https://cal.com/blog/cal-diy-open-source-to-closed-source).
- **Waarom NestJS voor v2: niet geverifieerd.** De PR-tekst zegt alleen "Adds platform api, packages, and atoms" en ik vond geen blogpost van Cal.com die de keuze motiveert.

**2. Plek van de businesslogica.** Gemengd, en Cal.com noemt dat zelf een probleem. De logica zit deels in `packages/features/<domein>/` (services, repositories, DI-containers; zie https://github.com/calcom/cal.diy/tree/main/packages/features/bookings) en deels nog in tRPC-handlers. Voorbeeld: `packages/trpc/server/routers/viewer/bookings/confirm.handler.ts` importeert Prisma rechtstreeks en bevat de regel "TODO: Convert it to a service as this fn is the single point of entry across trpc, magic-links, and API v2" (https://github.com/calcom/cal.diy/blob/main/packages/trpc/server/routers/viewer/bookings/confirm.handler.ts).

**3. Architectuurbegrippen.** Uitgesproken richting sinds oktober 2025: "transitioning to a strict architectural model based on Vertical Slice Architecture and Domain-Driven Design (DDD)", met application services, domain services, repositories, DI en DTO's op elke grens (https://cal.com/blog/engineering-in-2026-and-beyond, 14 oktober 2025). In de repo zichtbaar als `repositories/`, `services/`, `di/` per feature en interface-bestanden zoals `IBookingRepository.ts`. AGENTS.md: "Never put business logic in repositories - that belongs in Services" (https://github.com/calcom/cal.diy/blob/main/AGENTS.md). Aggregates of value objects als benoemde bouwstenen: niet gezien.

**4. UI én API.** De web-UI praat via tRPC, de publieke API is een aparte NestJS-app. Die deelt logica via het pakket `@calcom/platform-libraries`: een barrel die services uit `packages/features` her-exporteert, en ook een tRPC-handler (`addGuestsHandler`) (https://github.com/calcom/cal.diy/blob/main/packages/platform/libraries/bookings.ts). Daarbovenop heeft API v2 een eigen laag van controllers, input/output-services en repositories per datumversie (https://github.com/calcom/cal.diy/tree/main/apps/api/v2/src/platform/bookings/2024-08-13/services). Gedeelde kern dus, maar twee transportlagen met elk hun eigen mapping. MCP in deze repo: niet geverifieerd.

**5. Achtergrondtaken.** Een eigen "Tasker"-abstractie. De standaard is `InternalTasker`: taken in een databasetabel, verwerkt door een cron die een HTTP-route aanroept, zonder externe dependency (https://github.com/calcom/cal.diy/blob/main/packages/features/tasker/README.md, factory: https://github.com/calcom/cal.diy/blob/main/packages/features/tasker/tasker-factory.ts). Daarnaast een Trigger.dev-configuratie voor notificaties, kalenders en webhooks (https://github.com/calcom/cal.diy/blob/main/packages/features/trigger.config.ts) en cron-routes in `apps/web/app/api/cron`. API v2 gebruikt Bull met Redis (`@nestjs/bull`, `bull`, `ioredis` in https://github.com/calcom/cal.diy/blob/main/apps/api/v2/package.json).

**6. Bekende pijn.**
- De eigen blog: een Prisma-upgrade "should have been just a localized refactor behind shielded repositories" maar werd "a meandering, nearly-endless chase of issues across multiple apps"; en "no application or core logic should be seen in API routes or tRPC handlers" (https://cal.com/blog/engineering-in-2026-and-beyond). Dezelfde post noemt dat op een bepaald moment 55-60% van de engineeringtijd naar fixes ging.
- De koppeling tussen de twee apps kost proces: `@calcom/platform-libraries` wordt via npm geversioneerd en moet opnieuw gepubliceerd worden bij nieuwe exports, gewijzigde functies of een brekende Prisma-schemawijziging (https://github.com/calcom/cal.diy/blob/main/packages/platform/libraries/README.md). De API v2-README beschrijft dat je de API moet herstarten of een watch-build moet draaien als een van vijf platform-pakketten wijzigt (https://github.com/calcom/cal.diy/blob/main/apps/api/v2/README.md).
- Self-hosters: langlopende issues over een instance die naar `localhost:3000` blijft verwijzen (https://github.com/calcom/cal.diy/issues/8501, 46 reacties; https://github.com/calcom/cal.diy/issues/21921, 24 reacties). De oorzaak heb ik niet uit de threads gehaald: niet geverifieerd.

---

## 2. Documenso

Repo: https://github.com/documenso/documenso

**1. Deploybare apps.** Eén proces voor alles. `apps/remix` is een React Router-app met een Hono-server die UI, `/api/v1` (ts-rest), `/api/v2` (tRPC met OpenAPI), `/api/trpc` en `/api/jobs` serveert (https://github.com/documenso/documenso/blob/main/ARCHITECTURE.md). De productie-compose heeft twee services: `database` en `documenso` (https://github.com/documenso/documenso/blob/main/docker/production/compose.yml). Daarnaast bestaan `apps/docs` en `apps/openpage-api` (publieke statistieken), die geen deel van het product zijn.
- **Wat veranderde:** het framework, niet het aantal apps. Rewrite in 2023 naar Next.js 13 met server components en actions (https://documenso.com/blog/why-were-doing-a-rewrite, 5 augustus 2023); daarna van server actions terug naar tRPC (https://documenso.com/blog/removing-server-actions); daarna helemaal van Next.js af naar React Router + Vite (https://documenso.com/blog/why-we-moved-off-next-js, 31 maart 2025).

**2. Plek van de businesslogica.** In een aparte laag: `packages/lib/server-only/<domein>/<actie>.ts`, één functie per bestand (`send-document.ts`, `cancel-document.ts`, `delete-document.ts`; https://github.com/documenso/documenso/tree/main/packages/lib/server-only/document). ARCHITECTURE.md noemt `@documenso/lib` "Core business logic". Een tRPC-route is dun: `distribute-document.ts` valideert input en roept `updateDocumentMeta` en `sendDocument` aan (https://github.com/documenso/documenso/blob/main/packages/trpc/server/document-router/distribute-document.ts). Ik heb één route gelezen.

**3. Architectuurbegrippen.** Geen DDD-vocabulaire, geen hexagonaal. Het is "lib-functies", gegroepeerd per domeinmap, plus een strategy pattern voor verwisselbare providers (opslag, signing, e-mail, jobs) dat ARCHITECTURE.md zo benoemt.

**4. UI én API.** Eén laag, twee keer aangesloten. API v2 ís de tRPC-router, als REST ontsloten via `trpc-to-openapi`; de UI gebruikt dezelfde router intern. API v1 (ts-rest, deprecated) importeert dezelfde `server-only`-functies, zoals `sendDocument` en `deleteDocument` (https://github.com/documenso/documenso/blob/main/packages/api/v1/implementation.ts). Geen MCP-server: codezoekopdracht op `modelcontextprotocol` gaf 0 treffers.

**5. Achtergrondtaken.** Eén `triggerJob()`-interface met drie verwisselbare providers, gekozen via `NEXT_PRIVATE_JOBS_PROVIDER`: `local` (standaard; jobs in een Postgres-tabel, cron via een poller in het proces zelf), `inngest` en `bullmq` (https://github.com/documenso/documenso/blob/main/packages/lib/jobs/client/client.ts, https://github.com/documenso/documenso/blob/main/packages/lib/jobs/client/local.ts). BullMQ kwam er pas op 1 april 2026 bij, als alternatief en niet als vervanging (https://github.com/documenso/documenso/pull/2657). Voor self-hosting betekent de standaard: geen Redis, geen extra container.

**6. Bekende pijn.**
- Server actions: "We ran into consistent issues with debugging and monitoring Server Actions" (https://documenso.com/blog/why-we-moved-off-next-js).
- Next.js zelf: hot reload liep op van een paar seconden naar ongeveer 45 seconden, builds braken op "mysterious async chunks", Turbopack werkte voor hen niet (zelfde post).
- Jobs zijn gaandeweg uitgebreid: webhooks naar achtergrondjobs in maart 2025 (https://github.com/documenso/documenso/pull/1694), e-mails in februari 2026 zodat ze los opnieuw geprobeerd kunnen worden, met als detail dat jobs pas ná de commit van de transactie worden getriggerd om races te vermijden (https://github.com/documenso/documenso/pull/2521).

---

## 3. Midday

Repo: https://github.com/midday-ai/midday (afgebouwd, zie boven). Domeinmatig het dichtst bij ons: tracker (tijd), facturen, klanten.

**1. Deploybare apps.** Meerdere: `apps/dashboard` (Next.js), `apps/api` (Hono), `apps/worker` (BullMQ), plus `website` en `desktop`. README: "Railway (API, Worker, Dashboard)", Supabase voor database/auth/storage, Vercel voor de website, Cloudflare (https://github.com/midday-ai/midday/blob/main/README.md).
- **Dit is later zo geworden.** Op 1 maart 2025 bevatte `apps/api` alleen een `supabase`-map en telde `apps/dashboard/src/actions` 76 items (commit https://github.com/midday-ai/midday/tree/9718ec869a801f0daa4e0ddc38a0a445eeb5c9f1/apps/dashboard/src/actions). De REST-routers kwamen op 1 juni 2025 ("API (#388)", https://github.com/midday-ai/midday/commit/47fdd66ff37d8ec5e042f64b774b40e1dd31fb14), een apart database-pakket op 3 augustus 2025 (https://github.com/midday-ai/midday/commit/7bf34cbc675e9331af3e9b8d6d128306d96e0187), de worker op 9 december 2025 (https://github.com/midday-ai/midday/commit/e7397000c0f3819e4f04e3c3304e2c8dd4d7ff2f) en MCP op 18 januari 2026 (https://github.com/midday-ai/midday/commit/eaaa623e93e35cb518552cc1b68956ac174853d2). Nu staan er nog 12 items (10 bestanden, 2 mappen), vooral MFA, feedback en tabelinstellingen; geen daarvan heet naar facturen of klanten (https://github.com/midday-ai/midday/tree/main/apps/dashboard/src/actions).
- **Waarom: niet geverifieerd.** De PR's waar de commits naar verwijzen zijn niet publiek opvraagbaar (404) en de updates-pagina van Midday was niet bereikbaar (verlopen certificaat).

**2. Plek van de businesslogica.** Datatoegang en een deel van de regels in `packages/db/src/queries/<entiteit>.ts` (bijvoorbeeld `getNextInvoiceNumber` in https://github.com/midday-ai/midday/blob/main/packages/db/src/queries/invoices.ts), berekeningen in domeinpakketten zoals `packages/invoice` (`calculateTotal`). De orkestratie zit in de routers zelf.

**3. Architectuurbegrippen.** Geen DDD, geen use-case-laag. Query-functies plus pakketten per onderwerp (`invoice`, `customers`, `documents`, `banking`).

**4. UI, REST en MCP.** Drie adapters in één Hono-app: `src/trpc/routers` (voor het dashboard), `src/rest/routers` (publiek, `@hono/zod-openapi`) en `src/mcp/tools` (https://github.com/midday-ai/midday/tree/main/apps/api/src). Ze delen de Zod-schema's (`@api/schemas/invoice`) en de query-functies, maar **de orkestratie staat er drie keer**: `rest/routers/invoices.ts`, `trpc/routers/invoice.ts` en `mcp/tools/invoices.ts` importeren elk zelf `@midday/db/queries`, `transformCustomerToContent`, `addDays`, `uuid` en `triggerJob`, en `getNextInvoiceNumber` wordt vanuit alle drie aangeroepen (codezoekopdracht op die functienaam geeft deze drie bestanden plus de worker). Dit is het duidelijkste voorbeeld in dit onderzoek van "gedeelde data-laag, verdubbelde use case".

**5. Achtergrondtaken.** Twee systemen naast elkaar: Trigger.dev (`packages/jobs`, README noemt het nog als dé job-dienst; `@trigger.dev/sdk` wordt nog geïmporteerd in onder meer `trpc/routers/bank-connections.ts` en webhooks) en een eigen BullMQ-worker met Redis (`apps/worker`, aangestuurd via `packages/job-client`: https://github.com/midday-ai/midday/blob/main/packages/job-client/src/index.ts). De overgang was bij het afbouwen dus niet af.

**6. Bekende pijn.** Self-hosting is nooit een eersteklas pad geweest: de repo bevat geen compose-bestand voor productie (alleen `docker-compose.test.yml`), en de README somt een tiental externe diensten op (Supabase, Trigger.dev, Resend, Typesense, Polar, bankkoppelingen). De licentie is AGPL "for non-commercial use" met een commerciële licentie op aanvraag (README). Klachten van self-hosters in issues: niet gevonden via de zoek-API, dus niet geverifieerd.

---

## 4. Solidtime (Laravel)

Repo: https://github.com/solidtime-io/solidtime

**1. Deploybare apps.** Eén Laravel-codebase, één image, drie rollen. Het zelfhost-voorbeeld start hetzelfde image als `app` (`CONTAINER_MODE: http`), `scheduler` en `queue` (`worker`), plus `database` (Postgres) en `gotenberg` voor PDF's (https://github.com/solidtime-io/self-hosting-examples/blob/HEAD/1-docker-with-database/docker-compose.yml). Geen latere splitsing gevonden.

**2. Plek van de businesslogica.** In controllers en services. De API-controllers staan in `app/Http/Controllers/Api/V1`, validatie in Form Requests (`app/Http/Requests/V1`), herbruikbare regels in `app/Service` (`BillableRateService`, `TimeEntryAggregationService`, `ReportService`). De controller doet zelf autorisatie en vergrendeling: `TimeEntryController::store` controleert permissies en zet een cache-lock zodat een gebruiker niet twee lopende timers kan starten (https://github.com/solidtime-io/solidtime/blob/main/app/Http/Controllers/Api/V1/TimeEntryController.php). `TimeEntryService` zelf bevat alleen afrondingshulpen.

**3. Architectuurbegrippen.** Standaard Laravel-MVC met services en enums. Geen DDD. Wel modules via `nwidart/laravel-modules` voor extensies (https://github.com/solidtime-io/solidtime/blob/main/composer.json).

**4. UI én API.** De UI is een consument van de eigen publieke API. De Vue/Inertia-frontend bevat een uit `openapi.json` gegenereerde Zodios-client (https://github.com/solidtime-io/solidtime/blob/main/resources/js/packages/api/src/index.ts); de web-controllers (`app/Http/Controllers/Web`) dekken alleen dashboard, home, organisatie en profiel. Eén laag dus, omdat er maar één ingang is. Geen MCP (0 treffers).

**5. Achtergrondtaken.** Laravel queue en scheduler. `.env.production` in de repo zet `QUEUE_CONNECTION=sync`; het zelfhost-voorbeeld draait wel een aparte worker-container. Welke driver het voorbeeld gebruikt: niet geverifieerd. Er zijn maar twee domeinjobs (`RecalculateSpentTimeForProject`, `RecalculateSpentTimeForTask`).

**6. Bekende pijn / relevant voor ons.** **Facturatie zit niet in de open-source repo.** De maintainer: "Invoicing is a feature provided via an extension, and the logic itself is not part of the main repository", en de abstractie was toen "work-in-progress" waardoor het menu-item lekte naar instanties zonder extensie (https://github.com/solidtime-io/solidtime/issues/466). `extensions/manifest.json` verwijst naar aparte repo's voor Billing, Services, Invoicing, Auditing en SSO (https://github.com/solidtime-io/solidtime/blob/main/extensions/manifest.json). Het factuurmodel van Solidtime heb ik dus niet kunnen inzien.

---

## 5. Kimai (Symfony)

Repo: https://github.com/kimai/kimai

**1. Deploybare apps.** Eén Symfony-app. Geen worker, geen queue: `symfony/messenger` staat niet in `composer.json` en periodiek werk loopt via console-commando's zoals `InvoiceCreateCommand`, `ExportCreateCommand` en `TimesheetStopAllCommand` (https://github.com/kimai/kimai/tree/main/src/Command). De README biedt Docker-images "with FPM only or incl. Apache". Officiële compose: niet geverifieerd.

**2. Plek van de businesslogica.** In een servicelaag per domein, buiten de controllers: `src/Timesheet/TimesheetService.php`, `src/Invoice/InvoiceService.php`, `src/Customer/CustomerService.php`, `src/Project/ProjectService.php`. AGENTS.md: "Keep business logic out of controllers" en "Prefer services over static helper classes" (https://github.com/kimai/kimai/blob/main/AGENTS.md). Regels zitten daarnaast in Symfony-validators (`TimesheetOverlappingValidator`, `TimesheetLockdownValidator`, `TimesheetBudgetUsedValidator`; https://github.com/kimai/kimai/tree/main/src/Validator/Constraints) en in pre/post-events die de service uitstuurt.

**3. Architectuurbegrippen.** Klassiek gelaagd: Entity (Doctrine), Repository, Service, Controller, met events als extensiepunt voor plugins. Mappen per domein (`Timesheet/`, `Invoice/`, `Customer/`), maar entities en repositories staan centraal. Geen DDD-termen.

**4. UI én API.** Twee sets controllers boven één service. `src/API/TimesheetController.php` en `src/Controller/TimesheetAbstractController.php` krijgen allebei `TimesheetService` geïnjecteerd en roepen `saveTimesheet`, `createNewTimesheet` enzovoort aan. De API gebruikt FOSRestBundle en NelmioApiDoc. MCP: één codetreffer, inhoud niet bekeken, dus niet geverifieerd.

**5. Achtergrondtaken.** Geen. Cron roept console-commando's aan. Voor self-hosting de lichtste variant in dit onderzoek.

**6. Facturen en vergrendeling.**
- Nummering is een plug-in-interface (`NumberGeneratorInterface`, met `ConfigurableNumberGenerator` en `DateNumberGenerator`).
- Dubbele nummers worden opgevangen met een bestaat-al-controle in de applicatie (`hasInvoice(...)` gevolgd door `DuplicateInvoiceNumberException`) vóór het renderen (https://github.com/kimai/kimai/blob/main/src/Invoice/InvoiceService.php, `createInvoice`). Of er ook een unieke index onder ligt: niet geverifieerd.
- Na het aanmaken worden de onderliggende uren als "exported" gemarkeerd (`markEntriesAsExported`), en `TimesheetExportedValidator` bewaakt die status. Los daarvan bestaat `LockdownService` voor periode-afsluiting met een grace-periode (https://github.com/kimai/kimai/blob/main/src/Timesheet/LockdownService.php).
- Pijn of rewrites: niets gevonden in issues. Niet geverifieerd.

---

## 6. Invoice Ninja (Laravel)

Repo: https://github.com/invoiceninja/invoiceninja (branch `v5-stable`)

**1. Deploybare apps.** De backend is een Laravel-API plus klantportaal; de beheer-UI is een aparte React-app in een eigen repo (https://github.com/invoiceninja/web, "Web admin portal for Invoice Ninja ... Built with React"). De README: "The API and client portal have been developed using Laravel". De compose in de dockerfiles-repo heeft `app`, `nginx`, `mysql`, `redis` (https://github.com/invoiceninja/dockerfiles/blob/HEAD/debian/docker-compose.yml). Hoe de queue-worker en scheduler in dat image draaien: niet geverifieerd.

**2. Plek van de businesslogica.** Drie lagen onder de controller, in de README zelf beschreven: Form Request (autorisatie + validatie), Repository (`invoice_repo->save`), en een service per entiteit die als keten wordt aangeroepen: `$invoice->service()->fillDefaults()->triggeredActions($request)->adjustInventory()->save()`, gevolgd door een event (https://github.com/invoiceninja/invoiceninja/blob/v5-stable/README.md). `app/Services/Invoice` bevat één klasse per handeling: `ApplyNumber`, `MarkSent`, `MarkPaid`, `ApplyPayment`, `HandleReversal`, `HandleCancellation`, `AutoBillInvoice` (https://github.com/invoiceninja/invoiceninja/tree/v5-stable/app/Services/Invoice).

**3. Architectuurbegrippen.** Geen DDD-termen. Wel het dichtst bij "use cases als klassen" van de drie PHP-projecten: elke factuurhandeling is een eigen klasse achter een fluent `InvoiceService`. Verder factories, observers, events/listeners en `DataMapper`-klassen voor instellingen.

**4. UI, API en MCP.** API-first: de React-UI gebruikt de REST-API, er is geen tweede pad. De MCP-server is native en hergebruikt de REST-laag letterlijk: "The HTTP endpoint dispatches native application requests through the existing REST routes; no external Invoice Ninja wrapper, second permission store, or alternate business logic is involved", met één tool per domein en een expliciete allowlist van beoordeelde operaties (https://github.com/invoiceninja/invoiceninja/blob/v5-stable/MCP.md). Toolbeschrijvingen komen uit de bestaande OpenAPI-specificatie.

**5. Achtergrondtaken.** Laravel queue (`app/Jobs`, tientallen mappen) en de Laravel-scheduler met 35 geplande regels in `app/Console/Kernel.php`. `.env.example` staat op `QUEUE_CONNECTION=sync` (https://github.com/invoiceninja/invoiceninja/blob/v5-stable/.env.example); de compose levert Redis mee.

**6. Factuurmodel: nummering en vergrendeling.**
- **Wanneer een nummer wordt toegekend is een instelling**: `counter_number_applied` is `when_saved` of `when_sent`; bij `when_sent` krijgt een concept pas een nummer vanaf status "sent" (https://github.com/invoiceninja/invoiceninja/blob/v5-stable/app/Services/Invoice/ApplyNumber.php).
- **Races worden opgevangen met proberen-en-opnieuw**: een `do/while` die het volgende nummer berekent, opslaat en bij een `QueryException` tot 50 keer opnieuw probeert. Dat leunt op een unieke databaseconstraint; die constraint zelf heb ik niet opgezocht (niet geverifieerd).
- **Vergrendeling is een instelling per klant**: `lock_invoices` met waarden `off`, `when_sent`, `when_paid`, `end_of_month`, uitgewerkt in `Invoice::isLocked()` en afgedwongen in een validatieregel `LockedInvoiceRule` (https://github.com/invoiceninja/invoiceninja/blob/v5-stable/app/Models/Invoice.php).
- Correctie loopt via aparte handelingen (`HandleReversal`, `HandleCancellation`) en creditnota's met eigen nummerreeks (`getNextCreditNumber` in https://github.com/invoiceninja/invoiceninja/blob/v5-stable/app/Utils/Traits/GeneratesCounter.php).
- Pijn of rewrites (v4 naar v5): de README zegt alleen "We've taken the best parts of version 4". Motivatie niet geverifieerd.

---

## 7. De overige zes, hoofdlijn

### Papermark
Repo: https://github.com/mfts/papermark
- **Eén Next.js-app** zonder monorepo; `pages/api` en `app/api` naast elkaar (root-listing). Geen Dockerfile in de root.
- **Logica in de handlers.** `pages/api/teams/[teamId]/documents/index.ts` doet zelf sessie, teamcontrole en minstens zeven directe Prisma-queries; hulpfuncties in `lib/api/...` (https://github.com/mfts/papermark/blob/main/pages/api/teams/%5BteamId%5D/documents/index.ts). Eén bestand gelezen.
- **Jobs:** Trigger.dev (`lib/trigger/*`, `trigger.config.ts`) plus Upstash QStash; analytics in Tinybird; hosting Vercel (README, `package.json`).
- **MCP:** `@modelcontextprotocol/sdk` staat in `package.json`; waar het gebruikt wordt: niet geverifieerd.
- **Self-hosting:** de README noemt "Self-hosted, Open-source" en geeft Tinybird-instructies. Klachten: niet geverifieerd (zoek-API weigerde deze repo).

### Dub
Repo: https://github.com/dubinc/dub
- **Eén Next.js-app** (`apps/web`) plus een Cloudflare-worker voor R2-events (`packages/workers`).
- **Logica in `apps/web/lib/api/<domein>/`**: `create-link.ts`, `process-link.ts`, `update-link.ts`, `bulk-create-links.ts`. De route-handler is dun en roept die functies aan (https://github.com/dubinc/dub/blob/main/apps/web/app/api/links/route.ts).
- **UI en publieke API gebruiken dezelfde route.** `/api/links` zit achter één `withWorkspace`-wrapper met `requiredPermissions`; die route is zowel de publieke API als wat de app aanroept. Daarnaast bestaan server actions voor accountzaken (`apps/web/lib/actions`, via `next-safe-action`). Geen MCP in de repo (0 treffers).
- **Jobs:** Upstash QStash en Upstash Workflow, met cron-routes onder `app/(ee)/api/cron` (https://github.com/dubinc/dub/tree/main/apps/web/lib/cron).
- **Tegenvoorbeeld én waarschuwing.** Dub bewijst dat één Next.js-app met een serieuze publieke API op schaal kan. Maar de prijs is self-hosting: "Docker is currently not supported", en de setup "currently depends on" Tinybird, Upstash, PlanetScale en Vercel; "In the future, we plan to make it easier to self-host Dub by making these dependencies optional" (https://dub.co/docs/self-hosting/guide).

### Formbricks
Repo: https://github.com/formbricks/formbricks
- **Eén Next.js-app** (`apps/web`) die UI, `/api/v1`, `/api/v2`, `/api/v3`, `/api/internal` en `/api/mcp` serveert (https://github.com/formbricks/formbricks/tree/main/apps/web/app/api).
- **Logica in feature-modules** (`apps/web/modules/<feature>/lib`) en per v3-operatie in de routemap zelf (`create.ts`, `patch.ts`, `validation.ts`, `authorization.ts` naast `route.ts`).
- **Server actions worden afgebouwd.** AGENTS.md: "Server actions are legacy — do not add new ones; they are being moved off". Een test laat het aantal alleen nog dalen. Een open PR van 1 december 2026 meldt dat daarna "the app has no server actions left" (https://github.com/formbricks/formbricks/pull/10309).
- **Eén pad voor app en agents, als vastgelegd besluit.** ADR 0002: dashboards in de app roepen dezelfde publieke `/api/v3`-operaties aan als API-keys en agents; "Two route sets over shared operations" is verworpen "because the two would drift in validation, error shapes and limits" (https://github.com/formbricks/formbricks/blob/main/docs/adr/0002-the-app-uses-the-public-dashboard-api.md). ADR 0059: wat alleen de eigen UI gebruikt staat onder `/api/internal`, zonder versie en zonder stabiliteitsbelofte, en verhuist naar v3 zodra er een externe afnemer is (https://github.com/formbricks/formbricks/blob/main/docs/adr/0059-internal-endpoints-live-outside-v3.md).
- **MCP** sinds juni 2026: "MCP tools are thin adapters over v3 operations" (AGENTS.md; eerste commit https://github.com/formbricks/formbricks/commit/86bc4c910a9e50632a1bfd358ff2a2b5e8d6748a).
- **Jobs:** BullMQ met Redis in `packages/jobs`, toegevoegd met Formbricks 5 op 15 mei 2026 (https://github.com/formbricks/formbricks/commit/939fedfca42bf82a981e4f3706e8127cb8ab2ae8).
- **Self-hosting is zwaar geworden.** De compose definieert nu Postgres (pgvector), SpiceDB met migratie en bootstrap, Valkey, de app met migratie- en authzed-init-containers, een aparte `hub` met migratie en worker, `taxonomy`, `vllm` en `cube` (https://github.com/formbricks/formbricks/blob/main/docker/docker-compose.yml). Welke daarvan optioneel zijn: niet geverifieerd.

### Twenty
Repo: https://github.com/twentyhq/twenty
- **Vanaf het begin gescheiden:** React/Vite-frontend (`twenty-front`) en NestJS-server (`twenty-server`). Compose: `server`, `worker` (hetzelfde image met `yarn worker:prod`), `db`, `redis` (https://github.com/twentyhq/twenty/blob/main/packages/twenty-docker/docker-compose.yml).
- **Logica** in NestJS-modules: een metadata-gedreven `engine/` en domeinmodules in `modules/` (https://github.com/twentyhq/twenty/tree/main/packages/twenty-server/src).
- **API:** GraphQL, REST en MCP naast elkaar als adapters in `engine/api/{graphql,rest,mcp}` boven een gedeelde `engine/api/common` met query-runners (https://github.com/twentyhq/twenty/tree/main/packages/twenty-server/src/engine/api).
- **Jobs:** BullMQ met Redis achter een eigen `message-queue`-module; drivers nu `bullmq` en `sync`. **pg-boss is geprobeerd en verlaten**: PoC op 14 december 2023 (https://github.com/twentyhq/twenty/pull/2991), uit docs en `.env.example` gehaald op 26 november 2024 (https://github.com/twentyhq/twenty/pull/8766). De reden staat niet in die PR: niet geverifieerd.

### Plane
Repo: https://github.com/makeplane/plane
- **Veel services:** `web`, `admin`, `space`, `api`, `worker`, `beat-worker`, `migrator`, `live`, Postgres, Valkey, RabbitMQ, MinIO en een proxy; dertien in de compose (https://github.com/makeplane/plane/blob/preview/docker-compose.yml). Backend is Django met Celery.
- **Van Next.js af.** De web-app is op 6 november 2025 gemigreerd naar React Router + Vite en wordt sindsdien als statische build door nginx geserveerd (https://github.com/makeplane/plane/pull/7973).
- **Broker gewisseld:** Celery ging van Redis naar RabbitMQ als broker, "because it's better suited for handling complex messaging needs as our application grows" (https://github.com/makeplane/plane/pull/5439, augustus 2024). Voor self-hosters een extra verplichte container.
- **Dubbele weblaag.** De Django-app heeft twee volledige sets views, serializers en urls: `plane/app` voor de eigen frontend en `plane/api` voor de publieke API. Er is geen services-map. Het aanmaken van een issue staat in beide: `plane/api/views/issue.py` (`def post`, `IssueSerializer`, `issue_activity.delay`, `model_activity.delay`) en `plane/app/views/issue/base.py` (`def create`, `IssueCreateSerializer`, dezelfde twee `.delay`-aanroepen) (https://github.com/makeplane/plane/tree/preview/apps/api/plane).

### Postiz
Repo: https://github.com/gitroomhq/postiz-app
- **Drie apps:** `apps/frontend` (Next.js volgens `package.json`; CLAUDE.md noemt het "Vite ReactJS", die twee spreken elkaar tegen), `apps/backend` (NestJS) en `apps/orchestrator` (NestJS met Temporal-workflows).
- **Logica in een gedeelde bibliotheek**, niet in de apps: CLAUDE.md schrijft voor "DTO >> Controller >> Service >> Repository (no shortcuts)" en "Most of the server logic should be inside of libs/server" (https://github.com/gitroomhq/postiz-app/blob/main/CLAUDE.md). Zichtbaar als `libraries/nestjs-libraries/src/database/prisma/posts/posts.service.ts` en `posts.repository.ts`.
- **Interne API, publieke API en MCP delen de services.** `api/routes/posts.controller.ts` en `public-api/routes/v1/public.integrations.controller.ts` importeren allebei `PostsService` uit de bibliotheek; de MCP/agent-tools staan in `libraries/nestjs-libraries/src/chat/tools`.
- **Jobs: van BullMQ naar Temporal**, januari 2026, PR-titel "Moving from BullMQ to Temporal - big change" (https://github.com/gitroomhq/postiz-app/pull/1157). De PR geeft geen motivatie: niet geverifieerd.
- **Gevolg voor self-hosters:** de compose groeide naar negen services, waarvan vijf voor Temporal (eigen Postgres, Elasticsearch, server, admin-tools, UI) (https://github.com/gitroomhq/postiz-app/blob/main/docker-compose.yaml). Issues daarna: "Postiz starts before Temporal is ready, workers silently fail ... Posts stay stuck in QUEUE state with zero errors logged" (https://github.com/gitroomhq/postiz-app/issues/1550) en "Temporal worker never retries a failed initial connection — silently stops polling forever" (https://github.com/gitroomhq/postiz-app/issues/2035, open).

---

## (a) Tabel: project × zes punten

| Project | 1. Apps | 2. Plek logica | 3. Stijl | 4. UI + API (+ MCP) | 5. Jobs / zelf hosten | 6. Pijn of ombouw |
|---|---|---|---|---|---|---|
| Cal.com | web (Next) + API v2 (NestJS), sinds 2024 | features-pakketten, deels nog in tRPC-handlers | Beweegt naar vertical slices + DDD (2025) | tRPC voor UI, NestJS voor API; gedeeld via npm-pakket | Eigen Tasker op DB + cron; Trigger.dev optioneel; Bull/Redis in API | Logica in handlers; Prisma lekte overal; publicatieproces platform-libraries |
| Documenso | Eén proces (Hono + React Router) | `packages/lib/server-only`, één functie per actie | lib-functies per domein | Eén tRPC-router is ook REST v2; v1 hergebruikt dezelfde functies; geen MCP | Provider-keuze: local (Postgres), Inngest, BullMQ; 2 containers | Server actions weg; Next.js weg (2025) |
| Midday | dashboard + API (Hono) + worker, sinds 2025 | query-pakket + domeinpakketten; orkestratie in routers | lib/queries | tRPC, REST en MCP als drie adapters; orkestratie drie keer | Trigger.dev én BullMQ; geen productie-compose | Server actions (76 items) naar aparte API; product afgebouwd |
| Solidtime | Eén Laravel-image, 3 rollen | Controllers + services | Laravel-MVC | UI gebruikt de publieke API; geen MCP | Laravel queue + scheduler; 5 containers | Facturatie zit in een gesloten extensie |
| Kimai | Eén Symfony-app | Services per domein + validators + events | Gelaagd | Twee controllersets boven één service | Geen queue, alleen cron-commando's | Niets gevonden |
| Invoice Ninja | Laravel-API + aparte React-UI | Request, repository, service-klasse per handeling | Gelaagd, handelingen als klassen | API-first; MCP dispatcht via REST-routes | Laravel queue + scheduler; app, nginx, mysql, redis | Niets geverifieerd |
| Papermark | Eén Next-app | In API-handlers, hulpen in `lib/` | lib | Niet onderzocht | Trigger.dev + QStash + Tinybird | Niet geverifieerd |
| Dub | Eén Next-app | `lib/api/<domein>` | lib | UI en publiek delen dezelfde route; geen MCP | QStash/Upstash Workflow; Docker niet ondersteund | Self-hosting afhankelijk van 4 SaaS-diensten |
| Formbricks | Eén Next-app (+ hub) | Feature-modules, operaties per v3-route | Modules + ADR's | App gebruikt publieke v3; MCP dun over v3 | BullMQ/Redis sinds 2026; zeer grote compose | Server actions worden verwijderd |
| Twenty | front + NestJS-server + worker | NestJS-modules | Modulair, metadata-engine | GraphQL, REST, MCP boven gedeelde common-laag | BullMQ/Redis; 4 containers | pg-boss geprobeerd en verlaten |
| Plane | 9 eigen services + 4 infra | Django-views | Django | Twee viewsets (app en api), dubbel | Celery + RabbitMQ + Redis; 13 containers | Next.js weg (2025); Redis-broker naar RabbitMQ |
| Postiz | frontend + backend + orchestrator | Gedeelde NestJS-bibliotheek | Controller, service, repository | Interne en publieke controllers delen services; MCP-tools | Temporal sinds 2026; 9 containers | BullMQ naar Temporal; stille worker-uitval |

---

## (b) Patronen die bij de meerderheid terugkomen

1. **Een aparte plek voor logica buiten de transportlaag is de norm, DDD niet.** Tien van de twaalf hebben een benoemde laag onder de handlers: Documenso (`server-only`), Dub (`lib/api`), Kimai, Invoice Ninja en Solidtime (services), Postiz en Twenty (NestJS-services), Cal.com (features), Formbricks (modules), Midday (queries + pakketten). Alleen Papermark en Plane hebben de logica zichtbaar in de handlers of views zelf. Maar bijna overal is het "functies of services per domeinmap". Alleen Cal.com gebruikt DDD-vocabulaire, en dat sinds oktober 2025 als reparatie, niet als startpunt.
2. **De laag is meestal dun op orkestratie.** Bij Midday, Solidtime en Cal.com zit de volgorde van stappen (autoriseren, nummer bepalen, opslaan, job triggeren) nog in de router of controller. Alleen Documenso, Invoice Ninja, Kimai en Postiz hebben die volgorde zichtbaar in de laag eronder.
3. **De web-UI als afnemer van de eigen API is gebruikelijker dan een apart intern pad.** Solidtime, Invoice Ninja, Dub, Formbricks (als besluit), Twenty en Postiz doen dit. Documenso bereikt hetzelfde door één tRPC-router twee keer te ontsluiten. Cal.com, Midday en Plane hebben twee paden.
4. **MCP wordt overal als dunne adapter toegevoegd, laat.** Midday (januari 2026), Formbricks (juni 2026), Invoice Ninja, Twenty, Postiz. Niemand bouwde er een aparte service voor. Hoe pijnloos dat ging hangt af van punt 2: Invoice Ninja en Formbricks konden bestaande operaties doorgeven, Midday schreef de orkestratie een derde keer.
5. **Server actions verdwijnen.** Documenso (2024), Midday (2025) en Formbricks (2026) haalden ze weg; Dub houdt ze alleen voor accountzaken. Geen enkel project in deze set bouwt zijn domeinacties vandaag op server actions.
6. **Jobs gaan achter een eigen interface.** Cal.com (Tasker), Documenso (`triggerJob` met providers), Midday (`job-client`), Twenty (`message-queue` met drivers), Formbricks (`packages/jobs`). Drie daarvan hebben de techniek erachter ook echt gewisseld of uitgebreid.
7. **Redis is de de-facto standaard zodra er een echte queue is** (Twenty, Formbricks, Midday, Postiz vóór 2026, Cal.com API v2, Documenso optioneel). De uitzonderingen zonder Redis zijn precies de projecten met de kleinste compose: Documenso standaard en Kimai.

---

## (c) De drie duidelijkste lessen

**Les 1. Het probleem is niet één app of twee, maar logica in de transportlaag.**
Cal.com schrijft na vijf jaar: "no application or core logic should be seen in API routes or tRPC handlers" en "HTTP is a delivery mechanism, not an architectural driver", nadat een ORM-upgrade "a meandering, nearly-endless chase of issues across multiple apps" werd (https://cal.com/blog/engineering-in-2026-and-beyond). In hun code staat het nog letterlijk als TODO boven een tRPC-handler die ook door API v2 wordt gebruikt (https://github.com/calcom/cal.diy/blob/main/packages/trpc/server/routers/viewer/bookings/confirm.handler.ts). Midday laat de goedkope variant van dezelfde fout zien: gedeelde queries, maar de factuur-orkestratie drie keer (tRPC, REST, MCP).

**Les 2. Het framework-specifieke pad (server actions, daarna Next.js zelf) is wat teams terugdraaien.**
Documenso: "We ran into consistent issues with debugging and monitoring Server Actions", daarna hot reload van ongeveer 45 seconden en de overstap naar React Router + Vite (https://documenso.com/blog/why-we-moved-off-next-js). Formbricks: "Server actions are legacy — do not add new ones" (https://github.com/formbricks/formbricks/blob/main/AGENTS.md). Midday: van 76 items in de actions-map naar een Hono-API. Plane: web-app naar Vite (https://github.com/makeplane/plane/pull/7973). Tegenvoorbeeld: Dub en Formbricks draaien nog steeds op Next.js, en doen dat met gewone route handlers.

**Les 3. Elke zwaardere job-techniek is direct zichtbaar in de compose en in de issues van self-hosters.**
Postiz ging van BullMQ naar Temporal en kreeg vijf extra containers plus bugs waarbij posts zonder foutmelding in de wachtrij bleven staan (https://github.com/gitroomhq/postiz-app/pull/1157, https://github.com/gitroomhq/postiz-app/issues/1550, https://github.com/gitroomhq/postiz-app/issues/2035). Plane voegde RabbitMQ toe naast Redis (https://github.com/makeplane/plane/pull/5439). Dub koos beheerde diensten en ondersteunt Docker niet (https://dub.co/docs/self-hosting/guide). Daartegenover: Documenso draait standaard met jobs in Postgres en twee containers, en voegde BullMQ pas na jaren toe als optie (https://github.com/documenso/documenso/pull/2657).

---

## (d) Wat dit zegt over de concrete vragen

### Is "één Next.js-app die web, REST en MCP serveert" houdbaar?

**Eén deploybare app: ja, daar is goed bewijs voor.** Documenso (UI, REST v1, REST v2, jobs in één proces), Formbricks (UI, drie API-versies, MCP), Dub, Solidtime, Kimai en Invoice Ninja serveren alles uit één codebase. Projecten die de API afsplitsten deden dat om redenen die voor een klein team niet gelden of die ik niet kon vaststellen: Cal.com tegelijk met een embed-platform ("atoms") en betaalde platformklanten (motivatie niet geverifieerd); Midday bij het verlaten van server actions en de directe Supabase-koppeling (motivatie niet geverifieerd). Twenty, Plane en Postiz waren vanaf dag één gescheiden en zijn dus geen bewijs voor "vroeg of laat".

**Het Next.js-deel is het risico, niet het "één app"-deel.** Twee van de drie Next.js-projecten die ik diep bekeek zijn eraf of ervan weg bewogen (Documenso volledig; Midday voor alle domeinacties), plus Plane. De projecten die bleven (Formbricks, Dub) gebruiken Next.js als router voor gewone HTTP-handlers en mijden server actions voor domeinacties.

**Wat de splitsing kost** als je hem toch doet, is bij Cal.com te zien: een npm-gepubliceerd tussenpakket en handmatige herbuilds tussen de twee apps.

Conclusie uit de feiten: één app is houdbaar, mits de REST-handlers de primaire ingang zijn en de UI daar ook doorheen gaat. Server actions als ingang voor domeinacties is het patroon dat in deze set consequent is teruggedraaid.

### Loont een aparte domeinlaag (use cases buiten de weblaag)?

**Een laag buiten de weblaag is niet zeldzaam maar de norm** (tien van twaalf). Wat zeldzaam is, is formele DDD of hexagonale architectuur: alleen Cal.com, en pas na jaren schade.

**De vorm die in de praktijk werkt is klein:** één functie of klasse per handeling, in een map per domein, zonder HTTP-kennis. Documenso (`server-only/document/send-document.ts`), Invoice Ninja (`Services/Invoice/MarkSent.php`), Dub (`lib/api/links/create-link.ts`).

**De toets is of de hele handeling erin zit, inclusief autorisatie, nummering en het triggeren van jobs.** Waar dat zo is, was een tweede en derde ingang goedkoop: Invoice Ninja's MCP hergebruikt de REST-routes, Formbricks' MCP-tools zijn "thin adapters over v3 operations", Documenso's v1 en v2 delen functies. Waar alleen de queries gedeeld zijn (Midday) of de logica in de view staat (Plane), is de handeling per ingang opnieuw geschreven.

Voor een product met drie ingangen vanaf het begin (web, REST, MCP) is dit het punt waar de onderzochte projecten het meest eenduidig zijn. Value objects en aggregates als bouwstenen: geen van de twaalf laat zien dat dat nodig was; de factuurregels bij Invoice Ninja en Kimai zitten in services, validators en instellingen.

### Welke achtergrondtaak-oplossing is het vriendelijkst voor self-hosting?

Gerangschikt naar wat de self-hoster moet draaien, op basis van de bekeken compose-bestanden:

1. **Geen queue, alleen cron** (Kimai): nul extra onderdelen, maar geen retries.
2. **Jobs in de eigen database, verwerkt door de app zelf** (Documenso `local`, Cal.com `InternalTasker`): geen extra container, wel retries en geplande taken. Documenso's hele productie-compose is database + app.
3. **Framework-queue met een worker-container van hetzelfde image** (Solidtime, Invoice Ninja, Twenty): één of twee extra containers, bij Twenty en Invoice Ninja plus Redis.
4. **BullMQ + Redis** (Formbricks, Midday, Documenso optioneel): Redis wordt verplicht.
5. **Beheerde dienst** (Trigger.dev bij Papermark/Midday, QStash bij Dub, Inngest bij Documenso optioneel): voor self-hosters een externe afhankelijkheid of een tweede platform om zelf te draaien. Dub ondersteunt Docker om deze reden niet.
6. **Temporal** (Postiz) en **RabbitMQ naast Redis** (Plane): de zwaarste, met aantoonbare operationele issues bij Postiz.

Over **pg-boss** specifiek: geen van de twaalf gebruikt het vandaag. Twenty heeft het geprobeerd (2023) en verlaten (2024) voor BullMQ; de reden is niet geverifieerd. De projecten met jobs in Postgres (Documenso, Cal.com) schreven een eigen kleine implementatie. Dat is geen bewijs tegen pg-boss, wel het ontbreken van een succesvol voorbeeld in deze set.

Het patroon dat het vaakst terugkomt en het minst spijt opleverde: **een eigen smalle job-interface met een database-backed standaard, en een zwaardere provider als optie** (Documenso, Cal.com). Documenso kon daardoor in 2026 BullMQ toevoegen zonder de self-hosters met de standaardopstelling te raken.

---

## Niet geverifieerd, op een rij

- Waarom Cal.com voor API v2 NestJS koos en een aparte app maakte.
- Waarom Midday van server actions naar een Hono-API ging en een BullMQ-worker naast Trigger.dev zette (PR's niet publiek, updates-pagina onbereikbaar).
- Waarom Twenty pg-boss verliet, en waarom Postiz van BullMQ naar Temporal ging.
- De oorzaak van de `localhost:3000`-issues bij Cal.com self-hosters.
- Of onder de factuurnummering van Invoice Ninja en Kimai een unieke database-index ligt.
- Het factuurmodel van Solidtime (gesloten extensie).
- Queue-driver in het Solidtime-zelfhostvoorbeeld; hoe worker en scheduler in het Invoice Ninja-image draaien; een officiële Kimai-compose.
- Welke services in de Formbricks-compose optioneel zijn.
- MCP bij Cal.com, Kimai, Papermark en Plane.
- Klachten van self-hosters bij Midday, Papermark en Dub in GitHub-issues (zoek-API gaf niets of weigerde).
- Bij elk "één bestand gelezen": hoe consequent het patroon in de rest van de codebase is.
