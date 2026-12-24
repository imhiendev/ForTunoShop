// c:\Users\ADMIN\Downloads\ForTunoShop\src\components\OrdersTab.tsx
// Language: TypeScript (React 19) | Runtime: WebView2 | Target: Order Archive Manager with Smooth Spinner & Progressive Rendering
import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  Square,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatVnd } from '../lib/format';
import { useI18n } from '../lib/i18n';
import type { AppSettings, OrderRecord } from '../lib/types';

interface Props {
  orders: OrderRecord[];
  settings: AppSettings;
  onOrdersSynced: (orders: OrderRecord[]) => void;
  onSingleOrderUpdated: (order: OrderRecord) => void;
  onSettingsChange: (settings: AppSettings) => void;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

const INITIAL_ORDERS_PAGE = 80;
const ORDERS_PAGE_STEP = 100;
const INITIAL_LINES_PAGE = 120;
const LINES_PAGE_STEP = 200;

export const OrdersTab: React.FC<Props> = ({
  orders,
  settings,
  onOrdersSynced,
  onSingleOrderUpdated,
  onSettingsChange,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'delivered' | 'pending'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(orders[0]?.id ?? null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(orders[0]?.id ?? null);
  const [isSwitching, startTransition] = useTransition();
  const [visibleOrders, setVisibleOrders] = useState(INITIAL_ORDERS_PAGE);
  const [visibleLines, setVisibleLines] = useState(INITIAL_LINES_PAGE);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const linesBoxRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter === 'delivered' && o.status !== 'delivered') return false;
      if (statusFilter === 'pending' && o.status === 'delivered') return false;
      if (!q) return true;
      if (o.id.toLowerCase().includes(q) || o.product_name.toLowerCase().includes(q)) return true;
      return o.items.some((line) => line.toLowerCase().includes(q));
    });
  }, [orders, search, statusFilter]);

  useEffect(() => {
    setVisibleOrders(INITIAL_ORDERS_PAGE);
  }, [search, statusFilter]);

  const displayedOrders = useMemo(
    () => filtered.slice(0, visibleOrders),
    [filtered, visibleOrders],
  );

  const activeOrder = useMemo(
    () => orders.find((o) => o.id === detailOrderId) || filtered[0] || null,
    [orders, filtered, detailOrderId],
  );

  const displayedLines = useMemo(
    () => (activeOrder ? activeOrder.items.slice(0, visibleLines) : []),
    [activeOrder, visibleLines],
  );

  const totalItems = useMemo(() => orders.reduce((acc, o) => acc + o.items.length, 0), [orders]);

  function handleSelectOrder(orderId: string) {
    if (orderId === selectedOrderId && orderId === detailOrderId) return;
    setSelectedOrderId(orderId);
    startTransition(() => {
      setDetailOrderId(orderId);
      setVisibleLines(INITIAL_LINES_PAGE);
    });
    if (linesBoxRef.current) {
      linesBoxRef.current.scrollTop = 0;
    }
  }

  function handleOrdersScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    if (visibleOrders < filtered.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 160) {
      setVisibleOrders((n) => Math.min(filtered.length, n + ORDERS_PAGE_STEP));
    }
  }

  function handleLinesScroll(e: React.UIEvent<HTMLDivElement>) {
    if (!activeOrder) return;
    const el = e.currentTarget;
    if (visibleLines < activeOrder.items.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 200) {
      setVisibleLines((n) => Math.min(activeOrder.items.length, n + LINES_PAGE_STEP));
    }
  }

  async function handleSync() {
    setSyncing(true);
    try {
      const merged = await api.syncOrders();
      onOrdersSynced(merged);
      onToast(t('orders.syncedToast', { n: merged.length }));
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setSyncing(false);
    }
  }

  async function handleRefreshOne(orderId: string) {
    setRefreshingId(orderId);
    try {
      const fresh = await api.refreshSingleOrder(orderId);
      onSingleOrderUpdated(fresh);
      onToast(t('orders.updatedToast', { id: orderId.slice(0, 8), status: fresh.status }));
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setRefreshingId(null);
    }
  }

  function toggleCheck(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    const visibleIds = filtered.map((o) => o.id);
    const allChecked = visibleIds.length > 0 && visibleIds.every((id) => checkedIds.has(id));
    setCheckedIds(allChecked ? new Set() : new Set(visibleIds));
  }

  async function handleExport(orderIds: string[], format: 'txt' | 'csv' | 'json') {
    if (!orderIds.length) return;
    const defaultName =
      orderIds.length === 1
        ? `order-${orderIds[0].slice(0, 8)}.${format}`
        : `tunoshop-${orderIds.length}-orders.${format}`;
    const dest = await api.pickSaveFile(defaultName, format);
    if (!dest) return;
    try {
      const count = await api.exportOrdersFile(orderIds, dest, format);
      onToast(t('orders.exportedToast', { n: count, path: dest }));
    } catch (err) {
      onToast(String(err), 'err');
    }
  }

  async function handleCopyText(id: string, text: string) {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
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
    onToast(t('orders.autoSaveEnabled', { dir }));
  }

  async function handleToggleAutoExport() {
    if (!settings.autoExportEnabled && !settings.autoExportDir) {
      await handlePickAutoDir();
      return;
    }
    const saved = await api.updateSettings({
      ...settings,
      autoExportEnabled: !settings.autoExportEnabled,
    });
    onSettingsChange(saved);
  }

  const bulkIds = Array.from(checkedIds);
  const showDetailSpinner = isSwitching || (activeOrder !== null && refreshingId === activeOrder.id);

  return (
    <div className="h-full flex flex-col gap-3 overflow-hidden">
      {/* Toolbar */}
      <div className="panel p-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('orders.searchPlaceholder')}
              className="field w-full h-8 pl-8 pr-3 text-[12.5px]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'delivered' | 'pending')}
            className="field h-8 px-2.5 text-[12.5px]"
          >
            <option value="all">
              {t('orders.filterAll', { orders: orders.length, items: totalItems })}
            </option>
            <option value="delivered">{t('orders.filterDelivered')}</option>
            <option value="pending">{t('orders.filterPending')}</option>
          </select>

          <button type="button" onClick={handleSync} disabled={syncing} className="btn btn-sm">
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin text-[var(--accent-text)]' : ''}`} />
            {t('orders.sync')}
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {bulkIds.length > 0 && (
            <div className="flex items-center gap-1.5 pr-2 border-r border-[var(--border)]">
              <span className="fig text-[12px] text-[var(--soft)]">
                {t('orders.selectedCount', { n: bulkIds.length })}
              </span>
              <button type="button" onClick={() => handleExport(bulkIds, 'txt')} className="btn btn-primary btn-sm">
                {t('orders.mergeTxt')}
              </button>
              <button type="button" onClick={() => handleExport(bulkIds, 'csv')} className="btn btn-sm">
                .CSV
              </button>
              <button type="button" onClick={() => handleExport(bulkIds, 'json')} className="btn btn-sm">
                .JSON
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleAutoExport}
            className={`btn btn-sm ${
              settings.autoExportEnabled && settings.autoExportDir
                ? 'border-[var(--accent-border)] text-[var(--accent-text)]'
                : ''
            }`}
            title={settings.autoExportDir || t('orders.autoSaveTitle')}
          >
            <Download className="w-3.5 h-3.5" />
            {t('orders.autoSave')}:{' '}
            {settings.autoExportEnabled && settings.autoExportDir ? t('common.on') : t('common.off')}
          </button>

          <button
            type="button"
            onClick={handlePickAutoDir}
            className="btn btn-ghost btn-icon"
            title={
              settings.autoExportDir
                ? t('orders.folderLabel', { dir: settings.autoExportDir })
                : t('orders.pickFolder')
            }
            aria-label={t('orders.pickFolder')}
          >
            <FolderOpen className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Split Master-Detail */}
      <div className="flex-1 min-h-0 grid grid-cols-12 gap-4 overflow-hidden">
        {/* Left 6 cols: Order List */}
        <div className="col-span-12 lg:col-span-6 panel flex flex-col overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[var(--rule)] bg-[var(--chrome)] flex items-center justify-between text-[12px] text-[var(--muted)]">
            <button
              type="button"
              onClick={toggleAllVisible}
              className="inline-flex items-center gap-1.5 hover:text-[var(--text)] cursor-pointer"
            >
              {filtered.length > 0 && filtered.every((o) => checkedIds.has(o.id)) ? (
                <CheckSquare className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
              <span>{t('orders.selectAll', { n: filtered.length })}</span>
            </button>
            <span>{t('orders.localArchive')}</span>
          </div>

          <div
            onScroll={handleOrdersScroll}
            className="flex-1 overflow-y-auto divide-y divide-[var(--rule)]"
          >
            {displayedOrders.length === 0 ? (
              <div className="p-10 text-center text-[12.5px] text-[var(--muted)]">
                {t('orders.emptyFilter')}
              </div>
            ) : (
              <>
                {displayedOrders.map((o) => {
                  const isActive = (selectedOrderId || activeOrder?.id) === o.id;
                  const isRowLoading = isSwitching && selectedOrderId === o.id && detailOrderId !== o.id;
                  const isChecked = checkedIds.has(o.id);
                  const badgeCls =
                    o.status === 'delivered'
                      ? 'badge-pos'
                      : o.status === 'pending'
                      ? 'badge-warn'
                      : 'badge-neg';

                  return (
                    <div
                      key={o.id}
                      onClick={() => handleSelectOrder(o.id)}
                      className={`px-3.5 py-2.5 flex items-center gap-3 cursor-pointer transition-colors ${
                        isActive ? 'bg-[var(--raised)]' : 'hover:bg-[#141923]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheck(o.id);
                        }}
                        className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
                        aria-label={o.id.slice(0, 8)}
                      >
                        {isChecked ? (
                          <CheckSquare className="w-4 h-4 text-[var(--accent-text)]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="fig text-[12px] text-[var(--soft)] shrink-0">
                            #{o.id.slice(0, 8)}
                          </span>
                          <span className="text-[13px] font-medium text-[var(--text)] truncate">
                            {o.product_name}
                          </span>
                          {isRowLoading && (
                            <Loader2 className="w-3.5 h-3.5 text-[var(--accent-text)] animate-spin shrink-0" />
                          )}
                        </div>
                        <div className="fig text-[11.5px] text-[var(--muted)] mt-0.5 flex items-center gap-2.5">
                          <span>{formatDateTime(o.created_at, lang)}</span>
                          <span>×{o.quantity}</span>
                          <span>{t('orders.linesCount', { n: o.items.length })}</span>
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex flex-col items-end gap-1">
                        <span className="fig text-[12.5px] font-medium text-[var(--text)]">
                          {formatVnd(o.total, lang)}
                        </span>
                        <span className={`badge ${badgeCls}`}>
                          {o.status === 'delivered' ? t('orders.delivered') : o.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {visibleOrders < filtered.length && (
                  <div className="p-3 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleOrders((n) => Math.min(filtered.length, n + ORDERS_PAGE_STEP))
                      }
                      className="btn btn-sm"
                    >
                      {t('orders.loadMore')} ({visibleOrders}/{filtered.length})
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Right 6 cols: Order Detail + Items */}
        <div className="col-span-12 lg:col-span-6 panel flex flex-col overflow-hidden relative">
          {showDetailSpinner && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 z-20 bg-[var(--ground)]/75 flex flex-col items-center justify-center gap-2.5"
            >
              <Loader2 className="w-6 h-6 text-[var(--accent-text)] animate-spin" />
              <span className="text-[12.5px] text-[var(--soft)]">{t('orders.loadingOrder')}</span>
            </div>
          )}

          {activeOrder ? (
            <>
              <div className="p-4 border-b border-[var(--rule)] space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-[var(--text)]">
                      {activeOrder.product_name} × {activeOrder.quantity}
                    </h3>
                    <div className="fig text-[11.5px] text-[var(--muted)] mt-1 flex items-center gap-2 flex-wrap">
                      <span>{activeOrder.id}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyText(`id:${activeOrder.id}`, activeOrder.id)}
                        className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                        title={t('orders.copyUuid')}
                        aria-label={t('orders.copyUuid')}
                      >
                        {copiedId === `id:${activeOrder.id}` ? (
                          <Check className="w-3 h-3 text-[var(--accent-text)]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                      <span>·</span>
                      <span className="text-[var(--text)] font-medium">
                        {formatVnd(activeOrder.total, lang)}
                      </span>
                      <span>·</span>
                      <span>{formatDateTime(activeOrder.created_at, lang)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRefreshOne(activeOrder.id)}
                    disabled={refreshingId === activeOrder.id}
                    className="btn btn-ghost btn-icon shrink-0"
                    title={t('orders.reloadOrder')}
                    aria-label={t('orders.reloadOrder')}
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${refreshingId === activeOrder.id ? 'animate-spin text-[var(--accent-text)]' : ''}`}
                    />
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={activeOrder.items.length === 0}
                    onClick={() => handleCopyText(`all:${activeOrder.id}`, activeOrder.items.join('\n'))}
                    className="btn btn-primary btn-sm"
                  >
                    {copiedId === `all:${activeOrder.id}` ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedId === `all:${activeOrder.id}`
                      ? t('common.copied')
                      : t('orders.copyLines', { n: activeOrder.items.length })}
                  </button>

                  <button
                    type="button"
                    disabled={activeOrder.items.length === 0}
                    onClick={() => handleExport([activeOrder.id], 'txt')}
                    className="btn btn-sm"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {t('orders.downloadTxt')}
                  </button>

                  <button
                    type="button"
                    disabled={activeOrder.items.length === 0}
                    onClick={() => handleExport([activeOrder.id], 'csv')}
                    className="btn btn-sm"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {t('orders.downloadCsv')}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExport([activeOrder.id], 'json')}
                    className="btn btn-sm"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    {t('orders.downloadJson')}
                  </button>
                </div>

                {activeOrder.exportedPath && (
                  <div className="fig text-[11.5px] text-[var(--accent-text)] truncate">
                    {t('orders.savedAt', { path: activeOrder.exportedPath })}
                  </div>
                )}
              </div>

              <div
                ref={linesBoxRef}
                onScroll={handleLinesScroll}
                className="flex-1 overflow-y-auto divide-y divide-[var(--rule)] bg-[var(--field)]"
              >
                {activeOrder.items.length === 0 ? (
                  <div className="p-8 text-center text-[12.5px] text-[var(--warning-text)]">
                    {t('orders.pendingDetail', { status: activeOrder.status })}
                  </div>
                ) : (
                  <>
                    {displayedLines.map((line, idx) => (
                      <div
                        key={`${activeOrder.id}-${idx}`}
                        className="group flex items-start gap-2.5 px-3 py-1.5 hover:bg-[var(--surface)] fig text-[11.5px]"
                      >
                        <span className="text-[var(--muted)] select-none w-7 text-right shrink-0">
                          {idx + 1}
                        </span>
                        <span className="text-[var(--soft)] flex-1 break-all select-text">{line}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(`line:${idx}`, line)}
                          className="opacity-60 group-hover:opacity-100 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer shrink-0 p-0.5"
                          title={t('orders.copyLine')}
                          aria-label={t('orders.copyLine')}
                        >
                          {copiedId === `line:${idx}` ? (
                            <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    ))}
                    {visibleLines < activeOrder.items.length && (
                      <div className="px-4 py-3 flex items-center justify-between gap-2 text-[12px] text-[var(--muted)] bg-[var(--chrome)]">
                        <span className="fig">
                          {t('orders.showingLines', {
                            shown: visibleLines,
                            total: activeOrder.items.length,
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setVisibleLines((n) =>
                              Math.min(activeOrder.items.length, n + LINES_PAGE_STEP),
                            )
                          }
                          className="btn btn-sm"
                        >
                          {t('orders.loadMore')}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-[12.5px] text-[var(--muted)]">
              {t('orders.selectPrompt')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
