import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "node", include: ["packages/**/src/**/*.test.ts", "scripts/test/**/*.test.ts", "apps/installer/src/**/*.test.ts", "apps/cli/src/**/*.test.ts"] } },
      "apps/worker",
    ],
  },
});
