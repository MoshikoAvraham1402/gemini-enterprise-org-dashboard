import React, { useState, useMemo, useEffect } from 'react';
import EChartBox from './EChartBox';
import { Receipt, Search, PiggyBank, CreditCard, TrendingUp } from 'lucide-react';
import { formatCurrency, formatNumber, formatReadableDate } from '../utils/formatters';

export default function FinOpsBillingView({ billing, kpis, darkMode = true }) {
  const [skuSearch, setSkuSearch] = useState('');
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const skus = billing?.skus || [];
  const filteredSkus = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return skus;
    return skus.filter(
      (s) =>
        (s.sku_desc || '').toLowerCase().includes(q) ||
        (s.service_desc || '').toLowerCase().includes(q) ||
        (s.project_id || '').toLowerCase().includes(q)
    );
  }, [skus, skuSearch]);

  const dailyBilling = billing?.daily_trend || [];
  const chartOption = useMemo(() => {
    const axisColor = darkMode ? '#a1a1aa' : '#52525b';
    const gridLine = darkMode ? 'rgba(63,63,70,0.45)' : 'rgba(228,228,231,0.9)';
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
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
      grid: { left: isMobile ? 42 : 54, right: isMobile ? 10 : 20, top: 34, bottom: 28 },
      xAxis: {
        type: 'category',
        data: dailyBilling.map((d) => formatReadableDate(d.day)),
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, formatter: (v) => `$${v}` },
        splitLine: { lineStyle: { color: gridLine } },
      },
      series: [
        {
          name: 'Gross Spend ($)',
          type: 'bar',
          itemStyle: { color: '#3b82f6', borderRadius: [4, 4, 0, 0] },
          data: dailyBilling.map((d) => Number(d.gross_usd || 0)),
        },
        {
          name: 'Net Invoice ($)',
          type: 'line',
          smooth: true,
          lineStyle: { width: 2.5, color: '#10b981' },
          itemStyle: { color: '#10b981' },
          data: dailyBilling.map((d) => Number(d.net_usd || 0)),
        },
      ],
    };
  }, [dailyBilling, darkMode, isMobile]);

  return (
    <div className="space-y-6">
      {/* FinOps Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <CreditCard className="w-4 h-4 text-blue-500" />
            <span>Net Invoice Spend</span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            {formatCurrency(billing?.net_usd || 0)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-zinc-500">
            Gross {formatCurrency(billing?.gross_usd || 0)} · Credits {formatCurrency(billing?.credits_usd || 0)}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <Receipt className="w-4 h-4 text-violet-500" />
            <span>Seat Subscriptions</span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            {formatCurrency(billing?.subscriptions_usd || 0)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-zinc-500">
            Index {formatCurrency(billing?.data_index_usd || 0)} · Overages {formatCurrency(billing?.overage_usd || 0)}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <PiggyBank className="w-4 h-4 text-emerald-500" />
            <span>Prompt Cache Savings</span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {formatCurrency(kpis?.cache_savings_usd || 0)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-zinc-500">
            API-equivalent value: {formatCurrency(kpis?.est_cost_usd || 0)}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <TrendingUp className="w-4 h-4 text-amber-500" />
            <span>Cost per Active User</span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            {formatCurrency(kpis?.cost_per_active_user || 0)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-zinc-500">
            Across {formatNumber(kpis?.active_users || 0)} active user(s)
          </p>
        </div>
      </div>

      {/* Daily Billing Trend */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 sm:p-5 shadow-sm">
        <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50 mb-1">
          Daily Gemini Enterprise & Vertex AI Search Cloud Billing Spend
        </h3>
        <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mb-4 font-mono break-all">
          Source: {billing?.enabled ? billing.table : 'Not configured (set BILLING_EXPORT_TABLE)'}
        </p>
        {dailyBilling.length > 0 ? (
          <EChartBox option={chartOption} style={{ height: isMobile ? 240 : 280, width: '100%' }} notMerge />
        ) : (
          <div className="h-44 flex items-center justify-center text-xs text-zinc-500 text-center px-4">
            No Gemini Enterprise billing line items recorded in this date window. Try widening the range to 90D.
          </div>
        )}
      </div>

      {/* Searchable Live Cloud Billing SKU Ledger */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] overflow-hidden shadow-sm">
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
              Live Cloud Billing SKU Ledger ({filteredSkus.length})
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Subscriptions, Data Index storage, and pay-as-you-go overages from GCP Billing Export
            </p>
          </div>
          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="sku-search-input"
              name="skuSearch"
              type="text"
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              placeholder="Filter SKUs or projects..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090b] pl-8 pr-3 py-1.5 text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>
        </div>

        {/* Mobile SKU Cards */}
        <div className="md:hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
          {filteredSkus.map((s, idx) => (
            <div key={idx} className="p-4 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-semibold text-zinc-950 dark:text-zinc-50 leading-snug">{s.sku_desc}</p>
                <span className="font-mono text-xs font-bold text-zinc-950 dark:text-zinc-50 shrink-0">
                  {formatCurrency(s.net_usd)}
                </span>
              </div>
              <p className="text-[11px] font-mono text-zinc-500">
                {s.service_desc} · {s.project_id || '—'}
              </p>
              <p className="text-[11px] font-mono text-zinc-500">
                Gross {formatCurrency(s.gross_usd)} · Credits{' '}
                <span className="text-emerald-600 dark:text-emerald-400">{formatCurrency(s.credits_usd)}</span>
              </p>
            </div>
          ))}
          {filteredSkus.length === 0 && (
            <div className="py-8 text-center text-xs text-zinc-500">No matching billing SKUs found.</div>
          )}
        </div>

        {/* Desktop SKU Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-zinc-100 dark:bg-zinc-900/90 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                <th className="py-3 px-4">Service</th>
                <th className="py-3 px-3">SKU Description</th>
                <th className="py-3 px-3">Project</th>
                <th className="py-3 px-3 text-right">Gross ($)</th>
                <th className="py-3 px-3 text-right">Credits ($)</th>
                <th className="py-3 px-4 text-right">Net ($)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80 text-xs">
              {filteredSkus.map((s, idx) => (
                <tr key={idx} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors">
                  <td className="py-3 px-4 font-medium text-zinc-800 dark:text-zinc-200">{s.service_desc}</td>
                  <td className="py-3 px-3 text-zinc-950 dark:text-zinc-50">{s.sku_desc}</td>
                  <td className="py-3 px-3 font-mono text-zinc-500">{s.project_id || '—'}</td>
                  <td className="py-3 px-3 text-right font-mono text-zinc-700 dark:text-zinc-300">
                    {formatCurrency(s.gross_usd)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(s.credits_usd)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-zinc-950 dark:text-zinc-50">
                    {formatCurrency(s.net_usd)}
                  </td>
                </tr>
              ))}
              {filteredSkus.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-zinc-500">
                    No matching billing SKUs found for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
