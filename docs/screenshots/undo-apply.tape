# Re-enable one Pro command with `undo`, then hide it again with `apply`.
# This drives the real Raycast app: keep hands off until the tape finishes.
Output docs/screenshots/undo-apply.gif
Set Height 480
Source docs/screenshots/setup.tape

# Starting state check (see README.md): if raycast-core/askManual is not
# disabled by this tool, the shell exits here and nothing below runs.
Hide
Type "node docs/screenshots/undo-apply-check.js || exit 1 && clear"
Enter
Sleep 1s
Show

Type "raycast-hide-pro undo --yes --include raycast-core/askManual"
Sleep 300ms
Enter
Sleep 15s

Type "raycast-hide-pro apply --yes --include raycast-core/askManual"
Sleep 300ms
Enter
Sleep 20s
