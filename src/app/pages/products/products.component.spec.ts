import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CatalogService } from '../../core/catalog.service';
import { CatalogItem } from '../../core/catalog-item.model';
import { ProductsComponent } from './products.component';

const ITEMS: CatalogItem[] = [
  { id: '1', name: 'Bar Service', description: 'A staffed bartender.', price: 1200, kind: 'bar_service' },
  { id: '2', name: 'Generator', description: 'Power.', price: 500, kind: 'equipment' },
  {
    id: '3',
    name: 'A Catalog Item with a much longer name than the others',
    description: 'A description long enough to need clamping to two lines in a fixed-size card, and then some more.',
    price: 350,
    kind: 'equipment',
  },
];

describe('ProductsComponent', () => {
  let fixture: ComponentFixture<ProductsComponent>;
  let el: HTMLElement;

  async function render(getAll: () => Promise<CatalogItem[]>) {
    await TestBed.configureTestingModule({
      imports: [ProductsComponent],
      providers: [provideRouter([]), { provide: CatalogService, useValue: { getAll } }],
    }).compileComponents();
    fixture = TestBed.createComponent(ProductsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    el = fixture.nativeElement;
  }

  it('shows every Catalog Item as a fixed-size card in the card grid', async () => {
    await render(() => Promise.resolve(ITEMS));
    const cards = [...el.querySelectorAll('.card-grid app-catalog-item-card')] as HTMLElement[];
    expect(cards.length).toBe(3);
    const sizes = cards.map((card) => {
      const rect = card.getBoundingClientRect();
      return `${rect.width}x${rect.height}`;
    });
    expect(cards.every((card) => card.classList.contains('fixed-size'))).toBeTrue();
    expect(new Set(sizes).size).toBe(1);
  });

  it('features only the Bar Service', async () => {
    await render(() => Promise.resolve(ITEMS));
    const featured = el.querySelectorAll('.featured');
    expect(featured.length).toBe(1);
    expect(featured[0].querySelector('h3')?.textContent?.trim()).toBe('Bar Service');
  });

  it('shows a readable error when the catalog fails to load', async () => {
    await render(() => Promise.reject(new Error('down')));
    expect(el.querySelector('.error')?.textContent).toContain('Could not load the catalog');
  });
});
