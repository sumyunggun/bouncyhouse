import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AppComponent } from './app.component';

@Component({ template: '' })
class BlankPageComponent {}

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([
          { path: '', component: BlankPageComponent },
          { path: 'products', component: BlankPageComponent },
          { path: 'book', component: BlankPageComponent },
          { path: 'inquire', component: BlankPageComponent },
          { path: 'admin', component: BlankPageComponent },
          { path: 'admin/bookings', component: BlankPageComponent },
        ]),
      ],
    }).compileComponents();
  });

  async function renderAt(url: string) {
    const fixture = TestBed.createComponent(AppComponent);
    await TestBed.inject(Router).navigateByUrl(url);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it(`should have the 'bouncyhouse' title`, () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app.title).toEqual('bouncyhouse');
  });

  for (const url of ['/', '/products', '/book', '/inquire']) {
    it(`shows the site nav, footer and WhatsApp button on ${url}`, async () => {
      const el = await renderAt(url);
      expect(el.querySelector('app-site-nav')).not.toBeNull();
      expect(el.querySelector('app-site-footer')).not.toBeNull();
      expect(el.querySelector('app-whatsapp-button')).not.toBeNull();
    });
  }

  for (const url of ['/admin', '/admin/bookings']) {
    it(`hides the site nav, footer and WhatsApp button on ${url}`, async () => {
      const el = await renderAt(url);
      expect(el.querySelector('app-site-nav')).toBeNull();
      expect(el.querySelector('app-site-footer')).toBeNull();
      expect(el.querySelector('app-whatsapp-button')).toBeNull();
    });
  }
});
