import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, Check } from 'lucide-react';

export default function FilterDropdown({ label, value, options = [], onChange, icon: Icon }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const triggerRef = useRef(null);
  const listboxId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const normalized = options.map((o) =>
    typeof o === 'string' ? { value: o, label: o } : o
  );
  const activeOption = normalized.find((o) => o.value === value);
  const displayLabel = value === 'ALL' ? `All ${label}` : activeOption?.label || value;

  return (
    <div ref={ref} className="relative z-30">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 sm:gap-2 min-h-[36px] rounded-full border px-3 sm:px-3.5 py-1.5 text-xs font-medium transition-colors ${
          value !== 'ALL'
            ? 'border-[#A8C7FA] bg-[#E8F0FE] text-[#1967D2] dark:border-[#39639E] dark:bg-[#1A2F4B] dark:text-[#8AB4F8]'
            : 'border-[#DDE3EA] dark:border-[#3C4043] bg-white dark:bg-[#282A2C] text-[#444746] dark:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#333537]'
        }`}
      >
        {Icon && <Icon className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />}
        <span className="max-w-[110px] sm:max-w-[150px] truncate">{displayLabel}</span>
        <ChevronDown className={`w-3.5 h-3.5 opacity-60 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`Filter by ${label}`}
          className="absolute left-0 sm:right-0 sm:left-auto mt-1.5 w-60 max-w-[calc(100vw-2rem)] max-h-72 overflow-y-auto rounded-2xl border border-[#DDE3EA] dark:border-[#3C4043] bg-white dark:bg-[#282A2C] py-1.5 shadow-xl z-50"
        >
          <button
            type="button"
            role="option"
            aria-selected={value === 'ALL'}
            onClick={() => {
              onChange('ALL');
              setOpen(false);
              triggerRef.current?.focus();
            }}
            className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs text-left hover:bg-[#F0F4F9] dark:hover:bg-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3] transition-colors"
          >
            <span className="font-medium">All {label}</span>
            {value === 'ALL' && <Check className="w-3.5 h-3.5 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0" aria-hidden="true" />}
          </button>
          <div className="my-1 border-t border-[#EEF3F8] dark:border-[#3C4043]" />
          {normalized.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={value === opt.value}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
                triggerRef.current?.focus();
              }}
              className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs text-left hover:bg-[#F0F4F9] dark:hover:bg-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3] transition-colors"
            >
              <span className="truncate pr-2">{opt.label}</span>
              {value === opt.value && <Check className="w-3.5 h-3.5 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
