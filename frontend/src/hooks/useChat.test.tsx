import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/chat.ts', () => ({
  sendChatMessage: vi.fn(),
}));

vi.mock('../api/curator.ts', async () => {
  const actual =
    await vi.importActual<typeof import('../api/curator.ts')>(
      '../api/curator.ts',
    );
  return {
    ...actual,
    fetchPending: vi.fn(),
    draftFaq: vi.fn(),
    approveDraft: vi.fn(),
    generateVariations: vi.fn(),
  };
});

import { sendChatMessage } from '../api/chat.ts';
import {
  approveDraft,
  draftFaq,
  DraftRejectedError,
  generateVariations,
  type PendingQuestion,
} from '../api/curator.ts';
import { I18nProvider } from '../i18n/index.tsx';

import { useChat } from './useChat.ts';

const sendChatMessageMock = vi.mocked(sendChatMessage);
const draftFaqMock = vi.mocked(draftFaq);
const approveDraftMock = vi.mocked(approveDraft);
const generateVariationsMock = vi.mocked(generateVariations);

const PENDING: PendingQuestion = {
  question: 'aceitam pix?',
  askedCount: 3,
  lastAskedAt: '2026-08-01T10:00:00.000Z',
  lastSimilarity: 0.4,
};

function wrapper({ children }: { children: ReactNode }) {
  return <I18nProvider>{children}</I18nProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useChat', () => {
  it(
    'stores user message and assistant reply, forwarding sessionId',
    { timeout: 10000 },
    async () => {
      sendChatMessageMock.mockResolvedValue({
        status: 'ok',
        reply: 'Resposta aprovada.',
        provider: 'retrieval',
        sessionId: 'sess-1',
        matched: true,
      });

      const { result } = renderHook(() => useChat(), { wrapper });

      await act(async () => {
        await result.current.send('como rastrear meu pedido?');
      });

      expect(sendChatMessageMock).toHaveBeenCalledWith(
        'como rastrear meu pedido?',
        { sessionId: undefined, mode: 'user', tenantSlug: undefined },
      );
      expect(result.current.messages[0]?.role).toBe('user');
      expect(result.current.messages.at(-1)?.content).toBe(
        'Resposta aprovada.',
      );

      await act(async () => {
        await result.current.send('e o prazo de entrega?');
      });

      // sessionId da primeira resposta é propagado na segunda chamada
      expect(sendChatMessageMock).toHaveBeenLastCalledWith(
        'e o prazo de entrega?',
        { sessionId: 'sess-1', mode: 'user', tenantSlug: undefined },
      );
    },
  );

  it(
    'flags the assistant message as error without echoing the exception',
    { timeout: 10000 },
    async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      sendChatMessageMock.mockRejectedValue(
        new Error('HTTP 500 connect ECONNREFUSED 10.0.1.7:5432'),
      );

      const { result } = renderHook(() => useChat(), { wrapper });

      await act(async () => {
        await result.current.send('pergunta qualquer');
      });

      const last = result.current.messages.at(-1);
      expect(last?.role).toBe('assistant');
      expect(last?.error).toBe(true);
      expect(last?.content).not.toContain('ECONNREFUSED');
      expect(last?.content).toBe(
        'Falha ao consultar o assistente. Tente novamente.',
      );
      expect(logged).toHaveBeenCalled();
      logged.mockRestore();
    },
  );

  // O backend responde HTTP 200 com `status: 'error'`; sem tratar esse caso a
  // bolha renderizava o `reply` do servidor, que carregava texto de driver.
  it(
    'renders the i18n text for an error status instead of the server reply',
    { timeout: 10000 },
    async () => {
      sendChatMessageMock.mockResolvedValue({
        status: 'error',
        reply: 'connect ECONNREFUSED 127.0.0.1:11434',
        code: 'retrieval_unavailable',
        provider: 'retrieval',
        sessionId: 'sess-9',
        matched: false,
      });

      const { result } = renderHook(() => useChat(), { wrapper });

      await act(async () => {
        await result.current.send('pergunta qualquer');
      });

      const last = result.current.messages.at(-1);
      expect(last?.error).toBe(true);
      expect(last?.content).not.toContain('ECONNREFUSED');
      expect(last?.content).toBe(
        'A busca de respostas está indisponível no momento. Tente novamente em instantes.',
      );
    },
  );

  it(
    'falls back to the generic text for an unknown error code',
    { timeout: 10000 },
    async () => {
      sendChatMessageMock.mockResolvedValue({
        status: 'error',
        reply: 'whatever',
        code: 'code_from_a_newer_backend',
        provider: 'retrieval',
        sessionId: 'sess-10',
        matched: false,
      });

      const { result } = renderHook(() => useChat(), { wrapper });

      await act(async () => {
        await result.current.send('pergunta qualquer');
      });

      expect(result.current.messages.at(-1)?.content).toBe(
        'Falha ao consultar o assistente. Tente novamente.',
      );
    },
  );
});

describe('useChat — fluxo de curadoria', () => {
  const renderCurator = () =>
    renderHook(() => useChat({ curator: true }), { wrapper });

  it('ajusta o texto antes de pedir confirmação e não grava nada', async () => {
    draftFaqMock.mockResolvedValue({
      question: 'Vocês aceitam Pix?',
      answer: 'Sim, aceitamos Pix como forma de pagamento.',
      variations: ['Dá para pagar com Pix?', 'Tem Pix?'],
      language: 'pt-BR',
    });

    const { result } = renderCurator();

    act(() => result.current.pickPending(PENDING));
    expect(result.current.phase).toBe('awaiting_answer');

    await act(async () => {
      await result.current.send('sim aceita');
    });

    expect(draftFaqMock).toHaveBeenCalledWith('aceitam pix?', 'sim aceita');
    // Ajuste é só proposta: nada é publicado antes da confirmação.
    expect(approveDraftMock).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('awaiting_confirm');

    const last = result.current.messages.at(-1);
    expect(last?.content).toContain('Vocês aceitam Pix?');
    expect(last?.content).toContain(
      'Sim, aceitamos Pix como forma de pagamento.',
    );
    expect(last?.card).toBeUndefined();
  });

  it('publica o texto ajustado reusando as variações do ajuste', async () => {
    draftFaqMock.mockResolvedValue({
      question: 'Vocês aceitam Pix?',
      answer: 'Sim, aceitamos Pix como forma de pagamento.',
      variations: ['Dá para pagar com Pix?'],
      language: 'pt-BR',
    });
    approveDraftMock.mockResolvedValue({
      id: 7,
      question: 'Vocês aceitam Pix?',
      answer: 'Sim, aceitamos Pix como forma de pagamento.',
      language: 'pt-BR',
      resolvedInteractions: 2,
      promotedVariations: 1,
    });

    const { result } = renderCurator();

    act(() => result.current.pickPending(PENDING));
    await act(async () => {
      await result.current.send('sim aceita');
    });
    await act(async () => {
      await result.current.confirmAnswer();
    });

    expect(approveDraftMock).toHaveBeenCalledWith(
      {
        question: 'Vocês aceitam Pix?',
        answer: 'Sim, aceitamos Pix como forma de pagamento.',
        variations: ['Dá para pagar com Pix?'],
        language: 'pt-BR',
      },
      'aceitam pix?',
    );
    // Variações já vieram do ajuste — nenhuma segunda chamada de LLM.
    expect(generateVariationsMock).not.toHaveBeenCalled();
    expect(draftFaqMock).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('idle');
    expect(result.current.messages.at(-1)?.content).toContain('#7');
  });

  it('confirma por texto ("sim") sem repetir o ajuste', async () => {
    draftFaqMock.mockResolvedValue({
      question: 'Vocês aceitam Pix?',
      answer: 'Sim, aceitamos Pix.',
      variations: ['Tem Pix?'],
      language: 'pt-BR',
    });
    approveDraftMock.mockResolvedValue({
      id: 9,
      question: 'Vocês aceitam Pix?',
      answer: 'Sim, aceitamos Pix.',
      language: 'pt-BR',
      resolvedInteractions: 0,
    });

    const { result } = renderCurator();

    act(() => result.current.pickPending(PENDING));
    await act(async () => {
      await result.current.send('sim aceita');
    });
    await act(async () => {
      await result.current.send('sim');
    });

    expect(draftFaqMock).toHaveBeenCalledTimes(1);
    expect(approveDraftMock).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('idle');
  });

  it('volta para awaiting_answer quando a IA rejeita a entrada', async () => {
    draftFaqMock.mockRejectedValue(
      new DraftRejectedError('answer_not_faq', 'Resposta não parece FAQ.'),
    );

    const { result } = renderCurator();

    act(() => result.current.pickPending(PENDING));
    await act(async () => {
      await result.current.send('kkkk');
    });

    const last = result.current.messages.at(-1);
    expect(last?.error).toBe(true);
    expect(last?.card).toBeUndefined();
    expect(result.current.phase).toBe('awaiting_answer');
    expect(approveDraftMock).not.toHaveBeenCalled();
  });

  it('cai para o texto bruto quando o ajuste falha por rede', async () => {
    draftFaqMock.mockRejectedValue(new Error('HTTP 500'));

    const { result } = renderCurator();

    act(() => result.current.pickPending(PENDING));
    await act(async () => {
      await result.current.send('sim, aceitamos Pix');
    });

    expect(result.current.phase).toBe('awaiting_confirm');
    // Fallback bruto: confirma em texto, com a pergunta e a resposta originais.
    const last = result.current.messages.at(-1);
    expect(last?.card).toBeUndefined();
    expect(last?.content).toContain('aceitam pix?');
    expect(last?.content).toContain('sim, aceitamos Pix');
  });

  it('gera variações no publish quando o ajuste degradou', async () => {
    draftFaqMock.mockRejectedValue(new Error('HTTP 500'));
    generateVariationsMock.mockResolvedValue(['Tem Pix?']);
    approveDraftMock.mockResolvedValue({
      id: 11,
      question: 'aceitam pix?',
      answer: 'sim, aceitamos Pix',
      language: 'pt-BR',
      resolvedInteractions: 0,
    });

    const { result } = renderCurator();

    act(() => result.current.pickPending(PENDING));
    await act(async () => {
      await result.current.send('sim, aceitamos Pix');
    });
    await act(async () => {
      await result.current.confirmAnswer();
    });

    expect(generateVariationsMock).toHaveBeenCalledWith(
      'aceitam pix?',
      'sim, aceitamos Pix',
    );
    expect(approveDraftMock).toHaveBeenCalledTimes(1);
  });
});
