import { describe, expect, it } from "vitest";
import { ping } from "./index";

describe("ping", () => {
  it("reports the service and version", () => {
    expect(ping("1.2.3")).toEqual({ ok: true, service: "10x-wiki", version: "1.2.3" });
  });
});
