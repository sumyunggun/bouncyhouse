import { Type } from '@angular/core';
import { Routes } from '@angular/router';
import { AdminShellComponent } from './admin-shell/admin-shell.component';
import { AdminHomeComponent } from './home/admin-home.component';
import { BookingsComponent } from './bookings/bookings.component';
import { InventoryComponent } from './inventory/inventory.component';
import { PromotionsComponent } from './promotions/promotions.component';
import { InquiriesComponent } from './inquiries/inquiries.component';
import { StaffComponent } from './staff/staff.component';
import { SettingsComponent } from './settings/settings.component';
import { ContentComponent } from './content/content.component';
import { ReviewsComponent } from './reviews/reviews.component';
import { QuotesComponent } from './quotes/quotes.component';
import { InvoicesComponent } from './invoices/invoices.component';
import { EventsLogComponent } from './events-log/events-log.component';
import { NotificationsComponent } from './notifications/notifications.component';
import { ADMIN_SECTIONS } from './admin-sections';
import { sectionRoleGuard } from './section-role.guard';
import { SignInComponent } from './sign-in/sign-in.component';
import { NoAccessComponent } from './no-access/no-access.component';
import { noStaffAccessGuard, refreshRolesGuard, roleGuard } from '../core/role.guard';

// Each admin section's component, keyed by its ADMIN_SECTIONS path — the
// only place that path has to line up with a component, since the Role
// access for each section lives solely in admin-sections.ts (read by both
// the nav and the route guards below, so there's one list to keep in
// sync, not two).
const ADMIN_SECTION_COMPONENTS: Record<(typeof ADMIN_SECTIONS)[number]['path'], Type<unknown>> = {
  bookings: BookingsComponent,
  inventory: InventoryComponent,
  promotions: PromotionsComponent,
  inquiries: InquiriesComponent,
  staff: StaffComponent,
  settings: SettingsComponent,
  'events-log': EventsLogComponent,
  content: ContentComponent,
  reviews: ReviewsComponent,
  quotes: QuotesComponent,
  invoices: InvoicesComponent,
  notifications: NotificationsComponent,
};

// Routes under /admin, lazy-loaded as one chunk from app.routes.ts. Sign-in
// and no-access sit outside the shell, at the URLs in core/staff-paths.ts.
// Everything else is inside the shell, behind roleGuard: the bare '/admin'
// path is the Role-adaptive home screen, open to every staff Role; the
// other children are generated from ADMIN_SECTIONS, each gated by
// sectionRoleGuard(section.roles).
export const ADMIN_ROUTES: Routes = [
  { path: 'sign-in', component: SignInComponent },
  { path: 'no-access', component: NoAccessComponent, canActivate: [noStaffAccessGuard] },
  {
    path: '',
    component: AdminShellComponent,
    canActivate: [roleGuard],
    canActivateChild: [refreshRolesGuard],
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
