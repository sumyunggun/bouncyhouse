import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { PublicReview } from './review.model';

interface ReviewRow {
  id: string;
  text: string;
  rating: number | null;
  date_created: string;
}

@Injectable({
  providedIn: 'root',
})
export class ReviewService {
  private readonly supabaseService = inject(SupabaseService);

  // Approved Reviews, newest first.
  async getApproved(): Promise<PublicReview[]> {
    const { data, error } = await this.supabaseService.client
      .from('reviews')
      .select('id, text, rating, date_created')
      .eq('status', 'approved')
      .order('date_created', { ascending: false });

    if (error) {
      throw new Error(`Failed to load Reviews: ${error.message}`);
    }

    return ((data ?? []) as ReviewRow[]).map((row) => ({
      id: row.id,
      text: row.text,
      rating: row.rating,
      dateCreated: row.date_created,
    }));
  }
}
