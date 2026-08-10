import { Inbox, MessageSquarePlus } from 'lucide-react';

import type { PendingQuestion } from '../../api/curator.ts';
import { fill } from '../../i18n/fill.ts';
import { useI18n } from '../../i18n/index.tsx';

interface PendingQuestionsCardProps {
  items: PendingQuestion[];
  disabled?: boolean;
  onPick: (item: PendingQuestion) => void;
}

export default function PendingQuestionsCard({
  items,
  disabled = false,
  onPick,
}: PendingQuestionsCardProps) {
  const { locale, t } = useI18n();

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <Inbox className="h-4 w-4 flex-none text-fg-muted" strokeWidth={1.75} />
        <h3 className="text-[13px] font-medium text-fg">
          {t('chat.curator.pendingTitle')}
        </h3>
      </header>

      <ul className="divide-y divide-line">
        {items.map((item) => (
          <li
            key={item.clusterId ?? item.question}
            className="flex items-start justify-between gap-3 px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="text-[14px] text-fg">{item.question}</p>
              <p className="text-[11px] text-fg-subtle">
                {fill(t('chat.curator.summary'), {
                  count: item.askedCount,
                  date: new Date(item.lastAskedAt).toLocaleString(locale),
                })}
              </p>

              {(item.variants?.length ?? 0) > 0 && (
                <div className="mt-1.5">
                  <p className="text-[11px] text-fg-subtle">
                    {t('chat.curator.variants')}
                  </p>
                  <ul className="ml-4 list-disc text-[12px] text-fg-muted">
                    {(item.variants ?? []).map((variant) => (
                      <li key={variant}>{variant}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(item)}
              className="inline-flex flex-none items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-[12px] text-fg-muted transition hover:bg-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={2} />
              {t('chat.curator.answer')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
