import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./test/temporary-database.ts"],
    testTimeout: 20_000,
  },
});
