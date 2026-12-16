import { placeholderImageFor, placeholderSlug } from './placeholder-image';

describe('placeholderImageFor', () => {
  it('maps each seeded Catalog Item name to its own drawing', () => {
    expect(placeholderImageFor('Jumping Castle')).toBe('placeholders/jumping-castle.svg');
    expect(placeholderImageFor('Tables & Chairs')).toBe('placeholders/tables-chairs.svg');
    expect(placeholderImageFor('Bar Service')).toBe('placeholders/bar-service.svg');
    expect(placeholderImageFor('Themed Decorations')).toBe('placeholders/themed-decorations.svg');
  });

  it('ignores case and surrounding punctuation', () => {
    expect(placeholderImageFor('  mobile FRIDGE! ')).toBe('placeholders/mobile-fridge.svg');
  });

  it('falls back to the generic drawing for unknown names', () => {
    expect(placeholderImageFor('Popcorn Machine')).toBe('placeholders/generic.svg');
    expect(placeholderImageFor('')).toBe('placeholders/generic.svg');
  });

  it('slugs names to lowercase words joined by hyphens', () => {
    expect(placeholderSlug('Tables & Chairs')).toBe('tables-chairs');
  });
});
