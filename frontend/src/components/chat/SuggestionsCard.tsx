import { MessageSquare } from 'lucide-react';

import { useT } from '../../i18n/index.tsx';
import type { SuggestionItem } from '../../hooks/useChat.ts';

interface SuggestionsCardProps {
  items: SuggestionItem[];
  disabled?: boolean;
  onPick: (question: string) => void;
}

export default function SuggestionsCard({
  items,
  disabled,
  onPick,
}: SuggestionsCardProps) {
  const t = useT();
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <MessageSquare
          className="h-4 w-4 flex-none text-fg-muted"
          strokeWidth={1.75}
        />
        <h3 className="text-[13px] font-medium text-fg">
          {t('chat.commands.suggest.title')}
        </h3>
      </header>

      <ul className="flex flex-wrap gap-2 p-3">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(item.question)}
              className="rounded-full border border-line bg-surface px-4 py-1.5 text-[13px] text-fg-muted transition hover:border-line-strong hover:bg-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
            >
              {item.question}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
