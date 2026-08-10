import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { useChartTokens } from './useChartTokens.ts';

/**
 * jsdom does not resolve `@theme inline` tokens, so the palette is injected as
 * plain custom properties per theme — enough to prove the hook re-reads them.
 */
function installThemeStylesheet() {
  const style = document.createElement('style');
  style.dataset.testStyle = 'chart-tokens';
  style.textContent = `
    :root { --accent: rgb(1, 1, 1); --text-secondary: rgb(2, 2, 2); }
    :root[data-theme="dark"] { --accent: rgb(9, 9, 9); --text-secondary: rgb(8, 8, 8); }
  `;
  document.head.appendChild(style);
}

afterEach(() => {
  document.head
    .querySelectorAll('[data-test-style="chart-tokens"]')
    .forEach((node) => node.remove());
  delete document.documentElement.dataset.theme;
});

describe('useChartTokens', () => {
  it('re-reads the tokens when data-theme flips', async () => {
    installThemeStylesheet();
    document.documentElement.dataset.theme = 'light';

    const { result } = renderHook(() => useChartTokens());
    const light = result.current.accent;
    expect(light).toBe('rgb(1, 1, 1)');

    // O toggle de tema só troca o atributo no <html> — não há contexto para
    // assinar, então é o atributo que precisa disparar a releitura. Antes,
    // `useMemo(readChartTokens, [])` congelava a paleta clara no canvas escuro.
    await act(async () => {
      document.documentElement.dataset.theme = 'dark';
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.accent).toBe('rgb(9, 9, 9)');
    expect(result.current.fgMuted).toBe('rgb(8, 8, 8)');
  });

  it('stops observing after unmount', async () => {
    installThemeStylesheet();
    document.documentElement.dataset.theme = 'light';

    const { result, unmount } = renderHook(() => useChartTokens());
    unmount();

    await act(async () => {
      document.documentElement.dataset.theme = 'dark';
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.accent).toBe('rgb(1, 1, 1)');
  });
});
