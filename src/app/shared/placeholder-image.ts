// Local placeholder illustrations (public/placeholders/) until real photos
// exist. Catalog Items map by name; any name without its own drawing gets
// the generic one.
const ITEM_DRAWINGS = new Set([
  'jumping-castle',
  'mobile-fridge',
  'cabana-tent',
  'generator',
  'stretch-tent',
  'tables-chairs',
  'themed-decorations',
  'bar-service',
]);

export function placeholderSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function placeholderImageFor(itemName: string): string {
  const slug = placeholderSlug(itemName);
  return `placeholders/${ITEM_DRAWINGS.has(slug) ? slug : 'generic'}.svg`;
}
