import { CurrencyPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CatalogItemInput, InventoryItem, InventoryService, InventoryUnit } from './inventory.service';

type Kind = InventoryItem['kind'];

const KIND_LABELS: Record<Kind, string> = {
  equipment: 'Equipment',
  bar_service: 'Bar Service',
};

interface ItemDraft {
  name: string;
  description: string;
  price: number | null;
  kind: Kind | '';
}

interface ItemDraftErrors {
  name?: string;
  price?: string;
  kind?: string;
}

function emptyDraft(): ItemDraft {
  return { name: '', description: '', price: null, kind: '' };
}

// Admin's Inventory: Catalog Items and their Units, read from Supabase.
// Inactive rows are hidden unless "Show inactive" is ticked.
@Component({
  selector: 'app-admin-inventory',
  imports: [CurrencyPipe, FormsModule],
  templateUrl: './inventory.component.html',
  styleUrl: './inventory.component.css',
})
export class InventoryComponent implements OnInit {
  private readonly inventoryService = inject(InventoryService);

  readonly kindLabels = KIND_LABELS;
  readonly kinds = Object.keys(KIND_LABELS) as Kind[];
  readonly items = signal<InventoryItem[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly showInactive = signal(false);
  readonly visibleItems = computed(() =>
    this.items().filter((item) => this.showInactive() || item.isActive),
  );
  readonly hiddenInactiveCount = computed(
    () => this.items().length - this.visibleItems().length,
  );

  readonly formOpen = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly formErrors = signal<ItemDraftErrors>({});
  readonly saveError = signal<string | null>(null);
  readonly saving = signal(false);
  draft: ItemDraft = emptyDraft();

  readonly unitsItemId = signal<string | null>(null);
  readonly unitsItem = computed(
    () => this.items().find((item) => item.id === this.unitsItemId()) ?? null,
  );
  readonly visibleUnits = computed(
    () => this.unitsItem()?.units.filter((unit) => this.showInactive() || unit.isActive) ?? [],
  );
  readonly unitLabelError = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  unitLabel = '';

  ngOnInit(): void {
    void this.load();
  }

  activeUnitCount(item: InventoryItem): number {
    return item.units.filter((unit) => unit.isActive).length;
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      this.items.set(await this.inventoryService.list());
    } catch (error) {
      this.loadError.set(`Could not load inventory: ${(error as Error).message}`);
    } finally {
      this.loading.set(false);
    }
  }

  openAddForm(): void {
    this.openForm(null, emptyDraft());
  }

  openEditForm(item: InventoryItem): void {
    this.openForm(item.id, {
      name: item.name,
      description: item.description ?? '',
      price: item.price,
      kind: item.kind,
    });
  }

  private openForm(id: string | null, draft: ItemDraft): void {
    this.editingId.set(id);
    this.draft = draft;
    this.formErrors.set({});
    this.saveError.set(null);
    this.formOpen.set(true);
  }

  closeForm(): void {
    this.formOpen.set(false);
  }

  async saveItem(): Promise<void> {
    if (this.saving()) {
      return;
    }
    const input = this.validDraft();
    if (!input) {
      return;
    }
    this.saveError.set(null);
    this.saving.set(true);
    try {
      const id = this.editingId();
      if (id) {
        await this.inventoryService.updateItem(id, input);
      } else {
        await this.inventoryService.addItem(input);
      }
    } catch (error) {
      this.saveError.set(`Could not save the Catalog Item: ${(error as Error).message}`);
      return;
    } finally {
      this.saving.set(false);
    }
    this.formOpen.set(false);
    await this.load();
  }

  async setItemActive(item: InventoryItem, isActive: boolean): Promise<void> {
    await this.act(
      `Could not ${isActive ? 'reactivate' : 'deactivate'} ${item.name}`,
      () => this.inventoryService.setItemActive(item.id, isActive),
    );
  }

  openUnits(item: InventoryItem): void {
    this.unitsItemId.set(item.id);
    this.unitLabel = '';
    this.unitLabelError.set(null);
    this.actionError.set(null);
  }

  closeUnits(): void {
    this.unitsItemId.set(null);
  }

  async addUnit(): Promise<void> {
    const item = this.unitsItem();
    if (!item) {
      return;
    }
    const label = this.unitLabel.trim();
    this.unitLabelError.set(label ? null : 'Enter a label.');
    if (!label) {
      return;
    }
    const added = await this.act('Could not add the Unit', () =>
      this.inventoryService.addUnit(item.id, label),
    );
    if (added) {
      this.unitLabel = '';
    }
  }

  async setUnitActive(unit: InventoryUnit, isActive: boolean): Promise<void> {
    await this.act(
      `Could not ${isActive ? 'reactivate' : 'deactivate'} ${unit.label}`,
      () => this.inventoryService.setUnitActive(unit.id, isActive),
    );
  }

  private async act(failure: string, change: () => Promise<void>): Promise<boolean> {
    this.actionError.set(null);
    try {
      await change();
    } catch (error) {
      this.actionError.set(`${failure}: ${(error as Error).message}`);
      return false;
    }
    await this.load();
    return true;
  }

  private validDraft(): CatalogItemInput | null {
    const { name, description, price, kind } = this.draft;
    const errors: ItemDraftErrors = {};
    if (!name.trim()) {
      errors.name = 'Enter a name.';
    }
    if (price === null || !Number.isFinite(price) || price < 0) {
      errors.price = 'Enter a price of 0 or more.';
    }
    if (!kind) {
      errors.kind = 'Choose a kind.';
    }
    this.formErrors.set(errors);
    if (Object.keys(errors).length > 0 || price === null || !kind) {
      return null;
    }
    return { name: name.trim(), description: description.trim() || null, price, kind };
  }
}
