// c:\Users\ADMIN\Downloads\ForTunoShop\src\components\WalletTab.tsx
// Language: TypeScript (React 19) | Runtime: WebView2 | Target: Realtime Balance, Bank VietQR & USDT Deposit Flow (VI/EN)
import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Landmark,
  Loader2,
  QrCode,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatSignedVnd, formatVnd } from '../lib/format';
import { localizedVipName, useI18n } from '../lib/i18n';
import type { BankDepositRecord, DepositRecord, LedgerEntry, UserProfile } from '../lib/types';

interface Props {
  user: UserProfile;
  ledger: LedgerEntry[];
  onRefreshMe: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

const PRESET_VND = [50_000, 100_000, 200_000, 500_000, 1_000_000];
const PRESET_USDT = ['5', '10', '25', '50', '100'];

function formatCountdown(
  expiresAt: string | null | undefined,
  nowMs: number,
  expiredLabel: string,
): string | null {
  if (!expiresAt) return null;
  const target = new Date(expiresAt).getTime();
  if (!Number.isFinite(target)) return null;
  const remSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
  const ss = String(remSec % 60).padStart(2, '0');
  return remSec === 0 ? expiredLabel : `${mm}:${ss}`;
}

export const WalletTab: React.FC<Props> = ({ user, ledger, onRefreshMe, onToast }) => {
  const { lang, t } = useI18n();
  const [method, setMethod] = useState<'bank' | 'usdt'>(() => (lang === 'en' ? 'usdt' : 'bank'));

  // Bank QR state
  const [bankDeposits, setBankDeposits] = useState<BankDepositRecord[]>([]);
  const [activeBank, setActiveBank] = useState<BankDepositRecord | null>(null);
  const [loadingBank, setLoadingBank] = useState(false);
  const [vndInput, setVndInput] = useState('100000');
  const [creatingBank, setCreatingBank] = useState(false);
  const [checkingBankId, setCheckingBankId] = useState<string | null>(null);
  const [cancellingBankId, setCancellingBankId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // USDT state
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [loadingDeps, setLoadingDeps] = useState(false);
  const [usdtInput, setUsdtInput] = useState('10');
  const [creatingUsdt, setCreatingUsdt] = useState(false);
  const [refreshingUsdtId, setRefreshingUsdtId] = useState<string | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function loadBankDeposits(openLatestPending = false) {
    setLoadingBank(true);
    try {
      const list = await api.listBankDeposits();
      setBankDeposits(list);
      if (openLatestPending) {
        const pending = list.find((d) => d.status === 'pending');
        if (pending) {
          const full = await api.getBankDeposit(pending.id).catch(() => pending);
          setActiveBank(full);
        }
      }
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setLoadingBank(false);
    }
  }

  async function loadUsdtDeposits() {
    setLoadingDeps(true);
    try {
      const list = await api.listDeposits();
      setDeposits(list);
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setLoadingDeps(false);
    }
  }

  useEffect(() => {
    void loadBankDeposits(true);
    void loadUsdtDeposits();
  }, []);

  // Live 1s countdown clock when a pending Bank QR is active
  useEffect(() => {
    if (!activeBank || activeBank.status !== 'pending') return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeBank?.id, activeBank?.status]);

  // Instant 0ms SSE notification when Bank QR settles or cancels
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | null = null;
    void api
      .onRealtimeBankDeposit((ev) => {
        if (!alive) return;
        setBankDeposits((prev) =>
          prev.map((d) => (d.id === ev.id ? { ...d, status: ev.status } : d)),
        );
        setActiveBank((prev) =>
          prev && prev.id === ev.id ? { ...prev, status: ev.status } : prev,
        );
        if (ev.status === 'paid') {
          void onRefreshMe();
          onToast(
            t('wallet.bankPaidMemoToast', {
              amount: formatVnd(ev.amount, lang),
              memo: ev.content,
            }),
          );
        }
      })
      .then((fn) => {
        if (alive) unlisten = fn;
        else fn();
      });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [lang, onRefreshMe, onToast, t]);

  // Fallback 10s read-only poll while a Bank QR is pending
  useEffect(() => {
    if (!activeBank || activeBank.status !== 'pending') return;
    const targetId = activeBank.id;
    const interval = setInterval(async () => {
      try {
        const fresh = await api.getBankDeposit(targetId, true);
        setBankDeposits((prev) => prev.map((d) => (d.id === fresh.id ? fresh : d)));
        setActiveBank((prev) => (prev && prev.id === fresh.id ? fresh : prev));
        if (fresh.status === 'paid') {
          await onRefreshMe();
          onToast(t('wallet.bankPaidToast', { amount: formatVnd(fresh.amount, lang) }));
        }
      } catch {
        // Ignore transient poll errors; SSE or next poll will recover.
      }
    }, 10_000);
    return () => clearInterval(interval);
  }, [activeBank?.id, activeBank?.status, lang, onRefreshMe, onToast, t]);

  async function handleCreateBank(e: React.FormEvent) {
    e.preventDefault();
    const digits = vndInput.replace(/[^\d]/g, '');
    const amount = Number(digits);
    if (!Number.isInteger(amount) || amount < 10_000 || amount > 300_000_000) {
      onToast(t('wallet.bankAmountInvalid'), 'err');
      return;
    }
    setCreatingBank(true);
    try {
      const dep = await api.createBankDeposit(amount);
      setActiveBank(dep);
      setBankDeposits((prev) => [dep, ...prev.filter((d) => d.id !== dep.id)]);
      onToast(t('wallet.bankCreatedToast', { amount: formatVnd(dep.amount, lang) }));
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setCreatingBank(false);
    }
  }

  async function handleOpenBankQr(dep: BankDepositRecord) {
    if (dep.status === 'pending' && !dep.qrDataUrl) {
      try {
        const full = await api.getBankDeposit(dep.id);
        setActiveBank(full);
        return;
      } catch (err) {
        onToast(String(err), 'err');
      }
    }
    setActiveBank(dep);
  }

  async function handleRefreshBank(id: string) {
    setCheckingBankId(id);
    try {
      const fresh = await api.refreshBankDeposit(id);
      setBankDeposits((prev) => prev.map((d) => (d.id === fresh.id ? fresh : d)));
      setActiveBank((prev) => (prev && prev.id === fresh.id ? fresh : prev));
      if (fresh.status === 'paid') {
        await onRefreshMe();
        onToast(t('wallet.bankPaidToast', { amount: formatVnd(fresh.amount, lang) }));
      } else {
        onToast(t('wallet.bankPendingToast'));
      }
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setCheckingBankId(null);
    }
  }

  async function handleCancelBank(id: string) {
    setCancellingBankId(id);
    try {
      await api.cancelBankDeposit(id);
      setBankDeposits((prev) =>
        prev.map((d) => (d.id === id ? { ...d, status: 'cancelled' } : d)),
      );
      setActiveBank((prev) => (prev && prev.id === id ? null : prev));
      onToast(t('wallet.bankCancelledToast'));
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setCancellingBankId(null);
    }
  }

  async function handleCreateUsdt(e: React.FormEvent) {
    e.preventDefault();
    if (!usdtInput.trim()) return;
    setCreatingUsdt(true);
    try {
      const dep = await api.createDeposit(usdtInput.trim());
      setDeposits((prev) => [dep, ...prev.filter((d) => d.id !== dep.id)]);
      onToast(t('wallet.usdtCreatedToast', { usdt: dep.usdt_amount ?? usdtInput }));
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setCreatingUsdt(false);
    }
  }

  async function handleRefreshUsdt(id: string) {
    setRefreshingUsdtId(id);
    try {
      const dep = await api.refreshDeposit(id);
      setDeposits((prev) => prev.map((d) => (d.id === dep.id ? dep : d)));
      if (dep.status === 'paid') {
        await onRefreshMe();
        onToast(t('wallet.usdtPaidToast', { amount: formatVnd(dep.amount, lang) }));
      }
    } catch (err) {
      onToast(String(err), 'err');
    } finally {
      setRefreshingUsdtId(null);
    }
  }

  async function copy(key: string, val: string) {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1400);
  }

  const vip = user.vip;
  const vipProgress =
    vip && vip.next && vip.next.minDeposit > 0
      ? Math.min(100, Math.round((vip.lifetimeDeposit / vip.next.minDeposit) * 100))
      : 100;

  const countdown =
    activeBank?.status === 'pending'
      ? formatCountdown(activeBank.expiresAt, nowMs, t('wallet.expired'))
      : null;

  return (
    <div className="h-full grid grid-cols-12 gap-4 overflow-hidden">
      {/* Left 6 cols: Balance + Bank QR / USDT Deposit */}
      <div className="col-span-12 lg:col-span-6 flex flex-col gap-4 min-h-0 overflow-y-auto pr-0.5">
        <div className="panel p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-[12.5px] text-[var(--muted)] font-medium">
                {t('wallet.currentBalance')}
              </h2>
              <div className="fig text-[26px] font-semibold text-[var(--text)] tracking-[-0.02em] mt-0.5">
                {formatVnd(user.balance, lang)}
              </div>
              <div className="fig text-[12px] text-[var(--muted)] mt-0.5">
                {t('wallet.lifetimeDeposit', { amount: formatVnd(user.lifetimeDeposit, lang) })}
              </div>
            </div>
            {vip && (
              <span className="badge badge-warn">
                {localizedVipName(vip.current, lang)} -
                {Math.max(user.discountPercent, vip.current.discountPercent)}%
              </span>
            )}
          </div>

          {vip?.next && (
            <div className="pt-2.5 border-t border-[var(--rule)] space-y-1.5">
              <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
                <span>
                  {t('wallet.nextTier', {
                    name: localizedVipName(vip.next, lang),
                    pct: vip.next.discountPercent,
                  })}
                </span>
                <span className="fig text-[var(--soft)]">
                  {t('wallet.remainingToNext', { amount: formatVnd(vip.remainingToNext, lang) })}
                </span>
              </div>
              <div className="h-1 bg-[var(--rule)] rounded-full overflow-hidden">
                <div className="h-full bg-[var(--warning)]" style={{ width: `${vipProgress}%` }} />
              </div>
            </div>
          )}
        </div>

        {/* Method switcher */}
        <div className="panel overflow-hidden">
          <div className="px-3 py-2 border-b border-[var(--rule)] bg-[var(--chrome)] flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMethod('bank')}
              className={`btn btn-sm ${
                method === 'bank'
                  ? 'border-[var(--accent)] text-[var(--accent-text)] bg-[var(--accent-tint)]'
                  : 'btn-ghost'
              }`}
            >
              <Landmark className="w-3.5 h-3.5" />
              {t('wallet.methodBank')}
            </button>
            <button
              type="button"
              onClick={() => setMethod('usdt')}
              className={`btn btn-sm ${
                method === 'usdt'
                  ? 'border-[var(--accent)] text-[var(--accent-text)] bg-[var(--accent-tint)]'
                  : 'btn-ghost'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              {t('wallet.methodUsdt')}
            </button>
          </div>

          {method === 'bank' ? (
            <div className="p-4 space-y-4">
              <form onSubmit={handleCreateBank} className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={vndInput}
                    onChange={(e) => setVndInput(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder={t('wallet.bankAmountPlaceholder')}
                    className="field fig flex-1 h-9 px-3 text-[13px]"
                  />
                  <button
                    type="submit"
                    disabled={creatingBank}
                    className="btn btn-primary h-9 px-4 shrink-0"
                  >
                    {creatingBank ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <QrCode className="w-3.5 h-3.5" />
                    )}
                    {t('wallet.createQr')}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {PRESET_VND.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setVndInput(String(amt))}
                      className={`btn btn-sm fig ${
                        vndInput === String(amt)
                          ? 'border-[var(--accent)] text-[var(--accent-text)]'
                          : ''
                      }`}
                    >
                      {formatVnd(amt, lang)}
                    </button>
                  ))}
                </div>
              </form>

              {activeBank && (
                <div className="border border-[var(--rule)] rounded-[8px] bg-[var(--chrome)] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--rule)]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] font-semibold text-[var(--text)]">
                        {t('wallet.scanVietQr')}
                      </span>
                      <span
                        className={`badge ${
                          activeBank.status === 'paid'
                            ? 'badge-pos'
                            : activeBank.status === 'pending'
                            ? 'badge-warn'
                            : ''
                        }`}
                      >
                        {activeBank.status === 'paid'
                          ? t('wallet.statusPaid')
                          : activeBank.status === 'pending'
                          ? t('wallet.statusPending')
                          : activeBank.status === 'cancelled'
                          ? t('wallet.statusCancelled')
                          : activeBank.status}
                      </span>
                    </div>
                    {countdown && (
                      <span className="fig text-[12px] text-[var(--warning)] inline-flex items-center gap-1 shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                        {countdown}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3.5 items-start">
                    {activeBank.qrDataUrl && activeBank.status === 'pending' && (
                      <div className="bg-white p-2 rounded-[8px] shrink-0 mx-auto sm:mx-0">
                        <img
                          src={activeBank.qrDataUrl}
                          alt="VietQR"
                          className="w-[172px] h-[172px] block"
                        />
                      </div>
                    )}

                    <div className="flex-1 min-w-0 w-full space-y-2 text-[12.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--muted)]">{t('wallet.bankName')}</span>
                        <span className="font-medium text-[var(--text)] truncate">
                          {activeBank.bankCode || 'CAKE'}
                        </span>
                      </div>

                      {activeBank.accountName && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--muted)]">{t('wallet.accountName')}</span>
                          <span className="font-medium text-[var(--text)] truncate">
                            {activeBank.accountName}
                          </span>
                        </div>
                      )}

                      {activeBank.accountNumber && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--muted)]">{t('wallet.accountNumber')}</span>
                          <button
                            type="button"
                            onClick={() => copy('bank-acc', activeBank.accountNumber!)}
                            className="fig font-medium text-[var(--text)] hover:text-[var(--accent-text)] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {activeBank.accountNumber}
                            {copiedKey === 'bank-acc' ? (
                              <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-[var(--muted)]" />
                            )}
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--muted)]">{t('wallet.amount')}</span>
                        <button
                          type="button"
                          onClick={() => copy('bank-amt', String(activeBank.amount))}
                          className="fig font-semibold text-[var(--accent-text)] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {formatVnd(activeBank.amount, lang)}
                          {copiedKey === 'bank-amt' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[var(--muted)]" />
                          )}
                        </button>
                      </div>

                      <div className="pt-1.5 border-t border-[var(--rule)] space-y-1">
                        <div className="text-[11.5px] text-[var(--muted)]">
                          {t('wallet.memoHint')}
                        </div>
                        <div className="field flex items-center justify-between gap-2 px-2.5 h-8">
                          <span className="fig font-semibold text-[var(--text)] truncate">
                            {activeBank.content}
                          </span>
                          <button
                            type="button"
                            onClick={() => copy('bank-memo', activeBank.content)}
                            className="text-[var(--accent-text)] hover:opacity-80 inline-flex items-center gap-1 text-[11.5px] cursor-pointer shrink-0"
                          >
                            {copiedKey === 'bank-memo' ? (
                              <>
                                <Check className="w-3.5 h-3.5" /> {t('common.copied')}
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" /> {t('common.copy')}
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {activeBank.status === 'pending' && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--rule)]">
                      <button
                        type="button"
                        onClick={() => handleRefreshBank(activeBank.id)}
                        disabled={checkingBankId === activeBank.id}
                        className="btn btn-sm"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${checkingBankId === activeBank.id ? 'animate-spin' : ''}`}
                        />
                        {t('wallet.checkNow')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancelBank(activeBank.id)}
                        disabled={cancellingBankId === activeBank.id}
                        className="btn btn-sm btn-danger"
                      >
                        {cancellingBankId === activeBank.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <X className="w-3.5 h-3.5" />
                        )}
                        {t('wallet.cancelOrder')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleCreateUsdt} className="p-4 space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={usdtInput}
                  onChange={(e) => setUsdtInput(e.target.value)}
                  placeholder={t('wallet.usdtPlaceholder')}
                  className="field fig flex-1 h-9 px-3 text-[13px]"
                />
                <button type="submit" disabled={creatingUsdt} className="btn btn-primary h-9 px-4">
                  {creatingUsdt && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {t('wallet.createUsdt')}
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {PRESET_USDT.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setUsdtInput(v)}
                    className={`btn btn-sm fig ${
                      usdtInput === v ? 'border-[var(--accent)] text-[var(--accent-text)]' : ''
                    }`}
                  >
                    {v} USDT
                  </button>
                ))}
              </div>
            </form>
          )}
        </div>

        {/* History panel for selected method */}
        {method === 'bank' ? (
          <div className="panel flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--rule)] bg-[var(--chrome)] flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[var(--text)]">
                {t('wallet.bankHistory')}{' '}
                <span className="fig text-[var(--muted)] font-normal">({bankDeposits.length})</span>
              </span>
              <button
                type="button"
                onClick={() => void loadBankDeposits(false)}
                disabled={loadingBank}
                className="btn btn-ghost btn-icon"
                aria-label={t('common.refresh')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingBank ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="divide-y divide-[var(--rule)] max-h-60 overflow-y-auto">
              {bankDeposits.length === 0 ? (
                <div className="p-6 text-center text-[12.5px] text-[var(--muted)]">
                  {t('wallet.bankEmpty')}
                </div>
              ) : (
                bankDeposits.map((d) => (
                  <div
                    key={d.id}
                    onClick={() => void handleOpenBankQr(d)}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] cursor-pointer hover:bg-[#141923] ${
                      activeBank?.id === d.id ? 'bg-[#141923]' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="fig flex items-center gap-2">
                        <strong className="text-[var(--text)]">{formatVnd(d.amount, lang)}</strong>
                        <span className="text-[var(--soft)] truncate">{d.content}</span>
                      </div>
                      <div className="fig text-[11.5px] text-[var(--muted)] mt-0.5">
                        {d.bankCode || 'CAKE'} · {formatDateTime(d.createdAt || d.paidAt || '', lang)}
                      </div>
                    </div>
                    <span
                      className={`badge shrink-0 ${
                        d.status === 'paid'
                          ? 'badge-pos'
                          : d.status === 'pending' || d.status === 'creating'
                          ? 'badge-warn'
                          : ''
                      }`}
                    >
                      {d.status === 'paid'
                        ? t('wallet.statusPaidShort')
                        : d.status === 'pending'
                        ? t('wallet.statusPendingShort')
                        : d.status === 'cancelled'
                        ? t('wallet.statusCancelled')
                        : d.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="panel flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--rule)] bg-[var(--chrome)] flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[var(--text)]">
                {t('wallet.usdtHistory')}{' '}
                <span className="fig text-[var(--muted)] font-normal">({deposits.length})</span>
              </span>
              <button
                type="button"
                onClick={loadUsdtDeposits}
                disabled={loadingDeps}
                className="btn btn-ghost btn-icon"
                aria-label={t('common.refresh')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingDeps ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="divide-y divide-[var(--rule)] max-h-60 overflow-y-auto">
              {deposits.length === 0 ? (
                <div className="p-6 text-center text-[12.5px] text-[var(--muted)]">
                  {t('wallet.usdtEmpty')}
                </div>
              ) : (
                deposits.map((d) => (
                  <div key={d.id} className="p-3.5 space-y-2 text-[12.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="fig">
                        <strong className="text-[var(--text)]">
                          {d.unique_amount ?? d.usdt_amount ?? '?'} USDT
                        </strong>
                        <span className="text-[var(--muted)] ml-2">
                          → +{formatVnd(d.amount, lang)}
                        </span>
                      </div>
                      <span
                        className={`badge ${
                          d.status === 'paid'
                            ? 'badge-pos'
                            : d.status === 'pending' || d.status === 'creating'
                            ? 'badge-warn'
                            : ''
                        }`}
                      >
                        {d.status}
                      </span>
                    </div>

                    {d.pay_address && (
                      <div className="field flex items-center justify-between gap-2 px-2.5 h-8 fig text-[11.5px] text-[var(--soft)]">
                        <span className="truncate">{d.pay_address}</span>
                        <button
                          type="button"
                          onClick={() => copy(`addr:${d.id}`, d.pay_address!)}
                          className="text-[var(--muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
                          aria-label={t('common.copy')}
                        >
                          {copiedKey === `addr:${d.id}` ? (
                            <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11.5px] text-[var(--muted)]">
                      <span className="fig">
                        {d.network || d.wallet_code || 'USDT'} · {formatDateTime(d.created_at, lang)}
                      </span>
                      <div className="flex items-center gap-3">
                        {d.payment_url && d.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => api.openExternalUrl(d.payment_url!)}
                            className="text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            {t('wallet.payLink')} <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                        {d.status !== 'paid' && d.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleRefreshUsdt(d.id)}
                            disabled={refreshingUsdtId === d.id}
                            className="text-[var(--soft)] hover:text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${refreshingUsdtId === d.id ? 'animate-spin' : ''}`}
                            />
                            {t('wallet.reconcile')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right 6 cols: Ledger */}
      <div className="col-span-12 lg:col-span-6 panel flex flex-col overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--rule)] bg-[var(--chrome)] flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">
            {t('wallet.ledgerTitle')}{' '}
            <span className="fig text-[var(--muted)] font-normal">({ledger.length})</span>
          </h2>
          <button type="button" onClick={() => onRefreshMe()} className="btn btn-ghost btn-sm">
            <RefreshCw className="w-3.5 h-3.5" />
            {t('common.update')}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--rule)]">
          {ledger.length === 0 ? (
            <div className="p-10 text-center text-[12.5px] text-[var(--muted)]">
              {t('wallet.ledgerEmpty')}
            </div>
          ) : (
            ledger.map((l) => {
              const amt = Number(l.amount || 0);
              const positive = amt > 0;
              return (
                <div
                  key={l.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#141923]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-[6px] border flex items-center justify-center shrink-0 ${
                        positive
                          ? 'bg-[var(--accent-tint)] border-[var(--accent-border)] text-[var(--accent-text)]'
                          : 'bg-[var(--negative-tint)] border-[var(--negative-border)] text-[var(--negative-text)]'
                      }`}
                    >
                      {positive ? (
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] text-[var(--text)] truncate">
                        {l.note || l.kind}
                      </div>
                      <div className="fig text-[11.5px] text-[var(--muted)] mt-0.5">
                        {formatDateTime(l.created_at, lang)} · {l.kind}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 fig">
                    <div
                      className={`text-[13px] font-medium ${
                        positive ? 'text-[var(--accent-text)]' : 'text-[var(--negative-text)]'
                      }`}
                    >
                      {formatSignedVnd(amt, lang)}
                    </div>
                    <div className="text-[11.5px] text-[var(--muted)]">
                      {t('wallet.balanceAfter', { amount: formatVnd(l.balance_after, lang) })}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
