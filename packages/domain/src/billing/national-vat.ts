import type { Transaction } from "@huygen/db";
import type { Currency } from "../currency";
import type { Money } from "../tracking/project";
import { isEuCountry } from "../tracking/vat-check";
import {
  convertAmount,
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

export function fixedRateIn(transaction: Transaction, fetchReferenceRates: FetchReferenceRates): RateOf {
  return (request) => exchangeRate(transaction, fetchReferenceRates, request);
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
  return nationalCurrencyOutsideTheEuroArea[country!] ?? "EUR";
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
