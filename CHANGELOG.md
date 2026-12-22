# Changelog

All notable changes to `raycast-hide-pro` are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- CLAUDE.md now imports AGENTS.md, so Claude Code loads the repository rules.

## [1.0.2] - 2026-12-22

### Added

- Add Context7 and DeepWiki documentation badges to the README.

## [1.0.1] - 2026-12-15

### Changed

- Use the product title in the README

## [1.0.0] - 2026-12-13

### Added

- Project scaffold: license, security policy, contribution templates, lint and test tooling, CI, and tag-based release workflows.
- `scan` command: lists built-in and store extensions and their commands, marks the ones that need Raycast Pro, with `--json` and `--pro-only`.
- `doctor` command: checks Node.js, macOS, the Raycast version and that its bundle can be read.
- `apply --dry-run`: lists the Pro commands that would be disabled, with `--include`, `--exclude` and `--all-unknown`.
- `undo` command and a state file at `~/.config/raycast-hide-pro/state.json` that records what this tool disabled. `undo --include-unresolved` also re-enables commands an interrupted `apply` may have turned off.
- `apply` and `undo` change Raycast through its launcher and Settings window with the macOS Accessibility API. They preview and ask before changing anything (`--yes` skips the question), hold a lock so two runs cannot overlap, and close Raycast's windows at the end. `undo` takes `--include` and `--exclude`.
- `apply` and `undo` retry a command whose state cannot be read and, if it still cannot be read, leave it as it is, go on with the rest and list it at the end with exit status 1.
- `doctor` checks the state file and the terminal's Accessibility permission.
- Agent skill in `skills/raycast-hide-pro`, included in the npm package, that guides an AI agent through scanning, previewing, applying and undoing with the user's confirmation.
- README screenshots of `scan` and `apply --dry-run` and a recording of `undo` and `apply`, with the tapes to regenerate them in `docs/screenshots`.
- README sections on how the tool works and its limitations: Raycast 2.x only, Pro detection tied to Raycast 2.16, re-running `apply` after Raycast updates, and keeping hands off while `apply` or `undo` runs.
