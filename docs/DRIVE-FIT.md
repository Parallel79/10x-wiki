# How a Google shared drive adapter would meet the interfaces (S3)

The interfaces are in `packages/interfaces/src`. This note maps every operation to Drive API v3 and flags where an interface assumes Git or server-owned permissions. It is a paper check for D1 to D3 (spec 12), not a design.

Drive facts were checked against Google's docs on 2026-12-04 (files.update, manage-revisions, ref-roles, manage-shareddrives, search terms, properties, manage-changes). Items marked *verify* were not stated there and must be confirmed in the D1 to D3 spike.

## Shape
- **Bundle:** one shared drive. Bundle id `drive:<sharedDriveId>`.
- **Page:** one file stored as `text/markdown` (blob content, not a Google Doc), placed in folders that mirror its path.
- **Our own data:** kept in a hidden `.10x/` folder inside the drive, so it travels with the bundle:
  - `bundle.json`: description, audience, owner, personal flag;
  - one JSON change record per change;
  - a journal for writes that are in progress.
- **Who acts:** every call runs as the person, with their Google token (`Identity.storageCredential`). There is no service identity (spec 3). Drive enforces access on every call, and Drive's own history shows the real person.

## Storage
| Operation | Drive |
|---|---|
| `listBundles` | `drives.list` as the person, keeping only drives that contain `.10x/bundle.json`. |
| `createBundle` | `drives.create` with a `requestId` (an idempotency key, so a retry does not create a second drive), then write `bundle.json`. A Workspace admin can stop users creating shared drives, so `capabilities.createsBundles` may be false. A personal bundle is a shared drive with one member. |
| `read` | Resolve the path to a file id by walking folders, then `files.get?alt=media` for the content and `headRevisionId` as the revision (*verify* that it is set for blob files). Content comes back byte for byte. |
| `list` | `files.list` with `driveId`, `corpora=drive`, under the prefix folder, returning path and `headRevisionId`. |
| `applyChange` | Taken under the bundle lock. (1) Fetch every target's `headRevisionId` and compare it with the base revision. Any mismatch refuses with `stale`. (2) Write a journal holding the before revision and before content of every path. (3) `files.create` / `files.update` / trash each page. (4) Write the change record, then delete the journal. A crash leaves the journal behind, and the next lock holder rolls the pages back from it before doing anything else. |
| `listChanges` | Read the change records in `.10x/changes/` (index them in our Durable Object for speed; the index can be rebuilt). Filter on `since` and `sourceId`. |
| `getChange` | The change record, which holds the before and after revision of every path. |
| `revertChange` | Compare each touched page's current `headRevisionId` with the record's after revision; any difference is a `conflict`. Edits made in Drive itself count. If none differ, write the before content back as a new change. Before content comes from the change record, not from Drive's revision history (see flag 3). |
| `export` | Download every page, plus `bundle.json` and the change records. |

`capabilities.externalEdits` is true. Reads always go to Drive, so they reflect current storage (rule 4). Edits made in Drive have no change record, so `listChanges` misses them; the interface already says so. `changes.list` with `driveId` can show them later if the web app should.

## Permissions
`managesMembers` is true when the install may change drive membership, and false when IT manages Drive access and we only read it.

| Operation | Drive |
|---|---|
| `roleFor(ctx, bundle)` | `drives.get` as the caller (`ctx.credential`), reading the capabilities it returns (`canManageMembers`, `canEdit`, and so on). Role mapping: organizer → admin; fileOrganizer or writer → contributor; commenter or reader → viewer. Group and domain membership is resolved by Drive. |
| `roleFor(ctx, INSTALL)`, `isMember(ctx)` | Drive has no install. These stay with our member registry (see flag 1). |
| `setRole(ctx, bundle, …)` | `permissions.create` on the drive (`supportsAllDrives`), as the calling admin. Only an organizer may add members, and Drive enforces that. Contributor maps to `writer`, not `fileOrganizer`, because fileOrganizer can also share and move items. |
| `removeMember(ctx, bundle, id)` | `permissions.delete`, as the calling admin. The member id is Drive's permission id (*verify* that it is the same for one user across drives). |
| `removeMember(ctx, INSTALL, id)` | Remove from the registry, then from each drive. The Drive calls cannot be all or nothing; report any that fail. |
| `listMembers(ctx, bundle)` | `permissions.list` on the drive, as the caller. It can return groups and whole domains, not only people (see flag 4). |

## Identity
Google sign-in. `storageCredential(principal)` returns the person's short-lived Google access token, refreshed from a refresh token that we must store encrypted. That is new secret handling (Access needed none). `revoke` ends our sessions and also revokes the Google token.

## Search
`files.list` with `q = fullText contains '…'`, `corpora=drive` and `driveId`, one call per bundle named, run as the person, so Drive's own permissions apply. Drive returns no snippets, so for each hit either download the page and cut a snippet, or skip native search and keep our own index (`capabilities.native` false). Our index has to learn about Drive-side edits from `changes.list`.

## Coordination
Same as Artifacts: one Durable Object per bundle. It orders writes through our app only. People editing in Drive bypass it; see flag 2.

## Flags: where an interface assumes Git or server-owned permissions
1. **Permissions had no caller credential (server-owned). Fixed (D26).** In Drive every permission call must run as someone, and with no service identity that someone is the caller. Originally `roleFor` and `isMember` took only a principal, `setRole` and `removeMember` only `{ by }`, and `listMembers` nothing, so member admin could not work on Drive. Every Permissions method now takes the caller's context `{ principal, credential }`, as Storage and Search do. Core fills the credential from `Identity.storageCredential`. Drive then refuses a member change from a non-organizer on its own, as well as core refusing it. The permissions suite lets a harness supply the context per person (`contextFor`), so a Drive harness can pass real tokens.
2. **`applyChange` all or nothing (Git-shaped).** Git pushes a commit atomically. Drive has no conditional write (no If-Match or expected revision on `files.update`) and no multi-file transaction. So on Drive:
   - Against writes from our app, the lock plus the journal gives all or nothing, though a reader can see half a change until rollback runs. That matches spec test D3, "recoverable".
   - Against someone editing in Drive between our revision check and our write, the edit can be overwritten. The window is short and narrower than it sounds. After writing, the adapter can list revisions and restore if an unexpected one appeared in between. That detects the overwrite and repairs it, but does not prevent it.

   The interface can stay. The guarantee is weaker on Drive, and the conformance suite cannot prove it (its `editOutside` hook runs between calls, not during one).
3. **Undo through old revisions (Git keeps history forever; Drive does not).** Drive keeps old blob revisions about 30 days, or fewer once a file has 100. `keepForever` is capped at 200 per file, and the regenerated index and log pages would reach that cap. So the Drive adapter must store before content itself (in the change record or as content-addressed blobs under `.10x/`). The interface needs no change; `ChangeDetail` exposes revision ids only.
4. **`Member` is a person with an email (server-owned).** Drive members can be Google groups or whole domains, and IT may manage them. `listMembers` on Drive needs `Member` to carry a kind (person, group or domain) or to leave those out. Not needed for Artifacts; decide when the Drive adapter starts.
5. **Paths are unique keys (Git-shaped).** In Drive, two files in one folder can share a name, and people can rename or move files outside the app. The adapter must treat a duplicate name as an error (shown by the doctor check) and refuse to write to that path. The interface can stay.
6. **Bundle details live with the bundle (fine for both).** A shared drive has a name but no description or audience field, and no single owner. These go in `.10x/bundle.json`; `owner` is whoever created it through us.

No other interface assumes Git: revisions, change ids and member ids are opaque strings, and the before and after revisions in `ChangeDetail` map to `headRevisionId` as easily as to blob hashes.
