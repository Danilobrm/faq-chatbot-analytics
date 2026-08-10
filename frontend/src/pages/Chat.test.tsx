import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders, screen, waitFor } from '../test/render.tsx';

vi.mock('../api/chat.ts', () => ({
  sendChatMessage: vi.fn(),
}));

vi.mock('../api/faqs.ts', () => ({
  fetchFaqs: vi.fn(),
}));

vi.mock('../api/curator.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/curator.ts')>();
  return {
    ...actual,
    fetchPending: vi.fn(),
    draftFaq: vi.fn(),
    approveDraft: vi.fn(),
    generateVariations: vi.fn(),
  };
});

import {
  approveDraft,
  draftFaq,
  DraftRejectedError,
  fetchPending,
  generateVariations,
} from '../api/curator.ts';

import { fetchFaqs } from '../api/faqs.ts';

import Chat from './Chat.tsx';

const fetchPendingMock = vi.mocked(fetchPending);
const draftFaqMock = vi.mocked(draftFaq);
const approveDraftMock = vi.mocked(approveDraft);
const generateVariationsMock = vi.mocked(generateVariations);
const fetchFaqsMock = vi.mocked(fetchFaqs);

// O comando /pendentes passa pelo mesmo atraso de "digitando" das respostas
// normais (600ms + 1200ms), então as buscas precisam esperar mais que o
// timeout padrão de 1s do Testing Library.
const TYPING = { timeout: 5000 };
const SLOW_TEST = { timeout: 15000 };

const pendingItem = {
  question: 'Vocês entregam em Portugal?',
  askedCount: 8,
  lastAskedAt: '2026-08-01T12:00:00Z',
  lastSimilarity: 0.4,
  clusterId: 3,
  variants: ['Fazem entrega pra Portugal?'],
};

/** O menu lista vários comandos — escolhe pelo gatilho. */
function pickCommandOption(name: RegExp) {
  return screen.findByRole('option', { name });
}

function renderChat() {
  return renderWithProviders(
    <MemoryRouter>
      <Chat />
    </MemoryRouter>,
  );
}

/** Passos 1 e 2 do fluxo: comando de barra → escolher a pergunta. */
async function openPendingAndPick() {
  renderChat();
  await userEvent.type(screen.getByRole('textbox'), '/');
  await userEvent.click(await pickCommandOption(/\/pendentes/));
  await userEvent.click(
    await screen.findByRole('button', { name: 'Responder' }, TYPING),
  );
}

/** Texto ajustado pela IA no passo de validação. */
const adjustedDraft = {
  question: 'Vocês entregam em Portugal?',
  answer: 'Sim, entregamos em Portugal.',
  variations: ['Entregam para Portugal?'],
  language: 'pt-BR',
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchPendingMock.mockResolvedValue([pendingItem]);
  draftFaqMock.mockResolvedValue(adjustedDraft);
  generateVariationsMock.mockResolvedValue(['Entregam para Portugal?']);
  // O pre-fetch do submenu `/faq ` roda no mount de toda renderização.
  fetchFaqsMock.mockResolvedValue([]);
});

describe('Chat — menu de comandos', () => {
  it('opens the command menu when the user types a slash', async () => {
    renderChat();

    await userEvent.type(screen.getByRole('textbox'), '/');

    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    expect(screen.getByText('/pendentes')).toBeInTheDocument();
  });

  it('does not open the menu for ordinary text', async () => {
    renderChat();

    await userEvent.type(screen.getByRole('textbox'), 'oi');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it(
    'lists the unanswered questions with their cluster variants',
    SLOW_TEST,
    async () => {
      renderChat();
      await userEvent.type(screen.getByRole('textbox'), '/');
      await userEvent.click(await pickCommandOption(/\/pendentes/));

      expect(
        await screen.findByText('Vocês entregam em Portugal?', {}, TYPING),
      ).toBeInTheDocument();
      expect(screen.getByText('Também perguntaram assim:')).toBeInTheDocument();
      expect(
        screen.getByText('Fazem entrega pra Portugal?'),
      ).toBeInTheDocument();
    },
  );

  it('shows the empty state when the queue is clear', SLOW_TEST, async () => {
    fetchPendingMock.mockResolvedValue([]);
    renderChat();

    await userEvent.type(screen.getByRole('textbox'), '/');
    await userEvent.click(await pickCommandOption(/\/pendentes/));

    expect(
      await screen.findByText(/Nenhuma pergunta pendente/, {}, TYPING),
    ).toBeInTheDocument();
  });

  it('reports a failure to load the queue', SLOW_TEST, async () => {
    fetchPendingMock.mockRejectedValue(new Error('HTTP 500'));
    renderChat();

    await userEvent.type(screen.getByRole('textbox'), '/');
    await userEvent.click(await pickCommandOption(/\/pendentes/));

    expect(
      await screen.findByText(
        'Não foi possível carregar as perguntas.',
        {},
        TYPING,
      ),
    ).toBeInTheDocument();
  });
});

describe('Chat — fluxo de responder', () => {
  it(
    'asks for the answer after the curator picks a question',
    SLOW_TEST,
    async () => {
      await openPendingAndPick();

      expect(
        await screen.findByText(
          'Certo. O que devo responder para "Vocês entregam em Portugal?"?',
        ),
      ).toBeInTheDocument();
    },
  );

  it(
    'adjusts the text and asks for validation without publishing',
    SLOW_TEST,
    async () => {
      await openPendingAndPick();

      await userEvent.type(screen.getByRole('textbox'), 'sim entrega');
      await userEvent.keyboard('{Enter}');

      // A IA ajusta o texto e devolve a proposta em linguagem natural.
      expect(
        await screen.findByText(/Ajustei assim/, {}, TYPING),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/Sim, entregamos em Portugal\./, {}, TYPING),
      ).toBeInTheDocument();
      expect(draftFaqMock).toHaveBeenCalledWith(
        'Vocês entregam em Portugal?',
        'sim entrega',
      );
      // Ajustar não grava nada.
      expect(approveDraftMock).not.toHaveBeenCalled();
      // A confirmação é por texto: o curador responde "sim" ou "não".
      expect(screen.getByRole('textbox')).toBeEnabled();
    },
  );

  it('publishes only after the confirmation', SLOW_TEST, async () => {
    approveDraftMock.mockResolvedValue({
      id: 12,
      question: 'Vocês entregam em Portugal?',
      answer: 'Sim, entregamos em Portugal.',
      language: 'pt-BR',
      resolvedInteractions: 8,
      promotedVariations: 2,
    });

    await openPendingAndPick();
    await userEvent.type(screen.getByRole('textbox'), 'sim entrega');
    await userEvent.keyboard('{Enter}');
    await screen.findByText(/Ajustei assim/, {}, TYPING);
    await userEvent.type(screen.getByRole('textbox'), 'sim');
    await userEvent.keyboard('{Enter}');

    await waitFor(() => {
      expect(approveDraftMock).toHaveBeenCalledWith(
        {
          question: 'Vocês entregam em Portugal?',
          answer: 'Sim, entregamos em Portugal.',
          variations: ['Entregam para Portugal?'],
          language: 'pt-BR',
        },
        'Vocês entregam em Portugal?',
      );
    });
    // Variações vieram do ajuste — publicar não chama a IA de novo.
    expect(generateVariationsMock).not.toHaveBeenCalled();
    expect(draftFaqMock).toHaveBeenCalledTimes(1);

    expect(
      await screen.findByText(/FAQ #12 publicada e associada à pergunta/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/8 pergunta\(s\) saíram da fila/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/2 fraseado\(s\) real\(is\) viraram variações/),
    ).toBeInTheDocument();
  });

  it('saves nothing when the curator cancels', SLOW_TEST, async () => {
    await openPendingAndPick();
    await userEvent.type(screen.getByRole('textbox'), 'sim entrega');
    await userEvent.keyboard('{Enter}');
    await screen.findByText(/Ajustei assim/, {}, TYPING);
    await userEvent.type(screen.getByRole('textbox'), 'não');
    await userEvent.keyboard('{Enter}');

    expect(
      await screen.findByText('Ok, cancelei. Nada foi publicado.'),
    ).toBeInTheDocument();
    expect(approveDraftMock).not.toHaveBeenCalled();
  });

  it(
    'asks for a rewrite when the AI rejects the typed answer',
    SLOW_TEST,
    async () => {
      draftFaqMock.mockRejectedValue(
        new DraftRejectedError('answer_not_faq', 'raw reason'),
      );

      await openPendingAndPick();
      await userEvent.type(screen.getByRole('textbox'), 'kkkkk');
      await userEvent.keyboard('{Enter}');

      expect(
        await screen.findByText(/Reescreva a resposta e envie de novo/, {}, TYPING),
      ).toBeInTheDocument();
      // Sem cartão: não há proposta para validar, o curador reescreve.
      expect(
        screen.queryByRole('button', { name: 'Confirmar e publicar' }),
      ).not.toBeInTheDocument();
      expect(approveDraftMock).not.toHaveBeenCalled();
      // Composer segue no modo resposta.
      expect(screen.getByPlaceholderText('Resposta')).toBeInTheDocument();
    },
  );

  it(
    'shows the localized rejection and keeps the answer for a retry',
    SLOW_TEST,
    async () => {
      approveDraftMock.mockRejectedValue(
        new DraftRejectedError('question_not_faq', 'raw reason'),
      );

      await openPendingAndPick();
      await userEvent.type(screen.getByRole('textbox'), 'sim entrega');
      await userEvent.keyboard('{Enter}');
      await screen.findByText(/Ajustei assim/, {}, TYPING);
      await userEvent.type(screen.getByRole('textbox'), 'sim');
      await userEvent.keyboard('{Enter}');

      expect(
        await screen.findByText(/A pergunta parece uma gíria ou teste/),
      ).toBeInTheDocument();
      // Segue em awaiting_confirm: o texto ajustado não se perde na recusa,
      // então basta responder "sim" de novo depois de corrigir.
      expect(screen.getByRole('textbox')).toBeEnabled();
    },
  );
});

describe('Chat — descoberta do comando', () => {
  it('tells the curator about the slash shortcut in the composer', async () => {
    renderChat();

    expect(
      screen.getByPlaceholderText('Pergunte ou digite / para ver os comandos'),
    ).toBeInTheDocument();
  });

  it(
    'swaps the hint for the answer label while waiting for an answer',
    SLOW_TEST,
    async () => {
      await openPendingAndPick();

      expect(
        await screen.findByPlaceholderText('Resposta', {}, TYPING),
      ).toBeInTheDocument();
    },
  );
});

describe('Chat — comando /respostas', () => {
  const faq = {
    id: 4,
    question: 'Prazo para devolução de produto',
    answer:
      'Você tem até 7 dias corridos após o recebimento. O produto precisa estar sem uso.',
    language: 'pt-BR',
    categoryId: 3,
  };

  async function runFaqsCommand() {
    renderChat();
    await userEvent.type(screen.getByRole('textbox'), '/');
    await userEvent.click(await pickCommandOption(/\/respostas/));
  }

  it('lists published FAQs with the answer', SLOW_TEST, async () => {
    fetchFaqsMock.mockResolvedValue([faq]);
    await runFaqsCommand();

    expect(
      await screen.findByText('Prazo para devolução de produto', {}, TYPING),
    ).toBeInTheDocument();
    expect(screen.getByText(faq.answer)).toBeInTheDocument();
    expect(screen.getByText('1 FAQ(s) publicada(s).')).toBeInTheDocument();
  });

  it('shows the empty state when nothing is published', SLOW_TEST, async () => {
    fetchFaqsMock.mockResolvedValue([]);
    await runFaqsCommand();

    expect(
      await screen.findByText(/Nenhuma FAQ publicada ainda/, {}, TYPING),
    ).toBeInTheDocument();
  });

  it('reports a failure to load the FAQs', SLOW_TEST, async () => {
    fetchFaqsMock.mockRejectedValue(new Error('HTTP 500'));
    await runFaqsCommand();

    expect(
      await screen.findByText('Não foi possível carregar as FAQs.', {}, TYPING),
    ).toBeInTheDocument();
  });
});
