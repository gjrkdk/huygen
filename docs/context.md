# Projectcontext: open-source tijdregistratie + facturatie

> Dit is het contextdocument voor Claude Code. Het legt uit **waarom** we dit bouwen, **wat** het onderzoek opleverde, en **wat** de eerste versie moet worden.
> Status: idee- en ontwerpfase (december 2026). Productnaam nog open.

---

## 1. Hoe we hier zijn gekomen

### Startpunt: de open-source SaaS-strategie
Aanleiding was een podcast van Greg Isenberg met Elie Steinbock (Inbox Zero) over open-source founders die geld verdienen terwijl hun code openbaar is. De belangrijkste lessen:

- **Open source is distributie, niet het verdienmodel.** Geld komt uit gewone SaaS-abonnementen voor de gehoste versie ($15–25 per maand), enterprise-support en hulp bij on-premise installaties. Zelf hosten is gratis, maar 99% van de mensen wil dat niet doen.
- **Bestaande voorbeelden:**
  - Papermark (alternatief voor DocSend): ongeveer $3M ARR, 2 founders.
  - Postiz (alternatief voor Buffer): solo founder, van $21K naar $145K MRR in 4 maanden (maart–juli 2026). De groei kwam nadat hij zich op AI-agents ging richten (MCP-server, CLI, agent-skill).
  - Cal.com, Dub, PostHog, Supabase, GitLab.
- **Wat aandacht trekt:**
  - Een "vijand"-product met een concrete prijsklacht. Kevin Rose: *"DocuSign wants $8,100/yr from a 15-person team just to sign PDFs"* leverde 4,4M views op.
  - Inspelen op wat op dat moment trending is.
  - "Make things agents want": agents kiezen eerder open tools met een goede API of MCP-server.
- **Licentie:** AGPLv3, met een `ee/`-map onder een commerciële licentie voor enterprise-features. Kies dit vanaf dag één, want later wisselen kost goodwill (zie Redis en Elastic).

### Waarom tijdregistratie, en waarom nu
We onderzochten veel categorieën: Gong, Webflow, AI-zichtbaarheid, session replay, SEO en meer. Tijdregistratie met facturatie kwam eruit als beste startpunt:

1. **De klacht is de hardste die we vonden.** Harvest veranderde zijn prijsmodel na de overname door Bending Spoons (2025), zie §2.
2. **Het zwakke punt van de "vijand" is precies het deel waar klanten voor betalen.** Harvest is goed in uren registreren, maar slecht in facturatie.
3. **De bestaande open-source alternatieven zijn zwak.** Kimai voelt ouderwets, en Solidtime biedt hooguit basisfacturatie.
4. **Goed te bouwen voor een klein team.** Een eerste versie kan binnen weken staan. Ter vergelijking: een visuele website-builder kost maanden.
5. **Het past bij de agent-trend.** Werk dat agents doen moet ook worden geregistreerd en gefactureerd.

Uitgangspunt: dat er al concurrenten zijn is geen probleem. We winnen als het product duidelijk beter is en we het goed vermarkten. Daar is een duidelijke voorsprong voor nodig, zie §4.

---

## 2. Onderzoek: de klacht (Harvest)

**Wat er veranderde** (bronnen: Jibble, 29 aug 2026; Teamwork-blog 2026):

- **Oud model:** vaste prijs per gebruiker. Teams kostte $9 per seat per maand (jaarlijks), Enterprise $14.
- **Nieuw model:**
  - Een basistarief per seat, met daarbovenop **gebruikskosten** voor facturen, projecten, klanten en taken.
  - **Flex:** seats plus het gebruik van de vorige periode. Elke maand een andere rekening.
  - **Unlimited:** seats plus een vaste toeslag. Die toeslag wordt niet gepubliceerd; je moet een offerte aanvragen.
- **Huidige seatprijzen:**
  - Teams: $9 per maand (jaarlijks) / $11 per maand (maandelijks).
  - Enterprise: $14 per maand (jaarlijks) / $17,50 per maand (maandelijks).
  - Gratis: 1 seat en 2 projecten.
- Na de proefperiode staat het afrekenen standaard op het Enterprise-plan.

**Concrete klachten.** Let op: de bron is Jibble, een concurrent, die de BBC, Reddit en G2 citeert.

- Een jaarrekening steeg van $2.800 naar $23.000 (een LinkedIn-gebruiker, via de BBC).
- Bij consultancy Salentis (VK) steeg de maandrekening van $130 naar $2.110. Zij kregen daarna wel korting.
- Een bureau op Reddit kreeg een voorstel van $80 naar $1.900 per maand (+2.275%).
- Een G2-reviewer: "600% overnight", met een minimum van $1.500 per maand plus $14 per gebruiker per maand.
- Een Reddit-gebruiker die sinds 2012 klant is, noemde het "ridiculous". Zelfs de goedkoopste optie was voor hem 29% duurder.
- Het terugkerende patroon: niet alleen de hoogte, maar vooral **onvoorspelbaarheid en ondoorzichtigheid**.

**Harvests zwakke punt, de facturatie:**
- Merchant Maverick-review: Invoicing Basics 2,2 en Invoice Automations 1,0.
- G2: facturen in meerdere talen (Lets en Engels) zijn lastig.

**Bredere context:**
- Overnames leveren de felste prijsklachten op (Bending Spoons/Harvest, Atlassian/Loom, Intuit/Mailchimp).
- SaaS-leveranciers stappen massaal over op credits en gebruikskosten: 1.800+ prijswijzigingen bij ongeveer 500 bedrijven in 2025 (Growth Unhinged).

---

## 3. Onderzoek: bestaande concurrentie

| Speler | Type | Sterk | Zwak / kans |
|---|---|---|---|
| **Harvest** | Closed, de "vijand" | Bekend, goede tijdregistratie | Onvoorspelbare gebruikskosten, zwakke facturatie |
| **Kimai** | Open source (o.a. EU-cloud vanaf €2,99 per gebruiker per maand) | Volwassen, facturatie met sjablonen, claimt 7000+ bedrijven | Voelt ouderwets; veel functies zijn betaalde plugins (onkosten, planning, verlof) |
| **Solidtime** | Open source, AGPL, ~9K sterren, cloud €8 per gebruiker per maand | Moderne UI, actief onderhouden | Hooguit basisfacturatie; bronnen zeggen dat bureaus een aparte factuurtool nodig hebben |
| **Midday** | Open source (AGPL, commercieel gebruik vereist licentie) | Combineert facturatie en uren | Breder "business OS", niet op bureaus gericht |
| **Super Productivity, Wakapi** | Open source | — | Persoonlijk of gericht op developers |
| **Toggl, Clockify** | Closed, goedkoop | Grote gebruikersbasis | Zwakke facturatie, geen open source |

**Conclusie:** geen enkele open-source speler maakt van uren automatisch een factuur, met moderne UX, agent-integratie en een eerlijke vaste prijs.

---

## 4. Onze voorsprong: wat "beter" concreet betekent

### A. Uren vullen zichzelf in
De grootste ergernis bij tijdregistratie is dat je vergeet de timer aan te zetten. Wij stellen elke dag een urenstaat voor op basis van signalen:

> *"Vandaag: 2 meetings met Acme (1,5u, uit je agenda), 3u commits in `acme-portal`, 40 min mail met acme.com. Voorstel: 5,2u op project Acme. ✅ Goedkeuren / ✏️ Aanpassen"*

- **Bronnen:** Google Calendar / Microsoft 365, GitHub/GitLab, Linear/Jira, e-mail (alleen metadata) en het werk van AI-agents.
- **De gebruiker bevestigt altijd.** Er wordt nooit iets stilletjes gefactureerd.

### B. Uren worden met één klik een factuur
- Per klant per periode een **conceptfactuur** met tarieven (per project, persoon of taak), btw, de taal en valuta van de klant, en de urenspecificatie als bijlage.
- Versturen per e-mail, een betaallink (Mollie/Stripe) en automatische herinneringen.
- Later: e-facturatie via **Peppol**. Welke EU-landen B2B e-facturatie verplichten en vanaf wanneer, moet nog worden uitgezocht.

### C. Agent-first
- Een **MCP-server** vanaf de eerste versie, bijvoorbeeld:
  > *"Claude, hoeveel uur zit er deze maand op klant X? Maak de factuur klaar, maar verstuur nog niet."*
- Een CLI en een volledige REST-API.
- Uren registreren voor werk dat een agent deed, zoals een coding-agentsessie of een agent-taak.

### D. Een eerlijke vaste prijs (onze marketing)
- **Voorstel:** €8 per gebruiker per maand met onbeperkt facturen, projecten en klanten, en de prijs gewoon op de site.
- Een rekenmodule op de landingspagina: *"Wat betaal je nu bij Harvest → wat betaal je bij ons."*

### E. Overstappen in één klik
- Een **Harvest-import** via de Harvest-API: klanten, projecten, taken, tarieven, historische uren en facturen.
- Daarna: importeren uit Toggl, Clockify en Kimai.

---

## 5. Doelgroep

- **Primair:** bureaus en consultancies met 5 tot 50 mensen die per uur factureren, zoals digitale bureaus, developmentbureaus, consultants en marketingbureaus.
- **Secundair:** freelancers en zzp'ers (gratis of goedkoop plan; zij zorgen voor de verspreiding).
- **Later:** enterprise / on-premise (betaald via `ee/`).
- **Startmarkten:** Nederland, België en de EU. Hosting in de EU en AVG zijn verkoopargumenten. Engelstalig vanaf dag één, voor de internationale lancering.

---

## 6. Eerste versie: scope

**Moet erin (v0.1):**
1. Workspaces, leden en rollen (owner, admin, member).
2. Klanten, projecten, taken en tarieven (per project, persoon of taak, met een standaard).
3. Tijdregistratie: timer, handmatige invoer en een weekoverzicht van de urenstaat.
4. Facturatie: concept uit goedgekeurde uren → PDF → e-mail versturen → status (concept, verzonden, betaald, te laat).
5. Btw-instellingen per workspace en klant, en meerdere talen en valuta's op facturen.
6. Harvest-import.
7. MCP-server met basistools (zie §8).
8. Gehoste versie, plus een Docker-installatie voor zelf hosten.

**v0.2:**
- Uren automatisch voorstellen: eerst uit de agenda, daarna GitHub en Linear.
- Betaallinks (Mollie/Stripe) en automatische herinneringen.
- Rapportages: winstgevendheid per project, bezetting per persoon en budget tegenover werkelijke uren.

**Later:**
- Peppol / e-facturatie.
- Goedkeuringsflows voor urenstaten (`ee/`).
- SSO en SAML, auditlogs (`ee/`).
- Onkosten.
- Mobiele app.
- Koppelingen met boekhoudsoftware: Exact, Moneybird, Xero, QuickBooks.

**Bewust niet:** salarisadministratie, volledige projectplanning of een volledige boekhouding. Houd het product scherp.

---

## 7. Domeinmodel (concept)

Zie dit als startpunt, niet als vaststaand ontwerp. Het domein leent zich goed voor event sourcing: uren en facturen hebben een audit trail nodig ("waarom staat dit op de factuur?").

```
Workspace ─┬─ Member (rol, standaardtarief)
           ├─ Client ── Project ── Task
           ├─ Rate (scope: workspace | client | project | member | task, geldig vanaf/tot)
           ├─ TimeEntry (member, project, task?, start/eind of duur, notitie,
           │             bron: timer | manual | suggestion | import | agent,
           │             status: draft | approved | invoiced | locked)
           ├─ TimeSuggestion (signaalbron, voorgestelde entry, status: pending | accepted | rejected)
           ├─ Invoice (klant, periode, nummer, taal, valuta, btw, status) ── InvoiceLine (→ TimeEntries)
           ├─ Payment (factuur, bedrag, provider, status)
           └─ Integration (type: harvest | calendar | github | linear | mollie | ..., credentials)
```

**Belangrijke invarianten:**
- Een TimeEntry die op een verzonden factuur staat, is **vergrendeld**. Correcties gaan via een creditnota of een nieuwe regel.
- Factuurnummers zijn opeenvolgend per workspace, zonder gaten. Dat is een wettelijke eis in NL/EU.
- Het tarief wordt bepaald op het moment van registreren en daarna vastgelegd, zodat een latere tariefwijziging oude uren niet verandert.
- Bedragen worden als integers in de kleinste eenheid van hun valuta opgeslagen (centen, of hele yen), niet als floats.

**Begrippen:**
- **Tax treatment** (belastingbehandeling): hoe belasting op een hele factuur van toepassing is: `standard` (elke regel zijn eigen tarief), `reverse_charge` (verlegd naar de klant), `outside_scope` (buiten de reikwijdte van EU-btw) of `exempt` (vrijgesteld, met een reden op de factuur). Elk concept en elke definitieve factuur slaat er één op; een creditnota neemt die van de gecrediteerde factuur over. Een concept neemt bij het aanmaken de behandeling van zijn klant over en volgt die zolang het een concept is; definitief maken legt hem vast. Onder elke behandeling behalve `standard` heeft elke regel tarief 0, dat niet te wijzigen is.
- **Suggested tax treatment** (voorgestelde belastingbehandeling): de behandeling die Huygen per klant voorstelt uit het land van de workspace, het land van de klant en of de klant een btw-nummer heeft: zelfde land `standard`, ander EU-land met btw-nummer `reverse_charge`, ander EU-land zonder btw-nummer `standard`, buiten de EU `outside_scope`. Zonder land van de workspace, of met een land buiten de EU, altijd `standard`.
- **Fixed tax treatment** (vastgezette belastingbehandeling): een behandeling die de gebruiker per klant kiest in plaats van de voorgestelde: `standard`, `reverse_charge`, `outside_scope` of `exempt`, en bij `exempt` met de reden die na het voorvoegsel voor vrijstelling in de factuurtaal op de factuur komt ("Exempt from VAT: ", "Vrijgesteld van btw: ", "Steuerfrei: " of "Exonéré de TVA : "); de reden zelf wordt niet vertaald. Hij wint van het voorstel; leegmaken geeft de klant de voorgestelde terug. Open concepten van de klant volgen de wijziging, definitieve facturen niet.
- **Tax category** (belastingcategorie): per factuurregel opgeslagen naast het tarief, met de codes van EN 16931: `S` standaard, `Z` nultarief, `E` vrijgesteld, `AE` verlegd, `O` buiten de reikwijdte. De gebruiker typt hem nooit: hij volgt uit de behandeling van de factuur en het tarief van de regel. Onder `standard` is het `S`, of `Z` bij tarief 0. Belasting wordt berekend per combinatie van categorie en tarief.
- **Peppol identifier** (Peppol-deelnemer-id): het adres van een workspace of klant in het Peppol-netwerk, opgeslagen als schema (vier cijfers, ISO 6523 ICD) plus waarde. Huygen leidt hem af uit het land en het nummer: België `0208` met het ondernemingsnummer (uit het BE-btw-nummer of het ondernemingsnummer zelf), Nederland `0106` met het KvK-nummer als dat er is en anders `9944` met het btw-nummer, een ander EU-land het btw-schema van dat land met het btw-nummer. Landen zonder btw-schema in Peppol (DK, FI, SE) en landen buiten de EU krijgen geen afgeleide. De gebruiker kan er zelf een vastzetten; die wint van de afgeleide. Het nummer leegmaken maakt de afgeleide leeg, maar laat een vastgezette staan.
- **Buyer reference** (referentie van de koper): een optionele referentie per klant, zoals een inkoopordernummer, die op zijn e-facturen komt.
- **Invoice email addresses** (factuur-e-mailadressen): de adressen per klant waar zijn facturen naartoe gemaild worden, nul of meer, elk een geldig e-mailadres. Daarnaast per klant de instelling "attach the e-invoice to emails", standaard uit.
- **Workspace invoice email address** (factuur-e-mailadres van de workspace): het adres waar antwoorden op gemailde facturen naartoe gaan (Reply-To). Een workspace begint met het inlogadres van zijn eigenaar.
- **Legal mention** (wettelijke vermelding): de tekst die een factuur onder `reverse_charge`, `outside_scope` of `exempt` draagt, in de bewoording van de factuurtaal uit het onderzoek in `docs/research/invoice-requirements-eu-uk.md` §8. Huygen schrijft hem ook als vrijstellingsreden in de e-factuur-XML; de codes daar veranderen niet.
- **Tax word** (belastingwoord): hoe de belasting op een factuur heet. Een workspace in een EU-land gebruikt het woord van de factuurtaal (VAT, btw, USt., TVA); een workspace buiten de EU of zonder land houdt zijn eigen belastingnaam. Een concept volgt het; definitief maken legt het vast.
- **Invoice language** (factuurtaal): de taal waarin Huygen een factuur schrijft: `en`, `nl`, `de` of `fr`. De workspace heeft een standaardtaal; elke klant heeft een taal. Een nieuwe klant krijgt Frans als de workspace in Frankrijk zit, en anders de standaardtaal van de workspace. Een concept neemt de taal van zijn klant over en volgt die zolang het een concept is; definitief maken legt hem vast; een creditnota neemt de taal van de gecrediteerde factuur over.
- **Invoice currency** (factuurvaluta): de valuta waarin een factuur en de tarieven van de projecten en taken van zijn klant staan: EUR of een valuta waarvoor de ECB een referentiekoers publiceert, met het aantal decimalen uit ISO 4217 (JPY, ISK en KRW hebben er geen). De workspace heeft een standaardvaluta; elke klant heeft een valuta, die een nieuwe klant van de workspace krijgt. De valuta van een klant is te wijzigen zolang hij geen definitieve factuur of creditnota heeft; de tarieven van zijn projecten en taken, zijn ongefactureerde uren en zijn open concepten gaan mee zonder omrekening: 100 USD wordt 100 GBP, en bij een ander aantal decimalen blijft het getal dat de gebruiker ziet staan, half van nul af afgerond (120,50 USD wordt 121 JPY). Een concept neemt de valuta van zijn klant over; definitief maken legt hem vast; een creditnota neemt de valuta van de gecrediteerde factuur over. Bedragen in verschillende valuta worden nooit opgeteld.
- **Reference rate** (referentiekoers): de eurokoers die de ECB per werkdag publiceert, gedeeld door alle workspaces. Huygen gebruikt de laatste gepubliceerde dag op of vóór de gevraagde datum (weekenden en TARGET-feestdagen hebben geen koers) en rekent tussen twee munten die geen euro zijn via hun eurokoersen van dezelfde dag (art. 91(2) van Richtlijn 2006/112/EG). Een omgerekend bedrag wordt half naar boven afgerond op de kleinste eenheid van de doelmunt; een negatief bedrag, zoals op een creditnota, rondt symmetrisch af, van nul af (-5,5 wordt -6). Huygen haalt de 90-dagengeschiedenis van de ECB op wanneer het een koers niet heeft; zonder opgeslagen koers en zonder ECB is er geen koers.
- **VAT in the national currency** (btw in de nationale munt): het btw-totaal van een factuur omgerekend naar de munt van het EU-land van de workspace (EUR in het eurogebied; SEK, PLN, DKK, CZK, HUF of RON daarbuiten), niet naar de standaardvaluta van de workspace. Alleen onder `standard`, als de factuur btw draagt en in een andere munt staat; een workspace buiten de EU of zonder land rekent niets om. Een concept toont het als schatting tegen de laatste koers die Huygen kent; definitief maken legt de referentiekoers van de factuurdatum vast met zijn bron, zijn datum en het omgerekende bedrag; een creditnota neemt ze over van de gecrediteerde factuur, met het bedrag negatief. Kent Huygen geen koers voor de factuurdatum en krijgt het er ook van de ECB geen (de ECB is onbereikbaar, of zijn 90-dagengeschiedenis reikt niet tot die datum), dan vraagt definitief maken de gebruiker om de koers, als 1 EUR = x in elke munt van de omrekening behalve de euro; de factuur legt die vast met bron `manual` en de factuurdatum.
- **Calendar link** (agendalink): het adres waarmee een agendadienst zoals iCloud, Proton Calendar, Fastmail of Nextcloud één agenda alleen-lezen geeft, in het iCalendar-formaat. Hij hoort bij een gebruiker en niet bij een workspace, en een gebruiker heeft er hooguit 5. Wie de link heeft, kan die agenda lezen, dus Huygen behandelt hem als een geheim: na het toevoegen toont het alleen de naam van de agenda, de host en de laatste 4 tekens. Huygen leest de agenda als de gebruiker om voorstellen vraagt, onthoudt wat het las hooguit 5 minuten in het geheugen en slaat geen afspraken op. Het is geen koppeling met Google of Microsoft: een link kan niet zeggen welke afspraken de gebruiker heeft afgewezen.
- **Machine**: een computer of server waarvan de coding agents aan Huygen melden, voor één gebruiker en niet voor een workspace.
- **Agent session** (agentsessie): één sessie van een coding agent op een machine, herkend aan het sessie-id van de agent zelf.
- **Work stretch** (werkstrook): de tijd van een prompt tot de agent stopt. Zonder stop eindigt hij bij het laatste levensteken. Hij hoort bij de plaats van de prompt die hem opende en bij de dag waarop hij begint, in de tijdzone van de gebruiker.
- **Session moment** (sessiemoment): een moment van de gebruiker bij GitHub in een repository terwijl een agentsessie daar werkte: binnen een werkstrook, met een minuut speling aan beide kanten. Het hoort bij de sessie en telt niet als eigen werk van de gebruiker.
- **Agent time** (agenttijd): de som van de werkstroken. Sessies naast elkaar tellen elk volledig mee. Het is inzicht en wordt nooit vanzelf een uur of factuurregel. In een workspace telt hij mee voor het project dat de gebruiker daar voor de plaats koos; owner en admins zien alleen dat totaal per project en per lid, de gebruiker zelf ook de agenttijd zonder project.
- **Booked session** (geboekte sessie): een dag van een agentsessie die de gebruiker als eigen uur heeft geboekt. Huygen stelt het uur voor van de eerste prompt tot het einde van de laatste werkstrook van die dag, naar buiten afgerond op 5 minuten, op het project van de plaats; de gebruiker past het aan en slaat het op. Zolang het uur bestaat is die dag niet nog eens te boeken, ook niet in een andere workspace. De agenttijd verandert er niet door.
- **Place** (plaats): waar activiteit of een agentsessie hoort: een repository, een map, een Linear-project of een Linear-team. Een gebruiker kiest er per workspace een project en eventueel een taak voor, of dat Huygen er nooit iets uit voorstelt; dan toont die workspace er ook geen agentsessies van. Suggesties en sessies delen die keuze.

**Bounded contexts** (voorstel): Tracking (uren, suggesties), Billing (tarieven, facturen, betalingen), Integrations (import, signalen, betaalproviders), Identity (workspaces, leden).

---

## 8. MCP-tools (voorstel v0.1)

- `list_clients`, `list_projects`
- `log_time(project, duration | start/end, note, date)`
- `get_time_summary(client? | project?, period)`
- `list_unbilled_time(client?, period?)`
- `create_invoice_draft(client, period)` → geeft een concept terug, **verstuurt niet**
- `send_invoice(invoice_id)`: vraagt expliciete bevestiging
- `get_invoice_status(invoice_id | client)`

Principe: lezen en concepten maken mag vrij, maar alles wat geld of klanten raakt (versturen, vergrendelen) vraagt een expliciete bevestiging.

---

## 9. Verdienmodel en licentie

- **Licentie:** AGPLv3 voor de kern en een commerciële licentie voor `ee/`. Een echte OSI-licentie houdt bovendien deuren open bij Nederlandse en Europese overheidsaanbestedingen ("open, tenzij").
- **Inkomsten:**
  1. Gehoste versie: vaste prijs per gebruiker (voorstel €8 per gebruiker per maand) en een gratis plan voor 1 gebruiker.
  2. Enterprise / on-premise: SSO, goedkeuringen, auditlog en support.
  3. Later eventueel betaalde migratiehulp.
- **Ter referentie:**
  - Uit een Linux Foundation-survey (nov 2026): 63% van de commerciële open-source bedrijven verdient aan support, 49% aan een managed cloud en 43% aan open core; 65% combineert meerdere modellen.
  - Documenso had eind 2025 ongeveer 340 betalende klanten op ongeveer 34K gebruikers (~1%).
  - Ruwe vuistregel uit een paar voorbeelden: 1–7 betalende klanten per 100 GitHub-sterren. Zeer onzeker.

---

## 10. Lanceerplan

**Validatie (vóór en tijdens het bouwen):**
- Spreek 10 tot 15 bureaus die Harvest gebruiken of hebben gebruikt. Vraag wat ze nu betalen, wat ze haten en wat hen zou laten overstappen.
- Zet een landingspagina met wachtlijst en de Harvest-rekenmodule live. Meet de aanmeldingen.

**Lancering:**
- **Hoofdboodschap (Kevin Rose-stijl):**
  > *"Harvest wilde $23.000 van een team dat $2.800 betaalde. Ik bouwde een open-source alternatief: uren vullen zichzelf in, uren → factuur in één klik, één vaste prijs. Importeer je Harvest-data in 30 seconden."*
- **Concentreer de lancering in één week:** Show HN, Product Hunt, r/agency, r/freelance, r/consulting, r/selfhosted, Dev.to en X. Mik op GitHub Trending.
- **Zoek actief** de Harvest-klachtthreads op (Reddit, G2, LinkedIn).
- **Behandel elke release als een lancering**, zoals Postiz doet.
- **Agent-hoek:** de MCP-server, een Claude Code-skill en een vermelding in registries van agent-skills.
- **Niet doen:** dure SEO-experimenten aan het begin. Postiz gaf $12K uit aan SEO en dat leverde vrijwel niets op.

---

## 11. Risico's

- **Harvest geeft boze klanten korting** (bij Salentis al gebeurd). Onze voorsprong moet dus in het product zitten, niet alleen in de prijs.
- **Toggl en Clockify zijn goedkoop of gratis** en bekend.
- **Kimai of Solidtime kunnen ons nadoen.** Snelheid en UX zijn onze verdediging.
- **AI-gegenereerde pull requests en meldingen** kosten onderhoudstijd. Zorg voor een duidelijk contributiebeleid en CI-checks.
- **Security:** facturen en klantdata zijn gevoelig, en open code is makkelijker te scannen (de reden die Cal.com gaf om in april 2026 closed source te gaan). Zorg voor security-reviews, een dependency-audit en een bug-bountybeleid.
- **Wettelijke factuureisen per land** (nummering, btw-vermeldingen, verleggingsregeling, e-facturatie) moeten kloppen. Laat dit controleren.

---

## 12. Open vragen

- [ ] Productnaam en domein.
- [ ] Tech stack (zie hieronder).
- [ ] Hoe ver de factuurfunctionaliteit gaat tegenover koppelen met bestaande boekhoudsoftware.
- [ ] Welke signaalbronnen eerst voor automatische uren (voorstel: agenda, dan GitHub en Linear).
- [ ] Peppol: zelf bouwen of een access point-provider gebruiken.
- [ ] Prijsstelling valideren in de gesprekken met bureaus.
- [ ] Wat wel in `ee/` komt en wat niet.

**Overwegingen voor de stack (nog niet beslist):**
- De meeste succesvolle open-source SaaS-producten (Cal.com, Dub, Papermark, Documenso, Postiz) gebruiken TypeScript met Next.js en Postgres. Dat heeft voordelen voor het aantrekken van contributors en voor zelf hosten.
- Zelf hosten moet met één `docker compose up` werken.
- Postgres als enige verplichte dependency maakt zelf hosten makkelijker.

---

## Bronnen

- Greg Isenberg-podcast met Elie Steinbock (transcript)
- Jibble, "Harvest price increase" (29 aug 2026): https://www.jibble.io/news/harvest-price-increase (concurrent; citeert BBC, Reddit en G2)
- Teamwork, "Harvest alternatives" (2026): https://www.teamwork.com/blog/harvest-alternatives/
- Merchant Maverick, Harvest review: https://www.merchantmaverick.com/reviews/harvest-review/
- Clockify, Harvest review (concurrent, jul 2026): https://clockify.me/reviews/harvest-review
- Kimai vs Harvest: https://www.kimai.org/en/blog/2026/kimai-vs-harvest
- Kimai vs OpenProject (betaalde plugins): https://www.kimai.org/en/compare/openproject.html
- Solidtime op opensourcealternatives.to: https://www.opensourcealternatives.to/item/solidtime
- Solidtime op AlternativeTo: https://alternativeto.net/software/solidtime/about
- The Frontkit, "Harvest alternatives 2026": https://thefrontkit.com/blogs/harvest-alternatives-2026
- openalternative.co, Harvest-alternatieven: https://openalternative.co/alternatives/harvest
- Achtergrondonderzoek naar startup-ideeën voor open-source SaaS (eigen rapport, dec 2026): Linux Foundation *State of Commercial Open Source 2026*, cijfers van Postiz, Plausible en Documenso, licentiekeuzes en de koers van NL/EU op digitale soevereiniteit.
