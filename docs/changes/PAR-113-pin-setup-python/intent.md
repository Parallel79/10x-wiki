# Intent: Pin the last CI action

Author: EM with Shahed | Status: accepted | Size: small | Risk: low

**Problem:** `.github/workflows/ci.yml:22` uses `actions/setup-python@v5`, a tag that can be moved to other code. Every other action in the workflows is pinned to a commit, as fix F23 asked. Found in the PAR-108 review on 2026-12-28.

**Proposed outcome:** it is pinned to the commit of a named release, with the version in a comment like the others. CI passes.

**Out of scope:** upgrading actions, and other CI changes.
