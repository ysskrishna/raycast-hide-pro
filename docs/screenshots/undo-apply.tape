# Re-enable one Pro command with `undo`, then hide it again with `apply`.
# This drives the real Raycast app: keep hands off until the tape finishes.
Output docs/screenshots/undo-apply.gif
Set Height 480
Source docs/screenshots/setup.tape

Type "raycast-hide-pro undo --yes --include raycast-core/askManual"
Sleep 300ms
Enter
Sleep 15s

Type "raycast-hide-pro apply --yes --include raycast-core/askManual"
Sleep 300ms
Enter
Sleep 20s
