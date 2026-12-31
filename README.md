<p align="center"><img src="src/mainview/assets/logo.png" width="120" alt="Timber logo"></p>

# Timber app

Work on many Git branches at once, with a coding agent on each. The Timber
app shows every repository, worktree, agent, and terminal in one window.

![A tour of the Timber app: pick up an issue, give an agent its own worktree, open a pull request, review a teammate's branch, race agents in an arena, let one agent plan for others, and change the theme](docs/assets/demo.webp)

A worktree is a second folder for the same repository, on its own branch. The
app makes one for each task, starts your agent in it, and removes it when you
are done. Underneath it runs the [Timber](https://github.com/Coding-M8s/timber)
command line tool, which comes with the app.

**This is an early release.** Expect rough edges, and please
[tell us about them](https://github.com/Coding-M8s/timber-app/issues/new/choose).

## Install

### Linux (x64)

```bash
curl -fsSL https://github.com/Coding-M8s/timber-app/releases/latest/download/install.sh | sh
```

This checks the download and installs for your user only. If a system library
is missing, it shows the command and asks first. It needs Ubuntu 24.04,
Debian 13, Fedora 43, Arch, or something as new. To read the script first or
install by hand, see [installing on Linux](docs/install-linux.md).

### Windows (x64)

1. Install [Git for Windows](https://git-scm.com/download/win).
2. Download [the Windows installer](https://github.com/Coding-M8s/timber-app/releases/latest/download/win-x64-Timber-Setup.zip).
3. Extract the whole zip, then run `Timber-Setup.exe`.

The installer is not signed yet, so Windows is expected to say "Windows
protected your PC". Choose "More info", then "Run anyway". Tried on Windows 11
only; see [installing on Windows](docs/install-windows.md).

### macOS

There is no download yet.

## First steps

1. **Add a repository.** Press "Add repository" and pick a Git folder.
2. **Make a worktree.** Press "+" beside the repository and name a branch, or
   pick an issue.
3. **Start an agent or a terminal** in it. Agents, such as Claude Code and
   Codex, are installed separately.
4. **Look at the changes**, commit, push, and open a pull request.
5. **Press Done** when you are finished. You see what would be lost before
   anything is removed.

For GitHub issues and pull requests, sign in to the
[GitHub CLI](https://cli.github.com) once with `gh auth login`. Jira, Linear,
and Bitbucket are set up in Settings.

## What it does

- **Worktrees:** create, open, rebase, and clean them up, and restore backups.
- **Agents and terminals:** several per worktree, in split panes. See which
  agent is working and which waits for you. On Linux they keep running after
  you quit the app.
- **Changes:** stage, commit, push, and compare with the base branch. Leave
  notes on lines and send them to an agent. A small editor handles quick fixes.
- **Issues and pull requests:** an issues board for GitHub, Jira, and Linear,
  and pull requests on GitHub and Bitbucket.
- **Automation:** saved commands and prompts (Chops), and bots that take
  issues once you approve them.
- **On your phone:** follow and answer your agents over your own Wi-Fi. Off
  until you [connect a phone](docs/phone-setup.md).

Mass-merge (also known as landing, the code's name) merges finished worktrees
into one tested branch and opens one pull request when you approve it.

Orchestration, where one agent plans work and hands it to others, is off until
you turn it on in Settings.

**Not on Windows yet:** sessions that outlive the app, and the hooks some
agents need to report their status. An agent must be its own `.exe`, or
installed by npm, whose `.cmd` launcher the app reads for the program to
run; any other `.cmd` launcher is refused.

## Updates and privacy

The app looks for a new version after it starts and every six hours, downloads
it, and offers "Restart to update". It never restarts by itself. Updating is
new in this release: if it fails, install again the same way, over the old one.

The app has no analytics and needs no account. By itself it asks GitHub for
new versions, fetches your repositories' remotes, reads their pull requests,
and asks your agents for their plan limits. If Bun, the runtime it is built
on, crashes, Bun may send its own developers a crash report.

To remove it, use Settings, About, Uninstall on Linux, or Installed apps on
Windows.

## Help

- [Report a bug or ask for a feature](https://github.com/Coding-M8s/timber-app/issues/new/choose)
- [Set up a repository](docs/setup.md): setup scripts and what runs in a new worktree
- [Terminal keys](docs/terminal-keys.md), and [tmux and Zellij](docs/multiplexers.md)
- [Phone setup](docs/phone-setup.md)
- [Report a security problem](SECURITY.md)

## Work on the app

You need Git and [Bun](https://bun.sh) 1.4.4.

```bash
bun install --frozen-lockfile
bun run dev:web   # the interface in a browser, with sample data
bun run dev       # the desktop app
```

[Contributing](CONTRIBUTING.md) has every command and how to test. For the
rest, see the [architecture](docs/architecture.md), [design](docs/design.md),
[glossary](GLOSSARY.md), [releasing](docs/releasing.md), and
[what has been verified](docs/verification/README.md).

The source is available under the
[MIT License with the Commons Clause](LICENSE): you may use, change, and share
it, but not sell it.
