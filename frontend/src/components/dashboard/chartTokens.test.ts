import { describe, expect, it } from 'vitest';

import { readChartTokens } from './chartTokens.ts';

describe('readChartTokens', () => {
  it('returns a full palette of at least 4 distinct colors', () => {
    const tokens = readChartTokens();
    expect(tokens.palette.length).toBeGreaterThanOrEqual(4);
    const unique = new Set(tokens.palette);
    // At least accent/success/warning/danger differ in the fallback and in
    // the default light theme; a collapsed palette would be a token bug.
    expect(unique.size).toBeGreaterThanOrEqual(4);
  });

  it('every core color is a non-empty string', () => {
    const tokens = readChartTokens();
    for (const key of [
      'accent',
      'success',
      'warning',
      'danger',
      'fg',
      'fgMuted',
      'line',
      'surface',
    ] as const) {
      expect(typeof tokens[key]).toBe('string');
      expect(tokens[key].length).toBeGreaterThan(0);
    }
  });
});
