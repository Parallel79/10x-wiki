/**
 * The calls the CLI's uninstall and connection check use (D79, D80):
 * deleting a Worker (with force, for its Durable Objects), a KV namespace,
 * Access policies and login methods, Artifacts repos and namespaces;
 * listing KV key names. Each checked against the fake's permissions, and
 * a delete of something already gone counts as done.
 */
import { describe, expect, it } from "vitest";
import { CloudflareApi, CloudflareError, deploy, FakeCloudflare, tokenGrants, tokenTemplateLink, type Release } from "./index";

const TOKEN = "u".repeat(40);
const NARROW = "n".repeat(40);

function setup() {
  const cf = new FakeCloudflare();
  const a = cf.addAccount("acct1", { subdomain: "acme", org: { name: "acme", auth_domain: "acme.cloudflareaccess.com" } });
  cf.addToken(TOKEN, ["acct1"], tokenGrants("uninstall"));
  cf.addToken(NARROW, ["acct1"], tokenGrants("uninstall").filter((g) => !g.startsWith("artifacts")));
  return { cf, a, api: new CloudflareApi(TOKEN, { fetch: cf.fetch }), narrow: new CloudflareApi(NARROW, { fetch: cf.fetch }) };
}

describe("removing an install's parts", () => {
  it("deletes a Worker with force, so its Durable Objects go too; already gone is fine", async () => {
    const { cf, a, api } = setup();
    cf.addScript("acct1", "10x-wiki", [{ name: "MEMBERS", type: "durable_object_namespace", class_name: "MemberRegistry" }]);
    await api.deleteScript("acct1", "10x-wiki");
    expect(a.scripts.size).toBe(0);
    expect(cf.calls.at(-1)).toBe("DELETE /accounts/acct1/workers/scripts/10x-wiki");
    await api.deleteScript("acct1", "10x-wiki"); // 404: done already
  });

  it("deletes a KV namespace and lists key names by prefix (names only)", async () => {
    const { cf, a, api } = setup();
    const ns = await api.createKvNamespace("acct1", "10x-wiki-oauth-kv");
    cf.addKvKey("acct1", ns.id, "grant:u1:g1");
    cf.addKvKey("acct1", ns.id, "client:c1");
    expect(await api.kvKeyNames("acct1", ns.id, "grant:")).toEqual(["grant:u1:g1"]);
    await api.deleteKvNamespace("acct1", ns.id);
    expect(a.kv).toEqual([]);
    await api.deleteKvNamespace("acct1", ns.id);
  });

  it("deletes Artifacts repos, then the empty namespace; a missing namespace lists as empty", async () => {
    const { cf, a, api } = setup();
    expect(await api.artifactRepos("acct1", "10x-wiki")).toEqual([]);
    cf.addArtifactRepo("acct1", "10x-wiki", "b-1234abcd");
    cf.addArtifactRepo("acct1", "10x-wiki", "doctor");
    expect((await api.artifactRepos("acct1", "10x-wiki")).map((r) => r.name).sort()).toEqual(["b-1234abcd", "doctor"]);
    await expect(api.deleteArtifactNamespace("acct1", "10x-wiki")).rejects.toMatchObject({ kind: "conflict" }); // not empty yet
    await api.deleteArtifactRepo("acct1", "10x-wiki", "b-1234abcd");
    await api.deleteArtifactRepo("acct1", "10x-wiki", "doctor");
    await api.deleteArtifactNamespace("acct1", "10x-wiki");
    expect(a.artifacts.size).toBe(0);
  });

  it("without Artifacts permission, reading repos is refused in plain words", async () => {
    const { cf, narrow } = setup();
    cf.addArtifactRepo("acct1", "10x-wiki", "doctor");
    const error = await narrow.artifactRepos("acct1", "10x-wiki").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CloudflareError);
    expect((error as CloudflareError).kind).toBe("permission");
    expect((error as CloudflareError).message).not.toContain(NARROW);
  });

  it("deletes an Access policy and a login method", async () => {
    const { a, api } = setup();
    const otp = await api.createOneTimePin("acct1");
    const policy = await api.createAllowEveryonePolicy("acct1", "p");
    await api.deleteAccessPolicy("acct1", policy.id);
    await api.deleteIdentityProvider("acct1", otp.id);
    expect(a.policies).toEqual([]);
    expect(a.idps).toEqual([]);
  });

  it("the uninstall token link ticks only what removing needs, Artifacts included", () => {
    const link = decodeURIComponent(tokenTemplateLink("uninstall"));
    expect(link).toContain('"key":"artifacts","type":"edit"');
    expect(link).toContain("10x Wiki uninstall (delete after use)");
    expect(tokenGrants("uninstall")).not.toContain("billing:read");
    expect(tokenGrants("install")).not.toContain("artifacts:edit"); // the install token stays as narrow as before
  });

  it("deploy without an installer address leaves INSTALLER_URL out", async () => {
    const cf = new FakeCloudflare();
    cf.addAccount("acct1", { subdomain: "acme" });
    cf.addToken(TOKEN, ["acct1"], tokenGrants("install"));
    const release: Release = { version: "0.2.0", mainModule: "index.js", modules: [{ name: "index.js", content: "export default {}", type: "application/javascript+module" }], assets: [], compatibilityDate: "2026-12-04", compatibilityFlags: [], exports: {}, durableObjects: [] };
    await deploy(new CloudflareApi(TOKEN, { fetch: cf.fetch }), release, { accountId: "acct1", script: "w", installerUrl: "" });
    const names = cf.accounts.get("acct1")!.scripts.get("w")!.settings.bindings.map((b) => b["name"]);
    expect(names).toEqual(["OAUTH_KV", "ARTIFACTS"]);
  });
});
