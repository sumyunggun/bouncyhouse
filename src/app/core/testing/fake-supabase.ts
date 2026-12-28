import { AuthApiError, SupabaseClient } from '@supabase/supabase-js';
import { ALL_ROLES, Role } from '../auth.service';
import { SupabaseService } from '../supabase.service';
import {
  LANDING_IMAGES_BUCKET,
  LANDING_IMAGE_MAX_BYTES,
  LANDING_IMAGE_TYPES,
  LANDING_TEXT_MAX_LENGTH,
} from '../landing-content/model';

// In-memory stand-in for the parts of the Supabase client the app uses:
// Auth (session, password sign-in, sign-out, auth events) and the tables
// listed in TABLE_ACCESS plus `staff_roles`, all behind one query builder
// (FakeQuery: select with embeds, eq/is/lt/gte filters, order, limit,
// range, insert, update, upsert, single, maybeSingle). Rows live in
// `tables`, keyed by table name, in the database's snake_case columns;
// `seed` adds one with the database's defaults. Each request answers after
// a short delay and sees what the signed-in Staff Account's Roles allow
// under the row-level security of tests/rls/matrix.test.ts. Responses
// follow supabase-js's documented shapes ({ data, error }), and wrong
// credentials fail the way Supabase Auth does (AuthApiError, status 400,
// code 'invalid_credentials'). The `held_roles` function answers as
// drizzle/0011 does: active assignments, on an active Staff Account, of
// Roles active in `roles`; row-level security uses the same answer. The
// `submit_booking` function saves a Booking and its items as drizzle/0014
// does: all of them under the caller's insert rights, or none, each item
// priced at its effective price. catalog_items carries the computed
// column `effective_price`, worked out as public.effective_price() does
// (migration effective_price_submit_booking). submit_booking() also
// claims a free Unit per quantity for each item whose Catalog Item has
// Units, recording it in `booking_item_units`, and refuses with "Not
// enough available for that date" when too few are free or the Catalog
// Item is not active, and refuses an inactive Delivery Zone. Changing
// whether a Booking or Booking Item stands releases or takes back its
// Units as migration release_booking_units does. The `item_availability` function answers as migration
// item_availability does: free Unit counts per active Catalog Item,
// counted over every row whatever the caller may read, for dates from
// today (UTC) up to two years ahead. Promotion windows are
// read against the real clock (Date.now()). The `mark_invoice_paid` and
// `record_manual_refund` functions, and the money rules on `invoices` and
// `receipts`, answer as migration invoice_money_rules does. A failed
// sign-out request clears the stored session only with scope 'local', as
// auth-js does. `my_notifications` and `set_my_notifications` answer and
// change the signed-in Staff Account's own notify_new_items as migration
// staff_new_item_notifications does. The `review_link_greeting` and
// `submit_review` functions answer as migration review_link does, against
// `review_requests` rows that hold the SHA-256 of each link's token
// (`withReviewLink` adds one), with today taken as South Africa's date on
// the real clock. The `save_promotion` function saves a Promotion and its
// Catalog Item links as migration save_promotion does: all or nothing,
// under the caller's rights. Storage models the one bucket the
// app uses, landing-images, as drizzle/0022 configures it and
// tests/rls/content.test.ts asserts: Admin and Content Writer may upload
// (never overwriting, as the app asks), list and remove objects named
// `<image key>/<uuid>.<png|jpg|webp>`; the bucket refuses other types and
// files over its size limit; anyone gets a public URL.
export interface FakeStaffAccount {
  id: string;
  email: string;
  password: string;
  roles: Role[];
  // Roles whose staff_roles row is inactive.
  inactiveRoles?: Role[];
}

export type FakeRow = Record<string, unknown>;
export type FakeTable =
  | 'bookings'
  | 'booking_items'
  | 'booking_item_units'
  | 'inquiries'
  | 'delivery_zones'
  | 'quotes'
  | 'invoices'
  | 'receipts'
  | 'events_log'
  | 'staff_accounts'
  | 'settings'
  | 'catalog_items'
  | 'units'
  | 'roles'
  | 'reviews'
  | 'review_requests'
  | 'content'
  | 'promotions'
  | 'promotion_items';

interface FakeSession {
  user: { id: string; email: string };
}

type AuthListener = (event: string, session: FakeSession | null) => void;

const CONNECTION_LOST = { message: 'connection lost', code: '08006' };
const NOT_ENOUGH_AVAILABLE = { message: 'Not enough available for that date', code: '23514' };

export class FakeSupabase {
  session: FakeSession | null = null;
  signInFailure: 'network' | 'rate-limit' | null = null;
  rolesQueryFails = false;
  signOutRequestFails = false;
  rolesQueryCount = 0;
  private readonly reads = new Map<string, number>();
  // Rows of every modelled table but staff_roles, by table name.
  readonly tables: Record<FakeTable, FakeRow[]> = {
    bookings: [],
    booking_items: [],
    booking_item_units: [],
    inquiries: [],
    delivery_zones: [],
    quotes: [],
    invoices: [],
    receipts: [],
    events_log: [],
    staff_accounts: [],
    settings: [],
    catalog_items: [],
    units: [],
    roles: ALL_ROLES.map((key) => ({ key, is_active: true })),
    reviews: [],
    review_requests: [],
    content: [],
    promotions: [],
    promotion_items: [],
  };
  // Objects in Storage, by `<bucket>/<name>`.
  readonly storageObjects = new Map<string, FakeStorageObject>();
  // Whether Storage requests fail the way a dropped connection does.
  storageFails = false;
  // Tables whose requests fail the way a dropped connection does.
  readonly failingTables = new Set<string>();
  // Database functions whose calls fail the way a dropped connection does.
  readonly failingFunctions = new Set<string>();
  private readonly listeners: AuthListener[] = [];
  private nextId = 1;
  private clock = Date.UTC(2026, 11, 1);

  constructor(private readonly users: FakeStaffAccount[] = []) {}

  // A session already open (as on page load) for a Staff Account holding
  // exactly these `staff_roles` rows.
  static signedInWith(roles: Role[]): FakeSupabase {
    return new FakeSupabase([
      { id: 'u-staff', email: 'staff@example.com', password: 'right-pass', roles },
    ]).signInAs('staff@example.com');
  }

  signInAs(email: string): this {
    const user = this.users.find((candidate) => candidate.email === email);
    if (!user) {
      throw new Error(`FakeSupabase has no user ${email}`);
    }
    this.session = { user: { id: user.id, email: user.email } };
    return this;
  }

  expireSession(): void {
    this.session = null;
    this.emit('SIGNED_OUT');
  }

  // Another browser tab signing in: auth-js broadcasts its SIGNED_IN here.
  signInElsewhere(email: string): void {
    this.signInAs(email);
    this.emit('SIGNED_IN');
  }

  // Roles held by the signed-in Staff Account; none for a signed-out visitor.
  heldRoles(): readonly Role[] {
    const id = this.session?.user.id;
    const account = this.tables.staff_accounts.find((row) => row['id'] === id);
    if (account?.['is_active'] === false) {
      return [];
    }
    const assigned = this.users.find((user) => user.id === id)?.roles ?? [];
    return assigned.filter((role) =>
      this.tables.roles.some((row) => row['key'] === role && row['is_active'] === true),
    );
  }

  // The settings rows, as the `settings` table holds them.
  get settings(): FakeRow[] {
    return this.tables.settings;
  }

  // A Booking whose event was yesterday in South Africa, with a usable
  // review link for `token`, as queue_review_requests() leaves them; the
  // Booking's and the link's own columns may be overridden. Returns the
  // Booking.
  async withReviewLink(token: string, booking: FakeRow = {}, request: FakeRow = {}): Promise<FakeRow> {
    const stored = this.seed('bookings', {
      customer_name: 'Thandi Mokoena',
      customer_contact: '+27555555555',
      customer_email: 'thandi@example.test',
      event_date: southAfricanDate(Date.now() - DAY_MS),
      ...booking,
    });
    this.seed('review_requests', {
      booking_id: stored['id'],
      token_hash: await reviewTokenHash(token),
      expires_at: new Date(Date.now() + 60 * DAY_MS).toISOString(),
      ...request,
    });
    return stored;
  }

  // Adds rows to a table with the database's defaults.
  withRows(table: string, rows: FakeRow[]): this {
    for (const row of rows) {
      this.seed(table, row);
    }
    return this;
  }

  // Adds a settings row as the database would hold it, without the
  // generated columns.
  withSetting(key: string, value: string, isActive = true): this {
    this.tables.settings.push({ key, value, is_active: isActive });
    return this;
  }

  // Whether requests to the settings table fail.
  get settingsQueryFails(): boolean {
    return this.failingTables.has('settings');
  }

  set settingsQueryFails(fails: boolean) {
    if (fails) {
      this.failingTables.add('settings');
    } else {
      this.failingTables.delete('settings');
    }
  }

  get settingsReadCount(): number {
    return this.readCount('settings');
  }

  // How many select requests the table has received.
  readCount(table: string): number {
    return this.reads.get(table) ?? 0;
  }

  countRead(table: string): void {
    this.reads.set(table, this.readCount(table) + 1);
  }

  // Adds a row to a table, filling what the database would: an id,
  // is_active true, a creation time one minute after the last, and the
  // table's column defaults. Returns the stored row.
  seed(table: string, row: FakeRow): FakeRow {
    const stored = this.withDefaults(table, row);
    this.rows(table).push(stored);
    return stored;
  }

  readonly client = {
    auth: {
      getSession: async () => ({ data: { session: this.session }, error: null }),
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        if (this.signInFailure === 'network') {
          return { data: { user: null, session: null }, error: new Error('Failed to fetch') };
        }
        if (this.signInFailure === 'rate-limit') {
          return {
            data: { user: null, session: null },
            error: new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'),
          };
        }
        const user = this.users.find(
          (candidate) => candidate.email === email && candidate.password === password,
        );
        if (!user) {
          return {
            data: { user: null, session: null },
            error: new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'),
          };
        }
        this.session = { user: { id: user.id, email: user.email } };
        this.emit('SIGNED_IN');
        return { data: { user: this.session.user, session: this.session }, error: null };
      },
      signOut: async ({ scope = 'global' }: { scope?: 'global' | 'local' | 'others' } = {}) => {
        if (this.signOutRequestFails && scope !== 'local') {
          return { error: new AuthApiError('Internal server error', 500, 'unexpected_failure') };
        }
        this.session = null;
        this.emit('SIGNED_OUT');
        return {
          error: this.signOutRequestFails
            ? new AuthApiError('Internal server error', 500, 'unexpected_failure')
            : null,
        };
      },
      onAuthStateChange: (listener: AuthListener) => {
        this.listeners.push(listener);
        return {
          data: {
            subscription: {
              unsubscribe: () => this.listeners.splice(this.listeners.indexOf(listener), 1),
            },
          },
        };
      },
    },
    from: (table: string) => new FakeQuery(this, table),
    storage: { from: (bucket: string) => this.bucket(bucket) },
    rpc: (name: string, args: FakeRow = {}) => this.callFunction(name, args),
  };

  provider() {
    return {
      provide: SupabaseService,
      useValue: { client: this.client as unknown as SupabaseClient },
    };
  }

  private bucket(bucket: string) {
    return {
      upload: async (name: string, file: Blob, options: { contentType?: string; upsert?: boolean } = {}) => {
        await delay();
        const refused = this.refuseUpload(bucket, name, file, options);
        if (refused) {
          return { data: null, error: refused };
        }
        const contentType = options.contentType ?? file.type;
        this.storageObjects.set(`${bucket}/${name}`, { bucket, name, contentType, size: file.size });
        return { data: { path: name, fullPath: `${bucket}/${name}` }, error: null };
      },
      remove: async (names: string[]) => {
        await delay();
        if (this.storageFails) {
          return { data: null, error: storageError('connection lost', '500') };
        }
        if (!this.writesLandingImages(bucket)) {
          return { data: [], error: null };
        }
        const removed = names.filter((name) => this.storageObjects.delete(`${bucket}/${name}`));
        return { data: removed.map((name) => ({ name, bucket_id: bucket })), error: null };
      },
      getPublicUrl: (name: string) => ({
        data: { publicUrl: `${FAKE_STORAGE_URL}/object/public/${bucket}/${name}` },
      }),
    };
  }

  // Why Storage would refuse the upload, as the caller; null when it would
  // store it.
  private refuseUpload(
    bucket: string,
    name: string,
    file: Blob,
    options: { contentType?: string; upsert?: boolean },
  ): FakeStorageError | null {
    if (this.storageFails) {
      return storageError('connection lost', '500');
    }
    if (bucket !== LANDING_IMAGES_BUCKET) {
      return storageError('Bucket not found', '404');
    }
    const contentType = options.contentType ?? file.type;
    if (!(contentType in LANDING_IMAGE_TYPES)) {
      return storageError(`mime type ${contentType} is not supported`, '415');
    }
    if (file.size > LANDING_IMAGE_MAX_BYTES) {
      return storageError('The object exceeded the maximum allowed size', '413');
    }
    if (!this.writesLandingImages(bucket) || !LANDING_IMAGE_NAME.test(name)) {
      return storageError('new row violates row-level security policy', '403');
    }
    if (this.storageObjects.has(`${bucket}/${name}`) && !options.upsert) {
      return storageError('The resource already exists', '409');
    }
    return null;
  }

  private writesLandingImages(bucket: string): boolean {
    return bucket === LANDING_IMAGES_BUCKET && holds(this.heldRoles(), ['admin', 'content_writer']);
  }

  private async callFunction(name: string, args: FakeRow): Promise<FakeResult> {
    if (name === 'submit_booking') {
      return this.submitBooking(args);
    }
    if (name === 'item_availability') {
      return this.itemAvailability(args);
    }
    if (name === 'mark_invoice_paid' || name === 'record_manual_refund') {
      return this.settleInvoice(name, args);
    }
    if (name === 'my_notifications' || name === 'set_my_notifications') {
      return this.myNotifications(name, args);
    }
    if (name === 'review_link_greeting') {
      return this.reviewLinkGreeting(args);
    }
    if (name === 'submit_review') {
      return this.submitReview(args);
    }
    if (name === 'save_promotion') {
      return this.savePromotion(args);
    }
    if (name !== 'held_roles') {
      throw new Error(`FakeSupabase does not model function ${name}`);
    }
    this.rolesQueryCount++;
    await delay();
    if (this.rolesQueryFails) {
      return { data: null, error: CONNECTION_LOST };
    }
    return this.session
      ? { data: [...this.heldRoles()], error: null }
      : { data: null, error: { message: `permission denied for function ${name}`, code: '42501' } };
  }

  // One transaction: the Booking and every item are checked before any is
  // stored, so a failure stores nothing. A retry of an already-submitted
  // idempotency_key (drizzle/0019) reports success without storing a
  // second Booking. Each item's unit_price is snapshotted from the
  // Catalog Item's effective price, as submit_booking() does.
  private async submitBooking(args: FakeRow): Promise<FakeResult> {
    await delay();
    if (this.failingTables.has('bookings') || this.failingTables.has('booking_items')) {
      return { data: null, error: CONNECTION_LOST };
    }
    const items = args['items'];
    if (!Array.isArray(items) || items.length === 0) {
      return { data: null, error: { message: 'a Booking needs at least one item', code: '23514' } };
    }
    const idempotencyKey = args['idempotency_key'] ?? null;
    if (
      idempotencyKey !== null &&
      this.tables.bookings.some((row) => row['idempotency_key'] === idempotencyKey)
    ) {
      return { data: null, error: null };
    }
    const bookingId = `bookings-${this.nextId++}`;
    const booking = Object.fromEntries(Object.entries(args).filter(([key]) => key !== 'items'));
    const lines = (items as FakeRow[]).map((item) => ({
      booking_id: bookingId,
      catalog_item_id: item['catalog_item_id'] ?? null,
      quantity: item['quantity'] ?? null,
      unit_price: this.effectivePrice(item['catalog_item_id']),
    }));
    const refused =
      this.refuseInsert('bookings', [booking]) ??
      this.refuseZone(args['delivery_zone_id']) ??
      (lines.every((line) => this.isActive('catalog_items', line.catalog_item_id)) ? null : NOT_ENOUGH_AVAILABLE) ??
      this.refuseInsert('booking_items', lines);
    if (refused) {
      return { data: null, error: refused };
    }
    const claimed: string[] = [];
    const claims = lines.map((line) => {
      const units = this.claimUnits(line, args['event_date'], claimed);
      claimed.push(...(units ?? []));
      return units;
    });
    if (claims.some((claim) => claim === null)) {
      return { data: null, error: NOT_ENOUGH_AVAILABLE };
    }
    this.seed('bookings', { ...booking, id: bookingId });
    lines.forEach((line, index) => {
      const item = this.seed('booking_items', line);
      for (const unitId of claims[index] ?? []) {
        this.seed('booking_item_units', { booking_item_id: item['id'], unit_id: unitId, event_date: args['event_date'] });
      }
    });
    return { data: null, error: null };
  }

  private isActive(table: FakeTable, id: unknown): boolean {
    return this.tables[table].some((row) => row['id'] === id && row['is_active'] === true);
  }

  // Why submit_booking() would refuse the Delivery Zone: it does not exist
  // or is not active. No zone at all is accepted.
  private refuseZone(id: unknown): FakeResult['error'] {
    if (id == null || this.isActive('delivery_zones', id)) {
      return null;
    }
    return this.tables.delivery_zones.some((zone) => zone['id'] === id)
      ? { message: 'That Delivery Zone is no longer available', code: '23514' }
      : {
          message:
            'insert or update on table "bookings" violates foreign key constraint "bookings_delivery_zone_id_delivery_zones_id_fk"',
          code: '23503',
        };
  }

  // sync_booking_units(): the booking_item_units rows to switch when these
  // Bookings or Booking Items change by `values`, and what to, or the
  // refusal when a Unit to take back is held by another Booking.
  unitClaimChanges(
    table: string,
    rows: FakeRow[],
    values: FakeRow,
  ): { claims: FakeRow[]; holds: boolean }[] | { refused: FakeResult['error'] } {
    if (table !== 'bookings' && table !== 'booking_items') {
      return [];
    }
    const stands = (row: FakeRow | undefined) =>
      row?.['is_active'] === true && !['cancelled', 'rejected'].includes(String(row['status']));
    const changes = rows
      .map((row) => ({ row, holds: stands({ ...row, ...values }) }))
      .filter(({ row, holds }) => stands(row) !== holds)
      .map(({ row, holds }) => {
        const items = this.tables.booking_items.filter((item) =>
          table === 'bookings'
            ? item['booking_id'] === row['id'] && (!holds || item['is_active'] === true)
            : item['id'] === row['id'] &&
              (!holds || stands(this.tables.bookings.find((booking) => booking['id'] === item['booking_id']))),
        );
        const claims = this.tables.booking_item_units.filter(
          (claim) => claim['is_active'] !== holds && items.some((item) => item['id'] === claim['booking_item_id']),
        );
        return { claims, holds };
      });
    const taken = changes
      .filter(({ holds }) => holds)
      .flatMap(({ claims }) => claims)
      .some((claim) => this.isHeld(claim['unit_id'], claim['event_date']));
    return taken
      ? { refused: { message: 'A Unit of this Booking has since been booked by someone else for that date', code: '23505' } }
      : changes;
  }

  // Whether an active booking_item_units row holds the Unit on the date.
  private isHeld(unitId: unknown, eventDate: unknown): boolean {
    return this.tables.booking_item_units.some(
      (claim) => claim['unit_id'] === unitId && claim['event_date'] === eventDate && claim['is_active'] === true,
    );
  }

  // The Units submit_booking() would claim for one item: none for a
  // Catalog Item with no Units, active or not, `quantity` free ones
  // otherwise (not already `claimed` earlier in the same submission), or
  // null when too few are free on the date.
  private claimUnits(line: FakeRow, eventDate: unknown, claimed: readonly string[]): string[] | null {
    if (!this.hasUnits(line['catalog_item_id'])) {
      return [];
    }
    const free = this.freeUnits(line['catalog_item_id'], eventDate).filter((id) => !claimed.includes(id));
    const quantity = Number(line['quantity']);
    return free.length < quantity ? null : free.slice(0, quantity);
  }

  // has_units(): whether the Catalog Item has any Unit, active or not.
  private hasUnits(catalogItemId: unknown): boolean {
    return this.tables.units.some((unit) => unit['catalog_item_id'] === catalogItemId);
  }

  // Ids of the Catalog Item's active Units that no active
  // booking_item_units row holds on the date, as claim_units_for_date() finds them.
  private freeUnits(catalogItemId: unknown, eventDate: unknown): string[] {
    return this.tables.units
      .filter(
        (unit) =>
          unit['catalog_item_id'] === catalogItemId &&
          unit['is_active'] === true &&
          !this.isHeld(unit['id'], eventDate),
      )
      .map((unit) => unit['id'] as string)
      .sort();
  }

  // item_availability(): counts only, for every active Catalog Item.
  private async itemAvailability(args: FakeRow): Promise<FakeResult> {
    await delay();
    if (this.failingFunctions.has('item_availability')) {
      return { data: null, error: CONNECTION_LOST };
    }
    const eventDate = args['event_date'];
    const today = new Date().toISOString().slice(0, 10);
    if (typeof eventDate !== 'string' || eventDate < today || eventDate > twoYearsAfter(today)) {
      return {
        data: null,
        error: { message: 'Choose an event date from today up to two years ahead', code: '22023' },
      };
    }
    const data = this.tables.catalog_items
      .filter((item) => item['is_active'] === true)
      .map((item) => {
        const tracksUnits = this.hasUnits(item['id']);
        return {
          catalog_item_id: item['id'],
          tracks_units: tracksUnits,
          free_units: tracksUnits ? this.freeUnits(item['id'], eventDate).length : null,
        };
      });
    return { data, error: null };
  }

  // The link and its Booking while the link can still be used: active and
  // unused, before expires_at, for an active Booking whose event date is
  // before today in South Africa. Null for every other link, alike.
  // Synchronous, so a check and the writes after it cannot interleave
  // with another call, as the database's row lock ensures.
  private usableReviewLink(hash: string): { request: FakeRow; booking: FakeRow } | null {
    const now = Date.now();
    const request = this.tables.review_requests.find(
      (row) =>
        row['token_hash'] === hash &&
        row['is_active'] === true &&
        row['used_at'] === null &&
        Date.parse(String(row['expires_at'])) > now,
    );
    const booking = this.tables.bookings.find(
      (row) =>
        request !== undefined &&
        row['id'] === request['booking_id'] &&
        row['is_active'] === true &&
        String(row['event_date']) < southAfricanDate(now),
    );
    return request && booking ? { request, booking } : null;
  }

  private async reviewLinkGreeting(args: FakeRow): Promise<FakeResult> {
    await delay();
    if (this.failingTables.has('review_requests')) {
      return { data: null, error: CONNECTION_LOST };
    }
    const link = this.usableReviewLink(await reviewTokenHash(String(args['token'] ?? '')));
    if (!link) {
      return { data: null, error: null };
    }
    const firstName = String(link.booking['customer_name']).trim().split(' ')[0].slice(0, 40);
    return { data: { first_name: firstName === '' ? null : firstName }, error: null };
  }

  // One transaction, as submit_review() is: the rating, text and name are
  // checked first, then the link; the Review is saved pending for the
  // link's Booking and the link marked used together.
  private async submitReview(args: FakeRow): Promise<FakeResult> {
    await delay();
    const hash = await reviewTokenHash(String(args['token'] ?? ''));
    if (this.failingTables.has('review_requests') || this.failingTables.has('reviews')) {
      return { data: null, error: CONNECTION_LOST };
    }
    const refuse = (message: string) => ({ data: null, error: { message, code: '23514' } });
    const rating = args['rating'];
    const body = typeof args['body'] === 'string' ? args['body'].trim() : '';
    const rawName = typeof args['display_name'] === 'string' ? args['display_name'] : '';
    const displayName = rawName.trim().replace(/\s+/g, ' ');
    if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return refuse('the rating must be a whole number from 1 to 5');
    }
    if (body.length === 0 || body.length > 2000) {
      return refuse('the review must be 1 to 2000 characters');
    }
    if (displayName.length > 60) {
      return refuse('the name must be at most 60 characters');
    }
    const link = this.usableReviewLink(hash);
    if (!link) {
      return { data: null, error: { message: 'this review link is no longer valid', code: '22023' } };
    }
    this.seed('reviews', {
      booking_id: link.booking['id'],
      review_request_id: link.request['id'],
      text: body,
      rating,
      display_name: displayName === '' ? null : displayName,
      status: 'pending',
    });
    link.request['used_at'] = new Date().toISOString();
    return { data: null, error: null };
  }

  // One transaction, as save_promotion() is: the Promotion and every
  // link change are checked before any is stored, so a failure stores
  // nothing. A new Promotion is inserted under the caller's insert
  // rights; an edit finds only a Promotion the caller may update. Links
  // are deactivated, reactivated or added, never removed, and each
  // Catalog Item is linked once.
  private async savePromotion(args: FakeRow): Promise<FakeResult> {
    await delay();
    if (this.failingTables.has('promotions') || this.failingTables.has('promotion_items')) {
      return { data: null, error: CONNECTION_LOST };
    }
    if (!this.session) {
      return { data: null, error: { message: 'permission denied for function save_promotion', code: '42501' } };
    }
    const ids = Array.isArray(args['catalog_item_ids']) ? (args['catalog_item_ids'] as unknown[]) : [];
    if (ids.some((id) => id == null)) {
      return { data: null, error: { message: 'a Catalog Item id is missing', code: '23502' } };
    }
    const chosen = [...new Set(ids as string[])].sort();
    if (chosen.length === 0) {
      return { data: null, error: { message: 'a Promotion needs at least one Catalog Item', code: '23514' } };
    }
    const columns = {
      name: args['name'],
      percent_off: args['percent_off'],
      starts_at: args['starts_at'],
      ends_at: args['ends_at'],
    };
    const id = (args['promotion_id'] as string | null | undefined) ?? null;
    const existing = id === null ? undefined : this.visibleRows('promotions').find((row) => row['id'] === id);
    if (id !== null && (!existing || !this.mayWrite('promotions', 'update'))) {
      return { data: null, error: { message: 'Promotion not found', code: 'P0002' } };
    }
    const refused = existing
      ? this.refuseUpdate('promotions', existing, { ...existing, ...columns })
      : this.refuseInsert('promotions', [columns]);
    if (refused) {
      return { data: null, error: refused };
    }
    const links = this.tables.promotion_items.filter((link) => id !== null && link['promotion_id'] === id);
    const added = chosen.filter((itemId) => !links.some((link) => link['catalog_item_id'] === itemId));
    const unknown = added.find((itemId) => !this.tables.catalog_items.some((item) => item['id'] === itemId));
    if (unknown !== undefined) {
      return {
        data: null,
        error: {
          message:
            'insert or update on table "promotion_items" violates foreign key constraint "promotion_items_catalog_item_id_catalog_items_id_fk"',
          code: '23503',
        },
      };
    }
    const promotion = existing
      ? Object.assign(existing, columns, { date_modified: new Date().toISOString() })
      : this.seed('promotions', columns);
    for (const link of links) {
      const wanted = chosen.includes(link['catalog_item_id'] as string);
      if (link['is_active'] !== wanted) {
        Object.assign(link, { is_active: wanted, date_modified: new Date().toISOString() });
      }
    }
    for (const itemId of added) {
      this.seed('promotion_items', { promotion_id: promotion['id'], catalog_item_id: itemId });
    }
    return { data: promotion['id'], error: null };
  }

  // public.effective_price(): the Catalog Item's price less its largest
  // live Promotion's percent_off, rounded to the cent, half up; null for
  // a Catalog Item the caller cannot see. Like the real function it
  // checks liveness itself, so Admin, who reads every Promotion, gets the
  // same answer as the public.
  effectivePrice(catalogItemId: unknown): string | null {
    const item = this.visibleRows('catalog_items').find((row) => row['id'] === catalogItemId);
    if (!item) {
      return null;
    }
    const percentOff = Math.max(
      0,
      ...this.tables.promotion_items
        .filter((link) => link['catalog_item_id'] === catalogItemId && link['is_active'] === true)
        .map((link) => this.tables.promotions.find((promotion) => promotion['id'] === link['promotion_id']))
        .filter((promotion): promotion is FakeRow => promotion !== undefined && isLive(promotion))
        .map((promotion) => Number(promotion['percent_off'])),
    );
    const cents = Math.round(Number(item['price']) * 100);
    return (Math.round((cents * (100 - percentOff)) / 100) / 100).toFixed(2);
  }

  // One transaction, as mark_invoice_paid() and record_manual_refund() are:
  // the Invoice the caller may manage, locked, then its status and its
  // Receipt changed together, or neither.
  private async settleInvoice(name: string, args: FakeRow): Promise<FakeResult> {
    await delay();
    if (this.failingTables.has('invoices') || this.failingTables.has('receipts')) {
      return { data: null, error: CONNECTION_LOST };
    }
    if (!this.session) {
      return { data: null, error: { message: `permission denied for function ${name}`, code: '42501' } };
    }
    const invoice = this.mayWrite('invoices', 'update')
      ? this.visibleRows('invoices').find((row) => row['id'] === args['invoice_id'])
      : undefined;
    if (!invoice) {
      return { data: null, error: { message: 'Invoice not found', code: 'P0002' } };
    }
    const refuse = (message: string) => ({ data: null, error: { message, code: '23514' } });
    const now = new Date().toISOString();
    if (name === 'mark_invoice_paid') {
      const paidAt = (args['paid_at'] as string | null | undefined) ?? now;
      if (invoice['status'] !== 'unpaid') {
        return refuse(`This Invoice is already ${invoice['status']}`);
      }
      if (invoice['is_active'] !== true) {
        return refuse('A deactivated Invoice cannot be paid');
      }
      if (compare(paidAt, now) > 0) {
        return refuse('A payment cannot be recorded in the future');
      }
      Object.assign(invoice, { status: 'paid', date_modified: now });
      const receipt = this.seed('receipts', { invoice_id: invoice['id'], paid_at: paidAt, amount: invoice['amount'] });
      return { data: receipt['id'], error: null };
    }
    const refundedAt = (args['refunded_at'] as string | null | undefined) ?? now;
    const refundAmount = Number(args['refund_amount']);
    const receipt = this.tables.receipts.find((row) => row['invoice_id'] === invoice['id']);
    if (invoice['status'] !== 'paid' || !receipt) {
      return refuse(`Only a paid Invoice can be refunded; this one is ${invoice['status']}`);
    }
    if (compare(refundedAt, now) > 0) {
      return refuse('A refund cannot be recorded in the future');
    }
    if (!(refundAmount > 0 && refundAmount <= Number(receipt['amount']))) {
      return refuse('new row for relation "receipts" violates check constraint "receipts_refund_within_payment"');
    }
    if (compare(refundedAt, receipt['paid_at']) < 0) {
      return refuse('new row for relation "receipts" violates check constraint "receipts_refund_after_payment"');
    }
    const note = typeof args['note'] === 'string' && args['note'].trim() !== '' ? args['note'].trim() : null;
    Object.assign(receipt, { refunded_at: refundedAt, refund_amount: refundAmount, refund_note: note, date_modified: now });
    Object.assign(invoice, { status: 'manual_refund_recorded', date_modified: now });
    return { data: null, error: null };
  }

  // my_notifications() and set_my_notifications(), as migration
  // staff_new_item_notifications defines them and
  // tests/rls/staff-notifications.test.ts asserts: the caller's own
  // notify_new_items choice, or with none (null) on while it holds Admin;
  // false for anyone holding no Role. Only an account holding a Role may
  // set it, to true or false, on its own row and nothing else. A signed-in
  // user with no staff_accounts row counts as an active account with no
  // choice made, as heldRoles() does.
  private async myNotifications(name: string, args: FakeRow): Promise<FakeResult> {
    await delay();
    if (this.failingTables.has('staff_accounts')) {
      return { data: null, error: CONNECTION_LOST };
    }
    const id = this.session?.user.id;
    if (!id) {
      return { data: null, error: { message: `permission denied for function ${name}`, code: '42501' } };
    }
    const roles = this.heldRoles();
    let account = this.tables.staff_accounts.find((row) => row['id'] === id);
    if (name === 'set_my_notifications') {
      const enabled = args['enabled'];
      if (typeof enabled !== 'boolean') {
        return { data: null, error: { message: 'notifications must be on or off', code: '22004' } };
      }
      if (roles.length === 0) {
        return {
          data: null,
          error: { message: 'only an active Staff Account with a Role can change its notifications', code: '42501' },
        };
      }
      account ??= this.seed('staff_accounts', { id, email: this.session?.user.email });
      account['notify_new_items'] = enabled;
    }
    const choice = account?.['notify_new_items'];
    const on = roles.length > 0 && (typeof choice === 'boolean' ? choice : roles.includes('admin'));
    return { data: on, error: null };
  }

  // Why the database would refuse to change the row to `next`: its
  // guard trigger and check constraints. Null when it would accept it.
  refuseUpdate(table: string, row: FakeRow, next: FakeRow): FakeResult['error'] {
    const access = accessOf(table);
    const guarded = access.guardUpdate?.(row, next);
    if (guarded) {
      return { message: guarded, code: '23514' };
    }
    for (const [name, holdsFor] of Object.entries(access.checks ?? {})) {
      if (!holdsFor(next)) {
        return { message: `new row for relation "${table}" violates check constraint "${name}"`, code: '23514' };
      }
    }
    return null;
  }

  // Why the database would refuse to insert these rows into the table, as
  // the caller: its insert policies, not-null columns and checks. Null
  // when it would accept them.
  refuseInsert(table: string, values: FakeRow[]): FakeResult['error'] {
    const access = accessOf(table);
    const policyAllows = (value: FakeRow) =>
      holds(this.heldRoles(), access.seeAll) || (access.insertWhere?.(value, this) ?? true);
    if (!this.mayWrite(table, 'insert') || !values.every(policyAllows)) {
      return { message: `new row violates row-level security policy for table "${table}"`, code: '42501' };
    }
    const missing = values.flatMap((value) => (access.notNull ?? []).filter((column) => value[column] == null));
    if (missing.length > 0) {
      return {
        message: `null value in column "${missing[0]}" of relation "${table}" violates not-null constraint`,
        code: '23502',
      };
    }
    for (const [name, holdsFor] of Object.entries(access.checks ?? {})) {
      if (!values.every((value) => holdsFor({ is_active: true, ...COLUMN_DEFAULTS[table], ...value }))) {
        return { message: `new row for relation "${table}" violates check constraint "${name}"`, code: '23514' };
      }
    }
    for (const [name, columns] of Object.entries(access.unique ?? {})) {
      const key = (row: FakeRow) => JSON.stringify(columns.map((column) => row[column]));
      const holding = this.rows(table).filter((row) => !access.uniqueAmongActive || row['is_active'] === true);
      const taken = new Set(holding.map(key));
      for (const value of values) {
        const stored = { ...COLUMN_DEFAULTS[table], ...value };
        if (taken.has(key(stored))) {
          return { message: `duplicate key value violates unique constraint "${name}"`, code: '23505' };
        }
        taken.add(key(stored));
      }
    }
    const guarded = values.map((value) => access.guardInsert?.(value, this)).find((message) => message);
    if (guarded) {
      return { message: guarded, code: '23514' };
    }
    return null;
  }

  // The rows of a modelled table. staff_roles is derived from the Staff
  // Accounts the fake was built with.
  rows(table: string): FakeRow[] {
    if (table === 'staff_roles') {
      return this.users.flatMap((user) => {
        const assignments = (roles: Role[], isActive: boolean) =>
          roles.map((role) => ({ staff_account_id: user.id, role, is_active: isActive }));
        return [...assignments(user.roles, true), ...assignments(user.inactiveRoles ?? [], false)];
      });
    }
    accessOf(table);
    return this.tables[table as FakeTable];
  }

  // The rows the signed-in Staff Account (or a signed-out visitor) may
  // see in the table, as its select policy decides.
  visibleRows(table: string): FakeRow[] {
    const access = accessOf(table);
    const roles = this.heldRoles();
    if (holds(roles, access.seeAll)) {
      return this.rows(table);
    }
    const userId = this.session?.user.id;
    const own = access.own;
    return this.rows(table).filter(
      (row) =>
        (holds(roles, access.seeActive) &&
          row['is_active'] === true &&
          (access.activeWhere?.(row, roles, this) ?? true)) ||
        (own !== undefined && userId !== undefined && row[own.column] === userId && own.where(row, roles)),
    );
  }

  mayWrite(table: string, operation: 'insert' | 'update'): boolean {
    return holds(this.heldRoles(), accessOf(table)[operation]);
  }

  withDefaults(table: string, values: FakeRow): FakeRow {
    this.clock += 60_000;
    const generated = KEYED_BY_COLUMN.has(table)
      ? {}
      : { id: `${table}-${this.nextId++}`, date_created: new Date(this.clock).toISOString() };
    return {
      ...generated,
      is_active: true,
      ...COLUMN_DEFAULTS[table],
      ...values,
    };
  }

  private emit(event: string): void {
    for (const listener of [...this.listeners]) {
      listener(event, this.session);
    }
  }
}

type Who = readonly Role[] | 'anyone';

interface TableAccess {
  // Roles that see every row, inactive ones included.
  seeAll: Who;
  // Roles that see active rows only.
  seeActive: Who;
  // Narrows the active rows seeActive roles see.
  activeWhere?: (row: FakeRow, roles: readonly Role[], db: FakeSupabase) => boolean;
  // A column holding a Staff Account id: a signed-in user also sees the
  // rows that carry their own id and pass `where`.
  own?: { column: string; where: (row: FakeRow, roles: readonly Role[]) => boolean };
  insert: Who;
  update: Who;
  // Narrows the rows an insert policy lets anyone but seeAll Roles add.
  insertWhere?: (row: FakeRow, db: FakeSupabase) => boolean;
  // Columns an insert must give a value, as the table's not-null
  // constraints require.
  notNull?: readonly string[];
  // The table's check constraints, by name.
  checks?: Record<string, (row: FakeRow) => boolean>;
  // The table's unique constraints, by name: the columns no two rows
  // may share.
  unique?: Record<string, readonly string[]>;
  // Whether those hold between active rows only.
  uniqueAmongActive?: boolean;
  // The table's guard triggers: why the database refuses this insert, or
  // this change to a row; null when it accepts it.
  guardInsert?: (row: FakeRow, db: FakeSupabase) => string | null;
  guardUpdate?: (row: FakeRow, next: FakeRow) => string | null;
}

// The ISO date two years after `isoDate`, as Postgres adds
// interval '2 years': 29 February becomes 28 February.
function twoYearsAfter(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year + 2, month, 0)).getUTCDate();
  return new Date(Date.UTC(year + 2, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

// Whether a promotions row is live: active, and now inside its window,
// which includes starts_at and excludes ends_at.
function isLive(promotion: FakeRow): boolean {
  const now = Date.now();
  return (
    promotion['is_active'] === true &&
    Date.parse(String(promotion['starts_at'])) <= now &&
    now < Date.parse(String(promotion['ends_at']))
  );
}

// Invoice columns other than its status and the audit columns, which a
// paid or refunded Invoice keeps as they are (migration invoice_money_rules). Each API
// request is its own transaction, so a status change or a refund made
// directly, not through mark_invoice_paid() or record_manual_refund(),
// always fails the commit-time check that an Invoice and its Receipt
// agree; the guards below refuse those too.
const INVOICE_FIXED_COLUMNS = ['booking_id', 'amount', 'kind', 'provider_ref', 'is_active'];
const RECEIPT_FIXED_COLUMNS = ['invoice_id', 'paid_at', 'amount', 'is_active'];
const RECEIPT_REFUND_COLUMNS = ['refunded_at', 'refund_amount', 'refund_note'];
const INVOICE_STEPS = ['unpaid -> paid', 'paid -> manual_refund_recorded'];

function changed(row: FakeRow, next: FakeRow, columns: readonly string[]): boolean {
  return columns.some((column) => row[column] !== next[column]);
}

function guardInvoiceChange(row: FakeRow, next: FakeRow): string | null {
  if (next['status'] === row['status']) {
    return row['status'] !== 'unpaid' && changed(row, next, INVOICE_FIXED_COLUMNS)
      ? `A ${row['status']} Invoice cannot be changed`
      : null;
  }
  if (!INVOICE_STEPS.includes(`${row['status']} -> ${next['status']}`)) {
    return `An Invoice cannot go from ${row['status']} to ${next['status']}`;
  }
  if (changed(row, next, INVOICE_FIXED_COLUMNS)) {
    return 'An Invoice\'s status changes on its own, with nothing else in the same change';
  }
  if (row['is_active'] !== true) {
    return 'A deactivated Invoice cannot be paid';
  }
  return next['status'] === 'paid'
    ? 'A paid Invoice must have its Receipt'
    : 'An Invoice is refunded exactly when its Receipt records the refund';
}

function guardReceiptChange(row: FakeRow, next: FakeRow): string | null {
  if (changed(row, next, RECEIPT_FIXED_COLUMNS)) {
    return 'A Receipt cannot be changed';
  }
  if (!changed(row, next, RECEIPT_REFUND_COLUMNS)) {
    return null;
  }
  return row['refunded_at'] != null
    ? 'A refund is recorded once and cannot be changed'
    : 'An Invoice is refunded exactly when its Receipt records the refund';
}

function guardReceiptInsert(row: FakeRow, db: FakeSupabase): string | null {
  return db.rows('receipts').some((receipt) => receipt['invoice_id'] === row['invoice_id'])
    ? 'duplicate key value violates unique constraint "receipts_one_per_invoice"'
    : 'An unpaid Invoice cannot have a Receipt';
}

// Who may read, insert and update each modelled table, as
// tests/rls/matrix.test.ts asserts against the real policies. A manager
// sees every row and may update them; a reader sees active rows only; an
// insert the policies deny raises an RLS violation; an update they deny
// affects no rows and raises no error.
const TABLE_ACCESS: Record<string, TableAccess> = {
  bookings: {
    seeAll: ['admin'],
    seeActive: ['accounting'],
    insert: 'anyone',
    update: ['admin'],
    notNull: ['customer_name', 'customer_contact', 'event_date'],
  },
  // Anyone may add items for active Catalog Items only.
  booking_items: {
    seeAll: ['admin'],
    seeActive: ['accounting'],
    insert: 'anyone',
    insertWhere: (row, db) =>
      db.rows('catalog_items').some((item) => item['id'] === row['catalog_item_id'] && item['is_active'] === true),
    update: ['admin'],
    notNull: ['booking_id', 'catalog_item_id', 'quantity'],
    checks: { booking_items_quantity_positive: (row) => Number(row['quantity']) > 0 },
  },
  // Anyone may claim active Units (only through submit_booking()); one
  // active claim per Unit and date.
  booking_item_units: {
    seeAll: ['admin'],
    seeActive: ['accounting'],
    insert: 'anyone',
    insertWhere: (row, db) =>
      db.rows('units').some((unit) => unit['id'] === row['unit_id'] && unit['is_active'] === true),
    update: ['admin'],
    notNull: ['booking_item_id', 'unit_id', 'event_date'],
    unique: { booking_item_units_unit_event_date: ['unit_id', 'event_date'] },
    uniqueAmongActive: true,
  },
  inquiries: { seeAll: ['admin'], seeActive: [], insert: 'anyone', update: ['admin'] },
  delivery_zones: { seeAll: ['admin'], seeActive: 'anyone', insert: ['admin'], update: ['admin'] },
  quotes: {
    seeAll: ['admin', 'accounting'],
    seeActive: [],
    insert: ['admin', 'accounting'],
    update: ['admin', 'accounting'],
  },
  // Everyone reads the active WhatsApp number and nothing else.
  settings: {
    seeAll: ['admin'],
    seeActive: 'anyone',
    activeWhere: (row) => row['key'] === 'whatsapp_number',
    insert: ['admin'],
    update: ['admin'],
  },
  // Everyone reads the active rows; Admin manages all of them.
  catalog_items: {
    seeAll: ['admin'],
    seeActive: 'anyone',
    insert: ['admin'],
    update: ['admin'],
    notNull: ['name', 'price', 'kind'],
  },
  units: {
    seeAll: ['admin'],
    seeActive: 'anyone',
    insert: ['admin'],
    update: ['admin'],
    notNull: ['catalog_item_id', 'label'],
  },
  // Everyone reads the active approved Reviews; Content Writer reads and
  // moderates every active one.
  reviews: {
    seeAll: ['admin'],
    seeActive: 'anyone',
    activeWhere: (row, roles) => row['status'] === 'approved' || roles.includes('content_writer'),
    insert: ['admin'],
    update: ['admin', 'content_writer'],
    notNull: ['booking_id', 'text'],
  },
  // Everyone reads the active landing content; Admin and Content Writer
  // manage all of it.
  content: {
    seeAll: ['admin', 'content_writer'],
    seeActive: 'anyone',
    insert: ['admin', 'content_writer'],
    update: ['admin', 'content_writer'],
    notNull: ['section_key', 'value'],
    unique: { content_section_key_locale_unique: ['section_key', 'locale'] },
    checks: {
      content_value_not_blank: (row) => String(row['value'] ?? '').trim() !== '',
      content_value_length: (row) => String(row['value'] ?? '').length <= LANDING_TEXT_MAX_LENGTH,
      content_image_object_name: (row) => {
        const key = String(row['section_key']);
        const value = String(row['value']);
        return !key.endsWith('.image') || (LANDING_IMAGE_NAME.test(value) && value.split('/')[0] === key);
      },
    },
  },
  // Everyone reads live Promotions only; Admin manages all of them.
  promotions: {
    seeAll: ['admin'],
    seeActive: 'anyone',
    activeWhere: (row) => isLive(row),
    insert: ['admin'],
    update: ['admin'],
    notNull: ['name', 'percent_off', 'starts_at', 'ends_at'],
    checks: {
      promotions_percent_off_range: (row) => Number(row['percent_off']) >= 1 && Number(row['percent_off']) <= 100,
      promotions_ends_after_starts: (row) =>
        Date.parse(String(row['ends_at'])) > Date.parse(String(row['starts_at'])),
    },
  },
  // Everyone reads the active links of live Promotions.
  promotion_items: {
    seeAll: ['admin'],
    seeActive: 'anyone',
    activeWhere: (row, _roles, db) =>
      db.rows('promotions').some((promotion) => promotion['id'] === row['promotion_id'] && isLive(promotion)),
    insert: ['admin'],
    update: ['admin'],
    notNull: ['promotion_id', 'catalog_item_id'],
    unique: { promotion_items_promotion_catalog_item: ['promotion_id', 'catalog_item_id'] },
  },
  // Admin and Accounting manage Invoices and Receipts.
  invoices: {
    seeAll: ['admin', 'accounting'],
    seeActive: [],
    insert: ['admin', 'accounting'],
    update: ['admin', 'accounting'],
    notNull: ['booking_id', 'amount', 'kind'],
    checks: {
      invoices_amount_positive: (row) => Number(row['amount']) > 0,
      invoices_only_unpaid_deactivated: (row) => row['is_active'] === true || row['status'] === 'unpaid',
    },
    guardInsert: (row) =>
      (row['status'] ?? 'unpaid') === 'unpaid'
        ? null
        : 'An Invoice is raised unpaid; record its payment with mark_invoice_paid()',
    guardUpdate: guardInvoiceChange,
  },
  receipts: {
    seeAll: ['admin', 'accounting'],
    seeActive: [],
    insert: ['admin', 'accounting'],
    update: ['admin', 'accounting'],
    notNull: ['invoice_id', 'paid_at', 'amount'],
    checks: { receipts_always_active: (row) => row['is_active'] === true },
    guardInsert: guardReceiptInsert,
    guardUpdate: guardReceiptChange,
  },
  events_log: { seeAll: ['admin'], seeActive: [], insert: [], update: [] },
  // Admin reads the review links, which hold only token hashes; only
  // queue_review_requests() and submit_review() write them.
  review_requests: { seeAll: ['admin'], seeActive: [], insert: [], update: [] },
  staff_accounts: {
    seeAll: ['admin'],
    seeActive: [],
    own: { column: 'id', where: (row) => row['is_active'] === true },
    insert: ['admin'],
    update: ['admin'],
  },
  roles: {
    seeAll: ['admin'],
    seeActive: ['content_writer', 'accounting'],
    insert: ['admin'],
    update: ['admin'],
  },
  staff_roles: {
    seeAll: ['admin'],
    seeActive: [],
    own: {
      column: 'staff_account_id',
      where: (row, roles) => roles.includes(row['role'] as Role),
    },
    insert: ['admin'],
    update: ['admin'],
  },
};

// Column values the database fills in when an insert leaves them out.
const COLUMN_DEFAULTS: Record<string, FakeRow> = {
  bookings: { customer_email: null, delivery_zone_id: null, status: 'pending', idempotency_key: null },
  booking_items: { unit_id: null, unit_price: null, bar_service_session_id: null },
  quotes: { booking_id: null, status: 'draft' },
  invoices: { status: 'unpaid', provider_ref: null },
  receipts: { refunded_at: null, refund_amount: null, refund_note: null },
  reviews: { rating: null, status: 'pending', review_request_id: null, display_name: null },
  review_requests: { used_at: null },
  inquiries: { status: 'new' },
  content: { locale: 'en', date_modified: null },
  staff_accounts: { display_name: null, notify_new_items: null },
};

// Tables identified by a natural key, whose rows carry no generated id or
// creation time.
const KEYED_BY_COLUMN = new Set(['settings', 'roles']);

// Foreign keys a select may embed through, e.g. 'delivery_zones(name)'
// on bookings resolves bookings.delivery_zone_id.
const EMBEDS: Record<string, Record<string, string>> = {
  bookings: { delivery_zones: 'delivery_zone_id' },
  booking_items: { catalog_items: 'catalog_item_id' },
  invoices: { bookings: 'booking_id' },
};

// Foreign keys pointing back at a table through a unique column, which
// PostgREST embeds as the one referencing row or null, e.g.
// 'receipts(amount)' on invoices (receipts_one_per_invoice).
const ONE_TO_ONE_EMBEDS: Record<string, Record<string, string>> = {
  invoices: { receipts: 'invoice_id' },
};

// Foreign keys pointing back at a table, which embed as a list of the
// referencing rows, e.g. 'booking_items(quantity)' on bookings lists the
// items whose booking_id is the booking's id.
const LIST_EMBEDS: Record<string, Record<string, string>> = {
  bookings: { booking_items: 'booking_id' },
  promotions: { promotion_items: 'promotion_id' },
};

// Computed columns: functions PostgREST exposes as columns of a table,
// e.g. 'effective_price' on catalog_items calls public.effective_price().
const COMPUTED: Record<string, Record<string, (db: FakeSupabase, row: FakeRow) => unknown>> = {
  catalog_items: { effective_price: (db, row) => db.effectivePrice(row['id']) },
};

const DAY_MS = 86_400_000;

// The calendar date in South Africa (UTC+2 all year) at `ms`.
function southAfricanDate(ms: number): string {
  return new Date(ms + 2 * 3_600_000).toISOString().slice(0, 10);
}

// public.review_token_hash(): lower-case hex SHA-256 of the token.
async function reviewTokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function accessOf(table: string): TableAccess {
  const access = TABLE_ACCESS[table];
  if (!access) {
    throw new Error(`FakeSupabase does not model table ${table}`);
  }
  return access;
}

const FAKE_STORAGE_URL = 'https://fake.supabase.test/storage/v1';

// The object names the landing-images policies accept (drizzle/0022).
const LANDING_IMAGE_NAME =
  /^[a-z0-9_.]+\.image\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;

export interface FakeStorageObject {
  bucket: string;
  name: string;
  contentType: string;
  size: number;
}

interface FakeStorageError {
  message: string;
  statusCode: string;
}

function storageError(message: string, statusCode: string): FakeStorageError {
  return { message, statusCode };
}

function holds(roles: readonly Role[], who: Who): boolean {
  return who === 'anyone' || roles.some((role) => who.includes(role));
}

type Filter =
  | { op: 'eq' | 'lt' | 'gte'; column: string; value: unknown }
  | { op: 'is'; column: string; value: null };

interface FakeResult {
  data: unknown;
  error: { message: string; code: string } | null;
}

// The chainable, awaitable part of supabase-js's PostgREST query builder
// the app uses. As PostgREST does, every filter applies first, then the
// order, then limit or range, whatever order the builder calls came in.
class FakeQuery implements PromiseLike<FakeResult> {
  private columns: string | null = null;
  private write:
    | { kind: 'insert' | 'update'; values: FakeRow | FakeRow[] }
    | { kind: 'upsert'; values: FakeRow; onConflict: string }
    | null = null;
  private readonly filters: Filter[] = [];
  private readonly orderings: { column: string; ascending: boolean }[] = [];
  private window: { from: number; to: number } | null = null;
  private wantsSingle: 'one' | 'zero-or-one' | null = null;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string,
  ) {}

  select(columns = '*'): this {
    this.columns = columns;
    return this;
  }

  insert(values: FakeRow | FakeRow[]): this {
    this.write = { kind: 'insert', values };
    return this;
  }

  update(values: FakeRow): this {
    this.write = { kind: 'update', values };
    return this;
  }

  upsert(values: FakeRow, { onConflict }: { onConflict: string }): this {
    this.write = { kind: 'upsert', values, onConflict };
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ op: 'eq', column, value });
    return this;
  }

  is(column: string, value: null): this {
    this.filters.push({ op: 'is', column, value });
    return this;
  }

  lt(column: string, value: unknown): this {
    this.filters.push({ op: 'lt', column, value });
    return this;
  }

  gte(column: string, value: unknown): this {
    this.filters.push({ op: 'gte', column, value });
    return this;
  }

  order(column: string, { ascending = true }: { ascending?: boolean } = {}): this {
    this.orderings.push({ column, ascending });
    return this;
  }

  limit(count: number): this {
    this.window = { from: 0, to: count - 1 };
    return this;
  }

  range(from: number, to: number): this {
    this.window = { from, to };
    return this;
  }

  single(): this {
    this.wantsSingle = 'one';
    return this;
  }

  maybeSingle(): this {
    this.wantsSingle = 'zero-or-one';
    return this;
  }

  then<R1 = FakeResult, R2 = never>(
    onFulfilled?: ((value: FakeResult) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.run().then(onFulfilled, onRejected);
  }

  private async run(): Promise<FakeResult> {
    const { db, table } = this;
    accessOf(table);
    if (!this.write) {
      db.countRead(table);
    }
    await delay();
    if (db.failingTables.has(table)) {
      return { data: null, error: CONNECTION_LOST };
    }

    const denied = {
      data: null,
      error: { message: `new row violates row-level security policy for table "${table}"`, code: '42501' },
    };
    let rows: FakeRow[];
    if (this.write?.kind === 'insert') {
      const values = Array.isArray(this.write.values) ? this.write.values : [this.write.values];
      const refused = db.refuseInsert(table, values);
      if (refused) {
        return { data: null, error: refused };
      }
      rows = values.map((value) => db.seed(table, value));
    } else if (this.write?.kind === 'upsert') {
      const { values, onConflict } = this.write;
      const existing = db.rows(table).find((row) => row[onConflict] === values[onConflict]);
      if (!db.mayWrite(table, existing ? 'update' : 'insert')) {
        return denied;
      }
      rows = [existing ? Object.assign(existing, values) : db.seed(table, values)];
    } else {
      rows = db.visibleRows(table).filter((row) => this.matches(row));
      if (this.write?.kind === 'update') {
        rows = db.mayWrite(table, 'update') ? rows : [];
        const values = this.write.values;
        const refused = rows.map((row) => db.refuseUpdate(table, row, { ...row, ...values })).find((error) => error);
        if (refused) {
          return { data: null, error: refused };
        }
        const unitClaims = db.unitClaimChanges(table, rows, values as FakeRow);
        if ('refused' in unitClaims) {
          return { data: null, error: unitClaims.refused };
        }
        const date_modified = new Date().toISOString();
        for (const row of rows) {
          Object.assign(row, values, { date_modified });
        }
        for (const { claims, holds } of unitClaims) {
          claims.forEach((claim) => Object.assign(claim, { is_active: holds, date_modified }));
        }
      }
    }

    if (this.write && this.columns === null) {
      return { data: null, error: null };
    }
    for (const { column, ascending } of [...this.orderings].reverse()) {
      rows = [...rows].sort((a, b) => compare(a[column], b[column]) * (ascending ? 1 : -1));
    }
    if (this.window) {
      rows = rows.slice(this.window.from, this.window.to + 1);
    }
    const projected = rows.map((row) => project(db, table, row, this.columns ?? '*'));
    if (this.wantsSingle) {
      return projected.length === 1 || (this.wantsSingle === 'zero-or-one' && projected.length === 0)
        ? { data: projected[0] ?? null, error: null }
        : {
            data: null,
            error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' },
          };
    }
    return { data: projected, error: null };
  }

  private matches(row: FakeRow): boolean {
    return this.filters.every((filter) => {
      switch (filter.op) {
        case 'eq':
          return row[filter.column] === filter.value;
        case 'is':
          return row[filter.column] === null;
        case 'lt':
          return compare(row[filter.column], filter.value) < 0;
        case 'gte':
          return compare(row[filter.column], filter.value) >= 0;
      }
    });
  }
}

// How long every request takes to answer.
function delay(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}/;

// Timestamps compare as instants, whatever offset each string carries,
// as Postgres compares timestamptz values.
function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  if (TIMESTAMP.test(String(a)) && TIMESTAMP.test(String(b))) {
    const [timeA, timeB] = [Date.parse(String(a)), Date.parse(String(b))];
    if (!Number.isNaN(timeA) && !Number.isNaN(timeB)) {
      return timeA - timeB;
    }
  }
  return String(a).localeCompare(String(b));
}

function project(db: FakeSupabase, table: string, row: FakeRow, columns: string): FakeRow {
  if (columns.trim() === '*') {
    return { ...row };
  }
  const result: FakeRow = {};
  for (const token of splitColumns(columns)) {
    const embed = /^(\w+)\((.*)\)$/.exec(token);
    if (!embed) {
      const computed = COMPUTED[table]?.[token];
      if (computed) {
        result[token] = computed(db, row);
        continue;
      }
      if (!(token in row)) {
        throw new Error(`FakeSupabase: ${table} has no column ${token}`);
      }
      result[token] = row[token];
      continue;
    }
    const [, target, targetColumns] = embed;
    const oneToOneKey = ONE_TO_ONE_EMBEDS[table]?.[target];
    if (oneToOneKey) {
      const match = db.visibleRows(target).find((candidate) => candidate[oneToOneKey] === row['id']);
      result[target] = match ? project(db, target, match, targetColumns) : null;
      continue;
    }
    const backKey = LIST_EMBEDS[table]?.[target];
    if (backKey) {
      result[target] = db
        .visibleRows(target)
        .filter((candidate) => candidate[backKey] === row['id'])
        .map((candidate) => project(db, target, candidate, targetColumns));
      continue;
    }
    const foreignKey = EMBEDS[table]?.[target];
    if (!foreignKey) {
      throw new Error(`FakeSupabase does not model the embed ${table} -> ${target}`);
    }
    const match = db.visibleRows(target).find((candidate) => candidate['id'] === row[foreignKey]);
    result[target] = match ? project(db, target, match, targetColumns) : null;
  }
  return result;
}

// Splits a select list on its top-level commas, keeping embeds whole.
function splitColumns(columns: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of columns) {
    if (char === ',' && depth === 0) {
      tokens.push(current.trim());
      current = '';
      continue;
    }
    depth += char === '(' ? 1 : char === ')' ? -1 : 0;
    current += char;
  }
  tokens.push(current.trim());
  return tokens.filter((token) => token !== '');
}
