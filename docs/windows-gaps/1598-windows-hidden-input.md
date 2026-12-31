# A phone keeping nothing typed at a Windows password prompt (issue 1598)

- **Try:** on a paired phone, follow a Windows session at a password prompt,
  lose the connection, and type: nothing may be kept. A console's input mode
  cannot tell a hidden prompt on Windows, so only the words before the cursor
  do. Try Python's `getpass`, `Read-Host -AsSecureString`, `runas`,
  `ssh-keygen -y` of a key with a passphrase, and Git's password prompt.
- **Start at:** `asksForSecret` in `src/phone/hidden-input.ts`, `keepsTyping`
  in `src/phone/screens/TerminalScreen.tsx`, and Passwords in
  [Phone](../phone.md).
- **Tests that skip Windows:** the real terminal case of
  `tests/hidden-input.test.ts`, which needs `stty`.
