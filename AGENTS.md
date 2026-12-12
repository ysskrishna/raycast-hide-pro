# Working in raycast-hide-pro

## Scope

raycast-hide-pro is a macOS command-line tool for free Raycast users. It lists
Raycast's built-in and store extensions and commands, marks the ones that need
Raycast Pro, and (in a later release) hides them through Raycast's own
settings. It supports Raycast 2.x only; other layouts get a clear
unsupported-version error.

Hard limits:

- Never read Raycast's settings database (`settings_v2.db` or similar), its
  encryption key files (such as `last_key`), or Keychain items.
- Never modify the Raycast app bundle. Read it only.
- No network requests and no telemetry.
- The tool is independent and not affiliated with Raycast. User-facing text
  never uses "unlock", "unblock", "crack" or "bypass" wording.

## Architecture

Node.js ESM, Node 20 or newer, no build step. Runtime dependencies are limited
to `acorn` and `acorn-walk`.

- `bin/cli.js`: argument parsing (`node:util` `parseArgs`), table and JSON output.
- `lib/locate.js`: finds `Raycast.app`, reads its version, resolves the bundle path.
- `lib/builtins.js`: parses Raycast's bundled backend with acorn and extracts
  extensions and commands by object shape, never by minified identifier names.
- `lib/store.js`: reads store and development extension manifests.
- `lib/pro-rule.js`: the pure Pro rule, one function with unit tests.

Test fixtures are small hand-trimmed snippets shaped like the real bundle.
Never commit Raycast's bundle or large parts of its code.

## Checks and changes

- Run `npm ci`, then `npm run lint` and `npm test` before and after changes.
  CI runs both on Ubuntu and macOS.
- Keep tests few and meaningful: parser and Pro rule fixtures, one CLI smoke
  test, and a regression test for each bug fixed.
- Work on a task branch, commit at each save point, and open a pull request
  using the template. Merge with a merge commit. No AI authors or attribution
  trailers.
- Record user-visible changes under `[Unreleased]` in `CHANGELOG.md`.

## Releases

- The package version stays at the planned release version (first release
  `1.0.0`); unreleased work is listed under `[Unreleased]`.
- Prepare a release on a branch: set the version in `package.json` and
  `package-lock.json`, move the notes to `## [X.Y.Z] - YYYY-MM-DD`, and review
  through a pull request.
- After it merges and publication is authorized, tag the merge commit:
  `git tag -a vX.Y.Z -m 'Release vX.Y.Z'` and push the tag.
- `create-release.yml` validates the tag (format, `package.json` version, on
  `main`) and publishes the matching changelog notes as a GitHub Release.
- `publish-npm.yml` validates the tag, runs lint and tests, and publishes to
  npm with trusted publishing and provenance from the `prod` environment. The
  trusted publisher must be configured on npmjs.com before the first tag.
- Never retag an existing release to repair it; release a new patch version.
