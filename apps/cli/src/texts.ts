/**
 * What the CLI asks a person to do, in plain words. The agent guide
 * (docs/guide/install-with-your-agent.md) tells agents to pass these on
 * as they are, so they are the one place the wording lives.
 */
import { TOKENS_PAGE, WORKERS_PLANS_PAGE, ZERO_TRUST_PAGE } from "@10x-wiki/adapter-cloudflare-api";

export type HumanStepId = "token" | "account" | "zero_trust" | "workers_paid" | "plan_unknown" | "connect" | "uninstall_confirm";

export interface HumanStep {
  readonly id: HumanStepId;
  readonly title: string;
  readonly say: readonly string[];
  readonly link?: string;
}

export const SIGN_UP_PAGE = "https://dash.cloudflare.com/sign-up";

export const MONTHLY_COST = [
  "Cloudflare Workers Paid: US$5 a month for your Cloudflare account. 10x Wiki's storage (Artifacts) only runs on this plan.",
  "It includes far more than a team of about 20 uses: 10 million requests, Durable Objects, KV, and Artifacts' first 10,000 operations and 1 GB each month. Beyond that: US$0.15 per 1,000 Artifacts operations, US$0.50 per GB-month.",
  "Cloudflare Zero Trust Free: US$0 for up to 50 people who sign in. From the 51st person it's a paid plan.",
];

export function tokenPage(link: string): HumanStep {
  return {
    id: "token",
    title: "Make a Cloudflare token and paste it on the page",
    say: [
      "Open this page in your browser, on this computer:",
      link,
      "It shows a button that opens Cloudflare with the right boxes already ticked. Press Review token, then Create token, copy it, and paste it on the page (not in the chat).",
      "No Cloudflare account yet? Make a free one first at " + SIGN_UP_PAGE + " and verify your email.",
    ],
    link,
  };
}

export const ZERO_TRUST: HumanStep = {
  id: "zero_trust",
  title: "Turn on Cloudflare Zero Trust (free)",
  say: [
    "10x Wiki uses Cloudflare Zero Trust to email people a sign-in code. The Free plan is enough.",
    `Open ${ZERO_TRUST_PAGE}, choose a team name (any short name, such as your company's), choose the Free plan, and add a card. Cloudflare asks for a card even on the Free plan; it isn't charged.`,
    "Leave the install running: it carries on by itself once Zero Trust is on.",
  ],
  link: ZERO_TRUST_PAGE,
};

export const WORKERS_PAID: HumanStep = {
  id: "workers_paid",
  title: "Upgrade to Cloudflare Workers Paid (US$5 a month)",
  say: [
    "10x Wiki needs Cloudflare's Workers Paid plan, US$5 a month for your Cloudflare account. Its storage only runs on that plan.",
    `Open ${WORKERS_PLANS_PAGE}, choose Workers Paid and pay with your own card. Your agent must never enter payment details for you.`,
    "Leave the install running: it carries on by itself once the plan is active.",
  ],
  link: WORKERS_PLANS_PAGE,
};

export const PLAN_UNKNOWN: HumanStep = {
  id: "plan_unknown",
  title: "Confirm you have Workers Paid",
  say: ["The token can't read your Cloudflare plan (it has no Billing permission). Confirm on the page that your account is on Workers Paid (US$5 a month)."],
};

export function connect(connectorUrl: string, email: string | undefined): HumanStep {
  return {
    id: "connect",
    title: "Connect Claude to your 10x Wiki",
    say: [
      "In Claude (claude.ai or the desktop app): Settings → Connectors → Add custom connector.",
      `Name: 10x Wiki. Remote MCP server URL: ${connectorUrl}`,
      `Press Add, then Connect. On the 10x Wiki page press Continue, then sign in as ${email ?? "yourself"}: Cloudflare emails you a code (or choose Google, if you turned it on).`,
      "Then ask Claude: \"Use 10x Wiki whoami\". It should answer with your email address.",
    ],
    link: connectorUrl,
  };
}

export function deleteTokenNote(): string {
  return `Delete the Cloudflare token now that it's used: ${TOKENS_PAGE} (… menu → Delete).`;
}
