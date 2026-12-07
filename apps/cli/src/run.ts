/**
 * What install, doctor and uninstall share: how the CLI gets answers from
 * a person (a terminal prompt, or the hand-off page when there's no
 * terminal they can type into), and how it waits at a human step.
 */
import { CloudflareError, type Fetch, type Release } from "@10x-wiki/adapter-cloudflare-api";
import { Refused } from "@10x-wiki/core";
import type { Answers, HandoffSpec, StartHandoff } from "./handoff";
import type { Io, Reporter } from "./report";
import { Secret } from "./secret";
import { saveState, type InstallState } from "./state";
import type { HumanStep } from "./texts";

export interface Prompter {
  /** Reads a line without showing it (the token). */
  hidden(question: string): Promise<string>;
  line(question: string): Promise<string>;
}

export interface Deps {
  readonly io: Io;
  /** Null when there is no terminal a person can type into (an agent's shell). */
  readonly prompter: Prompter | null;
  readonly fetch: Fetch;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  readonly release: Release;
  readonly handoff: StartHandoff;
  readonly nodeVersion: string;
  /** A few random lowercase letters and digits (a default workers.dev name). */
  readonly random: () => string;
  /** This process's id, and whether a process is still running. */
  readonly pid: number;
  readonly alive: (pid: number) => boolean;
  /** How often to look again while a person does something (default 5 s). */
  readonly pollMs?: number;
  /** How long to wait for a person (default 30 min). */
  readonly waitMs?: number;
  /** How long to wait for a new deploy to answer (default 90 s). */
  readonly liveMs?: number;
}

/** The person said no, or stopped. Exit 3. */
export class Declined extends Error {
  override readonly name = "Declined";
  constructor(message = "Stopped: nothing more was done.") {
    super(message);
  }
}

/** A person needs to do something first (--no-wait, or waiting timed out). Exit 20. */
export class WaitingForPerson extends Error {
  override readonly name = "WaitingForPerson";
  constructor(
    readonly step: HumanStep,
    message: string,
  ) {
    super(message);
  }
}

/** A plain-words stop. Exit 1. */
export class Stop extends Error {
  override readonly name = "Stop";
}

/** Bad arguments. Exit 2. */
export class UsageError extends Error {
  override readonly name = "UsageError";
}

/** Cloudflare's and core's refusals in plain words; anything else, a safe line without details. */
export function plain(error: unknown): string {
  if (error instanceof CloudflareError || error instanceof Refused || error instanceof Stop) return error.message;
  return "Something went wrong while talking to Cloudflare. Run the same command again: anything already done is skipped.";
}

export class Run {
  /** Every secret this run has seen, so nothing it writes can contain one. */
  readonly secrets: Secret[] = [];

  constructor(
    readonly deps: Deps,
    readonly rep: Reporter,
    readonly state: InstallState,
    readonly o: { readonly noWait: boolean; readonly persist: boolean },
  ) {}

  save(): void {
    if (this.o.persist) saveState(this.deps.home, this.state, this.secrets);
  }

  private iso(): string {
    return new Date(this.deps.now()).toISOString();
  }

  /** Counts a human step once per id (a re-run doesn't count it twice). */
  private seen(step: HumanStep): void {
    if (!this.state.humanSteps.some((h) => h.id === step.id)) this.state.humanSteps.push({ id: step.id, at: this.iso() });
    this.state.waiting = { id: step.id, title: step.title, say: step.say, ...(step.link ? { link: step.link } : {}), since: this.iso(), ...(this.o.noWait ? {} : { pid: this.deps.pid }) };
    this.save();
  }

  private done(step: HumanStep): void {
    const h = this.state.humanSteps.find((x) => x.id === step.id && !x.doneAt);
    if (h) h.doneAt = this.iso();
    this.state.waiting = null;
    this.save();
  }

  /**
   * Gets answers from a person: in a terminal, one prompt at a time;
   * without one, through the hand-off page. A token already in
   * CLOUDFLARE_API_TOKEN (set by the person, never by the agent) is used
   * instead of asking for one.
   */
  async collect(spec: HandoffSpec, step: (url: string) => HumanStep, countAs: HumanStep["id"] = "token"): Promise<Answers> {
    const fromEnv = this.deps.env["CLOUDFLARE_API_TOKEN"]?.trim();
    const preset: Answers = {};
    let fields = spec.fields;
    const tokenField = fields.find((f) => f.kind === "token");
    if (fromEnv && tokenField) {
      preset[tokenField.name] = new Secret(fromEnv);
      fields = fields.filter((f) => f !== tokenField);
    }
    const remember = (a: Answers) => {
      for (const v of Object.values(a)) if (v instanceof Secret) this.secrets.push(v);
      return a;
    };
    remember(preset);

    if (fields.length === 0) {
      const problem = spec.validate ? await spec.validate(preset) : null;
      if (problem) throw new Stop(`${problem} (The token came from CLOUDFLARE_API_TOKEN.)`);
      return preset;
    }

    const human = { ...step(""), id: countAs };
    if (this.deps.prompter) {
      const p = this.deps.prompter;
      this.seen(human);
      this.rep.human({ ...human, say: [...spec.intro] }, false);
      for (let attempt = 0; attempt < 3; attempt++) {
        const got: Answers = { ...preset };
        for (const f of fields) {
          if (f.kind === "token") {
            this.rep.note(`Make the token here (the boxes are already ticked): ${f.link}`);
            const token = new Secret((await p.hidden(`${f.label}: `)).trim());
            this.secrets.push(token);
            got[f.name] = token;
          } else if (f.kind === "check") {
            if ((await p.line(`${f.label} Type yes: `)).trim().toLowerCase() !== "yes") throw new Declined();
            got[f.name] = "yes";
          } else if (f.kind === "typed") {
            if ((await p.line(`${f.label}: `)).trim() !== f.mustEqual) throw new Declined("That didn't match, so nothing was changed.");
            got[f.name] = f.mustEqual;
          } else if (f.kind === "choice") {
            f.options.forEach((x, i) => this.rep.note(`  ${i + 1}. ${x.label}`));
            const n = Number((await p.line(`${f.label} (1-${f.options.length}): `)).trim());
            const pick = f.options[n - 1];
            if (!pick) throw new Declined();
            got[f.name] = pick.value;
          } else {
            got[f.name] = (await p.line(`${f.label}: `)).trim().slice(0, 320);
          }
        }
        const problem = spec.validate ? await spec.validate(got) : null;
        if (!problem) {
          this.done(human);
          return got;
        }
        this.rep.error("not_accepted", problem);
      }
      throw new Stop("Stopped after three tries. Run the same command again when you have the token.");
    }

    const validate = spec.validate;
    const session = await this.deps.handoff({ ...spec, fields, ...(validate ? { validate: (a: Answers) => validate({ ...preset, ...a }) } : {}) });
    const shown = { ...step(session.url), id: countAs };
    this.seen(shown);
    // Even with --no-wait this waits: nothing can happen without the
    // token, and only this process can receive it.
    this.rep.human(shown, true);
    try {
      const got = remember({ ...preset, ...(await session.answers) });
      this.done(shown);
      return got;
    } finally {
      session.close();
    }
  }

  /**
   * Waits for a person to do `step`, looking again every few seconds with
   * `check`. Returns at once if it's already done. With --no-wait it stops
   * instead (exit 20), and a re-run picks up here.
   */
  async waitUntil(step: HumanStep, check: () => Promise<boolean>): Promise<void> {
    if (await check()) return;
    this.seen(step);
    this.rep.human(step, !this.o.noWait);
    if (this.o.noWait) throw new WaitingForPerson(step, `Waiting for you: ${step.title}. Run the same command again when it's done.`);
    const deadline = this.deps.now() + (this.deps.waitMs ?? 30 * 60_000);
    while (this.deps.now() < deadline) {
      await this.deps.sleep(this.deps.pollMs ?? 5000);
      const ok = await check().catch((error: unknown) => {
        // Cloudflare busy for a moment: look again. Anything else stops.
        if (error instanceof CloudflareError && error.kind === "unavailable") return false;
        throw error;
      });
      if (ok) {
        this.done(step);
        return;
      }
    }
    throw new WaitingForPerson(step, `Stopped waiting for: ${step.title}. Run the same command again when it's done.`);
  }
}
