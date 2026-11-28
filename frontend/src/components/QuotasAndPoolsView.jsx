import React, { useMemo, useState, useEffect } from 'react';
import EChartBox from './EChartBox';
import { Gauge, CheckCircle2, Sparkles, Sliders } from 'lucide-react';
import MetricTooltip from './MetricTooltip';
import { formatCompact, formatPct } from '../utils/formatters';

function PoolCard({ pool }) {
  const pctRem = Number(pool.pct_remaining ?? 100);
  const pctUsed = Number(pool.pct_used ?? 0);
  const barColor =
    pool.status === 'critical'
      ? 'bg-rose-500'
      : pool.status === 'warning'
      ? 'bg-amber-500'
      : 'bg-emerald-500';
  const badgeCls =
    pool.status === 'critical'
      ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
      : pool.status === 'warning'
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400';

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="rounded bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase">
                {pool.project_id}
              </span>
              <span className="rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 px-1.5 py-0.5 text-[10px] font-mono uppercase">
                {pool.location}
              </span>
              <span className="rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 px-1.5 py-0.5 text-[10px] font-mono">
                {pool.window === '7d' ? 'Weekly' : 'Daily'}
              </span>
            </div>
            <h4 className="mt-2 text-sm font-bold text-zinc-950 dark:text-zinc-50 leading-snug">
              {pool.label}
            </h4>
          </div>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold font-mono shrink-0 ${badgeCls}`}>
            {formatPct(pctRem, 1)} left
          </span>
        </div>

        <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
          {pool.description}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-100 dark:border-zinc-800/80 p-2.5 sm:p-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">Remaining</p>
            <p className="font-mono text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400 truncate">
              {formatCompact(pool.remaining)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">Consumed</p>
            <p className="font-mono text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
              {formatCompact(pool.used)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">Org Limit</p>
            <p className="font-mono text-sm sm:text-base font-bold text-zinc-700 dark:text-zinc-300 truncate">
              {formatCompact(pool.effective_limit)}
            </p>
          </div>
        </div>

        <div className="mt-3">
          <div className="h-2.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{ width: `${Math.max(2, pctRem)}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            <span className="truncate">{formatPct(pctUsed, 2)} used · {pool.unit_label}</span>
            {pool.exceeded_count > 0 ? (
              <span className="text-rose-500 font-semibold shrink-0">{pool.exceeded_count} throttled</span>
            ) : (
              <span className="text-emerald-600 dark:text-emerald-400 shrink-0">0 throttles</span>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
        <span className="truncate">
          User cap:{' '}
          <strong className="font-mono text-zinc-800 dark:text-zinc-200">
            {pool.per_user_limit > 0 ? formatCompact(pool.per_user_limit) : 'Pooled'}
          </strong>
        </span>
        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 shrink-0">
          {pool.usage_source === 'cloud_monitoring' ? 'Live Monitoring' : 'Telemetry Burn'}
        </span>
      </div>
    </div>
  );
}

export default function QuotasAndPoolsView({ quotas, darkMode = true }) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const wtuPools = quotas?.wtu_pools || [];
  const featurePools = quotas?.feature_pools || [];

  const axisColor = darkMode ? '#a1a1aa' : '#52525b';
  const gridLine = darkMode ? 'rgba(63,63,70,0.45)' : 'rgba(228,228,231,0.9)';

  const wtuChartOption = useMemo(() => {
    const shortTitle = (label) =>
      label
        .replace(' (Enterprise Plus)', '')
        .replace(' (Enterprise Standard)', ' (Std)')
        .replace(' WTU Pool', '');
    const labels = wtuPools.map((p) =>
      isMobile
        ? `${p.location} · ${shortTitle(p.label)}`
        : `${p.project_id} (${p.location}) · ${shortTitle(p.label)}`
    );
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: darkMode ? 'rgba(12,12,15,0.96)' : 'rgba(255,255,255,0.96)',
        borderColor: darkMode ? '#27272a' : '#e4e4e7',
        textStyle: { color: darkMode ? '#fafafa' : '#09090b', fontSize: 12 },
        confine: true,
      },
      legend: {
        top: 0,
        right: isMobile ? 'center' : 0,
        textStyle: { color: axisColor, fontSize: isMobile ? 10 : 11 },
      },
      grid: {
        left: isMobile ? 8 : 240,
        right: isMobile ? 14 : 24,
        top: 34,
        bottom: 24,
        containLabel: isMobile,
      },
      xAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, formatter: (v) => formatCompact(v), hideOverlap: true },
        splitLine: { lineStyle: { color: gridLine } },
      },
      yAxis: {
        type: 'category',
        data: labels,
        axisLabel: {
          color: axisColor,
          fontSize: isMobile ? 10 : 11,
          width: isMobile ? 115 : 225,
          overflow: 'truncate',
        },
      },
      series: [
        {
          name: 'Used (WTUs)',
          type: 'bar',
          stack: 'total',
          itemStyle: { color: '#3b82f6' },
          data: wtuPools.map((p) => Number(p.used || 0)),
        },
        {
          name: 'Remaining (WTUs)',
          type: 'bar',
          stack: 'total',
          itemStyle: { color: '#10b981', borderRadius: [0, 4, 4, 0] },
          data: wtuPools.map((p) => Number(p.remaining || 0)),
        },
      ],
    };
  }, [wtuPools, darkMode, isMobile]);

  return (
    <div className="space-y-6">
      {/* Org-Level Pooled Token Summary Banner */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-blue-500/10 p-2.5 text-blue-500 shrink-0">
              <Gauge className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-zinc-950 dark:text-zinc-50 leading-snug">
                  Org-Level Gemini Enterprise Token & WTU Capacity
                </h2>
                <MetricTooltip
                  title="How Gemini Enterprise Pooled Quotas Work"
                  formula="Org Pool = Sum(Regional Active Seat Multipliers) · WTU = UncachedIn + 0.1*CachedIn + 4*(Out+Reasoning)"
                  note="Gemini Enterprise pools Weighted Token Units (WTUs) and feature allowances across all users per project & region. Limits are fetched live from Google Cloud Service Usage consumerQuotaMetrics."
                  align="left"
                />
              </div>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Real-time effective pooled limits from <span className="font-mono">discoveryengine.googleapis.com</span> minus active window consumption.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-4 sm:gap-6 pt-3 lg:pt-0 border-t lg:border-t-0 border-zinc-100 dark:border-zinc-800">
            <div className="sm:text-right">
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">Weekly WTUs Left</p>
              <p className="font-mono text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                {formatCompact(quotas?.org_weekly_wtu_remaining || 0)}
              </p>
              <p className="text-[11px] font-mono text-zinc-500">
                of {formatCompact(quotas?.org_weekly_wtu_limit || 0)} ({formatPct(quotas?.org_weekly_wtu_pct_remaining ?? 100, 1)})
              </p>
            </div>
            <div className="hidden sm:block h-10 w-px bg-zinc-200 dark:bg-zinc-800" />
            <div className="sm:text-right">
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">Per-User Weekly Cap</p>
              <p className="font-mono text-xl sm:text-2xl font-extrabold text-zinc-950 dark:text-zinc-50">
                {formatCompact(quotas?.per_user_weekly_wtu_cap || 0)}
              </p>
              <p className="text-[11px] font-mono text-zinc-500">
                {quotas?.days_to_exhaustion ? `~${quotas.days_to_exhaustion}d runway` : 'Abundant headroom'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ECharts Full-Width Remaining vs Used Comparison */}
      {wtuPools.length > 0 && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-blue-500 shrink-0" />
            <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
              Token / WTU Pool Capacity vs. Consumption by Project & Region
            </h3>
          </div>
          <EChartBox
            option={wtuChartOption}
            style={{ height: Math.max(220, wtuPools.length * (isMobile ? 34 : 42) + 60), width: '100%' }}
            notMerge
          />
        </div>
      )}

      {/* WTU / Token Pools Cards */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
            Weighted Token Unit (WTU) & Token Pools ({wtuPools.length})
          </h3>
        </div>
        {wtuPools.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-6 text-xs text-zinc-500">
            No active WTU quota pools discovered for the current project/location filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {wtuPools.map((pool) => (
              <PoolCard key={`${pool.project_id}-${pool.location}-${pool.key}`} pool={pool} />
            ))}
          </div>
        )}
      </div>

      {/* Feature Pools Cards */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <Sliders className="w-4 h-4 text-violet-500 shrink-0" />
          <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
            Feature Allowances ({featurePools.length})
          </h3>
        </div>
        {featurePools.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-6 text-xs text-zinc-500">
            No regional feature quota pools found for the selected filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {featurePools.map((pool) => (
              <PoolCard key={`${pool.project_id}-${pool.location}-${pool.key}`} pool={pool} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
