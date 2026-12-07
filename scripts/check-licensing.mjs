#!/usr/bin/env node
// Phase 1 licence checks: files, the AGPL text, manifest fields, the
// copyright holder, and wording that would add a restriction the AGPL
// does not have.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const failures = [];
const fail = (message) => failures.push(message);

const AGPL_SHA256 = "d8a6cc31abc16b6748c7a21f21611f5a1ec33f67d22ca23d7da1c19b95496bee";

const REQUIRED = [
  "LICENSE",
  "LICENSES/AGPL-3.0-only.txt",
  "LICENSES/LicenseRef-10x-Brand.txt",
  "LICENSES/OFL-1.1.txt",
  "LICENSES/Bitstream-Vera.txt",
  "COMMERCIAL-LICENSE.md",
  "CLA.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "TRADEMARKS.md",
  "NOTICE",
  "docs/license.md",
  "docs/LICENCE-EXCEPTIONS.md",
  "REUSE.toml",
];

const brandSrc = readFileSync(join(root, "packages/brand/src/index.ts"), "utf8");
const copyright = /export const COPYRIGHT = "([^"]+)"/.exec(brandSrc)?.[1];
if (copyright !== "Copyright (c) 2026 1617289 B.C. Ltd.") {
  fail(`brand package copyright notice is ${JSON.stringify(copyright)}`);
}

for (const file of REQUIRED) {
  if (!existsSync(join(root, file))) fail(`missing ${file}`);
}

const license = readFileSync(join(root, "LICENSE"));
const hash = createHash("sha256").update(license).digest("hex");
if (hash !== AGPL_SHA256) fail(`LICENSE sha256 is ${hash}, expected the AGPL-3.0-only text`);
const licenced = readFileSync(join(root, "LICENSES/AGPL-3.0-only.txt"));
if (!license.equals(licenced)) fail("LICENSE and LICENSES/AGPL-3.0-only.txt differ");

if (existsSync(join(root, "ee"))) fail("ee/ is phase 2 and must not exist");
if (existsSync(join(root, "LICENSE-COMMERCIAL"))) fail("LICENSE-COMMERCIAL is phase 2");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === "dist" || name === ".wrangler") continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const SKIP_WORDING = new Set(
  ["LICENSE", "NOTICE", "REUSE.toml", join("scripts", "check-licensing.mjs"), join("scripts", "check-bundle-licences.mjs")].map((p) => join(root, p)),
);
const WORDING = [/non-commercial/i, /free for personal use/i, /may not be used/i];

for (const path of walk(root)) {
  const rel = relative(root, path);
  if (rel.startsWith(`LICENSES${sep}`)) continue;
  if (SKIP_WORDING.has(path)) continue;
  if (!/\.(?:ts|tsx|js|mjs|cjs|md|html|css|svg|json|jsonc|yml)$/.test(path)) continue;
  // Archify's own NOTICE, embedded in the generated architecture pages, names a
  // CC-BY-NC-SA Vue logo. That is not our licence wording. It is not in the Worker.
  let text = readFileSync(path, "utf8");
  if (path.endsWith(".html")) text = text.replace(/<script type="application\/json" id="archify-software-notices">[\s\S]*?<\/script>/g, "");
  for (const pattern of WORDING) {
    if (pattern.test(text)) fail(`${rel} contains restrictive wording /${pattern.source}/`);
  }
}

function packageJsons(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === ".wrangler") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) packageJsons(path, out);
    else if (name === "package.json") out.push(path);
  }
  return out;
}

for (const path of packageJsons(root)) {
  const pkg = JSON.parse(readFileSync(path, "utf8"));
  const rel = relative(root, path);
  const licence = pkg.license;
  if (pkg.name === "@10x-wiki/brand") {
    if (licence !== "LicenseRef-10x-Brand") fail(`${rel} license is ${JSON.stringify(licence)}`);
  } else if (licence !== "AGPL-3.0-only") {
    fail(`${rel} license is ${JSON.stringify(licence)}`);
  }
}

const readme = readFileSync(join(root, "README.md"), "utf8");
if (!/^## License\s*$/m.test(readme)) fail("README.md has no ## License section");
for (const link of ["LICENSE", "COMMERCIAL-LICENSE.md", "CONTRIBUTING.md", "TRADEMARKS.md"]) {
  if (!readme.includes(`(${link})`) && !readme.includes(`(${link})`)) fail(`README licence section does not link to ${link}`);
  if (!readme.includes(link)) fail(`README does not mention ${link}`);
}
if (!readme.includes("SOURCE_URL")) fail("README does not tell modifiers to set SOURCE_URL");
if (!/open source \(AGPLv3\)/.test(readme)) fail('README does not say "open source (AGPLv3)"');

const contributing = readFileSync(join(root, "CONTRIBUTING.md"), "utf8");
if (!contributing.includes("](CLA.md)")) fail("CONTRIBUTING.md does not link to CLA.md");
if (!/not a Developer Certificate of Origin/i.test(contributing)) fail("CONTRIBUTING.md does not say the CLA replaces a DCO");

const docsLicence = readFileSync(join(root, "docs/license.md"), "utf8");
for (const bit of ["AGPL-3.0-only", "COMMERCIAL-LICENSE.md", "TRADEMARKS.md", "CONTRIBUTING.md", "SOURCE_URL", "open source (AGPLv3)"]) {
  if (!docsLicence.includes(bit)) fail(`docs/license.md is missing ${bit}`);
}

const reuse = readFileSync(join(root, "REUSE.toml"), "utf8");
if (!reuse.includes(copyright)) fail("REUSE.toml does not use the brand package copyright notice");

const ours = /SPDX-License-Identifier\s*=\s*"(AGPL-3\.0-only|LicenseRef-10x-Brand)"/;
const blocks = reuse.split("[[annotations]]").slice(1);
for (const block of blocks) {
  if (!ours.test(block)) continue;
  const notice = /SPDX-FileCopyrightText\s*=\s*"([^"]+)"/.exec(block)?.[1];
  if (notice !== copyright) fail(`REUSE annotation uses ${JSON.stringify(notice)}`);
}

if (failures.length) {
  console.error(`Licensing check failed, ${failures.length} problem(s):`);
  for (const problem of failures) console.error(`  ${problem}`);
  process.exit(1);
}
console.log("Licensing check passed: AGPL text, files, manifests, holder, wording.");
