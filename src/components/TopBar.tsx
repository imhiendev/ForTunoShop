// c:\Users\ADMIN\Downloads\ForTunoShop\src\components\TopBar.tsx
// Language: TypeScript (React 19) | Runtime: WebView2 | Target: Chrome Utility Header with Realtime Balance & i18n
import React from 'react';
import {
  Crosshair,
  Globe,
  LogOut,
  Package,
  RefreshCw,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import { formatSignedVnd, formatVnd } from '../lib/format';
import { localizedVipName, useI18n, type MessageKey } from '../lib/i18n';
import type { ActiveTab, ProfileSummary, RealtimeStatus, UserProfile } from '../lib/types';

interface Props {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  profile: ProfileSummary;
  user: UserProfile;
  balanceDelta: string | null;
  balanceFlashTick: number;
  realtime: RealtimeStatus;
  armedCount: number;
  pendingOrdersCount: number;
  refreshing: boolean;
  onRefreshAll: () => void;
  onLogout: () => void;
}

const TABS: { id: ActiveTab; labelKey: MessageKey; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'shop', labelKey: 'nav.shop', icon: ShoppingBag },
  { id: 'sniper', labelKey: 'nav.sniper', icon: Crosshair },
  { id: 'orders', labelKey: 'nav.orders', icon: Package },
  { id: 'wallet', labelKey: 'nav.wallet', icon: Wallet },
];

export const TopBar: React.FC<Props> = ({
  activeTab,
  onTabChange,
  profile,
  user,
  balanceDelta,
  balanceFlashTick,
  realtime,
  armedCount,
  pendingOrdersCount,
  refreshing,
  onRefreshAll,
  onLogout,
}) => {
  const { lang, toggleLang, t } = useI18n();
  const vipName = localizedVipName(user.vip?.current, lang);
  const discountPct = Math.max(user.discountPercent || 0, user.vip?.current?.discountPercent || 0);
  const isLive = realtime.connected && (realtime.mode === 'sse' || realtime.mode === 'polling');

  const connLabel =
    realtime.mode === 'sse' && realtime.connected
      ? t('top.conn.sse')
      : realtime.mode === 'polling'
      ? t('top.conn.poll')
      : realtime.mode === 'auth_error'
      ? t('top.conn.authError')
      : t('top.conn.connecting');

  return (
    <header className="h-[52px] bg-[var(--chrome)] border-b border-[var(--border)] px-4 flex items-center justify-between gap-4 shrink-0 select-none">
      {/* Left: Brand + Bottom-rule Tabs */}
      <div className="flex items-center gap-5 h-full min-w-0">
        <div className="flex items-center gap-2.5 pr-4 border-r border-[var(--border)]">
          <div className="w-7 h-7 rounded-[7px] bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-text)]">
            <Crosshair className="w-4 h-4" />
          </div>
          <div className="leading-tight hidden xl:block">
            <div className="text-[13px] font-semibold text-[var(--text)] tracking-[-0.015em]">
              TunoShop
            </div>
            <div className="fig text-[10.5px] text-[var(--muted)] truncate max-w-[125px]">
              {profile.baseUrl.replace(/^https?:\/\//, '')}
            </div>
          </div>
        </div>

        <nav className="flex items-center h-full gap-1" aria-label={t('nav.aria')}>
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-active={active}
                onClick={() => onTabChange(tab.id)}
                className="tab-btn"
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t(tab.labelKey)}</span>
                {tab.id === 'sniper' && armedCount > 0 && (
                  <span className="fig text-[11px] font-semibold px-1.5 rounded bg-[var(--accent-tint)] text-[var(--accent-text)]">
                    {armedCount}
                  </span>
                )}
                {tab.id === 'orders' && pendingOrdersCount > 0 && (
                  <span className="fig text-[11px] font-semibold px-1.5 rounded bg-[var(--warning-tint)] text-[var(--warning-text)]">
                    {pendingOrdersCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Right: Realtime Balance + Stream Status + Lang + User Actions */}
      <div className="flex items-center gap-3 shrink-0">
        <div
          key={balanceFlashTick}
          className="balance-tick flex items-center gap-2.5 px-2.5 py-1 rounded-[7px] border border-[var(--border)] bg-[var(--surface)]"
        >
          <span className="text-[11.5px] text-[var(--muted)]">{t('top.balance')}</span>
          <span className="fig text-[14.5px] font-semibold text-[var(--text)]">
            {formatVnd(user.balance, lang)}
          </span>
          {balanceDelta && balanceDelta !== '0' && (
            <span
              className={`fig text-[12px] font-medium ${
                Number(balanceDelta) > 0 ? 'text-[var(--accent-text)]' : 'text-[var(--negative-text)]'
              }`}
            >
              {formatSignedVnd(balanceDelta, lang)}
            </span>
          )}
          {discountPct > 0 && (
            <span className="badge badge-warn">{vipName} -{discountPct}%</span>
          )}
        </div>

        <div
          className="hidden md:flex items-center gap-2 px-2.5 h-8 rounded-[7px] border border-[var(--border)] bg-[var(--surface)] text-[12px]"
          title={realtime.error || `Rate limit: ${realtime.rateUsed60s}/${realtime.rateLimit60s} req/60s`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isLive ? 'bg-[var(--accent)]' : 'bg-[var(--warning)]'
            }`}
          />
          <span className="text-[var(--soft)] font-medium">{connLabel}</span>
          {realtime.latencyMs != null && (
            <span className="fig text-[11.5px] text-[var(--muted)]">{realtime.latencyMs}ms</span>
          )}
          <span className="text-[var(--border-strong)]">/</span>
          <span className="fig text-[11.5px] text-[var(--muted)]">
            {realtime.rateUsed60s}/{realtime.rateLimit60s}
          </span>
        </div>

        <div className="flex items-center gap-1 pl-2 border-l border-[var(--border)]">
          <span className="text-[12.5px] text-[var(--soft)] hidden lg:inline truncate max-w-[115px] pr-1">
            {user.username ? `@${user.username}` : user.name || profile.label}
          </span>

          <button
            type="button"
            onClick={toggleLang}
            className="btn btn-ghost btn-sm fig px-2"
            title={t('top.langTitle')}
            aria-label={t('top.langTitle')}
          >
            <Globe className="w-3.5 h-3.5 text-[var(--muted)]" />
            {lang === 'vi' ? 'VI' : 'EN'}
          </button>

          <button
            type="button"
            onClick={onRefreshAll}
            disabled={refreshing}
            className="btn btn-ghost btn-icon"
            title={t('top.refreshTitle')}
            aria-label={t('top.refreshTitle')}
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[var(--accent-text)]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="btn btn-ghost btn-icon hover:text-[var(--negative-text)]"
            title={t('top.logoutTitle')}
            aria-label={t('top.logoutTitle')}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
