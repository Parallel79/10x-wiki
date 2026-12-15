import { auditConformance, coordinationConformance, permissionsConformance, searchConformance, settingsConformance, storageConformance } from "@10x-wiki/conformance";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "./index";

storageConformance("memory", async () => {
  const storage = new MemoryStorage({ externalEdits: true });
  return {
    storage,
    failNextWriteAfter: (n) => storage.failNextWriteAfter(n),
    editOutside: (bundle, path, content) => storage.editOutside(bundle, path, content),
  };
});
permissionsConformance("memory", async () => {
  let now = Date.now();
  return { permissions: new MemoryPermissions({ now: () => now }), passDays: async (days) => void (now += days * 86_400_000) };
});
permissionsConformance("memory, members managed elsewhere", async () => ({ permissions: new MemoryPermissions({ managesMembers: false }) }));
searchConformance("memory", async () => ({ search: new MemorySearch() }));
coordinationConformance("memory", async () => ({ coordination: new MemoryCoordination() }));
auditConformance("memory", async () => ({ audit: new MemoryAudit() }));
settingsConformance("memory", async () => ({ settings: new MemorySettings() }));
