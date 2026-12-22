import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';
import { ReviewFormInput } from './review-form';

// What a usable review link greets the Customer with: their first name,
// or null when the Booking has none to show.
export interface ReviewLinkGreeting {
  firstName: string | null;
}

// The link is unknown, used, expired or no longer for an eligible
// Booking. submit_review() gives every one of these the same answer.
export class ReviewLinkUnusableError extends Error {}

// SQLSTATE submit_review() raises for every unusable link.
const UNUSABLE_LINK = '22023';

// The public review page's two calls (migration review_link). Both are
// SECURITY DEFINER functions: the public can read neither the links nor
// any Review that is not approved.
@Injectable({
  providedIn: 'root',
})
export class ReviewLinkService {
  private readonly supabaseService = inject(SupabaseService);

  // The greeting for a usable link, or null for any other.
  async greeting(token: string): Promise<ReviewLinkGreeting | null> {
    const { data, error } = await this.supabaseService.client.rpc('review_link_greeting', { token });
    if (error) {
      throw new Error(`Could not check the review link: ${error.message}`);
    }
    const answer = data as { first_name: string | null } | null;
    return answer ? { firstName: answer.first_name } : null;
  }

  // Saves the Review for the link's Booking, pending moderation.
  async submit(token: string, input: ReviewFormInput): Promise<void> {
    const { error } = await this.supabaseService.client.rpc('submit_review', {
      token,
      rating: input.rating,
      body: input.text,
      display_name: input.displayName,
    });
    if (error?.code === UNUSABLE_LINK) {
      throw new ReviewLinkUnusableError(error.message);
    }
    if (error) {
      throw new Error(`Could not send the review: ${error.message}`);
    }
  }
}
