// @ts-check
const eslint = require("@eslint/js");
const tseslint = require("typescript-eslint");
const angular = require("angular-eslint");

const restrictImports = (pattern) => ({
  "no-restricted-imports": ["error", { patterns: [pattern] }],
});

const adminImports = {
  group: ["**/admin", "**/admin/**"],
  message:
    "Storefront pages must not import the staff dashboard (src/app/admin). Move shared code into src/app/core or src/app/shared.",
};

const pagesImports = {
  group: ["**/pages", "**/pages/**"],
  message:
    "Admin code must not import storefront pages (src/app/pages). Move shared code into src/app/core or src/app/shared.",
};

module.exports = tseslint.config(
  {
    files: ["**/*.ts"],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...tseslint.configs.stylistic,
    ],
  },
  {
    files: ["src/**/*.ts"],
    extends: [...angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      "@angular-eslint/directive-selector": [
        "error",
        {
          type: "attribute",
          prefix: "app",
          style: "camelCase",
        },
      ],
      "@angular-eslint/component-selector": [
        "error",
        {
          type: "element",
          prefix: "app",
          style: "kebab-case",
        },
      ],
    },
  },
  {
    files: ["src/app/admin/**/*.ts"],
    rules: restrictImports(pagesImports),
  },
  {
    files: ["src/app/pages/**/*.ts"],
    rules: restrictImports(adminImports),
  },
  {
    files: ["**/*.html"],
    extends: [
      ...angular.configs.templateRecommended,
      ...angular.configs.templateAccessibility,
    ],
    rules: {},
  }
);
