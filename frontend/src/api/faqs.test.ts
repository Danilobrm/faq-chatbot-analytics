import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchFaqs } from './faqs.ts';

const faq = {
  id: 1,
  question: 'Prazo para devolução?',
  answer: 'São 7 dias corridos. O produto precisa estar sem uso.',
  language: 'pt-BR',
  categoryId: 3,
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchFaqs', () => {
  it('unwraps the items envelope', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ items: [faq] }),
    } as Response);

    await expect(fetchFaqs()).resolves.toEqual([faq]);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/api/faqs',
    );
  });

  it('returns an empty list when nothing is published', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    } as Response);

    await expect(fetchFaqs()).resolves.toEqual([]);
  });

  it('throws with the status on a failed request', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 500 } as Response);

    await expect(fetchFaqs()).rejects.toThrow('HTTP 500');
  });
});
