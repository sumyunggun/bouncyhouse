import { Routes } from '@angular/router';
import { LandingComponent } from './pages/landing/landing.component';

// Public routes (docs/spec.md §3) + the admin area (docs/spec.md §4), whose
// own routes put the shell behind sign-in and a Role guard. Public page
// components are still Phase 1 placeholders (owned by the storefront
// worker this phase) — see each for its TODO.
//
// The admin area (src/app/admin/admin.routes.ts) loads as its own chunk,
// so storefront visitors never download staff code. The products page,
// booking wizard and Inquiry form load as their own chunks too, keeping
// the landing page's first download small, and so does the review page a
// Customer reaches from their review link (issue #42).
export const routes: Routes = [
  { path: '', component: LandingComponent },
  {
    path: 'products',
    loadComponent: () => import('./pages/products/products.component').then((m) => m.ProductsComponent),
  },
  { path: 'book', loadComponent: () => import('./pages/book/book.component').then((m) => m.BookComponent) },
  {
    path: 'inquire',
    loadComponent: () => import('./pages/inquire/inquire.component').then((m) => m.InquireComponent),
  },
  {
    path: 'review/:token',
    loadComponent: () => import('./pages/review/review.component').then((m) => m.ReviewComponent),
  },
  {
    path: 'admin',
    loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES),
  },
];
