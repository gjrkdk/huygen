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
import { daysBetween, vatRateFromBasisPoints, type InvoiceDocument } from "@huygen/domain";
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

function keyOf(line: InvoiceDocument["invoice"]["lines"][number]) {
  return `${line.project.id}/${line.task?.id ?? ""}/${line.rate.currency}/${line.rate.amount}`;
}

function LineDescription({
  line,
  children,
}: {
  line: InvoiceDocument["invoice"]["lines"][number];
  children?: ReactNode;
}) {
  return (
    <View style={styles.description}>
      <Text style={children ? styles.strong : {}}>{line.project.name}</Text>
      {line.task && <Text style={styles.muted}>{line.task.name}</Text>}
      {children}
    </View>
  );
}

function paymentRequest(invoice: Invoice) {
  const { invoiceDate, dueDate } = invoice.datesThatApply;
  const termDays = daysBetween(invoiceDate, dueDate);
  const within = termDays >= 0 ? `within ${formatDays(termDays)}, ` : "";
  const quoting = invoice.status === "finalised" ? `, quoting invoice number ${invoice.number}` : "";
  return `Please pay ${within}by ${formatDate(dueDate)}${quoting}.`;
}

function TimeSpecification({ invoice }: { invoice: Invoice }) {
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.heading}>Time specification</Text>
      {invoice.lines.map((line) => (
        <View key={keyOf(line)} style={styles.specification}>
          <View style={styles.headRow} wrap={false}>
            <LineDescription line={line}>
              <Text style={styles.muted}>{formatMoney(line.rate)} per hour</Text>
            </LineDescription>
            <Text style={[styles.number, styles.strong]}>{formatMinutes(line.minutes)}</Text>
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

function InvoicePdf({ document: { invoice, seller, client } }: { document: InvoiceDocument }) {
  return (
    <Document
      title={
        invoice.status === "finalised" ? `Invoice ${invoice.number} for ${client.name}` : `Draft invoice for ${client.name}`
      }
      language="en"
    >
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
          {invoice.status === "finalised" ? (
            <Text style={styles.mark}>INVOICE</Text>
          ) : (
            <Text style={[styles.mark, styles.draft]}>DRAFT</Text>
          )}
        </View>
        <View style={styles.parties}>
          <View>
            <Text style={styles.muted}>Bill to</Text>
            <Address
              address={client}
              extra={[client.vatNumber && `VAT ${client.vatNumber}`]}
            />
          </View>
          <View style={styles.facts}>
            {invoice.status === "finalised" && (
              <View style={styles.fact}>
                <Text style={styles.muted}>Invoice number</Text>
                <Text>{invoice.number}</Text>
              </View>
            )}
            <View style={styles.fact}>
              <Text style={styles.muted}>Invoice date</Text>
              <Text>{formatDate(invoice.datesThatApply.invoiceDate)}</Text>
            </View>
            <View style={styles.fact}>
              <Text style={styles.muted}>Due date</Text>
              <Text>{formatDate(invoice.datesThatApply.dueDate)}</Text>
            </View>
            <View style={styles.fact}>
              <Text style={styles.muted}>Period</Text>
              <Text>{formatPeriod(invoice.period)}</Text>
            </View>
          </View>
        </View>
        <View style={styles.headRow}>
          <Text style={[styles.description, styles.strong]}>Project</Text>
          <Text style={[styles.number, styles.strong]}>Hours (h:mm)</Text>
          <Text style={[styles.number, styles.strong]}>Rate</Text>
          <Text style={[styles.number, styles.strong]}>VAT</Text>
          <Text style={[styles.number, styles.strong]}>Amount</Text>
        </View>
        {invoice.lines.map((line) => (
          <View key={keyOf(line)} style={styles.row} wrap={false}>
            <LineDescription line={line} />
            <Text style={styles.number}>{formatMinutes(line.minutes)}</Text>
            <Text style={styles.number}>{formatMoney(line.rate)}</Text>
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
      </Page>
      {invoice.includesTimeSpecification && <TimeSpecification invoice={invoice} />}
    </Document>
  );
}

export async function renderInvoicePdf(document: InvoiceDocument) {
  return new Uint8Array(await renderToBuffer(<InvoicePdf document={document} />));
}
