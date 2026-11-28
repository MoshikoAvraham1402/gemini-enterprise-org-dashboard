import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';

export default function FilterDropdown({ label, value, options = [], onChange, icon: Icon }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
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
  }, []);

  const normalized = options.map((o) =>
    typeof o === 'string' ? { value: o, label: o } : o
  );
  const activeOption = normalized.find((o) => o.value === value);
  const displayLabel = value === 'ALL' ? `All ${label}` : activeOption?.label || value;

  return (
    <div ref={ref} className="relative z-30">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 sm:gap-2 min-h-[34px] rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors shadow-sm ${
          value !== 'ALL'
            ? 'border-blue-500/50 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
            : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900'
        }`}
      >
        {Icon && <Icon className="w-3.5 h-3.5 opacity-75 shrink-0" />}
        <span className="max-w-[110px] sm:max-w-[150px] truncate">{displayLabel}</span>
        <ChevronDown className={`w-3.5 h-3.5 opacity-60 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 sm:right-0 sm:left-auto mt-1.5 w-56 max-w-[calc(100vw-2rem)] max-h-72 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0f] py-1 shadow-xl z-50">
          <button
            type="button"
            onClick={() => {
              onChange('ALL');
              setOpen(false);
            }}
            className="w-full flex items-center justify-between px-3 py-2.5 text-xs text-left hover:bg-zinc-100 dark:hover:bg-zinc-800/80 text-zinc-800 dark:text-zinc-200 transition-colors"
          >
            <span>All {label}</span>
            {value === 'ALL' && <Check className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
          </button>
          <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />
          {normalized.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className="w-full flex items-center justify-between px-3 py-2.5 text-xs text-left hover:bg-zinc-100 dark:hover:bg-zinc-800/80 text-zinc-800 dark:text-zinc-200 transition-colors"
            >
              <span className="truncate pr-2">{opt.label}</span>
              {value === opt.value && <Check className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
