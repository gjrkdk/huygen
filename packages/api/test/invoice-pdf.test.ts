import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { extractText, getDocumentProxy, renderPageAsImage } from "unpdf";
import { describe, expect, it } from "vitest";
import { fontFiles, renderInvoicePdf } from "../src/pdf/invoice-pdf";
import { api, get, send, signUp } from "./api";

const november = { from: "2026-11-01", to: "2026-11-30" };

const brussels = {
  name: "Acme",
  street: "Rue Neuve 1",
  postalCode: "1000",
  city: "Brussels",
  country: "BE",
  vatNumber: "BE0123456789",
  paymentTermDays: 14,
};

async function workspaceWithDraft(
  client: {
    country?: string;
    vatNumber: string | null;
    fixedTaxTreatment?: { kind: "exempt"; reason: string };
    language?: string;
  } = { vatNumber: null },
) {
  const { cookie } = await signUp();
  await send(
    "PUT",
    "/v1/workspace/settings",
    {
      companyName: "Studio Huygens",
      street: "Prinsengracht 2",
      postalCode: "1016 GA",
      city: "Amsterdam",
      country: "NL",
      vatNumber: "NL123456789B01",
      defaultVatRate: "21",
      taxName: "BTW",
      legalName: "Huygens Holding B.V.",
      companyRegistrationNumber: "12345678",
      iban: "NL91ABNA0417164300",
      bic: "ABNANL2A",
      paymentTermDays: 30,
    },
    cookie,
  );
  const added = (await (
    await send("POST", "/v1/clients", { ...brussels, ...client }, cookie)
  ).json()) as { id: string };
  const project = (await (
    await send(
      "POST",
      "/v1/projects",
      {
        clientId: added.id,
        name: "Website",
        hourlyRate: { amount: 9550, currency: "EUR" },
      },
      cookie,
    )
  ).json()) as { id: string };
  for (const [date, duration, note] of [
    ["2026-11-03", "1:30", "Kick-off"],
    ["2026-11-10", "1:00", "Design review"],
  ]) {
    await send(
      "POST",
      "/v1/time-entries",
      { projectId: project.id, date, duration, note },
      cookie,
    );
  }
  const draft = (await (
    await send(
      "POST",
      "/v1/invoices",
      { clientId: added.id, ...november },
      cookie,
    )
  ).json()) as {
    id: string;
  };
  return { cookie, draft };
}

async function textOf(response: Response) {
  const pdf = await getDocumentProxy(
    new Uint8Array(await response.arrayBuffer()),
  );
  return (await extractText(pdf, { mergePages: true })).text;
}

const scale = 8;

async function renderFirstPage(pdf: Uint8Array) {
  const document = await getDocumentProxy(pdf.slice());
  const { items } = await (await document.getPage(1)).getTextContent();
  const image = await loadImage(
    Buffer.from(
      await renderPageAsImage(document, 1, {
        canvasImport: () => import("@napi-rs/canvas"),
        scale,
      }),
    ),
  );
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return {
    items: items as {
      str: string;
      transform: number[];
      width: number;
      height: number;
    }[],
    context,
    pageHeight: image.height / scale,
  };
}

type FirstPage = Awaited<ReturnType<typeof renderFirstPage>>;

function inkRuns({ items, context, pageHeight }: FirstPage, text: string) {
  const item = items.find((candidate) => candidate.str === text);
  expect(item, `${text} is on the first page`).toBeDefined();
  if (!item) return [];
  const [, , , , x = 0, y = 0] = item.transform;
  const left = Math.floor((x - 1) * scale);
  const right = Math.ceil((x + item.width + 1) * scale);
  const top = Math.floor((pageHeight - y - item.height) * scale);
  const bottom = Math.ceil((pageHeight - y + item.height * 0.25) * scale);
  const pixels = context.getImageData(left, top, right - left, bottom - top);
  const runs: { from: number; to: number }[] = [];
  for (let x = 0; x < pixels.width; x++) {
    let inked = false;
    for (let y = 0; y < pixels.height && !inked; y++) {
      const offset = (y * pixels.width + x) * 4;
      inked = [0, 1, 2].some(
        (channel) => (pixels.data[offset + channel] ?? 255) < 160,
      );
    }
    const last = runs[runs.length - 1];
    if (!inked) continue;
    if (last && last.to === x - 1) last.to = x;
    else runs.push({ from: x, to: x });
  }
  return runs;
}

function fontsOf(pdf: Uint8Array) {
  const source = Buffer.from(pdf).toString("latin1");
  return {
    names: [...source.matchAll(/\/BaseFont \/(\S+)/g)].map(
      (match) => match[1] ?? "",
    ),
    embedded: [...source.matchAll(/\/FontFile\d?\b/g)].length,
  };
}

const document = {
  invoice: {
    language: "en",
    number: null,
    period: { from: "2026-11-01", to: "2026-11-30" },
    includesTimeSpecification: true,
    taxTreatment: { kind: "standard" },
    paymentTermDays: 30,
    datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2027-01-09" },
    taxName: "VAT",
    lines: [
      {
        id: "l1",
        kind: "time" as const,
        description: "Website",
        project: { id: "p", name: "Website" },
        task: null,
        original: null,
        rate: { amount: 9550, currency: "EUR" },
        minutes: 150,
        vatRate: 2100,
        taxCategory: "S",
        amount: { amount: 23875, currency: "EUR" },
        entries: [],
      },
    ],
    totals: {
      subtotal: { amount: 23875, currency: "EUR" },
      vat: [],
      total: { amount: 28650, currency: "EUR" },
    },
  },
  seller: { companyName: "Studio Huygens" },
  client: { name: "Ørsted Müller Straße é" },
} as unknown as Parameters<typeof renderInvoicePdf>[0];

describe("amounts on the invoice PDF", () => {
  it("separates the euro sign from the first digit", async () => {
    const page = await renderFirstPage(
      await renderInvoicePdf(document),
    );

    for (const amount of ["€95.50", "€238.75", "€286.50"]) {
      const runs = inkRuns(page, amount);
      expect(
        runs.length,
        `${amount} has a euro sign and five more glyphs`,
      ).toBeGreaterThanOrEqual(6);
      const [euro, digit] = runs;
      if (!euro || !digit) throw new Error(`${amount} has no glyphs`);
      const euroWidth = euro.to - euro.from;
      expect(
        euroWidth,
        `${amount} starts with a euro sign wider than a digit stroke`,
      ).toBeGreaterThan(2 * scale);
      expect(
        digit.from - euro.to,
        `${amount} has a gap after the euro sign`,
      ).toBeGreaterThanOrEqual(1);
    }
  }, 30_000);

  it("keeps a long tax mention clear of its amount", async () => {
    const amount = { amount: 0, currency: "EUR" };
    const page = await renderFirstPage(
      await renderInvoicePdf({
        ...document,
        invoice: {
          ...document.invoice,
          taxMention: "Exempt from VAT: Medical care under article 11 of the VAT Act",
          totals: { ...document.invoice.totals, vat: [{ category: "E", rate: 0, base: amount, amount }] },
        },
      } as Parameters<typeof renderInvoicePdf>[0]),
    );

    const zero = page.items.find(({ str }) => str === "€0.00");
    expect(zero).toBeDefined();
    const [, , , , zeroLeft = 0, zeroBaseline = 0] = zero!.transform;
    const mention = page.items.filter(({ str, transform }) => str.trim() && str !== "€0.00" && transform[5] === zeroBaseline);
    expect(mention.length).toBeGreaterThan(0);
    for (const { transform, width } of mention) {
      expect((transform[4] ?? 0) + width).toBeLessThan(zeroLeft - 4);
    }
    const text = page.items.map(({ str }) => str).join(" ").replace(/\s+/g, " ");
    expect(text).toContain("Exempt from VAT: Medical care under article 11 of the VAT Act");
  }, 30_000);

  it("reads its fonts from disk", async () => {
    for (const path of Object.values(fontFiles)) {
      const bytes = await readFile(path);
      expect(bytes.subarray(0, 4).toString("latin1")).toBe("wOFF");
    }
  });

  it("embeds every font it uses and keeps accented characters", async () => {
    const pdf = await renderInvoicePdf(document);

    const fonts = fontsOf(pdf);
    expect(fonts.names.length).toBeGreaterThan(0);
    expect(fonts.embedded).toBeGreaterThan(0);
    expect(
      fonts.names.filter((name) =>
        /^(Helvetica|Times|Courier|Symbol|ZapfDingbats)/.test(name),
      ),
    ).toEqual([]);
    const text = (
      await extractText(await getDocumentProxy(pdf.slice()), {
        mergePages: true,
      })
    ).text;
    expect(text).toContain("Ørsted Müller Straße é");
    expect(text).toContain("€95.50");
  });
});

describe("the PDF of each tax treatment", () => {
  const euros = (amount: number) => ({ amount, currency: "EUR" });

  it.each([
    {
      treatment: "reverse charge",
      client: { vatNumber: "BE0123456789" },
      lines: [],
      expected: ["VAT NL123456789B01", "VAT BE0123456789", "Subtotal €238.75", "0%", "Reverse charge €0.00", "Total €238.75"],
      absent: ["21%", "VAT 0% over"],
    },
    {
      treatment: "outside the scope of VAT",
      client: { country: "US", vatNumber: "98-7654321" },
      lines: [],
      expected: ["VAT NL123456789B01", "VAT 98-7654321", "United States", "0%", "Outside the scope of VAT €0.00", "Total €238.75"],
      absent: ["21%", "VAT 0% over"],
    },
    {
      treatment: "outside the scope of VAT without a client VAT number",
      client: { country: "US", vatNumber: null },
      lines: [],
      expected: ["VAT NL123456789B01", "United States", "0%", "Outside the scope of VAT €0.00", "Total €238.75"],
      absent: ["21%", "VAT 0% over"],
    },
    {
      treatment: "an exemption",
      client: { vatNumber: "BE0123456789", fixedTaxTreatment: { kind: "exempt", reason: "Medical care" } as const },
      lines: [],
      expected: ["VAT NL123456789B01", "VAT BE0123456789", "0%", "Exempt from VAT: Medical care €0.00", "Total €238.75"],
      absent: ["21%", "VAT 0% over", "Reverse charge"],
    },
    {
      treatment: "standard tax at mixed rates",
      client: { country: "NL", vatNumber: "NL987654321B01" },
      lines: [
        { description: "Printed manual", quantity: "2", unitPrice: euros(2500), vatRate: "9" },
        { description: "Export shipping", quantity: "1", unitPrice: euros(1000), vatRate: "0" },
      ],
      expected: [
        "VAT NL123456789B01",
        "VAT NL987654321B01",
        "Subtotal €298.75",
        "VAT 21% over €238.75 €50.14",
        "VAT 9% over €50.00 €4.50",
        "VAT 0% over €10.00 €0.00",
        "Total €353.39",
      ],
      absent: ["Reverse charge", "Outside the scope", "Exempt from"],
    },
  ])("shows $treatment with the tax name, the mention, the VAT numbers and the totals", async ({ client, lines, expected, absent }) => {
    const { cookie, draft } = await workspaceWithDraft(client);
    for (const line of lines) {
      expect((await send("POST", `/v1/invoices/${draft.id}/lines`, line, cookie)).status).toBe(201);
    }
    const finalised = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);
    expect(finalised.status).toBe(200);

    const text = (await textOf(await get(`/v1/invoices/${draft.id}/pdf`, { cookie }))).replace(/\s+/g, " ");

    expect(text).toMatch(/Price VAT Amount/);
    expect(text).not.toMatch(/[\u2013\u2014]/);
    for (const part of expected) expect(text).toContain(part);
    for (const part of absent) expect(text).not.toContain(part);
  });
});

describe("the PDF of each tax treatment in each language", () => {
  const treatments = {
    standard: { country: "NL", vatNumber: "NL987654321B01" },
    reverseCharge: { vatNumber: "BE0123456789" },
    outsideScope: { country: "US", vatNumber: null },
    exempt: { vatNumber: "BE0123456789", fixedTaxTreatment: { kind: "exempt", reason: "Medical care" } as const },
  };

  const expectations = {
    en: {
      standard: ["Price VAT Amount", "VAT 21% over €238.75 €50.14"],
      reverseCharge: ["Price VAT Amount", "Reverse charge €0.00"],
      outsideScope: ["Outside the scope of VAT €0.00"],
      exempt: ["Exempt from VAT: Medical care €0.00"],
    },
    nl: {
      standard: ["Prijs btw Bedrag", "btw 21% over € 238,75 € 50,14"],
      reverseCharge: ["Prijs btw Bedrag", "Btw verlegd € 0,00"],
      outsideScope: ["Btw niet van toepassing € 0,00"],
      exempt: ["Vrijgesteld van btw: Medical care € 0,00"],
    },
    de: {
      standard: ["Preis USt. Betrag", "USt. 21% auf 238,75 € 50,14 €"],
      reverseCharge: ["Preis USt. Betrag", "Steuerschuldnerschaft des Leistungsempfängers 0,00 €"],
      outsideScope: ["Nicht steuerbar 0,00 €"],
      exempt: ["Steuerfrei: Medical care 0,00 €"],
    },
    fr: {
      standard: ["Prix TVA Montant", "TVA 21% sur 238,75 € 50,14 €"],
      reverseCharge: ["Prix TVA Montant", "Autoliquidation 0,00 €"],
      outsideScope: ["Hors du champ d'application de la TVA 0,00 €"],
      exempt: ["Exonéré de TVA : Medical care 0,00 €"],
    },
  };

  const cases = Object.entries(expectations).flatMap(([language, byTreatment]) =>
    Object.entries(byTreatment).map(([treatment, expected]) => ({ language, treatment: treatment as keyof typeof treatments, expected })),
  );

  it.each(cases)("shows $treatment in $language with its legal mention and word for the tax", async ({ language, treatment, expected }) => {
    const { cookie, draft } = await workspaceWithDraft({ ...treatments[treatment], language });
    const finalised = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);
    expect(finalised.status).toBe(200);

    const text = (await textOf(await get(`/v1/invoices/${draft.id}/pdf`, { cookie }))).replace(/\s+/g, " ");

    for (const part of expected) expect(text).toContain(part);
    expect(text).not.toMatch(/[\u2013\u2014]/);
  }, 30_000);
});

describe("the French mention outside the scope of VAT", () => {
  it("cites French law on the PDF and in the XML only for a workspace in France", async () => {
    const { cookie, draft } = await workspaceWithDraft({ country: "US", vatNumber: null, language: "fr" });
    const paris = {
      companyName: "Studio Huygens",
      street: "1 rue de Rivoli",
      postalCode: "75001",
      city: "Paris",
      country: "FR",
      vatNumber: "FR40303265045",
      defaultVatRate: "20",
      taxName: "TVA",
      paymentTermDays: 30,
    };
    expect((await send("PUT", "/v1/workspace/settings", paris, cookie)).status).toBe(200);
    expect((await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie)).status).toBe(200);

    const pdf = (await textOf(await get(`/v1/invoices/${draft.id}/pdf`, { cookie }))).replace(/\s+/g, " ");
    const xml = await (await get(`/v1/invoices/${draft.id}/xml`, { cookie })).text();

    expect(pdf).toContain("TVA non applicable, art. 259-1 du CGI");
    expect(xml).toContain("<cbc:TaxExemptionReason>TVA non applicable, art. 259-1 du CGI</cbc:TaxExemptionReason>");
  }, 30_000);
});

describe("/v1/invoices/{id}/pdf", () => {
  it("renders the draft as a PDF with seller, client, lines, totals and a time specification", async () => {
    const { cookie, draft } = await workspaceWithDraft();

    const response = await get(`/v1/invoices/${draft.id}/pdf?today=2026-12-10`, { cookie });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="draft-invoice-2026-11-01-2026-11-30.pdf"',
    );
    const text = await textOf(response);
    expect(text).not.toMatch(/[\u2013\u2014]/);
    for (const expected of [
      "DRAFT",
      "Studio Huygens",
      "Prinsengracht 2",
      "1016 GA Amsterdam",
      "Netherlands",
      "NL123456789B01",
      "Acme",
      "Rue Neuve 1",
      "1000 Brussels",
      "Belgium",
      "1 Nov 2026 to 30 Nov 2026",
      "Website",
      "2:30",
      "€95.50",
      "21%",
      "€238.75",
      "VAT 21% over €238.75",
      "€50.14",
      "€288.89",
      "Huygens Holding B.V.",
      "Company registration number 12345678",
      "Invoice date 10 Dec 2026",
      "Due date 24 Dec 2026",
      "Please pay within 14 days, by 24 Dec 2026.",
      "IBAN NL91 ABNA 0417 1643 00",
      "BIC ABNANL2A",
      "Time specification",
      "3 Nov 2026",
      "Kick-off",
      "1:30",
      "10 Nov 2026",
      "Design review",
      "1:00",
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toMatch(/invoice number/i);
    expect(text).not.toMatch(/Chamber of Commerce/);
    expect(text.indexOf("Time specification")).toBeGreaterThan(
      text.indexOf("€288.89"),
    );
  });

  it("does not render the draft of another workspace", async () => {
    const { draft } = await workspaceWithDraft();
    const stranger = await signUp();

    const response = await get(`/v1/invoices/${draft.id}/pdf`, {
      cookie: stranger.cookie,
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "There is no such invoice.",
    });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request(`/v1/invoices/${randomUUID()}/pdf`)).status).toBe(
      401,
    );
  });
});

describe("the PDF of a finalised invoice", () => {
  it("is made once at finalising, shows the number and no DRAFT mark, and is the same file at every download", async () => {
    const { cookie, draft } = await workspaceWithDraft();
    const finalised = await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);
    expect(finalised.status).toBe(200);

    const first = await get(`/v1/invoices/${draft.id}/pdf?today=2027-01-20`, { cookie });
    const second = await get(`/v1/invoices/${draft.id}/pdf`, { cookie });

    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("application/pdf");
    expect(first.headers.get("content-disposition")).toBe('attachment; filename="Invoice-2026-0001.pdf"');
    const bytes = new Uint8Array(await first.arrayBuffer());
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(bytes);
    const text = (await extractText(await getDocumentProxy(bytes.slice()), { mergePages: true })).text;
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(text).not.toContain("DRAFT");
    for (const expected of [
      "INVOICE",
      "Invoice number 2026-0001",
      "Invoice date 10 Dec 2026",
      "Due date 24 Dec 2026",
      "Studio Huygens",
      "Acme",
      "€288.89",
      "Please pay within 14 days, by 24 Dec 2026, quoting invoice number 2026-0001.",
      "IBAN NL91 ABNA 0417 1643 00",
    ]) {
      expect(text).toContain(expected);
    }
  });
});

describe("the PDF of a credit note", () => {
  it("says CREDIT NOTE, names the credited invoice, shows negative amounts and is the same file at every download", async () => {
    const { cookie, draft } = await workspaceWithDraft();
    await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-01`, {}, cookie);
    const creditNote = (await (await send("POST", `/v1/invoices/${draft.id}/credit?today=2026-12-10`, {}, cookie)).json()) as {
      id: string;
    };

    const first = await get(`/v1/invoices/${creditNote.id}/pdf?today=2027-01-20`, { cookie });
    const second = await get(`/v1/invoices/${creditNote.id}/pdf`, { cookie });

    expect(first.status).toBe(200);
    expect(first.headers.get("content-disposition")).toBe('attachment; filename="Credit-note-2026-0002.pdf"');
    const bytes = new Uint8Array(await first.arrayBuffer());
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(bytes);
    const text = (await extractText(await getDocumentProxy(bytes.slice()), { mergePages: true })).text;
    expect(text).not.toMatch(/[\u2013\u2014]/);
    for (const expected of [
      "CREDIT NOTE",
      "Credit note number 2026-0002",
      "Credit note date 10 Dec 2026",
      "Credits invoice 2026-0001",
      "This credit note credits invoice 2026-0001 of 1 Dec 2026 in full.",
      "Studio Huygens",
      "Acme",
      "Website",
      "-2:30",
      "€95.50",
      "-€238.75",
      "VAT 21% over -€238.75",
      "-€50.14",
      "-€288.89",
    ]) {
      expect(text).toContain(expected);
    }
    for (const absent of ["DRAFT", "Please pay", "Due date", "Time specification"]) {
      expect(text).not.toContain(absent);
    }
  });

  it("leaves the PDF of the credited invoice unchanged", async () => {
    const { cookie, draft } = await workspaceWithDraft();
    await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-01`, {}, cookie);
    const before = new Uint8Array(await (await get(`/v1/invoices/${draft.id}/pdf`, { cookie })).arrayBuffer());

    await send("POST", `/v1/invoices/${draft.id}/credit?today=2026-12-10`, {}, cookie);

    const after = await get(`/v1/invoices/${draft.id}/pdf`, { cookie });
    expect(after.headers.get("content-disposition")).toBe('attachment; filename="Invoice-2026-0001.pdf"');
    expect(new Uint8Array(await after.arrayBuffer())).toEqual(before);
  });
});

describe("invoice details on the PDF", () => {
  const withoutDetails = {
    ...document,
    seller: {
      companyName: "Studio Huygens",
      street: null,
      postalCode: null,
      city: null,
      country: null,
      vatNumber: null,
      legalName: null,
      companyRegistrationNumber: null,
      iban: null,
      bic: null,
      paymentTermDays: 30,
    },
    client: { name: "Acme", street: "Rue Neuve 1", postalCode: "1000", city: "Brussels", country: "BE", vatNumber: null, paymentTermDays: null },
  } as unknown as Parameters<typeof renderInvoicePdf>[0];

  async function textOfPdf(pdf: Uint8Array) {
    return (await extractText(await getDocumentProxy(pdf), { mergePages: true })).text;
  }

  it("leaves out the label of every detail that is not filled in", async () => {
    const text = await textOfPdf(await renderInvoicePdf(withoutDetails));

    for (const label of ["Company registration number", "IBAN", "BIC", "Payment details"]) {
      expect(text).not.toContain(label);
    }
    expect(text).not.toMatch(/VAT [A-Z]{2}\d/);
  });

  function withInvoice(invoice: object) {
    return { ...withoutDetails, invoice: { ...withoutDetails.invoice, ...invoice } } as unknown as Parameters<
      typeof renderInvoicePdf
    >[0];
  }

  it("names the tax by the workspace's tax name in the line heading and the totals", async () => {
    const text = await textOfPdf(
      await renderInvoicePdf(
        withInvoice({
          taxName: "Sales tax",
          totals: {
            subtotal: { amount: 23875, currency: "EUR" },
            vat: [{ rate: 2100, base: { amount: 23875, currency: "EUR" }, amount: { amount: 5014, currency: "EUR" } }],
            total: { amount: 28889, currency: "EUR" },
          },
        }),
      ),
    );

    expect(text).toContain("Sales tax 21% over €238.75");
    expect(text).toMatch(/Price\s+Sales tax\s+Amount/);
  });

  it.each([
    ["US", "JP", "United States", "Japan"],
    ["CH", "AU", "Switzerland", "Australia"],
  ])("shows the countries %s and %s of the workspace and the client by name", async (sellerCountry, clientCountry, sellerName, clientName) => {
    const text = await textOfPdf(
      await renderInvoicePdf({
        ...withoutDetails,
        seller: { ...withoutDetails.seller, country: sellerCountry },
        client: { ...withoutDetails.client, country: clientCountry },
      }),
    );

    expect(text).toContain(sellerName);
    expect(text).toContain(clientName);
  });

  it("shows the invoice date and the due date, and asks to pay within the term", async () => {
    const text = await textOfPdf(await renderInvoicePdf(withoutDetails));

    expect(text).toContain("Invoice date 10 Dec 2026");
    expect(text).toContain("Due date 9 Jan 2027");
    expect(text).toContain("Please pay within 30 days, by 9 Jan 2027.");
    expect(text).not.toMatch(/invoice number/i);
  });

  it("says day for a term of one day", async () => {
    const text = await textOfPdf(
      await renderInvoicePdf(withInvoice({ datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2026-12-11" } })),
    );

    expect(text).toContain("Please pay within 1 day, by 11 Dec 2026.");
    expect(text).not.toContain("1 days");
  });

  it("takes the term from a chosen due date and only asks to pay by a due date before the invoice date", async () => {
    const chosen = await textOfPdf(
      await renderInvoicePdf(withInvoice({ datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2026-12-17" } })),
    );
    const before = await textOfPdf(
      await renderInvoicePdf(withInvoice({ datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2026-12-01" } })),
    );

    expect(chosen).toContain("Please pay within 7 days, by 17 Dec 2026.");
    expect(before).toContain("Please pay by 1 Dec 2026.");
    expect(before).not.toContain("within");
  });

  it("quotes the invoice number in the payment line once there is one", async () => {
    const text = await textOfPdf(await renderInvoicePdf(withInvoice({ status: "finalised", number: "2026-0001" })));

    expect(text).toContain("Please pay within 30 days, by 9 Jan 2027, quoting invoice number 2026-0001.");
  });

  it("leaves out the time specification when the draft says so", async () => {
    const entries = [{ id: "e1", date: "2026-11-03", durationMinutes: 60, note: "Wireframes", invoicedMinutes: 60 }];
    const lines = withoutDetails.invoice.lines.map((line) => ({ ...line, entries }));
    const pdf = await getDocumentProxy(await renderInvoicePdf(withInvoice({ lines, includesTimeSpecification: false })));

    expect(pdf.numPages).toBe(1);
    const text = (await extractText(pdf, { mergePages: true })).text;
    expect(text).not.toContain("Time specification");
    expect(text).not.toContain("Wireframes");
  });

  it("does not repeat a legal name that is the company name", async () => {
    const sameName = {
      ...withoutDetails,
      seller: { ...withoutDetails.seller, legalName: "Studio Huygens" },
    } as unknown as Parameters<typeof renderInvoicePdf>[0];

    const text = await textOfPdf(await renderInvoicePdf(sameName));

    expect(text.match(/Studio Huygens/g)).toHaveLength(1);
  });
});

describe("lines on the invoice PDF", () => {
  const entry = (id: string, note: string) => ({ id, date: "2026-11-03", durationMinutes: 60, note, invoicedMinutes: 60 });
  const line = document.invoice.lines[0]!;
  const withTasks = {
    ...document,
    invoice: {
      ...document.invoice,
      lines: [
        {
          ...line,
          id: "l1",
          kind: "time" as const,
          description: "Website, Design",
          task: { id: "t", name: "Design" },
          entries: [entry("e1", "Wireframes")],
        },
        { ...line, id: "l2", description: "Website", task: null, entries: [entry("e2", "Planning")] },
      ],
    },
  } as unknown as Parameters<typeof renderInvoicePdf>[0];

  async function pageTexts(source: Parameters<typeof renderInvoicePdf>[0]) {
    const pdf = await getDocumentProxy(await renderInvoicePdf(source));
    return Promise.all(
      [1, 2].map(async (number) => {
        const { items } = await (await pdf.getPage(number)).getTextContent();
        return (items as { str: string }[]).map((item) => item.str).filter((text) => text.trim());
      }),
    );
  }

  it("heads each block of the time specification with the description of its line, without an hourly rate", async () => {
    const [first, specification] = await pageTexts(withTasks);

    expect(first).toContain("Website, Design");
    const heading = specification!.indexOf("Website, Design");
    expect(heading).toBeGreaterThan(-1);
    expect(specification).toContain("Website");
    expect(specification).not.toContain("Design");
    expect(specification!.some((text) => /per hour/.test(text))).toBe(false);
    expect(specification!.join(" ")).not.toMatch(/[\u2013\u2014]/);
  }, 30_000);

  it("follows an edited line: its description heads the block and the total is the sum of the entries shown", async () => {
    const changed = {
      ...document,
      invoice: {
        ...document.invoice,
        lines: [
          {
            ...line,
            description: "Website redesign",
            minutes: 360,
            rate: { amount: 12000, currency: "EUR" },
            amount: { amount: 72000, currency: "EUR" },
            original: { minutes: 105, rate: { amount: 11000, currency: "EUR" } },
            entries: [
              { id: "e1", date: "2026-11-03", durationMinutes: 45, note: "Wireframes", invoicedMinutes: 45 },
              { id: "e2", date: "2026-11-04", durationMinutes: 60, note: "Planning", invoicedMinutes: 60 },
            ],
          },
        ],
      },
    } as unknown as Parameters<typeof renderInvoicePdf>[0];

    const [first, specification] = await pageTexts(changed);

    expect(first).toEqual(expect.arrayContaining(["Website redesign", "6:00 h", "€120.00", "€720.00"]));
    expect(specification).toEqual(expect.arrayContaining(["Website redesign", "1:45", "0:45", "1:00"]));
    expect(specification).not.toContain("Website");
    expect(specification).not.toContain("6:00");
    expect(specification!.some((text) => /per hour|€/.test(text))).toBe(false);
  }, 30_000);
});

describe("the time specification on the invoice PDF", () => {
  it("shows the billed minutes of each entry, not its real duration", async () => {
    const rounded = {
      ...document,
      invoice: {
        ...document.invoice,
        lines: [
          {
            ...document.invoice.lines[0]!,
            minutes: 15,
            entries: [{ id: "e", date: "2026-11-03", durationMinutes: 7, note: "Call", invoicedMinutes: 15 }],
          },
        ],
      },
    } as unknown as Parameters<typeof renderInvoicePdf>[0];
    const pdf = await getDocumentProxy(await renderInvoicePdf(rounded));

    const { items } = await (await pdf.getPage(2)).getTextContent();
    const specification = (items as { str: string }[]).map((item) => item.str);

    expect(specification.filter((text) => text === "0:15")).toHaveLength(2);
    expect(specification).not.toContain("0:07");
  }, 30_000);

  async function specificationItemsOf(includesPeople: boolean, secondPerson = "constantijn@example.com") {
    const entries = [
      { id: "e1", date: "2026-11-03", durationMinutes: 60, note: "Wireframes", invoicedMinutes: 60, person: "Christiaan Huygens" },
      { id: "e2", date: "2026-11-04", durationMinutes: 90, note: "Planning", invoicedMinutes: 90, person: secondPerson },
    ];
    const source = {
      ...document,
      invoice: { ...document.invoice, includesPeople, lines: [{ ...document.invoice.lines[0]!, entries }] },
    } as unknown as Parameters<typeof renderInvoicePdf>[0];
    const pdf = await getDocumentProxy(await renderInvoicePdf(source));
    const { items } = await (await pdf.getPage(2)).getTextContent();
    return (items as { str: string; transform: number[]; width: number }[]).filter((item) => item.str.trim());
  }

  async function specificationOf(includesPeople: boolean) {
    return (await specificationItemsOf(includesPeople)).map((item) => item.str);
  }

  it("shows the person who did each entry when the invoice says so", async () => {
    const specification = await specificationOf(true);

    expect(specification).toEqual(expect.arrayContaining(["Christiaan Huygens", "Wireframes", "constantijn@example.com", "Planning"]));
    expect(specification.indexOf("Christiaan Huygens")).toBeLessThan(specification.indexOf("constantijn@example.com"));
    expect(specification.join(" ")).not.toMatch(/[\u2013\u2014]/);
  }, 30_000);

  it("breaks a long email address after its @ or a dot, without a hyphen and within its column", async () => {
    const address = "constantijn.huygens.junior@studiohuygensamsterdam.example.com";
    const items = await specificationItemsOf(true, address);

    const note = items.find((item) => item.str === "Planning")!;
    const parts = items.filter((item) => address.includes(item.str));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.map((item) => item.str).join("")).toBe(address);
    for (const part of parts) expect(part.transform[4]! + part.width).toBeLessThanOrEqual(note.transform[4]!);
  }, 30_000);

  it("leaves the people out by default", async () => {
    const specification = await specificationOf(false);

    expect(specification).toEqual(expect.arrayContaining(["Wireframes", "Planning"]));
    expect(specification).not.toContain("Christiaan Huygens");
    expect(specification).not.toContain("constantijn@example.com");
  }, 30_000);
});
