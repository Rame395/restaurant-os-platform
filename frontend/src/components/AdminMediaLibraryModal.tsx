'use client';

import { useEffect, useState } from 'react';
import type { MediaLibraryItem } from '@shabankyo/shared';
import { fetchAdminMediaLibrary, uploadAdminMedia } from '@/lib/media-upload';

export async function compressBrandImageFile(file: File, maxDim = 1400): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a PNG, JPG, or WebP image file.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(img, 0, 0, w, h);

  const webp = canvas.toDataURL('image/webp', 0.84);
  if (webp.startsWith('data:image/webp') && webp.length < 340_000) return webp;
  const jpeg = canvas.toDataURL('image/jpeg', 0.84);
  if (jpeg.length < 340_000) return jpeg;
  return canvas.toDataURL('image/jpeg', 0.65);
}

export function AdminMediaLibraryModal({
  open,
  mediaConfigured,
  onClose,
  onSelect,
  onFlash,
  onError,
}: {
  open: boolean;
  mediaConfigured: boolean;
  onClose: () => void;
  onSelect: (url: string) => void;
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}) {
  const [items, setItems] = useState<MediaLibraryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    fetchAdminMediaLibrary()
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch((err) => {
        if (!cancelled) onError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, onError]);

  if (!open) return null;

  const folders = ['all', 'brand', 'dishes', 'hub', 'floors', 'panoramas'];
  const visible =
    folderFilter === 'all' ? items : items.filter((i) => i.folder === folderFilter);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Media Library"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[820px] max-h-[86vh] bg-white border border-line rounded-[6px] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-line bg-canvas flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-[19px] font-semibold text-ink">
              Tenant Media Library
            </h3>
            <p className="text-[12px] text-stone">
              Reuse uploaded photos from your S3 bucket or existing dishes &amp; pages
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="btn sm cursor-pointer">
              {uploading ? 'Uploading…' : '+ Upload New Image'}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setUploading(true);
                  try {
                    const uploaded = await uploadAdminMedia(file, 'brand');
                    const url = uploaded
                      ? uploaded.url
                      : await compressBrandImageFile(file, 1400);
                    onSelect(url);
                    onFlash(
                      mediaConfigured
                        ? `Uploaded ${file.name} to S3 CDN`
                        : `Loaded ${file.name}`,
                    );
                    onClose();
                  } catch (err) {
                    onError(err);
                  } finally {
                    setUploading(false);
                  }
                }}
              />
            </label>
            <button type="button" className="mini" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <div className="px-4 py-2.5 border-b border-line flex flex-wrap gap-1.5 bg-white">
          {folders.map((f) => (
            <button
              key={f}
              type="button"
              className={`px-2.5 py-1 rounded-[4px] border text-[11.5px] font-semibold ${
                folderFilter === f
                  ? 'bg-ink text-white border-ink'
                  : 'bg-canvas text-stone border-line hover:border-ink'
              }`}
              onClick={() => setFolderFilter(f)}
            >
              {f === 'all' ? `All (${items.length})` : f}
            </button>
          ))}
        </div>

        <div className="p-4 overflow-y-auto flex-1 bg-canvas">
          {loading ? (
            <div className="p-8 text-center text-[13px] text-stone">
              Loading tenant images…
            </div>
          ) : visible.length === 0 ? (
            <div className="p-8 text-center border border-dashed border-line rounded-[6px] bg-white">
              <div className="text-[14px] font-semibold text-ink">No images in this folder yet</div>
              <p className="text-[12.5px] text-stone mt-1">
                Click &ldquo;+ Upload New Image&rdquo; above or upload a dish photo in Menu &amp; 86.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {visible.map((item) => (
                <button
                  key={item.url}
                  type="button"
                  onClick={() => {
                    onSelect(item.url);
                    onFlash(`Selected "${item.label}"`);
                    onClose();
                  }}
                  className="text-left bg-white border border-line rounded-[6px] overflow-hidden hover:border-crimson transition-colors flex flex-col"
                >
                  <div className="aspect-[4/3] w-full bg-linen overflow-hidden">
                    <img
                      src={item.url}
                      alt={item.label}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  </div>
                  <div className="p-2 grid gap-0.5">
                    <span className="text-[11.5px] font-semibold text-ink truncate">
                      {item.label}
                    </span>
                    <span className="text-[10.5px] text-stone uppercase tracking-[0.06em]">
                      {item.folder} · {item.source}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function StudioImageField({
  label,
  hint,
  value,
  uploading,
  mediaConfigured,
  maxDim,
  onChange,
  onUploadStart,
  onUploadEnd,
  onFlash,
  onError,
}: {
  label: string;
  hint?: string;
  value: string | null;
  uploading: boolean;
  mediaConfigured: boolean;
  maxDim?: number;
  onChange: (next: string | null) => void;
  onUploadStart: () => void;
  onUploadEnd: () => void;
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);

  return (
    <div className="field">
      <div className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span className="text-[10.5px] font-bold text-stone">
          {mediaConfigured ? 'Cloud S3 CDN' : 'Local inline'}
        </span>
      </div>
      <div className="flex gap-2 items-center flex-wrap sm:flex-nowrap">
        {value && (
          <img
            src={value}
            alt={label}
            className="w-10 h-10 rounded-[4px] object-cover border border-line shrink-0 bg-canvas"
          />
        )}
        <input
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value.trim() ? e.target.value : null)}
          placeholder="https://… or upload / pick"
          className="min-w-0 flex-1"
        />
        <label className="btn ghost sm shrink-0 cursor-pointer">
          {uploading ? 'Uploading…' : 'Upload'}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={uploading}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              onUploadStart();
              try {
                const uploaded = await uploadAdminMedia(file, 'brand');
                const url = uploaded
                  ? uploaded.url
                  : await compressBrandImageFile(file, maxDim ?? 1400);
                onChange(url);
                onFlash(`Loaded ${label} (click Save & Publish to go live)`);
              } catch (err) {
                onError(err);
              } finally {
                onUploadEnd();
              }
            }}
          />
        </label>
        <button
          type="button"
          className="mini shrink-0"
          onClick={() => setLibraryOpen(true)}
        >
          Library
        </button>
        {value && (
          <button type="button" className="mini shrink-0" onClick={() => onChange(null)}>
            Clear
          </button>
        )}
      </div>
      {hint && <small className="text-[11.5px] text-stone font-normal">{hint}</small>}

      <AdminMediaLibraryModal
        open={libraryOpen}
        mediaConfigured={mediaConfigured}
        onClose={() => setLibraryOpen(false)}
        onSelect={(url) => onChange(url)}
        onFlash={onFlash}
        onError={onError}
      />
    </div>
  );
}
