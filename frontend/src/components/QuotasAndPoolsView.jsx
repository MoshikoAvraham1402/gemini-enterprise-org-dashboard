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
      ? 'bg-[#D93025] dark:bg-[#F28B82]'
      : pool.status === 'warning'
      ? 'bg-[#F9AB00] dark:bg-[#FDD663]'
      : 'bg-[#34A853] dark:bg-[#81C995]';
  const badgeCls =
    pool.status === 'critical'
      ? 'bg-[#FCE8E6] text-[#C5221F] dark:bg-[#3B1816] dark:text-[#F28B82]'
      : pool.status === 'warning'
      ? 'bg-[#FEF7E0] text-[#B06000] dark:bg-[#33270A] dark:text-[#FDD663]'
      : 'bg-[#E6F4EA] text-[#137333] dark:bg-[#0D2818] dark:text-[#81C995]';

  return (
    <div className="g-card p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="rounded-full bg-[#E8F0FE] dark:bg-[#1A2F4B] text-[#1967D2] dark:text-[#8AB4F8] px-2 py-0.5 text-[10px] font-mono font-semibold uppercase">
                {pool.project_id}
              </span>
              <span className="rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] text-[#444746] dark:text-[#C4C7C5] px-2 py-0.5 text-[10px] font-mono uppercase">
                {pool.location}
              </span>
              <span className="rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] text-[#5F6368] dark:text-[#9AA0A6] px-2 py-0.5 text-[10px] font-mono">
                {pool.window === '7d' ? 'Weekly' : 'Daily'}
              </span>
            </div>
            <h4 className="mt-2.5 text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3] leading-snug">
              {pool.label}
            </h4>
          </div>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold font-mono shrink-0 ${badgeCls}`}>
            {formatPct(pctRem, 1)} left
          </span>
        </div>

        <p className="mt-1.5 text-xs text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
          {pool.description}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-[#F8FAFD] dark:bg-[#282A2C]/70 border border-[#EEF3F8] dark:border-[#333537] p-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] truncate">Remaining</p>
            <p className="font-mono text-sm sm:text-base font-bold text-[#137333] dark:text-[#81C995] truncate">
              {formatCompact(pool.remaining)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] truncate">Consumed</p>
            <p className="font-mono text-sm sm:text-base font-bold text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
              {formatCompact(pool.used)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] truncate">Org Limit</p>
            <p className="font-mono text-sm sm:text-base font-bold text-[#444746] dark:text-[#C4C7C5] truncate">
              {formatCompact(pool.effective_limit)}
            </p>
          </div>
        </div>

        <div className="mt-3.5">
          <div className="h-2.5 w-full rounded-full bg-[#E8EEF5] dark:bg-[#282A2C] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{ width: `${Math.max(2, pctRem)}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
            <span className="truncate">{formatPct(pctUsed, 2)} used · {pool.unit_label}</span>
            {pool.exceeded_count > 0 ? (
              <span className="text-[#D93025] dark:text-[#F28B82] font-semibold shrink-0">{pool.exceeded_count} throttled</span>
            ) : (
              <span className="text-[#137333] dark:text-[#81C995] font-semibold shrink-0">0 throttles</span>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-[#EEF3F8] dark:border-[#282A2C] flex items-center justify-between gap-2 text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
        <span className="truncate">
          User cap:{' '}
          <strong className="font-mono text-[#1F1F1F] dark:text-[#E3E3E3]">
            {pool.per_user_limit > 0 ? formatCompact(pool.per_user_limit) : 'Pooled'}
          </strong>
        </span>
        <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] shrink-0">
          {pool.usage_source === 'cloud_monitoring' ? 'Live Monitoring' : 'Telemetry Burn'}
        </span>
      </div>
    </div>
  );
}

export default function QuotasAndPoolsView({ quotas, darkMode = false }) {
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

  const axisColor = darkMode ? '#9AA0A6' : '#5F6368';
  const gridLine = darkMode ? 'rgba(60,64,67,0.6)' : 'rgba(218,220,224,0.85)';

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
        backgroundColor: darkMode ? '#282A2C' : '#FFFFFF',
        borderColor: darkMode ? '#3C4043' : '#DDE3EA',
        borderRadius: 12,
        textStyle: { color: darkMode ? '#E3E3E3' : '#1F1F1F', fontSize: 12 },
        extraCssText: 'box-shadow: 0 4px 16px rgba(60,64,67,0.16);',
        confine: true,
      },
      legend: {
        top: 0,
        right: isMobile ? 'center' : 0,
        icon: 'roundRect',
        itemWidth: 11,
        itemHeight: 11,
        textStyle: { color: axisColor, fontSize: isMobile ? 10 : 11 },
      },
      grid: {
        left: isMobile ? 8 : 250,
        right: isMobile ? 14 : 24,
        top: 36,
        bottom: 24,
        containLabel: isMobile,
      },
      xAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, formatter: (v) => formatCompact(v), hideOverlap: true },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: gridLine } },
        axisLabel: {
          color: axisColor,
          fontSize: isMobile ? 10 : 11,
          width: isMobile ? 115 : 235,
          overflow: 'truncate',
        },
      },
      series: [
        {
          name: 'Used (WTUs)',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 26,
          itemStyle: { color: '#4285F4' },
          data: wtuPools.map((p) => Number(p.used || 0)),
        },
        {
          name: 'Remaining (WTUs)',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 26,
          itemStyle: { color: '#34A853', borderRadius: [0, 6, 6, 0] },
          data: wtuPools.map((p) => Number(p.remaining || 0)),
        },
      ],
    };
  }, [wtuPools, darkMode, isMobile]);

  return (
    <div className="space-y-6">
      {/* Org-Level Pooled Token Summary Banner */}
      <div className="g-card p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="rounded-2xl bg-[#E8F0FE] dark:bg-[#1A2F4B] p-3 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0">
              <Gauge className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-[#1F1F1F] dark:text-[#E3E3E3] leading-snug">
                  Org-Level Gemini Enterprise Token & WTU Capacity
                </h2>
                <MetricTooltip
                  title="How Gemini Enterprise Pooled Quotas Work"
                  formula="Org Pool = Sum(Regional Active Seat Multipliers) · WTU = UncachedIn + 0.1*CachedIn + 4*(Out+Reasoning)"
                  note="Gemini Enterprise pools Weighted Token Units (WTUs) and feature allowances across all users per project & region. Limits are fetched live from Google Cloud Service Usage consumerQuotaMetrics."
                  align="left"
                />
              </div>
              <p className="mt-1 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                Real-time effective pooled limits from <span className="font-mono">discoveryengine.googleapis.com</span> minus active window consumption.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-4 sm:gap-6 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#EEF3F8] dark:border-[#282A2C]">
            <div className="sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">Weekly WTUs Left</p>
              <p className="font-mono text-2xl font-extrabold text-[#137333] dark:text-[#81C995]">
                {formatCompact(quotas?.org_weekly_wtu_remaining || 0)}
              </p>
              <p className="text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                of {formatCompact(quotas?.org_weekly_wtu_limit || 0)} ({formatPct(quotas?.org_weekly_wtu_pct_remaining ?? 100, 1)})
              </p>
            </div>
            <div className="hidden sm:block h-10 w-px bg-[#DDE3EA] dark:bg-[#333537]" />
            <div className="sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">Per-User Weekly Cap</p>
              <p className="font-mono text-2xl font-extrabold text-[#1F1F1F] dark:text-[#E3E3E3]">
                {formatCompact(quotas?.per_user_weekly_wtu_cap || 0)}
              </p>
              <p className="text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                {quotas?.days_to_exhaustion ? `~${quotas.days_to_exhaustion}d runway` : 'Abundant headroom'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Full-Width Remaining vs Used Comparison */}
      {wtuPools.length > 0 && (
        <div className="g-card p-5 sm:p-6">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0" />
            <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
              Token / WTU Pool Capacity vs. Consumption by Project & Region
            </h3>
          </div>
          <EChartBox
            option={wtuChartOption}
            style={{ height: Math.max(220, wtuPools.length * (isMobile ? 38 : 46) + 60), width: '100%' }}
            notMerge
          />
        </div>
      )}

      {/* WTU / Token Pools Cards */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <CheckCircle2 className="w-4 h-4 text-[#188038] dark:text-[#81C995] shrink-0" />
          <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
            Weighted Token Unit (WTU) & Token Pools ({wtuPools.length})
          </h3>
        </div>
        {wtuPools.length === 0 ? (
          <div className="g-card p-6 text-xs text-[#5F6368]">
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
          <Sliders className="w-4 h-4 text-[#9334E6] dark:text-[#C58AF9] shrink-0" />
          <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
            Feature Allowances ({featurePools.length})
          </h3>
        </div>
        {featurePools.length === 0 ? (
          <div className="g-card p-6 text-xs text-[#5F6368]">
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
