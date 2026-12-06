/**
 * The installer Worker's entry (S8, D62). Everything is in installer.ts;
 * this only hands it the release it carries.
 */
import { createInstaller } from "./installer";
import { ASSET_VERSION, RELEASE } from "./release";

const installer = createInstaller({ release: RELEASE, assetVersion: ASSET_VERSION, log: (e) => console.warn(JSON.stringify(e)) });

export default {
  fetch: (request) => installer.fetch(request),
} satisfies ExportedHandler;
