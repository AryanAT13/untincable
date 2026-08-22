import { env } from '../../env.js';

export type OutgoingEmail = {
  to: string;
  toName: string;
  subject: string;
  html: string;
  text: string;
};

export const mailDriver: 'brevo' | 'console' =
  env.BREVO_API_KEY && env.MAIL_FROM_EMAIL ? 'brevo' : 'console';

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

/**
 * Returns the provider's message id so a delivery can be traced in Brevo's own
 * dashboard. Throws on failure; the queue decides whether to retry.
 */
export async function sendEmail(message: OutgoingEmail): Promise<{ providerId: string | null }> {
  if (mailDriver === 'console') {
    console.info(
      `[mail:console] to=${message.to} subject="${message.subject}"\n${message.text}\n`,
    );
    return { providerId: null };
  }

  const response = await fetch(BREVO_ENDPOINT, {
    method: 'POST',
    headers: {
      'api-key': env.BREVO_API_KEY!,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: env.MAIL_FROM_NAME, email: env.MAIL_FROM_EMAIL },
      to: [{ email: message.to, name: message.toName }],
      subject: message.subject,
      htmlContent: message.html,
      textContent: message.text,
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Brevo responded ${response.status}: ${detail.slice(0, 300)}`);
  }

  const body = (await response.json().catch(() => null)) as { messageId?: string } | null;
  return { providerId: body?.messageId ?? null };
}
