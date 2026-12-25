// c:\Users\ADMIN\Downloads\ForTunoShop\src\App.tsx
// Language: TypeScript (React 19) | Runtime: Tauri v2 WebView2 | Target: Root Application State & Realtime Wiring
import React, { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import { LoginScreen } from './components/LoginScreen';
import { OrdersTab } from './components/OrdersTab';
import { ShopTab } from './components/ShopTab';
import { SniperTab } from './components/SniperTab';
import { TopBar } from './components/TopBar';
import { WalletTab } from './components/WalletTab';
import { api } from './lib/api';
import { playSuccessChime } from './lib/format';
import { useI18n } from './lib/i18n';
import type {
  AccountFormat,
  ActiveTab,
  AppSettings,
  FastBuyResponse,
  LedgerEntry,
  LoginResponse,
  OrderRecord,
  Product,
  ProfileSummary,
  RealtimeStatus,
  SniperLogEntry,
  SniperTask,
  UserProfile,
} from './lib/types';

interface Toast {
  id: number;
  msg: string;
  tone: 'ok' | 'err';
}

const DEFAULT_SETTINGS: AppSettings = {
  autoExportDir: null,
  autoExportEnabled: false,
  pollIntervalMs: 1000,
  soundEnabled: true,
};

const DEFAULT_REALTIME: RealtimeStatus = {
  mode: 'disconnected',
  connected: false,
  latencyMs: null,
  lastEventAt: null,
  rateUsed60s: 0,
  rateLimit60s: 1200,
  sseSupported: true,
  error: null,
};

export const App: React.FC = () => {
  const { t } = useI18n();
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [activeProfile, setActiveProfile] = useState<ProfileSummary | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [formats, setFormats] = useState<AccountFormat[]>([]);
  const [museFormats, setMuseFormats] = useState<AccountFormat[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [tasks, setTasks] = useState<SniperTask[]>([]);
  const [logs, setLogs] = useState<SniperLogEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [realtime, setRealtime] = useState<RealtimeStatus>(DEFAULT_REALTIME);

  const [activeTab, setActiveTab] = useState<ActiveTab>('shop');
  const [renderedTab, setRenderedTab] = useState<ActiveTab>('shop');
  const [tabPending, startTabTransition] = useTransition();
  const [preselectedSnipe, setPreselectedSnipe] = useState<Product | null>(null);
  const [focusOrderSessionId, setFocusOrderSessionId] = useState<string | null>(null);

  const handleTabChange = useCallback((tab: ActiveTab) => {
    setActiveTab(tab);
    startTabTransition(() => {
      setRenderedTab(tab);
    });
  }, []);
  const [refreshing, setRefreshing] = useState(false);
  const [balanceDelta, setBalanceDelta] = useState<string | null>(null);
  const [balanceFlashTick, setBalanceFlashTick] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);

  const soundEnabledRef = useRef(settings.soundEnabled);
  soundEnabledRef.current = settings.soundEnabled;

  const showToast = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    const id = Date.now();
    setToast({ id, msg, tone });
    setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 3500);
  }, []);

  const loadProfiles = useCallback(async () => {
    try {
      const list = await api.listProfiles();
      setProfiles(list);
    } catch {
      // Ignore on startup
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  // Subscribe to Rust realtime/sniper events once logged in
  useEffect(() => {
    if (!activeProfile) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    (async () => {
      const u1 = await api.onRealtimeStatus((st) => {
        if (!disposed) setRealtime(st);
      });
      const u2 = await api.onRealtimeBalance((ev) => {
        if (disposed) return;
        setUser((prev) => (prev ? { ...prev, balance: ev.balance } : prev));
        if (ev.delta && ev.delta !== '0') {
          setBalanceDelta(ev.delta);
          setBalanceFlashTick((n) => n + 1);
          setTimeout(() => setBalanceDelta(null), 3500);
        } else {
          setBalanceFlashTick((n) => n + 1);
        }
      });
      const u3 = await api.onRealtimeStock((updated) => {
        if (disposed) return;
        setProducts((prev) => {
          if (updated.length === 0) return prev;
          const byId = new Map(prev.map((p) => [p.id, p]));
          for (const item of updated) {
            const old = byId.get(item.id);
            byId.set(item.id, old ? { ...old, ...item } : item);
          }
          return Array.from(byId.values());
        });
      });
      const u4 = await api.onOrdersUpdated((ord) => {
        if (disposed) return;
        setOrders((prev) => {
          const idx = prev.findIndex((x) => x.id === ord.id);
          if (idx === -1) return [ord, ...prev];
          const existing = prev[idx];
          const merged: OrderRecord = {
            ...ord,
            items: ord.items.length > 0 ? ord.items : existing.items,
            exportedPath: ord.exportedPath ?? existing.exportedPath,
            snipeSessionId: ord.snipeSessionId ?? existing.snipeSessionId,
            snipeTaskId: ord.snipeTaskId ?? existing.snipeTaskId,
          };
          const copy = [...prev];
          copy[idx] = merged;
          return copy;
        });
      });
      const u5 = await api.onSniperTasks((nextTasks) => {
        if (!disposed) setTasks(nextTasks);
      });
      const u6 = await api.onSniperLog((entry) => {
        if (disposed) return;
        setLogs((prev) => [...prev.slice(-299), entry]);
        if (entry.level === 'success') {
          playSuccessChime(soundEnabledRef.current);
          showToast(entry.message, 'ok');
        }
      });
      if (disposed) {
        u1();
        u2();
        u3();
        u4();
        u5();
        u6();
      } else {
        unlisteners.push(u1, u2, u3, u4, u5, u6);
      }
      const [st, initialLogs] = await Promise.all([api.getRealtimeStatus(), api.listSniperLogs()]);
      if (!disposed) {
        setRealtime(st);
        setLogs(initialLogs);
      }
    })();

    return () => {
      disposed = true;
      for (const un of unlisteners) un();
    };
  }, [activeProfile, showToast]);

  function handleLoggedIn(data: LoginResponse) {
    setActiveProfile(data.profile);
    setUser(data.me.user);
    setLedger(data.me.ledger);
    setProducts(data.catalog.products);
    setFormats(data.catalog.formats);
    setMuseFormats(data.catalog.museFormats);
    setOrders(data.orders);
    setTasks(data.tasks);
    setSettings(data.settings);
    setLogs([]);
    setActiveTab('shop');
    setRenderedTab('shop');
    void loadProfiles();
  }

  async function handleLogout() {
    await api.logout();
    setActiveProfile(null);
    setUser(null);
    setRealtime(DEFAULT_REALTIME);
    void loadProfiles();
  }

  const handleRefreshMe = useCallback(async () => {
    const me = await api.refreshMe();
    setUser(me.user);
    setLedger(me.ledger);
  }, []);

  async function handleRefreshAll() {
    setRefreshing(true);
    try {
      const [me, cat, mergedOrders] = await Promise.all([
        api.refreshMe(),
        api.refreshCatalog(),
        api.syncOrders(),
      ]);
      setUser(me.user);
      setLedger(me.ledger);
      setProducts(cat.products);
      setFormats(cat.formats);
      setMuseFormats(cat.museFormats);
      setOrders(mergedOrders);
      showToast(t('toast.refreshedAll'));
    } catch (err) {
      showToast(String(err), 'err');
    } finally {
      setRefreshing(false);
    }
  }

  function handleOrderBought(res: FastBuyResponse) {
    playSuccessChime(settings.soundEnabled);
    setOrders((prev) => [res.order, ...prev.filter((o) => o.id !== res.order.id)]);
    showToast(t('toast.orderSuccess', { id: res.order.id.slice(0, 8), ms: res.latencyMs }));
    void api.refreshCatalog().then((cat) => setProducts(cat.products)).catch(() => {});
  }

  const armedCount = useMemo(
    () => tasks.filter((t) => t.enabled && t.boughtQty < t.targetQty).length,
    [tasks],
  );

  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'pending' || o.status === 'placing' || o.status === 'reconciling').length,
    [orders],
  );

  if (!activeProfile || !user) {
    return (
      <LoginScreen
        profiles={profiles}
        onLoggedIn={handleLoggedIn}
        onProfilesChanged={() => void loadProfiles()}
      />
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--ground)] text-[var(--text)] overflow-hidden">
      <TopBar
        activeTab={activeTab}
        onTabChange={handleTabChange}
        profile={activeProfile}
        user={user}
        balanceDelta={balanceDelta}
        balanceFlashTick={balanceFlashTick}
        realtime={realtime}
        armedCount={armedCount}
        pendingOrdersCount={pendingOrdersCount}
        refreshing={refreshing}
        onRefreshAll={handleRefreshAll}
        onLogout={handleLogout}
      />

      <main className="flex-1 min-h-0 p-4 overflow-hidden relative">
        {tabPending && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-30 bg-[var(--ground)]/70 flex items-center justify-center"
          >
            <Loader2 className="w-6 h-6 text-[var(--accent-text)] animate-spin" />
          </div>
        )}

        {renderedTab === 'shop' && (
          <ShopTab
            products={products}
            formats={formats}
            museFormats={museFormats}
            user={user}
            onOrderBought={handleOrderBought}
            onCreateSnipeFromProduct={(p) => {
              setPreselectedSnipe(p);
              handleTabChange('sniper');
            }}
          />
        )}

        {renderedTab === 'sniper' && (
          <SniperTab
            products={products}
            formats={formats}
            museFormats={museFormats}
            orders={orders}
            tasks={tasks}
            logs={logs}
            settings={settings}
            preselectedProduct={preselectedSnipe}
            onClearPreselected={() => setPreselectedSnipe(null)}
            onTasksChange={setTasks}
            onSettingsChange={setSettings}
            onOpenSessionInOrders={(sid) => {
              setFocusOrderSessionId(sid);
              handleTabChange('orders');
            }}
            onToast={showToast}
          />
        )}

        {renderedTab === 'orders' && (
          <OrdersTab
            orders={orders}
            settings={settings}
            focusSessionId={focusOrderSessionId}
            onClearFocusSession={() => setFocusOrderSessionId(null)}
            onOrdersSynced={setOrders}
            onSingleOrderUpdated={(ord) =>
              setOrders((prev) =>
                prev.map((o) =>
                  o.id === ord.id
                    ? {
                        ...ord,
                        items: ord.items.length > 0 ? ord.items : o.items,
                        exportedPath: ord.exportedPath ?? o.exportedPath,
                        snipeSessionId: ord.snipeSessionId ?? o.snipeSessionId,
                        snipeTaskId: ord.snipeTaskId ?? o.snipeTaskId,
                      }
                    : o,
                ),
              )
            }
            onSettingsChange={setSettings}
            onToast={showToast}
          />
        )}

        {renderedTab === 'wallet' && (
          <WalletTab
            user={user}
            ledger={ledger}
            onRefreshMe={handleRefreshMe}
            onToast={showToast}
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 max-w-md px-3.5 py-2.5 rounded-[8px] border text-[12.5px] font-medium ${
            toast.tone === 'err'
              ? 'bg-[#201216] border-[var(--negative-border)] text-[var(--negative-text)]'
              : 'bg-[#101f17] border-[var(--accent-border)] text-[var(--accent-text)]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
};
