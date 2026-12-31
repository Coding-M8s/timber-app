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

Not tried yet: the installed app's window (quit and relaunch, a kill, the
quit table, an update, an uninstall), toasts and sounds while the app is
closed, and a connection from a second Windows account. The Linux suites
were not run on this machine.
