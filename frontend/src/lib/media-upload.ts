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
