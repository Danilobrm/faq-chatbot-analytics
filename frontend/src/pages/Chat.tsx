import { useEffect, useMemo, useRef, useState } from 'react';
import { FlaskConical } from 'lucide-react';

import { fetchFaqs } from '../api/faqs.ts';
import ChatComposer from '../components/ChatComposer.tsx';
import ChatMessage from '../components/ChatMessage.tsx';
import AnswerCtaCard from '../components/chat/AnswerCtaCard.tsx';
import ConfirmAnswerCard from '../components/chat/ConfirmAnswerCard.tsx';
import FaqListCard from '../components/chat/FaqListCard.tsx';
import PendingQuestionsCard from '../components/chat/PendingQuestionsCard.tsx';
import SuggestionsCard from '../components/chat/SuggestionsCard.tsx';
import {
  buildQuestionCommands,
  CHAT_COMMANDS,
  type ChatCommand,
} from '../hooks/chatCommands.ts';
import {
  useChat,
  type ChatMessage as ChatMessageModel,
} from '../hooks/useChat.ts';
import { useT } from '../i18n/index.tsx';

const ANSWER_MAX_LENGTH = 2000;
const MESSAGE_MAX_LENGTH = 500;
const FAQ_SUBMENU_PREFIX = '/faq ';

function TestBanner() {
  const t = useT();
  return (
    <div className="flex items-center gap-3 border-b border-line bg-warning-bg px-6 py-2.5">
      <span className="flex h-6 w-6 flex-none items-center justify-center rounded-md bg-warning-bg-strong text-warning-fg">
        <FlaskConical className="h-3.5 w-3.5" strokeWidth={2} />
      </span>
      <div className="flex flex-col leading-tight sm:flex-row sm:items-baseline sm:gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-warning-fg">
          {t('adminChat.banner')}
        </span>
        <span className="text-xs text-fg-muted">
          {t('adminChat.bannerHint')}
        </span>
      </div>
    </div>
  );
}

export default function Chat() {
  const t = useT();
  const {
    messages,
    send,
    isSending,
    phase,
    pickPending,
    pickSuggestion,
    confirmAnswer,
    cancelAnswer,
  } = useChat({ curator: true });
  const scrollRef = useRef<HTMLDivElement>(null);

  const [composerValue, setComposerValue] = useState('');
  const [faqQuestions, setFaqQuestions] = useState<
    { id: number; question: string }[]
  >([]);

  // Pre-fetch das sugestões no mount: o submenu `/faq ` precisa da lista
  // pronta na hora em que o curador digita, senão o popup fica vazio no
  // primeiro frame — pior UX do que o custo dessa chamada.
  useEffect(() => {
    let cancelled = false;
    fetchFaqs()
      .then((faqs) => {
        if (cancelled) return;
        setFaqQuestions(faqs.map((f) => ({ id: f.id, question: f.question })));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const busy = isSending || phase === 'submitting';

  // No submenu de `/faq`, o composer mostra as perguntas publicadas — o
  // usuário filtra por texto depois do espaço, como no chat do usuário.
  const composerCommands = useMemo<readonly ChatCommand[]>(() => {
    if (composerValue.startsWith(FAQ_SUBMENU_PREFIX)) {
      return buildQuestionCommands(faqQuestions, 20);
    }
    return CHAT_COMMANDS;
  }, [composerValue, faqQuestions]);

  // No submenu, o matcher precisa ver só o que vem depois de `/faq `. Assim
  // digitar `/faq pix` filtra sugestões, sem exigir que os triggers das
  // perguntas comecem por `/faq`.
  const matchValue = composerValue.startsWith(FAQ_SUBMENU_PREFIX)
    ? `/${composerValue.slice(FAQ_SUBMENU_PREFIX.length)}`
    : composerValue;

  const renderCard = (message: ChatMessageModel) => {
    const card = message.card;
    if (!card) return null;

    if (card.kind === 'pending') {
      return (
        <PendingQuestionsCard
          items={card.items}
          disabled={busy || phase !== 'idle'}
          onPick={pickPending}
        />
      );
    }

    if (card.kind === 'faqs') {
      return <FaqListCard items={card.items} />;
    }

    if (card.kind === 'suggestions') {
      return (
        <SuggestionsCard
          items={card.items}
          disabled={busy}
          onPick={pickSuggestion}
        />
      );
    }

    if (card.kind === 'answerCta') {
      return (
        <AnswerCtaCard
          question={card.question}
          disabled={busy || phase !== 'idle'}
          onAnswer={(question) =>
            pickPending({
              question,
              askedCount: 1,
              lastAskedAt: new Date().toISOString(),
              lastSimilarity: null,
            })
          }
        />
      );
    }

    if (card.kind !== 'confirm') return null;

    return (
      <ConfirmAnswerCard
        question={card.question}
        answer={card.answer}
        disabled={busy || phase !== 'awaiting_confirm'}
        onConfirm={() => void confirmAnswer()}
        onCancel={cancelAnswer}
      />
    );
  };

  const renderMessages = () =>
    messages.map((m) => (
      <div key={m.id} className="space-y-3">
        {(m.content.length > 0 || m.pending) && (
          <ChatMessage
            role={m.role}
            content={m.content}
            pending={m.pending}
            error={m.error}
          />
        )}
        {renderCard(m)}
      </div>
    ));

  const composer = (
    <ChatComposer
      onSubmit={send}
      autoFocus
      disabled={busy}
      value={composerValue}
      onValueChange={setComposerValue}
      matchValue={matchValue}
      commands={composerCommands}
      maxLength={
        phase === 'awaiting_answer' ? ANSWER_MAX_LENGTH : MESSAGE_MAX_LENGTH
      }
      placeholder={
        phase === 'awaiting_answer' ? t('chat.curator.answerLabel') : undefined
      }
    />
  );

  if (messages.length === 0) {
    return (
      <div className="flex h-full flex-col">
        <TestBanner />
        <div className="flex flex-1 items-center justify-center px-6">
          <div className="w-full max-w-2xl">
            <div className="mb-8 flex flex-col items-center gap-3 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-warning-bg-strong text-warning-fg">
                <FlaskConical className="h-6 w-6" strokeWidth={1.75} />
              </span>
              <h2 className="text-2xl font-medium text-fg sm:text-3xl">
                {t('adminChat.greeting')}
              </h2>
              <p className="max-w-md text-sm text-fg-muted">
                {t('adminChat.subtitle')}
              </p>
            </div>
            {composer}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <TestBanner />
      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-6 px-6 py-8">
          {renderMessages()}
        </div>
      </div>

      <div className="border-t border-line pb-6 pt-4">
        <div className="mx-auto w-full max-w-3xl px-6">{composer}</div>
      </div>
    </div>
  );
}
