'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { SiteConfig } from '@shabankyo/shared';
import { Icon } from './Icon';

export function HomeStoryAccordion({ site }: { site?: SiteConfig }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);

  const eyebrow = site?.storyEyebrow?.trim() || t('h_story');
  const title = site?.storyTitle?.trim() || t('story_title');
  const customParagraphs = (site?.storyParagraphs ?? []).map((p) => p.trim()).filter(Boolean);
  const paragraphs =
    customParagraphs.length > 0 ? customParagraphs : [t('story_p1'), t('story_p2'), t('story_p3')];

  const leadParagraph = paragraphs[0] ?? '';
  const extraParagraphs = paragraphs.slice(1);

  return (
    <div>
      <span className="eyebrow">{eyebrow}</span>
      <h2 className="h2">{title}</h2>
      <p className="lead">{leadParagraph}</p>
      {extraParagraphs.length > 0 && (
        <div className={`more ${open ? 'open' : ''}`} id="storyMore">
          <div>
            {extraParagraphs.map((para, idx) => (
              <p key={idx} className="lead">
                {para}
              </p>
            ))}
          </div>
        </div>
      )}
      <div className="story-cta">
        {extraParagraphs.length > 0 && (
          <button
            type="button"
            className="btn ghost"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="storyMore"
          >
            <span>{open ? t('read_less') : t('read_more')}</span>
            <Icon name={open ? 'minus' : 'plus'} />
          </button>
        )}
        <Link className="link" href="/story">
          <span>{t('full_story')}</span>
          <Icon name="arrow" />
        </Link>
      </div>
    </div>
  );
}
