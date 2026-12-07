/**
 * The shared conformance suites (spec 2.3 rule 7). Every adapter's tests call
 * these with a factory that returns a fresh, empty adapter. Test-only: never
 * imported by shipped code.
 */
export { storageConformance, type StorageHarness } from "./storage";
export { permissionsConformance, type PermissionsHarness } from "./permissions";
export { searchConformance, type SearchHarness } from "./search";
export { coordinationConformance, type CoordinationHarness } from "./coordination";
export { auditConformance, type AuditHarness } from "./audit";
export { settingsConformance, type SettingsHarness } from "./settings";
