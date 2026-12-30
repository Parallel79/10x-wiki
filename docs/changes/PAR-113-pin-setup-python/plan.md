# Plan: Pin the last CI action (PAR-113)

A small change, so this is the spec and the plan in one (docs/SDLC.md, section 9).

## Files that change

`.github/workflows/ci.yml`, one line in the `build` job. The intent says line 22; since PAR-115 it is line 32.

```diff
-      - uses: actions/setup-python@v5
+      - uses: actions/setup-python@a26af69be951a213d495a4c3e4e4022e16d87065 # v5.6.0
```

That commit is what the `v5.6.0` tag points to in `actions/setup-python`. It is also what `v5` gave CI in run 52780920158, on `main` at `82cd7a5`. So CI runs the same code as today, and only stops following the tag.

## Order of work

1. Look up the `v5.6.0` tag again and change the line. **Done when** the tag still gives this commit, and every `uses:` line in `.github/workflows/` names a full commit.
2. Push, and wait for CI. **Done when** every job passes and the `build` log shows this commit being downloaded.

## Risks and how to roll back

- **A wrong commit:** the `build` job would fail before the merge.
- **Fixes to the action no longer arrive by themselves.** That is the point of a pin, and the other actions already work this way.
- **Node 20:** GitHub warns that the pinned `checkout` and `setup-node` versions target Node 20, and runs them on Node 24. This release may get the same warning. Upgrading actions is out of scope.
- **Roll back:** revert the merge through a pull request. No product code, setting or stored data changes. Merging still redeploys our live install, with the same product code.

## Proof

- The output of `git ls-remote https://github.com/actions/setup-python refs/tags/v5.6.0`.
- `git grep -nE 'uses: .*@' -- .github | grep -vE '@[0-9a-f]{40} '` prints nothing.
- The pull request's CI run passes, with `reuse lint` in the `build` job, the step that needs Python.

No decision is needed: F23 already set the rule. Docs: none, because nothing a person or an AI app sees changes.
