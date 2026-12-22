import { headline, items, landingImage, landingText } from './model';

const [title, accent] = headline('Why us', 'why_us', 'Less fuss,', 'more party.');

export const WHY_US = {
  headline: title,
  headlineAccent: accent,
  body: landingText(
    'Why us',
    'why_us.body',
    'Intro',
    "Castles, shade, seating, power and a staffed bar from one place. Send one booking request and we'll confirm the details with you.",
    true,
  ),
  image: landingImage('Why us', 'why_us', 'Picture', 'placeholders/themed-decorations.svg'),
  features: items('Why us', 'why_us.feature', 'Point', ['title', 'text'], [
    ['Delivered to you', 'We deliver to your event.'],
    ['Free Local delivery', 'No delivery fee in our Local zone. Further out, we confirm the price with you.'],
    ['A staffed bar', 'A staffed bar service, so you can be a guest.'],
    ['No account needed', 'Request a Booking with just your contact details and date.'],
  ]),
};
