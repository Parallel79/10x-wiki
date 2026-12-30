# Intent: Update markdown-it

Author: EM with Shahed | Status: accepted | Size: small | Risk: low

**Problem:** we render untrusted pages with markdown-it 15.0.3. Its changelog lists security fixes for slow parsing of hostile text in 15.2.1, 15.2.2 and 15.3.0. `npm audit` doesn't report them. `docs/SPEC.md` 7.1 requires parsers to run in linear time on hostile input.

**Evidence:** found in the repo health check on 2026-12-30, on `main` at `82cd7a5`. 25 hostile patterns, up to the 256 KB page limit, were timed on both versions in Node. None showed a serious slowdown on 15.0.3 (the slowest took about 0.3 s), and 15.3.0 was faster on most. So this is precautionary: we have not reproduced the problem, and nobody has reported one.

**Proposed outcome:** `packages/surfaces/web` and `packages/surfaces/web-editor` both use 15.3.0, pinned exactly as now. Pages, the guide and the editor look and save as before. The hostile-input tests also cover nested images, brackets and long link labels.

**Check during the work**

* 15.2.x also changes parsing: a 999-character limit on short reference labels, paragraphs after link definitions, and emphasis in image descriptions. 15.3.0 changes blank lines after an empty list item. Compare rendered pages before and after, and the editor's exact round trip.
* The page view and the editor must stay on the same version.
* 15.3.0 came out on 2026-12-30. Check for a follow-up fix before merging.

**Out of scope:** other dependency updates, including the sign-in library.
