import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeSupabase } from '../../../core/testing/fake-supabase';
import { HeroComponent } from './hero.component';

describe('HeroComponent', () => {
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HeroComponent],
      providers: [provideRouter([]), new FakeSupabase().provider()],
    }).compileComponents();
    const fixture = TestBed.createComponent(HeroComponent);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('leads with Request a Booking as the primary pill', () => {
    const primary = el.querySelector('a.pill-primary');
    expect(primary?.textContent?.trim()).toBe('Request a Booking');
    expect(primary?.getAttribute('href')).toBe('/book');
  });

  it('offers Ask a question as the secondary pill', () => {
    const secondary = el.querySelector('a.pill-secondary');
    expect(secondary?.textContent?.trim()).toBe('Ask a question');
    expect(secondary?.getAttribute('href')).toBe('/inquire');
  });

  it('has a single page heading', () => {
    expect(el.querySelectorAll('h1').length).toBe(1);
  });

  it('fills the viewport below the nav', () => {
    const hero = el.querySelector('.hero') as HTMLElement;
    expect(getComputedStyle(hero).minHeight).not.toBe('0px');
    const navHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height'));
    expect(navHeight).toBeGreaterThan(0);
    expect(hero.getBoundingClientRect().height).toBeGreaterThanOrEqual(window.innerHeight - navHeight - 1);
  });

  it('keeps the decorative sticker and ticker out of the accessibility tree', () => {
    expect(el.querySelector('.sticker')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.ticker')?.getAttribute('aria-hidden')).toBe('true');
  });
});
