#!/usr/bin/env node
// The Artifacts namespace (where an install's memory banks live) follows the
// Worker's name, so two installs in one Cloudflare account never share one
// (review ST12, F22; docs/archive/QUICK-INSTALL.md Q2).
//
// Cloudflare's Git builds (Workers Builds) deploy under the connected
// Worker's name, whatever wrangler.jsonc says: they set
// WRANGLER_CI_OVERRIDE_NAME and wrangler uses it. Nothing renames the
// namespace with it, so:
//
//   node scripts/worker-name.mjs follow
//     Run by `npm run build`, Cloudflare's default build command for this
//     repo, before wrangler reads the config. In a Git build whose Worker has
//     another name, it writes that name into the build's own copy of
//     wrangler.jsonc: "name" and the Artifacts namespace. Nothing is
//     committed. Anywhere else it does nothing.
//
//   node scripts/worker-name.mjs check
//     Run by wrangler's own build command, inside `wrangler deploy`. Stops
//     the deploy if the namespace isn't the name the Worker is deployed
//     under, and says how to fix it. So a Worker never runs on another
//     install's storage, even if the build command was cleared.

import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME_LINE = /^( {2}"name": )"([^"]*)"/m;
const NAMESPACE = /("artifacts": \[\{ "binding": "ARTIFACTS", "namespace": )"([^"]*)"/;
// Worker names: lower-case letters, digits and dashes, up to 63 characters.
const VALID = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The name a Git build deploys under, or null outside one. */
export function ciName(env) {
  const name = env.WRANGLER_CI_OVERRIDE_NAME?.trim();
  return name ? name : null;
}

/** The Worker name and Artifacts namespace written in wrangler.jsonc. */
export function configNames(text) {
  const name = NAME_LINE.exec(text)?.[2];
  const namespace = NAMESPACE.exec(text)?.[2];
  if (name === undefined || namespace === undefined) throw new Error("wrangler.jsonc: can't find the Worker's \"name\" or the Artifacts namespace.");
  return { name, namespace };
}

/** wrangler.jsonc with `name` as both the Worker's name and the Artifacts namespace. Comments are kept. */
export function renamed(text, name) {
  if (!VALID.test(name)) throw new Error(`"${name}" isn't a Worker name: use lower-case letters, digits and dashes.`);
  configNames(text); // both lines must be there
  return text.replace(NAME_LINE, `$1"${name}"`).replace(NAMESPACE, `$1"${name}"`);
}

/** Why the deploy must stop, or null if the namespace is the deployed name. */
export function mismatch(text, env) {
  const { name, namespace } = configNames(text);
  const deployed = ciName(env) ?? name;
  if (namespace === deployed) return null;
  return [
    `This Worker is deployed as "${deployed}", but its storage (the Artifacts namespace) is "${namespace}".`,
    `It would share another install's memory banks, so the deploy stops here.`,
    ciName(env)
      ? `Fix: in Cloudflare, open the Worker's Settings, then Build. Set the Build command to: npm run build. Then retry the build.`
      : `Fix: make "name" and the Artifacts namespace the same in wrangler.jsonc.`,
  ].join("\n");
}

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const config = join(root, "wrangler.jsonc");
// Compared as real paths: the script may be reached through a symlink.
const main = process.argv[1] !== undefined && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
const command = main ? process.argv[2] : undefined;

if (command === "follow") {
  const name = ciName(process.env);
  const text = readFileSync(config, "utf8");
  if (name && name !== configNames(text).name) {
    writeFileSync(config, renamed(text, name));
    console.log(`Worker name: "${name}" (from Cloudflare's build). The memory banks' storage is "${name}" too.`);
  } else if (name) {
    console.log(`Worker name: "${name}". The memory banks' storage is "${configNames(text).namespace}".`);
  }
} else if (command === "check") {
  const problem = mismatch(readFileSync(config, "utf8"), process.env);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
} else if (main) {
  console.error("Usage: node scripts/worker-name.mjs follow|check");
  process.exit(2);
}
