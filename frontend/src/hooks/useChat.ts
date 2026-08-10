import { useCallback, useRef, useState } from 'react';

import { sendChatMessage } from '../api/chat.ts';
import {
  approveDraft,
  draftFaq,
  DraftRejectedError,
  fetchPending,
  generateVariations,
  type PendingQuestion,
} from '../api/curator.ts';
import { fetchFaqs, type Faq } from '../api/faqs.ts';
import type { ChatRole } from '../components/ChatMessage.tsx';
import { fill } from '../i18n/fill.ts';
import { useI18n } from '../i18n/index.tsx';

import { resolveCommand } from './chatCommands.ts';

/**
 * Resolve `chat.errors.<code>`, caindo no texto genérico quando o backend
 * manda um código que esta versão do frontend ainda não conhece. `t` devolve a
 * própria chave quando não encontra — daí a comparação.
 */
function chatErrorText(t: (key: string) => string, code?: string): string {
  if (!code) return t('chat.error');
  const key = `chat.errors.${code}`;
  const text = t(key);
  return text === key ? t('chat.error') : text;
}

/**
 * Cartões interativos que a curadoria injeta na conversa. Ficam no mesmo
 * stream das mensagens de texto para o fluxo ser uma conversa só, não um
 * formulário disfarçado de chat.
 */
export interface SuggestionItem {
  id: number;
  question: string;
}

export type ChatCard =
  | { kind: 'pending'; items: PendingQuestion[] }
  | { kind: 'confirm'; question: string; answer: string }
  | { kind: 'faqs'; items: Faq[] }
  | { kind: 'suggestions'; items: SuggestionItem[] }
  /** Atalho no admin: pergunta sem resposta vira alvo de curadoria com 1 clique. */
  | { kind: 'answerCta'; question: string };

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  card?: ChatCard;
  pending?: boolean;
  error?: boolean;
}

/**
 * `awaiting_answer` — o curador escolheu a pergunta, a próxima mensagem dele
 * é a resposta. `polishing` — a IA está ajustando o texto bruto.
 * `awaiting_confirm` — texto já ajustado, falta o curador validar.
 * Nada é gravado antes da confirmação.
 */
export type CuratorPhase =
  | 'idle'
  | 'awaiting_answer'
  | 'polishing'
  | 'awaiting_confirm'
  | 'submitting';

const SHOW_TYPING_AFTER_MS = 600;
const MIN_TYPING_VISIBLE_MS = 1200;
const PENDING_LIMIT = 20;
const CURATOR_LANGUAGE = 'pt-BR';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Rascunho devolvido pelo passo de ajuste, antes de qualquer escrita. */
interface AdjustedDraft {
  question: string;
  answer: string;
  variations: string[];
}

/**
 * Códigos que dependem da ENTRADA (pergunta/resposta que o curador digitou).
 * Bloqueiam o fluxo porque só o curador pode corrigir. Os demais códigos são
 * falha da SAÍDA da IA (JSON ruim, resposta vazia): aí seguimos com o texto
 * bruto em vez de descartar o trabalho já digitado.
 */
const INPUT_REJECTIONS = new Set([
  'question_is_greeting',
  'question_not_faq',
  'answer_not_faq',
  'emoji_only',
  'no_content',
  'llm_rejected',
]);

export interface UseChatOptions {
  /** Habilita comandos de barra e o fluxo de responder perguntas. */
  curator?: boolean;
  /**
   * Tenant do chat público, vindo de `/chat/:slug`. No modo curador o tenant
   * sai do JWT, então este campo fica de fora das chamadas.
   */
  tenantSlug?: string;
}

export function useChat({ curator = false, tenantSlug }: UseChatOptions = {}) {
  const { t } = useI18n();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [phase, setPhase] = useState<CuratorPhase>('idle');
  const sessionIdRef = useRef<string | undefined>(undefined);
  const targetRef = useRef<PendingQuestion | null>(null);
  /** Texto já ajustado pela IA, aguardando validação do curador. */
  const draftRef = useRef<AdjustedDraft | null>(null);

  const pushUser = (content: string): void => {
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: 'user', content },
    ]);
  };

  const pushAssistant = (patch: Omit<ChatMessage, 'id' | 'role'>): void => {
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: 'assistant', ...patch },
    ]);
  };

  const pushAssistantPending = (content: string): string => {
    const id = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id, role: 'assistant', content, pending: true },
    ]);
    return id;
  };

  const patchAssistant = (id: string, patch: Partial<ChatMessage>): void => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...patch, pending: false } : m)),
    );
  };

  const resetFlow = (): void => {
    targetRef.current = null;
    draftRef.current = null;
    setPhase('idle');
  };

  const runChat = async (message: string): Promise<void> => {
    pushUser(message);

    const replySettled = sendChatMessage(message, {
      sessionId: sessionIdRef.current,
      mode: curator ? 'admin' : 'user',
      ...(curator ? {} : { tenantSlug }),
    }).then(
      (reply) => ({ ok: true as const, reply }),
      (err: unknown) => ({ ok: false as const, err }),
    );

    await sleep(SHOW_TYPING_AFTER_MS);
    const assistantId = pushAssistantPending('');
    const typingShownAt = Date.now();

    const result = await replySettled;
    const remaining = MIN_TYPING_VISIBLE_MS - (Date.now() - typingShownAt);
    if (remaining > 0) await sleep(remaining);

    if (result.ok) {
      sessionIdRef.current = result.reply.sessionId ?? sessionIdRef.current;

      // Erro chega com HTTP 200 e `status: 'error'`: o texto exibido sai do
      // `code`, nunca do `reply` do servidor — mensagem de driver não vira
      // bolha de chat e a UX fica traduzível.
      if (result.reply.status !== 'ok') {
        patchAssistant(assistantId, {
          content: chatErrorText(t, result.reply.code),
          error: true,
        });
        return;
      }

      // CTA de "responder agora" só faz sentido pra pergunta de negócio sem
      // resposta — não pra saudação, identidade ou junk (`provider ===
      // 'intent-gate'`), que já têm fala pronta da persona.
      const offerAnswerCta =
        curator &&
        result.reply.matched === false &&
        result.reply.provider === 'retrieval';
      patchAssistant(assistantId, {
        content: result.reply.reply,
        card: offerAnswerCta
          ? { kind: 'answerCta', question: message }
          : undefined,
      });
    } else {
      // O detalhe da exceção fica no console; a bolha mostra texto traduzido.
      console.error('Chat request failed:', result.err);
      patchAssistant(assistantId, {
        content: t('chat.error'),
        error: true,
      });
    }
  };

  const runPendingCommand = async (trigger: string): Promise<void> => {
    pushUser(trigger);

    const fetchSettled = fetchPending(PENDING_LIMIT).then(
      (items) => ({ ok: true as const, items }),
      (err: unknown) => ({ ok: false as const, err }),
    );

    await sleep(SHOW_TYPING_AFTER_MS);
    const assistantId = pushAssistantPending(t('chat.curator.loading'));
    const typingShownAt = Date.now();

    const result = await fetchSettled;
    const remaining = MIN_TYPING_VISIBLE_MS - (Date.now() - typingShownAt);
    if (remaining > 0) await sleep(remaining);

    if (result.ok) {
      patchAssistant(assistantId, {
        content: result.items.length === 0 ? t('chat.curator.empty') : '',
        card:
          result.items.length === 0
            ? undefined
            : { kind: 'pending', items: result.items },
      });
    } else {
      patchAssistant(assistantId, {
        content: t('chat.curator.loadError'),
        error: true,
      });
    }
  };

  const runSuggestCommand = async (trigger: string): Promise<void> => {
    pushUser(trigger);

    const fetchSettled = fetchFaqs(curator ? undefined : tenantSlug).then(
      (items) => ({ ok: true as const, items }),
      (err: unknown) => ({ ok: false as const, err }),
    );

    await sleep(SHOW_TYPING_AFTER_MS);
    const assistantId = pushAssistantPending(t('chat.commands.suggest.loading'));
    const typingShownAt = Date.now();

    const result = await fetchSettled;
    const remaining = MIN_TYPING_VISIBLE_MS - (Date.now() - typingShownAt);
    if (remaining > 0) await sleep(remaining);

    if (!result.ok) {
      patchAssistant(assistantId, {
        content: t('chat.commands.suggest.loadError'),
        error: true,
      });
      return;
    }

    if (result.items.length === 0) {
      patchAssistant(assistantId, {
        content: t('chat.commands.suggest.empty'),
      });
      return;
    }

    patchAssistant(assistantId, {
      content: t('chat.commands.suggest.picked'),
      card: {
        kind: 'suggestions',
        items: result.items.map((f) => ({ id: f.id, question: f.question })),
      },
    });
  };

  const runFaqsCommand = async (trigger: string): Promise<void> => {
    pushUser(trigger);

    const fetchSettled = fetchFaqs(curator ? undefined : tenantSlug).then(
      (items) => ({ ok: true as const, items }),
      (err: unknown) => ({ ok: false as const, err }),
    );

    await sleep(SHOW_TYPING_AFTER_MS);
    const assistantId = pushAssistantPending(t('chat.faqs.loading'));
    const typingShownAt = Date.now();

    const result = await fetchSettled;
    const remaining = MIN_TYPING_VISIBLE_MS - (Date.now() - typingShownAt);
    if (remaining > 0) await sleep(remaining);

    if (!result.ok) {
      patchAssistant(assistantId, {
        content: t('chat.faqs.loadError'),
        error: true,
      });
      return;
    }

    patchAssistant(assistantId, {
      content:
        result.items.length === 0
          ? t('chat.faqs.empty')
          : fill(t('chat.faqs.count'), { count: result.items.length }),
      card:
        result.items.length === 0
          ? undefined
          : { kind: 'faqs', items: result.items },
    });
  };

  /** Passo 2: curador escolheu a pergunta; o chat pede a resposta. */
  const pickPending = useCallback(
    (item: PendingQuestion): void => {
      targetRef.current = item;
      draftRef.current = null;
      setPhase('awaiting_answer');
      pushUser(fill(t('chat.curator.picked'), { question: item.question }));
      pushAssistant({
        content: fill(t('chat.curator.askAnswer'), {
          question: item.question,
        }),
      });
    },
    [t],
  );

  const rejectionMessage = (err: DraftRejectedError): string => {
    const key = `chat.curator.rejected.${err.code}`;
    const localized = t(key);
    return `${t('chat.curator.rejected.prefix')} ${
      localized === key ? err.reason : localized
    }`;
  };

  /**
   * Passo 4: resposta escrita. A IA ajusta o texto AGORA e devolve a pergunta
   * canônica + a resposta polida para validação — nada é gravado ainda.
   * Sem atraso artificial de "digitando": o curador está parado esperando o
   * ajuste, cada ms de teatro aqui é latência pura.
   */
  const captureAnswer = async (answer: string): Promise<void> => {
    const target = targetRef.current;
    if (!target) return;
    pushUser(answer);
    setPhase('polishing');
    const assistantId = pushAssistantPending(t('chat.curator.polishing'));

    let question = target.question;
    let polished = answer;
    let variations: string[] = [];
    let degraded = false;

    try {
      const draft = await draftFaq(target.question, answer);
      question = draft.question || target.question;
      polished = draft.answer || answer;
      variations = draft.variations ?? [];
    } catch (err) {
      if (err instanceof DraftRejectedError && INPUT_REJECTIONS.has(err.code)) {
        patchAssistant(assistantId, {
          content: `${rejectionMessage(err)} ${t('chat.curator.rewrite')}`,
          error: true,
        });
        // Continua esperando resposta: o curador reescreve e tenta de novo.
        setPhase('awaiting_answer');
        return;
      }
      console.warn('Ajuste falhou, seguindo com o texto bruto:', err);
      degraded = true;
    }

    draftRef.current = { question, answer: polished, variations };
    setPhase('awaiting_confirm');
    // Uma frase só, sem card duplicado abaixo: a curadoria confirma em texto
    // ("sim" / "não"). Duas variantes exclusivas — o texto nunca diz que
    // ajustou E que não conseguiu ajustar ao mesmo tempo.
    const contentKey = degraded
      ? 'chat.curator.confirmRawFallback'
      : 'chat.curator.confirmAdjusted';
    const mainText = fill(t(contentKey), { question, answer: polished });
    // Variações só entram se a IA de fato gerou (raw fallback = sem
    // variações). O curador vê como as pessoas podem perguntar antes de
    // publicar — evita surpresa de match errado depois.
    const variationsBlock =
      variations.length > 0
        ? `\n\n${t('chat.curator.confirmVariations')}\n${variations
            .map((v) => `• ${v}`)
            .join('\n')}`
        : '';
    patchAssistant(assistantId, {
      content: `${mainText}${variationsBlock}`,
    });
  };

  // Parser mínimo pt-BR. Palavras isoladas para não pegar respostas longas
  // que por acaso contenham "sim" ou "não" no meio.
  const CONFIRM_RX =
    /^\s*(sim|s|ok|pode|publica|publicar|confirma|confirmar|manda|mandar|isso)\s*[!.]*\s*$/i;
  const CANCEL_RX = /^\s*(nao|não|n|cancela|cancelar|para|parar)\s*[!.]*\s*$/i;

  type ConfirmChoice = 'confirm' | 'cancel' | 'unclear';
  const parseConfirm = (text: string): ConfirmChoice => {
    if (CONFIRM_RX.test(text)) return 'confirm';
    if (CANCEL_RX.test(text)) return 'cancel';
    return 'unclear';
  };

  /** Passo 6: o curador validou o texto ajustado — só aqui algo é gravado. */
  const confirmAnswer = useCallback(async (): Promise<void> => {
    const target = targetRef.current;
    const draft = draftRef.current;
    if (!target || !draft) return;

    setPhase('submitting');
    const assistantId = pushAssistantPending(t('chat.curator.publishing'));

    try {
      // O ajuste já devolveu as variações na mesma chamada. Só cai no
      // endpoint dedicado se ele tiver falhado (publicação do texto bruto).
      const variations =
        draft.variations.length > 0
          ? draft.variations
          : await generateVariations(draft.question, draft.answer);

      const faq = await approveDraft(
        {
          question: draft.question,
          answer: draft.answer,
          variations,
          language: CURATOR_LANGUAGE,
        },
        // Pergunta real do usuário: é por ela que a fila é fechada.
        target.question,
      );

      const parts = [fill(t('chat.curator.published'), { id: faq.id })];
      if (faq.resolvedInteractions > 0) {
        parts.push(
          fill(t('chat.curator.resolved'), {
            count: faq.resolvedInteractions,
          }),
        );
      }
      if ((faq.promotedVariations ?? 0) > 0) {
        parts.push(
          fill(t('chat.curator.promoted'), {
            count: faq.promotedVariations ?? 0,
          }),
        );
      }

      patchAssistant(assistantId, { content: parts.join(' ') });
      resetFlow();
    } catch (err) {
      patchAssistant(assistantId, {
        content:
          err instanceof DraftRejectedError
            ? rejectionMessage(err)
            : t('chat.curator.error'),
        error: true,
      });
      // Volta para a confirmação: a resposta digitada não se perde.
      setPhase('awaiting_confirm');
    }
  }, [t]);

  const cancelAnswer = useCallback((): void => {
    pushAssistant({ content: t('chat.curator.cancelled') });
    resetFlow();
  }, [t]);

  /** Curador clicou numa sugestão de /faq — envia como pergunta normal. */
  const pickSuggestion = useCallback(
    (question: string): void => {
      void (async () => {
        setIsSending(true);
        try {
          await runChat(question);
        } finally {
          setIsSending(false);
        }
      })();
    },
    [],
  );

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isSending) return;

      setIsSending(true);
      try {
        const command = curator ? resolveCommand(trimmed) : null;
        // Comando novo = intenção nova. Se o curador estava no meio de um
        // fluxo de resposta/confirmação, esse fluxo foi abandonado — libera o
        // phase pra próximo /pendentes voltar a permitir clique.
        if (command && phase !== 'idle' && phase !== 'submitting') {
          resetFlow();
        }
        if (command?.id === 'pending') {
          await runPendingCommand(command.trigger);
        } else if (command?.id === 'faqs') {
          await runFaqsCommand(command.trigger);
        } else if (command?.id === 'suggest') {
          await runSuggestCommand(command.trigger);
        } else if (curator && phase === 'awaiting_answer') {
          await captureAnswer(trimmed);
        } else if (curator && phase === 'awaiting_confirm') {
          pushUser(trimmed);
          const choice = parseConfirm(trimmed);
          if (choice === 'confirm') {
            await confirmAnswer();
          } else if (choice === 'cancel') {
            cancelAnswer();
          } else {
            pushAssistant({ content: t('chat.curator.confirmUnclear') });
          }
        } else {
          await runChat(trimmed);
        }
      } finally {
        setIsSending(false);
      }
    },
    [curator, isSending, phase, t, tenantSlug],
  );

  return {
    messages,
    send,
    isSending,
    phase,
    pickPending,
    pickSuggestion,
    confirmAnswer,
    cancelAnswer,
  };
}
