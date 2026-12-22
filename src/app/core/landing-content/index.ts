import { BAR } from './bar';
import { HERO } from './hero';
import { HOW_IT_WORKS } from './how-it-works';
import { LandingImage, LandingText } from './model';
import { MOODS } from './moods';
import { PROMO } from './promo';
import { REVIEWS } from './reviews';
import { SHOWCASE } from './showcase';
import { WHY_US } from './why-us';

export * from './model';

// Every landing field, for the Content section and the tests. The landing
// sections import their own file instead, keeping their copy in their own
// bundle chunk.
const SECTIONS: readonly object[] = [HERO, SHOWCASE, WHY_US, MOODS, BAR, REVIEWS, HOW_IT_WORKS, PROMO];

function fields(value: unknown): (LandingText | LandingImage)[] {
  if (Array.isArray(value)) {
    return value.flatMap(fields);
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return 'key' in value ? [value as LandingText | LandingImage] : Object.values(value).flatMap(fields);
}

const ALL = SECTIONS.flatMap(fields);

export const LANDING_TEXT: readonly LandingText[] = ALL.filter((field): field is LandingText => 'text' in field);
export const LANDING_IMAGES: readonly LandingImage[] = ALL.filter(
  (field): field is LandingImage => 'placeholder' in field,
);
