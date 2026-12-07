#!/usr/bin/env node
// Copies the brand package's logo into the Worker's static assets.
// A fork that replaces packages/brand gets that logo on the next build.

import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "packages/brand/assets/favicon.svg");
const to = join(root, "apps/worker/public/assets/icons/favicon.svg");
mkdirSync(dirname(to), { recursive: true });
copyFileSync(from, to);
console.log("brand logo copied into the Worker assets");
