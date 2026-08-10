/**
 * Bridge between the CSS custom properties defined in `styles/theme.css`
 * and Recharts, which needs concrete color strings.
 *
 * All colors MUST come from a token. Never hardcode a hex here.
 */

const FALLBACK = {
  accent: '#2563eb',
  success: '#059669',
  warning: '#d97706',
  danger: '#dc2626',
  fg: 'rgba(0, 0, 0, 0.9)',
  fgMuted: 'rgba(0, 0, 0, 0.55)',
  line: 'rgba(0, 0, 0, 0.08)',
  surface: '#f5f5f7',
} as const;

function readVar(name: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value.length > 0 ? value : fallback;
}

export interface ChartTokens {
  accent: string;
  success: string;
  warning: string;
  danger: string;
  fg: string;
  fgMuted: string;
  line: string;
  surface: string;
  /** Ordered palette used to color pie/bar slices when the value alone
   *  does not imply a semantic color. */
  palette: string[];
}

export function readChartTokens(): ChartTokens {
  const accent = readVar('--accent', FALLBACK.accent);
  const success = readVar('--success', FALLBACK.success);
  const warning = readVar('--warning', FALLBACK.warning);
  const danger = readVar('--danger', FALLBACK.danger);
  const fg = readVar('--text-primary', FALLBACK.fg);
  const fgMuted = readVar('--text-secondary', FALLBACK.fgMuted);
  const line = readVar('--border', FALLBACK.line);
  const surface = readVar('--background-card', FALLBACK.surface);

  return {
    accent,
    success,
    warning,
    danger,
    fg,
    fgMuted,
    line,
    surface,
    palette: [accent, success, warning, danger, fgMuted],
  };
}
