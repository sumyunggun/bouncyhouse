import { Type } from '@angular/core';
import { Routes } from '@angular/router';
import { LandingComponent } from './pages/landing/landing.component';
import { ProductsComponent } from './pages/products/products.component';
import { BookComponent } from './pages/book/book.component';
import { InquireComponent } from './pages/inquire/inquire.component';
import { AdminShellComponent } from './admin/admin-shell/admin-shell.component';
import { AdminHomeComponent } from './admin/home/admin-home.component';
import { BookingsComponent } from './admin/bookings/bookings.component';
import { InventoryComponent } from './admin/inventory/inventory.component';
import { InquiriesComponent } from './admin/inquiries/inquiries.component';
import { StaffComponent } from './admin/staff/staff.component';
import { SettingsComponent } from './admin/settings/settings.component';
import { ContentComponent } from './admin/content/content.component';
import { ReviewsComponent } from './admin/reviews/reviews.component';
import { QuotesComponent } from './admin/quotes/quotes.component';
import { InvoicesComponent } from './admin/invoices/invoices.component';
import { ADMIN_SECTIONS } from './admin/admin-sections';
import { roleGuard } from './core/role.guard';
import { sectionRoleGuard } from './admin/section-role.guard';

// Each admin section's component, keyed by its ADMIN_SECTIONS path — the
// only place that path has to line up with a component, since the Role
// access for each section lives solely in admin-sections.ts (read by both
// the nav and the route guards below, so there's one list to keep in
// sync, not two).
const ADMIN_SECTION_COMPONENTS: Record<(typeof ADMIN_SECTIONS)[number]['path'], Type<unknown>> = {
  bookings: BookingsComponent,
  inventory: InventoryComponent,
  inquiries: InquiriesComponent,
  staff: StaffComponent,
  settings: SettingsComponent,
  content: ContentComponent,
  reviews: ReviewsComponent,
  quotes: QuotesComponent,
  invoices: InvoicesComponent,
};

// Public routes (docs/spec.md §3) + /admin shell behind a Role guard
// (docs/spec.md §4). Public page components are still Phase 1 placeholders
// (owned by the storefront worker this phase) — see each for its TODO.
//
// The bare '/admin' path is the Role-adaptive home screen, open to every
// Staff Role that roleGuard lets into the shell. The other /admin children
// are generated from ADMIN_SECTIONS, each gated by
// sectionRoleGuard(section.roles).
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
      { path: '', pathMatch: 'full', component: AdminHomeComponent },
      ...ADMIN_SECTIONS.map((section) => ({
        path: section.path,
        component: ADMIN_SECTION_COMPONENTS[section.path],
        canActivate: [sectionRoleGuard(section.roles)],
      })),
    ],
  },
];
