import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

// Gate A2 measurement (src/a2.measure.ts): not part of `npm test`, because it
// builds bundles of thousands of pages and takes minutes.
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: "../../wrangler.jsonc" } })],
  test: { name: "a2", include: ["src/**/*.measure.ts"], testTimeout: 900_000, hookTimeout: 120_000 },
});
