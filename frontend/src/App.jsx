import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import axios from 'axios';
import {
  Sparkles,
  Sun,
  Moon,
  RefreshCw,
  Radio,
  AlertCircle,
  CheckCircle2,
  LayoutDashboard,
  Gauge,
  Users,
  Receipt,
  FolderKanban,
  Globe2,
  X,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import FilterDropdown from './components/FilterDropdown';
import KpiCards from './components/KpiCards';
import InsightsBanner from './components/InsightsBanner';
import ChartsSection from './components/ChartsSection';
import QuotasAndPoolsView from './components/QuotasAndPoolsView';
import UsersAndLicensesView from './components/UsersAndLicensesView';
import UserDrawer from './components/UserDrawer';
import FinOpsBillingView from './components/FinOpsBillingView';
import SinkSetupModal from './components/SinkSetupModal';
import { formatClockTime } from './utils/formatters';

const apiClient = axios.create({
  timeout: 45000,
  headers: {
    'X-Requested-With': 'GeminiEnterpriseDashboard',
  },
});

const CACHE_PREFIX = 'ge_dash_v1:';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes stale-while-revalidate window

function readCachedDashboard(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.payload || (Date.now() - Number(parsed.ts || 0)) > CACHE_TTL_MS) {
      return null;
    }
    return parsed.payload;
  } catch {
    return null;
  }
}

function writeCachedDashboard(key, payload) {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
    }
    if (keys.length >= 6) {
      keys.slice(0, keys.length - 5).forEach((k) => localStorage.removeItem(k));
    }
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), payload }));
  } catch {
    // ignore storage quota errors
  }
}

const DATE_RANGES = [
  { value: 7, label: '7D' },
  { value: 14, label: '14D' },
  { value: 30, label: '30D' },
  { value: 90, label: '90D' },
];

const WORKSPACE_TABS = [
  { id: 'overview', label: 'Executive Overview', shortLabel: 'Overview', icon: LayoutDashboard },
  { id: 'quotas', label: 'Org Quotas & Token Pools', shortLabel: 'Token Pools', icon: Gauge },
  { id: 'users', label: 'Users, Licenses & Apps', shortLabel: 'Users & Seats', icon: Users },
  { id: 'finops', label: 'FinOps & Cloud Billing', shortLabel: 'FinOps', icon: Receipt },
];

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = localStorage.getItem('ge_dashboard_theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });
  const [activeTab, setActiveTab] = useState('overview');

  const [days, setDays] = useState(30);
  const [project, setProject] = useState('ALL');
  const [location, setLocation] = useState('ALL');
  const [engine, setEngine] = useState('ALL');
  const [model, setModel] = useState('ALL');
  const [agent, setAgent] = useState('ALL');

  const initialCacheKey = '30|ALL|ALL|ALL|ALL|ALL';
  const [data, setData] = useState(() => readCachedDashboard(initialCacheKey));
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(
    () => readCachedDashboard(initialCacheKey)?.meta?.generated_at || null
  );
  const [syncToast, setSyncToast] = useState(null);
  const [error, setError] = useState(null);

  const [selectedUserEmail, setSelectedUserEmail] = useState(null);
  const [userDrilldown, setUserDrilldown] = useState(null);
  const [drilldownLoading, setDrilldownLoading] = useState(false);

  const [sinkModalOpen, setSinkModalOpen] = useState(false);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('ge_dashboard_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const filterCacheKey = `${days}|${project}|${location}|${engine}|${model}|${agent}`;

  const fetchDashboard = useCallback(async () => {
    const cached = readCachedDashboard(filterCacheKey);
    if (cached) {
      setData(cached);
      setLastSyncedAt(cached?.meta?.generated_at || null);
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get('/api/dashboard', {
        params: { days, project, location, engine, model, agent },
      });
      setData(res.data);
      writeCachedDashboard(filterCacheKey, res.data);
      setLastSyncedAt(res.data?.meta?.generated_at || new Date().toISOString());
    } catch (err) {
      const status = err?.response?.status;
      if (status === 429) {
        setError('Rate limit reached. Please wait a few seconds before retrying.');
      } else if (status === 401 || status === 403) {
        setError('Access denied. Please verify your session or security headers.');
      } else if (err?.code === 'ECONNABORTED') {
        setError('Request timed out while querying GCP telemetry. Click Retry to load.');
      } else {
        setError(err?.response?.data?.detail || 'Failed to load Gemini Enterprise telemetry.');
      }
    } finally {
      setLoading(false);
    }
  }, [days, project, location, engine, model, agent, filterCacheKey]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const handleSyncData = useCallback(async () => {
    if (syncing || (loading && !data)) return;
    setSyncing(true);
    setError(null);
    try {
      const res = await apiClient.post('/api/sync', null, {
        params: { days, project, location, engine, model, agent },
      });
      if (res.data?.dashboard) {
        setData(res.data.dashboard);
        writeCachedDashboard(filterCacheKey, res.data.dashboard);
      }
      setLastSyncedAt(res.data?.synced_at || new Date().toISOString());
      const delta = Number(res.data?.delta_logs_ingested || 0);
      setSyncToast(
        delta > 0
          ? `Synced +${delta} new log event${delta === 1 ? '' : 's'} & refreshed live quotas`
          : 'Refreshed live org quotas, licenses & BigQuery telemetry'
      );
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setSyncToast(null), 4500);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Failed to sync latest telemetry.');
    } finally {
      setSyncing(false);
    }
  }, [syncing, loading, data, days, project, location, engine, model, agent, filterCacheKey]);

  useEffect(() => {
    if (!selectedUserEmail) {
      setUserDrilldown(null);
      return;
    }
    let cancelled = false;
    setDrilldownLoading(true);
    apiClient
      .get(`/api/users/${encodeURIComponent(selectedUserEmail)}`, { params: { days } })
      .then((res) => {
        if (!cancelled) setUserDrilldown(res.data);
      })
      .catch(() => {
        if (!cancelled) setUserDrilldown(null);
      })
      .finally(() => {
        if (!cancelled) setDrilldownLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedUserEmail, days]);

  const selectedUserSummary = useMemo(
    () => data?.users?.find((u) => u.user_email === selectedUserEmail) || null,
    [data, selectedUserEmail]
  );

  const handleCrossFilter = useCallback((dim, val) => {
    if (dim === 'project') setProject((p) => (p === val ? 'ALL' : val));
    if (dim === 'location') setLocation((l) => (l === val ? 'ALL' : val));
    if (dim === 'engine') setEngine((e) => (e === val ? 'ALL' : val));
    if (dim === 'model') setModel((m) => (m === val ? 'ALL' : val));
    if (dim === 'agent') setAgent((a) => (a === val ? 'ALL' : val));
  }, []);

  const activeChips = [
    project !== 'ALL' && { dim: 'project', label: `Project: ${project}` },
    location !== 'ALL' && { dim: 'location', label: `Region: ${location}` },
    engine !== 'ALL' && { dim: 'engine', label: `App: ${engine}` },
    model !== 'ALL' && { dim: 'model', label: `Model: ${model}` },
    agent !== 'ALL' && { dim: 'agent', label: `Agent: ${agent}` },
  ].filter(Boolean);

  const clearAllFilters = () => {
    setProject('ALL');
    setLocation('ALL');
    setEngine('ALL');
    setModel('ALL');
    setAgent('ALL');
  };

  const meta = data?.meta || {};
  const sink = meta.sink_status || {};
  const hasTelemetry =
    Number(sink.hist_rows || 0) > 0 ||
    Number(sink.live_activity_rows || 0) > 0 ||
    Number(data?.kpis?.total_requests || 0) > 0;

  return (
    <div className="min-h-screen overflow-x-clip bg-zinc-50 dark:bg-[#09090b] text-zinc-950 dark:text-zinc-50 transition-colors">
      {/* Top Sticky Command Bar */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#09090b]/95 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 sm:gap-3">
          {/* Row 1: Brand + Primary Action Buttons on Mobile */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-sm shrink-0">
                <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-sm sm:text-lg font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50 truncate">
                    Gemini Enterprise Monitor
                  </h1>
                  {meta.org_domain && (
                    <span className="hidden md:inline-flex rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 text-[11px] font-mono text-zinc-600 dark:text-zinc-300 shrink-0">
                      {meta.org_domain}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  Org Token Pools, Per-User Usage, Seat Licenses & FinOps
                </p>
              </div>
            </div>

            {/* Mobile-only quick actions (Sync + Theme) */}
            <div className="flex xl:hidden items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={syncing || (loading && !data)}
                onClick={handleSyncData}
                className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed text-white px-2.5 py-1.5 text-xs font-semibold transition-colors shadow-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{syncing ? 'Syncing...' : 'Sync Data'}</span>
              </button>
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle color theme"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Row 2 (Mobile) / Right Side (Desktop): Filters + Status + Desktop Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Date Range Segmented Control */}
            <div className="inline-flex rounded-lg bg-zinc-100 dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 p-0.5">
              {DATE_RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => setDays(r.value)}
                  className={`rounded-md px-2 sm:px-2.5 py-1 text-xs font-mono font-semibold transition-colors ${
                    days === r.value
                      ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {/* Project & Region Dropdowns */}
            <FilterDropdown
              label="Projects"
              value={project}
              options={data?.filter_options?.projects || []}
              onChange={setProject}
              icon={FolderKanban}
            />
            <FilterDropdown
              label="Regions"
              value={location}
              options={data?.filter_options?.locations || []}
              onChange={setLocation}
              icon={Globe2}
            />

            {/* Live Sink Pill */}
            <button
              type="button"
              onClick={() => setSinkModalOpen(true)}
              className={`inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                loading && !data
                  ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 text-zinc-500'
                  : hasTelemetry
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                  : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300'
              }`}
            >
              <Radio className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {loading && !data ? 'Connecting...' : hasTelemetry ? 'Telemetry Connected' : 'Setup Sink'}
              </span>
            </button>

            {/* Desktop Sync + Theme */}
            <div className="hidden xl:flex items-center gap-2">
              <button
                type="button"
                disabled={syncing || (loading && !data)}
                onClick={handleSyncData}
                className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed text-white px-3 py-1.5 text-xs font-semibold transition-colors shadow-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing...' : 'Sync Data'}</span>
              </button>

              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle color theme"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Underline Workspace Tabs */}
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-4 overflow-x-auto border-t border-zinc-100 dark:border-zinc-900">
          <nav className="flex items-center gap-1">
            {WORKSPACE_TABS.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                    active
                      ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                      : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{t.shortLabel}</span>
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="hidden lg:flex items-center gap-2 shrink-0">
            {loading && data && (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-blue-500">
                <Loader2 className="w-3 h-3 animate-spin" />
                Refreshing
              </span>
            )}
            {lastSyncedAt && (
              <span className="text-[11px] font-mono text-zinc-400">
                Updated {formatClockTime(lastSyncedAt)}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1600px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6">
        {/* Sync Toast */}
        {syncToast && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{syncToast}</span>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-800/50 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-300 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-words">{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchDashboard}
              className="rounded-md bg-rose-600 text-white px-3 py-1.5 text-xs font-medium hover:bg-rose-700 shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Active Cross-Filter Chips */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">Filters:</span>
            {activeChips.map((c) => (
              <button
                key={c.dim}
                type="button"
                onClick={() => handleCrossFilter(c.dim, 'ALL')}
                className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 px-2.5 py-1 text-xs font-mono text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 max-w-full"
              >
                <span className="truncate max-w-[180px]">{c.label}</span>
                <X className="w-3 h-3 shrink-0" />
              </button>
            ))}
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 px-2 py-1"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>
        )}

        {/* Skeleton Loader with clear status */}
        {loading && !data ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/20 px-4 py-3 text-xs text-blue-800 dark:text-blue-300 flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Loading Gemini Enterprise telemetry, org token pools, seat licenses & billing...</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-36 rounded-xl animate-pulse bg-zinc-200 dark:bg-zinc-800/70" />
              ))}
            </div>
            <div className="h-72 rounded-xl animate-pulse bg-zinc-200 dark:bg-zinc-800/70" />
          </div>
        ) : (
          <>
            {activeTab === 'overview' && (
              <div className="space-y-5 sm:space-y-6">
                <KpiCards kpis={data?.kpis} onJumpTab={setActiveTab} />
                <InsightsBanner insights={data?.insights} />
                <ChartsSection
                  dailyTrend={data?.daily_trend}
                  models={data?.models}
                  apps={data?.apps}
                  darkMode={darkMode}
                  onCrossFilter={handleCrossFilter}
                />
                <UsersAndLicensesView
                  users={data?.users}
                  licenses={data?.licenses}
                  apps={data?.apps}
                  connectors={data?.connectors}
                  selectedUserEmail={selectedUserEmail}
                  onSelectUser={setSelectedUserEmail}
                  compactMode
                />
              </div>
            )}

            {activeTab === 'quotas' && (
              <QuotasAndPoolsView quotas={data?.quotas} darkMode={darkMode} />
            )}

            {activeTab === 'users' && (
              <UsersAndLicensesView
                users={data?.users}
                licenses={data?.licenses}
                apps={data?.apps}
                connectors={data?.connectors}
                selectedUserEmail={selectedUserEmail}
                onSelectUser={setSelectedUserEmail}
              />
            )}

            {activeTab === 'finops' && (
              <FinOpsBillingView
                billing={data?.billing}
                kpis={data?.kpis}
                darkMode={darkMode}
              />
            )}
          </>
        )}
      </main>

      {/* Slide-out User Investigation Drawer */}
      <UserDrawer
        email={selectedUserEmail}
        summary={selectedUserSummary}
        drilldown={userDrilldown}
        loading={drilldownLoading}
        perUserWeeklyWtuCap={data?.quotas?.per_user_weekly_wtu_cap}
        darkMode={darkMode}
        onClose={() => setSelectedUserEmail(null)}
      />

      {/* Live Telemetry & Sink Modal */}
      <SinkSetupModal
        open={sinkModalOpen}
        onClose={() => setSinkModalOpen(false)}
        meta={meta}
      />
    </div>
  );
}
