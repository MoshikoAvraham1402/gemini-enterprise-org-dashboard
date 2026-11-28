import React from 'react';
import { Sparkles, AlertTriangle, CheckCircle2, AlertCircle } from 'lucide-react';

export default function InsightsBanner({ insights = [] }) {
  if (!insights.length) return null;

  const styleMap = {
    positive: {
      box: 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50',
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />,
      title: 'text-emerald-900 dark:text-emerald-300',
    },
    warning: {
      box: 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/50',
      icon: <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />,
      title: 'text-amber-900 dark:text-amber-300',
    },
    critical: {
      box: 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/50',
      icon: <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />,
      title: 'text-rose-900 dark:text-rose-300',
    },
  };

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-3">
        <Sparkles className="w-4 h-4 text-blue-500" />
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Key Signals
        </h2>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {insights.slice(0, 3).map((ins, idx) => {
          const st = styleMap[ins.severity] || styleMap.positive;
          return (
            <div key={idx} className={`rounded-lg border p-3 flex items-start gap-2.5 ${st.box}`}>
              {st.icon}
              <div className="min-w-0">
                <p className={`text-xs font-semibold leading-snug ${st.title}`}>{ins.title}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {ins.detail}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
