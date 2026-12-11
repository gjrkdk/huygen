# E-invoicing: Peppol for Belgium, EN 16931 for Germany

Researched 2026-12-11 for spec 3c: Belgian users must send structured invoices over Peppol (since 1 January 2026), German users must issue EN 16931 e-invoices (from 1 January 2027 above EUR 800,000 prior-year turnover, everyone from 1 January 2028).

**How to read this.** Same conventions as [invoice-requirements-nl-be.md](invoice-requirements-nl-be.md) ("the NL/BE doc", section 9) and [invoice-requirements-eu-uk.md](invoice-requirements-eu-uk.md) ("the EU/UK doc", section 7), which this document does not repeat. Each claim cites a numbered source (list at the bottom). "**Unverified**" means no primary source confirmed it; "secondary" means only a vendor, law firm or blog confirmed it. Provider prices were read from the providers' own public pages on 2026-12-11 and change often.

## 1. Peppol BIS Billing 3.0: what a sender produces

- **Current version:** 3.0.22 (hotfix of 2026-10-28). 3.0.21 was published 2026-05-20 and mandatory from 2026-08-17 [1][2]. Releases come every May and November; the artefacts change with them [2][3].
- **It is a CIUS of EN 16931:** "Any instance documents compliant to this specification will be compliant with the European Standard" [1]. A valid BIS invoice is therefore also a valid EN 16931 invoice (relevant for DE, section 5).
- **Syntax:** UBL 2.1. Two root documents [1]:
  - `Invoice` in namespace `urn:oasis:names:specification:ubl:schema:xsd:Invoice-2`
  - `CreditNote` in namespace `urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2`
- **Identifiers in every document** [1]:
  - `cbc:CustomizationID` = `urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0`
  - `cbc:ProfileID` = `urn:fdc:peppol.eu:2017:poacc:billing:01:1.0` (profile 01, Billing). Since 3.0.21 there is also profile 02 `urn:peppol:bis:billing_with_response` [1][2]. Profile 01 is enough to send.
- **Business terms that bite for a services invoice** (on top of the content rules in the NL/BE doc) [1]:
  - **Electronic addresses** of seller (BT-34) and buyer (BT-49) are mandatory, each with a `schemeID` from the Peppol participant scheme list (section 2). The buyer's must match the ID the invoice is routed to.
  - **Buyer reference (BT-10) or order reference (BT-13):** "An invoice shall have either the buyer reference or the order reference" (PEPPOL-EN16931-R003). Huygen needs a "your reference" field per client or invoice, with a fallback value when the client gives none (**unverified** whether receivers accept a placeholder; the German FAQ accepts "-" for XRechnung, section 5).
  - **Line periods** (invoice period BG-14 or per line BG-26) are optional; they fit time-based billing.
  - **Payment means** (BG-16): code 30 (credit transfer) or 58 (SEPA credit transfer). "If payment is made by credit transfer, the Payment account identifier (BT-84) is mandatory": the IBAN goes in `cac:PayeeFinancialAccount/cbc:ID`, BIC optional [1].
- **Tax categories and exemption reasons** (rules quoted from [1]; code lists already in the EU/UK doc):

| Huygen category | BIS rule on BT-120/BT-121 | Typical VATEX (BT-121) |
|---|---|---|
| S standard | BR-S-10: must **not** have an exemption reason | none |
| Z zero rated | no reason required | none |
| E exempt | BR-E-10: reason code **or** text required | e.g. `VATEX-EU-132`, or national text (BE small-business: **unverified** which code BE receivers expect) |
| AE reverse charge | BR-AE-10: reason code or text "Reverse charge" | `VATEX-EU-AE` |
| O not subject to VAT | BR-O-10: reason code or text "Not subject to VAT" | `VATEX-EU-O` |

  - Each VAT breakdown (BG-23) carries category, rate, taxable amount and tax amount; Huygen's "totals per category and rate" map one to one.
  - AE and the intra-EU categories also require the buyer's VAT identifier (BR-AE-02 family, see [1]).
- **Credit notes:** a `CreditNote` (type code 381) references the credited invoice in the preceding invoice reference (BG-3, `cac:BillingReference/cac:InvoiceDocumentReference/cbc:ID`, with issue date when the number is not unique) [1]. Since 3.0.22, type code 384 (corrected invoice) is allowed only for German or Slovak parties (PEPPOL-EN16931-P0112) [2]. Huygen's model (a credit note pointing at the invoice) is the right one; it must never emit 384 for BE.
- **Attachments:** a PDF may travel as an embedded binary object (`cac:AdditionalDocumentReference`). In BE it is optional and the recipient may not reject an invoice for lacking it (NL/BE doc). All attachments must go through the same channel as the invoice [6].
- **Belgian national rules:** BIS 3.0 Appendix C contains national rule sets for DE, DK, GR, IS, IT, NL, NO and SE, **none for BE** [1]. The only Belgium-specific rule is PEPPOL-COMMON-R043 (fatal since 3.0.13): a scheme 0208 enterprise number must be 10 digits with a valid mod-97 check [1][2]. The Commission's country page reportedly says Belgium uses Peppol BIS Billing as is, with no national CIUS (**unverified**: read only through a search extract [17]).
- **Validation artefacts:**
  - Schematron (UBL and CII sets) for each release, published on the OpenPeppol post-award download page and in the GitHub repository `OpenPEPPOL/peppol-bis-invoice-3` [3][4]. Two layers run in sequence: the CEN EN 16931 rules and the Peppol rules.
  - Practical engines: phive and phive-rules (Java, Apache-2.0 / own licence, release 5.1.2 on 2026-12-09) [5]; the KoSIT validator (section 5). There is no maintained pure-Node schematron engine of the same standing (**unverified**; the Node libraries in section 5 shell out to Java or use saxon-js).
  - **Licence:** the GitHub repository declares no licence [4]. The BIS document says it "may not be modified, re-distribute, sold or repackaged in any other way without the prior consent of OpenPeppol AISBL" [1]. Whether that covers the schematron files is **unverified**. Safe course: download the artefacts at build time or in CI rather than vendoring them into Huygen's repository.
- **Next generation:** OpenPeppol published PINT-EU Billing (v1.0.0 late 2025, 1.1.1 in 2026) as optional; BIS Billing 3.0 stays the mandatory format and no retirement date is announced (secondary [18]).

## 2. Participant identifiers and discovery

- **Format:** `iso6523-actorid-upis::<ICD>:<value>`, for example `0208:0123456749`. Values are case insensitive and lowercased for lookup (Policy for use of identifiers 4.4.0, POLICY 2) [7].
- **Scheme codes** (Peppol code list v9.8, 2026-11-26) [8]:

| Country | Scheme | Use | Format check |
|---|---|---|---|
| BE | **0208** enterprise number (KBO/BCE) | **mandatory** registration for every BE company [9] | 10 digits, `[1][0-9]{9}`, mod 97 |
| BE | 9925 VAT number | optional, voluntary extra [9] | none listed |
| BE | 9956 old CBE number | removed 2023-12-31 | do not use |
| NL | 0106 KvK | companies | 8 digits |
| NL | 0190 OIN | government bodies | 20 digits |
| NL | 9944 VAT | optional | `NL123456789B01` |
| DE | 0204 Leitweg-ID | public-sector buyers (B2G) | up to 46 chars, `[0-9]{2,12}(-[0-9A-Z]{0,30})?-[0-9]{2}` |
| DE | 9930 VAT | companies on Peppol | none listed |
| any | 0088 GLN, 0060 DUNS | large buyers | 13 and 9 digits |

  - 99xx VAT schemes remain active for most countries; deprecated 99xx codes point to an ISO 6523 ICD successor (9956 to 0208, 9958 to 0204, 9954 to 0190) [8]. Prefer the ICD scheme where one exists.
  - NL national rules NL-R-003 and NL-R-005 require the legal entity ID of an NL supplier, and of an NL customer, to be KvK or OIN (0106 or 0190) [1]. This only fires when the invoice uses the NL rule set (an NL seller).
- **Who must be in the registry:** only receivers. "The Service Metadata Publisher (SMP) only publishes services defined for the receiver Participant" [7]. A send-only user needs no SMP registration of their own.
- **Discovery (how a sender finds out whether a buyer is reachable):**
  1. Hash the lowercased identifier value with SHA-256, Base32-encode it without padding, and query DNS (NAPTR) under the SML zone. This replaced the MD5 `B-` CNAME scheme in 2025 [7][10].
  2. The NAPTR record points to the receiver's SMP; the SMP says which document types (Invoice, CreditNote with the BIS 3.0 customization) and which access point endpoint and certificate apply.
  3. Each participant ID resolves to exactly one SMP, so one ID can receive through one provider only (follows from the DNS design [10]; secondary [19]).
  - With a provider, this whole lookup is one API call; Huygen never implements it.
- **Peppol Directory** (`directory.peppol.eu`): a public, rate-limited REST search, e.g. `/search/1.0/json?participant=iso6523-actorid-upis::0208:...` or `?country=BE&name=...` [11]. Useful for a "find this client on Peppol" button. Listing in the Directory is a business card the SMP may or may not publish, so absence is not proof of absence (**unverified**; the SML/SMP lookup is authoritative). The Belgian FAQ warns that its own lookup tool "does not indicate whether the organisation can also send" [9].
- **Receiver not on Peppol (BE):** "If your customer is not ready to receive invoices through Peppol, you, as sender, can choose another transfer method", agreed with the customer; once the customer is ready, do not resend retroactively (FAQ Q8) [6]. Huygen's fallback is therefore the existing PDF by e-mail, with the attempt logged.
- **Do not ask the customer for a Peppol ID** (FAQ Q15) [6]: derive `0208:<enterprise number>` from the client's BE VAT number (BE VAT = `BE` + enterprise number) and look it up.

## 3. Ways to send via Peppol

### 3a. Becoming a Peppol Access Point

- **Contract:** sign the Peppol Service Provider Agreement with a Peppol Authority. In BE that is FPS BOSA, in that role since 2016 [9]; a move of the role to FPS Finance in 2027 is reported only in a search extract (**unverified**).
- **OpenPeppol membership** (fees for members joining from 1 July 2025, members before then from 1 January 2026) [12]:

| Category | Sign-up | Annual | Certification (first time, then added to the annual fee) |
|---|---|---|---|
| Access Point only, 1-50 staff | EUR 1,050 | EUR 1,850 | EUR 1,500 |
| Access Point and SMP, 1-10 staff | EUR 1,800 | EUR 2,750 | EUR 2,500 |
| SMP only, 1-50 staff | EUR 1,050 | EUR 5,000 | EUR 1,000 |

  A send-only AP still needs an SMP from someone else for any receiving.
- **Onboarding steps** [13]: PKI test certificate, onboarding tests in the OpenPeppol testbed (AS4 testing mandatory), test report via the Peppol Service Desk, production PKI certificate, go-live.
- **ISO/IEC 27001 becomes mandatory** for all Peppol Service Providers on **1 July 2027**, with progress reports due 1 February and 1 May 2027 [14]. Its scope includes AP, SMP and end-user identification (KYC). For a one-person open-source project this alone rules out running an AP. A secondary source adds that from 1 January 2027 first production certificates go only to ISO 27001-certified providers (**unverified**) [20].
- **Open-source stacks** (GitHub, checked 2026-12-11) [15]:
  - **phase4** (Java, Apache-2.0): AS4 client and server with Peppol profile; release 5.0.0-rc1 on 2026-11-29; very active.
  - **phoss SMP** (Java): release 8.8.0 on 2026-11-18. **phoss AP** (Java, Apache-2.0): a full open-source AP started January 2026, at 0.15.0 (2026-12-11), pre-1.0.
  - **Oxalis** (Java, LGPL licence file): 7.2.0 on 2025-11-15, last push April 2026; slower than phase4. Oxalis-NG exists as a successor.
  - All are Java. A Node product would run them as a sidecar, which self-hosters cannot use without their own AP certificate anyway: the certificate is issued to a contracted service provider, not to software.
- **Conclusion:** running an AP costs roughly EUR 4,400 in year one plus ISO 27001 certification and audits, KYC duties per sender, and 24/7 operations. It makes sense only for a hosted service at scale, and never for self-hosters.

### 3b. Using an Access Point provider by API

- **KYC is the provider's legal duty, and it applies to senders.** The Peppol Service Provider Agreement (clause 9.2) makes the provider "responsible and liable" for the end user's identity, and the OpenPeppol Internal Regulations require providers to verify it "for all End Users (senders and receivers)" at enrolment, on change and at least yearly, not per transaction. BOSA lets Belgian providers verify against the KBO/BCE, including who may bind the company (quoted in the minutes of the Belgian service providers forum [34]; the primary regulation PDF returned 404, so **unverified** at the source). **Consequence:** every Huygen workspace that sends must pass KYC with the provider, whoever pays the bill. No provider can let Huygen send for unverified companies.
- **Providers compared** (all certified Peppol APs per the OpenPeppol list [44]; prices excluding VAT):

| Provider (AP country) | API | Validates | Receives | Sandbox | Published price | Multi-tenant / self-hoster fit |
|---|---|---|---|---|---|---|
| **Recommand** (BE) [35] | REST/JSON; JSON invoice or raw UBL/CII string; OpenAPI, idempotency key, signed webhooks | yes, always, Peppol plus national rules; validate-only endpoint | yes, webhook or inbox | free "playgrounds", Peppol test network | free 25 docs/month then EUR 0.30; EUR 29 for 200; EUR 99 for 1,000; EUR 199 for 2,500; EUR 349 for 5,000; incoming documents count | "Unlimited companies, one pooled volume" under one account; per-company KYC via a `verificationUrl` and webhook. Self-hosters sign up on the free tier. Code is **AGPL-3.0** on GitHub, but a self-run copy still needs its own AP certification. E-mail fallback built in. |
| **e-invoice.be** (BE) [36] | REST; JSON, UBL upload or PDF extraction; webhooks | yes, EN 16931 and BIS 3.0; validate-only endpoint | yes | yes, free test company | EUR 0.25 per document sent or received; starter pack 1,500 credits for EUR 350 incl. setup and KYC; EUR 200 first-year support; no monthly fee | Reseller programme with per-tenant API keys via an Admin API, white-label possible, volume price on quote; the reseller may have to do KYC itself. Self-hosters register and get a key after company KYC. |
| **Storecove** (NL) [37] | REST/JSON, LegalEntity per client, webhooks | **unverified** (docs behind login) | yes | 30-day test account | no public price | Integrator model per legal entity; terms not public. |
| **Peppyrus** (BE, Tigron) [38] | REST, API key; test API | **unverified** | **unverified** | yes | free tier of 100 outgoing per month from 1 November 2026, paid above (secondary, **unverified**) | Free account per company; site blocks automated reading. |
| **Billit** (BE) [39] | REST; JSON order or raw UBL (`v1/peppol/sendXML`); webhooks | UBL validity check | yes | yes | EUR 7.50/month for 25 docs, EUR 25 for 500, EUR 250 for 1,000; overage EUR 0.50 to 0.15 | Each customer needs its own Billit account via reseller link and OAuth; white-label by approval. A full invoicing product, i.e. a competitor. |
| **Babelway** (BE, Tradeshift) [40] | general EDI platform | **unverified** | yes | 30-day trial | EUR 99/month for 200 messages, EUR 300 for 800 | Enterprise integration platform; poor fit. |
| **ion-AP** (NL, Ionite) [41] | REST, OpenAPI, webhooks | yes | yes | test.ion-ap.net | none ("coming soon") | Aimed at organisations that act as their own provider (up to 10 identifiers). |
| **Banqup** (BE, Unifiedpost) [42] | REST, developer portal | **unverified** | yes | yes | EUR 20/month Premium e-invoicing (end-user plan); API no public price | White or grey label for software partners; "Only allow sending" flag per identifier [19]. |

- **Free or open-source options:**
  - **Let's Peppol** (BARGE vzw, MIT, "Belgium is live", free): KYC with Belgian eID and a qualified signature checked against the company register. It appears to run on top of the AP Scrada (inference from its config). Whether third-party apps get API keys is **unverified** [43].
  - **Recommand** is the only provider whose platform code is open source; its free tier covers a freelancer's volume.
  - Wrappers such as `PixelDrive/peppol-api` (MIT, early stage) are not APs.
- **Prior art in the same niche:** the self-hosted time tracker DRYTRIX/TimeTracker (GPL-3.0) generates UBL itself and posts it through a small "bridge" with presets for e-invoice.be, Peppyrus and getpeppr; its native AS4 mode is marked experimental [45]. That confirms the generate-yourself, provider-by-adapter pattern.

### 3c. The Belgian government's free options

- **Hermes** (BOSA) converted Peppol invoices for non-connected senders and receivers. It stopped sending and receiving on **31 December 2025**, with read-only access until 31 March 2026 (secondary [21]; the former page on einvoice.belgium.be now returns 404).
- **Mercurius** is the government's platform for invoices **to public bodies** (B2G) and offers free manual entry for low volumes; it is not a B2B channel (secondary [22]).
- The government's stated policy is "a decentralised, market-driven approach": no central free B2B application, and it "cannot give commercial advice". It points businesses to its list of over 250 software solutions [16].
- **Consequence:** there is no free government API through which a third-party app can send B2B invoices. Huygen must go through a commercial access point.

## 4. Receiving in Belgium

- Every BE business in scope must be able to **receive** structured invoices over Peppol, including businesses that serve only consumers (NL/BE doc) [6]. Registering the 0208 ID in an SMP is what makes a business reachable, and publishing it "constitutes agreement to receive structured e-invoices" (FAQ Q9) [6].
- The law requires the capability, not that it sits in the invoicing tool. Nothing in the FAQ requires sending and receiving through the same software (**unverified** as an explicit statement; inferred from FAQ Q4, Q5 and the absence of such a rule [6][9]).
- **Send-only is technically clean**, because senders need no SMP entry [7]. The conflict is the opposite case: if Huygen's provider registers the user's `0208` ID for receiving while the user already receives through their accountant or bank, the two registrations collide (one ID, one SMP). Providers solve this with a "send only" flag per identifier (secondary [19]).
- 89 percent of VAT-registered BE businesses (about 1.06 million) were registered on Peppol by August 2026 (secondary [23]). Most Huygen users in BE will already have a receiving inbox elsewhere.
- **Recommendation:** Huygen 3c sends only, registers users as send-only, and states that receiving stays with the user's accountant or bookkeeping tool. Receiving can be a later spec (it would need an inbox, purchase-invoice storage and a second retention regime).

## 5. Germany

- **Formats accepted for B2B** (BMF letter of 15 October 2025 incorporating UStAE 14.1, and FAQ) [24][25]:
  - **XRechnung**, in UBL or CII syntax, including the "Extension XRechnung" (Abs. 13). Version in force: 3.0.2; no normative release in summer 2026, so 3.0.x stays until at least 31 July 2027; a 4.0 draft appeared 2026-09-15 [26].
  - **ZUGFeRD** from 2.0.1, all profiles except MINIMUM and BASIC-WL (Abs. 14; FAQ question 7). BASIC is accepted by the BMF but FNFE says only EN16931 and EXTENDED are permitted in FR and DE (secondary [28]); use **EN16931 (Comfort)**. Current version ZUGFeRD 2.6 (= Factur-X 1.10), published 2026-12-02, valid from 4 January 2027; 2.5.2 before that [27].
  - **Other EN 16931 formats:** the format "is not limited to national formats"; any format following EN 16931, including "weitere europäische Rechnungsformate", qualifies, and the parties choose by private agreement (Abs. 12) [24]. Peppol BIS Billing 3.0 is not named, but as an EN 16931 CIUS it falls under this paragraph (inference, **unverified** as an explicit BMF statement).
  - A third BMF letter of 15 October 2026 adds that the description of the supply must be in the structured part, while a breakdown such as **timesheets may travel as an embedded attachment** (Rn. 10 to 12; FAQ 7a) [29].
- **Delivery:** no recipient consent is needed for an e-invoice to a domestic business; it may be sent by e-mail, portal, EDI, API or shared storage. No platform, Peppol optional. An e-mail inbox suffices to receive (UStAE 14.1 Abs. 4; FAQ 8 and 12) [24][25].
- **PDF transition:** a plain PDF ("sonstige Rechnung") needs consent and is allowed until 31 December 2026 for everyone and until 31 December 2027 for businesses with prior-year turnover up to EUR 800,000; an invoice issued by 30 June 2027 for a supply before 1 January 2027 may still be a PDF (FAQ 11) [25].
- **Leitweg-ID** is for B2G only; in B2B a placeholder such as "-" in BT-10 is fiscally sufficient (FAQ 6) [25].
- **Legally binding part:** where the XML and the visual part differ, the structured data prevails (UStAE 14.4 Abs. 3) [24].
- **Hybrid ZUGFeRD/Factur-X PDF requirements** (Factur-X 1.07.2 spec, read via a third-party copy [30]; **unverified** that 1.10 is unchanged):
  - PDF/A-3 (ISO 19005-3), level 3a, 3b or 3u; 3a recommended.
  - Exactly one embedded invoice XML: `factur-x.xml` for all profiles, `xrechnung.xml` for the XRECHNUNG profile.
  - `AFRelationship` = `Alternative` for BASIC, EN16931, EXTENDED and XRECHNUNG in Germany (`Data` only for MINIMUM and BASIC WL). Everything printed must also be in the XML.
  - XMP extension schema `urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#` (prefix `fx`) with `fx:DocumentType` INVOICE, `fx:DocumentFileName`, `fx:Version` 1.0 and `fx:ConformanceLevel` (e.g. EN 16931).
  - ZUGFeRD and Factur-X use **CII**, not UBL. Supporting both a Peppol invoice and a ZUGFeRD PDF means two XML serialisations of the same data.
- **Simplest DE route:** an **XRechnung (UBL) XML attached to the e-mail**, next to the PDF as a non-binding copy. It reuses the UBL generator for Peppol, needs no PDF/A-3, and is accepted without consent. ZUGFeRD is friendlier for small recipients who open the PDF, at the cost of CII plus PDF/A-3.
- **Node tooling** (npm and GitHub, checked 2026-12-11) [31]:
  - `@e-invoice-eu/core` (gflohr/e-invoice-eu, WTFPL, 3.4.4 of 2026-11-16, about 390 stars): UBL, CII, XRechnung UBL/CII and Factur-X from JSON. Its own README calls the PDF/A conversion "not battle-tested" and suggests Ghostscript or LibreOffice instead.
  - `node-zugferd` (MIT, 0.1.1-beta.1, December 2026): all profiles, beta, built on the unmaintained `pdf-lib`.
  - `@stafyniaksacha/facturx` (MIT, 0.6.1, August 2026): pdf-lib, saxon-js, libxml2-wasm.
  - `pdf-lib` (MIT): last release 1.17.1 in November 2021, no PDF/A; the maintained fork is `@cantoo/pdf-lib` (2.11.1, September 2026).
  - Validation: KoSIT validator (Java, Apache-2.0, 1.6.3) with the XRechnung configuration of 2026-08-31; Mustang (Java, Apache-2.0, core 2.27.0 of 2026-12-10, supports ZUGFeRD 2.6, also a validator); veraPDF (PDF/A, GPL-3.0 per GitHub, 1.30.4).
  - Ghostscript converts to PDF/A-3 (`-dPDFA=3`); licence AGPL or commercial (**unverified**), which matters for the hosted service only if modified.
  - There is no mature pure-Node path to a validated PDF/A-3. Generating the XML in Huygen's own code (it is a mapping from data Huygen already holds) and validating in CI with KoSIT is lower risk than depending on a beta library.

## 6. France and Poland: separate integrations

- **France:** B2B invoices go through an approved platform (plateforme agréée), which also reports data to the tax authority; Factur-X, UBL and CII are the base formats (EU/UK doc section 7) [32]. Sending to a French buyer means connecting to a French platform, not to Peppol directly; some platforms also act as Peppol APs (**unverified**). Only FR-established suppliers are in scope.
- **Poland:** KSeF is a government API with its own FA schema, not EN 16931 UBL, mandatory for PL-established suppliers since 2026 [33].
- Neither fits the "UBL plus Peppol provider" design; each would be its own spec.

## Consequences for Huygen

**Minimum for BE (send via Peppol)**
- Generate a Peppol BIS Billing 3.0 UBL `Invoice` and `CreditNote` in Huygen's own code from the finalised invoice. Do not let the provider build the XML from JSON: then the bytes Huygen stores are the bytes that were sent.
- Validate in CI against the official Peppol schematron (downloaded, not vendored) with a Java validator in a test container; at runtime rely on the provider's mandatory validation and surface its errors on the invoice.
- Send through one provider adapter (send, status webhook, recipient lookup). Recipient lookup by `0208:<enterprise number>` derived from the client's BE VAT number; when not reachable, fall back to the existing PDF e-mail and record why (FAQ Q8).
- Register users as **send-only**. Receiving stays with their accountant or bank (section 4); a Huygen inbox is a later spec.
- Credit notes always as `CreditNote` (381) with BG-3 pointing at the invoice; never 384 for BE.

**Minimum for DE (EN 16931 by e-mail)**
- Attach an **XRechnung 3.0 UBL** XML to the invoice e-mail, with the PDF as a copy. Same UBL generator, different CustomizationID and the DE rules (BT-10 placeholder, seller contact BG-6 required in XRechnung). Validate with KoSIT in CI.
- ZUGFeRD (CII in PDF/A-3) only if users ask; it doubles the serialisation work and the Node PDF/A path is immature.
- Deadline: DE users above EUR 800,000 need it on 1 January 2027, three weeks from now; the realistic first DE users are smaller agencies with until 2028.

**Store per finalised invoice (immutable, next to the PDF and its hash)**
- E-invoice XML bytes, SHA-256 hash, format (`peppol-bis-3`, `xrechnung-3-ubl`), customization ID and artefact version used.
- Transmission record: provider, provider document ID, recipient participant ID, Peppol message ID, status and timestamps, fallback reason. Transmission is an append-only log, not part of the frozen invoice.
- For DE the XML is the legal original (UStAE 14.4 Abs. 3); for BE the Peppol invoice is. The PDF becomes the copy, which reverses today's assumption that the PDF is the invoice.

**Identifiers**
- Per workspace: legal entity ID with scheme (BE `0208`, NL `0106`, DE none required), VAT number, IBAN (BT-84), seller contact (name, phone, e-mail for XRechnung), provider choice and credentials (encrypted), KYC status.
- Per client: Peppol participant ID (scheme plus value, derived where possible, overridable), last lookup result and date, legal entity ID, buyer reference default, e-invoice e-mail address (DE).
- Per invoice: buyer reference (BT-10) or order reference (BT-13).

**Recommended provider route**
- One `PeppolTransport` seam with two adapters at most: **Recommand** as default and **e-invoice.be** as second. Both are Belgian APs with public prices, raw UBL input, validation, webhooks, sandboxes and per-company KYC.
- **Hosted:** one Recommand account with pooled volume and one company per workspace; each workspace completes KYC through the provider's verification link. Cost about EUR 0.07 to 0.30 per document, below Huygen's EUR 8 per user. Choose e-invoice.be instead if its reseller terms turn out better at volume (on quote).
- **Self-hosted:** the user brings their own API key (Recommand free tier covers 25 documents a month). Never ship an AP.
- **Do not** become an AP: about EUR 4,400 in year one, ISO 27001 by 1 July 2027, KYC liability, and no benefit for self-hosters.

**Risks**
- **KYC and liability:** the provider must verify every sending company; onboarding friction lands in Huygen's UI. Hosted Huygen becomes a reseller in the provider's terms; read them for liability, data processing (GDPR) and what happens to registrations if Huygen switches provider.
- **Receiving collisions:** a provider that silently registers the user's `0208` ID for receiving would hijack invoices from the user's existing inbox. Send-only must be verified per provider (Recommand: **unverified**; Banqup documents it [19]).
- **Small vendors:** Recommand and e-invoice.be are young Belgian companies; the adapter seam and the UBL generated in-house keep switching cheap.
- **Artefact churn:** BIS rules change every May and November, XRechnung 4.0 arrives in 2027, ZUGFeRD 2.6 on 4 January 2027. CI must pin and bump versions deliberately.
- **Licence of the schematron files** is unclear; do not redistribute them in the AGPL repository.
- **Legal original moves to XML:** the PDF and the XML must never disagree; generate both from the same frozen snapshot and test that they match.

## Sources

Primary unless marked secondary. All checked 2026-12-11.

1. OpenPeppol, Peppol BIS Billing 3.0, version 3.0.22 (sections 1, 11, 13, 14, rules, Appendix C). https://docs.peppol.eu/poacc/billing/3.0/bis/
2. OpenPeppol, Peppol BIS Billing 3.0 release notes. https://docs.peppol.eu/poacc/billing/3.0/release-notes/
3. OpenPeppol, Post-award documentation and validation artefact downloads. https://peppol.org/documentation/technical-documentation/post-award-documentation/
4. GitHub, OpenPEPPOL/peppol-bis-invoice-3 (no licence declared). https://github.com/OpenPEPPOL/peppol-bis-invoice-3
5. GitHub, phax/phive and phax/phive-rules. https://github.com/phax/phive-rules
6. einvoice.belgium.be FAQ, General questions on the B2B obligation (Q4, Q7 to Q9, Q11, Q15, Q18, Q19). https://einvoice.belgium.be/en/FAQ/general-questions-b2b
7. OpenPeppol, Policy for use of Identifiers 4.4.0 (2025-02-06), section 2.1.1 and POLICY 2. https://docs.peppol.eu/edelivery/policies/Peppol-EDN-Policy-for-use-of-identifiers-4.4.0-2025-02-06.pdf
8. OpenPeppol, Code Lists v9.8 (2026-11-26), Participant identifier schemes. https://docs.peppol.eu/edelivery/codelists/v9.8/Peppol%20Code%20Lists%20-%20Participant%20identifier%20schemes%20v9.8.html
9. einvoice.belgium.be FAQ, General questions about Peppol (Q3 to Q6, Q8). https://einvoice.belgium.be/en/FAQ/general-questions-about-peppol
10. OpenPeppol, Peppol CNAME to NAPTR Migration Process v1.0.0 (2025-04-17). https://docs.peppol.eu/edelivery/changelog/2025-04/Peppol%20CNAME%20to%20NAPTR%20Migration%20Process%20v1.0.0%202025-04-17.pdf
11. Peppol Directory, REST API documentation (search endpoint, rate limiting). https://directory.peppol.eu/public/menuitem-docs-rest-api
12. OpenPeppol, Membership fees. https://peppol.org/join/fees/
13. OpenPeppol, Onboarding and Accreditation of Peppol Service Providers v1.0 (2022-02-15). https://openpeppol.atlassian.net/wiki/download/attachments/2889580545/OP+-+Onboarding+and+Accreditation+of+Peppol+Service+Providers_v1.0_APPROVED+2022.02.15.pdf?version=1 ; How to set up a post-award Peppol access point v2.1. https://peppol.org/wp-content/uploads/2024/04/how_to_set-up_a__post-award__peppol_access_point_v2.1.pdf
14. AgID (Peppol Authority Italy), ISO/IEC 27001 certification mandatory for Peppol Service Providers from 1 July 2027 (2026-07-08). https://peppol.agid.gov.it/en/news/ISO-IEC-27001-Certification-Mandatory-for-Peppol-Service-Providers-from-1-July-2027/
15. GitHub: phax/phase4 https://github.com/phax/phase4 ; phax/phoss-smp https://github.com/phax/phoss-smp ; phax/phoss-ap https://github.com/phax/phoss-ap ; OxalisCommunity/oxalis https://github.com/OxalisCommunity/oxalis
16. einvoice.belgium.be, Can't the government provide a free solution for small businesses? https://einvoice.belgium.be/en/article/liste-solutions-long-where-start-solution-government
17. European Commission, eInvoicing in Belgium (read through a search extract only). https://ec.europa.eu/digital-building-blocks/sites/display/DIGITAL/eInvoicing%2Bin%2BBelgium
18. OpenPeppol, PINT-EU Billing release notes https://docs.peppol.eu/poac/eu/pint-eu/specialized-release-notes/ ; *secondary:* VATupdate, EU PINT Billing v1.0.0 https://www.vatupdate.com/2025/10/03/peppol-international-pint-specifications-for-the-european-union-eu-pint-billing-v1-0-0
19. *Secondary:* Banqup support, send-only registration https://support.banqup.com/en/articles/274262 ; eConnect, Register on Peppol for sending and receiving https://econnect.eu/en/docs/knowledge/peppol/registration/register-peppol
20. *Secondary:* e-invoice.app, Peppol ISO 27001 mandatory for service providers. https://www.e-invoice.app/blog/peppol-iso-27001-mandatory-service-providers
21. *Secondary:* Banqup, Belgium retires the Hermes platform https://www.banqup.com/resources/blog/belgium-retires-the-hermes-platform-why-your-e-invoicing-strategy-must-change-before-2026 ; Comarch https://www.comarch.com/trade-and-services/data-management/legal-regulation-changes/belgium-to-decommission-hermes-e-invoicing-platform-by-year-end-2025/
22. be.brussels (Brussels Region), Electronic invoicing: you are a company. https://be.brussels/en/electronic-invoicing/company
23. *Secondary:* VRT NWS, 9 out of 10 businesses connect to Peppol invoice network (2026-08-03). https://www.vrt.be/vrtnws/en/2026/08/03/9-out-of-10-businesses-connect-to-peppol-invoice-network.consumer/
24. BMF, Schreiben of 15 October 2025, Einführung der obligatorischen E-Rechnung (UStAE 14.1 Abs. 4, 12 to 15; 14.4 Abs. 3). https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-10-15-einfuehrung-obligatorische-e-rechnung.pdf?__blob=publicationFile&v=5
25. BMF, FAQ E-Rechnung (questions 6, 7, 7a, 8, 11, 12). https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html
26. KoSIT / xeinkauf.de, XRechnung versions and bundles. https://xeinkauf.de/xrechnung/versionen-und-bundles/
27. FeRD, ZUGFeRD 2.6 download and information package (2026-12-02). https://www.ferd-net.de/en/download-zugferd
28. *Secondary:* FNFE-MPE, Factur-X. https://fnfe-mpe.org/factur-x/factur-x_en/
29. BMF, Schreiben of 15 October 2026, obligatorische elektronische Rechnung (Rn. 3, 8 to 12). https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-15-obligatorische-elektronische-rechnung.html
30. FeRD/FNFE, Factur-X 1.07.2 specification (German edition), third-party copy. https://easyfirma.net/wp-content/uploads/2024/12/1.-FACTUR-X-1.07.2-DE.pdf
31. GitHub and npm: gflohr/e-invoice-eu https://github.com/gflohr/e-invoice-eu ; node-zugferd https://www.npmjs.com/package/node-zugferd ; @stafyniaksacha/facturx https://www.npmjs.com/package/@stafyniaksacha/facturx ; pdf-lib https://github.com/Hopding/pdf-lib ; @cantoo/pdf-lib https://www.npmjs.com/package/@cantoo/pdf-lib ; KoSIT validator https://github.com/itplr-kosit/validator ; Mustang https://github.com/ZUGFeRD/mustangproject ; veraPDF https://github.com/veraPDF/veraPDF-library
32. impots.gouv.fr, FAQ Je découvre la facturation électronique. https://www.impots.gouv.fr/foire-aux-questions-je-decouvre-la-facturation-electronique
33. Ministry of Finance (PL), Od kiedy trzeba wystawiać faktury w KSeF. https://ksef.podatki.gov.pl/od-kiedy-trzeba-wystawiac-faktury-w-ksef/
34. OpenPeppol Belgium, Service Providers Forum 38th plenary (quoting SPA clause 9.2 and Internal Regulations Part II 3.3.1). https://openpeppol.atlassian.net/wiki/spaces/Belgium/pages/4797956099 ; A-NZ Peppol Guidance Note 10, End User Identification. https://a-nz-peppol.github.io/Guidance-documents/GuidanceNote10_EndUserIdentification.html
35. Recommand: pricing https://recommand.eu/en/pricing ; docs https://docs.recommand.eu (company verification: /docs/company-verification) ; code https://github.com/recommand/recommand-peppol
36. e-invoice.be: pricing https://e-invoice.be/pricing ; docs https://docs.e-invoice.be ; reseller programme https://docs.e-invoice.be/reseller-programme.md
37. Storecove: https://www.storecove.com/us/en/solutions/become-an-integrator ; https://storecove.com/blog/en/access-point-as-a-service-receiving
38. Tigron, peppyrus-api-php https://github.com/tigron/peppyrus-api-php ; *secondary:* digitrans.lu https://digitrans.lu/blog/open-source-e-invoicing-luxembourg-peppol-dolibarr-odoo/
39. Billit: pricing https://www.billit.eu/pricing ; docs https://docs.billit.be/docs/when-you-are-an-integration-partner.md
40. Babelway, pricing plans. https://www.babelway.com/pricing-plans-babelway/
41. Ionite, ion-AP. https://ion-ap.net and https://ion-ap.net/pricing
42. Banqup for software partners https://www.banqup.com/en-be/partners/banqup-for-software-partners ; pricing https://resources.banqup.com/pricing
43. Let's Peppol https://letspeppol.org ; code https://github.com/letspeppol/letspeppol
44. OpenPeppol, Peppol certified service providers. https://peppol.org/members/peppol-certified-service-providers/
45. GitHub, DRYTRIX/TimeTracker, docs/admin/configuration/PEPPOL_EINVOICING.md. https://github.com/DRYTRIX/TimeTracker/blob/main/docs/admin/configuration/PEPPOL_EINVOICING.md
