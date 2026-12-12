# Screenshot and recording provenance

These images are terminal recordings of real `raycast-hide-pro` runs, made with
[vhs](https://github.com/charmbracelet/vhs) 0.12.1 on macOS 26 against
Raycast 2.16.2 and Node 22. The output is not mocked or edited. Each tape
starts a fresh bash shell with a plain `$ ` prompt and an alias from
`raycast-hide-pro` to `node bin/cli.js`, so no user name, host name or home
path appears. vhs renders the terminal in its own headless browser, so nothing
outside the terminal is recorded.

- `scan.png`: the first 40 lines of `raycast-hide-pro scan`, cut with
  `| head -n 40`. The full list covers 31 extensions and 289 commands; the
  rest has the same layout.
- `apply-dry-run.png`: `raycast-hide-pro apply --dry-run` limited to two
  extensions with `--include notes --include window-management`, so the whole
  preview fits on one screen. A dry run reads Raycast's command list and
  changes nothing.
- `undo-apply.gif`: `undo --yes` then `apply --yes` for one command
  (`raycast-core/askManual`), driving the real Raycast app. It ends where it
  started: that command hidden again, nothing pending, no Raycast window open.

vhs 0.12.1 did not write the `Screenshot` command's PNG, so the two PNGs are
the last frame of the GIF each tape records, taken with ffmpeg. Those GIFs are
not committed.

## Regenerate

From the repository root, with Raycast 2.x installed:

```sh
vhs docs/screenshots/scan.tape
vhs docs/screenshots/apply-dry-run.tape
for name in scan apply-dry-run; do
  ffmpeg -loglevel error -y -sseof -0.2 -i "docs/screenshots/$name.gif" \
    -update 1 -frames:v 1 "docs/screenshots/$name.png"
done
vhs docs/screenshots/undo-apply.tape
```

`undo-apply.tape` changes Raycast's settings and needs the same Accessibility
permission as `apply`. Keep your hands off the mouse and keyboard while it
runs. Counts and command lists change with the Raycast version, so re-record
after a Raycast update that adds or moves Pro commands.
