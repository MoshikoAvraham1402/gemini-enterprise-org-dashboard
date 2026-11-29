import React, { useState, useRef, useEffect, useId } from 'react';
import { HelpCircle } from 'lucide-react';

export default function MetricTooltip({ title, formula, note, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const tooltipId = useId();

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

  return (
    <span
      ref={ref}
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onBlur={(e) => {
        if (!ref.current?.contains(e.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onFocus={() => setOpen(true)}
        aria-label={`Metric info: ${title}`}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        className="min-h-[24px] min-w-[24px] inline-flex items-center justify-center rounded-full text-[#9AA0A6] hover:text-[#1A73E8] dark:text-[#8E918F] dark:hover:text-[#8AB4F8] transition-colors"
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && (
        <div
          id={tooltipId}
          role="tooltip"
          className={`absolute top-7 z-50 w-64 sm:w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[#DDE3EA] dark:border-[#3C4043] bg-white dark:bg-[#282A2C] p-3.5 shadow-xl text-left ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          <p className="text-xs font-bold text-[#1F1F1F] dark:text-[#E3E3E3]">{title}</p>
          {formula && (
            <p className="mt-1.5 font-mono text-[11px] text-[#1967D2] dark:text-[#8AB4F8] bg-[#E8F0FE] dark:bg-[#1A2F4B] rounded-lg px-2.5 py-1.5 break-words">
              {formula}
            </p>
          )}
          {note && <p className="mt-2 text-[11px] leading-relaxed text-[#444746] dark:text-[#C4C7C5]">{note}</p>}
        </div>
      )}
    </span>
  );
}
