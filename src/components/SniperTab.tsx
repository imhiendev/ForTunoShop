// c:\Users\ADMIN\Downloads\ForTunoShop\src\components\SniperTab.tsx
// Language: TypeScript (React 19) | Runtime: WebView2 | Target: Auto-Snipe Task Manager & Millisecond Live Log
import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FolderOpen,
  Layers,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatsForProduct, formatMsTime, formatVnd } from '../lib/format';
import { localizedFormatName, localizedProductName, useI18n } from '../lib/i18n';
import type {
  AccountFormat,
  AppSettings,
  OrderRecord,
  Product,
  SniperLogEntry,
  SniperTask,
} from '../lib/types';

interface Props {
  products: Product[];
  formats: AccountFormat[];
  museFormats: AccountFormat[];
  orders: OrderRecord[];
  tasks: SniperTask[];
  logs: SniperLogEntry[];
  settings: AppSettings;
  preselectedProduct: Product | null;
  onClearPreselected: () => void;
  onTasksChange: (tasks: SniperTask[]) => void;
  onSettingsChange: (settings: AppSettings) => void;
  onOpenSessionInOrders: (sessionId: string) => void;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export const SniperTab: React.FC<Props> = ({
  products,
  formats,
  museFormats,
  orders,
  tasks,
  logs,
  settings,
  preselectedProduct,
  onClearPreselected,
  onTasksChange,
  onSettingsChange,
  onOpenSessionInOrders,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [productId, setProductId] = useState(preselectedProduct?.id || products[0]?.id || '');
  const [targetQty, setTargetQty] = useState(10);
  const [batchQty, setBatchQty] = useState(10);
  const [minStock, setMinStock] = useState(1);
  const [buyAvailable, setBuyAvailable] = useState(true);
  const [maxUnitPrice, setMaxUnitPrice] = useState('');
  const [formatId, setFormatId] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [autoExport, setAutoExport] = useState(true);
  const [stopOnNoBalance, setStopOnNoBalance] = useState(true);
  const [armImmediately, setArmImmediately] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (preselectedProduct) {
      setProductId(preselectedProduct.id);
      if (preselectedProduct.isPack && preselectedProduct.allowedQuantities?.length) {
        const q = preselectedProduct.allowedQuantities[0];
        setTargetQty(q);
        setBatchQty(q);
      }
      onClearPreselected();
    }
  }, [preselectedProduct, onClearPreselected]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) || products[0] || null,
    [products, productId],
  );

  const availFormats = useMemo(
    () => (selectedProduct ? formatsForProduct(selectedProduct, formats, museFormats) : []),
    [selectedProduct, formats, museFormats],
  );

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProduct) {
      setError(t('sniper.selectRequired'));
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const next = await api.createSniperTask({
        productId: selectedProduct.id,
        sku: selectedProduct.sku,
        productName: selectedProduct.name,
        targetQty: Math.max(1, Math.floor(targetQty || 1)),
        batchQty: Math.max(1, Math.min(5000, Math.floor(batchQty || targetQty || 1))),
        minStock: Math.max(1, Math.floor(minStock || 1)),
        buyAvailable,
        maxUnitPrice: maxUnitPrice.trim() ? Math.max(1, Math.floor(Number(maxUnitPrice))) : null,
        formatId: formatId || availFormats[0]?.id || null,
        promoCode: promoCode.trim() || null,
        autoExport,
        stopOnInsufficientBalance: stopOnNoBalance,
        enabled: armImmediately,
      });
      onTasksChange(next);
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(task: SniperTask, reset = false) {
    try {
      const next = await api.toggleSniperTask(task.id, !task.enabled, reset);
      onTasksChange(next);
    } catch (err) {
      setError(String(err));
    }
  }

  async function handleDelete(taskId: string) {
    try {
      const next = await api.deleteSniperTask(taskId);
      onTasksChange(next);
    } catch (err) {
      setError(String(err));
    }
  }

  async function handlePickAutoDir() {
    const dir = await api.pickDirectory(settings.autoExportDir || undefined, t('sniper.pickDirTitle'));
    if (!dir) return;
    const saved = await api.updateSettings({
      ...settings,
      autoExportDir: dir,
      autoExportEnabled: true,
    });
    onSettingsChange(saved);
  }

  async function handleToggleSound() {
    const saved = await api.updateSettings({
      ...settings,
      soundEnabled: !settings.soundEnabled,
    });
    onSettingsChange(saved);
  }

  async function handlePollMsChange(ms: number) {
    const saved = await api.updateSettings({
      ...settings,
      pollIntervalMs: ms,
    });
    onSettingsChange(saved);
  }

  const productStockMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of products) m.set(p.id, p.stock);
    return m;
  }, [products]);

  const sessionOrdersMap = useMemo(() => {
    const m = new Map<string, OrderRecord[]>();
    for (const o of orders) {
      const sid = o.snipeSessionId?.trim();
      if (!sid) continue;
      const list = m.get(sid);
      if (list) list.push(o);
      else m.set(sid, [o]);
    }
    return m;
  }, [orders]);

  async function handleExportSession(task: SniperTask, sessOrders: OrderRecord[]) {
    if (!sessOrders.length) return;
    const shortSid = (task.sessionId || task.id).slice(0, 8);
    const safeSku = task.sku.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'snipe';
    const dest = await api.pickSaveFile(`snipe_${safeSku}_${shortSid}.txt`, 'txt');
    if (!dest) return;
    try {
      const ids = sessOrders.map((o) => o.id);
      const count = await api.exportOrdersFile(ids, dest, 'txt');
      onToast(t('sniper.exportedSessionToast', { n: count, id: shortSid, path: dest }));
    } catch (err) {
      onToast(String(err), 'err');
    }
  }

  return (
    <div className="h-full grid grid-cols-12 gap-4 overflow-hidden">
      {/* Left 5 cols: Create Task + Auto-Export Config */}
      <div className="col-span-12 lg:col-span-5 flex flex-col gap-4 min-h-0 overflow-y-auto">
        <form onSubmit={handleCreate} className="panel p-4 space-y-3.5">
          <div className="pb-2.5 border-b border-[var(--rule)] flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[var(--text)] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[var(--accent-text)]" />
              {t('sniper.createTitle')}
            </h2>
          </div>

          <div>
            <label className="block text-[12px] text-[var(--muted)] mb-1">
              {t('sniper.productLabel')}
            </label>
            <select
              value={selectedProduct?.id || ''}
              onChange={(e) => {
                setProductId(e.target.value);
                setFormatId('');
              }}
              className="field w-full h-9 px-2.5 text-[12.5px]"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.sku}] {localizedProductName(p, lang)} — {t('sniper.stockWord')}: {p.stock} (
                  {formatVnd(p.price, lang)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11.5px] text-[var(--muted)] mb-1">
                {t('sniper.targetQty')}
              </label>
              <input
                type="number"
                min={1}
                max={50000}
                value={targetQty}
                onChange={(e) => {
                  const v = Math.max(1, Number(e.target.value) || 1);
                  setTargetQty(v);
                  setBatchQty(Math.min(v, 5000));
                }}
                className="field fig w-full h-9 px-2.5 text-[13px] font-medium"
              />
            </div>
            <div>
              <label className="block text-[11.5px] text-[var(--muted)] mb-1">
                {t('sniper.batchQty')}
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                value={batchQty}
                onChange={(e) =>
                  setBatchQty(Math.max(1, Math.min(5000, Number(e.target.value) || 1)))
                }
                className="field fig w-full h-9 px-2.5 text-[13px] font-medium"
              />
            </div>
            <div>
              <label className="block text-[11.5px] text-[var(--muted)] mb-1">
                {t('sniper.minStock')}
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                value={minStock}
                onChange={(e) => setMinStock(Math.max(1, Number(e.target.value) || 1))}
                className="field fig w-full h-9 px-2.5 text-[13px] font-medium"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11.5px] text-[var(--muted)] mb-1">
                {t('sniper.maxPrice')}
              </label>
              <input
                type="number"
                min={0}
                value={maxUnitPrice}
                onChange={(e) => setMaxUnitPrice(e.target.value)}
                placeholder={t('sniper.unlimited')}
                className="field fig w-full h-9 px-2.5 text-[12.5px]"
              />
            </div>
            <div>
              <label className="block text-[11.5px] text-[var(--muted)] mb-1">
                {t('shop.promoCode')}
              </label>
              <input
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder={t('common.optional')}
                className="field fig w-full h-9 px-2.5 text-[12.5px]"
              />
            </div>
          </div>

          {availFormats.length > 0 && (
            <div>
              <label className="block text-[11.5px] text-[var(--muted)] mb-1">
                {t('shop.deliveryFormat')}
              </label>
              <select
                value={formatId || availFormats[0].id}
                onChange={(e) => setFormatId(e.target.value)}
                className="field w-full h-9 px-2.5 text-[12.5px]"
              >
                {availFormats.map((f) => (
                  <option key={f.id} value={f.id}>
                    {localizedFormatName(f, lang)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--rule)] space-y-2 text-[12.5px] text-[var(--soft)]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={buyAvailable}
                onChange={(e) => setBuyAvailable(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('sniper.buyAvailable')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoExport}
                onChange={(e) => setAutoExport(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('sniper.autoExport')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={stopOnNoBalance}
                onChange={(e) => setStopOnNoBalance(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('sniper.stopNoBalance')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={armImmediately}
                onChange={(e) => setArmImmediately(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span className="text-[var(--text)] font-medium">{t('sniper.armImmediately')}</span>
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-[8px] bg-[var(--negative-tint)] border border-[var(--negative-border)] text-[12px] text-[var(--negative-text)]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !selectedProduct}
            className="btn btn-primary w-full h-9"
          >
            {submitting ? t('sniper.saving') : t('sniper.addTask')}
          </button>
        </form>

        {/* Auto-save & Fallback settings */}
        <div className="panel p-4 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--rule)]">
            <span className="text-[13px] font-semibold text-[var(--text)]">
              {t('sniper.autoSaveTitle')}
            </span>
            <button type="button" onClick={handleToggleSound} className="btn btn-sm">
              {settings.soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              {t('sniper.sound')}: {settings.soundEnabled ? t('common.on') : t('common.off')}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="field fig flex-1 h-8 px-2.5 flex items-center text-[11.5px] text-[var(--muted)] truncate">
              {settings.autoExportDir || t('sniper.noDir')}
            </div>
            <button type="button" onClick={handlePickAutoDir} className="btn btn-sm shrink-0">
              <FolderOpen className="w-3.5 h-3.5" />
              {t('sniper.folder')}
            </button>
          </div>

          <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
            <span>{t('sniper.pollCycle')}</span>
            <select
              value={settings.pollIntervalMs}
              onChange={(e) => handlePollMsChange(Number(e.target.value))}
              className="field fig h-8 px-2 text-[12px]"
            >
              <option value={250}>250 ms</option>
              <option value={500}>500 ms</option>
              <option value={1000}>1000 ms</option>
              <option value={2000}>2000 ms</option>
              <option value={3000}>3000 ms</option>
            </select>
          </div>
        </div>
      </div>

      {/* Right 7 cols: Active Tasks + Telemetry Console */}
      <div className="col-span-12 lg:col-span-7 flex flex-col gap-4 min-h-0 overflow-hidden">
        <div className="flex-1 min-h-0 panel flex flex-col overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--rule)] bg-[var(--chrome)] flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-[var(--text)]">
              {t('sniper.tasksTitle')}{' '}
              <span className="fig text-[var(--muted)] font-normal">({tasks.length})</span>
            </h2>
            <span className="text-[11.5px] text-[var(--muted)]">{t('sniper.sseTriggerHint')}</span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--rule)]">
            {tasks.length === 0 ? (
              <div className="p-8 text-center text-[12.5px] text-[var(--muted)]">
                {t('sniper.noTasks')}
              </div>
            ) : (
              tasks.map((task) => {
                const liveStock = productStockMap.get(task.productId) ?? 0;
                const pct = Math.min(100, Math.round((task.boughtQty / Math.max(1, task.targetQty)) * 100));
                const sessId = task.sessionId || task.id;
                const sessOrders = sessionOrdersMap.get(sessId) || [];
                const sessItemsCount = sessOrders.reduce((acc, o) => acc + o.items.length, 0);
                const badgeClass =
                  task.status === 'buying'
                    ? 'badge-info'
                    : task.status === 'watching' && task.enabled
                    ? 'badge-pos'
                    : task.status === 'completed'
                    ? 'badge'
                    : task.status === 'paused'
                    ? 'badge-warn'
                    : 'badge';

                return (
                  <div key={task.id} className="p-3.5 space-y-2.5 hover:bg-[#141923] transition-colors">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`badge ${badgeClass}`}>
                            {task.status === 'watching' && task.enabled
                              ? t('sniper.status.watching')
                              : task.status === 'buying'
                              ? t('sniper.status.buying')
                              : task.status === 'completed'
                              ? t('sniper.status.completed')
                              : task.status === 'paused'
                              ? t('sniper.status.paused')
                              : t('sniper.status.idle')}
                          </span>
                          <span className="text-[13.5px] font-medium text-[var(--text)] truncate">
                            {task.productName}
                          </span>
                          <span className="fig text-[11.5px] text-[var(--muted)]">{task.sku}</span>
                        </div>

                        <div className="fig text-[12px] text-[var(--muted)] mt-1 flex items-center gap-3 flex-wrap">
                          <span>
                            {t('sniper.progress')}:{' '}
                            <strong className="text-[var(--text)]">
                              {task.boughtQty}/{task.targetQty}
                            </strong>
                          </span>
                          <span>
                            {t('sniper.stockWord')}:{' '}
                            <strong
                              className={
                                liveStock > 0 ? 'text-[var(--accent-text)]' : 'text-[var(--muted)]'
                              }
                            >
                              {liveStock}
                            </strong>
                          </span>
                          <span>{t('sniper.batch', { n: task.batchQty })}</span>
                          {task.buyAvailable && (
                            <span className="text-[var(--soft)]">{t('sniper.buyAvailTag')}</span>
                          )}
                          {task.maxUnitPrice && (
                            <span>
                              {t('sniper.capTag', { price: formatVnd(task.maxUnitPrice, lang) })}
                            </span>
                          )}
                          <span>{t('sniper.wonOrders', { n: task.ordersWon })}</span>
                          <span className="text-[var(--soft)]">
                            {t('sniper.sessionTag', { id: sessId.slice(0, 6) })}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {sessOrders.length > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenSessionInOrders(sessId)}
                              className="btn btn-sm"
                              title={t('sniper.viewSession')}
                            >
                              <Layers className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                              {t('sniper.viewSession')}
                            </button>
                            {sessItemsCount > 0 && (
                              <button
                                type="button"
                                onClick={() => handleExportSession(task, sessOrders)}
                                className="btn btn-ghost btn-icon"
                                title={t('sniper.downloadSession')}
                                aria-label={t('sniper.downloadSession')}
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggle(task, false)}
                          className={`btn btn-sm ${task.enabled ? '' : 'btn-primary'}`}
                        >
                          {task.enabled ? (
                            <Pause className="w-3.5 h-3.5" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          {task.enabled ? t('sniper.stop') : t('sniper.start')}
                        </button>
                        {task.boughtQty > 0 && (
                          <button
                            type="button"
                            onClick={() => handleToggle(task, true)}
                            className="btn btn-ghost btn-icon"
                            title={t('sniper.resetTitle')}
                            aria-label={t('sniper.resetTitle')}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(task.id)}
                          className="btn btn-ghost btn-icon hover:text-[var(--negative-text)]"
                          title={t('sniper.deleteTitle')}
                          aria-label={t('sniper.deleteTitle')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="w-full h-1 bg-[var(--rule)] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    {task.lastError && (
                      <div className="text-[12px] text-[var(--warning-text)] truncate">
                        {task.lastError}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Live Telemetry Log */}
        <div className="h-52 panel bg-[var(--field)] flex flex-col overflow-hidden shrink-0">
          <div className="px-3.5 py-2 border-b border-[var(--rule)] bg-[var(--chrome)] flex items-center justify-between text-[12px]">
            <span className="flex items-center gap-1.5 font-medium text-[var(--soft)]">
              <Terminal className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              {t('sniper.logTitle')}{' '}
              <span className="fig text-[var(--muted)]">({logs.length})</span>
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 fig text-[11.5px] space-y-1">
            {logs.length === 0 ? (
              <div className="text-[var(--muted)] px-1 py-2">{t('sniper.logWaiting')}</div>
            ) : (
              [...logs].reverse().map((l) => (
                <div key={l.id} className="flex items-start gap-2.5 leading-relaxed">
                  <span className="text-[var(--muted)] shrink-0">{formatMsTime(l.ts)}</span>
                  <span
                    className={`shrink-0 uppercase text-[10.5px] font-medium ${
                      l.level === 'success'
                        ? 'text-[var(--accent-text)]'
                        : l.level === 'error'
                        ? 'text-[var(--negative-text)]'
                        : l.level === 'warn'
                        ? 'text-[var(--warning-text)]'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    [{l.level}]
                  </span>
                  <span className="text-[var(--soft)] break-all">{l.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
