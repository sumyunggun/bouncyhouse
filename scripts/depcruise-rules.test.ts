import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { cruise } from 'dependency-cruiser';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const repoRoot = resolve(import.meta.dir, '..');
const config = createRequire(import.meta.url)(join(repoRoot, '.dependency-cruiser.cjs'));

type Files = Record<string, string>;

async function violationsFor(baseDir: string): Promise<string[]> {
  const result = await cruise(['src'], {
    ...config.options,
    tsConfig: undefined,
    preserveSymlinks: true,
    ruleSet: { forbidden: config.forbidden },
    validate: true,
    baseDir,
  });
  const output = result.output as {
    summary: { violations: { rule: { name: string } }[] };
  };
  return output.summary.violations.map((v) => v.rule.name);
}

describe('dependency-cruiser rules', () => {
  let sandboxRoot: string;
  let counter = 0;

  beforeAll(() => {
    sandboxRoot = mkdtempSync(join(tmpdir(), 'depcruise-'));
  });

  afterAll(() => {
    rmSync(sandboxRoot, { recursive: true, force: true });
  });

  function sandbox(files: Files): string {
    const dir = join(sandboxRoot, `case-${counter++}`);
    mkdirSync(dir, { recursive: true });
    symlinkSync(join(repoRoot, 'node_modules'), join(dir, 'node_modules'));
    for (const [path, content] of Object.entries(files)) {
      const full = join(dir, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    return dir;
  }

  const entry = (...targets: string[]): Files => ({
    'src/main.ts': targets.map((t) => `import '${t}';`).join('\n'),
  });

  const cases: { rule: string; files: Files }[] = [
    {
      rule: 'no-circular',
      files: {
        ...entry('./app/core/a'),
        'src/app/core/a.ts': "import './b'; export const a = 1;",
        'src/app/core/b.ts': "import './a'; export const b = 1;",
      },
    },
    {
      rule: 'admin-section-isolation',
      files: {
        ...entry('./app/admin/one/one'),
        'src/app/admin/one/one.ts': "import '../two/two'; export const one = 1;",
        'src/app/admin/two/two.ts': 'export const two = 2;',
      },
    },
    {
      rule: 'admin-section-isolation',
      files: {
        ...entry('./app/admin/data/d'),
        'src/app/admin/data/d.ts': "import '../one/one'; export const d = 1;",
        'src/app/admin/one/one.ts': 'export const one = 1;',
      },
    },
    {
      rule: 'admin-data-imports',
      files: {
        ...entry('./app/admin/data/d'),
        'src/app/admin/data/d.ts': "import '../admin-shared'; export const d = 1;",
        'src/app/admin/admin-shared.ts': 'export const shared = 1;',
      },
    },
    {
      rule: 'pages-isolation',
      files: {
        ...entry('./app/pages/one/one'),
        'src/app/pages/one/one.ts': "import '../../admin/data/d'; export const one = 1;",
        'src/app/admin/data/d.ts': 'export const d = 1;',
      },
    },
    {
      rule: 'shared-code-no-feature-imports',
      files: {
        ...entry('./app/core/a'),
        'src/app/core/a.ts': "import '../admin/data/d'; export const a = 1;",
        'src/app/admin/data/d.ts': 'export const d = 1;',
      },
    },
    {
      rule: 'admin-allowed-imports',
      files: {
        ...entry('./app/admin/one/one'),
        'src/app/admin/one/one.ts': "import '../../app.routes'; export const one = 1;",
        'src/app/app.routes.ts': 'export const routes = [];',
      },
    },
    {
      rule: 'pages-isolation',
      files: {
        ...entry('./app/pages/one/one'),
        'src/app/pages/one/one.ts': "import '../two/two'; export const one = 1;",
        'src/app/pages/two/two.ts': 'export const two = 2;',
      },
    },
    {
      rule: 'pages-isolation',
      files: {
        ...entry('./app/pages/one/one'),
        'src/app/pages/one/one.ts': "import '../../admin/admin.routes'; export const one = 1;",
        'src/app/admin/admin.routes.ts': 'export const routes = [];',
      },
    },
    {
      rule: 'shared-code-no-feature-imports',
      files: {
        ...entry('./app/core/a'),
        'src/app/core/a.ts': "import '../pages/one/one'; export const a = 1;",
        'src/app/pages/one/one.ts': 'export const one = 1;',
      },
    },
    {
      rule: 'shared-code-no-feature-imports',
      files: {
        ...entry('./app/shared/a'),
        'src/app/shared/a.ts': "import '../admin/admin.routes'; export const a = 1;",
        'src/app/admin/admin.routes.ts': 'export const routes = [];',
      },
    },
    {
      rule: 'admin-pages-no-cross-import',
      files: {
        ...entry('./app/admin/admin.routes'),
        'src/app/admin/admin.routes.ts': "import '../pages/one/one'; export const routes = [];",
        'src/app/pages/one/one.ts': 'export const one = 1;',
      },
    },
    {
      rule: 'test-helpers-location',
      files: {
        ...entry('./app/core/a'),
        'src/app/core/a.ts': "import './fake-thing'; export const a = 1;",
        'src/app/core/fake-thing.ts': 'export const fake = 1;',
      },
    },
    {
      rule: 'test-helpers-location',
      files: {
        ...entry('./app/shared/a'),
        'src/app/shared/a.ts': "import './testing/helper'; export const a = 1;",
        'src/app/shared/testing/helper.ts': 'export const helper = 1;',
      },
    },
    {
      rule: 'no-testing-in-production',
      files: {
        ...entry('./app/core/a'),
        'src/app/core/a.ts': "import './testing/fake-supabase'; export const a = 1;",
        'src/app/core/testing/fake-supabase.ts': 'export const fake = 1;',
      },
    },
    {
      rule: 'no-orphans',
      files: {
        ...entry('./app/core/a'),
        'src/app/core/a.ts': 'export const a = 1;',
        'src/app/core/unused.ts': 'export const unused = 1;',
      },
    },
    {
      rule: 'supabase-js-only-in-supabase-service',
      files: {
        ...entry('./app/core/a'),
        'src/app/core/a.ts':
          "import { createClient } from '@supabase/supabase-js'; export const a = createClient;",
      },
    },
  ];

  for (const { rule, files } of cases) {
    it(`reports ${rule}`, async () => {
      const violations = await violationsFor(sandbox(files));
      expect(violations).toContain(rule);
    });
  }

  it('allows type-only supabase-js imports outside supabase.service.ts', async () => {
    const violations = await violationsFor(
      sandbox({
        ...entry('./app/core/a'),
        'src/app/core/a.ts':
          "import type { SupabaseClient } from '@supabase/supabase-js'; export type A = SupabaseClient;",
      }),
    );
    expect(violations).not.toContain('supabase-js-only-in-supabase-service');
  });

  it('accepts a layout that follows every rule', async () => {
    const violations = await violationsFor(
      sandbox({
        ...entry('./app/admin/admin.routes', './app/pages/one/one'),
        'src/app/admin/admin.routes.ts': "import './one/one'; export const routes = [];",
        'src/app/admin/one/one.ts':
          "import '../../core/a'; import '../admin-shared'; import '../data/d'; export const one = 1;",
        'src/app/admin/data/d.ts': "import '../../core/a'; export const d = 1;",
        'src/app/admin/admin-shared.ts': 'export const shared = 1;',
        'src/app/pages/one/one.ts': "import '../../shared/s'; export const one = 1;",
        'src/app/core/a.ts': 'export const a = 1;',
        'src/app/shared/s.ts': "import '../core/a'; export const s = 1;",
      }),
    );
    expect(violations).toEqual([]);
  });

  it('passes on the real src/', async () => {
    const result = await cruise(['src'], {
      ...config.options,
      ruleSet: { forbidden: config.forbidden },
      validate: true,
      baseDir: repoRoot,
    });
    const output = result.output as {
      summary: { violations: { rule: { name: string }; from: string; to: string }[] };
    };
    expect(output.summary.violations).toEqual([]);
  });
});
