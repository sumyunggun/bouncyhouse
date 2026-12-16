import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { CatalogItem } from './catalog-item.model';

interface CatalogItemRow {
  id: string;
  name: string;
  description: string | null;
  price: string; // numeric(10,2) comes back as a string over the JS client
  kind: 'equipment' | 'bar_service';
}

@Injectable({
  providedIn: 'root',
})
export class CatalogService {
  private readonly supabaseService = inject(SupabaseService);

  async getAll(): Promise<CatalogItem[]> {
    const { data, error } = await this.supabaseService.client
      .from('catalog_items')
      .select('id, name, description, price, kind')
      .eq('is_active', true);

    if (error) {
      throw new Error(`Failed to load Catalog Items: ${error.message}`);
    }

    const rows = (data ?? []) as CatalogItemRow[];

    return rows
      .map((row) => ({ ...row, price: Number(row.price) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
