import { DatePipe } from '@angular/common';
import { Component, OnInit, WritableSignal, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PromotableItem, Promotion, PromotionInput, PromotionsService } from './promotions.service';

type PromotionStatus = 'Live' | 'Scheduled' | 'Ended' | 'Inactive';

interface PromotionDraft {
  name: string;
  percentOff: number | null;
  // datetime-local values, in the browser's time zone.
  startsAt: string;
  endsAt: string;
  catalogItemIds: string[];
}

interface PromotionDraftErrors {
  name?: string;
  percentOff?: string;
  window?: string;
  items?: string;
}

function emptyDraft(): PromotionDraft {
  return { name: '', percentOff: null, startsAt: '', endsAt: '', catalogItemIds: [] };
}

// An instant as a datetime-local value in the browser's time zone.
export function toLocalInput(instant: string): string {
  const time = new Date(instant);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}T${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

// Admin's Promotions (GLOSSARY.md "Promotion"): a whole-number percentage
// off chosen Catalog Items between a start and an end. The storefront
// shows the discount only while a Promotion is live; overlapping live
// Promotions on an item never stack, the largest wins.
@Component({
  selector: 'app-admin-promotions',
  imports: [DatePipe, FormsModule],
  templateUrl: './promotions.component.html',
  styleUrl: './promotions.component.css',
})
export class PromotionsComponent implements OnInit {
  private readonly promotionsService = inject(PromotionsService);

  readonly promotions = signal<Promotion[]>([]);
  readonly catalogItems = signal<PromotableItem[]>([]);
  readonly activeCatalogItems = computed(() => this.catalogItems().filter((item) => item.isActive));
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly showInactive = signal(false);
  readonly visiblePromotions = computed(() =>
    this.promotions().filter((promotion) => this.showInactive() || promotion.isActive),
  );

  readonly formOpen = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly formErrors = signal<PromotionDraftErrors>({});
  readonly saveError = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly saving = signal(false);
  draft: PromotionDraft = emptyDraft();

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      const { promotions, catalogItems } = await this.promotionsService.list();
      this.promotions.set(promotions);
      this.catalogItems.set(catalogItems);
    } catch (error) {
      this.loadError.set(`Could not load Promotions: ${(error as Error).message}`);
    } finally {
      this.loading.set(false);
    }
  }

  status(promotion: Promotion): PromotionStatus {
    if (!promotion.isActive) {
      return 'Inactive';
    }
    const now = Date.now();
    if (now < Date.parse(promotion.startsAt)) {
      return 'Scheduled';
    }
    return now < Date.parse(promotion.endsAt) ? 'Live' : 'Ended';
  }

  itemNames(promotion: Promotion): string {
    return this.catalogItems()
      .filter((item) => promotion.catalogItemIds.includes(item.id))
      .map((item) => item.name)
      .join(', ');
  }

  openAddForm(): void {
    this.openForm(null, emptyDraft());
  }

  openEditForm(promotion: Promotion): void {
    this.openForm(promotion.id, {
      name: promotion.name,
      percentOff: promotion.percentOff,
      startsAt: toLocalInput(promotion.startsAt),
      endsAt: toLocalInput(promotion.endsAt),
      catalogItemIds: [...promotion.catalogItemIds],
    });
  }

  private openForm(id: string | null, draft: PromotionDraft): void {
    this.editingId.set(id);
    this.draft = draft;
    this.formErrors.set({});
    this.saveError.set(null);
    this.formOpen.set(true);
  }

  closeForm(): void {
    this.formOpen.set(false);
  }

  isChosen(itemId: string): boolean {
    return this.draft.catalogItemIds.includes(itemId);
  }

  toggleItem(itemId: string, chosen: boolean): void {
    const others = this.draft.catalogItemIds.filter((id) => id !== itemId);
    this.draft.catalogItemIds = chosen ? [...others, itemId] : others;
  }

  async save(): Promise<void> {
    const input = this.saving() ? null : this.validDraft();
    if (!input) {
      return;
    }
    const id = this.editingId();
    this.saving.set(true);
    const saved = await this.change(this.saveError, 'Could not save the Promotion', () =>
      id ? this.promotionsService.update(id, input) : this.promotionsService.create(input),
    );
    this.saving.set(false);
    if (saved) {
      this.formOpen.set(false);
    }
  }

  async setActive(promotion: Promotion, isActive: boolean): Promise<void> {
    await this.change(
      this.actionError,
      `Could not ${isActive ? 'reactivate' : 'deactivate'} ${promotion.name}`,
      () => this.promotionsService.setActive(promotion.id, isActive),
    );
  }

  // Runs a write, then reloads the list; on failure says why in `report`
  // and leaves the list as it was.
  private async change(
    report: WritableSignal<string | null>,
    failure: string,
    write: () => Promise<void>,
  ): Promise<boolean> {
    report.set(null);
    try {
      await write();
    } catch (error) {
      report.set(`${failure}: ${(error as Error).message}`);
      return false;
    }
    await this.load();
    return true;
  }

  private validDraft(): PromotionInput | null {
    const { name, percentOff, startsAt, endsAt, catalogItemIds } = this.draft;
    const errors: PromotionDraftErrors = {};
    if (!name.trim()) {
      errors.name = 'Enter a name.';
    }
    if (percentOff === null || !Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100) {
      errors.percentOff = 'Enter a whole percentage from 1 to 100.';
    }
    const start = Date.parse(startsAt);
    const end = Date.parse(endsAt);
    if (Number.isNaN(start) || Number.isNaN(end)) {
      errors.window = 'Enter a start and an end.';
    } else if (end <= start) {
      errors.window = 'End after the start.';
    }
    if (catalogItemIds.length === 0) {
      errors.items = 'Choose at least one Catalog Item.';
    }
    this.formErrors.set(errors);
    if (Object.keys(errors).length > 0 || percentOff === null) {
      return null;
    }
    return {
      name: name.trim(),
      percentOff,
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(),
      catalogItemIds,
    };
  }
}
