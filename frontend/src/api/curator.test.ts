import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DraftRejectedError,
  approveDraft,
  draftFaq,
  fetchPending,
  generateVariations,
  linkToFaq,
} from './curator.ts';

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('fetchPending', () => {
  it('unwraps items array', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [{ question: 'q?' }] }),
    });
    const items = await fetchPending();
    expect(items).toEqual([{ question: 'q?' }]);
  });

  it('throws on non-2xx', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await expect(fetchPending()).rejects.toThrow('HTTP 500');
  });
});

describe('draftFaq', () => {
  it('returns draft on 200', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        question: 'Q?',
        answer: 'A',
        variations: [],
        language: 'pt-BR',
      }),
    });
    const draft = await draftFaq('Q?', 'A');
    expect(draft.question).toBe('Q?');
  });

  it('maps 422 to DraftRejectedError with code/reason', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({ code: 'answer_not_faq', reason: 'não vale' }),
    });

    await expect(draftFaq('Q?', 'kkkk')).rejects.toMatchObject({
      name: 'DraftRejectedError',
      code: 'answer_not_faq',
      reason: 'não vale',
    });
  });

  it('DraftRejectedError falls back to defaults when body is invalid', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => {
        throw new Error('bad json');
      },
    });

    await expect(draftFaq('Q?', 'x')).rejects.toBeInstanceOf(
      DraftRejectedError,
    );
  });
});

describe('approveDraft', () => {
  it('posts merged body including originalQuestion', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 1,
        question: 'Q?',
        answer: 'A',
        language: 'pt-BR',
        resolvedInteractions: 0,
      }),
    });

    await approveDraft(
      { question: 'Q?', answer: 'A', variations: [], language: 'pt-BR' },
      'orig?',
    );

    const call = fetchMock.mock.calls[0]?.[1];
    const body = JSON.parse((call as { body: string }).body);
    expect(body).toMatchObject({ question: 'Q?', originalQuestion: 'orig?' });
  });
});

describe('linkToFaq', () => {
  it('posts question + faqId and returns the linked result', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        faqId: 5,
        question: 'Aceitam Pix?',
        variation: 'posso pagar no pix?',
        resolvedInteractions: 2,
      }),
    });

    const result = await linkToFaq('posso pagar no pix?', 5);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/curator/link',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ question: 'posso pagar no pix?', faqId: 5 }),
      }),
    );
    expect(result.faqId).toBe(5);
    expect(result.resolvedInteractions).toBe(2);
  });

  it('throws on non-2xx', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 });
    await expect(linkToFaq('q?', 99)).rejects.toThrow('HTTP 404');
  });
});

describe('generateVariations', () => {
  it('returns variations array', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ variations: ['a?', 'b?'] }),
    });
    const result = await generateVariations('Q?', 'A');
    expect(result).toEqual(['a?', 'b?']);
  });

  it('maps 422 to DraftRejectedError', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({ code: 'no_content', reason: 'vazio' }),
    });
    await expect(generateVariations('Q?')).rejects.toBeInstanceOf(
      DraftRejectedError,
    );
  });
});
