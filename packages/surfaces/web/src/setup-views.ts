/**
 * First-run setup (S8): the page that sets up sign-in, before anyone can
 * sign in, and the installer's pages, which share its steps. Written for
 * someone who has never used Cloudflare's dashboard. The token field is a
 * password field; the token is never put back into a page.
 */
import { helpHref } from "./help";
import { html, trusted, type Html, W } from "./html";
import { banner, ICON, type Banner } from "./views";

const csrfField = (token: string) => html`<input type="hidden" name="csrf" value="${token}">`;
const brand = html`<a class="brand" href="/"><b><span>10x</span> Wiki</b></a>`;
const out = trusted(' rel="noopener noreferrer"');

export interface SetupLinks {
  /** Opens Cloudflare's Create token form with the permissions ticked. */
  readonly tokenLink: string;
  readonly tokensPage: string;
  readonly zeroTrustPage: string;
  readonly plansPage: string;
}

/** A guided step the last attempt found missing. */
export type SetupNeed = "zero_trust" | "workers_paid" | null;

export interface SetupView {
  readonly csrf: string;
  readonly repair: boolean;
  readonly links: SetupLinks;
  readonly problem?: Banner | null;
  readonly need?: SetupNeed;
  /** What the person typed last time (an email isn't secret; a token is never put back). */
  readonly email?: string;
}

/** Steps 1 and 2: the plan and Zero Trust, shared with the installer. */
export function prerequisiteSteps(links: SetupLinks, need: SetupNeed): Html {
  return html`<li class="setup-step${need === "workers_paid" ? " attention" : ""}" id="workers-paid">
<h2>Have the Workers Paid plan</h2>
<p>10x Wiki runs on Cloudflare Workers and needs the <strong>Workers Paid</strong> plan ($5 a month for the whole account). On the free plan it stops working each day once a limit is reached.</p>
<p><a href="${links.plansPage}"${out}>Open Workers plans in Cloudflare</a>. If it says <strong>Workers Paid</strong> under your current plan, you already have it.</p>
</li>
<li class="setup-step${need === "zero_trust" ? " attention" : ""}" id="zero-trust">
<h2>Turn on Cloudflare Zero Trust (free)</h2>
<p>Sign-in uses Cloudflare Zero Trust to email people a code. Turning it on takes two minutes and the Free plan is enough. Cloudflare asks for a payment card even for the Free plan; it isn't charged.</p>
<p><a href="${links.zeroTrustPage}"${out}>Open Zero Trust in Cloudflare</a>, choose a team name (anything, such as your company's name), then choose the <strong>Free</strong> plan.</p>
</li>`;
}

/** The token step, shared with the installer. */
export function tokenStep(links: SetupLinks, what: string): Html {
  return html`<li class="setup-step" id="token">
<h2>Make a setup token in Cloudflare</h2>
<p>A token lets this page ${what} in your Cloudflare account, once. The link opens Cloudflare's form with everything already ticked.</p>
<ol class="steps">
<li><a class="btn ghost" href="${links.tokenLink}"${out}>${ICON.link}Make the token in Cloudflare</a></li>
<li>Choose your account if Cloudflare asks. Under <strong>Token expiration</strong>, choose <strong>7 days</strong> (it's only needed today). Then press <strong>Review token</strong> and <strong>Create token</strong>.</li>
<li>Press <strong>Copy</strong> next to the token.</li>
</ol>
</li>`;
}

export function setupView(v: SetupView): Html {
  const need = v.need ?? null;
  const steps = v.repair
    ? tokenStep(v.links, "make the sign-in app again")
    : html`${prerequisiteSteps(v.links, need)}${tokenStep(v.links, "set up sign-in")}`;
  const email = v.repair
    ? ""
    : html`<label>Your email address<input type="email" name="email" required autocomplete="email" value="${v.email ?? ""}" placeholder="name@company.com"><span class="hint">You'll sign in with it, as this 10x Wiki's first admin.</span></label>`;
  const paid =
    need === "workers_paid"
      ? html`<label class="check-line"><input type="checkbox" name="paid" value="1"> I have Workers Paid: carry on anyway</label>`
      : "";
  return html`<main class="main setup">
${brand}
<h1>${v.repair ? "Repair sign-in" : "Set up sign-in"}</h1>
<p class="lead">${
    v.repair
      ? `This makes the sign-in app in Cloudflare again, exactly as 10x Wiki needs it, and stores its new settings. Google stays on if the old sign-in app had it. Members, roles and ${W.many} stay as they are. People who are signed in stay signed in.`
      : "One last step. People sign in to this 10x Wiki with a code Cloudflare emails them. This page sets that up in your Cloudflare account. It takes about five minutes."
  }</p>
${banner(v.problem)}
<ol class="setup-steps">
${steps}
<li class="setup-step" id="paste">
<h2>Paste the token here</h2>
<form class="form" method="post" action="/setup">${csrfField(v.csrf)}${v.repair ? html`<input type="hidden" name="repair" value="1">` : ""}
<label>Cloudflare token<input type="password" name="token" required autocomplete="off" spellcheck="false" autocapitalize="off"></label>
${email}${paid}
<div class="form-actions"><button class="btn" type="submit">${ICON.shield}${v.repair ? "Repair sign-in" : "Set up sign-in"}</button></div>
<p class="note">The token is used for this setup only. It is never stored, and you delete it afterwards.</p>
</form>
</li>
</ol>
</main>`;
}

export interface SetupDone {
  readonly steps: readonly string[];
  /** After a repair: how people sign in now, in whole sentences, and whether to point to the guide page about Google. */
  readonly methods: { readonly lines: readonly string[]; readonly googleGuide: boolean } | null;
  /** The first admin, on a first setup; null on a repair. */
  readonly email: string | null;
  readonly tokensPage: string;
  /** The plan couldn't be read: say so once. */
  readonly planUnknown: boolean;
}

export function setupDoneView(d: SetupDone): Html {
  return html`<main class="main setup">
${brand}
<div class="banner ok" role="status">${ICON.check}<div><strong>Sign-in is set up</strong>${d.steps.map((s) => html`<p>${s}.</p>`)}${d.methods ? d.methods.lines.map((l) => html`<p>${l}</p>`) : ""}${d.methods?.googleGuide ? html`<p><a href="${helpHref("googleSignIn")}">Let people sign in with Google</a></p>` : ""}</div></div>
<h2>Two things to do now</h2>
<ol class="setup-steps">
<li class="setup-step"><h2>Delete the token</h2><p>It isn't needed any more. <a href="${d.tokensPage}"${out}>Open API tokens in Cloudflare</a>, find <strong>10x Wiki setup</strong>, and choose <strong>Delete</strong>.</p></li>
<li class="setup-step"><h2>Sign in</h2><p>${d.email ? html`Sign in with <strong>${d.email}</strong>. Cloudflare emails you a code. ` : ""}The new settings can take up to a minute to arrive: if sign-in says it isn't set up yet, wait a moment and try again.</p><p><a class="btn" href="/sign-in">Sign in</a></p></li>
</ol>
${d.planUnknown ? html`<p class="note">This page couldn't check your Workers plan. If you're on the free plan, upgrade to Workers Paid so 10x Wiki doesn't stop at the daily limit.</p>` : ""}
</main>`;
}

/** /setup once sign-in works. */
export function setupAlreadyView(): Html {
  return html`<main class="center full"><div class="message">${brand}<h1>Sign-in is set up</h1><p>People sign in with a code Cloudflare emails them, or with Google, if you turned it on in Cloudflare.</p><p>If sign-in has stopped working, an install admin can look at Admin → Health first. Repairing makes the sign-in app again; it needs a Cloudflare token from the account that runs this 10x Wiki.</p><div class="actions"><a class="btn" href="/sign-in">Sign in</a><a class="btn ghost" href="/setup?repair=1">Repair sign-in</a></div></div></main>`;
}
