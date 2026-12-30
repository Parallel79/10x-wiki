# Intent: Limit how much of a page its links can take up

Author: EM with Shahed | Status: accepted | Size: small | Risk: low

*A shortened copy of the ticket.*

**Problem:** in Markdown, a page can define a link once and use it many times. We write the full address out at every use, with no limit, so a small page can become a very large web page. markdown-it covers this in [GHSA-jhpg-x5vq-g93g](https://github.com/markdown-it/markdown-it/security/advisories/GHSA-jhpg-x5vq-g93g), fixed in 15.1.0. We run 15.0.3. No known incident.

**Proposed outcome**

* The links of a page of up to 256 KB can't make it huge: their addresses have a fixed, modest limit. (Reworded with the owner's yes on 2026-12-30: the first wording could be read as covering the whole page.)
* Past the limit, a link shows as its text, as links we refuse already do. No text disappears.
* The page says, in one plain line, that some links were turned into text.
* Ordinary pages look exactly as they do now.
* A test for each kind of page we measured fails before the fix and passes after it.

**Affected:** memory pages, skills, and the page shown when a save is out of date. The same code draws all three.

**Constraints:** stay on markdown-it 15.0.3. Saved text never changes. It must still work after a later markdown-it update, which brings a limit of its own.

**Out of scope:** updating markdown-it, and the editor, which doesn't write addresses out this way.

**Release:** a patch release, approved separately.
