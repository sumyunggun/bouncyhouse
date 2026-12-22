import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { AuthService } from '../../core/auth.service';
import { AdminBookingsService, BOOKING_STATUSES, Booking, BookingStatus } from '../data/admin-bookings.service';

type BookingsState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; bookings: Booking[] };

// Admin changes Bookings here; Accounting reads them (docs/spec.md §2). The
// controls are shown to Admin only; RLS is what stops anyone else.
@Component({
  selector: 'app-admin-bookings',
  imports: [CurrencyPipe],
  templateUrl: './bookings.component.html',
  styleUrl: './bookings.component.css',
})
export class BookingsComponent implements OnInit {
  private readonly bookingsService = inject(AdminBookingsService);
  private readonly authService = inject(AuthService);

  readonly statuses = BOOKING_STATUSES;
  readonly canManage = computed(() => this.authService.roles().includes('admin'));
  readonly state = signal<BookingsState>({ status: 'loading' });
  readonly showInactive = signal(false);
  // The Booking whose last change failed, by id, with what to tell Admin.
  readonly rowError = signal<{ id: string; message: string } | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.state.set({ status: 'loading' });
    try {
      const bookings = await this.bookingsService.list({ includeInactive: this.showInactive() });
      this.state.set({ status: 'ready', bookings });
    } catch {
      this.state.set({ status: 'error' });
    }
  }

  setShowInactive(show: boolean): void {
    this.showInactive.set(show);
    void this.load();
  }

  // A status set outside the app is kept as an option, so the select shows it.
  statusOptions(booking: Booking): readonly string[] {
    const known: readonly string[] = this.statuses;
    return known.includes(booking.status) ? known : [...known, booking.status];
  }

  async changeStatus(booking: Booking, select: HTMLSelectElement): Promise<void> {
    const status = select.value as BookingStatus;
    this.rowError.set(null);
    try {
      await this.bookingsService.setStatus(booking.id, status);
      this.replace({ ...booking, status });
    } catch {
      select.value = booking.status;
      this.rowError.set({ id: booking.id, message: 'Could not change the status. Try again.' });
    }
  }

  async setActive(booking: Booking, isActive: boolean): Promise<void> {
    this.rowError.set(null);
    try {
      await this.bookingsService.setActive(booking.id, isActive);
      if (isActive || this.showInactive()) {
        this.replace({ ...booking, isActive });
      } else {
        this.remove(booking);
      }
    } catch {
      const action = isActive ? 'reactivate' : 'deactivate';
      this.rowError.set({ id: booking.id, message: `Could not ${action} this booking. Try again.` });
    }
  }

  private remove(gone: Booking): void {
    this.state.update((current) =>
      current.status === 'ready'
        ? { status: 'ready', bookings: current.bookings.filter((row) => row.id !== gone.id) }
        : current,
    );
  }

  private replace(changed: Booking): void {
    this.state.update((current) =>
      current.status === 'ready'
        ? { status: 'ready', bookings: current.bookings.map((row) => (row.id === changed.id ? changed : row)) }
        : current,
    );
  }
}
