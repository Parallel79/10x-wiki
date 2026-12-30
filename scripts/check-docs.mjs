#!/usr/bin/env node
// Keeps the user guide (docs/guide) current (D161). Fails when:
//
// 1. llms-full.txt isn't what scripts/build-guide-llms.mjs builds now, or a
//    page won't build into the HTML the Worker serves (scripts/build-guide.mjs,
//    D162): raw HTML, a comment, a link or image the guide can't serve.
//    It fails too when one of the app's Help or Learn more links (HELP in
//    packages/surfaces/web/src/help.ts, D163) goes to a page or anchor the
//    guide doesn't have.
// 2. A guide page isn't in llms.txt, or llms.txt lists a page that doesn't exist.
// 3. A link in the guide is broken: a page, an #anchor (an <a id> or a
//    heading), or an image; or it leaves the guide; or an image is remote or
//    has no alt text. And the screenshots (D167): an image screens.json
//    makes that doesn't exist or no page shows, or an image it doesn't make.
// 4. A release (a change to VERSION in apps/worker/src/version.ts) adds no
//    decision with a "Docs:" line, or that line doesn't match the guide pages
//    changed since the last release. And the release notes (D195): the
//    version in version.ts has a whole entry in docs/guide/whats-new.md,
//    and a release leaves nothing under "Next release".
// 5. A pull request changes what people or AIs see (the surfaces, core, the
//    host Worker, the installer, the CLI) without changing docs/guide, and
//    neither its description (PR_BODY) nor one of its new decisions says
//    "Docs: none, because …". Pull requests only: pushes skip it.
//
// Usage: node scripts/check-docs.mjs [base-ref]
//        node scripts/check-docs.mjs --docs-line   (prints the line a release decision needs)
//        node scripts/check-docs.mjs --release-notes   (prints this version's notes, for the GitHub release)
// The base is the pull request's base, or the commit before a push; with none,
// the merge base with origin/main (as scripts/check-spec.mjs).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { GUIDE, buildLlmsFull, guidePages, listedPages } from "./build-guide-llms.mjs";

const DECISIONS = "docs/DECISIONS.md";
const VERSION_FILE = "apps/worker/src/version.ts";

// ---------------------------------------------------------------- markdown

/** Text with code blocks, inline code and HTML comments blanked, so links in examples don't count. Line numbers are kept. */
export function withoutCode(text) {
  return text
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, (m) => m.replace(/[^\n]/g, " "))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/`[^`\n]*`/g, (m) => " ".repeat(m.length));
}

/** GitHub's anchor for a heading: words lower-cased, punctuation dropped, spaces to hyphens. */
export function slug(heading) {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** Every anchor a page offers: <a id="…"> and its headings, with GitHub's -1, -2 for repeats. */
export function anchors(text) {
  const out = new Set();
  const plain = withoutCode(text);
  for (const m of plain.matchAll(/<a\s+(?:[^>]*\s)?(?:id|name)="([^"]+)"/g)) out.add(m[1]);
  const seen = new Map();
  for (const m of plain.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = slug(m[1]);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  return out;
}

/** Links and images in a page: { image, text, target, line }. */
export function links(text) {
  const plain = withoutCode(text);
  const out = [];
  for (const m of plain.matchAll(/(!?)\[([^\]]*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/g)) {
    out.push({ image: m[1] === "!", text: m[2], target: m[3], line: plain.slice(0, m.index).split("\n").length });
  }
  for (const m of plain.matchAll(/<img\s[^>]*>/g)) {
    const src = /\ssrc="([^"]*)"/.exec(m[0])?.[1] ?? "";
    const alt = /\salt="([^"]*)"/.exec(m[0])?.[1] ?? "";
    out.push({ image: true, text: alt, target: src, line: plain.slice(0, m.index).split("\n").length });
  }
  return out;
}

// ---------------------------------------------------------------- checks 2 and 3

/**
 * Check 2: pages and llms.txt agree.
 * pages: every .md path in the guide; listed: the .md paths llms.txt links to.
 */
export function indexProblems(pages, listed) {
  const have = new Set(pages);
  const named = new Set(listed);
  return [
    ...pages.filter((p) => !named.has(p)).map((p) => `${p} isn't in llms.txt. Add it under the right heading, then run node scripts/build-guide-llms.mjs.`),
    ...[...named].filter((p) => !have.has(p)).map((p) => `llms.txt lists ${p}, which doesn't exist.`),
  ];
}

const EXTERNAL = /^(https?:|mailto:)/i;

/**
 * Check 3: every link inside the guide works.
 * files: Map of path (relative to docs/guide) → text, for every .md page and llms.txt.
 * others: other files in the guide (images, llms-full.txt), relative paths.
 */
/**
 * The app's Help and Learn more targets (D163) that don't resolve: each is a
 * guide page, with an optional #anchor. help: topic → target; files: path → text.
 */
export function helpProblems(help, files) {
  const found = [];
  for (const [topic, target] of Object.entries(help)) {
    const [path, anchor] = target.split("#", 2);
    if (!files.has(path)) found.push(`HELP.${topic} in packages/surfaces/web/src/help.ts goes to ${target}, which isn't a guide page.`);
    else if (anchor && !anchors(files.get(path)).has(anchor)) found.push(`HELP.${topic} in packages/surfaces/web/src/help.ts goes to ${target}, but ${path} has no anchor #${anchor}.`);
  }
  return found;
}

export function linkProblems(files, others = new Set()) {
  const found = [];
  const anchorsOf = new Map();
  const anchorsFor = (p) => {
    if (!anchorsOf.has(p)) anchorsOf.set(p, anchors(files.get(p) ?? ""));
    return anchorsOf.get(p);
  };
  for (const [file, text] of files) {
    for (const l of links(text)) {
      const where = `${file}:${l.line}`;
      if (l.image) {
        if (!l.text.trim()) found.push(`${where}: the image ${l.target} has no alt text.`);
        if (EXTERNAL.test(l.target) || l.target.startsWith("//")) {
          found.push(`${where}: the image ${l.target} is remote. Images in the guide are files in docs/guide (spec 7.1).`);
          continue;
        }
      }
      if (!l.target) {
        found.push(`${where}: an empty link.`);
        continue;
      }
      if (EXTERNAL.test(l.target)) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(l.target) || l.target.startsWith("//")) {
        found.push(`${where}: ${l.target} isn't a page, a web address or an email address.`);
        continue;
      }
      const [rawPath, anchor] = l.target.split("#", 2);
      const target = rawPath ? posix.normalize(posix.join(posix.dirname(file), decodeURI(rawPath))) : file;
      if (target.startsWith("../") || target.startsWith("/")) {
        found.push(`${where}: ${l.target} leaves the guide. Installs serve docs/guide only: link to the page on GitHub instead.`);
        continue;
      }
      if (!files.has(target) && !others.has(target)) {
        found.push(`${where}: ${l.target} doesn't exist.`);
        continue;
      }
      if (anchor !== undefined && anchor !== "") {
        if (!files.has(target)) found.push(`${where}: ${l.target} has an anchor, but ${target} isn't a page.`);
        else if (!anchorsFor(target).has(anchor)) found.push(`${where}: ${target} has no anchor #${anchor}.`);
      }
    }
  }
  return found;
}

/**
 * The screenshots (D167, docs/archive/DOCS-PLAN.md 3.7): every image screens.json
 * makes exists and a page shows it, each screen's page shows one of its
 * images, and every image in docs/guide/images is one screens.json makes, so
 * `npm run screens` can make it again.
 * screens: screens.json's list; files: path → text; others: other guide files.
 */
export function screenProblems(screens, files, others) {
  const found = [];
  const shown = new Map();
  for (const [file, text] of files) {
    for (const l of links(text)) {
      if (!l.image || EXTERNAL.test(l.target)) continue;
      const target = posix.normalize(posix.join(posix.dirname(file), decodeURI(l.target.split("#")[0])));
      if (!shown.has(target)) shown.set(target, new Set());
      shown.get(target).add(file);
    }
  }
  const made = new Set();
  for (const screen of screens) {
    const images = (screen.sizes ?? []).map((size) => `images/${screen.name}-${size}.png`);
    for (const image of images) {
      made.add(image);
      if (!others.has(image)) found.push(`docs/guide/${image} is in screens.json but doesn't exist. Run npm run screens.`);
      else if (!shown.has(image)) found.push(`docs/guide/${image} isn't shown on any page. Show it, or take ${screen.name} out of screens.json.`);
    }
    if (screen.page && !files.has(screen.page)) found.push(`screens.json: ${screen.name}'s page ${screen.page} isn't a guide page.`);
    else if (screen.page && !images.some((i) => shown.get(i)?.has(screen.page))) found.push(`screens.json: ${screen.page} doesn't show ${screen.name}.`);
  }
  for (const other of others) {
    if (/^images\/.*\.(png|jpe?g|webp|svg)$/i.test(other) && !made.has(other)) found.push(`docs/guide/${other} isn't made by screens.json, so npm run screens can't remake it. Add it there, or delete it.`);
  }
  return found;
}

// ---------------------------------------------------------------- decisions

/** DECISIONS.md split into decisions: [{ id, title, text }]. */
export function decisions(text) {
  const out = [];
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const h = /^### (D\d+)\.\s*(.*)$/.exec(line);
    if (h) {
      current = { id: h[1], title: h[2], text: "" };
      out.push(current);
    } else if (/^#{1,2} /.test(line)) {
      current = null;
    } else if (current) {
      current.text += `${line}\n`;
    }
  }
  return out;
}

/** The decisions in `after` that aren't in `before`, by heading. */
export function addedDecisions(before, after) {
  const old = new Set(decisions(before).map((d) => `${d.id}. ${d.title}`));
  return decisions(after).filter((d) => !old.has(`${d.id}. ${d.title}`));
}

/** A "Docs:" line's text (after the colon), or null. Takes "Docs:", "- Docs:" and "- **Docs:**". */
export function docsLine(text) {
  const m = /^[ \t]*(?:[-*][ \t]+)?(?:\*\*|__)?Docs:(?:\*\*|__)?[ \t]*(.*)$/im.exec(text ?? "");
  return m ? m[1].trim() : null;
}

const isNone = (line) => /^none\b/i.test(line);
const hasBecause = (line) => /^none\b[\s,:;.—-]*because\b\s*\S/i.test(line);

/** The guide pages a "Docs:" line names, as paths relative to docs/guide. */
export const namedPages = (line) => [...line.matchAll(/(?:docs\/guide\/)?([A-Za-z0-9_./-]+\.md)\b/g)].map((m) => m[1]);

/** The "Docs:" line a release decision needs, for these changed pages. */
export const suggestedLine = (changed) => (changed.length ? `- **Docs:** ${changed.join(", ")}` : "- **Docs:** none, because …");

/**
 * Check 4: a release names the guide pages changed since the last one.
 * versions: { before, after } from version.ts; added: new decisions;
 * changed: guide pages (relative to docs/guide) changed since the last release.
 */
export function releaseProblems(versions, added, changed) {
  if (!versions.after || versions.before === versions.after) return [];
  const withLine = added.map((d) => ({ d, line: docsLine(d.text) })).filter((x) => x.line !== null);
  const fix = `Run node scripts/check-docs.mjs --docs-line for the line to use (D161).`;
  if (!withLine.length) return [`VERSION changes from ${versions.before ?? "nothing"} to ${versions.after}, but no new decision has a "Docs:" line. ${fix}`];
  const found = [];
  for (const { d, line } of withLine) {
    if (isNone(line)) {
      if (changed.length) found.push(`${d.id} says "Docs: none", but these guide pages changed since ${versions.before}: ${changed.join(", ")}. ${fix}`);
      else if (!hasBecause(line)) found.push(`${d.id}'s "Docs: none" needs a reason: "Docs: none, because …".`);
      continue;
    }
    const named = new Set(namedPages(line));
    const left = changed.filter((p) => !named.has(p));
    const extra = [...named].filter((p) => !changed.includes(p));
    if (left.length) found.push(`${d.id}'s "Docs:" line leaves out guide pages changed since ${versions.before}: ${left.join(", ")}. ${fix}`);
    if (extra.length) found.push(`${d.id}'s "Docs:" line names pages that didn't change since ${versions.before}: ${extra.join(", ")}. ${fix}`);
  }
  return found;
}

// ---------------------------------------------------------------- release notes

export const RELEASE_NOTES = "whats-new.md";
/** The parts of each release's notes, in this order (D195). */
export const NOTES_PARTS = ["What's new", "After you update", "Known gaps", "How to update"];

/** The "## <version> (…)" entry of the release notes, without its heading, or null. */
export function releaseNotes(text, version) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l === `## ${version}` || l.startsWith(`## ${version} (`));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
}

/**
 * Check 4, the release notes: the current version has an entry with every
 * part, in order, and none empty. When the version changes, nothing is left
 * under "Next release": it shipped, so it belongs under the version.
 */
export function releaseNotesProblems(versions, text) {
  const where = `docs/guide/${RELEASE_NOTES}`;
  const found = [];
  const entry = releaseNotes(text, versions.after);
  if (entry === null) {
    found.push(`${where} has no "## ${versions.after} (<date>)" entry. Write this release's notes (docs/RELEASING.md, step 0).`);
  } else {
    const parts = entry.split(/^### /m).slice(1).map((p) => ({ name: p.split("\n", 1)[0].trim(), body: p.split("\n").slice(1).join("\n").trim() }));
    const names = parts.map((p) => p.name);
    const missing = NOTES_PARTS.filter((n) => !names.includes(n));
    if (missing.length) found.push(`${where}: ${versions.after} has no "### ${missing.join('", "### ')}".`);
    else if (names.filter((n) => NOTES_PARTS.includes(n)).join() !== NOTES_PARTS.join()) found.push(`${where}: ${versions.after}'s parts must be, once each and in this order: ${NOTES_PARTS.join(", ")}.`);
    for (const p of parts) if (NOTES_PARTS.includes(p.name) && !p.body) found.push(`${where}: "### ${p.name}" under ${versions.after} is empty. If there is nothing to say, say so.`);
  }
  if (versions.before !== versions.after && /^## Next release\b/m.test(text)) found.push(`${where} still has "## Next release". Move what it says under ${versions.after}.`);
  return found;
}

/** A release's notes for its GitHub release: the guide's own words, with links to the guide at that version's tag. */
export function githubNotes(text, version) {
  const entry = releaseNotes(text, version);
  return entry && entry.replace(/\]\((?!https?:|mailto:|#)([^)]+)\)/g, `](https://github.com/Parallel79/10x-wiki/blob/v${version}/docs/guide/$1)`).replace(/^### /gm, "## ");
}

/**
 * Files whose change can alter what a person or an AI sees or does. Tests,
 * measurements and dev-only entries don't. VERSION is check 4's.
 */
export function userFacing(path) {
  if (/\.(test|measure)\.ts$/.test(path) || /\/dev-screens\.ts$/.test(path) || path === VERSION_FILE) return false;
  return /^(packages\/surfaces\/[^/]+\/src\/|packages\/core\/src\/|apps\/(worker|installer|cli)\/src\/)/.test(path);
}

/**
 * Check 5: a pull request that changes what people or AIs see changes the guide too,
 * or says why not. changed: paths in the diff; added: new decisions; body: the PR's description.
 */
export function pullRequestProblems(changed, added, body) {
  const code = changed.filter(userFacing);
  if (!code.length || changed.some((p) => p.startsWith("docs/guide/"))) return [];
  const lines = [docsLine(body), ...added.map((d) => docsLine(d.text))].filter((l) => l !== null);
  if (lines.some(hasBecause)) return [];
  const shown = code.slice(0, 5).join(", ") + (code.length > 5 ? `, and ${code.length - 5} more` : "");
  return [
    `This change touches what people or AIs see (${shown}) but no page in docs/guide. Update the guide pages it makes untrue, or add "Docs: none, because …" to the pull request's description or to its decision (D161).`,
  ];
}

// ---------------------------------------------------------------- running

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const tryGit = (args, cwd) => {
  try {
    return git(args, cwd);
  } catch {
    return null;
  }
};

const versionIn = (text) => /export const VERSION = "([^"]+)"/.exec(text ?? "")?.[1] ?? null;

/** The commit the previous release is at: its plain tag, or else the last commit that set VERSION to it. */
function releaseCommit(version, base, cwd) {
  const tag = tryGit(["rev-parse", "--verify", "--quiet", `refs/tags/v${version}^{commit}`], cwd)?.trim();
  if (tag) return tag;
  return tryGit(["log", "-1", "--format=%H", `-G=\\s*"${version.replace(/\./g, "\\.")}"`, base, "--", VERSION_FILE], cwd)?.trim() || null;
}

/** Working notes kept in docs/guide before D161 moved them out: never guide pages. */
const WORKING_NOTE = /(^|\/)[A-Z0-9-]+\.md$/;

/** Guide pages (relative to docs/guide) changed between `since` and HEAD, including removed ones. */
export const guidePaths = (names) =>
  names
    .filter((p) => p.startsWith("docs/guide/") && p.endsWith(".md"))
    .map((p) => p.slice("docs/guide/".length))
    .filter((p) => !WORKING_NOTE.test(p))
    .sort();

const changedPages = (since, cwd) => guidePaths(git(["diff", "--name-only", since, "HEAD", "--", "docs/guide"], cwd).split("\n"));

function baseOf(arg, cwd) {
  if (arg && !/^0+$/.test(arg)) return arg;
  return git(["merge-base", "HEAD", "origin/main"], cwd).trim();
}

const main = process.argv[1] !== undefined && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
if (main) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const found = [];

  if (process.argv[2] === "--docs-line") {
    const version = versionIn(git(["show", `origin/main:${VERSION_FILE}`], root)) ?? versionIn(readFileSync(join(root, VERSION_FILE), "utf8"));
    const since = releaseCommit(version, "HEAD", root);
    if (!since) {
      console.error(`check-docs: can't find release ${version}: fetch the tags (git fetch --tags).`);
      process.exit(1);
    }
    console.log(`Guide pages changed since ${version}:\n${suggestedLine(changedPages(since, root))}`);
    process.exit(0);
  }

  if (process.argv[2] === "--release-notes") {
    const version = versionIn(readFileSync(join(root, VERSION_FILE), "utf8"));
    const text = readFileSync(join(GUIDE, RELEASE_NOTES), "utf8");
    const problems = releaseNotesProblems({ before: version, after: version }, text);
    for (const p of problems) console.error(`check-docs: ${p}`);
    if (problems.length) process.exit(1);
    console.log(githubNotes(text, version));
    process.exit(0);
  }

  // 1 and 2: llms.txt and llms-full.txt.
  const pages = guidePages();
  const llms = readFileSync(join(GUIDE, "llms.txt"), "utf8");
  found.push(...indexProblems(pages, listedPages(llms)));
  const committed = existsSync(join(GUIDE, "llms-full.txt")) ? readFileSync(join(GUIDE, "llms-full.txt"), "utf8") : "";
  if (committed !== buildLlmsFull().text) found.push("llms-full.txt is out of date. Run node scripts/build-guide-llms.mjs and commit it.");
  // The HTML is built at deploy, not committed (D162): here it only has to build.
  const { guideBuild, helpTargets } = await import("./build-guide.mjs");
  found.push(...(await guideBuild()).problems.map((p) => `the served guide won't build: ${p}`));
  found.push(...helpProblems(await helpTargets(), new Map(pages.map((p) => [p, readFileSync(join(GUIDE, p), "utf8")]))));

  // 3: links.
  const files = new Map(pages.map((p) => [p, readFileSync(join(GUIDE, p), "utf8")]));
  files.set("llms.txt", llms);
  const others = new Set(
    git(["ls-files", "--cached", "--others", "--exclude-standard", "docs/guide"], root)
      .split("\n")
      .filter(Boolean)
      .map((p) => p.slice("docs/guide/".length)),
  );
  found.push(...linkProblems(files, others));
  const screens = join(GUIDE, "images/screens.json");
  if (existsSync(screens)) found.push(...screenProblems(JSON.parse(readFileSync(screens, "utf8")).screens, files, others));

  // 4 and 5: against the base.
  const base = baseOf(process.argv[2], root);
  const changed = git(["diff", "--name-only", base, "HEAD"], root).split("\n").filter(Boolean);
  const added = addedDecisions(tryGit(["show", `${base}:${DECISIONS}`], root) ?? "", readFileSync(join(root, DECISIONS), "utf8"));
  const before = versionIn(tryGit(["show", `${base}:${VERSION_FILE}`], root));
  const after = versionIn(readFileSync(join(root, VERSION_FILE), "utf8"));
  if (before && after && before !== after) {
    const since = releaseCommit(before, base, root);
    if (!since) found.push(`Can't find release ${before} to compare the guide with: fetch the tags (git fetch --tags).`);
    else found.push(...releaseProblems({ before, after }, added, changedPages(since, root)));
  }
  if (after) found.push(...releaseNotesProblems({ before: before ?? after, after }, files.get(RELEASE_NOTES) ?? ""));
  if (process.env.GITHUB_EVENT_NAME !== "push") found.push(...pullRequestProblems(changed, added, process.env.PR_BODY ?? ""));

  if (found.length) {
    for (const p of found) console.error(`check-docs: ${p}`);
    process.exit(1);
  }
  console.log(`check-docs: ok (${pages.length} pages; compared with ${/^[0-9a-f]{40}$/.test(base) ? base.slice(0, 12) : base})`);
}
