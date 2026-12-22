import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { SiteNavComponent } from './site-nav.component';

@Component({ template: '' })
class BlankPageComponent {}

describe('SiteNavComponent', () => {
  let fixture: ComponentFixture<SiteNavComponent>;
  let router: Router;
  let el: HTMLElement;

  const link = (path: string) =>
    el.querySelector(`nav a:not(.brand)[href="${path}"]`) as HTMLAnchorElement | null;
  const toggle = () => el.querySelector('button.menu-toggle') as HTMLButtonElement;
  const navigate = async (url: string) => {
    await router.navigateByUrl(url);
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SiteNavComponent],
      providers: [
        provideRouter([
          { path: '', component: BlankPageComponent },
          { path: 'products', component: BlankPageComponent },
          { path: 'book', component: BlankPageComponent },
          { path: 'inquire', component: BlankPageComponent },
        ]),
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(SiteNavComponent);
    el = fixture.nativeElement;
    await navigate('/');
  });

  it('links the brand name and every public page', () => {
    expect(el.querySelector('a.brand')?.getAttribute('href')).toBe('/');
    expect(link('/')?.textContent?.trim()).toBe('Home');
    expect(link('/products')?.textContent?.trim()).toBe('Products');
    expect(link('/inquire')?.textContent?.trim()).toBe('Ask a question');
    expect(link('/book')?.textContent?.trim()).toBe('Request a Booking');
  });

  it('styles the Booking link as the primary pill action', () => {
    expect(link('/book')?.classList).toContain('cta-primary');
  });

  it('keeps the Booking link outside the collapsible menu', () => {
    const menu = el.querySelector(`#${toggle().getAttribute('aria-controls')}`);
    expect(menu).toBeTruthy();
    expect(link('/book')).toBeTruthy();
    expect(menu!.contains(link('/book'))).toBeFalse();
  });

  it('shows the Booking link while the menu is closed', () => {
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(getComputedStyle(link('/book')!).display).not.toBe('none');
  });

  describe('mobile breakpoint styles', () => {
    const mobileRules = (): CSSStyleRule[] =>
      Array.from(document.styleSheets)
        .flatMap((sheet) => Array.from(sheet.cssRules))
        .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText.includes('720px'))
        .flatMap((media) => Array.from(media.cssRules) as CSSStyleRule[]);
    const ruleFor = (cls: string) => mobileRules().find((rule) => rule.selectorText.includes(`.${cls}`));

    it('hides the Booking link at or below 720px', () => {
      expect(ruleFor('cta-primary')?.style.display).toBe('none');
    });

    it('right-aligns the menu button on the same row as the brand at or below 720px', () => {
      expect(ruleFor('menu-toggle')?.style.justifySelf).toBe('end');
      expect(ruleFor('site-nav')?.style.gridTemplateAreas).toBe('"brand toggle"');
    });
  });

  it('is exactly --nav-height tall with the menu closed, so the hero fills the rest of the screen', () => {
    const navHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height'));
    expect(navHeight).toBeGreaterThan(0);
    expect(el.querySelector('header')!.getBoundingClientRect().height).toBe(navHeight);
  });

  it('has no staff sign-in link', () => {
    expect(el.querySelector('a[href^="/admin"]')).toBeNull();
  });

  it('marks only the current page with aria-current', async () => {
    await navigate('/products');
    expect(link('/products')?.getAttribute('aria-current')).toBe('page');
    expect(link('/')?.getAttribute('aria-current')).toBeNull();
    expect(link('/book')?.getAttribute('aria-current')).toBeNull();
  });

  it('marks Home as current only on the exact root path', async () => {
    expect(link('/')?.getAttribute('aria-current')).toBe('page');
    await navigate('/inquire');
    expect(link('/')?.getAttribute('aria-current')).toBeNull();
    expect(link('/inquire')?.getAttribute('aria-current')).toBe('page');
  });

  it('wires the menu button to the link list it controls', () => {
    const list = el.querySelector('ul');
    expect(list?.id).toBeTruthy();
    expect(toggle().getAttribute('aria-controls')).toBe(list!.id);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('shows a hamburger icon with an accessible Menu name and no visible text', () => {
    expect(toggle().getAttribute('aria-label')).toBe('Menu');
    expect(toggle().textContent?.trim()).toBe('');
    expect(toggle().querySelectorAll('.bars span').length).toBe(3);
  });

  it('opens and closes the menu from the menu button', () => {
    toggle().click();
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('ul')?.classList).toContain('open');

    toggle().click();
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('ul')?.classList).not.toContain('open');
  });

  it('closes the menu after navigating', async () => {
    toggle().click();
    fixture.detectChanges();
    await navigate('/products');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the menu on Escape and returns focus to the menu button', () => {
    // The button is only displayed below the mobile breakpoint; show it so it can take focus.
    toggle().style.display = 'inline-flex';
    toggle().click();
    fixture.detectChanges();
    link('/products')!.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());
  });

  it('leaves focus alone on Escape when the menu is already closed', () => {
    link('/products')!.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(link('/products'));
  });
});
