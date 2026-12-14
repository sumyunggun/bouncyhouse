import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ContentComponent } from './content.component';

describe('ContentComponent', () => {
  let fixture: ComponentFixture<ContentComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ContentComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ContentComponent);
    fixture.detectChanges();
  });

  it('lists each sample Content block with its section key', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('hero_heading');
    expect(text).toContain('delivery_zone_blurb');
  });
});
