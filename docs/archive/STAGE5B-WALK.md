> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Current: the user guide, `docs/guide/`.

# Stage 5b walk (D166)

Walked on 16 December 2026 under `wrangler dev -c wrangler.screens.jsonc`, with the dev sign-in and `/__dev/seed` and `/__dev/skills`. Ana (`ana@example.com`, Leadership admin, skills contributor), with an AI connection made the default way: read everything, change only her personal memory bank.

| Page | What was checked | Result |
|---|---|---|
| `ai/start-a-conversation.md` | `brief` as Ana: memory banks with role, "(own: admin)", page counts, health-check errors, description; the Connected apps line; the skills line; the 10 most recent changes in UTC | Matches. No most-read line on a fresh install, as the page says it can be left out |
| `web/allow-an-app.md` | `save` to Leadership is refused: "This connection can read this memory bank but not change it. To let it, the person opens …/allow?bundle=…". The page: "Let it change this?", "Let claude.ai (it calls itself Smoke), connected 16 Dec, change Leadership?", Allow, Cancel, Learn more to `/docs/web/allow-an-app`. Allow: "Allowed", "… can change Leadership from its next request." Again: "Already allowed". The save then succeeds | Matches, after fixing two quotes (D166) |
| `web/change-what-an-app-may-reach.md` | "What may claude.ai reach?", It may read with both choices, the skills bank last as "(the company's skills: read only)", It may change, Save, Cancel, Learn more to `/docs/web/change-what-an-app-may-reach`. An unknown connection: "Not found." and "That connection isn't one of yours, or it has ended." on Connected apps | Matches |
| `ai/tools.md` | The 16 tools and inputs against `packages/surfaces/mcp/src/index.ts`; the codes against `packages/core/src/errors.ts` | Matches |
| `connect/obsidian.md`, `troubleshooting/obsidian-sync.md` | Messages against the plugin's source (`src/main.ts`, `src/auth.ts`, `src/install.ts`, `src/status.ts`) and the Worker's rate-limit refusal | Matches. Not walked with Obsidian itself: marked Not yet verified |
| `get_guide("help")` | Lists `whats-new.md` and `ai/tools.md` with this install's absolute links | Matches |
| Served routes | `/docs/`, each new page as HTML and markdown, `/llms.txt`: 200 with `X-Robots-Tag: noindex` | Matches |

Screenshots of the home page, What's new, the tools reference and Obsidian at 1280 and 390 px were checked by eye: the menu shows the new groups, and wide tables scroll inside their box on a phone.
