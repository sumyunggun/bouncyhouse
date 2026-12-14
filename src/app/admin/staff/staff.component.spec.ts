import { ComponentFixture, TestBed } from '@angular/core/testing';

import { StaffComponent } from './staff.component';

describe('StaffComponent', () => {
  let fixture: ComponentFixture<StaffComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StaffComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StaffComponent);
    fixture.detectChanges();
  });

  it('lists each sample Staff Account with its Role(s)', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Lerato Mabaso');
    expect(text).toContain('accounting, content_writer');
  });
});
