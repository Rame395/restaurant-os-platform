'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatMoney, type MenuItemPublic, type ModifierGroup } from '@shabankyo/shared';
import { ArtworkFrame } from './ArtworkFrame';
import { useBasket } from './BasketProvider';
import { Icon } from './Icon';

function getTranslatedGroupName(group: ModifierGroup, locale: string): string {
  return group.translations[locale] || group.translations.en || group.name;
}

export function DishModal() {
  const t = useTranslations();
  const locale = useLocale();
  const { activeDish, closeDish, addConfiguredLine, settings } = useBasket();
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!activeDish) return;
    const defaults: Record<string, string[]> = {};
    for (const group of activeDish.modifierGroups) {
      const explicitDefaults = group.options.filter((o) => o.isDefault).map((o) => o.id);
      if (explicitDefaults.length > 0) {
        defaults[group.id] = group.multiSelect ? explicitDefaults : [explicitDefaults[0]!];
      } else if (group.required || !group.multiSelect) {
        const first = group.options[0];
        if (first) defaults[group.id] = [first.id];
      } else {
        defaults[group.id] = [];
      }
    }
    setSelectedByGroup(defaults);
    setQty(1);
    setNote('');
  }, [activeDish]);

  const optionTranslationKey: Record<string, string> = {
    chicken: 'chicken',
    prawn: 'prawn',
    tofu: 'tofu',
    steamed: 'steamed',
    efr: 'efr',
    noodles: 'noodles',
    regular: 'regular',
    fiery: 'fiery',
  };

  const selectedOptions = useMemo(() => {
    if (!activeDish) return [];
    const list: ModifierGroup['options'] = [];
    for (const g of activeDish.modifierGroups) {
      const chosenIds = selectedByGroup[g.id] ?? [];
      for (const opt of g.options) {
        if (chosenIds.includes(opt.id)) {
          list.push(opt);
        }
      }
    }
    return list;
  }, [activeDish, selectedByGroup]);

  if (!activeDish) {
    return (
      <div className="ov" aria-hidden="true">
        <div className="ov-bg" />
      </div>
    );
  }

  const isAskPrice = activeDish.priceMinor === null;
  const extraMinor = selectedOptions.reduce((sum, opt) => sum + opt.priceMinor, 0);
  const unitPriceMinor = isAskPrice ? 0 : (activeDish.priceMinor ?? 0) + extraMinor;
  const totalMinor = unitPriceMinor * qty;

  const toggleGroupOption = (group: ModifierGroup, optId: string) => {
    setSelectedByGroup((prev) => {
      if (!group.multiSelect) {
        return { ...prev, [group.id]: [optId] };
      }
      const current = prev[group.id] ?? [];
      if (current.includes(optId)) {
        if (group.required && current.length <= 1) {
          return prev;
        }
        return { ...prev, [group.id]: current.filter((id) => id !== optId) };
      }
      return { ...prev, [group.id]: [...current, optId] };
    });
  };

  const handleAdd = () => {
    const selectedOptionIds = selectedOptions.map((o) => o.id);
    const modifierLabels: string[] = [];
    for (const g of activeDish.modifierGroups) {
      const chosenIds = selectedByGroup[g.id] ?? [];
      for (const opt of g.options) {
        if (!chosenIds.includes(opt.id)) continue;
        if (g.key === 'base' && opt.priceMinor > 0) modifierLabels.push(`+ ${opt.label}`);
        else modifierLabels.push(opt.label);
      }
    }

    const trimmedNote = note.trim();
    const key = [activeDish.id, selectedOptionIds.join(','), trimmedNote].join('|');

    addConfiguredLine(
      {
        key,
        menuItemId: activeDish.id,
        name: activeDish.name,
        basePriceMinor: activeDish.priceMinor ?? 0,
        isAskPrice,
        unitPriceMinor,
        qty,
        selectedOptionIds,
        modifierLabels,
        kitchenNote: trimmedNote,
      },
      t('added'),
    );
    closeDish();
  };

  return (
    <div className="ov open">
      <div className="ov-bg" onClick={closeDish} />
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dmTitle">
        <div className="ov-head">
          <h2 id="dmTitle">{activeDish.name}</h2>
          <button className="xbtn" type="button" onClick={closeDish} aria-label={t('close')}>
            <Icon name="x" />
          </button>
        </div>

        <div className="ov-body">
          {activeDish.imageUrl && (
            <ArtworkFrame
              artKey={activeDish.slug}
              label={activeDish.name}
              imageUrl={activeDish.imageUrl}
              isSpecial={activeDish.isSpecial}
              className="hov mb-4"
            />
          )}

          {activeDish.priceMinor != null && (
            <div className="flex items-center gap-2 mb-3">
              <strong className="text-[18px] font-semibold text-ink num">
                {formatMoney(activeDish.priceMinor, settings.currencySymbol)}
              </strong>
              {activeDish.originalPriceMinor != null && (
                <span className="price-orig">
                  {formatMoney(activeDish.originalPriceMinor, settings.currencySymbol)}
                </span>
              )}
              {activeDish.offerBadge && (
                <span className="offer-chip">{activeDish.offerBadge}</span>
              )}
            </div>
          )}

          {activeDish.description && (
            <p className="text-[14px] text-stone mb-4 leading-relaxed">{activeDish.description}</p>
          )}

          {activeDish.modifierGroups.map((group) => (
            <div key={group.id} className="optg">
              <span>
                {getTranslatedGroupName(group, locale)}
                {group.multiSelect ? ' (choose any)' : ''}
              </span>
              <div className="chips">
                {group.options.map((opt) => {
                  const isActive = (selectedByGroup[group.id] ?? []).includes(opt.id);
                  const i18nKey = optionTranslationKey[opt.key];
                  const label = i18nKey ? t(i18nKey) : opt.label;
                  const extra =
                    opt.priceMinor > 0
                      ? `+${formatMoney(opt.priceMinor, settings.currencySymbol)}`
                      : opt.key === 'steamed'
                        ? t('included')
                        : '';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`chip ${isActive ? 'active' : ''}`}
                      onClick={() => toggleGroupOption(group, opt.id)}
                    >
                      {label}
                      {extra ? <small>{extra}</small> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {activeDish.allergens.length > 0 && (
            <div className="optg">
              <span>{t('allergens_lbl')}</span>
              <div className="tags">
                {activeDish.allergens.map((a) => (
                  <span key={a} className="tagm">
                    {a}
                  </span>
                ))}
              </div>
              <p className="text-[12px] text-stone mt-2">{t('allergen_note')}</p>
            </div>
          )}

          {isAskPrice && (
            <p className="text-[14px] text-stone mb-5">{t('ask_note')}</p>
          )}

          <div className="optg" style={{ marginBottom: 0 }}>
            <label htmlFor="dmNote">{t('opt_notes')}</label>
            <div className="field">
              <textarea
                id="dmNote"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('notes_ph')}
                maxLength={300}
              />
            </div>
          </div>
        </div>

        {settings.featureFlags.onlineOrdering ? (
          <div className="ov-foot dm-foot">
            <span className="qty">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                aria-label="-"
              >
                <Icon name="minus" />
              </button>
              <span>{qty}</span>
              <button
                type="button"
                onClick={() => setQty((q) => Math.min(50, q + 1))}
                aria-label="+"
              >
                <Icon name="plus" />
              </button>
            </span>
            <button className="btn" type="button" onClick={handleAdd}>
              {t('add_basket')} ·{' '}
              {isAskPrice ? t('ask') : formatMoney(totalMinor, settings.currencySymbol)}
            </button>
          </div>
        ) : (
          <div className="ov-foot">
            <p className="text-[13px] text-stone">
              View-only menu — please speak to a team member or scan your table QR to order.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
