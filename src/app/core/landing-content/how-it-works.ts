import { headline, items } from './model';

const [title, accent] = headline('How it works', 'how', 'See it. Book it.', 'Party.');

export const HOW_IT_WORKS = {
  headline: title,
  headlineAccent: accent,
  steps: items('How it works', 'how.step', 'Step', ['title', 'text'], [
    ['Browse', 'See what we offer in the catalog.'],
    ['Request', 'Send your name, contact details, date and delivery zone.'],
    ['We confirm', 'We confirm the details with you, including availability and delivery.'],
    ['Delivery', 'We deliver to your event.'],
    ['Party', 'Enjoy the day.'],
  ]),
};
