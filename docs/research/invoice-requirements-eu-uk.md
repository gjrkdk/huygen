# Invoice requirements for B2B service invoices: EU and UK

Researched 2026-12-10 for Huygen's international rollout: a generic tax model (tax name plus rate per invoice line), with EU VAT rules built in for workspaces established in the EU and other countries (starting with the UK) added on demand.

**How to read this.** Same conventions as [invoice-requirements-nl-be.md](invoice-requirements-nl-be.md) ("the NL/BE doc"), which this document does not repeat. Each claim cites a numbered source (list at the bottom). "**Unverified**" means no primary source confirmed it; "secondary" means only a law firm, Big Four or vendor source confirmed it. EUR-Lex blocks automated access, so Directive text comes from the consolidated text (14 April 2025) already read for the NL/BE doc, and Implementing Regulation 282/2011 was read via the EU Publications Office (Cellar) [2].

## 1. Mandatory content (EU)

- **Exhaustive EU list.** Art. 226 lists "only the following details" required for VAT purposes [1]. The full list and the NL/BE wording are in the NL/BE doc, section 1. For an hourly-billing service business the relevant points are:
  - date of issue; sequential number in one or more series
  - supplier's VAT number; customer's VAT number when the customer owes the VAT (reverse charge)
  - full name and address of supplier and customer
  - extent and nature of the services; date of supply if it differs from the issue date
  - taxable amount per rate or exemption, unit price excluding VAT, discounts
  - VAT rate and VAT amount payable
  - mentions where applicable: "Reverse charge" (11a), an exemption reference (11), "Self-billing" (10a), "Cash accounting" (7a)
- **What member states may add.** Art. 227: the customer's VAT number on domestic invoices. Art. 239 and 240: a national tax reference number where a state does not issue VAT numbers to everyone [1]. Art. 229: states "shall not require invoices to be signed" [1]. Everything else a state adds (company register number, share capital, payment terms, late-payment interest) comes from **commercial or company law, not VAT law**, so the Art. 226 "exhaustive" rule does not stop it.
- **Which state's rules apply.** The state where the supply is taxed. When the customer reverse-charges, or when the supply is outside the EU, the **supplier's own state** (Art. 219a(2)(a)) [1]. In practice a Huygen workspace only ever needs the invoicing rules of its own country, except for domestic supplies it makes in another state where it is VAT-registered.

### Notable national additions

Additions beyond Art. 226 for an established supplier invoicing domestically. Reverse-charge wording in the national language is listed where found; the EU wording "Reverse charge" is accepted under Art. 226(11a) [1].

| Country | Extra mandatory content | Customer tax number on domestic B2B | Status |
|---|---|---|---|
| DE | Steuernummer **or** USt-IdNr (§14(4) UStG). GmbH: legal form, seat, register court and number, all managing directors (§35a GmbHG); eK: §37a HGB. Kleinunternehmer: note that §19 UStG applies (§34a UStDV) | No | Verified [28]; that invoices count as business letters: secondary |
| FR | SIREN, legal form, share capital, "EI" for sole traders; purchase order number if any; due date; early-payment terms or "Escompte pour paiement anticipé : néant"; late-payment penalty rate; EUR 40 recovery fee (B2B); "Autoliquidation"; franchise: "TVA non applicable, art. 293 B du CGI" | From 1 Sep 2026: customer SIREN, operation category (goods, services, mixed), "option pour le paiement de la taxe d'après les débits"; from 1 Sep 2027: delivery address | Commercial mentions: secondary (official summary [29], Légifrance blocked). Reform fields: verified [30] |
| ES | «inversión del sujeto pasivo», «facturación por el destinatario», exemption reference (RD 1619/2012 art. 6) | **Yes**, when the supplier is established in ES and the supply is in ES (art. 6.1.d) | Verified [31] |
| IT | «inversione contabile», «non soggetta», «esente» annotations; EUR 2 stamp duty (bollo) on invoices over EUR 77.47 without VAT; forfettario wording citing L. 190/2014. Art. 21 DPR 633/1972 moves to art. 72 of the VAT consolidated act from 1 Jan 2027 | **Yes**: partita IVA, or codice fiscale for consumers | Verified [32][33] |
| BE | Enterprise number, legal form, registered office, RPR/RPM (NL/BE doc) | Yes (Art. 227 option) | **Unverified** (NL/BE doc) |
| NL | KvK number (NL/BE doc) | No | Verified (NL/BE doc) |
| IE | None beyond Art. 226 | No | Verified [34] |
| PL | "odwrotne obciążenie"; "mechanizm podzielonej płatności" when the total exceeds PLN 15,000 and covers Annex 15 items (missing it costs 30% extra tax); legal basis of any exemption, including the art. 113 small-business exemption (art. 106e) | **Yes**: buyer's NIP (art. 106e(1)(5)) | Verified [35] |
| SE | Mirrors Art. 226: "omvänd betalningsskyldighet", "självfakturering", exemption reference (ML 2023:200 ch. 17 §24) | No | Verified [36] |

**Pattern:** the additions are (a) a national company or tax identifier of the supplier, (b) the customer's tax number on domestic invoices (ES, IT, PL, BE), (c) payment-term mentions (FR), and (d) translated fixed phrases for reverse charge and exemptions.

## 2. Place of supply and VAT treatment (services)

Supplier established in EU member state A, selling general services (consulting, development, design, marketing) billed by the hour.

| Customer | Place of supply | VAT on invoice | Mandatory mentions | Customer VAT number on invoice |
|---|---|---|---|---|
| In A, business or consumer | A (Art. 44 / 45) | A's rate | none special | Not by Directive. Required on domestic invoices where A uses Art. 227 (see table above) |
| Business in member state B, valid VAT number | B (Art. 44) | None: customer owes it (Art. 196) | "Reverse charge" (Art. 226(11a)) | **Yes**, mandatory (Art. 226(4)) |
| Consumer (no VAT number) in member state B | A (Art. 45), with exceptions below | A's rate | none special | No |
| Business outside the EU | Outside the EU (Art. 44) | None | No EU-prescribed wording (see below) | Not required by EU law |
| Consumer outside the EU | Outside the EU for Art. 59 services; otherwise A (Art. 45) | None for Art. 59 services; A's rate otherwise | No EU-prescribed wording | No |

**Intra-EU B2B (row 2).**
- Invoicing follows A's rules (Art. 219a(2)(a)(i)) [1]. The invoice is due by the 15th day of the month after the supply (Art. 222), from 1 July 2030 within 10 days (NL/BE doc, section 4).
- A simplified invoice is **not allowed** in this case (Art. 220a(2)) [1].
- The supplier needs a VAT number even if it would otherwise not need one (Art. 214(1)(e)) [1], and reports the supply in the recapitulative statement (EC Sales List, Art. 262) [1].
- Art. 226a lets a supplier not established in B omit rate and VAT amount and show only the taxable amount [1].
- **How to qualify the customer as a business:** the supplier "may regard a customer established within the Community as a taxable person" when the customer has given its VAT number and the supplier "obtains confirmation of the validity of that identification number and of the associated name and address" (Reg. 282/2011 Art. 18(1)(a)) [2]. Without a VAT number, the supplier may treat the customer as a consumer (Art. 18(2)) [2]. A customer that has applied for a number can be treated as a business on other proof (Art. 18(1)(b)) [2].
- **VIES:** the Commission's VIES service returns valid or invalid for a number; the Commission "cannot accept responsibility for the accuracy" and advises to "keep track of your validation in case of tax control" [3]. The VIES web service (`checkVatApprox`) accepts the requester's own VAT number and then returns a `requestIdentifier` (consultation number) and, where the member state provides them, the trader's name and address [4]. Storing that identifier with the date is the evidence of the check. That some states do not return name and address is **unverified** against a primary source (the Your Europe page says VIES "will not supply the name and address", which conflicts with the web service fields) [3][4].

**Business outside the EU (row 4).**
- Invoicing follows A's rules (Art. 219a(2)(a)(ii)) [1]. Proof of business status: a tax-authority certificate, or "the VAT number, or a similar number attributed to the customer by the country of establishment ... or any other proof" (Reg. 282/2011 Art. 18(3)) [2].
- The Directive prescribes no wording. Art. 226(11) asks for an exemption reference only for exempt supplies; a supply outside the EU is not exempt but out of scope. Showing "Outside the scope of EU VAT (Art. 44 Directive 2006/112/EC)" is common practice, **unverified** as a requirement. EN 16931 has a code for it: category O with exemption code VATEX-EU-O "Not subject to VAT" [5][6].
- The customer's own country may tax the service (for example the UK reverse charge, section 6).

**B2C exceptions that matter for hour-billing services (rows 3 and 5).**
- **Art. 59 (consumers outside the EU):** taxed where the customer lives for, among others, "the services of consultants, engineers, consultancy firms, lawyers, accountants and other similar services, as well as data processing and the provision of information", advertising, IP licences and supply of staff [1]. Services not in the list (for example, arguably, some creative work) stay taxed in A. The classification is a judgement call; Huygen should let the user choose, not decide it.
- **Art. 59a (use and enjoyment):** a state may shift the place of supply into or out of the EU based on where the service is used [1]. National use differs (**unverified** per state).
- **Art. 47 (services connected with immovable property, e.g. architects, site supervision)** and **Art. 53/54 (events, admission, education given on site)**: taxed where the property is or the event takes place [1]. Rare for Huygen's users, but they would need VAT registration there.
- **Art. 58 (electronically supplied services to consumers):** taxed where the consumer lives, via OSS, above EUR 10,000 of cross-border sales (Art. 59c) [1]. Human-delivered work is **not** an electronically supplied service: the definition needs "minimal human intervention", and it excludes "services of professionals such as lawyers and financial consultants, who advise clients by e-mail" (Reg. 282/2011 Art. 7(1), 7(3)(i)) [2]. Selling templates, licences or a SaaS subscription to consumers would be in scope; Huygen's core use case is not.

## 3. Simplified invoices and currencies

### Simplified invoices

- Member states **must** allow a simplified invoice (Art. 226b content: date, supplier identity, type of service, VAT amount or data to compute it, reference for corrections) when [1]:
  - the invoice is at most EUR 100 (Art. 220a(1)(a));
  - it is a correcting document (credit note) (Art. 220a(1)(b));
  - the supplier uses the small-business exemption (Art. 220a(1)(c), since 2025).
- States **may** allow it up to EUR 400, or where business practice makes full invoices difficult (Art. 238) [1].
- **Never** for intra-EU reverse-charge supplies (Art. 220a(2), 238(3)) [1].
- **Product consequence:** Huygen issues full invoices always. A full invoice satisfies every simplified-invoice rule, and B2B customers need the customer details anyway.

### Currency

- **Any invoice currency** is allowed, "provided that the amount of VAT payable or to be adjusted is expressed in the national currency of the Member State" (Art. 230) [1]. See NL/BE doc, section 5.
- **Exchange rate** (Art. 91(2)) [1]: the state's market selling rate at the time VAT becomes chargeable, or, which every state "shall accept", "the latest exchange rate published by the European Central Bank". A state may require a one-time notification before using the ECB rate, but not a rate statement on the invoice [7].
- **Cross rates:** "Conversion between currencies other than the euro shall be made by using the euro exchange rate of each currency" (Art. 91(2)) [1]. Example: an SEK workspace invoicing in USD converts VAT as amount_USD / rate(EUR→USD) × rate(EUR→SEK), both ECB rates of the same day.
- **Non-euro member states (December 2026):** SEK, PLN, DKK, CZK, HUF, RON. **Bulgaria adopted the euro on 1 January 2026** at 1.95583 BGN per EUR [8], so BGN is no longer a national currency for new invoices.
- **ECB coverage:** the ECB publishes reference rates for 29 currencies, including all six above plus GBP, USD, CHF, NOK and others; BGN is no longer listed. Rates are updated "at around 16:00 CET every working day, except on TARGET closing days" and are "published for information purposes only" [9]. Invoices in a currency the ECB does not cover need the national market rate.
- **National rules on the conversion rate** (all accept the ECB rate, as Art. 91(2) requires):
  - **SE:** VAT also in SEK, or in EUR if the books are kept in EUR; latest rate on the most representative Swedish market or latest ECB rate (ML ch. 8 §21, ch. 17 §29). Verified [36].
  - **PL:** VAT amounts in PLN (art. 106e(11)); NBP average rate **of the last working day before** the tax point, or the ECB rate of the last day before it (art. 31a). Verified [35]. Note the "day before" rule.
  - **DK:** for invoices in a currency other than EUR, show the VAT in DKK or the DKK rate; in EUR, VAT may stay in EUR. ECB or customs rate allowed. Secondary [37].
  - **CZ:** VAT in CZK; ČNB market rate or ECB rate on the chargeability day. Secondary [38].
  - **HU:** VAT in HUF "even if everything else is in foreign currency"; default a domestic bank's selling rate, MNB rate if notified in advance, ECB rate also allowed (Áfa tv. §80, §80/A, §172). Verified [39].
  - **RO:** VAT in lei; BNR or ECB rate. Secondary [40].
  - Euro states also name a national source: ES Banco de España, IE Central Bank selling rate [31][34]. The ECB option still applies.
- **Product consequence:** default to the ECB rate of the last published day on or before the tax point. Store rate, source and date on the finalised invoice. PL users may want NBP; a per-workspace rate source covers that later.

## 4. Language

- **EU:** "The VAT legislation does not prescribe the use of any language". A state may require translation of specific invoices for control, but may "not impose a general requirement that invoices be translated" (Art. 248a [1]; explanatory notes [7]).
- **Under VAT law** no checked state requires its own language. Translation on request: DE (§87 AO) [41], ES (RD 1619/2012 art. 12.2) [31], IT (art. 72(3) consolidated act) [32], HU (§178: any living language, certified translation on audit) [39], UK (section 6). PL's VAT act has no language rule, and the Polish Language Act covers consumer trade and employment, not B2B [35][42].
- **Outside VAT law, three states require their language (plus Flanders, NL/BE doc):**
  - **FR:** loi Toubon art. 2: "dans les factures et quittances, l'emploi de la langue française est obligatoire" (quoted in an official ministerial answer [43]). Tax law accepts foreign-language invoices and may ask for a certified translation (BOFiP [44]). Whether art. 2 binds B2B invoices to foreign customers is disputed (secondary). Safe default: French, or bilingual.
  - **PT:** DL 238/86 art. 3: invoices "deverão ser redigidos em língua portuguesa", other-language versions allowed; the tax authority tolerates foreign-language invoices and asks for a translation when needed [45].
  - **SE:** Bokföringslagen ch. 1 §4: accounting records, including the business's own invoices, in Swedish, Danish, Norwegian or English; Skatteverket can allow others [46].
- **LT, LV:** VAT laws have no language rule [47]; their general language and accounting laws were not checked (**unverified**).
- **Product consequence:** the invoice language is a per-client choice; the authoritative version is a single language per invoice. A second language on the same document (as Flemish law allows) is a later feature.

## 5. Small business schemes (from 1 January 2025)

- **Thresholds:** a state may exempt established small businesses up to a national threshold of at most EUR 85,000 (Art. 284(1)) [1]. Since 2025 the exemption also works **cross-border**: a business with Union turnover up to EUR 100,000 can use another state's exemption below that state's threshold, after notifying its own state and receiving an identification number with the suffix **"EX"** (Art. 284(2)-(3)) [1].
- **Invoices:** states may release exempt small businesses from invoicing altogether (Art. 292d); where they do require invoices, a simplified invoice must be allowed (Art. 220a(1)(c)) [1][10]. The Commission lists the minimum content of such an invoice [10]:
  - date of issue
  - the EX number (cross-border scheme)
  - type of goods or services
  - amount of the supply
  - "a mention that the supply is VAT exempt under the SME scheme"
  - a reference to the original invoice when correcting
- **Domestic wording** is national: DE a note that §19 UStG applies, FR "TVA non applicable, art. 293 B du CGI", PL the legal basis (art. 113), IT the forfettario sentence (section 1 table). NL wording: **unverified** (NL/BE doc, section 4). EN 16931 has only a French code (VATEX-FR-FRANCHISE) [6].
- **The exemption only covers supplies taxed in the exempting state.** B2B services to a business in another state are taxed there and reverse-charged by the customer, whether or not the supplier is a small business [10]. The supplier then needs a VAT number (Art. 214(1)(e)) [1] and the invoice says "Reverse charge" like any other.
- **Product consequence:** "exempt small business" is a workspace-level status that changes the default domestic treatment (no VAT, exemption mention) but not the intra-EU B2B row.

## 6. United Kingdom

- **Full VAT invoice** (VAT Notice 700, 16.3.1 [11]): sequential number in one or more series; time of supply (tax point) and date of issue if different; supplier name, address and VAT number; customer name and address; a description; per line the quantity or extent, the VAT rate and the amount excluding VAT ("can be expressed in any currency"); gross total excluding VAT; rate of any cash discount; "the total amount of VAT chargeable - this must be expressed in sterling"; unit price (an hourly rate counts) [11].
- **Simplified invoice:** for supplies of £250 or less, if the customer agrees; shows supplier name, address and VAT number, tax point, description, and per VAT rate the VAT-inclusive total and rate [11]. **Modified invoice:** above £250, a full invoice showing VAT-inclusive instead of VAT-exclusive values [12].
- **Deadline:** "normally issue a VAT invoice within 30 days of the tax point" [11].
- **Mixed invoices:** zero-rated or exempt items must "show clearly that there's no VAT payable" with a separate total [11].
- **Currency:** VAT in sterling. Conversion at (a) the UK market selling rate at the time of supply, (b) HMRC's period rates (no advance notice; switching back needs HMRC agreement), or (c) another commercial rate approved in writing (Notice 700, 7.6, with force of law) [11]. The ECB rate is not a listed option.
- **Language:** "You may write your invoices in a language other than English", but must provide English translations of specific invoices within 30 days when HMRC asks (16.2.4) [11].
- **UK supplier to an EU business:** the B2B general rule puts the supply "where the customer belongs" (Notice 741A, 6.3); it is outside the scope of UK VAT (5.3) [13]. A VAT number lets the supplier presume business status; other commercial evidence also works (2.4, 6.3) [13]. HMRC prescribes no invoice wording (**unverified** that none exists elsewhere). The EU customer reverse-charges under its own law.
- **EU supplier to a UK business:** outside the EU (Art. 44), invoiced under the supplier's rules (section 2, row 4). The UK customer accounts for VAT under the reverse charge (Notice 741A, 5.6) [13].
- **UK B2C exports of services:** consultancy, advisory, data processing and similar services to non-business customers outside the UK are supplied where the customer belongs (741A, 12.2) [13], mirroring EU Art. 59.
- **Northern Ireland:** goods follow EU rules, VAT numbers use the prefix "XI" (Art. 215 [1]); services follow UK rules. Not relevant for service-only users beyond accepting XI numbers.
- **Registration threshold:** £90,000 taxable turnover over 12 months [14]. Below it, no VAT invoices.

## 7. E-invoicing mandates

Checked 2026-12-10. Almost every domestic mandate covers only suppliers **established** in that country, so a Huygen user sending a cross-border reverse-charge invoice is usually out of scope there. Its own country's mandate, and its customers' duty to receive, are what matter. Sources: national tax authorities and the Commission's eInvoicing country factsheets [16].

- **EU (ViDA, Directive (EU) 2025/516):** domestic mandates allowed without derogation since 14 April 2025; intra-EU B2B e-invoicing (EN 16931) and digital reporting from **1 July 2030**; existing domestic real-time systems aligned by **1 January 2035** [17]. Details in the NL/BE doc, section 9.
- **BE:** domestic B2B via Peppol since **1 January 2026**; e-reporting planned 2028; suppliers only VAT-registered in BE are out of scope (NL/BE doc) [16].
- **NL:** domestic B2B announced for **1 July 2030**, not yet law (NL/BE doc).
- **DE:** all domestic businesses must **receive** e-invoices since **1 January 2025**; **issue** from **1 January 2027** if prior-year turnover exceeds EUR 800,000, all others from **1 January 2028**; EN 16931 (XRechnung, ZUGFeRD 2.0.1 or later), no platform; Kleinunternehmer and invoices up to EUR 250 exempt [18].
- **FR:** all established businesses must **receive** since **1 September 2026**; large and mid-size businesses **issue** since then, SMEs and micro-businesses from **1 September 2027**; through an approved platform (plateforme agréée), plus e-reporting of B2C and cross-border data on the same calendar [19]. Formats (Factur-X, UBL, CII): secondary.
- **PL:** KSeF mandatory since **1 February 2026** (turnover over PLN 200 million) and **1 April 2026** (all others); businesses invoicing at most PLN 10,000 a month may stay outside KSeF until 31 December 2026; only for suppliers with a seat or fixed establishment in PL [20].
- **ES:** B2B e-invoicing (Royal Decree 238/2026, Order HAC/1028/2026) from **6 October 2027** for turnover over EUR 8 million and **6 October 2028** for all others, with a UBL copy to the AEAT [21]. Separately, VeriFactu (certified invoicing software) from **1 January 2027** for companies and **1 July 2027** for the self-employed (RDL 15/2025) [22].
- **IT:** B2B via SDI (FatturaPA XML) since **1 January 2019**, including flat-rate (forfettari) businesses since 2024; non-residents without establishment excluded [16].
- **HR:** issuing and receiving for VAT-registered businesses since **1 January 2026**; non-VAT-registered businesses receive since then and issue from **1 January 2027** [23].
- **GR:** turnover over EUR 1 million since **2 March 2026**; for the rest the Commission factsheet says 1 October 2026, a secondary report of a later press release says 2 November 2026 (**unverified** which applies) [16].
- **RO:** B2B through RO e-Factura since **1 January 2024**, within 5 days; non-established suppliers with an RO VAT number are in scope [16].
- **HU:** no e-invoice mandate, but real-time invoice reporting (Online Számla) of all invoices under Hungarian rules, including foreign VAT-registered suppliers [16].
- **SK:** domestic B2B via Peppol from **1 January 2027**; all businesses must be able to receive [24].
- **LV:** B2B from **1 January 2028** (postponed from 2026) [25]. **LT:** no B2B mandate; a 2028 date in the factsheet is **unverified**.
- **EE:** no issuing mandate; since 1 July 2025 a customer registered as e-invoice recipient may demand an EN 16931 invoice [16].
- **PT:** no B2B e-invoice mandate; PDF counts as electronic until 31 December 2026 (an extension to 2027 is secondary); certified software, ATCUD and QR code apply to PT-established businesses [26].
- **DK:** B2B e-invoicing stays voluntary; duties fall on registered bookkeeping systems from 2027-2028 [27].
- **UK:** VAT invoices must be e-invoices from **1 April 2029** (B2B and B2G), Peppol as framework, details in secondary legislation [15].

**Common thread:** EN 16931 (UBL) is the format almost everywhere outside IT and PL, and Peppol is the network in BE, SK, LV, DK and the UK. One EN 16931 UBL generator plus a Peppol access point covers most of the map; KSeF, SDI, the French platforms and RO e-Factura are separate integrations.

## 8. Invoice wording per language (en, nl, de, fr)

Checked 2026-12-12. Every wording below was read in the source named next to it on that date; "**Unverified**" marks wording that no source prescribes or that could not be read. Section 8 sits after section 7 and before the consequences; no other section is renumbered.

**What the law actually fixes.** The Directive text itself differs by language version, and the language versions are the primary source for the EU wording: Art. 226(11a) reads "Reverse charge" (en), "Btw verlegd" (nl), "Steuerschuldnerschaft des Leistungsempfängers" (de) and "Autoliquidation" (fr); Art. 226(11) asks only for "the applicable provision of this Directive, or the corresponding national provision, or any other reference indicating that the supply of goods or services is exempt" [48]. Outside the EU wording, no source read prescribes any text.

### 8.1 Reverse charge (intra-EU B2B services, customer owes the VAT)

| | en | nl | de | fr |
|---|---|---|---|---|
| Wording | "Reverse charge" [48] | "Btw verlegd" [48][49] | "Steuerschuldnerschaft des Leistungsempfängers" [48][52] | "Autoliquidation" [48][53] |
| Basis | Directive Art. 226(11a), English version | Directive Art. 226(11a), Dutch version (point 11 bis); Wet OB art. 35a(1)(m) «btw verlegd» | Directive Art. 226(11a), German version; §14a Abs. 1 and 5 UStG | Directive Art. 226(11a), French version (point 11 bis); CGI annexe II art. 242 nonies A, I-13° as quoted by BOFiP §520 |
| Other languages accepted | UK: no fixed text found; IE: Revenue wants "a notation that a 'reverse charge applies'" [34] | Belastingdienst: "u kunt dat ook doen in het Engels, Duits of Frans" [50] | UStAE 14a.1(6): other official-language versions of Art. 226(11a), "z. B. 'Reverse charge'" [52] | Not stated in the sources read |
| Checked | 2026-12-12 | 2026-12-12 | 2026-12-12 | 2026-12-12 |
| Status | Verified | Verified | Verified | Verified |

Notes:
- **Recommended wording per language** is the Directive's own text in that language, because the national laws read (Wet OB, UStG, CGI) repeat it and each tax authority accepts it. Capitalisation follows the Directive ("Btw verlegd" at the start of a line, the statute writes «btw verlegd» in lowercase).
- **FR variants.** The Directive and BOFiP use "Autoliquidation" [48][53]. A service-public page writes "Auto-liquidation" [29][54]. Use the unhyphenated form of the law.
- **DE vs AT vs CH.** Use the German (Germany) wording. Austria's UStG was not read (**unverified**), but the Directive's German version is the same text for both states. Switzerland is not in the EU and not covered.
- **NL vs BE-Dutch.** Use "Btw verlegd". The Belgian tax authority writes "btw verlegd" in Dutch [55]; Belgium's own statutory formula was not read (**unverified**).
- **FR vs BE-French vs LU.** Use "Autoliquidation" (the French version of the Directive, which Belgium and Luxembourg also transpose). Neither Belgian nor Luxembourg national text was read (**unverified**).
- Which wording appears follows the invoice language chosen for the client (section 4), not the customer's country, because the supplier's own state's rules apply (Art. 219a(2)(a)) [1].

### 8.2 Outside the scope of VAT (service to a customer outside the EU, place of supply not in the supplier's country)

| | en | nl | de | fr |
|---|---|---|---|---|
| Wording | No prescribed text. HMRC calls such supplies "outside the scope of UK VAT" [13][11]. Proposed: "Outside the scope of VAT" | No prescribed text. Proposed: "Btw niet van toepassing" | No prescribed text. The Finance Ministry's own term is "nicht steuerbar" [52]. Proposed: "Nicht steuerbar" | Seller in France: "TVA non applicable, art. 259-1 du CGI" [54][56]. Any other seller: no prescribed text, proposed "Hors du champ d'application de la TVA" [58] |
| Basis | Notice 741A 5.3: "Services which, under the place of supply rules, are supplied in another country are outside the scope of UK VAT" [13]; Notice 700 4.8.1 [11]; Revenue (IE) invoice page names no such wording [34] | Belastingdienst pages on services to non-EU customers give no invoice wording; they say only that the service need not be declared in the Dutch VAT return [57] | UStAE 14.5 Abs. 21 speaks of "nicht steuerbare oder steuerfreie Umsätze" on one invoice; no wording or article is required [52] | impots.gouv.fr and service-public: for a taxable customer established outside the EU the invoice shows this mention; for an EU customer, "autoliquidation" [54][56] |
| Checked | 2026-12-12 | 2026-12-12 | 2026-12-12 | 2026-12-12 |
| Status | **Unverified** as a requirement, wording is a proposal | **Unverified**, wording is a proposal | **Unverified** as a requirement, term "nicht steuerbar" is the authority's own | Verified |

Notes:
- The Directive requires nothing here: Art. 226(11) concerns exemptions, and a supply outside the scope is not exempt (section 2) [1]. France is the only state read that publishes a fixed mention.
- The dash that impots.gouv.fr and service-public place between "applicable" and "art." is typography in the source; Huygen prints a comma, as in the table [54][56].
- **Proposal for all four languages when no text is prescribed:** print the short phrase above and, as a second line, the reason in the same language ("Place of supply outside the EU (Art. 44 Directive 2006/112/EC)", "Plaats van dienst buiten de EU (art. 44 BTW-richtlijn)", "Leistungsort außerhalb der EU (Art. 44 MwStSystRL)", "Lieu de la prestation hors de l'UE (art. 44 de la directive 2006/112/CE)"). The reason lines are **unverified** proposals; Art. 44 itself is read in [1].
- **DE vs AT.** Use "Nicht steuerbar". Austria not checked (**unverified**).
- **NL.** The lead the research started from ("buiten de heffing") was not found in any Belastingdienst page read.
- **FR.** The French mention covers the general rule for a customer outside the EU (art. 259-1 CGI). Do not reuse it for other out-of-scope cases (**unverified** for them).
- **FR, only for a seller in France.** Art. 259-1 CGI is French law: it decides where a supplier established in France is taxed, and impots.gouv.fr gives the mention in its section on a provider established in France ("Fourniture d'une prestation par un assujetti implanté en France") [54]. A seller elsewhere that writes a French invoice cannot cite it. Rule in Huygen: a workspace whose country is FR prints "TVA non applicable, art. 259-1 du CGI"; every other workspace prints "Hors du champ d'application de la TVA" on a French invoice under `outside_scope`, and writes the same text as the exemption reason (BT-120) in the e-invoice XML. The code VATEX-EU-O does not change. Checked 2026-12-12.
- **FR, the wording for other sellers.** No source read prescribes a French text for a seller outside France. "Hors du champ d'application de la TVA" is Huygen's proposal, built on the term the BOFiP itself uses for operations outside the VAT scope ("activité placée hors du champ d'application de la TVA", BOI-TVA-CHAMP-20-50-10 §20 and §30) [58]. BOFiP uses it there for activities outside the scope, not for a place of supply abroad, where impots.gouv.fr writes "n'est pas imposable à la TVA française" [54]. Status: **unverified** as a requirement, wording is a proposal.

### 8.3 Prefix before an exempt reason

Huygen prints "Exempt from VAT: " followed by the user's reason. The law requires only a reference or an indication, not a prefix, so each prefix below is Huygen's own choice, and the part that the law does govern is the reason after it.

| | en | nl | de | fr |
|---|---|---|---|---|
| Prefix | "Exempt from VAT: " | "Vrijgesteld van btw: " | "Steuerfrei: " | "Exonéré de TVA : " |
| What the law requires | Art. 226(11): the applicable provision, the national provision, or "any other reference indicating that the supply ... is exempt" [48]. HMRC: show "clearly that there's no VAT payable" [11] | Wet OB art. 35a(1)(l): "enige aanduiding daarvan" (any indication of the exemption) [49]. Belastingdienst: a user of the kleineondernemersregeling "levert vrijgestelde goederen of diensten" and states that scheme on the invoice [51] | §14 Abs. 4 Satz 1 Nr. 8 UStG: "einen Hinweis darauf, dass für die Lieferung oder sonstige Leistung eine Steuerbefreiung gilt" [52]. UStAE 14.5 Abs. 20: naming the provision is not required, the reason should be stated, "umgangssprachlich" is enough [52]. §4 UStG: the listed supplies "sind steuerfrei" [52] | CGI annexe II art. 242 nonies A, I-12° (via BOFiP §490 and §500): the CGI or Directive provision, or failing that an unambiguous statement of the nature of the exempt operation [53] |
| Prefix source | None: Huygen's own text | None: Huygen's own text, built on the statute's "vrijstelling" and the Belastingdienst's "vrijgesteld" | None: "steuerfrei" is the term of §4 UStG; "umsatzsteuerfrei" is not used by any source read | None: "exonération" is the BOFiP's noun [53]; the adjective form is Huygen's |
| Checked | 2026-12-12 | 2026-12-12 | 2026-12-12 | 2026-12-12 |
| Status | Law verified, prefix is a choice | Law verified, prefix is a choice | Law verified, prefix is a choice | Law verified, prefix is a choice |

Notes:
- **DE.** Use "Steuerfrei: " rather than "Umsatzsteuerfrei: ", because §4 and §14 UStG say "steuerfrei" and "Steuerbefreiung".
- **FR.** "Exonéré de TVA : " carries a space before the colon, the French typographic convention; no source read prescribes it (**unverified**). The small-business mention is a fixed text and not an exempt reason: "TVA non applicable, art. 293 B du CGI" [53].
- **NL.** In the Wet OB the indication covers an exemption only; the small-business scheme (KOR) has its own statement [51].
- The reason after the prefix must name the exemption itself (provision or plain description), as in the French and German guidance above [52][53]; a bare "Exempt" would be too thin.

### 8.4 The word for VAT on an invoice

| | en | nl | de | fr |
|---|---|---|---|---|
| Word on the invoice | VAT | btw | Umsatzsteuer, short "USt." | TVA |
| Statute and authority term | Directive English version: "VAT"; HMRC and Revenue: "VAT" [1][11][34] | Wet OB: the law is the "Wet op de omzetbelasting 1968" and its invoice text and identification number use lowercase "btw" («btw verlegd», "btw-identificatienummer") [49]; Belastingdienst: "btw" [50][51]; Directive Dutch version: "BTW" [48] | UStG: "Umsatzsteuer" (§14 UStG, "Umsatzsteuer-Identifikationsnummer"); the Directive's German version says "Mehrwertsteuer" [48]; UStAE uses "USt-IdNr." [52] | CGI and BOFiP: "taxe sur la valeur ajoutée (TVA)" [53]; Directive French version: "TVA" [48] |
| Checked | 2026-12-12 | 2026-12-12 | 2026-12-12 | 2026-12-12 |
| Status | Verified | Verified | Verified for the statute term; abbreviation use on invoices is practice | Verified |

Notes:
- **NL vs BE-Dutch.** Use "btw", lowercase, as the Wet OB and the Belgian FOD Financiën both write it [49][55]. The capitalised "BTW" is the Directive's usage [48].
- **DE.** Use "Umsatzsteuer" on the line and in headings, and "USt." in a narrow column. "MwSt." is the Directive's term ("Mehrwertsteuer") and colloquial; no German statute read uses it as the tax's name. For Austria the statute term was not read (**unverified**); Switzerland uses "MWST" and is not EU.
- **FR vs BE-French vs LU.** Use "TVA". Belgian and Luxembourg texts not read (**unverified**).
- "USt." as the short form is the abbreviation in the BMF's own "USt-IdNr." [52]; no source defines "USt." itself as an invoice label (**unverified** as invoice practice).

### 8.5 The German word for a credit note

Huygen calls a German credit note "Rechnungskorrektur", never "Gutschrift": in the document title ("Rechnungskorrektur {number} für {client}"), the mark ("RECHNUNGSKORREKTUR"), the number and date labels ("Nummer der Rechnungskorrektur", "Datum der Rechnungskorrektur"), the line that names the credited invoice ("Rechnungskorrektur zu Rechnung"), the sentence on the PDF ("Diese Rechnungskorrektur storniert Rechnung {number} vom {date} vollständig.") and the note in the e-invoice XML ("Rechnungskorrektur zu Rechnung {number} vom {date}").

| | de |
|---|---|
| Word | "Rechnungskorrektur" |
| Basis | Under §14 Abs. 2 UStG a "Gutschrift" is an invoice that the customer issues for a supply made to it (self billing), and §14 Abs. 4 Satz 1 Nr. 10 UStG requires such an invoice to carry the word "Gutschrift" [52]. A supplier's correction of its own invoice is not that document, so labelling it "Gutschrift" says the customer issued it. "Rechnungskorrektur" names what the document is: the supplier's correction of an earlier invoice. |
| Source of the word | None: "Rechnungskorrektur" is Huygen's choice; no source read prescribes a German name for a supplier's credit note. |
| Checked | 2026-12-12 |
| Status | **Unverified** in this check: the statute pages (UStH 2024 §14 and UStAE 14.3 [52], and gesetze-im-internet.de §14 [28]) returned HTTP 503 or timed out on 2026-12-12, so §14 Abs. 2 and Abs. 4 Nr. 10 are cited as named in the spec, not re-read. The choice of word does not depend on them: avoiding "Gutschrift" is safe whatever their exact text. |

### 8.6 Open points

- **Belgium.** Belgium's statutory reverse-charge text (BTW-Wetboek art. 51 §2 and KB nr. 1 art. 5) and the wording for non-EU services were not read: finance.belgium.be pages gave no mention list, and the Belgian official gazette (ejustice) returned an error. Only the FOD Financiën Brexit page showing "btw verlegd" [55] and the Directive's Dutch and French versions support the Belgian choices.
- **Austria and Luxembourg.** UStG 1994 and the Luxembourg VAT law were not read.
- **Outside-scope wording in en, nl, de.** No tax authority read prescribes a text; the proposals above are common practice only. A tax adviser should confirm before they are treated as legal wording.
- **Sources that could not be read.** gesetze-im-internet.de timed out: the UStG text comes from the Finance Ministry's official handbook (UStH 2024) [52]. Légifrance returned HTTP 403: CGI annexe II art. 242 nonies A is cited through BOFiP, the official commentary [53]. wetten.overheid.nl returned a security page: the Wet OB comes from the official XML repository [49].
- **UK domestic reverse charge** (construction, VAT Notice 735) and its mandated wording were not read; irrelevant to hourly consultancy, relevant if Huygen ever serves UK construction.
- **FR typography** (space before the colon) and the exact capitalisation of each wording on the PDF are Huygen's choices; the tax authorities require content, not typography.

## Consequences for Huygen's model

**Principle that holds:** invoicing follows the supplier's country (Art. 219a), so a workspace needs the rules of its own country only. The decision table in section 2 is the same in every EU state; only the fixed phrases and national extras change.

**Per workspace (the supplier)**
- Country of establishment, which selects the rule set: EU VAT, UK VAT or generic.
- VAT number; national tax number where it differs (DE Steuernummer); company register number, legal form, registered office and share capital (DE, FR, BE, NL).
- National currency, derived from the country (EUR, SEK, PLN, DKK, CZK, HUF, RON, GBP), for the VAT total.
- Small-business status (exempt yes or no, EX number if cross-border), and cash accounting yes or no.
- Default payment terms and a late-payment text (required in FR); a free "legal mentions" text for the rest.
- Exchange-rate source: ECB by default; UK needs HMRC period rates or a market rate; PL may want NBP.

**Per client**
- Country, legal name and full address; business or consumer.
- VAT number plus the last VIES check: result, date, `requestIdentifier`, returned name and address. A non-EU tax number field for proof of business status (Reg. 282/2011 Art. 18(3)).
- Domestic tax identifiers where the country asks for them (ES NIF, IT partita IVA or codice fiscale, PL NIP, FR SIREN from 2026).
- Invoice language and invoice currency.
- Optional override of the derived VAT treatment.

**Per invoice (frozen at finalisation)**
- The derived VAT treatment: domestic, intra-EU reverse charge, outside EU (B2B), outside EU (B2C, Art. 59), exempt small business.
- Snapshot of supplier and customer identity, including both VAT numbers.
- Issue date, date of supply (tax point), due date.
- Invoice currency; VAT total in the national currency; exchange rate, source and rate date.
- Language, and the mandatory mentions rendered in that language ("Reverse charge", "Autoliquidation", "btw verlegd" ...).

**Per line**
- Tax name and rate (as planned), **plus** a VAT category (EN 16931: S, Z, E, AE, O, K, G) and, for anything other than S, an exemption reason text and VATEX code [5][6].
- Amounts in cents in the invoice currency.

**Where this contradicts or extends the planned approach**
- **"Tax name plus rate" is not enough.** Reverse charge, outside scope, exempt and zero rate all show 0 tax but carry different legal mentions and EN 16931 codes. A treatment or category next to the rate is the minimum. It stays generic: non-EU countries can use S and O.
- **The treatment is derived, not typed.** It follows from workspace country, client country, business status and a validated VAT number. The user may override it, but a free-text tax line per invoice would let users issue invalid reverse-charge invoices without the customer's VAT number.
- **"Other countries on demand" does not fit e-invoicing.** Domestic B2B invoices must already go through mandated channels in IT (SDI), PL (KSeF), BE and HR (Peppol), and RO (e-Factura). **DE agencies with more than EUR 800,000 turnover must issue EN 16931 e-invoices from 1 January 2027**, all DE businesses from 2028, FR SMEs from September 2027 through an approved platform. A PDF-only Huygen cannot serve domestic B2B invoicing in those countries; it can serve their cross-border invoicing. Either the launch markets exclude them, or an EN 16931 (UBL/CII) export moves forward.
- **The ECB is not universal.** UK VAT conversion allows the UK market rate or HMRC period rates, not the ECB rate. PL's default is the NBP rate of the previous working day.
- **Language is not always free.** FR (loi Toubon), PT and Flanders require their language; SE limits the choice to SV, DA, NO or EN. A per-client language needs a per-workspace constraint.

## Sources

Primary unless marked secondary.

1. Directive 2006/112/EC, consolidated 2025-04-14 (Art. 44 to 59c, 91, 196, 214, 215, 219a to 240, 248a, 262, 284 to 292d). https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02006L0112-20250414
2. Council Implementing Regulation (EU) No 282/2011, Art. 7 and 18. http://publications.europa.eu/resource/celex/32011R0282 (EUR-Lex: https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32011R0282)
3. Your Europe (European Commission), Check a VAT number (VIES). https://europa.eu/youreurope/business/taxation/vat/check-vat-number-vies/index_en.htm
4. European Commission, VIES web service definition (checkVat, checkVatApprox with requesterVatNumber and requestIdentifier). https://ec.europa.eu/taxation_customs/vies/checkVatService.wsdl
5. Peppol BIS Billing 3.0, code list UNCL5305 (VAT category codes). https://docs.peppol.eu/poacc/billing/3.0/codelist/UNCL5305/
6. Peppol BIS Billing 3.0, code list VATEX (VAT exemption reason codes). https://docs.peppol.eu/poacc/billing/3.0/codelist/vatex/
7. European Commission, Explanatory notes on VAT invoicing rules (Directive 2010/45/EU), C-5 and D-3. https://taxation-customs.ec.europa.eu/system/files/2016-09/explanatory_notes_en.pdf
8. European Commission, Access2Markets, Bulgaria adopts euro as of 1 January 2026 (Council Decision (EU) 2025/1407, Regulations 2025/1408 and 2025/1409). https://trade.ec.europa.eu/access-to-markets/en/news/bulgaria-adopts-euro-1-january-2026 ; ECB, Bulgaria changeover. https://www.ecb.europa.eu/euro/changeover/bulgaria/html/index.en.html
9. ECB, Euro foreign exchange reference rates. https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html
10. European Commission, Explanatory notes on the SME scheme (September 2024), sections 3.2.4 and 4.7.5, and VAT Committee guidelines 123rd meeting. https://sme-vat-rules.ec.europa.eu/system/files/2024-10/sme-explanatory-notes_en.pdf
11. HMRC, VAT guide (VAT Notice 700), sections 7.6 and 16. https://www.gov.uk/guidance/vat-guide-notice-700
12. HMRC, Record keeping for VAT (VAT Notice 700/21), sections 4.1 to 4.6. https://www.gov.uk/guidance/record-keeping-for-vat-notice-70021
13. HMRC, VAT place of supply of services (VAT Notice 741A), sections 2.4, 5.3, 5.6, 6.2, 6.3, 12.2, 13. https://www.gov.uk/guidance/vat-place-of-supply-of-services-notice-741a
14. GOV.UK, Register for VAT. https://www.gov.uk/register-for-vat
15. HMRC, E-invoicing requirements (policy paper, 28 October 2026). https://www.gov.uk/government/publications/vat-electronic-invoicing/e-invoicing-requirements
16. European Commission, eInvoicing country factsheets (versions of October 2026), e.g. Italy: https://ec.europa.eu/digital-building-blocks/sites/spaces/DIGITAL/pages/467108890/eInvoicing+in+Italy (index: https://ec.europa.eu/digital-building-blocks/sites/display/DIGITAL/eInvoicing+Country+Factsheets)
17. European Commission, VAT in the Digital Age (ViDA). https://taxation-customs.ec.europa.eu/taxation/vat/vat-digital-age-vida_en ; Directive (EU) 2025/516, Art. 7. https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32025L0516
18. UStG § 27 Abs. 38. https://www.gesetze-im-internet.de/ustg_1980/__27.html ; BMF, FAQ E-Rechnung. https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html
19. impots.gouv.fr, FAQ Je découvre la facturation électronique (version 1 September 2026). https://www.impots.gouv.fr/foire-aux-questions-je-decouvre-la-facturation-electronique
20. Ministry of Finance (PL), Od kiedy trzeba wystawiać faktury w KSeF. https://ksef.podatki.gov.pl/od-kiedy-trzeba-wystawiac-faktury-w-ksef/
21. AEAT, Orden HAC/1028/2026. https://sede.agenciatributaria.gob.es/Sede/iva/novedades-iva/novedades-normativa-2026/orden-hac-1028-2026-2-electronica.html ; BOE, Real Decreto 238/2026. https://www.boe.es/buscar/act.php?id=BOE-A-2026-7295
22. BOE, Real Decreto-ley 15/2025. https://www.boe.es/buscar/act.php?id=BOE-A-2025-24446
23. Porezna uprava (HR), Izdavanje i primanje eRačuna i fiskalizacija eRačuna. https://porezna-uprava.gov.hr/hr/izdavanje-i-primanje-eracuna-i-fiskalizacija-eracuna/8047
24. Finančná správa (SK), E-faktúra. https://www.financnasprava.sk/sk/podnikatelia/dane/dan-z-pridanej-hodnoty/e-faktura
25. VID (LV), announcement of 15 December 2025. https://www.vid.gov.lv/lv/media/32903/download
26. Lei 73-A/2025 (PT State Budget 2026). https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/Lei-73-A-2025.pdf
27. Erhvervsstyrelsen (DK), Nye krav til registrerede bogføringssystemer. https://erhvervsstyrelsen.dk/vejledning-nye-krav-til-registrerede-bogfoeringssystemer-effektiv-og-sikker-e-fakturering
28. DE: UStG §14 https://www.gesetze-im-internet.de/ustg_1980/__14.html ; UStDV §34a https://www.gesetze-im-internet.de/ustdv_1980/__34a.html ; GmbHG §35a https://www.gesetze-im-internet.de/gmbhg/__35a.html ; HGB §37a https://www.gesetze-im-internet.de/hgb/__37a.html
29. Service-public.fr (Entreprendre), Mentions obligatoires sur une facture (verified 11 August 2026). https://entreprendre.service-public.gouv.fr/vosdroits/F31808
30. impots.gouv.fr, Facturation électronique: données de facture. https://www.impots.gouv.fr/facturation-electronique-donnees-de-facture
31. Real Decreto 1619/2012 (Reglamento de facturación), art. 4, 6, 12. https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696 ; Ley 37/1992 art. 79.Once. https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740
32. IT: DPR 633/1972 art. 21 https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art21 ; D.Lgs. 10/2026 (Testo unico IVA), art. 27, 72, 77. https://www.normattiva.it/eli/stato/decreto.legislativo/2026/01/19/10/CONSOLIDATED
33. Agenzia delle Entrate, L'imposta di bollo sulle fatture elettroniche (June 2026) https://www.agenziaentrate.gov.it/portale/documents/d/guest/l-imposta_di_bollo_sulle_fatture_elettronichegiugno2026 ; Fattura elettronica per i forfettari https://www.agenziaentrate.gov.it/portale/fattura-elettronica-per-i-forfettari
34. Revenue (IE), Information required on a VAT invoice. https://www.revenue.ie/en/vat/vat-records-invoices-credit-notes/invoices/information-required-vat-invoice.aspx
35. Ustawa o podatku od towarów i usług, consolidated text Dz.U. 2026 poz. 1263 (art. 31a, 106e, 106ga). https://eli.gov.pl/eli/DU/2026/1263/ogl/pol/pdf
36. Mervärdesskattelag (2023:200), ch. 8 §21, ch. 17 §24, §26, §29. https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/mervardesskattelag-2023200_sfs-2023-200/
37. *Secondary:* Den juridiske vejledning 2026-2, A.B.3.3.1.4 (tax.dk mirror). https://www.tax.dk/jv/ab/A_B_3_3_1_4.htm
38. *Secondary:* Zákon o DPH 235/2004 Sb., §4(8), §29 (zakonyprolidi.cz). https://www.zakonyprolidi.cz/cs/2004-235
39. 2007. évi CXXVII. törvény (Áfa tv.), §80, §80/A, §169, §172, §178. https://njt.jog.gov.hu/jogszabaly/2007-127-00-00
40. *Secondary:* Codul fiscal art. 290 and 319 (commentary; legislatie.just.ro unreachable).
41. Abgabenordnung §87. https://www.gesetze-im-internet.de/ao_1977/__87.html
42. Ustawa o języku polskim, art. 7 (2024 consolidated text). https://api.sejm.gov.pl/eli/acts/DU/2024/1556/text.html
43. Assemblée nationale, written question 14371 and ministerial answer (JO 27 October 2020). https://questions.assemblee-nationale.fr/dyn/15/questions/QANR5L15QE14371.pdf
44. BOFiP, BOI-TVA-DECLA-30-20-20-10, §380 to 430. https://bofip.impots.gouv.fr/doctrine/BOI-TVA-DECLA-30-20-20-10
45. Autoridade Tributária, binding ruling 31230 (30 October 2026). https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/informacoes_vinculativas/CIVA/PIV_31230.pdf
46. Bokföringslag (1999:1078), ch. 1 §4. https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/bokforingslag-19991078_sfs-1999-1078/
47. LV: Pievienotās vērtības nodokļa likums https://likumi.lv/ta/id/253451 ; *secondary:* LT PVM įstatymas art. 80 (infolex.lt mirror) https://www.infolex.lt/ta/66285:str80
48. Directive 2006/112/EC, consolidated 2025-04-14, English, German, Dutch and French language versions, Art. 226 points 10, 10a/10 bis, 11, 11a/11 bis (read via the EU Publications Office, with Accept-Language set per version). http://publications.europa.eu/resource/celex/02006L0112-20250414
49. Wet op de omzetbelasting 1968, version in force 2026-01-01, Art. 35a(1)(l) and (m), from the official XML. https://repository.officiele-overheidspublicaties.nl/bwb/BWBR0002629/2026-01-01_0/xml/BWBR0002629_2026-01-01_0.xml
50. Belastingdienst, Extra factuureisen bij diensten (btw verlegd, may be stated in English, German or French). https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/zakendoen_met_het_buitenland/goederen_en_diensten_naar_andere_eu_landen/factureren/extra_factuureisen_bij_diensten ; Verlegging bij zakendoen met het buitenland. https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/btw_berekenen_aan_uw_klanten/waarover_btw_berekenen/verleggingsregeling/wanneer_btw_verleggen/verlegging_bij_zakendoen_met_het_buitenland
51. Belastingdienst, U maakt gebruik van de kleineondernemersregeling, and Aan welke eisen moeten facturen voldoen. https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/administratie_bijhouden/facturen_maken/factuureisen/aangepaste_regels_facturen/u_maakt_gebruik_van_de_kleineondernemersregeling
52. BMF, Amtliche Umsatzsteuer-Handausgabe 2024: UStG §1, §4, §14, §14a and UStAE Abschnitt 14.5 (Abs. 20 and 21) and 14a.1 (Abs. 6). https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-14/inhalt.html ; .../Paragraf-14/ae-14-5.html ; .../Paragraf-14a/inhalt.html ; .../Paragraf-14a/ae-14a-1.html
53. BOFiP-Impots, BOI-TVA-DECLA-30-20-20-10, Mentions obligatoires générales, §260, §490 to 540 (quotes CGI annexe II art. 242 nonies A, I-8°, 12°, 13°; start of publication 2013-10-18). https://bofip.impots.gouv.fr/doctrine/BOI-TVA-DECLA-30-20-20-10
54. impots.gouv.fr, Prestations entre assujettis (updated 2025-02-13). https://www.impots.gouv.fr/professionnel/prestations-entre-assujettis
55. FPS Finance (BE), Brexit en btw (Dutch page: "De vermelding 'btw verlegd' moet u niet meer opnemen op de factuur"). https://finance.belgium.be/en/node/11743
56. Service-public.fr (Entreprendre), VAT applicable to trade in services within the European Union (verified 2025-12-02). https://entreprendre.service-public.gouv.fr/vosdroits/F37527
57. Belastingdienst, Btw-aangifte doen als u diensten levert aan afnemers in landen buiten de EU. https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/btw/zakendoen_met_het_buitenland/zakendoen_buiten_de_eu/aangifte_doen_als_u_zakendoet_buiten_de_eu/aangifte_doen_als_u_diensten_levert_aan_afnemers_in_niet_eu_landen
58. BOFiP-Impots, BOI-TVA-CHAMP-20-50-10, Lieu des prestations de services, définition des notions utilisées, §20 and §30 (version in force from 2012-09-12; read 2026-12-12). https://bofip.impots.gouv.fr/doctrine/BOI-TVA-CHAMP-20-50-10
