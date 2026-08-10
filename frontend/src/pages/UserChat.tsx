import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { fetchFaqs } from '../api/faqs.ts';
import {
  fetchTenant,
  TenantNotFoundError,
  type PublicTenant,
} from '../api/tenants.ts';
import ChatComposer from '../components/ChatComposer.tsx';
import ChatMessage from '../components/ChatMessage.tsx';
import { buildQuestionCommands } from '../hooks/chatCommands.ts';
import { useChat } from '../hooks/useChat.ts';
import { fill } from '../i18n/fill.ts';
import { useT } from '../i18n/index.tsx';

type TenantStatus = 'loading' | 'ready' | 'notFound' | 'error';

/**
 * As perguntas sugeridas vivem no menu de barra do composer, não em chips
 * soltos ao redor da conversa: o usuário digita `?`, filtra pelo que quer e
 * envia. Fonte é a base publicada DO TENANT — sugerir pergunta que o bot não
 * responde é o caminho mais curto para a primeira frustração.
 *
 * `slug` chega por prop, e não por `useParams()`, para o componente continuar
 * renderizável sem roteador (é assim que os testes o montam).
 */
export default function UserChat({ slug }: { slug: string }) {
  const t = useT();
  const { messages, send, isSending } = useChat({ tenantSlug: slug });
  const [tenant, setTenant] = useState<PublicTenant | null>(null);
  const [status, setStatus] = useState<TenantStatus>('loading');
  const [questions, setQuestions] = useState<
    { id: number; question: string }[]
  >([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');

    fetchTenant(slug)
      .then((found) => {
        if (cancelled) return;
        setTenant(found);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStatus(err instanceof TenantNotFoundError ? 'notFound' : 'error');
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (status !== 'ready') return;
    let cancelled = false;

    fetchFaqs(slug)
      .then((faqs) => {
        if (cancelled) return;
        setQuestions(faqs.map((f) => ({ id: f.id, question: f.question })));
      })
      // Sem sugestões o chat continua inteiro: o usuário digita a pergunta.
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [slug, status]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const commands = useMemo(
    () => buildQuestionCommands(questions, 8, '?'),
    [questions],
  );

  // Slug errado num link compartilhado precisa PARECER slug errado. Redirecionar
  // sozinho faria um erro de digitação passar por falha do sistema.
  if (status === 'notFound' || status === 'error') {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 text-center">
          <h2 className="text-lg font-semibold text-fg">
            {status === 'notFound'
              ? t('tenantPicker.notFound.title')
              : t('userChat.loadError')}
          </h2>
          {status === 'notFound' && (
            <p className="mt-2 text-sm text-fg-muted">
              {fill(t('tenantPicker.notFound.description'), { slug })}
            </p>
          )}
          <Link
            to="/chat"
            className="mt-6 inline-flex items-center justify-center rounded-full border border-line px-4 py-2 text-sm font-medium text-fg transition hover:bg-hover"
          >
            {t('tenantPicker.notFound.back')}
          </Link>
        </div>
      </div>
    );
  }

  const composer = (
    <ChatComposer
      onSubmit={send}
      autoFocus
      disabled={isSending || status !== 'ready'}
      commands={commands}
      commandsTitle={t('userChat.suggestTitle')}
      placeholder={t('userChat.placeholder')}
      commandPrefix="?"
    />
  );

  if (messages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <div className="w-full max-w-2xl">
          {/* Esqueleto no elemento que carrega (o título), não na página. */}
          {status === 'loading' ? (
            <span
              aria-busy="true"
              className="mx-auto mb-8 block h-8 w-64 animate-pulse rounded bg-skeleton"
            />
          ) : (
            <h2 className="mb-8 text-center text-2xl font-medium text-fg sm:text-3xl">
              {tenant
                ? fill(
                    t(
                      tenant.botGender === 'female'
                        ? 'userChat.greetingTenantFemale'
                        : tenant.botGender === 'male'
                          ? 'userChat.greetingTenantMale'
                          : 'userChat.greetingTenant',
                    ),
                    { bot: tenant.botName },
                  )
                : t('userChat.greeting')}
            </h2>
          )}

          {composer}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-6 px-6 py-8">
          {messages.map((m) => (
            <ChatMessage
              key={m.id}
              role={m.role}
              content={m.content}
              pending={m.pending}
              error={m.error}
            />
          ))}
        </div>
      </div>

      <div className="border-t border-line pb-6 pt-4">
        <div className="mx-auto w-full max-w-3xl px-6">{composer}</div>
      </div>
    </div>
  );
}
