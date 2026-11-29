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
  darkMode = false,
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

  const axisColor = darkMode ? '#9AA0A6' : '#5F6368';
  const gridLine = darkMode ? 'rgba(60,64,67,0.6)' : 'rgba(218,220,224,0.85)';
  const tooltipStyle = {
    backgroundColor: darkMode ? '#282A2C' : '#FFFFFF',
    borderColor: darkMode ? '#3C4043' : '#DDE3EA',
    borderWidth: 1,
    borderRadius: 12,
    padding: [10, 12],
    textStyle: { color: darkMode ? '#E3E3E3' : '#1F1F1F', fontSize: 12 },
    extraCssText: 'box-shadow: 0 4px 16px rgba(60,64,67,0.16);',
    confine: true,
  };

  const trendOption = useMemo(() => {
    const dates = dailyTrend.map((d) => formatReadableDate(d.day));
    let series = [];
    let yAxis = [
      {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, formatter: (v) => formatCompact(v) },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
    ];

    if (lens === 'tokens') {
      series = [
        {
          name: 'Uncached Input',
          type: 'bar',
          stack: 'tok',
          barMaxWidth: 26,
          itemStyle: { color: '#4285F4' },
          data: dailyTrend.map((d) => Math.max(0, Number(d.input_tokens || 0) - Number(d.cached_tokens || 0))),
        },
        {
          name: 'Cached Input',
          type: 'bar',
          stack: 'tok',
          barMaxWidth: 26,
          itemStyle: { color: '#34A853' },
          data: dailyTrend.map((d) => Number(d.cached_tokens || 0)),
        },
        {
          name: 'Output',
          type: 'bar',
          stack: 'tok',
          barMaxWidth: 26,
          itemStyle: { color: '#A142F4' },
          data: dailyTrend.map((d) => Number(d.output_tokens || 0)),
        },
        {
          name: 'Reasoning',
          type: 'bar',
          stack: 'tok',
          barMaxWidth: 26,
          itemStyle: { color: '#FBBC04', borderRadius: [5, 5, 0, 0] },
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
          lineStyle: { width: 2.5, color: '#1A73E8' },
          itemStyle: { color: '#1A73E8' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(26,115,232,0.28)' },
                { offset: 1, color: 'rgba(26,115,232,0.02)' },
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
          splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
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
          barMaxWidth: 26,
          itemStyle: { color: '#4285F4', borderRadius: [5, 5, 0, 0] },
          data: dailyTrend.map((d) => Number(d.requests || 0)),
        },
        {
          name: 'Active Users',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          lineStyle: { width: 2.5, color: '#34A853' },
          itemStyle: { color: '#34A853' },
          data: dailyTrend.map((d) => Number(d.active_users || 0)),
        },
      ];
    } else {
      yAxis = [
        {
          type: 'value',
          axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, formatter: (v) => `$${v}` },
          splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
        },
      ];
      series = [
        {
          name: 'API-Eq Value ($)',
          type: 'bar',
          barMaxWidth: 22,
          itemStyle: { color: '#4285F4', borderRadius: [5, 5, 0, 0] },
          data: dailyTrend.map((d) => Number(d.est_cost_usd || 0)),
        },
        {
          name: 'Cache Savings ($)',
          type: 'bar',
          barMaxWidth: 22,
          itemStyle: { color: '#34A853', borderRadius: [5, 5, 0, 0] },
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
            icon: 'roundRect',
            itemWidth: 10,
            itemHeight: 10,
            textStyle: { color: axisColor, fontSize: 10 },
          }
        : {
            top: 0,
            right: 0,
            icon: 'roundRect',
            itemWidth: 11,
            itemHeight: 11,
            textStyle: { color: axisColor, fontSize: 11 },
          },
      grid: {
        left: isMobile ? 42 : 56,
        right: lens === 'requests' ? (isMobile ? 28 : 48) : (isMobile ? 10 : 20),
        top: isMobile ? 16 : 40,
        bottom: isMobile ? 46 : 30,
      },
      xAxis: {
        type: 'category',
        data: dates,
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, hideOverlap: true },
        axisLine: { lineStyle: { color: gridLine } },
        axisTick: { show: false },
      },
      yAxis,
      series,
    };
  }, [dailyTrend, lens, darkMode, isMobile]);

  const hasModelTokens = models.some((m) => Number(m.total_tokens || 0) > 0);
  const totalModelBasis = Math.max(
    1,
    models.reduce((s, m) => s + Number(hasModelTokens ? m.total_tokens || 0 : m.requests || 0), 0)
  );
  const totalAppReqs = Math.max(1, apps.reduce((s, a) => s + Number(a.requests || 0), 0));

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Full-Width Daily Trend */}
      <div className="g-card p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-[#E8F0FE] dark:bg-[#1A2F4B] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                Daily Token Consumption & WTU Burn
              </h3>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                Track daily token volume, WTU pool burn, active requests, and cache savings
              </p>
            </div>
          </div>
          <div className="flex items-center overflow-x-auto rounded-full bg-[#F0F4F9] dark:bg-[#282A2C] border border-[#DDE3EA] dark:border-[#3C4043] p-0.5 gap-0.5 shrink-0">
            {LENSES.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setLens(l.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
                  lens === l.id
                    ? 'bg-[#D3E3FD] text-[#041E49] dark:bg-[#004A77] dark:text-[#C2E7FF] shadow-2xs'
                    : 'text-[#444746] dark:text-[#C4C7C5] hover:text-[#1F1F1F] dark:hover:text-white'
                }`}
              >
                <span className="sm:hidden">{l.label}</span>
                <span className="hidden sm:inline">{l.fullLabel}</span>
              </button>
            ))}
          </div>
        </div>
        {dailyTrend.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-xs text-[#5F6368] text-center px-4">
            No telemetry events in the selected window yet. Click Sync Data to pull latest events.
          </div>
        ) : (
          <EChartBox option={trendOption} style={{ height: isMobile ? 250 : 305, width: '100%' }} notMerge />
        )}
      </div>

      {/* 2 Side-by-Side Breakdowns: Top Models & Active Apps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="g-card p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">
              Top Models (Tap to Filter)
            </h4>
            <Layers className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8]" />
          </div>
          <div className="space-y-3">
            {models.slice(0, 5).map((m) => {
              const basis = Number(hasModelTokens ? m.total_tokens || 0 : m.requests || 0);
              const pct = Math.min(100, (basis / totalModelBasis) * 100);
              return (
                <button
                  key={m.model_id}
                  type="button"
                  onClick={() => onCrossFilter?.('model', m.model_id)}
                  className="w-full text-left group hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] rounded-xl p-2 -mx-2 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] truncate group-hover:text-[#1A73E8] dark:group-hover:text-[#8AB4F8]">
                      {m.display_name || m.model_id}
                    </span>
                    <span className="font-mono text-[#5F6368] dark:text-[#9AA0A6] shrink-0">
                      {m.total_tokens > 0 ? `${formatCompact(m.total_tokens)} tok` : `${formatNumber(m.requests)} req`}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full rounded-full bg-[#E8EEF5] dark:bg-[#282A2C] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#4285F4] dark:bg-[#8AB4F8]"
                      style={{ width: `${Math.max(3, pct)}%` }}
                    />
                  </div>
                </button>
              );
            })}
            {models.length === 0 && <p className="text-xs text-[#5F6368]">No model telemetry in window.</p>}
          </div>
        </div>

        <div className="g-card p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">
              Active Gemini Enterprise Apps (Tap to Filter)
            </h4>
            <span className="rounded-full bg-[#E6F4EA] dark:bg-[#0D2818] text-[#137333] dark:text-[#81C995] px-2.5 py-0.5 font-mono text-[11px] font-semibold">
              {apps.length} active
            </span>
          </div>
          <div className="space-y-3">
            {apps.slice(0, 5).map((a) => {
              const pct = Math.min(100, (Number(a.requests || 0) / totalAppReqs) * 100);
              return (
                <button
                  key={`${a.project_id}-${a.location}-${a.engine_id}`}
                  type="button"
                  onClick={() => onCrossFilter?.('engine', a.engine_id)}
                  className="w-full text-left group hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] rounded-xl p-2 -mx-2 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] truncate group-hover:text-[#188038] dark:group-hover:text-[#81C995]">
                      {a.display_name}
                    </span>
                    <span className="font-mono text-[#5F6368] dark:text-[#9AA0A6] shrink-0">
                      {formatNumber(a.requests)} req · {formatCompact(a.total_tokens)} tok
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full rounded-full bg-[#E8EEF5] dark:bg-[#282A2C] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#34A853] dark:bg-[#81C995]"
                      style={{ width: `${Math.max(3, pct)}%` }}
                    />
                  </div>
                </button>
              );
            })}
            {apps.length === 0 && <p className="text-xs text-[#5F6368]">No active apps in window.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
