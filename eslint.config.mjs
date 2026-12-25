import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      "**/node_modules/**",
      "**/.changeset/**",
      "**/.wrangler/**",
      "apps/accounts/src/generated/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-alert": "error",
      "no-restricted-globals": [
        "error",
        { name: "alert", message: "Use an in-app modal. Never call alert()." },
        { name: "confirm", message: "Use an in-app modal. Never call confirm()." },
        { name: "prompt", message: "Use an in-app modal. Never call prompt()." },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "window",
          property: "alert",
          message: "Use an in-app modal. Never call window.alert().",
        },
        {
          object: "window",
          property: "confirm",
          message: "Use an in-app modal. Never call window.confirm().",
        },
        {
          object: "window",
          property: "prompt",
          message: "Use an in-app modal. Never call window.prompt().",
        },
      ],
    },
  },
  {
    files: ["apps/analytics/src/**/*.{ts,tsx}", "apps/accounts/client/**/*.ts"],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },
  {
    // Past this a file holds more than one subject. Split it by subject, as src/access is.
    files: ["apps/accounts/{src,client,e2e,local}/**/*.{ts,tsx}"],
    rules: { "max-lines": ["error", 900] },
  },
  prettier,
);
