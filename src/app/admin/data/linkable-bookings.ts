import { SupabaseService } from '../../core/supabase.service';
import { LinkableBooking } from './quote';

interface BookingRecord {
  id: string;
  customer_name: string;
  event_date: string;
}

// Active Bookings, soonest event first: the ones a Quote or an Invoice can
// be linked to. Accounting reads only active Bookings; Admin reads all, so
// the filter keeps both Roles to the same choice.
export async function loadLinkableBookings(supabase: SupabaseService): Promise<LinkableBooking[]> {
  const { data, error } = await supabase.client
    .from('bookings')
    .select('id, customer_name, event_date')
    .eq('is_active', true)
    .order('event_date', { ascending: true });
  if (error) {
    throw new Error(`Could not load Bookings: ${error.message}`);
  }
  return (data as BookingRecord[]).map((record) => ({
    id: record.id,
    customerName: record.customer_name,
    eventDate: record.event_date,
  }));
}
