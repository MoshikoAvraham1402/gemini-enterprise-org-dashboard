import React from 'react';
import { Gauge, Users, Cpu, DollarSign } from 'lucide-react';
import MetricTooltip from './MetricTooltip';
import { formatCompact, formatCurrency, formatNumber, formatPct } from '../utils/formatters';

export default function KpiCards({ kpis, onJumpTab }) {
  if (!kpis) return null;

  const pctRem = Number(kpis.org_wtu_pct_remaining ?? 100);
  const pctUsed = Math.max(0, Math.min(100, 100 - pctRem));
  const poolBarColor =
    pctRem < 15 ? 'bg-rose-500' : pctRem < 35 ? 'bg-amber-500' : 'bg-emerald-500';
  const poolBadgeCls =
    pctRem < 15
      ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
      : pctRem < 35
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400';

  const hasBilling = Number(kpis.billing_net_usd || 0) > 0;
  const inactiveSeats = Number(kpis.inactive_seats ?? kpis.dormant_seats ?? 0);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* Hero 1: Org Token / WTU Pool Remaining */}
      <div
        onClick={() => onJumpTab?.('quotas')}
        className="group cursor-pointer rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-5 shadow-sm hover:border-blue-500/50 transition-all"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <Gauge className="w-4 h-4 text-blue-500" />
            <span>Org Token Pool Left (Weekly)</span>
          </div>
          <MetricTooltip
            title="Org-Level Weekly WTU Pool Remaining"
            formula="Remaining = Effective Weekly WTU Pool - 7d Burn"
            note="Pooled Weighted Token Units across your Gemini Enterprise projects minus 7-day org consumption."
          />
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <p className="font-mono text-3xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 tabular-nums">
            {kpis.org_wtu_pool_limit > 0 ? formatCompact(kpis.org_wtu_pool_remaining) : '—'}
          </p>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold font-mono ${poolBadgeCls}`}>
            {formatPct(pctRem, 1)} left
          </span>
        </div>
        <div className="mt-3">
          <div className="h-2 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${poolBarColor}`}
              style={{ width: `${Math.max(2, 100 - pctUsed)}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
            <span>
              7d: {formatCompact(kpis.org_wtu_pool_used)} · Period: {formatCompact(kpis.total_wtu_period)}
            </span>
            <span>Pool: {formatCompact(kpis.org_wtu_pool_limit)}</span>
          </div>
        </div>
      </div>

      {/* Hero 2: Active Users & Seat Pool */}
      <div
        onClick={() => onJumpTab?.('users')}
        className="group cursor-pointer rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-5 shadow-sm hover:border-blue-500/50 transition-all"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <Users className="w-4 h-4 text-emerald-500" />
            <span>Active Users & Seat Pool</span>
          </div>
          <MetricTooltip
            title="Active Users & Licensed Seats"
            formula="Seat Util % = Assigned Seats / Active Purchased Seats"
            note="Combines active telemetry principals with live Discovery Engine userLicenses across your organization."
          />
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <p className="font-mono text-3xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 tabular-nums">
            {formatNumber(kpis.active_users)}
          </p>
          <span className="rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 px-2 py-0.5 text-[11px] font-semibold font-mono">
            {formatNumber(kpis.licensed_seats_assigned)}/{formatNumber(kpis.licensed_seats_total)} seats
          </span>
        </div>
        <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
          <span>
            DAU {kpis.dau} · WAU {kpis.wau} · MAU {kpis.mau}
          </span>
          <span className="text-amber-600 dark:text-amber-400">
            {inactiveSeats > 0 ? `${inactiveSeats} inactive` : `${kpis.licensed_seats_available} open`}
          </span>
        </div>
      </div>

      {/* Hero 3: Total Tokens & Prompt Cache ROI */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <Cpu className="w-4 h-4 text-violet-500" />
            <span>Tokens & Requests</span>
          </div>
          <MetricTooltip
            title="Token Consumption & Context Cache Savings"
            formula="Cache Hit % = Cached Input Tokens / Total Input Tokens"
            note="Measured from Discovery Engine gen_ai inference operations (input, cache_read, output, and reasoning tokens)."
          />
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <p className="font-mono text-3xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 tabular-nums">
            {formatCompact(kpis.total_tokens)}
          </p>
          <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[11px] font-semibold font-mono">
            {formatPct(kpis.cache_hit_pct)} cached
          </span>
        </div>
        <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
          <span>{formatNumber(kpis.total_requests)} req · {formatNumber(kpis.total_conversations)} sessions</span>
          <span className="text-emerald-600 dark:text-emerald-400">
            {formatCurrency(kpis.cache_savings_usd)} saved
          </span>
        </div>
      </div>

      {/* Hero 4: Cloud Billing & FinOps Valuation */}
      <div
        onClick={() => onJumpTab?.('finops')}
        className="group cursor-pointer rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-5 shadow-sm hover:border-blue-500/50 transition-all"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <DollarSign className="w-4 h-4 text-amber-500" />
            <span>{hasBilling ? 'Actual GCP Net Spend' : 'Est. API Token Value'}</span>
          </div>
          <MetricTooltip
            title="Gemini Enterprise FinOps Spend"
            formula="Net Spend = Subscriptions + Data Index + Overages + Credits"
            note="Pulled directly from your BigQuery Cloud Billing export when linked."
          />
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <p className="font-mono text-3xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 tabular-nums">
            {formatCurrency(hasBilling ? kpis.billing_net_usd : kpis.est_cost_usd)}
          </p>
          <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 px-2 py-0.5 text-[11px] font-semibold font-mono">
            {formatCurrency(kpis.cost_per_active_user)}/user
          </span>
        </div>
        <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
          <span>API eq: {formatCurrency(kpis.est_cost_usd)}</span>
          <span>{formatCompact(kpis.tokens_per_active_user)} tok/user</span>
        </div>
      </div>
    </div>
  );
}
