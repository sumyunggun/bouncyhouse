import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ACTORS, ID, as, asSuperuser, createTestDb, errorOf, type Actor, type TestDb, type Tx } from './harness';
import {
  LANDING_IMAGES_BUCKET,
  LANDING_IMAGE_MAX_BYTES,
  LANDING_IMAGE_TYPES,
  LANDING_TEXT,
} from '../../src/app/core/landing-content';

// Landing content (issue #39): the copy the migrations seed, the rules on
// stored values, the landing-images Storage bucket and who may change its
// objects. The content table's role matrix is in matrix.test.ts.

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.drop();
});

const CONTENT_STAFF: Actor[] = ['admin', 'writer', 'multi'];
const NO_POLICY = 'violates row-level security policy';
const IMAGE_NAME = 'hero.image/0b6f6c1e-7a52-4c1b-9d55-3c0f1f4f5a10.webp';

describe('seeded copy', () => {
  test('every landing text starts as an active row holding the copy the page falls back to', async () => {
    const rows = await db.sql`
      select section_key, value from content
      where locale = 'en' and is_active and section_key <> 'hero_title'`;
    const seeded = Object.fromEntries(rows.map((r) => [r['section_key'], r['value']]));
    const fallback = Object.fromEntries(LANDING_TEXT.map((field) => [field.key, field.text]));
    expect(seeded).toEqual(fallback);
  });

  test('the public reads the seeded copy', async () => {
    const count = await as(db.sql, 'anon', async (tx) => {
      const [row] = await tx`select count(*)::int as n from content where section_key = 'hero.headline'`;
      return row['n'];
    });
    expect(count).toBe(1);
  });
});

describe('stored values', () => {
  test('a section has one row per locale', async () => {
    const err = await errorOf(
      as(db.sql, 'writer', (tx) => tx`insert into content (section_key, value) values ('hero.headline', 'Again')`),
    );
    expect(err.message).toContain('content_section_key_locale_unique');
  });

  test('a blank value is refused, so the page never shows an empty section', async () => {
    const err = await errorOf(
      as(db.sql, 'writer', (tx) => tx`update content set value = '   ' where section_key = 'hero.headline'`),
    );
    expect(err.message).toContain('content_value_not_blank');
  });

  test('a value longer than 2000 characters is refused', async () => {
    const err = await errorOf(
      as(db.sql, 'writer', (tx) => tx`update content set value = ${'x'.repeat(2001)} where section_key = 'hero.headline'`),
    );
    expect(err.message).toContain('content_value_length');
  });

  test('markup is stored as the literal text it is', async () => {
    const value = await as(db.sql, 'writer', async (tx) => {
      await tx`update content set value = '<img src=x onerror=alert(1)>' where section_key = 'hero.headline'`;
      const [row] = await tx`select value from content where section_key = 'hero.headline'`;
      return row['value'];
    });
    expect(value).toBe('<img src=x onerror=alert(1)>');
  });

  test('an image row names an object in the landing-images bucket', async () => {
    await as(db.sql, 'writer', (tx) => tx`insert into content (section_key, value) values ('hero.image', ${IMAGE_NAME})`);
    for (const value of ['https://example.test/x.png', '../hero.image/x.png', 'hero.image/x.gif', 'bar.image/' + IMAGE_NAME.split('/')[1]]) {
      const err = await errorOf(
        as(db.sql, 'writer', (tx) => tx`insert into content (section_key, value) values ('hero.image', ${value})`),
      );
      expect(err.message).toContain('content_image_object_name');
    }
  });

  test('a text edit is written to the events log', async () => {
    const events = await as(db.sql, 'writer', async (tx) => {
      await tx`update content set value = 'New headline' where section_key = 'hero.headline'`;
      return asSuperuser(
        tx,
        () => tx`select actor_id, table_name, action, changes from events_log
                 where table_name = 'content' and action = 'update' order by id`,
      );
    });
    expect(events.map((e) => ({ ...e }))).toEqual([
      {
        actor_id: ID.writer,
        table_name: 'content',
        action: 'update',
        changes: { value: { old: 'Bouncy castles, bars & everything', new: 'New headline' } },
      },
    ]);
  });
});

describe('landing-images bucket', () => {
  test('is public-read and accepts only PNG, JPEG and WebP up to 2 MiB', async () => {
    const [bucket] = await db.sql`
      select public, file_size_limit, allowed_mime_types from storage.buckets where id = ${LANDING_IMAGES_BUCKET}`;
    expect({ ...bucket }).toEqual({
      public: true,
      file_size_limit: String(LANDING_IMAGE_MAX_BYTES),
      allowed_mime_types: Object.keys(LANDING_IMAGE_TYPES),
    });
    expect(LANDING_IMAGE_MAX_BYTES).toBe(2 * 1024 * 1024);
  });
});

// storage.objects as the Storage API reaches it: the request's role and
// JWT, under the policies of drizzle/0022 (supabase-bootstrap.sql stands in
// for the storage schema itself).
describe('landing-images objects', () => {
  const seedObject = (tx: Tx, bucket = LANDING_IMAGES_BUCKET) =>
    asSuperuser(tx, () => tx`insert into storage.objects (bucket_id, name) values (${bucket}, ${IMAGE_NAME})`);
  const otherBucket = (tx: Tx) =>
    asSuperuser(tx, () => tx`insert into storage.buckets (id, name) values ('other', 'other') on conflict do nothing`);

  for (const actor of ACTORS) {
    const staff = CONTENT_STAFF.includes(actor);

    test(`${actor} upload: ${staff ? 'allowed' : 'denied'}`, async () => {
      const upload = (tx: Tx) =>
        tx`insert into storage.objects (bucket_id, name, owner) values (${LANDING_IMAGES_BUCKET}, ${IMAGE_NAME}, auth.uid())`;
      if (staff) {
        expect((await as(db.sql, actor, upload)).count).toBe(1);
      } else {
        expect((await errorOf(as(db.sql, actor, upload))).message).toContain(NO_POLICY);
      }
    });

    test(`${actor} list: ${staff ? 'allowed' : 'none'}`, async () => {
      const seen = await as(db.sql, actor, async (tx) => {
        await seedObject(tx);
        return (await tx`select name from storage.objects where bucket_id = ${LANDING_IMAGES_BUCKET}`).length;
      });
      expect(seen).toBe(staff ? 1 : 0);
    });

    test(`${actor} replace in place: ${staff ? 'allowed' : 'denied'}`, async () => {
      const updated = await as(db.sql, actor, async (tx) => {
        await seedObject(tx);
        return (await tx`update storage.objects set metadata = '{"size": 1}' where name = ${IMAGE_NAME}`).count;
      });
      expect(updated).toBe(staff ? 1 : 0);
    });

    test(`${actor} delete: ${staff ? 'allowed' : 'denied'}`, async () => {
      const deleted = await as(db.sql, actor, async (tx) => {
        await seedObject(tx);
        return (await tx`delete from storage.objects where name = ${IMAGE_NAME}`).count;
      });
      expect(deleted).toBe(staff ? 1 : 0);
    });
  }

  test('staff cannot upload an object whose name is not <image key>/<uuid>.<png|jpg|webp>', async () => {
    for (const name of ['hero.image/evil.html', 'x.png', 'hero.image/0b6f6c1e-7a52-4c1b-9d55-3c0f1f4f5a10.svg']) {
      const err = await errorOf(
        as(db.sql, 'writer', (tx) => tx`insert into storage.objects (bucket_id, name) values (${LANDING_IMAGES_BUCKET}, ${name})`),
      );
      expect(err.message).toContain(NO_POLICY);
    }
  });

  test('staff cannot rename an object to a name outside that pattern', async () => {
    const err = await errorOf(
      as(db.sql, 'writer', async (tx) => {
        await seedObject(tx);
        return tx`update storage.objects set name = 'page.html' where name = ${IMAGE_NAME}`;
      }),
    );
    expect(err.message).toContain(NO_POLICY);
  });

  test('the policies give the content staff nothing in other buckets', async () => {
    const result = await as(db.sql, 'writer', async (tx) => {
      await otherBucket(tx);
      await seedObject(tx, 'other');
      return {
        seen: (await tx`select 1 from storage.objects where bucket_id = 'other'`).length,
        deleted: (await tx`delete from storage.objects where bucket_id = 'other'`).count,
      };
    });
    expect(result).toEqual({ seen: 0, deleted: 0 });
  });
});
