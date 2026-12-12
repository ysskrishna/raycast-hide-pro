## Why

<!-- What was wrong or missing, and who it affects. Link the issue: "Fixes #123". -->

## What changed

<!-- The changes a reviewer needs to know, in a few bullets. -->

## Screenshots

<!--
Required when the PR changes terminal output a user sees (tables, prompts,
messages). Otherwise delete this section. Paste the output as a code block
or drag a screenshot here.
-->

## How I verified

<!--
- `npm run lint` and `npm test` results.
- New or changed tests, and whether they fail without the change.
- What you ran by hand, on which macOS and Raycast version.
- What you could not verify.
-->

## Merge Danger

**Door:** <!-- two-way: a revert fully undoes it (output, docs, read-only scan).
one-way: a revert can't fully undo it (state file format, changes made to the
user's Raycast settings, minimum Node or Raycast version, removed commands). -->

**Blast Radius:** <!-- small: one command or rare path. medium: a common path
(scan output, Pro rule). large: every user, every run (startup, locating
Raycast, apply). Say why. -->

## Checklist

- [ ] `npm run lint` and `npm test` pass
- [ ] CHANGELOG `[Unreleased]` describes user-visible changes
- [ ] Output samples for changed terminal output, or this PR changes nothing a user sees
- [ ] No AI tool, model or agent credited as an author or co-author
