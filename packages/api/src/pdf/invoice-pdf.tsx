import type { ReactNode } from "react";
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { daysBetween, quantityFromThousandths, vatRateFromBasisPoints, type InvoiceDocument, type TimeLine } from "@huygen/domain";
import {
  formatCountry,
  formatDate,
  formatDays,
  formatIban,
  formatMinutes,
  formatMoney,
  formatPeriod,
} from "../format";

type Invoice = InvoiceDocument["invoice"];

const filePath = (url: URL) => decodeURIComponent(url.pathname);

Font.register({
  family: "Noto Sans",
  fonts: [
    {
      src: filePath(
        new URL(
          "../../assets/fonts/noto-sans-latin-400-normal.woff",
          import.meta.url,
        ),
      ),
      fontWeight: 400,
    },
    {
      src: filePath(
        new URL(
          "../../assets/fonts/noto-sans-latin-700-normal.woff",
          import.meta.url,
        ),
      ),
      fontWeight: 700,
    },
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
  facts: { width: 200 },
  fact: { flexDirection: "row", justifyContent: "space-between" },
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
});

interface PostalAddress {
  name: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
}

function Address({
  address,
  extra = [],
}: {
  address: PostalAddress;
  extra?: (string | null)[];
}) {
  const lines = [
    address.name,
    address.street,
    [address.postalCode, address.city].filter((part) => part).join(" "),
    address.country && formatCountry(address.country),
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

function quantityOf(line: Line) {
  return line.kind === "time" ? `${formatMinutes(line.minutes)} h` : quantityFromThousandths(line.quantity);
}

function priceOf(line: Line) {
  return formatMoney(line.kind === "time" ? line.rate : line.unitPrice);
}

function recordedOf(line: IdentifiedTimeLine) {
  return line.original ?? line;
}

function RecordedWork({ line, children }: { line: IdentifiedTimeLine; children: ReactNode }) {
  return (
    <View style={styles.description}>
      <Text style={styles.strong}>{line.project.name}</Text>
      {line.task && <Text style={styles.muted}>{line.task.name}</Text>}
      {children}
    </View>
  );
}

function paymentRequest(invoice: Invoice) {
  const { invoiceDate, dueDate } = invoice.datesThatApply;
  const termDays = daysBetween(invoiceDate, dueDate);
  const within = termDays >= 0 ? `within ${formatDays(termDays)}, ` : "";
  const quoting = invoice.number === null ? "" : `, quoting invoice number ${invoice.number}`;
  return `Please pay ${within}by ${formatDate(dueDate)}${quoting}.`;
}

function titleOf({ invoice, client }: InvoiceDocument) {
  switch (invoice.status) {
    case "draft":
      return `Draft invoice for ${client.name}`;
    case "credit_note":
      return `Credit note ${invoice.number} for ${client.name}`;
    default:
      return `Invoice ${invoice.number} for ${client.name}`;
  }
}

function Mark({ invoice }: { invoice: Invoice }) {
  switch (invoice.status) {
    case "draft":
      return <Text style={[styles.mark, styles.draft]}>DRAFT</Text>;
    case "credit_note":
      return <Text style={styles.mark}>CREDIT NOTE</Text>;
    default:
      return <Text style={styles.mark}>INVOICE</Text>;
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
  const { invoiceDate, dueDate } = invoice.datesThatApply;
  if (invoice.status === "credit_note") {
    return (
      <View style={styles.facts}>
        <Fact label="Credit note number">{invoice.number}</Fact>
        <Fact label="Credit note date">{formatDate(invoiceDate)}</Fact>
        <Fact label="Credits invoice">{invoice.creditedInvoice.number}</Fact>
        <Fact label="Period">{formatPeriod(invoice.period)}</Fact>
      </View>
    );
  }
  return (
    <View style={styles.facts}>
      {invoice.number !== null && <Fact label="Invoice number">{invoice.number}</Fact>}
      <Fact label="Invoice date">{formatDate(invoiceDate)}</Fact>
      <Fact label="Due date">{formatDate(dueDate)}</Fact>
      <Fact label="Period">{formatPeriod(invoice.period)}</Fact>
    </View>
  );
}

function Closing({ invoice, seller }: Pick<InvoiceDocument, "invoice" | "seller">) {
  if (invoice.status === "credit_note") {
    const credited = invoice.creditedInvoice;
    return (
      <View style={styles.payment} wrap={false}>
        <Text>
          This credit note credits invoice {credited.number} of {formatDate(credited.invoiceDate)} in full.
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.payment} wrap={false}>
      <Text>{paymentRequest(invoice)}</Text>
      {(seller.iban || seller.bic) && (
        <View style={styles.paymentDetails}>
          <Text style={styles.strong}>Payment details</Text>
          {seller.iban && <Text>IBAN {formatIban(seller.iban)}</Text>}
          {seller.bic && <Text>BIC {seller.bic}</Text>}
        </View>
      )}
    </View>
  );
}

function TimeSpecification({ lines }: { lines: IdentifiedTimeLine[] }) {
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.heading}>Time specification</Text>
      {lines.map((line) => (
        <View key={line.id} style={styles.specification}>
          <View style={styles.headRow} wrap={false}>
            <RecordedWork line={line}>
              <Text style={styles.muted}>{formatMoney(recordedOf(line).rate)} per hour</Text>
            </RecordedWork>
            <Text style={[styles.number, styles.strong]}>{formatMinutes(recordedOf(line).minutes)}</Text>
          </View>
          {line.entries.map((entry) => (
            <View key={entry.id} style={styles.row} wrap={false}>
              <Text style={styles.date}>{formatDate(entry.date)}</Text>
              <Text style={styles.description}>{entry.note ?? ""}</Text>
              <Text style={styles.number}>{formatMinutes(entry.invoicedMinutes)}</Text>
            </View>
          ))}
        </View>
      ))}
    </Page>
  );
}

function InvoicePdf({ document }: { document: InvoiceDocument }) {
  const { invoice, seller, client } = document;
  const timeLines = invoice.lines.filter(isTimeLine);
  return (
    <Document title={titleOf(document)} language="en">
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Address
            address={{ ...seller, name: seller.companyName }}
            extra={[
              seller.legalName !== seller.companyName ? seller.legalName : null,
              seller.chamberOfCommerceNumber &&
                `Chamber of Commerce ${seller.chamberOfCommerceNumber}`,
              seller.vatNumber && `VAT ${seller.vatNumber}`,
            ]}
          />
          <Mark invoice={invoice} />
        </View>
        <View style={styles.parties}>
          <View>
            <Text style={styles.muted}>Bill to</Text>
            <Address
              address={client}
              extra={[client.vatNumber && `VAT ${client.vatNumber}`]}
            />
          </View>
          <Facts invoice={invoice} />
        </View>
        <View style={styles.headRow}>
          <Text style={[styles.description, styles.strong]}>Description</Text>
          <Text style={[styles.number, styles.strong]}>Quantity</Text>
          <Text style={[styles.number, styles.strong]}>Price</Text>
          <Text style={[styles.number, styles.strong]}>VAT</Text>
          <Text style={[styles.number, styles.strong]}>Amount</Text>
        </View>
        {invoice.lines.map((line) => (
          <View key={line.id} style={styles.row} wrap={false}>
            <Text style={styles.description}>{line.description}</Text>
            <Text style={styles.number}>{quantityOf(line)}</Text>
            <Text style={styles.number}>{priceOf(line)}</Text>
            <Text style={styles.number}>
              {vatRateFromBasisPoints(line.vatRate)}%
            </Text>
            <Text style={styles.number}>{formatMoney(line.amount)}</Text>
          </View>
        ))}
        <View style={styles.totals} wrap={false}>
          <View style={styles.total}>
            <Text style={styles.muted}>Subtotal</Text>
            <Text>{formatMoney(invoice.totals.subtotal)}</Text>
          </View>
          {invoice.totals.vat.map((vat) => (
            <View key={vat.rate} style={styles.total}>
              <Text style={styles.muted}>
                VAT {vatRateFromBasisPoints(vat.rate)}% over{" "}
                {formatMoney(vat.base)}
              </Text>
              <Text>{formatMoney(vat.amount)}</Text>
            </View>
          ))}
          <View style={[styles.total, styles.grandTotal]}>
            <Text style={styles.strong}>Total</Text>
            <Text style={styles.strong}>
              {formatMoney(invoice.totals.total)}
            </Text>
          </View>
        </View>
        <Closing invoice={invoice} seller={seller} />
      </Page>
      {invoice.includesTimeSpecification && timeLines.length > 0 && <TimeSpecification lines={timeLines} />}
    </Document>
  );
}

export async function renderInvoicePdf(document: InvoiceDocument) {
  return new Uint8Array(await renderToBuffer(<InvoicePdf document={document} />));
}
