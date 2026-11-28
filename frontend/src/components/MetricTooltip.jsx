import React, { useState, useRef, useEffect } from 'react';
import { HelpCircle } from 'lucide-react';

export default function MetricTooltip({ title, formula, note, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  return (
    <span
      ref={ref}
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Metric info: ${title}`}
        className="p-1 -m-1 text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200 transition-colors focus:outline-none"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div
          className={`absolute top-6 z-50 w-60 sm:w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3 shadow-xl text-left ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          <p className="text-xs font-semibold text-zinc-950 dark:text-zinc-50">{title}</p>
          {formula && (
            <p className="mt-1 font-mono text-[11px] text-blue-600 dark:text-blue-400 bg-zinc-100 dark:bg-zinc-800/80 rounded px-2 py-1 break-words">
              {formula}
            </p>
          )}
          {note && <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">{note}</p>}
        </div>
      )}
    </span>
  );
}
