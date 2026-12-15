import { defineConfig } from "vitest/config";

export default defineConfig({
  cacheDir: ".vitest-cache",
  test: {
    include: ["schemas/**/*.test.ts", "src/**/*.test.ts", "scripts/**/*.test.ts", "worker/tests/**/*.test.ts"],
    environment: "node",
  },
});
