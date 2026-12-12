# Security policy

## Supported versions

Security fixes target the latest published release and `main`. Older releases
and unmerged branches are not maintained separately.

## Report a vulnerability

Use [GitHub's private vulnerability reporting](https://github.com/ysskrishna/raycast-hide-pro/security/advisories/new).
Include the affected version or commit, your macOS and Raycast versions,
reproduction steps, and likely impact. Do not post exploit details in public issues.

The maintainer will review the report and coordinate a fix and disclosure. There
is no guaranteed response time or bug bounty program.

## What the tool reads

raycast-hide-pro reads the Raycast app bundle installed on your Mac (its
`Info.plist` and bundled command definitions) and Raycast extension manifests
(`package.json` files) under `~/.config/raycast/extensions`.

It never reads Raycast's settings database, its encryption key files, or
Keychain items, never modifies the Raycast app, and makes no network requests.
