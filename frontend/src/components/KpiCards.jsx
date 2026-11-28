import React from 'react';
import { Gauge, Users, Cpu, DollarSign } from 'lucide-react';
import MetricTooltip from './MetricTooltip';
import { formatCompact, formatCurrency, formatNumber, formatPct } from '../utils/formatters';

export default function KpiCards({ kpis, onJumpTab }) {
  if (!kpis) return null;

  const pctRem = Number(kpis.org_wtu_pct_remaining ?? 100);
  const pctUsed = Math.max(0, Math.min(100, 100 - pctRem));
  const poolBarColor =
    pctRem < 15
      ? 'bg-[#D93025] dark:bg-[#F28B82]'
      : pctRem < 35
      ? 'bg-[#F9AB00] dark:bg-[#FDD663]'
      : 'bg-gradient-to-r from-[#1A73E8] to-[#34A853]';
  const poolBadgeCls =
    pctRem < 15
      ? 'bg-[#FCE8E6] text-[#C5221F] dark:bg-[#3B1816] dark:text-[#F28B82]'
      : pctRem < 35
      ? 'bg-[#FEF7E0] text-[#B06000] dark:bg-[#33270A] dark:text-[#FDD663]'
      : 'bg-[#E6F4EA] text-[#137333] dark:bg-[#0D2818] dark:text-[#81C995]';

  const hasBilling = Number(kpis.billing_net_usd || 0) > 0;
  const inactiveSeats = Number(kpis.inactive_seats ?? kpis.dormant_seats ?? 0);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* Hero 1: Org Token / WTU Pool Remaining */}
      <div
        onClick={() => onJumpTab?.('quotas')}
        className="g-card g-card-interactive cursor-pointer p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-xl bg-[#E8F0FE] dark:bg-[#1A2F4B] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center shrink-0">
              <Gauge className="w-4 h-4" />
            </span>
            <span className="text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
              Org Token Pool Left (Weekly)
            </span>
          </div>
          <MetricTooltip
            title="Org-Level Weekly WTU Pool Remaining"
            formula="Remaining = Effective Weekly WTU Pool - 7d Burn"
            note="Pooled Weighted Token Units across your Gemini Enterprise projects minus 7-day org consumption."
          />
        </div>
        <div className="mt-4 flex items-baseline justify-between gap-2">
          <p className="font-mono text-[30px] leading-none font-bold tracking-tight text-[#1F1F1F] dark:text-[#E3E3E3] tabular-nums">
            {kpis.org_wtu_pool_limit > 0 ? formatCompact(kpis.org_wtu_pool_remaining) : '—'}
          </p>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold font-mono ${poolBadgeCls}`}>
            {formatPct(pctRem, 1)} left
          </span>
        </div>
        <div className="mt-3.5">
          <div className="h-2 w-full rounded-full bg-[#E8EEF5] dark:bg-[#282A2C] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${poolBarColor}`}
              style={{ width: `${Math.max(2, 100 - pctUsed)}%` }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#5F6368] dark:text-[#9AA0A6] font-mono">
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
        className="g-card g-card-interactive cursor-pointer p-5 flex flex-col justify-between"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-xl bg-[#E6F4EA] dark:bg-[#0D2818] text-[#188038] dark:text-[#81C995] flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
            <span className="text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
              Active Users & Seat Pool
            </span>
          </div>
          <MetricTooltip
            title="Active Users & Licensed Seats"
            formula="Seat Util % = Assigned Seats / Active Purchased Seats"
            note="Combines active telemetry principals with live Discovery Engine userLicenses across your organization."
          />
        </div>
        <div className="mt-4 flex items-baseline justify-between gap-2">
          <p className="font-mono text-[30px] leading-none font-bold tracking-tight text-[#1F1F1F] dark:text-[#E3E3E3] tabular-nums">
            {formatNumber(kpis.active_users)}
          </p>
          <span className="rounded-full bg-[#E8F0FE] dark:bg-[#1A2F4B] text-[#1967D2] dark:text-[#8AB4F8] px-2.5 py-0.5 text-[11px] font-semibold font-mono">
            {formatNumber(kpis.licensed_seats_assigned)}/{formatNumber(kpis.licensed_seats_total)} seats
          </span>
        </div>
        <div className="mt-4 pt-3 border-t border-[#EEF3F8] dark:border-[#282A2C] flex items-center justify-between text-[11px] text-[#5F6368] dark:text-[#9AA0A6] font-mono">
          <span>
            DAU {kpis.dau} · WAU {kpis.wau} · MAU {kpis.mau}
          </span>
          <span className="font-semibold text-[#B06000] dark:text-[#FDD663]">
            {inactiveSeats > 0 ? `${inactiveSeats} inactive` : `${kpis.licensed_seats_available} open`}
          </span>
        </div>
      </div>

      {/* Hero 3: Total Tokens & Prompt Cache ROI */}
      <div className="g-card p-5 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-xl bg-[#F3E8FD] dark:bg-[#2E1F3F] text-[#9334E6] dark:text-[#C58AF9] flex items-center justify-center shrink-0">
              <Cpu className="w-4 h-4" />
            </span>
            <span className="text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
              Tokens & Requests
            </span>
          </div>
          <MetricTooltip
            title="Token Consumption & Context Cache Savings"
            formula="Cache Hit % = Cached Input Tokens / Total Input Tokens"
            note="Measured from Discovery Engine gen_ai inference operations (input, cache_read, output, and reasoning tokens)."
          />
        </div>
        <div className="mt-4 flex items-baseline justify-between gap-2">
          <p className="font-mono text-[30px] leading-none font-bold tracking-tight text-[#1F1F1F] dark:text-[#E3E3E3] tabular-nums">
            {formatCompact(kpis.total_tokens)}
          </p>
          <span className="rounded-full bg-[#E6F4EA] dark:bg-[#0D2818] text-[#137333] dark:text-[#81C995] px-2.5 py-0.5 text-[11px] font-semibold font-mono">
            {formatPct(kpis.cache_hit_pct)} cached
          </span>
        </div>
        <div className="mt-4 pt-3 border-t border-[#EEF3F8] dark:border-[#282A2C] flex items-center justify-between text-[11px] text-[#5F6368] dark:text-[#9AA0A6] font-mono">
          <span>
            {formatNumber(kpis.total_requests)} req · {formatNumber(kpis.total_conversations)} sessions
          </span>
          <span className="font-semibold text-[#137333] dark:text-[#81C995]">
            {formatCurrency(kpis.cache_savings_usd)} saved
          </span>
        </div>
      </div>

      {/* Hero 4: Cloud Billing & FinOps Valuation */}
      <div
        onClick={() => onJumpTab?.('finops')}
        className="g-card g-card-interactive cursor-pointer p-5 flex flex-col justify-between"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-xl bg-[#FEF7E0] dark:bg-[#33270A] text-[#E37400] dark:text-[#FDD663] flex items-center justify-center shrink-0">
              <DollarSign className="w-4 h-4" />
            </span>
            <span className="text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
              {hasBilling ? 'Actual GCP Net Spend' : 'Est. API Token Value'}
            </span>
          </div>
          <MetricTooltip
            title="Gemini Enterprise FinOps Spend"
            formula="Net Spend = Subscriptions + Data Index + Overages + Credits"
            note="Pulled directly from your BigQuery Cloud Billing export when linked."
          />
        </div>
        <div className="mt-4 flex items-baseline justify-between gap-2">
          <p className="font-mono text-[30px] leading-none font-bold tracking-tight text-[#1F1F1F] dark:text-[#E3E3E3] tabular-nums">
            {formatCurrency(hasBilling ? kpis.billing_net_usd : kpis.est_cost_usd)}
          </p>
          <span className="rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] text-[#444746] dark:text-[#C4C7C5] px-2.5 py-0.5 text-[11px] font-semibold font-mono">
            {formatCurrency(kpis.cost_per_active_user)}/user
          </span>
        </div>
        <div className="mt-4 pt-3 border-t border-[#EEF3F8] dark:border-[#282A2C] flex items-center justify-between text-[11px] text-[#5F6368] dark:text-[#9AA0A6] font-mono">
          <span>API eq: {formatCurrency(kpis.est_cost_usd)}</span>
          <span>{formatCompact(kpis.tokens_per_active_user)} tok/user</span>
        </div>
      </div>
    </div>
  );
}
