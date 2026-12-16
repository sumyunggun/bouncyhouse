import { TestBed } from '@angular/core/testing';
import { ReviewService } from './review.service';
import { SupabaseService } from './supabase.service';

describe('ReviewService', () => {
  function setup(result: { data: unknown; error: unknown }) {
    const calls: unknown[][] = [];
    const query = {
      select: (...args: unknown[]) => (calls.push(['select', ...args]), query),
      eq: (...args: unknown[]) => (calls.push(['eq', ...args]), query),
      order: (...args: unknown[]) => (calls.push(['order', ...args]), Promise.resolve(result)),
    };
    TestBed.configureTestingModule({
      providers: [
        ReviewService,
        { provide: SupabaseService, useValue: { client: { from: (table: string) => (calls.push(['from', table]), query) } } },
      ],
    });
    return { service: TestBed.inject(ReviewService), calls };
  }

  it('asks for active approved Reviews, newest first, and maps the rows', async () => {
    const { service, calls } = setup({
      data: [{ id: 'r1', text: 'Great day', rating: 5, date_created: '2026-11-01T10:00:00Z' }],
      error: null,
    });

    const reviews = await service.getApproved();

    expect(reviews).toEqual([{ id: 'r1', text: 'Great day', rating: 5, dateCreated: '2026-11-01T10:00:00Z' }]);
    expect(calls).toEqual([
      ['from', 'reviews'],
      ['select', 'id, text, rating, date_created'],
      ['eq', 'status', 'approved'],
      ['eq', 'is_active', true],
      ['order', 'date_created', { ascending: false }],
    ]);
  });

  it('rejects with a readable error when Supabase returns an error', async () => {
    const { service } = setup({ data: null, error: { message: 'network down' } });
    await expectAsync(service.getApproved()).toBeRejectedWithError('Failed to load Reviews: network down');
  });
});
