# Timber on a phone

The Phone milestone (issues 449 to 459) lets a phone watch and later drive
the workspace of a Timber desktop on the same Wi-Fi, or from anywhere
through Tailscale. This page records the
decisions for the milestone, how a phone pairs and what the link protects
(issue 451, secure pairing), what issue 449 did before it, the demo
(issue 456), and the home-screen app and HTTPS address (issue 459). The short
page for setting a phone up is [phone setup](phone-setup.md). How the bridge is built is in
[the architecture's phone bridge section](architecture.md#phone-bridge); the
screens are in [design](design.md#phone).

## Decisions for the milestone

- **The desktop serves the phone page.** The phone opens a web page from the
  desktop in its own browser. Nothing is installed on the phone, there is no
  server of ours anywhere, and the page and the desktop never drift apart in
  version, since the desktop serves the page it was built with. From our
  research, that is the cheapest way to reach every phone. The page does
  its own push notifications for a home-screen app (issue 460), and a native
  app can later wrap the same page for other native features without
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
  part of the desktop's `Engine` the allowlist names, plus the few calls the
  bridge answers itself for following a terminal (`PhoneTerminals`, issue
  450), which are not the Engine's. A WebSocket client answers it, and the
  demo of issue 456 answers it with the mock engine and a small adapter for
  those calls.
- **A small `platform` interface.** Storing the saved desktop and the
  theme chosen with the sun button, push notifications (issue 460), and
  vibrating go through `src/phone/platform.ts`. The browser fills it now;
  a native shell may fill it later.
- **Many phones, one socket per phone.** Each paired phone has its own
  connection, and different phones connect at once. A second tab of the same
  phone takes over from the first.
- **Every screen works in Timber Light and Timber Dark.** Issue 457 made the
  page follow the phone's light or dark setting. A later screen draws only
  the desktop's theme variables and `--surface`, never a color of its own,
  and adds each color pair it draws to the list in
  `tests/phone-appearance.test.ts`, which checks them against
  `CONTRAST_MINIMUMS` in both themes. The same test fails on a theme
  variable that no listed pair names and on a color written out (`#…`,
  `rgb()`, `hsl()`) in `src/phone/styles.css` or the page's code; a new
  pair of colors already listed is caught only by adding it, so a screen's
  author lists every pair it draws.
- **The page reloads itself after a desktop update.** `hello` carries the
  page's build. When the desktop's differs, the desktop says so, and the page
  reloads once to get the new page.
- **Encryption with keys from the QR code.** The desktop has a long-term key
  pair. The QR code carries its public key, and the phone pins that key (a
  phone that asks instead reads it from the desktop, and the person checks
  it, see [asking to be allowed](#asking-to-be-allowed-issue-1224)). Each
  connection then uses new session keys on both sides (see
  [the protocol](#the-protocol)).

## Turning it on

Phones connect only when Settings, Phone, "Let phones connect" is on. Connect
a phone turns it on by itself, and it stays on after the dialog closes. It is
off by default, takes effect at once, and is saved in `phone.json` (see
[the keys](#the-keys)). With it off, nothing listens.

`TIMBER_PHONE_BRIDGE` no longer does anything. `TIMBER_PHONE_HOST` still
picks the address the bridge binds, such as `TIMBER_PHONE_HOST=192.168.1.20`.
Nothing about the link or the token is printed or logged. The bridge logs
`Phone bridge on at <host>:<port>.`, `Phone bridge on over https at
<host>:<port>.` when it listens through Tailscale (see
[the HTTPS address](#the-https-address-through-tailscale)), and one line
when it refuses a phone it knows (see [Revoke](#revoke)).

The bridge binds one address on port 7420, never every address. It takes the
first IPv4 address of a network interface that is not internal and not
virtual, so the phone on the Wi-Fi can reach it. Interfaces whose names
start, in any case, with `docker`, `br-`, `veth`, `vethernet` (Hyper-V and
WSL), `virbr`, `vmnet`, `vboxnet`, `podman`, `cni`, `lxc`, `lxd`,
`tailscale`, `utun`, `tun`, `tap`, `wg`, `zt`, `bridge`, `awdl`, `llw`,
`anpi`, or `ham` are skipped: containers, virtual machines, VPNs, and the
system's own links. `TIMBER_PHONE_HOST` is taken only when it is exactly one
of this computer's addresses, so no spelling of every address (`0.0.0.0`,
`0`, `0x0`, `::`, `::0`) gets through. The tests set it to `127.0.0.1`. A
firewall on the desktop must allow TCP port 7420 from the LAN, or the phone
cannot reach it.

If phones may connect but the bridge cannot run, Settings, Phone says why:
no LAN address, port 7420 in use, or a `phone.json` that cannot be read.

## Pairing

**Connect a phone** (the button in Settings, Phone, and in the command
palette) is where phones are paired. It turns "Let phones connect" on, shows
a QR code, asks "iPhone or Android?", and shows that phone's steps beside
simple drawings. It also says what to fix when something is wrong, and holds
the optional step for [using it away from home](#the-https-address-through-tailscale).

There are two ways in:

1. **Scan the QR code** with the phone's camera (or paste the whole link into
   the phone's field). The code carries a one-time token, so scanning it pairs
   the phone, with no Allow on the desktop.
2. **Ask to be allowed**, for a phone that cannot scan, such as a home-screen
   app with nothing saved: press Connect on the phone and Allow on the
   desktop (see [asking to be allowed](#asking-to-be-allowed-issue-1224)).

No code is typed either way. Phones paired before stay paired.

### The QR code

The link is `http://<host>:<port>/#<payload>`, or
`https://<name>:<port>/#<payload>` through Tailscale. The payload after `#` is
base64url JSON, so a browser never sends it in a request. Its fields:

- `v`: 1.
- `endpoint`: `host:port`. It must match the link's own host, or the phone
  refuses the code as not one Timber made.
- `deviceToken`: 32 random bytes, the one-time token.
- `publicKeyB64`: the desktop's public key, which the phone pins.
- `deviceId`: 12 random bytes. It names the phone the code is for.
- `desktopName`: the computer's name, capped at 32 characters. The phone
  shows it on the Confirm screen.

A code works once and for 10 minutes. A new code voids the previous one,
closing Connect a phone voids it, and a restart of Timber voids it too. The
code lives in memory only, never on disk. After a phone pairs, the dialog
makes a fresh code for the next phone.

The offer link is the one answer from the desktop's Engine that carries a
token and a key, by design: `newPhoneOffer` returns it so the QR code can be
drawn. Every other answer carries neither.

On the phone, a scanned or pasted code opens a Confirm screen with the
desktop's name, address, and key fingerprint. Nothing goes over the network
until Pair is pressed. Cancel saves nothing. If the code's address is another
origin, the page opens that origin with the same link and does not probe it,
since a probe would spend the code.

### Asking to be allowed (issue 1224)

Welcome's Connect button reads `GET /offer` from the page's own origin: the
desktop's public key and name, and nothing that pairs. It answers only while
Connect a phone is open. The phone makes a device id, a token, and keys of its
own, and says `ask` in its hello. The two sides then agree on six digits:

1. The desktop picks a random part and **commits** to it: the welcome carries
   a hash of it together with the phone's key.
2. The phone sends its own random part, sealed with the session.
3. The desktop lists the phone under "Allow this phone?" and only then shows
   its part. The phone checks it against the commitment.
4. Both compute the digits from the desktop's key, the phone's key, and the
   two parts (`src/shared/phone/check.ts`), and show them.

The desktop says `ready`, and saves the phone, only when the person presses
Allow. Someone in the middle holds a different key towards each side, so the
two screens show different digits; and since the desktop committed first,
they cannot pick parts until the digits match. They get one guess in a
million for each try, and the tries are counted:

- One opening of Connect a phone lets 10 phones ask. New code, or opening the
  dialog again, gives 10 more. Once they are used up, scanning still works.
- At most 3 phones wait at once. An ask ends after 2 minutes, when the phone
  goes away, and when the dialog closes.
- The names shown are only those the phone page sends (iPhone, iPad, their
  apps, Android phone). Any other name shows as "Phone".
- A paired or removed phone's id cannot be taken, and Allow never replaces a
  row in Paired phones.
- Allow is a button the person presses: it cannot be pressed for about a
  second after its row appears or moves, and has no focus or Enter shortcut.

The phone never asks by itself: only the press on Connect does. It counts
itself paired only after it showed the digits, so whoever answers in the
desktop's place cannot pair it without that.

## Pairing a computer (issue 1647)

**Connect a computer** (in Settings, Phone, and in the command palette) is
the same dialog with a link to copy instead of the QR code and the steps. The
second computer opens the link in a browser, which shows the same Confirm
screen with one more field, **Name of this computer**, filled with "Linux
computer", "Windows computer", "Mac", or "Computer", since a browser cannot
read the computer's own name. It is then listed under Paired computers with
that name.

- The link is the same kind of offer as the QR code's, with `device:
  "computer"` in its payload: one-time, 10 minutes, ended by closing the
  dialog. The desktop saves what uses it as a computer (`kind` in
  `phone.json`), from the offer it made, not from anything the device says.
  Send the link only to a computer of your own.
- A computer pairs by its link only. While Connect a computer is open, nothing
  can ask to be allowed.
- A paired computer can use terminals and may do whatever phones may do: **Let
  phones connect**, the permissions under What phones may do, and the
  notification switches apply to it too. Revoke it in Settings, Phone if it is
  lost.
- A computer paired before this, through Connect a phone, stays listed as a
  phone, since nothing kept says what it was. Revoke it and pair it again with
  Connect a computer.
- A second computer's Timber can also pair by the link itself, in Settings,
  Computers, and then lists this one among
  [my computers](architecture.md#my-computers) (issue 1648). It is listed here
  as any paired computer, under its host name.

## The keys

Timber keeps what it needs for pairing in `phone.json`, beside the settings
file. The file holds:

- the desktop's secret key, made on first need;
- whether phones may connect (`enabled`), and whether they are notified
  when an agent needs you (`notify`, issue 460), when an agent finishes
  (`notifyDone`, issue 825), and when a terminal rings its bell
  (`notifyBell`, issue 825). The last two are optional and read as off when
  absent; a value that is not true or false makes the file unreadable, as for
  `notify`;
- what phones may do only once it is allowed (`permissions`, issue 817):
  `conflicts`, since issue 823 `edit`, since issue 914 `repositories`, since
  issue 1166 `issues`, and since issue 458 `removal`, each off when absent, and
  checked as `notify` is;
- `turnedOn` (issue 1223), the mark that the switches that shipped off were
  turned on here. A new install has `notify`, `notifyDone`, and all five
  permissions on. So does a file without the mark, whatever it says, once: the
  next save writes the mark, and what is off then stays off. A file that cannot
  be used leaves them all off;
- the desktop's VAPID key pair for web push (issue 460), made on first need
  beside the secret key;
- the paired devices: id, name, the phone's public key, a SHA-256 hash of
  its token (never the token), the time it paired, when it last
  connected, and, when the phone has notifications on, its push
  subscription (`push`: the endpoint and the phone's two keys);
- the revoked devices: id and public key, but no token.

The secret key and the VAPID private key are kept in the system keyring
(issue 1154), and the file then holds a mark in their place. With no usable
keyring they stay in the file, and Settings, About, "Saved keys" says which it
is. While the keyring does not give them, as a locked one does not, the bridge
is off with the reason and "Unlock keys" in Settings, Phone, and no new key is
made. The rules
are in [the keys the app keeps](architecture.md#the-keys-the-app-keeps). The
phones' tokens and public keys have no keyring entry: unpairing changes only
the file.

The file is written through a temporary file that is then renamed over it,
and it is made for this user only (mode 0600). On load, a file with wider
modes is set back to 0600 on systems that have modes. On Windows the file gets
no mode and relies on the permissions of the user profile folder it is in; this
was not verified on Windows. A file that cannot be
read, or that this version cannot understand, turns the bridge off with the
reason shown in Settings, Phone. Timber then never writes over it. Uninstall's
forget settings deletes `phone.json` and its keyring entries as well.

The secret key and the VAPID private key are the things that must stay
private. Do not copy `phone.json` into a repository, a log, or a ticket.

## The protocol

Every connection starts with a clear `hello` from the phone. The rest of the
handshake and the session are encrypted with `tweetnacl` (`nacl.box`). The
code is in `src/shared/phone/secure-channel.ts`.

1. **Hello.** The phone sends its device id, its public key, a nonce, and a
   box. The box holds the pairing token, the phone's name, its page build,
   and a new session public key. The box is sealed to the desktop's key, so
   only the desktop can open it.
2. **Lookup before the box opens.** The desktop looks up the device id first.
   A hello that does not parse as this version's hello gets a close with
   4426, so an old page reloads. For a known id, the phone's key must match
   the stored key. Otherwise the id must be the device of the unused,
   unexpired code, or, for a hello that asks, an id nothing holds. An id that
   is neither still gets its box read, and then the authenticated refusal in
   step 3.
3. **Welcome or refusal.** Once the box opens, the desktop checks the token.
   If it is right, the desktop answers with a box of
   `{ "t": "welcome", "echo", "session", "build", "stale" }`. The `echo`
   repeats the phone's session key, so the phone knows the answer is for it.
   If the token is wrong, or the code was used, voided, or expired, the
   desktop answers with an authenticated refusal, a box of
   `{ "t": "refused", "echo", "revoked" }`, and then closes with 4401. A
   refusal is sealed to the phone's key, so only the phone can read it.
   A hello whose box does not open, or that does not parse, gets a bare
   close instead.
4. **Build.** When the page's build differs from the desktop's, the welcome
   says `stale`, and the socket closes with 4426. The code is not used up,
   and the page reloads.
5. **Session.** Both sides make the shared key from their own session key and
   the other side's. Each frame is `{ "n", "b" }`, where `n` is a counter and
   `b` is the box. The nonce is 24 bytes: one byte for the direction (1 from
   the phone, 2 from the desktop), zeros, and the counter in the last 8
   bytes. Each side's counter starts at 0 and must go up by exactly one. A
   frame out of order, or one that does not open, closes the socket with
   4400.
6. **Ready.** (A phone that asks sends `{ "t": "nonce", "nonce" }` here, gets
   `{ "t": "reveal", "nonce" }`, and waits for `ready` or `refused`; see
   [asking to be allowed](#asking-to-be-allowed-issue-1224). Its welcome
   carries the commitment, and only then is it left waiting.) Otherwise the
   phone's first session frame is `{ "t": "ready" }`. Only
   when the desktop opens that frame is the phone paired: the code is used,
   the device is saved, and the phone counts as connected. If the code was
   used or voided while the phone waited, the desktop sends an encrypted
   `refused` and closes with 4401. Otherwise the desktop answers with an
   encrypted `ready`, and the phone's connection is open.
7. **Requests.** From then on, the frames carry the same request, answer, and
   event shapes as before (`src/shared/phone/protocol.ts`).
8. **Revoked.** When a connected phone is revoked, the desktop sends an
   encrypted `revoked` frame and closes with 4403.

Limits stay as they were. A hello must come within 5 seconds, at most four
sockets may wait for hello, and a message over 64 KiB closes the socket.

Only what the pinned desktop key opens tells the phone it was refused or
removed. A bare close never makes the phone forget its saved desktop.

## The fingerprint

The Confirm screen and Connect a phone both show the desktop's key as a short
fingerprint, `XXXX · XXXX · XXXX`. It is the first 60 bits of `nacl.hash` of
the public key, written in Crockford base32, so it has 12 characters to
compare by eye.

The issue text names SHA-256. The phone page has no SHA-256 without
`crypto.subtle`, which a plain http page lacks. `nacl.hash` is SHA-512, and
both the desktop and the page use it through one shared function
(`src/shared/phone/fingerprint.ts`), so the two always agree.

## Revoke

Settings, Phone, Revoke removes a paired phone. The desktop keeps the
phone's id and public key in the revoked list, without its token. If the
phone is connected, it gets an encrypted `revoked` frame and the socket
closes. A phone that connects later is answered with an authenticated
refusal that says `revoked`, so the phone shows that it was removed and
forgets the saved desktop. A removed phone can pair again, but only with a
new code, and it gets a new device id.

Both also forget where the person left off on that phone (see
[reopen where you left off](#issue-911-reopen-where-you-left-off)), and the words
kept while it was not connected (issue 1165).
The log says when the desktop refuses a phone it knows, with the name it
paired with, the first 6 characters of its id, and why, never a token or a
key: its key is not the one it paired with, its token is not, or it was
removed (a removed phone has no name left). The same refusal is logged at
most once in five minutes, since an id crosses the network in clear and
anyone on the Wi-Fi could repeat it. A phone the desktop never knew is not
logged.

Phone-side Disconnect forgets the saved desktop on the phone only. The
desktop's row stays in Paired phones until someone presses Revoke.

## Re-pairing

A phone paired once stays paired, across closes and restarts of the phone and
of Timber. It forgets its saved desktop only when the desktop sends an
encrypted revoked frame or an authenticated refusal, or when someone presses
Disconnect on the phone. A desktop being paired is kept apart
(`timber-phone-pairing`) until it connects, so a code that is refused, or
Cancel, never costs the pairing the phone already had (issue 860). Pairing
again needs a new code and one scan, or Connect and Allow. It can also be needed without anyone
choosing it:

- The phone's browser can clear its storage, and Safari can delete a site's
  storage after seven days without a visit.
- A home-screen app on an iPhone has its own storage, separate from the
  browser's, and each icon added has its own again. An app added from a
  paired page pairs by itself (see
  [the home-screen app](#the-home-screen-app-issue-459)).
- A desktop address that changes is a new origin to the phone, so the phone
  is paired again from the start. The Wi-Fi address and the HTTPS address
  are two origins too: a phone paired on one is not paired on the other.

Welcome says why it shows, also on a later opening: the desktop removed the
phone or no longer knows it; the phone was disconnected with Disconnect; the
home-screen app's code was used or is too old, which is also what an app whose
storage was cleared says, since its icon keeps its first address;
what was saved cannot be read; or the browser refuses storage. When nothing
is saved and nothing else is known, a quiet line says so and what can clear
it, since a page cannot tell a first visit from cleared storage. A browser
that does not keep a new pairing is told of on Workspace.

The desktop's keys and paired devices survive a restart, so a phone that
still has its saved desktop reconnects after Timber starts again.

## What encryption does not stop

The phone page itself comes over plain http, from the desktop's address. Someone
on the same Wi-Fi can answer in the desktop's place with a page of their own,
which would show a Confirm screen and take the code. The fingerprint helps
here: the phone's Confirm screen shows the key from the QR code, and Connect a
phone shows the desktop's key, so the two should be compared. Over the HTTPS
address (issue 459) the page comes with a certificate for the desktop's
Tailscale name, so it cannot be swapped.

Asking to be allowed has the same limit, and two more, over plain http:

- A swapped page can show whatever digits it likes, and can take a scanned
  code's token with no Allow at all, as it could before issue 1224. The check
  protects the connection the real page makes, not a page that was replaced.
- Only the desktop asks the person to confirm. A false desktop can show
  digits on the phone and then say `ready` itself. The phone then talks to the
  wrong computer, while the real desktop lets nobody in. Continue on the phone
  only if the real computer shows the same digits.

Traffic size and timing still show on the Wi-Fi. Someone watching can see that
a phone connects and how much it sends, but not what it says.

Push notifications (issue 460) add one more party. The phone's push service
(Apple's, Google's, or Mozilla's) sees each push's endpoint, when it is sent,
its size, and a Topic hash made from the session id. It never sees the text,
which is encrypted to the phone's keys.

A paired phone chooses the push endpoint, so it can make the desktop send an
opaque, encrypted POST to any https host (no redirects are followed). A paired
phone is already trusted with terminals.

A phone paired by the desktop's code can add home-screen apps: the code for
each app (issue 860) makes a new row in Paired phones, which says which phone
added it. An app added that way cannot add more. Revoking the first phone
voids its unused codes and leaves an app already paired, so a lost phone with
both is two rows to revoke (see
[An app added from a paired page](#an-app-added-from-a-paired-page-issue-860)).

## What issue 449 did

Issue 449 was the first step. Until this issue, the connection was plain http
and a plain WebSocket, with one token in the link and no keys:

- The token crossed the Wi-Fi in clear.
- The page itself could be swapped.
- The repository list and the session list crossed in clear, including each
  session's command line and paths.

Issue 451 replaces the token with the keys above, so none of this crosses
the Wi-Fi in clear any more, except what is in the page itself and the
traffic metadata named above.

## What the page loads first

Since issue 1354 the page's first load holds what has to work with no desktop:
Welcome, Confirm, Workspace, Settings, the connection log, and the problem
report. The screens reached from another screen, and Remove repository's
confirm sheet, load as soon as the page has drawn, and the demo loads when it starts. See "What the page loads first" in
[the architecture](architecture.md).

## Issue 1520: the Review tab

A branch's review can be read on the phone, decided on, and answered, under
the desktop's signed-in account, with no permission to turn on.

- **How to open it.** The Worktree screen has a "Review" tab after "Pull
  request", only for a branch with a review. A tap on a row's `review N` chip
  in Workspace opens it at the latest round, and seeing that round there
  clears the chip on both devices.
- **What it shows.** The verdict and score, a "Round" chooser, and a line that
  says how this machine stands with the review remote, with Fetch or Push;
  then Details, How the score was reached, Findings, Open questions,
  Requirements, Verification, Evidence, Follow-ups, and Checked and dismissed,
  in the desktop's words. The questions start open; the rest of the folding
  parts start folded. Evidence pictures are read only once their section is
  opened. An older round is read-only and says so, with "Latest" to go back.
  Every word of a review is other people's text, shown only as text.
- **A finding's `path:line`** opens that file's diff against the base over the
  tab, at that line, and Back returns to the review. A file that is not among
  the branch's changes is said on the card.
- **Deciding.** Tap Fix, Leave, an alternative, or Other. Other and a question's
  answer have a text box and Save. Each card writes out the command it runs
  (`timber __app-review decide ...`), and the sync line writes out
  `timber __app-review sync`. A card says Saving, or why it was not saved,
  with Retry; a decision saved but not pushed is said on the sync line, with
  Push.
- **Lost connection.** The review read before stays on screen, the choices are
  off, and typed text is kept on the phone under its repository, worktree,
  branch, and finding or question, for 30 days, over a reload too. A decision
  that was sent and never answered says it may have been saved; a later sync
  says whether it was.
- **Long text** is sent whole or refused with the reason, never cut: the
  desktop refuses over 20,000 characters, and the phone refuses a text that
  does not fit one message.
- **Both devices.** Every decision and sync of one worktree runs one at a
  time in the desktop's main process, whoever asked, and each tells the window
  and every phone (`reviewChanged`), which read the review again.
- **The methods** are `readReview`, `readReviewRound`, `readReviewShot`,
  `decideReview`, `syncReview`, and `reviewSeen`, answered by the window's own
  handlers (`createEngineCore`). Their params are read in
  `src/shared/phone/review-params.ts`. A phone removed while its decision
  waits its turn saves nothing.
- **Shared with the desktop:** the state and its rules
  (`src/mainview/store/review-tabs.ts`), the words
  (`review-artifact-format.ts`), and the details, requirements, follow-ups,
  dismissed checks, and other people's decisions
  (`components/ReviewLists.tsx`). The cards and the lead are the phone's own:
  the desktop's read the window's store, save a note on leaving it, and show
  a command on hover. Copy link is not on the phone; Copy and Send to agent
  are (see [below](#issue-1521-sending-a-reviews-decisions-to-an-agent)).
- **The demo** has a review on `feat/github-issue-lookup`.

Checked in headless Chrome at a phone's size, down to 320 pixels wide, on the
demo. Not checked on a real phone.

## Issue 1521: sending a review's decisions to an agent

The end of the Review tab says how many findings there are to act on, with
Copy and "Send to agent…", as the desktop's tab does.

- **Copy** builds the desktop's message (`buildDecisionsMessage`) from what
  the tab shows, so it works with no connection. Where the phone cannot put it
  on the clipboard, it is shown to select by hand.
- **Send to agent** opens "Send decisions": the worktree's running agents and
  a new one, picked by the desktop's rule, and the message exactly as it will
  be pasted. A new agent is the repository's default agent, and the sheet
  shows the command that starts it. With no default agent, the sheet says
  why. Nothing is sent until Send, and nothing is submitted: the person
  presses Enter in the agent.
- **The phone sends no text.** `readReviewSend` answers the message the
  desktop builds from the review as it has it, a digest of it, and the new
  agent. `sendReviewDecisions` names the worktree, the running agent or none,
  and the digest; the desktop builds the message again, and sends nothing when
  it, or the new agent and its command, is another now. The sheet then shows
  the new one. `openTerminal` still refuses `review` from a phone. The default
  agent's command is the one saved command a phone is sent with Orchestration
  off.
- **Never into a question.** An agent that waits on the person cannot be sent
  to: the sheet says so, and the desktop checks again right before it pastes,
  as it does that the phone is still paired and the session still runs its
  agent. A new agent is pasted into only once it is ready.
- **Never into a worktree on its way out** (issue 1603). While a worktree
  waits to be removed or is being removed, by the window's Done, a phone's
  Done, or Clean up merged, nothing is pasted and no agent is started: the
  sheet says "Timber is removing this worktree already. Nothing was sent." The
  desktop asks its record of removals (`src/bun/removals.ts`) before it reads
  the review, again before it writes, and for a new agent once more right
  before its program starts.
- **Lost answer.** The sheet says the review may have been sent, and has no
  Send button any more. The page never sends it again by itself. A second new
  agent is refused while one still waits to paste.
- **While a decision is saving**, "Send to agent…" waits, since the desktop
  builds the message from what Timber has saved.

Checked in headless Chrome at a phone's size on the demo. Not checked on a
real phone.

## What a phone may call

The allowlist in `src/shared/phone/methods.ts` holds the reads `hello`,
`listRepositories`, `listTerminals`, `listSidebarTags`, `listTags`, and
`loadRepository` (issue 452), `readFileChanges` and `readFileDiff` (issue
453), `readChangedFile` (issue 816), `readFileImage` and `readCommitImage`
(issue 1528, a changed picture's sides, only of a file in the changes or in a
commit, and never one over 5 MB), `readTerminal`, `subscribeTerminal`, and `unsubscribeTerminal` (issue
450), and `readPullSetting` (issue 454), and `readPullRequests`, `fetchStatuses`, and
`listRepositoryGroups` (issue 464). It also holds the writes
`writeTerminal` (issue 450), `stageFiles`, `unstageFiles`,
`commitStaged`, and `runSyncAction` (issue 454), and `fetchNow` (issue 464),
each marked `writes: true`. `fetchNow` writes because a fetch moves
remote-tracking refs; on the page it waits as long as a write does. Issue 867 adds `watchWorktree`, which the bridge answers itself and which writes nothing; see [What updates by itself](#what-updates-by-itself-issue-867).
Issue 455 adds the reads `listStartableAgents`, `readSetupWait`, and
`readHeadSubject`, and the writes `newWorktree`, `setWorktreeTag`,
`openTerminal`, `rebaseWorktree`, and `createPullRequest`.
Issue 1629 adds the read `timberStatus`, what the desktop knows of its Timber,
with the path of its executable, and the write `mergeInBase`.
Issue 813 adds the write `closeTerminal`, which takes only a session's id (see
"Issue 813" below).
Issue 950 adds the read `listSessionStarts`, the found agents' names each with
the registry's id of the agent it runs, and the saved multiplexers' names, and
lets `openTerminal` take one saved multiplexer by name or a typed command (see
"Issue 950" below). A typed command is text the desktop types into a new shell
of the person's and runs with Enter, as `writeTerminal` already lets a phone
type into a shell; it is never an executable the main process starts itself.
Issue 912 adds the write `setHeaderColor`, in one exact shape (see "Issue 912").
Issue 458 adds the writes `previewDone`, `applyDone`, and `discardFiles`, which
need the phone permission `removal` (see "Issue 458" below).
Issue 1346 adds `startRemovals`, a write that needs the same permission, the
read `readRemovals`, and the write `dismissRemovals`, all answered by the
bridge (see "Issue 1263" below).
Issue 821 adds the reads `readIssueTrackers`, `listIssues`, `searchIssues`, and
`listBranches`, and the write `openWorktree`, each in one exact shape (see
"Issue 821" below).
Issue 918 adds the read `listWorkflows`, for one repository, and lets
`openTerminal` start a workflow's agent (see "Issue 918" below).
Issue 460 adds `readPush`, which answers the desktop's VAPID public key,
whether it notifies (Let phones connect is on with any of the three Notify
phones settings, issue 825), and whether it holds this phone's subscription, and
`setPush`, which stores this phone's subscription or removes it (null). Both
answer for the asking phone only. `setPush` is a write, marked `writes:
true`. `readPush` also lists `held`, the sessions with an alert that was not
seen (see [Taking a notification back](#taking-a-notification-back-issue-827)).
Issue 827 adds `seeTerminal`, which says this phone shows a session and answers
null. The bridge answers it, and it is a write, since it takes the session's
notification back. Issue 815 makes it read the session too: Done, Error, and
crashed are then seen on the desktop and on every phone (see "Issue 815: mark
read, and the agents summary"). It carries no state, only the id.
Issue 1165 adds `readHiddenInput`, which the bridge answers for a session the phone
follows: whether its program hides what is typed now, as for a password. It is a read,
and a phone with the switch off never asks it.
Issue 822 adds five reads for the file browser: `listWorktreeFolder`,
`listWorktreeFiles`, `readWorktreeFile`, `readImageFile`, and
`readShowIgnoredFiles`. They are the window's own calls, taken only in the
shapes of `src/shared/phone/files-params.ts`. The window's other file calls
are not on the list: `readFileOutside`, `writeWorktreeFile`, and
`createWorktreeFile`. Issue 915 puts `searchWorktreeText` on the list, a
read in the shape of `readTextSearchParams` (repository, worktree, a `query`
that `textQueryProblem` accepts, and an optional boolean `wholeWord`, a fresh
object with those keys only), run on a search instance of the phone's own (see
[Issue 915](#issue-915-finding-a-file)); the others are still not on it.
Issue 818 adds the reads `readCommitHistory`, `readCommitFiles`, and
`readCommitFileDiff`, for the commit history, taken only in the shapes of
`src/shared/phone/history-params.ts` (see [Issue 818](#issue-818-browsing-commits)).
Issue 823 adds `readFileStamp`, for a listed worktree only, and three calls the
bridge answers itself to save a file: `startFileSave`, `fileSavePart`, and
`finishFileSave`, which carry `permission: "edit"` (see
[Issue 823](#issue-823-editing-a-file)).
Issue 914 adds the read `listHostFolders` and the writes `addRepositoryFolder`
and `removeRepository`, each in one exact shape of
`src/shared/phone/repository-params.ts`, which carry
`permission: "repositories"` (see
[Issue 914](#issue-914-add-and-remove-repositories)).
Issue 920 adds the reads `listArenas`, `inspectArena`, and
`listSleepingAgents`, and the write `pickArena`, taken only in the shapes of
`src/shared/phone/arena-params.ts` (see
[Arenas](#issue-920-arenas)). Issue 1324 adds the read `listArenaTools`,
exactly one repository, which Dispatch judges a race against. The window's
other arena calls are not on the list, so a phone starts an arena only as a
race through Dispatch, and never an attempt's agent by itself.
Issue 1190 adds the read `readMergedName`, with no arguments: the color of a
merged worktree's name, and nothing else of the settings.
Issue 1635 adds the read `readRowArrangement`, with no arguments: Group by tag
and Sort by.
Issue 1093 adds the reads `readShowOrchestration`, with no arguments, and
`readDispatches`, exactly one repository (see
[Orchestration](#issue-1093-the-orchestration-row-and-board)).
Issue 1237 adds the reads `readDispatchAgents`, each saved agent's name,
command, whether it was found (never where), and whether it has a config folder
of its own (issue 1324, never which), so Dispatch shows what starts
before it runs, answered only while Orchestration is on at the desktop, and
`listArenaModels`, a tool's models for a repository in the list. A command can
hold tokens: it goes only over the encrypted connection, and is never logged or
kept.
Issue 1094 adds the writes `dispatchIssues` and `changeDispatchQueue`, taken
only in the shapes of `src/shared/phone/dispatch-params.ts` (see
[Dispatch](#issue-1094-dispatch-from-the-phone)). The queue's other changes,
the limit alone and a new look at what waits, stay the window's.
Issue 1236 adds the read `readCrewQuestions`, with no arguments, and the write
`answerCrewQuestion`, exactly a session, a question's id, and the words
(`src/shared/phone/crew-params.ts`; see
[Answering on a card](#issue-1236-answering-on-a-card)). A phone never says who
answers: an answer from it is a person's.
Issue 1243 adds the reads `readOrchestrator` and `readCrewPlan`, the writes
`planWithOrchestrator`, `decideCrewPlan`, `decideCrewTask`, and `pauseCrew`,
and lets `openTerminal` start the orchestrator (see
[The orchestrator and its plan](#issue-1243-the-orchestrator-and-its-plan)).
Issue 1529 adds the read `readFollowUps`, for a repository, and the write
`changeFollowUp`, which takes Send and Remove of one waiting message and no
other change (see [Waiting messages](#issue-1529-waiting-messages)).
Issue 1193 adds the read `readPlanLimits`, with no arguments: the plan limits
the window shows and their colors, answered from the desktop's memory (see
[Issue 1193](#issue-1193-plan-limits-on-every-screen)). `agentUsage`, which may
ask a vendor, and the calls about API keys are not on the list. Issue 1357 adds
the writes `refreshPlanLimits` and `useUsageReset` (see
[Refresh and resets](#issue-1357-refresh-and-limit-resets)).
Issue 862 added the write `widenTerminal`; issue 1220 removed it (see
[the desktop keeps its size](#issue-1220-the-desktop-keeps-its-size)).
Issue 819 adds three reads for the Pull request tab: `readPullRequestComments`
(`timber __app-pr comments`), `readIssue` (`timber __app-issue`), and
`readIssueDetails` (`timber __app-issue <key> --details`). Each runs Timber over
the network, so each may take up to 30 seconds and waits as long as a Changes
read (`wait: "read"`), not as long as a write. The first two take exactly a
repository and a worktree, both text and not empty (`readWorktreeRequestParams`);
the third takes a repository, one of `github`, `jira`, or `linear`, and a key of
that tracker's shape. Each is answered only for a repository in the app's list,
which the desktop's own readers refuse for any other, and the comments are read
for the branch the desktop's listing names for that worktree, never one the phone
sends. The desktop's tracker login reaches far more issues than a phone needs,
so `src/bun/phone-handlers.ts` narrows both issue reads: `readIssue` only for a
worktree Timber lists, and `readIssueDetails` only for an issue one of the
repository's listed worktrees links to, or one that `listIssues` answered to a
phone (issue 919). None of them writes anything.
Issue 817 adds the writes `resolveConflict` and `finishOperation`, and
`readPermissions`, which answers what phones may do (`{ conflicts }`, and
since issue 823 `{ conflicts, edit }`). The two
writes carry `permission: "conflicts"` in the allowlist. The bridge reads that
permission at each request and, while it is off, answers with the reason and
never calls the handler, so turning it off stops a phone that is connected
(see [Issue 817](#issue-817-merge-conflicts)).
Issue 919 adds the reads `readMoveSupport` and `readIssueStatuses`, and the write
`updateIssue`, which a phone may send only as a change of status (see
[Issue 919](#issue-919-the-issues-board)).
Issue 1166 adds the read `listIssuePeople` and the write `createIssue`, lets
`updateIssue` carry a comment or an assignee too, and adds `readIssueAttempt`,
which says how a create or a comment went whose answer was lost. All but the
last need the `issues` permission (see
[Issue 1166](#issue-1166-making-commenting-on-and-assigning-issues)).
Issue 1164 adds the read `listSleepingSessions`, exactly a repository and a
worktree, and the write `wakeSession`, those two with the session's `index` and
`key` as listed, taken only in the shapes of `src/shared/phone/wake-params.ts`.
Neither needs a permission (issue 1221; see
[Issue 1164](#issue-1164-waking-a-sleeping-session)). Issue 1221 adds the read
`listSleepingWorktrees`, which takes nothing and answers, for each worktree
where something sleeps, its id, how many sessions sleep in it, and whether it
is snoozed.
Issue 1163 adds the write `answerTerminal`: one key of a question for a session (a digit,
or since issue 1209 Enter, Tab, `z`, or an arrow), taken only in the shape of
`src/shared/phone/answer-params.ts`. It needs no permission, as typing does not
(see [Issue 1163](#issue-1163-answering-an-agents-question)).
Issue 826 adds `answerShown`, which a phone sends with the counter of a
`shownAsked` event and whether it shows that session. It takes a whole
number from 0 up and a boolean, and nothing else. The bridge answers it for
the asking phone only, and it does not write.
Issue 866 adds `startUpload`, `uploadPart`, `dropUpload`, and `sendUploads`,
for the files a phone attaches on the Terminal screen. All four are writes,
marked `writes: true`, and the bridge answers them for the asking phone only,
on its own live, paired socket. They change the desktop only in the folder
`phone-uploads/` (see "Issue 866" below), and `sendUploads` types into a
session, as `writeTerminal` does. Issue 949 lets it carry `enter: false`, which
types the files without Enter. No other value is taken.
Issue 1188 adds `sendProblemReport`, a write the bridge answers for the asking
phone only. It saves a file beside the settings and runs and types nothing. See
[Issue 1188](#issue-1188-report-a-problem).
Issue 1520 adds the reads `readReview`, `readReviewRound`, and
`readReviewShot`, and the writes `decideReview`, `syncReview`, and
`reviewSeen` (see [Issue 1520](#issue-1520-the-review-tab)). None needs a
permission.
Issue 1521 adds the read `readReviewSend` and the write `sendReviewDecisions`
(see [Issue 1521](#issue-1521-sending-a-reviews-decisions-to-an-agent)). A
phone never sends the text: it says which review, and a digest of what it
showed. Neither needs a permission.
Issue 916 adds the reads `listChops` and `readChopOptions` and the write
`runChop`, each in one exact shape (see "Issue 916" below). A phone never sends
the text to run as its own: it says which chop, and what it showed of it.
Issue 860 adds `newAppCode`, a write that makes the asking phone's
handover code for its home-screen app, on its own live, paired socket only.
Issue 913 adds the writes `reorderRepositories`, `reorderWorktrees`,
`placeRepository`, and `moveRepositoryGroup`, the window's own calls for moving
in the sidebar, taken only in the shapes of `src/shared/phone/order-params.ts`
(see [Moving in the list](#moving-in-the-list-issue-913)). They change the app's
saved list alone, never anything in a repository or its folder. A phone may not
make, rename, or delete a group. Adding and removing a repository is
[Issue 914](#issue-914-add-and-remove-repositories).
Every call and event goes inside the encrypted session, and the bridge
answers a writing call only on an encrypted, paired connection. A write is
never shared with another call as a read is, and never counts against the
reads in flight.

The reads change nothing on the desktop beyond the housekeeping the window's
own list does: forgetting the tags and saved worktree order of worktrees that
are no longer listed, and the force-push marks it shows. `readPullRequests`
runs `timber __app-pr` for a listed repository, as the window's does, and may
take up to 30 s, so the page gives it the Changes reads' longer wait.

**Typing is running commands.** `writeTerminal` types into a session as a
person at the desktop would, so a paired phone can run any command in any
running session it can list: agents, shells, Timber setup sessions, and the
terminal editor alike. That is the point of the phone, and it is why it
needs secure pairing first: only a paired phone, over the encrypted channel,
with its own token that Revoke takes away, can type. Keep the list of paired
phones short, and revoke a phone that is lost.

Known gaps: a paired phone's typing has no rate or volume cap beyond the
64 KiB message limit and 8,192 characters a request, and nothing on the
desktop shows that a phone typed, or which one. What is typed is never
logged.

**Staging, committing, Pull, and Push** change the repository only for a
request the window would send. `src/shared/phone/write-params.ts` accepts
exactly that request, with `shown` or `target` as the phone showed them, and
refuses any other shape with a reason, without calling the handler. The main
process then refuses what it refuses for the window. See the next section
for the screens.

### The table of methods (issue 1035)

Each entry of `PHONE_METHODS` says, as data, everything both ends need to know
about one method:

- `kind`: who answers. `engine` is one of the desktop's own `Engine` calls,
  answered by the main process's handler; `socket` is one the bridge answers
  itself, per connection; `hello` is the sealed frame before any request.
- `writes`: a writing call is answered only on an encrypted connection, is
  never shared with an equal call in flight, and does not count against the
  reads in flight (`src/bun/phone-bridge.ts`). The page sends it at once,
  while its reads take turns (`src/phone/socket-engine.ts`).
- `wait`: how long the page waits for an answer, counted from when the request
  is sent. `answer` waits 15 seconds,
  `read` as long as a Changes read (60 seconds), and `write` as long as a Pull
  may take (25 minutes, `WRITE_TIMEOUT_MS`). A `write` that was sent and got
  no answer, by time or a lost connection, says it may still have run on the
  desktop (`writeUnknown`); the others say only that no answer came. `wait`
  and `writes` differ on purpose: typing, saying a session is
  seen, a file's parts, the uploads' parts, a clip's four calls, and a new app code are writes for
  the bridge but plain
  `answer` calls on the page, which never says they may have run.
- `waitMs`: a wait of its own, in place of its class's, keeping the class's
  words: 15 seconds for `setWorktreeTag`, `setHeaderColor`, and
  `closeTerminal`; 30 seconds for the four moves of the Workspace list,
  `sendUploads`, and `sendProblemReport`; 60 seconds for `previewDone`,
  `finishFileSave`, and `sendReviewDecisions`; 100 seconds for
  `finishClip`. These do not
  follow the page's `timeoutMs`, `readTimeoutMs`, or `writeTimeoutMs` options,
  which the page itself never sets.
- `args`: for an `Engine` call of more than one argument, the name each
  argument takes in the one record the request carries, in order (for example
  `readMoveSupport(repository, tracker)` sends `{ repository, tracker }`). A call
  of one argument sends it as it is, unless it names it (`reorderRepositories`
  sends `{ order }`). The type of the table checks that a call names as many
  arguments as it takes.
- `params`: what the bridge accepts from a request, and why it refuses one.
- `permission`: the setting of Settings, Phone a call needs, if any.

The page's engine (`src/phone/socket-engine.ts`) derives every `engine` request
from the table in one loop, so a new plain request is a table entry, its
handler, a test of its params, and a sample request in
`tests/support/phone-samples.ts`, with no change to the page's engine. The
table tests run every sample: each is sent as it is and reaches its handler as
read, none reaches a handler for a removed phone, and one with a `permission` is
refused while that is off. A new event needs its samples there too
(`PHONE_EVENT_SAMPLES`), which test its reader in `EVENT_READERS`. Only
these are written by hand there: `writeTerminal`, which waits for nothing,
`seeTerminal`, `answerShown`, following a terminal, saving a
file in parts, the uploads, the other `socket` methods, and the listeners. They
still take their waits from the table. `tests/phone-socket-engine.test.ts`
sends every method of the table to a desktop that does not answer and checks
its wait and words: by a list pinned by hand for the methods there were when
the table came, and by its own entry for one added later.

## What a phone's calls run

- `listHostFolders` lists the folders of the desktop's home folder, one level
  at a time, by names only (`src/bun/host-folders.ts`). `addRepositoryFolder`
  adds the repository whose main folder it names, as the window's picker would
  after the person chose it, and `removeRepository` forgets a repository of
  the list, as the window's does. All three first ask the switch (Settings,
  Phone) and call nothing else while it is off.

- `listRepositories` runs exactly what the window's does: `timber ls` for
  each repository in the list, the same tidying of the settings file (tags
  and saved worktree orders of worktrees no longer listed), and the same
  force-push marks. Both call one function in `src/bun/index.ts`. While one
  phone read runs, the same read asked again shares it.
- `listTerminals` answers the sessions as the window gets them, nothing
  removed.
- `loadRepository` runs what the window's does, through one function in
  `src/bun/index.ts`, with the same tidying and marks, but only for a
  repository in the app's list. For any other path it answers null and reads
  nothing.
- `listSidebarTags` answers which tag each worktree has, and `listTags` the
  saved tags with their names and colors, from the app's settings. The
  phone does not get the whole preferences, which hold commands.

## Live updates (issue 452)

The desktop passes on its events to every connected phone, inside its encrypted session, through the main-process event hub (`src/bun/event-hub.ts`, issue 1034). The events shared with the window (`terminalChanged`, `repositoryChanged`, `fetchChanged`, `sidebarChanged`, `pullRequestsChanged`, `chopsChanged`, `botsChanged`, and `crewQuestionsChanged`, `crewPlanChanged`, and `followUpsChanged`, which the desktop sends a phone only while Orchestration is on) derive in `src/shared/phone/methods.ts` from the `ENGINE_EVENTS` entries whose audience includes phones, and `src/phone/socket-engine.ts` requires a reader in `EVENT_READERS` for every phone event. Phone-only broadcasts (`agentsChanged`, `pushChanged`, `permissionsChanged` from issue 817, `sleepingChanged` from issue 920, `chopOptionsChanged` from issue 916, `orchestrationChanged` and `dispatchesTold` from issue 1093, `planLimitsChanged` from issue 1193, and `noticeCleared`) go through the hub's `tellPhone`, while `worktreeEdited` goes only to the phone that watches that worktree. The page reads a changed repository again. Only to a phone that follows that terminal does the desktop send `shownAsked` (issues 826 and 1342), which says a session's id and a counter and is answered with `answerShown`. A connected phone counts as someone watching:
with the desktop window hidden, the
desktop still passes changes on, checks the selected worktree, and fetches
in the background, as if the window showed. It costs a second listing per
change, the phone's beside the window's. Desktop notifications go by
the window, and by a phone that shows the session
(issue 1342). The Workspace screen says "Live", shows a banner for the
session that has needed you longest, and each worktree's status and tag; see
[design](design.md#phone). Push notifications are not part of it; they
are in [Notifications (issue 460)](#notifications-issue-460).

### What updates by itself (issue 867)

The phone keeps one live connection and does not wait for a refresh. This table lists what the phone shows and how each part changes.

| What | Event | How it updates |
| --- | --- | --- |
| Repository list and order | `sidebarChanged` | At once, with no read. |
| Order of worktrees in a repository | `sidebarChanged` | At once, with no read. |
| Groups | `sidebarChanged` | At once, with no read. |
| Tags on worktrees, with their names and colors | `sidebarChanged` | At once, with no read. |
| Header colors of repositories and groups | `sidebarChanged` | At once, with no read. |
| The color of a merged worktree's name (issue 1190) | `sidebarChanged` | At once, with no read. |
| The plan limits' button and sheet, and their colors (issue 1193) | `planLimitsChanged` | At once, with no read. As new as the desktop's own readout. |
| Worktree rows: name, markers, base counts, uncommitted counts, Push box | `repositoryChanged` | That repository is read again, in place. |
| Worktree count in a repository header | `repositoryChanged` | That repository is read again. |
| Fetch status: "fetching", its arrow, failure words | `fetchChanged` | At once, with no read. |
| Pull requests on rows and headers | `pullRequestsChanged`, and the end of a fetch | That repository's pull requests are read again. |
| Bots, in the Bots view | `botsChanged` for that repository | Read again quietly, from what the desktop holds. |
| Sessions and their marks on rows | `terminalChanged` | At once, with no read. |
| Output on an open Terminal screen | `terminalOutput` | Drawn as it arrives. |
| Attention: the "needs you" banner and status marks | `terminalChanged` | At once, from the session list. |
| Changes list, on the Changes tab | `worktreeEdited` for that worktree, and `repositoryChanged` | Read again quietly, with no strip. |
| Conflict choices, Continue, and Abort on the Changes tab | `permissionsChanged` | Shown or hidden at once, with no read. |
| Edit on the File screen, and Save in the editor (issue 823) | `permissionsChanged` | Allowed or stopped at once, with no read. |
| Add repository's folders, and Remove repository in a repository's sheet (issue 914) | `permissionsChanged` | Offered or refused at once. A folder that does not show yet is read once allowed. |
| Clean up merged: the header's button and the row in a repository's sheet (issues 1263 and 1346) | `permissionsChanged`, `pullRequestsChanged`, `repositoryChanged` | The button and the row turn on or off at once. An open sheet keeps the rows it previewed, and a worktree that left the list is not sent. |
| What waits to be removed or is being removed, and how a run ended (issue 1346) | `removalsChanged`, and `readRemovals` after a connect | A row says so at once. Its repository is read again when it leaves the list. |
| New issue, Assign to, and the comment box of the issues board (issue 1166) | `permissionsChanged` | Shown or hidden at once, with no read. |
| The sleeping sessions of a worktree's Sessions tab (issue 1164) | `terminalChanged`, `sleepingSessionsChanged`, `agentsChanged` | One that a session heard now runs from goes at once; the last two read the list again quietly. |
| Workspace list: that sessions sleep in a worktree, or that it is snoozed (issue 1221) | `sleepingSessionsChanged` | Read again quietly. |
| An open file, on the File screen and in the editor (issue 823) | None: its stamp is asked for | Read again when its stamp changes, looked at every 2.5 seconds while it shows. |
| Open diff | The same as the Changes list | Read again quietly. A picture written over is read again (issue 1528). |
| Commit screen: its files and their ticks | The same as the Changes list | Files update; the message and the ticks stay. |
| New worktree: the agents to pick from | `agentsChanged` | Read again. |
| Chops, while that view is open: the list, its groups, and its order | `chopsChanged` for that repository, `chopOptionsChanged`, and `agentsChanged` | Read again quietly. A chop sheet that is open keeps the text it shows. |
| Workflows, while that view is open: the list and the agent each starts | `agentsChanged`, `chopOptionsChanged`, and each reload of the workspace | Read again quietly. An edit of a workflow itself is not told, so it shows at the next read. A sheet that is open keeps the steps it shows. |
| Arenas: their attempts and labels | `repositoryChanged` | That repository's arenas are read again after its worktrees. |
| Arena screen: an attempt's status and time worked | `terminalChanged` | At once, with no read. |
| Arena screen: an attempt that is asleep | `sleepingChanged` | At once, with no read. |
| Arena screen: how each attempt differs from the base | `repositoryChanged` | Counted again 1.5 seconds after a commit or file count changed. |
| Workspace: the Orchestration row, and the note under its switch in Settings | `orchestrationChanged` | At once, with no read. |
| Orchestration row and board: which group a worker is in, its state, and its counts | `terminalChanged`, `sleepingChanged`, `repositoryChanged`, `pullRequestsChanged` | As the same thing on the Workspace list. |
| Orchestration board: the queue, the limit, what is being made, and which tasks of the plan did not start | `dispatchesTold` for that repository | At once, with no read. Sent only while Orchestration is on at the desktop. |
| Orchestration board: the last lines of the agents in view | the terminal's output | As it comes, at most once per frame. |
| Orchestration board: `timber crew ask` questions, and "needs you" on the Workspace row | `crewQuestionsChanged` | At once, with no read. Sent only while Orchestration is on at the desktop. |
| Orchestration board: the question an agent waits on | the terminal's output and state | As the lines do. |
| Orchestration board: the messages that wait for a worker | `followUpsChanged` for that repository | At once, with no read. Sent only while Orchestration is on at the desktop. |
| Orchestration board and Review plan: the orchestrator's plan, its tasks, and Pause | `crewPlanChanged` for that repository | At once, with no read. Sent only while Orchestration is on at the desktop. |
| Orchestration board and Plan work: what starting the orchestrator would start | `terminalChanged`, `sleepingSessionsChanged`, `agentsChanged` | Read again when the orchestrator's session starts or ends, and each time the screen opens. A change of crew or default agent alone is not told: the desktop refuses a start that differs. |
| Compare changes: the files and the open diff | `repositoryChanged` | Read again quietly. |
| Settings: the "Notify this phone" switch | `pushChanged` | At once. A change heard while the page still reads the switch on connect shows over that answer (issue 1283). |

### Not instant, on purpose

- **GitHub and Bitbucket data.** A pull request made elsewhere, including by `timber pr` in a terminal, and new commits on the remote show after a fetch of the repository or a pull down. A pull request the app creates, and a Push that worked, show at once, from either side.
- **Rows of other worktrees.** An edit makes its repository read again, and that read sets the file counts of every row in it. The read waits while another read of the repository runs, and for up to three times as long as the last one took after it ended. On a large repository the counts can lag by seconds.
- **Commit counts and new worktrees.** A commit or a branch change reaches the page after the watcher groups the Git events (quiet for 300 ms, at most 2 seconds after the first). A new worktree shows only after the repository is listed again with `timber ls`.
- **Folders the watch does not cover.** A worktree's watch covers at most 4,000 folders, shallowest first. Past that, and on network folders where the system reports no file events, an edit shows at the desktop's 4 second check or at a pull down. The 4 second check reads only the worktree the window has selected and worktrees where an agent is busy. For any other worktree, a pull down is the refresh.
- **Edits outside the app.** The list, groups, tags, and colors are told only for saves the app makes. A hand edit of the settings file shows at the next read.
- **The Pull setting.** The Pull confirmation setting is read each time Pull is used, so a change shows at the next Pull. It needs no event.
- **Files never watched.** Ignored files, folders that hold only ignored files, and a worktree whose Changes tab is closed. The Changes tab is read again when it opens. An open file is not watched either: the phone asks for its stamp every 2.5 seconds (issue 823), ignored or not, so a change on the desktop shows within that time.

### Reconnecting by itself

The desktop sends a beat to every connected socket every 20 seconds. A dropped Wi-Fi sends no close, so the page counts 50 seconds without any frame as a lost connection.

While the page is in front, has a saved desktop, is not on Confirm or Welcome, and no demo runs, a connection that was lost (and not taken over by another tab), an unreachable desktop, or a busy desktop is tried again after 1, 2, 4, and 8 seconds, then every 15 seconds. A refused, revoked, stale, or replaced connection is never tried again. A connection that works starts the delays again. When the browser comes online, the page tries at once. Each connection that works reads everything again, and the screen stays where it is.

When a list updates, the row at the top of the view keeps its place, and a field with the focus stays under the finger. Nothing moves while a finger is down. What was typed in the Commit message stays.

## Issue 464: the Workspace list as the sidebar

The Workspace list shows what the desktop's sidebar shows, from the same
functions, imported from `src/mainview` and `src/shared`; no row helper is
copied into `src/phone` (`tests/phone-rows.test.tsx` fails if one is defined
there). A row is the output of the desktop's own `describeWorktreeRow`:

- Under the name: the kind ("Primary checkout" or "Worktree"), or the pull
  request or issue leading it, the progress mark, and the markers (base counts, "checks pass",
  "review required", "merged", "local only", "upstream gone"). A merged
  worktree's name is drawn in the color chosen in Settings, Tags, which the
  page reads with `readMergedName` and then hears with `sidebarChanged`
  (issue 1190; not while `TIMBER_APP_REPOS` names the list, when that event is
  not sent, so a change shows after the page loads again). Since issue 819
  the pull request ("PR #447") is a button that opens the worktree on its Pull
  request tab, with no arrow and no link to the browser; the primary
  checkout's pull request is the marker "#447 open", a button that does the
  same. An issue ("Issue #41") is still a link that opens in a new tab through
  `webLink`, plain text when the address is not a web link. The old
  row's tag name and branch line are gone, as on the desktop: the tag stays
  as the stripe at the row's left edge and, since issue 912, as the row's
  tint in Full color (see "Issue 912"), and its name is read out. Pull requests that
  cannot be read show the desktop's problem text on the repository's header
  and on each row.
- On the right: the uncommitted counts ("1M 1U"), one mark per agent session
  (a mark opens that session's Terminal screen, issue 450, and Back returns
  to its worktree), "+N" past three marks and the count of other sessions
  (both open the worktree), and the Push box.
- The Push box takes the place of the ahead count when the branch can be
  pushed or published (`describeSyncControls`, its push control only: the
  behind marker stays, since Pull is on the Commit screen). It opens the Push
  sheet of issue 454, the same sheet and the same run logic
  (`src/phone/use-sync-actions.ts`), over the list. A Push that worked leaves
  a line on the list saying so, with Dismiss. Afterwards the repository and
  its pull requests are read again, as the window does after a sync action.
- The repository header: the name, a quiet word for a failed fetch and for
  unreadable pull requests, each with its sentence written in full under the
  header (a touch screen has no tooltip), a "fetching" word and a colored
  arrow while a fetch runs, and a note that a Fetch whose answer was not
  heard may still have run (the status stays as known; `fetchChanged`
  brings the truth), the worktree count ("unavailable" for a missing
  folder), and Fetch, which runs `fetchNow` and shows the fetch status, as
  `describeRepositoryHead` says for both headers. Repositories sit under
  their groups, with the count the sidebar shows (the repositories inside at
  any depth); `listRepositoryGroups` is read with the list, and a change of the groups comes as `sidebarChanged` (issue 867).
- Pull requests are read after the list has answered, only for a repository
  with no list yet for this engine (refreshing the page reads none), without
  the list waiting for them, two repositories at a
  time (so a long list cannot hold up the screen just opened), and again for a
  repository when a fetch of it ended (`fetchEnded`, which the window's
  store uses too). A failed read is that repository's problem text, never the
  list's. The event `fetchChanged`, the desktop's `onFetchChanged`, goes to
  every paired phone; a fetch heard before `fetchStatuses` answers is newer
  than the answer.

What stays at the row's defaults, since the phone has no such input: snooze,
removals, sleeping agents' chips, port clashes, bot badges, and nested
agents' rows. In their place a row says "2 asleep", or "snoozed", where
sessions sleep (issue 1221). The repository header ends with + after Fetch (issue 806). The + is
the same 36px icon button with the desktop's 11px plus, labelled and titled
"New worktree in <repository>" from `describeRepositoryHead`. It opens the
New worktree screen for that repository, with no starting worktree; Back and
Cancel return to Workspace. After Create worktree the page returns to
Workspace and scrolls the new row into view once the list has it. While the
phone is not connected the + is marked off (`aria-disabled`) with the reason
as its title and does nothing. A repository that is unavailable has neither
Fetch nor +; one whose worktrees could not be listed keeps its +. New
worktree opens only from this + (issue 807 took away the "New worktree…" row
of a worktree's Actions tab, which the Worktree screen no longer has).

### Folding a repository (issue 861)

Each repository header starts with the desktop's 10px chevron, pointing right
when the repository is folded and down when it is open. The chevron and the
name are one button (`.repository-fold`, 44px tall) with `aria-expanded`;
tapping either folds or opens the repository's worktrees. Fetch and + stay
outside it, so the + still only opens New worktree. Groups fold the same way (issue 913, below).

- **What a folded repository shows.** The header and no worktree rows. The
  header sums up the agents inside as the desktop's folded header does
  (`unseenStatuses`, `summarizeStatuses`, `mostUrgent`, imported, nothing
  copied): "1 needs you, 1 working" in the color of the most urgent state, so
  an agent that needs you shows without opening it. A task that needs you
  counts as its agent needing you. What was seen is the session's own `seen`
  mark, set on the desktop or on a phone (`seenIn`, issue 815), so a read
  Done or Error is left out as on the desktop, and an unread one stays counted.
  The rows' marks draw quiet for a read one too. The summary is `aria-hidden`; the same words
  ("Agents: ...") are in a hidden span that the button names with
  `aria-describedby`, as the desktop does, so the button's name is the
  repository's name. A listing failure (`repository.failure`) is still
  written under a folded header; the missing-folder text is not. A repository
  that is unavailable has the button too.
- **On a phone narrower than 441px**, a folded header that shows a summary
  hides the words "fetch failed" and "PRs unknown" (`.fetch-failed`,
  `.pulls-failed`), since their sentences are written below the header.
  "fetching" stays. Narrower than 390px every header hides them, open or folded.
  Below 441px the summary of a folded header also goes under the name, so the
  name keeps its room beside the header's buttons (issue 1496), and below 390px
  "fetching" is read out and not drawn: the Fetch arrow's color says it.
- **Remembered per repository, on this phone only.** The folded paths are a
  JSON array in localStorage under `timber-phone-folded`
  (`src/phone/folded.ts`, through `PhonePlatform.folded`); a value that cannot
  be read is none folded. Only folded repositories are stored, so a repository
  new to the phone starts open. The key is never pruned from a list read,
  since the list is empty while the phone reconnects. It survives closes,
  reloads, and reconnects. The phone has no call that changes the desktop's
  folds, so folding on the phone does not fold the desktop's sidebar, and the
  other way round; folding makes no engine call at all.
- **Disconnect forgets it**, with the saved desktop (also when the phone is
  removed or the link is refused), since the paths are that desktop's. The
  theme and the dictation settings stay. Cancelling a pairing and pairing again
  do not touch it.
- **The demo** keeps its folds in memory only: `timber-phone-folded` is never
  written, and leaving the demo drops them.
- **Opening on create.** When New worktree makes a worktree (from the header's
  +) in a folded repository, Workspace opens that
  repository, and every folded group around it, and saves that like a tap, so the new row is there to scroll into
  view. A tap that folds or opens also stops any row still waiting to be
  scrolled to.

### Folding a group (issue 913)

A group's header starts with the chevron as a button of its own (`.group-fold`,
44 by 44px, "Group <name>" with `aria-expanded`), then the name, whose tap still
opens the group's sheet (issue 912), and the count. Folded it draws nothing
inside and sums up every agent inside, at any depth, with the same functions.
The desktop's quiet word "check" shows when a repository inside is missing or
could not be listed (`groupNeedsLook`). Folded groups are kept in the same
saved list, as `group:<id>`, and Disconnect forgets them. The key of a group
deleted since is not cleaned up; it folds nothing.

### Moving in the list (issue 913)

Repositories, groups, and worktrees can be moved, and there is one order: the
phone makes the engine's own calls, and the desktop saves the order in its
settings file. The save is told as `sidebarChanged` to the window and every
phone, so each shows it with no refresh, and it is there after a restart. The
window takes the order and the groups from that event
(`src/mainview/store/sidebar-arrangement.ts`), and holds it back while a move
of its own is not saved yet.

- **The rules are the desktop's.** `src/phone/moves.ts` works out the places
  with the sidebar's own functions: a worktree moves only among
  the rows of its tag in its repository, and a repository goes into or out of a group. A group goes beside
  or into another, never into itself or too deep.
- **Rows of one tag sit together** (issue 1526), one tag after another in the
  order of Settings, as in the sidebar. `drawnRowsOf` in `src/phone/moves.ts`
  arranges the rows with the window's own functions (`src/shared/row-blocks.ts`
  and `src/shared/row-sort.ts`).
  A drag's line, Move up, and Move down stay inside the group, a worktree alone
  in its tag has nowhere else to go, and a tag set on either side moves the row
  at once. A tag that changes during a drag of the list ends the drag, as any
  change of the list does; a tag's new name or color does not.
- **The desktop chooses how rows are arranged** (issue 1635): Group by tag and
  Sort by, with no control on the phone. The page reads them with the list
  (`readRowArrangement`; a desktop older than it leaves the defaults) and hears
  a change with `sidebarChanged`. In Issue or Name no worktree lifts, and its
  sheet says, in place of Move up and Move down, "Sorted by Name on the desktop,
  so rows do not move. Choose My order there to move them." An agent's
  worktrees, which the phone cannot tell from the others, are sorted among
  them.
- **One press and hold, then drag or let go.** A finger held 500 ms within 10px
  (issue 912's hold) on a repository header, a group header, or a worktree row
  lifts it: the phone vibrates where it can, and the thing is drawn half faded.
  Moved more than 10px from there it is dragged; let go before that, its sheet
  opens. Moving or scrolling before the hold is over is a swipe. A line shows
  where the thing lands, a frame the group it goes into, and a frame in the
  error color a place the desktop refuses. Within 56px of the list's top or
  bottom edge the list scrolls, faster nearer the edge. A hold on another button
  or a link in a row (Fetch, +, Push, an agent, a pull request) never drags: the
  sheet opens as soon as the hold is over, with the finger still down. So it
  does while the phone is not connected, while another move is saved, on a thing
  that has nowhere else to go, and with a mouse.
- **The system's own long press.** With a finger down, `contextmenu` is only kept
  from showing the browser's menu. With none down (TalkBack, the menu key, a
  right click) it opens the sheet. A touch the system takes away after the lift
  and before any movement opens the sheet too, as does one it takes away after
  asking for its menu; one it takes during a drag ends the drag with no call.
- **Move up and Move down.** The sheet of a press and hold says, after the tags or
  colors, where the thing is ("Place: 2 of 3 in Work", where Work is the group of
  a repository or, when the repository shows more than one tag, the tag of a
  worktree) and has the two moves, each with
  where it would go ("Before billing", "Into Work", "Out of Work, to the end").
  They go through every place a drag can drop it, one at a time. The sheet stays
  open between moves, the place is a live region, and a row that can do nothing
  stays focusable and says why.
- **The ⋯ button** (issue 1496). Every header and row shows one, 44 by 44px, at
  the end of a header or the top right of a row, named "More for <name>" ("More
  for <name> in <repository>" for a worktree). A tap opens the same sheet, so
  nothing on the list needs a press and hold, which stays as a shortcut. Closing
  the sheet gives the focus back to what opened it, or, when that is no longer
  drawn, to the thing's More or to that of the folded group it went into.
- **Nothing is shown before it is saved.** The thing stays lifted until the
  desktop told the new order or answered. One move runs at a time. A move that
  was refused says why under the list, or in the sheet while it is open.
- **The list changed on the desktop during a drag.** The drag ends with "The
  list changed on the desktop, so nothing was moved." and no call is made. After
  the drop a change of the list is the move itself, since the desktop tells the
  new order before it answers.
- **Offline** nothing lifts, and the sheet says "Not connected to Timber, so
  nothing can be moved." A connection lost during a drag ends it with the same
  words. A move whose answer never came says it may have been made.
- **Limits.** An order longer than 40,000 bytes is refused on the phone with
  "Move it on the desktop.", since one message holds 64 KiB. The phone draws an
  agent's worktrees and an arena's attempts as plain rows, where the desktop
  nests them, and cannot tell an agent's from the others, so on the phone it sits
  with its own tag's rows. Fetch and + stay 36px, as before;
  everything this issue added is at least 44px. The desktop's pins are not
  shown. A move from either side changes only the places of the rows it moved
  past in the saved order (issue 1635).

The hold is a state machine with no page in it (`src/phone/move-drag.ts`), fed
by one set of listeners on the list (`src/phone/press-touch.ts`), so the drag and
the sheet can never both come of one press. The sheet is
`src/phone/screens/ColorSheet.tsx`, its moves are
`src/phone/screens/MoveRows.tsx`, and the drag and the sheet make their moves
through `src/phone/use-moves.ts`.

Two moves of the same list at the same moment, one on the desktop and one on a
phone, both save that whole list, so the one saved last is the order that stays.
No repository, worktree, or group is lost by it. Moves of different things (the
repositories, one repository's worktrees, the groups) are all kept.

Not checked on a real phone: holding and dragging in Safari on iPhone and Chrome
on Android, the vibration, whether the system takes the touch for its own long
press, and a screen reader on the sheet. The browser tests send touches to
headless Chrome.

## Issue 453: changes and read-only diffs

The Worktree screen's Changes tab can now be tapped. It lists the changed
files of the worktree and opens the diff of one, and writes nothing.

- **Two more calls, both reads.** `readFileChanges` and `readFileDiff` run
  exactly what the window's Changes view runs (`createFileChanges` in
  `src/bun/file-changes.ts`, the same `read` and `diff`), so the list and
  each diff match the desktop's for the same worktree.
- **Uncommitted only, at first.** Issue 453 let a phone ask for the
  `uncommitted` comparison only, the one `git status` lists, with its areas:
  conflicted, staged, unstaged, and untracked. Issue 816 adds `base` and its
  area (see [Issue 816](#issue-816-better-diffs)). The bridge still checks each
  request first (`src/shared/phone/changes-params.ts`, as the methods'
  `params` in `src/shared/phone/methods.ts`) and refuses any other shape with
  an error that says why. It never rewrites the request into another one, and
  the socket stays open.
- **File names, line counts, and diffs go inside the encrypted session**
  (issue 451), like the rest of what a phone reads. A diff holds the text of
  the files an agent changed, so its size still shows on the Wi-Fi.
- **The diff had no syntax colors** in issue 453: the page drew plain lines,
  which kept the editor's packages out of the page. Added and removed lines had
  the theme's tints (`--diff-added`, `--diff-removed`), the changed words
  inside a pair of lines a stronger tint (the same `changedWords` the desktop
  uses; `--diff-added-word`, `--diff-removed-word`), and context lines are in
  `text2`. Issue 816 keeps all of that and adds the colors, loaded after the
  plain text (see [Issue 816](#issue-816-better-diffs)).
- **Timeouts.** The two reads wait up to 60 seconds, as the window does; every
  other call keeps 15 seconds.
- **A cut-off list does not count what is missing.** The issue asked for how
  many more files there were. The desktop's answer only says whether there
  were more (`more: boolean`), and its status can be cut by bytes as well as
  by the 5,000 files, so a count would sometimes be wrong. A cut-off list says
  "Changed · 5,000+" and "Only the first 5,000 changed files are listed."
- **Group titles are the desktop's.** The groups are Merge conflicts, Staged,
  Unstaged, and Untracked, in that order, as the window's Changes view has
  them, and not the loose names in the issue, so the phone matches the
  desktop.
- **A failed read keeps what is on screen.** A refresh or a diff re-read that
  fails leaves the list or the diff where it was and says why above it; only a
  first read that fails shows the problem alone. Back from a diff, the list is
  scrolled to where it was.
- **At most 8 reads in flight.** `MAX_READS_IN_FLIGHT` in
  `src/shared/phone/protocol.ts` caps the phone reads running at once, shared
  ones counted, over every socket: a read runs on after its socket closes, so
  a phone that pairs again does not start afresh. A request over the cap is answered with "Timber is busy
  with this phone's other reads. Try again in a moment." without calling the
  handler, and the socket stays open; the others are answered as they finish.
- **The page's reads take turns (issue 1287).** The socket engine runs at most
  6 reads at once (`PAGE_READS_AT_ONCE`), which leaves room for a second
  phone, and the rest wait in order (`src/phone/read-turns.ts`), so no screen
  has code for it. A read is the calls the bridge counts: an `engine` method
  that does not write. Writes and the bridge's own `socket` calls are sent at
  once. A read the bridge was still too busy for is sent again, 6 times in all,
  waiting 400 ms longer each time, and keeps its turn meanwhile. Its time limit
  starts when it is sent. A lost connection fails the waiting reads at once
  with "Not connected to Timber."
- **No longer changed.** A diff of a file that was put back since the list was
  read says "No longer changed", and after 1.5 seconds the screen goes back to
  the list and reads it again. A list is also read again when the phone reloads
  the workspace and on a pull down.

## Issue 454: stage, commit, pull and push

The Changes tab has a "Commit…" button under its list. It opens the Commit
screen, where the person stages, unstages, and commits, and where Pull and
Push run. The phone sends the same commands the window runs, and shows them
first.

- **The Commit screen.** Its title is "Commit to <worktree>". It has a box
  for each entry of the Changes list, in the list's order, and each box starts
  as the index is. A file staged in part has a box in each group, so it shows
  twice, as the list does. "Message" is a 106px box. "Runs on the desktop"
  lists the commands in order: `git add` for the boxes turned on, `git restore
  --staged` for the boxes turned off (`git rm --cached -f` before the first
  commit), and `git commit -F -`, with the message on standard input. Commit
  is off when the desktop's `commitBlocker` says why, and that reason shows
  under it. A file staged in part whose Unstaged box is turned on is staged
  whole by `git add`, so turning its Staged box off adds no unstage for it.
  Commit is also off when a request would not fit in one message to the
  bridge (`MAX_MESSAGE_BYTES`, about 48 KiB of JSON once sealed), and says to
  change fewer boxes or commit on the desktop.
- **The screen keeps its list.** The Commit screen shows the last list read,
  so a reload that fails or is still waiting does not close it or lose the
  message and the boxes.
- **Commit runs three steps.** It stages, then unstages, then commits, and it
  stops at the first step that does not work. Git's text shows in `error`. A
  failed commit, such as one a hook or signing stops, leaves what was staged
  still staged, and the list is read again. After a commit, the screen goes
  back to Changes with `Committed “<subject>”.` in `untracked`. The subject is
  the message's first line only.
- **Pull and Push.** Below Commit, each one that applies is a 44px `bgRaised`
  button, as `syncActionApplies` decides. Push shows Publish on a branch that
  has no upstream and has commits, since Push runs `timber publish` there. Each
  opens a bottom sheet with its steps (`syncActionSteps`, described by
  `describeSyncStep`) and a Run button. A Pull runs at once when the desktop's
  Pull setting skips its dialog. Push always opens its sheet, whatever the
  desktop's Push setting says, since a phone has no tooltip to show the Timber
  command in. The phone reads that one setting with the
  read `readPullSetting`, which answers `Preferences.pull`. The phone never
  gets the whole preferences.
- **Results.** A done action says in `untracked` what the desktop's toast
  says. A refusal says why in its own words (`describeSyncRefusalNote`, and
  Git's or Timber's line) in text. A failure is in `error`. After any action,
  the Changes list and the repository's ahead and behind counts are read again.
- **Writes are checked twice.** The bridge checks the request's shape, as
  above. The main process then refuses a worktree or file that is no longer
  listed, a command that differs from the one shown, and an upstream that
  changed.
- **Timeouts.** A write waits up to 25 minutes on the phone, for hooks,
  signing, and push (`wait: "write"` in `PHONE_METHODS`, `WRITE_TIMEOUT_MS` in
  `src/phone/socket-engine.ts`).
  That is longer than the desktop's own worst case, a Pull's 10-minute fetch
  and 10-minute merge, so the desktop answers first. The window gives them no
  limit. The reads keep their own timeouts.
- **A write with no answer.** A write that was sent and got no answer, by
  time or because the connection was lost (the phone locked, say), says it may
  still have run on the desktop, and the list and the branch are read again.
  A write that was never sent says "Not connected to Timber."
- **No command text in `src/phone/`.** Every command and request comes from
  the shared builders: `indexCommand`, `COMMIT_ARGUMENTS` and
  `COMMIT_COMMAND_LINE`, `syncActionSteps`, and `actionTargetOf`.
- **Deviations from the issue's mock.** The mock showed `git add` with paths
  and `git commit -m`, and a separate Publish button. The real commit is
  `git commit -F -`. Publish is what Push does on an unpublished branch. Rows
  are one per entry of the Changes list, not one per path.

## Issue 455: new worktree, shell, setup, rebase and pull request

The phone can now start a shell, run setup, rebase, and open a pull request.
Since issue 950 a shell, each saved agent, each saved multiplexer, a typed
command, and Run setup (not on a primary checkout) are in the start sheet behind
the Sessions tab's plus (see "Issue 950" below); since issue 807 there are
"Rebase…" and "Open pull request…" in the Branch sheet, with "New branch from this one…" since issue
820; each is a row at least 44px high.
Everything runs through Timber with the desktop's own handlers, and every
action that runs a Timber command shows it first, from the shared builders
(`describeTimberCommand` with `newWorktreeArguments`,
`worktreeSetupArguments`, `rebaseResultArguments`, and `prResultArguments`).
No command text is written in `src/phone/`. The pure plan is
`src/phone/action-plan.ts`.

- **What a phone may send.** `src/shared/phone/action-params.ts` accepts
  exactly one shape for each call and refuses any other key with a reason,
  before the handler runs. `newWorktree` is the repository, a name of at most
  1000 characters, and a base (null for Timber's own; see "Issue 820"), with a `workflow` or none: no branch, issue assignment, or
  closed issue. From an issue (issue 821) the name is the issue's own, such as
  `github:42`; the request does not change. `openTerminal` is the repository and worktree at 80x24 with
  either nothing (a shell), `agent` (the name of an agent saved in Settings),
  `multiplexer` (the name of a saved multiplexer, issue 950), `command` (a
  typed command of one line, issue 950), `timberWorktreeSetup` (setup, with a
  `workflow` or none), or `workflowAgent` (a `workflow`, with `shown`, the
  command the phone showed, or with `shown: null` and the saved `agent` to
  start for one that sets none; issue 918). Every other key of the desktop's
  `OpenTerminalRequest`, among them `arenaAttempt`, `resume`, `restore`, and
  `review`, is refused (a sleeping session wakes by `wakeSession`, which names none of them; see
  "Issue 1164"), and so is more than one of `agent`, `multiplexer`,
  `command`, `timberWorktreeSetup`, and `workflowAgent`, and `override` and
  `prompt` in `workflowAgent`. `rebaseWorktree` is onto the base named, or
  Timber's choice (`onto: null`). `mergeInBase` (issue 1629) has the same
  three keys, with what is merged in as `onto`. `createPullRequest` has no reviewers, a title of at most
  1000 characters and a description of at most 16,000.
  `tests/phone-action-params.test.ts` goes through every other key.
- **What the phone learns.** `listStartableAgents` answers the names of the
  saved agents whose executable was found, and nothing else: the phone never
  gets `loadPreferences` or `locateAgents`, which carry commands. The one call
  that answers saved agents' commands is `readDispatchAgents` (issue 1237).
  `listSleepingSessions` (issue 1164) carries the command line of each sleeping
  session.
  `readSetupWait` answers only the `wait_for_setup` rule of the repository's
  Timber settings, never a setting's value.
- **New worktree.** The header names the repository, and the form does not
  repeat it. The desktop's switch (New branch, Existing branch; see "Issue
  821"), then a Name field in mono, Tag chips (44px, radius 10, `bgRaised` with
  a 1px `line`; every chip has a 10px dot in its tag color, and the chosen one a
  2px border in it), the Tracker field when two or more trackers are set up,
  Start chips (44px; each saved agent that was found, Shell, and None; the
  chosen one has a 2px `text` border;
  the first agent, else Shell, starts chosen), and a "Run setup scripts"
  switch, on. "Runs on the desktop" shows the `timber new` command as the
  window would, following the name, and, with setup on, the setup command
  under it. Create worktree runs `timber new`, sets the tag with
  `setWorktreeTag` (Work is the default and sets nothing), runs setup in a
  terminal whenever Timber left setup scripts to run, as the desktop does,
  even for a worktree that was already there, and starts the agent or shell,
  and sets the tag, only in a worktree this run made. Cancel and Create sit
  side by side in a bar fixed at the bottom of the screen (48px buttons, with
  the safe area below), while the form scrolls above it. Then the page goes
  back to Workspace and reads the repository again. Back and Cancel return to Workspace, since the + on the
  repository's header is the only way in (issue 807).
- **Agents that wait for setup.** When Timber's settings say `wait_for_setup`
  (`readSetupWait` with `waitsForSetup`), Create worktree does not wait: it
  starts setup, goes back to Workspace at once, and hands the wait to the page
  (`followSetup` in `src/phone/action-plan.ts`). Workspace says, in the
  desktop's words (`describeAgentWaiting`), that the agent starts once setup
  succeeds, and that this happens only while the page stays open and
  connected. Each setup has its own wait, so a later start never ends an
  earlier one's, also on the same worktree (issue 918), and their lines show together with the latest run's notes.
  The wait also reads the desktop's list of sessions once it listens, so a
  setup that ended in between still starts the agent (exit 0) or holds it
  back. The page follows the setup session in the desktop's terminal
  changes on the engine it has then. Setup that exits with code 0 opens the
  agent and clears the line. Setup that ended and went on as a shell in its
  chip (issue 885) counts by how setup ended (`endedSetup`), never by the
  shell's own later exit. Any other end shows `describeAgentHeldBack`. If
  the engine is closed, replaced, or lost (or revoked), or the demo is left, the wait is dropped
  and the line says the agent did not start because the connection to the
  desktop closed, and to start it from the desktop. Every ending stops the
  listener. A failed tag, setup, agent, or shell is a note on Workspace; the
  worktree stays. Setup that does not start holds no agent back, with
  `wait_for_setup` too (issue 1406).
- **Errors.** A bad name or a refusal shows Timber's words under the field in
  use: Name, or the issue or branch picked (issue 821). A failure after the worktree was made tags it, starts nothing, and
  says the worktree was created. A call with no answer says it may still have
  run, and the repository is read again.
- **Terminal** (once "Open a shell") opens a shell at 80x24 and goes to its terminal. **Run
  setup** shows its command and note, as the desktop's dialog does, and Run
  opens the setup terminal.
- **Rebase** opens a sheet titled "Rebase <worktree>" with Onto (see "Issue
  820"), the command, and Run, then how it ended in the desktop's words. The
  title follows the branch checked out there until Run is pressed.
- **Open pull request** opens a sheet with Title (the last commit's subject
  from `readHeadSubject`, else the branch), Description, and a Draft switch,
  the saved base when it is a remote branch, the command, and Run. The new
  pull request's link opens in a new tab (`rel="noopener noreferrer"`). Run is
  off when the request would not fit in one message.
- **The demo** answers all of this on the mock engine, and follows its
  terminal changes, so a started session shows in the lists.

## Issue 816: better diffs

The Diff screen gets the desktop's syntax colors, rows that open the unchanged
lines, Previous file and Next file, and a Base comparison on the Changes tab.
It writes nothing.

- **What was already there (confirmed in the code, not assumed).** The Diff
  screen already drew added and removed lines on the desktop's tints and the
  changed words on the stronger tint, through the theme's own variables
  (`--diff-added`, `--diff-removed`, `--diff-added-word`,
  `--diff-removed-word`), and drew no syntax colors. Only the colors are new.
- **Colors are the desktop's own highlighter**: `DiffText`, `diffLanguage`,
  `colorHunk`, and `codeHighlightStyle`, with the same languages, parser, and
  limits as the editor and the desktop's Diff. Their classes use the theme's
  terminal variables (`--terminal-magenta`, `--terminal-yellow`, and the rest),
  which `phoneThemeStyleSheet` emits for Timber Light and Timber Dark, so the
  colors follow the phone's light or dark setting like everything else. They
  pull in CodeMirror's packages, so they are in one module,
  `src/phone/diff-color-chunk.ts`, which the page loads with `import()` when a
  diff shows. The page's first bundle does not hold them (measured: the main
  chunk is 566,606 bytes before and 565,884 after; the colors are a separate
  289 KB chunk and each language's parser is another small one, loaded on
  demand). The diff draws as plain text at once and gets its colors after; a
  chunk that fails to load leaves it plain. A changed word is drawn as
  `.diff-word` with no added or removed class in both the plain and the colored
  text, and `.diff-line.added .diff-word` and `.diff-line.removed .diff-word`
  tint it.
- **No freeze.** A diff may have 5,000 lines in one hunk. The plain text draws
  first. Colors are worked out one hunk at a time, each in its own task
  (`setTimeout`, since iOS has no `requestIdleCallback`), and put on the rows a
  block of 200 lines at a time, each block a memoized piece that is not drawn
  again unless its own colors change (`src/phone/diff-coloring.ts`). Coloring
  stops when the screen goes or the diff is another one. Opening a gap does not
  color the other hunks again, and a diff read again with nothing changed keeps
  its object (`steadyResult`), so a reconnect does not draw it or color it
  again.
- **Unchanged lines.** Git's diff leaves out the lines far from a change. Each
  gap is a full-width row of at least 44px, before a hunk and after the last,
  that says "Show 12 unchanged lines" (`describeUnchangedLines`). The counts
  between hunks come from the hunk headers alone (`unchangedGaps`). The file's
  text is **not** read when the diff opens: the first tap on a row calls
  `readChangedFile`, and the text is then kept for that diff, so other taps
  read nothing. The rest after the last hunk has no known count until the text
  is read: its row says "Show the rest of the file", and only when the last
  hunk ends in three or more context lines (fewer means the file ends there);
  once the text is read it has its real count, and a rest of nothing has no
  row. Rows show only where `unchangedReadable(file, listed)` is true for the
  file the diff answered, with the list on screen: never for a staged file that
  also has unstaged edits, a deleted, untracked, conflicted, or type-changed
  file, or a diff of more than one section. A tap opens at most 500 lines; the
  row stays, below them, with what is left ("Show 1496 more unchanged lines").
  The lines open where the row was, so what is above does not move and the pane
  does not scroll. The diff never draws more than 5,000 lines in all, hunks and
  opened lines together; at the limit the rows say "Too many lines to show
  here" and are off. While the file is read the tapped row says "Reading…" and
  every row is off.
- **When the text is not the diff's.** The text is checked with
  `linesMatchDiff`. If it is not the diff's new side, the diff stays and a line
  says "The file on disk does not match this diff. The diff was read again." (`role="alert"`; it is also what a file whose line ends Git converts, such as CRLF, shows, as its text never matches), and the
  diff is read again. If the desktop answers anything but "read", or the call
  fails, the diff stays and its message is said in the same way. The kept text
  and the opened lines are dropped when the diff read again has other content.
- **What the phone may read with `readChangedFile`.** The text on disk of one
  file the list names, in the comparison and area the diff was read in: a file
  Git lists as changed now whose diff's new side is the file on disk
  (`unchangedReadable`). It is a read like `readFileDiff`, checked by the same
  params (`readDiffParams`), and it answers "read" with the text, "unavailable"
  with a reason, "not-listed", or "failed". It **cannot** read an unchanged
  file, an untracked file, a deleted or conflicted one, a link, a binary or a
  too large file, or anything else the phone names: the desktop reads the
  status again for that path and answers only for a file of the list. That is
  why the phone does not use `readWorktreeFile`: a paired phone cannot read
  the rest of a worktree, only the files an agent changed.
- **Previous file and Next file.** In the diff's header, two 44px buttons and
  "2 of 7", in the list's order as drawn (`listedOrder`), disabled at the ends
  and not drawn when the list holds one file or no longer holds this one. A
  file staged and edited again is two entries, told apart by their area. A step
  opens the next file's diff on a new screen, so it starts at the top; Back
  still returns to the list where it was scrolled; a slow answer of the file
  left behind is never shown. Nothing is read ahead. The header is 53px sideways
  and holds the buttons on a second line upright.
- **Compare with.** Above the Changes list, "Compare with" has Uncommitted and
  Base (a group of two buttons with `aria-pressed`, 44px each), Uncommitted by default. Each
  comparison is its own read with its own answer and problem, and only the
  shown one is read. Under the control a line says what is compared
  (`describeComparison`, such as `origin/main @ a1b2c3d`); an empty Base list
  says what `describeNoChanges` says. Base's own group is titled "Since the base",
  since the list already says "Changed" above it. "Commit…" shows only for Uncommitted, and
  the Commit screen always uses the Uncommitted list. A diff opens with the
  `compare` the list answered. When the desktop cannot serve Base it answers
  `compared: "uncommitted"` with `base: { usable: false, reason }`; the phone
  then selects Uncommitted, shows the Uncommitted list, and says
  `baseUnavailable` as a line (`role="status"`). It never shows an Uncommitted
  list as Base. The list starts at its top when the choice changes.
- **Off-screen rows are not drawn.** Each block of lines is a `.diff-block`
  with `content-visibility: auto` and a height from its line count times the
  row height (`--diff-row`, from the font and leading in CSS), so the browser
  skips laying out what is not on screen. A skipped block adds nothing to the
  pane's width, so the widest line sets it instead: a spacer `.diff-width` of
  that many `ch` (`src/phone/diff-width.ts`: tabs to the next stop of 8, wide
  characters as two columns, the 2-column marker, and the padding, which
  includes the safe area sideways), with what is drawn still counting as a
  fallback. Tints still run edge to edge, the pane scrolls sideways the same
  wherever it is scrolled, and the keep-place of a turn is unchanged.
- **Opened lines are colored too**, as pieces of at most 500 lines made once
  (`useOpenedPieces`), each colored with the same colorer in tasks as it is
  opened, without coloring the hunks again.
- **Measured** (headless Chrome at 390 by 844, a quiet machine,
  `src/huge.ts` of 4,980 lines in one hunk, three runs each). Parsing the hunk
  whole was one task of about 2.4 s, so a hunk is parsed in pieces of 400 lines
  (`COLOR_PIECE_LINES`; 0.5 s for all 4,980 lines in Bun). Before the
  off-screen blocks: plain draw 328 to 484 ms, longest coloring task 186 to 253
  ms, whole hunk colored 3.0 to 3.6 s after the tap, a tap on Back answered in
  94 to 154 ms. After: plain draw 209 to 250 ms, longest coloring task 125 to
  212 ms, colored 1.8 to 1.9 s after the tap, Back in 78 to 240 ms.
  `tests/phone-diff-browser.test.ts` prints these.

## Issue 818: browsing commits

The Changes tab has a "Commit history" row, under Compare with, for Base and
Uncommitted alike. It opens a list of the worktree's commits, a commit opens the
files it changed, and a file opens the Diff screen. Everything is read only. It
has not been checked on a real phone: it is checked in headless Chrome at a
phone's size, against the real handlers and a real temporary repository of 120
commits (`tests/phone-history-browser.test.ts`).

- **Three reads.** They are the window's own, of its commit graph (issue 836; see
  [architecture.md](architecture.md)): `readCommitHistory`, a page of commits;
  `readCommitFiles`, the files of one commit; and `readCommitFileDiff`, one
  file's diff in it. Their `params` (`src/shared/phone/history-params.ts`) hold a
  phone to less than the window may ask. A page is of the worktree's own branch
  (`scope: "branch"`, `ref: null`), never of every branch or of another by name,
  and starts from HEAD or from one full hash. A commit is a full hash of 40 or
  64 lowercase hexadecimal characters, so a phone cannot name a ref, a range, or
  an option for Git. A file is its kind and its path and previous path, each
  relative and inside the worktree. Another field is refused.
- **What a phone may read.** The main process checks each request again and
  reads only in a worktree Timber lists, of a repository in the app's list. A
  page given a hash, and a commit's files and diff, are read for any commit of
  that repository whose full hash the phone names, also one that is not in the
  worktree's branch, as for the window. Files and diffs come from the commit's
  tree and its first parent's tree, never from the index or the files on disk,
  and nothing is written. Git still reads attributes from the worktree, as for
  every diff: a `.gitattributes` there that says `-diff` shows a file as binary.
- **An instance of its own.** A page read stops the one still running for the
  same worktree, so phones have their own `createCommitHistory` and never stop
  the window's graph. Two phones can stop each other's: a page that was stopped
  is asked once more, and then says "Another phone was reading this history. Try
  again." One phone reads one page at a time (`historyReader` in
  `src/phone/commit-list.ts`), so it never stops itself.
- **The order.** Git's own, newest first, of every commit HEAD holds, as the
  desktop's graph reads "This branch": a merge is one row, and the commits it
  brought are listed too. A commit's files and diffs are against its first
  parent, and a commit with no parent is compared with nothing. The date is when
  the author made the commit, and the age is worked out on the phone by
  `describeAge`, the same words as the editor's blame line. A subject or a name
  over 500 characters is cut.
- **Pages of 50** (`HISTORY_PAGE`). The first page answers the commit it started
  from, and a later page goes on from that same commit, so a commit that lands
  between two pages leaves no gap and no repeat. The phone asks for the next page
  when an `IntersectionObserver` on the end of the list says it is within 400px
  of the view, and watches again whenever the list changes or a page stops being
  read. A page that fails keeps the list, says why, and shows "Try again", and is
  not asked for again by itself. The list stops at 1,000 commits
  (`HISTORY_LIMIT`), as the graph does, and says where the rest is.
- **Reading the newest page again.** A pull, and quietly every reload of the
  workspace, read the first page again and merge it (`mergeFirstPage`). While
  HEAD is where it was, nothing changes. Commits made on top, one after the
  other, go to the front, and the pages already loaded stay. After anything else
  (a rebase, an amend, a merge, or more than a page of commits) the page takes
  the list's place. A next page that was asked for the list before is not used
  (`nextPageAnswered`). The list holds its place by the hash of the commit at
  the top of the view (`COMMIT_PLACES`).
- **Going back.** The history's state (the pages loaded, the place in the list)
  lives while the history is on screen. Back from a commit, or from a file's diff
  through the commit, returns to the same place with the pages kept. Back to
  Changes drops it, and opening the history again reads it anew. A session
  opened from elsewhere shows in its place, and closing it reads the history
  anew, from the top; and the history is not shown over another tab. It is not
  restored when the app opens again, which lands on the Changes tab.
- **The Diff screen is the same one.** `DiffScreen` takes a commit's read as
  `fixed`. Such a diff is not read again with edits, since it cannot change,
  though a failed read is tried again with the workspace. Its unchanged lines
  never open, since its answer names no file on disk. The commit's files carry the
  area `base` on the phone, so Previous file and Next file go through them like
  the Changes list's.
- **Not here.** The graph's lanes and badges, "All", and the rest of a commit's
  message are the desktop's only.

## Issue 821: new worktree from an issue or an existing branch

The New worktree screen, from the + on a repository header (issue 806), works like
the desktop's New worktree dialog. The desktop's own switch (`ModeSwitch`),
full width at the top of the form, has two modes: New branch and Existing
branch, each at least 44px high. What was typed or picked in each mode is kept
when the mode changes. Tag, Start, and Run setup scripts are the same for
both. Text fields are 16px, so an iPhone does not zoom the page, and the rows
wrap long titles and branch names rather than push the page sideways.

- **New branch.** One Name field, in the desktop's `NameField`: label "Name",
  placeholder "Fix login bug", and the hint "A branch name, a sentence, or an
  issue." The issues are the ones the desktop's New worktree dialog lists, made
  by the same code: `createIssueSuggestions` in
  `src/mainview/components/worktree-modes/issue-suggestions.ts`, over the
  phone's engine. With nothing typed, the open issues that are the person's or
  unassigned, my sprint's first, under the desktop's caption. Typed text
  filters them, and Timber's search is asked when none matches. Each row shows
  the key, the title, the status, and "Has a worktree" for an issue that has
  one, and is at least 44px high. Titles are tracker text, drawn as text only.
  The list floats over the form under the field, as on the desktop, so nothing
  moves when it opens; it is at most 250px high (and 40% of the screen) and
  scrolls inside itself. It opens when Name has the keyboard, and closes when a
  row is tapped, when Name loses the keyboard, and on a tap outside the field
  (a phone's browser does not always take the keyboard away on a tap on plain
  space, so the page does). A tap on a row is not lost to the field losing the
  keyboard. A pick fills Name with the branch name Timber
  would generate and keeps the keyboard there, to edit it, with the desktop's
  "Linked to #42" line and "Remove link" under it (issue 1469; the shared rules
  are in `src/mainview/components/worktree-modes/issue-link.ts`). Create then
  sends the existing `newWorktree` request with the issue's selector as the
  name and the text as `branch`, and `base: null` unless Start from holds a
  base. `readNewWorktreeParams` takes `branch` only beside a whole issue
  selector. When Timber gives no name, a pick fills Name with `github:42`
  (`jira:ENG-42`, `linear:ENG-42`), puts the keyboard away, and sends no
  `branch`, so Timber names the branch. The issue is not assigned
  or moved, as on the desktop's dialog: only the issues board's Start work
  assigns, and a phone's `newWorktree` still has no `assign`.
- **Tracker.** After Tag, only when two or more trackers are set up
  (`shownTrackers`), the desktop's `TrackerField`: "Default (GitHub)" first,
  with its hint. Default passes the name unchanged. A chosen tracker prefixes a
  name with the shape of that tracker's issue (`issueSelector`), as the
  desktop does, and also chooses the tracker the suggestions come from. The
  command shown and the request sent are made from the same name
  (`sentName` in `src/phone/start-target.ts`).
- **Existing branch.** A "Branch" field with the repository's local and remote
  branches listed inline under it, each marked "local" or "remote", filtered by
  the desktop's `matchBranches` and cut at its `SHOWN_BRANCHES` with "N more.
  Type to narrow the list." Reading, unreadable, empty, and no match are each
  said. Picking a row fills the field and closes the list; editing the text
  opens it again and drops the pick. Only a listed branch can be opened, so the
  field must name one exactly. Create (the button says "Open worktree", as on
  the desktop) sends `openWorktree` with the repository and the branch as
  listed, which runs `timber open -- <branch>`, never `timber new`.
  `timber open origin/foo` makes the local branch `foo` tracking `origin/foo`,
  so no local `origin/foo` branch is ever made. A picked remote branch says
  that Timber makes the local branch under its own name, without the remote's,
  and tracks it.
- **What runs.** "Runs on the desktop" follows the pick, from the shared
  builders (`newWorktreeArguments` or `openWorktreeArguments` through
  `describeTimberCommand`), and Create is off until a name is typed or a
  branch is listed. A
  branch's run is the same as a name's: setup only when Timber left it
  (`setupSkipped`), and the tag, agent, or shell only when the run created the
  worktree. When the branch already had its worktree, Timber opened it and a
  note says that nothing was started in it. A cancelled run says "timber open
  was cancelled before anything was changed." A problem shows under the field
  of the mode it started in, and not under another one.
- **What a phone may send.** `readIssueTrackers` and `listBranches` are the
  repository's path. `listIssues` is exactly the repository, a tracker
  (`github`, `jira`, `linear`), and one of the board's four lists (`open`,
  `assigned`, `sprint`, `my-sprint`), with a `label` only beside `open` (issue
  919); it refuses `boardFilters`, `savedFilters`, `milestone`, and any other
  key. `searchIssues` is
  exactly the repository, a tracker, and text of 1 to 200 characters.
  `openWorktree` is exactly the repository and the selector (at most 1000
  characters), with a `workflow` or none (issue 918); it refuses `base`,
  `issue`, and any other key. They
  are read in `src/shared/phone/action-params.ts`, with the refusals in
  `tests/phone-action-params.test.ts`. The issue reads and `listBranches` wait
  as long as the Changes reads do, since Timber asks the tracker.
- **What the desktop checks.** Only a repository in the app's list reaches a
  source (`includes`); for any other the answer has the failure shape of its
  own type. `openWorktree` reads the repository's branches again and refuses,
  with "Nothing was run.", a selector that is not a listed branch, so a phone
  can never open a path, a ticket, or an unlisted name. The answers carry the
  trackers set up and the issues Timber lists, which the window shows too, and
  no secret: Timber reads the tracker with its own login. The tests are
  `tests/phone-handlers.test.ts` and
  `tests/phone-new-worktree-sources-browser.test.ts`, which, with the
  installed Timber on real repositories, opens a remote branch from the + and
  checks that a local branch tracks it and none named `origin/...` exists,
  taps an issue after opening it from the + and checks that Name is filled and the
  list closes, that the list closes on blur and on a tap outside, and that
  Create sends exactly `{ repository, name: "github:<n>", base: null }`, and
  that, with two trackers, a chosen one prefixes the name in the command and
  the request.
- **The page's size.** Reusing the desktop's suggestion code added about 17 kB
  (5 kB gzipped) to the page, which still holds no store. The page's own code
  is `src/phone/start-from.ts`, `src/phone/use-start-sources.ts`, and
  `src/phone/screens/BranchPicker.tsx`, with the Name field in
  `NewWorktreeScreen.tsx`. The desktop's `ModeSwitch`, `NameField`, and
  `TrackerField` are used as they are; the page draws them with its own CSS.
- **The demo** answers the issue and branch reads on the mock engine.

## Issue 914: add and remove repositories

A phone can add a repository of the desktop's disk to Timber's list and
remove one from it. The looks are in [design](design.md#phone).

- **On until turned off.** Settings, Phone has "Allow adding and removing
  repositories from phones and computers", under "Let phones edit files". It is the phone
  permission `repositories`, kept with `conflicts` and `edit` (issues 817 and
  823): on by default (issue 1223), and it needs Let phones
  connect. The three calls carry `permission: "repositories"` in the allowlist,
  so while it is off the bridge refuses each of them before its handler, and
  before it reads what was asked, with "Adding and removing repositories from
  phones and computers is off. Turn it on in Settings, Phone, on the desktop."
  (`PERMISSION_REFUSED.repositories`). So a phone learns nothing about the home
  folder then, not even whether a path exists. An add and a removal are marked
  `asksAgain: true` in `PHONE_METHODS`, so the bridge hands them `whyGone` and
  asks again right before the list is saved, also when they waited behind
  another change: first whether the phone is still connected and the bridge
  still runs, then whether `repositories` is still on
  (`PERMISSION_REFUSED.repositories`). Turning the permission off, removing the
  phone, disconnecting it, or turning Let phones connect off stops one on its
  way. A permission
  that is turned off stays off until Timber ends, even when `phone.json` could not
  be saved; Settings says that it was not.
- **Text that is not saved on the desktop.** The window closes the file tabs and
  the review of a repository that leaves the list. So a phone's removal is
  refused while the window holds any edited file or review text that is not
  saved, in any repository: "The desktop has edits that are not saved. Save or
  discard them there first." The sheet that asks shows it, and nothing is
  closed, forgotten, or removed. Remove in the window itself is as before.
- **On the page.** Every phone hears the permission change (`permissionsChanged`).
  While it is off, the Add repository screen shows that line alone, and
  "Remove repository" is off with the line under it; both follow the setting at
  once. "Add repository" at the end of Workspace stays, and leads to the line.
  "Remove repository" is the last row of the repository's sheet (its header's ⋯,
  or a press and hold on the header, issues 912, 913, and 1496), and a second sheet asks
  first. Both sheets keep the repository's path and look the repository up in
  the list as it is now, so its name and the count of its sessions are live,
  and the sheet closes when the repository leaves the list.
- **Reopening (issue 911).** The Add repository screen is not kept: the app
  reopens on Workspace. A kept worktree of a repository that was removed since
  is not in the list, so the app opens Workspace then too.
- **Which folders.** The home folder and what is below it, and nothing else.
  The list starts at the home folder (`path` null) and never goes above it.
  Hidden folders (a name that starts with a dot) are left out of every list and
  refused when asked for, and so are names with control characters or ones that
  turn text around or draw nothing. A repository elsewhere, or in a hidden folder, is
  added at the desktop.
- **Links.** A path is refused by its words first (not absolute, a NUL or a
  line break, a `..` segment, outside the home folder, through a hidden
  folder), whether or not it exists. Then its real path is worked out, and only
  that path is used after: a link in the home folder that leads out of it, into
  a hidden folder, or nowhere is refused as `outside`, and so is anything named
  behind it, whether or not it exists.
- **Only a main folder.** A folder is a Git repository in the list when its
  `.git` is a folder of its own. `addRepositoryFolder` adds a folder only when it
  is such a main folder, with the same check made again before the list is
  saved. A linked worktree, or a folder inside a repository, answers
  `not-a-repository` and saves nothing. So does the home folder itself, even
  when it is a repository (dotfiles), since its hidden folders would then be
  read as a worktree's files. Git runs in a folder only once its own `.git` was
  seen.
- **Names only.** A listing holds folder names, and for each whether it is a
  repository. Nothing in a folder is read except one `lstat` of its `.git`. A
  folder with more than 500 folders is cut at 500 and the answer says how many
  more (`more`).
- **Removing.** `removeRepository` changes only Timber's list: no file, branch,
  or ref is touched. The desktop ends the sessions that run in the repository,
  since nothing can run in a repository that is not listed. A repository that
  is not in the list answers `removed` again. When the list comes from
  `TIMBER_APP_REPOS` (`overridden`), neither add nor remove can change it, and
  the page says so.
- **What the window does.** After either change the desktop sends
  `sidebarChanged`, and the page reads the list again by itself
  (`src/phone/workspace-reads.ts`). The desktop window reads its own list
  again at once too, so its sidebar shows the change without a toast or a
  change of what is selected. A repository that was removed stays in its place
  and its group there until that list is read.
- **The words on the page.** Every answer that is not an add or a removal is
  put in words by `src/phone/repository-words.ts`: already listed, not the main
  folder of a Git repository, nothing added, the override, and the desktop's
  own message for `outside`, `missing`, and `failed`. A call that throws
  (not connected, not allowed, no answer in time) shows its message. A listing that failed
  or was still loading is asked again when the phone connects again or is allowed again.
- **The folder limit is a second line of defense.** A paired phone can already
  run any command by typing in a terminal (see "What a phone may call"). The
  folder limit keeps this feature small and its mistakes cheap, but it is not
  what stands between a phone and the desktop; secure pairing and Revoke are.
  On a desktop with no repository listed, this permission is what gives a phone a
  terminal, since it can open one in a repository it adds. Settings says so.

### Not checked on a real phone

Checked in headless Chrome and on real temporary repositories only. A person
with an iPhone and a desktop still has to check:

- Adding and removing a real repository through the page over the network,
  on the home folder of a real account.
- The repository's sheet and the sheet that asks in Safari and in the home-screen app,
  including the back gesture while a sheet is open.
- That nothing is under the notch or the home bar sideways.

## Timber Light and agent marks

Issue 457 gave the page Timber Light and each agent's mark.

- **Light or dark.** The page uses only the desktop's two built-in themes,
  Timber Light and Timber Dark, from `src/shared/builtin-themes.ts`, through
  the desktop's own stylesheet (`themeStyleSheet`). Custom themes made on
  the desktop are not used on the phone. `src/phone/appearance.ts` adds one
  phone-only variable, `--surface`, what the header, tabs, and rows
  are drawn on: `bgApp` in dark, and white `bgRaised` over `bgApp` in light,
  as in the mock.
- **System, Light, and Dark.** A sun button in the Workspace header steps
  through the three, and its label names the current choice ("Theme:
  System"). The choice is kept in the phone's local storage under
  `timber-phone-appearance` and is System until one is made. System is a
  `prefers-color-scheme` media query, so the page changes the moment the
  phone does, with no script. A script sets the status bar's color
  (`theme-color`) to the header's surface (to `bgApp` on Welcome and Confirm,
  which have no header), again whenever the phone changes under System. A
  saved choice is put on the page before the first draw, but a fixed Light
  on a dark phone can still show one dark frame while the page loads.
- **Agent marks.** A session row shows the agent's mark from the agent
  registry, drawn by the desktop's own `AgentIcon` at 20px, for the agent
  `agentBrand` finds, exactly as the desktop decides it (so a shell an agent
  left behind keeps its mark). An agent the registry does not know keeps the
  generic agent icon, and a shell keeps the shell icon. One-color marks are
  in the text color. Claude's orange is its maker's own color, not a theme
  color, so it is not held to the contrast minimums; the agent's name and "Agent" are always beside a mark in words.
  The Terminal screen of issue 450 names the session and "Agent" or "Shell" in words in its header, with no mark.

## Sessions kept running while the app is closed (issue 171)

With Settings, Terminal, "Keep sessions running when Timber quits" on, the
sessions run on in a session host after the desktop app quits, but nothing
reaches a phone while the app is closed. The phone bridge, the phone's push
notices, and the terminal view live in the app, so a phone sees no session
and gets no push until the app starts again and reattaches to the host. The
desktop's own notices and sounds do still come from the host. The setting's
hint says so. See [the decision record](decision-kept-sessions.md).

## Losing the desktop

Phones close sockets when the screen locks. Every screen then shows "Not
connected", and the page connects again by itself, as described in
[Reconnecting by itself](#reconnecting-by-itself) above. When the page comes
back to the front, a socket that still looks open may be dead, so the page
first asks for the session list and waits 3 seconds: an answer rereads the
list, and none closes the socket and connects again.

If the desktop is asleep, its bridge is off, or the phone is off the Wi-Fi,
the page says it cannot reach Timber at the desktop's address and keeps the
saved desktop. If the desktop answers but refuses the phone, the phone
forgets the desktop, as described under Revoke and Re-pairing.

## The current desktop (issue 1078)

The current desktop is the paired desktop, or the demo, that the page talks to
now, and what the phone keeps for it until it leaves. One plain module holds
it, `src/phone/current-desktop.ts`, with no React, so it is tested without a
browser (`tests/phone-current-desktop.test.ts`).

- **One engine.** It holds the desktop's socket engine or the demo's mock
  engine, never both. Connecting leaves the demo, and starting the demo ends
  the socket. A socket's answer counts only while that socket is still held,
  and a start of the demo counts only while no link, connect, or later start
  came first.
- **The same events for both.** It wires `terminalChanged`,
  `repositoryChanged`, `fetchChanged`, `sidebarChanged`,
  `pullRequestsChanged`, and `sleepingChanged` to the workspace reads for
  whichever engine it holds, and stops them when that engine leaves. The demo
  tells no fetch or sleeping changes (`demoLive` in `src/phone/demo-engine.ts`).
- **Outcomes, not screens.** A connect answers `connected`; `failed` (busy,
  taken over, or unreachable, which proves nothing); `refused` (a pairing
  refused, which forgets only the pairing); `forgotten` (the saved desktop
  refused or removed this phone); `stale` (still stale after its one reload);
  or `gone` (something later came first, or the page reloads). The page
  chooses the screen and the words of Welcome.
- **What it keeps registers its own exits.** Each thing the phone keeps for a
  desktop says, where it is made, what it does when the engine ends, when the
  page's view is dropped, when the demo is left, when the saved desktop is
  forgotten, when a pairing starts, and when another desktop's pairing takes
  the saved one's place. The exits nest: forgetting and leaving the demo drop
  the view first, and every exit ends the engine.

| Kept | Cleared on |
| --- | --- |
| Setup waits | The engine ends (closed, replaced, lost, or revoked) |
| The workspace, the waiting order, the Keep notice | A drop |
| Issues boards | A drop, and a pairing started from Confirm |
| The demo's folds, recent files, and drafts | Leaving the demo |
| Saved folds, recent files, drafts, the icon's number, and, for a removed phone, its notifications | Forget |
| Where the person left off | Forget, and another desktop's pairing kept |
| Waiting problem reports | Forget, and another desktop's pairing kept |
| A problem report being written | Forget, another desktop's pairing kept, and leaving the demo |

## Screens and Back (issue 1290)

One plain module holds which screen the page is on, what it was opened from,
and the row Workspace scrolls into view: `src/phone/navigation.ts`, tested
without a browser (`tests/phone-navigation.test.ts`). `App.tsx` draws its
snapshot and reads the data.

A screen is opened by naming it. What it was opened from is worked out from
the screen it was opened on. A row tapped on Workspace says so, since that
list also shows while the current screen cannot be drawn.

| Screen | Back goes to |
| --- | --- |
| Settings (from Workspace), Add repository, the issues, the Orchestration board | Workspace |
| An arena | The board it was opened from, else Workspace |
| A worktree | The arena or the board it was opened from, else Workspace |
| The comparison of an arena's attempts | That arena |
| Dispatch, Plan work, and Review plan | The repository's board |
| New worktree | The worktree it came from (its Workflows view, or the session that was open), the issues for Start work, else Workspace |
| Welcome, Confirm, Workspace | No Back |

Settings opened from any other screen is not one of these screens: it lies over
the screen, and Back closes it (issue 1192).

As Workspace is left, the page marks its setup notice seen, except for
Settings and Add repository. It also shows a repository's issues as their
list and starts its board at the start. Back does neither.

## The connection log (issue 824)

One status line cannot tell a dropped Wi-Fi, a Tailscale address that does
not answer, and a refused pairing apart. The connection log lists what
happened to the connection, newest first, so people can see why and paste it
into a bug report.

- **Where it opens.** A tap on the connection label ("Live", "Not
  connected", "Demo"), which is a 44px button in every header that shows it.
  Welcome and Confirm have no label, so they show a "Connection log" button
  under their last button (beside it when turned sideways) once the log has
  a line: that is where a refused or removed phone ends up. The log lies
  over the screen it was opened from, so what was typed there stays. Back,
  the phone's back gesture, or any change of screen closes it.
- **A line.** The time, the event, and the reason. The events are connect,
  lost, refused, revoked, and retry (a try to connect that did not get
  through). The reasons tell apart: nothing answered at the address, the
  address answered but Timber did not in time, an answer that did not open
  with the pairing key, a close before the desktop said anything, a busy
  desktop, no network on the phone, a close while the page was in front or
  while it was in the back or had just come back (a locked phone hears the
  close only once it is unlocked; not checked on a real phone), 50 seconds of silence, an undecryptable frame, a dead socket
  found when the page came back, another tab taking over, a wrong or old
  pairing code, no code on offer, a desktop that no longer knows the phone,
  a removed phone, and a page of another version. A refusal counts as one
  of the pairing code only before the pairing connection first got through. A close gives its close
  code too, such as 1006.
- **Repeats fold.** The same reason again counts on the newest line ("5
  times, last ...") instead of adding one, so a desktop tried every 15
  seconds for an hour does not push out the line that says how it was lost.
  A try that starts adds nothing; only how it ended does.
- **Kept on the phone only.** In the page's local storage
  (`timber-phone-connection-log`), never sent to the desktop. It outlives the
  saved desktop, so a removed phone can still read why. Two tabs add to one
  log. In a private tab with no storage it lasts for the visit.
- **A fixed number of lines.** The newest 100; older lines drop off.
- **No keys or pairing codes.** A line holds only the id of a reason from a fixed
  table (`REASONS` in src/phone/connection-log.ts) and a numeric close code,
  never text: no key, token, pairing code, link, address, or desktop name,
  and nothing the desktop said. The sentences are put in when it is shown or
  copied. A saved line of any other shape is dropped when the log is read.
- **Copy.** Puts the log on the clipboard as text: a title, the page's
  build, whether the page came over plain http or over https through
  Tailscale, then
  one line each with its time in UTC, its event, and its reason. Where the
  browser does not let the page copy, the text shows in a box to copy by
  hand. Copy is off while the log is empty.

## Issue 1188: report a problem

Faults only a real phone has could not be looked into: the tests run in
Chrome. "Report a problem" sends the paired desktop what the page saw, and the
desktop keeps it as a file an agent can read.

- **Where it is.** On the Settings screen, "Report a problem". The switch "Report
  button on every screen" under it, off at first and kept on the phone, puts a
  44px flag button at the right edge, halfway down, on every screen but Welcome
  and Confirm, which have no desktop, and over any sheet. A tap on it does not
  take the focus, so the report tells of the keyboard as it stood. It is the one
  switch of the Settings screen that stays off at first (issue 1223): the button
  covers what is under it.
- **What is sent.** One line of what went wrong (at most 500 characters), a text,
  and optionally a screenshot picked from the phone's photos, which the page
  draws again as a JPEG with a longest side of 1600 pixels. The screen shows the
  whole text and the screenshot before Send, word for word.
- **The text.** The time, the page's build (which starts with Timber's version),
  the screen's name, `http` or `https` and nothing more of the address,
  home-screen app or browser tab, the user agent with what can be told of the iOS
  version (from iOS 26 the user agent keeps saying 18.6), the phone's switches,
  the page's sizes now, the hidden field's last changes, dictation's lines, and
  the last minute.
- **The hidden field's last changes** (issue 1359). The newest 100 changes to
  the field the keyboard types into (`#terminal-typing`, `src/phone/field-log.ts`):
  each with its age, the browser's `inputType`, the field's length before and
  after, what was selected before it (nothing is said for a caret at the end),
  and whether a word was being composed. A composition's start and end, and a
  selection moved, have a line each. Letters typed one by one, a held Backspace,
  and a caret dragged along, fold into one line. They have no age limit, so they are still
  there after going to Settings to report. An empty field is 64 long, so a
  length that falls back to 64 is the page filling it again. Lengths and timing
  are enough to tell how long something typed was, a password too; the text is
  never there. This is what a report from a real iPhone needs to show how its
  dictation writes.
- **Dictation** ([issue 1358](https://github.com/Coding-M8s/timber-app/issues/1358),
  `src/phone/dictation-log.ts`). The newest 60 lines of when dictation started,
  was heard, and ended, with error codes, from however long ago, since a person
  may report long after it failed. Never the words or a message. Kept in memory
  only.
- **The last minute.** The page always keeps it, in memory only, so a page that
  loads again starts with none (`src/phone/report-log.ts` and
  `report-watch.ts`). Window and visual viewport sizes, the viewport's offset and
  zoom, the orientation, the safe areas, `100dvh`, `100lvh` and `100svh`, turns,
  the keyboard, focus, screen changes, going out of sight, touches, scrolls, and
  each time the turn repair writes the viewport tag again (issue 1159). After a
  turn it looks again at 250, 750, 1500 and 4500 ms. A turn's line says the
  sizes from before it and the sizes now.
- **What it never holds.** No key event is listened to, and nothing is
  read of a text, a label, an address, or a data attribute. Input events are
  heard for the hidden field alone: their kind, never their data, and of the
  field's value only its length. A focus or a
  touch is the element's tag, input type and classes, and a touch's place. On the
  key row and the answer buttons not even the place is kept, since which one was
  touched is what was typed: it says "key row" or "answers". The note and the
  screenshot are what the person chose to send; a screenshot may show anything
  on the screen.
- **Where it goes.** Only to the paired desktop, over the same connection as
  everything else: encrypted over https or the sealed channel. The screenshot
  goes first, in parts, as an attached file does, and `sendProblemReport` names
  its upload.
- **On the desktop.** `phone-reports/<id>/` beside the settings file
  (`src/bun/phone-reports.ts`), folders 0700 and files 0600: `report.md`,
  `screenshot.jpg`, and `meta.json` for the list. The newest 20 are kept, and
  forgetting the app's settings on uninstall removes them. Settings, Phone lists
  them under "Problem reports", each with Copy path.
- **With the connection lost.** A report is kept on the phone
  (`timber-phone-reports`) before it is sent, and sent on the next connect to the
  same desktop, told by its long-term key, so pairing it again still sends it.
  Each has an id of its own, and the desktop saves an id once, so a lost answer
  makes no second copy. At most 3 wait, each with Discard and the reason the
  desktop gave. A screenshot the phone has no room for is left out, and the page
  says so.
- **The demo** shows the same screens and sends nothing.
- **Back.** The report lies over the screen it was opened from and stays when that
  screen changes. The phone's back gesture closes it alone: since this issue the
  gesture is the one's opened last of several shown sheets
  (`src/phone/use-back-closes.ts`).

### Not checked on a real phone

Nothing here was run on an iPhone. Still to be tried, in Safari and in the
home-screen app: a turn with the keyboard open and closed, a screenshot picked
from Photos (and whether the page survives the picker), the button's place
beside the notch, and a report made while the desktop is off.

## The demo

Welcome, the first screen while no desktop is saved, has a "Try the demo"
button. The demo is the same Workspace and Worktree screens on the mock
engine that `bun run dev:web` uses for the desktop window, on its sample
repositories (timber and api-server), with a sample Claude Code agent and a
zsh shell open in one worktree of timber, and two more agents so the summary
at the top of Workspace shows all three counts (issue 815): one that needs you,
in another worktree of timber, and one that is done, in api-server's own
folder. The Claude Code agent reports Working. Nothing else answers: no mock
server, no socket (for the page itself; under `bun run dev:phone` Vite's own
hot-reload socket is open, and the page opens none), and nothing saved.
Commits, new worktrees, and typing, when those screens exist, change only
what the page holds.

- **On a phone.** Open the page from a desktop with Let phones connect on and
  tap Try the demo. The Workspace badge is an amber dot with "Demo". Disconnect, in the
  Settings screen, leaves the demo and goes back to Welcome; it never touches a saved desktop. A reload
  shows Welcome again (or connects, when a desktop is saved), and a scanned
  or pasted link wins over the demo: it goes to Confirm as usual.
- **On the desktop, for working on the screens.** `bun run dev:phone` serves
  the page with Vite on port 5174 and opens it in the demo, since no desktop
  is saved there. Open http://localhost:5174/ in a desktop browser at a phone
  size (the device toolbar of its developer tools). A built page, including
  the one the bridge serves, never starts in the demo by itself.
- **Its groups (issue 913).** The demo has two groups: the sample "Clients",
  holding api-server, and an empty "Tools" that the demo makes, so a repository,
  a group, and a worktree can all be moved.
- **Later phone issues add their sample data.** The demo answers as the whole
  mock engine, typed as `PhoneEngine`. A later issue that adds an Engine call
  to `src/shared/phone/methods.ts` adds that call's sample data to the mock
  engine, and its screen works in the demo with no change to the demo itself.
  The calls the bridge answers itself, for following a terminal, come from
  `demoTerminals` in `src/phone/demo-engine.ts`, over the mock engine's
  `readTerminal`, output, and sizes; typing in the demo goes to the mock
  engine's sessions.
  The demo also has a sample arena in timber (issue 920,
  `src/phone/demo-arena.ts`), which can be compared and kept. Its two agents
  are a race on the demo's board, with a recommendation (issue 1324).
  The mock engine is loaded when the demo starts, so a phone that never taps
  Try the demo does not load it.
- **Its uploads, saves, and removals follow the desktop's rules (issue
  1080).** The demo does not copy them: attached files are counted by the
  desktop's ledger (`src/shared/phone/upload-ledger.ts`), a save is refused by
  the desktop's check that the file still holds the text the edit started from
  (`changedSinceOpened` and `saveIfUnchanged` in
  `src/shared/phone/file-saves.ts`), and a removed repository's sessions end
  as the desktop ends them (`src/shared/phone/remove-with-sessions.ts`). So
  the demo refuses in the desktop's words, such as "This part starts at 0, but
  3 bytes came. Attach the file again." The demo keeps only how many bytes of
  a file came, not the bytes.
- **A merge with a conflict (issue 817).** The api-server worktree
  `feat-rate-limit-headers` is in the middle of a merge with one file in
  conflict. The demo allows the conflict actions.

## Issue 815: mark read, and the agents summary

**The decision (recorded for issue 827 too).** Read is shared both ways: a
session read on a phone is read on the desktop and on every other phone, and a
session seen on the desktop is read on the phones. The reason is that "seen"
is one fact about a person looking at one agent's result, not about a device;
a Done that the desktop already drew quiet would otherwise sit unread on the
phone, and the other way round. Only Done, Error, and crashed can be read.
Needs you never is, since the agent still waits.

- **Where it lives.** `TerminalSession.seen` (`"done" | "error" | "crashed"`),
  set by the main process: the state the session was seen in. The
  `shownStatus` of the session must still be that state; the shared rules in
  `src/shared/session-status.ts` drop it the moment the session leaves it
  (`withoutStaleSeen`, applied with the working time by `withRecordChange` in
  `changed()` of `src/bun/terminals.ts` and at every record change of the mock),
  so a new Done is unread again, and a new report in the same state stays read.
  `withSeen` sets it, and answers the same object when nothing changes (the
  state cannot be seen, is not the `kind` told, or is read already).
  `TerminalSessions.see(id, kind?)` goes through `changed()` only when the
  record differs, so the window and the phones hear it once; an unknown id is
  ignored.
- **From a phone.** The bridge's `onSeen` (a `seeTerminal` call, issue 827)
  calls both `seeSession` (the notification goes) and `terminals.see(id)`.
  `attend` and `openedSession` do not call `see`. The Terminal screen tells
  again when the session's shown state becomes one that can be seen while the
  screen shows (`useSeen`), since a Done that arrives on screen is seen at once
  on the desktop too; no other change tells again.
- **From the desktop.** The store, when the session on screen is newly seen and
  its record's `seen` differs, sends the engine message `statusSeen({ id,
  kind })` (fire and forget, beside `forcePushSeen`). The main process marks it
  with `see(id, kind)`, so a window that tells a state the session already left
  does not mark a different one. A mark that came from the main process is adopted
  into the window's seen statuses (`withSeenStatuses` reads `session.seen`) and
  is not sent back. The mark also takes the session out of the finished order
  (`withFinishedOrder`) unless it is the one on screen. Seen now survives a
  window reload, since the main process holds it.
- **Kept by the session host (issue 1206).** The record the host is told
  carries `seen`, and the host drops it once the session leaves that state,
  also while no app is there. An app that starts again takes over the host's
  word (`HostSession.seen`), so a kept session stays read on the desktop and
  on every phone. A host from an older build sends none, so its sessions are
  unread until seen again.
- **The phone's rows.** `seenIn(sessions)` in `src/mainview/seen-status.ts`
  builds the seen statuses from the sessions, and is the `seen` input of
  `describeWorktreeRow` and of the folded header's `unseenStatuses`, so a read
  mark draws quiet exactly as on the desktop. Nothing of the sidebar's wording
  is written on the phone.

**The summary.** First in the scrolling list on Workspace, above the "needs you"
banner, which stays as it is. It counts the statuses of the sessions in listed
worktrees (folded repositories included): `unseenStatuses(listed, seenIn(listed))`,
so each session counts once, a Done agent with a task that needs you counts as
needing you only, and a read Done drops out. The words are the desktop's
(`summarizeStatuses` split into `countStatuses` and `summaryParts`), one span
per kind in its `status-<kind>` color, such as "1 needs you, 2 working, 1 done".
It is hidden when the words are empty and when no agent runs (no listed session
is running with kind agent, a typed agent, or a status). The decision is
`agentsSummary` in `src/phone/phone-format.ts`.

- **A tap.** While the banner names a session that needs you, the counts are a
  button, 44px tall, that opens that session's Terminal screen
  (`onOpen(worktree, session)`), with an accessible label that says the counts
  and what the tap does. Otherwise they are plain text.
- **Mark all read.** At the line's end, shown while any listed session is
  unread (`isUnread`: it has a status mark, its own status is not a child's,
  the state can be seen, and `seen` is not that state). It calls `seeTerminal`
  for each. Off with the reason as its title (`aria-disabled`) while the phone
  is not connected; the demo counts as connected.
- **Mark read.** On the Sessions tab an unread session's row has a Mark read
  button beside the row's button (not inside it, 44px), calling `seeTerminal`
  for it, off while not connected. A read one says "Done, seen" (the desktop's
  `describeSessionState`) in the quiet text color.
- **Live.** It follows `terminalChanged` and needs no read of its own. At 320px
  wide the line wraps and Mark all read goes to a line of its own.

Known gaps:

- `seeTerminal` carries no state, so a tap on a list that is a moment old can
  mark a newer Done as read, and can take back the notification of a session
  that just came to need you. That session still counts as needing you, in the
  summary, the banner, and the icon's badge. The desktop's `statusSeen` carries
  the state, so it never marks a different one, but a session that worked and
  was done again before the message arrived is marked too.
- With "Keep sessions running when Timber quits" off, no session outlives the
  app, so nothing read is carried over.
- No real phone was tried; the screens ran in headless Chrome and the demo only.

## Issue 819: the pull request tab

A worktree's pull request, and its linked issue, can be read on the phone, and
only read: nothing on the tab replies, resolves, approves, merges, or comments.

- **How to open it.** Tap "PR #42" (or "#42" on the primary checkout) on a
  Workspace row: the Worktree screen opens with its fourth tab, "Pull request",
  chosen, and Back goes to Workspace. Or, on any tab of the Worktree screen, tap
  the line under the header: the pull request's number with its markers and a
  chevron, or the quiet word ("PRs offline") when it could not be read. It
  stays on every tab, so the tabs do not move, and chooses the Pull request
  tab. A worktree with no pull request has no line, and its tab says "No pull
  request yet", in the desktop's words, as do the waiting and unreadable
  states (`describePullRequestTab`). The tabs scroll sideways on a phone
  too narrow for them.
- **What it shows.** The title, state, number, and base, and Open in browser;
  then Checks (the failing first, then pending, passing, and skipped, each
  with its result and, where it has an address, a link to the check),
  Review (the decision and each reviewer), Comments (every comment, general
  ones first, then each file's with its place, and whether it is outdated or
  resolved), and Description; then the worktree's issue (its title, status, and
  assignee, Open in browser, and its description) and its comments. Every
  section folds: its heading is a button at least 44px high with the count
  where there is one ("Checks · 4"). What is folded is kept while the worktree is
  open, so changing tabs keeps it, and pressing a heading never moves what is above it.
- **Hosts.** Pull requests come from GitHub and Bitbucket, in each one's
  words, as Timber reads them. Issues come from GitHub, Jira, and Linear. A
  GitHub issue whose address names another repository than the one Timber reads
  shows no description or comments, only the sentence that says its details are
  read for this repository's issues.
- **Words** are the desktop's, from `src/mainview` (`pull-request-tab-format.ts`,
  `review-comments-format.ts`, `issue-format.ts`, `issue-details-format.ts`);
  `src/phone` has none of its own. Links open through `webLink` only, and a
  check, reviewer, or pull request whose address is not a web link is drawn
  without one. Everything from the host or tracker is plain text, never markup,
  and Markdown is not rendered.
- **When it is read.** The comments, the issue, and its details are read when
  the tab opens and again when the phone is connected again, and are kept while
  the worktree is open: opening the tab again reads them again, with the last
  answer shown meanwhile. They are not read on every change of the workspace,
  because each read runs Timber over the network. A folded section is still
  read. A merged or closed pull request has no comments to ask for. A read that
  failed says so under its heading, with Timber's words on a line of their own.
  When the phone could not ask the desktop, the threads read before stay listed
  under it; when Timber itself answers that it could not read them, they do not.
- **The demo** answers all three reads from the mock engine's samples.

### Not checked on a real phone

The tab is checked in headless Chrome at 390 by 844 and 320 by 568, on the
demo. Not checked on a real phone: touch scrolling inertia while folding,
Safari's rubber-band at the ends, the sideways scrolling of the tabs, or a
pull request with thousands of comments.

## Issue 450: watching and typing in terminals

A session row on the Worktree screen can be tapped, and opens the Terminal
screen: the session's scrollback, then its live output, in xterm.js, and
one key row. There is no text box: what is typed goes straight to the
terminal's own cursor (see [Issue 949](#issue-949-typing-straight-into-the-terminal)
and [Issue 1157](#issue-1157-one-key-row-and-no-text-box)).

- **The phone's own tap.** The window's output stops once the window is
  1 MiB of draws behind (`held` in `src/bun/terminals.ts`), so a hidden
  window would have silenced a phone that listened to it. The terminal
  sessions have a second tap, `onPart`, called in `flush` for every part
  appended to the scrollback whatever `held` says, and the bridge passes the
  parts on from there. Only the window's `terminalDrawn` moves what the
  window has left to draw; a phone never acknowledges anything.
- **Subscribing.** `subscribeTerminal` answers the scrollback, the `seq` of
  its last part, and the pseudo terminal's columns and rows, read and
  recorded at once with nothing awaited, so no part slips between the
  snapshot and the parts after it. Every later part goes to that phone as a
  `terminalOutput` event, and a size change as `terminalSize`, once per
  change. The page drops a part at or below the `seq` it has
  (`src/phone/terminal-feed.ts`). A phone follows at most 4 terminals at
  once; following one again replaces it. Closing the socket, a revoke, or
  the session closing on the desktop ends a phone's subscriptions.
- **Emoji.** While "Count emoji as agents do" is on in the desktop's Settings,
  Terminal (issue 1124), the answer also says `graphemes: true`, and the
  phone loads the desktop's table for them (`src/phone/terminal-emoji.ts`)
  before it draws the snapshot; parts that come meanwhile wait for it. The
  cards on the Orchestration board do the same. A phone hears a change of the
  setting when it follows the session again, as on opening the terminal or
  after a reconnect. Off, or with a desktop that does not say, nothing loads:
  the Terminal screen counts by xterm's own Unicode 6 table and the cards by
  Unicode 11, as before.
- **A whole screen (issue 1123).** The scrollback keeps the last 512 Ki
  characters, and an idle Claude Code with a ticking status line can fill that
  with ticks alone. So when a phone starts to follow a full-screen program, or
  caught up after falling behind, the desktop has the program draw its whole
  screen again by making its terminal one row smaller for a moment, as the
  window does. No key is sent, a shell at its prompt is left alone, and phones
  that open the same session at once cause one redraw. An agent typed into a
  Terminal chip is known on Linux only.
- **Each phone's own back-pressure.** While more than 4 MiB waits to go out
  on a phone's socket, its parts are dropped. Once its socket is empty again
  (checked when Bun says it drained, with each new part, and every 250 ms
  while it is behind), the phone gets
  one fresh snapshot marked `reset`, and never a plain part in between, so
  the snapshot holds everything it missed. The page then clears its screen
  and draws it. The limit is 4 MiB, not 1 MiB, because one scrollback of
  512 Ki characters seals to about 1 MiB once JSON escapes and base64 are
  added, so a 1 MiB limit would make a phone fall behind on every snapshot.
- **The size is the desktop's.** `resizeTerminal` is not on the allowlist, and
  the phone has no other way to change the size; only the redraw above does, for
  a moment. The phone wraps the lines again for itself (see
  [Issue 1220](#issue-1220-the-desktop-keeps-its-size)). The text size the page
  draws in is the phone's own (see
  [Issue 811](#issue-811-the-terminals-text-size)).
- **Typing.** xterm on the phone only shows output; its `onData` is never
  wired, so drawing a snapshot again never answers a program's queries a
  second time. Every byte goes through a hidden field and the key row
  (`src/phone/terminal-keys.ts`), a data table of 30 keys that send bytes: Esc,
  Tab, ^C, Ctrl, and the four arrows; Shift Tab (`ESC [ Z`), Alt, PgUp
  and PgDn, Home and End, the characters `|`, `~`, `/`, and `-`, Enter, Space,
  Backspace (`0x7f`), Del, and ^D, ^Z, ^R, ^A, ^E, ^W, ^U, and ^L. The arrows,
  Home, and End send `ESC O` and a letter once the program asked for
  application cursor keys, as xterm reads it from the output. Ctrl and Alt
  are held for the next key, one at a time: pressing one lets the other go,
  and pressing the held one lets it go. A letter typed while Ctrl is held sends
  its code AND `0x1f`; one printable ASCII character typed while Alt is held
  sends `ESC` and that character; anything else goes as it is and lets the
  modifier go. Alt and one of `|`, `~`, `/`, `-`, Enter, Space, or Backspace
  sends `ESC` and its byte. Any other key lets Ctrl or Alt go and acts as
  usual. Every key is at least 44 by 44 and the row scrolls sideways.
  Stop sends Ctrl-C. A request types at most 8,192
  characters (`MAX_TYPED_LENGTH`). Typing is never
  queued: while the page is not connected the keys, the field, and Stop are
  off, and a write asked meanwhile is dropped, never sent after a reconnect. A switch, on at
  first, keeps the words for the person to send later (see [Issue 1165](#issue-1165-keeping-what-is-typed-while-not-connected)).
  A write is answered before any read in flight and never counts toward the
  8 reads in flight.
- **Enter, and why it was sent twice (issue 865).** An agent reads text and a
  carriage return that arrive in one write as a paste, so the `\r` did not
  submit: the text stayed in its prompt and a second tap was needed. The
  desktop's own prompt delivery waits a moment before its carriage return
  for the same reason (`PROMPT_ENTER_MILLISECONDS`, 100 ms). On the phone the
  text went before Enter, as it was typed, and Enter is a write of its own. Pressed
  within 100 ms of a letter it waits 100 ms where an agent runs in the session (an
  agent that has not ended, or one typed into a shell). The late `\r` is dropped when the screen
  goes, the session changes, the keys turn off, or Stop or ^C is sent; if
  anything else is sent within the 100 ms, the `\r` goes first so the order
  holds (`src/phone/terminal-output.ts`).
- **The keyboard button.** At the right end of the key bar, outside the
  scrolling keys, a 44 by 44 button with a small keyboard outline and a
  chevron above it, up to show the keyboard and down to hide it, so it does
  not read as the arrow keys. Its label is "Show keyboard" or "Hide
  keyboard", from the keyboard's measured height (`keyboardIsOpen`), not from
  focus. Hide blurs the field. Show focuses the field inside the tap, which
  iPhone needs, without scrolling the page; a field that kept focus while the
  keyboard was hidden (Android's back button) is blurred first and then
  focused. It is off with the keys.
- **The gap.** While the keyboard is open the input area keeps no safe-area
  padding under it (the keyboard covers the home indicator), so the keys sit
  within 8px of the keyboard. Closed, the home bar's padding returns, and
  nothing more. See [Issue 1157](#issue-1157-one-key-row-and-no-text-box).
- **The ↑ ↓ Done bar is iOS's.** The bar above the iPhone keyboard with up and
  down arrows and Done is iOS's own. We found no way for a web page or a
  home-screen app to remove it; only a native app's web view can. This is
  from published sources, not tried on a phone.
- **Coming back.** After the screen was locked, the page connects again (see
  [Losing the desktop](#losing-the-desktop)) and subscribes again on the new
  connection, which clears the screen and draws one clean snapshot.
- **Ended, closed, unsupported.** An ended or crashed session says how it
  ended ("The session ended. Exited with code 3." or "Stopped by SIGSEGV")
  and turns the keys, the field, and Stop off. A session closed on the
  desktop, or from another phone, sends the phone back to the Worktree screen
  with "The session was closed." Where terminals cannot run, subscribing answers the
  desktop's reason and the screen shows it, although no session can be open
  there to tap.
- **xterm is loaded with the screen.** A phone that never opens a terminal
  never loads it. The hidden field turns off autocapitalize and spell check, and
  is 16px so a phone does not zoom into it.

### Not checked on a real phone

Checked in headless Chrome only, with a stand-in keyboard and a stand-in
recognizer. A person with an iPhone still has to check, in Safari and in the
home-screen app:

- The gap: that the keys sit just above the keyboard, with nothing between.
- The keyboard button: that Show opens the keyboard from one tap, Hide closes
  it, and the label follows the keyboard when it is closed another way.
- The red microphone while recording, and that a second tap stops it, keeps
  the words, and sends no Enter.
- One Enter: that an agent submits text and one character at the first tap.

## Issue 810: selecting and copying text

A long press on the Terminal screen selects the word under the finger, and
Copy puts the selected text on the phone's clipboard. The looks are in
[design](design.md#phone).

- **Starting.** One finger resting about 450 ms (`LONG_PRESS_MS` in
  `src/phone/terminal-select.ts`) within 10px of where it went down. Moving
  further, a second finger, or lifting first is not a long press, so an
  ordinary swipe or tap starts nothing. The word is read from the desktop's rows (issue 1220), so a word the phone
  broke is selected whole: it ends at a
  space or one of `()[]{}',"` and a backtick, runs on across rows that
  wrapped, holds a wide character whole, and on a blank cell is the nearest
  word on that row. A row with no word starts no selection. The phone buzzes
  lightly where the browser can. The handles follow the selection when the
  pane changes size, as when the phone turns. Copy of a selection of only
  blanks ends it and leaves the clipboard alone.
- **Extending.** Dragging on without lifting moves the far end. Two handles
  (a 44px hit area, a small knob) then move either end, and the ends may
  cross. A finger within 32px of the pane's edge scrolls it, but only once it
  has moved more than the 10px slop toward that edge since the drag began (each
  side on its own), so a press on the first row and a drag along it scroll
  nothing. Up, the pane scrolls first and then xterm's scrollback; down, the
  scrollback first and then the pane; sideways, the pane. So a selection can reach the scrollback
  above the screen, as a swipe does since issue 1160. A selection made up in the
  history goes back to the same place there when it ends. A tap on the
  terminal away from the handles ends the selection; a new long press starts
  a new one.
- **xterm's own selection.** The text is selected with xterm's `select` and
  `clearSelection`, never the browser's. Copy takes the text of the desktop's
  rows under the selection, so a line the phone wrapped is copied as one.
  A
  recognized press swallows its `touchend`: Chrome would otherwise make mouse
  events of the lift, and xterm's mousedown clears the selection and focuses
  its hidden text field. The browser's context menu, which Android shows on a
  long press, is stopped too, and the pane has `user-select: none` and
  `-webkit-touch-callout: none`.
- **Why output waits.** Agents redraw rows in place, so output drawn during a
  selection would change the text under the finger, or what Copy takes. From
  the long press until the selection ends the screen draws nothing: output,
  sizes, and clears wait in order (`src/phone/terminal-hold.ts`), and the bar
  says "Output waits while you select". A clear while waiting drops what
  waited before it and keeps the last size. When the selection ends, what
  waited is drawn. If more than 4 Mi characters wait, they are dropped
  instead and the screen follows the session again for one fresh snapshot.
  The pane does not move meanwhile; at the end it goes back to where the
  person had it and, when they were at the last lines, to the last lines.
- **Nothing is typed.** While text is selected the key row is `inert`, the
  field loses focus, and dictation stops, so nothing is typed or sent by
  words heard late. xterm's own text field gets no focus.
- **Copy.** Copy takes the selection and, on success, ends it and says
  "Copied" in the bar for a second. On a secure page the phone calls
  `navigator.clipboard.writeText` in the tap itself, with nothing awaited
  first. If the browser has none or refuses, it falls back to the older copy
  command over a hidden, read-only 16px field (`src/phone/clipboard.ts`),
  and gives focus back.
- **Over plain http.** The address Tailscale or the local network gives is
  usually not a secure page: `isSecureContext` is false and
  `navigator.clipboard` does not exist. The copy command still works inside a
  tap in Chrome, which headless Chrome showed. When it fails too, a sheet,
  "Copy by hand", shows the text in a read-only box, selected, in 16px, and
  says to press and hold it. Close ends the selection.

### Not checked on a real phone

Checked with real touches in headless Chrome only. Not tried on an iPhone or
an Android phone:

- Whether the long press, the handles, and their dragging feel right, and
  whether Safari's own text selection or magnifier appears under them.
- Whether the copy command works inside the tap in Safari over plain http,
  and whether `writeText` works in the home-screen app.
- Whether Android's context menu and long-press vibration behave as stopped
  and used here, and whether a handle is easy to take hold of at the edge of
  the screen.
- A very large amount of output while text is selected.

## Issue 812: tapping links

A tap on a web link in the Terminal screen opens it in a new tab.

- **What is a link.** What the desktop's terminal calls one: `watchWebLinks` in
  `src/mainview/terminal-web-links.ts` finds plain http and https URLs, also
  over wrapped rows, and links that programs mark (OSC 8), for both. The phone
  adds no pattern of its own. File paths are plain text until the phone can
  show a file (issue 822).
- **Finding it.** xterm finds links only under a mouse, so
  `src/phone/terminal-tap.ts` shows xterm the finger's point as a mouse that
  comes and goes, in events that do not bubble, and xterm answers with the
  address. With no link under the finger, the only one in sight within 6px
  counts; between two different links neither opens. The link is the one the finger
  went down on, so output that moves the text before the lift changes nothing.
- **What is a tap.** One finger, lifted within 450 ms and 10px of where it went
  down. A swipe, a long press (which selects), a second finger, a tap that ends
  a selection, and a touch within 100 ms of the person's own scroll, which
  stops a glide, open nothing. The lift is swallowed, so the field keeps its
  focus and nothing is typed.
  Only a finger opens a link: a mouse on the phone page does not.
- **Opening.** `openWebLink` opens it inside the touchend, with `noopener` and
  `noreferrer`, and only when `webLink` takes the address.
- **An address behind other text.** A program can mark any text as a link, and
  what it printed may come from anywhere. When the text is not the address
  itself, a sheet, "Open this address?", shows the address, with Open and
  Cancel. The desktop asks for Ctrl or Cmd instead. A marked address that wraps
  over rows gets the sheet too. A sheet takes the keyboard off the field.
- **Localhost is the desktop.** `localhost`, `*.localhost`, `127.x.x.x`,
  `0.0.0.0`, `[::1]`, and `[::]` in the desktop's terminal mean the desktop, and
  the phone would look on itself. Decision: neither a silent rewrite, which
  fails with no reason given when the server listens only to the desktop, as
  most development servers do, nor only a note. A sheet, "This address is on
  the desktop", shows the address, the same one under the host this page came
  from, and Open, and says that the server has to listen to other devices. A
  name under `localhost` gets the note alone, since its server would not know
  it by another name. On a page that is itself on this machine, as the demo is,
  the address opens as it is (`src/shared/desktop-address.ts`).

### Not checked on a real phone

Checked with real touches in headless Chrome only. Not tried on an iPhone or
an Android phone:

- Whether Safari lets a touchend open a tab, also from the home-screen app.
- Whether a link is easy to hit at the small text sizes.
- Whether Safari keeps a scroll that begins on a link: xterm draws that row
  again as the finger comes down.

## Turned sideways (issue 862)

The page works upright and sideways. Every screen keeps its one set of
elements and only the stylesheet lays it out anew, so turning the phone keeps
the screen and what was typed. The looks are in [design](design.md#phone).

- **One query.** `SIDEWAYS_QUERY` in `src/phone/sideways.ts` and the last
  block of `src/phone/styles.css` hold the same media query, and a test keeps
  them equal: wider than tall, at most 500px high, at least 560px wide. The
  last part keeps an upright phone out of it when its keyboard is up.
- **More columns.** Sideways the phone is wider, so lines are wrapped less
  (issue 1220). The desktop's terminal stays as it was: until issue 1220 the
  phone lent it columns here.
- **The last lines.** The Terminal screen shows what was printed last just over
  the keys (see [Issue 1191](#issue-1191-the-space-over-the-keys)), and keeps the
  last lines in view through a turn, the keyboard, and new output, unless the
  person scrolled up to read, and through a new text size (see
  [Issue 811](#issue-811-the-terminals-text-size)). While text is selected
  (issue 810) the pane stays still. The last lines end at the cursor's row or
  the last row with text, whichever is lower.
- **The keyboard.** With it open sideways, the Terminal's header hides, so
  the last lines and the keys stay in sight. Back and Stop are back when the
  keyboard closes; ^C in the key row sends what Stop does. Upright the header
  is one line instead (see
  [Issue 1490](#issue-1490-a-slim-header-with-the-keyboard-open)).
- **The place in a list.** Workspace, Settings, a worktree's tabs and views,
  File, Diff, Commit, and New worktree put the row that was at the top back there
  after a turn
  (`src/phone/use-keep-place.ts`). The Orchestration board keeps its first
  card, from top to bottom upright and from left to right sideways
  (`src/phone/use-card-place.ts`, issue 1093).

### Not checked on a real phone

Checked in headless Chrome only, with stand-in safe areas and a stand-in
keyboard. A person with an iPhone still has to check:

- That nothing is under the notch or the home bar, in Safari and in the
  home-screen app.
- That the page turns at all with the rotation lock off, in Safari and in the
  home-screen app. It has been seen not to, and the cause is not confirmed (see
  [Issue 1159](#issue-1159-an-iphone-that-does-not-turn)).
- The keyboard open sideways, with Safari's own bars on the screen.
- That turning keeps a pinch zoom.

## Issue 811: the terminal's text size

The Terminal header has an "Aa" button, 44px, between the title and Stop. It
opens a row under the header with Smaller, the size now ("12px"), Bigger, and
"Fit to width". Every control is at least 44px high and wide, and a tap on
them keeps the focus where it was. They work
with the session ended or the desktop gone: they only change how the page
draws. With the keyboard open "Aa" and the row are not shown, upright or
sideways (issue 1490); a pinch still changes the size.

- **Sizes.** 8 to 24 pixels in steps of 1, 12 by default (today's). Smaller is
  off at 8 and under, Bigger at 24. From a fit size with decimals, Bigger goes
  to the next whole number above and Smaller to the next below, within 8 to
  24; from a fit size under 8, Bigger goes to 8.
- **Fit to width** is a mode that stays on, not one shot. Nothing is wrapped
  in it: the desktop's rows show as they are (issue 1220). It picks the biggest
  size, up to 24, at which every column shows with nothing to scroll sideways,
  and may go below 8, however small. It fits again when the terminal's columns
  change and when the pane's width changes, as a turn does. Smaller and Bigger
  leave it; Fit while it is held does nothing. xterm rounds what it draws, so
  after setting the size the page measures the pane and corrects, a few rounds
  at most, and never from the ResizeObserver's own change (the observer fits
  again only when the width changed or the pane still scrolls sideways).
- **Kept on the phone** for every terminal, in localStorage under
  `timber-phone-terminal-text-size` ("fit" or the whole number), beside the sun
  button's theme and the dictation settings. It is a phone choice, not a
  desktop preference. What cannot be read, or is out of range, is 12px
  (`src/phone/text-size.ts`).
- **A pinch does it too** on the terminal (see
  [Issue 954](#issue-954-a-pinch-and-turning-on-a-real-phone)), with no switch
  since [Issue 1160](#issue-1160-a-swipe-through-the-history-and-a-pinch-with-no-switch).
  Everywhere else two fingers stay the phone's own page zoom, without limits: the
  page has no `maximum-scale` or `user-scalable`.
- **The text size never resizes the desktop's terminal.** It only changes how
  many columns lines are wrapped at (issue 1220). xterm is made at 12px and the
  kept choice applied in the same task, so nothing is painted at 12px. A font
  that loads late changes the cell, and xterm measures a cell only when its size
  changes: then the page sets the size away and back, measures again, and
  applies the choice.
- **The place.** A person who follows the last lines keeps them in view after
  a size change. One who scrolled up keeps about the same text on top: the line
  is kept by the desktop's row it shows, since a new size wraps the lines anew.
  The page's own scrolls here do not count as the person's.

## Issue 461: talking to agents by voice

Two ways to speak to an agent from the phone. The first needs nothing from
Timber and is the phone keyboard's own. The second is a microphone button on the Terminal
screen.

### The phone keyboard's own dictation

The keyboard's microphone key dictates into the terminal on any address, plain
http included. To the page the words are typing like any other, so they show at
the terminal's cursor and wait for Enter. A rewrite of them while the phone
listens is sent as Backspaces and the new text.

**Words typed twice (issue 1359).** A dictated sentence once reached an agent
twice, with no space between the copies. An iPhone's dictation writes with input
events and no composition
([WebKit 261764](https://bugs.webkit.org/show_bug.cgi?id=261764)), and rewrites
what it wrote by selecting it and inserting the new version over it. WebKit's
code can do that in one step, or in two: a replacement with no text leaves the
words selected, and a separate insert then follows. The page moved any
selection in the hidden field to the end as soon as it heard of it, so in two
steps, which may be how a phrase ends, the new version would go behind the old
one and be typed again. Now a
selection of what was typed is left alone (`strayed` in
`src/phone/typing-field.ts`); only a caret, or a selection that reaches into the
spaces nobody typed, goes back to the end.

Confirmed: the page did that, and the two steps replayed in Chrome type the
sentence twice without the change. Not confirmed: that an iPhone takes those two
steps, or that this is what happened that time. The sequence is taken from
documentation and WebKit's source, not recorded on a phone. A report from the
phone shows what it does (the hidden field's last changes, under
[report a problem](#issue-1188-report-a-problem)).

One case is left: a Return while the iPhone is still listening. The field starts
over, and a final version of the phrase inserted after that would be typed
again. It is not known whether an iPhone does it. The page does not drop words
that repeat, since saying the same words twice must type them twice.

- **iPhone.** Tap the terminal, then tap the microphone key on the keyboard. If
  there is no microphone key, turn on Settings, General, Keyboard, Enable
  Dictation.
- **Android with Gboard.** Tap the terminal, then tap the microphone on the
  keyboard's top row. If it is missing, open Gboard's settings and turn on
  Voice typing.

### The microphone button

On the Terminal screen a microphone button sits in the key row after File and
Enter. While it is busy it stays in sight at the row's edge as the keys scroll. What follows is how it works unless the phone is set to
dictate through the desktop ([issue 829](#issue-829-dictation-through-the-desktop)).
It dictates with the phone browser's own Web
Speech API (`SpeechRecognition`, or `webkitSpeechRecognition` where the browser
still names it that way). Nothing new crosses the bridge: no engine method, no
phone call, no desktop preference. The words are sent like typed text.

- **When it shows.** Only when the page is a secure context (the HTTPS address
  from "The HTTPS address through Tailscale", or localhost) and the browser has
  a recognizer. Otherwise it is not drawn at all, not drawn off. Browsers give
  the microphone and speech recognition only to a secure context, so over plain
  http there is no button. A browser with no recognizer, such as Firefox on
  Android, shows none. The dev demo on localhost is a secure context and shows
  it where the browser has a recognizer.
- **Who hears the audio.** The phone browser's speech service does: Apple's on
  iPhone, Google's in Chrome on Android. The Timber desktop never hears it, and
  nothing of the audio crosses the bridge. The language is the phone's
  (`navigator.language`).
- **Listening.** A tap starts listening. The call that starts the recognizer is
  made inside the tap with nothing awaited before it, because iPhone needs
  that; the one exception is under "One recognition at a time". The recognizer
  is continuous and gives interim results. Starting to listen lets Ctrl and Alt
  go. The button is drawn filled red (the theme's error color, its icon in the
  surface color, at least 3:1 on it in both themes).
- **Starting and listening.** Until the microphone is heard (the recognizer's
  `audiostart`, or its first words), the button's label is "Starting the
  microphone. Tap to stop" and the line over the keys says "Starting the
  microphone." Then the label is "Recording. Tap to stop" (it is "Dictate" when
  idle) and the line says "Listening. Stops after 2 seconds of quiet, or tap
  the microphone." The number is the setting. A microphone not heard in 8
  seconds is told: "The microphone did not start. Tap to try again."
- **The words.** They show in a line over the keys while you talk, and are typed
  at the terminal's cursor once, when listening ends. On every result they are
  built again from all the transcripts of that recognition, final and interim, in
  order, never added to as deltas. A control character in the words, a newline
  included, becomes a space, and Ctrl never turns them into a control byte
  (`src/phone/dictation.ts`). They wait at the cursor for Enter: no pause sends them.
- **The quiet time.** A timer starts when the microphone is first heard, and
  again at every result. Before the first word it waits 8 seconds, or the quiet
  time when that is longer. When it runs out, listening ends as with a second
  tap, and when no word was heard the line says "No words were heard. Try
  again, closer to the phone."
- **Stopping.** Tapping the microphone again aborts listening, stops the timer,
  and types the words with no Enter; everything is let go before the abort,
  so a recognizer whose `abort()` throws cannot leave the button on. Clear
  stops listening too, and drops the words. Enter while listening ends it, types
  the words, and sends one carriage return. Typing by hand while listening ends it:
  the words go in, and then the letters. After a Backspace the words go last.
  A key of the key row ends it too, and goes after the words; Stop and ^C send their
  interrupt before the words. The keys turning off, leaving the screen, or
  putting the page away (locking the phone, or another app) aborts, and the
  words are kept as above. A
  result that arrives when the page is not listening is dropped. Stopping always
  uses `abort()`.
- **When the recognizer ends by itself.** Browsers end a recognition after a
  while of silence, or early. While the timer still runs, the page starts a new
  recognition after the words so far, so a person can go on talking, and says
  it is starting until that one is heard. The end does not restart the timer.
  When it cannot go on, listening ends and says why, with the words kept: the
  new one was refused or never heard, or the last was heard for under 300 ms
  with no word, since another would only end again.
- **Problems.** A small line over the keys, in the `error` color, and the
  button goes back to idle. "The microphone is blocked for Timber in this
  phone's settings." (not allowed), "This phone has no microphone Timber can
  use." (no microphone), "Dictation needs the internet on this phone." (the
  speech service is reached over the network), and "Dictation stopped. Try
  again." for anything else, including a start the browser refuses at once.
  The recognizer's "no-speech" and "aborted" have no words of their own: the
  button goes to starting, and what the end then comes to is told as above.
  Starting again clears the line.
- **One recognition at a time** ([issue 1358](https://github.com/Coding-M8s/timber-app/issues/1358),
  `src/phone/recognizer-turns.ts`). A new recognition starts only once the last
  has ended. WebKit's own source shows why: one started while the last has not
  ended is marked inactive by the last one's end, and then ignores `abort()` and
  never ends. A tap that comes before the end shows "Starting the microphone."
  and starts when the end comes, outside the tap. A phone that never says the
  last one ended is waited for 1.5 seconds. That limit is a fallback and not a
  cure: the recognition begun after it may itself never end, and the one after
  it is clean. This is kept for the page, so leaving the Terminal screen and
  opening it again waits too.

### The phone's settings

One setting, kept on the phone and not on the desktop, as the sun button's
theme is: it is not a desktop preference and is not in the desktop's
Settings. It is JSON in localStorage under `timber-phone-dictation`, through
the platform (`platform.dictation.settings`).

- `quietSeconds`: 2 by default, from 0.5 to 10, kept to five decimal places (1,
  1.5, 3.775 and 2.12345 are all valid).

A value that cannot be read or is out of range is the default. A phone may still
hold `whenQuiet` from the time when a pause could send the words; it is ignored.
The setting shows in the phone's Settings screen, under "Notify this phone", and
only where the button would show. "Pause before listening stops"
has a slider from 0.5 to 10 in steps of a quarter second, which saves at once,
and a box with "seconds" next to it. The box saves when it loses focus or on
Enter: a number in range is kept and shown as kept, a number out of range
becomes 0.5 or 10, and text that is not a number goes back to the saved value.
A comma works as the decimal point.
The Terminal screen reads the settings when listening starts.

### Not checked on a real phone

None of this has been tried on a real phone. Not known yet:

- Whether the iPhone home-screen app offers the recognizer and then refuses to
  start it.
- Whether iPhone honors continuous listening or ends early. The page then
  listens again, and says why when it cannot.
- Whether Enter during keyboard dictation brings words back on iPhone.
- The keyboard dictation steps above on either phone, and Gboard's.
- How an iPhone's dictation writes into the hidden field, and whether words are
  still typed twice (issue 1359).
- Whether Chrome on Android, listening continuously, repeats words it already
  gave in later results. The page joins every result, so repeats would show
  twice.
- Whether a recognition started again after an end is refused.
- Why the microphone stopped working after two uses
  ([issue 1358](https://github.com/Coding-M8s/timber-app/issues/1358)): the
  WebKit fault above was read in its source and never seen on a phone. A
  problem report's "Dictation" lines would show it: "start waits for the last
  end" and "no end from the last recognition".
- Whether a start that waited, and so is outside the tap, is allowed.
- Whether the iPhone says `audiostart`. Where it did not, the button would say
  it is starting until the first words.

## Issue 829: dictation through the desktop

A phone's own speech recognition differs from phone to phone, and some
browsers have none. With the phone's switch "Dictate through the desktop" on,
the same microphone button records, and the desktop's speech to text
([how it works](architecture.md#speech-to-text)) turns the recording into
words. The audio goes only to the paired desktop, encrypted like everything
else on the bridge. It is held in memory there, never written to a file or
logged, and gone once the words are answered.

- **Turning it on.** On the desktop, turn on Speech to text in Settings,
  Speech, and download its model. On the phone, turn on "Dictate through the
  desktop" under the dictation rows of Settings. It is off at first, and
  then the button works as issue 461 says. The switch is kept on the phone,
  in `timber-phone-dictation`, as `throughDesktop`, only while it is on.
- **When it shows.** The switch and the button need a secure context, so they
  work over the Tailscale HTTPS address and are not drawn over plain http,
  where browsers block the microphone. They need no recognizer: in a browser
  without one, the switch shows alone and turning it on brings the button.
- **When the desktop cannot.** A tap says why over the keys, such as "Speech
  to text is off on the desktop. Turn it on there in Settings, Speech." The
  microphone is not opened then. The page asks the desktop when the Terminal
  screen opens and at each tap; where the last answer was that it can, the
  microphone opens without waiting. A microphone asked for and not open in 30
  seconds is told: "The microphone did not start. Tap to try again."
- **Recording.** The line over the keys and the red button are those of issue
  461. The page records samples with an `AudioWorklet`
  (`src/phone/recorder.ts`), since browsers disagree about recording files.
  No words show while you speak: the engine reads a whole clip.
- **The quiet time.** The page hears the pause from how loud the samples are
  (`src/phone/quiet.ts`): a voice is three times as loud as the quietest
  moment of the last three seconds, and never below a fixed level. After the
  phone's quiet time without a voice, recording stops and the clip goes to
  the desktop. The words are then typed at the terminal's cursor, where they wait
  for Enter. When no voice was heard for 8 seconds (or the quiet time, when
  longer), the clip is still read in case the voice was low. Recording also stops
  at 60 seconds, the longest clip, and the line says so.
- **Tapping the microphone again** stops recording; the words are
  typed with no Enter. A tap while the desktop works cancels.
- **Enter while recording** ends it, waits for the words, and sends them
  with one carriage return. If no words come because something failed, nothing is sent
  and the line says why.
- **Typing, a key of the row, Stop, selecting text, putting the page away, and a
  call that takes the microphone** end recording. The words are still typed and are not sent, not even
  when Enter was waiting for them. Clear, leaving the screen, and a lost
  connection forget the recording, and the desktop stops working on it.
- **The bridge.** `speechStatus` is the window's own read. `startClip`,
  `clipPart`, `finishClip`, and `dropClip` (`src/shared/phone/clips.ts`) carry
  a clip in parts of 32 KB, as files go. The desktop keeps one a connection
  (`src/bun/phone-clips.ts`) and refuses one longer than a minute. It needs no
  phone permission: the desktop's own switch decides, and a paired phone can
  type the same words anyway. The desktop reads one clip at a time, so a
  second phone is told to try again.
- **The clip** is made on the phone, 16 kHz samples whatever the microphone's
  rate (`src/phone/clip.ts`). The rules of the button are in
  `src/phone/desktop-dictation.ts`, without a page.

### Not checked on a real phone

- Recording on an iPhone or an Android phone, in the browser or the
  home-screen app, and over the Tailscale HTTPS address.
- Whether the pause is heard with a real voice in a real room. The levels in
  `src/phone/quiet.ts` are a first guess.
- Whether words that land while a phone keyboard is in the middle of a word
  disturb it.

## Issue 866: photos and files

On the Terminal screen a paperclip button sits at the start of the key row.
What it opens depends on the phone.

On an iPhone or iPad it opens the phone's own menu, with no sheet before it
(issue 1494): the menu of a file input for any file, several at once, which
offers the photo library, the camera, and Choose Files. So each choice is
asked for once. A video can be picked or taken there too, and goes like any
other file, up to the size limit. The menu was not tried on a real iPhone with
this change.

On any other phone it opens a sheet with three choices. Each is its own file
input on the page:

- **Take photo.** The rear camera (`capture="environment"`), for one new
  photo.
- **Photo library.** Images from the library, several at once.
- **Files.** Files of any kind, several at once.

Each file joins a tray over the keys, one row per file. A row shows a
thumbnail when the browser can draw the file, else a page icon, then the
name, then what the file is doing: "Waiting" (or "Waiting for the
connection" while the phone is not connected), "Preparing…",
"Uploading 40%", "Ready", or the reason it failed or was refused. Remove drops
the file. Retry starts a failed file again. A message carries at most 10
files. A pick past that adds the first ones that fit and says how many.

The page sends the files one at a time, in the order they were picked, while
typing goes on. A file that is ready goes into the prompt by itself and leaves the
tray, with nothing sent until Enter (see
[Pictures and files](#pictures-and-files)). The paperclip ends
dictation and types its words.

### Photos and HEIC

- A file whose first bytes say it is a HEIC or HEIF photo (what an iPhone
  saves by default) is drawn again as a JPEG on the phone before it is sent.
  The check reads the bytes, not the name or the type, since a phone may name
  a file anything. The JPEG keeps the photo's orientation. Its longest side is
  at most 4096 pixels, and a larger photo is scaled down to that. Its name
  takes `.jpg` in place of the photo's extension.
- Any other file goes as it is: a JPEG, a PNG, or any other type.
- A browser that cannot open a HEIC shows: "This browser cannot open HEIC
  photos. Attach it as a JPEG, or open Timber in Safari on an iPhone." A
  browser that opens it but cannot make the JPEG shows: "This phone could not
  turn the photo into a JPEG. Try a smaller photo, or share it as a JPEG and
  attach that."
- **Location data.** A file goes with whatever it holds, so a photo's location
  data reaches the agent unless the photo was converted. A converted HEIC is
  drawn again without it.

### Sending the files

The page makes four calls: `startUpload` (the name and size), `uploadPart`
(one part), `dropUpload` (cancel or remove), and `sendUploads` (the files
to type). They are listed under "What a phone may call".

- **Parts of 32 KiB.** A message is at most 64 KiB. A part's bytes are base64
  twice, once in the JSON and once in the sealed frame, so 32 KiB of file
  makes about 58 KB on the wire. Two parts may be unanswered at once, so a
  typed message is never queued behind more than two parts.
- **Size.** A file may be up to 25 MB. An empty file is refused.
- **Names.** A name with a slash or a backslash, a control character, "." or
  "..", or more than 255 characters is refused. Refused files are not sent.
  The tray says why, and only Remove clears them.

The page asks for the files with no text and `enter: false`. What Enter does while
a file is on its way is under [Pictures and files](#pictures-and-files).

### How the text reaches the session

`sendUploads` can also carry a text and the Enter, as pages from before issue 1157
asked it to. This page sends neither.

- **An agent** gets each path as a bracketed paste of its own, with a space
  after it. Then the text goes as one bracketed paste when it is not blank,
  and Enter follows 100 ms later. Codex opens a photo only when its path is
  pasted alone, so each path has its own paste, and the text comes after them.
  Claude Code may number several photos in another order than they were
  attached.
- **Any other session** (a shell, and an agent a person started by hand in a
  shell) gets one line: the text, then the paths, separated by spaces, then
  Enter. A text with a line break goes to such a session only when the program
  in it has turned on bracketed paste.
- **Paths are quoted** for a POSIX shell when they need it, in single quotes.
- **A session that cannot take the text** gets nothing typed. That is a
  session that has ended, one still starting, or an agent that has not turned
  on bracketed paste. The desktop refuses with its reason, and the tray shows
  it.

### Lost connections and failed sends

- A file cut off by a lost connection starts again from its first byte once,
  by itself, after the phone connects again. A second cut, or an error the
  desktop gives, shows the words and Retry. Retry starts the file again with a
  fresh count of automatic restarts.
- Files that were waiting start when the connection comes back, one at a time.
- A file whose answer was lost may be in the prompt already. It leaves the tray,
  the page says to look, and it is never typed again by itself.

### Where the files are saved

- The desktop saves each file under `phone-uploads/`, a folder beside the
  settings file and outside every worktree. A file waits in `pending/` while
  it comes and until it is sent, and is moved to `sent/` when its path is
  typed. Each file has its own folder under the one it is in, and keeps its
  saved name there.
- The folders are 0700 and the files 0600. Windows has no such modes: there
  the profile folder's own permissions keep other people out. Files are opened so nothing is
  overwritten, and nothing follows a link.
- A saved name keeps the last extension when it is 1 to 10 letters or digits.
  The rest keeps letters, digits, dots, dashes, and underscores, up to 80
  characters, with no leading dot or dash. If nothing is left, the name is
  `file`, so `照片.jpg` is saved as `file.jpg`.
- The phone never learns a path. A path reaches the agent only as typed text.

### Cleaning up

- A file is dropped from the desktop when Remove is pressed on it, when the
  Terminal screen is left, when its socket closes before it is whole, when the
  phone is revoked (every file of it not sent), and when the app starts (all
  of `pending/` is wiped). Leaving the screen asks the desktop to drop each
  file the page holds. That call reaches the desktop only while the phone is
  connected, and a page that is closed or loaded again makes none, so a whole
  file left behind so stays until revoke, the app's start, the limit below, or
  the daily sweep once it is a day old.
- When the bridge stops, the files that are not whole are dropped.
- A phone may have at most 20 files on the desktop that were not sent. The
  oldest goes when another starts.
- A sent file stays 7 days from the day it was sent. The sweep runs at the
  start of the app and every 24 hours after that.
- Uninstall's forget settings deletes `phone-uploads/` as well.

Whether a part follows the last one, whether a file is whole, and using files
up when they are sent are the ledger's rules (`src/shared/phone/upload-ledger.ts`,
tested in `tests/phone-upload-ledger.test.ts`), which the demo counts by too.

### Refused names and revoked phones

- The page and the desktop check the same rules for name and size. A refused
  file never crosses the bridge.
- A phone's file calls are answered only on the socket the phone is connected
  on, and only while the phone is still paired. After Revoke, its calls are
  refused with "This phone is not connected. Connect again to attach files.",
  and its files are dropped.

### Fixed limits

These have no setting, in the app or in setup:

- 10 files a message.
- 25 MB a file.
- 32 KiB a part, with 2 parts unanswered at once.
- 8,192 characters of text a send.
- 20 unsent files a phone, on the desktop.
- 7 days for a sent file, and 1 day for a whole file not sent.
- 4096 pixels on the longest side of a converted photo.
- One automatic restart after a lost connection.

### Not checked on a real phone

None of this has been tried on a real phone. Not known yet:

- All three choices on an iPhone and on an Android phone.
- What Apple's menu for the paperclip offers (issue 1494), and whether closing
  it tells the page. If it does not, the first Return after it waits, and a
  second press sends it.
- Whether an iPhone hands over a HEIC from that menu or a JPEG it made itself.
  The page reads the bytes and converts a HEIC either way.
- Whether Safari decodes a real HEIC, and what JPEG it makes.
- Whether the phone reloads the page while the camera is open. If it does, the
  tray is empty when the photo comes back.
- Whether coming back from the camera or the picker makes the page check its
  connection. On a very slow uplink (under about 40 KB a second) that check
  waits behind the parts of a file, may give up after 3 seconds, and then cuts
  the file, which starts over.
- That an agent may ask before it reads a file outside the worktree that is
  not a photo.

## The home-screen app (issue 459)

The page has a web app manifest (`src/phone/public/manifest.webmanifest`),
icons made by `bun run icons` from the logo (192 and 512 pixels, a maskable
512 with the logo in the middle 60%, and a 180 pixel `apple-touch-icon`, the
last two on Timber Dark's background so no phone paints them black), and
the Apple web app tags in `src/phone/index.html`. There is one service
worker, `sw.js`, for notifications only (issue 460): it has no fetch
handler and caches no page. The page still needs the desktop anyway.

- **iPhone.** Safari, Share, Add to Home Screen gives a Timber icon that
  opens full screen, over the Wi-Fi address or the HTTPS one.
- **Android.** Chrome installs a real app, full screen, only from a secure
  page. Over the HTTPS address, Add to Home Screen (or Install app) gives a
  full-screen Timber icon. Over plain http on the Wi-Fi it makes a shortcut
  that opens a Chrome tab with the address bar.
- **Its own storage.** On an iPhone a home-screen app keeps its own storage,
  apart from the browser's, so a pairing made in Safari is not in the app.
  The paired page gives it one (below). On Android the installed app shares
  Chrome's storage, and so its pairing.

### An app added from a paired page (issue 860)

On an iPhone or iPad, a paired tab asks the desktop for a handover code
(`newAppCode`, over the encrypted session): a device id and a 32-byte token
for the app. The page puts them in its manifest's `start_url`, as
`<origin>/#app=<payload>` with the fields of a pairing link, and the manifest
is a `data:` address, so the code is in no request. Workspace then says "To
open Timber like an app, tap Share, then Add to Home Screen. It opens already
paired." until Close is pressed.

- **The app pairs by itself.** On an iPhone, with nothing saved, it takes the
  code from its address, makes keys of its own, and pairs with no Confirm: the
  desktop's key came from the paired page, not from the network. In a tab the same
  address shows Confirm first. The icon keeps this address for good, so a
  paired app finds the spent code there each time, drops it, and connects.
- **Its own row.** It shows as "iPhone app" or "iPad app" in Paired phones,
  beside "iPhone" or "iPad" for the browser, with "added from" and the name of
  the phone that added it. Revoking one leaves the other.
- **Who can add an app.** A paired browser tab, paired by the desktop's code,
  can add apps. An app cannot add more: the desktop refuses `newAppCode` from
  a phone a handover code made, and an app on the home screen never asks for
  one. The desktop keeps which phone added each app in `phone.json`. Revoking
  the phone does not revoke the apps already added from it, so revoke their
  rows too.
- **The code** works once and for 10 minutes, lives in memory only, and is
  void once the phone that asked for it is revoked or Timber restarts. A phone
  has at most four unused ones. It does not touch the QR code on offer.
- **One load more after pairing.** WebKit reads a page's manifest as soon as
  it is linked, and once per page (`DocumentLoader::loadApplicationManifest`).
  So the page links its manifest from a script: an unpaired page the plain
  one, a paired tab only the one with the code, and a tab that just paired
  loads again for it. After 10 minutes the hint asks to load the page again.

### Pairing inside the app

An app added from a page that is not paired, or too late for its code, has no
camera link to scan. It opens on Welcome, where Connect asks the computer
(see [asking to be allowed](#asking-to-be-allowed-issue-1224)): press Connect
a phone on the desktop, tap Connect in the app, check the digits match, and
press Allow. A link pasted into the app's field works too.

Setting up a phone is described on the short page,
[phone setup](phone-setup.md). Whether an app added from a paired Safari tab
opens already paired has not been checked on a real iPhone for issue 1224.

## The HTTPS address through Tailscale

From our research, a private network that gives each computer a name with a
real certificate is the cheapest way to reach the desktop from anywhere and
to make the page a secure context, with no server of ours and no
certificate made by Timber. Tailscale's free personal plan does this.
Timber uses it when it is there and never needs it: the Wi-Fi address keeps
working over plain http, as before.

How it works: while the bridge runs, Timber asks `tailscale status --json`
in the background. When this computer is on a tailnet with MagicDNS and
HTTPS certificates on, Timber runs `tailscale cert` for the computer's name
(such as `desk.tail1234.ts.net`), which gets a Let's Encrypt certificate
through Tailscale, and starts a second listener with it on the computer's
Tailscale address, port 7420. Settings, Phone then shows
`https://desk.tail1234.ts.net:7420` beside the Wi-Fi address. Connect a
phone's code at the top stays the Wi-Fi one, so a phone without Tailscale can
always use it, and "Use it away from home (optional)" shows the code of the
HTTPS address. That section checks each step when it is opened or "Check
again" is pressed: Tailscale installed, signed in, certificates on, Timber's
HTTPS address up, and a phone of the tailnet online. It learns only yes or no
from `tailscale status --json`, and runs no command that changes anything;
`sudo tailscale up` is shown with Copy. The HTTPS address is a second address:
a phone paired over Wi-Fi pairs again there, gets a second row in Paired
phones, and an iPhone app is added again. Timber asks for the
certificate again once a day, and Tailscale renews it before it runs out.
Until the HTTPS address is up, Timber asks Tailscale again every minute, so
one that connects after Timber starts is found. If Tailscale stays off for
three checks in a row, the HTTPS address is dropped.

The certificate and its key are kept in `phone-tls/` beside `phone.json`
(folder 0700, files 0600), never logged, and deleted by uninstall's forget
settings. If Tailscale is on but cannot give a certificate, Settings, Phone
says why in a note, and the Wi-Fi address still works.

### On the desktop

1. Install Tailscale and sign in. On Linux, `sudo systemctl enable --now
   tailscaled`, then `sudo tailscale up` and open the login link. If `up`
   says changing settings requires mentioning all non-default flags, run
   the command it prints instead (such as `tailscale up --accept-dns=false`).
2. When the login page asks for a tailnet, pick your personal one, on the
   desktop and on each phone. "Create" next to an organization makes a
   second tailnet, and devices on different tailnets cannot reach each
   other.
3. Optional: rename the machine in the admin console's Machines page before
   the next step. The certificate's name is public (see below), and a
   random hostname becomes the address otherwise.
4. In the Tailscale admin console, under DNS, turn on MagicDNS and HTTPS
   Certificates.
5. On Linux, let your user ask for certificates once:
   `sudo tailscale set --operator=$USER`.
6. In Connect a phone, open "Use it away from home" and press Check again.
   After a moment, the HTTPS address shows. The first certificate can take up
   to a minute.

Do not set `TIMBER_PHONE_HOST` to the Tailscale address: plain http would
take port 7420 there, and the HTTPS listener could not start.

On macOS, Timber runs `tailscale` from the path, or else the app's own
`/Applications/Tailscale.app/Contents/MacOS/Tailscale`. This was not tried
on macOS or Windows.

### On each phone

1. Install Tailscale from the App Store or Google Play, sign in to the same
   tailnet, and leave it on.
2. Scan the code under "Use it away from home". It opens the HTTPS address.
3. iPhone: press Pair, then Share, Add to Home Screen. Android: press Pair in
   Chrome, then Install app (or Add to Home Screen). Chrome's installed app
   shares Chrome's storage, so it opens paired.

The phone then reaches the desktop from anywhere while both are on the
tailnet.

### What it changes

- The page is a secure context, and nobody on the Wi-Fi can swap it.
- Every device on the tailnet can reach port 7420 on the desktop. It still
  has to pair, as on the Wi-Fi.
- A public certificate names the computer: its Tailscale name is in the
  public certificate logs, as for every Let's Encrypt certificate.
- The messages inside are the same encrypted session as on the Wi-Fi.

## The phone's Settings screen (issue 808)

The phone's own settings, which the Workspace screen no longer holds: the
notification row, the dictation rows, and Disconnect took half of Workspace.
Notifications are turned on only here.
A gear button in Workspace's header, beside the sun button, opens it (in the
demo too); Back returns to Workspace. Other screens open it over themselves (see
[Issue 1192](#issue-1192-settings-from-every-screen-and-a-settings-key)). It holds, in order:

- "Notify this phone", always except in the demo: the switch where notifications
  can work, else the reason and the steps. While the desktop
  has not answered, the switch cannot be tapped and says "Waiting for the
  desktop to say whether it is on."
- "Worktree colors" (issue 912): Full color or Left edge only, kept on the phone.
- "Settings on every screen" (issue 1192), on at first, kept on the phone.
- "Rearrange the key row" (issue 1158), on at first, and while it is on the Terminal's
  keys as a list. See [Issue 1158](#issue-1158-arranging-the-key-row).
- "Answer buttons" (issue 1163), on at first, kept on the phone. See
  [Issue 1163](#issue-1163-answering-an-agents-question).
- "Tap to move the cursor" (issue 1161), and "Keep what you type while not connected"
  (issue 1165), each on at first.
- The dictation settings (issue 461), only where dictation is available, with
  "Dictate through the desktop" (issue 829) where the page can record.
- "If the screen does not turn" (issue 1159), on an iPhone or iPad only: what to do. See
  [Issue 1159](#issue-1159-an-iphone-that-does-not-turn).
- "Report a problem" (issue 1188), with Report, and the switch "Report button on
  every screen". See [Issue 1188](#issue-1188-report-a-problem).
- "Disconnect this phone from the desktop" ("Leave the demo" in the demo),
  with Disconnect, which forgets the desktop and goes to Welcome, or leaves
  the demo.

Workspace has no notification row and no footer: its list runs to the bottom
of the screen and ends clear of the home indicator (`--safe-bottom`).

Above all of these is "Orchestration" (issue 1093), in the demo too: see
[Orchestration](#issue-1093-the-orchestration-row-and-board).

## Issue 912: the Workspace list's full colors, and changing them

On the desktop a worktree's row is tinted in its tag's color, and a
repository's or group's header can have a color. The phone's list drew only
the 3px stripe of a tag, and no header color. Now it draws what the desktop
draws, from the desktop's own helpers (`tagStyle`, `headerColor`,
`tagMenuItems`, `colorMenuItem`, `describeTag`, `describeTagsProblem`, and the
color picker; none is copied into `src/phone`).

### The setting

"Worktree colors" on the Settings screen has two choices: **Full color**, the
default, and **Left edge only**. It is kept on the phone in `localStorage`
(`timber-phone-worktree-colors`, through `PhonePlatform.worktreeColors`, read
by `readWorktreeColors` in `src/shared/worktree-colors.ts`: any value that is
not a choice is Full color), changes the list at once, and is never sent to the
desktop or to another phone. Disconnect does not forget it, as it does not
forget the theme, and the demo keeps it too. The list's scroller has
`data-colors="full"` or `"edge"`, and the stylesheet does the rest.

### What is drawn

A row and a colored header get `style={tagStyle(color, theme)}`: the color as
`--tag` and, for a custom color, its own `--tag-tint`, worked out for the theme
that shows (`appearanceTheme`, which follows the phone's light or dark
setting). A theme's five colors take the tint from the theme's stylesheet. In
Full color the tint is `color-mix(in srgb, var(--tag) var(--tag-tint, 16%),
transparent)`, as the desktop's, laid over `--surface`, the ground the phone's
rows are drawn on, and the row's own button is transparent over it. It is laid
over `--surface` and not over `bgApp` because the tint strength is chosen so
words stay readable on `bgApp`, and over the light theme's white surface they
are, with room. `tests/phone-appearance.test.ts` measures every word and status
color on every tag color's tint and on custom colors' tints over the surface,
in both themes, at 4.5:1. A colored header has the same tint and a 3px bar at
its left edge (beside the notch turned sideways). Left edge only draws the
stripe of a row and the bar of a header, and no tint; a header's bar is how a
color picked in that mode shows. A header with no color is as it was.

Color is never the only sign. A row's button is read out as "feat-login
Worktree, Tag: Review" (`describeTag`), and a group's name button says its
color in words. A repository's name button is described by "Color: Color 3."
when its header has one, and the sheet says "Color: Color 2 now.".

### Changing a tag or a color

The ⋯ button of a row, a repository's header, or a group's header opens a sheet
(issue 1496), and so does a **press and hold** on the row or header, a
shortcut. A tap does something else on these (a tap on a row opens the worktree,
a tap on a repository's name folds it), so the press is a finger held still for
500 ms, within 10px, and let go (`src/phone/press.ts`,
`src/phone/press-touch.ts`), since a finger that moves after the hold drags the
thing (issue 913, above), or the `contextmenu` event with no finger down, which a
mouse's right button, the keyboard's menu key, and TalkBack send. One set of
listeners on the list's scroller finds the part pressed from the `data-press`
attributes its rows and headers carry (`pressTarget`), so rows hold no state. A
press on a button in a row (an agent's mark, the pull request, Push, Fetch, +)
or on a link opens the sheet of its row or header while the finger is still down,
since it cannot drag, and the click that the
release makes is swallowed, once, so nothing else runs: not the button, not the
worktree opening, not a chip of the sheet. A click from the keyboard
(`detail` 0) is let through. A scroll, a finger that moves, or a second finger
ends the wait, and the rest of a held touch does not pull the
list to refresh. A group's name is a button as well, and a tap on it opens its sheet,
since a press and hold on a name is hard to find.

The sheet (`src/phone/screens/ColorSheet.tsx`, a bottom sheet that the phone's
back gesture closes, with a tap on the backdrop or Close) offers, before the
moves of issue 913:

- On a worktree, "Tag of <name>": a 44px chip for each saved tag, with its
  color and its name, the current one pressed (`tagMenuItems`). A choice calls
  `setWorktreeTag`.
- On a header, "Color of <name>": Color 1 to 5, Custom..., and No color
  (`colorMenuItem`). Custom... shows the desktop's `ColorPicker`, with the
  notes on how the color shows in the built-in themes, and Save. A choice
  calls `setHeaderColor`.

A choice saves at once and closes the sheet. The list is not changed by the
page: the desktop's `sidebarChanged` event draws it, so a change from the
desktop shows the same way (see [What updates by itself](#what-updates-by-itself-issue-867)),
and the sheet follows the list while it is open. A refusal or a failure stays in
the sheet in the words of `describeTagsProblem`. While the phone is not
connected the choices are off and the sheet says why. A choice waits 15 seconds
(its `waitMs` in `PHONE_METHODS`), not as long as a commit, since the sheet stays open while it waits. When its worktree,
repository, or group leaves the list, the sheet closes.

### The call `setHeaderColor`

The allowlist gains `setHeaderColor`, a write, which carries one record:
`{ target, color }`. `readHeaderColorParams`
(`src/shared/phone/action-params.ts`) takes exactly that: a `target` that is
exactly `{ kind: "repository", path }` or `{ kind: "group", id }`, with
the path or id not empty and not too long, and a `color` that is one of the five
theme colors, a custom `#rrggbb` in lowercase, or `null` for none. Any other
key or shape is refused before the handler runs, and a revoked phone is
refused every call, as for every other. The handler
is the window's own (`src/bun/engine-core.ts`): the store answers `unknown` for
a repository that is not in the app's list, and for a group id it does not
have. The store is the window's own
(`src/bun/sidebar-tags.ts`).

### The demo

The demo's mock engine starts from the browser build's sample tags, a colored
header (timber), and a colored group (Clients), so the demo shows the list in
color and a change in the sheet shows at once.

### Not checked on a real phone

The press and hold, the context menu, the swallowed click, and the pull that
must not start are checked in headless Chrome with real touch events
(`tests/phone-color-sheet-browser.test.ts`) and have not been tried on an iPhone or
an Android phone. Android's own long press fires `contextmenu` and cancels the
touch; iOS Safari does neither, and its text selection and callout are turned
off on the list's rows and headers (`user-select`, `-webkit-touch-callout`).
The back gesture is checked in Chrome on a sheet opened by a tap. A sheet opened
by a hold on a button inside a row adds its history entry while the finger is
still down, and a browser may skip an entry added without a tap, so there a back
gesture may leave the page. VoiceOver and TalkBack have not been tried either.

## Issue 807: the actions moved out of the tabs

The Worktree screen has four tabs: Sessions, Changes, Files, and Pull request.
(More, after them, came with [issue 916](#issue-916-chops-and-the-other-views).)
The Actions tab of issue 455 is gone, and each action lives where it fits what
it does:

- **Start a session is Sessions.** Since issue 950 the Sessions tab's plus
  opens the start sheet, which replaced the "Start a session" rows that ended
  the tab (see "Issue 950" below). A session started there opens on the
  Terminal screen.
- **Change the branch is Branch.** The Worktree header, before the connection
  status, and the Terminal header, after Stop, have a Branch button, the branch
  icon with the word "Branch" under it (issue 1496). It opens
  the Branch sheet, a bottom sheet with "Rebase…", "Merge in <base>…" (issue
  1629), "New branch from this one…" (issue 820, which goes to the New worktree
  screen), and "Open pull request…". Choosing another row replaces the Branch sheet with that action's own
  sheet; Cancel there closes everything. A tap on the Branch sheet's dimmed
  backdrop closes it; the other sheets do not close that way. The Commit, Diff,
  and File screens have no Branch button. Opening the sheet takes the keyboard
  away, so it never lies over the buttons.
- **New worktree is the repository's +.** There is no "New worktree…" row in a
  worktree any more.

The Worktree screen owns the Branch sheet's state once and draws it over the
Worktree screen and the Terminal screen alike (`useBranchSheet` and
`BranchSheet` in `src/phone/screens/BranchSheet.tsx`), never inside a header,
so it is still there if the session under it is closed. A
session started from a sheet closes the sheet and opens on the Terminal screen.
The "Open a shell" of a conflict of Rebase or Merge in does too; when no shell
opens, the sheet stays with its outcome and says "No shell opened: <message>" in it, and
the button cannot start two shells at once.

The phone's back gesture closes a sheet instead of leaving the page
(`useBackCloses` in `src/phone/use-back-closes.ts`). While a sheet is shown the
hook keeps one extra history entry, so the gesture fires `popstate`; the Branch
sheet and the sheet chosen from it share one entry, and the Run setup sheet has
its own. While an action runs in a sheet, back is refused (Cancel is off too)
and the entry is pushed again. That entry comes without a tap, so a browser may
skip it, and a second back gesture while an action runs may still leave the page
while the action goes on at the desktop; this was not checked on a phone. A
`popstate` with a `#` in the address, from a pairing link opened in the same
tab, is no back gesture: it is noted and nothing is pushed over it. Run in a
sheet ignores a press in the first 400ms after the sheet drew (`runTooSoon` in
`src/phone/run-guard.ts`), so the second tap of a double tap on a row that a
sheet replaced cannot run it. A sheet closed any other way takes its entry off
with `history.back()`, so history does not grow, and a sheet opened right after
waits for that to finish before it pushes its own.

Done joins the Branch sheet and Discard joins Changes with issue 458 (below).

The tests are `tests/phone-actions-browser.test.ts` (the tabs, the rows, the
Branch button on both headers, the back gesture, and the button's fit at 390 and
320px wide), `tests/phone-action-plan.test.ts` (`startRows` and `branchSheetRows`),
and `tests/phone-action-screens.test.tsx`.

## Issue 813: start or close an agent

Finding. The desktop has no model or options picker when it starts a saved
agent: the model and the options are part of each row's saved command in
Settings, Agents. So the phone needs no field for them. It sends the same
`openTerminal` it sends for a shell, with `agent` set to the name, and the
desktop reads the saved command itself, as its + does. The request is exactly
`{ repository, worktree, cols: 80, rows: 24, agent }`.

- **Start an agent.** Since issue 950 each agent is a row of the start sheet
  (see "Issue 950" below). An agent starts when its row is pressed, with no
  wait for setup, as the desktop's + does, and opens on the Terminal screen.
  One session starts at a time. When none starts, "<name> did not start:
  <message>" shows in the sheet. The rows are off with "The worktree's folder
  is missing." when the folder is gone. When the agents were read and none was
  found, a quiet note under the rows says "None of the agents saved on the
  desktop in Settings, Agents was found, so none can start here." It is not
  drawn while the agents are being read, or when that read failed.
- **Close a session.** Every session row has an x beside it, at least 44px by
  44px, named as the desktop's close control is ("Close <name> and end its
  processes", or "Dismiss <name>" for one that ended). On a running session it
  asks first: a bottom sheet "Close <name>?" with one note, "Close session" and
  Cancel. It is not an action sheet, since no Timber command runs, so no
  command is shown. A press of "Close session" in the first 400ms after the
  sheet drew is ignored (`runTooSoon`). While it runs the button reads
  "Closing…" and both buttons are off, and the back gesture is refused. When it
  fails, the sheet stays and says why. When it answers, or the session leaves
  the list, the sheet goes. A tap on the dimmed backdrop cancels unless the
  close is running. On a session that ended, the x closes it at once, as the
  desktop's Dismiss does; a failure shows above the list.
- **What a phone sends.** `closeTerminal` takes only a session's id, text and not
  empty, and runs the same close as the window's x. An id that is gone is a no-op
  and answers null. It is a write, so it is answered only on an encrypted
  connection. On the page it waits 15 seconds (its `waitMs`), not as long as
  a Pull, since a close takes about 2 seconds; one with no answer says it may
  still have run.
- **A removed phone is refused both.** The bridge now checks, before it calls any
  handler, read or write, that the socket is still the phone's live one and that
  the phone is still paired. A request queued behind a removal is answered "This
  phone is not connected. Connect again." and no handler runs, so a removed phone
  can neither start an agent nor close a session. A call that was already running
  when the phone was removed finishes. A removed phone's next hello is refused
  as removed.

The tests are `tests/phone-actions-browser.test.ts` (the agent rows, starting
one, the x, the sheet, Cancel, the back gesture, and the x's size),
`tests/phone-bridge.test.ts` (the refusals and the removed phone),
`tests/phone-action-plan.test.ts`, `tests/phone-format.test.ts`,
`tests/phone-action-screens.test.tsx`, `tests/phone-handlers.test.ts`, and
`tests/phone-socket-engine.test.ts`.

## Issue 950: the plus that starts a session

The "Start a session" rows at the end of the Sessions tab are gone. They took a
lot of room, grew with every saved agent, and could start nothing that was not
in them. In their place:

- **The plus.** With sessions open, the tab starts with a "Sessions" heading
  and a plus at its end, 44px by 44px. With none open, the plus is 72px, round,
  in the middle of the tab, over "No sessions are open in this worktree." It is
  off, with the reason in its title, while the phone is not connected.
- **The start sheet.** A bottom sheet titled "Start a session" (`StartSheet`
  in `src/phone/screens/StartSheet.tsx`), with, in order:
  - "Run a command": a field in mono at 16px and Run. What is typed starts in
    a new terminal on the worktree. Enter in the field runs it too.
  - Terminal, each saved agent that was found with its own icon (an unknown
    agent's mark when the registry does not know it), and each saved
    multiplexer, as the desktop's + lists them. Each row is at least 56px.
  - Under a "Set up" heading, apart from what starts a session, "Run setup",
    which replaces the sheet with the Run setup sheet: its command, then Run.
    A primary checkout has neither the heading nor the row, as the window's
    menus have no Run setup there: Timber sets up linked worktrees only.
  - Cancel. A tap on the dimmed backdrop cancels too, and so does the back
    gesture; the start sheet and the Run setup sheet share one history entry.
  A press in the first 400ms after the sheet drew is ignored (`runTooSoon`), so
  the tap that opened it starts nothing.
- **What starts.** A row or Run starts at once, as the desktop's + does. The
  sheet closes, and the new session opens on the Terminal screen with its
  hidden field focused once it can be typed in. Setup, and a shell from a rebase's
  conflict, open on the Terminal screen without the focus, since their output is
  read first. While a start runs, Cancel, the backdrop, and the back gesture
  do nothing, so what did not start is still said in the sheet. On an iPhone the keyboard comes up
  only for a focus inside a tap, so there the field is focused but the
  keyboard button must still be pressed; this was not checked on a phone.
- **When something cannot start**, the sheet stays, says why in the desktop's
  words ("The command did not start: <message>", "<name> did not start:
  <message>", or "No shell opened: <message>"), and keeps what was typed. A
  multiplexer that is not installed says so this way: the desktop does not
  look for multiplexers before they start, so the sheet lists every saved one.
- **A typed command.** The request is `openTerminal` with `command`, one line
  of at most 1000 characters with no tab or control character
  (`typedCommandProblem` in `src/shared/terminal.ts`). The desktop turns it
  into a command chop (`typedCommandChopOf` in `src/shared/open-request.ts`):
  it starts the person's shell, waits for it to turn bracketed paste on or go
  quiet, types the command, and presses Enter. So aliases, functions, and
  wrappers work as in the person's own terminal, and the session stays their
  shell after the command ends. The shell is interactive, not a login shell:
  an alias in `.zshrc` or `.bashrc` works, one only in `.zprofile` or
  `.bash_profile` does not, as in Timber's own Terminal chip. The session is
  named after the command (cut to 40 characters). After the app quits and
  opens again, the session comes back as a plain shell with that name, and the
  command does not run again. A typed command is not a chop: it is not saved
  and needs no approval, since the person typed it, as anything they type into
  a terminal. Its first 40 characters name the session on the desktop and in
  the saved sessions, so a secret typed inline, such as `TOKEN=... cmd`, shows
  there: set it in the shell's own files instead.
- **What the phone learns.** `listSessionStarts` answers the agents of
  `listStartableAgents`, each with the registry's id of the agent it runs (for
  its icon), and the saved multiplexers, by name. No command and no path. It is
  read again when the desktop says the saved agents or multiplexers changed
  (`agentsChanged`).
- **A removed phone is refused.** As for every call since issue 813, the bridge
  answers a removed phone's `openTerminal` and `listSessionStarts` with "This
  phone is not connected. Connect again." and no handler runs.
- **Sideways and the demo.** The plus clears the notch as the session rows' x
  does, and the sheet is 560px wide in the middle. The demo answers it all on
  the mock engine: its agents, Zellij and tmux, and a typed command, which the
  pretend shell shows typed in.

No setting is added: the agents and multiplexers are the ones in Settings,
Agents and Settings, Multiplexers. The desktop's "+" menu has a "Run a
command" field too (issue 1472), which sends the same request.

The tests are `tests/phone-actions-browser.test.ts` (the plus, the sheet, its
rows and their size, a typed command, the large plus), `tests/phone-terminal-browser.test.ts`
(what did not start, and the command kept), `tests/phone-sideways-browser.test.ts`,
`tests/phone-field-size-browser.test.ts`, `tests/phone-page-browser.test.ts`,
`tests/phone-action-plan.test.ts`, `tests/phone-action-screens.test.tsx`,
`tests/phone-action-params.test.ts` (bad shapes), `tests/phone-bridge.test.ts`
(the removed phone), `tests/phone-handlers.test.ts`, `tests/phone-protocol.test.ts`,
`tests/phone-demo-engine.test.ts`, `tests/open-request.test.ts`, and the
contract suite `tests/engine-contract/suites/terminals.ts`, run against both
engines.

## Issue 820: rebase onto any base, and a new branch

- **Onto.** The Rebase sheet has the desktop's own Onto field (`BaseField`),
  starting as the saved base, with the same branches in the form Timber takes,
  the saved base first, and not the worktree's own branch. A local branch shows
  by its name, marked local, and Timber gets its full ref, as on the desktop
  (issue 855). A typed ref or a
  full commit hash is taken too, and an empty field leaves the base to Timber.
  The words are the desktop dialog's. The command follows the field, and passes
  the saved base as `--base`, as the desktop does. A tap on a branch puts the
  keyboard away. The list is about four rows of 44px and scrolls in its box.
- **Conflicts.** A rebase that stops on conflicts leaves only how it ended in
  the sheet: the files, what to do next (fix and stage the files, then `git
  rebase --continue`, or `git rebase --abort` to go back), "Open a shell", and
  Close. Since issue 817 they can also be resolved on the Changes tab, when
  Settings, Phone lets phones resolve merge conflicts.
- **Merge in** (issue 1629) is a row below Rebase in the Branch sheet, off with
  the reason when the desktop's Timber has no `timber merge`. The phone asks for
  Timber's status each time the Branch sheet opens, and says so when it got no
  answer. Its sheet has the desktop's base field and words. A merge that stops
  on conflicts offers "Open Changes" beside "Open a shell". While other
  worktrees are built on the branch, the Rebase sheet hints at Merge in, and the
  link opens the merge sheet with what Onto holds.
- **New branch from this one…** in the Branch sheet opens New worktree with
  Start from filled with the worktree's branch (`refs/heads/<branch>`, or its
  commit on a detached HEAD). The desktop makes a branch only with `timber
  new`, in a worktree of its own, so the phone does too. Create needs a name,
  and Timber judges the rest. Changes that are not committed stay behind, and
  the form says so. Cancel goes back to the worktree, or to the terminal it was
  opened over. Start from is the desktop's field, also there from the +, where
  it starts empty; Existing branch has none.
- **What a phone may send.** No method is new. `onto` and `base` are null or
  text of 1 to 1000 characters that is not blank, not held to the listed
  branches, as on the desktop; Timber judges it. A removed phone's requests
  reach no handler (`tests/phone-bridge.test.ts`).

## Issue 458: Done and Discard

When an agent's work is merged or thrown away, the phone can finish the
worktree or throw its changes away, without the desk. The phone copies no
safety rule: it shows what the desktop answers, and Timber and Git decide.

- **On by default** (issue 1223). Settings, Phone has "Allow Done, Discard, and
  removing containers from phones and computers", last, on until turned off, and disabled while Let phones connect
  is off. It is the
  phone permission `removal`, kept, changed, and told to the page as the others
  are (issue 817). While it is off, the bridge answers `previewDone`,
  `applyDone`, and `discardFiles` (and, since issue 1621, a removal of
  containers) with "Running Done and Discard, and removing containers, from phones and computers is
  off. Turn it on in Settings, Phone, on the desktop." and runs no handler, the
  Done row is off with those words, and the Changes tab shows them once in place
  of the Discard buttons. A removed phone is refused as for every call (issue
  813).
- **What it adds to a pairing.** A paired phone can already type into a shell,
  which no permission limits, so a pairing is worth a shell on the desktop. This
  permission does not protect against a phone in the wrong hands. It is there so
  that nothing is removed by a wrong tap until the person asked for it, and what
  it opens is smaller than the shell: one worktree Timber described, or the
  listed files of one group.
- **Done.** The Branch sheet's last row, in the error color with "Remove this
  worktree through Timber" under it, and not on the primary checkout. Its sheet
  runs `timber __ide-done preview` at once, as the desktop's Done does, with
  Timber's own base and the review as its switch says (below). It lists what the preview says goes: the
  folder, the local branch unless it is kept, and each modified, untracked, and
  ignored file. For a worktree on a detached HEAD it says so, with the commit, as
  the desktop does: "No local branch is deleted". It does not know of commits made
  there that are on no branch. The remote branch and the pull request stay. "Keep
  the branch" and "Keep ignored files" each ask for a new preview when changed.
  Both commands are shown before they run.
- **The review** (issue 1531). When the signed-in login opened the worktree's
  pull request and it merged, the sheet has the desktop's switch "Delete the
  review for everyone", which starts on. Deleting a review is permanent and
  removes every reviewer's decisions. On, the preview passes no review flag, so
  Timber's own rule applies: it deletes the review only when your pull request
  merged the branch's last commit. Off, or with "Keep the branch" on, it is
  `--keep-review`. Anyone else's pull request, one that has not merged, an
  author not known, or a pull request read for another branch gets no switch,
  and the review is kept: deleting that one is for the desktop. The pull
  request is read as the sheet opens. A review that was to go and did not is
  said above the Workspace list after the removal, by worktree, until it is
  dismissed; the message is the page's own, so reloading the page loses it. A
  worktree whose review the remote would not delete is removed all the same.
- **What stays as it was shown.** The list, the note, and the command are the
  preview's, and change only with another preview. "Remove worktree" names that
  preview, and Timber removes exactly what it described: it refuses when the
  worktree, its branch, or a file changed since, when another device removed it
  first, and when another worktree was made at that path. A preview is used once
  and for at most 10 minutes; a failure shows why and offers "Preview again".
- **What follows the desktop while the sheet is open.** The number of sessions
  that end with the worktree, the warning about commits that are only on the
  branch, and this phone's unsaved edits. The button ignores a press in the first
  400ms after it drew, and that time starts again when another preview, another
  number of sessions, or another warning shows.
- **Discard.** In the Uncommitted list, the Staged, Unstaged, and Untracked
  headers each have "Discard", where the desktop offers it (`canDiscard`,
  `fileDiscardable`): never Conflicted, and never a folder. The sheet says what
  it does, names every file that will be lost, and shows the exact command of
  `discardCommand`: `git restore --worktree`, `git restore --staged --worktree
  --source=HEAD`, or `git clean -f`, one group at a time. The first tap arms the
  button, which then reads "Discard n files", and the second sends the files with
  the command as `shown`.
- **The Discard sheet follows the list** until its discard runs. A file that came,
  went, or has other contents disarms the button, and its first 400ms start
  again, also when the command stays the same: for many files it names none of
  them. From the second tap on, the sheet keeps what it showed until the answer
  comes. The desktop checks the files against the changes as they are then, and
  runs nothing when one is no longer in its group or the command would be another.
  It does not compare contents: an edit made in the moment before the second tap,
  not yet shown on the phone, goes with the file, as on the desktop.
- **Nothing that is not named goes with a Discard.** To put a deleted file back,
  `git restore` clears whatever stands at its place now: a folder with untracked or
  ignored files or a nested repository, a file or a link where one of its folders
  was, the file that `git rm --cached` left, or a new file at a rename's old name.
  The list does not name those as lost, so the desktop looks right before the
  discard, without following a link, and refuses: "A folder now stands at notes, and
  putting notes back would remove it. Move or remove it first. Nothing was
  discarded." The desktop's own Discard refuses them too (`src/bun/put-back.ts`).
  Something made there in the moment between that look and Git's start still goes.
  A refused discard keeps its sheet, with the reason, also when the list no longer
  has its files.
- **Text that is not saved.** While the desktop's window has unsaved text
  anywhere in the worktree, a phone's Done and Discard there are refused: "The
  desktop has edits in feat-x that are not saved. Save or discard them there
  first.", with the worktree's folder. Those are the words of a pick that is
  refused (issue 920), from `src/shared/unsaved-text.ts`. While this phone has unsaved edits (issue 823) of files in the
  worktree, "Remove worktree" is off, and the sheet names the files and offers
  "Discard these edits", which drops only this phone's edits of that worktree: a
  file that was deleted or renamed since has no screen left to do it from. The
  Discard sheet only names those of its files, since most of them are still there
  to open. Another phone's edits are kept on that phone, and nothing here knows of
  them.
- **A connection that goes** while the Done sheet is open takes the preview and
  the button with it. When it comes back, a new preview is asked for. A removal
  that was already sent goes on at the desktop, and the sheet says that it may
  have run.
- **Asked again at the last moment.** Right before Timber or Git starts, after
  everything that waits, the bridge's `whyGone` (for entries marked
  `asksAgain: true` in `PHONE_METHODS`) asks once more whether the phone is
  still connected and then whether `removal` is still on, and the handler checks
  that the window has no unsaved text there.
  If not, nothing runs. For Done and for a pick (issue 920) that is on the line
  before Timber starts, once its temporary files are made
  (`src/bun/timber-run.ts`).
- **Sessions end first.** Once the preview is approved, Timber is ready, and
  the worktree is listed, the desktop ends that worktree's sessions, kept ones
  included, and waits for them to exit before Timber runs, as the window's Done
  does (`apply` in `src/bun/done.ts`, issue 1367): Windows cannot delete a
  folder a running process is in. The phone's checks are asked before they end,
  so a refused one ends nothing; a removal Timber refuses or fails after that
  does not bring them back. A session that does not end stops the removal by
  name, with nothing run. After a removal the desktop closes any session
  started in the worktree since. The phone goes to Workspace, also from a terminal and from a
  worktree opened from its arena, and that is the place it opens at next.
- **What a phone sends.** `previewDone` takes exactly `{ repository, path,
  options: { keepBranch, keepIgnored, base: null, review } }`, where `review` is
  `"keep"` or `"default"` (`src/shared/phone/done-params.ts`): another base, or
  `"delete"`, is refused. `applyDone` takes exactly `{ repository, path, preview }`, and
  `discardFiles` the request of `stageFiles`. All three are writes, so none is
  shared with another call in flight. On the page a preview waits 60 seconds, as
  the window's does; an apply and a discard wait as long as a Pull.
- **Reopening the page** does not bring back either sheet: the worktree shows as
  it was left, and what was not confirmed was not run.

The tests are `tests/phone-removal.test.ts` (Done and Discard on real temporary
repositories through the phone's handlers, the desktop doing it first, and what is
asked again), `tests/phone-done-params.test.ts`, `tests/phone-bridge.test.ts` (the
permission off, and a removed phone), `tests/phone-pairing.test.ts`,
`tests/phone-section.test.tsx`, `tests/phone-done-discard.test.tsx`,
`tests/phone-done-discard-taps.test.ts`, `tests/phone-action-plan.test.ts`,
`tests/phone-action-screens.test.tsx`, and `tests/phone-actions-browser.test.ts`
(the flows on the mock engine).

The back gesture over the two sheets is checked only in headless Chrome.

## Issue 1263: Clean up merged

After several pull requests merge, the phone can remove their worktrees
together, as the desktop's Clean up merged does. It starts in two places, both
in the Workspace list: the button on a repository's header (issue 1346), and
"Clean up merged" in the header's sheet (its ⋯, or a press and hold), above
"Remove repository". No new permission or setting: it is "Allow Done and
Discard from phones and computers", and every removal is the phone's Done.

- **The button** is a trash can with the number of merged worktrees, at least
  44px each way, with a spoken name such as "Clean up 3 merged worktrees". The
  number is the desktop's (`mergedCandidates`), less the worktrees that wait or
  are being removed, and the button is hidden at none, also while pull requests
  are not read. While the phone is not connected or the permission is off it is
  drawn off, and a tap says why under the header.
- **The row in the sheet is off with the reason** while the phone is not
  connected, while the permission is off, when the repository's folder is
  missing, when its pull requests have not been read, or when no linked worktree
  has a merged one.
- **The rows are the desktop's** (`createCleanUpSession` in
  `src/mainview/store/clean-up-session.ts`): the same candidates, the same four
  previews at a time and 32 at most, and the same Ready and Skipped with the
  same reasons. So a worktree that would lose files or commits is Skipped, and
  one that waits or is being removed has no row. There is no "Open Done" on a
  Skipped row: the worktree's Done is in its Branch sheet.
- **Reviews** (issue 1531). "Delete my reviews for everyone", with the
  desktop's words, shows when a listed worktree has a review it could delete,
  and starts on. Only the reviews of your own merged pull requests are offered:
  the desktop's "Delete my review on Done" at "Always" changes nothing here,
  since every candidate merged. On, those rows pass no review flag, as Done
  does; every other row, and every row once it is off, is `--keep-review`.
  Changing it asks for every preview again, and Remove waits for them. A row
  whose review may be deleted says so, and so does the sheet's foot. "Off"
  stays through a lost connection while the sheet is open.
- **Before anything is removed** the sheet shows each preview command and, for
  the ticked rows, each `apply` command. Ready rows are ticked at first, with
  Select all and Select none. A Ready row says how many sessions end with it,
  and the sheet says the total. "Remove 3 worktrees" is off while a preview is
  still asked for, and ignores a press in the first 400ms after it drew.
- **This phone's unsaved edits.** A worktree with some stays Ready, but its box
  is off, its row names the files, and it is not sent. This is asked at the
  press: an edit kept after it does not stop the removal.
- **A lost connection while the sheet is open** drops the previews. They are
  asked again only once the list and the pull requests were both read again,
  and rows that were unticked stay unticked.
- **The phone's clock** decides when a preview's row turns to Skipped, as the
  desktop's clock does there. A phone more than ten minutes ahead would show
  every row as expired. The desktop checks each preview against its own clock
  in any case.

### The desktop removes (issue 1346)

Remove sends the ticked worktrees together (`startRemovals`, each with its own
preview), the sheet closes, and the phone can be used as usual. The queue is the
desktop's (`src/bun/removals.ts`), so a run goes on while the phone is locked,
shows another app, or is disconnected, and while the bridge is stopped.

- **One at a time**, across repositories and phones. Each removal is the
  phone's Done, with every check it makes, among them text the desktop's window
  has not saved. A worktree's sessions end right before Timber removes it. One
  failure does not stop the others. A preview holds for 10 minutes, so a
  worktree whose turn comes later, or one that changed since, is not removed and
  says why.
- **No second removal.** A worktree that waits or is being removed, by a phone
  or by the window, is refused to every other removal of it from a phone, and
  one a phone holds is refused to the window. The row says "Waiting to be
  removed" or "Removing…", and Done in its Branch sheet is off with the reason.
- **The end** is one message per run on the Workspace list, such as "Removed 2
  of 3 merged worktrees from timber.", with each worktree that was not removed
  and why, and each review that was not deleted as asked (issue 1531). It stays until it is dismissed, and is there when the phone is back,
  also when the run ended meanwhile. Only the phone that asked gets it.
- **Stopping.** Turning off "Allow Done, Discard, and removing containers from phones and computers" or "Let phones
  connect", or removing the phone, ends what has not started. A removal that
  Timber already runs finishes. A removed phone's messages are forgotten.
- **In memory only.** Quitting the desktop app ends the run, and its result is
  lost. The list still shows what was removed.
- **Bounds.** A request names at most 32 worktrees in 40,000 bytes of paths, at
  most 64 may wait at the desktop, and a phone keeps its last 10 messages.
- **The calls** are answered by the bridge: `startRemovals` answers `started`
  or `refused` with why, `readRemovals` what waits or runs and this phone's
  messages, and `dismissRemovals` drops one. The event `removalsChanged` carries
  the same as `readRemovals`. A held row stays until its repository was read
  again, so a removed worktree is not counted again in between.

The tests are `tests/phone-clean-up.test.tsx`, `tests/removals.test.ts` (the
queue), `tests/phone-removal.test.ts` (removals on a real temporary
repository), `tests/phone-bridge.test.ts`,
`tests/store-phone-removals.test.ts` (the window), and
`tests/phone-clean-up-browser.test.ts` (320 pixels upright and sideways, in
headless Chrome). Not checked on a real phone.

## Issue 822: the file browser

The Worktree screen has a Files tab, between Changes and Pull request. It
shows a tree of the worktree's folder, a search (by file name, and by
text since issue 915), and a preview of each file. The tab itself writes
nothing; issue 823 adds editing from the File screen. The preview is a separate component,
`FilePreview` in `src/phone/screens/FilePreview.tsx`, that takes the answer of
a read and never the engine, so the editor of issue 823 can use it as its read
view.

- **Calls.** All five are reads on the engine.
  - `listWorktreeFolder` lists one folder, read when it is opened.
  - `listWorktreeFiles` lists every file, for the search.
  - `readWorktreeFile` reads a file as text.
  - `readImageFile` reads a file that is a picture.
  - `readShowIgnoredFiles` answers the Show ignored files setting, the way
    `readPullSetting` answers the Pull setting, so the phone never reads the
    whole preferences.
  Each runs the window's own function (`createWorktreeFolders`,
  `createWorktreeFileList`, `createWorktreeFiles`), which checks that the
  repository is in the app's list, that Timber lists the worktree, that its
  folder is there, and that the path and every link on the way stay inside it.
  The page asks for the four file reads with the 60 second read timeout.
  (Issue 915 adds a sixth, the text search: see its section.)
- **A phone cannot read outside the worktree.** The reader of each call
  (`src/shared/phone/files-params.ts`) answers a fresh object with exactly
  the keys it knows, so an extra key never reaches the main process. It
  requires repository, worktree, and path (or folder) as text of at most 4,096
  characters, and refuses a path that is empty, absolute, has a drive letter or
  a backslash, a NUL, or a `.`, `..`, or empty part. `readImageFile` is the
  window's call that reads any complete path on the disk when it is asked
  without a worktree (its picture of a screenshot outside the worktree), so its
  reader refuses a request without one. A link inside the worktree that leads
  out, to a file or a folder, is refused by the main process, and what it leads
  to is never in the answer. Tests: `tests/phone-files-params.test.ts` for the
  shapes, and `tests/phone-files-handlers.test.ts` for links, an unlisted
  worktree, and untouched files and refs, on a real temporary repository.
- **A paired phone can now read any file in a listed worktree, ignored ones
  included.** That means a `.env` or another secret an agent or a person keeps
  in a worktree, as well as a build folder. The Files tab lists ignored entries
  only when the desktop's Show ignored files setting is on, but the setting is
  not a lock: a phone that can ask `readWorktreeFile` can ask for an ignored
  file by its path whatever the setting says, as the window can. Keep the list
  of paired phones short, and revoke a phone that is lost.
- **Ignored files are handled as on the desktop.** The phone cannot read
  preferences, so each time the tab shows and each refresh reads
  `readShowIgnoredFiles` first and passes the answer as `ignored` to both
  listings. There is no switch on the phone. An ignored entry is dimmed, and
  has the word "ignored" for a screen reader (the search says it as a mark). A
  setting that cannot be read leaves the last one in place.
- **Caps, and why.** The bridge closes a phone's socket when Bun drops a frame
  (the backpressure limit is 16 MB), so a phone gets its own caps, constants in
  `src/shared/phone/files-params.ts` applied in `src/bun/phone-handlers.ts`:
  a picture over 5 MB (`MAX_PHONE_IMAGE_BYTES`) is answered without its bytes,
  and the page says how big it is; a list over 20,000 files
  (`MAX_PHONE_LISTED_FILES`) is cut, the ones Git ignores first since the list
  is ordered with them last, and says it is not complete, and the search says
  "Some files are not listed, so a file may be missing from these matches."
  Text keeps the window's 1 MB and 20,000 lines. A folder keeps the window's
  1,000 entries and says "n more not shown".
- **The tree** is the window's own model (`src/mainview/file-tree.ts`): a
  chevron for a folder that turns when it is open, a full-width row 44px tall
  indented by level, and the notes "Reading", the reason a read failed,
  "Empty", and "n more not shown". Folders are read when opened, one at a
  time. The search matches names as quick open does (`findFiles`, moved to
  `src/mainview/find-files.ts` so both use one copy, without the window's
  store): at most 50 rows with the name, the folder, and an "ignored" mark. The
  list of every file is read when the search is first used, not when the tab
  opens, and again with each refresh after that.
- **State is kept.** Open folders, the search text, the search's choice, and
  the scroll place of each list live in `useFiles` (`src/phone/use-files.ts`), held by the Worktree screen,
  so they survive opening a file and coming back and switching tabs; leaving
  the worktree forgets them. A pull down, a reconnect, and showing the tab read
  the open folders again, one at a time so they do not fill the page's turns
  for reads. A failed read keeps the entries on screen and says why. An answer to a
  read that a newer one replaced, or to a folder closed meanwhile, is dropped.
- **The File screen** has a header with "Back to Files", the path, "Read-only"
  (since issue 823 only while the phone cannot edit the file, with Edit when
  it can), the connection, and, since issue 915, Copy path, Diff, and Previous and Next. A file that is a picture is read again with
  `readImageFile` and drawn as an `<img>` from its bytes with its kind and
  size. Text shows with line numbers. A file that is not shown says why in the
  phone's own sentences (`src/phone/files-format.ts`): binary, too large with
  the real limits, a picture over 5 MB, missing, not a plain file, leads
  outside the worktree, not listed, or failed. The desktop's sentences tell a
  person to open the file in their editor or by its complete path, which a
  phone cannot do. A failed re-read keeps what is shown and says why above it.
- **Highlighting is loaded when a file is opened.** The page shows the text
  plain at once, then colored. The colors come from `src/phone/file-colors.ts`,
  which holds CodeMirror's packages and is reached only through `import()`, so
  the page's first load does not carry them; a test checks that no request for
  it is made before a file opens. It reuses the editor's `pickLanguage` and the
  Changes tab's `colorHunk`, treating the file's lines as one hunk of context
  lines, and mounts `codeHighlightStyle`, whose colors are the theme's
  `--terminal-*` variables, so Light and Dark both follow. A file over the
  editor's 15,000 lines or 768 KB, a kind of file with no coloring, a file with
  a line over 5,000 characters, and a parser that fails to load all stay plain.
  The diff itself still has no syntax colors.
- **Twenty thousand lines do not freeze the page.** The lines are drawn in
  blocks of 200, each line 20px tall with no wrapping, and only the blocks near
  the screen hold lines; the others are placeholders of the same height
  (`src/phone/file-blocks.ts`). The pane scrolls both ways with the line
  numbers kept at its left edge, and the page never scrolls: a browser test
  checks the document is the window's height.
- **Live behavior and its limits.** The Files tab does not follow changes on
  disk as they happen: the desktop's folder watcher is not on the list. The
  tree, the list, and an open file are read again when the tab shows, on a pull
  down, and when the workspace is read again (a reconnect, or a change the
  desktop reports for the repository). Since issue 823 an open file is also
  looked at every 2.5 seconds (see [Issue 823](#issue-823-editing-a-file)).
- **The demo** answers the calls from the mock engine's sample worktree:
  folders with an ignored `node_modules`, a long TypeScript file to color,
  Markdown, and pictures (a PNG and an SVG). A binary file is not in the sample.

## Issue 915: finding a file

The Files tab is as easy with a thumb as the desktop's Files view: the desktop's
icons, a bar over the tree, a search by name with the files opened lately first,
a search of the text of every file, and a File screen that steps through a list,
copies its path, and goes to its diff.

- **Icons.** `iconFor` (`src/mainview/file-icons.ts`) carries a large JSON, so the
  page reaches it only through `import()` when the Files tab first shows
  (`useFileIcons` in `src/phone/use-file-icons.ts`), as it does the colors of a
  file. Until it has loaded, or if it could not (it is tried again when the tab
  next shows), a row draws a blank box of the same size. The icons are the same
  SVG files the desktop's `FileIcon` draws, copied into the phone page's build at
  `/assets/material-icons/` by the plugin in `vite.file-icons.ts` (the dev server
  serves them too, so the demo has them); the bridge sends them with a one day
  cache header. Light or dark follows the page's choice. A link is drawn as a file,
  as the desktop's panel does.
- **The tree** has full-width 44px rows (memoized) and draws only the rows near the
  screen, as the File screen does its lines (`src/phone/tree-blocks.ts`, the blocks
  of `file-blocks.ts` for rows). The rows are cut into blocks of 50; the blocks the
  view touches and one on each side are drawn, and a stretch of blocks far away is
  one placeholder of its rows times 44px, so the scroll height and the place are
  those of the whole tree. A block that holds a note (a note can wrap and be taller)
  is always drawn, so every placeholder's height is exact. The row with keyboard
  focus stays drawn. A row keeps its key (its path) in whichever block it falls, so
  opening a folder draws only the rows that are new. The place of a list is put
  back before the first paint with the rows there drawn at once (`useViewport` in
  `src/phone/use-viewport.ts`, measured again right after the place is set), and Up
  brings the folded folder's row into view from its index, drawn or not. The
  position of a row is its index times 44, so notes taller than 44px above it make
  the real place a little lower than the one worked out; the block on each side
  covers that. A screen reader gets the rows drawn, each a button with its name and,
  for a folder, `aria-expanded`; the placeholders are hidden from it. There is a bar that does not
  scroll: Up, the path of the folder in sight, and Fold all. Up folds the folder in
  sight (only an open one: it never opens a closed folder, and the folder in sight is worked out again when the rows change), keeps its row in view, and makes its parent the folder in sight; Fold all
  closes every folder and goes to the top. Each is disabled when it has nothing to do.
- **Finding.** Focusing the field opens the search, a state and not focus, so a tap
  on a row is not lost to a blur. The "×" clears the text and closes the search in
  one tap. Names | Text takes the bar's place; Text adds Whole word. By name with
  nothing typed: "Recently opened". With text: the recent matches first, then
  `findFiles`, at most 50, computed under a deferred copy of the text. The list of
  every file is read on entering the search and with each refresh. Text: 300 ms
  after the typing pauses the query is sent exactly as typed, when it is a query
  at all; only the newest search's answer counts; the old rows stay while a newer
  search runs; an answer of "stopped" for the newest search is asked once more,
  then the page says it was interrupted; a pull down searches again, quietly.
- **`searchWorktreeText` and the allowlist.** The call is on the phone's list
  (`src/shared/phone/methods.ts`, `writes: false`), in the shape of
  `readTextSearchParams`. A revoked phone is refused it like every call, and
  `tests/phone-files-params.test.ts` and `tests/phone-bridge.test.ts` check bad
  input and revocation. The window's own search runs one search at a time, and a new
  one stops the one before. A phone therefore gets a `createWorktreeTextSearch`
  instance of its own (`phone.textSearch`, built in `src/bun/engine-parts.ts`), so a phone
  never stops the window's search. The phones share that one instance: **two
  phones can stop each other's search**, which then answers "stopped" and the page
  asks once more. The phone sends no stop call; a search left behind ends by
  itself within 10 seconds (`TEXT_SEARCH_MILLISECONDS`). The search reads what Git
  lists plus untracked files: **ignored files' text is not searched** (as on the
  desktop). It answers at most 500 matching lines, a line cut to 240 characters
  around its first match, a query of at most 1,000 characters, and the page asks
  with the 60 second read timeout.
- **Recent files** are the paths of files opened on the File screen (stepping
  counts), by worktree path, newest first: 20 files per worktree and 20 worktrees.
  They are saved on this phone only, in `localStorage` under
  `timber-phone-recent-files` (`src/shared/recent-files.ts`), nothing is sent to the
  desktop, and in the demo they are kept in memory only. They are cleared when the
  desktop is forgotten (Disconnect, a revoked phone, a removed phone), as the
  folded repositories are. A recent file that is no longer listed is not shown.
- **Opening and going back.** A file opens from the tree, the name matches, the
  recent files, or the text results, and Previous and Next step through the files
  of that list as it was drawn when the file opened (the tree's visible files, the
  matches, or the results' files, each at its first matching line). The tree, the
  names, and the text results each keep their own scroll place, put back when the
  list shows again; a changed query starts its results at the top. Back returns to
  the same list, text, choice, and place. A text result opens the file with its
  line in the middle of the pane and tinted. Back from the file's diff puts the
  pane where it was scrolled to, a place of 0 as well, over the centering, and the
  line keeps its tint. In a text result's row, a match that starts more than 24
  characters into its line has the front of the line cut, so the row (one line,
  with an ellipsis) starts with "…" and 12 characters before the match
  (`bringMatchIn` in `src/phone/text-results.ts`), never inside a surrogate pair.
- **Copy path** copies the path relative to the worktree, inside the tap, through
  the phone's clipboard (issue 810), and says "Path copied" or "The path could not
  be copied." for a moment. **Diff** is drawn when the file is among the
  uncommitted changes, or, when it is not, among those since the base; both lists
  are read quietly when a file opens (`src/phone/use-file-change.ts`), kept while
  stepping, read again with the workspace, and the file never waits for them. A list
  read before stays until its replacement answers, and a read that fails keeps what
  was read before (`afterUncommitted` and `afterBase` in
  `src/phone/file-change-offer.ts`), so reading again does not make the button
  vanish and come back, nor an open diff drop back to the file. A file
  with both staged and unstaged changes opens its staged entry only (the first in
  the list's order); the Changes tab is where the other part is. A file
  whose entry is a deletion has none. The diff opens over the file, labelled "Back
  to the file", with no stepper, and Back returns to the file where it was scrolled to.
- **Limits.** 50 name matches, 500 text matches, 20,000 listed files (the search by
  name is over that list), 1,000 entries a folder, files up to 1 MB and 20,000 lines
  shown. Rows and results are 44px; the page never scrolls.
- **Measurements.** `bun scripts/measure-phone-files.ts` makes a temporary
  repository of exactly 20,000 files in 20 folders of 1,000, serves it through the
  real bridge, and prints the numbers and what each measures; it asserts nothing,
  and no test checks speed. On an AMD Ryzen 7 7840U (`lscpu` model name "AMD Ryzen 7
  7840U w/ Radeon 780M Graphics"), 16 threads, in **headless Chrome on a desktop
  computer, not a phone** (a phone is slower), three runs gave these medians, with
  the range in brackets. Opening a folder of 1,000 entries with 5,021 rows already
  in the tree (100 row nodes in the page): 298 ms from the tap to two frames after
  its rows were drawn (249 to 464 ms), 253 ms of it the desktop side listing the
  folder (201 to 406 ms), so the page itself took about 45 ms. Scrolling through
  6,021 rows (441 frames, 600 px a frame): a longest gap between frames of 21 ms
  (21 to 28 ms). A typed letter to the matches by name over 20,000 files: 240 ms
  for the first letter (237 to 309 ms, it includes the first use of the list), then 30
  ms (20 to 60 ms) and 28 ms (24 to 43 ms). A text search over 20,000 files: 528
  ms from the last letter typed to the result drawn (468 to 588 ms), 300 ms of it the
  pause before the search is sent. Before the tree drew only the rows near the
  screen, with every row a node, the first two measures were 1,305 ms and 284 ms
  (one run, on the same machine). The folder's listing is the larger part of an
  open: Git's `check-ignore` over 1,000 paths took 0.4 to 0.7 s in a repository of
  20,000 tracked files in a separate trial (13 ms for 20 paths); it is the desktop's
  folder read of issue 822 and not the phone page, and is not changed here. The
  numbers move with what else the computer is doing: an earlier set of three runs
  on a busier machine had an open of 765 ms (660 to 1,053 ms) and a longest gap of
  35 ms (28 to 63 ms). What the tests check is deterministic: a tree of 1,000
  rows holds a bounded number of row nodes with the whole scroll height, scrolling to
  the end draws the last row, and the page does not scroll
  (`tests/phone-files-search-browser.test.ts`); that 20,000 rows draw a bounded count
  whose heights add up is checked on the pure plan (`tests/phone-tree-blocks.test.ts`).
- **Not checked on a real phone.** Everything above ran in headless Chrome.

## Issue 823: editing a file

A text file opened from the Files tab can be edited and saved. Edit is in the
File screen's header. It opens the editor at the line that was at the top of
the preview, and Back ("Stop editing") returns to the preview. The editor
takes the place of the whole File screen, so Copy path, Diff, and Previous and
Next (issue 915) are not there while editing; they are back with the preview.

- **On until turned off.** Settings, Phone, on the desktop has "Let phones
  edit files", under "Let phones resolve merge conflicts". It needs Let phones
  connect, and it is on by default (issue 1223).
  It is the phone permission `edit` (`PHONE_PERMISSIONS` in
  `src/shared/phone/settings.ts`), kept in the pairing file with `conflicts`
  (`permissions` in `src/bun/phone-pairing.ts`), not in the preferences, and
  its label is in the Settings search. The three save calls carry
  `permission: "edit"` in the allowlist, so the bridge refuses each of them
  before its handler while it is off, with "Editing files from phones and computers is off.
  Turn it on in Settings, Phone, on the desktop." (`PERMISSION_REFUSED.edit`),
  a save on its way included. Every paired phone asks for it on connect
  (`readPermissions`) and hears it change (`permissionsChanged`), as for
  issue 817. While it is off, Edit shows that line, and an open editor stops
  saving and keeps the text.
- **Calls.** A save crosses in parts, as an attached file does, since one
  message is limited and a file may be 1 MB: `startFileSave` (the file, the
  size of its new text in bytes, and the digest of the text the edit started
  from), `fileSavePart`, then `finishFileSave`. The text is held in memory
  only, one save for each socket, and dropped when the socket closes. The
  phone never sends the text it started from, only its SHA-512 digest
  (`textDigest` in `src/shared/phone/file-saves.ts`, with tweetnacl, since a
  page over plain http has no `crypto.subtle`). `readFileStamp` answers
  whether an open file changed; it answers only for a worktree in the last
  listing, and never the path a link leads to outside it.
- **What the desktop checks.** A save is written by the window's own write
  (`writeIf` in `src/bun/worktree-files.ts`, which `write` now uses too), under
  all its rules: the repository is in the app's list, Timber lists the
  worktree, the path and every link on the way stay inside its folder, the file
  is already there (nothing is created), and it is a plain text file of at most
  1 MB. With the file open, and nothing awaited between the check and the
  write, `src/bun/phone-file-saves.ts` asks again that `edit` is allowed, that
  the phone is still paired and on its live connection (a revoked phone writes
  nothing, also when it was revoked during the save), and that the file still
  holds the text the edit started from. A file that starts with a byte order
  mark keeps it. The answer never carries the text back, nor the path outside
  the worktree a link leads to.
- **Never Git's own files.** A phone's save of a path with a part named
  `.git`, in any case (and as Windows also reads it: with dots or spaces at
  the end, or as `git~1`), is refused at `startFileSave` and again at
  `finishFileSave`: "<path> is one of Git's own files, which a phone does not
  change." The same goes, with the file open, for a link in the worktree that
  leads into `.git` or to a linked worktree's `.git` file. Such a file could
  make the desktop run a command at its next Git call. The desktop's own
  editor is not limited this way.
- **Two saves of one file take turns.** Every save of the window and of
  phones goes through one queue for each real path (`createTurns` in
  `src/bun/worktree-files.ts`), so a second save is checked against what the
  first wrote and never mixes its text with it. The file is opened with
  `O_NOFOLLOW`, so a link put in place of the checked file after the check is
  not followed. A hard link inside the worktree to a file outside it is not
  refused, for phones or for the window.
- **A file that changed on the desktop.** A save over a file that changed
  since it was opened is refused: "a.txt changed on the desktop since you
  opened it. Nothing was saved. Your edits are kept on this phone." Two
  buttons follow: "Load the desktop's" gives the edit up for the text on disk,
  and "Save mine over it" saves over the text the banner told of, and no newer
  one. The phone also asks for the open file's stamp (its `stat`, nothing
  read) every 2.5 seconds while the File screen or the editor shows and the
  phone is connected (`FILE_LOOK_MS` in `src/phone/use-open-file.ts`), and
  when the stamp is new it reads the file again: with nothing unsaved, the
  newer text takes the place of the old one and the screen says "This file
  changed on the desktop and was read again."; with unsaved edits, the same
  banner shows before Save is pressed. So a change on the desktop shows on
  the phone within about 2.5 seconds, not as it happens.
- **A save on the desktop.** No event of its own. The main process asks for
  the repository to be read again after a save (the repository upkeep's `passOn`, as
  for an edit the window makes), so the worktree's row takes its new counts
  at that read. A file tab that shows the file hears the save through the
  watch of the shown files' folders (issue 923; see docs/architecture.md),
  as it hears any other change on disk, and reads it again: as soon as its
  check allows where the file is covered (on Linux's local file systems so
  far), and otherwise at the tab's 2 second check. Only Linux was run. After a save the phone reads again what tells whether the file is
  changed, so the Diff button is right when the editor closes.
- **Unsaved edits are kept on the phone.** For each file, under its repository,
  worktree, and path (`src/phone/file-drafts.ts`, held by `useFileDrafts` in
  `src/phone/use-file-drafts.ts`), in localStorage under
  `timber-phone-draft:`. They are kept 0.4 seconds after typing stops, at least
  every 2 seconds while it goes on, when the page is hidden or left, and when
  the editor closes. When the file is opened again, the File screen offers
  them, with how long ago they were kept: Restore opens the editor with them,
  and Discard drops them. They go when the file is saved, when the file already
  holds the same text, when the desktop is forgotten, and after 30 days. They
  are plain text on the phone, so an edit of a secret such as a `.env` stays on
  the phone until one of those.
- **Editing by touch.** The editor (`src/phone/file-editor.ts`) is CodeMirror,
  loaded with `import()` only when Edit is pressed, with the desktop's
  languages and the preview's colors and limits (`pickLanguage`,
  `codeHighlighting`, and no coloring past 15,000 lines, 768 KB, or a line over
  5,000 characters). Under the header are Undo, Redo, Find (a bar with the
  count of matches and the previous and next match), and Go to line. Under the
  text is a row that scrolls sideways: Tab, the four arrows, and the characters
  a phone keyboard hides (`EDIT_CHARACTERS` in `src/phone/edit-session.ts`).
  Each button keeps the keyboard with the text. A paired keyboard has Ctrl+S.
  The screen ends where the phone's keyboard begins, upright and sideways, and
  the line typed in stays above it. The text and the fields are 16px, so an
  iPhone does not zoom, and every button is at least 44px tall. Windows line
  endings are kept.
- **What it is not.** It is not the desktop's editor and adds nothing to it:
  no completion, no replace, no search across files. The permission is not a
  security boundary either. A paired phone can already type into a terminal,
  and like the window's own write, a save can change any text file that is
  already in a listed worktree, ignored files included, though not Git's own
  files. Keep
  the list of paired phones short, and revoke a phone that is lost.
- **The demo** edits the mock engine's sample files in memory, with editing
  allowed, and keeps its drafts in memory only, dropped when the demo is left.
  Its save is refused by the desktop's own rule (`changedSinceOpened`, through
  `saveIfUnchanged`, issue 1080).
- **Not checked on a real phone.** Everything above ran in headless Chrome on
  Linux.

The tests are `tests/phone-file-saves.test.ts` (save, conflict, the
permission, a revoked phone, a path outside the worktree, and untouched refs,
on a real repository), `tests/phone-save-if-unchanged.test.ts` (the rule that
the file still holds the text the edit started from, which the demo shares), `tests/phone-edit-session.test.ts` (the pure steps: line
endings, what a read means, drafts), `tests/phone-bridge.test.ts` (the calls,
their order, and their refusal while `edit` is off), `tests/phone-section.test.tsx`
(the checkbox), `tests/shown-files.test.ts` (a save from a phone is news of the
file a desktop tab shows), and `tests/phone-edit-browser.test.ts` (edit, undo,
redo, find, go to line, the row of keys, the keyboard upright and sideways,
save, conflict, restore after a reload, the permission heard and turned off
while editing, and typing at the 1 MB limit, whose times it logs and does not
assert).

## Issue 916: chops and the other views

The desktop's side panel opens Files, Changes, Chops, Bots, Workflows, and
Containers. On the phone one button opens them all: **More**, at the end of the Worktree
screen's tabs. It opens the Views sheet, with a row for each view the phone has,
in the order and words of the desktop's side panel. Today these are Files,
Changes, Chops, [Bots](#issue-917-bots), [Workflows](#issue-918-workflows), and
[Containers](#issue-1621-containers). Files and Changes keep their tabs, so they stay one tap
away. While a view without a tab shows, the button has that view's name and the
underline of a chosen tab.

**Adding a view** takes its name in `ON_PHONE` in
`src/phone/worktree-views.ts`, which gives it its row, and its panel in
`tabPanels` in `src/phone/screens/WorktreeScreen.tsx`, which the type then asks
for. Nothing else of the navigation changes.

**The Chops view** lists the repository's chops in the desktop's order, a
kind at a time: Commands and Prompts with their counts, then Favorites and Other chops, each in
the person's order. The phone reads two things. `listChops` is the window's own
list. `readChopOptions` is what the settings say about them: whether Use chops
is on, the order and favorites of this repository, and the default agent's name
or why there is none. The phone does not get the whole preferences, which hold
commands. The rules and words come from `src/shared/chop-order.ts` and
`src/mainview/chops-panel-format.ts`, so both lists are made by the same code.
With Use chops off the view says so and lists nothing. Making, editing, and
ordering chops stay on the desktop.

**Running one.** A tap on a chop opens a sheet with its whole text, before
anything runs. For a chop from the repository's file it also says which file,
and that anyone who can change the repository can change it.

- A command chop has Run. The desktop starts it in a new session in the
  worktree, as the window does, and the phone opens that session.
- A prompt chop has "Send to": the agents running in the worktree, and a new
  one. The first choice follows the desktop's rule (`promptTarget`): the one
  agent that runs, or a new one when none does. With two or more, or when the
  agent needs the person, Send waits for a choice. The choice never moves to
  another agent by itself. The phone opens the session the prompt went to.
- When nothing starts, the sheet stays and says why.

**What was shown is what runs.** `runChop` from a phone carries `shown`: the
kind, the text, and the agent the sheet showed, and, for a prompt that names no
agent and goes to a new session, the default agent the sheet named (`newAgent`).
The main process compares them with the chop and the default agent as they are
now (`changedSince` and `changedAgent` in `src/shared/chops.ts`). When they
differ it starts nothing and answers `changed`, and the sheet shows the new text
and waits for another press. Run on the sheet also approves a chop from the
repository, for exactly that text, as Run in the window's question does. So the
phone needs no second question.

**What a phone may send.** `src/shared/phone/chop-params.ts` takes `listChops`
with a repository only, and `runChop` with a repository, a worktree, the chop's
name, 80 by 24, `shown`, and, for a prompt, perhaps a session. `approve` and an
edited `text` are refused, as is any other key. The chops themselves refuse a
repository that is not in the app's list, and the phone's build refuses to run
while Use chops is off. A
removed phone is refused all three calls, also one that waited behind the
removal. Nothing runs in a [worktree that is being
removed](#issue-1623-nothing-starts-in-a-worktree-being-removed).

The tests are `tests/phone-chops-browser.test.ts` (live updates, both kinds, the
changed chop, the demo, 44px targets, upright and sideways),
`tests/phone-chops-view.test.ts` (the list against the desktop's panel, and where
a prompt goes), `tests/phone-chop-params.test.ts`, `tests/chop-options.test.ts`,
`tests/chops.test.ts`, `tests/phone-handlers.test.ts`, and
`tests/phone-bridge.test.ts`.

### Not checked on a real phone

Checked in headless Chrome only. A person with a phone still has to check that
More is easy to reach beside tabs that scroll sideways, and the back gesture on
the Views and chop sheets.
## Issue 911: reopen where you left off

The phone remembers where the person was, as the desktop's workspace does, in
the phone's own form: one screen at a time, no tabs. It is kept on that phone
only.

- **Opening the app again**, after a close, a reload, or the phone putting it
  away, goes back to the worktree and the screen it was on: a session, a file,
  a diff, or one of the Worktree screen's tabs or the views More opens (Chops,
  Bots, and Workflows), scrolled to where it was.
  Workspace shows until the list has been read. After a reconnect the page
  never left its screen, and an open file or terminal stays at its place though
  it is read or drawn again.
- **Going into a worktree again**, by a tap on its row, shows its last tab with
  the session, file, or diff last open on that tab, also when Back had closed
  it. A session that shows this way is seen, as one opened by a tap is (issue
  815).
- **What is remembered per worktree:** the tab or view, the last session,
  file, and diff, what Changes is compared with, the Files tab's open folders
  and its search (the text, whether it is open, by name or in the text, and
  Whole word), the Pull request tab's folded sections, and where each list,
  file, diff, and terminal was scrolled to. The Workspace list's own place is
  remembered too. The Files tab and the File screen keep their places in
  their own refs (`places` and `fileTop` in `src/phone/use-files.ts`), which
  read and write the worktree's place (`topsOf` and `topRef`).
- **What is not, on purpose:** a commit message, the Commit and New worktree
  screens, the commit history and a commit opened from it (issue 818), a file's Preview choices, the Issues screen and an issue opened
  from it (issue 919), the Views sheet and the sheets of Chops and Workflows,
  where the Chops, Bots, and Workflows lists were scrolled to (they open at
  their top), a file's diff opened from its Diff button (the file shows), and a
  file's Previous and Next, which come back once it is opened from a list
  again, the start sheet, the conflict sheets, the connection log, and an
  arena's screen, its comparison, and its Keep sheet (issue 920). A
  screen that is not remembered opens Workspace. A search left open comes back
  open only when the worktree opens on its Files tab, so the desktop is not
  asked to search a worktree's text until the tab shows.
- **The editor is never reopened.** The app comes back to the File screen as
  it reads, never to the editor, so nothing typed is put back over the file or
  over a newer draft. An edit not saved yet is this phone's draft (issue 823),
  which the File screen offers with Restore and Discard as always. While a
  draft of the file is kept, a file that is gone does not fall back to the
  list unsaid: the screen stays and offers the draft.
- **Scroll places.** The Sessions, Changes, and Workspace lists and a diff are
  put back by the row that was at their top, so rows that came or went above
  it do not move them. The Files tab's lists and a file are put back by their
  pixels, as those screens keep their places, once what they show has been
  read. A terminal at its last lines keeps
  following them. One scrolled up goes back to about the same lines: the place
  is a line number of the scrollback, which shifts when the desktop has dropped
  the oldest output or the columns changed. A session, file, or diff opened by
  a tap on its own row starts as a new one does, not at its old place.
- **What wins over it.** A tapped notification, a session's mark on Workspace,
  and a row's pull request open what they name; the "needs you" banner and the
  counts of more sessions open the Sessions tab. The page looks for a tapped
  notification before it shows the remembered screen, so a remembered session
  is not marked seen on the way. A pairing link goes to Confirm; cancelling it
  goes back to the desktop (issue 860), on the screen it was on before the
  link, or Workspace when there was none.
- **What is gone falls back one step**, with no error: a session, a file, or a
  diff to its tab, a folder to the ones that are left, and a worktree to
  Workspace. A file or a diff the person tapped still says when it is missing.
- **Where it is kept.** One JSON value in localStorage under
  `timber-phone-places` (`src/phone/places.ts`, through
  `PhonePlatform.places`), for the 50 worktrees used last. It holds ids, paths,
  the Files search, and scroll places, never what a terminal, a file, or a diff
  says, and it is never sent to the desktop. A change is written 250 ms later,
  and at once when the page goes out of sight. A part that cannot be read is
  left out. The worktrees are never pruned from a list read, since a list can
  lack one for a moment.
- **Disconnect and Revoke forget it**, with the saved desktop, and so does
  pairing with another desktop, once it has connected (`anotherDesktop` in
  `src/shared/phone/saved-desktop.ts`). Pairing again with the same one keeps it, and
  a pairing that fails or is cancelled changes nothing (issue 860).
- **The demo** remembers nothing and writes nothing: each worktree opens on
  Sessions.
- **No setting.** It is where the person was, as the folds are, not a
  preference.

### Not checked on a real phone

- That iOS runs the write when the home-screen app is swiped away: the page
  writes on `visibilitychange` and `pagehide`.
- The terminal's place after a real finger's scroll in its scrollback.
- The terminal's scroll place on reopening: no browser test checks it (see
  docs/verification/911-phone-reopen.md).

## Issue 920: arenas

A phone can follow an arena, compare two of its attempts, and keep one.
Starting an arena, or an attempt's agent, is done on the desktop, except for a
race started from [Dispatch](#issue-1094-dispatch-from-the-phone) (issue
1324). The board's race card opens its arena, and Back from there returns to
the board.

**In the list.** An arena's attempts sit together under "Arena <name>", as in
the desktop's sidebar, each named by its label. Both pages group the rows with
`groupArenaRows` in `src/mainview/arena-format.ts`. The header opens the arena.
A press and hold on the header does nothing: the colors of issue 912 are for
repositories and groups, and a color the desktop gave an arena's header is not
drawn on the phone. An attempt's row is a worktree's row, so a press and hold
opens its tag sheet. As in the desktop's sidebar, the plain rows of one tag
move among each other and an attempt does not move: it is never lifted, and its sheet's
Move up and Move down are off and say why (`whyFixed` in `src/phone/moves.ts`).

**The Arena screen** has one card per attempt: its label, its agent, its
status in the words of the desktop's dashboard
(`src/mainview/arena-dashboard-format.ts`), how long the agent worked, and how
the attempt differs from the arena's base. A tap opens the attempt's session,
or its worktree when it has none, and Back returns to the arena.

The time counts only while the agent reports Working, not while it waits for
you. The desktop keeps it as `worked` on the session, so it starts again at
zero for a new session. An agent that never reports its status shows no time.

**Compare changes** shows two attempts at once as one list of every file
either of them changed since the arena's base, with each attempt's line
counts, or "not changed". A tap opens the phone's diff of the file, with a
switch between the two attempts. Timber saves no base for an attempt, so the
desktop uses the commit the arena started from; the phone never names a ref.
When that cannot be used, the screen says that only uncommitted changes are
listed.

**Keep** opens a sheet first. It reads the comparison again, then shows the
exact `timber arena pick` command, which attempts are removed, and which
sessions end, in the sentences of the desktop's dialog (`describePick`).
Nothing runs before Keep is tapped there. Besides the desktop's sentences it
names the attempts that go with an agent asleep in them, since nothing can wake
that agent after. Keep is off until the comparison was read for this sheet. When
the connection goes and comes back, that answer is old: Keep is off again and the
comparison is read once more. When the command or the attempts that are removed
change in an open sheet, a tap in the 400 ms after does nothing, as right after
the sheet opened.

Keep is also off while this phone holds edits that are not saved (issue 823) in
an attempt that goes, or in the kept one when its folder moves. The sheet names
the attempt and the files, and offers "Discard these edits", which drops only
this phone's edits in those attempts: a file that was deleted or renamed since
has no screen left to do it from. Done's sheet does the same (issue 458), with
the same `useHeldEdits`. When the files named there change, the 400 ms start
again, for Keep and for that button. Edits that another phone
holds cannot be known, here or on the desktop: they stay on that phone, and a
pick that removes their worktree leaves them with nowhere to be saved. The same
goes for a pick made at the desktop, which does not know this phone's edits.

An arena that has a kept attempt keeps it. A sheet or a desktop dialog opened
before that cannot keep another one: the main process reads the arena again
first and refuses, before any other attempt's session ends. The same attempt can
be kept again, to finish a pick that could not remove everything.

The desktop's window runs the pick (`store.pickArena`), because the winner's
sessions sleep, move to the new folder, and start again there. The main
process asks it with the `askPick` request (`src/bun/window-pick.ts`). A
second pick of an arena is refused while one runs. When the window is not
ready, nothing runs and the phone says so. When no answer comes, the phone
says that what happened is unknown, and the list is read again.

A phone's Keep does not run while the desktop's window holds unsaved edits or
review text in an attempt it would remove, or in the winner when that takes the
arena's name: its folder moves, and its file tabs close with the old one. The
phone names the attempt and can tap Keep again. A Keep made at the desktop does
not ask this, as before. The window looks before any session sleeps. The main
process looks once more, after its waits and right before it ends a session and
runs Timber, from the folders the window last reported
(`Engine.reportUnsavedFiles`), and a third time after those sessions ended, which
takes a while. The phone then says which sessions ended and that no worktree was
removed. At both points it also stops a Keep whose phone
was removed or lost its connection while it waited (`asksAgain: true` in
`src/shared/phone/methods.ts`). The winner's sessions, which sleep before that, then
start again where they were, and the answer says so.

Each call is refused for a repository that is not in the app's list, and a
revoked phone is refused all of them, as any call. Keep needs no permission of
its own on the desktop, as Rebase and Chops need none.

**Not reopened.** The Arena screen, the comparison, and the Keep sheet are not
remembered (issue 911): the app opens on Workspace again.

### Not checked on a real phone

The screens were checked in a browser at phone sizes, upright and sideways,
in the demo. No real phone has opened them yet.

## Issue 917: bots

The Bots view opens with More and shows the bots of the worktree's repository
as the desktop's Bots view does, turns one on or off, and opens the session a
bot started.
Making, editing, and approving a bot, its log and skip list, the desktop's
"Needs you" items, and connecting Slack stay on the desktop.

- **What a phone is sent.** The desktop's window writes the rows in their
  finished words (`botOverview` in `src/mainview/bot-overview-format.ts`, from
  the same `botsPanelModel` its own view draws) and shares them with the main
  process whenever they change. The main process keeps the latest per
  repository in memory and answers `readBotOverview` from it, so a phone's
  read runs no Timber and its words cannot differ from the window's. A row is
  a name, its state, its summary, the problem, the newest log line with its
  time, the Slack line, whether it has a switch and is approved, what the
  switch does in the words of the desktop's tooltip ("Turn bug-fixer off. Its
  approval stays."), and the worktrees whose agent it started, each with its
  issue. Two shares at once are kept in the order they were made.
- **What a phone is never sent.** A bot's file and its path, digests,
  instructions, event texts, callers, and Slack app have no field in
  `BotOverview` (`src/shared/bot-overview.ts`), and the main process reads
  each field by name, so one added to a bot later does not go out by itself.
  Slack's tokens never leave the main process at all. Texts that others write,
  such as an error, a log line, Slack's reason, or an issue's title, pass
  `withoutSecrets` on both sides: it hides Slack, GitHub, Linear, and
  Atlassian tokens, socket addresses with their ticket, `Bearer` and `Basic`
  values, `sk-` keys, AWS access key ids, a Slack address that posts, values
  whose name ends in token, ticket, secret, password, or key, the two digests
  in the log line of a bot that takes an issue, and a password in an address,
  and cuts each text to 300 characters. A token is hidden also when a percent
  code, a color code, or a name stands right before it. An address is hidden up
  to its last `@`, and from its name on when it was cut before one. It knows
  those shapes only. Names do go out: a log line may
  say who called a bot in Slack, and the Slack line names a bot's owner, by
  their Slack id when the name is not known.
- **The switch.** `setBotEnabled` takes exactly a repository, a name, and on or
  off (`src/shared/phone/bot-params.ts`). Turning on has Timber list the bots
  first, and is refused unless the person approved that bot as it is now:
  approving means reading its file, on the desktop. So a phone never adds a
  made-up name to the saved approvals either. Right before the save that turns
  one on, the main process asks whether the phone is still paired and connected
  (`asksAgain: true` in `src/shared/phone/methods.ts`), so a phone removed while Timber
  lists turns nothing on. No permission in Settings guards the switch. Turning
  off always works, and
  closes the bot's Slack connection at once. A refusal passes `withoutSecrets`
  too, and says what is wrong: the bot waits for approval, its file is not
  valid, or it cannot run as it is. Each answer has the window read the bots
  again, so its row and its runner follow. The answer comes before that read
  ends, so the pressed switch waits until the bots are read again; the others
  wait only for the answer.
- **Live.** `botsChanged` names a repository whose bots changed, for a switch on
  either side, a new log line, a new session, or a Slack state. The phone reads
  when the view opens, at that event, on a pull down, and when it is connected
  again, not with each reload of the workspace. It never polls. A read also has the window read the
  bots again, at most once in ten seconds, so a file changed while the
  desktop's own Bots view is closed shows too, but only once a phone reads. Before the window's first read
  after a start the phone says "Reading the bots.".
- **After a reopen** (issue 911) Bots is shown again as the other views are, at
  the top of its list, and reads the bots anew.
- **The session.** The open agent sessions in the worktrees a bot started its
  agent in, newest first, also one the person started there, as on the desktop.
  One whose worktree is not in the phone's list is not shown. A session opens
  on the Terminal screen of its own worktree, and going back from there leads
  to that worktree, not to Bots, unless Bots was opened in it.
- **The demo** writes the rows from the mock engine's sample bots
  (`src/phone/demo-bots.ts`): `bug-fixer` is on and at work, `review-watcher`
  is approved and off, and the others show each other state.

## Notifications (issue 460)

A paired phone can be told when an agent needs you, when an agent finishes,
and when a terminal rings its bell (issue 825), with the phone's page closed,
through the phone's push service. Nothing goes through a server of ours. The
app has to be running: nothing is pushed while it is closed.

### Turning it on

- **On the desktop.** Settings, Phone, three switches under
  "Phone notifications": "Notify phones when an agent needs you"
  (`notify`), "Notify phones when an agent finishes" (`notifyDone`), and
  "Notify phones when a terminal rings its bell" (`notifyBell`). The first two
  are on by default (issue 1223) and the bell off. Each is disabled while "Let phones connect" is off, and is saved in
  `phone.json`. They are independent: finished can be on with needs-you off.
  The group's line says: "These need Let phones connect. A phone turns
  notifications on in its own Timber page, opened from the HTTPS address and
  added to the home screen." A paired phone with notifications on shows
  "Notifications on" and a "Send test" button, which sends one test
  notification. Send test needs "Let phones connect" on, not a Notify
  switch.
- **On the phone.** The "Notify this phone" row in the phone's Settings
  screen, always shown there (see "The phone's Settings screen" above). The
  page asks for notification permission only when the person turns the switch
  on, never on its own, since iOS allows the request only from a tap. The demo
  does not show the row.
- **Where it cannot work (issue 808).** The row has no switch. It says why and
  lists the steps that make notifications work when there are any.
  `pushAvailabilityOf` in `src/phone/push-state.ts` decides, in the order a
  person fixes things:
  - Not a secure context: "Notifications need the HTTPS address." The first
    step is to scan the code under Connect a phone, "Use it away from home",
    on the desktop. On an
    iPhone the three home-screen steps follow, also in a home-screen app made
    from the Wi-Fi address, since that icon stays on it. Elsewhere the second
    step is to pair there.
  - An iPhone in Safari on the HTTPS address: "On iPhone, notifications work
    in the Home Screen app.", then Share, Add to Home Screen, and open Timber
    from the icon, and press Connect there if it asks. The home-screen app has
    its own storage. These steps do not name the HTTPS address, since the page
    is on it.
  - A browser without push, or notifications blocked in the phone's settings:
    the reason only.
  - No Notify phones setting on, or Let phones connect off: "Turn on a Notify
    phones setting in Settings, Phone on the desktop."

### What is pushed

- **Needs you**, with no sound. The desktop's alert policy runs a second
  time for phones: a second `createAlertRunner` (`src/shared/status-notices.ts`,
  as #123 uses), rate-limited the same way, 10 seconds per session and status
  (`NOTICE_INTERVAL_MILLISECONDS`). A child task that needs you counts too.
  `phoneAlertSettings` builds the statuses from the switches.
- **Finished (issue 825).** Only the Done status counts. Error and crashed are
  not pushed. It goes through the same runner, so the same limit holds: one
  push per session and status in 10 seconds. An agent that reports no status
  never counts as finished, nor does a plain shell. The push says
  "In <folder>: Done" and never holds the agent's own message, which can come
  from the program's output: `withoutDoneMessage` (`src/bun/phone-push.ts`)
  drops the root status's message from the change the phones' runner hears,
  without changing what the desktop's notifications hear.
- **A terminal's bell (issue 825).** The session's scanner
  (`src/shared/program-status.ts`) reports a BEL that comes outside any
  sequence; a BEL that ends an OSC, such as a title, is not one, also when the
  sequence is split across parts. A BEL inside a DCS, APC, PM, or SOS string
  still counts, since the scanner does not follow those strings. Any session
  counts, a plain shell too, and a bell from the person's own typing, such as a
  shell's failed completion, counts as well. It is not a status, so it has its
  own limiter (`createBellLimiter`): at most one bell per session in 10
  seconds, and one inside the interval is dropped, not delayed. With Let phones
  connect or the bell switch off, a bell rings nothing and is not counted. The
  push is titled "<session name> rang its bell" and says "In <folder>:
  Terminal bell", with no terminal output. Output read again from what a kept
  session held, and a session taken over from the session host, never ring.
- **A crew run (issue 1514).** A second runner of the same kind
  (`createCrewAlertRunner`, `src/shared/crew-notices.ts`) mutes the same
  workers as the desktop's, by its own Settings, Notifications switch, and
  pushes what waits on you by "Notify phones when an agent needs you". Such a
  push's `session` is the notice's own id, which takes it back, and `open` is
  the session a tap opens: the repository's orchestrator, or the shell it
  left. `held` in `readPush` is null until the desktop has looked at the run,
  so a phone that connects just after launch closes nothing. A muted worker's
  bell still pushes, on the bell's own switch.
- **Even with the desktop in front.** The desktop does not notify for a
  worktree its window shows while the window has focus. Phones are pushed
  anyway, since a desktop left focused may have nobody at it.
- **Not a phone that shows the session (issue 826).** A phone shows a session
  when its Terminal screen for that session is open and its page is visible.
  Just before a push, the desktop asks that phone (`bridge.shows`, a
  `shownAsked` event answered with `answerShown`) and skips it when it says
  yes. It asks only a phone that follows that terminal, which the page does
  only while that Terminal screen is open, so any other phone is pushed with
  no question. The phone has 2 seconds (`SHOWN_TIMEOUT_MS`); no answer, a
  failed question, a closed socket, or a removed phone counts as not shown,
  so the push goes out. A locked phone, a page in the background, and every
  other paired phone are still pushed, and a phone is never kept waiting for
  another. The desktop asks instead of remembering, since a locked iPhone can
  be suspended before it says its page is hidden, and its socket can look open
  for up to two minutes. After the wait, the desktop reads again whether
  Let phones connect is on with any of the three triggers, whether the bell
  switch is on for a bell, and whether the phone still has its subscription.
  This holds for every trigger: Needs you, finished, and the bell. The test
  notification never asks. Checked here with a real page in a headless browser,
  not on a real phone.
- **The desktop stays quiet too (issue 1342).** Before the desktop shows a
  notification or plays a sound for a session's Needs you, Done, Error, or
  crashed, it asks every connected phone that follows that terminal, as a push
  does (`bridge.shownByAny`). If one says it shows the session, the desktop
  does neither. With no phone following the terminal, the alert is not
  delayed. Otherwise it waits for the answers, at most the same 2 seconds,
  which a suspended phone whose socket still looks open costs in full. While
  it waits, the notification the session had before is taken back. It then goes
  out only if its status still holds, was not seen, its worktree is not on
  screen in a focused window, and Settings still ask for it
  (`createDeskAlerts`, `src/bun/alert-actions.ts`). This has no switch and
  does not depend on the Notify phones switches. A chop's sound, a bot's
  notification, and a failing pull request's do not ask.
- **Switches.** Let phones connect and the trigger's own Notify phones setting
  must be on. The pusher itself also refuses a bell while the bell switch is
  off, whatever the other two say, and `setNotifyFor`
  (`src/bun/phone-pairing.ts`) sets one switch and refuses an unknown trigger. The bridge need not be listening at that moment. Turning
  Notify phones on can push a session that already needs you. `readPush` says
  `enabled` when Let phones connect is on with any one of the three, so a
  phone can subscribe with only a new trigger on; `phonesNotified`
  (`src/bun/phone-pairing.ts`) is that one answer, and the pusher uses it too.

### How it is sent

- The desktop makes its own VAPID key pair (P-256) on first need and keeps it
  beside the box key: the private key in the system keyring, or in
  `phone.json` without one (see [the keys](#the-keys)).
- Each push goes straight from the desktop to the phone's push service
  (Apple's, Google's, or Mozilla's). The payload is encrypted to the phone's
  keys with RFC 8291 (aes128gcm). The request carries an RFC 8292 VAPID token
  (ES256, valid 12 hours, with the project's GitHub URL as `sub`).
- Headers: `TTL` 3600 seconds, `Urgency` high, and a `Topic` made from a hash
  of the session id, so an undelivered push for the same session is replaced.
  A bell's topic is `<session>:bell`, so it never replaces a Needs you push for
  the same session, which agents often follow with a bell as they block. A
  clear (see "Taking a notification back") uses the topic of the alert it takes
  back.
- The payload is JSON `{ v: 1, title, body, session }`, kept under 3900 bytes.
  The title and body are the desktop notification's: the agent, its status,
  the worktree folder, and the agent's short message (not for Done). A bell's
  payload adds `kind: "bell"`; it is absent for every other push, so a Needs
  you payload is unchanged. The service worker shows a bell with the tag
  `<session>:bell`, so it does not replace a Needs you notification either,
  while `data.session` stays the plain session id and a tap opens it. An
  unknown or malformed `kind` reads as absent. A clear adds `clear: true`.
  Issue 828 adds two optional numbers to every push: `badge`, how many
  sessions need the person when the push was made, and `at`, the desktop's
  clock in milliseconds when it was counted (see
  [The icon's badge](#the-icons-badge-issue-828)). Both are left out while the
  desktop does not know its kept sessions yet.
- A 404 or 410 from the service drops that phone's subscription. A 403 does
  not: Apple and Google answer it for a bad or expired token too, as with a
  wrong clock on the desktop, so Timber warns and keeps the subscription. A
  key that does not match heals by itself, since the page compares keys on
  every connect and subscribes again. Failures are warned about without the endpoint, which is a
  capability URL and is never logged. Requests follow no redirects and time
  out after 15 seconds.
- Each paired device may carry `push` (endpoint, `p256dh`, `auth`, and, from
  issue 827, `clears: true` when the phone's worker takes a clear). Setting
  one removes the same endpoint from any other device. Revoke removes the
  device and so its subscription, and a revoked phone is never pushed.
  Disconnect on the phone tells the desktop to drop the subscription (best
  effort, 1.5 seconds, then the unsubscribe waits at most half a second more) and
  unsubscribes. A second tap while it runs does nothing. The fields are optional, so an older
  `phone.json` still reads. An older Timber that rewrites the file drops them:
  the switch then reads off, and the phone must turn notifications on again.
- On every connect the page reads `readPush` and mends its subscription
  without asking. It sends the subscription again, since endpoints rotate. If
  the desktop's key changed, it unsubscribes and subscribes again with the new
  key, when permission is already granted and the switch is on.

### The service worker

`src/phone/sw.ts` is built by `vite.phone.config.ts` as a second entry, at
`sw.js` on the page root, with no hash and no imports. It is registered with
scope `./` and served with `Cache-Control: no-store`.

- It shows a notification for every push, even one it cannot read: "Timber",
  "An agent needs you." Safari revokes a subscription after pushes that show
  nothing. The one exception is a readable push with `clear: true` and a
  session, which closes that session's notifications and shows none. It reads
  the shown notifications without a tag, since tags are not reliable on iOS,
  and closes those whose data names that session. `pushStep` in
  `src/phone/push-notice.ts` decides; a clear with no session shows the
  generic notification.
- Beside the notification or the clear, never instead of it, it sets the app
  icon's badge from the push's `badge` (see
  [The icon's badge](#the-icons-badge-issue-828)). A failure there never
  changes what the push shows.
- It has no fetch handler and caches no page.
- On a tap it saves the session id in the Cache API (cache `timber-push`),
  then focuses an open window and posts it a message, or opens the page.
- The page takes the saved id on load, when it comes back to the front, and
  on that message. Once connected and the workspace is read, it opens the
  session's worktree with that session's terminal. A session no longer there
  opens Workspace.
- A test notification opens the page only.

### Taking a notification back (issue 827)

A notification goes from every phone when its session is seen anywhere, or
stops needing you.

- **Seen.** A session opened on the desktop (a session coming forward in a
  window that shows with focus, by `openedSession` in
  `src/shared/attention.ts`; a change of busy worktrees alone does not count)
  or shown on any phone (the Terminal screen calls `seeTerminal` on open,
  after each reconnect, each time the page comes back, and, since issue 815,
  when the session turns into Done, Error, or crashed while the screen shows;
  never while it is hidden) clears its notification on the desktop and on every phone. A seen
  session is not told about again while its status holds; it is when it moves
  away and back.
- **A bell (issue 825)** is no status, so `createBellLimiter` keeps which
  sessions' bells were not seen. Seeing the session takes its bell back.
- **Stops needing you.** When the phones' alert runner withdraws a
  notification, because the session left Needs you or Done, the desktop clears it too, and
  the session's bell with it.
- **How a phone hears it.** A connected page gets the `noticeCleared` event
  (`{ session }`) and closes that session's notifications, using the worker's
  registration (it never registers one). The page also closes every
  notification whose session is not in `held` from `readPush` (the sessions
  that need you, were pushed as Done, or rang their bell, and were not seen),
  on every connect
  and when it comes back to the front, whether or not the desktop notifies.
  When `readPush` fails, or `held` is null because the desktop is starting and
  has not taken over its kept sessions yet, it closes nothing.
- **A clear push.** `PhonePusher.clear` sends a payload with `clear: true`,
  once for all of a session's alerts, only to a phone that was sent that session's alert and whose
  subscription says `clears`. The page says so only for the push service of
  Chromium browsers on Android (host `fcm.googleapis.com`, `takesClears` in
  `src/phone/push-state.ts`). Apple, Mozilla, and anything else are never sent
  one, and neither is a phone with the old worker, which would show it as "An
  agent needs you." Nothing is sent with Let phones connect or all the
  Notify phones settings off, to a revoked phone, or after quit. The pushes of one session go out in order, so a clear
  never overtakes an alert still being sent. The record of who was alerted is
  in memory only.
- **Quitting clears nothing.** The sessions may live on in the session host.

### The icon's badge (issue 828)

The home-screen app's icon shows how many sessions need the person.

- **The number.** Sessions shown as Needs you, the sessions' own or through a
  child task: `waitingCount` in `src/shared/session-status.ts`, which counts
  the sessions `isWaiting` is true for, as the desktop's own Needs you does. A
  session that was seen has lost its notification (issue 827) but still counts,
  and so does one opened and not answered. Done sessions and bells do not count.
  It is not `held` from `readPush`, which drops the seen and adds Done and bells.
- **Raised by a push.** `createPhonePush` takes an optional `waiting` function
  and asks it when it sends, so every push carries `badge` and `at`: a Needs you
  push, a Done, a bell, a clear, and a test. It answers null while the desktop's
  kept sessions are not known yet, and then both fields are left out. No push is
  ever sent just for the badge.
- **The worker.** `badgeStep` in `src/phone/push-notice.ts` reads `badge` and
  `at` and takes only a nonnegative whole number and a finite time. Anything
  else leaves the icon alone, and a bad number never makes the notification
  unreadable. 0 takes the badge off. Pushes held while a phone was offline can
  arrive in any order, so the worker keeps the `at` of the last push it applied
  in the Cache API (cache `timber-push`, its own request) and skips an older
  push. If the kept time is more than an hour, the push's `TTL`, newer than the
  push, the push is applied: none waits that long, so the desktop's clock was
  set back. Updates run one after another, since push events overlap. After
  setting the badge it tells every window (`{ t: "badge" }`).
- **Corrected by the open page.** `useBadge` in `src/phone/use-badge.ts` puts
  the live count on the icon on every change of the sessions, even to the same
  number, and again when the worker says a push set it, so a late push never
  stays over what the page knows. `badgeAction` in `src/phone/badge-state.ts`
  decides. It leaves the icon alone in the demo, while not connected, until the
  sessions were read since this connect (never the empty first list nor the old
  one from before a lost connection), while this phone's notification row is not
  ready, and where notifications are unavailable. A lost connection leaves the
  number as it is. It takes the badge off, with 0, when this phone's
  notifications are off or the desktop's are, since nothing could correct a
  number while Timber is closed. Forgetting the desktop (Disconnect, a revoked
  phone, an unknown phone) also takes it off and drops the worker's kept time,
  since another desktop has another clock.
- **Where it shows.** Per
  [WebKit's](https://webkit.org/blog/14112/badging-for-home-screen-web-apps/)
  and
  [MDN's](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Display_badge_on_app_icon)
  documentation, and not tested on a real phone: iPhone and iPad home-screen
  apps from iOS 16.4, with notifications allowed. Chrome and Firefox on Android
  do not have the API, and Android shows its own dot for an unread notification
  instead. Samsung Internet: the sources disagree, so the page and the worker
  look for the API and use it when it is there. Everywhere else nothing shows
  and nothing breaks.

### Setting up

Web push works only for a home-screen app opened from a secure page. Install
and pair from the HTTPS address through Tailscale. A home-screen app made from
the Wi-Fi http address cannot get notifications. Pushes arrive through the
phone's push service without Tailscale; tapping one needs Tailscale on to
connect to the desktop.

iPhone (iOS 16.4 or later):

1. On the desktop, turn on Settings, Phone, Let phones connect. "Notify phones
   when an agent needs you" is on unless you turned it off.
2. On the phone, open the HTTPS address with Tailscale on, then Share, Add to
   Home Screen. Open Timber from the icon and pair there, as above.
3. In Settings (the gear in Workspace's header),
   turn on "Notify this phone" and allow notifications when iOS asks.
4. Press Send test.

Android (Chrome):

1. On the desktop, as in step 1 above.
2. In Chrome over the HTTPS address, Install app, open it, and pair there, as
   above.
3. In Settings, turn on "Notify this phone" and
   allow notifications.
4. Press Send test.

### Known gaps

- An iPhone, or any browser not on Google's push service, with Timber closed
  keeps the notification until Timber is next opened there. Safari revokes a
  subscription whose pushes show nothing, so no clear push is sent (see
  [Meet Web Push](https://webkit.org/blog/12945/meet-web-push/) and
  [WebKit bug 248309](https://bugs.webkit.org/show_bug.cgi?id=248309)).
- Chrome may show its own generic notification once its allowance for pushes
  that show nothing is spent.
- A desktop restart forgets which Done and bell notifications were not seen, so
  a phone closes them when Timber is next opened on it.
- A desktop restart forgets which phones were alerted, so the clear push is not
  sent then. The phone clears when Timber is next opened on it.
- Whether an iPhone closes a shown notification from the page is reported by
  users to work from about iOS 18. That is unverified.
- No real phone was tested for any of this.
- The badge (issue 828): an iPhone with Timber closed keeps its number after the
  session was answered elsewhere, until the next push or until Timber is
  opened, since no push is sent for the badge. A push held while the phone was
  offline that lands after the page was closed again can leave an old number
  the same way. The badge needs this phone's notifications on, and is taken off
  when they are off. A seen session loses its notification (issue 827) but
  still counts.
- When Disconnect cannot reach the desktop in time, the phone still
  unsubscribes, but the desktop keeps the dead subscription and shows
  "Notifications on" until its next push is answered 404 or 410. Nothing
  arrives on the phone meanwhile.
- Nothing has been tested on a real phone yet. If iPhone push does not work
  over the HTTPS address, iPhone notifications wait for a native shell, and
  this issue covers Android. That is not yet known, since no phone has been
  tested.

## Issue 817: merge conflicts

A merge, rebase, cherry-pick, or revert that stopped on conflicts can be
finished from the Changes tab: keep one side of each file, then continue or
abort. Settings, Phone, "Let phones resolve merge conflicts" turns it off and
on; it is on at first (issue 1223).

- **The list.** Conflicted files are in their own group, Merge conflicts,
  before the rest. Under each are Ours and Theirs. One line says what they are,
  since it depends on the operation: in a rebase, Git's "ours" is the base and
  "theirs" is this branch's own commit.
- **Keeping a side.** Each opens a sheet with its commands: `git checkout
  --ours -- <path>` (or `--theirs`), then `git add -- <path>`. For a side that
  deleted the file it is `git rm -- <path>`. The whole file becomes that side,
  and edits already made in it by hand are lost, which the sheet says. A
  submodule is refused, with "Resolve it in a terminal."
- **Continue and Abort.** A bar over the list says which operation is in
  progress and how many files are in conflict. Once none is, it offers both,
  each with its command in a sheet, such as `git rebase --continue`. Abort is
  in the error color and says that every conflict resolved so far is lost. For
  a rebase so is every other uncommitted change to a tracked file, since `git
  rebase --abort` resets them; for a merge, cherry-pick, or revert so is every
  other staged change, and a file added with it is deleted (issue 1416). A
  list too long to read whole offers neither. A stash that conflicts has sides
  to keep and nothing to continue.
- **Git, not Timber.** Timber leaves a paused rebase to Git and has no command
  to continue or abort one, so these are Git's own. Continue runs the person's
  hooks and signing, as a commit does, and opens no editor, so each commit
  keeps its message. Git still takes lines that start with `#` as comments and
  drops them, and a message with nothing else fails. A rebase can stop again at a later commit, and the line
  over the list then says so.
- **The desktop decides.** The main process reads Git again and runs nothing
  when the file is no longer in conflict, when the file or the conflict changed
  since it was shown, when the commands are not the ones shown, when another
  operation is in progress, and, for Continue, while a file is in conflict. The
  commands and these decisions are in `src/shared/conflicts.ts`; nothing in
  `src/phone/` repeats them.
- **The switch.** While it is off the groups still show, with a line that says
  where to turn it on in place of the buttons. The bridge refuses the calls
  whatever the page shows.

- **What the switch is not.** It covers these two calls. Staging a conflicted
  file on the Commit screen marks it resolved as before (issue 454), and a
  paired phone can type any command into an open shell, so it guards against
  a slip, not against a phone that should not be paired: revoke that one.
- **Left to the desktop.** A submodule in conflict. A cherry-pick that keeping
  ours leaves empty: Continue fails with Git's advice to skip it, which the
  phone does not offer, and Abort works. A stopped `git am`, which the app
  shows as a rebase: both buttons fail with Git's words.
- **Known gap.** Continue and Abort check which kind of operation is in
  progress, not which one. If the rebase shown ends at the desk and another
  starts while the sheet is open, the tap applies to the new one.

Not checked on a real phone: the sheets, the bar, and turning the switch off
while a phone is connected. Editing a conflict by hand is not here (823).

## Issue 918: workflows

The Workflows view of a worktree lists its repository's named workflows as the
desktop's side panel does: in Timber's order, each with its name, its
description, and the agent it starts, in the same words
(`describeWorkflowAgent`). A workflow that starts no agent says why there, such
as "Starts no agent. None of the agents in Settings, Agents was found." Adding
and editing workflows stays on the desktop.

- **Start here** opens a sheet that starts the workflow on this worktree. It
  shows each step and its command before Run: the setup scripts, `timber open
  --setup --workflow <name>` for the worktree's path, and then the workflow's
  agent. "Run setup scripts" is on at first, since a workflow is its scripts
  and its agent, and the sheet says that scripts not safe to run twice may fail
  or change files. With it off, only the agent starts. On a primary checkout it
  is off and disabled, with the sentence the desktop's dialog says
  (`PRIMARY_NO_SETUP`, issue 1446), and no setup runs: the rule is `setsUp` in
  `src/mainview/setup-format.ts`, which the window uses too. The agent waits for
  setup when Timber's `wait_for_setup` says so for that workflow, as after New
  worktree: only while the page stays open and connected, which the step says.
  What came of the wait shows on Workspace, with the other waits, while the
  setup's terminal opens. Setup that does not start holds no agent back, with
  `wait_for_setup` too (issue 1406): the agent starts and its session opens,
  and a note on Workspace says setup did not start in the worktree. The
  session opens on the phone, and the desktop has it at once, since it is the
  desktop's own.
- **New worktree** opens the New worktree screen with the workflow picked. The
  screen has the desktop's Workflow field, also without the view, and passes
  the pick to `timber new` or `timber open`, to setup, and to the agent. A
  workflow that sets an agent or turns it off says so in place of the Start
  chips. One that sets none keeps the chips, on the repository's default agent.
  When the list cannot be read, or no longer has the workflow picked, the
  screen says so and Create worktree is off, so no worktree is made without it.
- **What was shown is what runs.** The request for a workflow's agent carries
  `shown`: the command line the phone showed, or null for a workflow that sets
  no agent, and then the name of the agent to start. The desktop compares it with
  the workflow as Timber gives it at the start (`workflowAgentOf` in
  `src/shared/open-request.ts`). When they differ, or Timber cannot say, the
  agent does not start. The desktop may then give the agent the id of a new
  conversation, as it does for its own starts (`--session-id <uuid>`, issue
  1043); the session's command shows it. This holds too for an agent that starts later, after
  setup, and for one started from New worktree. The start sheet then reads the
  workflow again, shows the new steps, and waits for another press, with setup
  off when it has already started. The sheet keeps the steps it opened with: a
  later read of the list never changes them.
- **What the phone learns.** `listWorkflows` answers what the window gets,
  the agent's command with its arguments included, since the sheet shows the
  command before it runs, as the desktop's dialog does. The arguments can hold
  tokens: the list names only the program, and nothing is logged or saved on
  the phone. The agent for a workflow that sets none is `newAgent` of
  `readChopOptions` (issue 916): the name of the repository's default agent, or
  why there is none, never a command or a path. A saved agent is therefore named
  without its command.
- **What the desktop checks.** `listWorkflows` answers only for a repository in
  the app's list. A workflow is sent by name, in Timber's own form
  (`isWorkflowName`), so it never reads as an option, and the command that runs
  is always the one the desktop reads from Timber, never the phone's. A removed
  phone is refused the list and the start, also one that waited behind the
  removal.
- **Not on the phone.** The desktop's New worktree dialog can start another
  agent in place of the workflow's (issue 769). The phone cannot.

The list is read when the view opens, when the saved agents or the repository's
default agent change on the desktop, with each reload of the workspace, and by
pulling it down. A workflow edited on the desktop shows at the next read: the
desktop hears of no change to a `.timber.toml`. The sheet is planned as the
desktop's Start workflow dialog is (`src/mainview/workflow-start-format.ts`),
the phone's own parts are in `src/phone/workflow-plan.ts`, and the view is
`src/phone/screens/WorkflowsPanel.tsx`.

The tests are `tests/phone-workflows-browser.test.ts` (the list, the commands, an
agent that changed, the demo, New worktree and Back, 44px targets, upright and
sideways), `tests/phone-workflows.test.tsx`, `tests/open-request.test.ts`,
`tests/phone-action-params.test.ts`, `tests/phone-handlers.test.ts`, and
`tests/phone-bridge.test.ts`. Checked in headless Chrome only, not on a real
phone.

## Issue 919: the issues board

The desktop's issues board of a repository, one column at a time.

- **How to open it.** The Issues row of an open repository on Workspace, first
  in its list before the worktrees (the desktop has one row for every
  repository since issue 1655). It is marked
  off, with the reason, while the phone is not connected. A folded repository,
  and one that is unavailable or could not be read, shows no rows, so none. The
  issue asked for a button on the repository's header; a row keeps the header as
  it was, where a fourth button left no room for a short name on a narrow phone,
  and it leaves room for more rows of a repository later.
- **What it shows.** A tab per column, with its count, then the two toggles
  (Current sprint, Assigned to me), search, and Filters. The column shown first
  is the first with issues. There is no swipe between columns: the row of tabs
  scrolls sideways itself, and a swipe from the edge is the phone's back
  gesture. Pull down to read the board again.
- **The same board as the window's.** Which list shows, its columns and counts,
  why there is nothing to show, and every filter come from the window's own
  functions: `src/mainview/issue-board-body.ts` (shared with `IssuesBoard.tsx`),
  `src/mainview/store/issue-board.ts`, and `src/mainview/store/issue-moves.ts`.
  `tests/phone-issue-screens.test.tsx` draws both and compares the names and the
  counts. A tracker that is signed out, offline, or not set up shows the window's
  words, Timber's reason, and the command that signs in.
- **Filters.** The quick filters: search, label, Blocked, and people, with the
  tracker when two are set up. What is chosen is this phone's own, kept until the
  page is closed, the phone is disconnected, another desktop is paired, or the
  demo is left, and it never changes the desktop's. The phone has no milestone, custom filter, or saved filter, so a
  desktop board narrowed by one of those shows fewer issues than the phone.
- **An issue** opens over the list, which keeps its place. Its fields, labels,
  what blocks it, and its pull requests show at once from the list; its
  description and comments come with `readIssueDetails`. All of it is the
  tracker's text, drawn as plain text: no Markdown, no pictures, and a link only
  for an address `webLink` takes. An issue of another GitHub repository on the
  Project opens in the browser, as on the desktop.
- **Start work** opens New worktree with Name filled with the issue
  (`github:42`), so Create links it and Timber names the branch, and Back returns
  to the issue. An issue that has a worktree offers Open worktree too. **It does
  not assign the issue**, which the desktop's Start work does: a phone's
  `newWorktree` has no `assign`. A closed issue has no Start work, since the
  desktop asks for an agreement first.
- **Move to** offers the statuses of the desktop's menu, each off with its
  reason when it cannot be reached, then shows the command before Run. After a
  move, whether it worked or not, the board is read again.
- **New issue, comments, and Assign to** came with
  [Issue 1166](#issue-1166-making-commenting-on-and-assigning-issues), and show
  only while the desktop allows them.
- **Left out**, since the phone cannot do them yet: labels, priority, sprint,
  milestone, Check out PR, and the List view.
- **What a phone may send.** `listIssues` as under Issue 821.
  `readMoveSupport` is exactly a repository and a tracker; `readIssueStatuses` a
  repository, a tracker, and a key of that tracker's shape. A move is
  `updateIssue` with exactly the repository, the key, and `{ tracker, status,
  anyDirection }`: a label, a field, and any other key are refused
  (`readIssueMoveParams` in `src/shared/phone/action-params.ts`; a comment and
  an assignee are requests of their own since issue 1166). It is a write,
  so one that was sent and not answered says it may still have run.
- **What the desktop checks.** Its tracker login reaches far more issues than a
  phone needs. So `src/bun/phone-issues.ts` remembers the issues `listIssues`
  answered to a phone, and `readIssueDetails`, `readIssueStatuses`, and
  `updateIssue` refuse any other without asking the tracker (`readIssueDetails`
  still answers for an issue a listed worktree links to). A GitHub number
  must also have been listed with this repository's own address, since a Project
  can hold the same number of another repository. The memory is shared by the
  paired phones, holds 5,000 issues over all repositories (the ones listed
  longest ago go first), and is empty when the bridge starts again. An issue that
  is refused says to refresh, which lists it again. A phone that was removed
  reaches none of these calls, as for every other.
- **Reads.** The board is read and changed by the window's own module
  (`src/mainview/store/issue-board-session.ts`, issue 1289), so reads run in
  its order, several at once where one does not need another; the page's engine
  gives each its turn and asks a busy desktop again. An open issue is read
  after the lists, since the desktop answers for one only once it listed it. A
  connection made again reads the board again and drops the answers of the one
  before. `src/phone/issue-board.ts` adds only what is the phone's: the column,
  the moves offered, and what is said on the board.
- **Long lists.** Only the column shown is drawn, a row draws again only when its
  issue changed, and rows off screen are not laid out (`content-visibility`).
- **The demo** answers every call on the mock engine.

### Not checked on a real phone

The board is checked in headless Chrome, upright at 390 by 844 and sideways at
844 by 390 and 568 by 320, with a column of 500 issues. How smooth that list
scrolls, the back gesture over an open sheet, and Safari's own pickers for the
label and the tracker have not been tried on a real phone.

## Issue 1166: making, commenting on, and assigning issues

Three more things to do on the [issues board](#issue-919-the-issues-board), with
the desktop's own requests and words.

- **The switch.** "Allow making and changing issues from phones and computers" in Settings,
  Phone, on the desktop, under "What phones may do". It is on at first (issue 1223). While
  it is off the board is as it was: no New issue, no Assign to, no comment box,
  and the bridge refuses the calls whatever a page sends. Move to needs no
  permission, as before.
- **New issue**, a button under the search, opens a sheet with a title and a
  description for the board's tracker. As on the desktop, a new issue follows
  the board's toggles: with "Assigned to me" on it is assigned to you, and with
  "Current sprint" on it goes in the sprint, unless Timber cannot set that
  sprint. The sheet says each in a line. After Create issue the board is read
  again and shows the column that holds the new issue, with "Created #101 in
  GitHub." over the list. When the list shown does not hold it, that line says so.
- **A comment** is written under the open issue's comments. Once it is posted,
  the issue is read again and shows it.
- **Assign to** offers the desktop menu's people and Unassigned. The one who has
  it is off. Assigning replaces everyone assigned with that one person, as on
  the desktop.
- **Each shows its command** before it runs, the desktop's own text. When the
  tracker or Timber refuses, the reason is shown in the desktop's words. An issue
  of another GitHub repository says why it takes neither.
- **What was typed is kept** when the sheet closes, a request fails, the
  connection drops, or the switch goes off, for each issue on its own. It is kept
  in the page's memory only (`src/phone/issue-writes.ts`), so a page that is
  loaded again, or a phone that disconnects from the desktop, starts empty.
- **Nothing is made twice.** Each press of Create issue or Comment carries an
  `attempt`, a random id. The desktop runs an attempt once
  (`src/bun/phone-attempts.ts`). When the answer is lost, the page never sends
  the write again: it says that it waits, and once there is a connection it asks
  `readIssueAttempt` how that attempt went. A desktop that does not know it never
  got it, was started again since, or has run many others, and the page then says
  to look in the tracker first. The desktop keeps the last 200 attempts, in memory.
  An assignment has no attempt, since the same one again changes nothing more.
- **What a phone may send** (`src/shared/phone/issue-params.ts`).
  `createIssue` is exactly the repository, `{ tracker, title, body }` with
  `assignee: "me"` and `sprint: "current"` or not, and the attempt: a label, a
  priority, a milestone, and any other key are refused. A comment is
  `updateIssue` with exactly `{ tracker, comment }` and an attempt, and an
  assignment with exactly `{ tracker, assignee }`. `listIssuePeople` is exactly a
  repository and a tracker. A title or a person is at most 1,000 characters and a
  description or a comment at most 16,000. A text that does not fit in one
  message is stopped on the page, with the reason.
- **What the desktop checks.** A comment and an assignment go only to an issue
  `listIssues` answered to a phone, as a move does, and a new issue only to a
  repository in the app's list. After those reads the desktop asks again whether
  the phone was removed or the switch turned off. A phone that only lost its
  connection does not stop a write that waits.
- **The demo** allows all three, on the mock engine.

### Not checked on a real phone

Checked in headless Chrome, upright at 390 by 844 and sideways at 844 by 390 and
568 by 320. Not tried on a real iPhone: the keyboard over the comment box and the
New issue sheet, and a connection that drops in the middle of a create.

## Issue 1164: waking a sleeping session

A session that sleeps on the desktop, put to sleep there or left from before a
restart, can be started again from the phone, by the desktop's own way of doing it.

- **No switch (issue 1221).** It had a permission, "Allow waking sleeping
  sessions from phones", off at first, so a phone showed nothing that slept. A
  paired phone can already start agents and type to them, so the switch is gone.
  A `phone.json` that still has it reads as before.
- **The Workspace list.** A worktree with sessions asleep says "2 asleep", and a
  snoozed one "snoozed".
- **The list.** Under the running sessions, "Asleep" ("Asleep, snoozed" in a
  snoozed worktree) lists what the desktop shows as sleeping chips there: agents,
  terminals, and multiplexers. A row has the agent's icon, the session's name,
  what starts, in the chip's words, and the command line that runs. The agent is
  named too when it was typed into a terminal. A new conversation's id is made
  only at the start, so it shows as `<new id>`.
- **One tap starts it** and opens it, unless the tab was left meanwhile. An agent that cannot go back to its
  conversation says so in its row, in the words the desktop prints when it
  starts.
- **Wake**, on the heading of a snoozed worktree, starts every one in turn and
  stays on the list. One that does not start does not stop the rest.
- **One that cannot start** says why under its row, with "Start fresh", which
  opens the sheet that starts a new session. So does one whose start failed. The
  sleeping one stays.
- **What a phone sends.** The repository, the worktree, the session's `index`,
  and the `key` it was listed with. Never a command, an agent, a conversation, or
  a restore tag. `openTerminal` still refuses `resume` and `restore`.
- **What runs is what was shown.** The key is a hash of the saved session, the
  words that run, the changes to the environment, and the folder. The desktop
  works out the start anew and compares it right before the program starts, with
  nothing waited for in between. Any change starts nothing and says to look again.
  Whether the phone is still paired is asked at the same moment.
- **Once.** The window's Start and every phone go through one
  `createSessionWakes` (`src/shared/session-wakes.ts`). A second request joins the
  start under way, or is answered the session that already runs. A start refused
  to one phone is refused to that phone only. A chip closed on the desktop while
  it starts leaves no session.
- **While an arena's pick runs** in the repository no phone wakes a session
  there, since the pick may move the folder.
- **Nor in a worktree on its way out** (see
  [Issue 1623](#issue-1623-nothing-starts-in-a-worktree-being-removed)).
- **What the phone learns.** The command line, which can hold words from Settings
  such as `env NAME=value`. A running session's record has always carried its
  command; this shows it before the start.
- **An answer that did not come.** The row says that the session may run. A
  second tap is safe: it is answered the same session.
- **Sideways and the demo.** The rows are at least 44px, upright and sideways.
  In the demo, the second worktree of timber has an agent, one whose conversation
  is gone, and a shell asleep.

## Issue 1623: nothing starts in a worktree being removed

While a worktree waits to be removed or is being removed, by the window's Done,
a phone's Done, or Clean up merged, the window turns off its terminal and chop
actions. A phone has no such switch, so the desktop refuses:

- `openTerminal`, whatever it starts: a shell, an agent, setup, a workflow, a
  multiplexer, or a typed command.
- `wakeSession`.
- `runChop`, also a prompt sent to an agent that already runs.

The phone says "Timber is removing this worktree already. Nothing was started.",
or "Nothing was sent." for a prompt to a running agent. The desktop asks its
record of removals (`src/bun/removals.ts`) before anything else, and again
right before the program starts, so a removal that begins before then stops it
too. For a session kept while the app is closed, one that begins while the
session host starts the program is not seen. A chop refused at once asks for no
approval and keeps none. The window's own calls are as before. A phone's
`openTerminal` also asks right before the program starts whether the phone is
still paired, as `wakeSession` does.

This is about starting a session and sending a chop. A phone's other writes into
a worktree, such as a commit, Pull or Push, a rebase, or a file save, do not ask.

## Issue 1093: the Orchestration row and board

A repository's Orchestration board, as the desktop has it (issue 1090), on the
phone. It is for looking, for getting to a worker, for
[answering](#issue-1236-answering-on-a-card) what waits, for
[Dispatch](#issue-1094-dispatch-from-the-phone), and for
[the orchestrator and its plan](#issue-1243-the-orchestrator-and-its-plan).

### The switch

- "Orchestration" is the first row of the phone's Settings. It is off at first
  and changes this phone only. While it is off, the phone looks and works as
  before.
- The row and the board show only while the desktop's own Orchestration is on
  too. While that is off, a note under the switch says to turn it on there. The
  note waits for the desktop's answer, and a lost connection keeps the last one.
- The choice is kept as `timber-phone-orchestration` in the page's storage. It
  belongs to the paired desktop: Disconnect and pairing with another desktop
  turn it off. Worktree colors stay through both, since they are only a look.
- The demo has a switch of its own, off at first and never saved.

### The row

Orchestration is under Issues in each open repository, and folds away with it.
It says "1 needs you" when a worker does. It counts nobody until the
repository's arenas were read, since an arena's attempt is no worker. It counts
a quick fix (issue 1233) by the repository's `readDispatches`, read with the
list and told after (`src/phone/workspace-reads.ts`).

### The board

- The groups, their order, names, and counts, the summary, and the
  workers-at-once line come from the desktop's own functions
  (`src/phone/orchestration.ts` over `src/mainview/orchestration-format.ts` and
  `src/mainview/dispatch-queue-format.ts`). Since issue 1654 the desktop also
  puts a worker in Needs you for a review, a message, or a merge that waits
  for you; the phone's board does not yet (issue 1657).
- Upright, each worker is a square card and the board scrolls down. A merged
  issue is one line, and a queued one a line with its command and its buttons
  under it. Sideways, the same cards are one row that scrolls
  along, and queued and merged issues are squares too.
- Open goes to the worker's Terminal screen, or to its worktree when it has no
  session or is merged. Pull request goes to that tab. Back returns to the
  board, at the card that was first in view. Done and Discard go to Workspace,
  as they do for an arena's attempt.
- While something is read, the board says so, and it says "No workers yet" only
  once everything was read. "Creating the worktree for" an issue shows as on the
  desktop, since such an issue is in no group yet.
- A quick fix dispatched without an issue (issue 1233) shows as on the desktop:
  a card with its brief as the title, and a line while it is queued. The brief
  itself crosses the bridge with the dispatched workers and the queue. Copy
  brief is the desktop's alone.
- A race (issue 1324) is one card, as on the desktop: each agent's attempt and
  state, its `timber crew ask` questions under it, "Open" for each, what the
  orchestrator recommends, and "Open arena", where Keep picks. An agent's own
  question takes its answer in its session, not on this card. Upright the card
  is as tall as its agents need; sideways it is a square that scrolls inside.

### What the phone reads

- `readShowOrchestration` answers whether the desktop shows Orchestration.
- `readDispatches` answers the queue, the limit, and the dispatched workers of
  a repository in the app's list. A phone gets null for any other, and for all of
  them while Orchestration is off at the desktop. What went wrong with a dispatch
  is left out (`dispatchesForPhone`), since it can hold what a command printed,
  and so is what a worker reported and was answered. Only the names of the
  plan's workers that did not start are sent (`notStarted`, issue 1560). What the
  orchestrator recommends of a race is sent (issue 1324).
- Issue titles come from `readIssue`, one after another, once for each time the
  board opens.
- The last lines come from `subscribeTerminal`, as on the Terminal screen. Only
  cards in view are followed, the first four at most (`MAX_SUBSCRIPTIONS`), once
  the board has stayed still for 300 ms, and one is asked for after another
  (`src/phone/screen-pool.ts`). A card keeps its last lines after that. The
  board never counts as having seen a session.
  A card followed has a full-screen program draw its whole screen again, as the
  Terminal screen does (issue 1123), so it does not show a few digits alone.

### Not checked on a real phone

- Turning the phone with the board open: the home-screen app has been seen not
  to turn at all (issue 954). The board was turned in headless Chrome only.
- How smooth the board scrolls with four agents printing.

## Issue 1236: answering on a card

What waits to be answered shows on the board's cards, so the person clears it
without opening a terminal. See docs/design.md, Phone orchestration, for how it
looks.

### The two kinds

- **The agent's own question** (issue 1163's reader and `answerTerminal`). The
  card reads it from the rows of the terminal it already follows for its last
  lines (`src/phone/follow-lines.ts` gives the pool a screen to read), so it
  shows only on a followed card: the first four in view. Needs you is the first
  group. A tap sends the choice's digit with the number of the last output the
  phone drew, so the desktop refuses it once anything else was printed, and the
  reader asks again only while the same question is there.
- **A `timber crew ask` question** (`src/shared/crew.ts`). The desktop's list of
  them is read after the workspace list and told on each change. An answer names
  the session and the question's id, so it cannot land on another question, and
  the first answer wins. It shows on a card with no session too.

### Rules

- Either shows only while Orchestration is on at the desktop. The phone's
  "Answer buttons" switch does not gate the board.
- An answer from anywhere takes the question off the card: the terminal's
  output and state for the agent's, `crewQuestionsChanged` for a crew one. A
  command ended in the terminal takes its crew question off about half a minute
  later, as on the desktop.
- A connection lost after an answer was sent is told as not known, never as not
  sent (`answerCrewQuestion` waits as a write does). What was typed is kept
  while the page is open.
- Who may answer a `timber crew ask` question is the desktop's setting (issue
  1242). One held for the orchestrator shows no answer controls on the phone
  either, and the desktop refuses an answer sent for it from an older page.
  Otherwise whoever has the phone paired may answer, as they may type into a
  session. A worker's report is not sent to a phone.

### Not checked on a real phone

- The keyboard over a card held sideways. The layout was measured in headless
  Chrome, which shows no keyboard.

## Issue 1529: waiting messages

A message that waits for a worker (issue 1239; docs/design.md, Follow-ups) is
on the worker's card, upright and sideways: its words, who it is from, why it
waits, "Remove", and the Send button the desktop's card has. The card's part is
the desktop's own (`WaitingFollowUp`), without Edit and Hold.

- `readFollowUps` answers the list for a repository in the app's list, and
  `followUpsChanged` tells it again. While Orchestration is off at the desktop
  the read answers nothing and a press is refused.
- A press is sent once. Why it was refused is told over the cards. When nobody
  heard whether it was done, the board says so and reads the list again. A
  second press, from this phone or the desktop, finds the message gone or being
  typed, so it is never typed twice.
- The messages take the place of the agent's last lines, in the card's one
  scroller, under what the worker asks. So a message that waits only because
  the agent works hides those lines for that turn.
- Merged and queued lines show none. A race's card shows none either, so a
  message written on the desktop for one of its agents is seen there alone.
- Needs no permission: a paired phone may type into a session already.

Not checked on a real phone.

## Issue 1243: the orchestrator and its plan

The desktop's orchestrator tile and plan card (issues 1229 and 1238), on the
phone. See docs/design.md, Phone orchestration, for how they look.

### The orchestrator's card

- It is first on the board whether or not one runs. It stands for the
  conversation the desktop's tile would: the marked orchestrator running, then
  one asleep, then an agent of the primary checkout. That conversation is no
  worker. A phone does not know which sleeping sessions the desktop keeps as
  the orchestrator, so `readOrchestrator` says whether one sleeps.
- It has no Start or Stop. Plan starts it, and Open goes to its session, where
  the terminal's own controls are.
- A sleeping one is woken on the Sessions tab, as any sleeping session is
  (issues 1164 and 1221).

### Plan work

- A goal, ticked open issues, or both, checked as the Plan box checks them.
- A running orchestrator takes the plan (`planWithOrchestrator`, which names
  the session shown). An agent typed into a terminal gets it pasted with no
  Enter, and the screen says so with a button that opens the session.
- With none, `openTerminal` starts one with the plan. The request carries the
  agent and command the screen showed. The desktop works both out again, and
  refuses when either differs, when an orchestrator sleeps, or when none can
  start. It fills in its own model and effort.
- Ticked issues must be in a list answered to a phone, as for Dispatch.

### Merge when ready

- The plan card and Review plan have the desktop's tick, "Merge when ready"
  (issue 1554), drawn by the same component. `changeCrewMerge` turns it on or
  off for the approved plan. Approving from Review plan carries it.
- It needs no permission of its own, as approving a plan does not, and is
  refused while Orchestration is off or once the phone was removed.
- A worker's card says where its pull request stands, shows the command that
  runs, and has "Do not merge this one".

### Deciding

- `decideCrewPlan` names the plan and revision shown, and the desktop's runner
  refuses it when the plan is another by then. The phone reads the plan again
  after every decision, also one that was refused or got no answer.
- A decision waits its turn behind other work of the repository, and an
  approval creates its issues one at a time. The runner asks in its own turn,
  and before each issue, whether the phone is still paired and allowed.
- An approval with a task that creates an issue needs the permission to create
  issues from the phone (issue 1166). The key of a "Use an issue" task may be
  typed freely, which is wider than Dispatch's rule of listed issues: the
  orchestrator that proposed it could name any key too.
- A plan goes in one message of at most 64 KiB. A plan too large to send is
  read and sent back on the phone, and approved at the desktop. Twelve tasks
  with briefs near the 4000 character limit are too large.
- A phone is told of no sign-in, so a task barred by one is refused by the
  desktop, with why.
- **The approved plan collapses** (issue 1513) as on the desktop (docs/design.md,
  The orchestrator's plan): its heading is a button at least 44px high, in the
  same words and from the same component. This phone keeps its own choice, as
  plan ids by repository path in localStorage under
  `timber-phone-collapsed-plans` (`src/shared/collapsed-plans.ts`, through
  `PhonePlatform.collapsedPlans`), so it holds over a reload and does not move
  the desktop's. Disconnect forgets it, and the demo's is never saved.
- **Clear plan** (issue 1560) is beside the "Approved plan" heading, open or
  collapsed. It asks first, in a sheet: no worker stops, the approval ends,
  reviewers close, and worker events the orchestrator has not read are
  dropped. The sheet counts the tasks not handed out, still running, and that
  did not start, leaving out a count of zero. A queued task is in none of
  them: the sheet says that it stays in the queue. While the phone has not read
  where Dispatch stands, it says that running and not started are not known.
  The desktop keeps its single press.
- The clear is `decideCrewPlan` with the plan's id alone, and needs no
  permission. A plan replaced since the phone showed it is not cleared: the
  desktop refuses, and the phone says why, or the open sheet says so and offers
  only Close. A clear with no answer says that it is not known whether the plan
  was cleared, and the plan is read again, at once or on reconnect.
- **A task that did not start** says so on the phone too, and Clear plan counts
  it. A phone is told only those workers' names (`notStarted`), never the
  failures, which hold what commands printed. The desktop keeps failures since
  it started only, so after a restart such a task reads "Not queued or
  running" on both.

### Rules

- All of it shows and works only while Orchestration is on at the desktop.
- The plan is read when the board opens and on each connection, and told on
  each change after.

### Not checked on a real phone

- The keyboard over the fields of Review plan and Plan work, and turning the
  phone on them. Both were turned in headless Chrome only.

## Issue 1094: Dispatch from the phone

Dispatch from a repository's Orchestration board, and Start now and Remove on
its queued issues. It lives inside Orchestration, so it shows only while
Orchestration is on on this phone and at the desktop.

### The screen

- "Dispatch…" is at the foot of the board, and in the header sideways. It opens
  "Dispatch issues": the open issues of a tracker with a tick each, "Workers at
  once", the commands under "Runs on the desktop", and Cancel and Dispatch at
  the foot.
- The notes ("Starts now", "Waits for #51"), what can be ticked, and the
  commands come from the desktop dialog's own functions
  (`src/phone/dispatch-plan.ts` over `src/mainview/dispatch-format.ts`).
- With a crew saved, "Crew" is over the list, as in the desktop's dialog (issue
  1237). Crews are made and edited on the desktop.
- A ticked issue shows its workflow, its agent, and, for an agent that takes
  them, Model and Effort, as the desktop's dialog has them, or "Model fixed by
  the command: opus". The model list is Timber's, read through
  `listArenaModels`. The desktop's saved agents are chips, on the repository's
  default agent. One that is not found or cannot start is off, and a line says
  why. A workflow that sets an agent names it, and "The workflow's agent" is a
  chip before the others: any of them may take its place, and then gets the
  workflow's prompt. When there is no default agent, none is chosen, the desktop's
  reason shows, and Dispatch is off until one is picked. A workflow that turns
  its agent off offers the chips with none chosen, as the desktop's dialog does.
- With an implementer in the picked crew (issue 1231), a row starts on it,
  with its model and effort, over a workflow that sets its agent too.
- With a label rule of that crew for the issue (issue 1240), a row starts on
  the rule's agent, model, and effort, and says which label chose it. Until the
  desktop's agents are read, the row waits.
- Under "Runs on the desktop" are each issue's `timber new`, then setup, each
  agent's command with the model and effort chosen, and any prompt sent to it.
- A saved agent Dispatch does not offer (issue 1232, Cursor) has no chip, and
  one line says why. A row on it, as the default agent or as a workflow's own
  command, says why and "Pick another agent.".
- A ticked issue has a "Race" box (issue 1324), as the desktop's dialog has.
  With it ticked, the workflow and the one agent give way to two or more
  agents, each with its model and effort, "Add agent", and "Remove" once there
  are more than two. An agent that cannot race is off in the list and a line
  says why: not found, not offered, a command with its own arguments, path, or
  config folder, or a Timber that does not run it in an arena. They are judged
  by the desktop's rules (`src/mainview/race-format.ts`). With a Timber that
  has no arenas, the box is off and says so. "Runs on the desktop" has the
  race's `timber arena new` and what follows it.
- A request too large for one message is not sent: Dispatch is off, and a line
  says to tick fewer issues or to use the desktop.
- The issues are read when the screen opens and again for a new connection,
  apart from the Issues screen's own list. The limit is sent only when it was
  picked here, so one changed at the desktop meanwhile stays.

### What the desktop runs

- The phone sends names: each issue's tracker and key, a workflow or none, an
  agent or none, perhaps a model and an effort level, and perhaps the limit.
  Any other key is refused, so there is no command, prompt, base, or branch to
  send. A model or level that cannot be read is refused.
- A raced issue (issue 1324) sends `racers` instead: from 2 to 8, each a saved
  agent's name with perhaps a model and an effort, beside no agent, workflow,
  model, or effort of the issue's own. Anything else in one is refused.
- With each issue goes `shown`, a digest of the command and prompt the phone
  showed for it (`src/shared/phone/dispatch-shown.ts`; a digest, so the largest
  dispatch still fits one message). The desktop computes it again from its
  saved agents and the workflows as they are now. When they differ it starts
  nothing, says what changed, and the phone reads both again. A race's digest
  is of each attempt's tool, model, and effort (issue 1324). It is only
  compared, never run or kept. A queued issue that starts later uses the
  settings of that moment, as one dispatched at the desktop does.
- The desktop runs its own Dispatch, on the one queue it keeps, so closing the
  phone changes nothing, each issue is assigned, and two devices that dispatch
  the same issue make one worktree.
- `src/bun/phone-dispatch.ts` refuses the whole request, and starts nothing,
  while Orchestration is off at the desktop, for an issue that no list answered
  to a phone held (as for the issues board), for an agent the desktop does not
  offer or cannot start, and for one whose start is not what the phone showed.
  The desktop's own check refuses a workflow Timber does not list.
- Those reads can take a while, so the desktop asks again right before it
  dispatches: a phone removed meanwhile, or Orchestration turned off, starts
  nothing. A phone that only disconnected, as a locked one does, still
  dispatches.
- Start now and Remove take one issue that is in the queue now. A held one
  (issue 1232) says why on its card and has Start now off. Giving it another
  agent in place is the desktop's alone: the phone can remove it and dispatch
  it again.
- A phone cannot dispatch a quick fix (issue 1233): `dispatchIssues` takes no
  `fixes`, so a brief typed on a phone is never sent to an agent. It can start
  or remove one that the desktop queued, named by its branch alone.
- A phone needs no permission of its own for this, as for New worktree.

### When the connection drops

A dispatch or a change is sent once. When it was sent and no answer came, the
board says that it may still have run, and nothing is sent again. The next
connection reads the queue again, so the board shows what started, and an issue
that is queued or has a worktree cannot be ticked.

An issue that Timber refuses later leaves the phone's queue without a reason,
since what went wrong is not sent to a phone (see above). The desktop's board
says why.

### Not checked on a real phone

- A race's fields and its card (issue 1324): they were measured in headless
  Chrome only.
- The phone's own pickers for the tracker, the crew, a workflow, the effort,
  a race's agents, and Workers at once.
- Typing a model with a phone keyboard open over the list of models.
- Scrolling a long list of issues over the buttons at the foot, with the
  phone's safe areas, and turning the phone with issues ticked.
- Locking the phone, or losing Wi-Fi, right after Dispatch.
- A dispatch with a real tracker and real agents.

## Issue 949: typing straight into the terminal

The Terminal screen has no text box. A tap on the terminal opens the
phone's keyboard, and what is typed shows at the terminal's own cursor, in a
plain terminal, in Claude Code and Codex, and in any other program. This was a
switch, off at first, until [issue 1157](#issue-1157-one-key-row-and-no-text-box)
made it the only way.

### How a phone's keyboard becomes keys

- **A hidden field.** The keyboard needs a field to type into, so there is one
  nobody sees (`#terminal-typing`). xterm's own is not used: it misses and
  doubles letters on phone keyboards. After each change the page compares the
  field with what it held before, and sends Backspaces for what went and the
  text that came (`src/phone/typing-field.ts`, `src/phone/direct-typing.ts`).
  Autocorrect, swiped words, emoji, accents, and a word still being composed all
  arrive that way, once. The caret is kept at the field's end; a selection the
  keyboard makes of what was typed is left, so that what it inserts replaces it
  ([issue 1359](#the-phone-keyboards-own-dictation)).
- **Backspace always has something to delete.** The field begins with 64
  spaces that are never sent, so a held Backspace goes on past what was typed
  here. The field starts over after Return, a key of the row, or a paste, since
  the text before the terminal's cursor is not known then.
- **One letter goes as a key.** An agent's menu can be answered with "1". A
  whole word goes to an agent as a bracketed paste, since an agent reads many
  letters at once as a paste anyway. Backspaces count whole characters for an
  agent and code points for a plain terminal, as each deletes.
- **Return** is Enter. To an agent it waits 100 ms after the last letter: Claude
  Code takes a carriage return read together with text as a line break (issue 865).
- **Autocorrect** is on for an agent and off in a plain terminal, where it
  would change commands.
- **The cursor** is drawn even though xterm never has the keyboard, and the pane
  follows it sideways while you type, until you scroll.
- **What does not open the keyboard:** a tap on a link, a scroll, a tap that
  stops a glide, and a long press, which selects.

### The key row

Its order is under [Issue 1157](#issue-1157-one-key-row-and-no-text-box).

- **Clear** empties the prompt. For Claude Code and Codex it sends `^K` and
  forward delete, then `^U` and forward delete, 100 times each, which empties a
  prompt of many lines wherever its cursor is. Anywhere else it sends `^E` and
  `^U`. Neither stops an agent or clears the screen.
- **Ctrl and Alt** hold for the next key, the keyboard's Return included: Alt and
  Return is a line break to an agent.
- **Paste** is there because an iPhone offers no Paste for a field that is not
  seen. Where the page may not read the clipboard, a box opens to paste into.
  Several lines are one paste where the program asks for that, and otherwise run
  line by line, as on the desktop.

### Dictation

The words show over the keys while you talk, and go to the terminal's cursor
once, when listening ends. Stop sends its interrupt first, so they stay. They wait there for Return.

### Pictures and files

- A file goes into the prompt by itself once it is on the desktop
  (`sendUploads` with `enter: false`), beside the words. Claude Code and Codex
  show a picture there, and Backspace removes it. A plain terminal gets the path,
  quoted. Until then it is in the tray, where Remove drops it.
- One Return sends the words and the pictures. Pressed while a file uploads, it
  waits, says "Return waits for the files, then sends.", and goes one second
  after the last file, which is how long an agent may need to read it. Typing,
  Clear, or Stop drops a waiting Return, and the page says so. A file that failed
  blocks it until Retry or Remove.
- An agent that did not ask for bracketed paste is not at its prompt, so a file
  is not typed there. It stays in the tray with the reason, and Return tries again.

### Why a picture arrived as its own message

With the text box of before, the attach button did not end dictation. The quiet
time then ran out behind the phone's picker and sent the words alone, and the next
Enter sent the picture alone. Attach now ends listening, and the words stay. A Return pressed after a picture was
chosen but before the phone handed it over waits as well.

### A lost connection

Typing is never sent again. When a key could not be sent, or was sent and never
answered, the page says "What you typed last may not have reached the terminal.
Look before you type it again." A file whose answer was lost leaves the tray and
is not tried again, since it may be in the prompt already.

### The screen and the keyboard

The screen is laid over exactly the part of the page that still shows
(`visiblePart` in `src/phone/keyboard.ts`): see
[Issue 1157](#issue-1157-one-key-row-and-no-text-box).

### Not checked on a real phone

Everything above was checked in headless Chrome at a phone's size, and the bytes
against Claude Code and Codex on Linux. Not known yet: what the iPhone's, Gboard's,
and Samsung's keyboards do with the hidden field (autocorrect on Return, held
Backspace, swiping, the keyboard's own dictation, dragging the cursor), and whether
the gap above the keyboard is gone in Safari and in the home-screen app.

## Issue 954: a pinch, and turning, on a real phone

### A pinch on the terminal

Two fingers on the Terminal screen make its text bigger or smaller. Until
[Issue 1160](#issue-1160-a-swipe-through-the-history-and-a-pinch-with-no-switch)
this was behind a switch in the phone's Settings; what the phone kept of it is removed.

- **While the fingers move** the text is drawn once a frame, in tenths of a
  pixel, from 8 to 24. When one lifts it goes to the nearest whole size, which
  is kept in the same place as the "Aa" buttons' (`src/phone/pinch.ts`,
  `src/phone/terminal-pinch.ts`).
- **Fit to width** ends with a pinch, as it does with the buttons. From a fit
  size under 8 the pinch ends at 8 or more. A pinch that ends at the size it
  began at leaves the fit as it was.
- **The place stays.** The row at the top stays there, or the last lines do when
  they were in view. Two fingers that move the same way do nothing, a third finger changes nothing, and after a
  pinch the pane does not scroll until both fingers have lifted.
- **It is never a tap or a press.** The second finger ends both, so no keyboard
  opens, no link opens, and no text is selected. While text is selected two fingers do nothing.
- **The page's zoom.** On every other screen a pinch zooms the page. When the page
  is zoomed already, two fingers on the terminal are left to the browser, so the
  page can be zoomed back out there.
- **The desktop's terminal is never resized by it** (issue 1220). The lines are
  wrapped at the new size once the fingers lift.

### Turning

- **Found in the code and repaired:** a page that was pinch zoomed while the
  keyboard was open, and then turned, kept the keyboard's height from the way it was
  held before. The Terminal and the file editor were then a strip of the screen
  with a gap under it. A zoomed page that was turned is now measured anew
  (`viewportReader` in `src/phone/keyboard.ts`).
- **Not found:** why the home-screen app did not turn. Nothing in the page holds
  it upright. The manifest sets no `orientation`, and adding one would not help
  by what is documented: MDN's compatibility data lists the member as not supported
  in Safari on iPhone, and Chrome on Android follows the phone's rotation setting
  without it. So this is still to be seen on a phone.

### Not checked on a real phone

Checked in headless Chrome with real two-finger touches. Neither fault was
reproduced on a phone, so their causes there are not known. A person with an
iPhone and an Android phone still has to check, in the browser and in the
home-screen app:

- That a pinch changes the text smoothly, with no page zoom,
  keyboard, or selection, and that a swipe that becomes a pinch behaves.
- That "Aa" and Fit to width work, and that a pinch zooms the other screens and
  back out.
- That every screen turns and turns back with the rotation lock off, with
  nothing under the notch, no gap, and the place, the typed text, and the text
  size kept, with the keyboard open and closed.

What Timber says of a screen that does not turn, and what it repairs after a turn, is in
[Issue 1159](#issue-1159-an-iphone-that-does-not-turn).

## Issue 1159: an iPhone that does not turn

Reported: turned sideways, a real iPhone kept the screen upright. No iPhone was
used for this work, so no cause is confirmed. What the code and the published
sources say (read on 2026-12-22):

- **Timber does not hold the page upright.** The manifest sets no
  `orientation`, and nothing calls `screen.orientation.lock`.
- **A manifest without `orientation` is not the cause.** The test page of
  [WebKit bug 322083](https://bugs.webkit.org/show_bug.cgi?id=322083) is a
  home-screen app whose manifest has none either, and that bug is about what
  happens after it turned. So none was added. WebKit reads the member, but Apple does
  not publish what iOS does with it.
- **First to rule out: Portrait Orientation Lock.** It keeps Safari and the app
  upright alike ([Apple](https://support.apple.com/118226)). A page cannot read
  it, so Timber cannot tell when it is on.
- **In the home-screen app only, iOS itself can be at fault.** An app can freeze
  after the phone was turned in another app, until it is closed
  ([211062](https://bugs.webkit.org/show_bug.cgi?id=211062)).

### What the phone says

On an iPhone or iPad the phone's Settings has the row "If the screen does not
turn", above Disconnect. It says to turn off the rotation lock. In the
home-screen app it also says to close the app and open it again, or to use Timber
in Safari; to do the same, with the phone upright, when a turn leaves an empty
strip; and to leave the app and come back when the keyboard covers the text (`TURN_HELP` in `src/phone/turn-repair.ts`). It is help and
has no switch. Other phones do not have the row.

### What is repaired after a turn

These are open WebKit bugs of home-screen apps. A Safari tab and other phones are
left as they were, but for the height below zero.

- **A page left shorter than its window**, with an empty band and taps that land
  beside what they touch (322083, reported from one iPhone Duo). Its height says
  this only sideways, since upright `clientHeight` can stay short of a page that
  fills the screen ([issue 1187](#issue-1187-an-empty-band-under-every-screen));
  a page that starts below its top counts both ways. The page is looked at every half
  second for 4 seconds after it opens, after a turn, when the app comes back, and after a
  text field is left. Two equal looks that find it short write the viewport tag
  without `viewport-fit` and put it back after 50ms, which made iOS lay the page
  out again for the reporter; at most twice each time. It never happens with a finger down, in a
  text field, or while pinch zoomed (`watchTurns`).
- **The height of a keyboard that is closed**, kept after a turn
  ([259902](https://bugs.webkit.org/show_bug.cgi?id=259902),
  [218983](https://bugs.webkit.org/show_bug.cgi?id=218983)). While no text field
  has the focus the keyboard counts as closed, so the Terminal and the file
  editor fill the page (`viewportReader` in `src/phone/keyboard.ts`).
- **A height below zero** for a few seconds after turning back
  ([336381](https://bugs.webkit.org/show_bug.cgi?id=336381)) would have made the
  Terminal 0px high. It now counts as no keyboard.

### What a page cannot repair

- After a turn and back, iOS may not tell the app of its keyboard at all, so the
  field can be covered (336381). Leaving the app and coming back helps; the
  Settings row says so.
- The page and its window can both end 82px short after a turn, on an iPhone Duo,
  until the app is closed and opened again
  ([336399](https://bugs.webkit.org/show_bug.cgi?id=336399)). Nothing the page
  reads differs from a smaller screen.
- An app opened, or come back to, while the phone is already sideways can be 59px
  too short with no sign of it
  ([336512](https://bugs.webkit.org/show_bug.cgi?id=336512)), and may not be
  told of the keyboard ([336511](https://bugs.webkit.org/show_bug.cgi?id=336511)).

### Not tried on an iPhone yet

With the rotation lock off, in Safari and in the home-screen app: that every
screen turns and turns back, and that the place, the typed text, and the text
size are kept with the keyboard open and closed.

## Issue 1187: an empty band under every screen

Reported on 2026-12-22: in the home-screen app every screen ended about 62
points above the bottom of the iPhone, upright with the keyboard closed, with an
empty dark band under it, about as high as the clock area. No iPhone was used
for this work. What follows was read on 2026-12-26.

**Measured by others, on one iPhone with iOS 18.2**
([the measurements](https://github.com/LivingSparks10/ios-pwa-status-bar-gap)).
In a home-screen app with `viewport-fit=cover` and the `black-translucent`
status bar, as this page has, the app opens with its viewport short by the
clock area: `innerHeight`, `clientHeight`, `100%`, `100dvh`, and
`visualViewport.height` are all short, so comparing them finds nothing wrong
(which is why issue 1159's repair did nothing here). `screen.height` and `100vh`
are whole. With `html, body { height: 100vh }` iOS grew the viewport to the
whole screen 0.4 to 0.9 seconds after opening. Sizing the screens themselves
taller did not help, and neither did rewriting the viewport tag.

**Reported by others, on iOS 26 and 27.** The same band, 62 points on a screen
of 874 (812 are used), is [WebKit bug 301994](https://bugs.webkit.org/show_bug.cgi?id=301994),
open again, with no repair from Apple. One reporter there says no element of the
page can reach the band, and the author of the measurements above says it may be
a different fault. We found no report of anyone trying the `100vh` root there, so
this repair may not help on those versions.

**Not confirmed.** That this is the cause on our iPhone, and that the repair
works there.

**The repair** (`src/phone/styles.css`). Only in an iPhone's or iPad's
home-screen app, which the stylesheet tells by `-webkit-touch-callout` and
`display-mode: standalone`, `html` and `body` are `100vh` high with
`overflow: hidden`. The screens stay `100dvh`: they follow the viewport when it
grows, and where it does not, they look as before and nothing is off the bottom.
A Safari tab and other phones are as before. It has no switch, and an app
already on the home screen gets it the next time it opens.

### Not tried on an iPhone yet

In the home-screen app: that every screen reaches the bottom, with only the home
bar's area kept clear, at the first start, after coming back from another app,
after the keyboard closes, and after a turn; that taps land on what they touch;
that sheets and dialogs reach the bottom too; that nothing jumps in the first
seconds; and that on a screen other than the Terminal the header is not left
under the clock once the keyboard closes. Note the iPhone model and the iOS
version: the version says which of the two groups above the phone is in.

## Issue 1157: one key row, and no text box

The text box, its x, and the Enter button beside it are gone for every phone,
also one that had "Type straight into the terminal" off. There is no switch to
bring them back: the page removes the old choice (`timber-phone-direct-typing`)
when it opens. The one box left is on the Paste sheet, and only where the
browser does not let the page read the clipboard.

- **One row.** `FOOT_KEYS` in `src/phone/terminal-keys.ts` is the whole row, as one
  list: File, Enter, voice, Ctrl, Clear, Esc, Tab, ^C, the arrows, the other keys,
  Paste, and the keyboard button. The row scrolls sideways, and the keyboard button
  stays at its right end while it is the last key, so the keyboard can be opened from
  anywhere in the row. A person can arrange the row
  ([Issue 1158](#issue-1158-arranging-the-key-row)). The voice button is not drawn where the page cannot dictate.
- **Dictated words wait for Enter.** "Send dictated words after a pause" is gone
  with the box: words at the terminal's cursor have waited for Return since issue
  949. The pause now only ends listening.
- **Where the screen is.** The Terminal screen is always `position: fixed` over the
  part of the page that shows, with the keyboard open or closed. An iPhone may push
  the page up under the clock as its keyboard opens and leave it there after, and a
  bar of its own may cover the foot with no phone keyboard open; both are followed.
  Any part less than the tallest seen at this width is followed. A part 60px less
  than that means the keyboard is open, and only then is the home bar's padding left out.
- **When it is read.** At every resize and scroll of the visible part, and also when
  the page comes back from another app or the phone turns, at once and once more half a
  second later, and half a second after a field gets or loses the focus, since an iPhone
  may say its new size late or not at all. In an iPhone's home-screen app a page with no
  text field in focus counts as whole, whatever it says (see
  [Issue 1159](#issue-1159-an-iphone-that-does-not-turn)). When the keyboard closes, and at each of these readings
  while it is closed, a page left moved up is scrolled back to its top.
- **The hidden field** sits near the top of the screen, so an iPhone has less reason
  to push the page up to show it.
- **The bar with the arrows and the check mark** over the iPhone's keyboard is iOS's
  own, and a web page cannot remove it. That waits for a native app (issue 462).

### Not checked on a real phone

Checked in headless Chrome at a phone's size, with a stand-in keyboard. A person with
an iPhone still has to check, in Safari and in the home-screen app:

- That no text box shows, also on a phone that had the switch off.
- That typing shows at the cursor in Claude Code, Codex, and a shell.
- That the row is within 8px of the iPhone's own bar as the keyboard opens and
  closes, while typing, and after switching to another app and back, with nothing
  covered and nothing under the clock.
- That with the keyboard closed there is no large empty space over or under the row.
- That the keyboard's own dictation and the voice button type at the cursor.
- That File and Enter work from the row.

## Issue 1158: arranging the key row

The Terminal's key row can be arranged on each phone: keys moved, removed, and added,
File, Enter, voice, and the keyboard button too. It is on at first. "Rearrange the
key row" on the phone's Settings screen turns it off and on; while it is off the row is the
default one and a hold on a key does nothing, also when a row was arranged before.

- **The Settings key** (issue 1192) is not in the default row. It is among the keys
  to add.
- **Where it is kept.** On this phone only (`timber-phone-key-row`, through
  `PhonePlatform.keyRow`), saved at each change, and never sent to the desktop.
  Disconnect does not forget it, as it does not forget the text size.
  `src/phone/key-row.ts` reads it: names it does not know and doubles are dropped, and
  a row with no key left is the default one. The default row is saved as no keys, so a
  key that a later version adds comes to it. In an arranged row it is in the list of
  keys to add.
- **Starting.** A finger that rests 500 ms on a key that is on (`PRESS_MS`). The words
  heard by dictation are typed first, as for any key, a held Ctrl or Alt is let go, and the phone's keyboard closes,
  so nothing can be typed while the keys are arranged. Words that the desktop still
  turns from speech are typed when they come, and an Enter pressed before that waits for
  a file still goes when the file is in. The keys are then drawn as tiles that
  jiggle and are no buttons, so a tap on one sends nothing.
- **Moving.** A finger that rests 150 ms on a tile lifts it (`LIFT_MS`), and a quicker
  swipe scrolls the row. It is a second press, not the hold that started it. The lifted
  tile follows the finger, the others make room, and the row scrolls while the finger
  is within 28px of its ends. Let go, it is saved. A second finger, a page
  that goes out of sight, or a scroll the browser took over breaks the drag off
  with nothing moved (`src/phone/key-touch.ts`).
- **Removing and adding.** Each tile has a minus. The last key left has none, since a
  row with no key could not be held. The plus opens a sheet with the keys that are not
  in the row, and "Reset to the default row". An added key goes to the end, or before
  the keyboard button when that ends the row. The keyboard button stays in place at the
  right end while it is the last key, and scrolls with the others anywhere else.
- **Ending.** Done, or a touch anywhere outside the row and its sheet. That touch still
  does what it does: Back goes back, and a tap on the terminal opens the keyboard. The
  focus going outside ends it too, as with a real keyboard's Tab, so the field that
  types into the terminal never has the focus meanwhile.
- **Without dragging.** On the Settings screen "Change the keys" lists the row from its
  left end down, each key with Up, Down, and Remove, then the keys to add, and Reset.
  This is also the way for a screen reader.
- **Voice** is not drawn, and is not among the keys to add on the Terminal screen, where the page cannot dictate. It
  keeps its place in the row.
- **Reduce Motion.** Nothing jiggles, and everything else is the same.

### Not checked on a real phone

Checked in headless Chrome with real touches. No iPhone was used. A person with an
iPhone still has to check, in Safari and in the home-screen app, with the switch on:

- That a hold starts the jiggle, with no text selected and no menu of the iPhone's.
- That a tile follows the finger, and the row scrolls at its edges and under a quick swipe.
- That minus, plus, Done, a tap outside, and Reset work, and no key reaches the terminal.
- That File, Enter, voice, and the keyboard button can be moved and removed.
- That the row is still there after the app was closed.
- That the list in Settings does the same.
- That with Reduce Motion on nothing jiggles.

## Issue 1160: a swipe through the history, and a pinch with no switch

A swipe on the Terminal screen used to slide xterm's screen about in its pane, and
never reached what the session printed before: xterm 6 has no touch handling. Now
the page hears the finger itself. There is no setting: the issue decided that both
gestures work for everyone.

- **The browser scrolls and zooms nothing on the terminal.** The pane has
  `touch-action: none`, and the listeners for moves are not passive. While the page
  is zoomed already, as from another screen, the fingers are left to the browser there,
  so the page can be moved and zoomed back out.
- **One finger, one way.** Past the 10px of a tap a swipe is up and down or sideways,
  whichever it began as, until the finger lifts (`src/phone/swipe.ts`,
  `src/phone/terminal-swipe.ts`). Sideways it moves the pane, for lines wider than the
  phone. A second finger ends it, and so does a selection's drag.
- **The history and the pane are one page.** Up, the pane goes to the top of xterm's
  screen and then the history follows; down, the same the other way
  (`src/phone/terminal-scroll.ts`). In the history the pane holds the part of a row
  that is scrolled past, so the text follows the finger by pixels. Where the whole
  screen fits in the pane there is no room for that, and it goes a row at a time.
  xterm draws a new line one frame later, so the pane waits for it (`onRender`).
- **The glide.** It goes on at the finger's speed over its last 100 ms and slows by
  about two thirds every 400 ms. A touch stops it, and that touch is no tap. A finger
  that rested before it lifted leaves none.
- **A program that scrolls by itself** gets the mouse wheel where the finger is, when
  it asked for it (mouse tracking 1000, 1002, or 1003), in the form it asked for
  (`src/phone/terminal-wheel.ts`). The rows of its screen that the
  pane hides come into view first. A program on the alternate screen that did not ask
  is told nothing: xterm's own arrow keys for such a program are not sent. Nothing is sent while
  the session takes no input. It goes to the session directly, not through the typed
  output, which would send a waiting Return too early.
- **How far a turn goes** (issue 1492). Claude Code and Codex scroll one row of their
  own for each turn, so their wheel turns once for each such row the finger travels. The
  phone wraps an agent's screen again (issue 1220), so one row of the agent's is often
  more than one of the phone's: the phone counts the rows its screen has for each of the
  program's, and never less than one. Any other program, other agents included, gets
  one turn for three rows, as many scroll about three. Claude Code scrolls further by
  itself when turns come fast, so on lines that are not wrapped a drag of half a second
  moves about three times as far as the finger, and a flick about four times; a slow
  drag matches it.
- **Reading back.** New output leaves the view where it is. A round button with an
  arrow at the bottom right, "Go to the newest line", shows while the newest line is
  out of view; a tap goes there and follows again. Typing keeps the place since
  [Issue 1491](#issue-1491-typing-keeps-your-place). A program that was
  scrolled itself, or is on the alternate screen, has no such button: only it knows
  where its newest line is. While text is selected its wheel is not turned, since output waits.
- **Back to the fitted size.** After a pinch a "Fit to width" button shows at the top
  right until it is tapped or a size is chosen with "Aa". When the terminal is opened
  again later, Fit to width is in the "Aa" row.
- **A pinch or a selection in the history keeps the place.** xterm keeps its place in
  pixels and does not count them again for a new text size, so every jump to a line
  goes through `goToLine`, which asks again until the line shows.

### Not checked on a real phone

Checked in headless Chrome with real touches. No iPhone was used, and Claude Code and
Codex were not swiped on a phone: only the turns a swipe sends were replayed to them
(issue 1492, [its record](verification/1492-phone-wheel-rows.md)). A person with an iPhone still has to check, in Safari and in the
home-screen app:

- That a swipe goes back through the history and forward to the newest line, smoothly and
  with a glide, in Claude Code, Codex, and a shell, and never slides the view about.
- That a swipe in a full-screen agent scrolls the agent, and in `less` with no mouse types nothing.
- That a pinch changes the text smoothly, and the page is never left zoomed or shifted.
- That neither opens the keyboard nor selects text, and both work with the keyboard open.
- That the two buttons do what they say, and that the size is still there after the app was closed.

## Issue 1161: a session at the phone's width, and a tap that moves the cursor

One switch on the phone's Settings screen, on at first and kept on that phone
(`src/phone/terminal-switches.ts`). The other switch this issue added, "Fit
terminals to this phone", made the desktop's terminal as narrow as the phone.
Issue 1220 removed it: the phone wraps the lines for itself, and the desktop keeps
its size.

### Tap to move the cursor

With the switch on, a tap in the text being typed moves the program's cursor there, and
opens the keyboard as every tap does. The page sends the arrow keys that a person would press
(`src/phone/cursor-move.ts`), worked out from what the program drew. Wherever that is not
certain, nothing is sent.

- **Claude Code and Codex** draw their prompt between two rules, with a mark before the
  first row. The way goes to the row's first column, up or down, and along the row. A
  menu has no such prompt, so a tap there sends nothing. While the word at the cursor starts
  with `/`, `@`, `$`, or `#`, a list may be open, and no key goes up or down. Nothing goes left of the
  text: Left on an empty prompt opens another screen of both. Nothing at all is sent while the
  prompt holds a picture or a long pasted text (`[Image #1]`), which one key steps over, or across a word that starts
  with `/` or `$`, which Codex may keep as one piece.
- **A shell**, or another program with a line editor, gets Left and Right within its line,
  over the rows the terminal wrapped. It must have bracketed paste on, which a shell turns
  off while a command runs: `cat` would print an arrow key as text. macOS's own bash 3.2
  never turns it on, so nothing is sent there. Nothing is sent on the alternate screen or
  while the cursor is hidden. While any text stands below the line nothing is sent either: it
  may be the list that Tab opens, where an arrow picks another completion. A tap across two
  blanks side by side sends nothing, since they may be one tab character.
- **Other agents** get nothing, since their prompts were not looked at.
- **Suggestions are not taken.** Right at the end of the typed text takes the grey
  suggestion that shells and agents show there. So text behind the cursor counts only
  when the cursor was seen past it, in the same colors. Text that stood behind the cursor
  before the screen was opened is not known, and a tap in it goes to the cursor's place at most.
- **Not too early.** Nothing is sent while what was typed last does not show yet, a Return
  waits, a word is composed, Ctrl or Alt is held, or dictation has words to type.
- **Easy to see.** The cursor has a 2px ring in the focus color around it. Claude Code hides the
  terminal's cursor and draws its own at the same place, which gets the ring too.
- **In view while typing.** In a prompt taller than what the keyboard leaves, the cursor's row
  stays in the pane, not only the last lines.

### Not checked on a real phone

Checked in headless Chrome with real touches, and the arrow keys by hand against Claude Code
2.1.355, Codex 0.179.0, bash, and zsh on Linux. No iPhone was used. A person with one still has to check, in Safari and in
the home-screen app, with the switch on:

- That a tap in what was typed moves the cursor there in all three, and opens the keyboard.
- That the ring is easy to see and stays in view while typing a long prompt.

## Issue 1163: answering an agent's question

With "Answer buttons" on in the phone's Settings, the choices of the question an agent
waits on show as buttons between the terminal and the key row, and a tap types that
choice's digit. The switch is on at first and stays on the phone, also after Disconnect,
as the key row does. With it off the Terminal screen reads no question and shows no
button. The Orchestration board's cards do not follow it
([Answering on a card](#issue-1236-answering-on-a-card)). The desktop has no switch for
it: a paired phone may type into a session already.

**Where the choices come from.** Claude Code 2.1.355 and Codex CLI 0.179.0 were run on
2026-12-22 and what they print was recorded (`tests/fixtures/agent-questions`). Both
report `blocked` with the kind `permission` or `question` over OSC 7501. Neither sends the
choices there, so the phone reads them from the screen it draws
(`src/shared/agent-question.ts`), only while the agent says that it waits, and only in
these forms. The desktop's Orchestration cards read with the same code (issue 1228), so a
form added there is answered on both:

| Agent | Question | Read from | A digit |
| --- | --- | --- | --- |
| Claude Code | Permission, plan | The rule over the dialog, the numbered choices, "esc to cancel" | Answers at once |
| Claude Code | One answer of several, and "Submit answers" | The same, with "enter to select" | Answers at once |
| Codex | "Would you like to ..." | That line, the choices, "Press enter to confirm or esc to cancel" | Answers at once |
| Codex | "Question 1/2" | That line, the choices, "tab to add notes" and "enter to submit" | Answers at once |

No buttons show for any other agent, and none for these: a question with several answers
(a digit only ticks one), Claude Code's "Do you trust this folder" (it has no digits), a
dialog cut off by a short terminal, and any state where the digit would be text in a field:
notes in Codex, or in Claude Code a cursor that is not on the mark in front of a choice.
"Type something else" and "Tell Claude what to change" open such a field, so they get no
button. A new version of an agent that draws its question otherwise shows no buttons until
its form is added here.

**One tap, one digit.** The phone sends `answerTerminal` with the session, the digit, the
number of the last output part on its screen, and a short hash of the question. The
desktop types the digit only when all of this holds (`whyNoAnswer` in
`src/shared/terminal-answer.ts`):

- The program runs and says that it waits, and the app has no chop of its own to type there. A prompt that waits is no reason: it goes in only once the agent is idle (issue 1209).
- Nothing was printed after the part the phone saw.
- The last thing typed in the window or on a phone is a second old, or three when nothing
  was printed after it. Focus reports, mouse moves, and the wheel, which a swipe turns, do
  not count.
- This question was not answered already.

An agent that waits still prints, a blinking dot or the window's title, so the phone may be
a part behind. It then reads its screen again, and asks again for up to 4 seconds, only
while the same question shows. When it does not hear back it says so and never asks again.
A question that just showed takes no tap for half a second, so a second tap never answers
the next one. The buttons go when the agent goes on, whoever answered, and while the phone
is not connected.

What is left: an agent that changes its question by itself, at the moment the digit is on
its way to it, gets the digit for the new one. Typing has the same gap. And two dialogs
that are the same to the letter, with no report between them, count as one question: the
second gets no buttons.

In the demo, the "Tests" session in timber's fix/macos-portability asks one while the
switch is on.

### Not checked on a real phone

- With "Answer buttons" on in the phone's Settings, open a session whose agent asks, and
  tap an answer: it is answered once, and the buttons go. Upright and sideways.

## Issue 1209: a tap on a choice in the terminal

A tap on a choice an agent draws in its terminal answers the question. It works with
"Answer buttons" on or off, and goes through the same checked `answerTerminal` as the
buttons do. Nothing is read, and no tap does anything here, unless the agent says that it
waits.

**What a tap does.** `src/shared/question-taps.ts` reads the screen the phone draws and
says, for each choice, its cells and the next key it takes. A label wrapped over several
rows, on the phone or on the desktop, is one choice. On a card of Grok Build or OpenCode,
only the block of rows over its foot holds choices, numbered from 1 with none left out, so
a numbered list in the question's own words is not tappable. When Timber cannot tell for
certain what a key would do, the choice is not tappable.

| Agent | Question | A tap |
| --- | --- | --- |
| Claude Code | Permission, plan, one answer of several, "Submit answers" | Types the digit |
| Claude Code | "Do you trust this folder?" | Arrows to the choice, then Enter |
| Claude Code | Several answers | A digit ticks a box; "Submit" or "Next" takes arrows and Enter |
| Claude Code | The choice that takes typed text | Opens its field and the keyboard |
| Codex | Permission, "Question 1/2" | Types the digit |
| Grok Build | Question, one answer or several | A digit; the typed choice opens its field; "submit" sends the ticked boxes |
| OpenCode | Question, one answer or several | A digit; "tab" goes to the next question; "submit" sends what was reviewed |

Claude Code 2.1.358, Grok Build 1.0.116, and OpenCode 2.4.1 were run on 2026-12-27 against
a stand-in for their model, and what they drew was recorded
(`tests/fixtures/agent-question-taps`). Codex draws what it drew for issue 1163. Not
covered, and tracked in Coding-M8s/timber-app#1387: Cursor CLI, Antigravity, Copilot, Pi, Amp,
Qwen Code, Codex's trust screen (Codex reports nothing while it shows), Grok Build's
permission dialog, and OpenCode's permission dialog.

**Several keys for one tap.** A key that does not answer is a step: an arrow, a box's
digit, a key that opens a field or goes to the next question. After one, the phone sends
nothing more until its screen shows what the step did: the mark on another row, the box
ticked, the field open, the next question. When it does not show within 2 seconds, the
screen says so, nothing more goes, and the next tap waits as after any typing. A sent key
is never sent again. Taps made meanwhile wait their turn, and are dropped when one before
them fails or anything else is typed, also one whose finger is still down.

**A tap that does not go says why.** A box lost that way would be left out of "Submit", so
for a second after one, "Submit" and "Next" of a question with several answers take no tap,
and the reason stays on the screen.

**What the desktop checks** is what [issue 1163](#issue-1163-answering-an-agents-question)
lists, with two changes. A step does not mark its question answered. And the answer to a
step says which input it was; the next key from the same phone names it (`after`) and does
not wait the second or three after typing, unless something else was typed in between.

**Typed text.** The keyboard opens inside the tap, before the field does. What is typed or
dictated meanwhile is kept, and goes once the field shows. When it does not show, it is
dropped, so a digit meant as text never picks a choice. Stop still goes at once.

**What picks nothing:** a swipe, a pinch, a long press, a tap that stops a glide or ends a
selection, a tap on a link, a tap in the first half second of a question, and a tap under
whose finger another question or row came. A finger that goes down while output is being
drawn is read against the question as last drawn, and counts only when a drawn screen shows
the same choice in that place: at the lift, or, when that too was being drawn, the first one
drawn after, before any key goes. A box ticked elsewhere while a tap on it, or on "Submit", is on its way makes that
tap send nothing.

**A program that asked for the mouse** gets one press and one release at the tapped cell,
when the tap moved no cursor. It gets none while its agent says that it waits, or while
an agent's screen looks like a question, also a dialog Timber cannot read: a card with
circles or boxes, or a last row such as "esc to cancel". It gets none while output is
being drawn, and none for mouse reports in pixels, or past column or row 95 in the oldest
report form, where the phone cannot say the cell truly.

**What is left.** The gap of issue 1163 remains: an agent that changes its question by
itself, as a key is on its way, gets the key for the new one. OpenCode's digits are not
tappable while its typed choice has the focus, which it shows only by color. A question
with several answers takes no tap in OpenCode on a terminal too narrow for its foot on one
row. "Next" in a question with several answers counts as its answer: going straight back to
that question with the desktop's keys leaves it without taps, and the desktop refuses it
too. After typing your own answer to a Claude Code question with one answer, use the keys
to pick another choice: a tap does not.

### Not checked on a real phone

Checked in headless Chrome and with recorded screens only. A person with a phone can
check, with Claude Code running:

- Tap a choice of a permission question: it is answered once. Upright and sideways.
- In a question with several answers, tap two boxes and then "Submit" without pausing.
- Tap "Type something else" and type: the keyboard comes up and the text goes into the field.

## Issue 1192: Settings from every screen, and a Settings key

- **The switch.** "Settings on every screen" on the phone's Settings screen, on at
  first. It is kept on this phone only (`timber-phone-settings-everywhere`), in the
  demo too, and Disconnect does not forget it. With it on, every header has the gear:
  a worktree and its tabs, the Terminal, a diff, Commit, the commit history and a
  commit, a file and its editor, New worktree, the issues and an issue, the
  Orchestration board, its plan screens, and Dispatch, an arena and its comparison, and
  Add repository.
  Workspace keeps its gear either way. Welcome and Confirm, before pairing, have none.
- **Over the screen.** From those screens Settings opens over the screen, which stays
  as it was and takes no tap or focus meanwhile (`src/phone/use-settings-over.ts`).
  Back, by the button or the phone's gesture, closes it, with the place, the typed
  text, the open terminal and its text size kept. The keyboard closes, dictation
  stops, and a selection in the terminal is let go as it opens. A change of screen,
  such as a tapped notification or Disconnect, closes it. The back gesture closes
  only what is on top: Settings, and then the issue or sheet under it
  (`src/phone/use-back-closes.ts`).
- **At once.** A change shows on the screen when Settings closes. A change of "Tap to
  move the cursor" draws the terminal anew, at the same place.
- **What goes.** Turning Orchestration off over the Orchestration board, Dispatch, Plan
  work, or Review plan leaves Workspace underneath, since that screen is gone then, and
  what was chosen or typed on it with it.
- **The terminal underneath** is still followed, so the desktop counts its session as
  shown and seen, as under the connection log.
- **The Settings key.** It can be added to the key row (issue 1158) and is not in the
  default one. It shows the gear, and opens Settings over the Terminal whether or not
  the switch is on, also while the terminal takes no input. While text is selected the
  whole row is off, this key too.
- **Narrow phones.** At 360px wide or less, a header with the gear takes the room from
  its gaps and padding, and "Not connected" takes two lines.

### Not checked on a real phone

Checked in headless Chrome at 320px (`tests/phone-settings-gear-browser.test.ts`). No
iPhone was used. A person with an iPhone still has to check, in Safari and in the
home-screen app:

- That the gear is in every header, upright and sideways, and clear of the notch.
- That closing Settings returns to the same screen with what was typed.
- That the back swipe closes Settings and nothing under it.
- That the Settings key works, and the keyboard goes as Settings opens.

## Issue 1193: plan limits on every screen

- **The switch.** "Plan limits on every screen" on the phone's Settings screen, on
  at first, kept on this phone only (`timber-phone-plan-limits`). With it on, every
  header after pairing has the button with the fullest 5-hour limit, Workspace's
  and Settings' too (issue 1339). A weekly window shows there only while no account
  has a 5-hour one, and a model's window shows in the sheet only. The connection
  log, the problem report, Welcome, and Confirm have none. With nothing to show
  there is no button, and the switch says why.
- **The numbers.** The desktop reads them as it always does: at start, when its
  window gets the focus back, when its readout opens or is refreshed, and after a
  save of the agents or a key. The phone gets what that readout was last given,
  and every change of it (`src/bun/shown-limits.ts`). Opening the sheet asks
  nothing: an open phone makes the desktop ask no vendor more often until the
  person presses Refresh or uses a reset (issue 1357, below). So numbers can be
  as old as the desktop's own, and each account says when it was read.
- **What is sent.** Each account's row name, agent, windows, reset times, count and
  titles of free resets, and when it was read, with the readout's colors. No
  command, config folder, key, or token. A phone can use a reset (issue 1357,
  below).
- **Lost connection.** The last numbers stay while the page is open, and the sheet
  says they are the last the desktop sent. A desktop that was restarted and has
  read nothing yet takes none of them away. A page opened again starts with none.
- **Over the screen.** The sheet lies over the screen as Settings does
  (`src/phone/use-settings-over.ts`), and over Settings when opened there. Back
  closes what is on top. In the demo the numbers are the mock engine's samples.
- **Closing** (issue 1339). The X at the top right, a tap on the dimmed area
  outside the sheet, or back. The X and the title stay in view while the accounts
  scroll. A tap or a scroll inside the sheet does not close it.

### Not checked on a real phone

Checked in headless Chrome at 320px (`tests/phone-plan-limits-browser.test.ts`,
`tests/phone-settings-gear-browser.test.ts`). No iPhone was used. A person with an
iPhone still has to check, in Safari and in the home-screen app:

- That the button is in every header, upright and sideways, and clear of the notch.
- That the sheet scrolls to its end with the X in view, upright and sideways.
- That it closes by the X, by a tap outside, and by the back swipe, and that a
  tap or a scroll inside leaves it open.
- That the numbers change when they change on the desktop, and stay after the
  phone loses the connection.

## Issue 1357: Refresh and limit resets

The Plan limits sheet is the desktop's popover as a sheet, so what it can do
there it can do here: **Refresh**, a Refresh for each account when there are two
or more, and **Use a reset** for a Codex account that holds free resets. API
keys, the colors, and signing in stay on the desktop.

- **Refresh** has the desktop read the limits now, every account or one. The
  read times say "Reading..." meanwhile. It never uses a reset.
- **A reset asks first**, in the desktop's words: which reset, that it resets the
  limits now, and that it cannot be undone, then the account's name. Cancel comes
  first. A question whose facts changed meanwhile goes.
- **The desktop uses it**, as its own button does, running Codex itself. The phone
  sends only the account's name and an id for the press, and gets only what it
  came to. Neither needs a permission in Settings, Phone, and there is no setting.
- **One press, one reset.** A second tap does nothing. After a lost connection or
  no answer, pressing again sends the same id, also after the page was loaded
  again, and the desktop sends Codex the same key. The window asking at the same
  time shares the phone's reset.
- **The result** is said under the account: reset, nothing to reset yet, none
  left, an earlier try had already reset them, or could not. The desktop then
  reads the account again, so the numbers and the count change on the phone and
  the desktop. Until they arrive after a reset, the button stays off.
- **Lost connection.** The buttons are off and the sheet says why.
- **The demo** has the buttons. Its read and its reset are pretend and ask no one.

The desktop remembers the ids only while it runs
([Plan limits](architecture.md#plan-limits)).

### Not checked on a real phone

Checked in headless Chrome at 320px, upright and sideways
(`tests/phone-plan-limits-browser.test.ts`), with stand-ins for Codex. No iPhone
was used, and no real reset.

## Issue 1165: keeping what is typed while not connected

"Keep what you type while not connected", a switch on the phone's Settings screen, on at first and
kept on that phone. With it off nothing is kept, and the field is off while not connected.

- **While not connected** the hidden field and the keyboard stay on. What is typed shows over the
  key row as "Not sent yet" and is kept on the phone. Autocorrect, a composed word, and Backspace work on it as
  they do in the terminal, at its end only. The keys and Stop are off. Enter, Ctrl, and every other
  key are never kept, and a line break in a paste is a space. Dictated words that were heard as the connection went are kept too.
- **Once connected again** and the terminal is drawn, Send types the words at the terminal's
  cursor, as one paste for an agent, without Enter. Discard throws them away, at any time. Nothing is sent
  without the tap. Letters typed from then on go to the terminal, and the kept words wait.
- **Never twice.** Send takes the words out of the phone's storage before the first of them goes, so a second tap or
  tab has none. If the connection is lost in that moment, they may be gone, and the
  page says to look, as for any key.
- **Never to another session.** They are kept under the session's id (`src/phone/kept-typing.ts`), a random one that is not used
  again. A session that was closed, or that sleeps and wakes as a new one, leaves its words behind; they go after 7 days.
- **Cleared** by Send and Discard, by turning the switch off, by Disconnect and Revoke (once the phone hears
  it was removed), and when another desktop is paired. Where the phone has no room, they last until the page closes, and
  the line says so.
- **Passwords.** Nothing is kept while the program hides what is typed. The desktop knows it by the
  terminal's settings: echo off with line mode on, which `stty` reads without changing anything (`src/bun/hidden-input.ts`). The
  phone asks as the terminal is drawn, at most every half second while output comes, and once more a second after the last
  of it (`readHiddenInput`). `ssh`, a
  multiplexer, and Windows cannot be told that way, so the phone also looks at the text before the cursor, over wrapped rows too: one that ends as
  "Password:", a passphrase, a PIN, or a code does (`asksForSecret` in `src/phone/hidden-input.ts`). On Windows the
  desktop always answers no, and those words are all the phone has (issue 1598). A ConPTY session's console input mode
  can be read without changing it, but it does not say whether a prompt hides what is typed: Python's `getpass` and
  `pause` read the same mode, as do `runas` and `choice`, Git's password and user name prompts, and Git Bash's `read -s`,
  `read`, and Vim, and a rule that takes the rest would take `gh`'s menus and Codex's too. Programs there read keys one at a time and draw them, or not, themselves (the experiment is in
  [docs/verification/1598-windows-hidden-input.md](verification/1598-windows-hidden-input.md)). So on Windows a program
  that hides its input without words such as "Password:" before the cursor can have what is typed kept. Until the
  desktop has answered nothing is kept. A program is known only by those words when it
  hides its input just before the connection is lost (within about a second), or more than a second after its last output. One that asks
  after the connection was lost cannot be known. Nor is a prompt read whole that wraps in the left one of two
  multiplexer panes side by side.
- **Not kept:** letters typed in the moments before the phone knows that the connection is lost. They may have
  arrived, so the page says to look. Typing in a session opened while not connected is not kept either, since the
  phone has not seen what its program asks for.
- **After a reload** without a connection the page has no list of sessions, so the words show once it is
  connected and the session is open.
- **The demo** has no connection to lose. Its first Claude Code session has words waiting, unless the switch is off.

### Not checked on a real phone

Checked in headless Chrome at a phone's size only. A person with an iPhone still has to check, in Safari and in the
home-screen app:

- That the keyboard stays open in airplane mode, and typing shows over the keys, with autocorrect and a swiped word.
- That the words are there after the app was closed and opened again, and one tap on Send types them once.
- That nothing is kept at the password prompt of `sudo`.

## Issue 1493: renaming a session

The desktop could rename a session's chip and the phone could not, so the
phone's list showed long automatic names.

- **Where.** A pencil on each session's row of the Sessions tab, and the name in
  the Terminal's header. Both open one sheet (`src/phone/screens/RenameSheet.tsx`).
  Running and ended sessions of every kind; a sleeping one is renamed after it
  wakes, as on the desktop.
- **The call.** `renameTerminal` is on the allowlist: the window's own call,
  answered by the same handler. A request is `{ id, name }` and nothing else,
  with a name `cleanSessionName` leaves something of
  (`readRenameTerminalParams`). No permission in Settings, Phone, as for
  closing. A removed phone is refused like every call.
- **One name.** The name is the session's, so it shows on the desktop's chip and
  on every phone through `terminalChanged`, both ways, and it is saved for a
  restart as a desktop rename is.
- **A field left alone.** A sheet saved with the name it opened with sends
  nothing, so it never undoes a name given meanwhile. The desktop's rename field
  now does the same.
- **Lost connection.** Save is off while not connected. A save sent with no
  answer says it may not have been saved; the sheet closes if the new name then
  arrives.
- **Finding.** The Workspace list has a search of sessions by name. It searches
  what the phone holds, the running and ended sessions of listed worktrees, so
  it asks the desktop for nothing. Sleeping sessions are not in it.

Checked in headless Chrome only. Not tried on an iPhone.

## Not yet

Done and discard (458), watching and typing in terminals (450),
committing (454), new worktrees and actions (455), new worktrees from an issue or a branch (821), the issues board (919), Timber Light and agent
marks (457) are above. Scanning the QR code with a real iPhone and Android phone
is for a person after merge, and is recorded in
[what has been verified](verification/README.md) when it is done.

Not done for the issues board (919): assigning an issue when work starts, and the rest listed under
"Left out" in [Issue 919](#issue-919-the-issues-board).

Not done for talking to agents by voice (461): a floating dictation control
that stays on screen between screens, which needs a design mock first.

## Issue 1220: the desktop keeps its size

Nothing done on the phone changes the size of the terminal on the desktop: opening
it, typing, turning the phone, the keyboard, and reconnecting. Both type into the
session at once, with nothing to take over. The phone adapts what it draws
instead. `widenTerminal`, the columns lent sideways (issue 862), and "Fit terminals
to this phone" (issue 1161) are gone, and a page from before that still asks is
refused. The one change of size left is the momentary redraw of
[issue 1123](#issue-450-watching-and-typing-in-terminals), which the desktop's rows end as they were.

- **Two terminals** (`src/phone/mirror.ts`). The output goes to an xterm with the
  desktop's columns and rows that is never put on the page, so the program's own
  cursor moves and screen clears mean what they meant. The terminal on the page is
  written from its cells, with the lines wrapped again at the columns that fit the
  text size. Rows that left the desktop's screen are written to the history once;
  the screen is painted again as it changes. A new width, a new size on the
  desktop, a reset, or a full-screen program leaving draws it all again, and a
  person reading back stays at the same text. The pane scrolls sideways only to
  the end of the widest line drawn (`src/phone/terminal-wrapped.ts`), so prose
  cannot be swiped off into blank space.
- **What is wrapped** (`src/phone/reflow.ts`). Prose, with a list's or a mark's
  hanging indent, and the colors and links it had. A rule is shortened to the
  width. Boxes, tables drawn with box characters, numbered diff rows, and unified
  diff hunks keep their rows, and the pane scrolls sideways to them. A web address
  is never broken. In an agent's session, a paragraph the agent broke by itself
  near the desktop's edge is joined again first.
- **Full-screen programs.** An agent's full screen is wrapped. Another program's
  (an editor, `less`, `htop`) keeps the desktop's rows.
- **Text size decides.** Smaller text wraps at more columns. "Fit to width" wraps
  nothing and shows the desktop's screen as it is, small: a phone that had it
  kept opens that way.
- **Gestures** work on what shows, and ask the desktop's rows what it means.
  Copy takes the desktop's text, so a wrapped line is one line. A long press
  selects a whole word also where the phone broke it. Links, "Tap to move the
  cursor", the answer buttons, and a swipe in a program that takes the mouse wheel
  work as before.
- **Synchronized output.** While a program draws a frame at once (mode 2026), the
  page waits for its end, one second at most.
- **What it cannot tell.** The wrapping decides from the text alone. A table set
  out with spaces only, with no box characters, is wrapped like prose. "Fit to
  width" shows it as it is.

### Not checked on a real phone

Checked in headless Chrome only. The wrapping was looked at by eye on what Claude
Code 2.1.358 printed, and on the recorded screens of Claude Code 2.1.355 and Codex
CLI 0.179.0 (`tests/fixtures/agent-questions`). A person with a phone still has to
check, with Claude Code and Codex running:

- That the desktop's terminal never changes: on opening, typing, turning, with the
  keyboard open, and after the phone lost its network.
- That text reads well on an upright phone, and tables and diffs scroll sideways.
- That selecting, links, the answer buttons, and tapping to move the cursor work on
  wrapped lines.

## Issue 1191: the space over the keys

On an iPhone a session's text could fill the upper half of the terminal, with
nothing under it down to the keys. The cause: since issue 1220 the terminal on
the page had exactly the rows of the program's screen, drawn from the top. A
session opened from the phone is 80 by 24, which at 12px is well short of the
pane, and the history above those rows was out of sight. Blank rows under the
last line counted too, as with an agent just started. The report that it came
after attaching a photo was not confirmed: the 24 rows explain it without that.

- **What shows stands at the bottom**, also where it is shorter than the pane.
  Blank rows under the cursor are not drawn.
- **History fills the space above.** The terminal on the page gets as many whole
  rows as the pane holds, so it may have more rows than the program's screen. A
  tap on a line of the history moves no cursor and answers nothing. A full-screen
  program has no history, so it stands over the keys with the space above.
- **The pane changes.** With the keyboard, the files attached, or a turn, the
  rows are counted again. A person reading back stays at the text they read,
  unless the newest line comes into view, which follows output again.
- **The desktop** is as before: the phone changes no session's size, so there is
  no switch.

Checked with the browser tests in headless Chrome and WebKitGTK only. Not tried
on a real iPhone, in Safari or in the home-screen app, nor with a photo from a
camera.

## Issue 1490: a slim header with the keyboard open

With the keyboard open on an upright iPhone only a few lines of the chat showed:
the header kept its full height, with 32px of empty room over it.

- **One line.** While the keyboard is open the Terminal's header is Back, the
  session's name (a tap renames it, issue 1493), and Stop, 44px high, right under the safe area at the top.
  Back and Stop are 44px to tap.
- **What goes meanwhile.** The "worktree · Agent" line, "Aa" and the text size
  row, Branch, the plan limits' button, and the gear, also where "Settings on
  every screen" and "Plan limits on every screen" are on.
- **The keyboard closes** and the full header returns. The place in the chat is
  kept, as through every change of the pane's height.
- **Sideways** the header still hides whole (issue 862): a line there would take
  lines from the chat.
- **No switch.** Nothing to choose.
- **A limit.** The page tells an open keyboard by the height it lost at the same
  width, so a page made shorter for another reason, as by split screen on
  Android, can show the one line too, until the width changes or the Terminal is
  opened again. Reasoned from the code, not seen on a device.

At 390 by 844, with a 47px safe area, a stand-in keyboard of 336px, and 12px
text, the header went from 135px to 91px and the chat from 16 rows to 19.

Checked in headless Chrome only, with a stand-in keyboard and safe area. Not
tried on a real iPhone.

## Issue 1491: typing keeps your place

Typing while scrolled up used to jump to the bottom, so the part being answered went
out of view.

### What jumped

Tried with Claude Code 2.1.358, Codex 0.179.0, and bash, against a stand-in for the
model's API:

| Session | Who holds the history | Typing jumped because of | Sending jumps because of |
| --- | --- | --- | --- |
| Claude Code, full screen | Claude Code | Timber, the pane | Claude Code |
| Codex, full screen (its default) | Codex | Timber, the pane | Codex |
| Claude Code classic, `codex --no-alt-screen`, a shell | Timber | Timber | Timber |

Neither agent moves its own chat for a letter or a paste. The jump was Timber's: in its
history it went to the newest line, and on a full screen it moved the pane, which a swipe
had taken to the top of the agent's screen before turning the agent's wheel.

### What typing does now

- **The view stays.** Letters, row keys, a paste, dictated words, files, and kept words
  move nothing while the pane is away from the last lines. At the last lines it is as
  before: the cursor is kept in view. Output that scrolls the program's screen, as when
  the prompt grows a row, leaves the top line where it was.
- **What is typed shows.** While the cursor's cell is out of the pane, the round button
  widens to a bar over the terminal's bottom with the text before the cursor, its end
  first (`typedText` in `src/phone/cursor-move.ts`). It shows only what the program drew,
  so a password that is not echoed is not shown. A tap on it goes to the newest line.
- **A Return that sends goes to the newest line**, as both agents do themselves. Alt and
  Return breaks a line and keeps the place.
- **No switch.** Nothing to choose.

### Limits

- A full-screen agent jumps to its latest message when a message is sent. That is the
  agent's own, and Timber cannot work around it without changing the agent's settings,
  which it does not. Claude Code has an "Auto-scroll" setting in `/config` for those who
  want it off. None was found for Codex.
- A full-screen agent whose input grows a row moves its own rows.
- On a full screen the bar takes the pane to the agent's input line, not its chat to the
  newest message: the agent's own "Jump to bottom" or "Back to bottom" takes a tap for that.
- The bar shows one line of the prompt. A list an agent opens for `/` or `@` stays out of
  view until the bar is tapped.

Checked in headless Chrome with a stand-in program. Not tried on a real iPhone
([record](verification/1491-phone-typing-keeps-place.md)).

## Issue 1621: containers

The Containers view (issues 1619 and 1620) on a phone, to check a worktree's
stack, stop it, and clear out strays away from the desk. See docs/design.md,
Phone, for the screen.

- **Calls.** `readContainers` and `actOnContainers`, the window's own, built
  `by: "phone"`. A request takes only a repository, one of the four actions,
  and up to 500 whole ids (`src/shared/phone/container-params.ts`), so it can
  carry no name, option, or volume flag. The main process still takes only ids
  its last read of that repository listed. `actOnContainers` with `remove`
  needs the `removal` permission; the other three need none.
- **A hidden window.** The window reads nothing while it is hidden, but a
  phone's read is answered: the person is away from the desktop then.
- **What the desktop adds.** A phone's read has `desktop`: the names marked
  Expected in the window's saved layout, so "Stop all" and "Remove stopped" on
  a phone leave them as the desktop does, and whether the desktop runs
  Windows, where those two are off (issue 1644). A read without it offers
  neither.
- **The same list.** The page draws `ContainersList` from the window. It passes
  no `onExpected` (the marks are saved in the window's layout, which the window
  owns), `headingMore` (no right-click or menu key), and a model with no port
  addresses (`localhost` on a phone is the phone). A menu is a sheet, and each
  action shows its command in a sheet before it runs, as a phone has no
  tooltip.
- **A lost connection.** Docker goes on at the desktop. The group says the
  action may still have run, and the list is read again once connected.
- **Demo.** The mock engine's sample containers, which the actions change.

Checked in headless Chrome at a phone's size. Not tried on a real iPhone
([record](verification/1621-phone-containers.md)).
