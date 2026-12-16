import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type FeatureMap,
  MAP_PATH,
  gitFiles,
  isSharedFile,
  matchesPatterns,
  ownersOf,
  parseFeatureMap,
  resolvePatterns,
} from './feature-map';

// Work claims: before starting a worker the conductor writes a claim file
// (kept in .orchestra/claims/, not committed):
//   branch: more_cowbell-t35
//   ticket: 35
//   features: [storefront-products]
//   extra: [src/styles.css]
// A claim covers the files its features own (docs/feature-map.yaml) plus the
// `extra` globs. Usage, from the repository root:
//   bun scripts/claims.ts overlap <claim files...>
//   bun scripts/claims.ts diff <claim file> [base]     (base defaults to more_cowbell)

export const DEFAULT_BASE = 'more_cowbell';
// Edits under docs/ (feature map, spec, screenshots) go with every change.
export const ALWAYS_ALLOWED = ['docs/**'];

export interface Claim {
  file: string;
  branch: string;
  ticket: string;
  features: string[];
  extra: string[];
}

export function parseClaim(file: string, text: string, map: FeatureMap): Claim {
  const raw = Bun.YAML.parse(text) as Record<string, unknown> | null;
  const problems: string[] = [];
  const branch = typeof raw?.['branch'] === 'string' ? (raw['branch'] as string) : '';
  if (!branch) problems.push('`branch` is missing; set it to the worker branch name');
  const ticket = raw?.['ticket'] === undefined ? '' : String(raw['ticket']);
  if (!ticket) problems.push('`ticket` is missing; set it to the issue number');
  const features = Array.isArray(raw?.['features']) ? (raw['features'] as string[]) : [];
  const known = map.features.map((f) => f.id);
  for (const id of features) {
    if (!known.includes(id)) problems.push(`unknown feature "${id}"; known ids: ${known.join(', ')}`);
  }
  const extra = Array.isArray(raw?.['extra']) ? (raw['extra'] as string[]) : [];
  if (problems.length > 0) {
    throw new Error(`${file}: ${problems.join('; ')}.`);
  }
  return { file, branch, ticket, features, extra };
}

function featurePatternsOf(claim: Claim, map: FeatureMap): string[][] {
  const lists = map.features.filter((f) => claim.features.includes(f.id)).map((f) => f.owns);
  return [...lists, claim.extra];
}

export function inClaim(claim: Claim, map: FeatureMap, file: string): boolean {
  return featurePatternsOf(claim, map).some((patterns) => matchesPatterns(patterns, file));
}

export function claimFiles(claim: Claim, map: FeatureMap, files: string[]): Set<string> {
  const matched = new Set<string>();
  for (const patterns of featurePatternsOf(claim, map)) {
    for (const file of resolvePatterns(patterns, files)) matched.add(file);
  }
  for (const pattern of claim.extra) {
    if (!pattern.startsWith('!') && !/[*?[\]{}]/.test(pattern)) matched.add(pattern);
  }
  return matched;
}

export function findOverlaps(
  claims: Claim[],
  map: FeatureMap,
  files: string[],
): { path: string; first: Claim; second: Claim; shared: boolean }[] {
  const sets = claims.map((claim) => claimFiles(claim, map, files));
  const overlaps: { path: string; first: Claim; second: Claim; shared: boolean }[] = [];
  for (let i = 0; i < claims.length; i++) {
    for (let j = i + 1; j < claims.length; j++) {
      for (const path of [...sets[i]].sort()) {
        if (sets[j].has(path)) {
          overlaps.push({ path, first: claims[i], second: claims[j], shared: isSharedFile(map, path) });
        }
      }
    }
  }
  return overlaps;
}

export function strayFiles(
  claim: Claim,
  map: FeatureMap,
  changed: string[],
): { path: string; owners: string[]; shared: boolean }[] {
  return changed
    .filter((path) => !matchesPatterns(ALWAYS_ALLOWED, path) && !inClaim(claim, map, path))
    .map((path) => ({ path, owners: ownersOf(map, path), shared: isSharedFile(map, path) }));
}

function describeClaim(claim: Claim): string {
  return `${claim.file} (branch ${claim.branch}, ticket ${claim.ticket}, features: ${claim.features.join(', ') || 'none'})`;
}

function loadMap(root: string): FeatureMap {
  return parseFeatureMap(readFileSync(join(root, MAP_PATH), 'utf8'));
}

function loadClaim(root: string, path: string, map: FeatureMap): Claim {
  return parseClaim(path, readFileSync(join(root, path), 'utf8'), map);
}

function runOverlap(root: string, paths: string[]): number {
  if (paths.length < 2) {
    console.error('usage: bun scripts/claims.ts overlap <claim file> <claim file> [...]');
    return 2;
  }
  const map = loadMap(root);
  const claims = paths.map((path) => loadClaim(root, path, map));
  const overlaps = findOverlaps(claims, map, gitFiles(root));
  if (overlaps.length === 0) {
    console.log(`No overlap between ${claims.length} claims.`);
    return 0;
  }
  for (const { path, first, second, shared } of overlaps) {
    const owners = ownersOf(map, path);
    const label = shared ? 'shared file, the conductor must coordinate it' : `owned by ${owners.join(', ') || 'no feature'}`;
    console.error(`CONFLICT ${path} (${label})\n  claim: ${describeClaim(first)}\n  claim: ${describeClaim(second)}`);
  }
  console.error(
    `\n${overlaps.length} shared file(s). Run the claims one after the other, or remove the file from one claim's features or extra.`,
  );
  return 1;
}

function runDiff(root: string, path: string | undefined, base: string): number {
  if (!path) {
    console.error('usage: bun scripts/claims.ts diff <claim file> [base]');
    return 2;
  }
  const map = loadMap(root);
  const claim = loadClaim(root, path, map);
  const out = Bun.spawnSync(['git', 'diff', '--name-only', `${base}...${claim.branch}`], { cwd: root });
  if (out.exitCode !== 0) {
    console.error(`git diff --name-only ${base}...${claim.branch} failed: ${out.stderr.toString().trim()}`);
    return 2;
  }
  const changed = out.stdout.toString().split('\n').filter(Boolean);
  const stray = strayFiles(claim, map, changed);
  if (stray.length === 0) {
    console.log(`${claim.branch} changed ${changed.length} file(s), all inside its claim.`);
    return 0;
  }
  for (const { path: file, owners, shared } of stray) {
    const owner = shared ? 'shared, the conductor must coordinate it' : owners.length ? `owned by ${owners.join(', ')}` : 'owned by no feature';
    console.error(`STRAY ${file} (${owner})`);
  }
  console.error(
    `\n${stray.length} file(s) outside the claim of ${claim.branch}. Revert them, or ask the conductor to add the feature or a path to the claim's features or extra.`,
  );
  return 1;
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const root = process.cwd();
  try {
    if (command === 'overlap') return runOverlap(root, rest);
    if (command === 'diff') return runDiff(root, rest[0], rest[1] ?? DEFAULT_BASE);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  console.error('usage: bun scripts/claims.ts <overlap|diff> ...');
  return 2;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
