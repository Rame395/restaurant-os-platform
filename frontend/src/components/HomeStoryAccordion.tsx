'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Icon } from './Icon';

export function HomeStoryAccordion() {
  const t = useTranslations();
  const [open, setOpen] = useState(false);

  return (
    <div>
      <span className="eyebrow">{t('h_story')}</span>
      <h2 className="h2">{t('story_title')}</h2>
      <p className="lead">{t('story_p1')}</p>
      <div className={`more ${open ? 'open' : ''}`} id="storyMore">
        <div>
          <p className="lead">{t('story_p2')}</p>
          <p className="lead">{t('story_p3')}</p>
        </div>
      </div>
      <div className="story-cta">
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
        <Link className="link" href="/story">
          <span>{t('full_story')}</span>
          <Icon name="arrow" />
        </Link>
      </div>
    </div>
  );
}
