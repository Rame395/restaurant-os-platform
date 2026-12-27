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

async function postResendWithTimeout(
  apiKey: string,
  payload: Record<string, unknown>,
  timeoutMs = 8000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends transactional email via Resend when RESEND_API_KEY is configured,
 * falling back to structured console logging in local development.
 * Retries once with a short backoff on transient 5xx or network timeout failures.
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

  const body = {
    from: env.EMAIL_FROM,
    to: [input.to],
    subject: input.subject,
    text: input.text,
    ...(input.html ? { html: input.html } : {}),
  };

  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await postResendWithTimeout(env.RESEND_API_KEY, body);
      if (response.ok) {
        const data = (await response.json()) as { id?: string };
        return { delivered: true, provider: 'resend', id: data.id };
      }

      const errText = await response.text();
      lastError = new Error(`Resend API error (${response.status}): ${errText}`);
      // Do not retry 4xx client/validation errors
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        throw lastError;
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (lastError.message.includes('Resend API error (4') && !lastError.message.includes('(429)')) {
        throw lastError;
      }
    }

    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  throw lastError ?? new Error('Resend delivery failed');
}
