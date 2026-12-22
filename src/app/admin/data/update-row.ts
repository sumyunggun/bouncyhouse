import { SupabaseService } from '../../core/supabase.service';

// Updates one row by id and fails unless it changed. RLS turns an update
// the user may not make into one that matches no rows, so an empty result
// means nothing was saved.
export async function updateRow(
  client: SupabaseService['client'],
  table: string,
  id: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { data, error } = await client.from(table).update(patch).eq('id', id).select('id');
  if (error) {
    throw new Error(error.message);
  }
  if (!data || data.length === 0) {
    throw new Error('you may no longer change it');
  }
}
