import { randomBytes } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  MediaStorageStatusResponseSchema,
  MediaUploadResponseSchema,
  type MediaFolder,
  type MediaStorageStatusResponse,
  type MediaUploadResponse,
} from '@shabankyo/shared';
import { loadEnv } from '../config/env.js';
import { AppError, NotFoundError, ValidationError } from '../lib/errors.js';
import type { RequestContext } from '../tenant/context.js';

export const MAX_DISH_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_PANORAMA_IMAGE_BYTES = 15 * 1024 * 1024;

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
  return /^tenants\/[a-z0-9-]+\/(dishes|floors|panoramas|hub|brand)\/[a-zA-Z0-9._-]+$/.test(key);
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
    throw new ValidationError('Uploaded image file is empty');
  }

  const maxBytes =
    input.folder === 'panoramas' ? MAX_PANORAMA_IMAGE_BYTES : MAX_DISH_IMAGE_BYTES;
  if (input.buffer.length > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new ValidationError(
      `File size exceeds the ${maxMb} MB limit for ${input.folder} uploads`,
    );
  }

  const detected = detectImageType(input.buffer);
  if (!detected) {
    throw new ValidationError(
      'Unsupported image format. Please upload JPG, PNG, WebP, or GIF.',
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
