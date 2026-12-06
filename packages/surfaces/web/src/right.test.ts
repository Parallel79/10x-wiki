/** The right panel's log lines (UI-SPEC answer 1): plain text, newest first, nothing becomes markup. */
import { describe, expect, it } from "vitest";
import { logLines } from "./right";

const LOG = `# Leadership: log
Written by 10x Wiki after every change. Newest first.

## 2026-12-06
- **edit** Pricing: 1 page changed (bo)
- **sync** [Board call](../raw/2026-12-04-board.md): 2 pages created (ana)

## 2026-12-05
- **save** <script>alert(1)</script>: 1 page created (ana)
`;

describe("logLines", () => {
  it("reads the newest entries as plain text, with their day", () => {
    expect(logLines(LOG)).toEqual([
      { day: "2026-12-06", text: "edit Pricing: 1 page changed (bo)" },
      { day: "2026-12-06", text: "sync Board call: 2 pages created (ana)" },
      { day: "2026-12-05", text: "save <script>alert(1)</script>: 1 page created (ana)" }, // escaped when rendered
    ]);
  });
  it("stops at the limit", () => {
    expect(logLines(LOG, 1)).toHaveLength(1);
    expect(logLines("")).toEqual([]);
  });
});
