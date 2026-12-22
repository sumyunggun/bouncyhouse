import { headline } from './model';

const [title, accent] = headline('What we offer', 'showcase', 'Everything for the', 'party.');

export const SHOWCASE = { headline: title, headlineAccent: accent };
