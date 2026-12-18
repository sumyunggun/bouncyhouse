import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';
import { ProductsComponent } from './products.component';

const ITEMS: FakeRow[] = [
  { id: '1', name: 'Bar Service', description: 'A staffed bartender.', price: '1200.00', kind: 'bar_service' },
  { id: '2', name: 'Generator', description: 'Power.', price: '500.00', kind: 'equipment' },
  {
    id: '3',
    name: 'A Catalog Item with a much longer name than the others',
    description: 'A description long enough to need clamping to two lines in a fixed-size card, and then some more.',
    price: '350.00',
    kind: 'equipment',
  },
];

describe('ProductsComponent', () => {
  let fixture: ComponentFixture<ProductsComponent>;
  let el: HTMLElement;

  async function render(supabase: FakeSupabase) {
    await TestBed.configureTestingModule({
      imports: [ProductsComponent],
      providers: [provideRouter([]), supabase.provider()],
    }).compileComponents();
    fixture = TestBed.createComponent(ProductsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    el = fixture.nativeElement;
  }

  const catalog = () => new FakeSupabase().withRows('catalog_items', ITEMS);

  it('shows every Catalog Item as a fixed-size card in the card grid', async () => {
    await render(catalog());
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
    await render(catalog());
    const featured = el.querySelectorAll('.featured');
    expect(featured.length).toBe(1);
    expect(featured[0].querySelector('h3')?.textContent?.trim()).toBe('Bar Service');
  });

  it('shows a readable error when the catalog fails to load', async () => {
    const supabase = catalog();
    supabase.failingTables.add('catalog_items');
    await render(supabase);
    expect(el.querySelector('.error')?.textContent).toContain('Could not load the catalog');
  });
});
