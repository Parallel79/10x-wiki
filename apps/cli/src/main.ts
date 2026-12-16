/**
 * `npx 10x-wiki <install|doctor|uninstall>` (D77). Wires the real world
 * (the network, this computer's terminal, the home folder) into the
 * commands, and turns their outcome into an exit code:
 *   0 done (doctor: green) · 1 failed · 2 bad arguments · 3 the person said no
 *   20 waiting for a person (run the same command again once they're done)
 */
import { homedir } from "node:os";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { randomBytes } from "node:crypto";
import { CloudflareError, type Release } from "@10x-wiki/adapter-cloudflare-api";
import { Refused } from "@10x-wiki/core";
import { doctor, printReport } from "./doctor";
import { startHandoff, HandoffTimeout } from "./handoff";
import { install } from "./install";
import { Reporter, type Io } from "./report";
import { Declined, Stop, UsageError, WaitingForPerson, type Deps, type Prompter } from "./run";
import { NAME } from "./state";
import { uninstall } from "./uninstall";

export const HELP = `10x Wiki installer

  npx 10x-wiki install    [--name 10x-wiki] [--admin-email you@company.com] [--subdomain acme] [--account <id>] [--json] [--no-wait]
  npx 10x-wiki doctor     [--name 10x-wiki] [--url https://…workers.dev] [--deep] [--json]
  npx 10x-wiki uninstall  [--name 10x-wiki] [--json]

Never put a token on the command line. The installer asks for it on a page
on this computer (or in this terminal), and keeps it only while it runs.

Exit codes: 0 done (doctor: green), 1 failed, 2 bad arguments, 3 stopped by you,
20 waiting for you (run the same command again when that step is done).
Agents: read https://github.com/Parallel79/10x-wiki/blob/stable/docs/guide/install-with-your-agent.md first.`;

export async function main(argv: readonly string[], deps: Deps): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        name: { type: "string", default: "10x-wiki" },
        "admin-email": { type: "string" },
        subdomain: { type: "string" },
        account: { type: "string" },
        url: { type: "string" },
        json: { type: "boolean", default: false },
        "no-wait": { type: "boolean", default: false },
        deep: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
        token: { type: "string" },
      },
    });
  } catch (error) {
    deps.io.err(`${error instanceof Error ? error.message : "Bad arguments."}\n\n${HELP}`);
    return 2;
  }
  const { values: v, positionals } = parsed;
  const command = positionals[0] ?? (v.version ? "version" : "help");
  const rep = new Reporter(deps.io, v.json === true);
  if (v.token !== undefined) {
    // Refused on purpose: a token on the command line ends up in the chat and in shell history.
    rep.error("token_on_command_line", "Don't put the token on the command line: it would end up in the chat and your shell history. Run the command without it; it asks for the token on a page on this computer. Then delete that token in Cloudflare and make a new one.");
    return 2;
  }
  if (command === "help" || v.help) {
    deps.io.out(HELP);
    return 0;
  }
  if (command === "version") {
    deps.io.out(deps.release.version);
    return 0;
  }
  const name = String(v.name).trim().toLowerCase();
  try {
    if (!NAME.test(name)) throw new UsageError("--name can have lowercase letters, numbers and dashes, and can't start or end with a dash.");
    switch (command) {
      case "install":
        return await install(deps, rep, {
          name,
          noWait: v["no-wait"] === true,
          ...(v["admin-email"] ? { adminEmail: v["admin-email"] } : {}),
          ...(v.subdomain ? { subdomain: v.subdomain.toLowerCase() } : {}),
          ...(v.account ? { account: v.account } : {}),
        });
      case "doctor": {
        const report = await doctor(deps, rep, { name, deep: v.deep === true, ...(v.url ? { url: v.url } : {}) });
        if (rep.json) rep.document(report);
        else printReport(rep, report);
        return report.green ? 0 : 1;
      }
      case "uninstall":
        return await uninstall(deps, rep, { name });
      default:
        throw new UsageError(`Unknown command "${command}".`);
    }
  } catch (error) {
    return failure(rep, error);
  }
}

function failure(rep: Reporter, error: unknown): number {
  if (error instanceof UsageError) {
    rep.error("usage", `${error.message}\n\n${HELP}`);
    return 2;
  }
  if (error instanceof Declined) {
    rep.error("declined", error.message);
    return 3;
  }
  if (error instanceof WaitingForPerson) {
    rep.error("waiting_for_person", error.message, error.step.id);
    return 20;
  }
  if (error instanceof HandoffTimeout) {
    rep.error("page_timed_out", error.message);
    return 20;
  }
  if (error instanceof Stop || error instanceof Refused || error instanceof CloudflareError) {
    rep.error(error instanceof CloudflareError ? `cloudflare_${error.kind}` : "stopped", error.message);
    return 1;
  }
  // Unknown errors: their name only. A message from deep inside a library could hold anything.
  rep.error("unexpected", `Something unexpected went wrong (${error instanceof Error ? error.name : "unknown"}). Run the same command again: anything already done is skipped.`);
  return 1;
}

// ── The real world ──────────────────────────────────────────────────────

function terminalPrompter(): Prompter | null {
  if (!process.stdin.isTTY || !process.stderr.isTTY) return null;
  return {
    line: (question) =>
      new Promise((resolve) => {
        const rl = createInterface({ input: process.stdin, output: process.stderr });
        rl.question(question, (answer) => {
          rl.close();
          resolve(answer);
        });
      }),
    hidden: (question) =>
      new Promise((resolve, reject) => {
        const stdin = process.stdin;
        process.stderr.write(question);
        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding("utf8");
        let typed = "";
        const finish = (ok: boolean) => {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          process.stderr.write("\n");
          if (ok) resolve(typed);
          else reject(new Declined());
        };
        const onData = (chunk: string) => {
          for (const ch of chunk) {
            if (ch === "\r" || ch === "\n") return finish(true);
            if (ch === "\u0003") return finish(false);
            if (ch === "\u007f" || ch === "\b") typed = typed.slice(0, -1);
            else if (ch >= " ") typed += ch;
          }
        };
        stdin.on("data", onData);
      }),
  };
}

export function realDeps(release: Release): Deps {
  const io: Io = { out: (l) => process.stdout.write(`${l}\n`), err: (l) => process.stderr.write(`${l}\n`) };
  return {
    io,
    prompter: terminalPrompter(),
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    env: process.env,
    home: homedir(),
    release,
    handoff: startHandoff,
    nodeVersion: process.version,
    random: () => randomBytes(4).toString("hex").slice(0, 6),
    pid: process.pid,
    alive: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
      }
    },
  };
}
