import { format, parseISO, isValid } from 'date-fns';

export function formatCompact(num) {
  const n = Number(num || 0);
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function formatNumber(num) {
  const n = Number(num || 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function formatCurrency(num) {
  const n = Number(num || 0);
  if (!Number.isFinite(n)) return '$0.00';
  if (Math.abs(n) >= 1000) {
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${n.toFixed(2)}`;
}

export function formatPct(num, digits = 1) {
  const n = Number(num || 0);
  if (!Number.isFinite(n)) return '0%';
  return `${n.toFixed(digits)}%`;
}

export function formatReadableDate(isoOrDate) {
  if (!isoOrDate) return '—';
  try {
    const dt = typeof isoOrDate === 'string' ? parseISO(isoOrDate) : new Date(isoOrDate);
    if (!isValid(dt)) return String(isoOrDate);
    return format(dt, 'MMM dd, yyyy');
  } catch {
    return String(isoOrDate);
  }
}

export function formatTimestamp(iso) {
  if (!iso) return '—';
  try {
    const dt = parseISO(iso);
    if (!isValid(dt)) return String(iso);
    return format(dt, 'MMM dd, yyyy · HH:mm');
  } catch {
    return String(iso);
  }
}

export function formatClockTime(iso) {
  if (!iso) return '—';
  try {
    const dt = parseISO(iso);
    if (!isValid(dt)) return '';
    return format(dt, 'HH:mm:ss');
  } catch {
    return '';
  }
}

export function csvCell(value) {
  const str = String(value ?? '');
  const safe = /^[\s]*[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename, headers, rows) {
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((r) => r.map(csvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
