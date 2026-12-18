import { TestBed } from '@angular/core/testing';

import { ReviewService } from './review.service';
import { FakeSupabase } from './testing/fake-supabase';

describe('ReviewService', () => {
  function setup(supabase: FakeSupabase): ReviewService {
    TestBed.configureTestingModule({ providers: [supabase.provider()] });
    return TestBed.inject(ReviewService);
  }

  const reviews = [
    { id: 'older', text: 'Great day', rating: 5, status: 'approved', date_created: '2026-10-01T10:00:00Z' },
    { id: 'newer', text: 'Lovely', rating: null, status: 'approved', date_created: '2026-11-01T10:00:00Z' },
    { id: 'waiting', text: 'Waiting', status: 'pending' },
    { id: 'turned-down', text: 'No', status: 'rejected' },
    { id: 'retired', text: 'Old', status: 'approved', is_active: false },
  ];

  const expected = [
    { id: 'newer', text: 'Lovely', rating: null, dateCreated: '2026-11-01T10:00:00Z' },
    { id: 'older', text: 'Great day', rating: 5, dateCreated: '2026-10-01T10:00:00Z' },
  ];

  it('gives the public the active approved Reviews, newest first', async () => {
    const service = setup(new FakeSupabase().withRows('reviews', reviews));

    expect(await service.getApproved()).toEqual(expected);
  });

  it('gives a signed-in Admin, who can read every Review, the same ones', async () => {
    const service = setup(FakeSupabase.signedInWith(['admin']).withRows('reviews', reviews));

    expect(await service.getApproved()).toEqual(expected);
  });

  it('rejects with a readable error when Supabase returns an error', async () => {
    const supabase = new FakeSupabase();
    supabase.failingTables.add('reviews');

    await expectAsync(setup(supabase).getApproved()).toBeRejectedWithError(
      'Failed to load Reviews: connection lost',
    );
  });
});
