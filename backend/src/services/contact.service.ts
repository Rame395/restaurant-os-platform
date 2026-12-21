import {
  CreateContactEnquiryResponseSchema,
  type CreateContactEnquiryRequest,
  type CreateContactEnquiryResponse,
} from '@shabankyo/shared';
import { sendEmail } from '../lib/email.js';
import type { RequestContext } from '../tenant/context.js';

export async function createContactEnquiry(
  ctx: RequestContext,
  input: CreateContactEnquiryRequest,
): Promise<CreateContactEnquiryResponse> {
  const enquiry = await ctx.db.contactEnquiry.create({
    data: {
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      subject: input.subject?.trim() || null,
      message: input.message.trim(),
    },
  });

  const settings = await ctx.db.settings.findUnique({ where: { id: 'default' } });
  const recipient = settings?.email;

  if (recipient) {
    try {
      await sendEmail({
        to: recipient,
        subject: `[${settings.name} Enquiry] ${input.subject?.trim() || 'Website Contact'}`,
        text: `From: ${enquiry.name} <${enquiry.email}>\n\n${enquiry.message}`,
      });
    } catch (err) {
      // Do not fail saving the enquiry if transactional email is temporarily unavailable
      console.warn('Failed to send contact enquiry email notification:', err);
    }
  }

  return CreateContactEnquiryResponseSchema.parse({
    id: enquiry.id,
    receivedAt: enquiry.createdAt.toISOString(),
  });
}
