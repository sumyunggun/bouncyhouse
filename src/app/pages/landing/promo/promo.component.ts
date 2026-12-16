import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

// Seasonal promo block in deep purple, with a sticker over its corner.
@Component({
  selector: 'app-promo',
  imports: [RouterLink],
  templateUrl: './promo.component.html',
  styleUrl: './promo.component.css',
})
export class PromoComponent {}
