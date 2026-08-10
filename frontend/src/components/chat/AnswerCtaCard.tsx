import { PlusCircle } from 'lucide-react';

import { useT } from '../../i18n/index.tsx';

interface AnswerCtaCardProps {
  question: string;
  disabled?: boolean;
  onAnswer: (question: string) => void;
}

/**
 * Botão ao lado do fallback "Ainda não tenho essa resposta na base." Levar o
 * curador direto pro fluxo de resposta com a própria pergunta como alvo, sem
 * precisar chamar `/pendentes`.
 */
export default function AnswerCtaCard({
  question,
  disabled,
  onAnswer,
}: AnswerCtaCardProps) {
  const t = useT();
  return (
    <div className="flex">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onAnswer(question)}
        className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-1.5 text-[13px] text-fg-muted transition hover:border-line-strong hover:bg-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
      >
        <PlusCircle className="h-4 w-4" strokeWidth={1.75} />
        {t('chat.curator.answerNow')}
      </button>
    </div>
  );
}
