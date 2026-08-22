import { prisma } from '../../db.js';
import { env } from '../../env.js';
import type { EmailLog, Prisma } from '../../generated/prisma/client.js';
import { render, type TemplateName, type TemplatePayload } from './templates.js';
import { sendEmail } from './driver.js';

type Enqueue = {
  dedupeKey: string;
  recipientId: string;
  to: string;
  template: TemplateName;
  payload: TemplatePayload;
};

/**
 * Queued inside the caller's transaction: if the change commits, the message is
 * guaranteed to be attempted, and if it rolls back no phantom email survives.
 * The unique dedupeKey makes a repeat enqueue a no-op rather than a duplicate.
 */
export async function enqueueEmails(tx: Prisma.TransactionClient, messages: Enqueue[]) {
  if (messages.length === 0) return;

  await tx.emailLog.createMany({
    skipDuplicates: true,
    data: messages.map((message) => ({
      dedupeKey: message.dedupeKey,
      recipientId: message.recipientId,
      to: message.to,
      subject: render(message.template, message.payload).subject,
      template: message.template,
      payload: message.payload as Prisma.InputJsonValue,
    })),
  });
}

/**
 * Claims a batch atomically and pushes each row's next attempt into the future, so
 * a crash mid-send leaves the row to be retried rather than lost, and a second
 * worker cannot pick up the same message. SKIP LOCKED keeps the two from blocking.
 */
async function claimBatch(): Promise<EmailLog[]> {
  return prisma.$queryRaw<EmailLog[]>`
    UPDATE "EmailLog"
       SET attempts = attempts + 1,
           "nextAttemptAt" = now() + interval '2 minutes'
     WHERE id IN (
       SELECT id FROM "EmailLog"
        WHERE status = 'PENDING' AND "nextAttemptAt" <= now()
        ORDER BY "nextAttemptAt" ASC
        LIMIT ${env.EMAIL_BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
     )
     RETURNING *`;
}

const backoffMinutes = (attempts: number) => Math.min(2 ** attempts, 60);

export async function drainOnce(log?: { warn: (o: unknown, m: string) => void }) {
  const claimed = await claimBatch();
  let sent = 0;
  let failed = 0;

  for (const row of claimed) {
    const message = render(row.template as TemplateName, row.payload as TemplatePayload);

    try {
      const { providerId } = await sendEmail({
        to: row.to,
        toName: (row.payload as TemplatePayload).recipientName ?? row.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
      });

      await prisma.emailLog.update({
        where: { id: row.id },
        data: { status: 'SENT', sentAt: new Date(), providerId, lastError: null },
      });
      sent += 1;
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'unknown error';
      const exhausted = row.attempts >= env.EMAIL_MAX_ATTEMPTS;

      await prisma.emailLog.update({
        where: { id: row.id },
        data: {
          status: exhausted ? 'FAILED' : 'PENDING',
          lastError: reason.slice(0, 500),
          nextAttemptAt: new Date(Date.now() + backoffMinutes(row.attempts) * 60_000),
        },
      });

      log?.warn({ emailId: row.id, attempts: row.attempts, reason }, 'email delivery failed');
      failed += 1;
    }
  }

  return { claimed: claimed.length, sent, failed };
}

export function startEmailWorker(log: {
  warn: (o: unknown, m: string) => void;
  error: (o: unknown, m: string) => void;
}) {
  const timer = setInterval(() => {
    drainOnce(log).catch((err) => log.error({ err }, 'email queue drain failed'));
  }, env.EMAIL_WORKER_INTERVAL_MS);

  timer.unref();
  return () => clearInterval(timer);
}
