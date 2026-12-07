/**
 * The installer's pages (S8). Written for someone who has never used
 * Cloudflare. They share their Cloudflare steps with the install's own
 * setup page. The token field is a password field and the token is never
 * put back into a page.
 */
import { html, setupViews, views, type Html } from "@10x-wiki/surface-web";

const { banner, ICON } = views;
const brand = html`<a class="brand" href="/"><b><span>10x</span> Wiki</b></a>`;
const csrfField = (token: string) => html`<input type="hidden" name="csrf" value="${token}">`;
const out = (href: string, label: string | Html) => html`<a href="${href}" rel="noopener noreferrer">${label}</a>`;

export interface StartView {
  readonly csrf: string;
  readonly version: string;
  readonly links: setupViews.SetupLinks;
  readonly problem?: views.Banner | null;
  readonly need?: setupViews.SetupNeed;
  readonly script: string;
  readonly email: string;
  /** Shown when the token can see more than one account. */
  readonly accounts?: readonly { readonly id: string; readonly name: string }[] | null;
}

export function startView(v: StartView): Html {
  const accounts = v.accounts?.length
    ? html`<label>Which Cloudflare account?<select name="account">${v.accounts.map((a) => html`<option value="${a.id}">${a.name}</option>`)}</select></label>`
    : "";
  const paid = v.need === "workers_paid" ? html`<label class="check-line"><input type="checkbox" name="paid" value="1"> I have Workers Paid: carry on anyway</label>` : "";
  return html`<main class="main setup">
${brand}
<h1>Install 10x Wiki</h1>
<p class="lead">This puts your own 10x Wiki in your Cloudflare account, so your notes stay in your account. It takes about fifteen minutes, most of it in Cloudflare's screens. Version ${v.version}.</p>
${banner(v.problem)}
<ol class="setup-steps">
<li class="setup-step" id="account"><h2>Have a Cloudflare account</h2><p>If you don't have one yet, ${out("https://dash.cloudflare.com/sign-up", "sign up at Cloudflare")} (free) and confirm your email address.</p></li>
${setupViews.prerequisiteSteps(v.links, v.need ?? null)}
${setupViews.tokenStep(v.links, "install 10x Wiki and set up its sign-in")}
<li class="setup-step" id="paste">
<h2>Paste the token and install</h2>
<form class="form" method="post" action="/install">${csrfField(v.csrf)}
<label>Cloudflare token<input type="password" name="token" required autocomplete="off" spellcheck="false" autocapitalize="off"></label>
<label>Your email address<input type="email" name="email" required autocomplete="email" value="${v.email}" placeholder="name@company.com"><span class="hint">You'll sign in with it, as your 10x Wiki's first admin.</span></label>
<label>Name<input type="text" name="script" required value="${v.script}" pattern="[a-z0-9]([a-z0-9\\-]*[a-z0-9])?" maxlength="63" autocapitalize="off" spellcheck="false"><span class="hint">The first part of your 10x Wiki's address: <code>name.your-account.workers.dev</code>. Lowercase letters, numbers and dashes.</span></label>
${accounts}${paid}
<div class="form-actions"><button class="btn" type="submit">${ICON.download}Install 10x Wiki</button></div>
<p class="note">The token is used for this install only. It is never stored, and you delete it afterwards. Installing takes about a minute; keep this page open.</p>
</form>
</li>
</ol>
</main>`;
}

export interface Done {
  readonly origin: string;
  readonly steps: readonly { readonly step: string; readonly ms: number }[];
  readonly tokensPage: string;
}

const seconds = (ms: number) => (ms < 1000 ? "under a second" : `${Math.round(ms / 1000)} s`);
const progress = (steps: Done["steps"]) => html`<ul class="setup-progress">${steps.map((s) => html`<li>${ICON.check}<span>${s.step} <span class="note">(${seconds(s.ms)})</span></span></li>`)}</ul>`;

export function installedView(d: Done & { readonly email: string; readonly planUnknown: boolean }): Html {
  return html`<main class="main setup">
${brand}
<div class="banner ok" role="status">${ICON.check}<div><strong>10x Wiki is installed</strong><p>Its address is <a href="${d.origin}">${d.origin}</a>. Keep it: it's where you and your team sign in.</p></div></div>
${progress(d.steps)}
<h2>Two things to do now</h2>
<ol class="setup-steps">
<li class="setup-step"><h2>Delete the token</h2><p>It isn't needed any more. ${out(d.tokensPage, "Open API tokens in Cloudflare")}, find <strong>10x Wiki install</strong>, and choose <strong>Delete</strong>.</p></li>
<li class="setup-step"><h2>Sign in</h2><p>Sign in with <strong>${d.email}</strong>. Cloudflare emails you a code. A brand-new address can take a minute or two to start working: if the page doesn't open, wait and try again.</p><p><a class="btn" href="${d.origin}/sign-in">Open your 10x Wiki</a></p></li>
</ol>
${d.planUnknown ? html`<p class="note">The installer couldn't check your Workers plan. If you're on the free plan, upgrade to Workers Paid so 10x Wiki doesn't stop at the daily limit.</p>` : ""}
</main>`;
}

export interface UpdateView {
  readonly csrf: string;
  readonly version: string;
  readonly site: string;
  readonly links: setupViews.SetupLinks;
  readonly problem?: views.Banner | null;
}

export function updateView(v: UpdateView): Html {
  return html`<main class="main setup">
${brand}
<h1>Update 10x Wiki</h1>
<p class="lead">This brings your 10x Wiki up to version ${v.version}. Memory banks, members and settings stay as they are, and nobody is signed out. It takes about a minute.</p>
${banner(v.problem)}
<ol class="setup-steps">
${setupViews.tokenStep(v.links, "update 10x Wiki")}
<li class="setup-step" id="paste">
<h2>Paste the token and update</h2>
<form class="form" method="post" action="/update">${csrfField(v.csrf)}
<label>Your 10x Wiki's address<input type="text" name="site" required value="${v.site}" placeholder="https://10x-wiki.your-account.workers.dev" autocapitalize="off" spellcheck="false"></label>
<label>Cloudflare token<input type="password" name="token" required autocomplete="off" spellcheck="false" autocapitalize="off"></label>
<div class="form-actions"><button class="btn" type="submit">${ICON.upload}Update to ${v.version}</button></div>
<p class="note">The token is used for this update only. It is never stored, and you delete it afterwards.</p>
</form>
</li>
</ol>
</main>`;
}

export function updatedView(d: Done & { readonly version: string }): Html {
  return html`<main class="main setup">
${brand}
<div class="banner ok" role="status">${ICON.check}<div><strong>10x Wiki is updated to ${d.version}</strong><p>Nothing else changed. It can take up to a minute for every page to show the new version.</p></div></div>
${progress(d.steps)}
<ol class="setup-steps">
<li class="setup-step"><h2>Delete the token</h2><p>${out(d.tokensPage, "Open API tokens in Cloudflare")}, find <strong>10x Wiki install</strong>, and choose <strong>Delete</strong>.</p></li>
<li class="setup-step"><h2>Back to your 10x Wiki</h2><p><a class="btn" href="${d.origin}/admin/health">Open Admin → Health</a></p></li>
</ol>
</main>`;
}
