import { ComponentFixture, TestBed } from '@angular/core/testing';

import { InquiriesComponent } from './inquiries.component';

describe('InquiriesComponent', () => {
  let fixture: ComponentFixture<InquiriesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InquiriesComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(InquiriesComponent);
    fixture.detectChanges();
  });

  it('lists each sample Inquiry with its customer name', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Refilwe Sithole');
    expect(text).toContain('Pieter van Zyl');
  });
});
