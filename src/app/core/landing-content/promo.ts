import { headline, landingText } from './model';

const [title, accent] = headline('Promo', 'promo', 'Booking for December?', 'Get in early.');

export const PROMO = {
  eyebrow: landingText('Promo', 'promo.eyebrow', 'Eyebrow', 'Peak season'),
  headline: title,
  headlineAccent: accent,
  lede: landingText('Promo', 'promo.lede', 'Intro', "Send us your date now and we'll confirm what's available.", true),
  sticker: landingText('Promo', 'promo.sticker', 'Sticker', 'Book\nearly', true),
};
