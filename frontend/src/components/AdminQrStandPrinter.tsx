'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  BulkQrLinksResponseSchema,
  type AdminSettingsResponse,
  type AdminTableView,
  type BulkQrTarget,
} from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { apiFetch } from '@/lib/api-client';

interface AdminQrStandPrinterProps {
  settings: AdminSettingsResponse;
  tables: AdminTableView[];
  origin: string;
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}

type QrBatchMode = 'range' | 'all' | 'single';

interface PrintableQrCard {
  key: string;
  tableNumber: number | null;
  url: string;
  signed: boolean;
}

const MAX_CARDS_PER_BATCH = 200;

export function AdminQrStandPrinter({
  settings,
  tables,
  origin,
  onFlash,
  onError,
}: AdminQrStandPrinterProps) {
  const activeTables = useMemo(
    () =>
      tables
        .filter((t) => t.isActive)
        .sort((a, b) => a.tableNumber - b.tableNumber),
    [tables],
  );

  const [mode, setMode] = useState<QrBatchMode>('range');
  const [target, setTarget] = useState<BulkQrTarget>('hub');
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(() =>
    Math.max(12, activeTables[activeTables.length - 1]?.tableNumber ?? 12),
  );
  const [copiesPerTable, setCopiesPerTable] = useState(1);
  const [singleSelection, setSingleSelection] = useState<string>('general');
  const [customSingleTable, setCustomSingleTable] = useState(13);
  const [singleCount, setSingleCount] = useState(1);

  const [previewUrl, setPreviewUrl] = useState<string>(() => `${origin}/hub`);
  const [previewSigned, setPreviewSigned] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printCards, setPrintCards] = useState<PrintableQrCard[]>([]);

  const singleTableNum = useMemo<number | null>(() => {
    if (singleSelection === 'general') return null;
    if (singleSelection === 'custom') {
      return Math.max(1, Math.min(999, Math.trunc(customSingleTable) || 1));
    }
    const parsed = Number(singleSelection);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }, [singleSelection, customSingleTable]);

  const previewTableNum = useMemo<number | null>(() => {
    if (mode === 'single') return singleTableNum;
    if (mode === 'all') return activeTables[0]?.tableNumber ?? 1;
    const lo = Math.max(1, Math.min(999, Math.min(rangeStart, rangeEnd) || 1));
    return lo;
  }, [mode, singleTableNum, activeTables, rangeStart, rangeEnd]);

  const uniqueRequestedTables = useMemo<number[]>(() => {
    if (mode === 'single') {
      return singleTableNum ? [singleTableNum] : [];
    }
    if (mode === 'all') {
      return activeTables.map((t) => t.tableNumber);
    }
    const lo = Math.max(1, Math.min(999, Math.min(rangeStart, rangeEnd) || 1));
    const hi = Math.max(lo, Math.min(999, Math.max(rangeStart, rangeEnd) || lo));
    const list: number[] = [];
    for (let n = lo; n <= hi; n++) {
      list.push(n);
    }
    return list;
  }, [mode, singleTableNum, activeTables, rangeStart, rangeEnd]);

  const totalCards = useMemo(() => {
    if (mode === 'single') {
      return Math.max(1, Math.trunc(singleCount) || 1);
    }
    return uniqueRequestedTables.length * Math.max(1, Math.trunc(copiesPerTable) || 1);
  }, [mode, singleCount, uniqueRequestedTables.length, copiesPerTable]);

  const exceedsBatchLimit =
    totalCards > MAX_CARDS_PER_BATCH || uniqueRequestedTables.length > MAX_CARDS_PER_BATCH;

  useEffect(() => {
    const basePath = target === 'menu' ? '/menu' : '/hub';
    if (!previewTableNum) {
      setPreviewUrl(`${origin}${basePath}`);
      setPreviewSigned(false);
      return;
    }

    let cancelled = false;
    apiFetch('/api/v1/admin/tables/qr-links', {
      method: 'POST',
      body: { tableNumbers: [previewTableNum], target },
      schema: BulkQrLinksResponseSchema,
    })
      .then((res) => {
        if (cancelled) return;
        const first = res.items[0];
        if (first) {
          setPreviewUrl(`${origin}${first.path}`);
          setPreviewSigned(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewUrl(`${origin}${basePath}?table=${previewTableNum}`);
          setPreviewSigned(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [previewTableNum, target, origin]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const clearSheet = () => setPrintCards([]);
    window.addEventListener('afterprint', clearSheet);
    return () => window.removeEventListener('afterprint', clearSheet);
  }, []);

  const handleCopyPreviewUrl = async () => {
    try {
      await navigator.clipboard.writeText(previewUrl);
      onFlash(`Copied ${previewUrl}`);
    } catch (err) {
      onError(err);
    }
  };

  const handlePrintSheet = async () => {
    if (exceedsBatchLimit || totalCards < 1) return;
    setPrinting(true);
    try {
      let cards: PrintableQrCard[] = [];

      if (uniqueRequestedTables.length === 0) {
        const basePath = target === 'menu' ? '/menu' : '/hub';
        const generalUrl = `${origin}${basePath}`;
        const count = Math.max(1, Math.trunc(singleCount) || 1);
        cards = Array.from({ length: count }, (_, idx) => ({
          key: `general-${idx}`,
          tableNumber: null,
          url: generalUrl,
          signed: false,
        }));
      } else {
        const res = await apiFetch('/api/v1/admin/tables/qr-links', {
          method: 'POST',
          body: { tableNumbers: uniqueRequestedTables, target },
          schema: BulkQrLinksResponseSchema,
        });
        const repeat =
          mode === 'single'
            ? Math.max(1, Math.trunc(singleCount) || 1)
            : Math.max(1, Math.trunc(copiesPerTable) || 1);

        cards = res.items.flatMap((item) =>
          Array.from({ length: repeat }, (_, copyIdx) => ({
            key: `t-${item.tableNumber}-${copyIdx}`,
            tableNumber: item.tableNumber,
            url: `${origin}${item.path}`,
            signed: true,
          })),
        );
      }

      setPrintCards(cards);
      window.setTimeout(() => {
        window.print();
        window.setTimeout(() => setPrintCards([]), 1500);
      }, 140);
    } catch (err) {
      onError(err);
    } finally {
      setPrinting(false);
    }
  };

  const accentColor = settings.themeTokens?.crimson || '#9E1B1B';
  const destinationLabel =
    target === 'menu' ? 'Scan to Order · Table Menu' : 'Scan for Menu, Wi-Fi & Rewards';

  return (
    <>
      <div className="panel">
        <div className="grid2" style={{ gap: 24, alignItems: 'start' }}>
          <div className="grid gap-3.5 min-w-0">
            <div>
              <h3 className="h3">Printable Table-Tent QR Sheet (Unlimited Tables)</h3>
              <p className="text-[13px] text-stone mt-1">
                Print HMAC-signed table QR stands for any number of tables or extra counter cards.
                All table QRs include anti-tamper security tokens automatically.
              </p>
            </div>

            <div className="field">
              <span>Batch Mode</span>
              <div className="seg sm">
                <button
                  type="button"
                  className={mode === 'range' ? 'active' : ''}
                  onClick={() => setMode('range')}
                >
                  Table Range (1..N)
                </button>
                <button
                  type="button"
                  className={mode === 'all' ? 'active' : ''}
                  onClick={() => setMode('all')}
                >
                  All DB Tables ({activeTables.length})
                </button>
                <button
                  type="button"
                  className={mode === 'single' ? 'active' : ''}
                  onClick={() => setMode('single')}
                >
                  Single / Custom Count
                </button>
              </div>
            </div>

            {mode === 'range' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
                <label className="field">
                  <span>From Table #</span>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={rangeStart}
                    onChange={(e) => setRangeStart(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
                <label className="field">
                  <span>To Table #</span>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
                <label className="field">
                  <span>Copies / Table</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={copiesPerTable}
                    onChange={(e) =>
                      setCopiesPerTable(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                    }
                  />
                </label>
              </div>
            )}

            {mode === 'all' && (
              <div className="grid2" style={{ gap: 12 }}>
                <div className="p-2.5 rounded-[4px] border border-line bg-canvas text-[12.5px] font-semibold text-ink flex items-center">
                  Active DB tables: {activeTables.length}
                </div>
                <label className="field">
                  <span>Copies per Table</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={copiesPerTable}
                    onChange={(e) =>
                      setCopiesPerTable(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                    }
                  />
                </label>
              </div>
            )}

            {mode === 'single' && (
              <div className="grid2" style={{ gap: 12 }}>
                <label className="field">
                  <span>Target Table or Hub</span>
                  <select
                    value={singleSelection}
                    onChange={(e) => setSingleSelection(e.target.value)}
                  >
                    <option value="general">General Venue Hub (/hub)</option>
                    {activeTables.map((tb) => (
                      <option key={tb.id} value={String(tb.tableNumber)}>
                        Table {tb.tableNumber} ({tb.seats} seats)
                      </option>
                    ))}
                    <option value="custom">Custom Table Number…</option>
                  </select>
                </label>

                <label className="field">
                  <span>Number of Cards to Print (1–200)</span>
                  <input
                    type="number"
                    min={1}
                    max={MAX_CARDS_PER_BATCH}
                    value={singleCount}
                    onChange={(e) =>
                      setSingleCount(
                        Math.max(1, Math.min(MAX_CARDS_PER_BATCH, Number(e.target.value) || 1)),
                      )
                    }
                  />
                </label>

                {singleSelection === 'custom' && (
                  <label className="field" style={{ gridColumn: '1 / -1' }}>
                    <span>Custom Table Number</span>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={customSingleTable}
                      onChange={(e) =>
                        setCustomSingleTable(
                          Math.max(1, Math.min(999, Number(e.target.value) || 1)),
                        )
                      }
                    />
                  </label>
                )}
              </div>
            )}

            <label className="field">
              <span>QR Destination Page</span>
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value as BulkQrTarget)}
              >
                <option value="hub">Guest Hub (/hub — Wi-Fi, Menu, Rewards, Call Staff)</option>
                <option value="menu">Direct Menu (/menu — Instant Table Ordering)</option>
              </select>
            </label>

            {exceedsBatchLimit && (
              <div className="p-2.5 rounded-[4px] border border-crimson bg-canvas text-[12.5px] font-semibold text-crimson">
                Maximum {MAX_CARDS_PER_BATCH} cards per print sheet — reduce range or copies per
                table.
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => void handleCopyPreviewUrl()}
              >
                Copy Signed URL
              </button>
              <button
                type="button"
                className="btn sm"
                disabled={printing || exceedsBatchLimit || totalCards < 1}
                onClick={() => void handlePrintSheet()}
              >
                {printing
                  ? 'Signing QR Tokens…'
                  : `Print QR Sheet (${totalCards} ${totalCards === 1 ? 'card' : 'cards'})`}
              </button>
            </div>
          </div>

          {/* Live First-Card Preview */}
          <div className="bg-canvas border-2 border-ink rounded-[6px] p-5 max-w-[290px] mx-auto w-full text-center grid justify-items-center gap-2.5">
            <div className="flex items-center gap-2">
              <BrandLogo
                className="w-8 h-8"
                logoUrl={settings.siteConfig?.logoUrl}
                alt={settings.name}
              />
              <span className="font-serif text-[20px] font-bold text-crimson">
                {settings.name}
              </span>
            </div>
            <div className="text-[12px] font-bold uppercase tracking-[0.12em] text-ink">
              {previewTableNum ? `Table ${previewTableNum}` : 'Welcome Hub'} · {destinationLabel}
            </div>
            <div className="p-2 bg-white border border-line rounded-[4px]">
              <QrCodeSvg value={previewUrl} size={164} fgColor={accentColor} />
            </div>
            <div className="text-[11px] font-bold text-stone flex flex-wrap justify-center gap-2">
              {previewSigned && <span className="text-ok">HMAC Signed</span>}
              {previewSigned && <span>·</span>}
              <span>Menu</span>
              <span>·</span>
              <span>Rewards</span>
              <span>·</span>
              <span>Wi-Fi</span>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Card Cuttable A4 Print Sheet (shown only during window.print()) */}
      {printCards.length > 0 && (
        <div className="qr-print-sheet qr-print-active" aria-hidden="true">
          {printCards.map((card) => (
            <div key={card.key} className="qr-print-card">
              <div className="qr-print-head">
                <BrandLogo
                  className="w-7 h-7"
                  logoUrl={settings.siteConfig?.logoUrl}
                  alt={settings.name}
                />
                <span style={{ color: accentColor }}>{settings.name}</span>
              </div>
              <div className="qr-print-tbl">
                {card.tableNumber ? `TABLE ${card.tableNumber}` : 'WELCOME HUB'}
              </div>
              <div className="qr-print-sub">{destinationLabel}</div>
              <div className="qr-print-box">
                <QrCodeSvg value={card.url} size={156} fgColor={accentColor} />
              </div>
              <div className="qr-print-foot">
                Menu · Wi-Fi · Call Staff · Rewards
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
