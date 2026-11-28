# Timber on a phone

The Phone milestone (issues 449 to 458) lets a phone watch and later drive
the workspace of a Timber desktop on the same Wi-Fi. This page records the
decisions for the milestone and what issue 449, the first step, does. How
the bridge is built is in
[the architecture's phone bridge section](architecture.md#phone-bridge); the
screens are in [design](design.md#phone).

## Decisions for the milestone

- **The desktop serves the phone page.** The phone opens a web page from the
  desktop in its own browser. Nothing is installed on the phone, there is no
  server of ours anywhere, and the page and the desktop never drift apart in
  version, since the desktop serves the page it was built with. From our
  research, that is the cheapest way to reach every phone, and a native app
  can later wrap the same page for push and other native features without
  rewriting the screens.
- **One more client of the same handlers.** The phone calls the main
  process's own handlers, the ones the window calls, through a small bridge.
  No Git, Timber, or terminal logic is written again for the phone.
- **An allowlist that grows one issue at a time.** Every method a phone may
  call is listed in `src/shared/phone/methods.ts`. Each later issue adds its
  calls there and a handler in `src/bun/index.ts`. Everything else is
  refused.
- **One build system.** The page is a second Vite build in `src/phone`, with
  the same React, `package.json`, `bun test`, and `bun run typecheck` as the
  desktop. No native toolchain and no separate project.
- **Screens take a `PhoneEngine`, never the socket.** `PhoneEngine` is the
  part of the desktop's `Engine` the allowlist names. Today a WebSocket
  client answers it; the demo mode of issue 456 can answer it with the mock
  engine.
- **A small `platform` interface.** Storing the pairing secret, notifying,
  and vibrating go through `src/phone/platform.ts`. The browser fills it now;
  a native shell can fill it later.
- **One phone at a time.** A new phone that pairs lets the previous one go.
- **The page reloads itself after a desktop update.** `hello` carries the
  page's build. When the desktop's differs, the desktop says so, and the page
  reloads once to get the new page.

## Turning it on

Issue 449 has no setting. The bridge runs only when Timber is started with
`TIMBER_PHONE_BRIDGE=1`, as in `TIMBER_PHONE_BRIDGE=1 bun run start`. With
the variable unset, nothing listens.

When it is on, Timber prints the pairing link and its QR code once, to
standard output, which is the terminal it was started from. Started from a
desktop entry or a launcher, that output may land in the system journal
instead, so start Timber from a terminal when pairing:

```text
http://<lan-address>:7420/#<token>
```

Scan it with the phone's own camera app, or paste the link into the page's
field. The token is 32 random bytes, new each launch. It sits after `#`, so
the browser never sends it in a request; the page reads it, saves it in the
phone's local storage, clears it from the address bar, and says it in
`hello` over the WebSocket. Nothing else writes the token: no log, no file,
no setting.

The bridge binds one address on port 7420, never every address. It takes the
first IPv4 address of a network interface that is not internal and not
virtual, so the phone on the Wi-Fi can reach it. Interfaces whose names
start, in any case, with `docker`, `br-`, `veth`, `vethernet` (Hyper-V and
WSL), `virbr`, `vmnet`, `vboxnet`, `podman`, `cni`, `lxc`, `lxd`,
`tailscale`, `utun`, `tun`, `tap`, `wg`, `zt`, `bridge`, `awdl`, `llw`,
`anpi`, or `ham` are skipped: containers, virtual machines, VPNs, and the
system's own links. `TIMBER_PHONE_HOST` picks the address by hand, such as
`TIMBER_PHONE_HOST=192.168.1.20`; the tests set it to `127.0.0.1`. It is
taken only when it is exactly one of this computer's addresses, so no
spelling of every address (`0.0.0.0`, `0`, `0x0`, `::`, `::0`) gets
through. A
firewall on the desktop must allow TCP port 7420 from the LAN, or the phone
cannot reach it.

## Why issue 449 is read only

Until secure pairing (issue 451) lands, the connection is plain http and a
plain WebSocket:

- **The token crosses the Wi-Fi in clear.** Someone on the same Wi-Fi who
  watches the traffic can read it and pair in the phone's place.
- **The page itself can be swapped.** The page comes over plain http, so
  someone on the same Wi-Fi could answer in the desktop's place with a page
  of their own, which would then see the token.
- **What the phone reads crosses in clear too.** The repository list and the
  session list go as they are, including each session's command line and
  paths, until issue 451 encrypts them.

That is why the allowlist holds only `hello`, `listRepositories`, and
`listTerminals`, and why the bridge refuses to start with any method that
writes. Nothing a phone can call in this issue changes anything on the
desktop beyond the housekeeping the window's own list does: forgetting the
tags and saved worktree order of worktrees that are no longer listed, and
the force-push marks it shows.

## What a phone's calls run

- `listRepositories` runs exactly what the window's does: `timber ls` for
  each repository in the list, the same tidying of the settings file (tags
  and saved worktree orders of worktrees no longer listed), and the same
  force-push marks. Both call one function in `src/bun/index.ts`. While one
  phone read runs, the same read asked again shares it.
- `listTerminals` answers the sessions as the window gets them, nothing
  removed.

## Losing the desktop

Phones close sockets when the screen locks. Every screen then shows "Not
connected", and the page connects again when it comes back to the front
(`visibilitychange`). A socket that still looks open then may be dead, so
the page first asks for the session list and waits 3 seconds: an answer
rereads the list, and none closes the socket and connects again. A desktop that started again has a new token, so the
page says the link is no longer valid and goes back to Pair.

## Not in issue 449

Watching and typing in terminals (450), secure pairing (451), live updates
(452), changes and diffs (453), committing (454), new worktrees and actions
(455), demo mode (456), Timber Light (457), and Done and discard (458).
Scanning the QR code with a real iPhone and Android phone is for a person
after merge, and is recorded in [what has been verified](verification.md)
when it is done.
