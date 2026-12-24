// c:\Users\ADMIN\Downloads\ForTunoShop\src\components\LoginScreen.tsx
// Language: TypeScript (React 19) | Runtime: WebView2 | Target: API Key Auth & Encrypted Profile Selector
import React, { useState } from 'react';
import {
  Crosshair,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Server,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { DEFAULT_BASE_URL, type LoginResponse, type ProfileSummary } from '../lib/types';

interface Props {
  profiles: ProfileSummary[];
  onLoggedIn: (data: LoginResponse) => void;
  onProfilesChanged: () => void;
}

export const LoginScreen: React.FC<Props> = ({ profiles, onLoggedIn, onProfilesChanged }) => {
  const { lang, toggleLang, t } = useI18n();
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [label, setLabel] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingProfileId, setLoadingProfileId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = apiKey.trim();
    if (!cleaned) {
      setError(t('login.apiKeyRequired'));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await api.loginWithApiKey({
        apiKey: cleaned,
        baseUrl: baseUrl.trim() || DEFAULT_BASE_URL,
        label: label.trim() || undefined,
      });
      onLoggedIn(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleSelectProfile(profileId: string) {
    setError(null);
    setLoadingProfileId(profileId);
    try {
      const res = await api.loginWithSavedProfile(profileId);
      onLoggedIn(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoadingProfileId(null);
    }
  }

  async function handleDeleteProfile(e: React.MouseEvent, profileId: string) {
    e.stopPropagation();
    try {
      await api.deleteProfile(profileId);
      onProfilesChanged();
    } catch (err) {
      setError(String(err));
    }
  }

  return (
    <div className="h-screen w-screen bg-[var(--ground)] flex items-center justify-center p-6">
      <div className="w-full max-w-[920px] panel grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left: API Key Form */}
        <div className="lg:col-span-7 p-7">
          <div className="flex items-start justify-between gap-3 mb-6">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[8px] bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                <Crosshair className="w-[18px] h-[18px]" />
              </div>
              <div>
                <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--text)] leading-tight">
                  TunoShop Sniper
                </h1>
                <p className="text-[12.5px] text-[var(--muted)]">{t('login.subtitle')}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleLang}
              className="btn btn-sm fig shrink-0"
              title={t('top.langTitle')}
            >
              <Globe className="w-3.5 h-3.5 text-[var(--muted)]" />
              {lang === 'vi' ? 'VI' : 'EN'}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="api-key-input"
                className="block text-[12.5px] font-medium text-[var(--soft)] mb-1.5"
              >
                {t('login.apiKeyLabel')} (<span className="fig text-[var(--accent-text)]">/apikey</span>)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="api-key-input"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="tuno_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                  autoComplete="off"
                  spellCheck={false}
                  className="field fig w-full h-10 pl-9 pr-10 text-[13px]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="btn-ghost btn-icon absolute right-1 top-1/2 -translate-y-1/2 rounded-[6px]"
                  aria-label={showKey ? t('login.hideKey') : t('login.showKey')}
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((s) => !s)}
                className="text-[12px] text-[var(--muted)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Server className="w-3.5 h-3.5" />
                <span>
                  {showAdvanced
                    ? t('login.hideServer')
                    : t('login.serverSummary', { url: baseUrl })}
                </span>
              </button>

              {showAdvanced && (
                <div className="mt-3 pt-3 border-t border-[var(--rule)] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] text-[var(--muted)] mb-1">
                      {t('login.serverUrl')}
                    </label>
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder={DEFAULT_BASE_URL}
                      className="field fig w-full h-9 px-3 text-[12.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] text-[var(--muted)] mb-1">
                      {t('login.profileLabel')}
                    </label>
                    <input
                      type="text"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder={t('login.profilePlaceholder')}
                      className="field w-full h-9 px-3 text-[12.5px]"
                    />
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-[8px] bg-[var(--negative-tint)] border border-[var(--negative-border)] text-[12.5px] text-[var(--negative-text)]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || loadingProfileId !== null}
              className="btn btn-primary w-full h-10 text-[13.5px]"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('login.submitting')}
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  {t('login.submit')}
                </>
              )}
            </button>

            <div className="pt-2 border-t border-[var(--rule)] flex items-start gap-2 text-[12px] text-[var(--muted)]">
              <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
              <span>{t('login.securityNote')}</span>
            </div>
          </form>
        </div>

        {/* Right: Saved Profiles */}
        <div className="lg:col-span-5 bg-[var(--chrome)] border-t lg:border-t-0 lg:border-l border-[var(--border)] p-6 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--rule)]">
            <h2 className="text-[13.5px] font-semibold text-[var(--text)]">
              {t('login.savedProfiles')}
            </h2>
            <span className="fig text-[12px] text-[var(--muted)]">{profiles.length}</span>
          </div>

          {profiles.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-3">
              <p className="text-[13px] font-medium text-[var(--soft)]">{t('login.noProfiles')}</p>
              <p className="text-[12px] text-[var(--muted)] mt-1 leading-relaxed">
                {t('login.noProfilesHintPre')}{' '}
                <span className="fig text-[var(--soft)]">/apikey</span>{' '}
                {t('login.noProfilesHintPost')}
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--rule)] mt-1 max-h-[340px]">
              {profiles.map((p) => {
                const isBusy = loadingProfileId === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => !loading && !loadingProfileId && handleSelectProfile(p.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (!loading && !loadingProfileId) void handleSelectProfile(p.id);
                      }
                    }}
                    className="py-3 px-2 -mx-2 rounded-[6px] hover:bg-[var(--raised)] transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-[var(--text)] truncate">
                          {p.label}
                        </span>
                        {isBusy && (
                          <Loader2 className="w-3.5 h-3.5 text-[var(--accent-text)] animate-spin shrink-0" />
                        )}
                      </div>
                      <div className="text-[12px] text-[var(--muted)] truncate mt-0.5">
                        {p.name || p.username || p.userId} ·{' '}
                        <span className="fig">{p.keyPrefix}</span>
                      </div>
                      <div className="fig text-[11px] text-[var(--muted)] truncate">
                        {p.baseUrl.replace(/^https?:\/\//, '')}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleDeleteProfile(e, p.id)}
                      className="btn-ghost btn-icon rounded-[6px] hover:text-[var(--negative-text)] shrink-0"
                      aria-label={t('login.deleteProfile', { label: p.label })}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
