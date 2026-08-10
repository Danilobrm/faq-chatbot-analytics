import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '../test/render.tsx';

// Stub recharts — jsdom has zero-size layout, and we're only asserting on the
// wrapping cards + numeric MetricCards, not on chart pixels.
vi.mock('recharts', () => {
  const passthrough = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  return {
    ResponsiveContainer: passthrough,
    PieChart: passthrough,
    LineChart: passthrough,
    Pie: () => null,
    Cell: () => null,
    Line: () => null,
    CartesianGrid: () => null,
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
    Legend: () => null,
  };
});

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((url: string) => {
    if (url.includes('/dashboard/metrics')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          totalChats: 10,
          answeredChats: 8,
          responseRate: 0.8,
          unansweredCount: 2,
          totalFaqs: 20,
          totalCategories: 4,
          generatedAt: '2026-08-09T00:00:00.000Z',
        }),
      });
    }
    if (url.includes('/dashboard/by-category')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ items: [], generatedAt: '' }),
      });
    }
    if (url.includes('/dashboard/timeseries')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ items: [], generatedAt: '' }),
      });
    }
    if (url.includes('/dashboard/top-questions')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ items: [], generatedAt: '' }),
      });
    }
    if (url.includes('/dashboard/unanswered-questions')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ items: [], generatedAt: '' }),
      });
    }
    return Promise.reject(new Error(`unexpected fetch: ${url}`));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const { default: Dashboard } = await import('./Dashboard.tsx');

describe('Dashboard', () => {
  it('shows metric skeletons while metrics are loading', () => {
    // never-resolving fetch for metrics
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/dashboard/metrics')) return new Promise(() => {});
      return Promise.resolve({
        ok: true,
        json: async () => ({ items: [], generatedAt: '' }),
      });
    });

    renderWithProviders(<Dashboard />);
    // skeleton grid renders 4 aria-busy metric cards
    const busy = document.querySelectorAll('[aria-busy="true"]');
    expect(busy.length).toBeGreaterThanOrEqual(4);
  });

  it('renders real metrics once fetch resolves (responseRate 0.8 => 80%)', async () => {
    renderWithProviders(<Dashboard />);
    await waitFor(() => {
      expect(screen.getByText('80%')).toBeInTheDocument();
    });
    // totalChats = 10, unanswered = 2, totalCategories = 4
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('requests all five dashboard endpoints on mount', async () => {
    renderWithProviders(<Dashboard />);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    const urls = fetchMock.mock.calls.map((c) => c[0] as string);
    expect(urls.some((u) => u.includes('/dashboard/metrics'))).toBe(true);
    expect(urls.some((u) => u.includes('/dashboard/by-category'))).toBe(true);
    expect(urls.some((u) => u.includes('/dashboard/timeseries'))).toBe(true);
    expect(urls.some((u) => u.includes('/dashboard/top-questions'))).toBe(true);
    expect(
      urls.some((u) => u.includes('/dashboard/unanswered-questions')),
    ).toBe(true);
  });
});
