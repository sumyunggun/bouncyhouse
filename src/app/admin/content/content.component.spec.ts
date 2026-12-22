import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Role } from '../../core/auth.service';
import { HERO } from '../../core/landing-content/hero';
import { LandingContentService } from '../../core/landing-content.service';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';
import { ContentComponent } from './content.component';

const IMAGE = 'hero.image/0b6f6c1e-7a52-4c1b-9d55-3c0f1f4f5a10.webp';

describe('ContentComponent', () => {
  async function open(supabase: FakeSupabase): Promise<ComponentFixture<ContentComponent>> {
    TestBed.configureTestingModule({
      imports: [ContentComponent],
      providers: [supabase.provider()],
    });
    const fixture = TestBed.createComponent(ContentComponent);
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<ContentComponent>): Promise<void> {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  }

  const signedIn = (roles: Role[], rows: FakeRow[] = []) => FakeSupabase.signedInWith(roles).withRows('content', rows);

  const el = (fixture: ComponentFixture<ContentComponent>) => fixture.nativeElement as HTMLElement;
  const field = (fixture: ComponentFixture<ContentComponent>, key: string) =>
    el(fixture).querySelector(`[id="content-${key}"]`) as HTMLInputElement | HTMLTextAreaElement;
  const form = (fixture: ComponentFixture<ContentComponent>, key: string) =>
    field(fixture, key).closest('.content-field') as HTMLElement;
  const message = (fixture: ComponentFixture<ContentComponent>, key: string) =>
    form(fixture, key).querySelector('[role="status"]')?.textContent?.trim() ?? '';

  async function type(fixture: ComponentFixture<ContentComponent>, key: string, value: string): Promise<void> {
    field(fixture, key).value = value;
    field(fixture, key).dispatchEvent(new Event('input'));
    field(fixture, key).closest('form')?.dispatchEvent(new Event('submit'));
    await settle(fixture);
  }

  async function click(fixture: ComponentFixture<ContentComponent>, key: string, label: string): Promise<void> {
    const button = [...form(fixture, key).querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    if (!button) {
      throw new Error(`no ${label} button for ${key}`);
    }
    button.click();
    await settle(fixture);
  }

  async function choose(fixture: ComponentFixture<ContentComponent>, key: string, file: File): Promise<void> {
    const input = field(fixture, key) as HTMLInputElement;
    const files = new DataTransfer();
    files.items.add(file);
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
    await settle(fixture);
  }

  const png = (type = 'image/png', bytes = 10) => new File([new Uint8Array(bytes)], 'photo', { type });

  describe('as a Content Writer', () => {
    it('shows every landing section with its stored copy, or the built-in copy where none is stored', async () => {
      const fixture = await open(signedIn(['content_writer'], [{ section_key: 'hero.headline', value: 'Stored' }]));

      const headings = [...el(fixture).querySelectorAll('h2')].map((h) => h.textContent?.trim());
      expect(headings).toEqual([
        'Hero',
        'What we offer',
        'Why us',
        'Your event',
        'The bar',
        'Reviews',
        'How it works',
        'Promo',
      ]);
      expect(field(fixture, 'hero.headline').value).toBe('Stored');
      expect(field(fixture, 'promo.eyebrow').value).toBe('Peak season');
      expect(form(fixture, 'promo.eyebrow').textContent).toContain('Showing the built-in copy');
      expect(field(fixture, 'hero.headline').disabled).toBeFalse();
    });

    it('saves edited text, which the landing page then shows', async () => {
      const supabase = signedIn(['content_writer'], [{ section_key: 'hero.headline', value: 'Stored' }]);
      const fixture = await open(supabase);

      await type(fixture, 'hero.headline', 'Fresh headline');

      expect(supabase.tables.content.map((row) => [row['section_key'], row['value']])).toEqual([
        ['hero.headline', 'Fresh headline'],
      ]);
      expect(message(fixture, 'hero.headline')).toBe('Saved.');
      expect(TestBed.inject(LandingContentService).text(HERO.headline)).toBe('Fresh headline');
    });

    it('refuses blank text and stores nothing', async () => {
      const supabase = signedIn(['content_writer'], [{ section_key: 'hero.headline', value: 'Stored' }]);
      const fixture = await open(supabase);

      await type(fixture, 'hero.headline', '   ');

      expect(supabase.tables.content[0]['value']).toBe('Stored');
      expect(message(fixture, 'hero.headline')).toBe('Enter some text, or use the built-in copy.');
    });

    it('goes back to the built-in copy', async () => {
      const supabase = signedIn(['content_writer'], [{ section_key: 'hero.headline', value: 'Stored' }]);
      const fixture = await open(supabase);

      await click(fixture, 'hero.headline', 'Use built-in copy');

      expect(supabase.tables.content[0]['is_active']).toBeFalse();
      expect(field(fixture, 'hero.headline').value).toBe('Bouncy castles, bars & everything');
      expect(form(fixture, 'hero.headline').textContent).toContain('Showing the built-in copy');
    });

    it('uploads a replacement image and shows it', async () => {
      const supabase = signedIn(['content_writer'], [{ section_key: 'hero.image', value: IMAGE }]);
      const fixture = await open(supabase);

      await choose(fixture, 'hero.image', png('image/jpeg'));

      const stored = String(supabase.tables.content[0]['value']);
      expect(stored).toMatch(/^hero\.image\/[0-9a-f-]{36}\.jpg$/);
      expect(supabase.storageObjects.has(`landing-images/${stored}`)).toBeTrue();
      expect(form(fixture, 'hero.image').querySelector('img')?.getAttribute('src')).toContain(stored);
      expect(message(fixture, 'hero.image')).toBe('Saved.');
    });

    it('refuses an image that is not PNG, JPEG or WebP, or is over 2 MB', async () => {
      const supabase = signedIn(['content_writer']);
      const fixture = await open(supabase);

      await choose(fixture, 'bar.image', png('image/gif'));
      expect(message(fixture, 'bar.image')).toBe('Choose a PNG, JPEG or WebP image.');

      await choose(fixture, 'bar.image', png('image/png', 2 * 1024 * 1024 + 1));
      expect(message(fixture, 'bar.image')).toBe('Choose an image of 2 MB or less.');

      expect(supabase.storageObjects.size).toBe(0);
      expect(form(fixture, 'bar.image').querySelector('img')?.getAttribute('src')).toBe('placeholders/bar.svg');
    });

    it('says so when a save fails', async () => {
      const supabase = signedIn(['content_writer'], [{ section_key: 'hero.headline', value: 'Stored' }]);
      const fixture = await open(supabase);
      supabase.failingTables.add('content');

      await type(fixture, 'hero.headline', 'Fresh headline');

      expect(message(fixture, 'hero.headline')).toBe('Could not save. Try again.');
    });

    it('offers a retry when the content cannot be loaded', async () => {
      const supabase = signedIn(['content_writer']);
      supabase.failingTables.add('content');
      const fixture = await open(supabase);

      expect(el(fixture).querySelector('[role="alert"]')?.textContent).toContain('Could not load the landing content');
      expect(field(fixture, 'hero.headline').disabled).toBeTrue();

      supabase.failingTables.delete('content');
      (el(fixture).querySelector('[role="alert"] button') as HTMLButtonElement).click();
      await settle(fixture);
      expect(el(fixture).querySelector('[role="alert"]')).toBeNull();
      expect(field(fixture, 'hero.headline').disabled).toBeFalse();
    });
  });

  it('lets Admin edit too', async () => {
    const supabase = signedIn(['admin']);
    const fixture = await open(supabase);

    await type(fixture, 'promo.eyebrow', 'Winter');

    expect(supabase.tables.content.map((row) => [row['section_key'], row['value']])).toEqual([
      ['promo.eyebrow', 'Winter'],
    ]);
  });

  it('is read-only for any other Role that reaches it', async () => {
    const fixture = await open(signedIn(['accounting']));

    expect(el(fixture).textContent).toContain('Only Admin and Content Writer can change the landing content.');
    expect(field(fixture, 'hero.headline').disabled).toBeTrue();
    expect(field(fixture, 'hero.image').disabled).toBeTrue();
  });
});
