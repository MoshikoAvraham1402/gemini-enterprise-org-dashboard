import { describe, expect, it } from 'vitest';
import {
  csvCell,
  formatCompact,
  formatCurrency,
  formatNumber,
  formatPct,
  formatReadableDate,
} from './formatters';

describe('formatters', () => {
  it('formats compact numbers cleanly', () => {
    expect(formatCompact(0)).toBe('0');
    expect(formatCompact(950)).toBe('950');
    expect(formatCompact(1500)).toBe('1.5K');
    expect(formatCompact(2500000)).toBe('2.50M');
    expect(formatCompact(3400000000)).toBe('3.40B');
    expect(formatCompact(Number.NaN)).toBe('0');
  });

  it('formats numbers, currencies, percentages, and dates', () => {
    expect(formatNumber(12345)).toBe('12,345');
    expect(formatCurrency(12.5)).toBe('$12.50');
    expect(formatCurrency(1234.56)).toBe('$1,234.56');
    expect(formatPct(42.345, 1)).toBe('42.3%');
    expect(formatReadableDate('2026-11-18')).toBe('Nov 18, 2026');
    expect(formatReadableDate('')).toBe('—');
  });

  it('neutralizes CSV formula injection payloads and escapes quotes', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe('"\'=HYPERLINK(""http://evil"")"');
    expect(csvCell('  +CMD|calc')).toBe('"\'  +CMD|calc"');
    expect(csvCell('-1+1')).toBe('"\'-1+1"');
    expect(csvCell('@SUM(A1:A2)')).toBe('"\'@SUM(A1:A2)"');
    expect(csvCell('alice@acme.example')).toBe('"alice@acme.example"');
  });
});
