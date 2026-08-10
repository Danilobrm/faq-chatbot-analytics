import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fetchByCategoryDistribution,
  fetchDashboardMetrics,
  fetchTimeseries,
  fetchTopQuestions,
  fetchUnansweredQuestions,
} from './dashboard.ts';

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('fetchTopQuestions', () => {
  it('calls the top-questions endpoint with default limit', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], generatedAt: '' }),
    });

    await fetchTopQuestions();

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/dashboard/top-questions?limit=5',
    );
  });

  it('respects custom limit', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], generatedAt: '' }),
    });

    await fetchTopQuestions(15);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/dashboard/top-questions?limit=15',
    );
  });

  it('throws on non-2xx', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await expect(fetchTopQuestions()).rejects.toThrow('HTTP 500');
  });
});

describe('fetchUnansweredQuestions', () => {
  it('hits the unanswered endpoint', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [{ question: 'q', count: 1 }],
        generatedAt: '',
      }),
    });

    const result = await fetchUnansweredQuestions();

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/dashboard/unanswered-questions?limit=5',
    );
    expect(result.items).toHaveLength(1);
  });
});

describe('fetchDashboardMetrics', () => {
  it('GETs /dashboard/metrics and returns the parsed payload', async () => {
    const payload = {
      totalChats: 10,
      answeredChats: 7,
      responseRate: 0.7,
      unansweredCount: 3,
      totalFaqs: 20,
      totalCategories: 4,
      generatedAt: '2026-08-09T00:00:00.000Z',
    };
    fetchMock.mockResolvedValue({ ok: true, json: async () => payload });

    const result = await fetchDashboardMetrics();

    const url = fetchMock.mock.calls[0]?.[0];
    expect(url).toBe('http://localhost:3000/dashboard/metrics');
    expect(result).toEqual(payload);
  });

  it('throws on non-2xx', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await expect(fetchDashboardMetrics()).rejects.toThrow('HTTP 500');
  });
});

describe('fetchByCategoryDistribution', () => {
  it('GETs /dashboard/by-category', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], generatedAt: '' }),
    });

    await fetchByCategoryDistribution();
    const url = fetchMock.mock.calls[0]?.[0];
    expect(url).toBe('http://localhost:3000/dashboard/by-category');
  });
});

describe('fetchTimeseries', () => {
  it('defaults to days=30, includes tz, and forwards custom values', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], generatedAt: '' }),
    });

    await fetchTimeseries(30, 'America/Sao_Paulo');
    // URLSearchParams encodes the "/" in America/Sao_Paulo as %2F.
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/dashboard/timeseries?days=30&tz=America%2FSao_Paulo',
    );

    await fetchTimeseries(7, 'UTC');
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      'http://localhost:3000/dashboard/timeseries?days=7&tz=UTC',
    );
  });

  it('resolves the browser time zone when tz is not provided', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], generatedAt: '' }),
    });

    await fetchTimeseries();
    const url = fetchMock.mock.calls[0]?.[0] as string;
    // vitest.config pins TZ=UTC, so the resolved zone must be UTC here.
    expect(url).toContain('days=30');
    expect(url).toContain('tz=UTC');
  });
});
