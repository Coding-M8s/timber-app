# Login shell PATH when Timber is opened from the Dock (issue 1053)

Run on macOS 26.6.2 arm64 with Bun 1.4.4 and Git 2.56.0.

## Commands

- `bun run test tests/login-path.test.ts tests/editor-launch.test.ts tests/open-in-editor.test.tsx tests/terminals.test.ts tests/new-worktree-agent.test.tsx tests/repository-agents.test.tsx`:
  364 pass, 7 skip, 0 fail, across 6 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. Warnings were
  inherited duplication and complexity in `src/mainview/engine/mock.ts`, not
  introduced by this change. 12 changed files.

## On this Mac

`gh` is at `/opt/homebrew/bin/gh`. With the Dock PATH
`/usr/bin:/bin:/usr/sbin:/sbin`, `which gh` does not find it. The login
interactive zsh PATH on this machine includes `/opt/homebrew/bin`.

A one-off Bun run with that Dock PATH, calling `applyLoginPath` and then
`findExecutable("gh", ...)`, first reported `gh` not found, then after the
login PATH was applied found `/opt/homebrew/bin/gh`. The not-found message
ended with `Use the full path in Settings.` and did not advise a restart.

`bun run build` produced `build/stable-macos-arm64/Timber.app`. The built
`Resources/app/bun/index.js` contains the login-PATH log line.

The app was then opened with:

```
open -n --env PATH=/usr/bin:/bin:/usr/sbin:/sbin --env SHELL=/bin/zsh \
  --env HOME="$HOME" --env USER="$USER" \
  --stdout /tmp/timber-dock-open.log --stderr /tmp/timber-dock-open.log \
  build/stable-macos-arm64/Timber.app
```

That is how Finder starts the app, with the short PATH a Dock or Finder
launch gives. The log printed `PATH includes the login shell's folders.`
and the window loaded (`loadURLInWebView` of `views://mainview/index.html`).
Launcher pid 12286 and bun pid 12287 were still running after that.

The same result was seen earlier when the launcher was started under
`env -i` with the Dock PATH: `PATH includes the login shell's folders.`

## Not tried

- Clicking a Dock icon by hand. The check used `open` of the built app.
- An Intel Mac, Linux, or Windows.
- The full test suite (CI runs it).
- A login shell that takes longer than five seconds on this machine; the
  unit test covers a slow shell with a short time limit.
- `ps eww` of the bun process still shows the PATH the process was started
  with. That is the kernel start environment, not later `process.env`
  changes. The log line and the lookup above are the check.

## After the Windows job of CI

CI on commit `6d32f1e2` passed every Linux check. `CI / test-windows` failed
one test: `on macOS the app takes the login shell's PATH > adds those
folders, so a program that was only there is found`. The stand-in shell's
file name was built from a PATH, and on Windows that name held `:` and `\`,
so writing the file failed with ENOENT.

The stand-in now gets a plain numbered name. The three tests that run those
POSIX scripts are skipped on Windows, as the editor stand-in tests are.
`bun run test tests/login-path.test.ts` on this Mac: 9 pass, 0 fail.
`bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
`bunx --no-install fallow audit --base origin/main`: exit 0.
