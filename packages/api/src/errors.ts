import {
  ClientNotFound,
  ClientPeppolIdentifierMissing,
  DraftNotEmailable,
  EmailNotConfigured,
  InvoiceEmailNotSent,
  EInvoiceNotForPeppol,
  CreditedInvoiceNotForPeppol,
  InvoiceAlreadySentOverPeppol,
  PeppolNotVerified,
  Forbidden,
  InvalidCredentials,
  ClientVatNumberMissing,
  InvalidInput,
  InvoiceCredited,
  InvoiceFinalised,
  InvoiceLineNotFound,
  InvoiceNotCreditable,
  InvoiceNotPayable,
  InvoiceNotSendable,
  InvoiceNotFound,
  InvoiceXmlNotFound,
  LastInvoiceLine,
  NoExchangeRate,
  NoRunningTimer,
  NothingToInvoice,
  PeppolNotConfigured,
  PeppolUnavailable,
  ProjectNotFound,
  TaskInUse,
  TaskNotFound,
  TimeEntryNotFound,
  TimeEntryNotOnInvoice,
  TimeEntryNotResumable,
  TimeEntryOnInvoice,
  TimeEntryRunning,
  Unauthenticated,
  UnknownApp,
} from "@huygen/domain";
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

const statusOf = new Map<new () => Error, ContentfulStatusCode>([
  [Unauthenticated, 401],
  [InvalidCredentials, 401],
  [Forbidden, 403],
  [UnknownApp, 404],
  [ClientNotFound, 404],
  [ProjectNotFound, 404],
  [TaskNotFound, 404],
  [TaskInUse, 409],
  [TimeEntryNotFound, 404],
  [TimeEntryOnInvoice, 409],
  [TimeEntryRunning, 409],
  [TimeEntryNotResumable, 409],
  [NoRunningTimer, 404],
  [InvoiceNotFound, 404],
  [InvoiceXmlNotFound, 404],
  [InvoiceLineNotFound, 404],
  [TimeEntryNotOnInvoice, 404],
  [InvoiceFinalised, 409],
  [LastInvoiceLine, 409],
  [InvoiceNotCreditable, 409],
  [InvoiceNotSendable, 409],
  [InvoiceNotPayable, 409],
  [InvoiceCredited, 409],
  [NothingToInvoice, 409],
  [ClientVatNumberMissing, 409],
  [PeppolNotConfigured, 404],
  [PeppolUnavailable, 503],
  [PeppolNotVerified, 409],
  [ClientPeppolIdentifierMissing, 409],
  [InvoiceAlreadySentOverPeppol, 409],
  [CreditedInvoiceNotForPeppol, 409],
  [EInvoiceNotForPeppol, 409],
  [EmailNotConfigured, 404],
  [DraftNotEmailable, 409],
]);

export function isUseCaseProblem(error: unknown): error is Error {
  if (error instanceof InvalidInput || error instanceof InvoiceEmailNotSent || error instanceof NoExchangeRate) return true;
  return error instanceof Error && statusOf.has(error.constructor as new () => Error);
}

export const errorResponse: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  if (error instanceof InvalidInput) return c.json({ error: error.message, fields: error.fields }, 422);
  if (error instanceof InvoiceEmailNotSent) return c.json({ error: error.message }, 502);
  if (error instanceof NoExchangeRate) return c.json({ error: error.message, currencies: error.currencies }, 503);
  const status = statusOf.get(error.constructor as new () => Error);
  if (!status) throw error;
  return c.json({ error: error.message }, status);
};
