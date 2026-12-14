import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { DeliveryZone } from './delivery-zone.model';

interface DeliveryZoneRow {
  id: string;
  name: string;
  fee: string | null;
}

// Same fetch-and-map shape as CatalogService (see that file's tests) —
// not re-TDD'd separately as it's the same seam/pattern, not new logic.
@Injectable({
  providedIn: 'root',
})
export class DeliveryZoneService {
  private readonly supabaseService = inject(SupabaseService);

  async getAll(): Promise<DeliveryZone[]> {
    const { data, error } = await this.supabaseService.client
      .from('delivery_zones')
      .select('id, name, fee');

    if (error) {
      throw new Error(`Failed to load Delivery Zones: ${error.message}`);
    }

    const rows = (data ?? []) as DeliveryZoneRow[];

    return rows.map((row) => ({
      ...row,
      fee: row.fee === null ? null : Number(row.fee),
    }));
  }
}
