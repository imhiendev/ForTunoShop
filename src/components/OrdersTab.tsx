// c:\Users\ADMIN\Downloads\ForTunoShop\src\components\OrdersTab.tsx
// Language: TypeScript (React 19) | Runtime: WebView2 | Target: Order Archive Manager with Snipe Session Grouping, Spinner & Progressive Rendering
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
  Layers,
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
  focusSessionId?: string | null;
  onClearFocusSession?: () => void;
  onOrdersSynced: (orders: OrderRecord[]) => void;
  onSingleOrderUpdated: (order: OrderRecord) => void;
  onSettingsChange: (settings: AppSettings) => void;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

interface OrderListEntry {
  key: string;
  kind: 'single' | 'session';
  sessionId: string | null;
  orderIds: string[];
  subOrders: OrderRecord[];
  productName: string;
  quantity: number;
  totalVnd: number;
  createdAt: string;
  status: string;
  pendingCount: number;
  items: string[];
  exportedPath: string | null;
}

const INITIAL_ORDERS_PAGE = 80;
const ORDERS_PAGE_STEP = 100;
const INITIAL_LINES_PAGE = 120;
const LINES_PAGE_STEP = 200;

function isPendingStatus(status: string): boolean {
  return status === 'pending' || status === 'placing' || status === 'reconciling';
}

function buildEntries(orders: OrderRecord[], groupSessions: boolean): OrderListEntry[] {
  if (!groupSessions) {
    return orders.map((o) => ({
      key: `order:${o.id}`,
      kind: 'single',
      sessionId: o.snipeSessionId || null,
      orderIds: [o.id],
      subOrders: [o],
      productName: o.product_name,
      quantity: o.quantity,
      totalVnd: Number(o.total) || 0,
      createdAt: o.created_at,
      status: o.status,
      pendingCount: isPendingStatus(o.status) ? 1 : 0,
      items: o.items,
      exportedPath: o.exportedPath || null,
    }));
  }

  const entries: OrderListEntry[] = [];
  const sessionIndex = new Map<string, number>();

  for (const o of orders) {
    const sid = o.snipeSessionId?.trim() || '';
    if (!sid) {
      entries.push({
        key: `order:${o.id}`,
        kind: 'single',
        sessionId: null,
        orderIds: [o.id],
        subOrders: [o],
        productName: o.product_name,
        quantity: o.quantity,
        totalVnd: Number(o.total) || 0,
        createdAt: o.created_at,
        status: o.status,
        pendingCount: isPendingStatus(o.status) ? 1 : 0,
        items: o.items,
        exportedPath: o.exportedPath || null,
      });
      continue;
    }

    const existingIdx = sessionIndex.get(sid);
    if (existingIdx === undefined) {
      sessionIndex.set(sid, entries.length);
      entries.push({
        key: `session:${sid}`,
        kind: 'session',
        sessionId: sid,
        orderIds: [o.id],
        subOrders: [o],
        productName: o.product_name,
        quantity: o.quantity,
        totalVnd: Number(o.total) || 0,
        createdAt: o.created_at,
        status: o.status,
        pendingCount: isPendingStatus(o.status) ? 1 : 0,
        items: [],
        exportedPath: o.exportedPath || null,
      });
    } else {
      const grp = entries[existingIdx];
      grp.orderIds.push(o.id);
      grp.subOrders.push(o);
      grp.quantity += o.quantity;
      grp.totalVnd += Number(o.total) || 0;
      if (isPendingStatus(o.status)) grp.pendingCount += 1;
      if (!grp.exportedPath && o.exportedPath) grp.exportedPath = o.exportedPath;
      if (o.created_at > grp.createdAt) grp.createdAt = o.created_at;
    }
  }

  for (const e of entries) {
    if (e.kind !== 'session') continue;
    // Order sub-orders chronologically (oldest -> newest) so merged items match auto-saved .txt order
    e.subOrders.sort((a, b) => {
      const cmp = a.created_at.localeCompare(b.created_at);
      if (cmp !== 0) return cmp;
      return (a.localSavedAt ?? 0) - (b.localSavedAt ?? 0);
    });
    e.orderIds = e.subOrders.map((s) => s.id);
    const mergedItems: string[] = [];
    for (const s of e.subOrders) {
      for (const line of s.items) mergedItems.push(line);
    }
    e.items = mergedItems;
    if (e.pendingCount > 0) {
      e.status = 'pending';
    } else if (e.subOrders.every((s) => s.status === 'delivered')) {
      e.status = 'delivered';
    } else {
      e.status = e.subOrders.find((s) => s.status !== 'delivered')?.status || e.subOrders[0].status;
    }
  }

  return entries;
}

export const OrdersTab: React.FC<Props> = ({
  orders,
  settings,
  focusSessionId,
  onClearFocusSession,
  onOrdersSynced,
  onSingleOrderUpdated,
  onSettingsChange,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'delivered' | 'pending'>('all');
  const [groupSessions, setGroupSessions] = useState(true);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [subOrderFilterId, setSubOrderFilterId] = useState<string | null>(null);
  const [isSwitching, startTransition] = useTransition();
  const [visibleEntries, setVisibleEntries] = useState(INITIAL_ORDERS_PAGE);
  const [visibleLines, setVisibleLines] = useState(INITIAL_LINES_PAGE);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);
  const [refreshingKey, setRefreshingKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const linesBoxRef = useRef<HTMLDivElement>(null);

  const allEntries = useMemo(() => buildEntries(orders, groupSessions), [orders, groupSessions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEntries.filter((e) => {
      if (statusFilter === 'delivered' && e.status !== 'delivered') return false;
      if (statusFilter === 'pending' && e.status === 'delivered') return false;
      if (!q) return true;
      if (e.productName.toLowerCase().includes(q)) return true;
      if (e.sessionId && e.sessionId.toLowerCase().includes(q)) return true;
      if (e.orderIds.some((id) => id.toLowerCase().includes(q))) return true;
      return e.items.some((line) => line.toLowerCase().includes(q));
    });
  }, [allEntries, search, statusFilter]);

  useEffect(() => {
    if (focusSessionId) {
      const targetKey = `session:${focusSessionId}`;
      setGroupSessions(true);
      setSearch('');
      setStatusFilter('all');
      setSelectedKey(targetKey);
      setDetailKey(targetKey);
      setSubOrderFilterId(null);
      setVisibleLines(INITIAL_LINES_PAGE);
      onClearFocusSession?.();
    }
  }, [focusSessionId, onClearFocusSession]);

  useEffect(() => {
    setVisibleEntries(INITIAL_ORDERS_PAGE);
  }, [search, statusFilter, groupSessions]);

  const displayedEntries = useMemo(
    () => filtered.slice(0, visibleEntries),
    [filtered, visibleEntries],
  );

  const activeEntry = useMemo(
    () => allEntries.find((e) => e.key === detailKey) || filtered[0] || null,
    [allEntries, filtered, detailKey],
  );

  const activeSubOrder = useMemo(() => {
    if (!activeEntry || !subOrderFilterId) return null;
    return activeEntry.subOrders.find((s) => s.id === subOrderFilterId) || null;
  }, [activeEntry, subOrderFilterId]);

  const activeItems = useMemo(
    () => (activeSubOrder ? activeSubOrder.items : activeEntry ? activeEntry.items : []),
    [activeEntry, activeSubOrder],
  );

  const activeOrderIdsForExport = useMemo(
    () => (activeSubOrder ? [activeSubOrder.id] : activeEntry ? activeEntry.orderIds : []),
    [activeEntry, activeSubOrder],
  );

  const displayedLines = useMemo(
    () => activeItems.slice(0, visibleLines),
    [activeItems, visibleLines],
  );

  const totalItems = useMemo(() => orders.reduce((acc, o) => acc + o.items.length, 0), [orders]);

  function handleSelectEntry(key: string) {
    if (key === selectedKey && key === detailKey) return;
    setSelectedKey(key);
    startTransition(() => {
      setDetailKey(key);
      setSubOrderFilterId(null);
      setVisibleLines(INITIAL_LINES_PAGE);
    });
    if (linesBoxRef.current) {
      linesBoxRef.current.scrollTop = 0;
    }
  }

  function handleSelectSubOrder(orderId: string | null) {
    setSubOrderFilterId(orderId);
    setVisibleLines(INITIAL_LINES_PAGE);
    if (linesBoxRef.current) {
      linesBoxRef.current.scrollTop = 0;
    }
  }

  function handleOrdersScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    if (visibleEntries < filtered.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 160) {
      setVisibleEntries((n) => Math.min(filtered.length, n + ORDERS_PAGE_STEP));
    }
  }

  function handleLinesScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    if (visibleLines < activeItems.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 200) {
      setVisibleLines((n) => Math.min(activeItems.length, n + LINES_PAGE_STEP));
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

  async function handleRefreshEntry(entry: OrderListEntry) {
    setRefreshingKey(entry.key);
    try {
      if (entry.kind === 'single' || activeSubOrder) {
        const targetId = activeSubOrder ? activeSubOrder.id : entry.orderIds[0];
        const fresh = await api.refreshSingleOrder(targetId);
        onSingleOrderUpdated(fresh);
        onToast(t('orders.updatedToast', { id: targetId.slice(0, 8), status: fresh.status }));
      } else {
        const pendingIds = entry.subOrders.filter((s) => isPendingStatus(s.status)).map((s) => s.id);
        const idsToRefresh = (pendingIds.length > 0 ? pendingIds : entry.orderIds).slice(0, 20);
        let refreshed = 0;
        for (const oid of idsToRefresh) {
          const fresh = await api.refreshSingleOrder(oid);
          onSingleOrderUpdated(fresh);
          refreshed += 1;
        }
        onToast(t('orders.sessionRefreshedToast', { n: refreshed }));
      }
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setRefreshingKey(null);
    }
  }

  function toggleCheckEntry(entry: OrderListEntry) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      const allChecked = entry.orderIds.every((id) => next.has(id));
      for (const id of entry.orderIds) {
        if (allChecked) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  const visibleOrderIds = useMemo(
    () => filtered.flatMap((e) => e.orderIds),
    [filtered],
  );

  function toggleAllVisible() {
    const allChecked = visibleOrderIds.length > 0 && visibleOrderIds.every((id) => checkedIds.has(id));
    setCheckedIds(allChecked ? new Set() : new Set(visibleOrderIds));
  }

  async function handleExport(
    orderIds: string[],
    format: 'txt' | 'csv' | 'json',
    nameHint?: string,
  ) {
    if (!orderIds.length) return;
    const defaultName = nameHint
      ? `${nameHint}.${format}`
      : orderIds.length === 1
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
  const showDetailSpinner =
    isSwitching || (activeEntry !== null && refreshingKey === activeEntry.key);

  const exportNameHint = useMemo(() => {
    if (!activeEntry) return undefined;
    if (activeSubOrder) return `order-${activeSubOrder.id.slice(0, 8)}`;
    if (activeEntry.kind === 'session' && activeEntry.sessionId) {
      const safe = activeEntry.productName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32) || 'snipe';
      return `snipe_${safe}_${activeEntry.sessionId.slice(0, 8)}`;
    }
    return `order-${activeEntry.orderIds[0].slice(0, 8)}`;
  }, [activeEntry, activeSubOrder]);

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

          <button
            type="button"
            onClick={() => {
              startTransition(() => {
                setGroupSessions((v) => !v);
                setSelectedKey(null);
                setDetailKey(null);
                setSubOrderFilterId(null);
              });
            }}
            className={`btn btn-sm ${
              groupSessions ? 'border-[var(--accent-border)] text-[var(--accent-text)]' : ''
            }`}
            title={t('orders.groupSessionsTitle')}
          >
            <Layers className="w-3.5 h-3.5" />
            {t('orders.groupSessions')}: {groupSessions ? t('common.on') : t('common.off')}
          </button>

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
        {/* Left 6 cols: Order / Session List */}
        <div className="col-span-12 lg:col-span-6 panel flex flex-col overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[var(--rule)] bg-[var(--chrome)] flex items-center justify-between text-[12px] text-[var(--muted)]">
            <button
              type="button"
              onClick={toggleAllVisible}
              className="inline-flex items-center gap-1.5 hover:text-[var(--text)] cursor-pointer"
            >
              {visibleOrderIds.length > 0 && visibleOrderIds.every((id) => checkedIds.has(id)) ? (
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
            {displayedEntries.length === 0 ? (
              <div className="p-10 text-center text-[12.5px] text-[var(--muted)]">
                {t('orders.emptyFilter')}
              </div>
            ) : (
              <>
                {displayedEntries.map((entry) => {
                  const isActive = (selectedKey || activeEntry?.key) === entry.key;
                  const isRowLoading =
                    isSwitching && selectedKey === entry.key && detailKey !== entry.key;
                  const isChecked =
                    entry.orderIds.length > 0 && entry.orderIds.every((id) => checkedIds.has(id));
                  const badgeCls =
                    entry.status === 'delivered'
                      ? 'badge-pos'
                      : entry.status === 'pending'
                      ? 'badge-warn'
                      : 'badge-neg';

                  return (
                    <div
                      key={entry.key}
                      onClick={() => handleSelectEntry(entry.key)}
                      className={`px-3.5 py-2.5 flex items-center gap-3 cursor-pointer transition-colors ${
                        isActive ? 'bg-[var(--raised)]' : 'hover:bg-[#141923]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheckEntry(entry);
                        }}
                        className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
                        aria-label={entry.key}
                      >
                        {isChecked ? (
                          <CheckSquare className="w-4 h-4 text-[var(--accent-text)]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          {entry.kind === 'session' ? (
                            <span className="badge badge-info shrink-0 inline-flex items-center gap-1">
                              <Layers className="w-3 h-3" />
                              {t('orders.sessionBadge', { n: entry.subOrders.length })}
                            </span>
                          ) : (
                            <span className="fig text-[12px] text-[var(--soft)] shrink-0">
                              #{entry.orderIds[0].slice(0, 8)}
                            </span>
                          )}
                          <span className="text-[13px] font-medium text-[var(--text)] truncate">
                            {entry.productName}
                          </span>
                          {isRowLoading && (
                            <Loader2 className="w-3.5 h-3.5 text-[var(--accent-text)] animate-spin shrink-0" />
                          )}
                        </div>
                        <div className="fig text-[11.5px] text-[var(--muted)] mt-0.5 flex items-center gap-2.5 flex-wrap">
                          <span>{formatDateTime(entry.createdAt, lang)}</span>
                          <span>×{entry.quantity}</span>
                          <span>{t('orders.linesCount', { n: entry.items.length })}</span>
                          {entry.kind === 'session' && entry.sessionId && (
                            <span className="text-[var(--soft)]">#{entry.sessionId.slice(0, 6)}</span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex flex-col items-end gap-1">
                        <span className="fig text-[12.5px] font-medium text-[var(--text)]">
                          {formatVnd(entry.totalVnd, lang)}
                        </span>
                        <span className={`badge ${badgeCls}`}>
                          {entry.pendingCount > 0 && entry.kind === 'session'
                            ? t('orders.sessionPendingSummary', {
                                pending: entry.pendingCount,
                                total: entry.subOrders.length,
                              })
                            : entry.status === 'delivered'
                            ? t('orders.delivered')
                            : entry.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {visibleEntries < filtered.length && (
                  <div className="p-3 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleEntries((n) => Math.min(filtered.length, n + ORDERS_PAGE_STEP))
                      }
                      className="btn btn-sm"
                    >
                      {t('orders.loadMore')} ({visibleEntries}/{filtered.length})
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Right 6 cols: Order / Session Detail + Items */}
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

          {activeEntry ? (
            <>
              <div className="p-4 border-b border-[var(--rule)] space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-[var(--text)]">
                      {activeEntry.productName} ×{' '}
                      {activeSubOrder ? activeSubOrder.quantity : activeEntry.quantity}
                    </h3>
                    <div className="fig text-[11.5px] text-[var(--muted)] mt-1 flex items-center gap-2 flex-wrap">
                      {activeEntry.kind === 'session' && !activeSubOrder && activeEntry.sessionId ? (
                        <span>
                          {t('orders.sessionHeaderSub', {
                            id: activeEntry.sessionId.slice(0, 8),
                            n: activeEntry.subOrders.length,
                          })}
                        </span>
                      ) : (
                        <>
                          <span>{activeSubOrder ? activeSubOrder.id : activeEntry.orderIds[0]}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const targetId = activeSubOrder
                                ? activeSubOrder.id
                                : activeEntry.orderIds[0];
                              void handleCopyText(`id:${targetId}`, targetId);
                            }}
                            className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                            title={t('orders.copyUuid')}
                            aria-label={t('orders.copyUuid')}
                          >
                            {copiedId ===
                            `id:${activeSubOrder ? activeSubOrder.id : activeEntry.orderIds[0]}` ? (
                              <Check className="w-3 h-3 text-[var(--accent-text)]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </>
                      )}
                      <span>·</span>
                      <span className="text-[var(--text)] font-medium">
                        {formatVnd(
                          activeSubOrder ? activeSubOrder.total : activeEntry.totalVnd,
                          lang,
                        )}
                      </span>
                      <span>·</span>
                      <span>
                        {formatDateTime(
                          activeSubOrder ? activeSubOrder.created_at : activeEntry.createdAt,
                          lang,
                        )}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRefreshEntry(activeEntry)}
                    disabled={refreshingKey === activeEntry.key}
                    className="btn btn-ghost btn-icon shrink-0"
                    title={t('orders.reloadOrder')}
                    aria-label={t('orders.reloadOrder')}
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${
                        refreshingKey === activeEntry.key ? 'animate-spin text-[var(--accent-text)]' : ''
                      }`}
                    />
                  </button>
                </div>

                {/* Sub-orders pill bar for grouped snipe sessions */}
                {activeEntry.kind === 'session' && activeEntry.subOrders.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap max-h-20 overflow-y-auto pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleSelectSubOrder(null)}
                      className={`px-2 py-0.5 rounded-[6px] border fig text-[11px] cursor-pointer transition-colors ${
                        subOrderFilterId === null
                          ? 'bg-[var(--accent-tint)] border-[var(--accent-border)] text-[var(--accent-text)]'
                          : 'bg-[var(--field)] border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {t('orders.sessionAllPill', { n: activeEntry.items.length })}
                    </button>
                    {activeEntry.subOrders.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => handleSelectSubOrder(sub.id)}
                        className={`px-2 py-0.5 rounded-[6px] border fig text-[11px] cursor-pointer transition-colors ${
                          subOrderFilterId === sub.id
                            ? 'bg-[var(--accent-tint)] border-[var(--accent-border)] text-[var(--accent-text)]'
                            : 'bg-[var(--field)] border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                        title={`${sub.id} · ${formatDateTime(sub.created_at, lang)}`}
                      >
                        #{sub.id.slice(0, 6)} ×{sub.quantity}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={activeItems.length === 0}
                    onClick={() =>
                      handleCopyText(
                        `all:${activeEntry.key}:${subOrderFilterId || 'all'}`,
                        activeItems.join('\n'),
                      )
                    }
                    className="btn btn-primary btn-sm"
                  >
                    {copiedId === `all:${activeEntry.key}:${subOrderFilterId || 'all'}` ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedId === `all:${activeEntry.key}:${subOrderFilterId || 'all'}`
                      ? t('common.copied')
                      : t('orders.copyLines', { n: activeItems.length })}
                  </button>

                  <button
                    type="button"
                    disabled={activeItems.length === 0}
                    onClick={() => handleExport(activeOrderIdsForExport, 'txt', exportNameHint)}
                    className="btn btn-sm"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {t('orders.downloadTxt')}
                  </button>

                  <button
                    type="button"
                    disabled={activeItems.length === 0}
                    onClick={() => handleExport(activeOrderIdsForExport, 'csv', exportNameHint)}
                    className="btn btn-sm"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {t('orders.downloadCsv')}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExport(activeOrderIdsForExport, 'json', exportNameHint)}
                    className="btn btn-sm"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    {t('orders.downloadJson')}
                  </button>
                </div>

                {(activeSubOrder?.exportedPath || activeEntry.exportedPath) && (
                  <div className="fig text-[11.5px] text-[var(--accent-text)] truncate">
                    {t('orders.savedAt', {
                      path: activeSubOrder?.exportedPath || activeEntry.exportedPath || '',
                    })}
                  </div>
                )}
              </div>

              <div
                ref={linesBoxRef}
                onScroll={handleLinesScroll}
                className="flex-1 overflow-y-auto divide-y divide-[var(--rule)] bg-[var(--field)]"
              >
                {activeItems.length === 0 ? (
                  <div className="p-8 text-center text-[12.5px] text-[var(--warning-text)]">
                    {t('orders.pendingDetail', {
                      status: activeSubOrder ? activeSubOrder.status : activeEntry.status,
                    })}
                  </div>
                ) : (
                  <>
                    {displayedLines.map((line, idx) => (
                      <div
                        key={`${activeEntry.key}-${subOrderFilterId || 'all'}-${idx}`}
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
                    {visibleLines < activeItems.length && (
                      <div className="px-4 py-3 flex items-center justify-between gap-2 text-[12px] text-[var(--muted)] bg-[var(--chrome)]">
                        <span className="fig">
                          {t('orders.showingLines', {
                            shown: visibleLines,
                            total: activeItems.length,
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setVisibleLines((n) =>
                              Math.min(activeItems.length, n + LINES_PAGE_STEP),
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
