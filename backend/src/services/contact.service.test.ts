import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../tenant/context.js';
import { createContactEnquiry } from './contact.service.js';

describe('contact.service', () => {
  it('persists enquiry and formats response', async () => {
    const createMock = vi.fn().mockResolvedValue({
      id: 'enq-1',
      name: 'Priya Shah',
      email: 'priya@example.com',
      subject: 'Private booking',
      message: 'Table for 8 next Friday?',
      createdAt: new Date('2026-12-21T10:00:00.000Z'),
    });

    const ctx = {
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
        contactEnquiry: { create: createMock },
        settings: { findUnique: vi.fn().mockResolvedValue(null) },
      } as unknown as RequestContext['db'],
      user: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
    } satisfies RequestContext;

    const result = await createContactEnquiry(ctx, {
      name: 'Priya Shah',
      email: 'PRIYA@example.com',
      subject: 'Private booking',
      message: 'Table for 8 next Friday?',
    });

    expect(result.id).toBe('enq-1');
    expect(createMock).toHaveBeenCalledWith({
      data: {
        name: 'Priya Shah',
        email: 'priya@example.com',
        subject: 'Private booking',
        message: 'Table for 8 next Friday?',
      },
    });
  });
});
