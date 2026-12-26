import { describe, expect, it } from 'vitest';
import { calendarDays, maskDate, parseDate } from '@finanzas/core/domain/dates';

describe('seletor de datas', () => {
  it('monta 6 semanas começando no domingo', () => {
    const days = calendarDays('2027-02');
    expect(days).toHaveLength(42);
    expect(days[0]).toBe('2027-01-31');
    expect(days[1]).toBe('2027-02-01');
    expect(calendarDays('2026-03')[0]).toBe('2026-03-01');
  });

  it('põe as barras enquanto se digita', () => {
    expect(maskDate('0501')).toBe('05/01');
    expect(maskDate('05012027')).toBe('05/01/2027');
    expect(maskDate('5/1/2027')).toBe('05/01/2027');
    expect(maskDate('05/')).toBe('05/');
    expect(maskDate('05/0')).toBe('05/0');
    expect(maskDate('050120279')).toBe('05/01/2027');
    expect(maskDate('2027-01-05')).toBe('05/01/2027');
    expect(maskDate('abc')).toBe('');
  });

  it('só aceita dia que existe', () => {
    expect(parseDate('05/01/2027')).toBe('2027-01-05');
    expect(parseDate('05/01/27')).toBe('2027-01-05');
    expect(parseDate('29/02/2028')).toBe('2028-02-29');
    expect(parseDate('29/02/2027')).toBeNull();
    expect(parseDate('31/04/2027')).toBeNull();
    expect(parseDate('05/13/2027')).toBeNull();
    expect(parseDate('05/01/202')).toBeNull();
  });
});
