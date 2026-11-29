import { describe, expect, it } from 'vitest';
import { formatRate, parsePercent, rateToInput } from './rate';

describe('rate', () => {
  it('parses percent strings exactly', () => {
    expect(parsePercent('24.99')).toBe(0.2499);
    expect(parsePercent('24.99%')).toBe(0.2499);
    expect(parsePercent('0')).toBe(0);
    expect(parsePercent('6.875')).toBe(0.06875);
    expect(parsePercent('-1')).toBeNull();
    expect(parsePercent('abc')).toBeNull();
    expect(parsePercent('')).toBeNull();
  });
  it('formats', () => {
    expect(formatRate(0.2499)).toBe('24.99%');
    expect(formatRate(0.2)).toBe('20%');
    expect(formatRate(0)).toBe('0%');
    expect(rateToInput(0.06875)).toBe('6.875');
    expect(rateToInput(undefined)).toBe('');
  });
});
