import { TestBed } from '@angular/core/testing';

import { FakeSupabase } from '../../core/testing/fake-supabase';
import { ReviewLinkService, ReviewLinkUnusableError } from './review-link.service';

const TOKEN = 'abcDEF0123456789_-abcDEF0123456789_-abcDEF0';

describe('ReviewLinkService', () => {
  function setup(supabase: FakeSupabase): ReviewLinkService {
    TestBed.configureTestingModule({ providers: [supabase.provider()] });
    return TestBed.inject(ReviewLinkService);
  }

  it('greets a usable link with the first name and any other link with null', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN, { customer_name: 'Thandi Mokoena' });
    const service = setup(supabase);

    expect(await service.greeting(TOKEN)).toEqual({ firstName: 'Thandi' });
    expect(await service.greeting('A'.repeat(43))).toBeNull();
  });

  it('submits once, then reports the spent link as unusable', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN);
    const service = setup(supabase);
    const review = { rating: 5, text: 'Great', displayName: '' };

    await service.submit(TOKEN, review);
    await expectAsync(service.submit(TOKEN, review)).toBeRejectedWithError(ReviewLinkUnusableError);
    expect(supabase.tables.reviews.length).toBe(1);
    expect(supabase.tables.reviews[0]['display_name']).toBeNull();
  });

  it('two submissions at once save one Review', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN);
    const service = setup(supabase);
    const review = { rating: 5, text: 'Great', displayName: '' };

    const results = await Promise.allSettled([service.submit(TOKEN, review), service.submit(TOKEN, review)]);

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(supabase.tables.reviews.length).toBe(1);
  });

  it('reports a refused rating as an ordinary error, not an unusable link', async () => {
    const supabase = new FakeSupabase();
    await supabase.withReviewLink(TOKEN);
    const service = setup(supabase);

    const err = await service.submit(TOKEN, { rating: 9, text: 'Great', displayName: '' }).catch((e: unknown) => e);
    expect(err).toEqual(jasmine.any(Error));
    expect(err).not.toEqual(jasmine.any(ReviewLinkUnusableError));
  });

  it('rejects with a readable error when the link cannot be checked', async () => {
    const supabase = new FakeSupabase();
    supabase.failingTables.add('review_requests');
    const service = setup(supabase);

    await expectAsync(service.greeting(TOKEN)).toBeRejectedWithError(/Could not check the review link/);
  });
});
