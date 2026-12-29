import type { Currency, Language } from '../types';

export function toUsd(amount: number, currency: Currency, exchangeRate: number): number {
  if (!Number.isFinite(amount) || amount === 0) return 0;
  if (currency === 'USD') return amount;
  const rate = exchangeRate > 0 ? exchangeRate : 89500;
  return amount / rate;
}

export function toLbp(amount: number, currency: Currency, exchangeRate: number): number {
  if (!Number.isFinite(amount) || amount === 0) return 0;
  if (currency === 'LBP') return amount;
  const rate = exchangeRate > 0 ? exchangeRate : 89500;
  return amount * rate;
}

export function roundLbp(amount: number, step: number = 1000): number {
  if (!Number.isFinite(amount)) return 0;
  if (!step || step <= 1) return Math.round(amount);
  return Math.round(amount / step) * step;
}

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatLbp(
  amount: number,
  roundingStep: number = 0,
  lang: Language = 'ar'
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const finalVal = roundingStep > 1 ? roundLbp(safe, roundingStep) : Math.round(safe);
  const unit = lang === 'en' ? 'LBP' : 'ل.ل';
  return `${finalVal.toLocaleString('en-US')} ${unit}`;
}

export function formatRate(rate: number): string {
  const safe = Number.isFinite(rate) && rate > 0 ? rate : 89500;
  return Math.round(safe).toLocaleString('en-US');
}

export function getDualPrices(
  price: number,
  currency: Currency,
  exchangeRate: number,
  lbpRounding: number = 1000
): { usd: number; lbp: number } {
  const usd = toUsd(price, currency, exchangeRate);
  const rawLbp = toLbp(price, currency, exchangeRate);
  const lbp = currency === 'LBP' ? Math.round(rawLbp) : roundLbp(rawLbp, lbpRounding);
  return { usd, lbp };
}

export function formatDateTime(ts: number, lang: Language = 'ar'): string {
  try {
    return new Date(ts).toLocaleString(lang === 'en' ? 'en-GB' : 'ar-LB', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatDateShort(ts: number, lang: Language = 'ar'): string {
  try {
    return new Date(ts).toLocaleDateString(lang === 'en' ? 'en-GB' : 'ar-LB', {
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return new Date(ts).toISOString().slice(5, 10);
  }
}
