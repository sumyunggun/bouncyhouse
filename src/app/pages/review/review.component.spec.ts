import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../../app.routes';
import { FakeSupabase } from '../../core/testing/fake-supabase';
import { ReviewComponent } from './review.component';

const TOKEN = 'abcDEF0123456789_-abcDEF0123456789_-abcDEF0';
const DAY_MS = 86_400_000;

describe('ReviewComponent', () => {
  async function open(supabase: FakeSupabase, token = TOKEN) {
    TestBed.configureTestingModule({ providers: [provideRouter(routes), supabase.provider()] });
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl(`/review/${token}`, ReviewComponent);
    await settle(harness);
    return { harness, component, page: harness.routeNativeElement as HTMLElement };
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      harness.detectChanges();
    }
  }

  function fill(page: HTMLElement, { rating, text, name }: { rating?: number; text?: string; name?: string }) {
    if (rating !== undefined) {
      const radio = page.querySelectorAll<HTMLInputElement>('input[type="radio"]')[rating - 1];
      radio.click();
    }
    if (text !== undefined) {
      const area = page.querySelector<HTMLTextAreaElement>('textarea')!;
      area.value = text;
      area.dispatchEvent(new Event('input'));
    }
    if (name !== undefined) {
      const input = page.querySelector<HTMLInputElement>('input[name="displayName"]')!;
      input.value = name;
      input.dispatchEvent(new Event('input'));
    }
  }

  async function send(harness: RouterTestingHarness, page: HTMLElement): Promise<void> {
    page.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await settle(harness);
  }

  it('greets the Customer by first name and shows nothing else of the Booking', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN, {
      customer_name: 'Thandi Mokoena',
      customer_contact: '+27831234567',
      customer_email: 'thandi@example.test',
    });
    const { page } = await open(supabase);

    expect(page.textContent).toContain('Hi Thandi,');
    expect(page.textContent).not.toContain('Mokoena');
    expect(page.textContent).not.toContain('+27831234567');
    expect(page.textContent).not.toContain('thandi@example.test');
    expect(page.querySelector('form')).not.toBeNull();
  });

  it('uses a neutral greeting when the Booking has no name to show', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN, { customer_name: '   ' });
    const { page } = await open(supabase);

    expect(page.textContent).toContain('Hi there,');
  });

  it('saves a pending Review for the link\'s Booking and thanks the Customer', async () => {
    const supabase = new FakeSupabase();
    const booking = await supabase.withReviewLink(TOKEN);
    const { harness, page } = await open(supabase);

    fill(page, { rating: 4, text: '  The castle was a hit.  ', name: 'Thandi M' });
    await send(harness, page);

    expect(page.textContent).toContain('Thank you! We have your review');
    expect(supabase.tables.reviews).toEqual([
      jasmine.objectContaining({
        booking_id: booking['id'],
        text: 'The castle was a hit.',
        rating: 4,
        display_name: 'Thandi M',
        status: 'pending',
      }),
    ]);
    expect(supabase.tables.review_requests[0]['used_at']).not.toBeNull();
  });

  it('checks the form before sending anything', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN);
    const { harness, page } = await open(supabase);

    fill(page, { text: '   ' });
    await send(harness, page);

    expect(page.textContent).toContain('Choose a rating from 1 to 5 stars.');
    expect(page.textContent).toContain('Tell us a little about your event.');
    expect(supabase.tables.reviews).toEqual([]);
    expect(supabase.tables.review_requests[0]['used_at']).toBeNull();
  });

  const UNUSABLE: [string, (supabase: FakeSupabase) => Promise<unknown>, string?][] = [
    ['an unknown link', (supabase) => supabase.withReviewLink(TOKEN), 'A'.repeat(43)],
    ['a used link', (supabase) => supabase.withReviewLink(TOKEN, {}, { used_at: '2026-12-01T10:00:00Z' })],
    [
      'an expired link',
      (supabase) => supabase.withReviewLink(TOKEN, {}, { expires_at: new Date(Date.now() - 1000).toISOString() }),
    ],
    [
      'a link for an event still to come',
      (supabase) =>
        supabase.withReviewLink(TOKEN, { event_date: new Date(Date.now() + 3 * DAY_MS).toISOString().slice(0, 10) }),
    ],
  ];
  for (const [what, arrange, token] of UNUSABLE) {
    it(`shows ${what} as no longer valid, with no form`, async () => {
      const supabase = new FakeSupabase();
      await arrange(supabase);
      const { page } = await open(supabase, token);

      expect(page.textContent).toContain('This review link is no longer valid.');
      expect(page.querySelector('form')).toBeNull();
    });
  }

  it('shows the link as no longer valid when it is spent while the form is open', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN);
    const { harness, page } = await open(supabase);
    supabase.tables.review_requests[0]['used_at'] = new Date().toISOString();

    fill(page, { rating: 5, text: 'Great' });
    await send(harness, page);

    expect(page.textContent).toContain('This review link is no longer valid.');
    expect(supabase.tables.reviews).toEqual([]);
  });

  it('keeps the form and asks to try again when sending fails', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN);
    const { harness, page } = await open(supabase);
    supabase.failingTables.add('reviews');

    fill(page, { rating: 5, text: 'Great' });
    await send(harness, page);

    expect(page.textContent).toContain('Something went wrong sending your review. Please try again.');
    expect(page.querySelector('form')).not.toBeNull();
    expect(supabase.tables.review_requests[0]['used_at']).toBeNull();
  });

  it('offers to try again when the link cannot be checked, then shows the form', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN);
    supabase.failingTables.add('review_requests');
    const { harness, page } = await open(supabase);

    expect(page.textContent).toContain('We could not check your review link.');
    supabase.failingTables.delete('review_requests');
    page.querySelector<HTMLButtonElement>('.note button')!.click();
    await settle(harness);

    expect(page.querySelector('form')).not.toBeNull();
  });
});
