# `timber crew` on Windows (issue 1591)

Run on Windows 11 Home 10.0.26300 x64 with Bun 1.4.5, Git 2.50.1.windows.1,
Timber 0.5.10 (`vendor/timber/v0.5.10/windows-x64/timber.exe`, fetched with
`bun run fetch:timber`), Windows PowerShell 5.1, and Codex 0.166.0 installed.

## Before the change: where a private folder can go

- `icacls %LOCALAPPDATA%\Temp` listed `CodexSandboxUsers:(OI)(CI)(M)`, an
  unnamed SID with `(OI)(CI)(M)`, SYSTEM, Administrators, and the person.
  `Get-LocalGroupMember CodexSandboxUsers` listed the local users
  `CodexSandboxOffline` and `CodexSandboxOnline`. So a folder made in the
  temporary folder, as the handoff and status folders are, lets other
  accounts read and write it.
- A scratch folder given `icacls <folder> /inheritance:r /grant:r
  <user>:(OI)(CI)F *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F` listed only
  those three. Under Bun, `mkdtemp` folders made in it and files in those
  showed the same three as `(I)`, and `linkSync` (Timber's way of leaving a
  request), `renameSync`, and `utimesSync` all worked there.
- Timber's `folderProblem` (Coding-M8s/timber, src/app-handoff.ts) is given
  `process.getuid?.()`, undefined on Windows, so it checks only that the
  folder is absolute, exists, and is no link. The contract change is
  Coding-M8s/timber issue 397.
- Reading every process's command line, working folder, and environment
  through `bun:ffi` took 49 ms for 355 processes, of which 173 could be
  opened, and found a test process started with `crew ask q.txt` and
  `TIMBER_APP_CREW` set. A `Win32_Process` query took 865 ms from a new
  PowerShell (170 ms inside one), and gives no environment.

## The reader's cost

The app looks for waiting commands only while a session has a request with
no reply. With the change, one look (`windowsAskProcesses()`, timed with
`performance.now()` around `await list()`) took 537 to 1871 ms while the
machine ran other test suites at 100% CPU load (about 520 processes, 37 of
them Bun). The reader lets the main thread run after every 16 processes:
the longest time the thread was held, measured with a `setImmediate` chain,
was 96 to 326 ms under that load. The first probe above, on a quiet machine,
read all 355 processes in 49 ms.

## Tests

`bun run test tests/crew.test.ts tests/windows-crew-folder.test.ts tests/windows-crew-processes.test.ts`:
34 pass, 62 skip, 0 fail, after the reader was made to yield and its logic was put behind calls a test can stand in for. These ran on Windows:

- The real `timber.exe crew ask`, run from its own folder with the question
  by a relative name: its question shows as waited for (found through the
  Windows process reader), it prints the answer given, and exits 0. Killed,
  its question is no longer waited for and leaves after 30 seconds. Answered
  after a restart, the same command run again prints the answer.
- The real `timber.exe crew propose`, `delegate`, `wait`, `send`,
  `status --json`, and `add`, from an orchestrator's folder: each request
  reached the app's `command`, and each exited 0 printing the answer. `land`
  is not answered by the app on any system yet, so it was not run.
- `lockWindowsCrewRoot` with the real `whoami` and `icacls`: the parent shows
  exactly three entries, none inherited; a `mkdtemp` folder in it and a file
  in that inherit the same three; a second run leaves the same three.
- A running stand-in process with `crew ask question.md` in its arguments is
  found with its arguments, working folder, `TIMBER_APP_CREW`, and question.
- With `platform: "win32"`: a folder per session in the parent, which is
  made ready once; a parent that cannot be made private gives no folder and
  one warning; a kept session's folder is taken up after a restart, and a
  killed run's folder is removed.
- The reader's logic with stand-in calls, which runs on every system: a
  process's folder and environment read from its process parameters, only a
  `crew ask` read further, and every process looked at in turns.

The suites that need file modes or symbolic links skip on Windows, among
them the new Linux cases of the cleanup at launch (a killed run's folder is
removed with no kept sessions; kept, this run's, and lately touched folders
stay; links, files, other names, and open folders stay). CI ran them on
Linux: all eight test shards of PR 1694 passed.

Also: `bun run typecheck` passed. `bun run check:fallow:quick`: no issues.
`bunx --no-install fallow audit --base origin/main`: 3 functions above
threshold as a static CRAP estimate, all older ones in the changed files
(`readRequests` and `answer` in src/bun/crew.ts, `look` in
src/bun/crew-waiting.ts). `bun run test:change --list` picks all 1267 test
files on Windows, so the covering files were run instead.

## Not tried

- The built app on Windows: an orchestrator and workers in its sessions, a
  question on a card and a phone, and Codex started by the app. No desktop
  build was run.
- Another Windows account reading or writing the folder: no second account
  was set up. Only `icacls` was read.
- A `crew ask` from Codex's Windows sandbox, which runs commands as the
  CodexSandbox users and so likely cannot open the folder.
