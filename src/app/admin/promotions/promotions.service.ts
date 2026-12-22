import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';
import { updateRow } from '../data/update-row';

// Admin's view of Promotions (db/schema/promotions.ts), inactive and
// out-of-window ones included: RLS lets Admin read and write every row of
// promotions and promotion_items, and nobody else write them. A Promotion
// is never deleted; it is deactivated. Its Catalog Items are its active
// promotion_items rows: removing an item deactivates its row, adding it
// back reactivates that row.

export interface Promotion {
  id: string;
  name: string;
  percentOff: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  catalogItemIds: string[];
}

export type PromotionInput = Omit<Promotion, 'id' | 'isActive'>;

export interface PromotableItem {
  id: string;
  name: string;
  isActive: boolean;
}

interface PromotionRow {
  id: string;
  name: string;
  percent_off: number;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
  promotion_items: LinkRow[];
}

interface LinkRow {
  id: string;
  catalog_item_id: string;
  is_active: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class PromotionsService {
  private readonly supabaseService = inject(SupabaseService);

  async list(): Promise<{ promotions: Promotion[]; catalogItems: PromotableItem[] }> {
    const client = this.supabaseService.client;
    const [promotions, items] = await Promise.all([
      client
        .from('promotions')
        .select('id, name, percent_off, starts_at, ends_at, is_active, promotion_items(id, catalog_item_id, is_active)')
        .order('starts_at', { ascending: false }),
      client.from('catalog_items').select('id, name, is_active').order('name'),
    ]);
    const error = promotions.error ?? items.error;
    if (error) {
      throw new Error(error.message);
    }
    return {
      promotions: ((promotions.data ?? []) as PromotionRow[]).map((row) => ({
        id: row.id,
        name: row.name,
        percentOff: row.percent_off,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        isActive: row.is_active,
        catalogItemIds: row.promotion_items.filter((link) => link.is_active).map((link) => link.catalog_item_id),
      })),
      catalogItems: ((items.data ?? []) as { id: string; name: string; is_active: boolean }[]).map((row) => ({
        id: row.id,
        name: row.name,
        isActive: row.is_active,
      })),
    };
  }

  async create(input: PromotionInput): Promise<void> {
    const { data, error } = await this.supabaseService.client
      .from('promotions')
      .insert(this.columns(input))
      .select('id')
      .single();
    if (error) {
      throw new Error(error.message);
    }
    await this.link((data as { id: string }).id, input.catalogItemIds, []);
  }

  async update(id: string, input: PromotionInput): Promise<void> {
    await updateRow(this.supabaseService.client, 'promotions', id, this.columns(input));
    const { data, error } = await this.supabaseService.client
      .from('promotion_items')
      .select('id, catalog_item_id, is_active')
      .eq('promotion_id', id);
    if (error) {
      throw new Error(error.message);
    }
    await this.link(id, input.catalogItemIds, (data ?? []) as LinkRow[]);
  }

  async setActive(id: string, isActive: boolean): Promise<void> {
    await updateRow(this.supabaseService.client, 'promotions', id, { is_active: isActive });
  }

  private columns(input: PromotionInput): Record<string, unknown> {
    return {
      name: input.name,
      percent_off: input.percentOff,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
    };
  }

  // Makes the Promotion's active links exactly the chosen Catalog Items,
  // reusing an existing row for an item rather than adding a second.
  private async link(promotionId: string, chosen: string[], existing: LinkRow[]): Promise<void> {
    for (const row of existing) {
      const wanted = chosen.includes(row.catalog_item_id);
      if (wanted !== row.is_active) {
        await updateRow(this.supabaseService.client, 'promotion_items', row.id, { is_active: wanted });
      }
    }
    const added = chosen.filter((itemId) => !existing.some((row) => row.catalog_item_id === itemId));
    if (added.length === 0) {
      return;
    }
    const { error } = await this.supabaseService.client
      .from('promotion_items')
      .insert(added.map((itemId) => ({ promotion_id: promotionId, catalog_item_id: itemId })));
    if (error) {
      throw new Error(error.message);
    }
  }
}
