import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BookingsComponent } from './bookings.component';

describe('BookingsComponent', () => {
  let fixture: ComponentFixture<BookingsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BookingsComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(BookingsComponent);
    fixture.detectChanges();
  });

  it('lists each sample Booking with its customer name', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Naledi Mokoena');
    expect(text).toContain('Johan Pretorius');
  });
});
