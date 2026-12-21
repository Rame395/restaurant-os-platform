import { loadEnv } from '../config/env.js';

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendEmailResult {
  delivered: boolean;
  provider: 'resend' | 'log';
  id?: string;
}

/**
 * Sends transactional email via Resend when RESEND_API_KEY is configured,
 * falling back to structured console logging in local development.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const env = loadEnv();
  if (!env.RESEND_API_KEY) {
    console.info(
      JSON.stringify({
        event: 'dev_email_stub',
        from: env.EMAIL_FROM,
        to: input.to,
        subject: input.subject,
      }),
    );
    return { delivered: false, provider: 'log' };
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [input.to],
      subject: input.subject,
      text: input.text,
      ...(input.html ? { html: input.html } : {}),
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Resend API error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as { id?: string };
  return { delivered: true, provider: 'resend', id: data.id };
}
