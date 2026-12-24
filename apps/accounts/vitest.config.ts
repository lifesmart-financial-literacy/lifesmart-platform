import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // Password hashing is slow on purpose, and shards share the CPU.
    testTimeout: 20_000,
    // Request logs only for tests that fail.
    silent: "passed-only",
  },
});
