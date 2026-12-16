import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import {
  daysBetween,
  dictionaries,
  fill,
  quantityFromThousandths,
  vatRateFromBasisPoints,
  type Dictionary,
  type ExchangeRate,
  type InvoiceDocument,
  type Language,
  type TimeLine,
} from "@huygen/domain";
import {
  formatCountry,
  formatDate,
  formatDecimal,
  formatIban,
  formatLinePrice,
  formatLineQuantity,
  formatMinutes,
  formatMoney,
  formatRateStatement,
} from "./document-format";

type Invoice = InvoiceDocument["invoice"];

const fontDirectory = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "fonts");

export const fontFiles = {
  regular: join(fontDirectory, "noto-sans-latin-400-normal.woff"),
  bold: join(fontDirectory, "noto-sans-latin-700-normal.woff"),
};

Font.register({
  family: "Noto Sans",
  fonts: [
    { src: fontFiles.regular, fontWeight: 400 },
    { src: fontFiles.bold, fontWeight: 700 },
  ],
});

const styles = StyleSheet.create({
  page: {
    padding: 48,
    fontFamily: "Noto Sans",
    fontSize: 10,
    color: "#1c1917",
    lineHeight: 1.4,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 32,
  },
  mark: {
    fontFamily: "Noto Sans",
    fontWeight: 700,
    fontSize: 28,
  },
  draft: { color: "#b91c1c" },
  strong: { fontFamily: "Noto Sans", fontWeight: 700 },
  muted: { color: "#57534e" },
  parties: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 24,
  },
  facts: { width: 240 },
  fact: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  row: {
    flexDirection: "row",
    paddingVertical: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: "#d6d3d1",
  },
  headRow: {
    flexDirection: "row",
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#57534e",
  },
  description: { flex: 1 },
  number: { width: 70, textAlign: "right" },
  totals: { marginLeft: "auto", width: 240, marginTop: 12 },
  total: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 2,
  },
  totalLabel: { flex: 1, paddingRight: 12 },
  grandTotal: {
    borderTopWidth: 1,
    borderTopColor: "#57534e",
    marginTop: 4,
    paddingTop: 4,
  },
  heading: {
    fontFamily: "Noto Sans",
    fontWeight: 700,
    fontSize: 14,
    marginBottom: 12,
  },
  specification: { marginBottom: 16 },
  payment: { marginTop: 24 },
  paymentDetails: { marginTop: 12 },
  date: { width: 80 },
  person: { width: 150, paddingRight: 8 },
});

interface PostalAddress {
  name: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
}

function Address({
  language,
  address,
  extra = [],
}: {
  language: Language;
  address: PostalAddress;
  extra?: (string | null)[];
}) {
  const lines = [
    address.name,
    address.street,
    [address.postalCode, address.city].filter((part) => part).join(" "),
    address.country && formatCountry(language, address.country),
    ...extra,
  ].filter((line) => line);
  return (
    <View>
      {lines.map((line, index) => (
        <Text key={index} style={index === 0 ? styles.strong : {}}>
          {line}
        </Text>
      ))}
    </View>
  );
}

type Line = Invoice["lines"][number];

type IdentifiedTimeLine = Extract<Line, TimeLine>;

const isTimeLine = (line: Line): line is IdentifiedTimeLine => line.kind === "time";

function shownLine(line: Line) {
  return line.kind === "time" ? line : { ...line, quantity: quantityFromThousandths(line.quantity) };
}

function formatDays(words: Dictionary, days: number) {
  return days === 1 ? words.oneDay : fill(words.manyDays, { days });
}

function paymentRequest(language: Language, invoice: Invoice) {
  const words = dictionaries[language];
  const { invoiceDate, dueDate } = invoice.datesThatApply;
  const termDays = daysBetween(invoiceDate, dueDate);
  const quoting = invoice.number === null ? "" : fill(words.quoting, { number: invoice.number });
  const date = formatDate(language, dueDate);
  return termDays >= 0
    ? fill(words.payWithin, { days: formatDays(words, termDays), date, quoting })
    : fill(words.payBy, { date, quoting });
}

function formatPeriod(language: Language, { from, to }: { from: string; to: string }) {
  return fill(dictionaries[language].periodRange, { from: formatDate(language, from), to: formatDate(language, to) });
}

function titleOf({ invoice, client }: InvoiceDocument) {
  const words = dictionaries[invoice.language];
  switch (invoice.status) {
    case "draft":
      return fill(words.draftTitle, { client: client.name });
    case "credit_note":
      return fill(words.creditNoteTitle, { number: invoice.number, client: client.name });
    default:
      return fill(words.invoiceTitle, { number: invoice.number ?? "", client: client.name });
  }
}

function Mark({ invoice }: { invoice: Invoice }) {
  const words = dictionaries[invoice.language];
  switch (invoice.status) {
    case "draft":
      return <Text style={[styles.mark, styles.draft]}>{words.draftMark}</Text>;
    case "credit_note":
      return <Text style={styles.mark}>{words.creditNoteMark}</Text>;
    default:
      return <Text style={styles.mark}>{words.invoiceMark}</Text>;
  }
}

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.muted}>{label}</Text>
      <Text>{children}</Text>
    </View>
  );
}

function Facts({ invoice }: { invoice: Invoice }) {
  const { language } = invoice;
  const words = dictionaries[language];
  const { invoiceDate, dueDate } = invoice.datesThatApply;
  if (invoice.status === "credit_note") {
    return (
      <View style={styles.facts}>
        <Fact label={words.creditNoteNumber}>{invoice.number}</Fact>
        <Fact label={words.creditNoteDate}>{formatDate(language, invoiceDate)}</Fact>
        <Fact label={words.creditsInvoice}>{invoice.creditedInvoice.number}</Fact>
        <Fact label={words.period}>{formatPeriod(language, invoice.period)}</Fact>
      </View>
    );
  }
  return (
    <View style={styles.facts}>
      {invoice.number !== null && <Fact label={words.invoiceNumber}>{invoice.number}</Fact>}
      <Fact label={words.invoiceDate}>{formatDate(language, invoiceDate)}</Fact>
      <Fact label={words.dueDate}>{formatDate(language, dueDate)}</Fact>
      <Fact label={words.period}>{formatPeriod(language, invoice.period)}</Fact>
    </View>
  );
}

function Closing({ invoice, seller }: Pick<InvoiceDocument, "invoice" | "seller">) {
  const { language } = invoice;
  const words = dictionaries[language];
  if (invoice.status === "credit_note") {
    const credited = invoice.creditedInvoice;
    return (
      <View style={styles.payment} wrap={false}>
        <Text>
          {fill(words.creditNoteCredits, { number: credited.number, date: formatDate(language, credited.invoiceDate) })}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.payment} wrap={false}>
      <Text>{paymentRequest(language, invoice)}</Text>
      {(seller.iban || seller.bic) && (
        <View style={styles.paymentDetails}>
          <Text style={styles.strong}>{words.paymentDetails}</Text>
          {seller.iban && <Text>IBAN {formatIban(seller.iban)}</Text>}
          {seller.bic && <Text>BIC {seller.bic}</Text>}
        </View>
      )}
    </View>
  );
}

const wholeWords = (word: string) => [word];

const breaksAfterAtAndDots = (word: string) => word.split(/(?<=[@.])/).map((string) => ({ string, hyphen: null }));

function TimeSpecification({
  language,
  lines,
  includesPeople,
}: {
  language: Language;
  lines: IdentifiedTimeLine[];
  includesPeople: boolean;
}) {
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.heading}>{dictionaries[language].timeSpecification}</Text>
      {lines.map((line) => (
        <View key={line.id} style={styles.specification}>
          <View style={styles.headRow} wrap={false}>
            <Text style={[styles.description, styles.strong]}>{line.description}</Text>
            <Text style={[styles.number, styles.strong]}>
              {formatMinutes(line.entries.reduce((sum, entry) => sum + entry.invoicedMinutes, 0))}
            </Text>
          </View>
          {line.entries.map((entry) => (
            <View key={entry.id} style={styles.row} wrap={false}>
              <Text style={styles.date}>{formatDate(language, entry.date)}</Text>
              {includesPeople && (
                <Text style={styles.person} hyphenationCallback={breaksAfterAtAndDots}>
                  {entry.person ?? ""}
                </Text>
              )}
              <Text style={styles.description}>{entry.note ?? ""}</Text>
              <Text style={styles.number}>{formatMinutes(entry.invoicedMinutes)}</Text>
            </View>
          ))}
        </View>
      ))}
    </Page>
  );
}

function rateSourceWord(status: InvoiceDocument["invoice"]["status"], source: ExchangeRate["source"], words: Dictionary) {
  if (source === "manual") return words.manualRate;
  return status === "draft" ? words.estimatedEcbRate : words.ecbRate;
}

function InvoicePdf({ document }: { document: InvoiceDocument }) {
  const { invoice, seller, client } = document;
  const { language } = invoice;
  const words = dictionaries[language];
  const timeLines = invoice.lines.filter(isTimeLine);
  const money = (amount: { amount: number; currency: string }) => formatMoney(language, amount);
  return (
    <Document title={titleOf(document)} language={language}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Address
            language={language}
            address={{ ...seller, name: seller.companyName }}
            extra={[
              seller.legalName !== seller.companyName ? seller.legalName : null,
              seller.companyRegistrationNumber &&
                fill(words.companyRegistrationNumber, { number: seller.companyRegistrationNumber }),
              seller.vatNumber && fill(words.vatNumber, { number: seller.vatNumber }),
            ]}
          />
          <Mark invoice={invoice} />
        </View>
        <View style={styles.parties}>
          <View>
            <Text style={styles.muted}>{words.billTo}</Text>
            <Address
              language={language}
              address={client}
              extra={[client.vatNumber && fill(words.vatNumber, { number: client.vatNumber })]}
            />
          </View>
          <Facts invoice={invoice} />
        </View>
        <View style={styles.headRow}>
          <Text style={[styles.description, styles.strong]}>{words.description}</Text>
          <Text style={[styles.number, styles.strong]}>{words.quantity}</Text>
          <Text style={[styles.number, styles.strong]}>{words.price}</Text>
          <Text style={[styles.number, styles.strong]}>{invoice.taxName}</Text>
          <Text style={[styles.number, styles.strong]}>{words.amount}</Text>
        </View>
        {invoice.lines.map((line) => (
          <View key={line.id} style={styles.row} wrap={false}>
            <Text style={styles.description}>{line.description}</Text>
            <Text style={styles.number}>{formatLineQuantity(language, words.hoursUnit, shownLine(line))}</Text>
            <Text style={styles.number}>{formatLinePrice(language, shownLine(line))}</Text>
            <Text style={styles.number}>
              {formatDecimal(language, vatRateFromBasisPoints(line.vatRate))}%
            </Text>
            <Text style={styles.number}>{money(line.amount)}</Text>
          </View>
        ))}
        <View style={styles.totals} wrap={false}>
          <View style={styles.total}>
            <Text style={styles.muted}>{words.subtotal}</Text>
            <Text>{money(invoice.totals.subtotal)}</Text>
          </View>
          {invoice.totals.vat.map((vat) => (
            <View key={`${vat.category}-${vat.rate}`} style={styles.total}>
              <Text style={[styles.muted, styles.totalLabel]} hyphenationCallback={wholeWords}>
                {invoice.taxMention ??
                  fill(words.taxOver, {
                    taxName: invoice.taxName,
                    rate: formatDecimal(language, vatRateFromBasisPoints(vat.rate)),
                    base: money(vat.base),
                  })}
              </Text>
              <Text>{money(vat.amount)}</Text>
            </View>
          ))}
          <View style={[styles.total, styles.grandTotal]}>
            <Text style={styles.strong}>{words.total}</Text>
            <Text style={styles.strong}>{money(invoice.totals.total)}</Text>
          </View>
          {invoice.nationalVat && (
            <View style={styles.total}>
              <Text style={[styles.muted, styles.totalLabel]} hyphenationCallback={wholeWords}>
                {fill(words.nationalTax, {
                  taxName: invoice.taxName,
                  currency: invoice.nationalVat.amount.currency,
                  rate: formatRateStatement(language, invoice.nationalVat.rate),
                  source: fill(rateSourceWord(invoice.status, invoice.nationalVat.rate.source, words), {
                    date: formatDate(language, invoice.nationalVat.rate.date),
                  }),
                })}
              </Text>
              <Text>{money(invoice.nationalVat.amount)}</Text>
            </View>
          )}
        </View>
        <Closing invoice={invoice} seller={seller} />
      </Page>
      {invoice.includesTimeSpecification && timeLines.length > 0 && (
        <TimeSpecification language={language} lines={timeLines} includesPeople={invoice.includesPeople} />
      )}
    </Document>
  );
}

export async function renderInvoicePdf(document: InvoiceDocument) {
  return new Uint8Array(await renderToBuffer(<InvoicePdf document={document} />));
}
