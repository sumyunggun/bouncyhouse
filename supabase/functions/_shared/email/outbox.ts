import type postgres from 'postgres';

// email_outbox as the sender sees it: claim due rows, then record how each
// went. Runs as the database owner, the role the Edge Function's
// SUPABASE_DB_URL connects as, which row-level security does not limit.

export interface OutboxRow {
  id: string;
  template: string;
  toAddress: string;
  payload: unknown;
  // Attempts so far, the one just claimed included.
  attempts: number;
}

export interface OutboxStore {
  // Up to `limit` due rows, each counted as one more attempt and leased
  // for `leaseSeconds`: no other claim returns it until the lease ends,
  // so a sender that dies mid-send leaves its rows to be retried, not lost.
  claim(limit: number, leaseSeconds: number): Promise<OutboxRow[]>;
  markSent(id: string): Promise<void>;
  markRetry(id: string, error: string, delaySeconds: number): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}

export function createOutboxStore(sql: postgres.ISql): OutboxStore {
  return {
    async claim(limit, leaseSeconds) {
      // FOR UPDATE SKIP LOCKED: a row another sender is claiming right now
      // is skipped, not waited for; once that claim commits, the lease
      // has moved next_attempt_at past now() and the row is no longer due.
      const rows = await sql`
        update public.email_outbox o
        set attempts = o.attempts + 1,
            next_attempt_at = now() + make_interval(secs => ${leaseSeconds})
        where o.id in (
          select id from public.email_outbox
          where status = 'pending' and is_active and next_attempt_at <= now()
          order by next_attempt_at, id
          limit ${limit}
          for update skip locked
        )
        returning o.id, o.template, o.to_address, o.payload, o.attempts`;
      return rows.map((r) => ({
        id: r['id'] as string,
        template: r['template'] as string,
        toAddress: r['to_address'] as string,
        payload: r['payload'],
        attempts: r['attempts'] as number,
      }));
    },

    async markSent(id) {
      await sql`
        update public.email_outbox
        set status = 'sent', sent_at = now(), last_error = null
        where id = ${id}`;
    },

    async markRetry(id, error, delaySeconds) {
      await sql`
        update public.email_outbox
        set last_error = ${error}, next_attempt_at = now() + make_interval(secs => ${delaySeconds})
        where id = ${id}`;
    },

    async markFailed(id, error) {
      await sql`
        update public.email_outbox
        set status = 'failed', last_error = ${error}
        where id = ${id}`;
    },
  };
}
