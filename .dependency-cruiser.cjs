const adminSection = "^src/app/admin/([^/]+)/";
const adminTopLevel = "^src/app/admin/[^/]+\\.ts$";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment:
        "Circular dependency. Extract the code both modules need into a third module (usually in src/app/core) and import that from both sides.",
      from: {},
      to: { circular: true },
    },
    {
      name: "admin-section-isolation",
      severity: "error",
      comment:
        "An admin section must not import another admin section (src/app/admin/data/ is the exception: any section may import it). Move the shared code into src/app/admin/data/, src/app/admin/ (top level), src/app/core or src/app/shared, then import it from there.",
      from: { path: adminSection },
      to: { path: adminSection, pathNot: ["^src/app/admin/$1/", "^src/app/admin/data/"] },
    },
    {
      name: "admin-data-imports",
      severity: "error",
      comment:
        "src/app/admin/data/ may import only src/app/core/** and itself. Pass section-specific values in as arguments, or move the shared code into src/app/core.",
      from: { path: "^src/app/admin/data/" },
      to: {
        path: "^src/app/",
        pathNot: ["^src/app/admin/data/", "^src/app/core/"],
      },
    },
    {
      name: "admin-allowed-imports",
      severity: "error",
      comment:
        "Admin sections may import only themselves, top-level files in src/app/admin/, src/app/core/** and src/app/shared/**. Move the shared code into one of those.",
      from: { path: adminSection },
      to: {
        path: "^src/app/",
        pathNot: [
          adminSection,
          adminTopLevel,
          "^src/app/admin/admin-shared\\.css$",
          "^src/app/core/",
          "^src/app/shared/",
        ],
      },
    },
    {
      name: "pages-isolation",
      severity: "error",
      comment:
        "A storefront page must not import another page or anything under src/app/admin/. Move the shared code into src/app/core or src/app/shared.",
      from: { path: "^src/app/pages/([^/]+)/" },
      to: {
        path: ["^src/app/pages/", "^src/app/admin/"],
        pathNot: "^src/app/pages/$1/",
      },
    },
    {
      name: "shared-code-no-feature-imports",
      severity: "error",
      comment:
        "src/app/core and src/app/shared must not import src/app/pages or src/app/admin. Move the code into the area that uses it, or invert the dependency by passing it in.",
      from: { path: "^src/app/(core|shared)/" },
      to: { path: "^src/app/(pages|admin)/" },
    },
    {
      name: "admin-pages-no-cross-import",
      severity: "error",
      comment:
        "src/app/admin and src/app/pages never import each other. Move the shared code into src/app/core or src/app/shared.",
      from: { path: "^src/app/(admin|pages)/" },
      to: {
        path: "^src/app/(admin|pages)/",
        pathNot: "^src/app/$1/",
      },
    },
    {
      name: "test-helpers-location",
      severity: "error",
      comment:
        "Use src/app/core/testing/fake-supabase.ts; add your table to its store and access model. Test helpers (fake-*.ts or testing/ folders) must live in src/app/core/testing/.",
      from: {},
      to: {
        path: ["(^|/)fake-[^/]*\\.ts$", "(^|/)testing/"],
        pathNot: "^src/app/core/testing/",
      },
    },
    {
      name: "no-testing-in-production",
      severity: "error",
      comment:
        "Production code must not import src/app/core/testing/. Only *.spec.ts files (and the testing folder itself) may use the fakes.",
      from: { path: "^src/", pathNot: ["\\.spec\\.ts$", "^src/app/core/testing/"] },
      to: { path: "^src/app/core/testing/" },
    },
    {
      name: "no-orphans",
      severity: "error",
      comment:
        "Module is not imported by anything. Import it from the code that needs it, or delete it.",
      from: {
        orphan: true,
        path: "^src/app/",
        pathNot: [
          "\\.spec\\.ts$",
          "\\.d\\.ts$",
          "^src/environments/",
          "^src/main\\.ts$",
          "^src/app/core/testing/",
        ],
      },
      to: {},
    },
    {
      name: "supabase-js-only-in-supabase-service",
      severity: "error",
      comment:
        "Import @supabase/supabase-js only in src/app/core/supabase.service.ts (or src/app/core/testing/). Re-export what you need from supabase.service.ts. Type-only imports are allowed elsewhere.",
      from: {
        pathNot: ["^src/app/core/supabase\\.service\\.ts$", "^src/app/core/testing/"],
      },
      to: {
        path: "^node_modules/@supabase/supabase-js",
        dependencyTypesNot: ["type-only"],
      },
    },
  ],
  options: {
    tsConfig: { fileName: "tsconfig.app.json" },
    tsPreCompilationDeps: true,
    doNotFollow: { path: "node_modules" },
    includeOnly: "^(src|supabase/functions|node_modules/@supabase/supabase-js)",
    exclude: { path: "^src/environments/" },
    moduleSystems: ["es6", "cjs"],
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
    },
  },
};
