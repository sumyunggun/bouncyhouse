import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Glob } from 'bun';
import { AA_NORMAL_TEXT, contrastRatio, readColorTokens, rulesWithTextColor, tokenColorRules } from './contrast';

const root = join(import.meta.dir, '..');
const tokens = readColorTokens(readFileSync(join(root, 'src/styles.css'), 'utf8'));

function token(name: string): string {
  const hex = tokens.get(name);
  if (!hex) throw new Error(`${name} is not a #rrggbb token in src/styles.css`);
  return hex;
}

// Storefront stylesheets (global tokens, public pages, shared components) and the admin area.
const checkedCss = [
  'src/styles.css',
  'src/app/pages/**/*.css',
  'src/app/shared/**/*.css',
  'src/app/admin/**/*.css',
].flatMap((pattern) => (pattern.includes('*') ? [...new Glob(pattern).scanSync({ cwd: root })] : [pattern]));

describe('contrastRatio', () => {
  test('is 21 for black on white and 1 for a colour on itself', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#df678c', '#df678c')).toBe(1);
  });

  test('does not depend on argument order', () => {
    expect(contrastRatio('#ffffff', '#3d155f')).toBe(contrastRatio('#3d155f', '#ffffff'));
  });

  test('rejects colours that are not #rrggbb', () => {
    expect(() => contrastRatio('#fff', '#000000')).toThrow();
  });
});

describe('token pairs used by buttons and links', () => {
  const pairs: [text: string, background: string, use: string][] = [
    ['--surface-200', '--brand-pink-deep', 'primary pill label'],
    ['--surface-200', '--brand-purple', 'primary pill hover/active label'],
    ['--brand-pink-deep', '--surface-200', 'pink label or price on white'],
    ['--brand-pink-deep', '--surface-100', 'pink link or error on the page background'],
    ['--brand-pink-deep', '--surface-pink-tint', 'pink text on the pink tint'],
    ['--brand-purple', '--surface-pink-tint', 'active nav pill'],
    ['--ink', '--surface-200', 'nav link'],
    ['--surface-200', '--brand-purple', 'hero copy and promo block body text'],
    ['--brand-pink-soft', '--brand-purple', 'italic accent word on the hero and promo block'],
    ['--ink-black', '--brand-pink', 'featured card, tags, sticker and soft pill on brand pink'],
    ['--ink-black', '--surface-lavender', 'features panel and Reviews block text'],
    ['--ink-black', '--surface-100', 'section text on the page background'],
    ['--ink-black', '--surface-200', 'card text and pill arrow badge on white'],
    ['--ink-black', '--surface-pink-tint', 'text on the pink tint'],
    ['--surface-200', '--ink-black', 'marquee and footer text'],
    ['--brand-pink-soft', '--ink-black', 'footer wordmark and link headings'],
    ['--brand-purple', '--surface-lavender', 'purple text on the lavender block'],
    ['--ink-black', '--brand-pink-soft', 'soft pill hover label'],
  ];

  for (const [text, background, use] of pairs) {
    test(`${text} on ${background} (${use}) meets AA for normal text`, () => {
      expect(contrastRatio(token(text), token(background))).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    });
  }
});

describe('storefront and admin stylesheets', () => {
  test('are found', () => {
    expect(checkedCss).toContain('src/app/shared/site-nav/site-nav.component.css');
    expect(checkedCss).toContain('src/app/admin/admin-shell/admin-shell.component.css');
  });

  for (const file of checkedCss) {
    const css = readFileSync(join(root, file), 'utf8');

    test(`${file}: every token text-on-fill pair meets AA for normal text`, () => {
      const failing = tokenColorRules(css)
        .map((rule) => ({ ...rule, ratio: contrastRatio(token(rule.color), token(rule.background)) }))
        .filter((rule) => rule.ratio < AA_NORMAL_TEXT)
        .map((rule) => `${rule.selector}: ${rule.color} on ${rule.background} is ${rule.ratio.toFixed(2)}:1`);
      expect(failing).toEqual([]);
    });

    test(`${file}: never uses --brand-pink as a text colour`, () => {
      expect(rulesWithTextColor(css, '--brand-pink')).toEqual([]);
    });
  }
});
