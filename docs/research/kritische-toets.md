# Kritische toets van het architectuurvoorstel

Datum: 3 december 2026. Rol: tegenspreker. Doel: de sterkste eerlijke zaak tegen het voorstel, daarna een oordeel over wat overeind blijft.

## Leeswijzer

Elke bewering draagt een label:

- **[FEIT]** staat in een primaire bron (documentatie, specificatie, wettekst, advisory, repository) en is in deze sessie geopend.
- **[ERVARING]** is het verslag van één team of één auteur. Het bewijst dat iets kán gebeuren, niet dat het altijd gebeurt.
- **[REDENERING]** is mijn eigen afleiding. Daar kun je het mee oneens zijn.

Oordelen zijn HOUDEN, AANPASSEN of VERVANGEN, met een zekerheid in procenten. Die percentages zijn mijn inschatting, geen meting.

Beperkingen van dit onderzoek staan in de laatste sectie. De belangrijkste: citaten zijn opgehaald via een fetch-tool die pagina's samenvat, dus controleer een citaat aan de bron voordat je het extern gebruikt.

## Kort antwoord

Het skelet van het voorstel is goed: modulaire monoliet, Postgres als enige dependency, per subdomein een ander implementatiepatroon, use cases als functies met dunne schillen, geen CQRS en geen event sourcing. Daar vond ik geen bron die het onderuit haalt.

De zwakke plekken zitten op vier punten:

1. **Wat het voorstel "later" noemt, is op dag één nodig.** Een factuur versturen is een toestandsovergang plus een e-mail plus een PDF. Dat kan niet in één databasetransactie, dus de werker en de transactionele wachtrij horen bij de eerste versie van Billing.
2. **De wettelijke eisen staan als wens in het voorstel, niet als ontwerp.** Nummering zonder gaten, onveranderlijkheid, afronding en bewaarplicht hebben elk een specifiek correct mechanisme in Postgres. Geen daarvan wordt genoemd.
3. **De publieke API hangt aan een framework dat elke major breekt** en dat in december 2025 een lek met CVSS 10,0 had in precies het onderdeel dat de UI gebruikt.
4. **"Gewone functies zonder extra structuur" werkt alleen als de structuur machinaal wordt afgedwongen.** Bij agents die het meeste schrijven is dat geen stijlkeuze maar de voorwaarde.

## Deel 1. De literatuur per onderdeel

### 1.1 Modulaire monoliet

**Voor.** Fowler stelt dat "you shouldn't start a new project with microservices", ook niet als je verwacht dat het systeem groot wordt, omdat grenzen pas goed te trekken zijn als je het domein kent. Hij voegt toe dat splitsen later alleen lukt als de monoliet modulair is opgezet, in interfaces én in dataopslag. [FEIT] https://martinfowler.com/bliki/MonolithFirst.html

**Tegen.** Fowler linkt zelf naar het tegenargument: wie met losse diensten begint, bouwt de discipline vanaf het begin op. Hij vindt dat alleen verstandig voor teams met ervaring. [FEIT] zelfde bron.

**Oordeel: HOUDEN (95%).** Eén oprichter, één container, zelf hosten met één commando: er is geen scenario waarin losse diensten hier winnen. [REDENERING] Het tegenargument raakt wel iets: de modulegrenzen moeten in de monoliet hard zijn. Dat komt terug bij punt b.

### 1.2 Patroon per subdomein (Khononov)

**Voor.** Khononovs beslisboom koppelt het implementatiepatroon aan het soort logica: eenvoudige logica en eenvoudige data leidt tot transaction script, complexe datastructuren tot active record, complexe bedrijfslogica tot een domain model. Transaction script en active record horen bij generieke en ondersteunende subdomeinen, het domain model bij de kern. [FEIT, via zijn eigen slides; het boek zelf is niet geopend] https://speakerdeck.com/vladikk/7-years-of-domain-driven-design en hoofdstukindeling op https://www.oreilly.com/library/view/learning-domain-driven-design/9781098100124/ch05.html

Het voorstel volgt die boom precies: Identity ingekocht, Tracking als transaction scripts, Billing als domain model.

**Tegen, punt 1.** Dezelfde slides sturen bij "audit log" en "geld" naar een event-sourced domain model. [FEIT] zelfde slides. Het voorstel wijst event sourcing af. Strikt genomen wijkt het dus af van de bron waarop het zich beroept.

**Tegen, punt 2.** Is Billing wel de kern? Bij Khononov is de kern het deel dat concurrentievoordeel geeft. Factureren volgens de wet is ingewikkeld, maar elke concurrent moet het ook. Het onderscheid van dit product zit volgens de eigen omschrijving in open source, zelf hosten, de MCP-server en automatische urenvoorstellen. [REDENERING]

**Oordeel: HOUDEN (85%).** De afwijking bij event sourcing is verdedigbaar: een append-only auditlog in dezelfde transactie levert het spoor dat de wet vraagt, zonder dat elke leesactie een projectie wordt. Het tweede punt verandert het patroon niet (de complexiteit van de logica bepaalt het patroon, en die is in Billing hoog), maar wel waar de aandacht van de oprichter heen moet. Billing moet correct zijn, niet bijzonder. [REDENERING]

### 1.3 Transaction script tegenover domain model (Fowler)

**Voor een rijk model.** Fowler noemt het anemische model een anti-patroon: objecten die op een domeinmodel lijken maar geen gedrag hebben, waardoor "they incur all of the costs of a domain model, without yielding any of the benefits." [FEIT] https://martinfowler.com/bliki/AnemicDomainModel.html

**Tegen een rijk model.** Fowler zegt in hetzelfde stuk dat een domain model niet altijd het beste gereedschap is. Zijn kritiek geldt het schijnmodel: wel de mapping-kosten, niet het gedrag. Wie bewust transaction scripts schrijft, valt daar niet onder. [FEIT] zelfde bron. De patronen zelf staan op https://martinfowler.com/eaaCatalog/transactionScript.html en https://martinfowler.com/eaaCatalog/domainModel.html (catalogus, niet opnieuw geopend).

De kosten die Fowler noemt zijn de kosten van object-relationele mapping. In TypeScript met Drizzle is er geen identity map en geen unit of work. Dat verandert de afweging, zie punt c.

### 1.4 Vertical slice architecture (Bogard)

**Voor.** Bogards principe is: "Minimize coupling between slices, and maximize coupling in a slice." Elke use case kiest zijn eigen aanpak in plaats van dat alle code door dezelfde lagen moet. [FEIT, via zoekresultaat op zijn blog] https://jimmybogard.com/vertical-slice-architecture/ Dat is hetzelfde idee als "per actie één use-case-functie".

**Tegen.** Samenvattingen van de aanpak waarschuwen voor duplicatie tussen slices. [ERVARING, secundair] https://dev.to/milanjovanovictech/vertical-slice-architecture-3n81 Bij agents weegt dat zwaarder, zie 1.9.

### 1.5 Functionele stijl (Wlaschin, Bernhardt)

**Voor.** Wlaschin modelleert elke workflow als één functie: een commando erin, een lijst gebeurtenissen eruit. Hij scheidt elke workflow in een domeindeel met de logica en een randdeel met de I/O ("Pushing Persistence to the Edges"). [FEIT, via O'Reilly-voorvertoningen] https://www.oreilly.com/library/view/domain-modeling-made/9781680505481/f_0053.xhtml

Bernhardts "functional core, imperative shell" is dezelfde scheiding: beslissingen in pure code, effecten in een dunne schil. https://www.destroyallsoftware.com/screencasts/catalog/functional-core-imperative-shell (niet opnieuw geopend)

**Tegen.** Geen van beide bronnen gaat over TypeScript. TypeScript mist echte onveranderlijkheid en uitputtende controle moet je zelf afdwingen. [REDENERING]

### 1.6 Next.js als host voor backend en API

**Voor.**
- Zelf hosten wordt officieel ondersteund met `next start` en Docker. Streaming werkt, mits een proxy ervoor niet buffert. [FEIT] https://nextjs.org/docs/app/guides/self-hosting
- Twee serieuze open-source-producten draaien hun publieke API in dezelfde Next.js-app: Dub (`apps/web/app/api`) en Formbricks (alleen `apps/web`). [FEIT, repo-indeling op 3 dec 2026] https://github.com/dubinc/dub en https://github.com/formbricks/formbricks
- De zorg over SSE voor MCP is kleiner dan gedacht. De specificatie zegt dat de server op een verzoek "MUST either return `Content-Type: text/event-stream` ... or `Content-Type: application/json`". Een server die alleen JSON teruggeeft is dus geldig, en op een GET mag hij 405 antwoorden. [FEIT] https://modelcontextprotocol.io/specification/2025-11-25/basic/transports De revisie 2026-07-28 haalt de GET-stroom en de sessies op protocolniveau helemaal weg. [FEIT] https://modelcontextprotocol.io/specification/draft/basic/transports/streamable-http Een toestandsloze MCP-server past dus in een gewone route handler.
- Cold starts spelen niet bij een Node-proces dat blijft draaien. [REDENERING]

**Tegen.**
- *Versie-churn.* Next.js 16 verwijderde synchrone toegang tot `cookies()`, `headers()` en `params`, hernoemde `middleware` naar `proxy`, maakte Turbopack de standaard (een build met een eigen webpack-config faalt), verwijderde `next lint` en de runtime-config, en veranderde de signatuur van `revalidateTag`. [FEIT] https://nextjs.org/docs/app/guides/upgrading/version-16
- *Steunvenster.* Een major krijgt na de volgende major alleen nog onderhoud tot twee jaar na zijn eigen release. 14.x is niet meer ondersteund; 15.x krijgt beveiligingsupdates tot 31 januari 2027. [FEIT] https://nextjs.org/support-policy Je moet dus ongeveer elk jaar een major mee, en zelf-hosters met je.
- *Beveiliging.* React2Shell (CVE-2025-55182, voor Next.js CVE-2025-66478) was een lek voor uitvoering van code zonder inloggen in React Server Components, CVSS 10,0, met publieke exploit. [FEIT, via beveiligingsleveranciers] https://jfrog.com/blog/2025-55182-and-2025-66478-react2shell-all-you-need-to-know en https://react2shell.com/ Een publieke API in hetzelfde proces deelt dat aanvalsoppervlak.
- *Server actions zijn publieke eindpunten.* De eigen documentatie zegt dat je ze moet behandelen als publieke HTTP-eindpunten, met autorisatie in de actie zelf. [FEIT, via zoekresultaat] https://nextjs.org/docs/app/guides/data-security
- *Lange taken.* `after()` is best-effort: "Callbacks that are still running when the drain period ends are lost." De eigen gids zegt: "if losing the work would be a bug, use a workflow", en voor zelf hosten heeft die werker "a long-running process" nodig. [FEIT] https://nextjs.org/docs/app/guides/self-hosting en https://nextjs.org/docs/app/guides/background-jobs Next.js erkent dus zelf dat duurzaam achtergrondwerk buiten het request-model valt.
- *Meerdere instanties.* Bij meer dan één instantie moet je zelf een gedeelde encryptiesleutel voor server functions, een deployment-id en een gedeelde cache regelen. [FEIT] https://nextjs.org/docs/app/guides/self-hosting
- *Praktijk.* Documenso verliet Next.js omdat server actions "opaque and tricky to track" waren en hot reload opliep tot ongeveer 45 seconden. Ze vervingen server actions door tRPC. [ERVARING] https://documenso.com/blog/why-we-moved-off-next-js Hun app draait nu op React Router met Hono. [FEIT, package.json] https://github.com/documenso/documenso
- *Het dichtstbijzijnde voorbeeld.* Midday (AGPL, facturatie en tijdregistratie, ruim 15.000 sterren) heeft `apps/api` op Hono met `@hono/zod-openapi`, `@hono/mcp` en de MCP-SDK, een losse `apps/worker`, en Next.js alleen voor het dashboard. [FEIT, repo op 3 dec 2026] https://github.com/midday-ai/midday Cal.com heeft zijn API v2 in NestJS naast de Next.js-app. [FEIT] https://github.com/calcom/cal.com/tree/main/apps/api/v2

De praktijk is dus verdeeld: twee producten met alles in Next.js, drie die de API eruit hebben gehaald. Het product dat het meest op dit product lijkt, zit in de tweede groep.

### 1.7 Better Auth met organizations

**Voor.** Identity is generiek, en inkopen is dan volgens Khononov de juiste keuze. Het team heeft sinds juni 2026 naar eigen zeggen "a dedicated security-review workstream across Better Auth and its plugins". [FEIT] https://better-auth.com/blog/security-update-june-2026 Er is een MCP-plugin die als OAuth-provider voor MCP-clients werkt. [FEIT] https://better-auth.com/docs/plugins/mcp

**Tegen.**
- Juni 2026: 14 advisories, waarvan 2 kritiek en 10 hoog. Eén treft de organization-plugin: een uitnodiging kon worden geaccepteerd door iemand die het e-mailadres niet bezat (GHSA-fmh4-wcc4-5jm3, hoog). [FEIT] zelfde blog.
- November 2026: nog 12 advisories. Eén treft opnieuw de organization-plugin: een admin kon met een rolnaam met extra spaties een eigenaar uitnodigen. De patch herstelt bestaande data niet; je moet zelf uitnodigingen en lidmaatschappen nalopen. [FEIT] https://vercel.com/kb/bulletin/better-auth-november-2026-security-release
- Het releasetempo is hoog: 1.7.28 op 24 november, 1.7.29 op 28 november, daarnaast een 1.8-bèta. [FEIT] https://github.com/better-auth/better-auth/releases

Ik vond geen postmortem van een team dat de organization-plugin in productie draait. Dit onderdeel rust dus op advisories, niet op praktijkverslagen.

**Oordeel: HOUDEN, met isolatie (70%).** Elke auth-bibliotheek heeft lekken, en een team dat ze vindt en publiceert is beter dan een team dat zwijgt. Maar twee lekken in rollen en uitnodigingen binnen een half jaar betekent: vertrouw niet alleen op de rolcontrole van de plugin. Concreet:
- Eén eigen functie die uit een request `{ userId, workspaceId, rol }` haalt. Alleen die functie kent Better Auth.
- De autorisatie per use case draait op een eigen leesactie van het lidmaatschap, niet op de plugin.
- `requireEmailVerificationOnInvitation` aan.
- Een proces voor beveiligingsreleases richting zelf-hosters: een lek in Better Auth is een lek in elke installatie.

Voor MCP is er een open risico: een MCP-server op afstand heeft OAuth nodig, en de OAuth-provider-plugin had in juni kritieke advisories. Begin eventueel met persoonlijke toegangstokens en zet OAuth erachter zodra de plugin een rustiger halfjaar heeft gehad. [REDENERING]

### 1.8 pg-boss tegenover alternatieven

**Voor pg-boss.** Geen Redis nodig, gebouwd op `SKIP LOCKED`, actief onderhouden (12.40.1 op 1 december 2026). [FEIT] https://github.com/timgit/pg-boss Belangrijker: operaties zoals `send()` "accept a `db` option that lets you run them inside an existing database transaction", met een adapter voor Drizzle. [FEIT] https://pgboss.io/api/adapters Dat is een transactionele outbox zonder dat je hem zelf bouwt.

**Alternatieven.**
- Graphile Worker kan taken vanuit SQL inplannen, dus in elke transactie, maar staat nog op 0.18. [FEIT] https://github.com/graphile/worker
- BullMQ is rijker maar vereist Redis en mist de transactionele garantie; je zou alsnog een outbox moeten bouwen. [ERVARING, secundair] https://dev.to/royce_fabbd83cb268312e928/triggerdev-v3-vs-bullmq-vs-graphile-worker-2026-53l1 Dat botst met "Postgres als enige dependency". Midday koos wel BullMQ. [FEIT] repo hierboven.
- De Workflow SDK die Next.js nu aanraadt heeft een Postgres-backend, maar het uitvoeringspad is "unauthenticated by default" en hangt aan de Next.js-build. [FEIT] https://nextjs.org/docs/app/guides/background-jobs

**Tegen Postgres als wachtrij.** Bij duizenden taken per seconde kan het WAL-volume een probleem worden. [ERVARING] https://techcommunity.microsoft.com/blog/adforpostgresql/potential-consequences-of-using-postgres-as-a-job-queue/4514332 Een bureau van 50 mensen komt daar niet in de buurt. [REDENERING]

**Oordeel: HOUDEN (85%), maar niet "later".** Zie punt d.

### 1.9 Drizzle: transacties en migraties

**Voor.** Transacties met instelbaar isolatieniveau worden ondersteund. [FEIT, via Context7] https://github.com/drizzle-team/drizzle-orm-docs/blob/main/src/content/docs/pg/transactions.mdx Drizzle heeft ingebouwde ondersteuning voor RLS-policies. [FEIT] https://orm.drizzle.team/docs/rls

**Tegen.**
- Drizzle zit midden in de overgang naar 1.0: `latest` is 0.45.4 (8 oktober 2026), de release candidate is 1.0.0-rc.6 (20 november 2026). [FEIT] https://github.com/drizzle-team/drizzle-orm/releases De 1.0-lijn herschrijft de relationele queries en de migratie-engine. [FEIT, via zoekresultaat] https://orm.drizzle.team/docs/upgrade-v1
- `migrate()` heeft geen vergrendeling tussen processen. Starten twee instanties tegelijk, dan kunnen beide dezelfde migratie toepassen. Het project Sim loste dat op met een advisory lock eromheen. [ERVARING] https://github.com/simstudioai/sim/pull/4939
- Er is geen identity map en geen unit of work. Dat is een keuze, geen gebrek, maar het bepaalt hoe een aggregaat eruit kan zien. Zie punt c. [REDENERING]

**Oordeel: HOUDEN (75%).** Kies de 1.0-lijn vóór de eerste publieke release, want zelf-hosters dragen het migratiejournaal daarna mee.

### 1.10 Agents en consistentie van de codebase

- OpenAI beschrijft een codebase die vrijwel geheel door agents is geschreven. Lagen en afhankelijkheidsrichtingen worden "enforced mechanically via custom linters ... and structural tests", en "the constraints are what allows speed without decay or architectural drift." Ze merkten dat de agent bestaande patronen kopieert, "even uneven or suboptimal ones", en besteedden aanvankelijk elke vrijdag aan opruimen. `AGENTS.md` is een inhoudsopgave van ongeveer honderd regels, geen encyclopedie. [ERVARING, één team, maar het meest relevante dat er is] https://openai.com/index/harness-engineering/
- GitClear mat in 211 miljoen gewijzigde regels een sterke stijging van gedupliceerde blokken en een daling van verplaatste (gerefactorde) regels sinds de opkomst van AI-assistenten. [ERVARING, correlatie; GitClear verkoopt analyses van codekwaliteit en heeft dus belang bij deze uitkomst] https://www.gitclear.com/the_ai_code_quality_maintainability_gap

### 1.11 Factuurnummers zonder gaten

- Sequences geven gaten. De documentatie: "the value obtained by `nextval` is not reclaimed for re-use if the calling transaction later aborts. This means that transaction aborts or database crashes can result in gaps in the sequence of assigned values." [FEIT] https://www.postgresql.org/docs/current/functions-sequence.html
- De gangbare correcte aanpak is een tellerrij die je in dezelfde transactie vergrendelt en ophoogt. Dat geeft alleen een rijvergrendeling op de teller en blokkeert geen leesacties op de factuurtabel. `max(nummer) + 1` met een tabelvergrendeling werkt ook, maar blokkeert rapportages. [ERVARING van Postgres-consultants; de pagina zelf gaf een 403, dit komt uit het zoekresultaat] https://www.cybertec-postgresql.com/en/gaps-in-sequences-postgresql/
- De wettelijke eis in Nederland: "Gebruik opeenvolgende nummers voor uw facturen, met 1 of meer reeksen. Elk factuurnummer mag maar 1 keer voorkomen." [FEIT] https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/administratie_bijhouden/facturen_maken/factuureisen/factuureisen Verkeerd genummerde facturen moeten worden hersteld, anders kan de klant zijn recht op btw-aftrek verliezen. [FEIT] https://ondernemersplein.overheid.nl/wetten-en-regels/facturen-maken-en-versturen/

De letterlijke tekst zegt "opeenvolgend" en "uniek", niet "zonder gaten". Zonder gaten is de veilige uitleg, omdat je een gat bij een controle moet kunnen verklaren. [REDENERING]

### 1.12 Onveranderlijkheid en bewaarplicht

- Basisgegevens van de administratie, waaronder de verkoopadministratie, moet je 7 jaar bewaren; gegevens over onroerende zaken en het éénloketsysteem 10 jaar. [FEIT] https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/ondernemen/administratie/hoelang-moet-u-gegevens-bewaren
- Een foute factuur blijft in de reeks en wordt gecorrigeerd met een creditnota. [ERVARING, commerciële bron] https://www.banqup.com/nl-be/resources/blog/hoe-facturen-nummeren

## Deel 2. De zes aanvalspunten

### a. Eén Next.js-app als host voor REST en MCP

**De zaak ertegen.** Een publieke API is een belofte voor jaren. Next.js belooft per major twee jaar en breekt bij elke major de API's waarmee je requests leest (1.6). Elke route handler die `cookies()`, `headers()`, `NextRequest` of de proxy gebruikt, moet bij een upgrade mee. Bij zelf-hosters lopen versies uiteen, dus dat onderhoud vermenigvuldigt zich. Daarbij zit de API in hetzelfde proces als React Server Components, waar het lek van december 2025 zat.

**Wat de zaak verzwakt.** De technische bezwaren die je zelf noemde vallen mee. MCP mag toestandsloos en met JSON antwoorden. Cold starts bestaan niet in een proces dat blijft draaien. Streaming werkt. Twee serieuze producten doen het zo. Het probleem is dus niet dat Next.js het niet kan. Het probleem is koppeling: de API-code mag niet weten dat hij in Next.js draait.

**Oordeel: AANPASSEN (80% dat de aanpassing beter is; 55% over de precieze vorm).**

De aanpassing:
1. Schrijf REST en MCP als een Hono-app in een eigen package (`packages/api`), met `@hono/zod-openapi` voor de routes en het OpenAPI-document, en `@hono/mcp` voor het MCP-eindpunt. Die package importeert niets uit `next`.
2. Koppel die app in Next.js aan één catch-all route handler. Hono documenteert dit voor de App Router. [FEIT] https://hono.dev/docs/getting-started/nextjs Het blijft één proces en één container.
3. Server actions roepen dezelfde use cases aan, maar zijn nooit het publieke contract.
4. Authenticatie en autorisatie zitten in de use-case-laag, nooit in de proxy.
5. De werker is een tweede startcommando van hetzelfde image (zie d). In `docker compose` is dat één extra service. Het blijft `docker compose up`.

Waarom niet meteen een los API-proces? Dat lost nu niets op en kost een tweede poort, CORS en dubbele sessie-afhandeling. Met stap 1 is verhuizen later een wijziging van één bestand. [REDENERING] De 55% zit hier: Midday koos wél voor een los proces, en dat is het product dat het meest op dit product lijkt.

**Voor de stabiliteit van de API:** het framework doet er dan niet meer toe. Wat wel telt staat bij punt f: versie in het pad, alleen toevoegende wijzigingen, en een geautomatiseerde controle op brekende wijzigingen in het OpenAPI-document.

### b. Use cases als gewone functies zonder repository-laag

**De zaak ertegen.** Een agent kopieert wat hij ziet (1.10). Zonder voorgeschreven vorm ontstaan vijf varianten van "haal de factuur op" in vijf use cases, elk met een iets andere `where`. Eén ervan vergeet `workspace_id`. Een repository-laag is saai, maar het is één plek waar een query klopt of niet klopt.

**Wat de zaak verzwakt.** Een generieke repository-laag over alle tabellen voegt bij Drizzle weinig toe: Drizzle is de query-abstractie al, en een extra laag is juist het soort ceremonie waar een agent op varieert. Bogard en Khononov zeggen hetzelfde: kies per slice en per subdomein. Voor Tracking is een transaction script dat direct de database aanspreekt de juiste keuze.

**Oordeel: HOUDEN, mits machinaal afgedwongen (80%).** Het is niet te weinig structuur. Het is structuur die nu alleen in iemands hoofd zit.

Wat een codebase consistent houdt als agents het meeste schrijven, in volgorde van werking [REDENERING, gesteund door 1.10]:
1. **Eén signatuur voor elke use case**: `(ctx, invoer) → resultaat`. `ctx` bevat de transactie, de workspace en de actor. Een use case krijgt nooit de kale `db`.
2. **Afhankelijkheidsregels in de linter** (dependency-cruiser of eslint-plugin-boundaries): schillen importeren alleen use cases; de domeinkern importeert geen Drizzle; Tracking importeert niets uit Billing behalve via een benoemde ingang. De foutmelding zegt hoe het wél moet.
3. **Structurele tests**: elke tabel met `workspace_id` heeft RLS aan; elke use case is geregistreerd in REST of MCP of expliciet intern; bestaande migratiebestanden zijn ongewijzigd.
4. **Eén gouden voorbeeld per patroon** waar `AGENTS.md` naar wijst: één transaction script in Tracking, één workflow in Billing.
5. **Gedeelde waardetypen op één plek** (geld, duur, btw-tarief), en een lintregel die kale `number` voor geld verbiedt.
6. **Een terugkerende opruimronde** die afwijkingen van het gouden voorbeeld zoekt.

Eén correctie op het voorstel: "geen repository-laag" klopt voor Tracking. Billing heeft per aggregaat wél één laad- en één opslagfunctie nodig (`laadFactuur(tx, id)`, `bewaarFactuur(tx, factuur)`). Dat is een repository in de enge betekenis van het woord. Noem het zo, anders bouwt elke agent zijn eigen variant.

### c. Rijk aggregaat voor facturen in TypeScript met Drizzle

**De zaak ertegen.** Een rijk aggregaat in de klassieke zin is een object dat zichzelf muteert terwijl de ORM bijhoudt wat er veranderde. Drizzle houdt niets bij. Dan zijn er drie uitkomsten: (1) je bouwt zelf dirty tracking, dus een halve ORM; (2) je schrijft na elke methode het hele aggregaat weg; (3) de methodes verhuizen naar de use case omdat die toch al de queries doet, en het model eindigt anemisch met services. Uitkomst 3 is waar agents vanzelf naartoe drijven, omdat het de kortste weg naar een groene test is. [REDENERING]

**Wat de zaak verzwakt.** Fowlers kritiek op het anemische model gaat over de kosten van mapping zonder de baten van gedrag (1.3). Die kosten zijn hier laag. Uitkomst 2 is voor facturen prima: een factuur heeft tientallen regels, niet duizenden, en verandert alleen als concept.

**Oordeel: AANPASSEN, in formulering en vorm (80%).** Ja, "functional core, imperative shell" is de betere formulering, en dat is meer dan een ander woord. Het geeft de agent een vorm die hij niet stilletjes kan uithollen:

- De factuur is een onveranderlijk gegevenstype met een onderscheidende status: `Concept | Definitief | Verzonden | Betaald | Gecrediteerd`. Alleen `Concept` heeft bewerkbare regels. Onveranderlijkheid na verzenden zit dan in het typesysteem: de functie `voegRegelToe` accepteert geen `Definitief`.
- De logica zit in pure functies in de Billing-module: `maakDefinitief(concept, nummer, nu) → { factuur, gebeurtenissen } | fout`. Geen database, geen klok, geen I/O.
- De schil doet: transactie openen, factuur laden met vergrendeling, pure functie aanroepen, hele aggregaat wegschrijven, gebeurtenissen omzetten in auditregels en taken.
- Een versiekolom vangt gelijktijdige bewerkingen van een concept.

Is dit anemisch? Nee, zolang de regel geldt dat alle beslissingen over een factuur in de Billing-module staan en de schil geen `if` over de inhoud van een factuur bevat. Dat is met een lintregel en een review-check af te dwingen. De kern is met tabellen van voorbeelden en eigenschapstests te toetsen zonder database, wat sneller en strenger is dan alles via Postgres. [REDENERING, in lijn met Wlaschin 1.5]

### d. Geen domain events

**De zaak ertegen.** Het voorstel behandelt twee dingen als één.

*Consistentie tussen aggregaten.* Een uur claimen voor een factuurregel in één transactie is goed. Vernon, de bron van de regel "één aggregaat per transactie", erkent zelf uitzonderingen: "An experienced DDD practitioner may at times decide to persist changes to multiple Aggregate instances in a single transaction, but only with good reason." [FEIT, via zoekresultaat op informit] https://www.informit.com/articles/article.aspx?p=2020371&seqNum=6 De reden hier is goed: "een uur wordt hoogstens één keer gefactureerd" is een harde invariant, alles zit in één database, en er is geen schaalprobleem. Hier krijg je geen spijt van.

*Neveneffecten buiten de database.* Hier krijg je wél spijt, en snel. Een factuur versturen is: status wijzigen, nummer toekennen, PDF maken, e-mail sturen. De e-mail kan niet in de transactie. Stuur je hem erna en crasht het proces, dan is de factuur definitief en niet verzonden. Stuur je hem ervoor en faalt de commit, dan heeft de klant een factuur die niet bestaat. Dat is het probleem dat de outbox oplost, en Khononov behandelt het in zijn hoofdstuk over communicatiepatronen naast saga en process manager. [FEIT, hoofdstukindeling] https://www.oreilly.com/library/view/learning-domain-driven-design/9781098100124/ch09.html

Hetzelfde geldt voor betaalstatussen. Mollie stuurt alleen een id en kan dubbel afleveren. Stripe levert minstens één keer en niet op volgorde. [FEIT] https://docs.mollie.com/docs/webhooks ; [ERVARING, leverancier] https://hookdeck.com/webhooks/stripe/guide-duplicates-ordering-retries-timeouts De Harvest-import loopt tegen 100 verzoeken per 15 seconden aan en is dus een lang lopende, hervatbare taak. [FEIT] https://help.getharvest.com/api-v2/introduction/overview/general/

**Oordeel: AANPASSEN (90%).**

- **HOUDEN:** geen event bus in het proces, geen eventual consistency tussen Tracking en Billing, geen event sourcing.
- **NU, niet later:** pg-boss met de `db`-optie, zodat de taak in dezelfde transactie wordt ingepland als de toestandswijziging (1.8). Dat ís de transactionele outbox; je hoeft er geen te bouwen. "Later" klopt niet, want de eerste versie van "factuur versturen" heeft hem al nodig.
- **Gebeurtenissen als retourwaarde.** De pure functie geeft `factuur.definitief_gemaakt` terug. De schil schrijft die naar het auditlog en plant de bijbehorende taken in. Geen dispatcher, geen abonnementen. Je krijgt een benoemde lijst gebeurtenissen die later het contract wordt voor uitgaande webhooks. Geef ze daarom vanaf dag één stabiele namen.
- **Inkomende webhooks via een inbox-tabel:** ruwe melding opslaan met unieke sleutel, 200 teruggeven, in een taak de actuele status bij de provider ophalen en idempotent verwerken.
- **Urenvoorstellen** zijn een periodieke taak die voorstellen in een eigen tabel schrijft. Daar zijn geen events voor nodig.

### e. Row Level Security als tweede vangnet

**De zaak ertegen.**
- Een ontwikkelaar die RLS liet vallen na een miljoen rijen. [ERVARING, zonder cijfers] https://dev.to/canu/why-we-stopped-using-row-level-security-after-1m-rows-4dpb
- Policies met subqueries of functies die niet `LEAKPROOF` zijn kunnen indexgebruik blokkeren. [ERVARING, leverancier] https://www.bytebase.com/blog/postgres-row-level-security-footguns/
- De stille val: "Table owners normally bypass row security", en "Superusers and roles with the BYPASSRLS attribute always bypass the row security system". [FEIT] https://www.postgresql.org/docs/current/ddl-rowsecurity.html Een app die als eigenaar van de tabellen verbindt heeft RLS aan staan zonder dat het iets doet.
- De tenant-instelling moet per transactie gezet worden, anders lekt hij via de connection pool naar het volgende request. Na de transactie wordt de waarde een lege string, niet NULL. [ERVARING] https://dev.to/wenceslaudev/postgres-rls-multi-tenancy-two-traps-that-silently-disable-your-policies-5gn8 en [FEIT, leveranciersdocumentatie] https://neon.com/docs/guides/rls-drizzle
- Zelf-hosters krijgen een tweede databaserol erbij.

**De zaak ervoor.** AWS behandelt RLS als de isolatielaag voor een gedeeld Postgres-model. [FEIT, leveranciersadvies] https://docs.aws.amazon.com/prescriptive-guidance/latest/saas-multitenant-managed-postgresql/rls.html Een policy die alleen `workspace_id` vergelijkt met een sessie-instelling komt neer op een gewone indexopzoeking. [ERVARING] https://clickhouse.com/resources/engineering/multi-tenant-saas-postgres-architecture En de belangrijkste overweging: agents schrijven de queries. Een vergeten `where workspace_id = ...` is de waarschijnlijkste catastrofale fout in dit product, en een test vindt hem alleen als iemand die test bedacht heeft. [REDENERING]

**Oordeel: AANPASSEN, RLS toevoegen (75%).** Met deze voorwaarden, anders is het schijnveiligheid:

1. De app verbindt als een rol die geen eigenaar is. Migraties draaien als eigenaar. `FORCE ROW LEVEL SECURITY` op elke tenanttabel.
2. Eén functie `metWorkspace(workspaceId, fn)` opent de transactie en zet de instelling met `set_config(..., true)`. Die past precies op "een use case is één transactie" en op de `ctx` uit punt b. Geen query buiten die functie.
3. De policy is één vergelijking van `workspace_id` met de instelling. Geen subqueries.
4. De tabellen van Better Auth en pg-boss vallen erbuiten. Die bibliotheken zetten de instelling niet.
5. De expliciete `where workspace_id` blijft in de code. RLS is het vangnet, niet het mechanisme.
6. Een structurele test controleert dat elke tabel met `workspace_id` RLS aan en geforceerd heeft, en een isolatietest draait met twee workspaces.

**Wat RLS niet dekt:** "Referential integrity checks, such as unique or primary key constraints and foreign key references, always bypass row security". [FEIT] zelfde Postgres-pagina. Een factuurregel in workspace A kan dus verwijzen naar een uur in workspace B. Daarvoor zijn samengestelde foreign keys nodig op `(workspace_id, id)`. Dat is goedkoop als het vanaf de eerste migratie gebeurt en duur daarna.

De 25% twijfel: het maakt lokale ontwikkeling en zelf hosten iets ingewikkelder, en een verkeerd ingestelde RLS geeft vals vertrouwen.

### f. Wat ontbreekt en later duur wordt

Gerangschikt naar de schade als het ontbreekt.

**1. Het mechanisme voor factuurnummers.** Het voorstel noemt de eis, niet de aanpak. Correct is (1.11):
- Een tellertabel per workspace en reeks. In de transactie die de factuur definitief maakt: teller ophogen met `UPDATE ... RETURNING`, nummer toekennen. Geen sequence.
- Het nummer wordt toegekend bij definitief maken, niet bij aanmaken. Concepten hebben geen nummer en mogen weg.
- Een unieke constraint op `(workspace_id, reeks, nummer)`.
- Na een Harvest-import moet de teller verder kunnen tellen vanaf het laatste bestaande nummer. De teller mag alleen vooruit.
- Een test die gelijktijdig tien facturen definitief maakt en controleert dat er geen gat en geen dubbel is.

Dit zet het definitief maken per workspace in de rij. Bij een bureau is dat geen probleem. [REDENERING]

**2. Onveranderlijkheid in de database, niet alleen in code.**
- Een trigger die `UPDATE` en `DELETE` weigert op definitieve facturen en hun regels.
- Betaalstatus in een eigen tabel, zodat de factuurrij echt nooit verandert.
- Alle gegevens op de factuur zijn een momentopname: naam en adres van klant en afzender, btw-nummers, tarieven, omschrijvingen. Geen join naar een klanttabel die later wijzigt.
- De PDF en het XML-bestand worden bij definitief maken opgeslagen met een hash. Opnieuw renderen na een upgrade van de PDF-bibliotheek geeft een ander document. [REDENERING]
- Gefactureerde uren zijn vergrendeld zolang de factuur niet is gecrediteerd.

**3. Geld, afronding en valuta.**
- Bedragen als gehele getallen in de kleinste eenheid, met een valuta per factuur. Nooit floats.
- Afronding is een expliciete regel, vastgelegd op de factuur. EN 16931 rekent btw per tariefgroep over het opgetelde bedrag en rondt dan af, niet per regel. [ERVARING, Peppol-dienstverlener] https://econnect.eu/en/docs/knowledge/document-formats/practical/rounding-differences Wie per regel afrondt, krijgt facturen die bij Peppol-validatie afgekeurd worden. De herziene norm EN 16931-1:2026 verandert dit opnieuw. [ERVARING, zelfde partij] https://econnect.eu/en/docs/knowledge/document-formats/formats/en-16931-2026-wijzigingen
- Duur als geheel aantal minuten of seconden. De regel voor afronding van uren en van uren maal tarief hoort per workspace vastgelegd.

**4. Het factuurmodel past vanaf dag één op EN 16931.** Peppol staat bij "later". Maar België verplicht sinds 1 januari 2026 gestructureerde e-facturen tussen bedrijven, op basis van Peppol BIS Billing 3.0. [FEIT, via Deloitte] https://www.deloitte.com/be/en/services/tax/blogs/royal-decree-on-the-belgian-e-invoicing-mandate-published.html Voor een Belgisch bureau is Peppol dus geen uitbreiding maar een toegangseis. Je hoeft het netwerk niet meteen aan te sluiten. Wel moet het gegevensmodel de verplichte velden hebben: btw-categoriecodes, vrijstellingsredenen, eenheidscodes, kopersreferentie. Achteraf toevoegen aan onveranderlijke facturen kan niet. [REDENERING]

Een bijkomend punt over de PDF: het wettelijke document op Peppol is het XML-bestand. Voor hybride formaten als Factur-X is PDF/A-3 nodig; in mijn zoektocht vond ik geen aanwijzing dat `@react-pdf/renderer` dat levert, en dan is nabewerking nodig. [zwak onderbouwd; de issues van react-pdf zijn niet doorzocht] https://www.pdflib.com/pdf-knowledge-base/zugferd-and-factur-x/

**5. Idempotentie in de API.** Stripe accepteert op elke POST een `Idempotency-Key` en geeft bij herhaling het opgeslagen antwoord terug. [FEIT] https://docs.stripe.com/api/idempotent_requests Voor dit product weegt dat zwaarder dan gemiddeld, omdat MCP-clients agents zijn en agents opnieuw proberen. Een dubbele `maak_factuur_definitief` verbruikt een nummer. Sla sleutel, hash van het verzoek en antwoord op in dezelfde transactie als de use case. Achtergrond: https://brandur.org/idempotency-keys (niet opnieuw geopend).

**6. Versiebeheer van de publieke API.**
- `/v1` in het pad en de regel dat binnen een versie alleen wordt toegevoegd.
- Een CI-controle die het OpenAPI-document vergelijkt met de vorige release en faalt op een brekende wijziging. Bij agents is dit de enige betrouwbare bewaker.
- De namen en schema's van MCP-tools zijn ook een contract en vallen onder dezelfde controle.

**7. Migraties bij zelf-hosters.**
- Migraties draaien bij het opstarten, achter een advisory lock (1.9).
- Alleen vooruit, in de vorm uitbreiden, overzetten, opruimen, verspreid over releases. Een zelf-hoster slaat versies over.
- Toegepaste migraties wijzigen nooit. Een agent die een oud migratiebestand "even corrigeert" breekt elke bestaande installatie. Een CI-controle moet dat blokkeren.
- De keuze tussen Drizzle 0.45 en 1.0 valt vóór de eerste publieke release.

**8. Tijdzones.**
- Een urenregel is een lokale datum plus een duur, geen tijdstip. Harvest doet het ook zo, met een veld `spent_date`. [uit eigen kennis van de Harvest-API; de pagina is in deze sessie niet inhoudelijk bevestigd] https://help.getharvest.com/api-v2/timesheets-api/timesheets/time-entries/
- Een lopende timer is wel een tijdstip met tijdzone.
- De factuurdatum is een datum in de tijdzone van de workspace. Rond middernacht bepaalt dat in welke btw-periode een factuur valt. [REDENERING]

**9. Verwijderen tegenover bewaren.**
- Definitieve facturen, hun regels en de gefactureerde uren worden nooit hard verwijderd; de bewaartermijn is 7 jaar (1.12).
- Klanten en projecten met facturen worden gearchiveerd, niet verwijderd. Door de momentopname op de factuur (punt 2) mogen persoonsgegevens in de klanttabel wél worden gewist.
- Een algemene `deleted_at` op elke tabel is het alternatief dat ik afraad: elke query moet erop filteren, en agents vergeten dat. Kritiek daarop: https://brandur.org/soft-deletion (niet opnieuw geopend). Kies per tabel: archiveren, hard verwijderen of nooit verwijderen.
- Voor de gehoste dienst is beleid nodig voor een opgezegde workspace: export aanbieden, daarna uitgesteld wissen.

**10. Kleinere punten.** Beveiligingsreleases richting zelf-hosters (Next.js en Better Auth hadden beide kritieke lekken in het afgelopen jaar); rate limiting per API-sleutel; een gedocumenteerde back-up vóór elke upgrade.

## Deel 3. Overzicht van de oordelen

| Onderdeel | Oordeel | Zekerheid | Aanpassing |
|---|---|---|---|
| Modulaire monoliet, pnpm en turbo | HOUDEN | 95% | geen |
| Postgres als enige dependency | HOUDEN | 90% | geen |
| Patroon per subdomein | HOUDEN | 85% | Billing moet correct zijn, niet bijzonder |
| Eén Next.js-app voor UI, REST en MCP | AANPASSEN | 80% | API en MCP als Hono-package zonder Next-imports, gekoppeld via één route |
| Server actions als schil | HOUDEN | 80% | nooit publiek contract; autorisatie in de use case |
| Use cases als functies, geen repository-laag | HOUDEN | 80% | vaste signatuur, lintregels, structurele tests; wel laden en opslaan per aggregaat in Billing |
| Rijk aggregaat voor facturen | AANPASSEN | 80% | functionele kern met status in het type, dunne schil |
| Geen CQRS, geen event sourcing | HOUDEN | 85% | auditlog met stabiele gebeurtenisnamen |
| Eén transactie voor uur en factuurregel | HOUDEN | 90% | plus een unieke constraint |
| Geen domain events | AANPASSEN | 90% | gebeurtenissen als retourwaarde; transactioneel inplannen via pg-boss |
| pg-boss "later" | AANPASSEN | 85% | nu, met een werker als tweede startcommando |
| Alleen `workspace_id` in queries | AANPASSEN | 75% | RLS erbij, plus samengestelde foreign keys |
| Better Auth met organizations | HOUDEN | 70% | achter één eigen functie; eigen rolcontrole |
| Drizzle | HOUDEN | 75% | 1.0-lijn kiezen vóór release; lock om migraties |
| Zod naar OpenAPI | HOUDEN | 85% | plus controle op brekende wijzigingen |
| @react-pdf/renderer | HOUDEN | 65% | PDF opslaan bij definitief maken; XML is leidend voor Peppol |
| Vitest tegen echte Postgres, Playwright | HOUDEN | 85% | plus gelijktijdigheidstest voor nummering en eigenschapstests voor geld |
| Invarianten in code én in constraints | HOUDEN | 95% | uitbreiden met triggers voor onveranderlijkheid |

Geen enkel onderdeel krijgt VERVANGEN. Dat is een uitkomst, geen beleefdheid: ik heb bij elk onderdeel gezocht naar een bron die het onderuit haalt en vond steeds alleen redenen om aan te scherpen.

## Deel 4. Totaaloordeel

Het voorstel is goed in wat het weglaat. Geen microservices, geen CQRS, geen event sourcing, geen DI-container: voor één oprichter met agents zijn dat de juiste afwijzingen, en de literatuur steunt ze.

Het is zwak in wat het uitstelt en wat het onbenoemd laat. Drie dingen staan als "later" of als wens en zijn in werkelijkheid het fundament van de eerste factuur die het systeem verstuurt: de transactionele wachtrij, het mechanisme voor nummering en onveranderlijkheid in de database, en een factuurmodel dat op EN 16931 past. Fouten daarin zijn niet te herstellen op facturen die al verzonden zijn.

De keuze voor Next.js als enige host is te verdedigen voor het proces, maar niet voor de code. De API moet een eigen package zijn die het framework niet kent.

De grootste onzekerheid in het geheel is niet technisch. Het is of "DDD light met gewone functies" overeind blijft als agents het meeste schrijven. Het enige praktijkverslag daarover zegt dat het werkt als de regels in linters en tests zitten en niet in documentatie. Dat stuk ontbreekt in het voorstel en hoort erin vóór de eerste regel productcode.

Mijn zekerheid over het totaaloordeel: ongeveer 80%. De resterende twijfel zit in Better Auth (geen praktijkverslagen gevonden) en in de vraag of mounten in Next.js beter is dan een los API-proces.

## Deel 5. Zes wijzigingen, in volgorde van belang

1. **Leg de correctheid van Billing in de database vast.** Tellertabel met nummer bij definitief maken, triggers tegen wijzigen, momentopname van alle factuurgegevens, opgeslagen PDF en XML met hash, bedragen als gehele getallen, afronding per btw-groep, velden volgens EN 16931.
2. **Haal pg-boss en de werker naar de eerste versie.** Taken inplannen in dezelfde transactie via de `db`-optie; gebeurtenissen als retourwaarde van de kern; een inbox-tabel voor webhooks van Mollie en Stripe.
3. **Zet REST en MCP in een Hono-package zonder Next-imports**, gekoppeld via één route handler. Voeg `/v1`, idempotentiesleutels en een CI-controle op brekende wijzigingen in OpenAPI en MCP-tools toe.
4. **Maak de architectuur afdwingbaar voor agents.** Eén signatuur met `ctx`, afhankelijkheidsregels in de linter, structurele tests, een gouden voorbeeld per patroon, een korte `AGENTS.md` als inhoudsopgave.
5. **Formuleer Billing als functionele kern met een dunne schil**, met de factuurstatus als onderscheidend type en één laad- en opslagfunctie per aggregaat.
6. **Voeg RLS en samengestelde foreign keys toe**, met een aparte app-rol en een transactie-wrapper. Isoleer Better Auth achter één eigen functie met een eigen rolcontrole, en regel migraties met een advisory lock en een proces voor beveiligingsreleases.

## Verantwoording en beperkingen

- **Citaten** zijn opgehaald via een tool die pagina's samenvat. Ze zijn niet verzonnen, maar controleer ze aan de bron voor extern gebruik.
- **Niet geopend in deze sessie**, wel als verwijzing genoemd: Fowlers catalogus (transaction script, domain model), Bernhardts screencast, de twee stukken van Brandur, de boeken van Khononov en Wlaschin zelf (alleen hoofdstukindelingen, slides en voorvertoningen).
- **Niet bereikbaar:** het Cybertec-artikel over gaten in sequences gaf een 403; de inhoud komt uit een zoekresultaat.
- **Zwak onderbouwd:** de bewering over PDF/A-3 en react-pdf; de vergelijking tussen pg-boss en Graphile Worker (geen directe benchmark gevonden); de datum waarop pg-boss de `db`-optie kreeg.
- **Niet gevonden:** praktijkverslagen van teams met de organization-plugin van Better Auth in productie; een onafhankelijke meting van de kosten van RLS bij eenvoudige policies.
- **Niet onderzocht:** de btw-regels per land, de juridische kant van AGPL bij een gehoste dienst, en de precieze tekst van de Europese btw-richtlijn over factuurnummers.
- **Repo-gegevens** (indeling van Midday, Dub, Formbricks, Documenso, Cal.com; releases van pg-boss, Drizzle, Better Auth) zijn op 3 december 2026 uitgelezen via de GitHub-API en kunnen sindsdien veranderd zijn.
- **Mogelijke vertekening:** veel ervaringsbronnen komen van leveranciers met een belang (Bytebase, Hookdeck, eConnect, GitClear, Neon). Waar dat speelt staat het erbij.
