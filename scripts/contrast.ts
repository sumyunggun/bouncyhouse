// WCAG 2.x contrast helpers for the colour tokens in src/styles.css.
// https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio

/** Minimum contrast for normal-size text (WCAG 2.2 SC 1.4.3, level AA). */
export const AA_NORMAL_TEXT = 4.5;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) throw new Error(`Expected a #rrggbb colour, got "${hex}"`);
  const n = parseInt(match[1], 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 0xff) + 0.0722 * channel(n & 0xff);
}

/** Contrast ratio between two #rrggbb colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Every `--name: #rrggbb;` declaration in a stylesheet, keyed by name. */
export function readColorTokens(css: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const [, name, hex] of css.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)) {
    tokens.set(name, hex.toLowerCase());
  }
  return tokens;
}

export interface TokenColorRule {
  selector: string;
  background: string;
  color: string;
}

/**
 * Rules that set both `background` and `color` to colour tokens, i.e. a
 * text colour paired with the fill it sits on.
 */
export function tokenColorRules(css: string): TokenColorRule[] {
  const rules: TokenColorRule[] = [];
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const background = /(?:^|;)\s*background(?:-color)?\s*:\s*var\((--[\w-]+)\)\s*(?:;|$)/.exec(body)?.[1];
    const color = /(?:^|;)\s*color\s*:\s*var\((--[\w-]+)\)\s*(?:;|$)/.exec(body)?.[1];
    if (background && color) rules.push({ selector: selector.trim(), background, color });
  }
  return rules;
}

/** Rules whose text colour is the given token. */
export function rulesWithTextColor(css: string, token: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors: string[] = [];
  for (const [, selector, body] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (new RegExp(`(?:^|;)\\s*color\\s*:\\s*var\\(${token}\\)`).test(body)) selectors.push(selector.trim());
  }
  return selectors;
}
