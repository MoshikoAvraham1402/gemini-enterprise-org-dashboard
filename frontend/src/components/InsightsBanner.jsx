import React from 'react';
import { Sparkles, AlertTriangle, CheckCircle2, AlertCircle } from 'lucide-react';

export default function InsightsBanner({ insights = [] }) {
  if (!insights.length) return null;

  const styleMap = {
    positive: {
      box: 'bg-[#E6F4EA]/80 dark:bg-[#0D2818]/70 border-[#CEEAD6] dark:border-[#1E4620]',
      icon: <CheckCircle2 className="w-4 h-4 text-[#188038] dark:text-[#81C995] shrink-0 mt-0.5" />,
      title: 'text-[#0D652D] dark:text-[#81C995]',
    },
    good: {
      box: 'bg-[#E6F4EA]/80 dark:bg-[#0D2818]/70 border-[#CEEAD6] dark:border-[#1E4620]',
      icon: <CheckCircle2 className="w-4 h-4 text-[#188038] dark:text-[#81C995] shrink-0 mt-0.5" />,
      title: 'text-[#0D652D] dark:text-[#81C995]',
    },
    warning: {
      box: 'bg-[#FEF7E0]/90 dark:bg-[#2B220B]/80 border-[#FEEFC3] dark:border-[#5C4408]',
      icon: <AlertTriangle className="w-4 h-4 text-[#E37400] dark:text-[#FDD663] shrink-0 mt-0.5" />,
      title: 'text-[#B06000] dark:text-[#FDD663]',
    },
    warn: {
      box: 'bg-[#FEF7E0]/90 dark:bg-[#2B220B]/80 border-[#FEEFC3] dark:border-[#5C4408]',
      icon: <AlertTriangle className="w-4 h-4 text-[#E37400] dark:text-[#FDD663] shrink-0 mt-0.5" />,
      title: 'text-[#B06000] dark:text-[#FDD663]',
    },
    critical: {
      box: 'bg-[#FCE8E6]/90 dark:bg-[#2E1413]/80 border-[#FAD2CF] dark:border-[#5C1E1B]',
      icon: <AlertCircle className="w-4 h-4 text-[#D93025] dark:text-[#F28B82] shrink-0 mt-0.5" />,
      title: 'text-[#A50E0E] dark:text-[#F28B82]',
    },
  };

  return (
    <div className="g-card p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-3">
        <Sparkles className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8]" />
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">
          Key Signals
        </h2>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {insights.slice(0, 3).map((ins, idx) => {
          const st = styleMap[ins.severity] || styleMap.positive;
          return (
            <div key={idx} className={`rounded-xl border p-3.5 flex items-start gap-2.5 ${st.box}`}>
              {st.icon}
              <div className="min-w-0">
                <p className={`text-xs font-bold leading-snug ${st.title}`}>{ins.title}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#444746] dark:text-[#C4C7C5]">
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
