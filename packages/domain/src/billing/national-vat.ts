import type { Transaction } from "@huygen/db";
import { currencyProblem, isCurrency, largestAmount, type Currency } from "../currency";
import { rejectInvalid } from "../invalid-input";
import type { Money } from "../tracking/project";
import { isEuCountry } from "../tracking/vat-check";
import {
  convertAmount,
  euro,
  exchangeRate,
  latestKnownRate,
  type ExchangeRate,
  type ExchangeRateRequest,
  type FetchReferenceRates,
} from "./exchange-rate";
import type { Totals } from "./invoice";
import type { TaxTreatment } from "./tax";

export interface NationalVat {
  amount: Money;
  rate: ExchangeRate;
}

export type RateOf = (request: ExchangeRateRequest) => Promise<ExchangeRate | null>;

export function latestKnownRateIn(transaction: Transaction): RateOf {
  return (request) => latestKnownRate(transaction, request);
}

export function estimatingRateIn(transaction: Transaction, fetchReferenceRates?: FetchReferenceRates): RateOf {
  return async (request) =>
    (fetchReferenceRates && (await exchangeRate(transaction, fetchReferenceRates, request))) ||
    latestKnownRate(transaction, request);
}

export function fixedRateIn(transaction: Transaction, fetchReferenceRates: FetchReferenceRates, manualRate: ValidManualRate = {}): RateOf {
  return async (request) => (await exchangeRate(transaction, fetchReferenceRates, request)) ?? manualRateFor(request, manualRate);
}

export type ManualRate = Partial<Record<string, string>>;

type ValidManualRate = Partial<Record<Currency, string>>;

const typedRate = /^(\d+)(?:[.,](\d+))?$/;

function isZero(digits: string) {
  return /^0*$/.test(digits);
}

function decimalRateFrom(typed: string | undefined) {
  const [, whole, fraction = ""] = typed?.match(typedRate) ?? [];
  if (!whole || isZero(whole + fraction)) return null;
  return fraction ? `${whole}.${fraction}` : whole;
}

function manualRateProblemOf([currency, rate]: [string, string | undefined]) {
  if (!isCurrency(currency)) return currencyProblem;
  if (!decimalRateFrom(rate)) return `Enter 1 EUR in ${currency} as a positive number, such as 1.0914.`;
  return undefined;
}

export function validatedManualRate(manualRate: ManualRate): ValidManualRate {
  rejectInvalid({ manualRate: Object.entries(manualRate).map(manualRateProblemOf).find(Boolean) });
  return Object.fromEntries(Object.entries(manualRate).map(([currency, rate]) => [currency, decimalRateFrom(rate)!]));
}

function manualPerEuroOf(currency: string, manualRate: ValidManualRate) {
  if (currency === euro) return "1";
  return isCurrency(currency) ? manualRate[currency] : undefined;
}

function manualRateFor(request: ExchangeRateRequest, manualRate: ValidManualRate): ExchangeRate | null {
  const from = manualPerEuroOf(request.from, manualRate);
  const to = manualPerEuroOf(request.to, manualRate);
  return from && to ? { ...request, source: "manual", perEuro: { from, to } } : null;
}

export function storableNationalVat(nationalVat: NationalVat | null) {
  const tooLarge = nationalVat && Math.abs(nationalVat.amount.amount) > largestAmount;
  rejectInvalid({
    manualRate: tooLarge ? `At this rate the VAT in ${nationalVat.amount.currency} is too large. Check the rate of 1 EUR.` : undefined,
  });
  return nationalVat;
}

export function currenciesToAsk({ from, to }: { from: Currency; to: Currency }) {
  return [from, to].filter((currency) => currency !== euro);
}

interface ConvertibleInvoice {
  taxTreatment: TaxTreatment;
  currency: Currency;
  totals: Totals;
}

const nationalCurrencyOutsideTheEuroArea: Record<string, Currency> = {
  CZ: "CZK",
  DK: "DKK",
  HU: "HUF",
  PL: "PLN",
  RO: "RON",
  SE: "SEK",
};

export function nationalCurrencyOf(country: string | null): Currency | null {
  if (!isEuCountry(country)) return null;
  return nationalCurrencyOutsideTheEuroArea[country!] ?? euro;
}

export function vatToConvert({ taxTreatment, currency, totals }: ConvertibleInvoice, sellerCountry: string | null) {
  const nationalCurrency = nationalCurrencyOf(sellerCountry);
  if (!nationalCurrency || nationalCurrency === currency || taxTreatment.kind !== "standard") return null;
  const vat = totals.vat.reduce((sum, { amount }) => sum + amount.amount, 0);
  return vat === 0 ? null : { vat, from: currency, to: nationalCurrency };
}

export async function nationalVatOf(
  invoice: ConvertibleInvoice,
  sellerCountry: string | null,
  date: string,
  rateOf: RateOf,
): Promise<NationalVat | null> {
  const conversion = vatToConvert(invoice, sellerCountry);
  if (!conversion) return null;
  const rate = await rateOf({ from: conversion.from, to: conversion.to, date });
  return rate && { amount: { amount: convertAmount(conversion.vat, rate), currency: conversion.to }, rate };
}

export function negatedNationalVat(nationalVat: NationalVat | null): NationalVat | null {
  return nationalVat && { ...nationalVat, amount: { ...nationalVat.amount, amount: 0 - nationalVat.amount.amount } };
}
