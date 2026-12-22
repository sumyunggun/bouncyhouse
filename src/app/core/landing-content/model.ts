// The landing page's editable copy and pictures (issue #39). Each section's
// file in this folder lists its fields: a text field is one `content` row,
// keyed by its section_key, whose `text` is the copy the page shows when
// that row is missing, inactive or blank, and is the value
// drizzle/0022_landing_content.sql seeds, so the page reads the same before
// anyone edits it. A picture field's row names an object in the
// landing-images Storage bucket; `placeholder` is the bundled picture shown
// until one is uploaded. One file per section keeps each section's copy in
// the same bundle chunk as the section. Free of Angular imports, so
// tests/rls can check the seeded rows against it.

export const LANDING_SECTIONS = [
  'Hero',
  'What we offer',
  'Why us',
  'Your event',
  'The bar',
  'Reviews',
  'How it works',
  'Promo',
] as const;

export type LandingSection = (typeof LANDING_SECTIONS)[number];

export interface LandingText {
  key: string;
  section: LandingSection;
  label: string;
  text: string;
  // Edited in a multi-line field; the page keeps its line breaks.
  multiline: boolean;
}

export interface LandingImage {
  key: string;
  section: LandingSection;
  label: string;
  placeholder: string;
}

export function landingText(
  section: LandingSection,
  key: string,
  label: string,
  text: string,
  multiline = false,
): LandingText {
  return { key, section, label, text, multiline };
}

export function landingImage(section: LandingSection, key: string, label: string, placeholder: string): LandingImage {
  return { key: `${key}.image`, section, label, placeholder };
}

// The two parts of a section headline: plain, then the italic accent.
export function headline(section: LandingSection, prefix: string, text: string, accent: string): LandingText[] {
  return [
    landingText(section, `${prefix}.headline`, 'Headline', text),
    landingText(section, `${prefix}.headline_accent`, 'Headline accent (italic)', accent),
  ];
}

// Numbered items of a list, each a title and a text.
export function items(
  section: LandingSection,
  prefix: string,
  noun: string,
  parts: readonly [string, string],
  entries: readonly (readonly [string, string])[],
): { title: LandingText; text: LandingText }[] {
  const [first, second] = parts;
  return entries.map(([title, text], i) => ({
    title: landingText(section, `${prefix}_${i + 1}.${first}`, `${noun} ${i + 1} ${first === 'title' ? 'title' : 'name'}`, title),
    text: landingText(section, `${prefix}_${i + 1}.${second}`, `${noun} ${i + 1} text`, text),
  }));
}

export const LANDING_IMAGES_BUCKET = 'landing-images';

// The upload limits the bucket enforces (drizzle/0022_landing_content.sql).
export const LANDING_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const LANDING_IMAGE_TYPES: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

// Longest value a content row may hold (content_value_length).
export const LANDING_TEXT_MAX_LENGTH = 2000;
