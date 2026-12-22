import { headline, landingImage, landingText } from './model';

const [title, accent] = headline('Hero', 'hero', 'Bouncy castles, bars & everything', 'in between.');

export const HERO = {
  eyebrow: landingText('Hero', 'hero.eyebrow', 'Eyebrow', 'Event hire · North West, South Africa'),
  headline: title,
  headlineAccent: accent,
  lede: landingText(
    'Hero',
    'hero.lede',
    'Intro',
    "Jumping castles, tents, a mobile fridge, generators, decor and a staffed bar. Send us your date and delivery zone, and we'll confirm the details with you.",
    true,
  ),
  sticker: landingText('Hero', 'hero.sticker', 'Sticker', 'Free\nLocal\ndelivery', true),
  ticker: landingText(
    'Hero',
    'hero.ticker',
    'Ticker (one item per line)',
    'Jumping castles\nStretch & cabana tents\nStaffed bar\nMobile fridge\nGenerators\nTables & chairs\nThemed decor\nFree Local delivery',
    true,
  ),
  image: landingImage('Hero', 'hero', 'Hero picture', 'placeholders/hero.svg'),
};
