import React, { useEffect, useId, useMemo, useRef } from 'react';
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
  darkMode = false,
  onClose,
}) {
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();

  const daily = drilldown?.daily || [];
  const models = drilldown?.models || [];
  const apps = drilldown?.apps || [];
  const conversations = drilldown?.conversations || [];
  const licenses = drilldown?.licenses || [];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (email && !dialog.open) {
      dialog.showModal();
    } else if (!email && dialog.open) {
      dialog.close();
    }
  }, [email]);

  const chartOption = useMemo(() => {
    const axisColor = darkMode ? '#9AA0A6' : '#5F6368';
    const gridLine = darkMode ? 'rgba(60,64,67,0.6)' : 'rgba(218,220,224,0.85)';
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: darkMode ? '#282A2C' : '#FFFFFF',
        borderColor: darkMode ? '#3C4043' : '#DDE3EA',
        borderRadius: 12,
        textStyle: { color: darkMode ? '#E3E3E3' : '#1F1F1F', fontSize: 11 },
        extraCssText: 'box-shadow: 0 4px 16px rgba(60,64,67,0.16);',
        confine: true,
      },
      grid: { left: 44, right: 12, top: 14, bottom: 26 },
      xAxis: {
        type: 'category',
        data: daily.map((d) => formatReadableDate(d.day)),
        axisLabel: { color: axisColor, fontSize: 10, hideOverlap: true },
        axisLine: { lineStyle: { color: gridLine } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: 10, formatter: (v) => formatCompact(v) },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      series: [
        {
          name: 'Tokens',
          type: 'bar',
          barMaxWidth: 20,
          itemStyle: { color: '#4285F4', borderRadius: [4, 4, 0, 0] },
          data: daily.map((d) => Number(d.total_tokens || 0)),
        },
      ],
    };
  }, [daily, darkMode]);

  const isOutsideDialog = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  const handlePointerDown = (e) => {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      pressedOutsideRef.current = isOutsideDialog(e);
    }
  };

  const handlePointerUp = (e) => {
    if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutsideRef.current && isOutsideDialog(e)) {
      dialogRef.current?.close();
    }
    pressedOutsideRef.current = false;
  };

  const wtu7d = Number(summary?.wtu_7d || 0);
  const capPct = Math.min(100, perUserWeeklyWtuCap > 0 ? (wtu7d / perUserWeeklyWtuCap) * 100 : 0);

  return (
    <dialog
      ref={dialogRef}
      {...{ closedby: 'any' }}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose?.();
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      className="m-0 ml-auto h-dvh max-h-dvh w-full sm:max-w-xl overflow-y-auto bg-white dark:bg-[#1E1F20] text-[#1F1F1F] dark:text-[#E3E3E3] border-l border-[#DDE3EA] dark:border-[#333537] p-5 sm:p-6 shadow-2xl"
    >
      {email && (
        <>
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#EEF3F8] dark:border-[#282A2C]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="rounded-2xl bg-[#E8F0FE] dark:bg-[#1A2F4B] p-2.5 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0">
                <User className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 id={titleId} className="text-base font-bold text-[#1F1F1F] dark:text-[#E3E3E3] truncate">{email}</h1>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] font-mono">
                  {summary?.license_state || 'USER'} · Last seen {formatReadableDate(summary?.last_active_ts || summary?.last_login_time)}
                </p>
              </div>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => dialogRef.current?.close()}
              aria-label="Close user drawer"
              className="rounded-full p-2 text-[#5F6368] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Summary Metrics */}
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#EEF3F8] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#282A2C]/70 p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">Total Tokens</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                {formatCompact(summary?.total_tokens || 0)}
              </p>
            </div>
            <div className="rounded-xl border border-[#EEF3F8] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#282A2C]/70 p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">Requests</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                {formatNumber(summary?.requests || 0)}
              </p>
            </div>
            <div className="rounded-xl border border-[#EEF3F8] dark:border-[#333537] bg-[#F8FAFD] dark:bg-[#282A2C]/70 p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">Est. Value</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#137333] dark:text-[#81C995]">
                {formatCurrency(summary?.est_cost_usd || 0)}
              </p>
            </div>
          </div>

          {/* Weekly Single-User WTU Quota Cap Bar */}
          <div className="mt-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] p-4">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#188038] dark:text-[#81C995]" aria-hidden="true" />
                7-Day WTU Consumption vs. Single-User Cap
              </span>
              <span className="font-mono font-semibold text-[#444746] dark:text-[#C4C7C5]">{formatPct(capPct, 2)}</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#E8EEF5] dark:bg-[#282A2C] overflow-hidden">
              <div
                className={`h-full rounded-full ${capPct >= 80 ? 'bg-[#D93025]' : capPct >= 45 ? 'bg-[#F9AB00]' : 'bg-[#34A853]'}`}
                style={{ width: `${Math.max(capPct, wtu7d > 0 ? 3 : 0)}%` }}
              />
            </div>
            <p className="mt-2 font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
              {formatCompact(wtu7d)} WTUs used · {formatCompact(Math.max(0, perUserWeeklyWtuCap - wtu7d))} remaining of {formatCompact(perUserWeeklyWtuCap)} cap
            </p>
          </div>

          {loading ? (
            <div className="mt-6 space-y-3">
              <div className="h-40 rounded-2xl animate-pulse bg-[#E8EEF5] dark:bg-[#282A2C]" />
              <div className="h-24 rounded-2xl animate-pulse bg-[#E8EEF5] dark:bg-[#282A2C]" />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] p-4">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] mb-2">
                  Daily Token Consumption
                </h2>
                {daily.length > 0 ? (
                  <EChartBox option={chartOption} style={{ height: 170, width: '100%' }} notMerge />
                ) : (
                  <p className="text-xs text-[#5F6368] py-6 text-center">No daily token events in selected window.</p>
                )}
              </div>

              {licenses.length > 0 && (
                <div className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] p-4">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] mb-2">
                    Assigned Gemini Enterprise Licenses ({licenses.length})
                  </h2>
                  <div className="space-y-2">
                    {licenses.map((l, idx) => (
                      <div key={`${l.project_id}-${l.location}-${l.license_config_id}-${idx}`} className="flex items-center justify-between text-xs font-mono bg-[#F8FAFD] dark:bg-[#282A2C] rounded-xl px-3 py-2.5">
                        <span className="text-[#1F1F1F] dark:text-[#E3E3E3] truncate pr-2">
                          {l.project_id}/{l.location} · {l.license_config_id || '—'}
                        </span>
                        <span className="font-semibold text-[#137333] dark:text-[#81C995] shrink-0">{l.license_state}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] p-4">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] mb-2 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-[#1A73E8] dark:text-[#8AB4F8]" aria-hidden="true" /> Models Used
                  </h2>
                  <div className="space-y-1.5 text-xs">
                    {models.map((m) => (
                      <div key={m.model_id} className="flex justify-between font-mono">
                        <span className="truncate pr-2 text-[#1F1F1F] dark:text-[#E3E3E3]">{m.model_id}</span>
                        <span className="text-[#5F6368] dark:text-[#9AA0A6] shrink-0">{formatCompact(m.total_tokens || m.requests)}</span>
                      </div>
                    ))}
                    {models.length === 0 && <p className="text-[#5F6368]">—</p>}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] p-4">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] mb-2">
                    Apps Accessed
                  </h2>
                  <div className="space-y-1.5 text-xs">
                    {apps.map((a) => (
                      <div key={`${a.project_id}-${a.location}-${a.engine_id}`} className="flex justify-between font-mono">
                        <span className="truncate pr-2 text-[#1F1F1F] dark:text-[#E3E3E3]">{a.display_name}</span>
                        <span className="text-[#5F6368] dark:text-[#9AA0A6] shrink-0">{formatNumber(a.requests)} req</span>
                      </div>
                    ))}
                    {apps.length === 0 && <p className="text-[#5F6368]">—</p>}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[#DDE3EA] dark:border-[#333537] p-4">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] mb-2 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-[#1A73E8] dark:text-[#8AB4F8]" aria-hidden="true" /> Recent Sessions ({conversations.length})
                </h2>
                <div className="space-y-2">
                  {conversations.slice(0, 8).map((c, idx) => (
                    <div
                      key={c.session_id || idx}
                      className="rounded-xl bg-[#F8FAFD] dark:bg-[#282A2C]/70 border border-[#EEF3F8] dark:border-[#333537] px-3 py-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between font-mono">
                        <span className="font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] truncate pr-2">
                          {c.app_name || c.engine_id} · {c.model_id || 'auto'}
                        </span>
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8] shrink-0">
                          {formatNumber(c.turns)} turn{c.turns === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                        <span>{formatCompact(c.total_tokens)} tok · {formatCompact(c.wtu_burn)} WTU</span>
                        <span>{formatTimestamp(c.last_ts)}</span>
                      </div>
                    </div>
                  ))}
                  {conversations.length === 0 && (
                    <p className="text-xs text-[#5F6368]">No session records in window.</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </dialog>
  );
}
