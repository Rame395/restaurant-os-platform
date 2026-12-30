import { randomBytes } from 'node:crypto';
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  MediaLibraryResponseSchema,
  MediaStorageStatusResponseSchema,
  MediaUploadResponseSchema,
  type MediaFolder,
  type MediaLibraryItem,
  type MediaLibraryResponse,
  type MediaStorageStatusResponse,
  type MediaUploadResponse,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import { AppError, NotFoundError, ValidationError } from '../lib/errors.js';
import type { RequestContext } from '../tenant/context.js';

export const MAX_DISH_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_PANORAMA_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 15 * 1024 * 1024;

export interface DetectedVideoType {
  contentType: 'video/mp4' | 'video/webm';
  ext: 'mp4' | 'webm';
}

export interface S3MediaConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string;
  serveMode: 'proxy' | 'direct';
}

export interface DetectedImageType {
  contentType: string;
  ext: 'jpg' | 'png' | 'webp' | 'gif';
}

let cachedClientKey = '';
let cachedClient: S3Client | null = null;

export function getS3MediaConfig(): S3MediaConfig | null {
  const env = loadEnv();
  if (
    !env.S3_ENDPOINT ||
    !env.S3_REGION ||
    !env.S3_BUCKET ||
    !env.S3_ACCESS_KEY_ID ||
    !env.S3_SECRET_ACCESS_KEY
  ) {
    return null;
  }
  const serveMode = env.S3_SERVE_MODE ?? 'proxy';
  if (serveMode === 'direct' && !env.S3_PUBLIC_BASE_URL) {
    return null;
  }
  return {
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    ...(env.S3_PUBLIC_BASE_URL ? { publicBaseUrl: env.S3_PUBLIC_BASE_URL } : {}),
    serveMode,
  };
}

export function isMediaStorageConfigured(): boolean {
  return getS3MediaConfig() !== null;
}

export function getMediaStorageStatus(): MediaStorageStatusResponse {
  const configured = isMediaStorageConfigured();
  return MediaStorageStatusResponseSchema.parse({
    configured,
    provider: configured ? 's3' : 'inline',
    maxDishBytes: MAX_DISH_IMAGE_BYTES,
    maxPanoramaBytes: MAX_PANORAMA_IMAGE_BYTES,
  });
}

export function createS3MediaClient(cfg: S3MediaConfig): S3Client {
  return new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
}

function getSharedS3Client(cfg: S3MediaConfig): S3Client {
  const key = `${cfg.endpoint}|${cfg.region}|${cfg.accessKeyId}|${cfg.bucket}`;
  if (cachedClient && cachedClientKey === key) {
    return cachedClient;
  }
  cachedClient = createS3MediaClient(cfg);
  cachedClientKey = key;
  return cachedClient;
}

export function isAllowedMediaKey(key: string): boolean {
  if (key.includes('..') || key.includes('\\')) return false;
  return /^tenants\/[a-z0-9-]+\/(dishes|floors|panoramas|hub|brand|videos)\/[a-zA-Z0-9._-]+$/.test(
    key,
  );
}

/**
 * Verifies MP4 (`ftyp` box) or WebM (EBML header) binary signatures.
 */
export function detectVideoType(buffer: Buffer): DetectedVideoType | null {
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { contentType: 'video/mp4', ext: 'mp4' };
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { contentType: 'video/webm', ext: 'webm' };
  }
  return null;
}

/**
 * Verifies the actual binary header (magic bytes) rather than trusting client MIME types.
 */
export function detectImageType(buffer: Buffer): DetectedImageType | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { contentType: 'image/png', ext: 'png' };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { contentType: 'image/webp', ext: 'webp' };
  }

  // GIF87a / GIF89a
  const gifHdr = buffer.subarray(0, 6).toString('ascii');
  if (gifHdr === 'GIF87a' || gifHdr === 'GIF89a') {
    return { contentType: 'image/gif', ext: 'gif' };
  }

  return null;
}

export async function uploadTenantMedia(
  ctx: RequestContext,
  input: {
    folder: MediaFolder;
    buffer: Buffer;
    originalFilename?: string;
    publicOrigin?: string;
  },
  deps?: {
    s3Client?: { send: (cmd: PutObjectCommand) => Promise<unknown> };
    config?: S3MediaConfig | null;
  },
): Promise<MediaUploadResponse> {
  const cfg = deps?.config !== undefined ? deps.config : getS3MediaConfig();
  if (!cfg) {
    throw new AppError(
      503,
      'MEDIA_STORAGE_NOT_CONFIGURED',
      'Cloud media storage (S3_*) is not configured on this server',
    );
  }

  if (input.buffer.length === 0) {
    throw new ValidationError('Uploaded file is empty');
  }

  const maxBytes =
    input.folder === 'videos'
      ? MAX_VIDEO_BYTES
      : input.folder === 'panoramas'
        ? MAX_PANORAMA_IMAGE_BYTES
        : MAX_DISH_IMAGE_BYTES;
  if (input.buffer.length > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new ValidationError(
      `File size exceeds the ${maxMb} MB limit for ${input.folder} uploads`,
    );
  }

  const detected =
    input.folder === 'videos'
      ? detectVideoType(input.buffer)
      : detectImageType(input.buffer);
  if (!detected) {
    throw new ValidationError(
      input.folder === 'videos'
        ? 'Unsupported video format. Please upload MP4 or WebM.'
        : 'Unsupported image format. Please upload JPG, PNG, WebP, or GIF.',
    );
  }

  const safeFolder = input.folder;
  const key = `tenants/${ctx.tenant.slug}/${safeFolder}/${Date.now()}-${randomBytes(6).toString('hex')}.${detected.ext}`;

  const client = deps?.s3Client ?? getSharedS3Client(cfg);
  await client.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: input.buffer,
      ContentType: detected.contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );

  await ctx.db.auditLog.create({
    data: {
      actorId: ctx.user?.id ?? null,
      actorEmail: ctx.user?.email ?? null,
      action: 'MEDIA_UPLOADED',
      entityType: 'Media',
      entityId: key,
      ip: ctx.ip,
      details: {
        folder: safeFolder,
        contentType: detected.contentType,
        sizeBytes: input.buffer.length,
        originalFilename: input.originalFilename ?? null,
      },
    },
  });

  const url =
    cfg.serveMode === 'direct' && cfg.publicBaseUrl
      ? `${cfg.publicBaseUrl.replace(/\/$/, '')}/${key}`
      : `${(input.publicOrigin || 'http://localhost:4000').replace(/\/$/, '')}/api/v1/media/${key}`;

  return MediaUploadResponseSchema.parse({
    url,
    key,
    contentType: detected.contentType,
    sizeBytes: input.buffer.length,
    folder: safeFolder,
  });
}

export async function getTenantMediaObject(
  key: string,
  deps?: {
    s3Client?: {
      send: (cmd: GetObjectCommand) => Promise<{
        Body?: { transformToByteArray: () => Promise<Uint8Array> };
        ContentType?: string;
        ETag?: string;
      }>;
    };
    config?: S3MediaConfig | null;
  },
): Promise<{ buffer: Buffer; contentType: string; etag: string | null }> {
  if (!isAllowedMediaKey(key)) {
    throw new ValidationError('Invalid media key');
  }

  const cfg = deps?.config !== undefined ? deps.config : getS3MediaConfig();
  if (!cfg) {
    throw new AppError(
      503,
      'MEDIA_STORAGE_NOT_CONFIGURED',
      'Cloud media storage (S3_*) is not configured on this server',
    );
  }

  const client = deps?.s3Client ?? getSharedS3Client(cfg);
  try {
    const out = await client.send(
      new GetObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
      }),
    );
    if (!out.Body) {
      throw new NotFoundError('Media file not found');
    }
    const bytes = await out.Body.transformToByteArray();
    return {
      buffer: Buffer.from(bytes),
      contentType: out.ContentType || 'application/octet-stream',
      etag: out.ETag ?? null,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    const errObj = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
    if (
      errObj?.name === 'NoSuchKey' ||
      errObj?.Code === 'NoSuchKey' ||
      errObj?.$metadata?.httpStatusCode === 404
    ) {
      throw new NotFoundError('Media file not found');
    }
    throw err;
  }
}

export async function listTenantMediaLibrary(
  ctx: RequestContext,
  publicOrigin: string,
  deps?: {
    s3Client?: {
      send: (cmd: ListObjectsV2Command) => Promise<{
        Contents?: Array<{ Key?: string; Size?: number; LastModified?: Date }>;
      }>;
    };
    config?: S3MediaConfig | null;
  },
): Promise<MediaLibraryResponse> {
  const cfg = deps?.config !== undefined ? deps.config : getS3MediaConfig();
  const seenUrls = new Set<string>();
  const items: MediaLibraryItem[] = [];

  const pushUnique = (item: MediaLibraryItem) => {
    if (!item.url || seenUrls.has(item.url)) return;
    seenUrls.add(item.url);
    items.push(item);
  };

  if (cfg) {
    const prefix = `tenants/${ctx.tenant.slug}/`;
    const client = deps?.s3Client ?? getSharedS3Client(cfg);
    try {
      const out = await client.send(
        new ListObjectsV2Command({
          Bucket: cfg.bucket,
          Prefix: prefix,
          MaxKeys: 120,
        }),
      );
      const objects = [...(out.Contents ?? [])].sort((a, b) => {
        const at = a.LastModified ? a.LastModified.getTime() : 0;
        const bt = b.LastModified ? b.LastModified.getTime() : 0;
        return bt - at;
      });
      for (const obj of objects) {
        const key = obj.Key;
        if (!key || !key.startsWith(prefix) || !isAllowedMediaKey(key)) continue;
        const parts = key.split('/');
        const folder = parts[2] || 'brand';
        const filename = parts[parts.length - 1] || key;
        const url =
          cfg.serveMode === 'direct' && cfg.publicBaseUrl
            ? `${cfg.publicBaseUrl.replace(/\/$/, '')}/${key}`
            : `${(publicOrigin || 'http://localhost:4000').replace(/\/$/, '')}/api/v1/media/${key}`;
        pushUnique({
          url,
          key,
          folder,
          label: filename,
          sizeBytes: typeof obj.Size === 'number' ? obj.Size : null,
          lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
          source: 's3',
        });
      }
    } catch {
      // Fall back cleanly to DB-referenced media if S3 listing fails
    }
  }

  try {
    const menuItems = await ctx.db.menuItem.findMany({
      where: { imageUrl: { not: null } },
      select: { name: true, imageUrl: true },
      orderBy: { sortOrder: 'asc' },
      take: 60,
    });
    for (const mi of menuItems) {
      if (!mi.imageUrl) continue;
      pushUnique({
        url: mi.imageUrl,
        key: `dish:${mi.name}`,
        folder: 'dishes',
        label: mi.name,
        sizeBytes: null,
        lastModified: null,
        source: 'site',
      });
    }
  } catch {
    // Optional DB lookup fallback
  }

  try {
    const settingsRow = await ctx.db.settings.findUnique({
      where: { id: 'default' },
      select: { siteConfig: true },
    });
    const rawSite = (settingsRow?.siteConfig ?? {}) as Record<string, unknown>;
    const siteUrls: Array<{ label: string; url: unknown }> = [
      { label: 'Brand Logo', url: rawSite.logoUrl },
      { label: 'Hero Banner', url: rawSite.heroImageUrl },
      { label: 'Story Photo 1', url: rawSite.storyImage1Url },
      { label: 'Story Photo 2', url: rawSite.storyImage2Url },
    ];
    for (const entry of siteUrls) {
      if (typeof entry.url === 'string' && entry.url.trim()) {
        pushUnique({
          url: entry.url,
          key: `brand:${entry.label}`,
          folder: 'brand',
          label: entry.label,
          sizeBytes: null,
          lastModified: null,
          source: 'site',
        });
      }
    }
    const inspectSections = (list: unknown) => {
      if (!Array.isArray(list)) return;
      for (const sec of list) {
        if (!sec || typeof sec !== 'object') continue;
        const s = sec as Record<string, unknown>;
        if (typeof s.imageUrl === 'string' && s.imageUrl.trim()) {
          pushUnique({
            url: s.imageUrl,
            key: `brand:${String(s.title || s.type || 'Section')}`,
            folder: 'brand',
            label: String(s.title || s.type || 'Section image'),
            sizeBytes: null,
            lastModified: null,
            source: 'site',
          });
        }
        if (Array.isArray(s.photos)) {
          for (const p of s.photos) {
            if (p && typeof p === 'object') {
              const pr = p as Record<string, unknown>;
              if (typeof pr.imageUrl === 'string' && pr.imageUrl.trim()) {
                pushUnique({
                  url: pr.imageUrl,
                  key: `brand:${String(pr.caption || 'Gallery photo')}`,
                  folder: 'brand',
                  label: String(pr.caption || 'Gallery photo'),
                  sizeBytes: null,
                  lastModified: null,
                  source: 'site',
                });
              }
            }
          }
        }
        if (Array.isArray(s.cards)) {
          for (const c of s.cards) {
            if (c && typeof c === 'object') {
              const cr = c as Record<string, unknown>;
              if (typeof cr.imageUrl === 'string' && cr.imageUrl.trim()) {
                pushUnique({
                  url: cr.imageUrl,
                  key: `brand:${String(cr.title || 'Card image')}`,
                  folder: 'brand',
                  label: String(cr.title || 'Card image'),
                  sizeBytes: null,
                  lastModified: null,
                  source: 'site',
                });
              }
            }
          }
        }
      }
    };
    inspectSections(rawSite.homeSections);
    if (Array.isArray(rawSite.customPages)) {
      for (const cp of rawSite.customPages) {
        if (cp && typeof cp === 'object') {
          const p = cp as Record<string, unknown>;
          if (typeof p.heroImageUrl === 'string' && p.heroImageUrl.trim()) {
            pushUnique({
              url: p.heroImageUrl,
              key: `brand:${String(p.title || p.slug || 'Page hero')}`,
              folder: 'brand',
              label: `${String(p.title || 'Page')} Hero`,
              sizeBytes: null,
              lastModified: null,
              source: 'site',
            });
          }
          inspectSections(p.sections);
        }
      }
    }
  } catch {
    // Optional DB lookup fallback
  }

  return MediaLibraryResponseSchema.parse({
    items,
    provider: cfg ? 's3' : 'inline',
  });
}
