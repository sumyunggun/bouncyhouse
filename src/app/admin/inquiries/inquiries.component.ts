import { Component, OnInit, inject, signal } from '@angular/core';
import { AdminInquiriesService, INQUIRY_STATUSES, Inquiry, InquiryStatus } from '../data/admin-inquiries.service';

type InquiriesState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; inquiries: Inquiry[] };

// Inquiries are Admin only (docs/spec.md §2); the route guard keeps other
// Roles out and RLS returns them no rows.
@Component({
  selector: 'app-admin-inquiries',
  imports: [],
  templateUrl: './inquiries.component.html',
  styleUrl: './inquiries.component.css',
})
export class InquiriesComponent implements OnInit {
  private readonly inquiriesService = inject(AdminInquiriesService);

  readonly statuses = INQUIRY_STATUSES;
  readonly state = signal<InquiriesState>({ status: 'loading' });
  readonly showInactive = signal(false);
  // The status to filter by, or null for every status (New ones still
  // shown first — see AdminInquiriesService.list).
  readonly statusFilter = signal<InquiryStatus | null>(null);
  // The Inquiry whose last change failed, by id, with what to tell Admin.
  readonly rowError = signal<{ id: string; message: string } | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.state.set({ status: 'loading' });
    try {
      const inquiries = await this.inquiriesService.list({
        includeInactive: this.showInactive(),
        status: this.statusFilter() ?? undefined,
      });
      this.state.set({ status: 'ready', inquiries });
    } catch {
      this.state.set({ status: 'error' });
    }
  }

  setShowInactive(show: boolean): void {
    this.showInactive.set(show);
    void this.load();
  }

  setStatusFilter(status: string): void {
    this.statusFilter.set(status === '' ? null : (status as InquiryStatus));
    void this.load();
  }

  async setActive(inquiry: Inquiry, isActive: boolean): Promise<void> {
    this.rowError.set(null);
    try {
      await this.inquiriesService.setActive(inquiry.id, isActive);
      this.state.update((current) => {
        if (current.status !== 'ready') {
          return current;
        }
        const keep = isActive || this.showInactive();
        const inquiries = current.inquiries
          .map((row) => (row.id === inquiry.id ? { ...row, isActive } : row))
          .filter((row) => keep || row.id !== inquiry.id);
        return { status: 'ready', inquiries };
      });
    } catch {
      const action = isActive ? 'reactivate' : 'deactivate';
      this.rowError.set({ id: inquiry.id, message: `Could not ${action} this inquiry. Try again.` });
    }
  }

  async setStatus(inquiry: Inquiry, value: string): Promise<void> {
    const status = value as InquiryStatus;
    this.rowError.set(null);
    try {
      await this.inquiriesService.setStatus(inquiry.id, status);
      this.state.update((current) => {
        if (current.status !== 'ready') {
          return current;
        }
        const filter = this.statusFilter();
        const inquiries = current.inquiries
          .map((row) => (row.id === inquiry.id ? { ...row, status } : row))
          .filter((row) => filter === null || row.status === filter)
          .sort((a, b) => this.statuses.indexOf(a.status) - this.statuses.indexOf(b.status));
        return { status: 'ready', inquiries };
      });
    } catch {
      this.rowError.set({ id: inquiry.id, message: 'Could not change this inquiry’s status. Try again.' });
    }
  }
}
