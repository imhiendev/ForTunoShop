// c:\Users\ADMIN\Downloads\ForTunoShop\src\lib\format.ts
// Language: TypeScript | Runtime: Browser/WebView2 | Target: Formatting & Pricing Math
import type { AccountFormat, Product } from './types';
import type { Lang } from './i18n';

const viFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const enFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function formatVnd(value: string | number | null | undefined, lang: Lang = 'vi'): string {
  const n = Math.trunc(Number(value ?? 0));
  if (!Number.isFinite(n)) return lang === 'en' ? '0 VND' : '0₫';
  return lang === 'en' ? `${enFormatter.format(n)} VND` : `${viFormatter.format(n)}₫`;
}

export function formatSignedVnd(value: string | number | null | undefined, lang: Lang = 'vi'): string {
  const n = Math.trunc(Number(value ?? 0));
  if (!Number.isFinite(n) || n === 0) return lang === 'en' ? '0 VND' : '0₫';
  const num = (lang === 'en' ? enFormatter : viFormatter).format(Math.abs(n));
  return lang === 'en' ? `${n > 0 ? '+' : '−'}${num} VND` : `${n > 0 ? '+' : '−'}${num}₫`;
}

export function formatDateTime(isoOrMs: string | number | null | undefined, lang: Lang = 'vi'): string {
  if (isoOrMs == null || isoOrMs === '') return '—';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return String(isoOrMs);
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatMsTime(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const milli = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${milli}`;
}

export function isMuseProduct(p: Product): boolean {
  if (p.cookieFormatSupported === true) return true;
  if (p.museLiveCheck) return true;
  return false;
}

export function formatsForProduct(
  p: Product,
  formats: AccountFormat[],
  museFormats: AccountFormat[],
): AccountFormat[] {
  if (p.formatEnabled) return formats;
  if (isMuseProduct(p)) return museFormats;
  return [];
}

/**
 * `/api/v1/products` already applies user VIP, fixed custom price, and flash sale
 * via `pricedProduct()`, returning final qty=1 `price` and user-discounted `priceTiers`.
 */
export function resolveUnitPrice(product: Product, qty: number): number {
  const base = Math.max(0, Math.trunc(Number(product.price) || 0));
  let bestMin = 0;
  let unit = base;
  for (const t of product.priceTiers || []) {
    const tp = Math.trunc(Number(t.price) || 0);
    if (qty >= t.minQty && t.minQty >= bestMin && tp > 0 && tp < base) {
      bestMin = t.minQty;
      unit = tp;
    }
  }
  return unit;
}

export function playSuccessChime(enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [880, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.08 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.18);
    });
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore audio context restriction errors
  }
}
