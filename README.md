# raycast-hide-pro

[![CI](https://github.com/ysskrishna/raycast-hide-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/ysskrishna/raycast-hide-pro/actions/workflows/ci.yml)
[![GitHub release](https://img.shields.io/github/v/release/ysskrishna/raycast-hide-pro?label=release)](https://github.com/ysskrishna/raycast-hide-pro/releases)
[![npm version](https://img.shields.io/npm/v/raycast-hide-pro.svg)](https://www.npmjs.com/package/raycast-hide-pro)
[![npm downloads](https://img.shields.io/npm/dm/raycast-hide-pro.svg)](https://www.npmjs.com/package/raycast-hide-pro)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue)](LICENSE)
[![Author site](https://img.shields.io/badge/author-ysskrishna.space-informational)](https://ysskrishna.space)

A command-line tool for macOS that lists every Raycast extension and command, marks the ones that need Raycast Pro, and helps free users hide them from root search.

raycast-hide-pro is an independent tool, not affiliated with or endorsed by Raycast. It reads the files of the Raycast app installed on your Mac and works only with your own Raycast settings. It does not modify Raycast, read its databases or keys, or change what your plan includes.

> Status: in development. The `scan` command lands first; hiding commands follows.

## Features

| Command | What it does |
| --- | --- |
| `scan` | Lists built-in and store extensions with their commands, Pro ones marked. Read-only. |
| `doctor` | Shows the Raycast version and bundle layout found on this Mac. |

## Installation

Requires macOS, Raycast 2.x, and Node.js 20 or newer.

```sh
npx raycast-hide-pro scan
```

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

raycast-hide-pro is built and maintained by:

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
