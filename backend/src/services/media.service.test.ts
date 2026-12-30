import { ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTest } from '../config/env.js';
import type { RequestContext } from '../tenant/context.js';
import {
  detectImageType,
  detectVideoType,
  getTenantMediaObject,
  isAllowedMediaKey,
  listTenantMediaLibrary,
  MAX_DISH_IMAGE_BYTES,
  MAX_PANORAMA_IMAGE_BYTES,
  uploadTenantMedia,
  type S3MediaConfig,
} from './media.service.js';

const ORIGINAL_ENV = { ...process.env };

function makeCtx(auditCreate = vi.fn().mockResolvedValue({})): RequestContext {
  return {
    tenant: {
      id: 't1',
      name: 'Shabankyo',
      slug: 'shabankyo',
      domain: null,
      plan: 'PRO',
      status: 'ACTIVE',
      databaseUrlEncrypted: 'unused',
    },
    db: {
      auditLog: { create: auditCreate },
    } as unknown as RequestContext['db'],
    user: {
      id: 'mgr-1',
      name: 'Owner',
      email: 'owner@shabankyo.local',
      role: 'OWNER',
      tenantId: 't1',
      tenantSlug: 'shabankyo',
      tenantName: 'Shabankyo',
    },
    requestId: 'req-media-1',
    ip: '127.0.0.1',
  };
}

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

const SAMPLE_S3: S3MediaConfig = {
  endpoint: 'https://s3.us-east-005.backblazeb2.com',
  region: 'us-east-005',
  bucket: 'restaurant-os-media',
  accessKeyId: 'test-key-id',
  secretAccessKey: 'test-secret',
  publicBaseUrl: 'https://restaurant-os-media.s3.us-east-005.backblazeb2.com',
  serveMode: 'direct',
};

const SAMPLE_S3_PROXY: S3MediaConfig = {
  endpoint: 'https://s3.us-east-005.backblazeb2.com',
  region: 'us-east-005',
  bucket: 'restaurant-os-media',
  accessKeyId: 'test-key-id',
  secretAccessKey: 'test-secret',
  serveMode: 'proxy',
};

describe('media.service', () => {
  beforeEach(() => {
    process.env.CONTROL_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_control';
    process.env.DEFAULT_TENANT_DATABASE_URL = 'postgresql://u:p@localhost:5432/restaurant_shabankyo';
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.TENANT_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    delete process.env.S3_ENDPOINT;
    delete process.env.S3_REGION;
    delete process.env.S3_BUCKET;
    delete process.env.S3_ACCESS_KEY_ID;
    delete process.env.S3_SECRET_ACCESS_KEY;
    delete process.env.S3_PUBLIC_BASE_URL;
    resetEnvCacheForTest();
  });

  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in ORIGINAL_ENV)) delete process.env[k];
    }
    Object.assign(process.env, ORIGINAL_ENV);
    resetEnvCacheForTest();
  });

  it('validates image magic bytes and rejects non-image payloads like SVG/HTML', () => {
    expect(detectImageType(PNG_BYTES)).toEqual({ contentType: 'image/png', ext: 'png' });
    expect(detectImageType(JPEG_BYTES)).toEqual({ contentType: 'image/jpeg', ext: 'jpg' });
    expect(detectImageType(WEBP_BYTES)).toEqual({ contentType: 'image/webp', ext: 'webp' });
    expect(detectImageType(Buffer.from('<svg onload="alert(1)"></svg>'))).toBeNull();
    expect(detectImageType(Buffer.from('<html>not an image</html>'))).toBeNull();
  });

  it('returns 503 MEDIA_STORAGE_NOT_CONFIGURED when S3 env vars are missing', async () => {
    await expect(
      uploadTenantMedia(makeCtx(), { folder: 'dishes', buffer: PNG_BYTES }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'MEDIA_STORAGE_NOT_CONFIGURED',
    });
  });

  it('enforces per-folder size limits (5MB dishes vs 15MB panoramas)', async () => {
    const tooLargeDish = Buffer.alloc(MAX_DISH_IMAGE_BYTES + 1);
    PNG_BYTES.copy(tooLargeDish);
    await expect(
      uploadTenantMedia(
        makeCtx(),
        { folder: 'dishes', buffer: tooLargeDish },
        { config: SAMPLE_S3, s3Client: { send: vi.fn() } },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    const validPano = Buffer.alloc(MAX_DISH_IMAGE_BYTES + 1024);
    JPEG_BYTES.copy(validPano);
    const send = vi.fn().mockResolvedValue({});
    const res = await uploadTenantMedia(
      makeCtx(),
      { folder: 'panoramas', buffer: validPano, originalFilename: 'room.jpg' },
      { config: SAMPLE_S3, s3Client: { send } },
    );
    expect(res.key).toMatch(/^tenants\/shabankyo\/panoramas\/\d+-[0-9a-f]+\.jpg$/);

    const tooLargePano = Buffer.alloc(MAX_PANORAMA_IMAGE_BYTES + 1);
    JPEG_BYTES.copy(tooLargePano);
    await expect(
      uploadTenantMedia(
        makeCtx(),
        { folder: 'panoramas', buffer: tooLargePano },
        { config: SAMPLE_S3, s3Client: { send: vi.fn() } },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('uploads tenant-prefixed image with immutable CacheControl and logs AuditLog', async () => {
    const auditCreate = vi.fn().mockResolvedValue({});
    const send = vi.fn().mockResolvedValue({});

    const res = await uploadTenantMedia(
      makeCtx(auditCreate),
      { folder: 'dishes', buffer: WEBP_BYTES, originalFilename: 'pad-thai.webp' },
      { config: SAMPLE_S3, s3Client: { send } },
    );

    expect(res.folder).toBe('dishes');
    expect(res.contentType).toBe('image/webp');
    expect(res.key).toMatch(/^tenants\/shabankyo\/dishes\/\d+-[0-9a-f]+\.webp$/);
    expect(res.url).toBe(`https://restaurant-os-media.s3.us-east-005.backblazeb2.com/${res.key}`);

    expect(send).toHaveBeenCalledTimes(1);
    const cmd = send.mock.calls[0]![0] as PutObjectCommand;
    expect(cmd.input.Bucket).toBe('restaurant-os-media');
    expect(cmd.input.ContentType).toBe('image/webp');
    expect(cmd.input.CacheControl).toBe('public, max-age=31536000, immutable');

    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'MEDIA_UPLOADED',
          entityType: 'Media',
          entityId: res.key,
        }),
      }),
    );
  });

  it('supports proxy serve mode for private buckets and validates/streams getTenantMediaObject cleanly', async () => {
    expect(isAllowedMediaKey('tenants/shabankyo/dishes/1700000000-abcdef.webp')).toBe(true);
    expect(isAllowedMediaKey('tenants/shabankyo/panoramas/room_1.jpg')).toBe(true);
    expect(isAllowedMediaKey('tenants/shabankyo/brand/logo.png')).toBe(true);
    expect(isAllowedMediaKey('tenants/shabankyo/../secret.png')).toBe(false);
    expect(isAllowedMediaKey('tenants/shabankyo/other/file.png')).toBe(false);
    expect(isAllowedMediaKey('secret.png')).toBe(false);

    const sendPut = vi.fn().mockResolvedValue({});
    const proxyRes = await uploadTenantMedia(
      makeCtx(),
      { folder: 'dishes', buffer: PNG_BYTES, publicOrigin: 'https://api.shabankyo.co.uk' },
      { config: SAMPLE_S3_PROXY, s3Client: { send: sendPut } },
    );
    expect(proxyRes.url).toBe(`https://api.shabankyo.co.uk/api/v1/media/${proxyRes.key}`);

    const getRes = await getTenantMediaObject(proxyRes.key, {
      config: SAMPLE_S3_PROXY,
      s3Client: {
        send: vi.fn().mockResolvedValue({
          Body: { transformToByteArray: async () => new Uint8Array(PNG_BYTES) },
          ContentType: 'image/png',
          ETag: '"etag-123"',
        }),
      },
    });
    expect(getRes.contentType).toBe('image/png');
    expect(getRes.etag).toBe('"etag-123"');
    expect(getRes.buffer.equals(PNG_BYTES)).toBe(true);

    await expect(
      getTenantMediaObject(proxyRes.key, {
        config: SAMPLE_S3_PROXY,
        s3Client: {
          send: vi.fn().mockRejectedValue(Object.assign(new Error('Not found'), { name: 'NoSuchKey' })),
        },
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('lists tenant-scoped media library items from S3 and deduplicates DB dish/site images', async () => {
    const ctx = makeCtx();
    (ctx.db as unknown as Record<string, unknown>).menuItem = {
      findMany: vi.fn().mockResolvedValue([
        {
          name: 'Prawn Crackers',
          imageUrl:
            'https://restaurant-os-media.s3.us-east-005.backblazeb2.com/tenants/shabankyo/dishes/prawn.webp',
        },
        {
          name: 'Katsu Curry',
          imageUrl: 'https://cdn.example.com/external-katsu.jpg',
        },
      ]),
    };
    (ctx.db as unknown as Record<string, unknown>).settings = {
      findUnique: vi.fn().mockResolvedValue({
        siteConfig: {
          heroImageUrl: 'https://cdn.example.com/hero.jpg',
        },
      }),
    };

    const sendList = vi.fn().mockResolvedValue({
      Contents: [
        {
          Key: 'tenants/shabankyo/dishes/prawn.webp',
          Size: 1024,
          LastModified: new Date('2026-12-20T10:00:00Z'),
        },
        {
          Key: 'tenants/shabankyo/brand/banner.jpg',
          Size: 2048,
          LastModified: new Date('2026-12-25T10:00:00Z'),
        },
        {
          Key: 'tenants/other-tenant/brand/secret.jpg',
          Size: 999,
          LastModified: new Date('2026-12-26T10:00:00Z'),
        },
      ],
    });

    const lib = await listTenantMediaLibrary(ctx, 'https://api.shabankyo.co.uk', {
      config: SAMPLE_S3,
      s3Client: { send: sendList },
    });

    expect(sendList).toHaveBeenCalledTimes(1);
    const listCmd = sendList.mock.calls[0]![0] as ListObjectsV2Command;
    expect(listCmd.input.Prefix).toBe('tenants/shabankyo/');
    expect(lib.provider).toBe('s3');
    // S3 sorted newest first (banner.jpg then prawn.webp) + external-katsu.jpg + hero.jpg (other-tenant filtered + prawn deduped)
    expect(lib.items.map((i) => i.label)).toEqual([
      'banner.jpg',
      'prawn.webp',
      'Katsu Curry',
      'Hero Banner',
    ]);
  });

  it('validates MP4/WebM magic bytes and uploads hero videos to tenants/<slug>/videos', async () => {
    const mp4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81]);
    expect(detectVideoType(mp4)).toEqual({ contentType: 'video/mp4', ext: 'mp4' });
    expect(detectVideoType(webm)).toEqual({ contentType: 'video/webm', ext: 'webm' });
    expect(detectVideoType(PNG_BYTES)).toBeNull();
    expect(detectVideoType(Buffer.from('<html>video</html>'))).toBeNull();

    const send = vi.fn().mockResolvedValue({});
    const res = await uploadTenantMedia(
      makeCtx(),
      { folder: 'videos', buffer: mp4, originalFilename: 'kitchen.mp4' },
      { config: SAMPLE_S3, s3Client: { send } },
    );
    expect(res.folder).toBe('videos');
    expect(res.contentType).toBe('video/mp4');
    expect(res.key).toMatch(/^tenants\/shabankyo\/videos\/\d+-[0-9a-f]+\.mp4$/);
    expect(isAllowedMediaKey(res.key)).toBe(true);
  });
});
