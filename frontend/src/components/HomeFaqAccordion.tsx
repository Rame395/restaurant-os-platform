'use client';

import { useState } from 'react';
import type { SiteFaqItem } from '@shabankyo/shared';

export function HomeFaqAccordion({ faqs }: { faqs: SiteFaqItem[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <div className="cms-faq-list">
      {faqs.map((faq, idx) => {
        const isOpen = openIndex === idx;
        return (
          <div key={`${faq.question}-${idx}`} className="cms-faq-item">
            <button
              type="button"
              className="cms-faq-trigger"
              aria-expanded={isOpen}
              onClick={() => setOpenIndex((cur) => (cur === idx ? null : idx))}
            >
              <span>{faq.question}</span>
              <span className="text-[18px] font-medium text-stone" aria-hidden="true">
                {isOpen ? '−' : '+'}
              </span>
            </button>
            {isOpen && <div className="cms-faq-answer">{faq.answer}</div>}
          </div>
        );
      })}
    </div>
  );
}
