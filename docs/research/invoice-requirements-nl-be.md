# Invoice requirements for B2B invoices: Netherlands and Belgium

Researched 2026-12-09 for Huygen's invoice finalisation, numbering, credit notes, VAT per client, languages and currencies.

**How to read this.** Each claim cites a numbered source (list at the bottom). "**Unverified**" means no primary source confirmed it. Belgian primary law (the VAT Code and Royal Decree no. 1, "KB nr. 1") could not be read directly: finance.belgium.be served a CAPTCHA to automated access and Justel returned no text. Belgian points therefore rest on the EU Directive, which Belgium must transpose, and on the official Belgian e-invoicing site einvoice.belgium.be (run by the federal administration BOSA together with FPS Finance). Where a Belgian point comes from a secondary source, it is marked as such.

## 0. Legal frame

- Directive 2006/112/EC sets the EU rules for invoices (Art. 217 to 240). Its Art. 226 is an exhaustive list: "only the following details are required for VAT purposes" [1]. For simplified invoices, Member States "may not require details on invoices other than those referred to in Articles 226, 227 and 230" (Art. 226b) [1].
- Which country's invoicing rules apply: normally those of the country where the supply is taxed. When the customer reverse-charges, or when the supply is outside the EU, the supplier's own country's rules apply instead (Art. 219a(2)(a)) [1]. **Product consequence:** an NL user follows Dutch invoicing rules and a BE user follows Belgian rules, including on reverse-charge and non-EU invoices.
- NL transposition: Wet op de omzetbelasting 1968 (Wet OB), Art. 34c to 35c [2].

## 1. Mandatory content

### Netherlands (Art. 35a(1) Wet OB [2]; Belastingdienst [4])

1. Date of issue.
2. "een opeenvolgend nummer, met één of meer reeksen, waardoor de factuur eenduidig wordt geïdentificeerd" (a sequential number, in one or more series, that uniquely identifies the invoice).
3. The supplier's VAT identification number.
4. The customer's VAT identification number, **only** when the customer owes the VAT (reverse charge) or for intra-EU supplies of goods.
5. Full name and full address of the supplier and of the customer. Belastingdienst: use the legal name; a PO box is not sufficient [4].
6. Quantity and nature of the goods, or extent and nature of the services.
7. Date of supply or completion (or of the advance payment), if it differs from the issue date.
8. Taxable amount per rate or exemption; unit price excluding VAT; discounts not already included in the unit price.
9. VAT rate applied.
10. VAT amount payable.
11. Special mentions where applicable:
    - «factuur uitgereikt door afnemer» (self-billing)
    - any indication of an exemption
    - «btw verlegd» (reverse charge)
    - margin-scheme and travel-agent mentions
    - fiscal representative details
- **KvK number:** required if the business is registered with the KVK [4]. This comes from the trade register rules, not from the VAT Act.
- **Deadline:** issue the invoice by the 15th day of the month after the supply (Art. 34g) [2].

### Belgium

- **Directive Art. 226 baseline** (binding on BE) [1]:
  - date of issue
  - sequential number in one or more series
  - supplier's VAT number
  - customer's VAT number when the customer is liable for the VAT or receives an intra-EU supply of goods
  - full names and addresses of supplier and customer
  - quantity and nature of goods, or extent and nature of services
  - date of supply, if it differs from the issue date
  - taxable amount per rate or exemption, unit price and discounts
  - VAT rate
  - VAT amount
  - exemption reference; "Reverse charge"; self-billing and margin-scheme mentions
- **BE legal basis:** Art. 53 §2 of the VAT Code and Art. 5 of KB nr. 1. The exact Belgian wording could not be read from a primary source (**unverified**; secondary sources [17]).
- **Unverified (secondary [17]):**
  - Belgium also requires the customer's VAT number on domestic B2B invoices (an Art. 227 option).
  - Company-law mentions are required: enterprise number, legal form, registered office, and the RPR/RPM register with its court division.

## 2. Numbering

- **One unbroken sequence?** No single sequence is required. The law asks for a sequential number in "one or more series" that uniquely identifies the invoice [1][2].
  - Belastingdienst: "Elk factuurnummer mag maar 1 keer voorkomen" (each number may occur only once) [4].
  - Ondernemersplein: invoices that are numbered incorrectly must be repaired, otherwise the customer has no right to deduct the VAT [5].
- **Multiple series?** Yes. The Commission's explanatory notes: series "may include as well alphanumeric characters". The choice of series lies with the business, for example per branch, per type of supply or per customer [3].
- **Reset per year with a year prefix (2026-0001)?** No primary source addresses this explicitly. It follows from "one or more series" plus alphanumeric characters: each year prefix is its own series, and numbers stay unique because of the prefix. It is common practice and is described by KVK and accounting vendors, but **unverified** against Belastingdienst or FPS Finance text. Keep each series gap-free.
- **Continuing from a previous tool?** There is no explicit rule (**unverified**). Under the "one or more series" rule, a user can either continue the old series at the next number or start a new, distinct series (for example a new prefix). Either way, numbers must stay unique and the series must stay sequential and gap-free. **Product requirement:** a configurable start number and prefix per series, with duplicates rejected.

## 3. Credit notes and corrections

- **Status:** a document that amends the initial invoice and refers to it "specifically and unambiguously" is treated as an invoice (Directive Art. 219 [1]; NL Art. 34f Wet OB [2]). A credit note therefore needs its own unique sequential number.
- **Content:** a credit note may be a *simplified* invoice (Art. 220a(1)(b) [1]; NL Art. 34d(1)(b) [2]). Minimum content:
  - date of issue
  - supplier identity
  - type of goods or services
  - VAT amount, or the data needed to calculate it
  - "een specifieke en ondubbelzinnige verwijzing naar de oorspronkelijke factuur, met specifieke vermelding van de aangebrachte wijzigingen" (a specific, unambiguous reference to the original invoice and a specific statement of the changes) (NL Art. 35a(2)(e) [2]; Directive Art. 226b(e) [1]).
- **From 1 July 2030 (ViDA):** a corrective invoice must carry "the sequential number which identifies the corrected invoice" (new Art. 226(16)) [6].
- **Same series as invoices?** The law is silent. "One or more series" allows either a shared series or a separate credit-note series (**unverified**: no explicit primary statement).
  - Secondary BE source: a BE credit note should say «Note de crédit» and reference the original invoice [17].
  - On Peppol, invoices and credit notes are separate document types. Credit and debit notes also go through Peppol [13].
- **Can a finalised invoice be edited?** In effect, no. The "integrity of the content" (the required content "has not been altered") must be ensured from issue until the end of the retention period (Directive Art. 233 [1]; NL Art. 35b(2)-(3) [2]). The legal route for changes is an amending document or credit note (Art. 219 / 34f).
- **VAT effect:** price reductions and cancellations after supply reduce the taxable amount (Directive Art. 90 [1]; NL Art. 29 Wet OB [2]).
- **Product consequence:** make finalised invoices immutable; corrections only via a credit note (plus a new invoice where needed) that references the original number.

## 4. Reverse charge, exempt and non-EU

- **Intra-EU B2B services (general rule):**
  - Place of supply is where the business customer is established (Art. 44), and the customer owes the VAT (Art. 196) [1].
  - The invoice carries no VAT and must show the customer's VAT number (Art. 226(4)) and the mention "Reverse charge" (Art. 226(11a)) [1].
  - Deadline: by the 15th of the following month (Art. 222) [1]. **From 1 July 2030 this becomes 10 days after the chargeable event** [6].
- **Wording:**
  - The Directive's mention is "Reverse charge" [1]. The Commission notes say that when a reverse-charged supply is also exempt, "Reverse charge" alone is sufficient [3].
  - **NL:** «btw verlegd» (Art. 35a(1)(m) [2]). Belastingdienst confirms "btw verlegd" plus the customer's VAT number [7]. Ondernemersplein: "Zet op de factuur 'btw verlegd'", verify the customer's VAT number in VIES, report the service in the VAT return and usually in the opgaaf ICP [8].
  - **BE:** einvoice.belgium.be FAQ Q27 treats an invoice as acceptable when it states "reverse-charging of VAT" or "reverse charge". The BE domestic reverse charge (KB nr. 1, Art. 20 §3) needs additional "detailed information" [13]. The exact statutory Belgian formula (e.g. «Autoliquidation» / «Verlegging van heffing» and the Art. 20 contestation clause) is **unverified** (secondary [17]).
  - On Peppol, these "extended VAT clauses" go in invoice-level and line-level notes [13].
- **Domestic reverse charge** (e.g. NL subcontracting in construction, BE construction works under Art. 20 KB nr. 1): same NL mention «btw verlegd» plus the customer's VAT number [2][7]. It is rarely relevant for time-billing consultancy, but Huygen should model "VAT treatment" per invoice line or client rather than as a bare rate.
- **Is the customer's VAT number mandatory?** Yes, whenever the customer is liable for the VAT (Art. 226(4) [1]; NL Art. 35a(1)(d) [2]).
- **B2B services to customers outside the EU:**
  - The service is taxed outside the EU (Art. 44). Invoicing follows the supplier's own country's rules (Art. 219a(2)(a)(ii)) [1].
  - NL (Ondernemersplein): "U zet geen btw op de factuur" (no VAT on the invoice), and you do not report the service in the Dutch VAT return [8].
  - The Belastingdienst gives no prescribed wording for this case. A mention such as "VAT: not applicable - place of supply outside the EU (Art. 44 VAT Directive)" is common practice but **unverified** as a legal requirement. Do not label this "0%": the 0% rate is for exports of goods [9].
  - BE wording: **unverified**.
- **Small-business exemption (KOR / BE franchise):** if the supplier is exempt, the invoice needs an exemption reference (Art. 226(11)) [1]. Belastingdienst has a separate page for the KOR (link in [10], content not checked).

## 5. Foreign currencies

- **Any currency is allowed** for the invoice amounts, "provided that the amount of VAT payable or to be adjusted is expressed in the national currency", i.e. EUR (Directive Art. 230 [1]).
  - NL Art. 35a(4): "Op een factuur kunnen bedragen in willekeurig welke munteenheid voorkomen, mits het te betalen of te herziene bedrag van de belasting is uitgedrukt in euro's" [2].
  - BE FAQ Q13: "Yes, but the total amount of VAT must be stated in the national currency" [13].
- **Exchange rate** (Art. 91(2) [1]): either the latest selling rate on the most representative national exchange market at the time VAT becomes chargeable, or the "latest exchange rate published by the European Central Bank at the time the tax becomes chargeable". Member States must accept the ECB option and may require a one-time notification [1][3].
  - The invoice may **not** be required to state the rate or method used [3]. Showing it is still allowed and useful.
- **Which date:** the moment VAT becomes chargeable.
  - **NL domestic:** when the invoice is issued, or the 15th of the next month at the latest if it is issued late. If payment is received earlier, VAT becomes chargeable at payment (Art. 13 Wet OB [2]).
  - **NL reverse-charge services:** when the service is performed (Art. 13(1)(a) [2]).
  - **BE chargeability rules:** **unverified**.
  - **Practical rule for Huygen:** store the ECB rate of the issue date (or of the last published day before it) on the finalised invoice, and show the VAT total in EUR.
- **Reverse-charge invoices:** they show no VAT payable, so Art. 230 arguably requires no EUR VAT figure (interpretation, **unverified**).

## 6. Language

- **EU:** "The VAT legislation does not prescribe the use of any language". Member States may require translation only for control purposes in specific cases, never as a general requirement (Art. 248a [1]; explanatory notes [3]).
- **NL:** English is fine. The inspector "kan … een vertaling in het Nederlands eisen" (may require a Dutch translation) when needed for control (Art. 35a(5) Wet OB [2]).
- **BE: VAT law is language-neutral, but regional language laws apply to businesses based in Belgium:**
  - **Flanders:** legally required documents, including "de wettelijk verplichte onderdelen van een factuur" (the legally required parts of an invoice), must be in Dutch. The decree allows "een bijkomende rechtsgeldige versie in een Europese taal" (an additional legally valid version in a European language) in certain cases. If versions differ, the Dutch version prevails [14].
    - This regime was amended after CJEU C-15/15 *New Valmar*: Art. 35 TFEU precludes requiring cross-border invoices "exclusively in the official language" on pain of nullity [15].
    - The exact conditions of the Flemish exception (parties understand the language, customer in another EEA state) are **unverified** (secondary).
  - **Brussels:** Dutch or French, at the company's choice [14].
  - **Wallonia (French) and the German-speaking area:** **unverified**.
  - **Product consequence:** a Flemish user needs a Dutch invoice. A second language can be added, but Dutch must be the authoritative version.
- **Peppol:** multilingual invoices are not in the EN 16931 core (FAQ Q19 [13]).

## 7. Rounding

- **EU:** no harmonised rule. Each Member State determines "the level at which the rounding … may or must occur" (CJEU C-302/07 *Wetherspoon* [16]).
- **NL** (Belastingdienst [11]):
  - Use arithmetic rounding to whole cents: below 5 rounds down, 5 or higher rounds up (€20.124 → €20.12, €20.125 → €20.13).
  - Choose **either** rounding per line ("per geleverd goed of verrichte prestatie") **or** rounding of the total. "U mag niet beide methodes naast elkaar gebruiken" (you may not use both side by side), and you must apply the choice consistently.
- **BE:** **unverified**.
- **Product consequence:** offer one rounding mode per organisation, fixed once invoices exist. Rounding the total per rate is the simplest choice that is compatible with both countries. Peppol/EN 16931 also computes VAT per rate category.

## 8. Retention and immutability

- **NL:**
  - Invoices: 7 years (10 years for immovable property and for OSS supplies) [10][5].
  - Store each invoice "in de vorm waarin u ze hebt verstuurd of ontvangen" (in the form in which it was sent or received). Digital invoices are stored digitally, not printed [10].
  - Integrity and legibility must be guaranteed until the end of the retention period, and the data that guarantee authenticity and integrity must also be stored (Art. 35b(2), 35c(3) Wet OB [2]).
- **BE:**
  - Invoices: 7 years from 1 January of the year after issue; longer (15 or 25 years) for some immovable-property cases (einvoice.belgium.be [12]).
  - The 2022 extension to 10 years was reversed. The 7-year period applies to VAT chargeable from 1 January 2023 (RSM, secondary [18]; amending law **unverified**).
  - Keeping the original structured (XML) invoice is "strongly recommended". Conversion to another format brings "a significantly heavier burden of proof" [12].
- **EU:** Member States may require storage "in the original form in which they were sent" (Art. 247(2) [1]).
- **Product consequence:** store the issued PDF (and later the UBL/XML) byte-for-byte with a hash. Never regenerate a finalised invoice from live data, because template, client or VAT changes would alter it.

## 9. E-invoicing

### Belgium: mandatory since 1 January 2026

- **Scope:** structured e-invoicing is mandatory "for transactions between Belgian enterprises liable to VAT" [13][19]. It also applies to businesses using the small-business exemption scheme [13].
  - **Not covered:** "VAT-registered persons not established in Belgium without a permanent establishment" [13]. An NL seller without a BE establishment invoicing a BE customer is therefore **not** obliged. Cross-border and B2C invoices fall outside the domestic mandate.
  - Businesses that serve only consumers must still be able to *receive* structured invoices [19].
- **Format and network:**
  - Delivered via Peppol; a PDF by e-mail "will no longer be enough" [19].
  - A PDF attachment is optional, and the recipient cannot reject an invoice for lacking one (FAQ Q12) [13].
  - Secondary [20]: EN 16931-compliant, with Peppol BIS (UBL) as the default under new Art. 13ter KB nr. 1. Other formats are allowed only by agreement between the parties.
- **Tolerance period:** no penalties for offences linked to the new obligation during "the first three months of 2026", only if the business "can demonstrate that it has taken steps in a timely and reasonable manner". There is no general postponement [21].
  - Secondary [20][22]: the tolerance was not extended, and full enforcement applies from 1 April 2026.
- **Penalties** (secondary [20], Royal Decree no. 44): EUR 1,500, then 3,000, then 5,000 for repeated infringements.
- **Credit notes:** they also go through Peppol. A 2026 credit note for a 2025 non-structured invoice may still be a PDF if the customer accepts it (FAQ Q5, Q23) [13].
- **Next:** domestic e-reporting is planned for 2028 (coalition agreement, not yet law). Intra-EU reporting under ViDA applies by 1 July 2030 [23].

### Netherlands: announced, not yet law

- On 2026-09-11 the cabinet decided on mandatory B2B e-invoicing [24]:
  - domestic B2B e-invoicing from **1 July 2030**
  - domestic digital reporting from **1 July 2031**
  - intra-EU per-transaction reporting from **July 2030**
  - KOR businesses (turnover ≤ €20,000) exempt
  - the draft bill goes to internet consultation in autumn 2026 and is to be submitted to the Tweede Kamer before summer 2027
- Ondernemersplein lists "E-factuur verplicht bij transactie tussen ondernemers" from 1 July 2030 [5].
- Until then, a PDF invoice requires the customer's consent (Art. 35b(1) Wet OB [2]). Invoices to the central government (Rijksoverheid) must already be e-invoices [5].
- The NL format is not specified by the cabinet [24]. One secondary report says the Tweede Kamer already adopted a bill on 2026-09-17; this conflicts with the official timeline and is **unverified**.

### EU (ViDA, Directive (EU) 2025/516, applies from 1 July 2030) [6]

- E-invoices become the default and must follow EN 16931 (new Art. 218).
- Intra-EU reverse-charge invoices must be issued within 10 days (Art. 222).
- New mandatory invoice fields:
  - the sequential number of the corrected invoice on corrective invoices (Art. 226(16))
  - the supplier's bank account or payment identifier (Art. 226(17))
- Since 14 April 2025, Member States may impose domestic e-invoicing without the recipient's consent (Art. 218 second para., Art. 232) [1].

## Sources

Primary unless marked secondary.

1. Directive 2006/112/EC, consolidated 2025-04-14 (Art. 44, 90, 91, 196, 217 to 240, 244 to 249). https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02006L0112-20250414
2. Wet op de omzetbelasting 1968, version in force 2026-01-01 (Art. 13, 29, 34c to 35c). https://wetten.overheid.nl/BWBR0002629/2026-01-01 (text read from the official BWB XML: https://repository.officiele-overheidspublicaties.nl/bwb/BWBR0002629/2026-01-01_0/xml/BWBR0002629_2026-01-01_0.xml)
3. European Commission, Explanatory notes on VAT invoicing rules (Directive 2010/45/EU). https://taxation-customs.ec.europa.eu/system/files/2016-09/explanatory_notes_en.pdf
4. Belastingdienst, Factuureisen. https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/administratie_bijhouden/facturen_maken/factuureisen/
5. Ondernemersplein (KVK/government), Facturen maken en versturen. https://ondernemersplein.overheid.nl/wetten-en-regels/facturen-maken-en-versturen/
6. Directive (EU) 2025/516 (ViDA), Art. 5 and Art. 6. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32025L0516
7. Belastingdienst, U maakt gebruik van de verleggingsregeling. https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/administratie_bijhouden/facturen_maken/factuureisen/aangepaste_regels_facturen/u_maakt_gebruik_van_de_verleggingsregeling
8. Ondernemersplein, Btw bij diensten in het buitenland. https://ondernemersplein.overheid.nl/btw-bij-diensten-in-het-buitenland/
9. Belastingdienst, Btw berekenen als u zakendoet buiten de EU. https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/zakendoen_met_het_buitenland/zakendoen_buiten_de_eu/btw_berekenen/btw_berekenen_als_u_zakendoet_buiten_de_eu
10. Belastingdienst, Facturen bewaren. https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/administratie_bijhouden/facturen_maken/uw_facturen_bewaren (KOR page: …/aangepaste_regels_facturen/u_maakt_gebruik_van_de_kleineondernemersregeling)
11. Belastingdienst, Btw-bedrag afronden. https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/administratie_bijhouden/facturen_maken/btw-bedrag_afronden
12. einvoice.belgium.be, How do I keep invoices received via electronic invoicing? https://einvoice.belgium.be/en/article/how-do-i-keep-invoices-received-electronic-invoicing
13. einvoice.belgium.be FAQ, B2B general and specific questions. https://einvoice.belgium.be/en/FAQ/general-questions-b2b and https://einvoice.belgium.be/en/FAQ/specific-questions-about-e-invoicing
14. Vlaamse overheid, Taalwetwijzer: taalgebruik in het bedrijfsleven. https://www.vlaanderen.be/uw-overheid/over-vlaanderen/taalwetwijzer/taalgebruik-in-het-bedrijfsleven
15. CJEU C-15/15 *New Valmar*, 21 June 2016. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:62015CJ0015
16. CJEU C-302/07 *J D Wetherspoon*. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:62007CJ0302
17. *Secondary:* Forum for the Future / OECCBB blog, mentions obligatoires (BE). https://blog.forumforthefuture.be/fr/article/encodage-automatique-des-factures-mentions-obligatoires-a-verifier/30681
18. *Secondary:* RSM Belgium, Update over de bewaartermijnen van btw-documenten. https://www.rsm.global/belgium/nl/insights/update-over-de-bewaartermijnen-van-btw-documenten-en-verjaringstermijnen
19. einvoice.belgium.be, Structured electronic invoices between companies are compulsory from 2026. https://einvoice.belgium.be/en/article/structured-electronic-invoices-between-companies-are-compulsory-2026
20. *Secondary:* Loyens & Loeff, E-invoicing in Belgium as from 1 January 2026: key provisions of the Royal Decree. https://www.loyensloeff.com/insights/news--events/news/e-invoicing-in-belgium-as-from-1-january-2026-key-provisions-of-the-long-awaited-royal-decree/
21. einvoice.belgium.be, Period of tolerance during the first three months of 2026. https://einvoice.belgium.be/en/news/period-tolerance-during-first-three-months-2026 (FPS Finance original, CAPTCHA-blocked: https://finance.belgium.be/en/news/e-invoicing-tolerance)
22. *Secondary:* Deloitte Belgium, End of the grace period. https://www.deloitte.com/be/en/services/tax/blogs/e-invoicing-in-belgium-end-of-the-grace-period-and-full-enforcement-of-the-mandate-now-in-effect.html
23. einvoice.belgium.be FAQ, E-reporting. https://einvoice.belgium.be/en/FAQ/general-questions-about-e-reporting
24. Rijksoverheid, Kabinet kiest voor invoering e-facturatie en rapportage voor bedrijven (2026-09-11). https://www.rijksoverheid.nl/actueel/nieuws/2026/09/11/kabinet-kiest-voor-invoering-e-facturatie-en-rapportage-voor-bedrijven
