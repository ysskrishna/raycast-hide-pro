# Shared terminal settings and a neutral prompt. Run the tapes from the
# repository root so `raycast-hide-pro` resolves to bin/cli.js.
Set Shell "bash"
Set FontSize 16
Set Width 1240
Set Padding 20
Set Theme "Builtin Dark"
Set TypingSpeed 40ms

Hide
Type "export PS1='$ ' && alias raycast-hide-pro='node bin/cli.js' && clear"
Enter
Show
