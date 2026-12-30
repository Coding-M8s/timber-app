# 0006: How does the window open another computer's Timber?

Status: proposed, from the Linux half of the spike (issue 1646). The Windows
half is not done, so nothing here is decided yet. "What would change this"
says which Windows results would. What was run is in
[the verification record](../verification/1646-open-another-computer.md).

## The question

Every Timber already serves the phone page (see [phone](../phone.md)). Can the
desktop window hold another computer's page, in which way, and where are the
keys of that pairing kept?

## The ways tried

| | A web view inside the window | A second window | An iframe |
| --- | --- | --- | --- |
| Made with | `<electrobun-webview sandbox partition>` | `new BrowserWindow({ sandbox: true })` | `<iframe>` in Timber's page |
| Typing, paste, copy, wheel | same as the second window | same as the web view | not tried |
| Paired after this app restarts | yes | yes | **no**, its storage was empty |
| Where the page's storage is | a partition of its own | the app's `default` one, since a window takes no partition | not kept |
| Timber's dialogs | **drawn behind it**, unless the view is hidden | not affected | drawn over it |
| This computer's native bridge | not there | not there | its handlers can be seen from the framed page |

## Proposed decision

**A sandboxed web view inside the window, with a partition for each saved
computer.** One window stays the place to work, as #1649's switcher needs,
and each computer's storage can be deleted by itself. It must always have
`sandbox`: the page comes from another computer.

It has one cost. The web view is a native layer over the page, so the command
palette opened behind it, unseen, and still took what was typed. Electrobun's
masks did not cut it out on Linux. `toggleHidden(true)` while a dialog is open
did work, so the window must hide the view for every dialog, menu, and notice
that reaches over it.

The second window is the fallback. Everything in it worked the same, with no
layering to handle, but switching computers is then switching windows.

The iframe is out. It lost its pairing on each restart, and it shares a web
view with Timber's own page.

## Where the keys are kept

Today the page keeps them itself, in localStorage (`timber-phone-desktop`:
the page's secret key, its token, and the other computer's public key). In the
window that is a plain SQLite file in the web view's folder, which was readable
by other users of the machine (mode 0644) as far as its folders allow. Timber's
own keys are in the system keyring instead.

**Proposed: the main process holds one record for each saved computer**, by the
rules in [the keys the app keeps](../architecture.md#the-keys-the-app-keeps),
and gives it to the page when it opens. `PhonePlatform.secret` in
`src/phone/platform.ts` is the place in the page where that fits. How to hand
it over is not tried: a sandboxed view has no calls to the main process, so a
preload script is the first thing to try.

## One computer, two addresses (issue 1650)

- **The other computer does not mind.** One pairing was accepted over `http`,
  then over `https`, then over `http` again, as one paired device. This was a
  script speaking the page's protocol, not the page.
- **Only the page's storage keeps them apart**, since a browser stores by
  address. At a second address the page asked to pair. With the same record put
  into its storage, and `origin` in it changed, it was live with no new pairing.
  Both of those addresses were `http`: the page itself was not tried over
  `https`.

So one record can serve both addresses once the app holds it: keep a list of
addresses beside the keys, pick the one that answers, and write that one as
`origin`.

**Check the key before opening the page.** The page at an address can read what
it is given, so handing the record to whatever answers would give it away. The
main process can do the bridge's handshake first: a computer with another key
gave no answer that the pinned key could read, and was refused. This does not
protect a page swapped on plain `http` after the check (see
[what encryption does not stop](../phone.md#what-encryption-does-not-stop)).

## What is awkward

With a mouse:

- A click in the terminal does not give it the keyboard. Only the "Show
  keyboard" button does.
- Dragging selects text, but no Copy button shows. Only the web view's own
  right-click menu copies.
- The wheel scrolls a shell's history, but does nothing over a full-screen
  program such as `less`, or one that asked for the mouse.
- The row of on-screen keys takes space that a keyboard makes useless.

With a keyboard:

- Shift+Tab moves the focus out of the terminal, so it never reaches an agent.
- Alt with a letter, F5, Ctrl+Left, and Ctrl+Right send nothing.
  Ctrl+Backspace is sent as a plain Backspace.
- Ctrl+Shift+C and Ctrl+C do not copy a selection. Ctrl+V, Ctrl+Shift+V, and
  Shift+Insert all paste.
- While the other computer's page has the keyboard, Timber's own shortcuts do
  not work: Ctrl+Shift+P opened nothing.

In a wide window:

- It is one phone column stretched across: the worktree list, the sessions, and
  the terminal are three screens with Back, never side by side.
- There is empty space at the top, and buttons are the size of a finger.
- It follows the system's light or dark setting, not Timber's theme, so it was
  a light page in a dark window.
- It says "phone" throughout, and is listed as "Phone" on the other computer.

The page needs a mouse and keyboard mode before #1649 can say that prompting
works with only those.

## What would change this

- On Windows, the web view inside cannot be hidden for a dialog, does not take
  the keyboard, or forgets its pairing: use the second window.
- On Windows, neither way stays paired: the app must hold the keys before
  anything else is built.
