import { describeError, isDeliverableAddress } from './message.ts';
import type { OutboxStore } from './outbox.ts';
import { retryDelaySeconds } from './retry.ts';
import { renderEmail } from './templates.ts';
import type { MailTransport } from './transport.ts';

export interface SendOptions {
  store: OutboxStore;
  transport: MailTransport;
  from: string;
  batchSize?: number;
  leaseSeconds?: number;
}

export interface SendResult {
  claimed: number;
  sent: number;
  retrying: number;
  failed: number;
}

// Claims one batch of due emails and sends each. A row that cannot be
// rendered or has an undeliverable address fails at once; a transport
// failure is retried on the schedule in retry.ts. One failure never stops
// the rest of the batch. Returns counts only: nothing here logs a body,
// an address or a credential.
export async function sendPending(options: SendOptions): Promise<SendResult> {
  const { store, transport, from, batchSize = 20, leaseSeconds = 300 } = options;
  const result: SendResult = { claimed: 0, sent: 0, retrying: 0, failed: 0 };
  const rows = await store.claim(batchSize, leaseSeconds);
  result.claimed = rows.length;

  for (const row of rows) {
    let email;
    try {
      email = renderEmail(row.template, row.payload);
    } catch (err) {
      await store.markFailed(row.id, describeError(err));
      result.failed++;
      continue;
    }
    if (!isDeliverableAddress(row.toAddress)) {
      await store.markFailed(row.id, 'the recipient address is not deliverable');
      result.failed++;
      continue;
    }

    try {
      await transport.send({ ...email, from, to: row.toAddress });
    } catch (err) {
      const delay = retryDelaySeconds(row.attempts);
      if (delay === null) {
        await store.markFailed(row.id, describeError(err));
        result.failed++;
      } else {
        await store.markRetry(row.id, describeError(err), delay);
        result.retrying++;
      }
      continue;
    }
    await store.markSent(row.id);
    result.sent++;
  }
  return result;
}
