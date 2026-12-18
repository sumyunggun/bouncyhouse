import { Glob } from 'bun';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Feature map (docs/feature-map.yaml): one entry per feature, saying where it
// lives, who can use it and what proves it works. This module reads the map,
// checks it against the repository and renders the table in
// docs/feature-map.md. Usage, from the repository root:
//   bun scripts/feature-map.ts check   fail on any drift
//   bun scripts/feature-map.ts write   regenerate the table in docs/feature-map.md

export const MAP_PATH = 'docs/feature-map.yaml';
export const DOC_PATH = 'docs/feature-map.md';
export const TABLE_START = '<!-- feature-table:start -->';
export const TABLE_END = '<!-- feature-table:end -->';
export const OWNED_ROOTS = ['src/', 'db/', 'drizzle/', 'tests/', 'scripts/'];
export const ROLES = ['public', 'admin', 'content_writer', 'accounting'];
export const STATUSES = ['live', 'in-progress', 'planned'];

export interface Feature {
  id: string;
  name: string;
  routes: string[];
  roles: string[];
  owns: string[];
  tables: { read: string[]; written: string[] };
  behaviour: string[];
  tests: string[];
  screenshots: string[];
  tickets: number[];
  status: string;
}

export interface FeatureMap {
  shared: string[];
  features: Feature[];
}

const asList = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

export function parseFeatureMap(text: string): FeatureMap {
  const raw = Bun.YAML.parse(text) as Record<string, unknown> | null;
  const features = asList<Record<string, unknown>>(raw?.['features']).map((entry) => {
    const tables = (entry['tables'] ?? {}) as Record<string, unknown>;
    return {
      id: String(entry['id'] ?? ''),
      name: String(entry['name'] ?? ''),
      routes: asList<string>(entry['routes']),
      roles: asList<string>(entry['roles']),
      owns: asList<string>(entry['owns']),
      tables: { read: asList<string>(tables['read']), written: asList<string>(tables['written']) },
      behaviour: asList<string>(entry['behaviour']),
      tests: asList<string>(entry['tests']),
      screenshots: asList<string>(entry['screenshots']),
      tickets: asList<number>(entry['tickets']),
      status: String(entry['status'] ?? ''),
    };
  });
  return { shared: asList<string>(raw?.['shared']), features };
}

// A pattern list is positive globs minus any `!`-prefixed ones.
export function matchesPatterns(patterns: readonly string[], file: string): boolean {
  const included = patterns.some((p) => !p.startsWith('!') && new Glob(p).match(file));
  const excluded = patterns.some((p) => p.startsWith('!') && new Glob(p.slice(1)).match(file));
  return included && !excluded;
}

export function resolvePatterns(patterns: readonly string[], files: readonly string[]): string[] {
  return files.filter((file) => matchesPatterns(patterns, file));
}

export function ownersOf(map: FeatureMap, file: string): string[] {
  return map.features.filter((f) => matchesPatterns(f.owns, file)).map((f) => f.id);
}

export function isSharedFile(map: FeatureMap, file: string): boolean {
  return matchesPatterns(map.shared, file);
}

export function gitFiles(cwd: string): string[] {
  const out = Bun.spawnSync(['git', 'ls-files'], { cwd });
  if (out.exitCode !== 0) {
    throw new Error(`git ls-files failed in ${cwd}: ${out.stderr.toString().trim()}`);
  }
  return out.stdout.toString().split('\n').filter(Boolean);
}

function stripLineComments(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
}

function literalPaths(source: string): string[] {
  return [...stripLineComments(source).matchAll(/\bpath:\s*'([^']*)'/g)].map((m) => m[1]);
}

// Routes the Angular router serves, read from the route files without
// running Angular: literal `path: '...'` entries in app.routes.ts, the
// lazy-loaded admin area's literal paths in admin.routes.ts, and the section
// paths in admin-sections.ts (which admin.routes.ts turns into routes).
export function discoverRoutes(appRoutes: string, adminRoutes: string, adminSections: string): string[] {
  const routes = new Set<string>();
  for (const path of literalPaths(appRoutes)) {
    if (path === 'admin') continue;
    routes.add(path === '' ? '/' : `/${path}`);
  }
  routes.add('/admin');
  for (const path of [...literalPaths(adminRoutes), ...literalPaths(adminSections)]) {
    if (path !== '') routes.add(`/admin/${path}`);
  }
  return [...routes].sort();
}

export function renderTable(map: FeatureMap): string {
  const cell = (values: string[]) => (values.length ? values.map((v) => `\`${v}\``).join(', ') : '-');
  const rows = map.features.map(
    (f) => `| \`${f.id}\` | ${cell(f.routes)} | ${f.roles.join(', ')} | ${f.status} |`,
  );
  return ['| id | routes | roles | status |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

export function spliceTable(doc: string, table: string): string | null {
  const start = doc.indexOf(TABLE_START);
  const end = doc.indexOf(TABLE_END);
  if (start === -1 || end === -1 || end < start) return null;
  return `${doc.slice(0, start + TABLE_START.length)}\n${table}\n${doc.slice(end)}`;
}

export interface CheckInput {
  map: FeatureMap;
  files: string[];
  routes: string[];
  doc: string;
}

export function checkFeatureMap({ map, files, routes, doc }: CheckInput): string[] {
  const errors: string[] = [];
  const fileSet = new Set(files);
  const ids = new Set<string>();

  for (const f of map.features) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.id)) {
      errors.push(`Feature id "${f.id}" is not kebab-case. Rename it in ${MAP_PATH} (for example "admin-bookings").`);
    }
    if (ids.has(f.id)) {
      errors.push(`Feature id "${f.id}" appears twice. Give each feature in ${MAP_PATH} its own id.`);
    }
    ids.add(f.id);
    if (!STATUSES.includes(f.status)) {
      errors.push(`Feature "${f.id}" has status "${f.status}". Set it to one of: ${STATUSES.join(', ')}.`);
    }
    for (const role of f.roles) {
      if (!ROLES.includes(role)) {
        errors.push(`Feature "${f.id}" lists unknown role "${role}". Use one of: ${ROLES.join(', ')}.`);
      }
    }
  }

  const routeOwners = new Map<string, string[]>();
  for (const f of map.features) {
    for (const route of f.routes) {
      routeOwners.set(route, [...(routeOwners.get(route) ?? []), f.id]);
      if (!routes.includes(route)) {
        errors.push(
          `Feature "${f.id}" lists route "${route}", which is not in the Angular route config (${routes.join(', ')}). ` +
            `Remove it from "${f.id}".routes in ${MAP_PATH}, or fix the path.`,
        );
      }
    }
  }
  for (const route of routes) {
    if (!routeOwners.has(route)) {
      errors.push(
        `Route "${route}" is in the Angular route config but no feature lists it. ` +
          `Add "${route}" to the routes of the feature that owns its component in ${MAP_PATH}, or add a new feature entry.`,
      );
    }
  }

  const positive = (patterns: string[]) => patterns.filter((p) => !p.startsWith('!'));
  for (const f of map.features) {
    for (const pattern of positive(f.owns)) {
      if (resolvePatterns([pattern], files).length === 0) {
        errors.push(
          `Feature "${f.id}" owns "${pattern}", which matches no tracked file. ` +
            `Remove or correct that glob in "${f.id}".owns in ${MAP_PATH} (files must be committed to count).`,
        );
      }
    }
  }
  for (const pattern of positive(map.shared)) {
    if (resolvePatterns([pattern], files).length === 0) {
      errors.push(`shared lists "${pattern}", which matches no tracked file. Remove or correct it under shared in ${MAP_PATH}.`);
    }
  }

  for (const file of files) {
    if (!OWNED_ROOTS.some((root) => file.startsWith(root))) continue;
    const owners = ownersOf(map, file);
    const shared = isSharedFile(map, file);
    if (owners.length === 0 && !shared) {
      errors.push(
        `File "${file}" is owned by no feature. Add a glob that covers it to the owns list of the feature it belongs to in ${MAP_PATH}, ` +
          `or list it under shared if the conductor must coordinate changes to it.`,
      );
    } else if (owners.length > 1) {
      errors.push(
        `File "${file}" is owned by ${owners.map((o) => `"${o}"`).join(' and ')}. ` +
          `Narrow the owns globs in ${MAP_PATH} (or add a "!" exclusion) so exactly one feature owns it.`,
      );
    } else if (owners.length === 1 && shared) {
      errors.push(
        `File "${file}" is listed under shared and owned by "${owners[0]}". Remove it from one of them in ${MAP_PATH}.`,
      );
    }
  }

  for (const f of map.features) {
    for (const test of f.tests) {
      if (!fileSet.has(test)) {
        errors.push(`Feature "${f.id}" lists test "${test}", which is not a tracked file. Fix the path in "${f.id}".tests in ${MAP_PATH}.`);
      }
    }
    for (const shot of f.screenshots) {
      if (!fileSet.has(shot)) {
        errors.push(`Feature "${f.id}" lists screenshot "${shot}", which is not a tracked file. Fix the path in "${f.id}".screenshots in ${MAP_PATH}.`);
      }
    }
  }

  const expected = spliceTable(doc, renderTable(map));
  if (expected === null) {
    errors.push(`${DOC_PATH} has no ${TABLE_START} ... ${TABLE_END} block. Add the two markers where the table belongs, then run: bun scripts/feature-map.ts write`);
  } else if (expected !== doc) {
    errors.push(`The feature table in ${DOC_PATH} is stale. Regenerate it with: bun scripts/feature-map.ts write`);
  }

  return errors;
}

export function loadRepoInput(root: string): CheckInput {
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  return {
    map: parseFeatureMap(read(MAP_PATH)),
    files: gitFiles(root),
    routes: discoverRoutes(
      read('src/app/app.routes.ts'),
      read('src/app/admin/admin.routes.ts'),
      read('src/app/admin/admin-sections.ts'),
    ),
    doc: existsSync(join(root, DOC_PATH)) ? read(DOC_PATH) : '',
  };
}

function main(argv: string[]): number {
  const command = argv[0];
  const root = process.cwd();
  if (command === 'check') {
    const errors = checkFeatureMap(loadRepoInput(root));
    if (errors.length === 0) {
      console.log('Feature map is consistent with the repository.');
      return 0;
    }
    console.error(errors.map((e) => `- ${e}`).join('\n'));
    console.error(`\n${errors.length} problem(s) in ${MAP_PATH}.`);
    return 1;
  }
  if (command === 'write') {
    const input = loadRepoInput(root);
    const next = spliceTable(input.doc, renderTable(input.map));
    if (next === null) {
      console.error(`${DOC_PATH} has no ${TABLE_START} ... ${TABLE_END} block.`);
      return 1;
    }
    writeFileSync(join(root, DOC_PATH), next);
    console.log(`Wrote the feature table to ${DOC_PATH}.`);
    return 0;
  }
  console.error('usage: bun scripts/feature-map.ts <check|write>');
  return 2;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
