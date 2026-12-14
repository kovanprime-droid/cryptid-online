import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["packages/engine/src/**", "packages/server/src/**"],
      reporter: ["text", "text-summary", "html", "json-summary"],
      reportsDirectory: "coverage",
    },
  },
});
