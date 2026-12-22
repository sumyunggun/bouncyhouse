import { TestBed } from '@angular/core/testing';
import { FakeSupabase } from './testing/fake-supabase';
import { HERO } from './landing-content/hero';
import { PROMO } from './landing-content/promo';
import { LandingContentService } from './landing-content.service';

const IMAGE = 'hero.image/0b6f6c1e-7a52-4c1b-9d55-3c0f1f4f5a10.webp';

describe('LandingContentService', () => {
  function service(supabase: FakeSupabase): LandingContentService {
    TestBed.configureTestingModule({ providers: [supabase.provider()] });
    return TestBed.inject(LandingContentService);
  }

  const png = (bytes = 10, type = 'image/png') => new File([new Uint8Array(bytes)], 'photo.png', { type });

  describe('reading', () => {
    it('shows the built-in copy before the content has loaded and when a row is missing', async () => {
      const content = service(new FakeSupabase());
      expect(content.text(HERO.headline)).toBe('Bouncy castles, bars & everything');

      expect(await content.load()).toBeTrue();
      expect(content.text(HERO.headline)).toBe('Bouncy castles, bars & everything');
    });

    it('shows the stored copy once it has loaded', async () => {
      const content = service(
        new FakeSupabase().withRows('content', [{ section_key: 'hero.headline', value: 'Party time' }]),
      );
      await content.load();
      expect(content.text(HERO.headline)).toBe('Party time');
    });

    it('ignores a deactivated row even for a Content Writer, whose session can see it', async () => {
      const content = service(
        FakeSupabase.signedInWith(['content_writer']).withRows('content', [
          { section_key: 'hero.headline', value: 'Retired copy', is_active: false },
        ]),
      );
      await content.load();
      expect(content.text(HERO.headline)).toBe(HERO.headline.text);
    });

    it('ignores rows for other locales', async () => {
      const content = service(
        new FakeSupabase().withRows('content', [{ section_key: 'hero.headline', value: 'Hallo', locale: 'af' }]),
      );
      await content.load();
      expect(content.text(HERO.headline)).toBe(HERO.headline.text);
    });

    it('keeps the built-in copy when the read fails, and reads again next time', async () => {
      const supabase = new FakeSupabase().withRows('content', [{ section_key: 'hero.headline', value: 'Party time' }]);
      supabase.failingTables.add('content');
      const content = service(supabase);

      expect(await content.load()).toBeFalse();
      expect(content.text(HERO.headline)).toBe(HERO.headline.text);

      supabase.failingTables.delete('content');
      expect(await content.load()).toBeTrue();
      expect(content.text(HERO.headline)).toBe('Party time');
    });

    it('splits a list field into its non-empty lines', async () => {
      const content = service(
        new FakeSupabase().withRows('content', [{ section_key: 'hero.ticker', value: ' Castles \n\nTents\n' }]),
      );
      await content.load();
      expect(content.lines(HERO.ticker)).toEqual(['Castles', 'Tents']);
    });

    it('shows the placeholder until an image is stored, then its public URL', async () => {
      const empty = service(new FakeSupabase());
      expect(empty.imageUrl(HERO.image)).toBe('placeholders/hero.svg');

      TestBed.resetTestingModule();
      const content = service(new FakeSupabase().withRows('content', [{ section_key: 'hero.image', value: IMAGE }]));
      await content.load();
      expect(content.imageUrl(HERO.image)).toBe(
        `https://fake.supabase.test/storage/v1/object/public/landing-images/${IMAGE}`,
      );
    });
  });

  describe('editing', () => {
    it('saves text over the seeded row and shows it at once', async () => {
      const supabase = FakeSupabase.signedInWith(['content_writer']).withRows('content', [
        { section_key: 'hero.headline', value: 'Seeded' },
      ]);
      const content = service(supabase);

      expect(await content.saveText(HERO.headline, '  New headline ')).toBe('saved');

      expect(supabase.tables.content.map((row) => [row['section_key'], row['value']])).toEqual([
        ['hero.headline', 'New headline'],
      ]);
      expect(content.text(HERO.headline)).toBe('New headline');
    });

    it('creates the row when there is none and reactivates a deactivated one', async () => {
      const supabase = FakeSupabase.signedInWith(['admin']).withRows('content', [
        { section_key: 'promo.lede', value: 'Old', is_active: false },
      ]);
      const content = service(supabase);

      expect(await content.saveText(HERO.headline, 'Fresh')).toBe('saved');
      expect(await content.saveText(PROMO.lede, 'Back')).toBe('saved');

      expect(supabase.tables.content.map((row) => [row['section_key'], row['value'], row['is_active']])).toEqual([
        ['promo.lede', 'Back', true],
        ['hero.headline', 'Fresh', true],
      ]);
    });

    it('refuses blank and over-long text without writing', async () => {
      const supabase = FakeSupabase.signedInWith(['content_writer']);
      const content = service(supabase);

      expect(await content.saveText(HERO.headline, '   ')).toBe('blank');
      expect(await content.saveText(HERO.headline, 'x'.repeat(2001))).toBe('too-long');
      expect(supabase.tables.content).toEqual([]);
    });

    it('cannot change content for Accounting or the public', async () => {
      for (const supabase of [FakeSupabase.signedInWith(['accounting']), new FakeSupabase()]) {
        TestBed.resetTestingModule();
        const content = service(supabase);
        expect(await content.saveText(HERO.headline, 'Hijacked')).toBe('failed');
        expect(await content.replaceImage(HERO.image, png())).toBe('failed');
        expect(supabase.tables.content).toEqual([]);
        expect(supabase.storageObjects.size).toBe(0);
      }
    });

    it('restores the built-in copy by deactivating the row', async () => {
      const supabase = FakeSupabase.signedInWith(['content_writer']).withRows('content', [
        { section_key: 'hero.headline', value: 'Custom' },
      ]);
      const content = service(supabase);
      await content.load();

      expect(await content.restoreDefault(HERO.headline)).toBeTrue();

      expect(supabase.tables.content[0]['is_active']).toBeFalse();
      expect(content.text(HERO.headline)).toBe(HERO.headline.text);
    });

    it('uploads a replacement image under a new name, then points the row at it, keeping the old object', async () => {
      const supabase = FakeSupabase.signedInWith(['content_writer']).withRows('content', [
        { section_key: 'hero.image', value: IMAGE },
      ]);
      supabase.storageObjects.set(`landing-images/${IMAGE}`, {
        bucket: 'landing-images',
        name: IMAGE,
        contentType: 'image/webp',
        size: 10,
      });
      const content = service(supabase);

      expect(await content.replaceImage(HERO.image, png())).toBe('saved');

      const stored = String(supabase.tables.content[0]['value']);
      expect(stored).toMatch(/^hero\.image\/[0-9a-f-]{36}\.png$/);
      expect(stored).not.toBe(IMAGE);
      expect([...supabase.storageObjects.keys()].sort()).toEqual(
        [`landing-images/${IMAGE}`, `landing-images/${stored}`].sort(),
      );
      expect(content.imageUrl(HERO.image)).toContain(stored);
    });

    it('refuses an image of another type or over 2 MiB without uploading', async () => {
      const supabase = FakeSupabase.signedInWith(['content_writer']);
      const content = service(supabase);

      expect(await content.replaceImage(HERO.image, png(10, 'image/gif'))).toBe('invalid-type');
      expect(await content.replaceImage(HERO.image, png(10, 'image/svg+xml'))).toBe('invalid-type');
      expect(await content.replaceImage(HERO.image, png(2 * 1024 * 1024 + 1))).toBe('too-large');
      expect(supabase.storageObjects.size).toBe(0);
    });

    it('removes the uploaded object and keeps the old image when the row cannot be saved', async () => {
      const supabase = FakeSupabase.signedInWith(['content_writer']).withRows('content', [
        { section_key: 'hero.image', value: IMAGE },
      ]);
      const content = service(supabase);
      await content.load();
      supabase.failingTables.add('content');

      expect(await content.replaceImage(HERO.image, png())).toBe('failed');

      expect(supabase.storageObjects.size).toBe(0);
      expect(supabase.tables.content[0]['value']).toBe(IMAGE);
      expect(content.imageUrl(HERO.image)).toContain(IMAGE);
    });
  });
});
