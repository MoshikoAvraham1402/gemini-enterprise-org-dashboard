import React, { useState, useMemo } from 'react';
import {
  Search,
  Download,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Users,
  KeyRound,
  AppWindow,
  PlugZap,
  AlertTriangle,
  CheckCircle2,
  ArrowUpDown,
} from 'lucide-react';
import {
  downloadCsv,
  formatCompact,
  formatCurrency,
  formatNumber,
  formatPct,
  formatReadableDate,
} from '../utils/formatters';

const PAGE_SIZE = 15;

export default function UsersAndLicensesView({
  users = [],
  licenses = {},
  apps = [],
  connectors = [],
  selectedUserEmail,
  onSelectUser,
  compactMode = false,
}) {
  const [search, setSearch] = useState('');
  const [licenseFilter, setLicenseFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('total_tokens');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => {
        if (q && !u.user_email.toLowerCase().includes(q) && !(u.primary_app || '').toLowerCase().includes(q)) {
          return false;
        }
        if (licenseFilter === 'ASSIGNED' && u.license_state !== 'ASSIGNED') return false;
        if (licenseFilter === 'INACTIVE' && !u.is_dormant) return false;
        if (licenseFilter === 'ACTIVE_USAGE' && u.requests <= 0) return false;
        return true;
      })
      .sort((a, b) => {
        const av = Number(a[sortBy] || 0);
        const bv = Number(b[sortBy] || 0);
        return sortDir === 'desc' ? bv - av : av - bv;
      });
  }, [users, search, licenseFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageUsers = filteredUsers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      'gemini-enterprise-users-usage.csv',
      [
        'User Email',
        'License State',
        'Inactive',
        'Requests',
        'Conversations',
        'Total Tokens',
        'WTU (7d)',
        '% of User Weekly Cap',
        'Cache Hit %',
        'Est API Value ($)',
        'Primary Model',
        'Primary App',
        'Last Active',
      ],
      filteredUsers.map((u) => [
        u.user_email,
        u.license_state,
        u.is_dormant ? 'Yes' : 'No',
        u.requests,
        u.conversations,
        u.total_tokens,
        u.wtu_7d,
        u.pct_of_user_cap,
        u.cache_hit_pct,
        u.est_cost_usd,
        u.primary_model,
        u.primary_app,
        u.last_active_ts || u.last_login_time || '',
      ])
    );
  };

  const configs = licenses?.configs || [];
  const activeConfigs = configs.filter((c) => c.state === 'ACTIVE');
  const roster = licenses?.roster || [];

  const licenseBadgeCls = (state) =>
    state === 'ASSIGNED'
      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
      : state === 'NO_LICENSE_ATTEMPTED_LOGIN'
      ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
      : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400';

  return (
    <div className="space-y-6">
      {/* Per-User Usage & Token Cap Tracker */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] overflow-hidden shadow-sm">
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <Users className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
                Per-User Gemini Enterprise Usage & Token Cap Tracker
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Tap any user to inspect their timeline, WTU share vs. single-user cap, licenses, and sessions
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="user-search-input"
                name="userSearch"
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search user or app..."
                className="w-full sm:w-52 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090b] pl-8 pr-3 py-1.5 text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex overflow-x-auto rounded-lg bg-zinc-100 dark:bg-zinc-900 p-0.5 text-xs">
                {[
                  { id: 'ALL', label: 'All' },
                  { id: 'ACTIVE_USAGE', label: 'Queries' },
                  { id: 'ASSIGNED', label: 'Licensed' },
                  { id: 'INACTIVE', label: 'Inactive' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setLicenseFilter(f.id);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                      licenseFilter === f.id
                        ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-sm'
                        : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Card View (< md) */}
        <div className="md:hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
          {pageUsers.map((u) => {
            const isSelected = selectedUserEmail === u.user_email;
            const capPct = Math.min(100, Number(u.pct_of_user_cap || 0));
            const capColor = capPct >= 80 ? 'bg-rose-500' : capPct >= 45 ? 'bg-amber-400' : 'bg-emerald-500';
            return (
              <button
                key={u.user_email}
                type="button"
                onClick={() => onSelectUser?.(u.user_email)}
                className={`w-full text-left p-4 transition-colors ${
                  isSelected
                    ? 'bg-blue-50 dark:bg-blue-900/30'
                    : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                      {u.user_email}
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-500 font-mono truncate">
                      {u.primary_app && u.primary_app !== '—' ? `${u.primary_app} · ` : ''}
                      Seen {formatReadableDate(u.last_active_ts || u.last_login_time)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {u.is_dormant && (
                      <span className="rounded bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 text-[10px] font-semibold">
                        Inactive
                      </span>
                    )}
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold font-mono ${licenseBadgeCls(u.license_state)}`}>
                      {u.license_state}
                    </span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 p-2.5 text-xs font-mono">
                  <div>
                    <p className="text-[10px] text-zinc-500 font-sans">Tokens</p>
                    <p className="font-bold text-zinc-950 dark:text-zinc-50">{formatCompact(u.total_tokens)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-500 font-sans">Requests</p>
                    <p className="font-semibold text-zinc-800 dark:text-zinc-200">{formatNumber(u.requests)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-500 font-sans">Cache / Val</p>
                    <p className="text-emerald-600 dark:text-emerald-400">{formatPct(u.cache_hit_pct, 0)} · {formatCurrency(u.est_cost_usd)}</p>
                  </div>
                </div>

                <div className="mt-2.5">
                  <div className="flex items-center justify-between font-mono text-[10px] text-zinc-500 mb-1">
                    <span>7d WTU: {formatCompact(u.wtu_7d)}</span>
                    <span>{formatPct(u.pct_of_user_cap, 1)} of cap</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div className={`h-full rounded-full ${capColor}`} style={{ width: `${Math.max(capPct, u.wtu_7d > 0 ? 4 : 0)}%` }} />
                  </div>
                </div>
              </button>
            );
          })}
          {pageUsers.length === 0 && (
            <div className="py-8 text-center text-xs text-zinc-500">No users match the current filter criteria.</div>
          )}
        </div>

        {/* Desktop Table View (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="sticky top-0 z-10 bg-zinc-100 dark:bg-zinc-900/90 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 border-b border-zinc-200 dark:border-zinc-800">
                <th className="py-3 px-4">User Principal</th>
                <th className="py-3 px-3">License</th>
                <th className="py-3 px-3 cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100" onClick={() => toggleSort('requests')}>
                  <span className="inline-flex items-center gap-1">Requests <ArrowUpDown className="w-3 h-3" /></span>
                </th>
                <th className="py-3 px-3 cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100" onClick={() => toggleSort('total_tokens')}>
                  <span className="inline-flex items-center gap-1">Total Tokens <ArrowUpDown className="w-3 h-3" /></span>
                </th>
                <th className="py-3 px-3 cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100" onClick={() => toggleSort('wtu_7d')}>
                  <span className="inline-flex items-center gap-1">7d WTU vs Cap <ArrowUpDown className="w-3 h-3" /></span>
                </th>
                <th className="py-3 px-3">Cache Hit</th>
                <th className="py-3 px-3 cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100" onClick={() => toggleSort('est_cost_usd')}>
                  <span className="inline-flex items-center gap-1">Est. Value <ArrowUpDown className="w-3 h-3" /></span>
                </th>
                <th className="py-3 px-3">Primary Model / App</th>
                <th className="py-3 px-4 text-right">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80 text-xs">
              {pageUsers.map((u) => {
                const isSelected = selectedUserEmail === u.user_email;
                const capPct = Math.min(100, Number(u.pct_of_user_cap || 0));
                const capColor = capPct >= 80 ? 'bg-rose-500' : capPct >= 45 ? 'bg-amber-400' : 'bg-emerald-500';
                return (
                  <tr
                    key={u.user_email}
                    onClick={() => onSelectUser?.(u.user_email)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/40'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                    }`}
                  >
                    <td className="py-3 px-4 font-medium text-zinc-950 dark:text-zinc-100">
                      <div className="flex items-center gap-2">
                        <span className="truncate max-w-[220px]">{u.user_email}</span>
                        {u.is_dormant && (
                          <span className="rounded bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 text-[10px] font-semibold">
                            Inactive
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold font-mono ${licenseBadgeCls(u.license_state)}`}>
                        {u.license_state}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-zinc-800 dark:text-zinc-200">
                      {formatNumber(u.requests)}
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-zinc-950 dark:text-zinc-50">
                      {formatCompact(u.total_tokens)}
                    </td>
                    <td className="py-3 px-3 min-w-[140px]">
                      <div className="flex items-center justify-between font-mono text-[11px] mb-1">
                        <span className="text-zinc-800 dark:text-zinc-200">{formatCompact(u.wtu_7d)}</span>
                        <span className="text-zinc-500">{formatPct(u.pct_of_user_cap, 1)}</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                        <div className={`h-full rounded-full ${capColor}`} style={{ width: `${Math.max(capPct, u.wtu_7d > 0 ? 4 : 0)}%` }} />
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-emerald-600 dark:text-emerald-400">
                      {formatPct(u.cache_hit_pct, 1)}
                    </td>
                    <td className="py-3 px-3 font-mono text-zinc-800 dark:text-zinc-200">
                      {formatCurrency(u.est_cost_usd)}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 truncate max-w-[150px]">
                        {u.primary_model || '—'}
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate max-w-[150px]">{u.primary_app || '—'}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[11px] text-zinc-500">
                      {formatReadableDate(u.last_active_ts || u.last_login_time)}
                    </td>
                  </tr>
                );
              })}
              {pageUsers.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-xs text-zinc-500">
                    No users match the current filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Icon-Only Pagination Footer */}
        <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500">
          <span className="font-mono text-[11px] sm:text-xs">
            {filteredUsers.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredUsers.length)} of {filteredUsers.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage(1)}
              aria-label="First page"
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono text-xs">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage(totalPages)}
              aria-label="Last page"
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {!compactMode && (
        <>
          {/* Active Subscription & License Pool Governance */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
            <div className="flex items-start gap-2 mb-4">
              <KeyRound className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
                  Active License Pools & Seat Utilization ({activeConfigs.length} active configs)
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {licenses?.seats_assigned || 0} assigned / {licenses?.seats_total || 0} total seats · {licenses?.inactive_seats ?? licenses?.dormant_seats ?? 0} inactive · {licenses?.blocked_users || 0} blocked
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {activeConfigs.map((lc) => {
                const util = lc.license_count > 0 ? Math.min(100, (lc.used_count / lc.license_count) * 100) : 0;
                return (
                  <div
                    key={lc.resource_name}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {lc.license_config_id}
                      </span>
                      <span className="rounded bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-1.5 py-0.5 text-[10px] font-mono font-semibold shrink-0">
                        {lc.free_trial ? 'TRIAL/INT' : 'PAID'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-mono text-zinc-500 truncate">
                      {lc.project_id} · {lc.location} · {lc.subscription_tier.replace('SUBSCRIPTION_TIER_', '')}
                    </p>
                    <div className="mt-3 flex items-center justify-between text-xs font-mono">
                      <span className="text-zinc-700 dark:text-zinc-200">
                        {lc.used_count} / {lc.license_count} assigned
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {lc.available_count} free
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                      <div className="h-full rounded-full bg-blue-500" style={{ width: `${Math.max(2, util)}%` }} />
                    </div>
                    <p className="mt-2 text-[11px] text-zinc-500 font-mono">
                      Expires: {lc.end_date ? formatReadableDate(lc.end_date) : '—'} {lc.auto_renew ? '· Auto-Renew' : ''}
                    </p>
                  </div>
                );
              })}
              {activeConfigs.length === 0 && (
                <p className="text-xs text-zinc-500">No active licenseConfigs found.</p>
              )}
            </div>
          </div>

          {/* Active Apps Fleet (+ Connector Health only when connectors have activity) */}
          <div className={`grid grid-cols-1 ${connectors.length > 0 ? 'lg:grid-cols-2' : ''} gap-4`}>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-3">
                <AppWindow className="w-4 h-4 text-blue-500 shrink-0" />
                <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
                  Active Gemini Enterprise Apps ({apps.length})
                </h3>
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {apps.map((a) => (
                  <div
                    key={`${a.project_id}-${a.location}-${a.engine_id}`}
                    className="rounded-lg border border-zinc-200/80 dark:border-zinc-800 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                        {a.display_name}
                      </p>
                      <p className="font-mono text-[11px] text-zinc-500 truncate">
                        {a.project_id} · {a.location}
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-mono text-xs">
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100">{formatNumber(a.requests)} req</p>
                      <p className="text-[11px] text-zinc-500">{formatCompact(a.total_tokens)} tok</p>
                    </div>
                  </div>
                ))}
                {apps.length === 0 && (
                  <p className="text-xs text-zinc-500 py-4 text-center">No active apps in this period.</p>
                )}
              </div>
            </div>

            {connectors.length > 0 && (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <PlugZap className="w-4 h-4 text-amber-500 shrink-0" />
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
                    Data Connector Tool Health ({connectors.length})
                  </h3>
                </div>
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {connectors.map((c, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-zinc-200/80 dark:border-zinc-800 p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {c.errors > 0 ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-zinc-950 dark:text-zinc-50 uppercase">
                            {c.connector_type}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-zinc-500 truncate mt-0.5">
                          {c.tool_name} · {c.project_id}
                        </p>
                      </div>
                      <div className="text-right shrink-0 font-mono text-xs">
                        <p className="text-zinc-900 dark:text-zinc-100">{formatNumber(c.calls)} calls</p>
                        <p className={c.errors > 0 ? 'text-rose-500 text-[11px]' : 'text-emerald-500 text-[11px]'}>
                          {formatNumber(c.errors)} errors
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
