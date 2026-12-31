# Windows: keep sessions running after Timber quits (issue 1589)

## The private connection, tried first

Run on Windows 11 Home x64 (10.0.26300), as one user, with the Bun that
Electrobun 2.0.8 bundles (`build/dev-win-x64/Timber-dev/bin/bun.exe`, 1.4.4)
unless said otherwise, and Windows PowerShell 5.1 for reading access lists.
The scripts were run from a scratch folder outside the repository; they are
copied at the end. `<me>` stands for the user's SID, and `<user>` for the
account name.

1. Bun on a named pipe (system Bun 1.4.5):
   `bun listen.ts '\\.\pipe\timber-spike-a1' 6000 &` then
   `bun connect.ts '\\.\pipe\timber-spike-a1'` printed `LISTENING`,
   `server got ping`, `client got pong:ping`. `existsSync` on a live pipe gave
   `true`, on a missing one `false`.
2. The default access list of a pipe Bun makes (system Bun 1.4.5):
   `powershell -File acl.ps1 timber-spike-a2` printed
   `Everyone | Allow | Read, Synchronize`,
   `NT AUTHORITY\ANONYMOUS LOGON | Allow | Read, Synchronize`, and full
   control for SYSTEM, Administrators, and `<user>`; SDDL
   `D:(A;;FR;;;WD)(A;;FR;;;AN)(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;<me>)`.
3. Changing it through .NET from PowerShell (`tighten.ps1`):
   `SetAccessControl` threw `Attempted to perform an unauthorized operation`,
   and the list stayed as in 2.
4. Changing it through `bun:ffi` from another process (`tighten.ts`): printed
   `ok`; a later `acl.ps1` printed only SYSTEM and `<user>`, SDDL
   `D:P(A;;FA;;;SY)(A;;FA;;;<me>)`, and `connect.ts` still got `pong:ping`.
   A connection after that still read the same SDDL.
5. Changing it from inside the listening host, right after `Bun.listen`
   (`host-spike.ts`, bundled Bun 1.4.4): printed
   `host: listening and tightened \\.\pipe\timber-spike-b1 bun 1.4.4`;
   `acl.ps1` then printed SYSTEM and `<user>` only, SDDL
   `D:P(A;;FA;;;SY)(A;;FA;;;<me>)`.
6. The proof against the real host (`proof.ts client`, against
   `host-spike.ts`, bundled Bun): `client: host proved itself, sending hello
   with token`, and the host received the hello.
7. The proof against a squatter that does not know the token
   (`proof.ts squatter` and `proof.ts client`, bundled Bun): the squatter
   received only `prove <nonce>`, and the client printed
   `client: REFUSED host, token not sent`.
8. A host starting on a taken name: with a .NET `NamedPipeServerStream`
   holding `timber-spike-b2` (`squat.ps1`), `host-spike.ts` printed
   `host: listen failed: Error: listen EADDRINUSE: \\.\pipe\timber-spike-b2`
   and exited 2. The same with a second Bun holding the name (system Bun).
9. Mode bits (bundled Bun): `lstatSync` of `%LOCALAPPDATA%` and of a file
   gave mode `666`, uid `0`; `process.getuid` is `undefined`.
10. The settings folder: `icacls %LOCALAPPDATA%` and
    `icacls %LOCALAPPDATA%\com.codingm8s.timber-app` list, inherited, a local
    group with `(OI)(CI)(RX)` besides SYSTEM, Administrators, and `<user>`.
11. A private host folder (`folder.ts`, system Bun 1.4.5): before, SDDL
    `D:AI(A;OICIID;0x1200a9;;;<group>)(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;<me>)`;
    `SetNamedSecurityInfoW` returned 0; after,
    `D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;<me>)`; a token file written in it
    then had `D:AI(A;ID;FA;;;SY)(A;ID;FA;;;<me>)`, and `icacls` listed only
    SYSTEM and `<user>`.

Not tried: a connection from a second Windows account (this machine has no
second account to sign in to), the installed app, and every later part of
the issue (ConPTY in the host, stopping, starting, updates, notices).

### The scripts

`listen.ts`:

```ts
const name = process.argv[2] ?? "\\\\.\\pipe\\timber-spike-" + Math.random().toString(16).slice(2);
try {
  const l = Bun.listen({ unix: name, socket: { open(s) { console.log("server: open"); }, data(s, d) { console.log("server got", d.toString()); s.write("pong:" + d.toString()); }, close() { console.log("server: close"); } } });
  console.log("LISTENING", name);
} catch (e) { console.log("LISTEN FAILED", String(e), (e as any).code); process.exit(2); }
setTimeout(() => process.exit(0), Number(process.argv[3] ?? 15000));
```

`connect.ts`:

```ts
const name = process.argv[2];
try {
  const s = await Bun.connect({ unix: name, socket: { data(s, d) { console.log("client got", d.toString()); s.end(); }, close() { console.log("client close"); process.exit(0); }, error(s, e) { console.log("client error", String(e)); } } });
  s.write("ping");
} catch (e) { console.log("CONNECT FAILED", String(e)); process.exit(1); }
setTimeout(() => { console.log("timeout"); process.exit(3); }, 3000);
```

`acl.ps1`:

```powershell
param([string]$Name)
$c = New-Object System.IO.Pipes.NamedPipeClientStream('.', $Name, [System.IO.Pipes.PipeDirection]::InOut)
$c.Connect(2000)
$sec = $c.GetAccessControl()
"OWNER: " + $sec.GetOwner([System.Security.Principal.NTAccount])
$sec.GetAccessRules($true,$true,[System.Security.Principal.NTAccount]) | ForEach-Object { "{0} | {1} | {2}" -f $_.IdentityReference, $_.AccessControlType, $_.PipeAccessRights }
"SDDL: " + $sec.GetSecurityDescriptorSddlForm('All')
$c.Dispose()
```

`tighten.ps1`:

```powershell
param([string]$Name)
$c = New-Object System.IO.Pipes.NamedPipeClientStream('.', $Name, [System.IO.Pipes.PipeAccessRights]'ReadData, WriteData, ReadPermissions, ChangePermissions', [System.IO.Pipes.PipeOptions]::None, [System.Security.Principal.TokenImpersonationLevel]::None, [System.IO.HandleInheritability]::None)
$c.Connect(2000)
$sec = New-Object System.IO.Pipes.PipeSecurity
$sec.SetSecurityDescriptorSddlForm("D:P(A;;FA;;;SY)(A;;FA;;;" + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value + ")")
$c.SetAccessControl($sec)
"tightened"
$c.Dispose()
```

`tighten.ts`:

```ts
import { dlopen, FFIType, ptr } from "bun:ffi";
const k32 = dlopen("kernel32.dll", {
  CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr], returns: FFIType.ptr },
  CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
  GetLastError: { args: [], returns: FFIType.u32 },
  LocalFree: { args: [FFIType.ptr], returns: FFIType.ptr },
});
const adv = dlopen("advapi32.dll", {
  ConvertStringSecurityDescriptorToSecurityDescriptorW: { args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  GetSecurityDescriptorDacl: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  SetSecurityInfo: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.u32 },
});
const w = (s: string) => Buffer.from(s + "\0", "utf16le");
export function tighten(pipe: string, sddl: string): string {
  const WRITE_DAC = 0x40000, READ_CONTROL = 0x20000, OPEN_EXISTING = 3;
  const name = w(pipe);
  const h = k32.symbols.CreateFileW(ptr(name), WRITE_DAC | READ_CONTROL, 0, null, OPEN_EXISTING, 0, null);
  if (h === null || Number(h) === -1 || Number(h) === 0xffffffffffffffff) return "CreateFileW failed " + k32.symbols.GetLastError();
  const sdOut = new BigUint64Array(1);
  const s = w(sddl);
  if (!adv.symbols.ConvertStringSecurityDescriptorToSecurityDescriptorW(ptr(s), 1, ptr(sdOut), null)) return "convert failed " + k32.symbols.GetLastError();
  const present = new Int32Array(1), defaulted = new Int32Array(1), dacl = new BigUint64Array(1);
  adv.symbols.GetSecurityDescriptorDacl(Number(sdOut[0]) as any, ptr(present), ptr(dacl), ptr(defaulted));
  const rc = adv.symbols.SetSecurityInfo(h, 6, 0x4 | 0x80000000, null, null, Number(dacl[0]) as any, null);
  k32.symbols.LocalFree(Number(sdOut[0]) as any);
  k32.symbols.CloseHandle(h);
  return rc === 0 ? "ok" : "SetSecurityInfo error " + rc;
}
if (import.meta.main) console.log(tighten(process.argv[2]!, process.argv[3]!));
```

`host-spike.ts`:

```ts
// Spike host: listen on a named pipe, then at once make its access list SYSTEM and this user only, from inside this process. Refuses to run when that fails.
import { createHmac } from "node:crypto";
import { tighten } from "./tighten.ts";
const [pipe, sid, token] = [process.argv[2]!, process.argv[3]!, process.argv[4]!];
const mac = (nonce: string) => createHmac("sha256", token).update("timber-host-proof\n" + nonce).digest("hex");
let listener;
try {
  listener = Bun.listen({ unix: pipe, socket: { data(s, d) { const m = /^prove (\w+)/.exec(d.toString()); if (m) s.write("proof " + mac(m[1]!) + "\n"); else console.log("host received:", d.toString().slice(0, 80)); } } });
} catch (e) { console.log("host: listen failed:", String(e)); process.exit(2); }
const result = tighten(pipe, `D:P(A;;FA;;;SY)(A;;FA;;;${sid})`);
if (result !== "ok") { console.log("host: tighten failed, stopping:", result); listener.stop(true); process.exit(3); }
console.log("host: listening and tightened", pipe, "bun", Bun.version);
setTimeout(() => process.exit(0), Number(process.argv[5] ?? 8000));
```

`proof.ts`:

```ts
// Spike: the app refuses a pipe whose server cannot prove it knows the token, and never sends the token to it.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
const [mode, pipe, token] = [process.argv[2], process.argv[3]!, process.argv[4] ?? "x".repeat(64)];
const mac = (t: string, nonce: string) => createHmac("sha256", t).update("timber-host-proof\n" + nonce).digest("hex");
if (mode === "host" || mode === "squatter") {
  Bun.listen({ unix: pipe, socket: { data(s, d) {
    const text = d.toString(); console.log(mode, "received:", text.slice(0, 120));
    const m = /^prove (\w+)/.exec(text);
    if (m) s.write("proof " + (mode === "host" ? mac(token, m[1]!) : "0".repeat(64)) + "\n");
  } } });
  console.log(mode, "listening"); setTimeout(() => process.exit(0), 6000);
} else {
  const nonce = randomBytes(32).toString("hex");
  const s = await Bun.connect({ unix: pipe, socket: { data(s, d) {
    const got = /^proof (\w+)/.exec(d.toString())?.[1] ?? "";
    const want = mac(token, nonce);
    if (got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want))) { console.log("client: host proved itself, sending hello with token"); s.write("hello " + token); }
    else console.log("client: REFUSED host, token not sent");
    setTimeout(() => process.exit(0), 300);
  } } });
  s.write("prove " + nonce);
}
```

`squat.ps1`:

```powershell
param([string]$Name)
$s = New-Object System.IO.Pipes.NamedPipeServerStream($Name, [System.IO.Pipes.PipeDirection]::InOut, 4)
"PS squatter listening"
Start-Sleep -Seconds 6
```

`folder.ts`:

```ts
import { dlopen, FFIType, ptr } from "bun:ffi";
import { mkdirSync, writeFileSync } from "node:fs";
const adv = dlopen("advapi32.dll", {
  ConvertStringSecurityDescriptorToSecurityDescriptorW: { args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  GetSecurityDescriptorDacl: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  SetNamedSecurityInfoW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.u32 },
  GetNamedSecurityInfoW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.u32 },
  ConvertSecurityDescriptorToStringSecurityDescriptorW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
});
const w = (s: string) => Buffer.from(s + "\0", "utf16le");
import { CString, read, toArrayBuffer } from "bun:ffi";
function sddlOf(path: string): string {
  const sd = new BigUint64Array(1); const p = w(path);
  const rc = adv.symbols.GetNamedSecurityInfoW(ptr(p), 1, 0x1 | 0x4, null, null, null, null, ptr(sd));
  if (rc !== 0) return "err " + rc;
  const out = new BigUint64Array(1), len = new Uint32Array(1);
  adv.symbols.ConvertSecurityDescriptorToStringSecurityDescriptorW(Number(sd[0]) as any, 1, 0x1 | 0x4, ptr(out), ptr(len));
  return Buffer.from(toArrayBuffer(Number(out[0]) as any, 0, len[0]! * 2)).toString("utf16le");
}
const dir = process.argv[2]!, sid = process.argv[3]!;
mkdirSync(dir, { recursive: true });
console.log("before:", sddlOf(dir));
const sd = new BigUint64Array(1); const s = w(`D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;${sid})`);
adv.symbols.ConvertStringSecurityDescriptorToSecurityDescriptorW(ptr(s), 1, ptr(sd), null);
const present = new Int32Array(1), def = new Int32Array(1), dacl = new BigUint64Array(1);
adv.symbols.GetSecurityDescriptorDacl(Number(sd[0]) as any, ptr(present), ptr(dacl), ptr(def));
console.log("set rc", adv.symbols.SetNamedSecurityInfoW(ptr(w(dir)), 1, 0x4 | 0x80000000, null, null, Number(dacl[0]) as any, null));
console.log("after:", sddlOf(dir));
writeFileSync(dir + "\\token", "secret\n");
console.log("token file:", sddlOf(dir + "\\token"));
```

## The build

Run on the same machine, Windows 11 Home x64 (10.0.26300), Git 2.50.1, with
Bun 1.4.5 for the tests and the Bun Electrobun 2.0.8 bundles (1.4.4) for the
built host.

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: dead code 0,
  duplication 0, and 4 complexity warnings, all of functions that were over
  the limits before (`readCarry`, `readGreeting`, `connect`, `playChoice`).
- `bun run test tests/host-protocol.test.ts tests/host-paths.test.ts tests/session-host.test.ts tests/kept-sessions.test.ts tests/terminals-kept.test.ts tests/session-host-windows.test.ts tests/windows-host-parts.test.ts tests/sounds.test.ts`:
  92 pass, 151 skip, 0 fail. The skipped ones are the Linux host suites,
  which need `/bin/sh` and Unix sockets; CI runs them on Linux.
- `bun test tests/session-host-windows.test.ts`: 8 pass, 0 fail. With real
  named pipes, ConPTY through node-pty, and `cmd.exe`: a session's output
  comes; the pipe, the folder, and the token file are the person's alone;
  closing a session and Stop all leave none of its process tree (a
  `start /b ping` its shell started included), and the host ends; a program
  that took the pipe's name first only ever hears `prove`, is refused, and
  new sessions run in the app; a host whose name is taken does not start;
  the host as a detached program keeps a session counting after its first
  client let go, and a second client gets the counts from meanwhile; a copy
  is laid out as the install is, and is removed only once no program runs
  from it.
- The built host from a copy, by hand: `bun build src/bun/session-host.ts
  --target=bun --outfile=dist-host/session-host.js`, then a folder laid out
  as an install (`app\bin\bun.exe` from the dev build, `session-host.js`,
  node-pty, the sounds, and `app.ico`), and a script run with that build's
  Bun that started a counting session through `createHostClient`, with the
  host spawned from `prepareHostCopy` as `spawnHostProcess` does. It printed:

  ```
  copy: <base>\local\host-copies\de57cddad06f799d\bin\bun.exe
  host pid 31992 runs from copy; host's Bun in the install can be deleted now:
  install's bun.exe and node-pty deleted while the host runs: true
  first app detached at count 2
  second app attached: true sessions: 1 replay ends at count 5
  host still running: true
  stop: {"outcome":"stopped","count":1}
  host gone: true pipe gone: true
  copies: [ "de57cddad06f799d" ]
  ```

  So the install's `bun.exe` and node-pty could be deleted while the host
  ran from its copy. Run again with a changed `session-host.js` (a newer
  build), the new host used a new copy and removed the old one:
  `copies: [ "6e33f3d4bf4b1afc" ]`.
- A detached child started with `detached: true, windowsHide: true` from a
  Bun that then exited: `GetConsoleWindow()` in the child was null (no
  console window), it outlived its parent, and node-pty's ConPTY ran
  `cmd.exe` in it to the end, exit code 0.

- The app's limits, with `.e2e.ts` below, run by the dev build's Bun
  (1.4.4) against the same laid-out install, the copies now in the host's
  folder. `cold` with no copy yet: `copy ready in 1351 ms`, `started
  through the app's client in 3392 ms (limit 5000)`; again with the copy
  there: `copy ready in 2 ms`, `started ... in 611 ms`. The copy is made
  before the limit starts, but a first start of a new `bun.exe` took 2
  seconds of a 5-second limit, so a host on a pipe now gets 15 seconds
  (`WINDOWS_STARTUP_MILLISECONDS`).
- A killed app: `.e2e.ts kill` started a counting session, then
  `taskkill /F /PID <the script's pid>` (no `/T`) printed `SUCCESS`;
  5 seconds later `tasklist` still listed the host's `bun.exe`, and
  `.e2e.ts check` printed `attached: true sessions: 1 replay ends at count 8`
  and `stop: {"outcome":"stopped","count":1}`. A kill of the app's whole tree
  (`/T`) also ends the host, which Windows records as the app's child.
- While no app is attached: `.alert.ts` below started a PowerShell session
  that reports `working`, then `done` 8 seconds later, sent the settings
  with notifications on for Done and the system sound, and let go. 12
  seconds later the host's children were `OpenConsole.exe ... --headless`
  (the session's ConPTY), `powershell.exe -Command`, and
  `powershell.exe -EncodedCommand` (the toast script,
  `src/bun/windows-toasts.ts`), and the host said the session was `"done"`.
  Whether the toast showed and the sound played was not seen: nobody was
  at the screen.
- `tests/session-host-windows.test.ts` now also runs the app's
  `createTerminalSessions` with `platform: "win32"` and a host on a pipe.
  It found that `terminals.ts` kept sessions on Linux only (`keepsInHost`),
  which this change opens to Windows. With that: a PowerShell session opened
  kept, renamed "Build", outlived its client, came back under its name with
  what it printed, took typing, and Stop all left none of its process tree.
  `bun test tests/session-host-windows.test.ts tests/windows-host-parts.test.ts`:
  21 pass, 0 fail.

`.e2e.ts` (run from the worktree, with the laid-out install's folder and a
mode):

```ts
// Experiment (issue 1589): the built host run by the bundled Bun from a copy outside a laid-out install, as the app starts it,
// with the app's own limits. Mode "cold": first start with no copy yet, timed. Mode "kill": the parent is killed after the start.
import { join } from "node:path";
import { existsSync, readdirSync } from "node:fs";
import { createHostClient } from "./src/bun/kept-sessions";
import { hostCopiesFolder, prepareHostCopy } from "./src/bun/windows-host";
import { processSnapshot } from "./src/bun/process-tree";
const [base, mode] = [process.argv[2]!, process.argv[3] ?? "cold"];
const install = join(base, "install", "app");
const folder = join(base, "local", "timber-app-host-e2e");
const socketPath = `\\\\.\\pipe\\timber-app-host-e2e-${mode === "cold" ? "cold" : "kill"}`;
const id = "6f1c2a3e-1111-4222-8333-444455556666";
const cmd = "C:\\Windows\\System32\\cmd.exe";
const env = Object.fromEntries(Object.entries(process.env).filter(e => e[1] !== undefined)) as Record<string, string>;
const record = { id, kind: "terminal" as const, name: "Terminal 1", repository: "C:\\r", worktree: "wt", path: base, shell: cmd, command: cmd, state: { kind: "running" as const }, status: null, children: [] };
let hostPid = 0;
const spawnHost = (path: string, hostFolder: string) => {
	const began = Date.now();
	const copy = prepareHostCopy({ execPath: join(install, "bin", "bun.exe"), script: join(install, "Resources", "app", "bun", "session-host.js"), root: hostCopiesFolder(hostFolder) });
	console.log(`copy ready in ${Date.now() - began} ms`);
	const child = Bun.spawn([copy.execPath, copy.script, "--socket", path, "--folder", hostFolder], { env, cwd: process.env.USERPROFILE!, detached: true, stdio: ["ignore", "ignore", "ignore"], windowsHide: true });
	hostPid = child.pid;
	child.unref();
};
if (mode === "check") {
	const client = createHostClient({ socketPath, tokenFile: join(folder, "token"), folder, spawnHost: () => {} });
	const attached = await client.attach();
	console.log("attached:", attached !== null, "sessions:", attached?.sessions.length, "replay ends at", attached?.sessions[0]?.replay.match(/count \d+/g)?.pop());
	console.log("stop:", JSON.stringify(await client.stopAll()));
	process.exit(0);
}
const client = createHostClient({ socketPath, tokenFile: join(folder, "token"), folder, spawnHost });
const began = Date.now();
let text = "";
await client.start({ id, argv: [cmd, "/d", "/c", "for /l %i in (1,1,60) do @(echo count %i & ping -n 2 127.0.0.1 >nul)"], cwd: base, env, cols: 80, rows: 24, session: record, statusFile: false }, d => void (text += d));
console.log(`started through the app's client in ${Date.now() - began} ms (limit 5000), host pid ${hostPid}`);
while (!text.includes("count 2")) await Bun.sleep(100);
console.log("parent pid", process.pid, "waits to be killed");
if (mode === "kill") await Bun.sleep(60_000);
console.log("stop:", JSON.stringify(await client.stopAll()));
console.log("copies:", readdirSync(hostCopiesFolder(folder)), "host gone:", !processSnapshot()!.some(e => e.pid === hostPid), "pipe gone:", !existsSync(socketPath));
```

`.alert.ts`:

```ts
// Experiment (issue 1589): a kept session reports Done while no app is attached; the host's toast and sound programs start.
import { join } from "node:path";
import { createHostClient } from "./src/bun/kept-sessions";
import { hostCopiesFolder, prepareHostCopy } from "./src/bun/windows-host";
const base = process.argv[2]!;
const install = join(base, "install", "app");
const folder = join(base, "local", "timber-app-host-e2e");
const socketPath = "\\\\.\\pipe\\timber-app-host-e2e-alert";
const id = "6f1c2a3e-1111-4222-8333-444455556666";
const ps = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
const env = Object.fromEntries(Object.entries(process.env).filter(e => e[1] !== undefined)) as Record<string, string>;
const record = { id, kind: "terminal" as const, name: "Build", repository: "C:\\r", worktree: "wt", path: base, shell: ps, command: ps, state: { kind: "running" as const }, status: null, children: [] };
let hostPid = 0;
const spawnHost = (path: string, hostFolder: string) => {
	const copy = prepareHostCopy({ execPath: join(install, "bin", "bun.exe"), script: join(install, "Resources", "app", "bun", "session-host.js"), root: hostCopiesFolder(hostFolder) });
	const child = Bun.spawn([copy.execPath, copy.script, "--socket", path, "--folder", hostFolder], { env, cwd: process.env.USERPROFILE!, detached: true, stdio: ["ignore", "ignore", "ignore"], windowsHide: true });
	hostPid = child.pid;
	child.unref();
};
const client = createHostClient({ socketPath, tokenFile: join(folder, "token"), folder, spawnHost });
const script = "$e=[char]27; [Console]::Write(\"$e]7501;state=working$e\\\"); Start-Sleep 8; [Console]::Write(\"$e]7501;state=done$e\\\"); Start-Sleep 60";
await client.start({ id, argv: [ps, "-NoProfile", "-Command", script], cwd: base, env, cols: 80, rows: 24, session: record, statusFile: false }, () => {});
client.settings({ alerts: { notify: true, notifyStates: ["done"], sounds: { "needs-you": null, done: { kind: "system" }, error: null, crashed: null } }, searchPath: env.PATH ?? env.Path ?? "", cacheFolder: join(base, "cache"), launch: null });
await Bun.sleep(1500);
client.detach();
console.log("host", hostPid, "detached; waiting for Done");
await Bun.sleep(12_000);
const tree = Bun.spawnSync([ps, "-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "ParentProcessId=${hostPid}" | ForEach-Object { $_.Name + ' ' + ($_.CommandLine -replace '.*(-Command|-EncodedCommand|-File).*', '$1') }`]);
console.log("children of the host:\n" + tree.stdout.toString().trim());
const other = createHostClient({ socketPath, tokenFile: join(folder, "token"), folder, spawnHost: () => {} });
const attached = await other.attach();
console.log("session state at the host:", JSON.stringify(attached?.sessions[0]?.status.root?.state));
console.log("stop:", JSON.stringify(await other.stopAll()));
```

Not tried yet: the installed app's window (quit and relaunch, a kill, the
quit table, an update, an uninstall), a toast and its click seen on the
screen, and a connection from a second Windows account. The Linux suites
were not run on this machine.

## The CI complexity fix

CI's `fallow` job found five functions over the limits, scored as untested
since their tests run on Windows only: `prepareHostCopy`,
`removeOldHostCopies`, `runHost`, `processSnapshot`, and
`ensureWindowsFolder`. They were split into smaller functions, and the copies
and the Windows folder check got tests in `tests/windows-host-parts.test.ts`
that need no Windows (a stand-in bundle and a stand-in access list).

- `bun test tests/session-host-windows.test.ts tests/session-host.test.ts tests/windows-host-parts.test.ts tests/host-paths.test.ts tests/kept-sessions.test.ts tests/terminals-kept.test.ts`:
  35 pass, 0 fail (the Linux cases skip here).
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: 13 inherited findings
  excluded, none new.

## The person's check in the installed app (2026-12-31)

The person installed a canary build of this branch on Windows 11 x64 and
quit Timber with sessions running: the sessions kept running, and came back
when Timber was opened again. Not tried, and left for when they come up (see
[the gaps file](../windows-gaps/1589-windows-kept-sessions.md)): ending
Timber in Task Manager, the quit table, closing a session and Stop all, the
setting off, an update, an uninstall from Settings, toasts while Timber is
closed, watching for a console window, and a second Windows account.
