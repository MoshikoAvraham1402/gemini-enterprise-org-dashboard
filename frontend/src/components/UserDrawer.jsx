import React, { useMemo } from 'react';
import EChartBox from './EChartBox';
import { X, User, ShieldCheck, Cpu, MessageSquare } from 'lucide-react';
import {
  formatCompact,
  formatCurrency,
  formatNumber,
  formatPct,
  formatReadableDate,
  formatTimestamp,
} from '../utils/formatters';

export default function UserDrawer({
  email,
  summary,
  drilldown,
  loading,
  perUserWeeklyWtuCap = 31250000,
  darkMode = true,
  onClose,
}) {
  if (!email) return null;

  const daily = drilldown?.daily || [];
  const models = drilldown?.models || [];
  const apps = drilldown?.apps || [];
  const conversations = drilldown?.conversations || [];
  const licenses = drilldown?.licenses || [];

  const chartOption = useMemo(() => {
    const axisColor = darkMode ? '#a1a1aa' : '#52525b';
    const gridLine = darkMode ? 'rgba(63,63,70,0.45)' : 'rgba(228,228,231,0.9)';
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: darkMode ? 'rgba(12,12,15,0.96)' : 'rgba(255,255,255,0.96)',
        borderColor: darkMode ? '#27272a' : '#e4e4e7',
        textStyle: { color: darkMode ? '#fafafa' : '#09090b', fontSize: 11 },
        confine: true,
      },
      grid: { left: 42, right: 12, top: 14, bottom: 26 },
      xAxis: {
        type: 'category',
        data: daily.map((d) => formatReadableDate(d.day)),
        axisLabel: { color: axisColor, fontSize: 10, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: 10, formatter: (v) => formatCompact(v) },
        splitLine: { lineStyle: { color: gridLine } },
      },
      series: [
        {
          name: 'Tokens',
          type: 'bar',
          itemStyle: { color: '#3b82f6', borderRadius: [3, 3, 0, 0] },
          data: daily.map((d) => Number(d.total_tokens || 0)),
        },
      ],
    };
  }, [daily, darkMode]);

  const wtu7d = Number(summary?.wtu_7d || 0);
  const capPct = Math.min(100, perUserWeeklyWtuCap > 0 ? (wtu7d / perUserWeeklyWtuCap) * 100 : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-zinc-950/55 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        className="w-full sm:max-w-xl h-full overflow-y-auto bg-white dark:bg-[#0c0c0f] border-l border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="rounded-xl bg-blue-500/10 p-2.5 text-blue-500 shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50 truncate">{email}</h3>
              <p className="text-xs text-zinc-500 font-mono">
                {summary?.license_state || 'USER'} · Last seen {formatReadableDate(summary?.last_active_ts || summary?.last_login_time)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close user drawer"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Metrics */}
        <div className="mt-4 grid grid-cols-3 gap-3">
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">Total Tokens</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-zinc-950 dark:text-zinc-50">
              {formatCompact(summary?.total_tokens || 0)}
            </p>
          </div>
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">Requests</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-zinc-950 dark:text-zinc-50">
              {formatNumber(summary?.requests || 0)}
            </p>
          </div>
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">Est. Value</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400">
              {formatCurrency(summary?.est_cost_usd || 0)}
            </p>
          </div>
        </div>

        {/* Weekly Single-User WTU Quota Cap Bar */}
        <div className="mt-4 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              7-Day WTU Consumption vs. Single-User Cap
            </span>
            <span className="font-mono text-zinc-500">{formatPct(capPct, 2)}</span>
          </div>
          <div className="h-2 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
            <div
              className={`h-full rounded-full ${capPct >= 80 ? 'bg-rose-500' : capPct >= 45 ? 'bg-amber-400' : 'bg-emerald-500'}`}
              style={{ width: `${Math.max(capPct, wtu7d > 0 ? 3 : 0)}%` }}
            />
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-zinc-500">
            {formatCompact(wtu7d)} WTUs used · {formatCompact(Math.max(0, perUserWeeklyWtuCap - wtu7d))} remaining of {formatCompact(perUserWeeklyWtuCap)} cap
          </p>
        </div>

        {loading ? (
          <div className="mt-6 space-y-3">
            <div className="h-40 rounded-xl animate-pulse bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-24 rounded-xl animate-pulse bg-zinc-200 dark:bg-zinc-800" />
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Daily Trend */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                Daily Token Consumption
              </h4>
              {daily.length > 0 ? (
                <EChartBox option={chartOption} style={{ height: 170, width: '100%' }} notMerge />
              ) : (
                <p className="text-xs text-zinc-500 py-6 text-center">No daily token events in selected window.</p>
              )}
            </div>

            {/* Assigned Licenses */}
            {licenses.length > 0 && (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                  Assigned Gemini Enterprise Licenses ({licenses.length})
                </h4>
                <div className="space-y-2">
                  {licenses.map((l, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs font-mono bg-zinc-50 dark:bg-zinc-900/60 rounded-lg px-3 py-2">
                      <span className="text-zinc-800 dark:text-zinc-200 truncate pr-2">
                        {l.project_id}/{l.location} · {l.license_config_id || '—'}
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400 shrink-0">{l.license_state}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Models & Apps */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5" /> Models Used
                </h4>
                <div className="space-y-1.5 text-xs">
                  {models.map((m) => (
                    <div key={m.model_id} className="flex justify-between font-mono">
                      <span className="truncate pr-2 text-zinc-800 dark:text-zinc-200">{m.model_id}</span>
                      <span className="text-zinc-500 shrink-0">{formatCompact(m.total_tokens || m.requests)}</span>
                    </div>
                  ))}
                  {models.length === 0 && <p className="text-zinc-500">—</p>}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                  Apps Accessed
                </h4>
                <div className="space-y-1.5 text-xs">
                  {apps.map((a, idx) => (
                    <div key={idx} className="flex justify-between font-mono">
                      <span className="truncate pr-2 text-zinc-800 dark:text-zinc-200">{a.display_name}</span>
                      <span className="text-zinc-500 shrink-0">{formatNumber(a.requests)} req</span>
                    </div>
                  ))}
                  {apps.length === 0 && <p className="text-zinc-500">—</p>}
                </div>
              </div>
            </div>

            {/* Recent Conversations / Sessions */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5" /> Recent Sessions ({conversations.length})
              </h4>
              <div className="space-y-2">
                {conversations.slice(0, 8).map((c, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-100 dark:border-zinc-800 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-zinc-900 dark:text-zinc-100 truncate pr-2">
                        {c.app_name || c.engine_id} · {c.model_id || 'auto'}
                      </span>
                      <span className="text-blue-600 dark:text-blue-400 shrink-0">
                        {formatNumber(c.turns)} turn{c.turns === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-zinc-500">
                      <span>{formatCompact(c.total_tokens)} tok · {formatCompact(c.wtu_burn)} WTU</span>
                      <span>{formatTimestamp(c.last_ts)}</span>
                    </div>
                  </div>
                ))}
                {conversations.length === 0 && (
                  <p className="text-xs text-zinc-500">No session records in window.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
