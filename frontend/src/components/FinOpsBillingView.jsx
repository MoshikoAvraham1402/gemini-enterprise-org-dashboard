import React, { useState, useMemo, useEffect } from 'react';
import EChartBox from './EChartBox';
import { Receipt, Search, PiggyBank, CreditCard, TrendingUp, AlertCircle } from 'lucide-react';
import { formatCurrency, formatNumber, formatReadableDate } from '../utils/formatters';

export default function FinOpsBillingView({ billing, kpis, darkMode = false }) {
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
    const axisColor = darkMode ? '#9AA0A6' : '#5F6368';
    const gridLine = darkMode ? 'rgba(60,64,67,0.6)' : 'rgba(218,220,224,0.85)';
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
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
      grid: { left: isMobile ? 42 : 54, right: isMobile ? 10 : 20, top: 36, bottom: 28 },
      xAxis: {
        type: 'category',
        data: dailyBilling.map((d) => formatReadableDate(d.day)),
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, hideOverlap: true },
        axisLine: { lineStyle: { color: gridLine } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: axisColor, fontSize: isMobile ? 10 : 11, formatter: (v) => `$${v}` },
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
      },
      series: [
        {
          name: 'Gross Spend ($)',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: { color: '#4285F4', borderRadius: [5, 5, 0, 0] },
          data: dailyBilling.map((d) => Number(d.gross_usd || 0)),
        },
        {
          name: 'Net Invoice ($)',
          type: 'line',
          smooth: true,
          lineStyle: { width: 2.5, color: '#34A853' },
          itemStyle: { color: '#34A853' },
          data: dailyBilling.map((d) => Number(d.net_usd || 0)),
        },
      ],
    };
  }, [dailyBilling, darkMode, isMobile]);

  return (
    <div className="space-y-6">
      {billing?.error && (
        <div
          role="alert"
          className="rounded-2xl border border-[#FAD2CF] dark:border-[#5C1E1B] bg-[#FCE8E6] dark:bg-[#2E1413] px-4 py-3 text-xs text-[#A50E0E] dark:text-[#F28B82] flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="font-medium">{billing.error}</span>
        </div>
      )}

      {/* FinOps Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="g-card p-5">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
            <span className="h-8 w-8 rounded-xl bg-[#E8F0FE] dark:bg-[#1A2F4B] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </span>
            <span>Net Invoice Spend</span>
          </div>
          <p className="mt-3.5 font-mono text-[28px] leading-none font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
            {formatCurrency(billing?.net_usd || 0)}
          </p>
          <p className="mt-2 font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
            Gross {formatCurrency(billing?.gross_usd || 0)} · Credits {formatCurrency(billing?.credits_usd || 0)}
          </p>
        </div>

        <div className="g-card p-5">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
            <span className="h-8 w-8 rounded-xl bg-[#F3E8FD] dark:bg-[#2E1F3F] text-[#9334E6] dark:text-[#C58AF9] flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </span>
            <span>Seat Subscriptions</span>
          </div>
          <p className="mt-3.5 font-mono text-[28px] leading-none font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
            {formatCurrency(billing?.subscriptions_usd || 0)}
          </p>
          <p className="mt-2 font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
            Index {formatCurrency(billing?.data_index_usd || 0)} · Overages {formatCurrency(billing?.overage_usd || 0)}
          </p>
        </div>

        <div className="g-card p-5">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
            <span className="h-8 w-8 rounded-xl bg-[#E6F4EA] dark:bg-[#0D2818] text-[#188038] dark:text-[#81C995] flex items-center justify-center">
              <PiggyBank className="w-4 h-4" />
            </span>
            <span>Prompt Cache Savings</span>
          </div>
          <p className="mt-3.5 font-mono text-[28px] leading-none font-bold text-[#137333] dark:text-[#81C995]">
            {formatCurrency(kpis?.cache_savings_usd || 0)}
          </p>
          <p className="mt-2 font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
            API-equivalent value: {formatCurrency(kpis?.est_cost_usd || 0)}
          </p>
        </div>

        <div className="g-card p-5">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-[#444746] dark:text-[#C4C7C5]">
            <span className="h-8 w-8 rounded-xl bg-[#FEF7E0] dark:bg-[#33270A] text-[#E37400] dark:text-[#FDD663] flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </span>
            <span>Cost per Active User</span>
          </div>
          <p className="mt-3.5 font-mono text-[28px] leading-none font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
            {formatCurrency(kpis?.cost_per_active_user || 0)}
          </p>
          <p className="mt-2 font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
            Across {formatNumber(kpis?.active_users || 0)} active user(s)
          </p>
        </div>
      </div>

      {/* Daily Billing Trend */}
      <div className="g-card p-5 sm:p-6">
        <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3] mb-1">
          Daily Gemini Enterprise & Vertex AI Search Cloud Billing Spend
        </h3>
        <p className="text-[11px] sm:text-xs text-[#5F6368] dark:text-[#9AA0A6] mb-4 font-mono break-all">
          Source: {billing?.enabled ? billing.table : 'Not configured (set BILLING_EXPORT_TABLE)'}
        </p>
        {dailyBilling.length > 0 ? (
          <EChartBox option={chartOption} style={{ height: isMobile ? 240 : 285, width: '100%' }} notMerge />
        ) : (
          <div className="h-44 flex items-center justify-center text-xs text-[#5F6368] text-center px-4">
            No Gemini Enterprise billing line items recorded in this date window. Try widening the range to 90D.
          </div>
        )}
      </div>

      {/* Searchable Live Cloud Billing SKU Ledger */}
      <div className="g-card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#EEF3F8] dark:border-[#282A2C] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
              Live Cloud Billing SKU Ledger ({filteredSkus.length})
            </h3>
            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              Subscriptions, Data Index storage, and pay-as-you-go overages from GCP Billing Export
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <label htmlFor="sku-search-input" className="visually-hidden">
              Filter billing SKUs or projects
            </label>
            <Search className="w-3.5 h-3.5 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="sku-search-input"
              name="skuSearch"
              type="search"
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              placeholder="Filter SKUs or projects..."
              className="w-full rounded-full border border-[#DDE3EA] dark:border-[#3C4043] bg-[#F8FAFD] dark:bg-[#282A2C] pl-9 pr-3.5 py-1.5 text-xs text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
            />
          </div>
        </div>

        {/* Mobile SKU Cards */}
        <div className="md:hidden divide-y divide-[#EEF3F8] dark:divide-[#282A2C]">
          {filteredSkus.map((s) => (
            <div key={`${s.service_desc}-${s.sku_desc}-${s.project_id || 'org'}`} className="p-4 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] leading-snug">{s.sku_desc}</p>
                <span className="font-mono text-xs font-bold text-[#1F1F1F] dark:text-[#E3E3E3] shrink-0">
                  {formatCurrency(s.net_usd)}
                </span>
              </div>
              <p className="text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                {s.service_desc} · {s.project_id || '—'}
              </p>
              <p className="text-[11px] font-mono text-[#5F6368] dark:text-[#9AA0A6]">
                Gross {formatCurrency(s.gross_usd)} · Credits{' '}
                <span className="text-[#137333] dark:text-[#81C995]">{formatCurrency(s.credits_usd)}</span>
              </p>
            </div>
          ))}
          {filteredSkus.length === 0 && (
            <div className="py-8 text-center text-xs text-[#5F6368]">No matching billing SKUs found.</div>
          )}
        </div>

        {/* Desktop SKU Table */}
        <div role="region" aria-label="Live Cloud Billing SKU Ledger" tabIndex={0} className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <caption className="visually-hidden">
              Google Cloud Billing SKUs for Gemini Enterprise, Vertex AI Search, and Discovery Engine
            </caption>
            <thead>
              <tr className="bg-[#F0F4F9] dark:bg-[#282A2C] text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6] border-b border-[#DDE3EA] dark:border-[#333537]">
                <th scope="col" className="py-3 px-4">Service</th>
                <th scope="col" className="py-3 px-3">SKU Description</th>
                <th scope="col" className="py-3 px-3">Project</th>
                <th scope="col" className="py-3 px-3 text-right">Gross ($)</th>
                <th scope="col" className="py-3 px-3 text-right">Credits ($)</th>
                <th scope="col" className="py-3 px-4 text-right">Net ($)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F8] dark:divide-[#282A2C] text-xs">
              {filteredSkus.map((s) => (
                <tr key={`${s.service_desc}-${s.sku_desc}-${s.project_id || 'org'}`} className="hover:bg-[#F0F4F9]/60 dark:hover:bg-[#282A2C]/60 transition-colors">
                  <td className="py-3.5 px-4 font-semibold text-[#444746] dark:text-[#C4C7C5]">{s.service_desc}</td>
                  <td className="py-3.5 px-3 text-[#1F1F1F] dark:text-[#E3E3E3]">{s.sku_desc}</td>
                  <td className="py-3.5 px-3 font-mono text-[#5F6368] dark:text-[#9AA0A6]">{s.project_id || '—'}</td>
                  <td className="py-3.5 px-3 text-right font-mono text-[#444746] dark:text-[#C4C7C5]">
                    {formatCurrency(s.gross_usd)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono text-[#137333] dark:text-[#81C995]">
                    {formatCurrency(s.credits_usd)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">
                    {formatCurrency(s.net_usd)}
                  </td>
                </tr>
              ))}
              {filteredSkus.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[#5F6368]">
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
