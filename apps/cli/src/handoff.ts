/**
 * The hand-off page: how a person gives the CLI a token (and a yes) when
 * the CLI runs under an agent with no terminal the person can type into.
 *
 * A tiny web server on 127.0.0.1 only, on a random port and a random
 * 128-bit path. The person opens it in their own browser, makes the token
 * from the pre-filled link and pastes it there. The token goes from the
 * browser straight into this process's memory: never through the chat, a
 * file, an address or a log (D78, D79).
 *
 * Refused: another Host (DNS rebinding), another Origin (cross-site), a
 * body that isn't a small form. No scripts (CSP), no caching, no referrer.
 * It closes as soon as it has an accepted answer, or after 30 minutes.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { Secret } from "./secret";

export type Field =
  | { readonly kind: "token"; readonly name: string; readonly label: string; readonly link: string; readonly linkLabel: string }
  | { readonly kind: "email"; readonly name: string; readonly label: string }
  | { readonly kind: "check"; readonly name: string; readonly label: string }
  | { readonly kind: "typed"; readonly name: string; readonly label: string; readonly mustEqual: string }
  | { readonly kind: "choice"; readonly name: string; readonly label: string; readonly options: readonly { readonly value: string; readonly label: string }[] };

export type Answers = Record<string, string | Secret>;

export interface HandoffSpec {
  readonly title: string;
  readonly intro: readonly string[];
  readonly fields: readonly Field[];
  readonly submit: string;
  /** Checks the answers (for example, that Cloudflare accepts the token). A message sends the form back with it. */
  readonly validate?: (answers: Answers) => Promise<string | null>;
}

export interface HandoffSession {
  readonly url: string;
  readonly answers: Promise<Answers>;
  close(): void;
}

export type StartHandoff = (spec: HandoffSpec) => Promise<HandoffSession>;

const MAX_BODY = 16 * 1024;

export const startHandoff: StartHandoff = (spec) => serveHandoff(spec);

export async function serveHandoff(spec: HandoffSpec, o: { timeoutMs?: number } = {}): Promise<HandoffSession> {
  const path = `/${randomBytes(16).toString("hex")}`;
  let port = 0;
  let resolveAnswers!: (a: Answers) => void;
  let rejectAnswers!: (e: Error) => void;
  const answers = new Promise<Answers>((resolve, reject) => {
    resolveAnswers = resolve;
    rejectAnswers = reject;
  });
  answers.catch(() => {});
  let done = false;

  const server = createServer((req, res) => {
    handle(req, res).catch(() => send(res, 500, page(spec, "Something went wrong on this page. Try again.")));
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const self = `127.0.0.1:${port}`;
    if (req.headers.host !== self) return send(res, 421, "Wrong address.", "text/plain");
    const url = new URL(req.url ?? "/", `http://${self}`);
    if (url.pathname !== path) return send(res, 404, "Not found.", "text/plain");
    if (done) return send(res, 410, finishedPage());
    if (req.method === "GET") return send(res, 200, page(spec, null));
    if (req.method !== "POST") return send(res, 405, "Not allowed.", "text/plain");

    const origin = req.headers.origin;
    const sameSite = origin ? origin === `http://${self}` : req.headers["sec-fetch-site"] === "same-origin";
    if (!sameSite) return send(res, 403, "This form can only be sent from its own page.", "text/plain");
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return send(res, 415, "Not a form.", "text/plain");
    const body = await readBody(req);
    if (body === null) return send(res, 413, "Too large.", "text/plain");

    const form = new URLSearchParams(body);
    const got: Answers = {};
    for (const f of spec.fields) {
      const raw = (form.get(f.name) ?? "").trim();
      if (f.kind === "token") {
        if (!raw) return send(res, 400, page(spec, "Paste the token from Cloudflare."));
        got[f.name] = new Secret(raw);
      } else if (f.kind === "check") {
        if (raw !== "yes") return send(res, 400, page(spec, `Tick: ${f.label}`));
        got[f.name] = "yes";
      } else if (f.kind === "typed") {
        if (raw !== f.mustEqual) return send(res, 400, page(spec, `To confirm, type ${f.mustEqual} exactly.`));
        got[f.name] = raw;
      } else if (f.kind === "choice") {
        if (!f.options.some((x) => x.value === raw)) return send(res, 400, page(spec, `Choose: ${f.label}`));
        got[f.name] = raw;
      } else {
        if (!raw) return send(res, 400, page(spec, `Fill in: ${f.label}`));
        got[f.name] = raw.slice(0, 320);
      }
    }
    const problem = spec.validate ? await spec.validate(got) : null;
    if (problem) return send(res, 400, page(spec, problem));
    done = true;
    send(res, 200, finishedPage());
    resolveAnswers(got);
    setTimeout(close, 200).unref();
  }

  function close(): void {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections?.();
    if (!done) rejectAnswers(new Error("The page was closed before it was used."));
  }

  const timer = setTimeout(() => {
    if (!done) rejectAnswers(new HandoffTimeout());
    close();
  }, o.timeoutMs ?? 30 * 60_000);
  timer.unref();

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  port = typeof address === "object" && address ? address.port : 0;
  return { url: `http://127.0.0.1:${port}${path}`, answers, close };
}

export class HandoffTimeout extends Error {
  override readonly name = "HandoffTimeout";
  constructor() {
    super("Nobody used the page for 30 minutes, so it closed. Run the same command again for a new one.");
  }
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: string, type = "text/html; charset=utf-8"): void {
  if (res.headersSent) return;
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  });
  res.end(body);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STYLE = `body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 16px;color:#1b1b1b;background:#fff}
h1{font-size:1.4rem}label{display:block;margin:1.2rem 0 .3rem;font-weight:600}
input[type=password],input[type=email],input[type=text]{width:100%;box-sizing:border-box;padding:.6rem;font:inherit;border:1px solid #888;border-radius:6px}
.check label{display:flex;gap:.6rem;font-weight:400}.choice label{font-weight:400;display:flex;gap:.6rem;margin:.3rem 0}
a.btn,button{display:inline-block;margin-top:.4rem;padding:.6rem 1rem;border-radius:6px;border:0;background:#1b4dd8;color:#fff;font:inherit;text-decoration:none;cursor:pointer}
.warn{background:#fff4e0;border:1px solid #e0a040;padding:.6rem .8rem;border-radius:6px}.note{color:#555;font-size:.92rem}
@media (prefers-color-scheme:dark){body{background:#141414;color:#eee}input{background:#222;color:#eee}.warn{background:#3a2a10;border-color:#a07020}.note{color:#aaa}}`;

function page(spec: HandoffSpec, problem: string | null): string {
  const fields = spec.fields
    .map((f) => {
      switch (f.kind) {
        case "token":
          return `<p><a class="btn" href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">${esc(f.linkLabel)}</a></p>
<p class="note">On Cloudflare: choose your account if asked, set <b>TTL → End date</b> to tomorrow, press <b>Review token</b>, then <b>Create token</b>, then <b>Copy</b>. Keep that tab open until the install ends.</p>
<label for="${f.name}">${esc(f.label)}</label><input id="${f.name}" name="${f.name}" type="password" autocomplete="off" spellcheck="false" required>`;
        case "email":
          return `<label for="${f.name}">${esc(f.label)}</label><input id="${f.name}" name="${f.name}" type="email" autocomplete="email" required>`;
        case "check":
          return `<div class="check"><label><input type="checkbox" name="${f.name}" value="yes" required> ${esc(f.label)}</label></div>`;
        case "typed":
          return `<label for="${f.name}">${esc(f.label)}</label><input id="${f.name}" name="${f.name}" type="text" autocomplete="off" required>`;
        case "choice":
          return `<fieldset class="choice"><legend><b>${esc(f.label)}</b></legend>${f.options.map((x, i) => `<label><input type="radio" name="${f.name}" value="${esc(x.value)}"${i === 0 ? " required" : ""}> ${esc(x.label)}</label>`).join("")}</fieldset>`;
      }
    })
    .join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(spec.title)}</title><style>${STYLE}</style></head><body>
<h1>${esc(spec.title)}</h1>
${spec.intro.map((l) => `<p>${esc(l)}</p>`).join("\n")}
${problem ? `<p class="warn" role="alert">${esc(problem)}</p>` : ""}
<form method="post">${fields}
<p><button type="submit">${esc(spec.submit)}</button></p></form>
<p class="note">This page runs on your own computer (127.0.0.1) and only the 10x Wiki installer reads it. Never paste the token into a chat.</p>
</body></html>`;
}

function finishedPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Got it</title><style>${STYLE}</style></head><body>
<h1>Got it, thank you</h1><p>You can close this tab and go back to your agent or terminal. Keep the Cloudflare tab open until the install ends.</p></body></html>`;
}
