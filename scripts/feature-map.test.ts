import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  type CheckInput,
  checkFeatureMap,
  discoverRoutes,
  loadRepoInput,
  parseFeatureMap,
  renderTable,
  spliceTable,
  TABLE_END,
  TABLE_START,
} from './feature-map';

const YAML = `
shared:
  - src/styles.css
features:
  - id: shop
    name: Shop page
    routes: ['/shop']
    roles: [public]
    owns: ['src/app/shop/**']
    tables: { read: [items], written: [] }
    behaviour: [Lists items.]
    tests: [src/app/shop/shop.spec.ts]
    screenshots: []
    tickets: [1]
    status: live
  - id: admin-box
    name: Box section
    routes: ['/admin/box']
    roles: [admin]
    owns: ['src/app/admin/box/**', '!src/app/admin/box/skip.ts']
    tables: { read: [], written: [] }
    behaviour: [Shows boxes.]
    tests: []
    screenshots: []
    tickets: []
    status: planned
`;

const FILES = [
  'src/styles.css',
  'src/app/shop/shop.ts',
  'src/app/shop/shop.spec.ts',
  'src/app/admin/box/box.ts',
  'src/app/admin/box/skip.ts',
  'docs/readme.md',
];

function docFor(yaml: string): string {
  const table = renderTable(parseFeatureMap(yaml));
  return `# Map\n${TABLE_START}\n${table}\n${TABLE_END}\n`;
}

function input(overrides: Partial<CheckInput> & { yaml?: string } = {}): CheckInput {
  const yaml = overrides.yaml ?? YAML;
  return {
    map: parseFeatureMap(yaml),
    files: FILES.filter((f) => f !== 'src/app/admin/box/skip.ts').concat('src/app/admin/box/skip.ts'),
    routes: ['/admin/box', '/shop'],
    doc: docFor(yaml),
    ...overrides,
  };
}

// skip.ts is excluded from admin-box, so it needs an owner; give shop the glob.
const OWNED_YAML = YAML.replace("owns: ['src/app/shop/**']", "owns: ['src/app/shop/**', 'src/app/admin/box/skip.ts']");

describe('feature map check', () => {
  test('a consistent map has no problems', () => {
    expect(checkFeatureMap(input({ yaml: OWNED_YAML }))).toEqual([]);
  });

  test('fails when a route in the route config has no entry', () => {
    const errors = checkFeatureMap(input({ yaml: OWNED_YAML, routes: ['/admin/box', '/shop', '/gallery'] }));
    expect(errors).toEqual([
      'Route "/gallery" is in the Angular route config but no feature lists it. Add "/gallery" to the routes of the feature that owns its component in docs/feature-map.yaml, or add a new feature entry.',
    ]);
  });

  test('fails when an entry lists a route that does not exist', () => {
    const errors = checkFeatureMap(input({ yaml: OWNED_YAML, routes: ['/admin/box'] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Feature "shop" lists route "/shop", which is not in the Angular route config');
    expect(errors[0]).toContain('Remove it from "shop".routes');
  });

  test('fails when an owns glob matches no file', () => {
    const yaml = OWNED_YAML.replace("'src/app/shop/**'", "'src/app/shop/**', 'src/app/nothing/**'");
    const errors = checkFeatureMap(input({ yaml }));
    expect(errors).toEqual([
      'Feature "shop" owns "src/app/nothing/**", which matches no tracked file. Remove or correct that glob in "shop".owns in docs/feature-map.yaml (files must be committed to count).',
    ]);
  });

  test('fails when a tracked file under an owned root has no owner', () => {
    const errors = checkFeatureMap(input({ yaml: OWNED_YAML, files: [...FILES, 'scripts/new-tool.ts'] }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('File "scripts/new-tool.ts" is owned by no feature');
    expect(errors[0]).toContain('or list it under shared');
  });

  test('does not require owners for files outside the owned roots or in shared', () => {
    const errors = checkFeatureMap(input({ yaml: OWNED_YAML, files: [...FILES, 'README.md', 'docs/x.md'] }));
    expect(errors).toEqual([]);
  });

  test('fails when a file is owned by two features', () => {
    const yaml = OWNED_YAML.replace("owns: ['src/app/shop/**',", "owns: ['src/app/shop/**', 'src/app/admin/box/box.ts',");
    const errors = checkFeatureMap(input({ yaml }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('File "src/app/admin/box/box.ts" is owned by "shop" and "admin-box"');
    expect(errors[0]).toContain('Narrow the owns globs');
  });

  test('fails when a file is both shared and owned', () => {
    const yaml = OWNED_YAML.replace("owns: ['src/app/shop/**',", "owns: ['src/app/shop/**', 'src/styles.css',");
    const errors = checkFeatureMap(input({ yaml }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('File "src/styles.css" is listed under shared and owned by "shop"');
  });

  test('fails when a tests file does not exist', () => {
    const yaml = OWNED_YAML.replace('tests: [src/app/shop/shop.spec.ts]', 'tests: [src/app/shop/gone.spec.ts]');
    const errors = checkFeatureMap(input({ yaml }));
    expect(errors).toEqual([
      'Feature "shop" lists test "src/app/shop/gone.spec.ts", which is not a tracked file. Fix the path in "shop".tests in docs/feature-map.yaml.',
    ]);
  });

  test('fails when the generated table in feature-map.md is stale', () => {
    const stale = docFor(OWNED_YAML).replace('| `shop` |', '| `old-shop` |');
    const errors = checkFeatureMap(input({ yaml: OWNED_YAML, doc: stale }));
    expect(errors).toEqual([
      'The feature table in docs/feature-map.md is stale. Regenerate it with: bun scripts/feature-map.ts write',
    ]);
  });

  test('fails when feature-map.md has no table markers', () => {
    const errors = checkFeatureMap(input({ yaml: OWNED_YAML, doc: '# Map\n' }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('has no <!-- feature-table:start -->');
  });

  test('rejects a bad id, status and role', () => {
    const yaml = OWNED_YAML.replace('id: shop', 'id: Shop_Page').replace('status: live', 'status: done').replace('roles: [public]', 'roles: [owner]');
    const errors = checkFeatureMap(input({ yaml }));
    expect(errors.some((e) => e.includes('"Shop_Page" is not kebab-case'))).toBe(true);
    expect(errors.some((e) => e.includes('status "done"'))).toBe(true);
    expect(errors.some((e) => e.includes('unknown role "owner"'))).toBe(true);
  });
});

describe('table rendering', () => {
  test('renders id, routes, roles and status', () => {
    expect(renderTable(parseFeatureMap(YAML))).toBe(
      [
        '| id | routes | roles | status |',
        '| --- | --- | --- | --- |',
        '| `shop` | `/shop` | public | live |',
        '| `admin-box` | `/admin/box` | admin | planned |',
      ].join('\n'),
    );
  });

  test('splices between the markers and leaves the rest alone', () => {
    const doc = `before\n${TABLE_START}\nold\n${TABLE_END}\nafter\n`;
    expect(spliceTable(doc, 'new')).toBe(`before\n${TABLE_START}\nnew\n${TABLE_END}\nafter\n`);
    expect(spliceTable('no markers', 'new')).toBeNull();
  });
});

describe('route discovery', () => {
  test('reads storefront, admin and section routes', () => {
    const app = `export const routes = [
      // { path: 'commented', component: X },
      { path: '', component: A },
      { path: 'products', component: B },
      { path: 'admin', loadChildren: () => import('./admin/admin.routes') },
    ];`;
    const admin = `[{ path: 'sign-in' }, { path: '', children: [{ path: '' }, { path: section.path }] }]`;
    const sections = `[{ path: 'bookings', label: 'B' }, { path: 'staff', label: 'S' }]`;
    expect(discoverRoutes(app, admin, sections)).toEqual([
      '/',
      '/admin',
      '/admin/bookings',
      '/admin/sign-in',
      '/admin/staff',
      '/products',
    ]);
  });
});

describe('the real feature map', () => {
  test('is consistent with this repository', () => {
    expect(checkFeatureMap(loadRepoInput(join(import.meta.dir, '..')))).toEqual([]);
  });
});
