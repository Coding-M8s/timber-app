# Whether Windows can tell a hidden prompt (issue 1598)

Run on Windows 11 Home 10.0.26300 x64 with Bun 1.4.5, Git 2.50.1.windows.1,
Timber 0.5.10, Python 3.13.14, Node 24.13.1, Windows PowerShell 5.1, Claude
Code 2.1.358, and Codex 0.166.0. Sessions ran in node-pty's ConPTY
(`startPseudoTerminal` in `src/bun/pseudo-terminal.ts`, the one the app uses),
with keys written as win32-input-mode events as the app writes them.

## The answer

The console input mode of a ConPTY session **can be read** from outside
without changing anything, but it **does not tell** whether a prompt hides what
is typed. So the desktop keeps answering no on Windows, and the phone's words
before the cursor (`asksForSecret`) are all it has. The limit is written in
`docs/phone.md` (Passwords) and the comment of `src/bun/hidden-input.ts`, and what
to try on a phone is in `docs/windows-gaps/1598-windows-hidden-input.md`.

How it is read: a separate process calls `FreeConsole`, `AttachConsole(pid)`
with the session's leading process, opens `CONIN$` with `GENERIC_READ` only,
calls `GetConsoleMode`, and `FreeConsole` again. Each read took 35 to 250 ms.
It changes no mode, and the session wrote no bytes in the 1.5 seconds after
each read, but the reader joins the session's console for that moment, so it
could never run in the app's main process.

Why it cannot tell: on Linux a password prompt is the one thing that reads a
line with echo off. On Windows almost nothing uses the console's own line
editing: each program reads keys one at a time and draws them, or not, itself.
All but one of the hidden prompts tried have exactly the mode of a prompt
that shows its letters:

- `0x0`: Python's `getpass` and Windows OpenSSH's passphrase prompt, and also
  cmd's `pause`.
- `0x1f1`: `runas`'s password prompt, and also `choice`.
- `0x2e9`: Git's password prompt, and also Git's user name prompt.
- `0x2e8`: Git Bash's `read -s` and Git for Windows' `ssh-keygen`, and also
  Git Bash's prompt, `read`, `less`, and Vim.

`Read-Host -AsSecureString` (`0x1e0`) shares its mode with nothing tried, but
no rule takes it and the others without visible prompts too. The Linux rule
(line input on, echo off) matched no hidden prompt. The closest other rule,
line input, echo, window input, and VT input all off (`mode & 0x20e` is 0),
takes `getpass`, OpenSSH, `runas`, and `Read-Host -AsSecureString`, and leaves
out cmd, PowerShell, Claude Code, Node, and the Python REPL. But it also takes
`pause` and `choice`, and, in the second run below, `gh auth login`'s menu,
which shows what is typed to filter it (`0x1f0`), and Codex's trust menu
(`0x1f0`; Codex's update notice before it read `0x98`). Codex's mode changes
from screen to screen, so the phone could keep nothing typed in an agent
session, and the rule would still miss everything under Git for Windows.

## The experiment

`probe.ts`, which reads the mode of the console that process `<pid>` is in:

```ts
// Reads the input mode of the console that process <pid> is attached to, from outside, changing nothing.
import { dlopen, FFIType, ptr } from "bun:ffi";
const k = dlopen("kernel32.dll", {
  FreeConsole: { args: [], returns: FFIType.i32 },
  AttachConsole: { args: [FFIType.u32], returns: FFIType.i32 },
  CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr], returns: FFIType.ptr },
  GetConsoleMode: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
  GetLastError: { args: [], returns: FFIType.u32 },
});
const pid = Number(process.argv[2]);
k.symbols.FreeConsole();
if (!k.symbols.AttachConsole(pid)) { console.log(JSON.stringify({ error: "attach", code: k.symbols.GetLastError() })); process.exit(2); }
const name = Buffer.from("CONIN$\0", "utf16le");
const h = k.symbols.CreateFileW(ptr(name), 0x80000000, 1 | 2, null, 3, 0, null);
if (!h || Number(h) === -1) { console.log(JSON.stringify({ error: "open", code: k.symbols.GetLastError() })); process.exit(3); }
const mode = new Uint32Array(1);
const ok = k.symbols.GetConsoleMode(h, ptr(mode));
k.symbols.CloseHandle(h);
k.symbols.FreeConsole();
const m = mode[0];
console.log(JSON.stringify({ ok: !!ok, mode: "0x" + m.toString(16), line: !!(m & 2), echo: !!(m & 4), processed: !!(m & 1), vt: !!(m & 0x200) }));
```

`experiment.ts`, beside it, starts each case in a new ConPTY, types its keys,
reads the mode twice 1.5 seconds apart, and counts the bytes the session wrote
in between. The cases need Python, Git for Windows, Windows OpenSSH, Node,
Claude Code, and Codex installed; the script makes `k1`, a key with a
passphrase, itself.

```ts
// Run from a timber-app checkout: bun <folder>/experiment.ts (probe.ts beside it).
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const { startPseudoTerminal } = await import(join(process.cwd(), "src/bun/pseudo-terminal.ts"));
const { asWin32KeyEvents } = await import(join(process.cwd(), "src/shared/win32-input.ts"));
const start = startPseudoTerminal();
const folder = mkdtempSync(join(tmpdir(), "hidden-input-"));
Bun.spawnSync(["C:\\Windows\\System32\\OpenSSH\\ssh-keygen.exe", "-q", "-t", "ed25519", "-N", "secretpw", "-f", join(folder, "k1")]);
const ENTER = "\x1b[13;28;13;1;0;1_\x1b[13;28;13;0;0;1_";
const keys = (text: string) => text.split("\r").map(part => asWin32KeyEvents(part)).join(ENTER);
async function probe(pid: number): Promise<string> {
	const child = Bun.spawn([process.execPath, join(import.meta.dir, "probe.ts"), String(pid)], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const text = (await new Response(child.stdout).text()).trim();
	await child.exited;
	return text;
}
const GIT = "C:\\Program Files\\Git";
const NO_READLINE = ["powershell.exe", "-NoLogo", "-NoProfile", "-NoExit", "-Command", "Remove-Module PSReadLine"];
const BASH = `"${GIT}\\bin\\bash.exe" --norc -i\r`;
const GIT_FILL = ["git -c credential.helper= credential fill\r", "protocol=https\r", "host=example.invalid\r", "\r"];
const cases: { label: string; hidden: boolean; argv?: string[]; type?: string[]; wait?: number }[] = [
	{ label: "cmd prompt", hidden: false },
	{ label: "cmd set /p", hidden: false, type: ["set /p x=Name: \r"] },
	{ label: "cmd pause", hidden: false, type: ["pause\r"] },
	{ label: "cmd choice", hidden: false, type: ["choice /c yn\r"] },
	{ label: "runas password", hidden: true, type: ["runas /user:nosuchuser cmd\r"] },
	{ label: "Python input()", hidden: false, type: [`python -c "input('Name: ')"\r`] },
	{ label: "Python getpass", hidden: true, type: [`python -c "import getpass; getpass.getpass()"\r`] },
	{ label: "Windows OpenSSH ssh-keygen -y passphrase", hidden: true, type: ["C:\\Windows\\System32\\OpenSSH\\ssh-keygen.exe -y -f k1\r"] },
	{ label: "Git for Windows ssh-keygen -y passphrase", hidden: true, type: [`"${GIT}\\usr\\bin\\ssh-keygen.exe" -y -f k1\r`] },
	{ label: "git credential fill, user name", hidden: false, type: GIT_FILL },
	{ label: "git credential fill, password", hidden: true, type: [...GIT_FILL, "bob\r"] },
	{ label: "Git Bash prompt", hidden: false, type: [BASH] },
	{ label: "Git Bash read", hidden: false, type: [BASH, "read -p 'Name: ' x\r"] },
	{ label: "Git Bash read -s", hidden: true, type: [BASH, "read -s -p 'Password: ' x\r"] },
	{ label: "Git less", hidden: false, type: [`"${GIT}\\usr\\bin\\less.exe" C:\\Windows\\win.ini\r`] },
	{ label: "Git vim", hidden: false, type: [`"${GIT}\\usr\\bin\\vim.exe" -u NONE\r`] },
	{ label: "PowerShell 5.1 prompt (PSReadLine)", hidden: false, argv: ["powershell.exe", "-NoLogo"], wait: 5000 },
	{ label: "PowerShell 5.1 Read-Host (PSReadLine)", hidden: false, argv: ["powershell.exe", "-NoLogo"], wait: 5000, type: ["$a = Read-Host 'Name'\r"] },
	{ label: "PowerShell 5.1 Read-Host -AsSecureString (PSReadLine)", hidden: true, argv: ["powershell.exe", "-NoLogo"], wait: 5000, type: ["$s = Read-Host -AsSecureString 'Password'\r"] },
	{ label: "PowerShell 5.1 prompt (no PSReadLine)", hidden: false, argv: NO_READLINE, wait: 5000 },
	{ label: "PowerShell 5.1 Read-Host -AsSecureString (no PSReadLine)", hidden: true, argv: NO_READLINE, wait: 5000, type: ["$s = Read-Host -AsSecureString 'Password'\r"] },
	{ label: "Claude Code", hidden: false, argv: ["claude.exe"], wait: 12000 },
	{ label: "Codex", hidden: false, argv: ["codex.exe"], wait: 12000 },
	{ label: "Node setRawMode(true)", hidden: false, argv: ["node.exe", "-e", "process.stdin.setRawMode(true); process.stdin.resume(); setTimeout(() => process.exit(), 20000)"], wait: 3000 },
];
console.log("| What runs | Hidden | Mode | Line | Echo | Processed | VT input | Same when read again | Bytes written after the read | Last words on the screen |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const c of cases) {
	let output = "";
	const term = start({ argv: c.argv ?? ["cmd.exe"], cwd: folder, env: { ...process.env, GIT_TERMINAL_PROMPT: "1", GCM_INTERACTIVE: "never" }, cols: 120, rows: 30, data: (text: string) => { output += text; } });
	await Bun.sleep(c.wait ?? 2500);
	for (const step of c.type ?? []) { term.write(keys(step)); await Bun.sleep(2500); }
	const before = output.length;
	const first = await probe(term.pid);
	await Bun.sleep(1500);
	const written = output.length - before;
	const again = await probe(term.pid);
	const mode = JSON.parse(first);
	const screen = output.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?<>=]*[A-Za-z]/g, "").replace(/\s+/g, " ").trim().slice(-40).replaceAll("|", "/");
	const yes = (on: boolean) => on ? "on" : "off";
	console.log(`| ${c.label} | ${c.hidden ? "yes" : "no"} | ${mode.mode} | ${yes(mode.line)} | ${yes(mode.echo)} | ${yes(mode.processed)} | ${yes(mode.vt)} | ${again === first ? "yes" : "no"} | ${written} | \`${screen.replaceAll("`", "'")}\` |`);
	term.kill();
	term.close();
	await Bun.sleep(500);
}
process.exit(0);
```

Run from the worktree:

```
bun <folder>/experiment.ts
```

It printed, exit code 0 (Mode bits: 0x1 processed, 0x2 line input, 0x4 echo,
0x200 VT input):

| What runs | Hidden | Mode | Line | Echo | Processed | VT input | Same when read again | Bytes written after the read | Last words on the screen |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cmd prompt | no | 0x1e7 | on | on | on | off | yes | 0 | `\AppData\Local\Temp\hidden-input-6fHC6x>` |
| cmd set /p | no | 0x1e7 | on | on | on | off | yes | 0 | `hidden-input-6fHC6x>set /p x=Name: Name:` |
| cmd pause | no | 0x0 | off | off | off | off | yes | 0 | `6x>pause Press any key to continue . . .` |
| cmd choice | no | 0x1f1 | off | off | on | off | yes | 0 | `\hidden-input-6fHC6x>choice /c yn [Y,N]?` |
| runas password | yes | 0x1f1 | off | off | on | off | yes | 0 | `r cmd Enter the password for nosuchuser:` |
| Python input() | no | 0x1f7 | on | on | on | off | yes | 0 | `6fHC6x>python -c "input('Name: ')" Name:` |
| Python getpass | yes | 0x0 | off | off | off | off | yes | 0 | `rt getpass; getpass.getpass()" Password:` |
| Windows OpenSSH ssh-keygen -y passphrase | yes | 0x0 | off | off | off | off | yes | 0 | `sh-keygen.exe -y -f k1 Enter passphrase:` |
| Git for Windows ssh-keygen -y passphrase | yes | 0x2e8 | off | off | off | on | yes | 0 | `exe" -y -f k1 Enter passphrase for "k1":` |
| git credential fill, user name | no | 0x2e9 | off | off | on | on | yes | 0 | ` Username for 'https://example.invalid':` |
| git credential fill, password | yes | 0x2e9 | off | off | on | on | yes | 0 | `sword for 'https://bob@example.invalid':` |
| Git Bash prompt | no | 0x2e8 | off | off | off | on | yes | 0 | `es\Git\bin\bash.exe" --norc -i bash-5.2$` |
| Git Bash read | no | 0x2e8 | off | off | off | on | yes | 0 | `rc -i bash-5.2$ read -p 'Name: ' x Name:` |
| Git Bash read -s | yes | 0x2e8 | off | off | off | on | yes | 0 | `5.2$ read -s -p 'Password: ' x Password:` |
| Git less | no | 0x2e8 | off | off | off | on | yes | 0 | `] [Mail] MAPI=1 C:\Windows\win.ini (END)` |
| Git vim | no | 0x2e8 | off | off | off | on | yes | 0 | `:help cp-default<Enter> for info on this` |
| PowerShell 5.1 prompt (PSReadLine) | no | 0x1e4 | off | on | off | off | yes | 0 | `\AppData\Local\Temp\hidden-input-6fHC6x>` |
| PowerShell 5.1 Read-Host (PSReadLine) | no | 0x1e7 | on | on | on | off | yes | 0 | `-Host 'Name> $a = Read-Host 'Name' Name:` |
| PowerShell 5.1 Read-Host -AsSecureString (PSReadLine) | yes | 0x1e0 | off | off | off | off | yes | 0 | `ost -AsSecureString 'Password' Password:` |
| PowerShell 5.1 prompt (no PSReadLine) | no | 0x1e7 | on | on | on | off | yes | 0 | `\AppData\Local\Temp\hidden-input-6fHC6x>` |
| PowerShell 5.1 Read-Host -AsSecureString (no PSReadLine) | yes | 0x1e0 | off | off | off | off | yes | 0 | `ost -AsSecureString 'Password' Password:` |
| Claude Code | no | 0x208 | off | off | off | on | yes | 0 | ` folder enter to confirm · esc to cancel` |
| Codex | no | 0x98 | off | off | off | off | yes | 0 | `ntilnextversionenter continue · esc skip` |
| Node setRawMode(true) | no | 0x208 | off | off | off | on | yes | 0 | `` |

For the PSReadLine rows Enter is a real Enter key: PSReadLine took the
experiment's first try, a carriage return with no virtual key, as a letter, and
did not run the command. `Get-Credential -UserName bob -Message m` in Windows
PowerShell 5.1 showed no prompt in the console, and the mode read `0x1f7`, so
it is not in the table.

A second run, `drive7.ts` beside `probe.ts`, read programs that show what is
typed while they read keys one at a time, and checked each against the rule
`mode & 0x20e` is 0. Codex was given Esc to pass its update notice; Claude
Code ran in this worktree, which it already trusted. `GH_CONFIG_DIR` pointed
at an empty folder, so `gh auth login` asked from the start.

```ts
import { join } from "node:path";
const root = "<worktree>";
const { startPseudoTerminal } = await import(join(root, "src/bun/pseudo-terminal.ts"));
const { asWin32KeyEvents } = await import(join(root, "src/shared/win32-input.ts"));
const start = startPseudoTerminal();
const ESC = "\x1b[27;1;27;1;0;1_\x1b[27;1;27;0;0;1_";
async function probe(pid: number) {
	const c = Bun.spawn([process.execPath, join(import.meta.dir, "probe.ts"), String(pid)], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const t = (await new Response(c.stdout).text()).trim(); await c.exited; return t;
}
const cases: [string, string[], string, string[], number][] = [
	["Codex input box", ["codex.exe"], root, [ESC], 12000],
	["Claude Code input box", ["claude.exe"], root, [], 15000],
	["Python REPL", ["python.exe"], root, [], 4000],
	["Node REPL", ["node.exe"], root, [], 4000],
	["gh auth login first menu", ["gh.exe", "auth", "login"], root, [], 5000],
];
for (const [label, argv, cwd, keys, wait] of cases) {
	let output = "";
	const term = start({ argv, cwd, env: { ...process.env, GH_CONFIG_DIR: join(import.meta.dir, "ghcfg") }, cols: 120, rows: 30, data: (t: string) => { output += t; } });
	await Bun.sleep(wait);
	for (const k of keys) { term.write(k); await Bun.sleep(4000); }
	const m = JSON.parse(await probe(term.pid));
	const screen = output.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?<>=]*[A-Za-z]/g, "").replace(/\s+/g, " ").trim().slice(-70);
	console.log(`${label} | ${m.mode} | rule (mode & 0x20e) === 0: ${(parseInt(m.mode, 16) & 0x20e) === 0} | ${JSON.stringify(screen)}`);
	term.kill(); term.close(); await Bun.sleep(500);
}
process.exit(0);
```

It printed, exit code 0:

| What runs | Mode | Taken by the rule | Last words on the screen |
| --- | --- | --- | --- |
| Codex, after Esc | 0x1f0 | yes | `› 1. Trust and continue 2.Quitenter continue · esc quit` |
| Claude Code input box | 0x208 | no | `auto mode on(shift+tab to cycle) · ← for agents` |
| Python REPL | 0x3f7 | no | `or "license" for more information. >>>` |
| Node REPL | 0x208 | no | `Type ".help" for more information. >` |
| `gh auth login` first menu | 0x1f0 | yes | `[Use arrows to move, type to filter] > GitHub.com Other` |

## Tests

- `bun run test tests/phone-kept-typing.test.ts tests/hidden-input.test.ts`:
  13 pass, 1 skip (the Linux and macOS `stty` case), 0 fail. The new case
  checks that `asksForSecret` takes the prompts the table shows (Python and
  PowerShell's "Password: ", `runas`, both `ssh-keygen`s, Git's password) and
  not cmd's, PowerShell's, `pause`'s, `choice`'s, or Git's user name prompt.
- `bun run typecheck`: exit 0.
- `bun run check:fallow:quick`: no issues, exit 0.
- `bunx --no-install fallow audit --base origin/main`: no issues in 5 changed
  files, exit 0.
- `bun run test:change --quick`: 874 files, 12164 pass, 925 skip, 1 fail, exit 1. The
  failure is `tests/replay-landing-cases.test.ts`, which this change does not
  touch: `symlinkSync` gives EPERM on this Windows machine. An earlier run had
  3 failures it did not name in the kept output, and the rerun had only that
  one.

## Not tried

- A real phone: nothing was typed on one at these prompts. That is
  `docs/windows-gaps/1598-windows-hidden-input.md`.
- PowerShell 7 (`pwsh`), which this machine does not have, and `ssh` asking
  for a server's password, with no server to ask.
