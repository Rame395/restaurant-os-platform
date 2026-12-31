import {
  MediaLibraryResponseSchema,
  MediaUploadResponseSchema,
  type MediaFolder,
  type MediaLibraryResponse,
  type MediaUploadResponse,
} from '@shabankyo/shared';
import { ApiClientError } from './api-client';
import { getPublicApiUrl } from './env';

/**
 * Uploads an image file via the backend S3-compatible media endpoint.
 * Returns `null` when cloud media storage (S3_*) is not configured on the server
 * so callers can fall back to inline compressed data URLs in local dev/CI.
 */
export async function uploadAdminMedia(
  file: File,
  folder: MediaFolder,
): Promise<MediaUploadResponse | null> {
  const form = new FormData();
  form.append('file', file, file.name);

  const tenantHeaders =
    typeof window !== 'undefined' && window.location.host
      ? { 'X-Tenant-Host': window.location.host }
      : undefined;

  const response = await fetch(
    `${getPublicApiUrl()}/api/v1/admin/media/upload?folder=${encodeURIComponent(folder)}`,
    {
      method: 'POST',
      headers: tenantHeaders,
      body: form,
      credentials: 'include',
    },
  );

  const text = await response.text();
  const json = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const errObj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    const code = typeof errObj.error === 'string' ? errObj.error : 'UPLOAD_ERROR';
    const message =
      typeof errObj.message === 'string'
        ? errObj.message
        : `Upload failed (${response.status})`;
    if (response.status === 503 && code === 'MEDIA_STORAGE_NOT_CONFIGURED') {
      return null;
    }
    throw new ApiClientError(response.status, code, message);
  }

  return MediaUploadResponseSchema.parse(json);
}

export async function fetchAdminMediaLibrary(): Promise<MediaLibraryResponse> {
  const tenantHeaders =
    typeof window !== 'undefined' && window.location.host
      ? { 'X-Tenant-Host': window.location.host }
      : undefined;

  const response = await fetch(`${getPublicApiUrl()}/api/v1/admin/media/library`, {
    method: 'GET',
    headers: tenantHeaders,
    credentials: 'include',
  });

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      'MEDIA_LIBRARY_ERROR',
      `Failed to load media library (${response.status})`,
    );
  }

  return MediaLibraryResponseSchema.parse(await response.json());
}

/**
 * Uploads an MP4 or WebM video file to S3-compatible media storage under the `videos` folder.
 * Unlike small brand photos, videos are never stored inline in Postgres.
 */
export async function uploadAdminVideo(file: File): Promise<MediaUploadResponse> {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Video file must be 15 MB or smaller for fast hero playback.');
  }
  const uploaded = await uploadAdminMedia(file, 'videos');
  if (!uploaded) {
    throw new Error(
      'Cloud media storage (Backblaze B2 / S3) is required to upload videos. Paste an https:// .mp4/.webm URL instead.',
    );
  }
  return uploaded;
}

/**
 * Compresses an uploaded image into a compact JPEG data URL (< 340 KB) when
 * cloud media storage is unavailable.
 */
export async function compressImageDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file'));
      img.onload = () => {
        const presets: Array<[number, number]> = [
          [640, 0.82],
          [480, 0.72],
          [360, 0.64],
        ];
        for (const [maxDim, quality] of presets) {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (dataUrl.length <= 340_000) {
            resolve(dataUrl);
            return;
          }
        }
        reject(new Error('Compressed image is too large; use a smaller image or URL'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
