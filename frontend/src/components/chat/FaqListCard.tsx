import { BookOpen } from 'lucide-react';

import type { Faq } from '../../api/faqs.ts';
import { useT } from '../../i18n/index.tsx';

function FaqRow({ faq }: { faq: Faq }) {
  return (
    <li className="px-4 py-3">
      <p className="text-[14px] text-fg">
        <span className="text-fg-subtle">#{faq.id}</span> {faq.question}
      </p>
      <p className="mt-1 whitespace-pre-wrap text-[13px] text-fg-muted">
        {faq.answer}
      </p>
    </li>
  );
}

export default function FaqListCard({ items }: { items: Faq[] }) {
  const t = useT();

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <BookOpen
          className="h-4 w-4 flex-none text-fg-muted"
          strokeWidth={1.75}
        />
        <h3 className="text-[13px] font-medium text-fg">
          {t('chat.faqs.title')}
        </h3>
      </header>

      <ul className="divide-y divide-line">
        {items.map((faq) => (
          <FaqRow key={faq.id} faq={faq} />
        ))}
      </ul>
    </section>
  );
}
