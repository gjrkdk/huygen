import { defineConfig } from "vitest/config";

const migrationsRunOnAnEmbeddedPostgresStartedPerFile = 60_000;

export default defineConfig({
  test: {
    testTimeout: migrationsRunOnAnEmbeddedPostgresStartedPerFile,
    hookTimeout: migrationsRunOnAnEmbeddedPostgresStartedPerFile,
  },
});
