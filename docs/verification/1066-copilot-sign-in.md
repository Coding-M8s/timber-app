# Sign in for GitHub Copilot CLI (issue 1066)

Run on Linux x86_64 (kernel 7.3.11-1-omarchy) with Bun 1.5.0 and Git 2.98.0.

## The login command

The installed `copilot` is GitHub Copilot CLI 1.0.129 (Arch package
github-copilot-cli 1.0.129-1), not VS Code's shim. The issue expected no
login subcommand, but this version has one, so Sign in runs `copilot login`
and not `copilot` alone. Run on 2026-12-28, each time in an empty home
folder, with no display and no token in the environment:

- `copilot --version`: "GitHub Copilot CLI 1.0.129."
- `copilot --help` lists `login`, "Authenticate with Copilot".
- `copilot login --help`: "Authenticate with Copilot via OAuth." The browser
  is the default on a local desktop, and a device code in a remote
  environment such as SSH.
- `copilot login` in a terminal: "Opening your browser to authenticate...",
  then an address on github.com to visit if it does not open, then "Waiting
  for authorization...". Stopped there after 10 seconds.
- `copilot login --device-code` in a terminal: an address and a code to enter,
  then "Waiting for authorization...". Stopped there after 10 seconds.
- Its help lists no command that says whether it is signed in, so
  `signIn.status` stays null and Settings says "Not known", with Sign in.

## Checks

- Before the registry entry, `bun run test tests/agent-sign-in-login.test.tsx`:
  13 pass, 2 fail, both for Copilot's missing login.
- `bun run test tests/agent-sign-in-login.test.tsx tests/agent-sign-in.test.tsx tests/agent-registry.test.ts tests/agents.test.tsx tests/status-hooks-ui.test.tsx tests/plan-limits.test.tsx tests/session-start-rules.test.ts tests/agent-row-pick.test.tsx`: 187 pass, 0 fail.
- `bun run test tests/status-hook-dialog-browser.test.ts tests/agent-sign-in-browser.test.ts`: 14 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in the changed files.

## Not tried

- Finishing a login, or running it through the app.
- The desktop build, macOS, Windows, and the full suite.
