import { ComponentFixture, TestBed } from '@angular/core/testing';

import { QuotesComponent } from './quotes.component';

describe('QuotesComponent', () => {
  let fixture: ComponentFixture<QuotesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [QuotesComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(QuotesComponent);
    fixture.detectChanges();
  });

  it('lists each sample Quote with its customer name', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Naledi Mokoena');
    expect(text).toContain('Amogelang Khumalo');
  });
});
