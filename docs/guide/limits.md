# Limits

The numbers 10x Wiki enforces. When you hit one, you get a message that names it.

<a id="pages-and-sources"></a>
## Pages and sources
| Limit | Value |
|---|---|
| One page | 256 KB |
| One source | 5 MB |
| Pages and sources in one save | 100 |
| One save, in total | 20 MB |
| A page's description | 200 characters (the **New page** field takes up to 300, but a save over 200 is refused) |
| A path | 1 to 300 characters |
| Link addresses shown on one page, in total | 1,000,000 characters, or 4 times the length of its text if that is more. After that, links show as plain text |
| Table cells shown on one page | 100,000, counting each row as one more. After that, rows show as plain text |
| Empty cells added to fill short table rows on one page | 10,000. After that, short rows stay short |

<a id="lists"></a>
## Lists and results
| Limit | Value |
|---|---|
| Search results | 50 |
| Source search results (your AI) | 10, or up to 20 if it asks; at most 3 from one source; each passage shown at most 400 characters |
| Source search, how much of a source | the first 5 million characters; the result says when a source is longer |
| History shown | the latest 100 changes |
| Audit log | 50 lines per page, with **Older** to see more |
| Items per folder in the left panel | 300 |
| Findings from a health check (your AI) | 200, most serious first; your AI can narrow them by kind or folder |
| The brief your AI reads at the start of a conversation | about 2 KB of text: no page content |

<a id="ai-apps"></a>
## AI apps
| Limit | Value |
|---|---|
| One request from an AI app | 4 MB. A bigger one is refused before it's read. Split a large save into several. |

<a id="skills"></a>
## Company skills
| Limit | Value |
|---|---|
| A skill's `SKILL.md` (or an agent's `AGENT.md`) | 32 KB |
| Any other file in a skill | 64 KB |
| A whole skill | 256 KB, and at most 20 files |
| A skill's name | 1 to 64 characters: lowercase letters, digits and single hyphens, such as `weekly-pipeline-review` |
| A skill's description | 1,024 characters |

<a id="obsidian"></a>
## Obsidian sync
| Limit | Value |
|---|---|
| Notes in one request | 100 to read (4 MB of content; the rest comes in the next request), 100 in one save |
| Requests from one device | bursts of up to 120, then 2 a second, and 5,000 a day. Over that: "This device is syncing more than 10x Wiki allows. Try again in *n* seconds." |
| Attachments (pictures, PDFs) | not synced |

<a id="download-and-restore"></a>
## Download and restore
| Limit | Value |
|---|---|
| A zip you restore | 32 MB, and at most 5000 files |
| A clone link | works for 10 minutes |

<a id="time"></a>
## Time
| Limit | Value |
|---|---|
| Web session | 30 days |
| AI connection | 30 days |
| AI access token (renewed by the app on its own) | 1 hour |
| A sign-in attempt | 10 minutes, in the same browser |
| Cloudflare remembers a sign-in | up to 24 hours, unless you sign out |

All times in the app are shown in UTC.

<a id="names"></a>
## Names
| Limit | Value |
|---|---|
| What memory banks are called | 2 to 30 characters: letters, digits, spaces and hyphens, starting with a letter or digit |
| A memory bank's name | unique in the install |
| A worker name (installer) | lowercase letters, numbers and dashes; not starting or ending with a dash |

<a id="people"></a>
## People
- At least one install admin. At least one admin on each memory bank.
- Cloudflare Zero Trust's Free plan limits how many people can sign in. It's widely given as 50 users. **Not yet verified.** See [What it costs](start-here/what-it-costs.md).
