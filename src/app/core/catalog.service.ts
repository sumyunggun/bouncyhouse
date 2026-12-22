import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { PricedCatalogItem } from './catalog-item.model';

interface CatalogItemRow {
  id: string;
  name: string;
  description: string | null;
  price: string; // numeric(10,2) comes back as a string over the JS client
  effective_price: string;
  kind: 'equipment' | 'bar_service';
}

@Injectable({
  providedIn: 'root',
})
export class CatalogService {
  private readonly supabaseService = inject(SupabaseService);

  // Each item's effective_price is a computed column: PostgREST calls
  // public.effective_price() on the row (migration
  // effective_price_submit_booking).
  async getAll(): Promise<PricedCatalogItem[]> {
    const { data, error } = await this.supabaseService.client
      .from('catalog_items')
      .select('id, name, description, price, effective_price, kind')
      .eq('is_active', true);

    if (error) {
      throw new Error(`Failed to load Catalog Items: ${error.message}`);
    }

    const rows = (data ?? []) as CatalogItemRow[];

    return rows
      .map(({ effective_price, ...row }) => ({
        ...row,
        price: Number(row.price),
        effectivePrice: Number(effective_price),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
