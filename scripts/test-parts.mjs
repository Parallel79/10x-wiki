// Shares the test files over CI's parts by how long they take (D194). Vitest's
// own way gives each part the same number of files, whatever their times.
//
// vitest.config.ts uses it. Without --shard it changes nothing.
//
// SECONDS is what each slow file took in CI, to the nearest few seconds. Only
// the proportions matter, so a slower or faster runner doesn't make it wrong.
// A file that isn't listed counts as 1 second: it still runs, in exactly one
// part. List it when the CI log shows it takes more than about 10 seconds.
import { relative } from "node:path";
import { BaseSequencer } from "vitest/node";

export const SECONDS = {
  "apps/worker/src/skills-tools.test.ts": 146,
  "apps/worker/src/web-skills-page.test.ts": 129,
  "apps/worker/src/wiki.test.ts": 124,
  "apps/worker/src/web-skills-review.test.ts": 117,
  "apps/worker/src/web-edit.test.ts": 115,
  "apps/worker/src/web-skills.test.ts": 114,
  "apps/worker/src/skills.test.ts": 114,
  "apps/worker/src/brief.test.ts": 99,
  "apps/worker/src/skills-out-of-use.test.ts": 98,
  "apps/worker/src/skills-publish.test.ts": 86,
  "apps/worker/src/web-skills-library.test.ts": 84,
  "apps/worker/src/adapters.test.ts": 46,
  "apps/worker/src/worker.test.ts": 46,
  "apps/worker/src/web-health.test.ts": 45,
  "apps/worker/src/web-session.test.ts": 40,
  "apps/worker/src/export.test.ts": 39,
  "apps/worker/src/raw-search.test.ts": 38,
  "apps/worker/src/health-check.test.ts": 34,
  "apps/worker/src/sync.test.ts": 31,
  "apps/worker/src/admin.test.ts": 30,
  "apps/worker/src/web-export.test.ts": 18,
  "apps/worker/src/artifacts.test.ts": 14,
  "apps/worker/src/web-forms.test.ts": 14,
  "packages/core/src/sources.test.ts": 14,
  "apps/worker/src/health.test.ts": 12,
};

export const secondsOf = (path) => SECONDS[path] ?? 1;

/** Longest first; the path settles a tie, so every runner gets the same order. */
const longestFirst = (a, b) => secondsOf(b) - secondsOf(a) || (a < b ? -1 : a > b ? 1 : 0);

/** The paths in `count` parts: each file, longest first, goes to the part with the least so far. */
export function parts(paths, count) {
  const out = Array.from({ length: count }, () => ({ seconds: 0, paths: [] }));
  for (const path of [...paths].sort(longestFirst)) {
    const least = out.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.paths.push(path);
    least.seconds += secondsOf(path);
  }
  return out;
}

export class TimedSequencer extends BaseSequencer {
  #path(spec) {
    return relative(this.ctx.config.root, spec.moduleId).replaceAll("\\", "/");
  }

  async shard(files) {
    const { index, count } = this.ctx.config.shard;
    const mine = new Set(parts(files.map((f) => this.#path(f)), count)[index - 1].paths);
    return files.filter((f) => mine.has(this.#path(f)));
  }

  /** In a part, the longest files start first, so none is left running alone at the end. */
  async sort(files) {
    const sorted = await super.sort(files);
    if (!this.ctx.config.shard) return sorted;
    // Vitest's order between projects stays; only files of the same project move.
    const projects = [...new Set(sorted.map((f) => f.project))];
    return projects.flatMap((p) => sorted.filter((f) => f.project === p).sort((a, b) => longestFirst(this.#path(a), this.#path(b))));
  }
}
