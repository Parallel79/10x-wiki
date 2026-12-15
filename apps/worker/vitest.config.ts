import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

// Runs inside workerd with a local OAUTH_KV, so the real OAuth library is
// exercised end to end. The identity provider is a fake (see worker.test.ts);
// the real Access adapter has its own tests.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "../../wrangler.jsonc" },
      miniflare: { bindings: { INSTALL_ADMINS: "Ana@Example.com, bo@example.com" } },
    }),
  ],
  // The local Artifacts simulator runs real git processes: about 2 s per save.
  test: { name: "worker", include: ["src/**/*.test.ts"], testTimeout: 60_000 },
});
