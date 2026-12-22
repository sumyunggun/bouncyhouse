import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

const netlifyTomlPath = join(import.meta.dir, '..', 'netlify.toml');

interface HeaderRule {
  for: string;
  values: Record<string, string>;
}

interface NetlifyConfig {
  headers?: HeaderRule[];
}

async function loadHeaderRules(): Promise<HeaderRule[]> {
  const config = Bun.TOML.parse(await Bun.file(netlifyTomlPath).text()) as NetlifyConfig;
  return config.headers ?? [];
}

describe('netlify.toml privacy headers for the review link page', () => {
  test('sets Referrer-Policy and X-Robots-Tag for /review/* only', async () => {
    const rules = await loadHeaderRules();

    expect(rules).toEqual([
      {
        for: '/review/*',
        values: {
          'Referrer-Policy': 'no-referrer',
          'X-Robots-Tag': 'noindex',
        },
      },
    ]);
  });
});
