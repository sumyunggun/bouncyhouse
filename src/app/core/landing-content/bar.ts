import { headline, items, landingImage, landingText } from './model';

const [title, accent] = headline('The bar', 'bar', 'A bar that comes', 'staffed.');

export const BAR = {
  headline: title,
  headlineAccent: accent,
  lede: landingText(
    'The bar',
    'bar.lede',
    'Intro',
    'A staffed bar service for your event, so the host gets to enjoy the party too.',
    true,
  ),
  image: landingImage('The bar', 'bar', 'Picture', 'placeholders/bar.svg'),
  specs: items('The bar', 'bar.spec', 'Detail', ['term', 'detail'], [
    ['Bartender', 'Staffed for your event'],
    ['Cold drinks', 'We also hire out a mobile fridge'],
    ['Booking', 'We confirm the details with you'],
  ]),
};
