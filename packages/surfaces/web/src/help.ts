/**
 * Where the app's Help and Learn more links go (D163, docs/archive/DOCS-PLAN.md 3.6):
 * one table, so the docs check (scripts/check-docs.mjs) can fail on a target
 * that isn't in the guide. Each target is a guide page as the repo names it
 * (`web/connected-apps.md`, with an optional `#anchor`); the link is its
 * served route under /docs/ (D162).
 *
 * The guide is served by the install itself, so every link stays on this
 * origin and needs no leaving step.
 */
import { html, type Html } from "./html";
import { SHELL_ICON } from "./shell";

export const HELP = {
  /** The guide's home. */
  home: "index.md",
  // Signed out.
  signIn: "web/sign-in-and-out.md",
  signingIn: "troubleshooting/signing-in.md",
  setUpSignIn: "install/set-up-sign-in.md",
  googleSignIn: "install/sign-in-with-google.md",
  connectingYourAi: "troubleshooting/connecting-your-ai.md",
  // Account.
  connectedApps: "web/connected-apps.md",
  reach: "web/change-what-an-app-may-reach.md",
  allow: "web/allow-an-app.md",
  // A memory bank.
  members: "members/add-someone-to-a-memory-bank.md",
  history: "web/see-history.md",
  undo: "web/undo-a-change.md",
  bankHealth: "ai/check-a-memory-bank.md",
  // Admin.
  people: "members/invite-someone.md",
  banks: "members/create-a-memory-bank.md",
  auditLog: "members/read-the-audit-log.md",
  settings: "install/name-your-memory-banks.md",
  allowedApps: "members/allow-an-ai-app.md",
  installHealth: "install/check-health.md",
  download: "export/download-everything.md",
  clone: "export/clone-a-memory-bank.md",
  restore: "export/restore-a-memory-bank.md",
  // The skills bank.
  skills: "skills/browse-skills.md",
  makeSkillsBank: "skills/make-the-skills-bank.md",
  writeSkill: "skills/write-a-skill-in-the-web.md",
  reviewSkill: "skills/review-and-publish-a-skill.md",
  rollBackSkill: "skills/roll-back-or-retire-a-skill.md",
  importSkills: "skills/import-a-skill-pack.md",
  // Messages whose fix is on a troubleshooting page.
  readingAndAccess: "troubleshooting/reading-and-access.md",
  savingAndEditing: "troubleshooting/saving-and-editing.md",
  undoTrouble: "troubleshooting/undo.md",
} as const;

export type HelpTopic = keyof typeof HELP;

/** A guide page's served route: `.md` dropped, a folder's `index.md` at the folder (as scripts/build-guide.mjs serves them). */
export function docsRoute(target: string): string {
  const [path, anchor] = target.split("#", 2) as [string, string | undefined];
  const route = path === "index.md" ? "" : path.endsWith("/index.md") ? path.slice(0, -"index.md".length) : path.replace(/\.md$/, "");
  return `/docs/${route}${anchor ? `#${anchor}` : ""}`;
}

export const helpHref = (topic: HelpTopic): string => docsRoute(HELP[topic]);

/** "Learn more", to the guide page about this screen. */
export const learnMore = (topic: HelpTopic): Html => html`<a class="learn-more" href="${helpHref(topic)}" data-help="${topic}">${SHELL_ICON.help}Learn more</a>`;
