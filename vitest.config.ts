import { defineConfig } from "vitest/config";
// @ts-expect-error: a plain .mjs script, no type declarations
import { TimedSequencer } from "./scripts/test-parts.mjs";

export default defineConfig({
  test: {
    // CI's parts (--shard) take about the same time each (D194).
    sequence: { sequencer: TimedSequencer },
    projects: [
      { test: { name: "node", include: ["packages/**/src/**/*.test.ts", "scripts/test/**/*.test.ts", "apps/installer/src/**/*.test.ts", "apps/cli/src/**/*.test.ts"] } },
      "apps/worker",
    ],
  },
});
