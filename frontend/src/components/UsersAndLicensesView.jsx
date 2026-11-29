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

  const licenseBadgeCls = (state) =>
    state === 'ASSIGNED'
      ? 'bg-[#E6F4EA] text-[#137333] dark:bg-[#0D2818] dark:text-[#81C995]'
      : state === 'NO_LICENSE_ATTEMPTED_LOGIN'
      ? 'bg-[#FCE8E6] text-[#C5221F] dark:bg-[#3B1816] dark:text-[#F28B82]'
      : 'bg-[#F0F4F9] text-[#5F6368] dark:bg-[#282A2C] dark:text-[#9AA0A6]';

  return (
    <div className="space-y-6">
      {/* Per-User Usage & Token Cap Tracker */}
      <div className="g-card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#EEF3F8] dark:border-[#282A2C] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-[#E8F0FE] dark:bg-[#1A2F4B] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                Per-User Gemini Enterprise Usage & Token Cap Tracker
              </h3>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                Tap any user to inspect their timeline, WTU share vs. single-user cap, licenses, and sessions
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
            <div className="relative flex-1 sm:flex-initial">
              <label htmlFor="user-search-input" className="visually-hidden">
                Search users or apps
              </label>
              <Search className="w-3.5 h-3.5 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                id="user-search-input"
                name="userSearch"
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search user or app..."
                className="w-full sm:w-56 rounded-full border border-[#DDE3EA] dark:border-[#3C4043] bg-[#F8FAFD] dark:bg-[#282A2C] pl-9 pr-3.5 py-1.5 text-xs text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex overflow-x-auto rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#3C4043] p-0.5 text-xs">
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
                    className={`px-3 py-1 rounded-full font-semibold whitespace-nowrap transition-all ${
                      licenseFilter === f.id
                        ? 'bg-[#D3E3FD] text-[#041E49] dark:bg-[#004A77] dark:text-[#C2E7FF] shadow-2xs'
                        : 'text-[#444746] dark:text-[#C4C7C5] hover:text-[#1F1F1F] dark:hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE3EA] dark:border-[#3C4043] bg-white dark:bg-[#282A2C] px-3.5 py-1.5 text-xs font-semibold text-[#444746] dark:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#333537] transition-colors shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-[#EEF3F8] dark:divide-[#282A2C]">
          {pageUsers.map((u) => {
            const isSelected = selectedUserEmail === u.user_email;
            const capPct = Math.min(100, Number(u.pct_of_user_cap || 0));
            const capColor = capPct >= 80 ? 'bg-[#D93025]' : capPct >= 45 ? 'bg-[#F9AB00]' : 'bg-[#34A853]';
            return (
              <button
                key={u.user_email}
                type="button"
                onClick={() => onSelectUser?.(u.user_email)}
                className={`w-full text-left p-4 transition-colors ${
                  isSelected
                    ? 'bg-[#E8F0FE]/70 dark:bg-[#1A2F4B]/50'
                    : 'hover:bg-[#F8FAFD] dark:hover:bg-[#282A2C]/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                      {u.user_email}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#5F6368] dark:text-[#9AA0A6] font-mono truncate">
                      {u.primary_app && u.primary_app !== '—' ? `${u.primary_app} · ` : ''}
                      Seen {formatReadableDate(u.last_active_ts || u.last_login_time)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {u.is_dormant && (
                      <span className="rounded-full bg-[#FEF7E0] dark:bg-[#33270A] text-[#B06000] dark:text-[#FDD663] px-2 py-0.5 text-[10px] font-semibold">
                        Inactive
                      </span>
                    )}
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold font-mono ${licenseBadgeCls(u.license_state)}`}>
                      {u.license_state}
                    </span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#F8FAFD] dark:bg-[#282A2C]/70 p-2.5 text-xs font-mono">
                  <div>
                    <p className="text-[10px] text-[#5F6368] font-sans">Tokens</p>
                    <p className="font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">{formatCompact(u.total_tokens)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#5F6368] font-sans">Requests</p>
                    <p className="font-semibold text-[#444746] dark:text-[#C4C7C5]">{formatNumber(u.requests)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#5F6368] font-sans">Cache / Val</p>
                    <p className="text-[#137333] dark:text-[#81C995]">{formatPct(u.cache_hit_pct, 0)} · {formatCurrency(u.est_cost_usd)}</p>
                  </div>
                </div>

                <div className="mt-2.5">
                  <div className="flex items-center justify-between font-mono text-[10px] text-[#5F6368] mb-1">
                    <span>7d WTU: {formatCompact(u.wtu_7d)}</span>
                    <span>{formatPct(u.pct_of_user_cap, 1)} of cap</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#E8EEF5] dark:bg-[#282A2C] overflow-hidden">
                    <div className={`h-full rounded-full ${capColor}`} style={{ width: `${Math.max(capPct, u.wtu_7d > 0 ? 4 : 0)}%` }} />
                  </div>
                </div>
              </button>
            );
          })}
          {pageUsers.length === 0 && (
            <div className="py-8 text-center text-xs text-[#5F6368]">No users match the current filter criteria.</div>
          )}
        </div>

        {/* Desktop Table View */}
        <div
          role="region"
          aria-label="Per-user Gemini Enterprise usage and license table"
          tabIndex={0}
          className="hidden md:block overflow-x-auto"
        >
          <table className="w-full text-left border-collapse">
            <caption className="visually-hidden">
              Per-user Gemini Enterprise usage, tokens, weekly WTU cap share, and license status
            </caption>
            <thead>
              <tr className="sticky top-0 z-10 bg-[#F0F4F9] dark:bg-[#282A2C] text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] border-b border-[#DDE3EA] dark:border-[#333537]">
                <th scope="col" className="py-3 px-4">User Principal</th>
                <th scope="col" className="py-3 px-3">License</th>
                <th
                  scope="col"
                  aria-sort={sortBy === 'requests' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className="p-0"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort('requests')}
                    className="w-full py-3 px-3 inline-flex items-center gap-1 uppercase tracking-wider font-bold hover:text-[#1F1F1F] dark:hover:text-white"
                  >
                    Requests <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={sortBy === 'total_tokens' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className="p-0"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort('total_tokens')}
                    className="w-full py-3 px-3 inline-flex items-center gap-1 uppercase tracking-wider font-bold hover:text-[#1F1F1F] dark:hover:text-white"
                  >
                    Total Tokens <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={sortBy === 'wtu_7d' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className="p-0"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort('wtu_7d')}
                    className="w-full py-3 px-3 inline-flex items-center gap-1 uppercase tracking-wider font-bold hover:text-[#1F1F1F] dark:hover:text-white"
                  >
                    7d WTU vs Cap <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" className="py-3 px-3">Cache Hit</th>
                <th
                  scope="col"
                  aria-sort={sortBy === 'est_cost_usd' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className="p-0"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort('est_cost_usd')}
                    className="w-full py-3 px-3 inline-flex items-center gap-1 uppercase tracking-wider font-bold hover:text-[#1F1F1F] dark:hover:text-white"
                  >
                    Est. Value <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" className="py-3 px-3">Primary Model / App</th>
                <th scope="col" className="py-3 px-4 text-right">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F8] dark:divide-[#282A2C] text-xs">
              {pageUsers.map((u) => {
                const isSelected = selectedUserEmail === u.user_email;
                const capPct = Math.min(100, Number(u.pct_of_user_cap || 0));
                const capColor = capPct >= 80 ? 'bg-[#D93025]' : capPct >= 45 ? 'bg-[#F9AB00]' : 'bg-[#34A853]';
                return (
                  <tr
                    key={u.user_email}
                    onClick={() => onSelectUser?.(u.user_email)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#E8F0FE]/70 dark:bg-[#1A2F4B]/60'
                        : 'hover:bg-[#F0F4F9]/60 dark:hover:bg-[#282A2C]/60'
                    }`}
                  >
                    <td className="py-3.5 px-4 font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectUser?.(u.user_email);
                          }}
                          className="truncate max-w-[220px] text-left hover:text-[#1A73E8] dark:hover:text-[#8AB4F8] rounded-sm"
                        >
                          {u.user_email}
                        </button>
                        {u.is_dormant && (
                          <span className="rounded-full bg-[#FEF7E0] dark:bg-[#33270A] text-[#B06000] dark:text-[#FDD663] px-2 py-0.5 text-[10px] font-semibold">
                            Inactive
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold font-mono ${licenseBadgeCls(u.license_state)}`}>
                        {u.license_state}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[#444746] dark:text-[#C4C7C5]">
                      {formatNumber(u.requests)}
                    </td>
                    <td className="py-3.5 px-3 font-mono font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                      {formatCompact(u.total_tokens)}
                    </td>
                    <td className="py-3.5 px-3 min-w-[145px]">
                      <div className="flex items-center justify-between font-mono text-[11px] mb-1">
                        <span className="text-[#444746] dark:text-[#C4C7C5]">{formatCompact(u.wtu_7d)}</span>
                        <span className="text-[#5F6368] dark:text-[#9AA0A6]">{formatPct(u.pct_of_user_cap, 1)}</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#E8EEF5] dark:bg-[#282A2C] overflow-hidden">
                        <div className={`h-full rounded-full ${capColor}`} style={{ width: `${Math.max(capPct, u.wtu_7d > 0 ? 4 : 0)}%` }} />
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-mono font-semibold text-[#137333] dark:text-[#81C995]">
                      {formatPct(u.cache_hit_pct, 1)}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[#444746] dark:text-[#C4C7C5]">
                      {formatCurrency(u.est_cost_usd)}
                    </td>
                    <td className="py-3.5 px-3">
                      <p className="font-mono text-[11px] text-[#1F1F1F] dark:text-[#E3E3E3] truncate max-w-[155px]">
                        {u.primary_model || '—'}
                      </p>
                      <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate max-w-[155px]">{u.primary_app || '—'}</p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                      {formatReadableDate(u.last_active_ts || u.last_login_time)}
                    </td>
                  </tr>
                );
              })}
              {pageUsers.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-xs text-[#5F6368]">
                    No users match the current filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-[#EEF3F8] dark:border-[#282A2C] flex items-center justify-between text-xs text-[#5F6368] dark:text-[#9AA0A6]">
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
              className="p-1.5 rounded-full border border-[#DDE3EA] dark:border-[#3C4043] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="p-1.5 rounded-full border border-[#DDE3EA] dark:border-[#3C4043] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2.5 font-mono text-xs">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="p-1.5 rounded-full border border-[#DDE3EA] dark:border-[#3C4043] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage(totalPages)}
              aria-label="Last page"
              className="p-1.5 rounded-full border border-[#DDE3EA] dark:border-[#3C4043] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {!compactMode && (
        <>
          {/* Active Subscription & License Pool Governance */}
          <div className="g-card p-5">
            <div className="flex items-start gap-2.5 mb-4">
              <span className="h-8 w-8 rounded-xl bg-[#E6F4EA] dark:bg-[#0D2818] text-[#188038] dark:text-[#81C995] flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                  Active License Pools & Seat Utilization ({activeConfigs.length} active configs)
                </h3>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                  {licenses?.seats_assigned || 0} assigned / {licenses?.seats_total || 0} total seats · {licenses?.inactive_seats ?? licenses?.dormant_seats ?? 0} inactive · {licenses?.blocked_users || 0} blocked
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {activeConfigs.map((lc, idx) => {
                const util = lc.license_count > 0 ? Math.min(100, (lc.used_count / lc.license_count) * 100) : 0;
                const avail = lc.available_count ?? Math.max(0, Number(lc.license_count || 0) - Number(lc.used_count || 0));
                return (
                  <div
                    key={lc.resource_name || `${lc.project_id}-${lc.license_config_id}-${idx}`}
                    className="rounded-xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#282A2C]/70 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                        {lc.license_config_id}
                      </span>
                      <span className="rounded-full bg-[#E6F4EA] dark:bg-[#0D2818] text-[#137333] dark:text-[#81C995] px-2 py-0.5 text-[10px] font-mono font-semibold shrink-0">
                        {lc.free_trial ? 'TRIAL/INT' : 'PAID'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6] truncate">
                      {lc.project_id} · {lc.location} · {(lc.subscription_tier || '').replace('SUBSCRIPTION_TIER_', '')}
                    </p>
                    <div className="mt-3 flex items-center justify-between text-xs font-mono">
                      <span className="text-[#444746] dark:text-[#C4C7C5]">
                        {lc.used_count} / {lc.license_count} assigned
                      </span>
                      <span className="font-semibold text-[#137333] dark:text-[#81C995]">
                        {avail} free
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full rounded-full bg-[#E8EEF5] dark:bg-[#1E1F20] overflow-hidden">
                      <div className="h-full rounded-full bg-[#1A73E8] dark:bg-[#8AB4F8]" style={{ width: `${Math.max(2, util)}%` }} />
                    </div>
                    <p className="mt-2 text-[11px] text-[#5F6368] dark:text-[#9AA0A6] font-mono">
                      Expires: {lc.end_date ? formatReadableDate(lc.end_date) : '—'} {lc.auto_renew ? '· Auto-Renew' : ''}
                    </p>
                  </div>
                );
              })}
              {activeConfigs.length === 0 && (
                <p className="text-xs text-[#5F6368]">No active licenseConfigs found.</p>
              )}
            </div>
          </div>

          {/* Active Apps Fleet (+ Connector Health) */}
          <div className={`grid grid-cols-1 ${connectors.length > 0 ? 'lg:grid-cols-2' : ''} gap-4`}>
            <div className="g-card p-5">
              <div className="flex items-center gap-2.5 mb-3.5">
                <span className="h-8 w-8 rounded-xl bg-[#E8F0FE] dark:bg-[#1A2F4B] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center shrink-0">
                  <AppWindow className="w-4 h-4" />
                </span>
                <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                  Active Gemini Enterprise Apps ({apps.length})
                </h3>
              </div>
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {apps.map((a) => (
                  <div
                    key={`${a.project_id}-${a.location}-${a.engine_id}`}
                    className="rounded-xl border border-[#EEF3F8] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#282A2C]/60 p-3.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                        {a.display_name}
                      </p>
                      <p className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate">
                        {a.project_id} · {a.location}
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-mono text-xs">
                      <p className="font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">{formatNumber(a.requests)} req</p>
                      <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">{formatCompact(a.total_tokens)} tok</p>
                    </div>
                  </div>
                ))}
                {apps.length === 0 && (
                  <p className="text-xs text-[#5F6368] py-4 text-center">No active apps in this period.</p>
                )}
              </div>
            </div>

            {connectors.length > 0 && (
              <div className="g-card p-5">
                <div className="flex items-center gap-2.5 mb-3.5">
                  <span className="h-8 w-8 rounded-xl bg-[#FEF7E0] dark:bg-[#33270A] text-[#E37400] dark:text-[#FDD663] flex items-center justify-center shrink-0">
                    <PlugZap className="w-4 h-4" />
                  </span>
                  <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                    Data Connector Tool Health ({connectors.length})
                  </h3>
                </div>
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {connectors.map((c, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#EEF3F8] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#282A2C]/60 p-3.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {c.errors > 0 ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-[#E37400] dark:text-[#FDD663] shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#188038] dark:text-[#81C995] shrink-0" />
                          )}
                          <span className="text-xs font-bold text-[#1F1F1F] dark:text-[#E3E3E3] uppercase">
                            {c.connector_type}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate mt-0.5">
                          {c.tool_name} · {c.project_id}
                        </p>
                      </div>
                      <div className="text-right shrink-0 font-mono text-xs">
                        <p className="font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">{formatNumber(c.calls)} calls</p>
                        <p className={c.errors > 0 ? 'text-[#D93025] dark:text-[#F28B82] text-[11px]' : 'text-[#137333] dark:text-[#81C995] text-[11px]'}>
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
