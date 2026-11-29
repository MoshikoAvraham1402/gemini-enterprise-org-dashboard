import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import axios from 'axios';
import {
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

function GeminiSparkleLogo({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="geminiGrad" x1="2" y1="2" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="52%" stopColor="#9B72CB" />
          <stop offset="100%" stopColor="#D96570" />
        </linearGradient>
      </defs>
      <path
        d="M14 2C14 8.627 19.373 14 26 14C19.373 14 14 19.373 14 26C14 19.373 8.627 14 2 14C8.627 14 14 8.627 14 2Z"
        fill="url(#geminiGrad)"
      />
    </svg>
  );
}

const apiClient = axios.create({
  timeout: 45000,
  headers: {
    'X-Requested-With': 'GeminiEnterpriseDashboard',
  },
});

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_MEM_CACHE = 8;
// In-memory session cache only (never persists org emails or billing invoices to localStorage,
// honoring backend Cache-Control: no-store across browser sessions).
const memoryDashboardCache = new Map();

function readCachedDashboard(key) {
  const hit = memoryDashboardCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    memoryDashboardCache.delete(key);
    return null;
  }
  return hit.payload;
}

function writeCachedDashboard(key, payload) {
  if (memoryDashboardCache.has(key)) {
    memoryDashboardCache.delete(key);
  }
  if (memoryDashboardCache.size >= MAX_MEM_CACHE) {
    const oldestKey = memoryDashboardCache.keys().next().value;
    if (oldestKey !== undefined) memoryDashboardCache.delete(oldestKey);
  }
  memoryDashboardCache.set(key, { ts: Date.now(), payload });
}

function clearLegacyLocalStorageCache() {
  try {
    const legacy = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith('ge_dash_v1:')) legacy.push(k);
    }
    legacy.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage access errors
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
      const saved = localStorage.getItem('ge_dashboard_theme_v2');
      return saved ? saved === 'dark' : false; // Default: Google ultra-clear Light Mode
    } catch {
      return false;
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
  const fetchAbortRef = useRef(null);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    clearLegacyLocalStorageCache();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaScheme) {
      metaScheme.setAttribute('content', darkMode ? 'dark' : 'light');
    }
    try {
      localStorage.setItem('ge_dashboard_theme_v2', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    const tab = WORKSPACE_TABS.find((t) => t.id === activeTab);
    document.title = tab
      ? `${tab.label} | Gemini Enterprise Monitor`
      : 'Gemini Enterprise — Organization Usage, Token Pools & FinOps';
  }, [activeTab]);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (fetchAbortRef.current) fetchAbortRef.current.abort();
  }, []);

  const filterCacheKey = `${days}|${project}|${location}|${engine}|${model}|${agent}`;

  const fetchDashboard = useCallback(async () => {
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
    }
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const reqSeq = ++fetchSeqRef.current;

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
        signal: controller.signal,
      });
      if (reqSeq !== fetchSeqRef.current) return;
      setData(res.data);
      writeCachedDashboard(filterCacheKey, res.data);
      setLastSyncedAt(res.data?.meta?.generated_at || new Date().toISOString());
    } catch (err) {
      if (axios.isCancel(err) || err?.code === 'ERR_CANCELED' || reqSeq !== fetchSeqRef.current) {
        return;
      }
      const status = err?.response?.status;
      if (status === 429) {
        setError('Rate limit reached. Please wait a few seconds before retrying.');
      } else if (status === 401 || status === 403) {
        memoryDashboardCache.clear();
        setError('Access denied. Please verify your session or security headers.');
      } else if (err?.code === 'ECONNABORTED') {
        setError('Request timed out while querying GCP telemetry. Click Retry to load.');
      } else {
        setError(err?.response?.data?.detail || 'Failed to load Gemini Enterprise telemetry.');
      }
    } finally {
      if (reqSeq === fetchSeqRef.current) {
        setLoading(false);
      }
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
      memoryDashboardCache.clear();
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
      return undefined;
    }
    const controller = new AbortController();
    let cancelled = false;
    setDrilldownLoading(true);
    apiClient
      .get(`/api/users/${encodeURIComponent(selectedUserEmail)}`, {
        params: { days, project, location },
        signal: controller.signal,
      })
      .then((res) => {
        if (!cancelled) setUserDrilldown(res.data);
      })
      .catch((err) => {
        if (!cancelled && !axios.isCancel(err) && err?.code !== 'ERR_CANCELED') {
          setUserDrilldown(null);
        }
      })
      .finally(() => {
        if (!cancelled) setDrilldownLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedUserEmail, days, project, location]);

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
    <div className="min-h-screen overflow-x-clip bg-[#F8FAFD] dark:bg-[#131314] text-[#1F1F1F] dark:text-[#E3E3E3] transition-colors">
      <a
        href="#main-content"
        className="visually-hidden fixed top-2 left-2 z-50 rounded-full bg-[#1A73E8] text-white px-4 py-2 text-xs font-semibold shadow-lg"
      >
        Skip to main content
      </a>
      {/* Top Sticky Google Cloud / Gemini Command Bar */}
      <header className="sticky top-0 z-30 border-b border-[#DDE3EA] dark:border-[#333537] bg-white/95 dark:bg-[#1B1C1D]/95 backdrop-blur-md">
        <div className="h-[3px] w-full gemini-accent-bar" />
        <div className="max-w-[1520px] mx-auto px-3 sm:px-6 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 sm:gap-3">
          {/* Brand */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-2xl bg-[#EEF3FD] dark:bg-[#282A2C] border border-[#D3E3FD] dark:border-[#3C4043] flex items-center justify-center shrink-0">
                <GeminiSparkleLogo className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-[15px] sm:text-[18px] tracking-tight text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                    <span className="font-bold">Gemini Enterprise</span>{' '}
                    <span className="font-medium text-[#5F6368] dark:text-[#9AA0A6]">Monitor</span>
                  </h1>
                  {meta.org_domain && (
                    <span className="hidden md:inline-flex items-center rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#3C4043] px-2.5 py-0.5 text-[11px] font-mono text-[#444746] dark:text-[#C4C7C5] shrink-0">
                      {meta.org_domain}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate">
                  Org Token Pools, Per-User Usage, Seat Licenses & FinOps
                </p>
              </div>
            </div>

            {/* Mobile-only quick actions */}
            <div className="flex xl:hidden items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={syncing || (loading && !data)}
                onClick={handleSyncData}
                className="inline-flex items-center gap-1.5 min-h-[36px] rounded-full bg-[#1A73E8] hover:bg-[#1765CC] disabled:opacity-60 disabled:cursor-not-allowed text-white px-3.5 py-1.5 text-xs font-semibold transition-colors shadow-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{syncing ? 'Syncing...' : 'Sync Data'}</span>
              </button>
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle color theme"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full border border-[#DDE3EA] dark:border-[#3C4043] bg-white dark:bg-[#282A2C] text-[#444746] dark:text-[#C4C7C5] hover:bg-[#F0F4F9] dark:hover:bg-[#333537] transition-colors"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Material 3 Segmented Date Control */}
            <div className="inline-flex rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#3C4043] p-0.5">
              {DATE_RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => setDays(r.value)}
                  className={`rounded-full px-2.5 sm:px-3 py-1 text-xs font-mono font-semibold transition-all ${
                    days === r.value
                      ? 'bg-[#D3E3FD] text-[#041E49] dark:bg-[#004A77] dark:text-[#C2E7FF] shadow-2xs'
                      : 'text-[#444746] dark:text-[#C4C7C5] hover:text-[#1F1F1F] dark:hover:text-white'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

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
              className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                loading && !data
                  ? 'border-[#DDE3EA] dark:border-[#3C4043] bg-[#F0F4F9] dark:bg-[#282A2C] text-[#5F6368]'
                  : hasTelemetry
                  ? 'border-[#CEEAD6] bg-[#E6F4EA] text-[#137333] dark:border-[#1E4620] dark:bg-[#0D2818] dark:text-[#81C995] hover:bg-[#D7EEDB] dark:hover:bg-[#133822]'
                  : 'border-[#FEEFC3] bg-[#FEF7E0] text-[#B06000] dark:border-[#5C4408] dark:bg-[#2B220B] dark:text-[#FDD663]'
              }`}
            >
              <Radio className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {loading && !data ? 'Connecting...' : hasTelemetry ? 'Telemetry Live' : 'Setup Sink'}
              </span>
            </button>

            {/* Desktop Sync + Theme */}
            <div className="hidden xl:flex items-center gap-2">
              <button
                type="button"
                disabled={syncing || (loading && !data)}
                onClick={handleSyncData}
                className="inline-flex items-center gap-1.5 min-h-[36px] rounded-full bg-[#1A73E8] hover:bg-[#1765CC] dark:bg-[#8AB4F8] dark:hover:bg-[#AECBFA] disabled:opacity-60 disabled:cursor-not-allowed text-white dark:text-[#041E49] px-4 py-1.5 text-xs font-semibold transition-colors shadow-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing...' : 'Sync Data'}</span>
              </button>

              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle color theme"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full border border-[#DDE3EA] dark:border-[#3C4043] bg-white dark:bg-[#282A2C] text-[#444746] dark:text-[#C4C7C5] hover:bg-[#F0F4F9] dark:hover:bg-[#333537] transition-colors"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Material 3 Primary Navigation Tabs */}
        <div className="max-w-[1520px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-4 overflow-x-auto border-t border-[#EEF3F8] dark:border-[#282A2C]">
          <nav aria-label="Workspaces" className="flex items-center gap-1">
            {WORKSPACE_TABS.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(t.id)}
                  className={`relative inline-flex items-center gap-2 px-3 sm:px-4 py-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'text-[#1A73E8] dark:text-[#8AB4F8]'
                      : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9]/70 dark:hover:bg-[#282A2C]/60 rounded-t-lg'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="sm:hidden">{t.shortLabel}</span>
                  <span className="hidden sm:inline">{t.label}</span>
                  {active && (
                    <span className="absolute bottom-0 left-3 right-3 h-[3px] rounded-t-full bg-[#1A73E8] dark:bg-[#8AB4F8]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            {loading && data && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F0FE] dark:bg-[#1A2F4B] px-2.5 py-0.5 text-[11px] font-mono text-[#1A73E8] dark:text-[#8AB4F8]">
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                Refreshing
              </span>
            )}
            {lastSyncedAt && (
              <span className="text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                Updated {formatClockTime(lastSyncedAt)}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main id="main-content" className="max-w-[1520px] mx-auto px-3 sm:px-6 py-5 sm:py-6 space-y-5 sm:space-y-6">
        {syncToast && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-[#CEEAD6] dark:border-[#1E4620] bg-[#E6F4EA] dark:bg-[#0D2818] px-4 py-3 text-xs font-medium text-[#137333] dark:text-[#81C995] flex items-center gap-2.5 shadow-2xs"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{syncToast}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-[#FAD2CF] dark:border-[#5C1E1B] bg-[#FCE8E6] dark:bg-[#2E1413] px-4 py-3 text-xs text-[#A50E0E] dark:text-[#F28B82] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="break-words font-medium">{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchDashboard}
              className="rounded-full bg-[#D93025] text-white px-3.5 py-1.5 text-xs font-semibold hover:bg-[#B31412] shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">Active filters:</span>
            {activeChips.map((c) => (
              <button
                key={c.dim}
                type="button"
                onClick={() => handleCrossFilter(c.dim, 'ALL')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F0FE] dark:bg-[#1A2F4B] border border-[#D2E3FC] dark:border-[#2C4C76] px-3 py-1 text-xs font-mono font-medium text-[#1967D2] dark:text-[#8AB4F8] hover:bg-[#D2E3FC] dark:hover:bg-[#233E63] max-w-full transition-colors"
              >
                <span className="truncate max-w-[180px]">{c.label}</span>
                <X className="w-3 h-3 shrink-0" />
              </button>
            ))}
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#5F6368] hover:text-[#1F1F1F] dark:text-[#9AA0A6] dark:hover:text-white px-2.5 py-1 rounded-full hover:bg-[#E8EAED] dark:hover:bg-[#282A2C] transition-colors"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#D2E3FC] dark:border-[#2C4C76] bg-[#E8F0FE] dark:bg-[#1A2F4B]/60 px-4 py-3 text-xs font-medium text-[#1967D2] dark:text-[#8AB4F8] flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Loading Gemini Enterprise telemetry, org token pools, seat licenses & billing...</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-36 rounded-2xl animate-pulse bg-[#E8EEF5] dark:bg-[#282A2C]" />
              ))}
            </div>
            <div className="h-72 rounded-2xl animate-pulse bg-[#E8EEF5] dark:bg-[#282A2C]" />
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

      <UserDrawer
        email={selectedUserEmail}
        summary={selectedUserSummary}
        drilldown={userDrilldown}
        loading={drilldownLoading}
        perUserWeeklyWtuCap={data?.quotas?.per_user_weekly_wtu_cap}
        darkMode={darkMode}
        onClose={() => setSelectedUserEmail(null)}
      />

      <SinkSetupModal
        open={sinkModalOpen}
        onClose={() => setSinkModalOpen(false)}
        meta={meta}
      />
    </div>
  );
}
