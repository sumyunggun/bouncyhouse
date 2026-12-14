import { Routes } from '@angular/router';
import { LandingComponent } from './pages/landing/landing.component';
import { ProductsComponent } from './pages/products/products.component';
import { BookComponent } from './pages/book/book.component';
import { InquireComponent } from './pages/inquire/inquire.component';
import { AdminShellComponent } from './admin/admin-shell/admin-shell.component';
import { BookingsComponent } from './admin/bookings/bookings.component';
import { InventoryComponent } from './admin/inventory/inventory.component';
import { InquiriesComponent } from './admin/inquiries/inquiries.component';
import { StaffComponent } from './admin/staff/staff.component';
import { SettingsComponent } from './admin/settings/settings.component';
import { ContentComponent } from './admin/content/content.component';
import { ReviewsComponent } from './admin/reviews/reviews.component';
import { QuotesComponent } from './admin/quotes/quotes.component';
import { InvoicesComponent } from './admin/invoices/invoices.component';
import { roleGuard } from './core/role.guard';
import { sectionRoleGuard } from './core/section-role.guard';

// Public routes (docs/spec.md §3) + /admin shell behind a Role guard
// (docs/spec.md §4). Public page components are still Phase 1 placeholders
// (owned by the storefront worker this phase) — see each for its TODO.
//
// /admin children: each section is additionally gated by sectionRoleGuard,
// with its allowed Roles matching admin-sections.ts's ADMIN_SECTIONS (the
// single source of truth the admin shell's nav also reads) — keep both in
// sync if a section's Role access ever changes. The bare '/admin' path
// redirects to 'bookings'; sectionRoleGuard then redirects a non-Admin
// Role on to the first section it can actually access.
export const routes: Routes = [
  { path: '', component: LandingComponent },
  { path: 'products', component: ProductsComponent },
  { path: 'book', component: BookComponent },
  { path: 'inquire', component: InquireComponent },
  {
    path: 'admin',
    component: AdminShellComponent,
    canActivate: [roleGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'bookings' },
      { path: 'bookings', component: BookingsComponent, canActivate: [sectionRoleGuard(['admin'])] },
      { path: 'inventory', component: InventoryComponent, canActivate: [sectionRoleGuard(['admin'])] },
      { path: 'inquiries', component: InquiriesComponent, canActivate: [sectionRoleGuard(['admin'])] },
      { path: 'staff', component: StaffComponent, canActivate: [sectionRoleGuard(['admin'])] },
      { path: 'settings', component: SettingsComponent, canActivate: [sectionRoleGuard(['admin'])] },
      { path: 'content', component: ContentComponent, canActivate: [sectionRoleGuard(['admin', 'content_writer'])] },
      { path: 'reviews', component: ReviewsComponent, canActivate: [sectionRoleGuard(['admin', 'content_writer'])] },
      { path: 'quotes', component: QuotesComponent, canActivate: [sectionRoleGuard(['admin', 'accounting'])] },
      { path: 'invoices', component: InvoicesComponent, canActivate: [sectionRoleGuard(['admin', 'accounting'])] },
    ],
  },
];
