import type { Principal } from "./identity";

/**
 * Permissions interface (spec 2.2). Only membership exists so far; S3 adds
 * roleFor, setRole, removeMember and listMembers, following spec 2.3.
 */
export interface Permissions {
  /**
   * Whether this person belongs to the install at all. Unknown people get
   * nothing (spec 5), however they signed in.
   */
  isMember(principal: Principal): Promise<boolean>;
}
