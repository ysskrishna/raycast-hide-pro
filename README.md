# Raycast Hide Pro

[![CI](https://github.com/ysskrishna/raycast-hide-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/ysskrishna/raycast-hide-pro/actions/workflows/ci.yml)
[![GitHub release](https://img.shields.io/github/v/release/ysskrishna/raycast-hide-pro?label=release)](https://github.com/ysskrishna/raycast-hide-pro/releases)
[![npm version](https://img.shields.io/npm/v/raycast-hide-pro.svg)](https://www.npmjs.com/package/raycast-hide-pro)
[![npm downloads](https://img.shields.io/npm/dm/raycast-hide-pro.svg)](https://www.npmjs.com/package/raycast-hide-pro)
[![Context7](https://img.shields.io/badge/Context7-docs-18181B)](https://context7.com/ysskrishna/raycast-hide-pro)
[![Ask DeepWiki](https://img.shields.io/badge/DeepWiki-ask-18181B)](https://deepwiki.com/ysskrishna/raycast-hide-pro)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue)](LICENSE)
[![Author site](https://img.shields.io/badge/author-ysskrishna.space-informational)](https://ysskrishna.space)

A command-line tool for macOS that lists every Raycast extension and command, marks the ones that need Raycast Pro, and helps free users hide them from root search.

Raycast Hide Pro is an independent tool, not affiliated with or endorsed by Raycast. It reads the files of the Raycast app installed on your Mac and works only with your own Raycast settings. It does not modify Raycast, read its databases or keys, or change what your plan includes.

![Raycast Hide Pro scan in a terminal: the AI extension's commands, most of them marked PRO with the reason, such as ai-chat, ai-commands or quick-ai](docs/screenshots/scan.png)

## Features

| Command | What it does |
| --- | --- |
| `scan` | Lists built-in and store extensions with their commands, Pro ones marked. Read-only. |
| `doctor` | Checks Node.js, macOS, the Raycast version, the bundle, the state file and Accessibility permission. |
| `apply --dry-run` | Shows which Pro commands `apply` would disable. Changes nothing. |
| `apply` | Disables those commands in Raycast's settings, after you confirm. |
| `undo` | Re-enables only the commands this tool disabled. |

## Installation

Requires macOS, Raycast 2.x, and Node.js 20 or newer.

Run it without installing:

```sh
npx raycast-hide-pro scan
```

Or install it globally to use the `raycast-hide-pro` command shown below:

```sh
npm install -g raycast-hide-pro
```

## Usage

```sh
raycast-hide-pro scan              # table grouped by extension, Pro commands marked
raycast-hide-pro scan --pro-only   # only commands that need Raycast Pro
raycast-hide-pro scan --json       # machine-readable report
raycast-hide-pro doctor            # check Node, macOS, Raycast, the state file and permissions
raycast-hide-pro apply --dry-run   # list the Pro commands apply would disable
raycast-hide-pro apply --dry-run --exclude ai --include notes/create
raycast-hide-pro apply --dry-run --all-unknown   # also include commands marked ?
raycast-hide-pro apply             # disable them, after a preview and a confirmation
raycast-hide-pro apply --yes       # same, without asking
raycast-hide-pro undo              # re-enable what apply disabled
raycast-hide-pro undo --include notes/createDaily   # re-enable only some of them
raycast-hide-pro undo --include-unresolved   # also re-enable commands an interrupted apply left unresolved
```

`--include` and `--exclude` take an extension key (`ai`) or an extension and command key (`notes/create`), as shown by `scan`, and can be repeated. Commands marked `?` are left out unless `--all-unknown` is given.

A dry run limited to two extensions lists the seven commands `apply` would disable there and changes nothing:

![Raycast Hide Pro apply --dry-run with --include notes and --include window-management, listing three Raycast Notes and four Window Management commands, then "Dry run: nothing was changed."](docs/screenshots/apply-dry-run.png)

`undo` and `apply` for a single command, run against the real Raycast app:

![Raycast Hide Pro undo --yes then apply --yes for raycast-core/askManual: Ask Manual is re-enabled, then disabled again, with the hands-off notice shown before each change](docs/screenshots/undo-apply.gif)

Sample `scan` output, in text:

```text
Raycast 2.16.2.0 (/Applications/Raycast.app)
31 extensions, 289 commands, 72 need Raycast Pro (170 hidden or unavailable commands skipped)

Raycast Notes (notes)
       Raycast Notes
       Search Notes
  PRO  Create Note                     notes-limit
  PRO  Create Daily Note               notes-limit
  PRO  Ask Raycast Notes               ai-extension
```

On Raycast 2.16.2, the app bundle has 41 built-in extensions. 31 of them have commands shown in Raycast's settings, 289 commands in total, and 72 of those need Raycast Pro. Store extensions you installed are added to these counts.

## How it works

### How apply and undo change Raycast

`apply` and `undo` work through Raycast's own launcher and Settings window, the way you would by hand, using the macOS Accessibility API:

- Raycast must be running, with its menu bar icon shown.
- The terminal app you run them from needs Accessibility permission: System Settings > Privacy & Security > Accessibility. `doctor` checks it.
- Keep your hands off the mouse and keyboard while they run. They open Raycast windows and send clicks and key presses to them, which takes a few seconds per command. The windows are closed at the end, also after an error or Ctrl-C.
- They show what they will change and ask before going on. `--yes` skips the question; without a terminal to ask in, they stop unless `--yes` is given.
- A lock file next to the state file keeps two runs from changing Raycast at the same time.

`apply` records each command it disables, with the Raycast version, in `~/.config/raycast-hide-pro/state.json`. `undo` re-enables only the commands listed there, so commands you turned off yourself stay off.

`apply` saves each command to the state file before changing it. If a run is interrupted and a saved command is still on, the entry is dropped. If it is off, Raycast Hide Pro cannot tell whether it or you turned it off, so `apply` and `undo` leave it off, keep the entry and list it. Run `raycast-hide-pro undo --include-unresolved` to turn those commands back on too.

If the state of a command cannot be read, for example because another window came to the front, it is tried again up to two times. If it still cannot be read, `apply` or `undo` leaves that command as it is, goes on with the rest, lists it at the end with the command to try it again, and exits with status 1. If three commands in a row cannot be read, or Raycast is no longer running, the run stops and reports what it did so far.

Raycast is looked up in `/Applications` and `~/Applications`, then through Spotlight if it is installed somewhere else.

### How commands are classified

- Built-in commands come from the Raycast app bundle. Commands that Raycast hides from its settings, or that are internal, in development or for another platform, are skipped.
- A command needs Raycast Pro when Raycast tags it with a Pro feature, when it is AI Chat or an AI extension ("Ask ...") command, or when it is Create Note or Create Daily Note, which are limited on the free plan.
- Store extensions are read from `~/.config/raycast/extensions`. An extension that declares AI tools is listed with its "Ask" command, marked `?` because it is inferred from the extension's manifest.
- A built-in value that cannot be read without running Raycast is kept in the list and marked `?`.

## Limitations

- **Raycast 2.x on macOS only.** Other major versions are refused. `apply` and `undo` are tested with Raycast 2.16 (2.16.2).
- **Pro detection may drift.** The rules above match how Raycast 2.16 marks Pro commands. A later Raycast version can add Pro commands or mark them differently, so a command can be missed or marked wrongly. Check `scan` after updating Raycast.
- **New Pro commands stay visible until you run `apply` again.** Raycast updates can add commands; re-run `raycast-hide-pro apply` after an update to hide them too. Commands already disabled stay disabled.
- **`apply` and `undo` take over the mouse and keyboard.** They drive Raycast's own windows, move the pointer and send clicks and key presses, a few seconds per command. Keep your hands off until the run finishes. If another app comes to the front while a command's state is being read, the run brings Raycast back and tries again; if it comes to the front just before a click or key press, the run stops before sending it, and running the same command again finishes the rest (see [Troubleshooting](#troubleshooting)).

## Troubleshooting

- **System Settings comes to the front during a run.** When `apply` or `undo` searches for a screen-related command, such as one that sends a window to AI, Raycast may ask macOS for Screen Recording access, which opens System Settings. Raycast Hide Pro does not need that access. You can dismiss the prompt or leave it; the run brings Raycast back and goes on, and any command it could not read is listed at the end. Run the same command again to finish those.
- **The run stops with "another app came to the front".** Another app took the front just before a click or key press, so the run stopped before sending it. Commands already changed are recorded in the state file; run the same command again to finish the rest.

## Use with an AI agent

An [Agent Skills](https://agentskills.io) skill for AI coding agents ships in [`skills/raycast-hide-pro`](skills/raycast-hide-pro/SKILL.md) and in the npm package. It walks the agent through `doctor`, `scan --pro-only` and `apply --dry-run`, and has it ask you before `apply` or `undo` changes anything.

To install it, copy the `skills/raycast-hide-pro` folder into your agent's skills directory, for example `~/.claude/skills/` for Claude Code.

## Development

```sh
git clone https://github.com/ysskrishna/raycast-hide-pro.git
cd raycast-hide-pro
npm ci
npm run lint
npm test
```

Releases are tag-based; see [AGENTS.md](AGENTS.md#releases).

## Project links

- [Releases](https://github.com/ysskrishna/raycast-hide-pro/releases) and [issues](https://github.com/ysskrishna/raycast-hide-pro/issues)
- [Security policy](SECURITY.md)

## Built and maintained by

Raycast Hide Pro is built and maintained by:

| | Name | GitHub | Role |
| --- | --- | --- | --- |
| <img src="https://github.com/ysskrishna.png?size=120" width="60" height="60" alt="Y. Siva Sai Krishna"> | **Y. Siva Sai Krishna** | [@ysskrishna](https://github.com/ysskrishna) | Creator |

## Changelog

See [CHANGELOG](CHANGELOG.md) for release history and unreleased changes.

## Support

If you find this project helpful:

- ⭐ Star the repository
- 🐛 [Report issues](https://github.com/ysskrishna/raycast-hide-pro/issues)
- 🔀 Submit pull requests
- 💝 [Sponsor on GitHub](https://github.com/sponsors/ysskrishna)

## License

MIT © [Y. Siva Sai Krishna](https://github.com/ysskrishna) - see [LICENSE](LICENSE) for details.

---

<p align="left">
  <a href="https://github.com/ysskrishna">Author's GitHub</a> •
  <a href="https://linkedin.com/in/ysskrishna">Author's LinkedIn</a> •
  <a href="https://ysskrishna.space">Author's site</a> •
  <a href="https://www.npmjs.com/package/raycast-hide-pro">npm package</a> •
  <a href="https://github.com/ysskrishna/raycast-hide-pro/issues">Report Issues</a>
</p>
