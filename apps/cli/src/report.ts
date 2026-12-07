/**
 * Everything the CLI says. Plain text for a person, or with --json one
 * JSON object per line on stdout for an agent. Nothing here ever receives
 * a secret: callers pass ids, addresses and plain words only, and a Secret
 * that slipped in would print as "[hidden]".
 */
import type { HumanStep } from "./texts";

export interface Io {
  out(line: string): void;
  err(line: string): void;
}

export type StepStatus = "start" | "done" | "skipped";

export interface Summary {
  readonly name: string;
  readonly workerUrl: string;
  readonly connectorUrl: string;
  readonly created: readonly string[];
  readonly kept: readonly string[];
  readonly monthlyCost: readonly string[];
  readonly minutes: number;
  readonly humanSteps: number;
  readonly next: readonly string[];
  readonly uninstall: string;
}

export class Reporter {
  constructor(
    private readonly io: Io,
    readonly json: boolean,
  ) {}

  step(id: string, status: StepStatus, text: string): void {
    if (this.json) return this.emit({ type: "step", id, status, text });
    if (status === "start") return this.io.out(`… ${text}`);
    this.io.out(`${status === "done" ? "✓" : "·"} ${text}${status === "skipped" ? " (already done)" : ""}`);
  }

  human(h: HumanStep, waiting: boolean): void {
    if (this.json) return this.emit({ type: "human", id: h.id, title: h.title, say: h.say, ...(h.link ? { link: h.link } : {}), waiting });
    this.io.out("");
    this.io.out(`▶ For you: ${h.title}`);
    for (const line of h.say) this.io.out(`  ${line}`);
    if (waiting) this.io.out("  Waiting… (this carries on by itself; Ctrl+C stops it, and running it again picks up here)");
    this.io.out("");
  }

  note(text: string): void {
    if (this.json) return this.emit({ type: "note", text });
    this.io.out(text);
  }

  error(code: string, message: string, step?: string): void {
    if (this.json) return this.emit({ type: "error", code, message, ...(step ? { step } : {}) });
    this.io.err(`✗ ${message}`);
  }

  summary(s: Summary): void {
    if (this.json) return this.emit({ type: "summary", ...s });
    const o = (l = "") => this.io.out(l);
    o();
    o(`10x Wiki "${s.name}" is installed.`);
    o(`  Worker URL:    ${s.workerUrl}`);
    o(`  Connector URL: ${s.connectorUrl}`);
    o();
    o("Created:");
    for (const c of s.created) o(`  • ${c}`);
    if (s.kept.length) {
      o("Already there (left as it was):");
      for (const c of s.kept) o(`  • ${c}`);
    }
    o();
    o("Monthly cost:");
    for (const c of s.monthlyCost) o(`  • ${c}`);
    o();
    o(`Took ${s.minutes} min, with ${s.humanSteps} step${s.humanSteps === 1 ? "" : "s"} done by you.`);
    o();
    o("Next:");
    for (const c of s.next) o(`  • ${c}`);
    o();
    o(`To remove it: ${s.uninstall}`);
  }

  /** One finished JSON document (doctor --json). */
  document(value: unknown): void {
    this.io.out(JSON.stringify(value, null, this.json ? 0 : 2));
  }

  private emit(event: Record<string, unknown>): void {
    this.io.out(JSON.stringify(event));
  }
}
