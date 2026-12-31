# Setting up a repository

This guide covers how a repository gets Timber's settings, what setup scripts
are, and what the app runs, and when, in a new worktree. It also covers a
repository you first used with the Timber CLI and later opened in the app.
Every command below is shown by the app before it runs.

## Settings: optional, in one of two places

Timber works with its built-in defaults. Settings only save choices: your
editor, coding agent, starting branch, setup scripts, the ignored files to
copy into new worktrees (such as `.env`), and issue tracker.
Timber reads them from two files:

- `.timber.toml` in the repository's primary checkout, for that repository.
  `timber setup` adds `/.timber.toml` to `.git/info/exclude`, so Git does not
  see it unless you commit it on purpose.
- `~/.config/timber/config.toml` (or under `$XDG_CONFIG_HOME`), the machine
  defaults for every repository. `timber setup --global` saves there.

A repository's own settings win over the machine defaults, key by key. A
table such as `[agent]` replaces the machine's table whole.

### Set up with the CLI first

Run `timber setup` in the repository, or `timber setup --global`. Then add
the repository in the app with "Add repository". The app sees either file
and shows no setup prompt. Your setup scripts and workflows stay as they
are: the app changes settings only through Timber, which keeps every key a
save leaves out.

### Set up in the app first

A repository with neither file shows one line at the top of its section:
"`<name>` is not set up for Timber. Setup is optional." "Set up Timber"
opens a wizard with the same choices as `timber setup`. It saves once, at
the last step, which shows the `timber __app-config apply` command first.
"Not now" hides the line for that repository. Settings, Repository and
Settings, Machine change the same files later.

The wizard can be opened again at any time, also for a repository that is
already set up or whose line was hidden:

- "Set up Timber" in the command palette opens it for the selected
  worktree's repository.
- "Set up Timber" in Settings, Repository opens it for the repository shown
  there.
- "Set up Timber" in Settings, Machine opens it on the machine defaults, as
  `timber setup --global`. The wizard opens from a repository, the selected
  one or else the first, and also offers to set that one up, so it needs at
  least one repository added.

## Setup scripts

Setup scripts are the `post_create` hooks: commands that make a new worktree
ready, such as `bun install` or copying an `.env` file. A named workflow can
add its own after them.

```toml
[hooks]
post_create = ["bun install --frozen-lockfile"]
pre_delete = []

[workflows.review]
post_create = ["cp ../.env .env"]
```

`pre_delete` hooks run when Done removes a worktree, before Timber deletes
it.

## What happens in a new worktree

When the app creates a worktree (New worktree, Start work, or Check out PR),
it runs Timber with `--no-setup`, then runs the setup scripts in a terminal
of their own called Setup, in that worktree:

```
timber open --setup [--workflow <name>] --no-editor --no-agent -- <worktree>
```

The dialog shows both commands in its footer before anything runs, and
closes without waiting for setup. How setup goes shows in the Setup
terminal. A worktree that was already there, whoever made it, counts as set
up, and opening it runs no setup.

The agent picked in the dialog starts in the same worktree:

- **Beside setup** by default, so you can write a prompt while dependencies
  install.
- **Once setup succeeds** when Timber's agent settings say
  `wait_for_setup = true`. If setup fails or you close its terminal, the
  agent does not start, and a message says why. Fix setup, run it again with
  Run setup, then start the agent from the "+" menu. The setting comes from
  the agent table that applies: the workflow's own `[workflows.<name>.agent]`
  when it has one, otherwise `[agent]`. Settings, Repository (or Machine), Coding
  assistant has it as "Wait for setup scripts first". The wait lasts only while the app runs.

If setup does not start at all, the agent starts anyway, and the app says setup
did not.

The footer says which of the two happens. The app starts the agent you
picked in the app, not the command in Timber's `[agent]` table; it reads
only `wait_for_setup` from there.

The plain CLI differs: `timber new` in an ordinary terminal runs setup first
and starts its agent only after setup succeeds.

### `timber new` in the app's own terminal

Typed in a terminal inside the app, `timber new` and `timber open` hand the
new worktree to the app, which selects it and starts the default agent (or a
shell). Timber leaves setup to the app, which then runs
the Setup terminal first, as above.

Sessions know the Timber the app runs (issue 687). With the bundled
Timber, its folder comes first on the session's `PATH` (`Path` on
Windows), and your own folders follow in their order, so `timber` there is
the app's. A Timber chosen in Settings, Timber, or found on `PATH` leaves
`PATH` as it is, as its folder may hold other programs. Either way,
`TIMBER_CLI` names the app's Timber, and the agent skill below runs that
one first. A shell startup file that puts folders in front of `PATH` can
still put another `timber` ahead.

### The agent skill

Coding agents make worktrees with `git worktree add` unless told otherwise,
and the app never sees those. Timber can install a short
skill that tells them to use `timber new` instead. Settings, Agents, "Agent
skill" shows each folder Timber writes it to (the shared `~/.agents/skills`
folder, and Claude Code's), whether it is installed, from an older Timber,
or edited by hand, and runs:

```text
timber skills install --global
timber skills remove --global
```

each shown before it runs. Claude Code reads its skills from
`CLAUDE_CONFIG_DIR`, so for each Claude Code agent row with its own Config
folder (or a command such as `env CLAUDE_CONFIG_DIR=/path claude`), the
group shows that folder's stub on a line of its own, and Install and Remove
run once more for it, shown as `CLAUDE_CONFIG_DIR=<folder> timber skills
install --global`. Rows that share a folder make one run. Install also updates a skill from an older
Timber; neither replaces one you edited, so Remove is offered only for
stubs Timber wrote. Timber writes the files, never the app. With an older
Timber the group is not shown.

## Run setup again

Run setup, in a worktree's menu (right-click its row) and in the command
palette, runs its setup scripts again in a new Setup terminal. Use it after
`timber new --no-setup`, after a setup that failed, or after changing the
scripts. It shows the command first. It runs the repository's setup scripts
with no workflow. It is not offered for the primary checkout.

## Where to look next

- [Design](design.md): the agreed interface for these dialogs.
- [Architecture](architecture.md): how the app runs Timber and its sessions.
- Timber's own `docs/cli-contract.md` and `docs/editor-terminals.md`: every
  settings key, and `wait_for_setup` for editor terminals.
