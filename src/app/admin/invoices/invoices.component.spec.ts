import { ComponentFixture, TestBed } from '@angular/core/testing';

import { InvoicesComponent } from './invoices.component';

describe('InvoicesComponent', () => {
  let fixture: ComponentFixture<InvoicesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InvoicesComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(InvoicesComponent);
    fixture.detectChanges();
  });

  it('lists each sample Invoice with its invoice_status value', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('paid');
    expect(text).toContain('manual_refund_recorded');
  });
});
