# Privacyverklaring

Versie van 24 december 2026. Deze verklaring is opgesteld in het Engels en in het Nederlands. Bij verschil tussen beide gaat de Nederlandse tekst voor.

## Wie wij zijn

De gehoste versie van Huygen wordt aangeboden door Bold Innovations BV, een besloten vennootschap naar Nederlands recht ("wij"). Deze verklaring legt uit welke persoonsgegevens wij verwerken als je de gehoste Huygen gebruikt, waarom, en wat je daaraan kunt doen. Huygen is open source software; draai je het op je eigen server, dan geldt deze verklaring niet en ben je zelf verantwoordelijk voor je gegevens.

Voor de gegevens die je workspace over zijn eigen klanten, contactpersonen en collega's opslaat, is je organisatie de verwerkingsverantwoordelijke en zijn wij de verwerker. Dat staat in de [verwerkersovereenkomst](/legal/nl/data-processing-agreement). Deze verklaring gaat over de gegevens die wij zelf als verwerkingsverantwoordelijke verwerken: je account en het gebruik van de dienst.

## Wat wij opslaan en waarom

- Je account: je naam, je e-mailadres, een hash van je wachtwoord en het moment waarop je met de voorwaarden en deze verklaring instemde. Die hebben we nodig om je te laten inloggen en om in een workspace te tonen wie wat deed.
- Je sessies: een sessiecookie in je browser, en op onze server het IP-adres en de browser van elke sessie. Die hebben we nodig om je ingelogd te houden en accounts veilig te houden.
- Wat je in een workspace zet: klanten, projecten, taken, tarieven, uren, facturen, instellingen, uitnodigingen en de apps die je koppelt. Die slaan we op omdat de dienst er is om ze voor je te bewaren.
- E-mails die we versturen: het e-mailadres en de inhoud van factuurmails, uitnodigingen en de links om een adres te bevestigen of een wachtwoord te herstellen.
- Het plan van een workspace: tot wanneer hij gratis toegang heeft, en bij een betaald plan de kenmerken die Stripe aan de klant en het abonnement geeft, de status, maandelijks of jaarlijks, het aantal leden en het einde van de lopende periode. Die hebben we nodig om te weten welk plan een workspace heeft. Kaartgegevens zien en bewaren wij nooit.
- Beveiligingslimieten: om scripts te stoppen die vaak proberen aan te melden of in te loggen, tellen we pogingen per IP-adres in het geheugen, hooguit een uur. Die tellingen worden niet op schijf geschreven.

Wij verkopen je gegevens niet, tonen geen advertenties en gebruiken geen tracking- of analysecookies. De enige cookie is de sessiecookie, die nodig is om in te loggen.

## Grondslag

Wij verwerken je account, sessies en workspacegegevens omdat dat nodig is om de dienst te leveren waarvoor je je aanmeldde (artikel 6, lid 1, onder b AVG). Wij verwerken het plan van een workspace omdat dat nodig is om het gekozen plan te leveren (artikel 6, lid 1, onder b AVG). Wij verwerken de gegevens van een Google-, Microsoft-, GitHub- of Linear-account waarmee je inlogt of dat je koppelt omdat je daarom vraagt, om dat deel van de dienst te leveren (artikel 6, lid 1, onder b AVG). Hetzelfde geldt voor de agendalinks die je toevoegt en voor wat de machines die je toevoegt over sessies van agents melden. Wij verwerken IP-adressen en beveiligingslimieten omdat wij een gerechtvaardigd belang hebben bij een veilige dienst en een veilig account (artikel 6, lid 1, onder f AVG).

## Waar je gegevens staan

Je gegevens blijven in de Europese Unie, behalve de betaalgegevens die Stripe verwerkt, zoals beschreven onder Betalingen. De app en zijn database draaien op een server van Hetzner Online GmbH in een datacenter in de Europese Unie. E-mail gaat de deur uit via Amazon SES van Amazon Web Services EMEA SARL, en de nachtelijke back-ups worden versleuteld bewaard in Amazon S3, beide in een regio van Amazon Web Services in de Europese Unie.

Als je workspace ze gebruikt, sturen een paar functies gegevens naar de dienst waarmee ze verbinden: een btw-nummer wordt gecontroleerd bij VIES van de Europese Commissie, e-facturen via Peppol gaan via het access point Recommand, een import uit Harvest leest je gegevens bij Harvest met het token dat je opgeeft, een agenda die je koppelt wordt gelezen bij Google of Microsoft, zoals beschreven onder Google- en Microsoft-accounts, en een agendalink wordt gelezen op het adres dat je opgaf, zoals beschreven onder Agendalinks.

## Betalingen

Betaalt de eigenaar van een workspace voor het betaalde plan, dan gaat de betaling via Stripe. Het abonnement wordt verkocht door Link, een bedrijf van Stripe, als merchant of record, dus Stripe verwerkt de betaalgegevens zelf: de naam, het e-mailadres, het factuuradres, het belastingnummer en de kaart- of andere betaalgegevens die de eigenaar bij het afrekenen en in het klantportaal invult. Stripe doet dat als verwerkingsverantwoordelijke onder zijn eigen privacybeleid, dat het bij het afrekenen toont, en kan deze gegevens buiten de Europese Unie verwerken. Van Stripe ontvangen wij alleen wat hierboven bij het plan van een workspace staat.

## Google- en Microsoft-accounts

Je kunt je aanmelden en inloggen met een Google- of Microsoft-account, en je Google- of Microsoft-agenda koppelen zodat Huygen er uren uit voorstelt. Beide zijn optioneel en staan los van elkaar: inloggen geeft Huygen geen toegang tot je agenda.

- Inloggen: Huygen vraagt Google of Microsoft alleen om je naam, je e-mailadres en de identificatie van je account. Het bewaart de identificatie en de tokens die de aanbieder geeft bij je account, om je te laten inloggen.
- Je agenda: als je hem vanaf je profiel koppelt, vraagt Huygen in een eigen toestemming om leestoegang tot je agenda, calendar.events.owned.readonly bij Google en Calendars.Read bij Microsoft. Als je de urenpagina opent, of via de API of een agent om voorstellen vraagt, leest Huygen de afspraken van die dag en de 7 dagen ervoor uit je hoofdagenda: hun titel, begin en einde, of ze de hele dag duren, of ze terugkeren, en of je ze hebt afgewezen of als vrij hebt gemarkeerd. Het gebruikt ze alleen om je voorgestelde uren te tonen. Niemand anders in je workspace ziet ze, ook de eigenaren en beheerders niet.
- Wat er bewaard wordt: Huygen bewaart je afspraken, hun titels en hun deelnemers niet. Het bewaart de tokens waarmee het je agenda kan lezen, en de identificaties van de afspraken die je hebt goedgekeurd of genegeerd, zodat ze niet opnieuw worden voorgesteld. Een afspraak die je goedkeurt wordt een gewoon uur, met de titel van de afspraak als notitie en het begin en einde van de afspraak.
- Gebruikersgegevens van Google: het gebruik door Huygen van informatie die het van Google-API's ontvangt, en de overdracht ervan aan een andere app, volgt de [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), inclusief de Limited Use-eisen. Wij gebruiken gebruikersgegevens van Google alleen om je te laten inloggen en om uren uit je agenda voor te stellen. Wij gebruiken ze niet voor advertenties, verkopen ze niet, gebruiken ze niet om AI-modellen te trainen en geven ze niet aan anderen, behalve als dat nodig is om deze functies te leveren, om de dienst veilig te houden of als de wet het vereist. Niemand bij Bold Innovations BV leest ze, tenzij je ons daarom vraagt voor ondersteuning, het nodig is voor de veiligheid of de wet het vereist.
- Ontkoppelen: vanaf je profiel ontkoppel je je agenda wanneer je wilt. Huygen trekt dan zijn toegang bij Google in en verwijdert zijn tokens, en onthoudt welke afspraken je hebt goedgekeurd of genegeerd. Google beëindigt de toegang van Huygen in zijn geheel, dus een volgende keer inloggen met Google vraagt opnieuw om je toestemming. Microsoft laat apps je toestemming niet intrekken, dus Huygen verwijdert zijn tokens en jij verwijdert Huygen zelf uit je Microsoft-account, op account.live.com/consent/Manage voor een persoonlijk account of myapps.microsoft.com voor een werkaccount. Je kunt de toegang van Huygen bij Google ook zelf intrekken, op myaccount.google.com/permissions. Verwijder je je account, dan verwijdert Huygen al zijn tokens, welke afspraken je hebt goedgekeurd of genegeerd en de projecten en taken die voor voorstellen zijn onthouden, en vraagt het Google zijn toegang in te trekken. Is Google op dat moment niet bereikbaar, dan eindigt de toegang toch omdat Huygen de tokens niet meer heeft, en kun je Huygen verwijderen op myaccount.google.com/permissions.

## Agendalinks

Op je profiel kun je de link van een agenda toevoegen, bijvoorbeeld van een openbare iCloud-agenda, zodat Huygen er uren uit voorstelt. Dat is optioneel. Iedereen die zo'n link heeft, kan die agenda lezen, dus wij behandelen hem als een geheim.

- Wat er bewaard wordt: Huygen bewaart de link, de naam van de agenda, wanneer je hem toevoegde en, als hij de agenda niet meer geeft, sinds wanneer de link niet meer werkt. Nadat je een link hebt toegevoegd, toont Huygen alleen de naam, de host en de laatste 4 tekens. Niemand anders in je workspace ziet je links, ook de eigenaren en beheerders niet.
- Wat er gelezen wordt: onze server leest de agenda één keer als je de link toevoegt, en daarna als je de urenpagina opent, of via de API of een agent om voorstellen vraagt. Een voorstel goedkeuren of negeren leest de agenda ook opnieuw als wat gelezen was ouder is dan 5 minuten. Een link geeft altijd de hele agenda, met alles wat je agendadienst erin zet, zoals beschrijvingen en de genodigden. Daarvan gebruikt Huygen alleen de afspraken van die dag en de 7 dagen ervoor: hun titel, begin en einde, of ze de hele dag duren, of ze terugkeren, en of ze zijn geannuleerd of als vrij gemarkeerd. Het gebruikt ze alleen om je voorgestelde uren te tonen. Niemand anders in je workspace ziet ze. De dienst achter de link ziet dat onze server om de agenda vraagt; Huygen stuurt je naam en je e-mailadres niet mee.
- Wat er niet bewaard wordt: Huygen bewaart de afspraken uit de agenda niet. Wat het heeft gelezen blijft hooguit 5 minuten in het geheugen van onze server, alleen om jou te antwoorden. Het wordt niet naar de database of naar schijf geschreven, en het is weg zodra je de link of je account verwijdert.
- Wat er over voorstellen bewaard wordt: de identificaties van de afspraken die je hebt goedgekeurd of genegeerd, zodat ze niet opnieuw worden voorgesteld. Per workspace bewaart Huygen ook welk project en welke taak je koos voor een terugkerende afspraak of voor een titel, om die opnieuw te kunnen voorstellen: de afspraak met haar identificatie, de titel alleen als hash. Een afspraak die je goedkeurt wordt een gewoon uur, met de titel van de afspraak als notitie, tenzij je die verandert.
- Beëindigen: verwijder je een link op je profiel, dan verwijdert Huygen hem en stopt het direct met het lezen van de agenda. Wat je over voorstellen hebt beslist, blijft bewaard. Je account verwijderen verwijdert je links, welke afspraken je hebt goedgekeurd of genegeerd en de projecten en taken die voor voorstellen zijn onthouden. De link zelf blijft werken voor iedereen die hem heeft, totdat je het delen uitzet bij je agendadienst.

## Inloggen met GitHub

Je kunt je aanmelden en inloggen met een GitHub-account. Huygen vraagt GitHub alleen om je naam, de e-mailadressen van je account en of GitHub ze heeft geverifieerd, en de identificatie van je account. Het bewaart de identificatie en de tokens die GitHub geeft bij je account, om je te laten inloggen, en gebruikt het adres dat GitHub heeft geverifieerd als adres van een nieuw account bij Huygen. Bij inloggen met GitHub leest Huygen niets van wat je bij GitHub doet: ook je repository's, commits en issues niet. GitHub ontkoppelen op je profiel verwijdert de identificatie en de tokens; Huygen verwijderen uit je GitHub-account doe je zelf, op github.com/settings/apps/authorizations.

Vanaf je profiel kun je GitHub ook koppelen voor voorgestelde uren. Dat is een aparte stap met eigen tokens. Huygen bewaart dan de identificatie van het GitHub-account en die tokens, en vraagt GitHub op welke accounts en organisaties zijn app voor jou is geïnstalleerd, om je die lijst op je profiel te tonen. De lijst wordt niet bewaard.

- Wat er gelezen wordt: als je de urenpagina opent, of via de API om voorstellen vraagt, leest Huygen met die tokens wat je zelf bij GitHub deed op die dag en de 7 dagen ervoor: commits die je schreef, pull requests die je opende, mergede of sloot, reviews en reacties die je schreef, en issues die je opende of sloot. Van elk gebruikt het de tijd, de repository, de titel van de pull request of het issue of het bericht van de commit, de link, en of een coding agent als medeauteur is genoemd. Commits die met een coding agent zijn gemaakt, tellen niet als je eigen werk: Huygen stelt er geen uren uit voor, en toont ze alleen onder een voorstel uit dezelfde repository als ze binnen de tijd ervan vallen. Meldt een machine van jou sessies van agents, dan vergelijkt Huygen de tijd en de repository met die sessies: wat in een repository gebeurde terwijl een agent daar werkte, wordt niet als je eigen werk voorgesteld en staat bij de sessie. Om die te vinden doorzoekt Huygen je recente gebeurtenissen en de pull requests en issues waar je bij betrokken was; wat anderen daar deden komt langs en wordt weggelaten. Commits buiten een pull request kunnen ontbreken, omdat GitHub alleen je laatste 300 gebeurtenissen geeft, van hooguit 30 dagen. De tekst van reacties en reviews en de inhoud van bestanden leest het niet. Huygen gebruikt dit alleen om je voorgestelde uren te tonen. Niemand anders in je workspace ziet het, ook de eigenaren en beheerders niet.
- Wat er niet bewaard wordt: Huygen bewaart je activiteit niet, dus geen commits, titels, berichten of links. Wat het heeft gelezen blijft hooguit 5 minuten in het geheugen van onze server, alleen om jou te antwoorden, zodat GitHub niet opnieuw gevraagd hoeft te worden als je een voorstel goedkeurt of negeert. Het wordt niet naar de database of naar schijf geschreven, en het is weg zodra je GitHub ontkoppelt of je account verwijdert.
- Wat er wel bewaard wordt: welke momenten je hebt goedgekeurd of genegeerd, alleen als hash, zodat ze niet opnieuw worden voorgesteld, en per workspace naar welk project een repository gaat, of dat die nooit wordt voorgesteld, met de naam van de repository. Een voorstel dat je goedkeurt wordt een gewoon uur, met de titels van de eerste twee pull requests of issues als notitie, tenzij je die verandert.

GitHub ontkoppelen verwijdert de identificatie en de tokens en vraagt GitHub ze in te trekken, en Huygen onthoudt wat je over voorstellen hebt beslist. Je account verwijderen doet hetzelfde, ook voor de tokens van het inloggen, en verwijdert ook wat je hebt beslist.

## Linear koppelen

Vanaf je profiel kun je Linear koppelen voor voorgestelde uren. Linear vraagt je Huygen leestoegang te geven, voor één workspace bij Linear. Huygen vraagt Linear dan om de identificatie en de naam van je account daar, en bewaart de identificatie en de tokens die Linear geeft. Je kunt niet inloggen met Linear, en Huygen verandert niets in Linear.

- Wat er gelezen wordt: als je de urenpagina opent, of via de API om voorstellen vraagt, leest Huygen met die tokens wat je zelf bij Linear deed op die dag en de 7 dagen ervoor: issues die je aanmaakte, reacties die je schreef en statuswijzigingen die je deed. Van elk gebruikt het de tijd, de titel en de link van het issue, en de namen van het project en het team ervan. Om die te vinden doorzoekt Huygen de geschiedenis van issues waar je bij betrokken was; wat anderen daar deden komt langs en wordt weggelaten. De tekst van reacties en de beschrijving van issues leest het niet. Huygen gebruikt dit alleen om je voorgestelde uren te tonen. Niemand anders in je workspace ziet het, ook de eigenaren en beheerders niet.
- Wat er niet bewaard wordt: Huygen bewaart je activiteit niet, dus geen issues, titels, reacties of links. Wat het heeft gelezen blijft hooguit 5 minuten in het geheugen van onze server, alleen om jou te antwoorden, zodat Linear niet opnieuw gevraagd hoeft te worden als je een voorstel goedkeurt of negeert. Het wordt niet naar de database of naar schijf geschreven, en het is weg zodra je Linear ontkoppelt of je account verwijdert.
- Wat er wel bewaard wordt: welke momenten je hebt goedgekeurd of genegeerd, alleen als hash, zodat ze niet opnieuw worden voorgesteld, en per workspace naar welk project een project of team bij Linear gaat, of dat het nooit wordt voorgesteld, met de naam ervan. Een voorstel dat je goedkeurt wordt een gewoon uur, met de titels van de eerste twee issues als notitie, tenzij je die verandert.

Linear ontkoppelen verwijdert de identificatie en de tokens en vraagt Linear ze in te trekken, en Huygen onthoudt wat je over voorstellen hebt beslist. Je account verwijderen doet hetzelfde, en verwijdert ook wat je hebt beslist. Is Linear op dat moment niet bereikbaar, dan eindigt de toegang toch, omdat Huygen de tokens niet meer heeft, en kun je Huygen zelf verwijderen in je instellingen bij Linear.

## Sessies van agents

Je kunt in Claude Code een plugin installeren die Huygen laat weten wanneer een coding agent voor je werkte. Dat is optioneel: Huygen ontvangt niets totdat je op je profiel een machine toevoegt en haar token op die machine in de plugin zet.

- Wat de plugin stuurt: de naam van de agent, de identificatie van de sessie, wat er gebeurde (de sessie begon, er werd een prompt gestuurd, de agent stopte, is nog aan het werk, of de sessie eindigde), het tijdstip, de repository met haar eigenaar en, buiten GitHub, haar host, en de branch. In een map zonder externe repository stuurt de plugin de naam van de map in plaats van een repository.
- Wat de plugin nooit stuurt: de tekst van je prompts, de antwoorden van de agent, code, de namen van bestanden, de opdrachten die de agent uitvoerde of het pad van de map.
- Wat wordt opgeslagen: deze meldingen, en per machine haar naam, of je de prompts daar zelf typt, wanneer je haar toevoegde, wanneer zij het laatst iets meldde en wanneer je haar introk. Van het token bewaren wij alleen een hash. Wij gebruiken dit om je te laten zien hoe lang agents werkten en om uren voor te stellen. Niemand anders in je workspace ziet je machines of je sessies, ook de eigenaren en admins niet.
- Wat er over voorstellen bewaard wordt: welke prompts je hebt goedgekeurd of genegeerd, alleen als hash, zodat ze niet opnieuw worden voorgesteld, en per workspace naar welk project een repository of map gaat, of dat die nooit wordt voorgesteld, met de naam ervan. Een voorstel dat je goedkeurt wordt een gewoon uur. Rust het alleen op prompts, dan zijn de namen van de eerste twee branches de notitie, tenzij je die verandert.
- Hoe lang: sessies blijven bewaard totdat je ze of je account verwijdert. Een machine intrekken verwijdert haar token, zodat zij niets meer kan melden, en bewaart wat zij meldde. Je account verwijderen verwijdert je machines en alles wat zij meldden.

## Hoe lang wij ze bewaren

Wij bewaren je gegevens zolang je een account of een workspace hebt. Elke nacht maken we een back-up van de database, en elke back-up bewaren we 30 dagen. Verwijder je een workspace of je account, dan gaan de gegevens direct uit de database en binnen 30 dagen uit de back-ups, als de laatste back-up waarin ze staan verloopt.

## Je gegevens verwijderen

- Om een workspace met al zijn klanten, projecten, uren en facturen te verwijderen, opent de eigenaar Settings en kiest hij ervoor de workspace te verwijderen, met de naam van de workspace als bevestiging.
- Om je account te verwijderen, open je je profiel en kies je ervoor het account te verwijderen, met je e-mailadres als bevestiging. Workspaces waarvan je de enige eigenaar en het enige lid bent, gaan mee; heeft een workspace van jou andere leden, draag dan eerst het eigendom over of verwijder de workspace.

Verwijderen kan niet ongedaan worden gemaakt. De wet kan je verplichten je facturen jarenlang te bewaren, dus download ze voordat je een workspace verwijdert.

## Je rechten

Je hebt het recht je persoonsgegevens in te zien, te verbeteren en te laten verwijderen, ze in een gangbaar formaat te ontvangen, bezwaar te maken tegen de verwerking en die te laten beperken. Het meeste daarvan doe je zelf in Huygen. Voor al het andere neem je contact op met Bold Innovations BV via boldinnovations.io. Je hebt ook het recht een klacht in te dienen bij de Autoriteit Persoonsgegevens.

## Wijzigingen

Wij kunnen deze verklaring wijzigen, bijvoorbeeld als we een dienst toevoegen die gegevens verwerkt. Elke wijziging publiceren we op deze pagina, en een wijziging die voor jou van belang is melden we vooraf per e-mail.
