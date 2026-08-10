import { Check, X } from 'lucide-react';

import { useT } from '../../i18n/index.tsx';

interface ConfirmAnswerCardProps {
  question: string;
  answer: string;
  disabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmAnswerCard({
  question,
  answer,
  disabled = false,
  onConfirm,
  onCancel,
}: ConfirmAnswerCardProps) {
  const t = useT();

  return (
    <section className="rounded-2xl border border-line bg-surface px-4 py-3">
      <dl className="space-y-2 text-[14px]">
        <div>
          <dt className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">
            {t('chat.curator.questionLabel')}
          </dt>
          <dd className="text-fg">{question}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">
            {t('chat.curator.answerLabel')}
          </dt>
          <dd className="whitespace-pre-wrap text-fg">{answer}</dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={onConfirm}
          className="inline-flex items-center gap-1 rounded-md bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-fg transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Check className="h-3.5 w-3.5" strokeWidth={2} />
          {t('chat.curator.confirm')}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onCancel}
          className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-muted transition hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2} />
          {t('chat.curator.cancel')}
        </button>
      </div>
    </section>
  );
}
