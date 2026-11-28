import React, { useState, useMemo, useEffect } from 'react';
import EChartBox from './EChartBox';
import { BarChart3, Layers } from 'lucide-react';
import { formatCompact, formatNumber, formatReadableDate } from '../utils/formatters';

const LENSES = [
  { id: 'tokens', label: 'Tokens', fullLabel: 'Tokens Breakdown' },
  { id: 'wtu', label: 'WTU', fullLabel: 'WTU Burn' },
  { id: 'requests', label: 'Requests', fullLabel: 'Requests & Users' },
  { id: 'cost', label: 'Savings', fullLabel: 'Value & Cache Savings' },
];

export default function ChartsSection({
  dailyTrend = [],
  models = [],
  apps = [],
  darkMode = true,
  onCrossFilter,
}) {
  const [lens, setLens] = useState('tokens');
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const axisColor = darkMode ? '#a1a1aa' : '#52525b';
  const gridLine = darkMode ? 'rgba(63,63,70,0.45)' : 'rgba(228,228,231,0.9)';
  const tooltipStyle = {
    backgroundColor: darkMode ? 'rgba(12,12,15,0.96)' : 'rgba(255,255,255,0.96)',
    borderColor: darkMode ? '#27272a' : '#e4e4e7',
    textStyle: { color: darkMode ? '#fafafa' : '#09090b', fontSize: 12 },
    confine: true,
  };

  const trendOption = useMemo(() => {
    const dates = dailyTrend.map((d) => formatReadableDate(d.day));
    let series = [];
    let yAxis = [
      {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, formatter: (v) => formatCompact(v) },
        splitLine: { lineStyle: { color: gridLine } },
      },
    ];

    if (lens === 'tokens') {
      series = [
        {
          name: 'Uncached Input',
          type: 'bar',
          stack: 'tok',
          itemStyle: { color: '#3b82f6' },
          data: dailyTrend.map((d) => Math.max(0, Number(d.input_tokens || 0) - Number(d.cached_tokens || 0))),
        },
        {
          name: 'Cached Input',
          type: 'bar',
          stack: 'tok',
          itemStyle: { color: '#10b981' },
          data: dailyTrend.map((d) => Number(d.cached_tokens || 0)),
        },
        {
          name: 'Output',
          type: 'bar',
          stack: 'tok',
          itemStyle: { color: '#8b5cf6' },
          data: dailyTrend.map((d) => Number(d.output_tokens || 0)),
        },
        {
          name: 'Reasoning',
          type: 'bar',
          stack: 'tok',
          itemStyle: { color: '#f59e0b', borderRadius: [3, 3, 0, 0] },
          data: dailyTrend.map((d) => Number(d.thinking_tokens || 0)),
        },
      ];
    } else if (lens === 'wtu') {
      series = [
        {
          name: 'WTU Burn',
          type: 'line',
          smooth: true,
          symbol: 'circle',
          symbolSize: 6,
          lineStyle: { width: 2.5, color: '#2563eb' },
          itemStyle: { color: '#2563eb' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(37,99,235,0.32)' },
                { offset: 1, color: 'rgba(37,99,235,0.02)' },
              ],
            },
          },
          data: dailyTrend.map((d) => Number(d.wtu_burn || 0)),
        },
      ];
    } else if (lens === 'requests') {
      yAxis = [
        {
          type: 'value',
          name: isMobile ? '' : 'Requests',
          nameTextStyle: { color: axisColor, fontSize: 11 },
          axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11 },
          splitLine: { lineStyle: { color: gridLine } },
        },
        {
          type: 'value',
          name: isMobile ? '' : 'Users',
          nameTextStyle: { color: axisColor, fontSize: 11 },
          axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11 },
          splitLine: { show: false },
        },
      ];
      series = [
        {
          name: 'Requests',
          type: 'bar',
          itemStyle: { color: '#3b82f6', borderRadius: [4, 4, 0, 0] },
          data: dailyTrend.map((d) => Number(d.requests || 0)),
        },
        {
          name: 'Active Users',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          lineStyle: { width: 2.5, color: '#10b981' },
          itemStyle: { color: '#10b981' },
          data: dailyTrend.map((d) => Number(d.active_users || 0)),
        },
      ];
    } else {
      yAxis = [
        {
          type: 'value',
          axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, formatter: (v) => `$${v}` },
          splitLine: { lineStyle: { color: gridLine } },
        },
      ];
      series = [
        {
          name: 'API-Eq Value ($)',
          type: 'bar',
          itemStyle: { color: '#6366f1', borderRadius: [4, 4, 0, 0] },
          data: dailyTrend.map((d) => Number(d.est_cost_usd || 0)),
        },
        {
          name: 'Cache Savings ($)',
          type: 'bar',
          itemStyle: { color: '#10b981', borderRadius: [4, 4, 0, 0] },
          data: dailyTrend.map((d) => Number(d.cache_savings_usd || 0)),
        },
      ];
    }

    return {
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis', ...tooltipStyle },
      legend: isMobile
        ? {
            type: 'scroll',
            bottom: 0,
            left: 'center',
            textStyle: { color: axisColor, fontSize: 10 },
          }
        : {
            top: 0,
            right: 0,
            textStyle: { color: axisColor, fontSize: 11 },
          },
      grid: {
        left: isMobile ? 42 : 56,
        right: lens === 'requests' ? (isMobile ? 28 : 48) : (isMobile ? 10 : 20),
        top: isMobile ? 16 : 38,
        bottom: isMobile ? 46 : 32,
      },
      xAxis: {
        type: 'category',
        data: dates,
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, hideOverlap: true },
        axisLine: { lineStyle: { color: gridLine } },
      },
      yAxis,
      series,
    };
  }, [dailyTrend, lens, darkMode, isMobile]);

  const totalModelTokens = Math.max(1, models.reduce((s, m) => s + Number(m.total_tokens || m.requests || 0), 0));
  const totalAppReqs = Math.max(1, apps.reduce((s, a) => s + Number(a.requests || 0), 0));

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Full-Width Daily Trend */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-start gap-2 min-w-0">
            <BarChart3 className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
                Daily Token Consumption & WTU Burn
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Track daily token volume, WTU pool burn, active requests, and cache savings
              </p>
            </div>
          </div>
          <div className="flex items-center overflow-x-auto rounded-lg bg-zinc-100 dark:bg-zinc-900 p-1 gap-1 shrink-0">
            {LENSES.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setLens(l.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  lens === l.id
                    ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <span className="sm:hidden">{l.label}</span>
                <span className="hidden sm:inline">{l.fullLabel}</span>
              </button>
            ))}
          </div>
        </div>
        {dailyTrend.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-xs text-zinc-500 text-center px-4">
            No telemetry events in the selected window yet. Click Sync Data to pull latest events.
          </div>
        ) : (
          <EChartBox option={trendOption} style={{ height: isMobile ? 250 : 300, width: '100%' }} notMerge />
        )}
      </div>

      {/* 2 Clean Side-by-Side Breakdowns: Top Models & Active Apps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Top Models (Tap to Filter)
            </h4>
            <Layers className="w-3.5 h-3.5 text-zinc-400" />
          </div>
          <div className="space-y-2.5">
            {models.slice(0, 5).map((m) => {
              const basis = Number(m.total_tokens || m.requests || 0);
              const pct = Math.min(100, (basis / totalModelTokens) * 100);
              return (
                <button
                  key={m.model_id}
                  type="button"
                  onClick={() => onCrossFilter?.('model', m.model_id)}
                  className="w-full text-left group hover:bg-zinc-50 dark:hover:bg-zinc-900/60 rounded-lg p-1.5 -mx-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate group-hover:text-blue-500">
                      {m.display_name || m.model_id}
                    </span>
                    <span className="font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                      {m.total_tokens > 0 ? `${formatCompact(m.total_tokens)} tok` : `${formatNumber(m.requests)} req`}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div className="h-full rounded-full bg-blue-500" style={{ width: `${Math.max(3, pct)}%` }} />
                  </div>
                </button>
              );
            })}
            {models.length === 0 && <p className="text-xs text-zinc-500">No model telemetry in window.</p>}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Active Gemini Enterprise Apps (Tap to Filter)
            </h4>
            <span className="font-mono text-[11px] text-zinc-500">{apps.length} active</span>
          </div>
          <div className="space-y-2.5">
            {apps.slice(0, 5).map((a) => {
              const pct = Math.min(100, (Number(a.requests || 0) / totalAppReqs) * 100);
              return (
                <button
                  key={`${a.project_id}-${a.location}-${a.engine_id}`}
                  type="button"
                  onClick={() => onCrossFilter?.('engine', a.engine_id)}
                  className="w-full text-left group hover:bg-zinc-50 dark:hover:bg-zinc-900/60 rounded-lg p-1.5 -mx-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate group-hover:text-blue-500">
                      {a.display_name}
                    </span>
                    <span className="font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                      {formatNumber(a.requests)} req · {formatCompact(a.total_tokens)} tok
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(3, pct)}%` }} />
                  </div>
                </button>
              );
            })}
            {apps.length === 0 && <p className="text-xs text-zinc-500">No active apps in window.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
