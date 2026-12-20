import {
  BillingNotConfigured,
  NoSubscriptionToManage,
  SubscriptionAlreadyActive,
  ClientNotFound,
  ConfirmationRefused,
  ClientPeppolIdentifierMissing,
  ConnectedAppNotFound,
  ImportNotFound,
  ImportNotUndoable,
  ImportOnInvoice,
  ImportSourceUnavailable,
  WorkspaceCountryMissing,
  DailyEmailLimitReached,
  DraftNotEmailable,
  EmailNotConfigured,
  InvoiceEmailNotSent,
  EInvoiceNotForPeppol,
  CreditedInvoiceNotForPeppol,
  InvoiceAlreadySentOverPeppol,
  PeppolNotVerified,
  Forbidden,
  FreePlanLimitReached,
  WorkspaceReadOnly,
  InvitationClosed,
  InvitationEmailNotSent,
  InvitationNotFound,
  MemberNotFound,
  NoOpenInvitation,
  NotAMember,
  NoWorkspace,
  InvalidCredentials,
  EmailAlreadyConfirmed,
  EmailConfirmationLinkInvalid,
  EmailConfirmationNotUsed,
  EmailNotConfirmed,
  PasswordResetLinkInvalid,
  PasswordResetNotSetUp,
  SignUpClosed,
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
  ProviderNotSetUp,
  OnlySignInMethod,
  NoCalendarConnected,
  CalendarSuggestionNotFound,
  CalendarUnavailable,
  GrantNotRevoked,
} from "@huygen/domain";
import { StripeRefused } from "./stripe";
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

type ProblemClass = abstract new (...args: never[]) => Error;

const statusOf = new Map<ProblemClass, ContentfulStatusCode>([
  [StripeRefused, 502],
  [InvalidInput, 422],
  [InvoiceEmailNotSent, 502],
  [NoExchangeRate, 503],
  [Unauthenticated, 401],
  [InvalidCredentials, 401],
  [EmailNotConfirmed, 403],
  [EmailAlreadyConfirmed, 409],
  [EmailConfirmationLinkInvalid, 410],
  [EmailConfirmationNotUsed, 404],
  [PasswordResetLinkInvalid, 410],
  [PasswordResetNotSetUp, 404],
  [ProviderNotSetUp, 404],
  [OnlySignInMethod, 409],
  [NoCalendarConnected, 409],
  [CalendarSuggestionNotFound, 404],
  [CalendarUnavailable, 503],
  [GrantNotRevoked, 503],
  [SignUpClosed, 403],
  [Forbidden, 403],
  [FreePlanLimitReached, 402],
  [WorkspaceReadOnly, 402],
  [NoWorkspace, 403],
  [UnknownApp, 404],
  [ConnectedAppNotFound, 404],
  [ConfirmationRefused, 409],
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
  [BillingNotConfigured, 404],
  [SubscriptionAlreadyActive, 409],
  [NoSubscriptionToManage, 409],
  [DraftNotEmailable, 409],
  [DailyEmailLimitReached, 429],
  [ImportNotFound, 404],
  [ImportNotUndoable, 404],
  [ImportOnInvoice, 409],
  [WorkspaceCountryMissing, 409],
  [ImportSourceUnavailable, 502],
  [InvitationNotFound, 404],
  [MemberNotFound, 404],
  [InvitationClosed, 410],
  [NoOpenInvitation, 404],
  [NotAMember, 404],
  [InvitationEmailNotSent, 502],
]);

function statusOfProblem(error: unknown) {
  for (const [problem, status] of statusOf) if (error instanceof problem) return status;
  return undefined;
}

export function isUseCaseProblem(error: unknown): error is Error {
  return statusOfProblem(error) !== undefined;
}

function bodyOf(error: Error) {
  if (error instanceof InvalidInput) return { error: error.message, fields: error.fields };
  if (error instanceof NoExchangeRate) return { error: error.message, currencies: error.currencies };
  if (error instanceof FreePlanLimitReached) return { error: error.message, limit: error.limit, canUpgrade: error.canUpgrade };
  if (error instanceof WorkspaceReadOnly) return { error: error.message, readOnly: true, excesses: error.excesses, canUpgrade: error.canUpgrade };
  return { error: error.message };
}

export const errorResponse: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  const status = statusOfProblem(error);
  if (!status) throw error;
  return c.json(bodyOf(error), status);
};
