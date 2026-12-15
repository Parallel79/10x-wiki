---
type: reference
title: "10x Wiki connection reach without reconnecting: spec"
description: "Spec and staged build plan so a person can let a connected AI app change a memory bank without disconnecting and connecting again: reach in the member registry, a Change form, a tick box on New memory bank, and a one-click Allow link."
tags: [project, active]
generated:
  by: "executive"
  at: "2026-12-14"
aliases: ["connection reach spec", "change reach without reconnecting"]
sources:
  - resource: "session:2026-12-14"
  - resource: "docs/SPEC.md (sections 5, 8, 11), docs/security/FIX-PLAN.md (F3, F4, F12), D89, D129"
---

# 10x Wiki connection reach without reconnecting: spec

*v0.2, 14 December 2026. Approved 14 December 2026: every recommendation in section 5 (D139–D145). Built stage by stage: see section 7. Read with the MVP spec (`docs/SPEC.md`), the security fix plan (`docs/security/FIX-PLAN.md`, F3 and F4) and D89 and D129. Where this spec and the code disagree, the build agent stops and asks.*

## 1. Why

When a person connects an AI app, they choose what it may read and what it may change (F3, D89). Reading defaults to every memory bank, including later ones. Changing is a fixed list: by default, only their personal memory bank.

So, the reported case (14 December): someone creates a memory bank in the web app as its first admin, then asks Claude to save to it. Claude is refused. Today the only fix is to disconnect the app under Connected apps, connect again, and tick the new memory bank. D129 made the AI explain this, but the person still has to reconnect.

**The requirement:** a person never needs to disconnect and reconnect to let an app change a memory bank they can change.

## 2. What it does, in one paragraph

Each connection's reach moves out of its sign-in record and into the member registry. The registry is the strongly consistent store every request already checks for membership (spec 5). Every request reads the reach there, so a change applies to the next request. The person then has three ways to widen an app's reach, all in the web app:
- a **Change** form under Connected apps;
- a tick box on **New memory bank** ("Let your AI apps change it");
- a one-click **Allow** page, linked from the AI's refusal.

The AI can never widen its own reach. It can only hand the person a link to a page where they confirm.

## 3. Scope

**In:**
- Reach stored in the member registry, keyed by the OAuth grant id, and read on every request in the call that already checks the session key.
- Moving existing connections across when their token renews, so nobody signs in again.
- Removing a connection's reach when it is disconnected, on sign out everywhere, and when its member is removed.
- The Change form (for AI apps and Obsidian devices), the New memory bank tick box, and the Allow page.
- The MCP texts that point to them: the `read_only` refusal, the `list_bundles` note and the brief's line (D129).
- An audit entry for each reach change, guide pages, and manual checks.

**Out:**
- Any change to what a reach means, or to the default chosen when connecting (D89).
- Widening reach from MCP. Access is granted in the web app only (spec 8).
- An "every memory bank I can change, including later ones" option (D-C5).
- Changing roles. A reach never gives more than the person's own role.
- Scheduled connections (S9). They will use the same store when they're built.
- Deploying. Live checks run on the test account first, and only after you say go.

## 4. What I checked before designing

| Question | Finding | Where |
|---|---|---|
| Where is a connection's reach kept today? | In the session record that `startSession` returns. The host stores it as the OAuth grant's props, which the library encrypts. A copy goes in the grant's metadata, unencrypted, to list it under Connected apps (F4). | `packages/core/src/session.ts` (`startSession`, `resume`); `apps/worker/src/worker.ts` (`afterReach`); `apps/worker/src/sessions.ts` (`GrantMetadata`) |
| Can the server change a grant's props later? | **No.** Props are encrypted with a key wrapped by the grant's tokens, so the server can't read or rewrite them without a token. The library has no method to update a grant. Props can only be replaced through `tokenExchangeCallback` (`newProps`), at the code exchange or at a renewal. | `@cloudflare/workers-oauth-provider` 1.4.0 (`wrapKeyWithToken`, `TokenExchangeCallbackResult.newProps`) |
| How often does a token renew? | Access tokens last an hour (`accessTokenTTL: 3600`). A grant ends after 30 days, whatever happens. | `apps/worker/src/worker.ts` |
| Does the server know the grant id? | **Yes, in the callback:** `tokenExchangeCallback` receives `grantId` at the code exchange and at every renewal. `completeAuthorization` doesn't return it. Connected apps lists grants by the same id. | library types (`TokenExchangeCallbackOptions.grantId`); `apps/worker/src/sessions.ts` (`listSessions`) |
| Does every request already reach the registry? | **Yes.** `resume` calls `permissions.sessionKey` on every request and renewal (F12). The reach can come back in the same call, with no extra round trip. | `packages/core/src/session.ts`; `packages/adapters/member-registry/src/index.ts` (`sessionKey`) |
| Who creates memory banks? | Install admins only, naming a first admin who may be someone else. So "Let your AI apps change it" applies only when the creator names themselves. | `packages/core/src/members.ts` (`createBundle`) |
| What does Connected apps do today? | It lists connections and disconnects them, for the person and for install admins. It has no edit form. | `packages/surfaces/web/src/connections.ts` |

Nothing in current vendor docs contradicts the spec.

## 5. Decisions for you (my recommendation for each)

### D-C1. Which ways to widen reach?
| Option | Covers |
|---|---|
| **Change** under Connected apps | Every case, including a role someone else gives you later |
| Tick box on **New memory bank** | The reported case, in the same step that makes the memory bank |
| **Allow** link from the AI's refusal | The moment the AI is refused, in one click |

**My recommendation: all three.** They share one store and one core function, so the second and third are small once the first exists.

**Answered 14 December 2026: as recommended (D140).**

### D-C2. On New memory bank, are your AI apps ticked by default?
The box shows only when you name yourself as first admin. It lists your AI app connections. Obsidian devices aren't listed: they sync a folder, so a new memory bank isn't theirs to change yet.

**My recommendation: ticked.** You can see the box as you create, and the memory bank starts empty. Unticked would bring back the surprise this spec exists to remove.

**Answered 14 December 2026: as recommended (D141).**

### D-C3. May install admins change someone else's connection?
Install admins can already see and disconnect anyone's connections (F4).

**My recommendation: no.** They keep Disconnect. Only the person widens or narrows their own app. Widening someone else's app is the kind of access change the person should make themselves.

**Answered 14 December 2026: as recommended (D142).**

### D-C4. Record reach changes in the audit log?
**My recommendation: yes.** Add a new action, `connection_reach`. It records the person, the app's host and the memory banks added to or removed from reading and changing. No content, the same as role changes.

**Answered 14 December 2026: as recommended (D143).**

### D-C5. Also add "every memory bank I can change, including later ones" when connecting?
The code already accepts `write: "all"`, so it's about a day's work. But each person would reconnect once to choose it, and anyone who ticks it gives up D89's protection: a planted instruction could then make an AI copy a restricted memory bank into a wider one.

**My recommendation: no.** With D-C1, nobody needs it.

**Answered 14 December 2026: as recommended (D144).**

### D-C6. Should the AI's texts carry the Allow link?
The `read_only` refusal for a connection, the `list_bundles` note and the brief's line (D129) would say: "To let this app change it, the person opens <link>". No new fields (D76), and the server instructions don't change.

**My recommendation: yes.** The link grants nothing: it opens a page where the signed-in person confirms.

**Answered 14 December 2026: as recommended (D145).**

## 6. Design

### 6.1 Where reach lives (member registry)
- A new table in the registry Durable Object: `connection_reach (grant TEXT PRIMARY KEY, member TEXT NOT NULL, read TEXT NOT NULL, write TEXT NOT NULL, updated TEXT NOT NULL)`. `read` and `write` hold `"all"` or a JSON list of bundle ids, at most 1,000 each, as today (`MAX_REACH`).
- `sessionKey(email, grant?)` returns `{ member, key, reach? }`. With a grant id, the reach comes from that row, in the same call.
- **New operations on the Permissions interface** (spec 2.2), next to `sessionKey`:
  - `setConnectionReach(ctx, grant, reach)`;
  - `dropConnectionReach(ctx, grant)`;
  - `dropMemberConnections(ctx, member)`.

  Both adapters implement them (in-memory and member registry), with conformance tests. A Drive install would keep this table in our registry too: it describes our connections, not Drive's permissions.

### 6.2 How a connection finds its reach (core)
- The session record gains `connection: <grant id>`. `resume` then reads the reach from the registry, never from the record.
- **No row for that grant means no reach:** `{ read: [], write: [] }`. It never means everything, as with an unreadable reach today.
- A record without `connection` uses the reach in its props, as today. That covers at most the hour until its token renews.

### 6.3 Getting the grant id, and moving existing connections
- `checkGrant`, the `tokenExchangeCallback`, gains a step. When the props carry a reach but no `connection`, it writes `(grantId, member, reach)` to the registry and returns `newProps` with `connection: grantId`. Then it checks the grant as today.
- **New connections:** this runs at the code exchange, so their first token already reads the registry.
- **Existing connections:** it runs at their next renewal, within an hour. Nobody signs in again.
- Web sessions have no reach and are unchanged. Obsidian devices move like AI apps.

### 6.4 Keeping it tidy
- **Disconnect:** `endSession` drops the row with the grant.
- **Sign out everywhere, and removal from the install:** every row for that member goes.
- **Grants that expire after 30 days:** rows not updated for 31 days are pruned whenever a reach is written.
- A pruned or missing row reaches nothing (6.2), so tidying can never widen anything.

### 6.5 Changing a reach (core)
`core.setConnectionReach(principal, grant, reach)` is used by all three ways:
- **Whose:** the grant must be one of the caller's own (`listSessions` for their member id). Otherwise it is refused with the same words as for a grant that doesn't exist.
- **Install admins:** they can't change another person's reach (D-C3).
- **Never more than the person's role:** a bundle they can't change is dropped from `write`, and one they can't read is dropped from `read`, as `afterReach` does today. Changing a bundle includes reading it.
- **Audit:** it writes `connection_reach` (D-C4).
- Connected apps then shows the reach from the registry. The copy in the grant's metadata is used only for a connection that hasn't moved yet.

### 6.6 The web app
- **Connected apps → Change.** Each AI app and device gets a Change button. The form is the connect page's own (`reachPage`), filled in with the current reach. Saving shows "Saved. It applies to the app's next request."
  - The connect page's line "To change this later, disconnect it under Connected apps and connect again" becomes "You can change this later under Connected apps."
- **New memory bank.** When the first admin is the creator, a fieldset reads "Let your AI apps change it", listing each AI app connection by name and host, ticked (D-C2). After the memory bank is made, each ticked connection gets it added to `write`, and to `read` if its reading is a list.
- **Allow page:** `GET /account/connections/<grant>/allow?bundle=<id>`. It shows "Let **Claude** (claude.ai), connected 14 December, change **test**?" with the line "Its changes are saved as yours, and everyone in that memory bank sees them." It offers Allow and Cancel.
  - Only the POST changes anything.
  - Any other person, an unknown grant, or a bundle the person can't change gets the same "That link doesn't work for you" page.
- Every form checks its origin and the session token (D52). The pages work at phone width.

### 6.7 MCP texts (D-C6)
- The `read_only` refusal for a connection: "This connection can read this memory bank but not change it. To let it, the person opens <install>/account/connections/<grant>/allow?bundle=<id>."
- The `list_bundles` note (D129) gives the same link for each memory bank it names.
- The brief's line (`BRIEF_REACH_NOTE`) points to `<install>/account/connections`, one link for every memory bank, so the brief stays under 2 KB (D119).
- **Where the grant id comes from:** the MCP handler reads it from the session record's `connection`. A connection that hasn't moved yet gets the Connected apps link instead.
- No new fields (D76). The server instructions don't change (D102, D119).

### 6.8 Guides
- **The user guide:**
  - Connected apps: a "Change what it may reach" section;
  - Reconnect: drop "to change what it may reach";
  - New memory bank: the tick box;
  - troubleshooting entry "connection-not-given": open the link, or press Change.
- `llms-full.txt` rebuilt to match.
- `get_guide` text: none needed, because the refusal and the note carry the instruction.

### 6.9 Costs and limits
- **Per request:** one more row read inside the registry call that already runs. No extra round trip.
- **Writes:** one row per new connection, one per existing connection when it moves, and one per change.
- **Rows:** about one per connection that is alive (30 days at most).

## 7. Stages

Stop after each stage. Build and every test pass before each commit; one commit per stage. No deploy without your yes.

| Stage | Scope | Done when |
|---|---|---|
| CR0 | This spec; your answers to D-C1 to D-C6; decisions recorded in `docs/DECISIONS.md` | You approve. **Done 14 December 2026** (D139–D145) |
| CR1 | 6.1–6.4: the table, the interface operations on both adapters, conformance, `resume` reading the registry, moving existing connections in `checkGrant`, tidying | CRT1–CRT8 pass on both adapter sets. **Done 14 December 2026** (as built: D139) |
| CR2 | 6.5 and the Change form; the audit action; the connect page's line | CRT9–CRT14 pass. **Done 14 December 2026** (as built: D140, D143) |
| CR3 | The New memory bank tick box | CRT15–CRT17 pass. **Done 14 December 2026** (as built: D141) |
| CR4 | The Allow page and the MCP texts (6.7); guides (6.8); manual checks | CRT18–CRT23 pass; brief ≤ 2,000 bytes on both fixtures. **Done 14 December 2026** (as built: D145; live checks in `docs/testing/manual-checks.md` section 17) |

Spec changes land with the stage that makes them true:
- 2.2 Permissions row (CR1);
- section 5, that a connection's reach is kept in the member registry and can be changed in the web app (CR1, CR2);
- section 7, Connected apps can change reach (CR2);
- section 8's note on refusals (CR4).

## 8. Tests

On both adapter sets unless noted: in-memory, and the member registry Durable Object, as `brief.test.ts` does. End-to-end tests run over `/mcp` and the web app in `apps/worker/src/worker.test.ts`.

| # | Test | Pass |
|---|---|---|
| CRT1 | A new connection | Its first token's session record has `connection`, and its reach is read from the registry |
| CRT2 | A reach changed in the registry | The next MCP request uses it, without a new sign-in |
| CRT3 | An existing connection (props reach, no `connection`) | Works as before; after one renewal it has `connection` and the same reach |
| CRT4 | A session record whose registry row is missing | Reaches nothing: lists no bundles, can't read or save |
| CRT5 | Disconnect | Its row is gone |
| CRT6 | Sign out everywhere; removal from the install | Every row for that member is gone |
| CRT7 | Rows older than 31 days | Pruned when a reach is written; the live ones stay |
| CRT8 | Conformance: set, read, drop and drop-all on both adapters | Same results |
| CRT9 | Change form: tick a memory bank to change | Saves; Claude's next save there succeeds |
| CRT10 | Change form: untick one | The next save there is refused as `read_only` |
| CRT11 | Change someone else's connection | Refused, with the words used for a grant that doesn't exist |
| CRT12 | An install admin changes another person's reach | Refused (D-C3); Disconnect still works |
| CRT13 | Ticking a memory bank where the person is a viewer | Dropped from `write`; the reach never exceeds the role |
| CRT14 | Each change | One `connection_reach` audit entry with the host and the bundles, and no content |
| CRT15 | New memory bank, creator as first admin, box ticked | An AI app connected before can save there at once |
| CRT16 | The box unticked | That app can read it but not change it |
| CRT17 | First admin is someone else | No box; the creator's apps are unchanged |
| CRT18 | Allow page GET | Changes nothing |
| CRT19 | Allow POST by the owner | Adds the memory bank to `write` (and `read` if a list); the next save succeeds |
| CRT20 | Allow by another person, for an unknown grant, or for a memory bank the owner can't change | The same "doesn't work for you" page; nothing changes |
| CRT21 | Forms without the session token, or from another origin | Refused (D52) |
| CRT22 | The `read_only` refusal and the `list_bundles` note | Carry the Allow link for this connection and bundle; the fields are unchanged (D76) |
| CRT23 | The brief | Carries the Connected apps link and stays ≤ 2,000 bytes on the usual and busy fixtures |

**Manual, live, on the test account first, then the live install, after you say go** (added to `docs/testing/manual-checks.md` in CR4):
1. Connect Claude with the defaults, then make a memory bank with yourself as first admin and the box ticked. Claude saves there without reconnecting.
2. Make another with the box unticked. Claude is refused, and its answer has the Allow link. Allow, and Claude's next try saves.
3. Under Connected apps, untick a memory bank for Claude. Its next save there is refused.
4. The audit log shows each change.

## 9. Decisions to record once you answer

Recorded 14 December 2026:
- D139: the design in section 6 (reach in the member registry, keyed by grant id).
- D140 to D145: D-C1 to D-C6, in order.

D132–D138 are left for the skills-bank branch, whose D131–D137 move up by one when it lands.

## 10. Open questions
None. Section 5 was answered on 14 December 2026, all as recommended.
