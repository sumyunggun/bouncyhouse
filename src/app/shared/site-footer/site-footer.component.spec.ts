import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SiteFooterComponent } from './site-footer.component';

describe('SiteFooterComponent', () => {
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('links Products, Request a Booking and Ask a question', () => {
    const links = [...el.querySelectorAll('nav a')].map((a) => [a.textContent?.trim(), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Products', '/products'],
      ['Request a Booking', '/book'],
      ['Ask a question', '/inquire'],
    ]);
  });

  it('links the wordmark home', () => {
    expect(el.querySelector('a.wordmark')?.getAttribute('href')).toBe('/');
  });

  it('carries the delivery note', () => {
    expect(el.querySelector('.delivery')?.textContent).toContain('Local delivery is free');
  });

  it('has no staff sign-in link', () => {
    expect(el.querySelector('a[href^="/admin"]')).toBeNull();
  });
});
