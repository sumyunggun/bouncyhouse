import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../core/supabase.service';
import { CatalogItem } from '../../core/catalog-item.model';

// Admin's view of Catalog Items and their Units (db/schema/catalog.ts),
// inactive rows included: RLS lets Admin read and write every row of both
// tables, and nobody else write them. Nothing is deleted; a row is
// deactivated by setting is_active = false (GLOSSARY.md "Deactivate").

export interface InventoryUnit {
  id: string;
  label: string;
  isActive: boolean;
}

export interface InventoryItem extends CatalogItem {
  isActive: boolean;
  units: InventoryUnit[];
}

export type CatalogItemInput = Omit<CatalogItem, 'id'>;

interface CatalogItemRow {
  id: string;
  name: string;
  description: string | null;
  price: string | number;
  kind: CatalogItem['kind'];
  is_active: boolean;
}

interface UnitRow {
  id: string;
  catalog_item_id: string;
  label: string;
  is_active: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class InventoryService {
  private readonly supabaseService = inject(SupabaseService);

  async list(): Promise<InventoryItem[]> {
    const client = this.supabaseService.client;
    const [items, units] = await Promise.all([
      client.from('catalog_items').select('id, name, description, price, kind, is_active').order('name'),
      client.from('units').select('id, catalog_item_id, label, is_active').order('label'),
    ]);
    const error = items.error ?? units.error;
    if (error) {
      throw new Error(error.message);
    }

    const unitRows = (units.data ?? []) as UnitRow[];
    return ((items.data ?? []) as CatalogItemRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      price: Number(row.price),
      kind: row.kind,
      isActive: row.is_active,
      units: unitRows
        .filter((unit) => unit.catalog_item_id === row.id)
        .map((unit) => ({ id: unit.id, label: unit.label, isActive: unit.is_active })),
    }));
  }

  async addItem(input: CatalogItemInput): Promise<void> {
    const { error } = await this.supabaseService.client.from('catalog_items').insert(input);
    if (error) {
      throw new Error(error.message);
    }
  }

  async updateItem(id: string, input: CatalogItemInput): Promise<void> {
    await this.updateRow('catalog_items', id, { ...input });
  }

  async setItemActive(id: string, isActive: boolean): Promise<void> {
    await this.updateRow('catalog_items', id, { is_active: isActive });
  }

  async addUnit(catalogItemId: string, label: string): Promise<void> {
    const { error } = await this.supabaseService.client
      .from('units')
      .insert({ catalog_item_id: catalogItemId, label });
    if (error) {
      throw new Error(error.message);
    }
  }

  async setUnitActive(id: string, isActive: boolean): Promise<void> {
    await this.updateRow('units', id, { is_active: isActive });
  }

  // RLS turns an update the user may not make into one that matches no
  // rows, so an empty result means nothing was saved.
  private async updateRow(table: string, id: string, patch: Record<string, unknown>): Promise<void> {
    const { data, error } = await this.supabaseService.client
      .from(table)
      .update(patch)
      .eq('id', id)
      .select('id');
    if (error) {
      throw new Error(error.message);
    }
    if (!data || data.length === 0) {
      throw new Error('you may no longer change it');
    }
  }
}
