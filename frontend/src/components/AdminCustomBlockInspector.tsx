'use client';

import type {
  HomeSectionBlock,
  SiteBlockAlign,
  SiteBlockSpacing,
  SiteBlockSurface,
  SiteImageHeight,
  SiteImagePosition,
  SiteSurfaceTone,
} from '@shabankyo/shared';
import { uploadAdminMedia } from '@/lib/media-upload';
import { compressBrandImageFile, StudioImageField } from './AdminMediaLibraryModal';

interface AdminCustomBlockInspectorProps {
  section: HomeSectionBlock;
  mediaConfigured: boolean;
  uploadingKey: string | null;
  setUploadingKey: (k: string | null) => void;
  onUpdate: (patch: Partial<HomeSectionBlock>) => void;
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}

export function AdminCustomBlockInspector({
  section,
  mediaConfigured,
  uploadingKey,
  setUploadingKey,
  onUpdate,
  onFlash,
  onError,
}: AdminCustomBlockInspectorProps) {
  return (
    <div className="grid gap-3">
      {/* Universal Section Style Bar (not needed on full-bleed IMAGE_BANNER surface except spacing) */}
      <div className="p-2.5 rounded-[4px] border border-line bg-canvas grid grid-cols-3 gap-2">
        {section.type !== 'IMAGE_BANNER' && section.type !== 'CTA_BANNER' ? (
          <label className="field">
            <span>Background</span>
            <select
              value={section.surface}
              onChange={(e) => onUpdate({ surface: e.target.value as SiteBlockSurface })}
            >
              <option value="AUTO">Auto</option>
              <option value="CANVAS">Canvas</option>
              <option value="LINEN">Linen</option>
              <option value="DARK">Dark Ink</option>
              <option value="ACCENT">Accent</option>
            </select>
          </label>
        ) : (
          <div className="field">
            <span>Alignment</span>
            <select
              value={section.align}
              onChange={(e) => onUpdate({ align: e.target.value as SiteBlockAlign })}
            >
              <option value="LEFT">Left</option>
              <option value="CENTER">Center</option>
            </select>
          </div>
        )}
        {section.type !== 'IMAGE_BANNER' && section.type !== 'CTA_BANNER' && (
          <label className="field">
            <span>Alignment</span>
            <select
              value={section.align}
              onChange={(e) => onUpdate({ align: e.target.value as SiteBlockAlign })}
            >
              <option value="LEFT">Left</option>
              <option value="CENTER">Center</option>
            </select>
          </label>
        )}
        <label className="field">
          <span>Spacing</span>
          <select
            value={section.spacing}
            onChange={(e) => onUpdate({ spacing: e.target.value as SiteBlockSpacing })}
          >
            <option value="COMPACT">Compact</option>
            <option value="NORMAL">Standard</option>
            <option value="SPACIOUS">Spacious</option>
          </select>
        </label>
      </div>

      {/* RICH_SPLIT */}
      {section.type === 'RICH_SPLIT' && (
        <div className="grid gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Eyebrow</span>
              <input
                maxLength={80}
                value={section.eyebrow}
                onChange={(e) => onUpdate({ eyebrow: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Photo Side</span>
              <select
                value={section.imagePosition}
                onChange={(e) =>
                  onUpdate({ imagePosition: e.target.value as SiteImagePosition })
                }
              >
                <option value="RIGHT">Image on Right</option>
                <option value="LEFT">Image on Left</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Heading</span>
            <input
              maxLength={120}
              value={section.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Lead Subtitle</span>
            <input
              maxLength={320}
              value={section.subtitle}
              onChange={(e) => onUpdate({ subtitle: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Body Copy (blank line between paragraphs)</span>
            <textarea
              rows={4}
              maxLength={3000}
              value={section.body}
              onChange={(e) => onUpdate({ body: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Checklist Bullets (1 per line, up to 8)</span>
            <textarea
              rows={3}
              value={section.bullets.join('\n')}
              onChange={(e) =>
                onUpdate({
                  bullets: e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .slice(0, 8),
                })
              }
              placeholder="Dedicated event host&#10;Vegan & Halal set menus&#10;Flexible corkage"
            />
          </label>
          <StudioImageField
            label="Featured Photo"
            value={section.imageUrl}
            uploading={uploadingKey === `split-${section.id}`}
            mediaConfigured={mediaConfigured}
            maxDim={1400}
            onChange={(next) => onUpdate({ imageUrl: next })}
            onUploadStart={() => setUploadingKey(`split-${section.id}`)}
            onUploadEnd={() => setUploadingKey(null)}
            onFlash={onFlash}
            onError={onError}
          />
          <label className="field">
            <span>Photo Caption (optional)</span>
            <input
              maxLength={140}
              value={section.imageCaption}
              onChange={(e) => onUpdate({ imageCaption: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Primary CTA Label</span>
              <input
                maxLength={40}
                value={section.ctaLabel}
                onChange={(e) => onUpdate({ ctaLabel: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Primary CTA Link</span>
              <input
                maxLength={300}
                value={section.ctaHref}
                onChange={(e) => onUpdate({ ctaHref: e.target.value })}
                placeholder="/contact"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Secondary CTA Label</span>
              <input
                maxLength={40}
                value={section.secondaryCtaLabel}
                onChange={(e) => onUpdate({ secondaryCtaLabel: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Secondary CTA Link</span>
              <input
                maxLength={300}
                value={section.secondaryCtaHref}
                onChange={(e) => onUpdate({ secondaryCtaHref: e.target.value })}
                placeholder="/menu"
              />
            </label>
          </div>
        </div>
      )}

      {/* IMAGE_BANNER */}
      {section.type === 'IMAGE_BANNER' && (
        <div className="grid gap-2.5">
          <StudioImageField
            label="Full-Width Banner Photo"
            value={section.imageUrl}
            uploading={uploadingKey === `banner-${section.id}`}
            mediaConfigured={mediaConfigured}
            maxDim={1600}
            onChange={(next) => onUpdate({ imageUrl: next })}
            onUploadStart={() => setUploadingKey(`banner-${section.id}`)}
            onUploadEnd={() => setUploadingKey(null)}
            onFlash={onFlash}
            onError={onError}
          />
          <label className="field">
            <span>Banner Height</span>
            <select
              value={section.imageHeight}
              onChange={(e) => onUpdate({ imageHeight: e.target.value as SiteImageHeight })}
            >
              <option value="SHORT">Compact Strip</option>
              <option value="MEDIUM">Standard Banner</option>
              <option value="TALL">Tall Showcase</option>
            </select>
          </label>
          <label className="field">
            <span>Eyebrow</span>
            <input
              maxLength={80}
              value={section.eyebrow}
              onChange={(e) => onUpdate({ eyebrow: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Headline</span>
            <input
              maxLength={120}
              value={section.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Subtitle</span>
            <textarea
              rows={2}
              maxLength={320}
              value={section.subtitle}
              onChange={(e) => onUpdate({ subtitle: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Button Label</span>
              <input
                maxLength={40}
                value={section.ctaLabel}
                onChange={(e) => onUpdate({ ctaLabel: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Button Link</span>
              <input
                maxLength={300}
                value={section.ctaHref}
                onChange={(e) => onUpdate({ ctaHref: e.target.value })}
                placeholder="/reservations"
              />
            </label>
          </div>
        </div>
      )}

      {/* FEATURE_GRID */}
      {section.type === 'FEATURE_GRID' && (
        <div className="grid gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Eyebrow</span>
              <input
                maxLength={80}
                value={section.eyebrow}
                onChange={(e) => onUpdate({ eyebrow: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Columns</span>
              <select
                value={section.columns}
                onChange={(e) => onUpdate({ columns: Number(e.target.value) })}
              >
                <option value={2}>2 columns</option>
                <option value={3}>3 columns</option>
                <option value={4}>4 columns</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Section Title</span>
            <input
              maxLength={120}
              value={section.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Subtitle (optional)</span>
            <input
              maxLength={320}
              value={section.subtitle}
              onChange={(e) => onUpdate({ subtitle: e.target.value })}
            />
          </label>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[12px] font-semibold text-stone">
              Cards ({section.cards.length}/8)
            </span>
            <button
              type="button"
              className="btn ghost sm"
              disabled={section.cards.length >= 8}
              onClick={() =>
                onUpdate({
                  cards: [
                    ...section.cards,
                    {
                      eyebrow: '',
                      title: `Feature ${section.cards.length + 1}`,
                      body: 'Highlight a menu category, dining space, or service detail.',
                      imageUrl: null,
                      linkLabel: '',
                      linkHref: '',
                    },
                  ],
                })
              }
            >
              + Add Card
            </button>
          </div>

          {section.cards.map((card, cIdx) => (
            <div
              key={cIdx}
              className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-ink">Card #{cIdx + 1}</span>
                <button
                  type="button"
                  className="mini text-crimson"
                  onClick={() =>
                    onUpdate({ cards: section.cards.filter((_, i) => i !== cIdx) })
                  }
                >
                  Remove
                </button>
              </div>
              <StudioImageField
                label="Card Photo (optional)"
                value={card.imageUrl}
                uploading={uploadingKey === `card-${section.id}-${cIdx}`}
                mediaConfigured={mediaConfigured}
                maxDim={1000}
                onChange={(next) =>
                  onUpdate({
                    cards: section.cards.map((x, i) =>
                      i === cIdx ? { ...x, imageUrl: next } : x,
                    ),
                  })
                }
                onUploadStart={() => setUploadingKey(`card-${section.id}-${cIdx}`)}
                onUploadEnd={() => setUploadingKey(null)}
                onFlash={onFlash}
                onError={onError}
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="field">
                  <span>Eyebrow</span>
                  <input
                    maxLength={40}
                    value={card.eyebrow}
                    onChange={(e) =>
                      onUpdate({
                        cards: section.cards.map((x, i) =>
                          i === cIdx ? { ...x, eyebrow: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Card Title</span>
                  <input
                    maxLength={80}
                    value={card.title}
                    onChange={(e) =>
                      onUpdate({
                        cards: section.cards.map((x, i) =>
                          i === cIdx ? { ...x, title: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
              </div>
              <label className="field">
                <span>Body Text</span>
                <textarea
                  rows={2}
                  maxLength={360}
                  value={card.body}
                  onChange={(e) =>
                    onUpdate({
                      cards: section.cards.map((x, i) =>
                        i === cIdx ? { ...x, body: e.target.value } : x,
                      ),
                    })
                  }
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="field">
                  <span>Link Label</span>
                  <input
                    maxLength={40}
                    value={card.linkLabel}
                    onChange={(e) =>
                      onUpdate({
                        cards: section.cards.map((x, i) =>
                          i === cIdx ? { ...x, linkLabel: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Link URL</span>
                  <input
                    maxLength={300}
                    value={card.linkHref}
                    onChange={(e) =>
                      onUpdate({
                        cards: section.cards.map((x, i) =>
                          i === cIdx ? { ...x, linkHref: e.target.value } : x,
                        ),
                      })
                    }
                    placeholder="/menu"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* RICH_TEXT */}
      {section.type === 'RICH_TEXT' && (
        <div className="grid gap-2.5">
          <label className="field">
            <span>Eyebrow</span>
            <input
              maxLength={80}
              value={section.eyebrow}
              onChange={(e) => onUpdate({ eyebrow: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Heading</span>
            <input
              maxLength={120}
              value={section.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Subtitle (optional)</span>
            <input
              maxLength={320}
              value={section.subtitle}
              onChange={(e) => onUpdate({ subtitle: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Article / Copy (blank line between paragraphs)</span>
            <textarea
              rows={6}
              maxLength={3000}
              value={section.body}
              onChange={(e) => onUpdate({ body: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Button Label (optional)</span>
              <input
                maxLength={40}
                value={section.ctaLabel}
                onChange={(e) => onUpdate({ ctaLabel: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Button Link</span>
              <input
                maxLength={300}
                value={section.ctaHref}
                onChange={(e) => onUpdate({ ctaHref: e.target.value })}
              />
            </label>
          </div>
        </div>
      )}

      {/* GALLERY (up to 12 photos + batch multi-upload) */}
      {section.type === 'GALLERY' && (
        <div className="grid gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Section Title</span>
              <input
                maxLength={120}
                value={section.title}
                onChange={(e) => onUpdate({ title: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Columns</span>
              <select
                value={section.columns}
                onChange={(e) => onUpdate({ columns: Number(e.target.value) })}
              >
                <option value={2}>2 columns</option>
                <option value={3}>3 columns</option>
                <option value={4}>4 columns</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Subtitle (optional)</span>
            <input
              maxLength={320}
              value={section.subtitle}
              onChange={(e) => onUpdate({ subtitle: e.target.value })}
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[12px] font-semibold text-stone">
              Photos ({section.photos.length}/12)
            </span>
            <div className="flex gap-1.5">
              <label className="btn sm cursor-pointer">
                {uploadingKey === `batch-${section.id}` ? 'Uploading…' : 'Batch Upload'}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  disabled={
                    section.photos.length >= 12 || uploadingKey === `batch-${section.id}`
                  }
                  onChange={async (e) => {
                    const files = Array.from(e.target.files ?? []).slice(
                      0,
                      12 - section.photos.length,
                    );
                    e.target.value = '';
                    if (files.length === 0) return;
                    setUploadingKey(`batch-${section.id}`);
                    try {
                      const added: Array<{ imageUrl: string; caption: string }> = [];
                      for (const file of files) {
                        const uploaded = await uploadAdminMedia(file, 'brand');
                        const url = uploaded
                          ? uploaded.url
                          : await compressBrandImageFile(file, 1200);
                        added.push({ imageUrl: url, caption: '' });
                      }
                      onUpdate({ photos: [...section.photos, ...added] });
                      onFlash(`Added ${added.length} gallery photo(s)`);
                    } catch (err) {
                      onError(err);
                    } finally {
                      setUploadingKey(null);
                    }
                  }}
                />
              </label>
              <button
                type="button"
                className="btn ghost sm"
                disabled={section.photos.length >= 12}
                onClick={() =>
                  onUpdate({ photos: [...section.photos, { imageUrl: '', caption: '' }] })
                }
              >
                + Single Slot
              </button>
            </div>
          </div>

          {section.photos.map((photo, pIdx) => (
            <div
              key={pIdx}
              className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-ink">Photo #{pIdx + 1}</span>
                <button
                  type="button"
                  className="mini text-crimson"
                  onClick={() =>
                    onUpdate({ photos: section.photos.filter((_, i) => i !== pIdx) })
                  }
                >
                  Remove
                </button>
              </div>
              <StudioImageField
                label="Image"
                value={photo.imageUrl || null}
                uploading={uploadingKey === `gal-${section.id}-${pIdx}`}
                mediaConfigured={mediaConfigured}
                maxDim={1200}
                onChange={(next) =>
                  onUpdate({
                    photos: section.photos.map((x, i) =>
                      i === pIdx ? { ...x, imageUrl: next ?? '' } : x,
                    ),
                  })
                }
                onUploadStart={() => setUploadingKey(`gal-${section.id}-${pIdx}`)}
                onUploadEnd={() => setUploadingKey(null)}
                onFlash={onFlash}
                onError={onError}
              />
              <label className="field">
                <span>Caption (optional)</span>
                <input
                  maxLength={120}
                  value={photo.caption}
                  onChange={(e) =>
                    onUpdate({
                      photos: section.photos.map((x, i) =>
                        i === pIdx ? { ...x, caption: e.target.value } : x,
                      ),
                    })
                  }
                  placeholder="e.g. Dining room candlelit tables"
                />
              </label>
            </div>
          ))}
        </div>
      )}

      {/* TESTIMONIALS */}
      {section.type === 'TESTIMONIALS' && (
        <div className="grid gap-2.5">
          <label className="field">
            <span>Section Title</span>
            <input
              maxLength={120}
              value={section.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
            />
          </label>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[12px] font-semibold text-stone">
              Reviews ({section.testimonials.length}/6)
            </span>
            <button
              type="button"
              className="btn ghost sm"
              disabled={section.testimonials.length >= 6}
              onClick={() =>
                onUpdate({
                  testimonials: [
                    ...section.testimonials,
                    { author: 'Guest Name', quote: 'Great food and service.', rating: 5, source: 'Google' },
                  ],
                })
              }
            >
              + Add Review
            </button>
          </div>
          {section.testimonials.map((rev, rIdx) => (
            <div key={rIdx} className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-ink">Review #{rIdx + 1}</span>
                <button
                  type="button"
                  className="mini text-crimson"
                  onClick={() =>
                    onUpdate({
                      testimonials: section.testimonials.filter((_, i) => i !== rIdx),
                    })
                  }
                >
                  Remove
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="field">
                  <span>Guest</span>
                  <input
                    maxLength={60}
                    value={rev.author}
                    onChange={(e) =>
                      onUpdate({
                        testimonials: section.testimonials.map((x, i) =>
                          i === rIdx ? { ...x, author: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Source</span>
                  <input
                    maxLength={40}
                    value={rev.source}
                    onChange={(e) =>
                      onUpdate({
                        testimonials: section.testimonials.map((x, i) =>
                          i === rIdx ? { ...x, source: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Stars</span>
                  <select
                    value={rev.rating}
                    onChange={(e) =>
                      onUpdate({
                        testimonials: section.testimonials.map((x, i) =>
                          i === rIdx ? { ...x, rating: Number(e.target.value) } : x,
                        ),
                      })
                    }
                  >
                    {[5, 4, 3].map((n) => (
                      <option key={n} value={n}>
                        {n} ★
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Quote</span>
                <textarea
                  rows={2}
                  maxLength={360}
                  value={rev.quote}
                  onChange={(e) =>
                    onUpdate({
                      testimonials: section.testimonials.map((x, i) =>
                        i === rIdx ? { ...x, quote: e.target.value } : x,
                      ),
                    })
                  }
                />
              </label>
            </div>
          ))}
        </div>
      )}

      {/* FAQ */}
      {section.type === 'FAQ' && (
        <div className="grid gap-2.5">
          <label className="field">
            <span>Section Title</span>
            <input
              maxLength={120}
              value={section.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
            />
          </label>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[12px] font-semibold text-stone">
              Questions ({section.faqs.length}/8)
            </span>
            <button
              type="button"
              className="btn ghost sm"
              disabled={section.faqs.length >= 8}
              onClick={() =>
                onUpdate({
                  faqs: [
                    ...section.faqs,
                    { question: 'New question?', answer: 'Helpful answer here.' },
                  ],
                })
              }
            >
              + Add FAQ
            </button>
          </div>
          {section.faqs.map((faq, fIdx) => (
            <div key={fIdx} className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-ink">Question #{fIdx + 1}</span>
                <button
                  type="button"
                  className="mini text-crimson"
                  onClick={() =>
                    onUpdate({ faqs: section.faqs.filter((_, i) => i !== fIdx) })
                  }
                >
                  Remove
                </button>
              </div>
              <label className="field">
                <span>Question</span>
                <input
                  maxLength={160}
                  value={faq.question}
                  onChange={(e) =>
                    onUpdate({
                      faqs: section.faqs.map((x, i) =>
                        i === fIdx ? { ...x, question: e.target.value } : x,
                      ),
                    })
                  }
                />
              </label>
              <label className="field">
                <span>Answer</span>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={faq.answer}
                  onChange={(e) =>
                    onUpdate({
                      faqs: section.faqs.map((x, i) =>
                        i === fIdx ? { ...x, answer: e.target.value } : x,
                      ),
                    })
                  }
                />
              </label>
            </div>
          ))}
        </div>
      )}

      {/* CTA_BANNER */}
      {section.type === 'CTA_BANNER' && (
        <div className="grid gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Eyebrow</span>
              <input
                maxLength={80}
                value={section.eyebrow}
                onChange={(e) => onUpdate({ eyebrow: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Surface Tone</span>
              <select
                value={section.tone}
                onChange={(e) => onUpdate({ tone: e.target.value as SiteSurfaceTone })}
              >
                <option value="ACCENT">Accent Color</option>
                <option value="DARK">Dark Ink</option>
                <option value="LIGHT">Soft Linen</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Banner Headline</span>
            <input
              maxLength={120}
              value={section.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Subtitle</span>
            <textarea
              rows={2}
              maxLength={320}
              value={section.subtitle}
              onChange={(e) => onUpdate({ subtitle: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              <span>Button Label</span>
              <input
                maxLength={40}
                value={section.ctaLabel}
                onChange={(e) => onUpdate({ ctaLabel: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Button Link</span>
              <input
                maxLength={300}
                value={section.ctaHref}
                onChange={(e) => onUpdate({ ctaHref: e.target.value })}
                placeholder="/menu or /reservations"
              />
            </label>
          </div>
        </div>
      )}

      {/* LOCATION_HOURS */}
      {section.type === 'LOCATION_HOURS' && (
        <div className="grid gap-2.5">
          <label className="field">
            <span>Section Title</span>
            <input
              maxLength={120}
              value={section.title}
              onChange={(e) => onUpdate({ title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Subtitle</span>
            <input
              maxLength={320}
              value={section.subtitle}
              onChange={(e) => onUpdate({ subtitle: e.target.value })}
            />
          </label>
          <p className="text-[12px] text-stone">
            Automatically displays your address, phone, email, and opening hours from the Settings
            &amp; Hours tabs.
          </p>
        </div>
      )}
    </div>
  );
}
