import { randomUUID } from "node:crypto";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { extractText, getDocumentProxy, renderPageAsImage } from "unpdf";
import { describe, expect, it } from "vitest";
import { renderInvoicePdf } from "../src/pdf/invoice-pdf";
import { formatDate } from "../src/format";
import { api, get, send, signUp } from "./api";

const november = { from: "2026-11-01", to: "2026-11-30" };

async function workspaceWithDraft() {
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
      legalName: "Huygens Holding B.V.",
      chamberOfCommerceNumber: "12345678",
      iban: "NL91ABNA0417164300",
      bic: "ABNANL2A",
      paymentTermDays: 30,
    },
    cookie,
  );
  const client = (await (
    await send(
      "POST",
      "/v1/clients",
      {
        name: "Acme",
        street: "Rue Neuve 1",
        postalCode: "1000",
        city: "Brussels",
        country: "BE",
        vatNumber: "BE0123456789",
        paymentTermDays: 14,
      },
      cookie,
    )
  ).json()) as { id: string };
  const project = (await (
    await send(
      "POST",
      "/v1/projects",
      {
        clientId: client.id,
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
      { clientId: client.id, ...november },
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
    period: { from: "2026-11-01", to: "2026-11-30" },
    lines: [
      {
        id: "l1",
        description: "Website",
        project: { id: "p", name: "Website" },
        task: null,
        original: null,
        rate: { amount: 9550, currency: "EUR" },
        minutes: 150,
        vatRate: 2100,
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
  paymentTermDays: 30,
} as unknown as Parameters<typeof renderInvoicePdf>[0];

describe("amounts on the invoice PDF", () => {
  it("separates the euro sign from the first digit", async () => {
    const page = await renderFirstPage(
      await renderInvoicePdf(document, new Date()),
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

  it("embeds every font it uses and keeps accented characters", async () => {
    const pdf = await renderInvoicePdf(document, new Date());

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

describe("/v1/invoices/{id}/pdf", () => {
  it("renders the draft as a PDF with seller, client, lines, totals and a time specification", async () => {
    const { cookie, draft } = await workspaceWithDraft();

    const dayBefore = formatDate(new Date());
    const response = await get(`/v1/invoices/${draft.id}/pdf`, { cookie });
    const dayAfter = formatDate(new Date());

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
      "Chamber of Commerce 12345678",
      "VAT BE0123456789",
      "Payment term 14 days",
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
    expect(
      [dayBefore, dayAfter].some((day) => text.includes(`Date ${day}`)),
    ).toBe(true);
    expect(text).not.toMatch(/invoice number/i);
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
      chamberOfCommerceNumber: null,
      iban: null,
      bic: null,
      paymentTermDays: 30,
    },
    client: { name: "Acme", street: "Rue Neuve 1", postalCode: "1000", city: "Brussels", country: "BE", vatNumber: null, paymentTermDays: null },
    paymentTermDays: 30,
  } as unknown as Parameters<typeof renderInvoicePdf>[0];

  async function textOfPdf(pdf: Uint8Array) {
    return (await extractText(await getDocumentProxy(pdf), { mergePages: true })).text;
  }

  it("leaves out the label of every detail that is not filled in", async () => {
    const text = await textOfPdf(await renderInvoicePdf(withoutDetails, new Date()));

    for (const label of ["Chamber of Commerce", "IBAN", "BIC", "Payment details"]) {
      expect(text).not.toContain(label);
    }
    expect(text).not.toMatch(/VAT [A-Z]{2}\d/);
  });

  it("shows the payment term of the document", async () => {
    const text = await textOfPdf(await renderInvoicePdf(withoutDetails, new Date()));

    expect(text).toContain("Payment term 30 days");
  });

  it("says day for a payment term of one day", async () => {
    const oneDay = { ...withoutDetails, paymentTermDays: 1 } as unknown as Parameters<typeof renderInvoicePdf>[0];

    const text = await textOfPdf(await renderInvoicePdf(oneDay, new Date()));

    expect(text).toContain("Payment term 1 day");
    expect(text).not.toContain("1 days");
  });

  it("does not repeat a legal name that is the company name", async () => {
    const sameName = {
      ...withoutDetails,
      seller: { ...withoutDetails.seller, legalName: "Studio Huygens" },
    } as unknown as Parameters<typeof renderInvoicePdf>[0];

    const text = await textOfPdf(await renderInvoicePdf(sameName, new Date()));

    expect(text.match(/Studio Huygens/g)).toHaveLength(1);
  });
});

describe("lines on the invoice PDF", () => {
  const entry = (id: string, note: string) => ({ id, date: "2026-11-03", durationMinutes: 60, note });
  const line = document.invoice.lines[0]!;
  const withTasks = {
    ...document,
    invoice: {
      ...document.invoice,
      lines: [
        {
          ...line,
          id: "l1",
          description: "Website, Design",
          task: { id: "t", name: "Design" },
          entries: [entry("e1", "Wireframes")],
        },
        { ...line, id: "l2", description: "Website", task: null, entries: [entry("e2", "Planning")] },
      ],
    },
  } as unknown as Parameters<typeof renderInvoicePdf>[0];

  async function pageTexts(source: Parameters<typeof renderInvoicePdf>[0]) {
    const pdf = await getDocumentProxy(await renderInvoicePdf(source, new Date()));
    return Promise.all(
      [1, 2].map(async (number) => {
        const { items } = await (await pdf.getPage(number)).getTextContent();
        return (items as { str: string }[]).map((item) => item.str).filter((text) => text.trim());
      }),
    );
  }

  it("shows each line's description, and the project name with the task name below it in the time specification", async () => {
    const [first, specification] = await pageTexts(withTasks);

    expect(first).toContain("Website, Design");
    expect(first!.filter((text) => text === "Website")).toHaveLength(1);
    const heading = specification!.indexOf("Website");
    expect(specification!.slice(heading, heading + 2)).toEqual(["Website", "Design"]);
    expect(specification!.join(" ")).not.toMatch(/[\u2013\u2014]/);
  }, 30_000);

  it("bills a changed line as changed, while the time specification shows its entries as recorded", async () => {
    const changed = {
      ...document,
      invoice: {
        ...document.invoice,
        lines: [
          {
            ...line,
            description: "Website redesign",
            minutes: 320,
            rate: { amount: 9900, currency: "EUR" },
            amount: { amount: 52800, currency: "EUR" },
            original: { minutes: 105, rate: { amount: 11000, currency: "EUR" } },
            entries: [
              { id: "e1", date: "2026-11-03", durationMinutes: 45, note: "Wireframes" },
              { id: "e2", date: "2026-11-04", durationMinutes: 60, note: "Planning" },
            ],
          },
        ],
      },
    } as unknown as Parameters<typeof renderInvoicePdf>[0];

    const [first, specification] = await pageTexts(changed);

    expect(first).toEqual(expect.arrayContaining(["Website redesign", "5:20", "€99.00", "€528.00"]));
    expect(specification).toEqual(expect.arrayContaining(["Website", "€110.00 per hour", "1:45", "0:45", "1:00"]));
    expect(specification).not.toContain("5:20");
    expect(specification).not.toContain("€99.00 per hour");
  }, 30_000);
});
