import { auditConformance, coordinationConformance, permissionsConformance, searchConformance, storageConformance } from "@10x-wiki/conformance";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemoryStorage } from "./index";

storageConformance("memory", async () => {
  const storage = new MemoryStorage({ externalEdits: true });
  return {
    storage,
    failNextWriteAfter: (n) => storage.failNextWriteAfter(n),
    editOutside: (bundle, path, content) => storage.editOutside(bundle, path, content),
  };
});
permissionsConformance("memory", async () => ({ permissions: new MemoryPermissions() }));
permissionsConformance("memory, members managed elsewhere", async () => ({ permissions: new MemoryPermissions({ managesMembers: false }) }));
searchConformance("memory", async () => ({ search: new MemorySearch() }));
coordinationConformance("memory", async () => ({ coordination: new MemoryCoordination() }));
auditConformance("memory", async () => ({ audit: new MemoryAudit() }));
