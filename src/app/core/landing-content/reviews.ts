import { headline } from './model';

const [title, accent] = headline('Reviews', 'reviews', 'Kind words from', 'real parties.');

export const REVIEWS = { headline: title, headlineAccent: accent };
