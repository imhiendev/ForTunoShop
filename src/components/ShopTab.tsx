// c:\Users\ADMIN\Downloads\ForTunoShop\src\components\ShopTab.tsx
// Language: TypeScript (React 19) | Runtime: WebView2 | Target: Live Stock Catalog & 1-Click Fast Buy
import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Download,
  Loader2,
  Search,
  Tag,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatsForProduct, formatVnd, resolveUnitPrice } from '../lib/format';
import {
  localizedFormatName,
  localizedProductCategory,
  localizedProductDesc,
  localizedProductName,
  useI18n,
} from '../lib/i18n';
import type {
  AccountFormat,
  FastBuyResponse,
  Product,
  UserProfile,
} from '../lib/types';

interface Props {
  products: Product[];
  formats: AccountFormat[];
  museFormats: AccountFormat[];
  user: UserProfile;
  onOrderBought: (res: FastBuyResponse) => void;
  onCreateSnipeFromProduct: (product: Product) => void;
}

const QUICK_QTYS = [1, 5, 10, 50, 100];

export const ShopTab: React.FC<Props> = ({
  products,
  formats,
  museFormats,
  user,
  onOrderBought,
  onCreateSnipeFromProduct,
}) => {
  const { lang, t } = useI18n();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [hideEmpty, setHideEmpty] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(products[0]?.id ?? null);
  const [qty, setQty] = useState(1);
  const [formatId, setFormatId] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<FastBuyResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (p.category) map.set(p.category, localizedProductCategory(p, lang) || p.category);
    }
    return [{ value: 'all', label: t('shop.allCategories') }, ...Array.from(map, ([value, label]) => ({ value, label }))];
  }, [products, lang, t]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.active) return false;
      if (category !== 'all' && p.category !== category) return false;
      if (hideEmpty && p.stock <= 0) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.name_en || '').toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.category_en || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, category, hideEmpty]);

  const selected = useMemo(
    () => products.find((p) => p.id === selectedId) || filtered[0] || products[0] || null,
    [products, filtered, selectedId],
  );

  const availableFormats = useMemo(
    () => (selected ? formatsForProduct(selected, formats, museFormats) : []),
    [selected, formats, museFormats],
  );

  const effectiveFormatId = useMemo(() => {
    if (!availableFormats.length) return '';
    if (formatId && availableFormats.some((f) => f.id === formatId)) return formatId;
    return availableFormats[0].id;
  }, [availableFormats, formatId]);

  const effectiveQty = useMemo(() => {
    if (!selected) return 1;
    if (selected.isPack && selected.allowedQuantities?.length) {
      return selected.allowedQuantities.includes(qty) ? qty : selected.allowedQuantities[0];
    }
    return Math.max(1, Math.min(5000, Math.floor(qty || 1)));
  }, [selected, qty]);

  const unitPrice = selected ? resolveUnitPrice(selected, effectiveQty) : 0;
  const estTotal = unitPrice * effectiveQty;
  const balance = Number(user.balance || 0);
  const canAfford = balance >= estTotal;

  async function handleFastBuy(overrideQty?: number) {
    if (!selected || buying) return;
    const buyQty = overrideQty ?? effectiveQty;
    setBuyError(null);
    setBuying(true);
    try {
      const res = await api.fastBuy({
        productId: selected.id,
        sku: selected.sku,
        quantity: buyQty,
        formatId: effectiveFormatId || null,
        promoCode: promoCode.trim() || null,
      });
      setLastResult(res);
      onOrderBought(res);
    } catch (err) {
      setBuyError(String(err));
    } finally {
      setBuying(false);
    }
  }

  async function handleCopyLast() {
    if (!lastResult?.order.items.length) return;
    await navigator.clipboard.writeText(lastResult.order.items.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleExportLast() {
    if (!lastResult) return;
    const shortId = lastResult.order.id.slice(0, 8);
    const dest = await api.pickSaveFile(`order-${shortId}-x${lastResult.order.quantity}.txt`, 'txt');
    if (!dest) return;
    await api.exportOrdersFile([lastResult.order.id], dest, 'txt');
  }

  const numLocale = lang === 'en' ? 'en-US' : 'vi-VN';

  return (
    <div className="h-full grid grid-cols-12 gap-4 overflow-hidden">
      {/* Left 7 cols: Dense Catalog Table */}
      <section className="col-span-12 lg:col-span-7 panel flex flex-col min-h-0 overflow-hidden">
        <div className="p-3 border-b border-[var(--rule)] flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('shop.searchPlaceholder')}
              className="field w-full h-8 pl-8 pr-3 text-[12.5px]"
            />
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="field h-8 px-2.5 text-[12.5px]"
          >
            {categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--soft)] cursor-pointer select-none px-1">
            <input
              type="checkbox"
              checked={hideEmpty}
              onChange={(e) => setHideEmpty(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            {t('shop.inStockOnly')}
          </label>
        </div>

        {/* Table Header */}
        <div className="grid grid-cols-12 px-4 py-2 border-b border-[var(--rule)] bg-[var(--chrome)] text-[11.5px] font-medium text-[var(--muted)]">
          <div className="col-span-6">{t('shop.col.product')}</div>
          <div className="col-span-3 text-right">{t('shop.col.price')}</div>
          <div className="col-span-2 text-right">{t('shop.col.stock')}</div>
          <div className="col-span-1 text-right">{t('shop.col.snipe')}</div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--rule)]">
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-[12.5px] text-[var(--muted)]">
              {t('shop.emptyFilter')}
            </div>
          ) : (
            filtered.map((p) => {
              const isSelected = selected?.id === p.id;
              const uPrice = resolveUnitPrice(p, 1);
              const listPrice = Number(p.listPrice || p.price || 0);
              const inStock = p.stock > 0;
              return (
                <div
                  key={p.id}
                  onClick={() => {
                    setSelectedId(p.id);
                    setBuyError(null);
                    if (p.isPack && p.allowedQuantities?.length) {
                      setQty(p.allowedQuantities[0]);
                    }
                  }}
                  className={`grid grid-cols-12 items-center px-4 py-2.5 cursor-pointer transition-colors ${
                    isSelected ? 'bg-[var(--raised)]' : 'hover:bg-[#141923]'
                  }`}
                >
                  <div className="col-span-6 min-w-0 pr-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[13px] truncate ${
                          isSelected ? 'font-semibold text-[var(--text)]' : 'font-medium text-[var(--text)]'
                        }`}
                      >
                        {localizedProductName(p, lang)}
                      </span>
                      {p.onSale && <span className="badge badge-neg">-{p.salePercent}%</span>}
                    </div>
                    <div className="text-[11.5px] text-[var(--muted)] mt-0.5 flex items-center gap-2 truncate">
                      <span className="fig">{p.sku}</span>
                      <span>·</span>
                      <span className="truncate">
                        {localizedProductCategory(p, lang) || t('common.general')}
                      </span>
                      {p.priceTiers.length > 0 && <span>· {t('shop.hasWholesale')}</span>}
                    </div>
                  </div>

                  <div className="col-span-3 text-right pr-2">
                    <div className="fig text-[13px] font-medium text-[var(--text)]">
                      {formatVnd(uPrice, lang)}
                    </div>
                    {uPrice < listPrice && (
                      <div className="fig text-[11px] text-[var(--muted)] line-through">
                        {formatVnd(listPrice, lang)}
                      </div>
                    )}
                  </div>

                  <div className="col-span-2 text-right pr-2">
                    <span
                      className={`fig text-[13px] font-medium ${
                        inStock ? 'text-[var(--accent-text)]' : 'text-[var(--muted)]'
                      }`}
                    >
                      {inStock ? p.stock.toLocaleString(numLocale) : '0'}
                    </span>
                  </div>

                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreateSnipeFromProduct(p);
                      }}
                      className="btn btn-ghost btn-icon"
                      title={t('shop.snipeTitle', { sku: p.sku })}
                      aria-label={t('shop.snipeTitle', { sku: p.sku })}
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Right 5 cols: Order Ticket + Instant Output */}
      <section className="col-span-12 lg:col-span-5 flex flex-col gap-4 min-h-0 overflow-y-auto">
        {selected ? (
          <div className="panel p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--rule)]">
              <div className="min-w-0">
                <h2 className="text-[15.5px] font-semibold text-[var(--text)] leading-snug">
                  {localizedProductName(selected, lang)}
                </h2>
                <div className="flex items-center gap-2 mt-1 text-[12px] text-[var(--muted)]">
                  <span className="fig text-[var(--soft)]">{selected.sku}</span>
                  {selected.warrantyHours > 0 && (
                    <span>· {t('shop.warranty', { hours: selected.warrantyHours })}</span>
                  )}
                </div>
                {localizedProductDesc(selected, lang) && (
                  <p className="text-[12.5px] text-[var(--muted)] mt-2 whitespace-pre-line line-clamp-3">
                    {localizedProductDesc(selected, lang)}
                  </p>
                )}
              </div>

              <span className={`badge fig ${selected.stock > 0 ? 'badge-pos' : 'badge-neg'}`}>
                {t('shop.stockBadge', { n: selected.stock })}
              </span>
            </div>

            {selected.priceTiers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selected.priceTiers.map((tier) => (
                  <span key={tier.minQty} className="badge fig">
                    ≥{tier.minQty}: {formatVnd(tier.price, lang)}
                  </span>
                ))}
              </div>
            )}

            {/* Quantity */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="fast-qty" className="text-[12.5px] font-medium text-[var(--soft)]">
                  {t('shop.quantity')}
                </label>
                {selected.stock > 0 && !selected.isPack && (
                  <button
                    type="button"
                    onClick={() => {
                      const maxAfford = unitPrice > 0 ? Math.floor(balance / unitPrice) : selected.stock;
                      setQty(Math.max(1, Math.min(selected.stock, maxAfford || selected.stock, 5000)));
                    }}
                    className="text-[12px] text-[var(--accent-text)] hover:underline cursor-pointer"
                  >
                    {t('shop.maxAvailable')}
                  </button>
                )}
              </div>

              {selected.isPack && selected.allowedQuantities?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {selected.allowedQuantities.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setQty(q)}
                      className={`btn btn-sm fig ${effectiveQty === q ? 'btn-primary' : ''}`}
                    >
                      {t('shop.packQty', { n: q })}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    id="fast-qty"
                    type="number"
                    min={1}
                    max={5000}
                    value={qty}
                    onChange={(e) => setQty(Math.max(1, Math.min(5000, Number(e.target.value) || 1)))}
                    className="field fig w-24 h-9 px-3 text-[13.5px] font-semibold"
                  />
                  <div className="flex items-center gap-1.5">
                    {QUICK_QTYS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setQty(q)}
                        className={`btn btn-sm fig ${
                          qty === q ? 'border-[var(--accent)] text-[var(--accent-text)]' : ''
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Format + Promo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {availableFormats.length > 0 && (
                <div>
                  <label className="block text-[12px] text-[var(--muted)] mb-1">
                    {t('shop.deliveryFormat')}
                  </label>
                  <select
                    value={effectiveFormatId}
                    onChange={(e) => setFormatId(e.target.value)}
                    className="field w-full h-9 px-2.5 text-[12.5px]"
                  >
                    {availableFormats.map((f) => (
                      <option key={f.id} value={f.id}>
                        {localizedFormatName(f, lang)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={availableFormats.length > 0 ? '' : 'sm:col-span-2'}>
                <label className="block text-[12px] text-[var(--muted)] mb-1">
                  {t('shop.promoCode')}
                </label>
                <div className="relative">
                  <Tag className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder={t('common.optional')}
                    className="field fig w-full h-9 pl-8 pr-3 text-[12.5px]"
                  />
                </div>
              </div>
            </div>

            {/* Totals Row */}
            <div className="pt-3 border-t border-[var(--rule)] flex items-baseline justify-between">
              <div className="text-[12.5px] text-[var(--muted)]">
                {t('shop.unitPrice')}{' '}
                <span className="fig text-[var(--soft)]">{formatVnd(unitPrice, lang)}</span> ×{' '}
                <span className="fig text-[var(--soft)]">{effectiveQty}</span>
              </div>
              <div className="text-right">
                <span
                  className={`fig text-[18px] font-semibold ${
                    canAfford ? 'text-[var(--text)]' : 'text-[var(--negative-text)]'
                  }`}
                >
                  {formatVnd(estTotal, lang)}
                </span>
              </div>
            </div>

            {buyError && (
              <div
                role="alert"
                className="p-3 rounded-[8px] bg-[var(--negative-tint)] border border-[var(--negative-border)] text-[12.5px] text-[var(--negative-text)]"
              >
                {buyError}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={buying || selected.stock <= 0 || !canAfford}
                onClick={() => handleFastBuy()}
                className="btn btn-primary col-span-2 h-10 text-[13.5px]"
              >
                {buying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t('shop.buying')}
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4" />
                    {t('shop.fastBuy', { qty: effectiveQty })}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onCreateSnipeFromProduct(selected)}
                className="btn h-10"
              >
                <Crosshair className="w-4 h-4" />
                {t('shop.watchStock')}
              </button>
            </div>
          </div>
        ) : (
          <div className="panel p-6 text-center text-[12.5px] text-[var(--muted)]">
            {t('shop.emptyCatalog')}
          </div>
        )}

        {/* Instant Purchase Result */}
        {lastResult && (
          <div className="panel p-4 space-y-3 border-[var(--accent-border)]">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--rule)]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="fig text-[13px] font-semibold text-[var(--text)]">
                    #{lastResult.order.id.slice(0, 8)}
                  </span>
                  <span className="badge badge-pos fig">{lastResult.latencyMs}ms</span>
                </div>
                <div className="text-[12px] text-[var(--muted)] truncate mt-0.5">
                  {lastResult.order.product_name} × {lastResult.order.quantity} ·{' '}
                  <span className="fig text-[var(--soft)]">
                    {formatVnd(lastResult.order.total, lang)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button type="button" onClick={handleCopyLast} className="btn btn-sm">
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copied ? t('common.copied') : t('common.copy')}
                </button>
                <button type="button" onClick={handleExportLast} className="btn btn-primary btn-sm">
                  <Download className="w-3.5 h-3.5" />
                  {t('shop.downloadTxt')}
                </button>
              </div>
            </div>

            {lastResult.exportedPath && (
              <div className="fig text-[11.5px] text-[var(--accent-text)] truncate">
                {t('shop.autoSaved', { path: lastResult.exportedPath })}
              </div>
            )}

            {lastResult.order.items.length > 0 ? (
              <pre className="field fig p-3 text-[11.5px] text-[var(--soft)] max-h-44 overflow-auto whitespace-pre-wrap break-all m-0">
                {lastResult.order.items.slice(0, 50).join('\n')}
                {lastResult.order.items.length > 50
                  ? `\n${t('shop.moreLines', { n: lastResult.order.items.length - 50 })}`
                  : ''}
              </pre>
            ) : (
              <div className="text-[12px] text-[var(--warning-text)]">
                {t('shop.pendingNotice', { status: lastResult.order.status })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
