import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ID, as, asSuperuser, createTestDb, errorOf, switchActor, type Actor, type TestDb, type Tx } from './harness';

// Invoices and Receipts recorded by hand (issue #41): the money rules the
// database enforces whoever calls it. The seed holds ID.invoice (paid,
// with ID.receipt) and ID.invoiceLeaf (unpaid), both R400 on ID.booking.
//
// The rule that a paid Invoice and its Receipt go together is checked at
// commit (deferred constraint triggers). These checks always roll back, so
// settle() asks for that check on the spot, as a commit would run it.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

const settle = (tx: Tx) => tx`set constraints all immediate`;

async function invoice(tx: Tx, id: string) {
  const [row] = await tx`select status, amount, is_active from invoices where id = ${id}`;
  return row;
}

async function receiptsFor(tx: Tx, invoiceId: string) {
  return tx`
    select amount, paid_at, refunded_at, refund_amount, refund_note
    from receipts where invoice_id = ${invoiceId}`;
}

async function payLeaf(tx: Tx, paidAt: string | null = null): Promise<string> {
  const [row] = await tx`select public.mark_invoice_paid(${ID.invoiceLeaf}, ${paidAt}) as id`;
  return row['id'] as string;
}

describe('raising an Invoice', () => {
  for (const kind of ['deposit', 'balance', 'full'] as const) {
    test(`accounting raises a ${kind} Invoice against a Booking, unpaid, for the exact amount`, async () => {
      const row = await as(db.sql, 'accounting', async (tx) => {
        const [created] = await tx`
          insert into invoices (booking_id, amount, kind) values (${ID.booking}, '1850.50', ${kind})
          returning status, amount::text as amount, kind`;
        await settle(tx);
        return created;
      });
      expect(row).toEqual({ status: 'unpaid', amount: '1850.50', kind });
    });
  }

  for (const amount of ['-1', '0']) {
    test(`an Invoice for R${amount} is refused`, async () => {
      const err = await errorOf(
        as(db.sql, 'accounting', (tx) => tx`insert into invoices (booking_id, amount, kind) values (${ID.booking}, ${amount}, 'full')`),
      );
      expect(err.message).toContain('invoices_amount_positive');
    });
  }

  test('an Invoice cannot be raised already paid', async () => {
    const err = await errorOf(
      as(db.sql, 'admin', (tx) => tx`insert into invoices (booking_id, amount, kind, status) values (${ID.booking}, 10, 'full', 'paid')`),
    );
    expect(err.message).toContain('An Invoice is raised unpaid');
  });

  for (const actor of ['writer', 'nonstaff'] as const) {
    test(`${actor} cannot raise an Invoice`, async () => {
      const err = await errorOf(
        as(db.sql, actor, (tx) => tx`insert into invoices (booking_id, amount, kind) values (${ID.booking}, 10, 'full')`),
      );
      expect(err.message).toContain('violates row-level security policy');
    });
  }

  test('anon cannot raise an Invoice', async () => {
    const err = await errorOf(
      as(db.sql, 'anon', (tx) => tx`insert into invoices (booking_id, amount, kind) values (${ID.booking}, 10, 'full')`),
    );
    expect(err.message).toContain('permission denied');
  });

  test('an unpaid Invoice can be edited, deactivated and reactivated', async () => {
    const row = await as(db.sql, 'accounting', async (tx) => {
      await tx`update invoices set amount = 450, kind = 'full' where id = ${ID.invoiceLeaf}`;
      await tx`update invoices set is_active = false where id = ${ID.invoiceLeaf}`;
      await tx`update invoices set is_active = true where id = ${ID.invoiceLeaf}`;
      await settle(tx);
      const [stored] = await tx`select amount::text as amount, kind, is_active from invoices where id = ${ID.invoiceLeaf}`;
      return stored;
    });
    expect(row).toEqual({ amount: '450.00', kind: 'full', is_active: true });
  });
});

describe('marking an Invoice paid (mark_invoice_paid)', () => {
  for (const actor of ['accounting', 'admin', 'multi'] as const) {
    test(`${actor} marks an Invoice paid and exactly one Receipt for its whole amount is recorded`, async () => {
      const result = await as(db.sql, actor, async (tx) => {
        const receiptId = await payLeaf(tx, '2026-12-01T10:00:00+02:00');
        await settle(tx);
        const [receipt] = await tx`select id, amount::text as amount, paid_at from receipts where invoice_id = ${ID.invoiceLeaf}`;
        return {
          status: (await invoice(tx, ID.invoiceLeaf))['status'],
          receipts: (await receiptsFor(tx, ID.invoiceLeaf)).length,
          sameId: receipt['id'] === receiptId,
          amount: receipt['amount'],
          paidAt: new Date(receipt['paid_at'] as string).toISOString(),
        };
      });
      expect(result).toEqual({
        status: 'paid',
        receipts: 1,
        sameId: true,
        amount: '400.00',
        paidAt: '2026-12-01T08:00:00.000Z',
      });
    });
  }

  test('with no payment time given, the payment is recorded now', async () => {
    const now = await as(db.sql, 'accounting', async (tx) => {
      await payLeaf(tx);
      const [row] = await tx`select paid_at = now() as now from receipts where invoice_id = ${ID.invoiceLeaf}`;
      return row['now'];
    });
    expect(now).toBe(true);
  });

  test('an Invoice cannot be paid twice: the second call fails and there is still one Receipt', async () => {
    const result = await as(db.sql, 'accounting', async (tx) => {
      await payLeaf(tx);
      await tx`savepoint second`;
      const err = await errorOf(payLeaf(tx));
      await tx`rollback to savepoint second`;
      return { message: err.message, receipts: (await receiptsFor(tx, ID.invoiceLeaf)).length };
    });
    expect(result).toEqual({ message: 'This Invoice is already paid', receipts: 1 });
  });

  test('the seeded paid Invoice cannot be paid again', async () => {
    const err = await errorOf(as(db.sql, 'accounting', (tx) => tx`select public.mark_invoice_paid(${ID.invoice})`));
    expect(err.message).toBe('This Invoice is already paid');
  });

  test('a deactivated Invoice cannot be paid', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', async (tx) => {
        await tx`update invoices set is_active = false where id = ${ID.invoiceLeaf}`;
        return payLeaf(tx);
      }),
    );
    expect(err.message).toBe('A deactivated Invoice cannot be paid');
  });

  test('a payment cannot be recorded in the future', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', (tx) => tx`select public.mark_invoice_paid(${ID.invoiceLeaf}, now() + interval '1 hour')`),
    );
    expect(err.message).toBe('A payment cannot be recorded in the future');
  });

  for (const actor of ['writer', 'nonstaff'] as const) {
    test(`${actor} cannot mark an Invoice paid: it is not found`, async () => {
      const err = await errorOf(as(db.sql, actor, (tx) => payLeaf(tx)));
      expect(err.message).toBe('Invoice not found');
    });
  }

  test('anon cannot call mark_invoice_paid at all', async () => {
    const err = await errorOf(as(db.sql, 'anon', (tx) => payLeaf(tx)));
    expect(err.message).toContain('permission denied for function mark_invoice_paid');
  });

  test('two staff paying the same Invoice at once: one succeeds, the other is told it is already paid', async () => {
    const [{ id }] = await db.sql`
      insert into invoices (booking_id, amount, kind) values (${ID.bookingLeaf}, 300, 'full') returning id`;
    const first = await db.sql.reserve();
    const second = await db.sql.reserve();
    try {
      for (const tx of [first, second]) {
        await tx`begin`;
        await switchActor(tx, 'accounting');
      }
      await first`select public.mark_invoice_paid(${id})`;
      const waiting = errorOf(second`select public.mark_invoice_paid(${id})`);
      await first`commit`;
      expect((await waiting).message).toBe('This Invoice is already paid');
    } finally {
      await second`rollback`.catch(() => undefined);
      first.release();
      second.release();
    }
    const receipts = await db.sql`select id from receipts where invoice_id = ${id}`;
    expect(receipts.length).toBe(1);
  });
});

describe('a paid Invoice and its Receipt stay together', () => {
  test('setting an Invoice paid directly, without a Receipt, fails when the transaction ends', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', async (tx) => {
        await tx`update invoices set status = 'paid' where id = ${ID.invoiceLeaf}`;
        await settle(tx);
      }),
    );
    expect(err.message).toBe('A paid Invoice must have its Receipt');
  });

  test('a Receipt for an unpaid Invoice fails when the transaction ends', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', async (tx) => {
        await tx`insert into receipts (invoice_id, paid_at, amount) values (${ID.invoiceLeaf}, now(), 400)`;
        await settle(tx);
      }),
    );
    expect(err.message).toBe('An unpaid Invoice cannot have a Receipt');
  });

  test('a Receipt for less than the Invoice fails when the transaction ends', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', async (tx) => {
        await tx`update invoices set status = 'paid' where id = ${ID.invoiceLeaf}`;
        await tx`insert into receipts (invoice_id, paid_at, amount) values (${ID.invoiceLeaf}, now(), 399.99)`;
        await settle(tx);
      }),
    );
    expect(err.message).toBe('A Receipt is for its Invoice\'s whole amount');
  });

  test('an Invoice has at most one Receipt', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', (tx) => tx`insert into receipts (invoice_id, paid_at, amount) values (${ID.invoice}, now(), 400)`),
    );
    expect(err.message).toContain('receipts_one_per_invoice');
  });

  test('a Receipt cannot be moved to another Invoice', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', (tx) => tx`update receipts set invoice_id = ${ID.invoiceLeaf} where id = ${ID.receipt}`),
    );
    expect(err.message).toBe('A Receipt cannot be changed');
  });
});

describe('a paid Invoice is fixed', () => {
  const changes: [string, (tx: Tx) => Promise<unknown>, string][] = [
    ['its amount', (tx) => tx`update invoices set amount = 1 where id = ${ID.invoice}`, 'A paid Invoice cannot be changed'],
    ['its kind', (tx) => tx`update invoices set kind = 'full' where id = ${ID.invoice}`, 'A paid Invoice cannot be changed'],
    ['its Booking', (tx) => tx`update invoices set booking_id = ${ID.bookingLeaf} where id = ${ID.invoice}`, 'A paid Invoice cannot be changed'],
    ['back to unpaid', (tx) => tx`update invoices set status = 'unpaid' where id = ${ID.invoice}`, 'An Invoice cannot go from paid to unpaid'],
    ['deactivated', (tx) => tx`update invoices set is_active = false where id = ${ID.invoice}`, 'A paid Invoice cannot be changed'],
  ];
  for (const [what, change, message] of changes) {
    test(`admin cannot change ${what}`, async () => {
      const err = await errorOf(as(db.sql, 'admin', change));
      expect(err.message).toBe(message);
    });
  }

  test('an unpaid Invoice cannot jump straight to refunded', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', (tx) => tx`update invoices set status = 'manual_refund_recorded' where id = ${ID.invoiceLeaf}`),
    );
    expect(err.message).toBe('An Invoice cannot go from unpaid to manual_refund_recorded');
  });

  test('a status change cannot carry another change with it', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', (tx) => tx`update invoices set status = 'paid', amount = 1 where id = ${ID.invoiceLeaf}`),
    );
    expect(err.message).toBe('An Invoice\'s status changes on its own, with nothing else in the same change');
  });

  const receiptChanges: [string, (tx: Tx) => Promise<unknown>][] = [
    ['its amount', (tx) => tx`update receipts set amount = 1 where id = ${ID.receipt}`],
    ['when it was paid', (tx) => tx`update receipts set paid_at = now() - interval '2 days' where id = ${ID.receipt}`],
  ];
  for (const [what, change] of receiptChanges) {
    test(`admin cannot change a Receipt's ${what}`, async () => {
      const err = await errorOf(as(db.sql, 'admin', change));
      expect(err.message).toBe('A Receipt cannot be changed');
    });
  }

  for (const actor of ['admin', 'accounting'] as const) {
    test(`${actor} cannot deactivate a Receipt`, async () => {
      const err = await errorOf(
        as(db.sql, actor, (tx) => tx`update receipts set is_active = false where id = ${ID.receipt}`),
      );
      expect(err.message).toBe('A Receipt cannot be changed');
    });
  }

  test('even the superuser cannot deactivate a paid Invoice or a Receipt', async () => {
    for (const statement of [
      'update invoices set is_active = false where status <> \'unpaid\'',
      'update receipts set is_active = false',
    ]) {
      const err = await errorOf(db.sql.unsafe(statement));
      expect(err.message).toMatch(/invoices_only_unpaid_deactivated|receipts_always_active|cannot be changed/);
    }
  });
});

describe('recording a refund made outside the system (record_manual_refund)', () => {
  const refund = (tx: Tx, amount: string, at: string | null = null, note: string | null = null) =>
    tx`select public.record_manual_refund(${ID.invoice}, ${amount}, ${at}, ${note})`;

  for (const [label, amount] of [['a full', '400'], ['a part', '150.25']] as const) {
    test(`accounting records ${label} refund on the Receipt and the Invoice becomes manual_refund_recorded`, async () => {
      const result = await as(db.sql, 'accounting', async (tx) => {
        await refund(tx, amount, null, '  EFT back to customer  ');
        await settle(tx);
        const [receipt] = await tx`
          select amount::text as amount, refund_amount::text as refund_amount, refunded_at = now() as now, refund_note
          from receipts where id = ${ID.receipt}`;
        return { status: (await invoice(tx, ID.invoice))['status'], receipt };
      });
      expect(result).toEqual({
        status: 'manual_refund_recorded',
        receipt: { amount: '400.00', refund_amount: Number(amount).toFixed(2), now: true, refund_note: 'EFT back to customer' },
      });
    });
  }

  test('a refund without a note stores no note', async () => {
    const note = await as(db.sql, 'accounting', async (tx) => {
      await refund(tx, '400', null, '   ');
      const [row] = await tx`select refund_note from receipts where id = ${ID.receipt}`;
      return row['refund_note'];
    });
    expect(note).toBeNull();
  });

  const refused: [string, (tx: Tx) => Promise<unknown>, string][] = [
    ['more than was paid', (tx) => refund(tx, '400.01'), 'receipts_refund_within_payment'],
    ['nothing', (tx) => refund(tx, '0'), 'receipts_refund_within_payment'],
    ['a negative amount', (tx) => refund(tx, '-5'), 'receipts_refund_within_payment'],
    ['from before the payment', (tx) => refund(tx, '10', '2000-01-01T00:00:00Z'), 'receipts_refund_after_payment'],
    ['in the future', (tx) => refund(tx, '10', '2999-01-01T00:00:00Z'), 'A refund cannot be recorded in the future'],
    [
      'on an unpaid Invoice',
      (tx) => tx`select public.record_manual_refund(${ID.invoiceLeaf}, 10)`,
      'Only a paid Invoice can be refunded; this one is unpaid',
    ],
  ];
  for (const [what, call, message] of refused) {
    test(`a refund of ${what} is refused`, async () => {
      const err = await errorOf(as(db.sql, 'accounting', call));
      expect(err.message).toContain(message);
    });
  }

  test('a refund is recorded once', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', async (tx) => {
        await refund(tx, '100');
        return refund(tx, '100');
      }),
    );
    expect(err.message).toBe('Only a paid Invoice can be refunded; this one is manual_refund_recorded');
  });

  test('a recorded refund cannot be changed, and the refunded Invoice is fixed', async () => {
    const messages = await as(db.sql, 'admin', async (tx) => {
      await refund(tx, '100');
      const attempts = [
        `update receipts set refund_amount = 50 where id = '${ID.receipt}'`,
        `update receipts set refund_note = 'changed' where id = '${ID.receipt}'`,
        `update invoices set status = 'paid' where id = '${ID.invoice}'`,
        `update invoices set amount = 1 where id = '${ID.invoice}'`,
      ];
      const result: string[] = [];
      for (const statement of attempts) {
        await tx`savepoint attempt`;
        result.push((await errorOf(tx.unsafe(statement))).message);
        await tx`rollback to savepoint attempt`;
      }
      return result;
    });
    expect(messages).toEqual([
      'A refund is recorded once and cannot be changed',
      'A refund is recorded once and cannot be changed',
      'An Invoice cannot go from manual_refund_recorded to paid',
      'A manual_refund_recorded Invoice cannot be changed',
    ]);
  });

  test('marking the Invoice refunded directly, without recording it on the Receipt, fails when the transaction ends', async () => {
    const err = await errorOf(
      as(db.sql, 'accounting', async (tx) => {
        await tx`update invoices set status = 'manual_refund_recorded' where id = ${ID.invoice}`;
        await settle(tx);
      }),
    );
    expect(err.message).toBe('An Invoice is refunded exactly when its Receipt records the refund');
  });

  for (const actor of ['writer', 'nonstaff'] as const) {
    test(`${actor} cannot record a refund: the Invoice is not found`, async () => {
      const err = await errorOf(as(db.sql, actor, (tx) => refund(tx, '10')));
      expect(err.message).toBe('Invoice not found');
    });
  }

  test('anon cannot call record_manual_refund at all', async () => {
    const err = await errorOf(as(db.sql, 'anon', (tx) => refund(tx, '10')));
    expect(err.message).toContain('permission denied for function record_manual_refund');
  });
});

describe('the events log records every money change', () => {
  async function loggedAs(actor: Actor, fn: (tx: Tx) => Promise<unknown>) {
    return as(db.sql, actor, async (tx) => {
      const [last] = await asSuperuser(tx, () => tx`select coalesce(max(id), 0)::int as id from events_log`);
      await fn(tx);
      return asSuperuser(tx, async () => [
        ...(await tx`
          select actor_id, table_name, action, changes from events_log
          where id > ${last['id']} order by id`),
      ]);
    });
  }

  test('marking paid logs the Invoice status change and the new Receipt, by the Accounting user', async () => {
    const events = await loggedAs('accounting', (tx) => payLeaf(tx, '2026-12-01T10:00:00Z'));
    expect(events.map((e) => [e['actor_id'], e['table_name'], e['action']])).toEqual([
      [ID.accounting, 'invoices', 'update'],
      [ID.accounting, 'receipts', 'insert'],
    ]);
    expect(events[0]['changes']).toEqual({ status: { old: 'unpaid', new: 'paid' } });
    expect(events[1]['changes']).toMatchObject({ invoice_id: ID.invoiceLeaf, amount: 400 });
  });

  test('recording a refund logs the Receipt change and the Invoice status change', async () => {
    const events = await loggedAs('accounting', (tx) => tx`select public.record_manual_refund(${ID.invoice}, 100)`);
    expect(events.map((e) => [e['table_name'], e['action'], Object.keys(e['changes'] as object).sort()])).toEqual([
      ['receipts', 'update', ['refund_amount', 'refunded_at']],
      ['invoices', 'update', ['status']],
    ]);
  });
});

describe('function privileges', () => {
  test('only signed-in users and the service role may call the money functions', async () => {
    const rows = await db.sql`
      select p.proname as name,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             has_function_privilege('service_role', p.oid, 'execute') as service_role
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('mark_invoice_paid', 'record_manual_refund')
      order by p.proname`;
    expect(rows).toEqual([
      { name: 'mark_invoice_paid', anon: false, authenticated: true, service_role: true },
      { name: 'record_manual_refund', anon: false, authenticated: true, service_role: true },
    ]);
  });

  test('no API role may call the money trigger functions directly', async () => {
    const rows = await db.sql`
      select p.proname as name
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('guard_invoice_change', 'guard_receipt_change', 'check_invoice_settlement')
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`;
    expect(rows).toEqual([]);
  });
});

describe('the Accounting Role describes the money rules', () => {
  test('its description says paid invoices and receipts are fixed', async () => {
    const [row] = await db.sql`select description from roles where key = 'accounting'`;
    expect(row['description']).toContain('Paid invoices and receipts cannot be changed or deactivated.');
  });
});
