import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const SCRIPT = join(import.meta.dir, 'claims.ts');

const MAP = `
shared:
  - src/styles.css
features:
  - id: shop
    name: Shop
    routes: []
    roles: [public]
    owns: ['src/shop/**']
    tables: { read: [], written: [] }
    behaviour: [Lists items.]
    tests: []
    screenshots: []
    tickets: []
    status: live
  - id: cart
    name: Cart
    routes: []
    roles: [public]
    owns: ['src/cart/**', '!src/cart/skip.ts']
    tables: { read: [], written: [] }
    behaviour: [Holds items.]
    tests: []
    screenshots: []
    tickets: []
    status: live
  - id: other
    name: Other
    routes: []
    roles: [public]
    owns: ['src/other/**', 'src/cart/skip.ts']
    tables: { read: [], written: [] }
    behaviour: [Other.]
    tests: []
    screenshots: []
    tickets: []
    status: live
`;

let repo = '';

function git(...args: string[]): string {
  const out = Bun.spawnSync(
    ['git', '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args],
    { cwd: repo },
  );
  if (out.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${out.stderr.toString()}`);
  return out.stdout.toString();
}

function write(path: string, text: string): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

function claim(name: string, body: string): string {
  const path = `.orchestra/claims/${name}.yaml`;
  write(path, body);
  return path;
}

function run(...args: string[]): { code: number; out: string; err: string } {
  const proc = Bun.spawnSync(['bun', SCRIPT, ...args], { cwd: repo });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'claims-'));
  git('init', '-q', '-b', 'more_cowbell');
  write('docs/feature-map.yaml', MAP);
  write('.gitignore', '/.orchestra/\n');
  write('src/styles.css', 'a {}');
  write('src/shop/page.ts', '1');
  write('src/cart/cart.ts', '1');
  write('src/cart/skip.ts', '1');
  write('src/other/o.ts', '1');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('claims overlap', () => {
  test('passes for claims on different features', () => {
    const a = claim('a', 'branch: w-a\nticket: 1\nfeatures: [shop]\n');
    const b = claim('b', 'branch: w-b\nticket: 2\nfeatures: [other]\n');
    const result = run('overlap', a, b);
    expect(result.code).toBe(0);
    expect(result.out).toContain('No overlap');
  });

  test('fails when two claims share a feature, naming the paths and both claims', () => {
    const a = claim('a', 'branch: w-a\nticket: 1\nfeatures: [shop]\n');
    const b = claim('b', 'branch: w-b\nticket: 2\nfeatures: [shop, cart]\n');
    const result = run('overlap', a, b);
    expect(result.code).toBe(1);
    expect(result.err).toContain('CONFLICT src/shop/page.ts (owned by shop)');
    expect(result.err).toContain('branch w-a, ticket 1');
    expect(result.err).toContain('branch w-b, ticket 2');
    expect(result.err).not.toContain('src/cart/cart.ts');
  });

  test('fails when two claims both take a shared file through extra', () => {
    const a = claim('a', 'branch: w-a\nticket: 1\nfeatures: [shop]\nextra: [src/styles.css]\n');
    const b = claim('b', 'branch: w-b\nticket: 2\nfeatures: [other]\nextra: ["src/styles.*"]\n');
    const result = run('overlap', a, b);
    expect(result.code).toBe(1);
    expect(result.err).toContain('CONFLICT src/styles.css (shared file, the conductor must coordinate it)');
  });

  test('respects "!" exclusions when resolving a feature', () => {
    const a = claim('a', 'branch: w-a\nticket: 1\nfeatures: [cart]\n');
    const b = claim('b', 'branch: w-b\nticket: 2\nfeatures: [other]\n');
    expect(run('overlap', a, b).code).toBe(0);
  });

  test('rejects a claim that names an unknown feature', () => {
    const a = claim('a', 'branch: w-a\nticket: 1\nfeatures: [shop]\n');
    const b = claim('b', 'branch: w-b\nticket: 2\nfeatures: [nope]\n');
    const result = run('overlap', a, b);
    expect(result.code).toBe(2);
    expect(result.err).toContain('unknown feature "nope"; known ids: shop, cart, other');
  });
});

describe('claims diff', () => {
  beforeAll(() => {
    git('checkout', '-q', '-b', 'w-diff');
    write('src/shop/page.ts', '2');
    write('src/shop/new-widget.ts', 'new file inside the claim');
    write('docs/feature-map.yaml', `${MAP}\n`);
    write('src/other/o.ts', '2');
    write('src/styles.css', 'a { color: red }');
    write('src/brand-new/x.ts', 'new file outside the claim');
    git('add', '-A');
    git('commit', '-q', '-m', 'work');
    git('checkout', '-q', 'more_cowbell');
  });

  test('allows changed and new files under the claim and always allows docs', () => {
    const c = claim('d', 'branch: w-diff\nticket: 3\nfeatures: [shop, other]\nextra: [src/styles.css, "src/brand-new/**"]\n');
    const result = run('diff', c);
    expect(result.code).toBe(0);
    expect(result.out).toContain('all inside its claim');
  });

  test('fails on stray files, naming each and the feature that owns it', () => {
    const c = claim('d', 'branch: w-diff\nticket: 3\nfeatures: [shop]\n');
    const result = run('diff', c);
    expect(result.code).toBe(1);
    expect(result.err).toContain('STRAY src/other/o.ts (owned by other)');
    expect(result.err).toContain('STRAY src/styles.css (shared, the conductor must coordinate it)');
    expect(result.err).toContain('STRAY src/brand-new/x.ts (owned by no feature)');
    expect(result.err).not.toContain('src/shop/page.ts');
    expect(result.err).not.toContain('docs/feature-map.yaml');
  });

  test('allows a new file only when it falls under the claim globs', () => {
    const inside = claim('d', 'branch: w-diff\nticket: 3\nfeatures: [shop, other]\nextra: [src/styles.css]\n');
    const result = run('diff', inside);
    expect(result.code).toBe(1);
    expect(result.err).toContain('STRAY src/brand-new/x.ts');
    expect(result.err).not.toContain('STRAY src/shop/new-widget.ts');
  });

  test('takes the base from the second argument', () => {
    git('branch', 'base-2', 'w-diff');
    const c = claim('d', 'branch: w-diff\nticket: 3\nfeatures: [shop]\n');
    const result = run('diff', c, 'base-2');
    expect(result.code).toBe(0);
    expect(result.out).toContain('changed 0 file(s)');
  });

  test('reports a branch that does not exist', () => {
    const c = claim('d', 'branch: missing-branch\nticket: 3\nfeatures: [shop]\n');
    const result = run('diff', c);
    expect(result.code).toBe(2);
    expect(result.err).toContain('failed');
  });
});
