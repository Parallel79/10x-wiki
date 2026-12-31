# Intent: Limit the empty cells added to a page's tables, and draw nested formatting faster

Author: EM with Shahed | Status: accepted | Size: small | Risk: low

*A shortened copy of the ticket.*

**Problem:** the limit on links (PAR-118, D196) left two other ways a page can become much larger or slower to draw than its text. No known incident.

1. **Tables.** When a row has fewer cells than the header, empty cells are added to fill it. markdown-it limits them for each table, but not for the page.
2. **Nested bold and italics.** Our sanitiser goes through its whole list of open tags at every closing tag, so deep nesting gets slower and slower.

**Proposed outcome**

* The cells added to a page's tables have a fixed, modest limit for the whole page.
* Every cell somebody wrote still shows. Only empty added cells are left out. The page doesn't mention it, because nothing anyone wrote is missing.
* A second limit, on all of a page's table cells, for very large tables. Rows past it show as plain text. (Added with the owner's yes on 2026-12-30.)
* Drawing nested formatting takes time in step with the page's size.
* Ordinary pages look exactly as they do now.
* A test for each kind of page we measured fails before the fix and passes after it.

**Affected:** memory pages, skills, and the page shown when a save is out of date. The same code draws all three.

**Constraints:** stay on markdown-it 15.0.3, and still work after a later update. Saved text never changes. What the sanitiser lets through doesn't change, only its speed.

**Out of scope:** updating markdown-it, links (PAR-118), and the editor.

**Release:** one patch release with PAR-118, approved separately.
