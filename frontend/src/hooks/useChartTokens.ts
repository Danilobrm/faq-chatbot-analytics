import { useEffect, useState } from 'react';

import {
  readChartTokens,
  type ChartTokens,
} from '../components/dashboard/chartTokens.ts';

/**
 * Chart palette that follows the theme.
 *
 * `useMemo(readChartTokens, [])` snapshots `getComputedStyle` at mount, so a
 * theme flip left the charts painting light-theme ink on the dark canvas until
 * a full reload. There is no theme context to subscribe to — `useTheme` is
 * local `useState` whose only output is the `data-theme` attribute on `<html>`
 * — so the attribute itself is the source of truth, watched here.
 */
/** `readChartTokens` allocates a new object every call — compare by value so a
 *  no-op mutation on `<html>` does not force a chart re-render. */
function sameTokens(a: ChartTokens, b: ChartTokens): boolean {
  return (
    a.accent === b.accent &&
    a.success === b.success &&
    a.warning === b.warning &&
    a.danger === b.danger &&
    a.fg === b.fg &&
    a.fgMuted === b.fgMuted &&
    a.line === b.line &&
    a.surface === b.surface
  );
}

export function useChartTokens(): ChartTokens {
  const [tokens, setTokens] = useState<ChartTokens>(readChartTokens);

  useEffect(() => {
    const sync = () => {
      const next = readChartTokens();
      setTokens((prev) => (sameTokens(prev, next) ? prev : next));
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    // Re-read once on mount: the attribute may have been set between the
    // initial state computation and the effect running.
    sync();
    return () => observer.disconnect();
  }, []);

  return tokens;
}
