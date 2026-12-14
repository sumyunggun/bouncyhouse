import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CatalogItemCardComponent } from './catalog-item-card.component';

describe('CatalogItemCardComponent', () => {
  let component: CatalogItemCardComponent;
  let fixture: ComponentFixture<CatalogItemCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CatalogItemCardComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(CatalogItemCardComponent);
    component = fixture.componentInstance;
    component.item = {
      id: '1',
      name: 'Jumping Castle',
      description: 'Classic inflatable jumping castle.',
      price: 850,
      kind: 'equipment',
    };
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
