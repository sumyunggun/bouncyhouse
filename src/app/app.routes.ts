import { Routes } from '@angular/router';
import { LandingComponent } from './pages/landing/landing.component';
import { ProductsComponent } from './pages/products/products.component';
import { BookComponent } from './pages/book/book.component';
import { InquireComponent } from './pages/inquire/inquire.component';
import { roleGuard } from './core/role.guard';

// Public routes (docs/spec.md §3) + /admin shell behind a Role guard
// (docs/spec.md §4). Public page components are still Phase 1 placeholders
// (owned by the storefront worker this phase) — see each for its TODO.
//
// The admin area (src/app/admin/admin.routes.ts) loads as its own chunk,
// so storefront visitors never download staff code.
export const routes: Routes = [
  { path: '', component: LandingComponent },
  { path: 'products', component: ProductsComponent },
  { path: 'book', component: BookComponent },
  { path: 'inquire', component: InquireComponent },
  {
    path: 'admin',
    canActivate: [roleGuard],
    loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES),
  },
];
