import { Routes } from '@angular/router';
import { LandingComponent } from './pages/landing/landing.component';
import { ProductsComponent } from './pages/products/products.component';
import { BookComponent } from './pages/book/book.component';
import { InquireComponent } from './pages/inquire/inquire.component';
import { AdminShellComponent } from './admin/admin-shell/admin-shell.component';
import { roleGuard } from './core/role.guard';

// Public routes (docs/spec.md §3) + /admin shell behind a Role guard
// (docs/spec.md §4). Placeholder components only this phase — see each
// component for its TODO.
export const routes: Routes = [
  { path: '', component: LandingComponent },
  { path: 'products', component: ProductsComponent },
  { path: 'book', component: BookComponent },
  { path: 'inquire', component: InquireComponent },
  { path: 'admin', component: AdminShellComponent, canActivate: [roleGuard] },
];
