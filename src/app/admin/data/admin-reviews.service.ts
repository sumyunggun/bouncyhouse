import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';
import { updateRow } from './update-row';

// Review — db/schema/reviews.ts. Customers send them through their review
// link (issue #42); each waits as pending until the Content Writer (or
// Admin) approves or rejects it, and only approved ones reach the
// storefront.
export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export interface AdminReview {
  id: string;
  // The name the Customer chose to show, or null.
  displayName: string | null;
  rating: number | null;
  text: string;
  status: ReviewStatus;
  // The calendar day the Review arrived, yyyy-mm-dd.
  receivedDate: string;
}

interface ReviewRecord {
  id: string;
  display_name: string | null;
  rating: number | null;
  text: string;
  status: ReviewStatus;
  date_created: string;
}

// Reads and moderates Reviews for the admin Reviews section and the admin
// home. RLS lets Admin and Content Writer read every active Review, and
// the reviews_guard_status_only trigger lets Content Writer change only
// status.
@Injectable({
  providedIn: 'root',
})
export class AdminReviewsService {
  private readonly supabaseService = inject(SupabaseService);

  // Active Reviews, newest first; with status, only that status.
  async list({ status }: { status?: ReviewStatus } = {}): Promise<AdminReview[]> {
    let query = this.supabaseService.client
      .from('reviews')
      .select('id, display_name, rating, text, status, date_created')
      .eq('is_active', true);
    if (status) {
      query = query.eq('status', status);
    }
    const { data, error } = await query.order('date_created', { ascending: false });
    if (error) {
      throw new Error(`Could not load Reviews: ${error.message}`);
    }
    return ((data ?? []) as unknown as ReviewRecord[]).map((record) => ({
      id: record.id,
      displayName: record.display_name,
      rating: record.rating,
      text: record.text,
      status: record.status,
      receivedDate: record.date_created.slice(0, 10),
    }));
  }

  async setStatus(id: string, status: ReviewStatus): Promise<void> {
    try {
      await updateRow(this.supabaseService.client, 'reviews', id, { status });
    } catch (err) {
      throw new Error(`Could not change the Review's status: ${(err as Error).message}`);
    }
  }
}
