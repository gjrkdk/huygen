import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { Forbidden, createIdentity, type Actor } from "./identity";
import { InvalidInput } from "../invalid-input";
import { updateWorkspaceSettings, type WorkspaceSettingsInput } from "./workspace-settings";
import { fakePeppolTransport } from "../billing/fake-peppol-transport";
import { PeppolUnavailable, connectToPeppol, getPeppolConnection, peppolProviderActorId, refreshPeppolVerification } from "./peppol-connection";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const ghent: WorkspaceSettingsInput = {
  companyName: "Gent Studio BV",
  street: "Veldstraat 1",
  postalCode: "9000",
  city: "Gent",
  country: "BE",
  vatNumber: "BE0123456749",
  defaultVatRate: "21",
  taxName: "BTW",
  paymentTermDays: 30,
};

async function signUp(settings: WorkspaceSettingsInput | null = ghent) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  if (settings) await updateWorkspaceSettings(database, actor, settings);
  return actor;
}

describe("connectToPeppol", () => {
  it("registers the workspace to send only and waits for its identity check", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport();

    const connection = await connectToPeppol(database, actor, peppol);

    expect(peppol.registeredSenders()).toEqual([
      {
        companyId: expect.any(String),
        company: {
          name: "Gent Studio BV",
          street: "Veldstraat 1",
          postalCode: "9000",
          city: "Gent",
          country: "BE",
          vatNumber: "BE0123456749",
          companyRegistrationNumber: null,
          peppolIdentifier: { scheme: "0208", value: "0123456749" },
        },
      },
    ]);
    expect(connection).toEqual({
      status: "pending",
      verificationUrl: `https://peppol.example/verify/${peppol.registeredSenders()[0]!.companyId}`,
    });
    expect(await getPeppolConnection(database, actor, peppol)).toEqual(connection);
  });

  it("writes an audit record with the provider's company id and the details it registered", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport();

    await connectToPeppol(database, actor, peppol);

    const [{ companyId, company }] = peppol.registeredSenders() as [{ companyId: string; company: unknown }];
    expect(await listAuditRecords(database, actor, actor.workspaceId)).toContainEqual(
      expect.objectContaining({
        action: "workspace.peppol_connected",
        actorUserId: actor.userId,
        before: { status: "not_connected", verificationUrl: null },
        after: {
          status: "pending",
          verificationUrl: `https://peppol.example/verify/${companyId}`,
          companyId,
          sender: company,
        },
      }),
    );
  });

  it("registers a workspace once, however often it connects", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport();
    const first = await connectToPeppol(database, actor, peppol);

    const second = await connectToPeppol(database, actor, peppol);

    expect(second).toEqual(first);
    expect(peppol.registeredSenders()).toHaveLength(1);
    const connected = (await listAuditRecords(database, actor, actor.workspaceId)).filter(
      (record) => record.action === "workspace.peppol_connected",
    );
    expect(connected).toHaveLength(1);
  });

  it("uses a fixed Peppol identifier over the derived one", async () => {
    const actor = await signUp({ ...ghent, fixedPeppolIdentifier: { scheme: "9925", value: "BE0123456749" } });
    const peppol = fakePeppolTransport();

    await connectToPeppol(database, actor, peppol);

    expect(peppol.registeredSenders()[0]!.company.peppolIdentifier).toEqual({ scheme: "9925", value: "BE0123456749" });
  });

  it("asks for the company details and the Peppol identifier a registration needs", async () => {
    const actor = await signUp({ companyName: "Studio", country: "DK", defaultVatRate: "25", taxName: "MOMS", paymentTermDays: 30 });
    const peppol = fakePeppolTransport();

    const refused = await connectToPeppol(database, actor, peppol).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(InvalidInput);
    expect(Object.keys((refused as InvalidInput).fields).sort()).toEqual(["city", "peppolIdentifier", "postalCode", "street"]);
    expect(peppol.registeredSenders()).toEqual([]);
    expect(await getPeppolConnection(database, actor, peppol)).toEqual({ status: "not_connected", verificationUrl: null });
  });

  it("lets only an owner or admin connect", async () => {
    const owner = await signUp();
    const member: Actor = { ...owner, role: "member" };

    await expect(connectToPeppol(database, member, fakePeppolTransport())).rejects.toThrow(Forbidden);
  });

  it("stays not connected when the provider cannot be reached", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport();
    peppol.failWith(new Error("connection refused"));

    await expect(connectToPeppol(database, actor, peppol)).rejects.toThrow(PeppolUnavailable);

    expect(await getPeppolConnection(database, actor, null)).toEqual({ status: "not_connected", verificationUrl: null });
  });
});

describe("getPeppolConnection", () => {
  it("shows a workspace that never connected as not connected", async () => {
    const actor = await signUp(null);

    expect(await getPeppolConnection(database, actor, fakePeppolTransport())).toEqual({
      status: "not_connected",
      verificationUrl: null,
    });
  });

  it("picks up the verification from the provider and writes an audit record of the change", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport();
    await connectToPeppol(database, actor, peppol);
    const { companyId } = peppol.registeredSenders()[0]!;
    expect((await getPeppolConnection(database, actor, peppol)).status).toBe("pending");

    peppol.verify(companyId);

    expect(await getPeppolConnection(database, actor, peppol)).toEqual({ status: "verified", verificationUrl: null });
    expect(await getPeppolConnection(database, actor, null)).toEqual({ status: "verified", verificationUrl: null });
    const changes = (await listAuditRecords(database, actor, actor.workspaceId)).filter(
      (record) => record.action === "workspace.peppol_verification_changed",
    );
    expect(changes).toEqual([
      expect.objectContaining({
        before: { status: "pending", verificationUrl: `https://peppol.example/verify/${companyId}` },
        after: { status: "verified", verificationUrl: null },
      }),
    ]);
  });

  it("verifies a workspace after as many reads as the fake is told", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport({ verifiedAfterReads: 2 });
    await connectToPeppol(database, actor, peppol);

    expect((await getPeppolConnection(database, actor, peppol)).status).toBe("pending");
    expect((await getPeppolConnection(database, actor, peppol)).status).toBe("verified");
  });

  it("shows the stored status when the provider cannot be reached", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport();
    const connected = await connectToPeppol(database, actor, peppol);
    peppol.failWith(new Error("timeout"));

    expect(await getPeppolConnection(database, actor, peppol)).toEqual(connected);
  });
});

describe("refreshPeppolVerification", () => {
  it("stores the verification the provider reports for the workspace with that company, recorded as the provider", async () => {
    const actor = await signUp();
    const other = await signUp();
    const peppol = fakePeppolTransport();
    await connectToPeppol(database, actor, peppol);
    await connectToPeppol(database, other, peppol);
    const { companyId } = peppol.registeredSenders()[0]!;
    peppol.verify(companyId);

    expect(await refreshPeppolVerification(database, companyId, peppol)).toEqual({ known: true });

    expect(await getPeppolConnection(database, actor, null)).toEqual({ status: "verified", verificationUrl: null });
    expect((await getPeppolConnection(database, other, null)).status).toBe("pending");
    expect(await listAuditRecords(database, actor, actor.workspaceId)).toContainEqual(
      expect.objectContaining({
        action: "workspace.peppol_verification_changed",
        actorUserId: peppolProviderActorId,
        before: { status: "pending", verificationUrl: `https://peppol.example/verify/${companyId}` },
        after: { status: "verified", verificationUrl: null },
      }),
    );
  });

  it("writes nothing when the verification did not change", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport();
    await connectToPeppol(database, actor, peppol);
    const { companyId } = peppol.registeredSenders()[0]!;

    expect(await refreshPeppolVerification(database, companyId, peppol)).toEqual({ known: true });

    const changes = (await listAuditRecords(database, actor, actor.workspaceId)).filter(
      (record) => record.action === "workspace.peppol_verification_changed",
    );
    expect(changes).toEqual([]);
  });

  it("ignores a company that belongs to no workspace", async () => {
    const peppol = fakePeppolTransport();

    expect(await refreshPeppolVerification(database, "c_unknown", peppol)).toEqual({ known: false });
  });

  it("fails when the provider cannot be reached, so the provider tries again", async () => {
    const actor = await signUp();
    const peppol = fakePeppolTransport();
    await connectToPeppol(database, actor, peppol);
    const { companyId } = peppol.registeredSenders()[0]!;
    peppol.failWith(new Error("timeout"));

    await expect(refreshPeppolVerification(database, companyId, peppol)).rejects.toThrow(PeppolUnavailable);
  });
});
