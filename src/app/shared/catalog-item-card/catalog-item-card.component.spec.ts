import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PricedCatalogItem } from '../../core/catalog-item.model';
import { CatalogItemCardComponent } from './catalog-item-card.component';

const SHORT: PricedCatalogItem = {
  id: '1',
  name: 'Generator',
  description: 'Power.',
  price: 500,
  effectivePrice: 500,
  kind: 'equipment',
};
const LONG: PricedCatalogItem = {
  id: '2',
  name: 'A very long Catalog Item name that would wrap over several lines in a flexible card',
  description:
    'A long description that runs on and on, well past the two lines the card has room for, so it must be clamped rather than make this card taller than the others in its row.',
  price: 12500,
  effectivePrice: 12500,
  kind: 'bar_service',
};

// A single card on its own that lets the Customer add its item, with
// every item it emits pushed onto picked.
function renderAddable(picked: PricedCatalogItem[], inputs: { availabilityNote?: string; canAdd?: boolean } = {}): HTMLElement {
  const single = TestBed.createComponent(CatalogItemCardComponent);
  single.componentRef.setInput('item', SHORT);
  single.componentRef.setInput('addable', true);
  for (const [name, value] of Object.entries(inputs)) {
    single.componentRef.setInput(name, value);
  }
  single.componentInstance.add.subscribe((item: PricedCatalogItem) => picked.push(item));
  single.detectChanges();
  return single.nativeElement as HTMLElement;
}

// What a click at the centre of the element lands on.
function elementAtCentreOf(el: HTMLElement): Element | null {
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
}

@Component({
  imports: [CatalogItemCardComponent],
  template: `
    <div style="display: flex; align-items: flex-start; gap: 8px">
      <app-catalog-item-card [item]="short" />
      <app-catalog-item-card [item]="long" />
    </div>
  `,
})
class TwoCardsComponent {
  short = SHORT;
  long = LONG;
}

describe('CatalogItemCardComponent', () => {
  let fixture: ComponentFixture<TwoCardsComponent>;
  let cards: HTMLElement[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TwoCardsComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(TwoCardsComponent);
    fixture.detectChanges();
    cards = [...fixture.nativeElement.querySelectorAll('app-catalog-item-card')];
  });

  it('shows the name, price and description', () => {
    expect(cards[0].querySelector('h3')?.textContent?.trim()).toBe('Generator');
    expect(cards[0].querySelector('.price')?.textContent).toContain('500');
    expect(cards[0].querySelector('.description')?.textContent?.trim()).toBe('Power.');
  });

  it('carries the fixed-size class', () => {
    for (const card of cards) {
      expect(card.classList).toContain('fixed-size');
    }
  });

  it('renders every card at the same width and height whatever the text length', () => {
    const [a, b] = cards.map((card) => card.getBoundingClientRect());
    expect(a.width).toBeGreaterThan(0);
    expect(a.height).toBeGreaterThan(0);
    expect(b.width).toBe(a.width);
    expect(b.height).toBe(a.height);
    const inner = cards.map((card) => card.querySelector('article')!.getBoundingClientRect());
    expect(inner[1].height).toBe(inner[0].height);
  });

  it('uses the placeholder drawing for the item', () => {
    expect(cards[0].querySelector('img')?.getAttribute('src')).toBe('placeholders/generator.svg');
    expect(cards[1].querySelector('img')?.getAttribute('src')).toBe('placeholders/generic.svg');
  });

  it('links each card to the booking form without saying the item is booked', () => {
    const action = cards[0].querySelector('a.action');
    expect(action?.getAttribute('href')).toBe('/book');
    expect(action?.getAttribute('aria-label')).toBe('Request a Booking');
    const describedBy = action?.getAttribute('aria-describedby');
    expect(cards[0].querySelector(`#${describedBy}`)?.textContent?.trim()).toBe('Generator');
  });

  it('offers to add the item to the Booking instead where the page lets Customers pick items', () => {
    const picked: PricedCatalogItem[] = [];
    const root = renderAddable(picked);

    expect(root.querySelector('a.action')).toBeNull();
    const button = root.querySelector('button.action') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toBe('Add to booking');
    expect(root.querySelector(`#${button.getAttribute('aria-describedby')}`)?.textContent?.trim()).toBe('Generator');
    button.click();
    expect(picked).toEqual([SHORT]);
  });

  it('routes a click anywhere on the card to the single action', () => {
    const parts = ['img', '.name', '.price', '.description', '.tag'];
    for (const part of parts) {
      const el = cards[0].querySelector(part) as HTMLElement;
      expect(elementAtCentreOf(el)).toBe(cards[0].querySelector('a.action'));
    }
  });

  it('emits add once for a click on the card body or on the button', () => {
    const picked: PricedCatalogItem[] = [];
    const root = renderAddable(picked);
    const buttons = root.querySelectorAll('button, a, [tabindex]');
    expect(buttons.length).toBe(1);
    const body = root.querySelector('.description') as HTMLElement;
    (elementAtCentreOf(body) as HTMLElement).click();
    expect(picked.length).toBe(1);
    (buttons[0] as HTMLElement).click();
    expect(picked.length).toBe(2);
  });

  it('is plain until hovered or focused', () => {
    const article = cards[0].querySelector('article') as HTMLElement;
    const style = getComputedStyle(article);
    expect(style.boxShadow).toBe('none');
    expect(style.transform).toBe('none');
  });

  it('features the Bar Service card only', () => {
    expect(cards[0].querySelector('article')?.classList).not.toContain('featured');
    expect(cards[1].querySelector('article')?.classList).toContain('featured');
  });

  it('labels the item kind', () => {
    expect(cards[0].querySelector('.tag')?.textContent?.trim()).toBe('Equipment');
    expect(cards[1].querySelector('.tag')?.textContent?.trim()).toBe('Bar service');
  });

  describe('availability on the chosen date', () => {
    it('shows no note unless the page gives one', () => {
      expect(renderAddable([]).querySelector('.availability')).toBeNull();
    });

    it('shows the note it is given on the picture', () => {
      const root = renderAddable([], { availabilityNote: '3 free on this date' });
      expect(root.querySelector('.media .availability')?.textContent?.trim()).toBe('3 free on this date');
    });

    it('cannot add the item when the page says no more can be added', () => {
      const picked: PricedCatalogItem[] = [];
      const root = renderAddable(picked, { canAdd: false });
      const button = root.querySelector('button.action') as HTMLButtonElement;
      expect(button.disabled).toBeTrue();
      button.click();
      expect(picked).toEqual([]);
    });
  });

  describe('price', () => {
    function render(item: PricedCatalogItem): HTMLElement {
      const single = TestBed.createComponent(CatalogItemCardComponent);
      single.componentRef.setInput('item', item);
      single.detectChanges();
      return single.nativeElement as HTMLElement;
    }

    it('shows only the regular price when no Promotion is live', () => {
      const root = render(SHORT);
      expect(root.querySelector('.price')?.textContent).toContain('500');
      expect(root.querySelector('del')).toBeNull();
    });

    it('shows the discounted price with the regular price struck through while a Promotion is live', () => {
      const root = render({ ...SHORT, effectivePrice: 425 });
      const price = root.querySelector('.price');
      expect(price?.querySelector('.now')?.textContent).toContain('425');
      expect(price?.querySelector('.now')?.textContent).not.toContain('500');
      expect(price?.querySelector('del')?.textContent).toContain('500');
      expect(price?.querySelector('del .visually-hidden')?.textContent?.trim()).toBe('was');
    });
  });
});
