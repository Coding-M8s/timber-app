# What has been verified

Record commands and results here as they are run. Do not claim more.

Run on Linux x64 with Bun 1.4.2 and Git 2.43 while writing the scaffold:

- `bun install --frozen-lockfile`: completed.
- `bun run typecheck`: no errors.
- `bun test`: 17 tests passed, including Git queries against a temporary
  repository with a linked worktree.
- `bun run build:web`: built, and the result rendered correctly in headless
  Chrome with the sample data.
- `src/bun/index.ts`, `src/shared/rpc.ts`, and the desktop engine type-check
  against the Electrobun 2.0.6 SDK sources.

Run on Windows with the Electrobun 2.0.6 toolchain:

- `bun run dev:web`: the interface opened in a browser with the sample data.
- `bun run dev`: the toolchain downloaded and the desktop window launched.
- `bun run dev:hmr` and `bun run build`: both completed.
- `bun run typecheck:desktop`: no errors against the real SDK, with
  TypeScript 7.

Run for finding Timber (issue 1), Linux x64 with Bun 1.4.2 and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 45 tests passed, including the three states and the override
  against real temporary executables.
- The CI workflow ran on the pull request for this change and passed.
- `findTimber` against the installed Timber: ready with its path and 0.1.1;
  not found with an empty PATH; ready through the override with an empty PATH.
- `bun run build:web`, and `bun run dev:web` in headless Chrome: the ready
  view and both notices rendered correctly.
- `bun run start` under WSLg (Ubuntu 24.04 on Windows): at first the window
  did not open, because the WebKitGTK runtime libraries were missing. After
  `sudo apt install libgtk-3-0 libwebkit2gtk-4.1-0 libayatana-appindicator3-1
  librsvg2-2` the window opened, found Timber, and listed this repository's
  worktree. Text fell back to a system font, because Geist is not bundled yet.

Run for the same change on Windows x64 with Bun 1.4.4, no Timber installed:

- `bun run typecheck` and `bun test`: no errors, 45 tests passed.
- `bun run start`: the window opened on the "Timber is not installed" notice.
  With a stand-in `timber.cmd` printing 0.1.0 placed on PATH, Retry showed
  "Timber is too old" with both versions. With it printing 0.1.1, Retry moved
  on to the normal view. No restart in between. A real Timber for Windows was
  not tested.

Run for shared state and live updates (issue 2), Linux x64 under WSL with Bun
1.4.2, Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 94 tests passed, including merged reloads, stale responses,
  selection fallback, failed reloads, and a reload against a real temporary
  repository that leaves refs, the index, and files untouched.
- `bun run build:web`, then the built interface driven in headless Chrome
  through `timberMock`: selecting a worktree updated the title bar, sidebar,
  and workspace together; an announced change refreshed that repository only
  and kept the selection; a failed Refresh kept all seven rows and showed the
  error; the next Refresh cleared it.
- `bun run start` under WSLg, with a temporary timer in the main process that
  announced changes (not committed): three announcements within 2 ms led to
  two `loadRepository` requests from the interface, a later single one led to
  one, an announcement for an unknown path led to none, and no full reload
  followed any of them. The window itself was not inspected by eye in this
  run.

Run for the saved repository list (issue 3), Linux x64 under WSL with Bun
1.4.2, Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 145 tests passed, including adding through a linked worktree, a
  nested folder, and a link, restarting on the same settings file, a missing
  folder, a damaged file, the override, and a check that adding, listing, and
  removing leave every file, ref, and index of the temporary repositories as
  they were.
- `bun run build:web`, and `bun run dev:web` driven in headless Chrome through
  `timberMock`: an added repository appeared and was selected, a second add
  through one of its worktrees reported it as already listed, a plain folder
  was refused with the message, the unavailable repository showed its note
  with Remove, and removing every repository left the empty state.
- `bun run start` under WSLg with `XDG_CONFIG_HOME` pointing at a temporary
  folder. The interface's own controls were clicked by a temporary script in
  the main process, and the picker was replaced by a fixed folder (neither is
  committed). Picking a linked worktree added its repository and wrote the
  settings file; picking it again answered already listed; after a restart
  the repository was listed again; a plain folder was refused; with the
  repository's folder moved away it was listed as unavailable, Remove emptied
  the saved list, and the files on disk were unchanged; a truncated settings
  file gave the warning, a `settings.json.damaged` copy, and a working app;
  with `TIMBER_APP_REPOS` set, Add answered that the list is overridden.
- The same run with the real picker: "Add repository" opened the native "Open
  File" dialog, which stayed open for 19 seconds until the app was stopped.
  Choosing a folder in that dialog by hand was not done in this run, and the
  window was not inspected by eye.

Run for the worktree list from `timber ls --json` (issue 4), Linux x64 under
WSL with Bun 1.4.2, Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 199 tests passed and 1 was skipped (it only runs in CI). They
  include the mapping and every failure case against output recorded from
  Timber 0.1.1, stand-in executables that replay that output with a chosen
  exit code, and the installed Timber on a temporary repository with a
  detached HEAD, a locked worktree, a missing folder, a replaced folder, and
  spaces and non-ASCII characters in paths, branches, and file names. That
  run compares the order with the table `timber ls` prints and checks that
  every file, ref, and index is left as it was.
- The same `bun test` with the v0.1.1 release installed by the command the CI
  workflow uses, a fresh home folder, and `CI=1`: 200 tests passed. With no
  Timber on PATH: 174 passed and 26 were skipped.
- `bun run build:web`, and `bun run dev:web` in headless Chrome: the sample
  data rendered with its missing-folder row marked. With two Timber failures
  acted out through `timberMock.failTimber` (by a temporary line, not
  committed), one repository showed the diagnostic above its last good rows
  and the other showed the diagnostic and no rows.
- `bun run start` under WSLg with `XDG_CONFIG_HOME` pointing at a temporary
  folder and a temporary log line in the main process (not committed): the
  interface asked for the list and got the seven worktrees of the temporary
  repository in the order `timber ls` prints them, with the detached HEAD,
  the locked worktree, the missing folder, the unknown status, and the
  non-ASCII path intact, this repository's own checkout, and a plain folder
  as unavailable. The window was not inspected by eye in this run.

Run for error and result feedback (issue 5), Linux x64 under WSL with Bun
1.4.2, Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 264 tests passed and 1 was skipped (it only runs in CI). They
  cover the helper against stand-in executables that write a result file as
  Timber does: success, failure, cancelled, a missing, an empty, and a cut
  result file with exit code 0, an exit code that differs from the record, a
  killed process, output beyond the limit, and that nothing is logged. After
  every one of them the temporary folder is empty and the repository folder
  is unchanged. Three tests run the installed Timber: `timber new` creates a
  real worktree and the record says so, the same command again fails with
  Timber's diagnostic, and arguments Timber refuses leave no result.
- `bun run build:web`, then the built interface with `?feedback=demo`, driven
  in headless Chrome 157 by a temporary script (not committed). While the
  sample command ran, the fields, Cancel, and the submit button were
  disabled, the progress bar showed, and a second submit, Escape, and Cancel
  changed nothing. The refused run left the dialog open with Timber's
  diagnostic and the details area closed. The run without a result file was
  reported as a failure. The run that worked closed the dialog and showed one
  toast, which was still there after 4.5 seconds and gone after 5.2. Removing
  a repository showed "Removed api-server from the list", and its dismiss
  button took it away. Screenshots of the running state, the failure with its
  details open, and the toast were looked at.

- `bun run start` under WSLg with `XDG_CONFIG_HOME` pointing at a temporary
  folder: the window opened and found Timber. Then the same with the sample
  dialog loaded in the desktop webview and driven by a temporary script
  (neither is committed): the dialog opened as a modal in the middle of the
  window, the running state disabled the fields and both buttons and held
  through a second submit, Escape, and Cancel, the refused run kept the
  dialog open with the diagnostic and closed details, and the run that
  worked closed the dialog and showed the toast in the bottom right corner,
  still there after 4.5 seconds and gone after 5.4. The window was not
  inspected by eye in this run.

Run for branch status in rows (issue 10), Linux x64 under WSL with Bun 1.4.2,
Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 302 tests passed and 1 was skipped (it only runs in CI). They
  cover the markers for each state, the rendered row with its tooltips, name,
  and description, and the installed Timber on a temporary repository with a
  remote. There the row's counts are compared with `git status --porcelain`
  for staged, unstaged, added, deleted, renamed, and untracked files, with
  spaces and non-ASCII characters in file names (11 and 5), and ahead and
  behind with `git rev-list --left-right --count` for branches that are
  ahead, behind, both, and level. A branch that was never pushed shows "local
  only", one whose upstream was deleted shows "upstream gone", and the clean
  primary checkout shows no markers. Every file, ref, and index is the same
  after reading as before.
- The same `bun test` with no Timber on PATH: 266 passed and 38 were skipped.
- `bun run build:web`, then the built interface in headless Chrome 133,
  driven by a temporary script (not committed): the 14 sample rows showed
  every marker, and screenshots of the sidebar were looked at. Chrome's
  accessibility tree gave each row button the branch and kind of checkout as
  its name and its markers' sentences as its description, and no marker as a
  node of its own.

Run for the New dialog (issue 6), Linux x64 under WSL with Bun 1.4.2, Git
2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 370 tests passed and 1 was skipped (it only runs in CI). The
  new ones cover the argument builders and the mapping of results, the main
  process module against stand-in executables, the store (one request, a
  reload after every outcome, selection), and the dialog in every state. Five
  run the installed Timber on temporary repositories:
  - The dialog's command and `timber new <name> --base develop --result-file
    <path> --no-editor --no-agent`, typed out and run in a twin repository,
    left the same folder, branch, and start commit, as `timber ls --json`
    and Git report them.
  - A repository that is not in the list was refused, and its worktrees and
    refs were unchanged.
  - A base found on two remotes failed with "Base branch shared is missing
    or ambiguous. Select an exact branch." and created nothing.
  - A setup script that exits with 7 gave a failure with the worktree
    created and listed, and its output in the result. `openWorktree` with
    that path and setup failed again while the script did, creating nothing,
    and succeeded in the same worktree once the script worked.
  - With an editor configured and enabled in `.timber.toml`, the dialog's
    command did not start it, and a plain `timber new` in the same
    repository did.
- By hand with the installed Timber in a temporary repository: the form with
  `--` behaved as the form in the ticket; `--base` took a value that starts
  with a dash as its value; a name that starts with a dash after `--` was
  judged as a name.
- `bun run build:web`, then the built interface driven in headless Chrome 157
  by a temporary script (not committed), against the mock engine. The "+"
  opened a modal dialog titled "New worktree in timber" with the focus in
  Name and the submit button disabled; the footer followed the fields. While
  the command ran, the fields and both buttons were disabled and a second
  submit, Escape, and Cancel changed nothing. A refused run kept the dialog
  open with the diagnostic, closed details, the typed name, and four rows. A
  run whose setup failed showed "Created fix-login-bug, setup failed", a
  fifth row that was selected, and "Open with setup" over the `timber open
  --setup` command; submitting that asked for the reported path with setup,
  closed the dialog, and showed "Setup finished in fix-login-bug". A run
  that worked closed the dialog, selected the new row, and showed "Created
  worktree fix-login-bug". Screenshots of the form, the running state, both
  failures, and the toast were looked at.

Run for the Open dialog (issue 7), on top of the New dialog, Linux x64 under
WSL with Bun 1.4.2, Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 426 tests passed and 1 was skipped (it only runs in CI). The
  new ones cover the branch list parser, and the branch list against a real
  temporary repository with two remotes and `origin/HEAD`, with refs, index,
  and files unchanged; a request of the wrong shape refused in the main
  process; the store finding a reported worktree by its registered path; and
  the "Existing branch" mode and both modes together on the mock engine.
  Nine run `timber open` with the installed Timber on a temporary repository:
  - A branch with no worktree got one, with the identity `timber ls --json`
    gives it. The same branch again came back as not created, with refs,
    worktrees, and folders unchanged.
  - `origin/feat/remote-only` from the branch list opened as
    `feat/remote-only`, following it.
  - With a `post_create` hook in `.timber.toml`, opening an existing worktree
    again did not run the hook, and its absolute path with `--setup` ran it a
    second time and created nothing.
  - A failing hook reported the worktree, as created on a new one and as not
    created on an existing one, with its output kept and not logged.
  - An unknown selector, and a name that two remotes have, failed with
    Timber's guidance and changed nothing. `--help`, `--setup`, and `-w`
    after `--` were judged as selectors.
  - A repository outside the list was refused and left as it was.
- By hand with the same Timber: `origin/<branch>` is refused when a local
  branch of that name exists ("Branch <branch> already exists. Use timber
  open instead.", or "is already checked out at" its worktree), while the
  plain name opens it. Timber does not trim a selector: `" name "` matched
  nothing, which is why the app leaves the spaces off.
- `bun run build:web`, then the built interface driven in headless Chrome by
  a temporary script (not committed), against the mock engine. The dialog
  opened in "New branch" with the switch beside the title. "Existing branch"
  put the focus in its field over the ten sample branches; typing narrowed
  the list, two presses of the down arrow marked the second match, and Enter
  put it in the field and the footer. Switching to "New branch" and back kept
  what was typed in both. Text with spaces around it was shown and sent
  without them. While the command ran, the fields, both buttons, and both
  sides of the switch were disabled, and Escape and a click on the switch
  changed nothing. It closed with "Created worktree chore/update-deps" and
  the new row selected; opening it again gave "Opened chore/update-deps. Its
  worktree was already there." with the same rows. An unknown selector kept
  the dialog open with the diagnostic, and switching modes put it away. The
  ambiguous ending showed Timber's two names on their own lines. A setup
  failure showed "The worktree was created, but setup failed", the new row
  selected, and the fields set to its path with "Rerun setup" ticked. With
  "New branch" at created, setup failed, "Existing branch" showed its own
  empty form, with the new branch in its list, and going back still offered
  "Open with setup". A list that cannot be read left a note and a working
  field, and at 420 pixels wide nothing overflowed sideways. No console
  errors. Screenshots of each of these were looked at.
- Before this change was put on top of the New dialog, and not repeated
  since: `bun run start` under WSLg with `XDG_CONFIG_HOME` pointing at a
  temporary folder whose settings list one temporary repository with a
  `post_create` hook, with the "Existing branch" fields driven by a temporary
  script in the main process (not committed). Over the real bridge and with
  the real Timber, opening `feat/new-one` showed the running state, which
  held through a second submit, Cancel, and Escape, then closed with a toast
  and the new row selected, and the hook had run once. Opening it again
  reported it as already there, and the hook had not run again.
  `no/such-branch` kept the dialog open with Timber's diagnostic. A branch
  whose hook fails gave "The worktree was created, but setup failed", its
  row selected, and the fields set to its path. `origin/feat/remote-only`,
  picked by a click in the list, opened as `feat/remote-only`. Nothing the
  hook printed was in the app's log. That run had one mode and no switch, an
  untrimmed selector, and the toast "Worktree created for feat/new-one". The
  window was not inspected by eye: a grab of the X display under WSLg came
  out black.

Run for the app shell (issue 9), Linux x64 under WSL with Bun 1.4.2, Git
2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 485 tests passed and 1 was skipped (it only runs in CI). They
  include the layout part of the settings file with an older file and a
  damaged layout part, saving it against a real temporary settings file
  together with adding and removing real temporary repositories, the store's
  layout, tabs, and dialog request, and the rendered shell.
- `bun run build:web`, then the built interface driven in headless Chrome 133
  by a temporary script (not committed), at 1280 by 820 and at 960 by 820.
  Selecting a worktree in the other repository changed the breadcrumb and the
  workspace header. Tab reached, in order, the filter, Refresh, each group's
  header, Remove, and "+", every row, "Add repository", the resize handle,
  the tab that shows, and the tab panel, each with the 2 pixel focus outline;
  the disabled palette button and Settings cog were skipped. On the tab list
  the right arrow showed Changes and moved focus to it, a second one wrapped
  to Workspace, and End and Home worked. On the resize handle five repeats of
  the right arrow widened the sidebar from 272 to 352 pixels with no save
  until the key was let go, then one; End gave 480 and Home 200. A pointer
  drag of 88 pixels gave 360 with no save while it moved and one on release,
  and drags far past either side stopped at 480 and 200. Collapsing a group
  by click and by Enter hid its rows and reached the mock engine. "+" opened
  nothing. With saves failing, three changes left one note and no toast. With
  very long names the breadcrumb, the group header, and at 960 wide the
  workspace header were cut short with the whole name in `title`, the page
  did not scroll sideways, and with the sidebar at its widest the workspace
  kept 479 pixels at 960 wide. The console stayed empty. Screenshots of the
  default view, both widths with long names, the focused handle, the Changes
  tab, and the note were looked at.
- `bun run start` under WSLg, twice, with `XDG_CONFIG_HOME` pointing at a
  temporary folder that held an older settings file with one repository and
  no layout, and a temporary script and log lines in the main process (not
  committed). The first run read the default layout, three right-arrow keys
  on the handle and a click on the group header led to two saves, and the
  file then held the repository and the layout with a width of 288 and the
  group collapsed. That width showed that keys sent in one go were counted
  from a stale width, which was then fixed. The second run read that layout
  back, the same keys gave 336, and the file held 336 with the group open
  and the repository still listed. The window was not inspected by eye in
  these runs.

Run for the Done dialog (issue 8), Linux x64 under WSL with Bun 1.4.2, Git
2.43, and Timber 0.1.1:

- `timber __ide-done preview` and `apply` by hand against temporary
  repositories, to learn what they really print: a clean worktree, modified,
  staged, renamed, untracked, and ignored files, an unpublished commit, a
  detached HEAD, a locked worktree, the primary checkout, every option, a
  change after the preview, an approval with altered options, an expired
  one, and a folder of refs made read-only so that deleting the branch
  fails. The output is recorded in `tests/fixtures/timber-done`.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 602 tests passed and 1 was skipped (it only runs in CI). With
  the installed Timber on temporary repositories they check that the preview
  lists the files `git status --porcelain` shows and leaves every file, ref,
  and index as it was; that Remove deletes the folder and the branch, and
  only the folder with keep branch; that a change after the preview, the
  primary checkout, a locked worktree, another repository, a path Timber
  does not list, a preview for another worktree, an expired preview, and an
  altered approval are all refused with nothing removed; that a real partial
  failure is reported with the folder gone and the branch in place; that the
  temporary folder is empty afterwards; and that nothing is logged. With no
  usable Timber (`TIMBER_APP_TIMBER_PATH` pointing nowhere): 333 passed and
  53 were skipped.
- `bun run build:web`, then the built interface with the mock engine, driven
  in headless Chrome 133 over its debugging protocol by a temporary script
  (not committed). Done was disabled on the primary checkout with the
  reason. A clean worktree got the plain confirmation, with focus on Cancel,
  and Enter there closed the dialog and removed nothing. Enter in the base
  field asked for a preview with `--base=main` and removed nothing, and
  Remove was disabled until that preview arrived. A dirty worktree got
  "Delete anyway?" with its files and focus on Keep. With a file added
  through `timberMock.setChanges` while the dialog was open, Remove showed
  the running state, during which Escape did nothing, and then Timber's
  refusal above a new preview that listed the new file, with the row still
  in the list and focus back on Keep. Remove on that preview closed the
  dialog, took the row away, and showed the toast. A partial failure showed
  Timber's diagnostic, the row gone, and only Close. A preview set to expire
  after 1.5 seconds disabled Remove until "Preview again". A worktree taken
  off the list while its dialog was open left only Close. The console had no
  errors or warnings. Screenshots of each state were looked at.

Run for the sidebar side (issue 11), Linux x64 with Bun 1.4.2 and Git 2.43.
The installed Timber was 0.1.0-dev.0, older than required, so the tests that
run Timber were skipped:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 572 tests passed, 80 were skipped, none failed. The new ones
  cover reading, merging, and writing preferences, an older settings file,
  a damaged preferences part, saving preferences against a real temporary
  settings file at the same time as adding a real temporary repository and
  saving the layout (all three parts kept, the repository unchanged), the
  store keeping only what the engine saved, a first read that answers after
  a save, the keys and the drag on either side, and the rendered order of
  the parts on either side.
- `bun run dev:web` in the built-in browser of the Claude desktop app,
  driven by hand and by short scripts in the page. With "feat" typed in the
  filter, Settings opened at Layout with Left chosen and Save disabled.
  Choosing Right and Save moved the sidebar to the right at once and showed
  "Saved", and the filter still held "feat". On the edge, two presses of the
  left arrow gave 304 pixels from 272, the right arrow then gave 288, and a
  pointer drag of 64 pixels to the left gave 352. Tab went from the
  Workspace tab to the tab panel, the edge, then the filter. With
  `timberMock.failPreferenceSaves("disk full")`, choosing Left and Save
  showed "Could not save" with "disk full", and the sidebar stayed on the
  right. At 600 pixels wide the workspace was on top and the sidebar below
  it, with nothing scrolling sideways. The console had no errors.
  Screenshots of each of these were looked at.
- After review, the same page with saving made to take 1.5 seconds by a
  script in the page: Settings opened with focus on Layout; Tab, the down
  arrow, and Enter chose Right and saved; Escape right after did not close
  the dialog, Close was disabled, and Save read "Saving". When the save
  ended, focus was on Save, the status said "Saved", and the sidebar was on
  the right. Escape then closed the dialog.

Run for opening a worktree in an editor (issue 12), Linux x64 (Pop!_OS
24.04, natively, not WSL) with Bun 1.4.2, Git 2.43, and Timber 0.1.0-dev.0, which is older
than the app requires, so the tests that need the installed Timber skipped:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 591 tests passed and 80 were skipped (before rebasing on the
  sidebar side, see the end of this entry). New ones cover the
  command line splitter, building the command with paths with spaces and
  `{path}`, the editor preference in the settings file, the store, and the
  rendered controls and Settings section. `tests/editor-launch.test.ts` runs
  `src/bun/editor.ts` with stand-in editors, shell scripts in a folder with a
  space in its name that write their folder and each argument on a line of
  their own: the worktree path arrives as one argument, a path holding quotes
  and `$(...)` is not read by a shell, a missing executable names the
  command and the PATH, and nothing starts for a worktree Timber does not
  list. One test starts a helper Bun process that leads its own process
  group, has it open a stand-in editor, and kills the whole group: the
  editor went on and finished, and a child the helper started the ordinary
  way was killed. With `detached` turned off for a moment, that test failed.
- That New and Open never start an editor is shown by
  `tests/worktree-commands-parse.test.ts` ("the launchers are always switched
  off"), which checks that both always pass `--no-editor`.
- `bun run build:web`: built. In `bun run dev:web` (on another port) in the
  app's built-in browser: with no editor set, Open in editor opened Settings
  at Editor; Neovim showed the note about terminal sessions and the example
  command; after saving VS Code, the header and row tooltips showed
  `code /work/timber`, pressing it gave the toast, and with
  `timberMock.endEditorLaunches("not-found")` a row's control gave the note
  with the command. Screenshots were looked at.
- `grep -rn $'\u2014' src tests docs README.md`: nothing.
- With the real VS Code 1.146.0 (`/usr/bin/code`) under a Wayland session: a
  short Bun script called `createEditorLauncher` from `src/bun/editor.ts`
  with the setting `code`, the process's own environment, and a stand-in for
  the list (the installed Timber is too old to list), on a temporary
  repository whose linked worktree is at `.../my repo-worktrees/feat login`.
  It answered opened after 501 ms (the half-second watch) and exited. VS
  Code kept running in a session of its own, with the folder as its one
  argument and the user's systemd as its parent, and its own window state
  then listed a window for exactly that folder.
- After review, rebased on the sidebar side (issue 11), with the fixes:
  - `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  - `bun test`: 640 tests passed, 80 were skipped, none failed. Added since:
    dollar signs in the path where `{path}` stands (one through a stand-in
    editor), a worktree path that is not a full path, a batch file refused
    on Windows (acted out with `platform: "win32"` on Linux), no terminal
    answer for an unlisted worktree, line breaks and no-break spaces in the
    command, Other with nothing typed, the terminal editor warning, an
    unreadable editor refused in a save, the Editor panel mounted and hidden
    while Layout shows, and the mock's answer for an unavailable repository.
  - `bun run dev:web` in the built-in browser: `vim -p` typed under Editor
    showed the terminal editor warning; after switching to Layout and back
    the field still held `vim -p` with Other chosen. On a hovered row and
    the selected row the branch markers ended at 217 pixels and the editor
    control started at 223.
  - VS Code again, the same way, after closing the window above (its
    process was sent SIGTERM; nothing else of VS Code was running). Setting
    `code --new-window {path}`, worktree `.../my repo-worktrees/cash$&x $$ it`.
    It answered opened after 505 ms and the script exited. VS Code ran as
    `code --new-window <that exact path>` in a session of its own, and made
    its workspace storage for exactly that folder. Its process was then sent
    SIGTERM and it closed, recording that folder as its last window. The
    windows were not looked at by a person.

Run for terminal sessions (issue 13), Linux x64 (Pop!_OS 24.04, natively,
Wayland) with Bun 1.4.2, Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 762 tests passed and 1 was skipped (it only runs in CI). New
  ones in `tests/terminals.test.ts` run real shells in pseudo terminals in a
  temporary repository with a linked worktree whose path has a space: the
  shell starts in the worktree's folder with `TERM=xterm-256color`; one
  session per worktree, also for two requests at once; a path Timber does
  not list, a repository not in the list, and a relative path start
  nothing; `stty size` follows a resize, and a size out of range is clamped;
  a script that switches to the alternate screen and reads one raw key gets
  it; parts are numbered and a snapshot holds them; `exit 3` leaves the
  session with exit code 3 until it is closed; closing ends every process in
  the shell's session, a background `sleep` and a program that ignores
  SIGHUP included, and leaves `git status` and the refs as they were;
  a program that needs 0.3 seconds after SIGHUP to clean up gets to;
  a `nohup` job outlives a shell that exits by itself and ends when the
  session is dismissed; killing all sessions at once leaves nothing; a
  window that catches up while output is still being gathered gets it all
  in the fresh start; a link reaches a stand-in `xdg-open` as one argument
  that no shell reads; a window that draws nothing
  stops getting parts and then gets one part that starts afresh with the
  end of the output; and on Windows nothing starts. `tests/terminal-parse.test.ts`
  covers the pure rules, the feed, the keys, and the quit guard;
  `tests/terminal-store.test.tsx` the store and the rendered pane against
  the mock engine.
- `bun run build:web`: built, with xterm.js in a chunk of its own.
- `bun run dev:web` (on another port) in the app's built-in browser: Open
  terminal showed the mock shell, `pwd` answered, selecting another worktree
  and coming back showed the same screen, `timberMock.requestQuit()` showed
  "Quit Timber?" with focus on Keep running, Escape closed it, `exit`
  showed "Exited with code 0" with Dismiss, and Dismiss brought back Open
  terminal. No console errors. Screenshots were looked at.
- `bun run start` with `XDG_CONFIG_HOME` pointing at a temporary folder,
  `TIMBER_APP_REPOS` naming a temporary repository with a linked worktree
  at `.../my repo-worktrees/feat term`, and a temporary driver in the main
  process (not committed) that clicked the interface and evaluated script
  in the window over Electrobun's RPC. Text went in through the clipboard
  and Ctrl+Shift+V, which is the same path as typing (xterm.js `onData`,
  the RPC message, the pseudo terminal), and Enter and `q` as key events:
  - Open terminal started bash in the worktree's folder; `pwd` printed it
    and `stty size` said 24 125. After the window was made 900 by 600,
    `stty size` said 18 77 and the earlier lines were wrapped again.
  - `less /etc/os-release` drew its full screen, and `q` brought back the
    prompt and the lines before it.
  - A text put on the system clipboard and pasted with Ctrl+Shift+V ran
    (`pasted-42`).
  - Selecting the primary checkout showed Open terminal; selecting the
    worktree again showed the same screen.
  - With a background `sleep` and a program that ignores SIGHUP in front,
    the close control ended all four processes of the session.
  - With a terminal running, quitting (`Utils.quit()`) did not quit and the
    window showed "Quit Timber?". Keep running closed it with the processes
    alive. Quitting again and Quit ended all four processes, and the app
    exited with 0.
  - SIGTERM to the app process alone showed the same question, and Quit
    ended both processes. At first SIGTERM was meant to quit without
    asking, through a signal listener; it never ran, because the app's code
    runs in a Worker, where Bun does not run signal listeners. That was
    taken out.
  - SIGTERM to the whole process group, as `timeout` sends it to `bun run
    start`, stopped Electrobun's GTK event loop (`[stopEventLoop]` in the
    log). With a terminal running, the app then stayed alive with a window
    that no longer answered and went white once it was closed again. After
    the fix the window did not answer within two seconds, the app ended the
    terminal's processes, and it exited; no window was left.
  - A close request sent to the window over X11 (`WM_DELETE_WINDOW`, the
    same `delete-event` the close button gives) showed the question; Keep
    running kept the session running, a cancel event (what Escape sends)
    closed the question, a second
    close request showed it again, and Quit exited with 0. Screenshots of
    the window (`import -window`) before, during, and after were looked at.
  The window was not looked at by a person in these runs.
- After review, ending a session was changed to wait for every process in
  it, not only the shell, to signal only what was left once the shell
  ended, and to send held output in the right order; links now open through
  `xdg-open` without a shell. These changes ran in the tests above only, not
  in the desktop window.

Run for the Changes tab (issue 16), Linux x64 (Omarchy, Hyprland on Wayland,
natively) with Bun 1.4.4, Git 2.56.1, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 821 passed, 1 failed. The failure is the terminal test
  "closing a session ends everything it started", which fails the same way
  on `main` without this change. Once, under the full suite, the
  installed-Timber test "an editor configured in Timber does not start"
  failed too; alone it passed three times out of three.
- The new tests read real temporary repositories with every kind of change:
  modified, staged and then edited again, deleted, staged deletion, staged
  rename, binary, a link turned into a file, untracked files in a new
  folder and with non-ASCII names, an empty file, a file of more than 5,000
  lines, one of more than 512 KiB, a `*` in a file name, a merge conflict,
  and a repository with no commit yet. The list equals what `git status
  --porcelain=v1 -uall` lists, and diffs equal `git diff` and `git diff
  --cached`. After every list and diff, with the index's file times made
  stale, files, refs, and the index bytes were unchanged. Without
  `GIT_OPTIONAL_LOCKS=0` that test fails, because Git rewrites the index.
- `bun run build:web`, and `bun run dev:web` driven in headless Chromium
  over the DevTools protocol: every kind in the billing sample showed, the
  binary and large notices showed instead of lines, ArrowDown moved the
  selection and the focus, and at 600 pixels wide the page did not scroll
  sideways. Screenshots were looked at.
- `bun run start` with `TIMBER_APP_REPOS` naming a temporary repository with
  a linked worktree at `.../repo-worktrees/feat changes`, and a temporary
  driver in the main process (not committed) that clicked the window and
  logged what the RPC calls answered: the list came back as Git's status
  (2 staged, 6 unstaged), and the diffs as text, binary, and too large as
  expected. The index's SHA-256 and `git status` were the same afterwards.
  Screenshots of the window (`grim`) were looked at. A first try loaded the
  browser build, because `bun run dev:web` was still serving port 5173.

Run for several sessions per worktree (issue 14), Linux x64 (Pop!_OS, natively)
with Bun 1.4.2 and Git 2.43:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 846 tests passed and 1 was skipped, after merging the Changes
  tab from `main` (786 before). With a real shell in a
  temporary repository: three sessions in one worktree, two of them started
  at once, got "Terminal", "Terminal 2", and "Terminal 3", each printed only
  what was typed into it, closing the second left the other two running and
  answering, and the next one took "Terminal 2" again. Renaming cleaned up
  the name, kept the order, refused an empty name, and survived the shell
  exiting. In the store and the rendered app: the newest session shows,
  switching chips leaves every session running with its output unchanged,
  closing the chip that shows shows the next one, output to a session that
  is not on screen marks its chip until it shows (also across worktrees and
  the Changes tab), the sidebar count follows the running sessions, Done and
  a worktree that left the list end every session with one toast, and the
  chips render as a tablist with one tab stop.
- `bun run build:web`: built.
- `bun run dev:web` in the built-in browser of the Claude desktop app, driven
  by clicks, typing, and short scripts in the page. Three sessions ran in one
  worktree. Ctrl+Shift+S from inside a terminal put the focus on its chip;
  the left arrow showed the session before it with the focus kept on the
  chips; F2, typing, and Enter renamed it and put the focus back on its chip;
  Escape in the field kept the name. A click on the chip that shows put the
  keyboard in its terminal. Delete closed the session that showed and moved
  the focus to the chip that now showed; closing the last one put it on
  "Open terminal". An exited session showed a hollow dot and "exit 1", a
  session that printed while hidden showed the ring, and the sidebar row
  showed 2 for two running sessions. Ctrl+PageDown dispatched to the
  terminal showed the next session with the keyboard in it; a real
  Ctrl+PageUp key press did not reach the page there, because the browser
  pane takes it, so it is unverified in the desktop window.
- Not run: the desktop window (`bun run start`), so neither the keys nor
  several real shells through the RPC bridge were tried there.

Run for agent sessions (issue 15), Linux x64 (Pop!_OS 24.04, natively) with
Bun 1.4.2 and Git 2.43:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 878 tests passed and 1 was skipped (846 before). With pretend
  agents (shell scripts on the sessions' PATH) in a temporary repository: an
  agent started in the worktree's folder under its own name with the
  executable as found; `fake-codex --model "big one" --sandbox=workspace-write`
  got exactly those three arguments; two agents and a terminal ran in one
  worktree at once, each with only its own output, and a second Codex took
  "Codex 2"; a missing executable, a missing full path, and a relative path
  started nothing, kept no session, sent no change, named the command and
  the PATH searched, and left the running agent and terminal answering; an
  agent name not in the settings started nothing, not even a shell; closing
  an agent ended its process. In the store and the rendered app: agents
  start only through `openTerminal` with an agent, New and Open start no
  session, the pane shows the failed command, and the Agents section
  validates names and saves only the agents.
- `bun run build:web`: built.
- `bun run dev:web` in the built-in browser of the Claude desktop app: Start
  Claude Code from an empty worktree; "+" opened the menu with Terminal,
  Claude Code, Codex, and Set up agents; the arrows and Enter started Codex
  with the keyboard in its terminal; with `claude` acted out as missing, the
  pane said "Claude Code did not start" with the PATH and the command while
  both sessions kept running; End and Enter opened Settings at Agents, and
  an agent added there with arguments was saved. With ten chips, "+" sat at
  the window's right edge and the menu opened to its left, inside the
  window. Tab from the menu closed it and moved on from "+". Adding an
  agent put the focus in the new row's name, and removing one on the next
  row's Remove.
- The real Claude Code 2.1.325 and Codex CLI 0.169.0 were started through
  `createTerminalSessions` in a temporary repository, as agents with the
  commands `claude --version` and `codex --version`: both were found on the
  PATH, printed their versions in the pseudo terminal, and exited with 0.
- Not run: the desktop window (`bun run start`), so the menu and agents
  through the RPC bridge, and an interactive agent session, were not tried
  there.

Run for watching for changes (issue 24), Linux x64 (Pop!_OS 24.04, natively,
COSMIC on Wayland) with Bun 1.4.2, Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 923 tests passed and 1 was skipped, after merging agent
  sessions from `main` (891 before). New ones cover which file
  names count; grouping with a stand-in clock (one report after 300 ms of
  quiet, one every 2 seconds during a long burst); a missing `worktrees`
  folder, one that goes and comes back, a watch that cannot start and one
  that breaks; the policy while hidden, shown, and refocused, the order of
  stamp and report, the longer wait after a slow check, a change seen
  across a failed check, and a check that never answers; the store's
  `attend` calls; and, against real temporary repositories, a commit, a
  nested branch, a checkout, adding and removing linked worktrees, a
  checkout inside one, and staging a file in a repository removed and made
  again in place each reported, file edits and the app's own status check
  reported nothing, the stamp changed with an edit, a second edit of the
  same file, and a new file, and reading it left every file, ref, and the
  index as they were (with `GIT_OPTIONAL_LOCKS=0` taken out, that test
  fails, because Git then rewrites the index). The real-repository tests
  were run three times in a row without a failure.
- `bun run start` with `TIMBER_APP_REPOS` set to a temporary repository and
  `XDG_CONFIG_HOME` to a temporary folder, with a temporary log line in the
  main process for each report and each `attend` (not committed). This ran
  before the review fixes (re-watching a common directory made again in
  place, keeping the last stamp across a failed check, the 10 second limit
  on a check, and one watch update at a time), which were run in the tests
  only. The window sent `attend` with the selected worktree once the list
  loaded. From a
  terminal: a commit was reported after 347 ms, `git worktree add` after
  351 ms, editing a file after 4.0 s, and editing it again after 3.0 s; 200
  new branches and 20 commits within 435 ms were reported once; 12 idle
  seconds brought no report. Over 20 idle seconds the main process used 9
  ticks of CPU at 100 per second (under half a percent of one core) with
  one repository. No lock errors appeared.
- Not run: hiding or minimizing the desktop window, so whether its webview
  sends `visibilitychange` there is unverified; the hidden behaviour is
  tested only in the policy and the store. Several repositories at once in
  the desktop window. A rebase in the desktop window (the burst above stands
  in for it). The window was not inspected by eye.

Run for the Settings screen with Timber's settings (issue 21), Linux x64
(Omarchy, Hyprland) with Bun 1.4.4, Git 2.56.1, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built.
- `bun test`: 961 passed, 1 skipped, and 1 failed, after rebasing onto watching
  for changes from `main`. The failure is "closing
  a session ends everything it started, even what ignores a hang-up", which
  times out after 5 seconds on `main` too, without this change. New tests
  read real temporary files: values match the file, a missing file is "not
  configured", a malformed, too large, binary, folder, and unreadable file
  each give an error, a folder outside the list is refused, every file's
  bytes and times are unchanged after reading, a credential file made
  unreadable (mode 000) still counts as saved, and a token put in arguments,
  scripts, and an unknown key appears nowhere in what is answered or
  rendered. With a real pseudo terminal, a stand-in Timber started as
  `timber setup` and `timber setup --global` in the worktree's folder, read
  a typed line, and its exit was reported.
- `bun run dev:web` in headless Chromium over the DevTools protocol: Machine
  and Repository showed the sample values, api-server "Not configured",
  billing the error, and Run timber setup closed Settings and showed a
  "Timber setup" chip. No console errors. Screenshots were looked at.
- `bun run start` under Xvfb, with `XDG_CONFIG_HOME` and `TIMBER_APP_REPOS`
  naming temporary folders, and a temporary driver in the main process (not
  committed): Machine showed the values of the temporary `config.toml`, Jira
  as configured from its credential file, and GitHub and Linear as not
  configured. Repository showed the configured repository's values with
  "From the machine defaults" where it set none, the bare one as "Not
  configured", and the malformed one as an error with setup unavailable and
  why. A token in the agent's arguments and in a setup script showed
  nowhere. Run timber setup closed Settings and started the real `timber
  setup` in the primary checkout, which drew its settings screen; Ctrl+C
  ended it with code 0. After `base_branch` was changed on disk, opening
  Settings again showed the new value. The machine file and the credential
  file were byte for byte the same afterwards. Screenshots were looked at.

Run for first-run setup (issue 23), Linux x64 with Bun 1.4.2, Git 2.43, and
Timber 0.1.1, after rebasing onto Timber's settings in Settings from `main`:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built.
- `bun test`: 999 tests passed and 1 was skipped. New ones cover, against a
  real temporary repository: neither file, machine defaults in the home
  folder and under `XDG_CONFIG_HOME`, a relative `XDG_CONFIG_HOME` ignored,
  a `.timber.toml` in a linked worktree not counting, one in the primary
  checkout counting, an unreadable home folder giving `unknown`, and
  reading leaving every file and ref as it was; the installed Timber
  listing the repository with its setup from the primary checkout and from
  a linked worktree; and a stand-in setup that saves, run as a Timber setup
  session in a pseudo terminal by the main process module, after which the
  installed Timber's listing reads the repository as set up. Also the
  dismissed prompts in the layout and the settings file, and, against the
  mock engine, the four acceptance criteria of the issue, setup from a
  linked worktree, a missing primary checkout, a setup that ends while a
  reloaded window has not listed its sessions yet, and the answer on an
  operating system without terminals. That reload test fails with the
  reload after the session list taken out.
- `bun run dev:web` in the browser pane: adding `docs-site` showed the
  prompt; Set up Timber opened a Timber setup session in its primary
  checkout; answering `save` ended it with exit code 0 and the prompt went
  away.

Run for fetching (issue 25), Linux x64 (Pop!_OS 24.04, natively, COSMIC on
Wayland) with Bun 1.4.2, Git 2.43, and Timber 0.1.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1074 tests passed and 1 was skipped, after merging `main`
  with the Timber settings change (998 before the merge, 923 before this
  change).
  New tests cover,
  against real temporary repositories with a bare remote and two clones: a
  push from the other clone showing as behind, a force-push marked (and an
  ordinary push not), a deleted remote branch showing as gone with its local
  branch kept and its mark dropped, local branches, tags (also with
  `fetch.pruneTags` set and a local-only tag), HEAD, the index, the stash,
  and both working trees left as they were while a mirror refspec is
  configured, no `FETCH_HEAD`, a fetch that brings nothing new waking no
  watcher, a remote no branch tracks not fetched, an unreachable remote
  failing as offline at once, and a remote that asks for credentials
  failing as authentication without asking. With a stand-in clock and Git:
  nothing fetched before the preferences are read or with background
  fetching off, the first fetches 10 and 15 seconds in, the interval, the
  wait while hidden, one fetch per repository and two at once, the
  backoff (10, 20, 40, 60, 60 minutes from 5), never sooner than a long
  interval, the exact fetch command, and stopping. Also the setting, the
  marks in the settings file, the store, the sidebar, and the row.
- The next three desktop runs were made before the review fixes
  (the mark keeping the branch's commit and going once level, marks judged
  by their time, a repository removed or switched off while its fetch waits
  or runs, a background fetch stopping before its next remote, the slot
  hand-off, the runner not waiting on a stray process's
  pipes, and keeping "off" when the interval cannot be read). Those were
  run in the tests only.
- `bun run start` with `XDG_CONFIG_HOME` set to a temporary folder whose
  settings listed one temporary clone with three tracked branches and the
  interval at 1 minute, with temporary log lines in the main process for
  each fetch status, each read, and each `forcePushSeen` (not committed).
  Before start, the other clone pushed to main and deleted the remote
  branch of `doomed`. The first background fetch ran 10 seconds after the
  list loaded, and the reload after it read main 2 behind and `doomed`
  gone. A real force-push to `feature` made while the app ran was read as
  `forcePushed` after the next fetch, one minute later, and the mark was
  still in the settings file on the next start. Three fetches ran in 150
  seconds. Local branches, tags, and the status of both worktrees were the
  same afterwards, and there was no `FETCH_HEAD`.
- The same with the remote's URL changed to `https://127.0.0.1:9/`: one
  fetch failed as offline 10 seconds in, and no other was tried in the 100
  seconds the app ran. Nothing asked for anything.
- The same with background fetching off, under `strace -f -e
  trace=execve`, after the other clone force-pushed a commit made on the
  repository's first commit to `main` (a real rewrite of `origin/main`):
  of 74 Git runs in 60 seconds, none was a fetch.
- After the review fixes, `bun run start` again on the same temporary
  repositories, with the window captured by its X11 id (`xwininfo`, then
  `import -window`): seen by eye, `main` showed a red "force-pushed" with
  2 to pull and the header said "origin/main was rewritten: 0 ahead, 2
  behind" (the force-push to `main` from the run above, fetched now that
  background fetching was on again), `doomed` showed "upstream gone", and
  `feature` 1 behind and 1 ahead. A mark saved by the earlier build, without the branch's commit,
  was dropped on reading, as designed. Clicks sent through XTest did not
  reach the window under COSMIC, so a click in the desktop window was not
  tried.
- `bun run dev:web` in the browser pane, by eye and by clicking: Fetch now
  shows on hovering a repository's header; with
  `timberMock.endFetches("offline")` a click left the grey "offline" beside
  the name and no dialog; a working fetch then showed the toast "Fetched
  timber" and took the marker away; after `timberMock.forcePush`, the row
  showed the red "force-pushed", which stayed while the worktree was
  selected and went once another worktree was clicked, and
  `timberMock.seenForcePushes()` held that mark's time; Settings listed
  Fetching after Agents with its switch and interval.
- CI (`.github/workflows/ci.yml`, Ubuntu 24.04 with Git 2.56.1) first
  failed the test of a remote that wants a password: Git 2.56 says
  "unable to get password from user" where 2.43 says "terminal prompts
  disabled". That wording is now read as authentication, and both CI
  runs pass.
- With real credentials, through `createFetcher` and `createGitRunner`
  from a script against a fresh clone of this private repository, with
  `origin/main` moved back three commits first: over SSH (the person's
  key, no SSH command configured, so batch mode) the fetch worked in 0.7
  seconds, moved `origin/main` back, reported the change, and left local
  branches and tags as they were. With the remote changed to HTTPS and
  nothing stored for it, it failed in 0.24 seconds as authentication
  ("terminal prompts disabled") without asking.
- Not run: a credential helper or agent that shows its own prompt, a click
  in the desktop window itself, and anything on Windows or macOS.

Run for starting an agent from the New worktree dialog (issue 53), Linux
x64 (Pop!_OS 24.04, natively) with Bun 1.4.2 and Git 2.43:

- `bun run typecheck`: no errors. `bun run typecheck:desktop` was not run.
- `bun test`: 1097 tests passed and 1 was skipped (1074 before this
  change). `tests/new-worktree-agent.test.tsx` covers, on the mock engine,
  each acceptance item of the ticket: creating with an agent leaves the new
  worktree selected with that agent's session running on the Workspace tab;
  None starts nothing; a failed setup starts nothing, twice, and the "Open
  with setup" that works starts the agent with `timber new` asked once; an
  existing worktree opened starts nothing; and an executable that is not
  found leaves the pane's note and the worktree. Also Existing branch
  creating a worktree, setup finishing in a worktree it created (after two
  failures, and after a refusal and a missing result in between, a test
  that fails with that fix taken out), one that was already there, an edit
  in between, a list that cannot be read again, the field, and the footer.
  The tests submit through the dialog's controller, the wiring the
  component uses: with the agent start taken out of it, 8 tests failed.
- `bun run build:web`: built.
- `bun run dev:web` in the browser pane, by eye: the Agent field showed
  Claude Code picked, and the footer showed `claude` under the Timber
  command. Creating `feat/agent-demo` closed the dialog, selected the new
  worktree, showed the toast, and the Workspace tab showed a running
  Claude Code session.
- `grep -rn $'\u2014' src tests docs README.md`: nothing.
- Not run: the desktop app, and so a real agent executable started this way
  through the RPC bridge; and anything on Windows or macOS.

Run for the desktop app on Linux (issue 28), Pop!_OS 24.04 LTS x64,
natively, kernel 7.2.15, COSMIC on Wayland, with Bun 1.4.2 (the
Electrobun toolchain brings its own Bun 1.4.4), Git 2.43.0, Timber 0.1.1,
Electrobun 2.0.6, and from the distribution `libwebkit2gtk-4.1-0` and
`libjavascriptcoregtk-4.1-0` 2.52.6, `libgtk-3-0t64` 3.24.41,
`libayatana-appindicator3-1` 0.5.93, and `librsvg2-2` 2.58.0 (the list
WSLg needed, see issue 1 above):

- `bun install --frozen-lockfile`, `bun run typecheck`, and `bun run
  typecheck:desktop`: no errors.
- `bun test`: 1074 tests passed and 1 was skipped, and 1097 with 1
  skipped after rebasing onto the issue 53 change. The type checks were
  run again there, with no errors.
- `bun run build`: completed, with `build/stable-linux-x64/Timber`.
  Its `bin/launcher` is an installer, not the app: run once, it copied the
  app to `~/.local/share/com.codingm8s.timber/stable/app`, added
  `Timber.desktop` to `~/.local/share/applications` and to `~/Desktop`, and
  exited with 0. The installed `app/bin/launcher` then starts the app.
- The installed app in the COSMIC Wayland session: the window opened, found
  Timber, and listed the 14 worktrees of this repository with their
  markers, seen by eye in a screenshot. The window was an X11 window
  (found with `xwininfo` on the session's XWayland display), so the app
  runs through XWayland, not as a native Wayland client. The log has one
  `X11 Error: GLXBadWindow (code 168)` on start; nothing on screen was
  wrong (explained by issue 64, see
  [the GLXBadWindow line at start](architecture.md#the-glxbadwindow-line-at-start)).
  No clicks were sent to this window in this run (an earlier run found
  that XTest clicks do not reach it under COSMIC, see issue 25 above), so
  terminals, the folder picker, and editor launching were checked in
  Xephyr only.
- The same installed app in a nested X server, `Xephyr :2` with no window
  manager, started with `DISPLAY=:2`, no `WAYLAND_DISPLAY`,
  `XDG_SESSION_TYPE=x11`, and its own `XDG_CONFIG_HOME`. Clicks and keys
  were sent with XTest and checked in screenshots:
  - With `TIMBER_APP_REPOS` naming this repository, the window listed its
    14 worktrees. Open terminal started bash in the primary checkout, and
    `echo` printed back. Closing the window asked "Quit Timber?", and Quit
    exited with 0.
  - With an empty settings file, "Add repository" opened GTK's own file
    chooser, an "Open File" window of the app's own process on the
    Xephyr display. Typing the repository's path and Select added
    it, showed "Added timber-app", and saved it with its common directory.
  - Open in editor, with a stand-in shell script as the editor, ran it in
    the worktree's folder with the folder as its one argument and showed
    the toast. VS Code and Zed were not started.
  - The log had `libEGL warning: DRI3 error: Could not get DRI3 device`
    and `X11 Error: GLXBadWindow (code 170)`; the window drew normally.
    The second line is harmless, see
    [the GLXBadWindow line at start](architecture.md#the-glxbadwindow-line-at-start).
- `bun run dev` in the same Xephyr: the window opened and listed the
  worktrees. Touching `src/bun/index.ts` rebuilt and relaunched it. Closing
  the window leaves the watcher running until it is stopped.
- `bun run dev:hmr` in the same Xephyr: Vite served on port 5173, the
  window connected to it, and touching `src/mainview/styles.css` was a hot
  update (`hot updated: /styles.css` in the webview's console).
- Not run: a real X11 login session (this machine has none, only
  Xephyr), a native Wayland window, `GDK_BACKEND=wayland`, GNOME, KDE, or
  any other distribution, and an NVIDIA GPU. The system packages were
  already installed, so which of them a clean system needs was not tested
  (tested later, see issue 67).
  The `typecheck-desktop` CI job was added and has not run yet.

Run for the display server on Linux (issue 63), the same Pop!_OS 24.04 LTS
x64 machine, COSMIC on Wayland (`XDG_SESSION_TYPE=wayland`,
`WAYLAND_DISPLAY=wayland-1`, XWayland on `DISPLAY=:1`), with the dev build
from `bun run dev`. Its `libNativeWrapper.so` is byte for byte the one in
the Electrobun 2.0.6 toolchain. Each launch had its own `XDG_CONFIG_HOME`
and `TIMBER_APP_REPOS` naming this repository:

- `objdump -d` of `libNativeWrapper.so` and `libNativeWrapper_cef.so`:
  both `initializeGTK()` functions call `ensureXlibThreadSupport`, then
  `setenv("GDK_BACKEND", "x11", 1)`, then `gtk_init`. The strings
  `wayland` and `WAYLAND_DISPLAY` are read only by the screen capture
  code. The source of `v2.0.7-beta.24` still has the same `setenv`.
- Default environment: the window was an X11 window on `:1`
  (`xwininfo -root -tree`).
- `GDK_BACKEND=wayland`: with no Timber window on `:1` before the launch,
  the window again appeared there as an X11 window, and its `_NET_WM_PID`
  (`xprop`) was the app's `bun` process. The variable was not honoured.
- `GDK_BACKEND=wayland` with `DISPLAY` unset (`env -u DISPLAY`): the log
  had `Gtk-WARNING **: cannot open display:` and `Child process exited with
  code: 1`. No window opened.
- Not run: any other compositor or distribution, a real X11 login session,
  and anything that removes the `setenv` (such as an `LD_PRELOAD` shim),
  since the rest of the wrapper needs X11 anyway.

Run for the desktop app on a second Linux system (issue 28), Omarchy
4.0.0 alpha (the `omarchy-dev` package, `4.0.0.r7955.g15d240a`,
Arch based) x64, Hyprland 0.57.2 on Wayland (`XDG_SESSION_TYPE=wayland`,
`WAYLAND_DISPLAY=wayland-1`, XWayland 24.1.15 on `DISPLAY=:0`), monitors at
scale 1, with Bun 1.4.4, Git 2.56.1, Timber 0.1.2, and Electrobun 2.0.6, at
commit `43e9c49`. The machine has Intel Arc and NVIDIA RTX 4050 graphics
(driver 615.78.08). `/bin/sh` is bash. Each launch had its own
`XDG_CONFIG_HOME`, and `TIMBER_APP_REPOS` naming this repository unless
said otherwise:

- `pacman -Q`: `gtk3` 3.24.52, `webkit2gtk-4.1` 2.54.2,
  `libayatana-appindicator` 0.6.1, and `librsvg` 2.63.4 were already
  installed, so which of them a clean system needs was not tested (tested
  later, see issue 67).
- `bun install`: 54 packages installed. `bun run typecheck` and `bun run
  typecheck:desktop`: no errors.
- `bun test`: 1104 passed, 1 skipped, and 1 failed, the same one in four
  runs: "closing a session ends everything it started, even what ignores a
  hang-up" in `tests/terminals.test.ts` waited for four processes and found
  three. Its `sh -c 'trap "" HUP; sleep 301'` leaves a shell and a sleep
  where `sh` is dash; bash replaces itself with the sleep (seen with `ps`).
  With `; :` added after the sleep the test passed three times, and the
  whole suite was 1105 passed, 1 skipped, 0 failed.
- `bun run start`: the window opened. `hyprctl -j clients` listed it with
  class `Timber-dev` and `xwayland: true`, and a screenshot (`grim`) showed
  this repository and its worktrees.
- `bun run build`: completed, with `build/stable-linux-x64/Timber`.
- The built launcher, run in the real home folder with a display: exit 0.
  It wrote the app to `~/.local/share/com.codingm8s.timber/stable/`, the
  menu entry, and `~/Desktop/Timber.desktop`, and then started the installed
  app, which showed "No repository yet". The menu entry had no `Icon=`, and
  `desktop-file-validate` gave the same `Comment` warning as in issue 62.
- Input to the window: XTest clicks (`xdotool`) did not reach it, as under
  COSMIC, and neither did a mouse button sent with Hyprland's
  `send_shortcut`. Real clicks did: the pointer was moved with `hyprctl`
  and the button pressed through `ydotool` (uinput). Keys sent with
  `send_shortcut` to the window arrived. The steps below used these.
- Terminals: Open terminal started bash in the primary checkout, and `echo
  hi42` printed back. Closing the window then asked "Quit Timber?"; Quit
  ended the app (`[stopEventLoop] Initiating clean event loop exit`) and the
  session's bash.
- Open in editor with no editor saved opened Settings on Editor. With the
  Zed choice saved it failed with "zed" not found: Arch installs Zed as
  `zeditor`. The message was right but printed the whole PATH, about 20
  lines here. With VS Code saved, a VS Code window opened on the worktree's
  folder.
- "Add repository" was refused while `TIMBER_APP_REPOS` was set, with the
  note saying so. Without it, the chooser was not GTK's own: Omarchy sets
  `GTK_USE_PORTAL=1` and its portal runs `folio chooser`, a Wayland window
  of another process that opens on the focused workspace. Select returned
  the folder the chooser was showing, the home folder, and the app answered
  "Not a Git repository". Going into a folder in that chooser could not be
  done with sent input, so adding a real repository this way was not run.
- `X11 Error: GLXBadWindow (code 170)` was in the log once on every start
  (issue 64). In six starts of the installed app, the three with
  `WEBKIT_DISABLE_DMABUF_RENDERER=1` had no such line and the three without
  had one; the window drew the same by eye. One start each with
  `WEBKIT_DISABLE_COMPOSITING_MODE=1`, `LIBGL_ALWAYS_SOFTWARE=1`, and
  `__GLX_VENDOR_LIBRARY_NAME=mesa` still had it. See
  [the GLXBadWindow line at start](architecture.md#the-glxbadwindow-line-at-start).
- `nvidia-smi` listed no process on the NVIDIA card while the app ran, and
  the app had both Mesa and NVIDIA libraries loaded. Which card drew the
  window was not established, so this is not a run on an NVIDIA GPU.
- `bun run dev`: closing the window ended the app and left `electrobun dev
  --watch` running, as documented. Touching `src/bun/index.ts` printed
  "Change detected" and opened the window again. SIGINT to the process
  group ended every process.
- `bun run dev:hmr`, run twice: the window connected to Vite on port 5173,
  and after the window closed nothing of the command was left and the port
  was free. The first run logged 13 lines of `The request id ... is outside
  of Vite serving allow list` for files of another checkout of this
  repository; the second run had none and drew normally. The cause was not
  established (the dev app's web data folder is shared between checkouts
  and was older than this run).
- `uninstall --quiet`: exit 0. The app folder and both entries were gone;
  `~/.local/share/com.codingm8s.timber/stable/WebKit`, 20K of web data the
  app had written, was left.
- Not run: adding a real repository through the chooser, `timber setup`,
  starting an agent, the Changes tab, Zed and Neovim as editors, fractional
  scaling, a hot update under `dev:hmr`, and the menu entry started from a
  launcher.

Run for what uninstalling leaves behind (issue 74), Omarchy 4.0.0 alpha
(`omarchy` 4.0.0.r7968.gc3c8acf, Arch based) x64, natively, Hyprland 0.57.2
on Wayland with XWayland 24.1.15, Bun 1.4.4, Electrobun 2.0.6,
`webkit2gtk-4.1` 2.54.2, Timber 0.1.2, on commit `b7e5058`. Every install
and uninstall ran with `env -i PATH=/usr/bin:/bin HOME=<temporary folder>`,
and the app was started with that HOME plus `DISPLAY=:0` and
`XDG_RUNTIME_DIR`, so nothing was written to the real home folder:

- `bun run build`: completed. The built `bin/launcher`: exit 0, ending at
  "Installation completed successfully!".
- The installed `app/bin/launcher`, left open for 12 seconds and then ended
  with SIGTERM: it logged the settings path and "Timber 0.1.2 at" the real
  Timber. It made `stable/WebKit` beside the app (16K) and
  `~/.cache/com.codingm8s.timber-app/stable` (20K). It made no
  `~/.config/timber-app`, as nothing was saved, and no folder for the app
  under `~/.local/state`. Also new in that home, and not the app's own:
  `~/.cache/mesa_shader_cache`, `~/.bun/install/cache`, and
  `~/.local/state/timber/setup-hint-shown`.
- `uninstall --quiet`: exit 0. The app folder, `self-extraction`,
  `uninstall`, `.electrobun-uninstall.json`, and both entries were gone.
  `stable/WebKit` and `~/.cache/com.codingm8s.timber-app/stable` were left.
- The launcher run again over those leftovers: exit 0.
- `uninstall --delete-data` and `uninstall --delete-data --quiet`: `error:
  InvalidArguments`, exit 1, and the install was as before.
- `uninstall --quiet --delete-data`: exit 0.
  `~/.local/share/com.codingm8s.timber-app` and
  `~/.cache/com.codingm8s.timber-app` were gone whole, and both entries.
- Installed once more with a `~/.config/timber-app/settings.json` put there
  by hand, then `uninstall --quiet --delete-data`: exit 0, and the settings
  file was still there.
- Electrobun's "Uninstalling" guide and `package/src/extractor/main.zig` at
  tag `v2.0.6`, read with `gh api` on 2026-11-18: `--quiet` is "App",
  `--delete-data` is accepted only after it, and there is no configuration
  for uninstall paths.
- `grep -rn $'\u2014' README.md docs`: nothing.
- Not run: the uninstaller without arguments and its dialog, an install
  with the XDG folders set elsewhere, an uninstall after an update, and
  anything on Windows or macOS.

Run for uninstalling from the app (issue 74), on the same machine and
versions, with the changes of this issue on top of commit `b7e5058`. Installs
ran as above, into a temporary home folder that also held a
`~/.config/timber-app/settings.json`. The window took keys sent with
Hyprland's `send_shortcut` dispatcher, and pictures of it were taken with
`grim`:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1256 tests, 1255 passed and 1 skipped. With main merged in
  at `543b346`: 1395 tests, 1394 passed and 1 skipped.
- `bun run build`: completed.
- `uninstall --quiet --delete-data` by hand while the installed app was
  open: exit 0. The files were gone and the app kept running; ended with
  SIGTERM, it logged a clean exit and wrote nothing back.
- Settings, About in the installed app: Uninstall showed its text and
  "Uninstall Timber". Enter on it opened the confirmation with the four
  places that were there (the install folder, the cache folder, the menu
  entry, the desktop shortcut), the uninstaller's full path with `--quiet
  --delete-data`, the box unticked, and focus on Cancel.
- Tab and Enter on "Uninstall and quit", box unticked: within four seconds
  the app had logged `[stopEventLoop] Initiating clean event loop exit`, no
  process or window of it was left, `~/.local/share/com.codingm8s.timber-app`
  and `~/.cache/com.codingm8s.timber-app` and both entries were gone, and
  `settings.json` was as before.
- A second install, with the box ticked by Shift+Tab and Space: the list
  gained the settings folder and the note under the box changed. After
  "Uninstall and quit" the app was gone as above, and so was
  `~/.config/timber-app`. `~/.config` itself stayed.
- The same once more on a build with main merged in at `543b346`, where
  the app saves the window's size when it quits and had already written it
  to `settings.json`: the same result, and nothing wrote the settings back.
- In the first of the two, the folder chooser had been opened once by
  mistake and closed with Escape. GTK left its own files in that home
  (`~/.config/gtk-3.0`, `~/.local/share/recently-used.xbel`,
  `~/.local/share/gvfs-metadata`, `~/.cache/glycin`). They are shared by
  every GTK program and are not the app's to remove.
- `grep -rn $'\u2014' src tests docs README.md electrobun.config.ts`: nothing.
- Not run: uninstalling with a terminal open, a failing uninstaller and
  settings that cannot be deleted in the real app (both are covered with
  stand-ins in `tests/uninstall.test.ts`), the note in a copy started with
  `bun run dev`, a pointer click on the buttons, and anything on Windows or
  macOS.

Run for what the desktop development commands leave behind (issue 65),
Pop!_OS 24.04 LTS x64 in the COSMIC Wayland session, Bun 1.4.2, Electrobun
2.0.6. The window was closed by sending it a close request over X11
(`WM_DELETE_WINDOW`), as for issue 13, with no terminal session open:

- `bun run typecheck`: no errors.
- `bun test`: 1098 tests, 1097 passed and 1 skipped.
- `bun run dev`: the app logged `[stopEventLoop] Initiating clean event loop
  exit` and ended; `hutch-engine electrobun dev --watch` and its parents kept
  running, and printed nothing. Touching `src/bun/index.ts` then printed
  "Change detected, rebuilding..." and launched the app again. SIGINT to the
  command's process group, as Ctrl+C sends it, ended every process.
- `bun run dev:hmr` before the change: `bun run start exited with code 0`,
  and Vite kept serving on port 5173 under `concurrently`.
- `bun run dev:hmr` with `--kill-others --success first`: after the app
  exited, `concurrently` sent SIGTERM to Vite, the command exited with 0,
  no process of it was left, and port 5173 was free.
- The same `bun run dev:hmr` with the window open, and SIGINT to its process
  group: both sides ended, the command exited with 0, no process of it was
  left, and port 5173 was free.
- Not run: how the watcher stops the app for a rebuild (by which signal, if
  any), a failing Vite server stopping the app under `dev:hmr` (a test with
  the port taken on 127.0.0.1 did not make Vite fail), and any of these
  commands on Windows or macOS.

Run for the Linux install (issue 62), Linux x64 (Pop!_OS 24.04 LTS, natively,
COSMIC on Wayland) with Bun 1.4.2 and Electrobun 2.0.6. Every install ran
the built launcher with `env -i PATH=/usr/bin:/bin HOME=<temporary folder>`,
so nothing was written to the real home folder. Each install log ended at
"Installation completed successfully!" with no sign of the app starting:

- `bun run build` with the configuration as committed, then an install:
  the menu entry and the shortcut were both installed, the menu entry had
  no `Icon=` line and `Comment=Timber`, and `desktop-file-validate` warned
  that `Comment` looked the same as `Name`.
- `bun run build` on trial, with `build.linux.icon` set to
  `src/mainview/assets/logo.png` and `app.description` set: completed. The
  build had `Resources/appIcon.png`, and the installed menu entry and
  desktop shortcut both had `Icon=` set to its absolute path and the
  description as `Comment=`. `desktop-file-validate` on both: no output,
  exit 0. Neither setting is committed; the icon is left to issue 27.
- The installs below used the trial build.
- Install with `~/Desktop` present: the app folder, the menu entry, and the
  shortcut, as described in
  [installing the Linux build](architecture.md#installing-the-linux-build).
- Shortcut deleted, launcher run again: the shortcut came back.
- No `~/Desktop`: only the menu entry. With `XDG_DESKTOP_DIR` set to
  `~/Schreibtisch`, in `~/.config/user-dirs.dirs` and in the environment:
  still only `~/Desktop` was used, and nothing went to `~/Schreibtisch`.
- `XDG_DATA_HOME` set to another folder: the app, `uninstall`, and the menu
  entry went there, and the shortcut still went to `~/Desktop`.
- Electrobun's configuration type at tag `v2.0.7-beta.24`, read with
  `gh api` on 2026-11-16: no setting for the desktop shortcut.
- `uninstall --quiet`: exit 0, and the app folder, both entries, and the
  icon file were gone.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1097 tests passed and 1 was skipped.
- `grep -rn $'\u2014' src tests docs README.md electrobun.config.ts`: nothing.
- Not run: the icon seen in a real menu, dock, or window title bar, an
  install into a real home folder with a display, and so whether the app
  starts after installing, an update over an earlier install, the
  uninstaller without `--quiet` in a session that can ask, and anything on
  Windows or macOS.

Run for listing a repository's workflows (issue 51), Linux x64 (Pop!_OS,
natively) with Bun 1.4.2 and Git 2.43.0:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors. `bun run
  build:web`: built.
- `bun test` with the installed Timber 0.1.1, after the required version
  became 0.1.2: 940 passed, 88 skipped, 0 failed. Every test against the
  real Timber skips, as 0.1.1 is now too old.
- `bun test` with `TIMBER_APP_TIMBER_PATH` naming a build of Timber's main
  branch at commit e1ccd00 (`bun run build`, run with Bun), behind a wrapper
  that answers `--version` with 0.1.2 because the build calls itself 0.1.1:
  1017 passed, 1 skipped (one from before), 0 failed. In a real temporary
  repository with a private HOME and XDG_CONFIG_HOME, machine workflows of
  each agent kind were listed; with a `.timber.toml` the two were merged by name,
  `review = false` hid the inherited one, and a workflow defined again
  replaced the machine's as a whole; `workflows = false` gave an empty
  list; a malformed file was a failure naming the file and not its
  content. After each of these four reads the repository and the config
  folder had the same files, times, refs, and index as before, and Timber
  had made no home, state, or data folder.
- The fixtures in `tests/fixtures/timber-app-config` were recorded with that
  build. Stand-in Timbers showed the exact arguments, the working
  directory, standard input closed (the stand-in reads it to its end), the
  time limit, arguments with control characters kept exactly, refusal of a
  repository outside the list without running Timber, and that a token in
  a record's arguments or in standard error reached no `console` method and
  nothing a child process running the reader printed. The released Timber
  0.1.1 was run once by hand in a private HOME to record what it prints
  without `__app-config` (exit code 1).
- After rebasing onto `main` with Timber's settings saved through Timber, on
  Linux x64 (Omarchy, natively) with Bun 1.4.4, Git 2.56.1, and the released
  Timber 0.1.2 installed, with no wrapper: `bun run typecheck` and `bun run
  typecheck:desktop`: no errors. `bun run build:web`: built. `bun test
  tests/workflows.test.ts tests/workflows-parse.test.ts`: 55 passed, none
  skipped, so the tests against real temporary repositories ran with the
  release. `bun test`: 1159 passed, 1 skipped, 1 failed. The failure is
  "closing a session ends everything it started" in
  `tests/terminals.test.ts`, which fails the same way on `main` on this
  machine without this change.

Not run for issue 51: the desktop window and the RPC bridge. Nothing in the
interface asks for workflows yet.

Run for the GLXBadWindow line at start (issue 64), Pop!_OS 24.04 LTS x64,
natively, COSMIC on Wayland, with Electrobun 2.0.6, GTK 3.24.41
(`libgtk-3-0t64`), WebKitGTK 2.52.6, libX11 1.8.7, Mesa 26.1.6, Xwayland
24.1.13, and Xephyr 21.1.12. Each launch was `bunx electrobun dev` (the dev
build) with `WAYLAND_DISPLAY` unset, `XDG_SESSION_TYPE=x11`, its own
`XDG_CONFIG_HOME`, `TIMBER_APP_REPOS` naming this repository, and `DISPLAY`
set to XWayland (`:1`) or to `Xephyr :3`, stopped with SIGINT after 25 to
30 seconds. Some launches had an `LD_PRELOAD` wrapper around
`XSetErrorHandler` and `XDestroyWindow`, written for this run and kept out
of the repository, that printed the request serial and backtrace of each
`XDestroyWindow` and, for each error, the serial and backtrace of the
nearest GDK error trap before it. An earlier version of the wrapper
printed the backtrace of the error handler itself:

- `objdump -d` of the dev build's `libNativeWrapper.so` (the same file as
  the Electrobun 2.0.6 toolchain's): `initializeGTK()` calls `gtk_init`,
  then `XSetErrorHandler(x11_error_handler)`. The handler skips BadWindow
  and BadDrawable, prints `X11 Error: %s (code %d)`, and returns 0. The
  source of `nativeWrapper.cpp` at `v2.0.6`, `v2.0.7-beta.24`, and `main`,
  read with `gh api` on 2026-11-16, has the same handler and call.
- GTK 3.24.41 source (`gdk/x11/gdkmain-x11.c`, `gdkdisplay-x11.c`): an
  error trap installs GDK's handler on push and puts the previous handler
  back on pop. `gdk_x11_display_error_trap_pop_ignored` does not wait for
  the server, and late errors are dropped by serial only in GDK's handler.
  GDK's handler ends the process on an error no trap expects (`g_error`
  in debug builds, otherwise `_exit(1)`).
- `xdpyinfo -queryExtensions`: GLX opcode 149 and error base 156 on `:1`,
  opcode 150 and error base 158 on `:3`.
- With the wrapper in Xephyr: WebKitGTK, called from Electrobun's
  `WebKitWebViewImpl` constructor through `g_object_new`, ran
  `g_object_run_dispose` on a widget, which reached `gtk_widget_unrealize`,
  `gdk_window_destroy`, and `XDestroyWindow` at serial 332. Later, from
  the GTK main loop, `g_object_unref` of a GdkWindow cleared its data and
  pushed a GDK error trap at serial 351, followed by `XDestroyWindow` of
  another window at 355. The error was code 170, request 150 minor 32
  (`X_GLXDestroyWindow`), serial 351, read by `XPending` after the trap
  had popped, and Electrobun's handler printed it. That the GLX drawable
  belonged to the window destroyed at 332 is consistent with this, and was
  not traced.
- With the wrapper on `:1`: the same order, with `XDestroyWindow` at serial
  318 under the same WebKitGTK frames, the trap at 334, and the error code
  168, request 149 minor 32, serial 334.
- Without the wrapper, one launch each on `:1` and on `:3`: one
  `X11 Error: GLXBadWindow` line (`grep -c "X11 Error"`). With
  `GDK_SYNCHRONIZE=1`, one launch each: none, consistent with the error
  arriving while the trap is pushed.
- A screenshot of `:3` taken with `import -window root` after the line was
  logged: the sidebar showed this repository with a count of 18 worktrees,
  and the window drew normally.
- Not run: the installed build (the issue 28 run above logged the same
  line from it; its `libNativeWrapper.so` was not compared here), the CEF
  wrapper, a real X11 login session, an NVIDIA GPU, and which WebKitGTK
  function creates and disposes the widget.
  `WEBKIT_DISABLE_COMPOSITING_MODE=1` was tried in the issue 28 run on
  Omarchy, and the line stayed; `WEBKIT_DISABLE_DMABUF_RENDERER=1` hid it
  there.
- Reported upstream as
  [blackboardsh/electrobun#618](https://github.com/blackboardsh/electrobun/issues/618),
  with a proposed fix in
  [blackboardsh/electrobun#619](https://github.com/blackboardsh/electrobun/pull/619).

Run for the backups section (issue 20), Linux x64 (Pop!_OS) with Bun
1.4.2, on 2026-11-19:

- `bun test`: 1887 pass, 12 skip, 0 fail, with the installed Timber 0.1.2,
  which has no backup list. Its test that the list is `unsupported` ran
  against it.
- `TIMBER_APP_TIMBER_PATH=<build of Timber main at 1e145a0> bun test
  tests/backups.test.ts tests/backups-parse.test.ts
  tests/backups-store.test.tsx`: 53 pass, 1 skip, 0 fail, including a real
  repository where a backup with a changed file and an ignored `.env` was
  listed without changing any file or ref, restored into a new worktree
  with both, refused for a wrong digest, and deleted with no ref left.
- With that build the whole suite has 4 failures in
  `tests/workflows.test.ts`, which this issue does not touch: Timber's
  main branch leaves `home`, `state`, or `data` folders after a settings
  read.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built.
- The fixtures in `tests/fixtures/timber-backup` were recorded from that
  build, as described in `tests/support/timber.ts`.

Not run yet:

- The setup wizard and the agent's keyboard focus in the desktop app. Both
  were run in the browser build only (see below).
- The GitHub integration with a signed-in `gh` in the desktop app. Only a
  stand-in for its exit code was used.
- Timber's settings on macOS or Windows, including where the machine file
  is found there.
- The setup prompt in the desktop window, and so its setup session through
  the RPC bridge. The real Timber's guided setup was not driven by a test.

Run for saving Timber's settings through Timber (issue 22), Linux x64
(Omarchy, Hyprland) with Bun 1.4.4, Git 2.56.1, and Timber built from its
`main` branch at e1ccd00 with the version set to 0.1.2 locally (0.1.2 is not
released yet), named with `TIMBER_APP_TIMBER_PATH`:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built.
- `TIMBER_APP_TIMBER_PATH=<that build> bun test`: 966 passed, 1 skipped, and
  1 failed. The failure is "closing a session ends everything it started,
  even what ignores a hang-up", which times out after 5 seconds on `main`
  too, without this change. With the installed Timber 0.1.1, which is now
  too old, the tests that need a real Timber are skipped: 886 passed, 91
  skipped, the same 1 failed.
- Against the real Timber in temporary repositories with a private
  `XDG_CONFIG_HOME`: reading left files, refs, and the index unchanged;
  saving one group wrote the file with setup's header, kept the named
  workflow, and left Git status clean; a blank editor command was refused
  as `editor.command is invalid` with the file byte for byte unchanged; an
  edit made between read and save, and an edit to a named workflow, were
  each a conflict with the outside edit kept; a Linear key was saved and
  then reported only as saved, appearing in no result, read, or settings
  file; a Jira check with no site answered a safe failure and changed
  nothing. With stand-in executables, the input file was mode 0600 in a
  mode 0700 folder outside the repository, removed afterwards, and no login
  was in the arguments.
- Recorded output of that Timber is in `tests/fixtures/timber-config`.
- `bun run dev:web` in headless Chromium driven by Playwright: a blank
  starting branch was refused at the field and nothing saved; "develop"
  saved and read back; a Linear key passed Test connection, saved, was gone
  from the field and from the page; the tracked repository held Save back
  until the box was ticked and then showed `--edit-tracked` in the command;
  an outside change made the save a conflict, Read again kept the typed
  editor, and the next save went through. No errors besides a 404 for a
  missing resource. Screenshots were looked at.
- `bun run start` with the build above: the main process logged
  "Timber 0.1.2 at <that build>" and the window opened. The window was not
  driven, so saving from inside the desktop window was not run there; the
  same main process module ran against the real Timber in the tests.
- Again on 2026-11-16, after rebasing onto the setup prompt and fetching,
  with the released Timber 0.1.2 (`timber-v0.1.2-linux-x64` from the
  release, checked against its `SHA256SUMS`) named with
  `TIMBER_APP_TIMBER_PATH`: `bun run typecheck` and
  `bun run typecheck:desktop` gave no errors, and `bun test` gave 1104
  passed, 1 skipped, and the same 1 failed. With the installed Timber 0.1.1:
  1022 passed, 93 skipped, the same 1 failed. Nothing was run in a window
  this time.

Run for the app's identity (issue 27), Linux x64 (Omarchy, Arch Linux) with
Bun 1.4.4, Electrobun 2.0.6, Timber 0.1.2, and ImageMagick 7. Geist was not
installed on the machine: `fc-list | grep -ic geist` printed 0.

- `bun run icons`: wrote `icons/icon.png` at 512 by 512, `icons/icon.ico`
  with 16, 24, 32, 48, 64, 128, and 256, and the ten pictures of
  `icons/icon.iconset`, from 16 to 1024 pixels.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1121 tests passed, 1 was skipped, and 1 failed. The failure
  is "closing a session ends everything it started" in
  `tests/terminals.test.ts`, which timed out on this machine. It is not
  part of this change, which touches no terminal code.
- `bun run build`: completed. Vite put `Geist-Variable` and
  `GeistMono-Variable` WOFF2 files in `dist/assets`, and
  `artifacts/stable-linux-x64-update.json` named the identifier
  `com.codingm8s.timber-app` and the version 0.0.1, as in `package.json`.
- The same build with `version` taken from `package.json` by a named
  import: the update record said 0.1.0. With a default import, or with the
  version written out: 0.0.1.
- The built launcher run with `env -i PATH=/usr/bin:/bin HOME=<temporary
  folder>`: it installed to `~/.local/share/com.codingm8s.timber-app/stable`.
  `app/Resources/appIcon.png` was the 512 pixel icon, and
  `app/Resources/app/licenses` held `geist-fonts-OFL.txt` and
  `timber-logo.txt`. The menu entry had `Name=Timber`, the description as
  `Comment=`, and `Icon=` set to that icon. `desktop-file-validate` on it:
  no output, exit 0.
- The built interface from `vite preview` in headless Chromium, with every
  host but localhost made unresolvable: `document.fonts` listed Geist and
  Geist Mono as loaded, every request went to localhost, the page title was
  Timber, and Settings, About showed the app at 0.0.1 and the sample Timber
  at 0.1.2 with its path. A screenshot showed the text set in Geist.
- `grep -rn $'\u2014' src tests docs scripts licenses README.md
  electrobun.config.ts`: nothing.
- Not run: the icon seen in a real window, taskbar, or launcher on Linux,
  and About in the desktop window. Nothing on Windows or under WSLg, so the
  Windows icon, the typeface there, and the installer's name on Windows are
  unchecked. Nothing on macOS, where the iconset has never been compiled.

Run for the interim rebase (issue 17), Linux x64 (Fedora 44) with Bun 1.4.2
and Timber 0.1.2, after rebasing it onto several sessions per worktree:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1197 tests passed, 1 was skipped, none failed. The ones in
  `tests/rebase.test.ts` run a stand-in Timber in a folder with a space in a
  pseudo terminal in a temporary repository: it gets exactly the arguments
  the dialog words, in the worktree's folder, and its exit code 3 is what the
  session reports; no base passes no `--base`; a worktree with a shell gets
  the rebase in a session beside it; nothing runs while Timber is not ready,
  for an unlisted worktree or repository, for a request of the wrong shape,
  together with setup, or on Windows. One runs the installed Timber, which
  rebased the worktree onto `refs/heads/main` with exit code 0 and left it
  clean. `tests/rebase-dialog.test.tsx` covers the store (the session, the
  Workspace tab, a read of the list only once the process ended, a worktree
  with a shell, a refusal, an engine that does not answer) and the rendered
  dialog.
- `bun run start` in a headless sway session with XWayland, driven by X11
  test input, with a temporary repository whose two worktrees were behind
  `main`. On `feat/demo`, with a shell already open, the dialog offered the
  three local branches as `refs/heads/...`, typing narrowed the list and
  changed the footer, and submitting `refs/heads/main` started a "Rebase"
  chip beside the shell; Timber printed "Rebase completed (or already up to
  date)." and exited with code 0, and `git log` showed the branch on top of
  `main`. On `feat/conflict`, Timber stopped on a conflict in `README.md` and
  exited with code 1, and the list showed the detached HEAD and one modified
  file. A terminal from the "+" menu ran `git rebase --abort`, after which
  the branch was back on its old tip, clean, and the list showed it so
  without a refresh. Screenshots were looked at.
- Not run: a remote base, which needs a remote to fetch from, and the
  dialog on macOS or Windows.

Run for showing each worktree's saved base (issue 19), Linux x64 (Omarchy,
Arch Linux) with Bun 1.4.4, Git 2.56.1, and Timber 0.1.2:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1246 tests passed, 1 was skipped, none failed.
  `tests/saved-base.test.ts` runs the installed Timber in a temporary
  repository with a remote: worktrees made with `timber new --base
  origin/main` and `--base refs/heads/main` list those bases, the primary
  checkout and a worktree added with plain Git list none, a worktree whose
  saved `base.json` was overwritten lists as invalid (malformed) and stays in
  the list, and two reads leave every file, ref, and index as they were.
  `tests/timber-ls-parse.test.ts` reads a listing recorded from that Timber
  (`tests/fixtures/timber-ls/with-bases.json`) and the older recording
  without the field, which still lists all seven worktrees with no base.
- `bun run build:web`, served with `vite preview` and driven in headless
  Chromium with the sample data: the row tooltips and the header read "Base
  origin/main", "Base refs/heads/main", "No saved base", "Base unknown" (also
  a "base unknown" marker on the row), and nothing for the worktree whose
  record has no base. The Rebase dialog opened with `origin/main` in Onto
  and `timber rebase --base origin/main -- <path>` in the footer, and with
  an empty Onto and no `--base` for the invalid base and for the record
  without one. Screenshots of the header and the dialog were looked at.
- Not run: the desktop window, a Timber older than 0.1.2 (the missing field
  was read from a recording of 0.1.1 only), and anything on macOS or
  Windows.

Run for the saved window, Linux x64 (Omarchy, Arch Linux, Hyprland 0.57.2
at a monitor scale of 1.6, through XWayland) with Bun 1.4.4:

- `bun test tests/window-frame.test.ts tests/window-memory.test.ts
  tests/settings-parse.test.ts`: all passed. They cover reading a saved
  window, what is remembered while maximized and full screen, fitting a
  frame to the displays, and saving against a real temporary settings file
  next to the layout.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- The dev build (`bunx vite build`, `bunx electrobun build`, then
  `build/dev-linux-x64/Timber-dev/bin/launcher`) with `XDG_CONFIG_HOME` on a
  temporary folder, as a floating window through a temporary Hyprland
  window rule. The window was resized and moved with `xdotool` and closed
  through Hyprland. The first run opened at 1280 by 819. After a resize to
  1500 by 900 the file held that frame (as 1502 by 899) within about a
  second, and three more runs each opened at 1502 by 899. Before the two
  unit slack the position moved left by one or two pixels on every run
  (699, 697, 696); with it the file stayed at 696 over two more runs. A file
  edited to a frame 4000 wide at x 5000 opened at x 0, 3200 wide, which is
  the display.
- Not run: a maximized window. Hyprland did not maximize the floating
  window when asked, so the app saw it as not maximized and saved that. Not
  run either: a window manager with title bars, where the frame read back
  may differ from the frame asked for by more than the slack, any second
  display, and Windows and macOS.

Run for rebasing through Timber's result file (issue 18), Linux x64
(Fedora 44) with Bun 1.4.2, Git 2.56.1, and Timber 0.1.2:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1270 tests passed, 1 was skipped, none failed, in two runs in
  a row, and 1343, 1, and none after rebasing onto the saved base (issue
  19), whose dialog tests now expect the result file in the footer. Before
  that, the test that rebases with the installed Timber failed
  on this machine: the test empties Git's global configuration, and Git then
  had no committer for the rebased commits and could not guess one from the
  host name. The test now gives Timber's Git an identity, as the `git`
  helper of the tests does.
- The records in `tests/fixtures/timber-rebase` were written by the
  installed Timber 0.1.2 in temporary repositories: rebased and up to date
  (exit code 0), and conflicts in two files, one with a space in its name,
  a refusal over an untracked file, a `pre-rebase` hook that exits with 1,
  and a fetch from a missing remote (each exit code 1). Each matched the
  contract. `tests/worktree-rebase.test.ts` runs the installed Timber: a
  conflict leaves Git's `rebase-merge` folder and the unmerged file in
  place, and a refusal leaves files and refs as they were.
- `bun run dev:web` in headless Chromium against the mock engine, with
  every ending of `timberMock.endRebaseResults`: the toasts for rebased and
  up to date, Timber's reason with "Nothing was changed." for a refusal,
  the failure words for failed and no result, the words for an older
  Timber, the refusal of a worktree with changes whatever the ending, and
  the conflicts view, whose "Open a terminal here" started a shell in that
  worktree on the Workspace tab. The footer followed the Onto field.
- `bun run start` in a headless sway session with XWayland, driven by X11
  test input, with its own `XDG_CONFIG_HOME` and a temporary repository
  whose four worktrees were behind `main`, in conflict with it, holding an
  untracked file, and level with it. `feat/demo` onto `refs/heads/main`
  closed with "Rebased feat/demo onto main", and `git log` showed it on top
  of `main`; again with an empty Onto (the saved base) it closed with
  "feat/demo is already up to date with main". `feat/dirty` stayed open
  with Timber's refusal, and its HEAD, status, and refs were the same
  afterwards. `feat/conflict` showed both conflicted files, and Git had
  `rebase-merge` with `AA` and `UU` entries. This run found that the title
  named the detached HEAD the list showed after the pause, that
  `git rebase --continue` broke at its dashes, and that the focus went back
  to the Rebase control instead of the new terminal, so a typed space
  opened the dialog again. All three were fixed and run again: the title
  names `feat/conflict`, and `git rebase --abort` typed straight after
  "Open a terminal here" went to the terminal and put the branch back on
  its old tip, which the list showed without a refresh. Screenshots were
  looked at.
- Not run: a remote base that was fetched, and the dialog on macOS or
  Windows.

Run for the interface zoom, Linux x64 (Omarchy, Arch Linux, Hyprland 0.57.2
at a monitor scale of 1.6 with `xwayland:force_zero_scaling`, `GDK_SCALE=1`,
through XWayland) with Bun 1.4.4:

- `bun test`, `bun run typecheck`, and `bun run typecheck:desktop`: see the
  pull request for the counts. The tests cover reading a zoom, the list
  Settings offers, the preference in the table of preferences, and the
  Layout section as drawn.
- The cause, with the dev build pointed at a small page that reported its
  own measurements, in a window Hyprland counted as 992 wide: a device
  pixel ratio of 1 and a width of 1587, so nothing was scaled. With
  `GDK_DPI_SCALE=1.6` the ratio was 1.6 and the width 991. With
  `GDK_SCALE=2` the ratio was 2 and the width 794.
- The setting, same page, with the zoom written into a temporary settings
  file: 1 gave a ratio of 1 and a width of 1587, 1.6 gave 1.6 and 991, and
  2 gave 2 and 793.
- The real interface in the dev build at a saved zoom of 1.6, looked at in
  screenshots: the sidebar, the workspace, and the Settings dialog were
  drawn larger and whole, and Zoom showed 160%. Choosing 200% and pressing
  Save (clicks sent with `xdotool`) redrew the window larger at once, the
  file then held 2, and a terminal opened after that drew its prompt sharp
  at that size. The open list of the select and a tooltip stayed small.
- Not run: a terminal that was already open while the zoom changed, a
  display that scales X11 windows itself (where 100% is already right),
  Windows, and macOS, where `setPageZoom` was not tried at all.

Run for themes (issue 83, the picker and the built-in themes), Linux x64
(Omarchy, Arch Linux) with Bun 1.4.4 and Timber 0.1.2:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1420 tests passed, 1 was skipped, none failed. The theme tests
  cover reading colors and themes, the contrast check, every built-in theme
  passing it, the choice as a preference, the stylesheet, the preload script
  run against a stand-in page, and that `styles.css` has no color of its
  own. The Settings test draws the Theme section with each theme's card.
- `bun run build:web`: built, with xterm still in its own chunk.
- `bun run start` on a virtual X server (`Xvfb :5`, no window manager,
  no `WAYLAND_DISPLAY`), with its own `XDG_CONFIG_HOME` holding this
  repository and a saved theme, driven by `xdotool` clicks and looked at in
  screenshots:
  - Saved Solarized Light: the window and a new terminal were drawn in it.
    A loop that printed the six ANSI colors showed them.
  - Settings, Theme showed seven cards, Solarized Light chosen. Choosing
    Nord redrew the window and the open terminal at once. Close without
    Save went back to Solarized Light, the terminal too, with its output
    still there. Nord and Save, then Close: the window stayed Nord, the
    terminal kept its session and its scrollback, and the file held
    `{ "mode": "fixed", "theme": "nord" }`.
  - First paint: a pixel of the sidebar read every few milliseconds from
    the moment the window appeared. With Timber Light saved it went from the
    window's own grey, through one white frame, to Timber Light's surface;
    with Nord saved, from the grey and one white frame to Nord's. Neither
    showed Timber Dark. The grey and the white come before any page content
    and do not depend on the theme.
  - Following the system, light Timber Light and dark Nord: started plainly
    the window was Timber Light, and with `GTK_THEME=Adwaita:dark` it was
    Nord, so WebKitGTK passes GTK's dark setting to
    `prefers-color-scheme`.
- Not run: the system's setting changing while the app is open, the
  desktop under a real Wayland or X11 session for this change, the window's
  own background before the first frame, Windows, and macOS.

Run for themes (issue 83, the maker, custom themes, and theme files),
Linux x64 (Omarchy, Arch Linux) with Bun 1.4.4 and Timber 0.1.2:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1447 tests passed, 1 was skipped, none failed.
  `tests/theme-files.test.ts` covers custom themes read strictly and
  salvaged from the file, ids and names, the file format and every
  refusal, the main process's Export and Import in temporary folders (a
  file that is there is never written over, a missing folder writes
  nothing, reading changes nothing), the saved preferences refusing a broken
  theme without touching the file, the mock, and the maker's model.
  `tests/theme-maker.test.tsx` draws the maker.
- `bun run build:web`: built, with xterm still loaded only on demand.
- `bun run start` on `Xvfb :5` with its own `XDG_CONFIG_HOME`, driven by
  `xdotool` and checked in screenshots:
  - New theme from Nord opened the maker in the wider dialog. Making faint
    text `#4c566a` listed four warnings with their ratios and marked the
    row; the sidebar color and the name changed both previews as typed.
    Enter saved it: the file held `custom-plum` named Plum, in use, and the
    window was drawn in it. After a restart it was drawn in it from the
    first frame.
  - Export picked a folder in GTK's own dialog and wrote
    `plum.timber-theme.json`. Delete asked first, saying it was in use, and
    the save put Timber Dark back and emptied the list.
  - Import of a file with only a format, a version, and a name was refused
    with the reasons, and the file was unchanged. Import of the exported
    file added Plum and showed it, with Save offered.
  - Edit renamed it to Plum Night, keeping its id. In the maker, changing
    the terminal's red redrew the sample terminal at once; Cancel left the
    file as it was.
  - On this machine the file dialog first went through the desktop portal
    of the real session, so it opened on the real desktop, not on Xvfb. The
    run went on under `dbus-run-session` with `GTK_USE_PORTAL=0`.
- Not run: the portal's dialog driven to the end, Windows, and macOS.

Run for the startup flash (follows issue 83), Linux x64 (Omarchy, Arch
Linux) with Bun 1.4.4:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1450 tests passed, 1 was skipped, none failed.
  `tests/window-reveal.test.ts` covers showing once on the word, the
  fallback, and a late word after it.
- The dev build on `Xvfb :5` under `dbus-run-session`, with Nord saved: a
  sampler read one pixel of the sidebar through `XGetImage` as fast as it
  could from before the launch, three launches each. On `main`: GTK's grey
  `#f6f5f4` for about 250 ms, white `#ffffff` for 20 to 50 ms, then Nord's
  `#2a2f3a`, its `#272c36`, and `#2a2f3a` again as the empty page filled,
  in Nord at 0.63 to 0.68 s. With the window shown on the word: grey for 35
  to 50 ms, no white and no change after, in Nord at 0.63 to 0.67 s. The
  log never said the window was shown by the fallback.
- Not run: the fallback in the desktop window, a saved maximized window
  (Xvfb has no window manager), a dark GTK theme, where the grey is dark,
  Windows, and macOS.

Run for adding a repository through a portal file chooser (issue 75),
Linux x64, Omarchy 4.0.0 alpha (`omarchy-dev` `4.0.0.r8031.ge6aec97`),
Hyprland 0.57.2, `xdg-desktop-portal` 1.22.1, and Files (`folio`) 0.6.1 as
the portal's file chooser, with Bun 1.4.4 and Git 2.56.1. The app was the
dev build already in `build/dev-linux-x64`, not rebuilt for this run, with
its own `XDG_CONFIG_HOME` and no `TIMBER_APP_REPOS`:

- Set up so that no input reached the real desktop: under
  `dbus-run-session`, a nested Hyprland with its own Wayland socket and
  `/usr/lib/xdg-desktop-portal` started on that bus, with
  `GTK_USE_PORTAL=1` and `XDG_CURRENT_DESKTOP=Hyprland`. The app ran on
  `Xvfb :75` on the same bus and was clicked with `xdotool`. Keys went to
  the chooser with `wtype` on the nested socket, and screenshots were taken
  with `grim` and `import`. The nested Hyprland draws only while its window
  is shown, so that window was put on a headless output of the real session
  (`hyprctl output create headless`), which was removed after.
- Keys from `wtype` and Hyprland's `send_shortcut` did not reach the app's
  window when it ran on the nested Hyprland's XWayland, so the app was moved
  to Xvfb, where `xdotool` clicks did.
- "Add repository" opened `folio-chooser`, titled "Open File", in the home
  folder. Ctrl+L and a typed path went into the folder, and Ctrl+Enter
  answered. With 0.5.0 (issue 28 above) going into a folder could not be
  done with sent input.
- A repository's primary checkout: "Added alpha", its two worktrees listed,
  and the settings file had its path and common directory.
- A folder inside its linked worktree: "alpha is already in the list. That
  folder belongs to it, so nothing was added." A folder that is not in a
  repository: "Not a Git repository" with its path. The settings file was
  byte for byte the same after both.
- Cancel with Escape, and again by closing the chooser window through the
  nested Hyprland: no notice, the list and settings file unchanged, the
  button back to "Add repository", and selecting the other worktree worked.
- The fixture's worktrees, refs, and files were the same after the run.
- Not run: Folio's Cancel and Select buttons clicked with a pointer, the
  chooser on the real desktop, so where it opens next to the app was not
  seen, and GNOME's and KDE's portal choosers.

Run for the terminal pane's polish (issue 82), Linux x64 (Omarchy, Arch
Linux) with Bun 1.4.4 and Timber 0.1.2:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1463 tests passed, 1 was skipped, none failed. They cover the
  shell, state, Rename, and Close in the row of chips with no bar of their
  own, Timber Dark's greys at the minimum contrast on the pane, and both
  terminals, the theme maker's sample included, setting the minimum.
- `bun run build:web`: built.
- Measured with `contrastRatio` before the change: Timber Dark's bright
  black (`#5c5c66`) was 2.96:1 on the pane and its black 1.19:1. Under
  4.5:1 in the other built-in themes: black in every dark theme, bright
  black in Catppuccin Mocha, Nord, and Solarized Dark, red in Gruvbox Dark,
  Nord, and Solarized Dark, Gruvbox Dark's blue and magenta, Solarized
  Dark's magenta, Timber Light's bright green, magenta, and cyan, and most
  of Solarized Light. Those palettes stay as they are; the minimum raises
  them as they are drawn.
- `bun run start` on `Xvfb :82` under `dbus-run-session`, with its own
  `XDG_CONFIG_HOME` and a temporary repository, driven by `xdotool` and
  checked in screenshots:
  - At 1280 by 820, the chip, "+", and at the right bash, Running, Rename,
    and Close shared one row, and the terminal began right under it.
  - `printf` of bright black, dim, white, black, and the sixteen colors:
    each was readable and kept its hue; black was drawn as a grey.
  - After `exit`, at 760 by 520: the chip showed `exit 0`, the row "Exited
    with code 0", and the ended note fit on two lines beside Dismiss.
  - At 640 by 520, where the sidebar stacks above the workspace, two chips
    and the controls still fit on one row.
- Not run: many chips at a narrow width, a light theme in the desktop
  window, Windows, and macOS.

Run for the system packages a clean Linux needs (issue 67), on Pop!_OS
24.04 LTS x64 with Docker 29.10, Bun 1.4.2, and Electrobun 2.0.6, at commit
`36a61ce`. `bun run build` made the installer. Each run used a fresh
container from the distribution's official image, with only the packages
named below added, and ran the installer as a non-root user with
`--shm-size=1g`. The display was `Xvfb :99` in a second container sharing
`/tmp/.X11-unix`, so Xvfb's own libraries were not in the app's container.
"Starts" means the installed app's window was listed by `xwininfo -root
-tree` after 20 seconds and a screenshot showed the interface drawn, here
"Timber is not installed", since no Timber or Git was installed. The
installer starts the app itself when it is done, and the script started the
installed launcher once more, so every run that started listed two Timber
windows at the same place; the screenshot does not tell which one drew.

- `readelf -d` of the build: `libNativeWrapper.so` needs
  `libwebkit2gtk-4.1.so.0`, `libjavascriptcoregtk-4.1.so.0`,
  `libsoup-3.0.so.0`, `libayatana-appindicator3.so.1`, `libgtk-3.so.0`, and
  GLib, GDK, cairo, and gdk-pixbuf, plus `libstdc++`, `libgcc_s`, and the
  bundled `libasar.so`. `launcher`, `bun`, and `libElectrobunCore.so` need
  only glibc's libraries. No file needs librsvg, and zstd is bundled
  (`bin/zig-zstd`).
- `ubuntu:24.04` as it comes (92 packages): the installer exited 0 (it
  noted it could not update the desktop database), and the app exited 1
  with "Linux desktop runtime libraries are missing", the eleven libraries
  of the list above, and
  Electrobun's suggestion `libgtk-3-0 libwebkit2gtk-4.1-0
  libayatana-appindicator3-1 librsvg2-2`, which is where the earlier README
  list came from.
- `apt-get install libwebkit2gtk-4.1-0 libayatana-appindicator3-1`, with
  recommended packages (373 packages after): started.
- The same with `--no-install-recommends` (315 packages): started, and the
  screenshot was the same.
- The versions, from `dpkg-query`, `rpm -q`, and `pacman -Q` in fresh
  containers that ran the same install commands the same day (not the
  containers above): on Ubuntu `libwebkit2gtk-4.1-0` and
  `libjavascriptcoregtk-4.1-0` 2.52.6, `libayatana-appindicator3-1` 0.5.93,
  and `libgtk-3-0t64` 3.24.41 either way; `librsvg2-2` 2.58.0 only with
  recommended packages. On Fedora and Arch librsvg came as a dependency
  (2.61.5 and 2.63.4), so there it was not left out.
- Only `libwebkit2gtk-4.1-0`: the app exited 1 naming
  `libayatana-appindicator3.so.1`. Only `libayatana-appindicator3-1`: it
  exited 1 naming the WebKitGTK, JavaScriptCore, and libsoup libraries.
- `fedora:43`, `dnf install webkit2gtk4.1 libayatana-appindicator-gtk3`
  (webkit2gtk4.1 2.54.2, libayatana-appindicator-gtk3 0.6.0, gtk3
  3.24.52): started, with weak dependencies (488 packages) and with
  `--setopt=install_weak_deps=False` (298 packages). Electrobun's
  suggestion for Fedora names `libappindicator-gtk3`, which is not the
  Ayatana library the wrapper links; that was not run.
- `archlinux:latest`, `pacman -Sy webkit2gtk-4.1 libayatana-appindicator`
  (2.54.2 and 0.6.1, gtk3 3.24.52, 262 packages): started.
- Every run that started logged `DRI3 error: Could not get DRI3 device`
  (Xvfb has no DRI3) and one `X11 Error: GLXBadWindow (code 170)`, see
  [the GLXBadWindow line at start](architecture.md#the-glxbadwindow-line-at-start).
- Not run: a full desktop install or a VM, where these packages are often
  there already; Git, Timber, and listing worktrees (needed to use the app,
  not to start it); terminals, the folder picker, and editors; fonts other
  than the bundled ones; other Debian-based or Fedora versions.

Run for GNOME, KDE, and a real X11 login session (issue 66), on 2026-11-18
with the installer built at commit `36a61ce` and copied into each guest
with `scp`, Timber 0.1.2, and Git from each distribution. Each system was a QEMU/KVM virtual machine on the Pop!_OS
host (4 CPUs, 6 GB, `virtio-vga`, no display of its own), made from the
distribution's cloud image with a desktop added, and logged in by its
display manager's automatic login. Rendering was Mesa's llvmpipe, so no GPU
drew anything. Input was a USB tablet and keyboard emulated by QEMU and
driven through its QMP socket, which the guest sees as a mouse and keyboard
(unlike XTest, see issue 28 above). Screenshots came from QMP too. In each
session the installer ran as the user (`systemd-run --user`), and the app
was then started from the desktop's own menu; its environment had no
`GTK_USE_PORTAL`. A test repository had a primary checkout and two linked
worktrees, one with a modified file.

- Ubuntu 24.04.5 with `ubuntu-desktop-minimal` (GNOME Shell 46.0, GDM
  46.2, Xwayland 23.2.6), Wayland session (`loginctl`: `Type=wayland`):
  - The desktop package already brought `libwebkit2gtk-4.1-0` 2.52.6 and
    `libayatana-appindicator3-1` 0.5.93.
  - The app grid showed Timber with its icon; clicking it opened the window
    under XWayland, and the dock showed the same icon. A search typed right
    after opening the overview found nothing; the grid was used instead.
  - "Add repository" opened GTK's own "Open File" chooser, a window of the
    app's process. Choosing the linked worktree `demo-feature-two` added the
    repository `demo` with all three worktrees and the modified file.
  - Open terminal started bash in the primary checkout; typed `echo
    hello-$((40+2)) && pwd && echo $XDG_SESSION_TYPE` printed `hello-42`,
    the folder, and `wayland`.
  - Open in editor with no editor saved opened Settings, Editor. "Other
    command" `nautilus --new-window` was saved, and Open in editor then ran
    it with the worktree's folder, and Files opened there.
  - The title bar's close button asked "Quit Timber?", and Quit ended the
    app.
- The same machine logged in to "Ubuntu on Xorg", a real X11 session
  (`Type=x11`, `Xorg` on vt2, no Xwayland, `xserver-xorg-core` 21.1.12):
  the app started from the grid and listed the saved repository, the
  terminal printed `x11`, the chooser added a second, plain repository,
  Open in editor started Files on it, and Quit ended the app. The journal
  had `DRI3 error` and `X11 Error: GLXBadWindow (code 170)` once (see
  [the GLXBadWindow line at start](architecture.md#the-glxbadwindow-line-at-start)).
- Ubuntu 24.04.5 with `kde-plasma-desktop` and `plasma-workspace-wayland`
  (Plasma 5.27.12, KWin 5.27.11, SDDM 0.20.0; not the `kubuntu-desktop`
  package), Wayland session (`Type=wayland`, Xwayland on `:1`):
  - The desktop did not bring the app's libraries; the README's `sudo apt
    install libwebkit2gtk-4.1-0 libayatana-appindicator3-1` did.
  - The menu's search found Timber with its icon and description. The
    window's title bar showed a generic X icon, the task bar the app's.
  - In the chooser, Ctrl+L and the typed path of `demo-feature-one` added
    the repository with its three worktrees.
  - The terminal printed `wayland`. "Other command" `kate` opened Kate on
    the worktree's folder as a project. Quit ended the app. The journal had
    `GLXBadWindow (code 168)` once.
- The same machine's Plasma X11 session (`Type=x11`, Xorg): the app started
  from the menu and listed the saved repository, the terminal printed
  `x11`, Open in editor ran `kate` with a worktree's folder, and Quit ended
  the app. The chooser was not run there.
- Fedora 43 with the `kde-desktop-environment` group (Plasma 6.7.5, KWin
  6.7.5, SDDM 0.21.0, Xwayland 24.1.14), Wayland session (`Type=wayland`,
  `Desktop=KDE`), SELinux enforcing:
  - The desktop did not bring the app's libraries; `dnf install
    webkit2gtk4.1 libayatana-appindicator-gtk3` did (2.54.2 and 0.6.0).
  - The launcher's search found Timber with its icon; the window opened
    under XWayland with the app's icon in its title bar. The app found
    Timber; the session's PATH had `~/.local/bin`.
  - The chooser was GTK's own; double-clicking `projects` and choosing
    `demo` added the repository with its three worktrees.
  - The terminal printed `wayland`. With VS Code 1.147.0 installed from
    Microsoft's repository and chosen in Settings, Open in editor ran `code`
    with the worktree's folder, and a VS Code window opened.
  - Quit ended the app with `[stopEventLoop] Initiating clean event loop
    exit`. The log had `GLXBadWindow (code 170)` once.
- The installer exited 0 on both Ubuntu machines (on Fedora it was not
  waited for, and its log ended "Installation completed successfully."),
  and each run wrote the menu entry and `~/Desktop/Timber.desktop`. On KDE it printed `gio: Setting attribute
  metadata::trusted not supported`. The app the installer starts by itself
  ended with the `systemd-run` unit, so it was not used.
- On both Ubuntu machines, installing the desktop over the cloud image's
  network setup left the network without IPv4 until `netplan apply`. That
  belongs to the cloud image, not to the app.
- Typed input in the terminal appeared about two seconds late under
  llvmpipe. Clicks did not.
- Not run: real hardware or an NVIDIA GPU, a login typed at the greeter
  instead of automatic login, the `kubuntu-desktop` and Fedora KDE spin
  installs, fractional scaling, the portal chooser
  (`GTK_USE_PORTAL=1`), Zed and Neovim, starting an agent, and the Changes
  tab.

Run for the same issue on real hardware by a person, the Pop!_OS 24.04
machine of the issue 28 run, in its COSMIC session, with the same build
and display scale 100%. The person installed it with
`build/stable-linux-x64/Timber/bin/launcher` and followed these steps,
clicking and typing themselves, and reported that every step worked:

- Started from the COSMIC launcher, the window opened and found Timber.
- "Add repository" opened COSMIC's own file chooser, not GTK's, so it went
  through the desktop portal. Choosing a repository in it added the
  repository and listed its worktrees.
- Open terminal, and the same typed `echo` line printed back.
- Open in editor, first with no editor saved (Settings, Editor), then with
  their editor chosen, which opened on the worktree's folder.
- The window's close button asked "Quit Timber?", and Quit ended the app.
- Nothing looked wrong to them.
- Not recorded: which editor, the GPU and driver, the versions, and the
  log. Not run: fractional scaling.

Run for the setup wizard (issue 95) and the agent's keyboard focus, Linux
x64 with Bun 1.4.2, Git 2.43.0, Timber 0.1.2, and headless Google Chrome
151 driven over the DevTools protocol against `bun run dev:web`, with real
pointer clicks and typed text:

- `bun run typecheck`: no errors. `bun test`: every test passed.
- `timber __app-config apply --scope repository` with empty values, in a new
  temporary repository: exit code 0, and Timber wrote `.timber.toml`, so a
  save with every choice left alone sets a repository up.
- Add repository, then Set up Timber on `docs-site`: the wizard opened at
  "Step 1 of 7: Where to save". The Zed preset filled the editor; the last
  step listed "zed --new" and showed
  `timber __app-config apply --scope repository --input-file <settings draft> --result-file <temporary file>`.
  Save closed the wizard and the prompt was gone, with no focus change.
- Cancel left the prompt. "Every repository on this machine" showed the
  machine file and `--scope global`; saving it removed the prompt too.
- A click on a worktree row with an agent running, on another row and
  back, and on the row already selected, put the focus in the terminal
  (`xterm-helper-textarea`). New worktree with Claude Code as its agent
  closed the dialog, selected the new worktree, and put the focus in its
  agent's terminal.
- No console errors.
- Not run: the desktop window, where the order of the dialog closing and
  the session showing may differ from the browser build.

Run for pull requests (issue 100), Linux x64 (Omarchy, Arch) with Bun
1.4.4, Git 2.56.1, the installed Timber 0.1.2, and Timber's main branch at
`b2aad95` run from its source as `~/Projects/timber/src/index.ts`:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1544 passed, 5 skipped, 0 failed. The two real Timber tests of
  `tests/pull-requests.test.ts` are among the skipped, because the installed
  Timber 0.1.2 has no `__app-pr`.
- `TIMBER_APP_TIMBER_PATH=~/Projects/timber/src/index.ts bun test
  tests/pull-requests.test.ts`: 15 passed, 0 failed, including both real
  Timber tests: a temporary repository whose remote is not on GitHub, with a
  linked worktree and a detached one, answered `not-github` for each branch
  and `none` for the detached one, with the files, refs, index, and worktree
  list of all three unchanged; and a folder outside any repository failed
  with Timber's diagnostic.
- The fixtures in `tests/fixtures/timber-app-pr` other than `found.json`
  were recorded from that Timber in temporary repositories: offline (a
  proxy that does not answer), a token GitHub refused, no login at all, a
  remote not on GitHub, a folder outside any repository, and Timber 0.1.2's
  "unknown command". `found.json` is written by hand in the same shape.
- That Timber run by hand in a temporary clone of this private repository,
  with worktrees on the branches of an open and a merged pull request and a
  detached one: an open one with failing checks, a merged one with passing
  checks, and `none` for `main` and the detached one.
- `bun run build:web`, then the built interface in headless Chromium with
  the sample data: the rows showed `#42`, "checks pass", "approved"; `#38`
  with "checks fail" and "changes requested" in red; `#17 merged`; and
  `#5 closed`.

Run for the Pull request tab (issue 101), Linux x64 (Omarchy, Arch) with
Bun 1.4.4:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1561 passed, 5 skipped, 0 failed.
- `bun run build:web`: built.
- `bun run dev:web` in headless Chromium, each worktree selected and the
  Pull request tab clicked: #38 with "Changes requested" and "Checks fail"
  in red, a failing run in red, and a status without a link and no Open;
  #42 approved, with a skipped run and a description whose `<b>` shows as
  text and whose blank lines are kept; the draft, merged, and closed ones,
  the closed one with "No checks were reported for the head commit." and
  "No description."; and "No pull request yet" for spike/new-idea. No
  console errors.

Run for reviewers in the Pull request tab (issue 101), on 2026-11-20,
Linux x64 (Omarchy, Arch) with Bun 1.4.5 and Timber 0.1.3:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`, on `be57108`: 1954 passed, 14 skipped, 0 failed.
- `bun run build:web`: built.
- `timber __app-pr` from Timber 0.1.3 in this repository: each found pull
  request carried `reviewers` (empty, as none had reviews) and
  `reviewersComplete: true`. The reviewers in `found.json` are written to
  Timber's contract.
- `bun run dev:web` in headless Chromium 157, driven by a temporary script
  (not committed), each sample worktree selected and the Pull request tab
  clicked: #38 listed example/maintainers (requested, "team"), bob
  (changes requested, in red), and carol (dismissed), each with Open; #42
  alice (approved) and the Copilot bot (commented, "bot", no Open); #17
  dana (approved); the draft #8 erin (requested) with "Some reviewers could
  not be read with Timber's GitHub login, such as a team it cannot see.";
  and the closed #5 "No reviewers were requested, and no one has reviewed
  it." No console errors other than the dev server's missing favicon.
- Not run: the desktop window, and reviewers of a real pull request read
  by the app from GitHub.

Run for notifications that answer a click on Windows (issue 123), on
2026-11-20, Windows 11 Home build 26200 on x64 with Bun 1.4.4 and Windows
PowerShell 5.1:

- `bun test`: 1737 passed, 260 skipped, 54 failed. The same 54 fail on
  `main` on this machine, all tests with POSIX stand-ins (shell scripts
  as a fake Timber or player, `notify-send`); none is new. The new tests
  cover the toast lines, the script's start, failure, and end, tags kept
  on replacing, clicks and dismissals, and the notices on Windows with a
  fake script; one more runs PowerShell on a real ConPTY and sees a report
  set the session's status.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- The toast script through `connectToastHost` and `createDesktopNotices`,
  from a scratch script outside the app, with the real PowerShell: ready
  in about 0.8 seconds. Two toasts showed as "Timber" with the app's icon;
  a person clicked each and the click reached `onClick` with its session.
  One shown and withdrawn 3 seconds later went away. After `stop` no toast
  of the app was left in the notification center, and no script was left
  running. A toast titled `Needs you: <i>Claude</i> & Co` with the body
  `In other: <b>not bold</b> & plain &amp; ünïcödé ✓ 🌲` showed every
  character as written, nothing in italics or bold.
- Sounds with the real spawn: the chime, ping, and knock that come with
  the app and the system's `Windows Notify.wav` played through
  `SoundPlayer` and were heard; a missing own file answered "missing",
  and a second sound while one played "busy". No player is offered for an
  MP3 file.
- The desktop window (`bun run start`, started from a terminal of the
  person's own): a shell session in one worktree printed `state=working`,
  then `state=done`, while another worktree was selected and another
  window was in front. The toast showed as "Timber"; a person clicked it,
  and Timber came to the front and showed that worktree and its shell.
  Before the `Path` fix the same run showed Electrobun's balloon, named
  "Bun", because `PATH` is empty in the process Electrobun starts.
- Claude Code 2.1.329 in an agent session, from a scratch script through
  `createTerminalSessions`: it sent the probe and no report, since ConPTY
  dropped the answer (issue 149).
- Not run: macOS; a toast replaced in place while still on screen (the
  person clicked the first before its replacement came); quitting the
  desktop window with a toast on screen; a policy that blocks `Add-Type`.

Run for desktop notifications and sounds (issue 119), on 2026-11-18,
Pop!_OS 24.04 (COSMIC, `cosmic-notifications` 1.11.0, spec 1.2) on Linux
x64 with Bun 1.4.2:

- `bun test`: 1725 passed, 5 skipped, including the alert policy and its
  runner, the D-Bus wire format with byte fixtures, a fake bus on a
  temporary Unix socket, the notifications backend with a fake server, the
  sound player with a fake spawn, and the Settings section.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- The app's own D-Bus client, from a scratch script outside the app,
  against the real session bus: `GetCapabilities` listed `actions`,
  `body-markup`, and `sound`, but not `activation-token`. A notification
  with the body `In feat: <b>not bold</b> & plain` showed the tags as text,
  nothing bold. A person clicked it: `ActivationToken` (32 characters) came
  first, then `ActionInvoked` with `default`, and the click reached
  `onClick` with its session and token, about 1.7 seconds after it showed.
  No `notify-send` was involved. `CloseNotification` took one away;
  COSMIC sent `NotificationClosed` twice for it, reasons 3 and 2.
- The three tones that come with the app and the system sound played
  through `pw-play`, from a scratch script with the real spawn; a missing
  own file answered "missing", and a second sound while one played "busy".
- The desktop window (`bun run start`), Wayland session: a shell in one
  worktree ran `sleep 15; printf '\e]7501;state=working\e\\'; sleep 1;
  printf '\e]7501;state=done\e\\'` while another worktree was selected and
  another window was in front. The notification showed; a person clicked
  it, and Timber came to the front and showed that worktree and its shell.
- Not run: quitting with a notification on screen; other compositors
  (GNOME, KDE); macOS and Windows (notifications and sounds); `afplay` and
  PowerShell; an MP3 file.

Run for agent status from the Program Status Protocol (issue 111), on
2026-11-18, Pop!_OS 24.04 (COSMIC) on Linux x64 with Bun 1.4.2:

- `bun test`: all tests passed, 1 skipped, including the scanner on split
  parts, BEL and ST, malformed pairs, and oversized reports, and real pseudo
  terminals in which `/bin/sh` printed a probe (answered on its input, read
  back byte for byte with `dd`), reports, an OSC 133 prompt, and an exit.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- The real Claude Code 2.1.327 started through `createTerminalSessions` (the
  main process's own module) in a new temporary repository, for 12 seconds,
  from a scratch script: it sent one probe, got the answer, and reported
  `state=blocked:app=claude-code:kind=permission` with the message "trust this
  folder", which reached the session's `status`. No prompt was sent to it.
- The real Codex CLI 0.169.0 the same way, also with stand-in answers to its
  device attribute, cursor position, and color queries: in 12 seconds at its
  first screen it sent neither a probe nor a report. Its executable holds
  program status code, so it may report only once a turn runs; not known.
- Not run: the desktop window with either agent (marks, chips, the
  collapsed header, a notification and its click), a turn of either agent
  from Working to Done, and `notify-send` with `--wait` and `--action`, which
  is not installed on this machine.

Run for Done from a worktree row's menu (issue 97), on 2026-11-18, Pop!_OS
24.04 (COSMIC) on Linux x64 with Bun 1.4.2:

- `bun test`: all tests passed, 5 skipped, including the menu's entries for a
  linked worktree and a primary checkout, its keys, its placement inside the
  window, and the Done dialog opened for a worktree that is not selected.
- `bun run typecheck`: no errors.
- `bun run dev:web` in headless Chrome, driven over the DevTools protocol
  with real mouse and key input: a right-click on an unselected row, and on
  its "Open in editor" button, opened its menu with Done focused. Escape
  closed it and gave the keyboard back to the row. Shift+F10 and the context
  menu key on the focused row opened it under the row, and a click elsewhere
  closed it. Scrolling the sidebar's list closed it and gave the keyboard
  back to the row. Enter and a click on Done opened the Done dialog for that row
  while the primary checkout stayed selected, and closing the dialog gave
  the keyboard back to the row. On a primary checkout Done was disabled with
  "The primary checkout is never removed." under it, and Enter on it left
  the menu open with no dialog. The menu on the last row stayed inside the
  window.
- In the desktop window, run by a person: Shift+F10 on a focused row opened
  the menu under the row, and it stayed there.
- Not run: the rest of the menu in the desktop window (right-click, the
  context menu key, Done, a primary checkout), and
  `bun run typecheck:desktop`.

Run for linked issues (issue 103), on 2026-11-18, Pop!_OS 24.04 on Linux x64
with Bun 1.4.2, the installed Timber 0.1.2, and Timber's main branch at
`d2cb215` run from its source through a wrapper script
(`exec bun ~/timber/src/index.ts "$@"`):

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: all passed, 8 skipped. The real Timber test of
  `tests/issues.test.ts` is among the skipped, because Timber 0.1.2 has no
  `__app-issue`.
- `TIMBER_APP_TIMBER_PATH=<wrapper> bun test tests/issues.test.ts
  tests/pull-requests.test.ts`: all passed, including the real Timber test:
  a temporary repository with a worktree made from a branch name and one
  with a Jira link written as Timber saves it; `ls --json` reported none and
  the link, `__app-issue` answered `none` and `sign-in-needed` (no Jira
  site), and the files, refs, index, and worktree list were unchanged. With
  the same wrapper, four real Timber tests of `tests/workflows.test.ts` fail,
  the same on the commit before this work, so not from it.
- The fixtures in `tests/fixtures/timber-app-issue` and
  `tests/fixtures/timber-ls/with-issues.json` were recorded from that Timber
  with an empty home folder and no tracker tokens: none, found (the public
  issue github.com/Coding-M8s/timber/issues/153 read without a login, its
  assignee's login replaced), sign-in needed for Jira and Linear, not
  found, offline (HTTPS_PROXY at a closed port), a malformed link, a path
  that is no worktree, and Timber 0.1.2's "unknown command". Saving a link
  needs a tracker lookup, so each `issue.json` was written by hand in
  Timber's form and Timber read it back.
- `bun run build:web`: built.
- Not run: the desktop window and `readIssue` over the RPC bridge, the
  header link clicked, `bun run dev:web` in a browser, and a found Jira or
  Linear issue, which needs a login.

Run for restarting after a setting that needs it (issue 134), on
2026-11-19, Pop!_OS on Linux x64 (COSMIC on Wayland, the window through
XWayland) with Bun 1.4.5 and Electrobun 2.0.6:

- `bun test`: 1946 passed, 2 skipped, 0 failed. `tests/restart.test.ts`
  runs the waiter for real: it waited for a process to end, then started
  the command with its arguments, environment, and working folder.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build`, then an install with
  `env -i PATH=/usr/bin:/bin HOME=<temporary folder>`, then the installed
  `app/bin/launcher --spike-arg` started from a folder of its own with a
  marker variable in its environment. A temporary hook, not committed,
  saved the DMA-BUF renderer as Off through the main process's
  `preferences.save` and called the same `restarter.restart()` that
  "Restart now" calls. The first run had Auto (off on this machine's
  Intel-only graphics, decided by Auto). It quit, and a new launcher
  started with `--spike-arg`, the same working folder, and the marker
  variable, and its run reported the renderer decided by the choice, Off.
  The installed copy's settings file held `"dmabuf": "off"`.
- Not run: the buttons clicked in the desktop window, the question while
  terminals run in the desktop window (only static markup and the store),
  the waiter giving up after 20 seconds, Windows and macOS.

Run for the window icon on Windows, on 2026-11-19, Windows 11 Home x64
(10.0.26200) with Bun 1.4.4, Git 2.50.1, Electrobun 2.0.6, and Timber 0.1.3
(`timber-v0.1.3-windows-x64.exe` from the release, its SHA-256 checked
against `SHA256SUMS-windows-x64`, in `%LOCALAPPDATA%\Programs\Timber` on the
user PATH):

- `bun install --frozen-lockfile`, `bun run typecheck`, and
  `bun run typecheck:desktop`: no errors.
- `bun test`: 1674 passed, 258 skipped, 54 failed, 4 errors between tests.
  The failures were there before this change (1671 passed, 54 failed). They
  are in tests that expect Linux: sounds, the repository watcher, Done,
  restart, rebase, workflows, theme files, pull requests, issues, fetching,
  and desktop notices. `tests/window-icon.test.ts` passed, including a real
  window that got both icons and kept none from a missing file.
- `bun run build`: completed, with `build\stable-win-x64\Timber-Setup.exe`.
  The installer put the app in
  `%LOCALAPPDATA%\com.codingm8s.timber-app\stable`.
- The installed app before the change: the title bar showed Windows'
  default icon. After it: the title bar and the taskbar showed the Timber
  icon, and `WM_GETICON` answered a small and a big icon for the window.
- The installed app first said "Timber is not installed". It had been
  started by the installer from a shell whose PATH was older than the
  Timber install, and Retry reads the same PATH again. Started with the
  current user PATH, it found Timber 0.1.3 and showed "No repository yet".
  `findTimber` with that PATH answered ready with
  `%LOCALAPPDATA%\Programs\Timber\timber.exe` and 0.1.3.
- Not run: adding a repository and the rest of the app on Windows.

Run for terminal and agent sessions on Windows (issue 140), on 2026-11-19,
on the same Windows 11 Home x64 machine with Bun 1.4.4 (also the Bun in the
build's `app\bin`), Git 2.50.1, Electrobun 2.0.6, and Timber 0.1.3:

- Before the change, a trial outside the app: `Bun.spawn` with `terminal`
  started PowerShell on ConPTY, typed input reached it, colored output came
  back, a resize reached it (`$Host.UI.RawUI.WindowSize.Width` 100, then
  140), and `exit` ended it with 0. `terminal.close()` ended the shell and a
  `ping -t` in it within about 10 ms; killing only the shell left the ping
  running. `Bun.spawn` of a `.cmd` file threw for an argument with `&`.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test tests/terminals-windows.test.ts`: 8 passed, six runs in a row, on
  a real ConPTY in a temporary repository with a linked worktree whose path
  has spaces: cmd.exe in the worktree's folder, typed input, a resize seen
  by `mode con`, a shell that exits with 3 kept with how it ended, Close and
  quitting each ending the shell and a `ping` it started, `where.exe` as an
  agent, a `.cmd` agent refused with nothing started, and PowerShell as the
  shell with the real environment.
- `bun test`: 1684 passed, 258 skipped, 54 failed, the same 54 as before
  (see the window icon run above), none in terminal tests.
- `bun run build`, installed with `Timber-Setup.exe`. A person added this
  repository, opened a Terminal (Windows PowerShell 5.1) and a Claude Code
  session (`claude.exe` 2.1.329) in it, and reported both working. Claude
  Code drew without color: the app had been started by the installer from
  a Claude Code session whose environment had `NO_COLOR=1`, which every
  session inherits. That is the app passing on its environment as designed.
- Not run in the desktop window: Codex, closing a session with a program
  running, and quitting with sessions running. The tests cover them on a
  real ConPTY only.

Run for agent status on Windows (issue 149), on 2026-11-20, on the same
Windows 11 Home x64 machine (build 26200) with Bun 1.4.4 and Claude Code
2.1.329 (`claude.exe`):

- Before the change, scratch scripts: a Bun child in raw mode on ConPTY,
  sent a short OSC 7501 answer by `terminal.write`, read nothing when it was
  written as it is, and exactly the answer, once, when it was written as
  win32-input-mode key presses only or as presses and releases. ConPTY
  printed `ESC [ ? 9001 h` first in every run.
- A child that printed `ESC [ > 0 q`, `ESC [ ? u`, the probe, and `ESC [ c`,
  as Claude Code does, read ConPTY's own
  `ESC [ ? 61 ; 6 ; 7 ; 21 ; 22 ; 23 ; 24 ; 28 ; 32 ; 42 c` before the
  answer. `ESC [ c` never reached the output.
- `claude.exe` read as text: its probe settles as "no reply to OSC 7501 ; ?"
  once the reply to the `CSI c` it sends after its queries arrives. Before
  it asks, its program status support starts as "not asked yet", or as off
  with `CLAUDE_CODE_DISABLE_TERMINAL_TITLE`, as a background worker, or in a
  terminal known to print unknown sequences. Only an answer turns it on.
- With the answer sent as key events on Windows' own ConPTY, the real
  Claude Code started through `createTerminalSessions` in a new temporary
  repository, for 15 seconds, no prompt: one probe (`ESC ] 7501 ; ? BEL`),
  its folder trust screen, and no report; the session's status stayed null.
  The same with the answer also written before the probe. The late answer
  did not show on its screen.
- node-pty 1.1.0 (`npm install` in a scratch folder, with Node 24.13.1 and
  then Bun) with `useConptyDll`, so ConPTY 1.23.251008001: the same child
  as above. `ESC [ c` reached the output unanswered, and the child read the
  answer, written as it is or as key events. Under Bun, in a Worker as the
  app runs: `exit 3` gave exit code 3, a resize reached cmd.exe (`mode con`),
  `kill()` ended cmd.exe and a `ping` in it, and the process quit once the
  Worker ended. This ConPTY printed `ESC [ 1 t` and `ESC [ c` first and held
  `where.exe` back 3 seconds when nothing answered, 20 ms when answered. A
  resize right after starting worked once the query was answered.
- The real Claude Code on that ConPTY from a Node script answering both
  `CSI c` it saw: it reported
  `state=blocked:app=claude-code:kind=permission` with "trust this folder".
- `bun add node-pty@1.1.0` ran its install scripts. With
  `"trustedDependencies": []` added, `rm -rf node_modules/node-pty` and
  `bun install`: its install scripts were blocked, no `build` folder was
  made, and it loaded its prebuilt files and ConPTY.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test tests/terminals-windows.test.ts tests/pseudo-terminal.test.ts`:
  17 passed, six runs in a row, on a real ConPTY: the earlier tests, a
  program that probes and then sends `CSI c` reading the probe's answer and
  then the window's reply to `CSI c` (failed with `Bun.Terminal` in its
  place), the same probe on Windows' own ConPTY through `Bun.Terminal` with
  the answer as key events, and `where.exe` starting within 2 seconds with
  the startup query not in the output. Before the close test listed
  processes in one call, it timed out once.
- The close and quit tests, 45 runs: once, after quitting, the shell had
  ended and its `ping` still ran 4 seconds later, because the pseudo console
  was closed before the process tree was killed, and taskkill follows the
  tree only through a running shell. Quitting now kills first and then
  closes: 30 runs in a row passed. Closing the pseudo console alone, 10
  times from a scratch script, ended cmd.exe, its `ping`, and
  `OpenConsole.exe` within 26 ms each time.
- `bun test`: 1758 passed, 148 skipped, 78 failed, 17 errors. Without this
  change on the same machine: 1747 passed, 78 failed, 15 errors. The failing
  tests are the same apart from two that are flaky without this change too
  (a real Timber saved bases test, and adding the same repository twice,
  which passed once and failed once alone without it); none are terminal
  tests. Rebased on `main` at `388ebee`: 1897 passed, 156 skipped, 80
  failed, 17 errors, none in terminal tests; the Windows failures are
  issue 163, and CI runs the tests on Windows without failing the run.
- The real Claude Code 2.1.329 started through `createTerminalSessions` (the
  main process's own module, with node-pty) in a new temporary repository,
  for 15 seconds, no prompt, nothing answering `CSI c`: it reported
  `blocked`, kind `permission`, app `claude-code`, message "trust this
  folder", which reached the session's `status`, within 0.4 seconds.
- `bun run build`: the stable build holds `node-pty`'s `lib`, `package.json`,
  and `prebuilds/win32-x64` without debug symbols (1.9 MB) under
  `Resources/app/bun/node_modules`, and `licenses/node-pty.txt`. The
  bundled `index.js` requires `node-pty` at run time. From the unpacked
  build, a script beside `index.js` resolved node-pty there and ran cmd.exe
  on its ConPTY.
- The build installed with `Timber-Setup.exe` and run by a person: Claude
  Code opened in a new project reported its status in the app, and the
  person reported it working.
- CI on the pull request: the Linux `check` job passed, 2105 tests and none
  failed, so the terminal tests on Linux ran through `startBunTerminal`.
  The Windows job failed only in tests listed in issue 163, none of them
  terminal tests.
- Not run: notifications on Windows, a session the window does not show,
  Codex, Windows on arm64, and macOS.

Not run yet:

- The Pull request tab in the desktop window, a check's Open clicked
  there, and a real pull request with its runs and description read by the
  app's own code from GitHub. Offline, sign-in needed, and not on GitHub in
  the tab were run in the tests only.
- Saving or checking from inside the desktop window, and over the RPC
  bridge.
- A Jira or Linear login check that succeeds. Only rejected and missing
  logins were checked against the real services.
- A tracked `.timber.toml` saved with `--edit-tracked` by the real Timber
  from the app. Timber itself was run with it by hand.
- Timber's settings on macOS or Windows.

- Open in editor for a file from the desktop window. It ran only through the
  main process module with a stand-in editor, and in the mock engine.
- The Changes tab on Windows or macOS.

- The sidebar side in the desktop window, and the side read back from the
  settings file after restarting the desktop app. Only the mock engine and
  the main process module in tests were run.
- Branch status rows in the desktop window, and a row read out by a screen
  reader. Tooltips were checked as `title` attributes, not seen on hover.
- The New worktree dialog with both modes in the desktop window. "New
  branch", and so `timber new` through the helper and the RPC bridge, was
  never run from inside the running desktop app, and "Existing branch" was
  run there only before the two were put together (see above).
- A ticket key as the selector of `timber open`. No tracker was configured
  in the test runs.
- An agent configured in Timber. It needs a terminal to start at all, so no
  test could show the difference `--no-agent` makes.
- A ticket name that is ambiguous across trackers or remotes, which needs a
  network. The ambiguous case that was run is the base.
- A pointer drag of the resize handle in the desktop window, and the shell's
  keyboard use there. Only headless Chrome was driven that way.
- The Done dialog in the desktop window, and so the helper from inside the
  running desktop app. The main process module was run by the tests only.
- A removal with scripts that run before deletion configured in Timber.
- A toast after adding or removing a repository in the desktop window. Only
  the sample dialog's toast was run there.
- The stand-in executables of the helper's tests on Windows.
- Open in editor with Zed. VS Code, Kate, and Files as an "Other command"
  were started from the desktop window in issue 66.
- Launching an editor on Windows or macOS. On Windows batch files are
  refused for now, and the stand-in editors of the tests are shell scripts.
- Anything on macOS, terminals included.
- Watching for changes on Windows or macOS, where `fs.watch` works
  differently. It was run only on Linux.
- Terminals on Windows with neither node-pty nor a Bun that has
  `Bun.Terminal`: they answer that they are not supported, and that answer
  was only acted out in tests. A Windows build without node-pty, falling
  back to `Bun.Terminal`, was run only in tests.
- Copying with Ctrl+Shift+C and opening a link with Ctrl+click in the
  desktop window. Both were checked as functions only.
- A real X11 login session, and GNOME and KDE, on real hardware. They
  were run in virtual machines only (see issue 66 above); on real hardware
  only COSMIC was run by a person. A native Wayland window is not possible
  with Electrobun 2.0.6 (see issue 63 above and
  [display server on Linux](architecture.md#display-server-on-linux)).
- An NVIDIA GPU known to be drawing the window.
- Pull requests in the desktop window, and so `readPullRequests` over the
  RPC bridge, "Open pull request" clicked, and the refresh after a real
  background fetch. Only the main process module, the store, and static
  markup were run.
- The backups section and its dialogs in the desktop window, or in a
  browser with `bun run dev:web`. Only the main process module, the store,
  and static markup were run. No Timber release has the backup list yet.
- A partial restore or delete from a real Timber. Their records in the
  tests are recorded ones edited to that shape.
- A found pull request read by the app's own code from GitHub. That was run
  with Timber by hand only, and the tests use `found.json`.
- A portal file chooser other than Files on Omarchy and COSMIC's on Pop!_OS,
  and Files on the real desktop rather than a nested Hyprland (see issues 75
  and 66 above).

Run for setup in a terminal (issue 106), Linux x64 (Omarchy, Arch Linux)
with Bun 1.4.4 and Git 2.56.1. No Timber release has `--no-setup` yet, so
Timber ran from the branch of Coding-M8s/timber#158, compiled with `bun
build --compile`, behind a wrapper named by `TIMBER_APP_TIMBER_PATH` that
answers `--version` with 0.1.3:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `TIMBER_APP_TIMBER_PATH=<wrapper> bun test`: 1471 tests passed, 1 was
  skipped, none failed. Against that Timber on temporary repositories:
  `timber new --no-setup` and `timber open --no-setup` created worktrees
  without running a configured script and reported `setupSkipped: true`,
  without scripts reported none, and opening again left refs, worktrees,
  and files unchanged. A "Setup" session ran `timber open --setup
  --no-editor --no-agent -- <path>` in the worktree: a script's output
  showed in the session, it ran in the worktree's folder, and a failing
  script ended the session with exit code 1 and left the worktree.
- `bun test` with the installed Timber 0.1.2: 1377 passed, 111 skipped,
  none failed. The tests that need a real Timber are skipped, because 0.1.2
  is now too old.
- `bun run build:web`: built.
- Not run: the desktop window, so the dialog closing while a long setup
  runs, the Setup and agent sessions side by side, and the RPC bridge for
  `timberWorktreeSetup` were seen only through the store and the mock
  engine. Windows and macOS.

Run again after rebasing onto main with workflows (issue 52), Linux x64
(Omarchy) with Bun 1.4.5, Git 2.56.1, and the released Timber 0.1.3
installed:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 1999 passed, 14 skipped, none failed. The skipped tests need
  Timber commands that 0.1.3 does not have, or run only in CI. Against
  Timber 0.1.3 on a temporary repository: with only a workflow's
  `post_create` script, `timber new --workflow review --no-setup` ran
  nothing and reported `setupSkipped: true`; the Setup session's command
  with `--workflow review` ran the ordinary script and then the workflow's,
  and without it only the ordinary one, so the session passes the workflow
  again.
- `bun run build:web`: built.
- Not run: the desktop window, Windows, and macOS, as above.

Run for opening a pull request from the Pull request tab (issue 102), Linux
x64 (Omarchy) with Bun 1.4.5, Git 2.56.1, and the released Timber 0.1.3
installed:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 2046 passed, 14 skipped, none failed. Against Timber 0.1.3 on
  a temporary repository whose `origin` is a bare repository on disk:
  `timber pr` was refused as not on github.com, and again with no title,
  and neither changed a file or ref in the worktree, the primary checkout,
  or the remote. `--title '-x<newline>y'` reached Timber as the title, which
  refused it as more than one line, so a value that starts with a dash is
  not read as an option. Reading the last commit's subject changed nothing.
- `bun run build:web`: built.
- Not run: creating a real pull request on GitHub (the created, exists, and
  failed records are written by hand from the contract), the form in a
  browser or the desktop window, Windows, and macOS.

Run for the app's identity on Windows and under WSLg (issue 27), on
2026-11-20, Windows 11 Home x64 (10.0.26200) with Bun 1.4.4, Git 2.50.1,
Electrobun 2.0.6, WebView2 157.0.4341.60, and Timber 0.1.3. Geist was not
installed: neither `C:\Windows\Fonts` nor the user's fonts folder held a
Geist file. The app was the build of 2026-11-19 installed with
`Timber-Setup.exe` (app 0.0.1) to
`%LOCALAPPDATA%\com.codingm8s.timber-app\stable`. The window and taskbar
icons were seen in the window icon run above.

- The installer made `Timber.lnk` in the Start menu's Programs folder and on
  the desktop. Both point at `app\bin\launcher.exe` and take its first
  icon. That icon, read with `System.Drawing.Icon.ExtractAssociatedIcon`,
  and the one on `Timber-Setup.exe` were the Timber logo.
- `app\Resources\app\licenses` held `geist-fonts-OFL.txt`,
  `timber-logo.txt`, and `theme-palettes.txt`, and
  `app\Resources\app\views\mainview\assets` the `Geist-Variable` and
  `GeistMono-Variable` WOFF2 files. `Resources\version.json` named
  `com.codingm8s.timber-app` and 0.0.1.
- The installed app started with
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333` and
  read over the DevTools protocol: the page was `views://mainview/index.html`
  titled Timber, `document.fonts` listed Geist and Geist Mono as loaded, and
  no resource came from anywhere but `views://`. `CSS.getPlatformFontsForNode`
  answered Geist, a custom font, for the heading and body text, and Geist
  Mono, a custom font, for the worktree path. The network was not turned
  off, but no font could come from it.
- Settings, About in the desktop window: "Timber app 0.0.1", "Timber 0.1.3"
  with `%LOCALAPPDATA%\Programs\Timber\timber.exe`, and the licenses text.
- Under WSLg (WSL 2.6.3, WSLg 1.0.71) on Ubuntu 24.04.5 with Bun 1.4.2 and
  WebKitGTK 2.52.6, Geist not installed (`fc-list | grep -ic geist`: 0): a
  fresh clone of main at `82a13fe`, `bun install --frozen-lockfile`, and
  `bun --bun run start` (plain `bun run start` ran Vite on the system's
  Node 18, which failed on `styleText` from `node:util`). The window opened
  on "Timber is too old", for the Timber 0.1.1 installed there, with its text
  in Geist and the update command in Geist Mono, seen in a capture of the
  window from Windows next to the Windows window. The window frame drawn by
  WSLg showed a generic icon. With `WEBKIT_INSPECTOR_HTTP_SERVER` set, the
  inspector port took connections but answered nothing and the window did
  not open, so the typeface there was judged by eye only.
- Not run: the network turned off on Windows, and anything on macOS (issue
  158).

Run for the test suite on Windows (issue 163), on 2026-11-20, Windows 11 Home
x64 (10.0.26200) with Bun 1.4.4, Git 2.50.1, and Timber 0.1.3 installed at
`%LOCALAPPDATA%\Programs\Timber\timber.exe`:

- Before the change, `bun test` on `main` at `05160e1`: 79 failed, 16
  errors, 156 skipped. The first `test-windows` CI run (pull request 164)
  had 60 failed.
- `bun run typecheck`: no errors.
- `bun test`: 1997 passed, 138 skipped, none failed, 2135 tests, in 455
  seconds, with the tests that run the installed Timber among them. Four of
  those stay skipped on Windows, for the reasons below.
- As the CI job runs it: `bun test` with Timber's folder taken off PATH,
  `CI=true`, and TEMP and TMP set to the short 8.3 name of a folder in
  `%TEMP%` (`TIA81E~1`): 1895 passed, 264 skipped, none failed. With
  `bunfig.toml` moved away, the same short TEMP failed `commonDirectory`, the
  saved preferences, and the saved layout, the three failures seen only on
  CI.
- Now run on Windows, and skipped there before: watching a real repository
  with `fs.watch` (passed five runs in a row), the worktree stamps on real
  repositories, fetching from real repositories (three runs in a row; the
  check of what a fetch may change now reads paths with this system's
  separator), `readBackups` with a stand-in, and saving Timber's settings
  and a login through the real Timber.
- What the failures were. None was a bug in the app. The tests assumed
  POSIX paths in recordings, expectations, and stand-ins; `.cmd` stand-ins,
  which cmd.exe cannot give a line break and which leave Bun running when
  stopped; stand-in players without `.exe`; Bun's five-second default against
  the installed Timber; a `/proc` that needs symbolic links; and a timer
  that took longer than the test allowed for. See
  [tests on Windows](architecture.md#tests-on-windows).
- Found along the way, outside this app: `timber backup list --json` took
  4.3 seconds and `timber backup create` 5.7 on a new repository, where
  `timber ls --json` took 0.6. On this machine the user's temporary folder
  also allows another local group, so Timber refuses private records written
  there unless their folder is made private first.
- Still skipped on Windows, each with its reason in the test: restarting the
  app (Linux only), terminal sessions and setup sessions on a POSIX pseudo
  terminal, the shell-script stand-ins of the editor, link opener,
  uninstaller, Git runner, and a remote that asks for a password,
  permission-bit and read-only-folder tests, symbolic links, and the editor
  and setup script checks of `timber new`, which are POSIX commands.
- Not run: Linux and the CI jobs for this change before it was pushed, and
  anything on macOS.

Run for chops (issue 173), Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun test`: 2138 tests passed, 18 skipped, 0 failed, including
  `tests/chops.test.ts` against a real temporary repository with linked
  worktrees on branches with different `.timber/chops.json` files: a file
  changed between reads, a missing file with no `.timber` created, the
  file's bytes and modification time unchanged by a read, and a symbolic
  link to the file and to the folder, a folder, a named pipe, a file that
  is not UTF-8, and one over 256 KB each reported as damaged without
  hanging.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- Not run: the desktop app or the browser build by eye, Windows (the
  file tests that use links and pipes are skipped there), and macOS.

Run for ports of a worktree (issue 169), Linux x64 with Bun 1.4.5, Git
2.56.1, and Docker 29.10.0 (client and server), rebased on main at
d0e7908:

- `bun test`: 2171 tests passed, 18 skipped, 0 failed, including
  `tests/ports-parse.test.ts`, `tests/ports-view.test.tsx`, and
  `tests/ports.test.ts`, which reads ports for linked worktrees of a real
  temporary repository through a stand-in `docker`, checks that the
  repository's files and refs are unchanged after a read, that a worktree
  Git does not list or a repository outside the list is refused before
  Docker is asked, that a hidden
  window and a read within 5 seconds start no `docker`, a pretend `/proc`,
  and a real listener started under `setsid`, found through the real
  `/proc`.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `createPorts` against the real Docker, Git, and `/proc`, with the real
  worktrees of a private repository with five worktrees (listed through
  `git worktree list`, not Timber) and the test shell's own session as a
  terminal's: the one running a Compose project listed its 8 published
  ports (6 services), the other four listed none, and 25 reads took 33 ms
  each at the median and 38 ms at most.
- The same reader with `DOCKER_HOST` at a missing socket and at a socket
  that refuses connections answered "Docker is not running", at a socket
  with no permissions "No permission to use Docker", and with no `docker`
  on the PATH "Docker is not installed here", each with Docker's own words
  after it.
- A container created and never started, labeled with this worktree as its
  Compose working directory and asking for a host port another worktree's
  running container publishes: the read listed no port for this worktree
  and reported the clash, and `clashMarksOf` marked both worktrees, each
  with the other's name. The container was removed afterwards.
- Not run: the desktop window or the browser build by eye (the list's
  opening, Open in browser, and Copy were not clicked), Windows (the
  `/proc` tests are skipped there), and macOS. Ports of sessions are read
  on Linux only.

Run for Clean up merged and Done closing on Remove (issue 162), Linux x64
with Bun 1.4.5, against the mock engine only:

- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun test`: all passed, none failed.
- `bun run build:web`: built.
- Not run: the desktop window, or a real `timber __ide-done` run of more
  than one worktree in a row.

Run for `timber new` in an app terminal (issue 96), Linux x64 with Bun
1.4.5, with the Timber side from Coding-M8s/timber#190 (merged as `fd1d7a8`):

- `bun test` in the app: all passed, none failed. `tests/handoffs.test.ts`
  makes a real temporary repository with a linked worktree, has `/bin/sh`
  with a session's environment write a record into `TIMBER_APP_HANDOFF` as
  Timber does, and checks that it is heard once, deleted, and that refs,
  worktrees, and files are unchanged. `tests/worktree-handoff-store.test.ts`
  covers the window against the mock engine.
- In Timber, `tests/app-handoff.integration.test.ts` runs `timber new` and
  `timber open` from source in a real pseudo terminal on temporary
  repositories, with and without the variable.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- End to end without a window: `openHandoffFolder` and `sessionEnvironment`
  from this branch, with Timber's `main` at `fd1d7a8` run from source in a
  real pseudo terminal on a temporary repository whose agent is enabled.
  `timber new feat/e2e --no-editor` printed `Opening <path> in the Timber app
  with its agent.`, started no agent, and the folder passed on
  `{ repository, worktree, agent: true }` for the new worktree.
- Not run: the desktop window, and a released Timber binary with the handoff.

Run for focus in the new worktree dialog (issue 195), Linux x64 with Bun
1.4.5, against the mock engine only:

- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun test`: 2285 passed, 18 skipped, none failed. The new ones cover
  `focusFirstField` (first enabled control, disabled, hidden, and non-control
  entries skipped, nothing moved when there is no control), `openModal`
  (showModal first, then the first field; no field for a destructive
  dialog; an open dialog not shown again), `focusAfterFailure` (the first
  enabled text field past buttons, selects, and boxes, else the submit
  button) and, in the markup of both modes, the switch in the header before
  the fields with Name and the branch field as each mode's first field.
- `bun run build:web`, then the built interface driven in headless Chrome
  151 by a temporary script (not committed). The "+" opened the dialog with
  the focus in Name, and typing at once filled it. Shift+Tab reached the
  switch; the right arrow chose "Existing branch" and put the focus in its
  branch field; Shift+Tab and the left arrow chose "New branch" and put it
  back in Name, with the typed name kept. Clicking either side of the switch
  put the focus in that mode's first field. With `timberMock.endCommands`,
  a refused run in New branch put the focus back in Name, and typing went on
  in it; a run that stopped after creating the worktree put it on "Run
  setup"; a refused run in Existing branch put it in the branch field. The
  same script against the build before the change found the focus on the
  switch and Name empty after typing (the failed-run steps were not run
  against that build).
- Not run: the desktop window (WebKitGTK), Windows, and macOS.

Run for review notes sent to an agent (issue 168), Linux x64 with Bun
1.4.5, rebased on main at 9e3a5b6:

- `bun test`: 2335 tests passed, 18 skipped, 0 failed, including
  `tests/review.test.ts` (the message, a cut that never splits a character,
  choosing and stretching lines, where a note is, quoting and
  cleaning, outdated notes, `pasteProblem`, `bracketedPaste`, and the paste
  mode scanner with compound and split sequences), `tests/review-notes.test.tsx`
  (the store and the mock engine: notes on two files pasted once, the
  pasted text equal to the preview and written as one bracketed paste with
  no Enter, nothing pasted before Send, outdated notes marked before the
  preview and sent with their old lines, an agent with bracketed paste off
  given nothing, a session that is not an agent of the worktree given
  nothing, Copy review, notes kept across worktrees and dropped with a
  worktree that left the list), and `tests/terminals.test.ts`, where a
  pretend agent in a real pseudo terminal turns on mode 2004 and prints the
  bytes it was pasted: exactly `bracketedPaste` of the text. An agent that
  never turned it on, a terminal session, an ended session, and text with
  an escape got nothing.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- Claude Code 2.1.329, started in a real pseudo terminal (`Bun.spawn` with
  `terminal`, 120 by 40) in an empty temporary Git repository: it turned on
  mode 2004 before its prompt. A ten-line review sent as `bracketedPaste`
  showed as `[Pasted text #1 +9 lines]` in its input, and in the 5 seconds
  after nothing was submitted. It was quit with Ctrl+C, never given Enter.
- Codex 0.169.0, started the same way: it turned on mode 2004, but in that
  bare pseudo terminal it showed its sign-in screen even though `codex
  login status` said it was signed in, so the paste into its prompt was not
  tried. Not verified with Codex.
- Not run: the desktop window or the browser build by eye (notes were not
  clicked in a real window, so focus, the arrows, and Shift+click were not
  tried; the component tests render markup only), Windows, and macOS.

Run for the next session that needs you or is done (issue 170), Linux x64
with Bun 1.4.5, against the mock engine only:

- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun test`: 2356 passed, 18 skipped, none failed, across 145 files, after
  rebasing on main.
  `tests/waiting.test.tsx` covers the orders, the cycling, and the words as
  pure functions, and on the mock engine agents in `timber` and
  `api-server`: Needs you oldest first, around again, each leaving once
  answered or closed and rejoining at the end when it waits again; finished
  sessions after those, in the order they finished, each leaving once seen
  by a jump or a selection, or once closed, exited, or needing you, and
  joining again when it finishes again; the key always taken from the page
  and once per press; nothing with none listed, behind a dialog, the quit
  question, or a Timber that is not ready; and the palette entry and the
  title bar's words.
- `bun run build:web`: built.
- By hand: the person who asked for the change tried it in the app and it
  worked. Which platform and build, and which cases were pressed, were not
  recorded.
- Not run by the implementer: the desktop window or the browser build by
  eye, Windows, and macOS.

Run for arenas (issue 172), Linux x64 with Bun 1.4.5 and Git 2.56, with the
installed Timber 0.1.3 and with Timber's main branch at 6f64db7 built with
`bun build src/index.ts --compile` (it also calls itself 0.1.3):

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test` with the installed 0.1.3: 2417 passed, 20 skipped, 0 failed.
  The real-repository arena test skips, because 0.1.3 answers `error:
  unknown command '__app-arena'`.
- `TIMBER_APP_TIMBER_PATH=<main build> bun test`: 2418 passed, 18 skipped,
  0 failed. In a temporary repository with a stub wrapper preset, the app's
  own commands created an arena with one stub and one manual attempt, Timber's
  private snapshot held the task byte for byte, and list, launch, and inspect
  left every file, ref, and worktree as they were (`fingerprint`). A pick
  whose sessions in the other attempts did not end changed nothing; then a
  pick archived the attempt with work under `refs/timber/arena/demo/stub-1`.
- The person who filed the issue ran the app against that build with
  `TIMBER_APP_TIMBER_PATH` and created, compared, and picked an arena. Their
  testing led to the change that pick ends the other attempts' sessions
  instead of waiting for them. They ran that version the same way and
  reported that it works: keeping one ended the other attempts' sessions and
  kept the chosen attempt's agent running.
- The records in `tests/fixtures/timber-arena` were recorded by hand with
  that build on Linux. None holds the task text.
- Not run: the desktop window with arenas, and the browser build in a
  browser. The layout of the New arena and Compare dialogs is not checked by
  eye yet.

Run for keeping background reloads cheap (issue 138), Linux x64 with Bun
1.4.5, Git 2.43.0, and Timber 0.1.3:

- The issue's first cause did not reproduce. In a temporary repository with
  two linked worktrees and stale file times, and in a private repository
  with eight linked worktrees, the inode of every `index` file was the same
  before and after `timber ls --json`, `timber backup list --json`, and
  `timber settings --json`, and nothing in the common Git directory got
  newer. A plain `git status` in a worktree did replace its index. Timber
  runs its Git calls with `GIT_OPTIONAL_LOCKS=0`. On the private
  repository, `timber ls --json` took 2.76 s and about 7 s of CPU.
- `GIT_OPTIONAL_LOCKS=0 git diff --name-status -z -M <commit> --` and
  `GIT_OPTIONAL_LOCKS=0 git diff --no-textconv -- <file>` both replaced the
  index after a file was touched. With `-c diff.autoRefreshIndex=false` in
  front, neither did. Without the refresh, `--name-status` listed the
  touched but unchanged file and `--numstat` did not.
- New test in `tests/file-changes-base.test.ts`: with stale file times in a
  worktree read for the first time, comparing with the base and every diff
  leave the index bytes unchanged and list only the file whose content
  changed. Without `diff.autoRefreshIndex=false` it fails at the index.
- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun test`: 2438 passed, 20 skipped, none failed, after rebasing on main
  at `71ade8f`.
- `bun run build:web`: built.
- Not run: the desktop window with this change, so the issue's measures on
  a repository with 10 or more worktrees (no `git status` while idle apart
  from the stamp check, no index writes under `inotifywait`, idle CPU under
  5% of one core) were not taken. The cost of each `timber ls` is
  unchanged; it is Timber's part.

Run for the command palette scoped to the repository (issue 209), Linux x64
with Bun 1.4.5:

- New tests in `tests/palette.test.ts` cover the view: scoped with nothing
  typed (only the repository and the app, in four sections, the current
  worktree marked), unavailable actions left out and named in one line,
  typing finding them with their reason, other repositories' worktrees
  after this repository's and never their actions, unscoped and no
  selection, Clean up merged with its count, the limit never dropping
  this repository's matches or, with nothing typed, the actions and the
  app's entries (500 worktrees), and what each row names when no chip or
  heading does. `tests/command-palette.test.tsx` checks the
  chip, the headings, the line under the list, and that only rows are
  options, numbered in order.
- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun test`: 2463 passed, 20 skipped, none failed.
- `bun run build:web`: built.
- In the mock engine (`vite --port 5174`) in headless Chromium: Ctrl+Shift+P
  opened the palette scoped to timber with the box focused; typing "rate"
  listed New worktree, then feat/rate-limit-headers under Other
  repositories; Backspace in the empty box removed the chip and listed every
  repository's worktrees; typing "done" showed Done dimmed with "The primary
  checkout is never removed." under the list. ArrowDown went through rows 0
  to 6 across the "In timber" heading with `aria-activedescendant` moving by
  one each time and the box keeping focus; End went to the last row, Add
  repository, in view; Home went back to Open terminal. Enter on Start
  Claude Code started it, and the palette opened again showed main's
  session mark. Enter on feat/github-issue-lookup selected it and closed the
  palette.
- Arrow Up right after opening, with the pointer resting over the list,
  wrapped to Add repository, and a mouse move at the same place, as WebKit
  sends after the list scrolls under a still pointer, then took the
  highlight to fix/macos-portability. With moves at the same place ignored,
  Add repository kept it, and a real move still took it.
- Not run: the desktop window.

Run for issue suggestions in the New worktree dialog (issue 161), Linux x64
with Bun 1.4.5, Timber 0.1.3 installed, and Timber's main branch at
`d64021f` built with `bun build src/index.ts --compile`:

- New tests: `tests/issue-search-parse.test.ts` reads records recorded from
  Timber's main branch (found with a linked worktree, truncated, no matches,
  Jira sign-in needed, offline, and 0.1.3's "unknown command") and refuses
  records that do not add up. `tests/issue-search.test.ts` runs a stand-in
  Timber (arguments, text after `--`, standard input closed, timeout,
  refusals, nothing logged) and the mock engine.
  `tests/issue-suggestions.test.ts` covers debouncing, one search at a time
  with only the latest waiting, older answers never shown, kept lists,
  hints, the keys, and closing on blur. `tests/new-worktree-suggestions.test.tsx` covers the
  dialog, including a search that never answers while Name, the footer, and
  Create still work.
- `TIMBER_APP_TIMBER_PATH=<main build> bun test tests/issue-search.test.ts`:
  12 passed, including the real-Timber test on a temporary repository (Jira
  sign-in needed, GitHub without a GitHub remote failed, files and refs
  unchanged).
- `timber __app-issues search --tracker github -- <text>` from the main build
  in this repository took 742, 714, 746, 620, and 621 ms for `16`, `1`,
  `worktree`, `sugg iss`, and `zzzqqq` (`timber --version` alone: 56 ms, so
  most of it is GitHub). `16` found #16 and #161, and #161 was marked with
  its worktree. Suggestions therefore show about 0.9 s after typing pauses
  (250 ms pause plus the search). Jira and Linear answered sign-in needed
  here, so their matching was not tried against a real tracker.
- In the mock engine (`vite --port 5173`) in Chrome, with every search held
  700 ms: typing "issue look" started one search, not ten, and listed #41
  with "Has a worktree". Event handling per key press: keydown median
  0.2 ms (max 2.3), keypress 2.1 ms (max 3.6), input 1.6 ms (max 2.6),
  over 10 key presses. ArrowDown highlighted #41. A keydown of Escape in
  Name closed the list, was marked handled, and left the dialog open. (The
  automation's own Escape key did not reach the page, so a real Escape was
  not checked here.)
- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun test`: 2528 passed, 23 skipped, none failed, after rebasing on main
  at `a279c08`.
- `bun run build:web`: built.
- Not run: the desktop window.

Run for a workflow's agent in place of the app's agent (issue 54), Linux x64
with Bun 1.4.5 and Git 2.56.1, after rebasing on main at `ca3607b`:

- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun test`: 2567 passed, 24 skipped, none failed.
  `tests/workflow-agent-session.test.ts` starts real pretend agents in a
  temporary Git repository and covers a workflow's command starting as
  Timber reports it now, a command or token in the request never used,
  `agent = false`, the picked agent named with the workflow starting when
  Timber does not report a command (unset, gone, or unreadable), and an
  arena attempt in the same request refused before either Timber read.
  `tests/new-worktree-workflow.test.tsx` and
  `tests/new-worktree-agent.test.tsx` cover the locked Agent field, the
  footer, and what starts after creation in the mock engine.
- `bun run build:web`: built.
- Not run: the desktop window, and the Windows batch-file test for a
  workflow's agent, which skips on Linux.

Run for running command chops (issue 174), Linux x64 with Bun 1.4.5, bash
5.2.21, and Git 2.43.0:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 2603 passed, 24 skipped, 0 failed, after rebasing on main at
  `0ba893c` (2485 passed, 20 skipped before the rebase). An earlier run on a
  machine with a load average near 50 had two five-second timeouts in
  `tests/saved-base.test.ts` and `tests/repository-list.test.ts`, which this
  change does not touch; run alone then, both files passed.
- `bun run build:web`: built.
- New tests run real shells: a chop typed line by line into `/bin/sh`, which
  never turns on bracketed paste, runs, and the shell stays; into bash, which
  does, it goes in as one bracketed paste within a moment, with both line
  by line waits set to a minute; into `/bin/sh` with the longest wait set to
  a minute, it is typed once the prompt is quiet; a tab without bracketed paste is not typed, and
  the session says why. `tests/chops.test.ts` lists a real repository's
  chops from its main checkout while a linked worktree's branch has other
  ones, and runs a repository chop only after its text was approved, asking
  again once the file changed. `tests/chops-watcher.test.ts` hears a real
  `.timber/chops.json` made and edited, and not a file written beside
  `.timber`.
- Not run: the desktop window or the browser build by eye, so the "+" menu,
  the chip's menu, and the approval dialog were not seen drawn. Windows and
  macOS were not tested: how PowerShell and ConPTY take a chop is unknown.

Run for sessions after a restart (issue 137), Linux x64 with Bun 1.4.5,
Claude Code 2.1.330, and Codex CLI 0.171.0 installed, after rebasing on
main at `0ba893c` and addressing the review:

- `claude --help`, `codex --help`, and `codex resume --help` read on this
  machine: `codex resume` takes the same options as `codex`, and
  `-i, --image <FILE>...` takes several values, so the app's words go first.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 2695 passed, 24 skipped, none failed. Timings the tests
  printed: the quit save of 200 worktrees of 5 sessions 5.2 ms and 86 KB;
  the worst case, a real Codex search in 200 worktrees over 600 session
  files, 299.6 ms in all, stopped by its budget; the Codex search of 300
  files 4.5 ms; the restore of 20 sessions in 5 worktrees with each start
  taking 30 ms: `start()` 0.1 ms, all running after 243 ms, at most 3 starts
  at once, and no gap in the event loop over 5.5 ms.
- `bun run build:web`: built.
- Read only, without starting an agent: the first lines of the Codex
  session files on this machine, which gave the `source` values in
  docs/architecture.md.
- Not run: the desktop window, so quitting and starting the real app with
  real Claude Code and Codex sessions, and the reload check in
  `bun run dev:web`, were seen only through the tests of the main process
  parts, the store, and the mock engine. Windows and macOS.

Run for the command chop tests' shell (issue 221), Linux x64 (Omarchy) with
Bun 1.4.5, where `/bin/sh` is bash 5.3.20, which turns on bracketed paste
even when started as `sh`, on main at `b664d18`:

- Before: `bun test tests/terminals.test.ts` on main at `4f913bd` had 63
  passed, 1 failed,
  1 error. The tab test's chop went in as a bracketed paste and ran, so the
  message it waited for never came. Its wait of 5 seconds matched the test's
  own timeout, so it gave up only after the next test had cleared the
  output, which is why the error showed `Printed: ""`.
- The tab test, the line by line test, and the quiet prompt test now start a
  stand-in shell that prompts and runs each line it reads, and never asks
  for bracketed paste. The chop tests' wait is 4 seconds, inside the test.
- Broken on purpose, then restored: with `chopRunBytes` typing a tab, the tab
  test failed; with it always pasting, those three tests failed.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 2806 passed, 24 skipped, 0 failed, no errors.
- `bun run build:web`: built.
- Not run here: a machine where `/bin/sh` is dash. CI runs `bun test` on
  ubuntu-24.04, where it is.

Run for prompt chops (issue 175), Linux x64 with Bun 1.4.5, bash 5.2.21,
and Git 2.43.0, after rebasing on main at `6ce7d27`:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 2837 passed, 24 skipped, 0 failed (before the rebase, on
  main at `640ae42`: 2651 passed with the change, 2644 without it).
- `bun run build:web`: built.
- New tests run real pseudo terminals with pretend agents: one that never
  probes gets the prompt as one bracketed paste and then Enter once it
  asked for bracketed paste and went quiet, started with the same command
  line as without a prompt; one that probes and reports `blocked` gets
  nothing while blocked, then the prompt once it reports `idle`; one that
  is never ready, or ends first, gets nothing and its session says why; a
  prompt is refused for a shell, setup, and text a paste must not hold;
  `sendPrompt` writes at once to a running agent and refuses a shell,
  another worktree or repository, a session that is gone, multi-line text
  without bracketed paste, and an agent still waiting for its own prompt.
  `tests/chops.test.ts` runs prompt chops against a real repository's
  `.timber/chops.json`, approval included.
- Claude Code 2.1.330, by hand, through `createTerminalSessions` with the
  probe answered and the window's replies to its other queries acted out:
  in a trusted folder it probed, reported `idle` about 0.8 seconds after
  start, got a two-line prompt as one paste and Enter, and answered it in
  one turn (`working`, then `done`); in a folder it did not trust it
  reported `blocked` with "trust this folder" and the prompt stayed
  pending, unanswered. Sent to a running Claude Code with `sendPrompt`,
  the two-line prompt was also answered in one turn. Enter 0 ms and 100
  ms after the paste both submitted it whole; 100 ms is kept.
- Codex 0.169.0: not verified. Started the same way, it never probed and
  turned on bracketed paste at once, then showed its sign-in screen in
  this environment although `codex login status` says it is logged in, so
  no prompt was sent to it. This is the limit the readiness rule documents:
  for an agent that reports nothing, the app cannot tell its input from a
  first-run screen that takes Enter.
- Not run: the desktop window or the browser build by eye, so the "+" menu,
  the Send prompt dialog, and the approval dialog were not seen drawn.
  Windows and macOS were not tested.

Run for the issues board (issue 155), Linux x64 (Omarchy, Hyprland) with
Bun 1.4.5, Timber 0.1.3 installed, and Timber's main branch at `4c42ed0`
built with `bun run build` and run with Bun through a wrapper named by
`TIMBER_APP_TIMBER_PATH` (main still calls itself 0.1.3):

- New tests: `tests/issue-lists-parse.test.ts` reads records recorded from
  that build (GitHub assigned with a linked worktree, open cut off at 3, an
  empty Linear assigned list, a GitHub project iteration holding issues of
  another repository, an empty milestone, a missing milestone, a sprint not
  set up, no tracker named, Jira sign-in needed, offline, and 0.1.3's
  "unknown command") and refuses records that do not add up.
  `tests/issue-lists.test.ts` runs a stand-in Timber (arguments, standard
  input closed, a 500-issue sprint, timeout, refusals, nothing logged), the
  mock engine, and the real Timber on a temporary repository with nothing
  set up, checking that files and refs are left as they were.
  `tests/issue-board.test.tsx` covers the columns (none ever dropped), the
  words, which list and tracker show, the remembered list in the layout, and
  the board in the window: nothing read until it opens, a list not set up
  leaving the picker and coming back on Refresh, late answers kept on their
  own list, offline keeping the last list, and the unsupported message.
- The app's `listIssues` (`src/bun/issue-lists.ts`) against real trackers,
  from this repository's primary checkout: GitHub assigned found 3 with #155
  marked with its worktree (1067 ms); GitHub open found 23 (950 ms); GitHub
  sprint not configured (89 ms); Jira sprint sign-in needed, as this machine
  has no Jira site (89 ms); Linear assigned found 0 with Linear's real login
  (268 ms); Linear sprint not configured, as no team is set (94 ms). In a
  clone with `.timber.toml` naming `[github].project = "Coding-M8s/2"`: the
  current iteration "Iteration 1", 3 issues from Coding-M8s/timber (1354
  ms). With `[github].milestone = "10 Shipping"`: 4 issues (933 ms). With a
  milestone that does not exist: not found (422 ms). `git status` of the
  primary checkout was clean before and after.
- Jira, in another repository on this machine that has a Jira site and
  login set up in Timber: assigned found 8 (2032 ms), two marked with their
  worktrees, with statuses in both open and in-progress categories. With
  `[jira].project` and `[jira].sprint_jql` (`project = <key> AND sprint in
  openSprints()`) added to its local, untracked `.timber.toml` for the run
  and then restored byte for byte (checksum matched, refs unchanged): the
  sprint, a saved Jira query with no name, found 57 (1491 ms), sorted by
  `boardColumns` into Open 7, In progress 12, Done 38 in 0.19 ms; open found
  50 and truncated (1274 ms), into Open 39 and In progress 11. Those records
  hold a company's issues, so they were read and deleted, not kept as
  fixtures. A Jira board sprint (`[jira].board`) was not tried.
- Linear, with Timber's real Linear login and `[linear].team` naming a real
  team, in the clone: sprint none, as the team has no active cycle (224 ms,
  kept as `linear-sprint-none.json`); open found 4, all "Todo" (239 ms);
  assigned found 0 (235 ms). A found Linear cycle was not tried.
- In the mock engine (`vite --port 5191`) in Chrome: opening timber's
  Issues row showed the v0.3 milestone in Open and Done with #41's worktree
  pill; switching the Tracker field to Jira showed TIM Sprint 14 in three
  columns with "To Do, Selected for Dev", "In Review, In Progress", and
  "Done, Won't Do". Offline on Refresh kept the 7 cards with "offline" and
  Timber's reason as its tooltip. A sprint not set up left the picker with
  Assigned to me shown and the hint, and came back on Refresh once set up.
  The pill showed its worktree and put the board away. Picking a list saved
  it in the layout. Switching between a 3-issue list and a cached sprint,
  measured from the click to a forced layout: 140 issues 13.5 to 23.6 ms
  (three runs; a long-task observer over two switches reported none), and
  500 issues 33 and 51 ms (two runs, no long-task observer). Sorting 500
  issues into columns stays under 50 ms in `tests/issue-board.test.tsx`.
- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun test`, after rebasing on main at `0ba893c`: 2619 passed, 27
  skipped, none failed, with the installed Timber 0.1.3. With
  `TIMBER_APP_TIMBER_PATH` naming the main build: 2622 passed, 19 skipped,
  none failed.
- `bun run build:web`: built.
- Not run: the desktop window.
Run for repository groups (issue 130), on 2026-11-20, Linux x64 (Fedora 44,
sway) with Bun 1.4.2, Git 2.56.1, Timber 0.1.3, and Google Chrome 157:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 2216 passed, 18 skipped, none failed, in 65.99 seconds. Before
  the change, on the base it started from, the same machine ran 1999 tests in
  69.5 seconds.
- `bun run build:web`: built.
- `tests/repository-groups-browser.test.ts` drives the installed Chrome over
  its debugging protocol, with the app on the mock engine served by Vite: 9
  tests in about 4 seconds, 25 runs in a row with none failing, and 8 more
  together with the terminal tests. They cover
  what a test without a window cannot: the keyboard going to the name field
  and back, typing a name, the keys in a menu, and pointer drags. Each of the
  three faults found by hand (a click lost after a drag across groups, the
  keyboard lost after a menu move, a refused name field left behind) was put
  back in turn, and each made a test here fail.
- `bun run start` on a private headless display (weston 15 with Xwayland,
  input through XTest), with `XDG_CONFIG_HOME` at a temporary folder holding
  four real repositories, reading the settings file after each step. Two
  groups were made by clicking New group and typing; a repository was added
  from its menu; two were dragged onto group headers; a group was folded by a
  click, Enter, and Space; one was renamed from its menu; groups were
  reordered by a drag and by Alt+Down; Shift+F10 opened a group's menu. After
  quitting and starting again the groups, their order, their repositories,
  and the folded one were as left. Delete group then left its repositories
  in the list, loose, and forgot that it was folded, and Take out of the
  group made a repository loose. Each step was in the file as expected.
- CI on Windows (`test-windows`, which may fail without failing the run):
  1933 passed and 58 failed, the same 58 tests by name that fail on main at
  `05160e1` (1830 passed, 58 failed).
- CI on Linux ran the browser tests too, and all 9 passed there. One run of
  `check` failed once in `tests/terminals.test.ts` ("after the shell ended by
  itself, a program started with nohup goes on until the session is
  dismissed"), which this change does not touch; the other run of the same
  commit passed, and so did the failed one when run again unchanged.
- Not run: the browser tests on Windows, where they are skipped; the desktop
  app by hand on Windows, macOS, or under WSLg.
- After main moved by 49 commits (arenas, Clean up merged, port warnings, and
  the Changes comparison in the layout), the change was put on top of it again
  on 2026-11-20. The repository's menu now starts with main's "Clean up
  merged", and the section keeps main's "+" menu, arenas, and port warnings.
  `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built. `bun test` with Bun 1.4.2: 2641 passed, 23
  skipped, none failed, the nine browser tests among them. Not run again after
  this: the desktop app by hand.
- Put on top of main again on 2026-11-20, at `26f5536` (16 more commits:
  the issues board, chops, sessions after a restart, and the repository
  header's look). Each repository section now starts with main's Issues
  row, its rows take the seen statuses, and a folded group sums up only
  unseen ones. The layout keeps main's `issueLists` beside `collapsedGroups`.
  Bun 1.4.5: `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built. `bun test`: 3002 passed, 27 skipped, none
  failed, the nine browser tests among them. Not run again after this: the
  desktop app by hand.

Run for shipping Timber inside the app (issue 30), on 2026-11-21, Linux x64
(Omarchy) with Bun 1.4.5, Git 2.56.1, and Timber 0.1.4:

- `bun scripts/fetch-timber.ts`: downloaded `timber-v0.1.4-linux-x64`,
  `LICENSE`, and `THIRD_PARTY_NOTICES.txt` from the v0.1.4 release, each
  matching `timber-pin.json`, into `vendor/timber/v0.1.4/linux-x64`. The
  binary printed 0.1.4. A run with a wrong checksum fails and keeps nothing
  (`tests/fetch-timber.test.ts`, against a fake download).
- `bun run build`: a first build left the `timber` folder out, because
  Electrobun reads `electrobun.config.ts` from a folder of its own and the
  check was relative. The check now starts from the config's own folder,
  and `tests/bundled-timber-build.test.ts` reads the config from another
  folder. Built again: the packed app (`Resources/*.tar.zst`, unpacked)
  holds `Resources/app/timber/` with `timber` (mode 755), `LICENSE`, and
  `THIRD_PARTY_NOTICES.txt`, and that `timber` printed 0.1.4.
  `linux-x64-Timber-Setup.tar.gz` grew from 52 MB to 93 MB.
- `TIMBER_APP_REQUIRE_BUNDLED_TIMBER=1 electrobun build --env=dev`, as the
  release workflow builds: with the `vendor` folder moved away it failed
  with "vendor/timber/v0.1.4/linux-x64 is missing"; with it back it built,
  with `timber` in the app.
- The built app's bundled Timber, through `chooseTimber` and `checkTimber`
  with `PATH=/usr/bin:/bin` and no timber on it: ready, source `bundled`,
  0.1.4. `listWorktrees` with it listed a new temporary repository.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built. `bun test`: 3050 passed, 19 skipped, none
  failed. Again with only the pinned binary on PATH (no `~/.local/bin`), as
  CI now runs: 3050 passed, 19 skipped, none failed.
- Settings opens from the Timber notice's Choose Timber, the one dialog that
  opens without a usable Timber (`tests/app-shell.test.tsx`).
- Not run: the installed desktop app by hand (New, Open, Done, and Rebase
  through the window with no Timber installed, switching Settings, Timber,
  Executable, and About), the Windows build, and macOS, which is not built.

Run for updating the app from GitHub releases (issue 32), Linux x64 with
Bun 1.4.5 and Git 2.56.1:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 3087 passed, 19 skipped, none failed. The updater is stood in
  for (`tests/app-updates.test.ts`), the store and window run through the
  mock engine (`tests/app-update-view.test.tsx`), and the quit guard's
  `confirmWith` and the release workflow's files have their own tests.
- `bun run build`: wrote `stable-linux-x64-Timber.tar.zst` (90 MB),
  `stable-linux-x64-update.json`, and `stable-linux-x64-update-v2.json`
  beside the installer, and printed "delta patch generation disabled". The
  bundle's `Resources/version.json` has `"baseUrl":
  "https://github.com/Coding-M8s/timber-app/releases/latest/download"`.
- `curl -sIL` of a `releases/latest/download/<asset>?0123abcd` address of
  a public release (Timber's `LICENSE`): 200 after GitHub's redirect, so
  the updater's added query does not break the address.
- Not run: an installed build updating to a newer published one on Linux
  or Windows, an interrupted update, and being offline in the installed
  app. The first release that can update is the first built with the update
  address, and it needs a later published release to update to.

Run for passing a lowercase Jira or Linear key when that tracker is picked
(issue 196), Linux x64 with Bun 1.4.5, Git 2.43.0, and Timber 0.1.4:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built.
- `bun test`: 3090 passed, 19 skipped, none failed. `issueSelector` cases
  are in `tests/issue-trackers.test.ts`; the dialog's footer and request
  with `eng-42` and Jira, and `eng-7` and Linear, are in
  `tests/new-worktree-tracker.test.tsx`.
- Timber 0.1.4 in a new temporary repository, with an empty home so no
  saved settings applied: `timber new jira:eng-42` stopped with "Jira site
  settings are missing or disabled" and `timber new linear:eng-42` with
  "Linear credentials are missing", so both read as selectors; `timber new
  jira:eng` still stopped with "Invalid Jira issue selector". No worktree
  or branch was made.
- With no `default_tracker` set, the Tracker field's Default is now plain
  "Default", even with a Jira site, since Timber 0.1.4 reads every bare
  name as a branch then (`tests/issue-trackers.test.ts`,
  `tests/issue-trackers-reader.test.ts`).
- Not run: a lowercase key against a real Jira site or Linear workspace,
  and the installed desktop app by hand.

Run for Check out PR on the issues board (issue 211), Linux x64 with Bun
1.4.5, Git 2.56.1, and Timber 0.1.4 installed:

- `timber __app-issues open --tracker github --limit 100` in this
  repository: `found`, 37 issues, every one with `pullRequests: []` (none
  null). The repository had no open pull request, so no card offered Check
  out PR against the real tracker. The recorded GitHub project iteration
  fixture (`tests/fixtures/timber-app-issue-lists/sprint-iteration.json`)
  holds a real linked pull request (#139 of Coding-M8s/timber, a draft),
  and `tests/issue-lists-parse.test.ts` reads it.
- `timber __app-issues sprint --tracker jira` here: `failed`,
  `sign-in-needed`, "Jira is not set up for this repository." Jira was not
  tested against a real site; only the mock engine's Jira sample was.
  Linear was not tested and is not claimed.
- In a fresh clone of this repository in a temporary folder,
  `timber open --issue github:203 --no-setup --result-file <file>
  --no-editor --no-agent -- GH-203-show-an-agent-s-status-as-seen-once-you-visit-its-session`
  with standard input closed: exit 0, record `succeeded`, `materialized`
  true, the worktree on that branch with `issue` linked to `github:203`.
  `timber __app-issues search --tracker github -- 203` then gave issue 203
  that worktree, which is what gives a card its pill. The pull request's
  head branch named without its remote opened the remote branch.
- In the same clone, the same branch with `--issue github:131`: `failed`,
  "This worktree is already linked to github:203; nothing was changed.
  Rerun with --replace-issue to replace the link." A branch that does not
  exist (`patch-1-from-a-fork`): `failed`, "No existing branch or worktree
  matches ...". Neither asked anything. Timber 0.1.4's `open` never chooses
  a base, so there is no base question to refuse; the app runs it with
  standard input ignored and no chooser, so anything ambiguous fails with
  Timber's text.
- `tests/worktree-commands.test.ts` against the real Timber: a bare head
  branch name opens `origin/<branch>`; with a stand-in Timber, `--issue
  <selector>` comes first among the options and anything but a whole
  selector is refused before Timber runs.
- Against this pull request (#257), linked to issue 211 by "Closes
  #211", in a fresh clone of this repository with no worktree for it:
  `timber __app-issues open --tracker github --limit 100` gave issue 211
  `worktree: null` and `pullRequests` [#257, head
  `GH-211-check-out-an-issue-s-open-pull-request-from-the-board`,
  `fromFork: false`, `draft: false`]. The app's own `readIssueListRecord`,
  `githubRemoteRepository` (`Coding-M8s/timber-app`), and `checkOutChoice`
  on that record offered Check out PR on 211 only, and
  `openWorktreeArguments` built `open --issue github:211 --no-setup
  --result-file <file> --no-editor --no-agent -- <that branch>`. Running
  exactly those arguments with standard input closed: exit 0, `succeeded`,
  `materialized` true, linked to `github:211`, upstream
  `origin/GH-211-...`. Reading the list again gave 211 that worktree, so
  the card shows its pill and no Check out PR.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built. `bun test`: 3118 passed, 19 skipped, none
  failed.
- Not run: the desktop window or the browser build by eye, so the card,
  the dialog, and the Pull request tab after a check out were not seen
  drawn (the GitHub check out above ran the app's logic and the exact
  command, not the window); Jira and Linear against real trackers; Windows
  and macOS.

Run for comparing with a commit base (issue 192), Linux x64 with Bun
1.4.5, Git 2.43.0, and Timber 0.1.4:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built.
- `bun test`, after rebasing onto main: 3134 passed, 19 skipped, none
  failed. One earlier full run had `tests/worktree-pr.test.ts` stop at its
  5 second limit while running the installed Timber; it passed alone twice
  and in the next full run, and this change touches only a comment in the
  code it covers.
  `tests/timber-ls-parse.test.ts` reads a commit base by its full SHA-1
  or SHA-256 hash and refuses the list for an abbreviated, uppercase, or
  misnamed one.
- `tests/file-changes-base.test.ts`, in a real temporary repository: a
  commit made on a detached HEAD, which `git for-each-ref --contains`
  shows no branch or tag contains, compares from `git merge-base <commit>
  HEAD`, the same files and diffs as the branch's own base, and leaves
  files, index, and refs as they were. A commit HEAD descends from is its
  own branch point. A hash not in the repository, a tag object's hash,
  and a tree's hash cannot be used, each with its reason.
- `tests/saved-base.test.ts`, with the installed Timber 0.1.4:
  `timber new feat/commit --base <hash>` of a commit no branch contained
  is listed by `timber ls --json` as a commit base, shown as `Base
  <first seven characters>`, and starts the Rebase dialog's Onto as the
  full hash. Its `beforeAll` now allows four times the per-test limit,
  since four runs of Timber took about 1.7 seconds each here.
- Not run: the installed desktop app by hand, a SHA-256 repository with
  real Git, and a partial clone.

Run for showing that the Changes tab refreshes (issue 191), Linux x64 with
Bun 1.4.5 and Git 2.43:

- `bun run typecheck`: no errors.
- `bun test`: 3142 passed, 19 skipped, none failed.
  `tests/changes-tab.test.tsx` renders the bar at rest and during each kind
  of read (the tab's Refresh, the sidebar's Refresh, a reported change, a
  read of the changes, and a switch of "Compare with"), checks the pure
  refresh span for a first read, a refresh, and a switch mid-refresh, and
  checks the reduced-motion rules in `styles.css`.
- `bun run build:web`: built.
- Not yet looked at in a window or with a screen reader: the 300 ms hold runs
  in an effect, which the markup tests do not run.

Run for setting the base from the Changes tab (issue 190), Linux x64 with
Bun 1.4.5, Git 2.43, and Timber 0.1.4:

- `bun install --frozen-lockfile`, then `bun run typecheck` and `bun run
  typecheck:desktop`: no errors. `bun run build:web`: built.
- `bun test`: 3192 passed, 19 skipped, 0 failed.
- `tests/fixtures/timber-base` was recorded from `timber base --set
  --result-file` in temporary repositories: set from none, over another
  base, over stale metadata, and to a commit; refused for a missing local
  branch, the worktree's own branch, and malformed metadata; and failed for
  a remote given by a relative URL that could not be checked.
  `tests/timber-base-parse.test.ts` maps each one.
- `tests/worktree-set-base.test.ts`, with the installed Timber: a base is
  saved, changed, set to a commit, and replaces stale metadata, each read
  back by the list; the worktree's files, its index as Git lists it, and
  the refs are unchanged after a set; a refusal leaves those and the saved
  metadata as they were; malformed metadata is refused and kept.
- Timber was also asked by hand: it reads a plain name such as `main` as
  a remote branch and saves `origin/main`, refuses one no remote has with
  "Remote base is missing or ambiguous; use --set <remote/branch>.", and
  refuses `refs/heads/main` for the primary checkout on `main` as the
  worktree's own branch.
- Not run: the installed desktop app by hand, and a remote base checked
  over a real network.

Run for the chops panel (issue 250), Linux x64 with Bun 1.4.5, Git 2.43,
and headless Google Chrome over the mock engine:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 3231 passed, 19 skipped, 0 failed, after a rebase onto main. The
  layout and the `useChops` preference round-trip through the settings
  file in the main process (`tests/saved-layout.test.ts`,
  `tests/preferences.test.ts`), the store over the mock engine remembers
  them across a new store (`tests/chops-panel.test.tsx`), and
  `tests/chops-panel-browser.test.ts` drives the button, Ctrl+Shift+K,
  Close, focus return, the edge's keys, a dialog blocking the key, and the
  "Use chops" switch in Settings in Chrome. With it off, the palette,
  "Insert chop", and `runChop` offer and run no chop
  (`tests/chop-run.test.tsx`).
- `bun run build:web`: built.
- Not run: the desktop window on any platform, a real terminal session
  pressing Ctrl+Shift+K (the terminal's key handler uses the same tested
  `takesChopsPanelKey`), a pointer drag of the panel's edge, and whether
  any desktop on Linux, macOS, or Windows takes Ctrl+Shift+K or
  Cmd+Shift+K before the app. The shortcut was chosen by analysis.

Run for running a chop from the chops panel (issue 251), Linux x64 with
Bun 1.4.5, Git 2.43, and headless Google Chrome over the mock engine:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 3287 passed, 19 skipped, 0 failed, after a rebase onto main. `tests/chops-panel.test.tsx`
  covers the list (counts, rows with source and text, the tabs' keys), the
  filter (names and text, the no-match words), and the run target (the
  footer for commands, for a prompt with no agent, one, or several
  running, and with no agent saved), the shared `chopBlockedReason` with
  the palette, Run disabled with the reason and still focusable with no
  worktree selected, and, over the mock engine, a run through `runChopIn`:
  a personal command opens a terminal in the selected worktree, a
  `.timber/chops.json` chop asks first, Run puts the issues board away,
  Copy leaves the view, a prompt goes to the only agent running after it
  is approved, and nothing runs with "Use chops" off.
  `tests/chops-panel-browser.test.ts` clicks Run in Chrome, types in the
  filter, moves the tabs by keyboard, checks the keyboard stays in the
  panel after Run, that a repository chop asks before its first run, and
  that a click on a blocked Run starts nothing and opens nothing.
- `bun run build:web`: built.
- Not run: the desktop window on any platform, and a real shell or agent
  getting a chop from the panel (the path is the palette's, tested over
  the mock engine and, for the main process, by its own tests).

Run for making, changing, and deleting chops in the panel (issue 252),
Linux x64 with Bun 1.4.5, Git 2.43, and headless Google Chrome over the
mock engine:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun test`: 3408 passed, 19 skipped, 0 failed, after a rebase onto main.
  `tests/chops-panel-edit.test.tsx` covers the rules the panel saves
  under (`chopsWithSaved`, `chopsWithout`): a new chop at the end, an
  edit kept in its place, a rename, a move to every repository, names
  unique ignoring case within a group and allowed across groups, the
  text and description limits, control characters, bidirectional
  overrides and lone carriage returns, the chop limit, and an edit of a
  chop gone from the settings. A `.timber/chops.json` chop is never a
  target and its menu has only View. Over the mock engine, a chop made,
  changed, and deleted is the list Settings, Chops draws, and the file's
  chops stay listed. Against real temporary repositories, a personal chop
  that overrides the file's chop, changed and deleted through the main
  process's preferences, leaves the file's bytes, its time, and the
  repository's files unchanged, and a chop saved for a repository with
  no file creates no `.timber` folder.
  `tests/chops-panel-browser.test.ts` drives in Chrome: New chop and a
  double Enter that saves once, a half typed form kept across hiding and
  showing the panel, Escape, a double click that edits in place with
  Settings showing the change, Shift+F10 and the actions button opening
  a row's menu, Delete asking first with Cancel on the keyboard, a file
  chop's View with no field to change, Escape giving the keyboard back
  to the row, a file chop asked for while a form is open leaving the form
  as typed, a failed save keeping the form with the reason, and Cancel on
  a delete asked from the edit form going back to the form.
- Not run: the desktop window on any platform, a right click with a real
  pointer (the browser tests open the menu by key and by its button), and
  the WebKitGTK webview.

Run for Pull from a worktree's row (issue 260), Linux x64 with Bun 1.4.5,
Git 2.56.1, and headless Chromium 158 over the mock engine:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun test`: 3354 passed, 19 skipped, 0 failed, after a rebase onto main.
- `tests/sync-actions.test.ts`, against real temporary repositories with a
  local bare remote: a fast-forward that includes a commit pushed after the
  last background fetch, with no merge commit; a remote that cannot be
  reached (its URL set to a missing local path) still fast-forwards to the
  last fetched commit and reports the fetch failure; a diverged branch is
  refused with Git's message and its commit, status, and merge count
  unchanged; local changes in the way are refused with the modified and
  untracked files, the status, and the stash as they were, also with
  `merge.autostash` set (that test fails without `--no-autostash`); a
  changed upstream, an unlisted worktree, and an incomplete request run
  nothing, not even the fetch.
- `tests/fetcher.test.ts`: a sync action's fetch waits for a running fetch
  and the next one waits for it, runs in the worktree's folder, marks a
  force-push it brings in against real repositories, and puts a failure on
  the repository's fetch state without counting a success.
- `tests/sync-action-browser.test.ts` in Chromium: the control is beside
  the row's button, not inside it; the dialog shows both commands; after
  the pull the control goes, the toast says so, and the keyboard is on the
  row; a failed fetch gives a problem toast with Git's words; a diverged
  refusal stays in the dialog and points to Rebase; Shift+F10 on the row
  opens its menu with Pull first, and Enter opens the dialog.
- Not run: the desktop window on any platform, a real network or sign-in
  failure (the unreachable remote was a missing local path), and a pull
  over SSH or HTTPS.

Run for showing review notes in a panel beside the diff (issue 228), Linux
x64 with Bun 1.4.5 and Git 2.43:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors. `bun run
  build:web`: built.
- `bun test`: 3396 passed, 19 skipped, 0 failed, after a rebase onto main.
  `tests/review-notes.test.tsx` renders the panel after the diff and out of
  the file list's column, with its count, Discard, and Send review; each
  reference with its label (", outdated" when it is), folder, name and
  lines, "removed line" or "removed lines", and its first line ("empty
  line" when blank); the chosen reference with `aria-current`, and its
  lines marked in the diff until the mark is cleared; the Review button
  with `aria-expanded`, `aria-controls`, and the count; and no panel or
  button without notes. The store tests cover the chosen note kept until
  another is chosen or it goes, the outdated message only when none of the
  old lines are left, and a note on its way into view let go when another
  file, comparison, or worktree is chosen first. `tests/review.test.ts`
  covers `noteSpan`, `quotedParts`, and `noteLinesShown`.
  `tests/review-panel-browser.test.ts` in Chromium, at the harness's
  1300 by 900, which is too narrow for the panel beside the diff: the panel
  is hidden and the Review button names the count; the button opens the
  panel over the diff with the keyboard on Close; Escape and Close each
  close it and give the keyboard back to the button; choosing a reference
  closes it, shows the file, marks the line, and the mark goes after a
  moment; deleting a note gives the keyboard to the next reference, and the
  last one going takes the panel and its button and gives the keyboard to
  the diff.
- `bun run dev:web` in headless Chrome 151, driven with puppeteer-core on
  the sample data, nine notes on four files:
  - 1440 by 900: the panel is 300px at the right of the diff. Scrolling its
    list leaves the diff's scroll and the file list where they were.
    Choosing a reference showed its file, marked its 3 lines, focused its
    note, and the marks went after 1.5 seconds while the reference stayed
    chosen. Delete gave the keyboard to the next reference, Cancel in Edit
    to the note's reference, Keep to Discard, and Discard of the last
    notes to the diff.
  - 1100 by 760: the panel is hidden and the Review button shows. It opened
    the panel over the diff with the keyboard on Close; Escape closed it
    and gave the keyboard back to the button; choosing a reference closed
    it and showed the lines.
  - 620 by 760, the stacked layout: the panel opens over the diff, 300px.
  - No page errors, and the page never scrolled sideways at any size.
- Not yet checked: the desktop window by eye, and a screen reader.

Run for starting a review note from a `+` in the diff's gutter (issue 229),
Linux x64 with Bun 1.4.5, Git 2.43, and Google Chrome 151:

- `bun install --frozen-lockfile`, then `bun test` before the change: 3424
  passed, 19 skipped, 0 failed.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 3447 passed, 19 skipped, 0 failed. This includes
  `tests/review-drag.test.ts` (the row under the pointer, where a dragged
  range ends and why, and its label) and a markup test that each line that
  takes a note has an `aria-hidden` `+` in its numbers button, with the
  button's name unchanged, and that Git's note and the hunk's header have
  neither.
- `tests/review-gutter-browser.test.ts` in headless Chrome, 12 passed, over
  a file with a 42-line hunk and a second hunk ending in Git's note:
  hovering lights the row and shows its `+`, and Git's note shows neither;
  a click on `+` starts a one-line note, in Base and in Uncommitted; a drag
  over three lines shows "Lines 3-5" beside the pointer and the bar on
  three rows, and letting go opens "Note on 3 lines, ending at line 5"
  with no text selected, in Base and in Uncommitted; a drag stops at 30
  lines ("Lines 2-31 (30 lines at most)") and at the hunk's edge, down
  into the next hunk and up past the header; a drag back to its line
  starts a one-line note, and no label shows before the range reaches
  another line; an upward drag opens the field under the bottom line and
  keeps the text typed; Escape lets go of a drag and starts nothing, also
  when the pointer is then let go on the line pressed, and the note being
  written keeps its text; Enter, the arrows, and Shift+Enter still start
  notes and ranges, in both comparisons, and the `+` shows on the focused
  numbers. The Escape test fails with the click after Escape let through.
- Screenshots of the hover, drag, and let-go states in headless Chrome with
  Timber Dark matched the approved mock.
- Not yet checked: the desktop window by eye, which draws with WebKitGTK,
  not Chrome; whether the `+` hides the first digit of 3 and 4 digit old
  line numbers there; and a screen reader.

Run for the File tab's editor (issue 238), Linux x64 with Bun 1.4.5 and
Google Chrome 151 (headless):

- A plain text box was tried first. In headless Chrome, with the rest of the
  window hidden, a keystroke in a text box took about 3.6 ms at 100 lines,
  9.6 ms at 1,000, 47 ms at 3,000, and 451 ms at 10,000 lines, so it could
  not meet "typing stays smooth in a 10,000 line file". The editor moved to
  CodeMirror 6.
- `bun run dev:web` in headless Chrome, driven over the DevTools protocol,
  with `src/long.ts` (10,000 lines, 607,788 characters) in Edit: 100
  keystrokes in the middle took about 7 ms each, the protocol's round trip
  included. Ctrl+Z, Ctrl+Shift+Z, Tab, Enter, Ctrl+F with Enter to the
  match and Escape back to the text, the history after Workspace and back,
  Ctrl+S, and Ctrl+Shift+P for the palette all worked.
- `bun test tests/text-editor-browser.test.ts`: 10 passed: the same steps
  as a test, typing held under 50 ms a keystroke, and Ctrl+S and Ctrl+F
  from the search field, the first edit after a save reaching the store at
  once, a bar left open coming back without the keyboard, and
  Ctrl+Shift+K deleting no line.
- `bun test`, run twice: 3,445 passed, 19 skipped, 0 failed each time;
  after rebasing on main, 3,475 passed, 19 skipped, 0 failed.
  `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run build:web`: built.
- Not yet checked: the desktop window (WebKitGTK, WKWebView, WebView2) by
  hand, typing with an input method, and a screen reader.

Run for the review of the File tab's editor (issue 238: code files open
straight in the editor, coloring by language, brackets, and Ctrl+/), Linux
x64 with Bun 1.4.5 and Google Chrome 151 (headless):

- `bun test tests/text-editor-browser.test.ts`: 14 passed. `src/long.ts`
  (10,000 lines) opens straight in the editor with no switch, colored as
  TypeScript, keywords in the theme's magenta and strings in its green;
  saving Nord, then a custom theme with magenta `#ff0000`, recolored the
  open file. 100 keystrokes in the middle of the colored file took about
  14 ms each, the protocol's round trip included (7 ms before coloring).
  The matching bracket was marked, `(` and `"` closed themselves, and
  Ctrl+/ put a `//` comment on the line and took it away. Read again
  after the file changed on disk showed the new text, and a save wrote
  only that plus the typing.
- `bun test tests/editor-language.test.ts`: TypeScript, JavaScript, JSON,
  Markdown, CSS, HTML, Python, Rust, Go, shell, YAML, and TOML each picked
  and colored; loading Rust's parser loaded no other language's; an
  unknown kind and a file over 15,000 lines stay plain with the reason.
- Screenshots of a `.tsx` file in Timber Dark, Timber Light, and Gruvbox
  Dark, looked at by eye.
- `bun test`: 3,486 passed, 19 skipped, 0 failed; after rebasing on main,
  3,622 passed, 19 skipped, 0 failed. `bun run typecheck` and
  `bun run typecheck:desktop`: no errors. `bun run build:web`: built, each
  language in its own chunk.
- Not yet checked: the desktop window by hand.

Run for keeping hand-set keys inside a table a settings group saves (issue
275), Linux x64 with Bun 1.4.5, Git 2.43, and Timber 0.1.4:

- `bun install --frozen-lockfile`, then `bun test` before the change: 3447
  passed, 19 skipped, 0 failed.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 3450 passed, 19 skipped, 0 failed. The two new tests in
  `tests/timber-settings.test.tsx` and the new one in
  `tests/setup-wizard.test.ts` failed with the old `valuesWith` and pass
  with the new one. After rebasing onto main: 3457 passed, 19 skipped, 0
  failed, and both typechecks without errors.
- Against the real Timber 0.1.4, in a temporary repository with an
  untracked `.timber.toml` and a temporary `HOME`: a script read the
  repository scope with `timber __app-config read`, set the default tracker
  to Jira through `draftsOf` and `valuesWith("tracking", ...)`, and saved
  with `timber __app-config apply`, as Settings does.
  - With the old code, the saved `[jira]` lost `board = 123` and
    `project = "TIM"`.
  - With the change, `[jira]` kept `board` and `project`, `[agent]` kept
    `resolve_handoff` and `resolve_instructions`, and `default_tracker`
    became `"jira"`. A second file with `sprint_jql` kept it too.
- Not yet checked: the same save through the desktop window, and the setup
  wizard against the real Timber (it saves through the same `valuesWith`).

Run for the file explorer in the side panel (issue 239), Linux x64 with
Bun 1.4.4, Git 2.56, and headless Google Chrome over the mock engine:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test`: 3497 passed, 19 skipped, 0 failed, after a rebase onto main.
  `tests/worktree-folders.test.ts` lists folders of a real temporary
  repository with a linked worktree: folders first, `.git` left out,
  ignored entries hidden or marked, a tracked file never ignored, an
  ignored folder opened, links listed and never followed, a submodule asked
  what it ignores, and paths outside, missing, a file, and unlisted
  worktrees refused. Every listing, ignored entries shown and hidden,
  leaves files, refs, worktrees, status, and both index files as they were.
  A real watch hears an untracked and an ignored file made and removed, and
  stops for a folder no longer asked for. `tests/files-panel.test.tsx`
  covers the store over the mock engine (the two views, chops off, reading
  and watching, changes, ignored entries, stale answers), and
  `tests/files-panel-browser.test.ts` drives the Files button,
  Ctrl+Shift+E, the switch, Ignored, clicks, and the tree's keys in Chrome.
- Not run: the desktop window on any platform, a real terminal session
  pressing Ctrl+Shift+E (the terminal's key handler uses the same tested
  `takesFilesPanelKey`), and whether any desktop takes Ctrl+Shift+E or
  Cmd+Shift+E before the app; some Linux input methods, such as IBus, use
  Ctrl+Shift+E for emoji. The shortcut was chosen by analysis.

Run for Push from a worktree's row (issue 261), Linux x64 with Bun 1.4.5,
Git 2.56.1, Timber 0.1.4 on the PATH, and headless Chromium over the mock
engine:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun test`: 3541 passed, 19 skipped, 0 failed, after a rebase onto main.
- By hand, `timber publish --result-file <file> -- <worktree>` in a
  temporary repository with a local bare remote wrote records with
  `publish.result` `published` and then `up-to-date` (outcome succeeded,
  exit 0), `refused` when another clone had pushed first (outcome failed,
  exit 1, "has moved on ... Nothing was pushed and no local ref changed"),
  and `failed` with the remote URL set to an HTTPS host that does not
  resolve (outcome failed, exit 1, "Git push to origin/main failed"). `tests/timber-publish.test.ts` reads
  records of those shapes, plus a missing file, a record for another
  worktree, and a publish object that is missing, unknown, or does not go
  with the outcome.
- `tests/sync-actions.test.ts`, with the real Timber against real temporary
  repositories and a local bare remote: an ahead branch is pushed, the
  remote's branch is the worktree's commit, the list reads the branch as
  level with no fetch, the worktree's files are as they were, and the
  remote's `main` did not move; a remote branch that moved on is refused
  with Timber's words, and every ref of the clone and the remote is
  unchanged; a remote that cannot be reached (its URL set to a missing
  local path) fails with Timber's words and Git's in the details, and no
  ref changed; a Timber that is not ready and a changed upstream run
  nothing.
- `tests/fetcher.test.ts`: a push waits for the fetch that runs, and the
  next fetch waits for the push; a repository not in the list runs no push.
- `tests/sync-action-ui.test.tsx`: the Push control replaces the ahead
  marker; it and the menu entry are not offered for a behind, diverged,
  level, force-pushed, gone, unpublished, or detached branch, nor while
  Timber removes the worktree; the dialog shows the `timber publish`
  command; through the store and the mock engine, a push leaves the row
  level with no refresh, and a refusal, an offline or sign-in failure, and
  a missing result leave the counts as they were.
- `tests/sync-action-browser.test.ts` in Chromium: the Push control on
  `feat/github-issue-lookup` shows the `timber publish` command, and after
  the push the control goes, the toast says so, and the keyboard is on the
  row; a moved-on refusal and an offline failure stay in the dialog with
  Timber's words and the control stays; Shift+F10 on the row opens its
  menu with Push first, and Enter opens the dialog. On a row that is not
  selected, the point where the control is drawn is still the control once
  the pointer is there. That test fails with the layout from issue 260, in
  which the control moved left as the row's other controls showed and the
  open-in-editor button took its place; now the control stays put on rows
  with other controls, for Pull too.
- `tests/sidebar-row-width-browser.test.ts`: every sample row still fits
  with the two new Push controls, since only the first line keeps the
  extra room.
- `tests/palette.test.ts`: Push is listed for the ahead worktree with the
  Timber command in its hint, and Pull only for the behind one.
- Not run: the desktop window on any platform, a push over SSH or to a
  real HTTPS host, and a real sign-in failure (the app's push tests used a
  missing local path as the unreachable remote).

Run for favorites and ordering in the chops panel (issue 253), Linux x64
with Bun 1.4.5, Git 2.43.0, and headless Google Chrome 151 over the mock
engine:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun test`: 3593 passed, 19 skipped, 0 failed, after a rebase onto main.
  The run before it had one failure, a timeout in
  `tests/worktree-pr.test.ts` while the installed Timber listed worktrees
  under load; that file passed alone (9 passed) and in the full rerun.
  `tests/chop-order.test.tsx` covers the order logic: favorites first,
  then the rest, then chops neither list names, in listed order; a move
  before a chop or to the end of a part; a drop into Favorites that pins
  and out of them that unpins; the star's place at the end of Favorites
  and the top of the rest; names not listed kept after the listed ones,
  and dropped first at the limit; Alt+Up and Alt+Down taking the place of
  the row shown next to it, with the other tab's chops and rows hidden by
  the filter left in place, never crossing between the parts, and
  stopping at the ends; the words the live region says; the drop place
  for a pointer position; reading a change whole or not at all, and
  salvaging a hand-edited file; and renames for one repository or every
  repository, two chops swapping names, a rename onto a deleted chop's
  name, a chop for every repository hidden by one for a repository under
  its old or new name, and the renames Settings, Chops finds by row among
  moved, added, and removed rows; the oldest repository's order dropped
  past 200; handles and stars off with the reason while the saved settings
  cannot be read; a renamed chop keeping its place until the list is read
  again; a chop for a repository deleted in the same save not holding back
  a rename to its name; no empty "Other chops" heading; and how fast the
  list scrolls for a drag at each distance from its edges. Over the mock engine, quick moves add up before their saves
  answer, a failed save shows the saved order again, and the panel draws
  Favorites first with a pressed star and a handle on each row. Against a
  real temporary repository, a `.timber/chops.json` chop starred through
  the main process's preferences is read back by a new settings holder,
  as at a restart, for that repository only, and the file's bytes, its
  time, and the repository's files are unchanged.
  `tests/chops-panel-browser.test.ts` drives in Chrome: Alt+Up on a
  handle and Alt+Down on a Run button move the chop, keep the keyboard on
  that control, say the new place, and save; Alt+Up at the top says the
  chop is already first; the star pins a file chop to the top with the
  keyboard on the star; dragging a handle onto the Favorites drop zone
  pins the chop; dragging reorders within Favorites and drops a chop out
  of them; Escape puts a drag away; a press let go beside the handle
  leaves no drag behind for a later hover or a later press elsewhere; a
  rename whose save fails leaves the rows where they were; the last of 32
  chops dragged to the top of the list scrolls it to its top and lands
  first; the same words
  said twice
  change the live region; a starred chop renamed in the panel's form
  keeps its place and star with no frame where it jumps; and a chop
  renamed in Settings, Chops keeps its place in the panel.
- Not run: the desktop window on any platform, the WebKitGTK webview, and
  a screen reader.

Run for the Current sprint and Assigned to me toggles on the issues board
(issue 278), Linux x64 with Bun 1.4.5, Git 2.43.0, and Timber 0.1.4 on the
PATH:

- `timber __app-issues sprint --assigned --tracker github` with Timber
  0.1.4: exit 1, nothing on standard output, and `error: unknown option
  '--assigned'` on standard error, kept as
  `tests/fixtures/timber-app-issue-lists/unknown-option-0.1.4.stderr`.
  The option is on Timber's main branch (Coding-M8s/timber#221) and in no
  release yet; the records `sprint --assigned` prints were not run here,
  so their reading is tested against the contract's shape.
- `bun run typecheck`: no errors.
- `bun run build:web`: built.
- `bun run test`: 3694 pass, 19 skip, 0 fail, after rebasing on main. New and changed tests
  cover the four combinations of the toggles and back, the arguments of
  `sprint --assigned`, a `my-sprint` record refused when an issue is not
  marked as mine, telling a Timber without `--assigned` apart from one
  without `__app-issues` and from a crash, the join of the sprint and the
  assigned list by address (exact when every issue says whose it is, and
  partial otherwise, with the sprint's `not-configured` the only one
  passed through), a stand-in Timber answering by its arguments that is
  run once with `--assigned` and three times without it, the real Timber
  0.1.4 saying not configured for both toggles on in a repository with no
  sprint, the sprint lists hidden together by the newer answer and
  asked about once on Refresh, toggles blocked by a list not set up with
  their tooltip and hint, the summary, empty, and partial words, Done only
  with Current sprint on, a remembered list shown as the matching toggles,
  a toggle turned to a list not set up coming back to the list shown
  before, both toggles remembered coming back with a fresh read once the
  sprint is set up, both toggles kept across a tracker switch, and Start
  work on cards of all four lists. A review run of the whole suite once
  hit a 30 second timeout in `tests/arenas.test.ts` (real Timber, not
  touched here), which passed alone.
- Not run: the desktop window on any platform, a browser over the mock
  engine, a screen reader, and a live Jira, GitHub iteration, or Linear
  sprint.

Run for repository header rows apart from worktree rows, with Fetch now and
More always shown (issue 293), on Linux x64 with Bun 1.4.5, Git 2.43.0, and
Google Chrome:

- `bun run typecheck`: no errors.
- `bun run build:web`: built.
- `bun run test`, after rebasing onto main: 3709 passed, 19 skipped, 0 failed.
- `tests/sidebar-look.test.ts` reads the stylesheet: the header row
  (`.group-head`) has the `--fill-field` tint while a worktree row is
  transparent on the sidebar; in every built-in theme the tint differs
  from the sidebar, is quieter than a selected row, and keeps the text
  colors at 4.5:1 and the meaning colors at 3:1 on it; the header and its
  controls still change under the pointer, where the header's faint words
  take the secondary color, 4.5:1 or more on the deeper tint in every
  built-in theme (the faint color fell to 4.10:1 in Timber Light there); nothing clips the row; no rule
  naming Fetch now or either More sets `opacity: 0` or hides it; and Fetch
  now's disabled color and pulse are unchanged. Solarized Light's faint
  text was 4.43:1 on the tint, so it is a step darker (`#52646b` from
  `#55676e`), 4.63:1. `tests/theme.test.ts`: the contrast check now also
  measures text and meaning colors on `fillField`, so a custom theme hears
  when its header text is too faint, and every built-in theme passes.
- `tests/repository-header-look-browser.test.ts` in Chrome, in Timber Dark
  and Timber Light: the header row's computed background differs from a
  worktree row's and the sidebar's; Fetch now and More have opacity 1 with
  the pointer away and nothing focused; the header's background changes
  under the pointer; and a new group's More has opacity 1 the same way.
  Both test files failed against the stylesheet from before the change.
- Seen by eye in screenshots of the browser test page in Timber Dark,
  Timber Light, Solarized Light, and Gruvbox Dark: each repository's header
  is a tinted row with its controls in view.
- Not run: the desktop window on any platform.

Run for a sound for each chop (issue 254), Linux x64 with Bun 1.4.5:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun run test`, after rebasing onto main: 3765 pass, 19 skip, 0 fail. One
  earlier run, under load,
  failed the editor's typing-speed browser test and hit the 30 second
  timeout in `tests/arenas.test.ts` (real Timber); neither is touched here,
  and both passed when run alone. New and changed tests cover
  a personal chop's sound written only when set, read back, a missing or
  null sound read as none, an unreadable one refused on save and the chime
  on salvage; a `sound` key in `.timber/chops.json` passed over and left
  out of the approval digest; merging, with a file chop's sound found by
  name ignoring case and one taken over keeping its own; `fileChopSounds`
  set, changed, taken away by None, round-tripped, refused whole, salvaged,
  and kept within its limits by dropping the oldest; the main process's
  `runChop` playing the sound once a command or an agent opened or a
  prompt was sent, and nothing for a chop without one, while it asks for
  approval, when it fails to start, with Play each chop's sound off, or when
  the sounds cannot be read (the chop still runs); two chops in a row
  through the real player with a pretend spawn, the second sound skipped as
  busy and the first stopped at 4 seconds; the mock engine playing a
  personal and a `.timber` chop's sound and staying silent with the switch
  off; the form's Sound field and the file chop view's, the panel row's
  sound name and tooltip, Settings, Chops keeping sounds through a save,
  the new switch saving on its own, and a `__proto__` repository key read
  as an entry. In a real browser over the mock engine, a `.timber` chop's
  View has its one Sound field, and picking a sound there saves it at once
  in `fileChopSounds`, None takes it away, and the row shows the sound
  after Close.
- Not run: the desktop window on any platform, hearing a sound played from
  a real chop, and a screen reader.

Run for the sprint source and tracker scope in Settings, Issue tracking
(issue 276), Linux x64 with Bun 1.4.5, Git 2.43.0, and Timber 0.1.4 on the
PATH:

- `bun test tests/timber-config.test.ts` with the real Timber 0.1.4: a
  draft from the app's tracking fields with board 12, project `tim`,
  GitHub project `octo/2` and milestone `v0.3`, and Linear team `eng` was
  saved, and read back with `project = "TIM"` and `team = "ENG"`; the
  fields read back left nothing to save. A board typed as `twelve` was
  refused as `jira.board is invalid`, a board with sprint JQL as
  `jira.sprint_jql is invalid`, and the team `engineering` as `linear.team
  is invalid`, and the file was unchanged after each. Switching to JQL
  replaced the board, and clearing the GitHub and Linear fields removed
  both tables.
- `tests/issue-tracking-link-browser.test.ts` in Chrome: a Linear board
  with no team showed Current sprint disabled and "Open Issue tracking
  settings"; clicking it opened Settings at Repository on that repository,
  with focus on the Issue tracking heading; typing `eng` in Team and
  saving showed "Saved" and `ENG`; on closing Settings, Current sprint was
  enabled and the link gone. All against the mock engine.
- `bun run typecheck`: no errors.
- `bun run build:web`: built.
- `bun run test`: 3752 pass, 19 skip, 0 fail, after rebasing on main.
  Two earlier runs before the rebase each had two or three failures in
  tests unrelated to this change (a real-Timber arena test and a
  worktree test at their 30 second limit, the editor's 10,000-line typing
  test, an editor launch test); each of those files passed when run on
  its own.
- Not run: the desktop window on any platform, and a real Jira board,
  GitHub project or milestone, or Linear team: the sprint list after a
  save is tested on the mock's lists, which follow the mock's settings.

Run for the file and folder icons in the Files panel (issue 287), Linux x64
with Bun 1.4.5 and Git 2.56.1:

- `bun test tests/file-icons.test.ts`: 16 pass. Exact names win over
  extensions (`package.json`, `Dockerfile`, `Makefile`, `LICENSE`), longer
  extensions over shorter (`store.test.ts`, `engine.d.ts`), dotfiles,
  any letter case (`README.md`, `STORE.TS`, `PKGBUILD`), named folders
  open and closed, the generic icons for anything else, and the light
  drawings on a light theme only. Every icon the lookup can give has a
  file in the package, and every named folder's open icon is the closed
  one's plus `-open`, as the manifest lists it.
- `bun test tests/files-panel.test.tsx`: each entry row draws one icon
  before its name, `aria-hidden`, with an empty `alt` and not draggable.
- `bun test tests/files-panel-browser.test.ts` in Chrome against the mock
  engine: 6 pass. Every icon that showed loaded and drew, from
  `/assets/material-icons/` on the page's own origin; after opening `docs`
  more than 3 and fewer than 20 icon files had loaded (the test's bounds;
  the exact count was not recorded), of the 1175 built; the `docs`
  icon opened with the folder, and saving Timber Light switched `bun.lock`
  to `bun_light.svg` and Timber Dark back.
- `bun run build:web`: built. `dist/assets/material-icons/` holds 1175
  SVG files, 857 kB, none inlined. The interface's main chunk went from
  1,408.54 kB (433.08 kB gzip) to 1,634.93 kB (468.34 kB gzip) for the
  name tables.
- `bun run typecheck`: no errors.
- `bun run test`: 3799 pass, 19 skip, 0 fail.
- Not run: the desktop window on any platform, so the icons have not been
  seen over `views://`, at other zoom levels, or in the built-in themes by
  eye; and a screen reader.

Run for the workspace header's action bar and its Primary checkout label
(issue 245), Linux x64 with Bun 1.4.5 and Git 2.56.1:

- `bun test tests/workspace-actions.test.ts`: Rebase and Done in the More
  menu with today's tooltips; Done off for a primary checkout with "The
  primary checkout is never removed."; Rebase off for a missing folder;
  both off while Timber removes the worktree; each enabled entry opens its
  dialog and a disabled one opens nothing; Down and Up open the menu on
  its first and last entries.
- `tests/workspace-actions-browser.test.ts` in Chrome over the mock
  engine: the primary checkout showed its quiet label; Tab went from Open
  in editor to More; Enter opened the menu on "Rebase…", Down reached
  "Done…", disabled with its reason, and Enter on it left the menu open
  and no dialog; Escape gave the keyboard back to More; Up opened on
  "Done…" and Space on "Rebase…"; Rebase from the menu opened its dialog
  with the `timber rebase` command, and Escape gave the keyboard back to
  More; clicking the pull request's number opened
  `https://github.com/example/timber/pull/42`, and no Open pull request
  button showed.
- Screenshots of the test page at 1280 and 820 pixels wide: the name, the
  label, and the action bar on one line, the menu kept inside the window,
  and at 820 the details wrapping under it.
- `bun run typecheck`: no errors.
- `bun run build:web`: built.
- `bun run test`: 3812 pass, 19 skip, 0 fail, after rebasing on main.
- Not run: the desktop window on any platform, and a screen reader.

Run for searching and running a chop from the keyboard, and changing both
chop shortcuts in Settings, Chops (issue 255), Linux x64 with Bun 1.4.5:

- `bun test tests/shortcuts.test.ts`: the chord grammar (Ctrl+Shift or
  Cmd+Shift and a letter, never Alt, a digit, or a key let go), the
  defaults K and T, each key the app or its text editor keeps refused with
  what it does, the other chop shortcut's key refused, and the preference
  read, refused, salvaged, and written. One test checks that every letter
  in the kept table is taken by the app's own key handler or bound by
  CodeMirror's default, history, or search keys as the editor uses them,
  and the other way round, so the table cannot drift.
- `bun test tests/run-chop.test.tsx`: the ranking (name, letters in the
  name, text anywhere, letters in the first line; then the last chop,
  favorites, the score, the panel's order), the kind filter and Tab, the
  keys (Enter, Ctrl+Enter and Cmd+Enter, nothing while composing or for a
  held key's repeats), the
  shortcut taken only with chops on and no other dialog open, keys set in
  Settings followed by the search, the panel, and the Chops button's
  tooltip, a clashing save refused, the list's states, and runs over the
  mock engine: a command through the panel's path, an edited command
  typed as edited with the chop unchanged, an edited prompt sent or copied
  as edited, the agent picker showing the edited prompt it sends, and an
  edited `.timber/chops.json` chop asking for the file's
  own text first, showing the edited text, then running it.
- `bun test tests/chops.test.ts`: in the main process, edited text typed
  or sent in place of the chop's, the approval still of the file's text,
  and blank, too long, or non-text edits refused.
- `tests/run-chop-browser.test.ts` in Chrome over the mock engine:
  Ctrl+Shift+T opened the search with the panel hidden from a repository
  header, took the keyboard, and closed again with focus back on the
  header; typing, Tab, and Shift+Tab narrowed the list; Enter started the
  chop in the selected worktree; Ctrl+Enter showed the text to edit,
  Escape went back to the list and a second Escape closed it, and Enter
  on an edited text started it with the saved chop unchanged; in Settings,
  Chops, pressing Ctrl+Shift+P and then Ctrl+Shift+K in "Search and run a
  chop" was refused with each reason and the field kept Ctrl+Shift+T,
  Ctrl+Shift+Y was taken and saved, and Ctrl+Shift+Y then opened the
  search; with "Use chops" off the key opened nothing.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun run test`: 3880 pass, 19 skip, 0 fail, after rebasing on main. Earlier full runs had one
  to four failures in tests outside this change (a terminal output test,
  the editor's 10,000-line typing test, and real-Timber worktree and arena
  tests at their 30 second limit); each of those files passed when run on
  its own.
- Not run: the desktop window on any platform, and Ctrl+Shift+T or
  Cmd+Shift+T against any desktop's own keys. The key was chosen by
  analysis.

Run for Changes in the side panel and each file's diff in its own tab
(issue 300), Linux x64 with Bun 1.4.5, Git 2.56.1, and Chromium 158:

- `bun run test` twice: 3,800 pass, 19 skipped, 0 failed each time,
  browser tests included, and after rebasing on main again (with the
  changeable chop shortcuts) 3,899 pass, 19 skipped, 0 failed. The
  reserved shortcut table now says Ctrl+Shift+G shows or hides the
  changes, and the editor drops CodeMirror's Shift variant of Mod-g, so
  Ctrl+Shift+G never finds the previous match there. `bun run typecheck`, `bun run typecheck:desktop`, and
  `bun run build:web` passed.
- `tests/changes-panel.test.tsx`: Changes shows, switches to, and hides
  the side panel and is saved as `sidePanel: "changes"`; the switch offers
  Chops, Files, and Changes, or Files and Changes with "Use chops" off; the
  diff tab opens after Pull request from the tab that showed, another file
  replaces it, and closing goes back; each worktree keeps its own, read
  again with the panel hidden; a note's reference opens its file's diff
  with its three lines marked; Ctrl+Shift+G and Cmd+Shift+G, and the
  palette's "Show changes" then "Hide changes".
- `tests/changes-tab.test.tsx` and `tests/review-notes.test.tsx`: no diff
  is read until a file is chosen; the diff tab closes when its file is no
  longer changed and when Compare with switches; the note count on the
  panel's switch; the diff's Review button while the Changes view is
  hidden or on Files; Copy review keeps the notes.
- `tests/layout.test.ts`: a layout with `sidePanel: "changes"` saves and
  reads back, and one saved before this change, on the files, reads as it
  was. No tab is saved between runs, so there is no saved tab to read.
- In Chromium (`tests/review-panel-browser.test.ts`): the Review section
  sits below the files inside the panel and the diff fills its tab with no
  sideways scroll; Copy review shows its toast and keeps both notes;
  choosing a reference opens the diff tab, marks the line, and gives the
  diff the keyboard; deleting the last note leaves the hint and gives the
  keyboard to the list; Ctrl+Shift+G from inside the view hides it and
  gives the keyboard to the title bar's Changes; the diff's Review button
  shows the view again with the keyboard in it. The chops and files
  browser tests Tab through the switch's third button.
- Screenshots of the mock app at 1440 by 900, without a theme: the panel's
  switch with "Changes 1", the file groups above the Review section with
  Discard, Copy review, and Send review, the "diff changed-1.ts" tab with
  its close button after Pull request, and Review 1 in the diff's title
  line once the panel was hidden.
- Not run: the desktop window on any platform, any theme's colors, Cmd+Shift+G
  on macOS, and a screen reader.

Run for Bitbucket pull requests in the header (issue 273), Linux x64 with
Bun 1.4.5, Git 2.43.0, and Timber 0.1.4 on the PATH:

- Timber 0.1.4 run by hand as `timber __app-pr` with stdin closed and an
  empty home folder, in a temporary repository whose origin is
  `https://bitbucket.org/example/sample.git`: it exited with 1 and named
  `pullRequestRepository` `bitbucket`, with every branch `sign-in-needed`
  and "No usable Bitbucket login. Run timber setup ...". With origin on
  gitlab.com it exited with 1, `pullRequestRepository` null, and every
  branch `not-github` with the 0.1.4 wording. Both are recorded in
  `tests/fixtures/timber-app-pr/` (`bitbucket-sign-in-needed.json`, and
  `not-github.json` brought to 0.1.4), with the temporary folder written
  `/work`. `bitbucket-found.json` is written by hand to the 0.1.4
  contract; no real Bitbucket pull request was read.
- `bun test tests/pull-requests-parse.test.ts tests/pull-request-markers.test.tsx tests/pull-request-tab.test.tsx tests/pull-request-create.test.tsx tests/timber-pr-parse.test.ts`:
  the host read from `pullRequestRepository` (GitHub, Bitbucket, none
  before 0.1.4 or for a remote on neither host), an unknown host or a
  repository that is not one refusing the answer, a Bitbucket pull request
  with build statuses, display names, and a bot; the header and rows
  showing a Bitbucket pull request's number, state, checks, and review,
  with "Open pull request #42 on Bitbucket in the browser"; a missing
  Bitbucket login as "PRs need Bitbucket sign-in" naming `timber setup`,
  never "PRs need sign-in" or `gh auth login`; "not on GitHub" naming both
  hosts in its tooltip; the tab's review, missing checks, reviewer, and
  "no pull request" words for Bitbucket; the form to open a pull request
  naming Bitbucket, with no Reviewers field and no `--reviewer` sent; a
  `timber pr` record with a `https://bitbucket.org/.../pull-requests/N`
  link read as created, and its note and Open naming Bitbucket; and the
  GitHub words unchanged.
- `bun run typecheck`: no errors.
- `bun run build:web`: built.
- `bun run test`: 3794 pass, 19 skip, 0 fail; after rebasing onto main,
  which requires Timber 0.2.0 (its `__app-pr` contract is unchanged from
  0.1.4), 3893 pass, 19 skip, 0 fail. The reviewer's run of an
  earlier version had one failure, `tests/arenas.test.ts` at its 30
  second limit under load (real Timber, not touched here), which passed
  when run alone.
- Not run: the desktop window on any platform, and a real Bitbucket
  repository with a login, so no real Bitbucket pull request, build
  status, or reviewer was read.

Run for the diff tab's Split layout (issue 302), Linux x64 with Bun 1.4.5,
Git 2.56.1, and Chromium 158:

- `bun test tests/diff-split.test.ts`: the pairing, with lines only
  removed, only added, uneven runs, kept lines, two runs apart, and Git's
  "No newline at end of file" after each side; pairs agreeing with the
  changed words; each side's lines; and Unified shown, with why, below 600
  pixels and for a conflict's combined diff.
- `bun test tests/review.test.ts tests/review-drag.test.ts`: a range on a
  side takes only that side's lines, its reference uses the numbers of the
  file now, Shift on the other side starts a note there, and the 30-line
  limit counts the side's lines; a drag walks one side's rows.
- `bun test tests/layout.test.ts tests/saved-layout.test.ts tests/review-notes.test.tsx`:
  the choice is Unified by default, saved, read back after a restart of
  the saved layout, and drawn as rows side by side with one tab stop.
- `tests/diff-split-browser.test.ts` in headless Chromium over the mock
  engine, 8 passed: the switch shows old lines left and new right with
  edited lines paired and changed words marked, equal columns, a hatched
  empty cell, every row one line tall, and the choice saved; a long line
  wraps in its half with nothing scrolling sideways; a note from a new
  line, and a drag down the left over an empty cell that takes only kept
  and removed lines, with the note marked on its four lines in Unified; a
  note made in Unified marked on its lines in Split; a draft keeping its
  side and text across a switch; a drag up the right stopping at the
  hunk's edge; the arrows keeping to a side; and a 1000 pixel window
  showing Unified with "Too narrow for Split, so this shows Unified."
  while Split stays chosen and comes back when wide again.
- `tests/review-gutter-browser.test.ts`: its waits on the drag label and
  the note's field compared nothing (`a ?? null === "x"` is always true
  once there is text); with them compared, 12 passed.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun run test`, after rebasing onto main: 3964 pass, 19 skip, 0 fail.
- After testing in the desktop window on Linux: in a half-screen window
  the wrapped title line collided with the line under it, since a long
  diff squeezed the title back to one line. `tests/diff-split-browser.test.ts`
  now checks a 300-line diff in a narrow tab (it failed, 57 pixels of
  title squeezed into 34, before the fix), and that "Show Split anyway"
  shows Split with 300 pixel columns scrolling sideways and "Hide side
  panel" brings Split back: 10 passed.
- `bun run test` after that: 3967 pass, 19 skip, 0 fail.
- Rebased onto main after issue 303 (previous and next file, Viewed, line
  counts, unchanged lines): the switch no longer fit the diff's title line
  (about 670 of 706 pixels taken at a 1300 pixel window with the Changes
  panel), so it moved to the end of the worktree's tab row, wrapping under
  the tabs where that row is narrow. Hunks now sit at odd slots
  (`data-hunk="0-1"`) after the unchanged-lines slot. Seen in headless
  Chromium at 1300 and 960 pixels. `bun run test`: 3995 pass, 19 skip, 0
  fail.
- Not run by me: the desktop window on any platform, so Split was seen by
  me only in headless Chromium; the report above is from the person
  testing.
- After testing in the desktop window: in Unified, scrolled sideways, a
  short added or removed line's tint stopped where its text did. Each
  Unified section is now as wide as its widest line. The new browser test
  (every row and the hunk header as wide as the scrolled width) failed
  with two row widths before the fix and passes after; the four diff
  browser test files: 29 passed. `bun run test`: 3996 pass, 19 skip, 0 fail.

Run for nested repository groups (issue 316), on 2026-11-22, Linux x64 with
Bun 1.4.5, Git 2.43.0, and Google Chrome 151:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun run test`: 4043 pass, 19 skip, 0 fail. On the base it started from,
  the same machine ran 3996 pass, 19 skip, 0 fail.
- `tests/repository-groups-browser.test.ts`, on the mock engine in the
  installed Chrome: 12 passed, three of them new. They make a subgroup from a
  group's menu and move it to the top level and back by menu; drag a group
  onto another's header to put it inside, between groups to reorder it at a
  nested level, onto its own subgroup (refused, with the error outline and
  the notice, and nothing moved), and below every group to the end of the
  top level; and reach a subgroup's header with Tab, fold it with Enter, move
  it with Alt+Down, and see it stay folded after its parent is folded and
  opened. A first version of the drag to the end failed because the test's
  first pointer step left the header before the drag took hold; the test now
  starts the drag inside the header.
- Settings files: `tests/settings-parse.test.ts` and
  `tests/repository-groups.test.ts` check that a file without `parent` is
  written back byte for byte, that `parent` round-trips, and that an unknown,
  self, looping, or too-deep `parent` is dropped. `tests/repository-list.test.ts`
  reads the file back with a new list after each change, as a restart would.
- Not run: the desktop app by hand on any platform, so nesting was seen only
  in headless Chrome over the mock engine.

Run for a worktree's progress at a glance and opening its pull request from
the row (issue 241), Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run typecheck`: no errors.
- `bun test tests/row-progress.test.tsx`: 13 passed: each state's mark and
  its order when several hold, six distinct shapes, no mark where none
  applies, the number as a button beside the row's own with its label, and
  "open" after it only when another mark leads the line.
- `bun test --timeout=30000 tests/sidebar-row-width-browser.test.ts` in
  headless Chromium: 6 passed. At the narrowest sidebar nothing passes its
  edge; a click on the number hands the pull request's link to the store
  and does not select the row, and a click elsewhere on the second line
  selects it; the tint and the focus ring are the whole row's; Tab goes from
  the row to its number.
- `bun test tests/theme.test.ts tests/theme-files.test.ts`: every built-in
  theme has a merged color that passes the contrast check, and a theme saved
  without one takes its own terminal magenta and reads whole.
- `bun run dev:web` in headless Chrome at 1280 by 900: the marks and the
  numbers showed on the sample rows as the approved mock shows. In the
  default 272 pixel sidebar the mark takes about 19 pixels, so on a crowded
  row the change counts can wrap to a line of their own; nothing spills.
- `bun run test`: 4015 pass, 19 skip, 0 fail. Rebased onto main after
  issue 305 (skipping the Pull dialog) and issue 316 (nested groups): 4092
  pass, 19 skip, 0 fail.
- Not run by me: the desktop window on any platform.

Run for repository and group icons (issue 246), on 2026-11-22, Linux x64
with Bun 1.4.5, Git 2.43.0, and Google Chrome 151:

- Scope as agreed for the issue: a remote icon comes from the repository's
  `origin` URL, GitHub (the owner's avatar) or Bitbucket (the repository's
  own icon), with no login. Jira and Linear are not offered, since their
  images need a login only Timber holds.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun run test`: 4121 pass, 19 skip, 0 fail. On the base it started from,
  the same machine ran 4073 pass, 19 skip, 0 fail. Rebased onto main after
  issue 241 (a worktree's progress at a glance): 4140 pass, 19 skip, 0 fail,
  with both type checks and the web build again clean.
- `tests/sidebar-icons-browser.test.ts`, on the mock engine in the installed
  Chrome: 3 passed. Icon... from a repository's menu and a group's menu, a
  bundled icon and then the GitHub avatar (a 16 pixel PNG, drawn from its
  data URL) shown before the name at once, the button turning to Refresh,
  Remove icon, and a repository's icon beside its name on the palette's rows
  of another repository. `tests/repository-groups-browser.test.ts`: 12
  passed, with Icon... in the menu.
- `tests/sidebar-icons-store.test.ts` sets icons in a real settings file on
  real temporary repositories with GitHub, Bitbucket (with a user name in
  the URL), and no `origin` remote, and asserts the read of `origin` leaves
  files and refs as they were. A stand-in network covers a 404, a 503, no
  connection, a body that is no image, a body over the limit with and
  without a length, a body that stalls, redirects (relative, to HTTP, with
  no address, and in a loop), and each leaves the icon in place.
- `tests/sidebar-icons-ui.test.tsx` includes an icon set while the whole
  list is read again; it failed before the store kept such a read from
  showing an older set of icons, and passes after.
- Fetched once by hand with `fetchRemoteIcon` against the live hosts, for a
  public GitHub owner and a public Bitbucket repository: a 2 KB JPEG and a
  6 KB PNG, both taken; a Bitbucket repository that does not exist was
  refused with "Bitbucket shows no icon for ... without a login".
- Not run: the desktop app by hand on any platform, so the native file
  picker's type filter and the icons in the real window were not seen;
  icons were seen only in headless Chrome over the mock engine.

Run for commits ahead of and behind the base (issue 337), on 2026-11-22,
Linux x64 with Bun 1.4.5, Git 2.43.0, Timber 0.2.0 on the PATH, and Google
Chrome 151:

- Design as agreed in the issue: a word flag on the row's second line and
  the counts after the base in the header. The flag comes after a removal's
  flag, which the row says before anything else, rather than first of all.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun run test`: 4199 pass, 19 skip, 0 fail. On the base it started from,
  the same machine ran 4176 pass, 19 skip, 0 fail. Rebased onto main after
  the chops panel's empty text: 4200 pass, 19 skip, 0 fail, with both type
  checks and the web build again clean.
- `tests/base-counts.test.ts` counts on real temporary repositories with
  the installed Timber setting each base with `timber base --set`: ahead
  and behind a local branch base, a commit base, a deleted base branch
  (unreadable, never level), no saved base, a head or base that reads as an
  option (never run, no file written), counts after a commit on either side
  and after the base moved back, a missing folder (no counts, as Timber
  calls its base stale), and every file, ref, and index unchanged by reading.
- `tests/sidebar-row-width-browser.test.ts`, in the installed Chrome at the
  narrowest sidebar: every sample row fits. It first failed with "4 ahead, 1
  behind base" cut short beside a Push control, and passes with the flag
  wrapping after its comma.
- Not run by me: the desktop window on any platform. The flag and the
  header were seen only in headless Chrome over the mock engine.
- Counts against bases run at most four at once per repository
  (`BASE_COUNTS_AT_ONCE`), so a repository with many worktrees does not
  start as many Git processes on each reload.

Run for the no tracker and sign-in needed states pointing at Issue
tracking settings (issue 332), Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun test tests/issue-board.test.tsx tests/issue-suggestions.test.ts
  tests/new-worktree-suggestions.test.tsx
  tests/issue-tracking-link-browser.test.ts`: 71 pass, 0 fail. Over the
  mock engine, a repository with no GitHub remote and no default tracker
  shows "No issue tracker is set up", text naming Settings, Repository,
  Issue tracking, one "Open Issue tracking settings" button, and no
  command; a first read with no usable Jira site or login shows the button
  once and no command; one with no usable GitHub login shows the button
  and `gh auth login`. The suggestion hints name Settings for Linear and
  Jira and `gh auth login` for GitHub. In headless Chrome, the button in
  the no tracker state, and then in the GitHub sign-in state, opened
  Settings at Repository on the board's repository with Issue tracking
  focused.
- `bun run typecheck`: no errors.
- `bun run build:web`: built.
- `bun run test`: 4220 pass, 19 skip, 0 fail, after rebasing on main.
- Not run: the desktop window on any platform, and a real tracker that
  refused a login.

Run for showing which agents are installed (issue 331), Linux x64 with Bun
1.4.5 and Git 2.43:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun run test`: 4198 pass, 19 skip, 0 fail. On the base it started from,
  the same machine ran 4177 pass, 19 skip, 0 fail. Rebased onto main after
  issue 337 (commits ahead of and behind the base) and the ended agent's
  chip kept open as a shell: 4235 pass, 19 skip, 0 fail, with both type
  checks and the web build again clean. Rebased again after the Issues
  board's pointers to Issue tracking settings: 4241 pass, 19 skip,
  0 fail, with both type checks and the web build again clean.
- `tests/agent-lookup.test.ts` looks for agents in a real temporary folder
  on a PATH built for the test: a name on the PATH and a full path found
  with their paths, a missing name, a missing full path, and a file that is
  not executable not found, a relative path refused, and nothing run.
  `tests/terminals.test.ts` asks `locateAgents` of the real terminal
  sessions and asserts no session starts.
- The Windows batch-file case is covered only by a unit test that passes
  `windows: true` on Linux. Not run on Windows or macOS.
- Not run: the desktop app by hand, so Settings, Agents and the Agent field
  were seen only as rendered markup over the mock engine.

Run for presets and marks for Cursor CLI, Gemini CLI, Grok Build, OpenCode,
and GitHub Copilot CLI (issue 345), Linux x64 (Pop!_OS 24.04) with Bun
1.4.5:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run build:web`: built.
- `bun run test`: 4261 pass, 19 skip, 0 fail. On the base it started from,
  the same machine ran 4249 pass, 19 skip, 0 fail. Rebased onto main after
  the first saved agent that was found starts everywhere an agent starts
  unpicked: 4272 pass, 19 skip, 0 fail, with both type checks and the web
  build again clean.
- `tests/agent-registry.test.ts` finds every agent by each of its
  executables, bare, as a full path, and as a Windows `.exe`; finds a bare
  `agent` as Cursor CLI only when the file it leads to is `cursor-agent`,
  and never by its name alone; and checks that the presets offered are all
  seven agents while the list before anything was saved is still Claude
  Code and Codex. `tests/agent-icon.test.tsx` renders every mark, and two
  Gemini sparks with gradient ids of their own.
- `tests/terminals.test.ts` starts real sessions of two `agent` links in a
  temporary folder: one leading to a file named `cursor-agent` got
  `program: "cursor"`, one leading to `grok-1.0.92-linux-x86_64` got no
  program, and the Cursor one still started by the name it was found as.
- `tests/agent-marks-browser.test.ts`, in headless Chrome over the mock
  engine: a session of each of the seven agents, started from its preset,
  showed its mark on its chip and on its worktree's row, drawn at a size
  above zero, in Timber Light and Timber Dark; each one-color mark resolved
  to the theme's text color, as a worktree's name is drawn, one color in
  Timber Light and another in Timber Dark, and Gemini's spark to its
  gradient. Screenshots
  of both themes were looked at by eye.
- On this machine, `agentProgram` with the file each one leads to:
  `~/.local/bin/agent` (Cursor's link) and `~/.local/bin/cursor-agent` gave
  Cursor; `~/.grok/bin/agent`, which is first on this PATH and leads to
  Grok Build's `grok-1.0.92-linux-x86_64`, gave none; `~/.grok/bin/grok`
  gave Grok; `/usr/bin/copilot` (VS Code's Copilot shim) gave Copilot.
  Gemini CLI and OpenCode are not installed here.
- Not run: the desktop app by hand, so no real session of these agents was
  started from it, and macOS and Windows, where the links of an `agent`
  were not checked.

Run for the compact setup prompt (issue 341), Linux x64 (Pop!_OS 24.04) with
Bun 1.4.5:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test`: 4279 pass, 19 skip, 0 fail.
- `bun run build:web`: built.
- `tests/setup-prompt-browser.test.ts`, in headless Chrome over the mock
  engine with docs-site added: at 1280 by 820 the prompt took one line,
  42 px high, with the chops panel closed and with it open at its default
  width, its sentence whole; at 860 by 820 with the panel open, the buttons
  wrapped below and the sentence was cut with an ellipsis, two lines and
  66 px high. The same in Timber Light and Timber Dark, with the sentence
  in each theme's own color. Before this change the prompt was 78 px high
  with the panel closed and 96 px with it open, at 1280 by 820.
- `tests/setup-prompt.test.tsx`: the sentence, its tooltip with the longer
  explanation, and the wizard's first step saying the defaults work.
- Screenshots of both themes, panel open and closed, at 1280 and 860 wide,
  were looked at by eye.
- Not run: the desktop app by hand, and macOS and Windows.

Run for Pull in place of Rebase on the primary checkout (issue 340), Linux
x64 (Pop!_OS 24.04) with Bun 1.4.5 and Timber 0.2.0 on PATH:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun test --parallel=4 --timeout=30000`: 4373 pass, 19 skip, 0 fail.
- `bun run build:web`: built.
- `tests/fallback-base.test.ts`: the rule over Timber's settings, the
  remotes, and their cached defaults, and which worktrees get Pull: the
  primary checkout on its default branch with no saved base, also ahead,
  diverged, or with a rewritten upstream; one whose saved base is its
  upstream; not one on a feature branch with another base, a linked
  worktree, an unknown fallback base, or a base Timber does not report.
- `tests/fallback-base-read.test.ts`, on real temporary repositories: a
  clone's `origin/HEAD` read with `git for-each-ref refs/remotes/**/HEAD`,
  leaving every ref and file of `.git` as it was; remotes whose HEAD was
  removed with `git remote set-head --delete` have no cached default. (Git
  2.48 and later cache it on a fetch, so CI found the first version of
  this test wrong.) A stand-in Timber answering Timber's recorded
  `__app-config read` output gave `base_branch` and `remote`, ran in the
  primary checkout with `__app-config read --scope repository`, and a
  refusal or unreadable answer gave none and was read again next time.
  The answer was kept until a settings file or the Timber changed, and
  Timber was not run for a primary checkout that cannot fall back to its
  upstream. With the installed Timber 0.2.0 on a clone: no settings gave
  `refs/remotes/origin/main`, `base_branch = "develop"` in `.timber.toml`
  gave `refs/remotes/origin/develop`, and `remote = "origin"` alone gave
  `refs/remotes/origin/main`.
- `tests/palette.test.ts` and `tests/workspace-actions.test.ts`: Pull, once,
  in place of Rebase in the palette and the More menu, also when the row
  offers none; "Pull…" or "Pull" as the Pull setting says; choosing it opens
  the row's `sync-action` request; Rebase where it stays.
- `tests/sync-action-ui.test.tsx`: that Pull is the row's when the row
  offers one; a diverged refusal there says to decide in a terminal, not to
  rebase.
- `tests/workspace-actions-browser.test.ts`, in headless Chrome over the
  mock engine: the sample primary checkout's More menu held "Pull…" and
  "Done…", and Pull opened "Pull main" with `git fetch origin` and
  `git merge --ff-only --no-autostash refs/remotes/origin/main`; a linked
  worktree's Rebase opened the Rebase dialog. This file's focus checks
  (`FOCUSED_TEXT === "..."`) were always true before, because `??` binds
  looser than `===`; they are now in parentheses and check the entry. The
  earlier entry for this file, which says Enter and Space opened the menu
  on "Rebase…", recorded checks that did not test which entry it was.
- `tests/sync-action-browser.test.ts`: a diverged refusal on the sample
  primary checkout showed the terminal note, not the Rebase one.
- Not run: the desktop app by hand, and macOS and Windows.

Run for going back to Grok Build and Cursor CLI conversations (issue 346),
on 2026-11-22, Linux x64 (Pop!_OS 24.04) with Bun 1.4.5, Grok Build 1.0.92
(b06756fd6256), and Cursor CLI 2026.11.19-f005e9d, which updated itself to
2026.11.22-e9042b2 during the checks. Each agent was run in its own
interactive screen through a pseudo terminal, in a new empty Git repository
in a scratch folder, signed in, with one short message:

- `grok --help` read: `-s, --session-id <SESSION_ID>` "Use a specific
  session UUID for a new conversation", `-r, --resume`, `-c, --continue`,
  `--fork-session`, `-p, --single`, `--prompt-file`, `--prompt-json`,
  `-w, --worktree`, and `--cwd`. Its README says `--session-id` is for
  headless runs only.
- `grok --session-id <new uuid>` in the interactive screen: the folder
  `~/.grok/sessions/<URL-encoded folder>/<uuid>/` with `summary.json` was
  there as soon as the screen was up, before a message, and not while Grok
  still asked whether to trust the folder. `grok --resume <uuid>` showed the
  message sent before, also after Grok was killed with SIGKILL, and went
  back to a session that never got a message. `grok --resume <unknown
  uuid>` printed "Error: No saved copy of session ... was found remotely"
  and exited. `grok --session-id <id> --resume <id>` printed "Error:
  --session-id can only be used with --continue or --resume if
  --fork-session is also specified."
- `cursor-agent --help` read: `--resume [chatId]`, `--continue`,
  `-p, --print`, `-w, --worktree`, `--workspace`, `--list-models`; no flag
  that sets a new chat's id. Its bundle has a hidden `--new-session-id`,
  not used, and reads `CURSOR_CONFIG_DIR`, then `XDG_CONFIG_HOME/cursor`,
  then `~/.cursor`, and names a chat's folder by the MD5 of
  `path.resolve(cwd)`.
- Cursor wrote `~/.cursor/chats/<md5 of the folder>/<uuid>/meta.json` with
  `hasConversation` true while it still ran after the message; killed with
  SIGKILL before a message, it left a folder with `hasConversation` false
  and no `store.db`. `cursor-agent --resume <id>` and `--resume=<id>`
  showed the message sent before, also after a SIGKILL. `--resume
  <unknown uuid>` started a new empty chat without a word.
- Gemini CLI, OpenCode, and GitHub Copilot CLI are not installed here
  (`/usr/bin/copilot` is the editor's stub, which says Copilot CLI was not
  found), so their ways back were not run and they keep starting fresh.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test`: 4397 pass, 19 skip, 0 fail, after rebasing on main at
  `fc52e66`.
- `bun run build:web`: built.
- Not run: the desktop app by hand, so no Grok or Cursor session was
  quit and opened again through it; macOS and Windows.

Run for the status hook decision (issue 349), on 2026-11-22, Pop!_OS 24.04
on Linux x64 with Bun 1.4.5. Each agent was started from a scratch Python
script with `pty.fork`, 120 by 40, `TERM=xterm-256color` and `TERM_PROGRAM`
unset, in a new scratch repository. The script answered `CSI 6n`
(`ESC [ 1 ; 1 R`), `CSI c` (`ESC [ ? 62 ; 22 c`), OSC 10 and OSC 11 color
queries, and the OSC 7501 probe with the app's `PROBE_ANSWER`, typed a
prompt ("Reply with the single word ok. Do not run any tools.") as a
bracketed paste and Enter, and kept everything written. It supersedes, for
Codex CLI 0.169.0 on Linux x64, the earlier "never probed" and "sent
neither a probe nor a report" notes above, which stopped at its first
screen.

- Codex CLI 0.169.0, `codex -C <repo> -c 'projects."<repo>".trust_level="trusted"'`,
  for 70 seconds: no probe; `state=idle:app=codex` at its prompt, a short
  `working` and `idle` before the prompt was sent (the status line still
  read "0 in, 0 out"), then `working` for the turn and `done` once it
  answered. The same with `TERM_PROGRAM=Rex` and with the app's own
  `TERM_PROGRAM=timber-app` and `COLORTERM=truecolor`. With `-a on-request -s read-only` and a prompt to run
  `touch spike.txt`, the file was made with no approval asked (the account
  approves for itself), so `blocked` was not seen; `-c
  'approval_policy="untrusted"'` is refused by 0.169.0 ("no longer
  supported").
- Codex's `notify`, set with `-c 'notify=["<script>","codex","notify"]'`
  (no file written): the script ran twice after the turn with the session's
  environment (a test variable was there), in the session's terminal
  session on its `pts`. OSC 7501 it wrote to `/dev/tty`, and to the path of
  the session's terminal passed in the environment, both came out of the
  session's stream.
- A project `.codex/hooks.json` in the scratch repository was held by
  Codex's "Hooks need review" screen and did not run; not taken further.
- Grok Build 1.0.92, `grok` in the repository, its config untouched (no
  `program_status` set): one probe, `state=blocked:kind=permission:app=grok`
  with "Trust this folder?", then after Enter `idle`, `working` with
  "Waiting for response..." and "Thinking", and `done` with "Turn complete
  in 2.0s.", all `app=grok`. The same, one probe answered and then
  `idle`, `working`, and `done`, with `TERM_PROGRAM=timber-app` and
  `COLORTERM=truecolor`. Its guide (`~/.grok/docs/user-guide/05-configuration.md`)
  gives `program_status` the default `"auto"`.
- Cursor CLI 2026.11.22, `cursor-agent --workspace <repo>`, Enter at its
  trust screen, with a project `.cursor/hooks.json` running a scratch
  script on `sessionStart`, `beforeSubmitPrompt`, and `stop`: no OSC 7501
  from Cursor (its files hold no `]7501` either). All three hooks ran, each
  with the session's environment, in a session of its own with no
  terminal: `tty` said "not a tty", and writing to `/dev/tty` failed with
  "No such device or address". Writing to the session's terminal by its
  path from the environment came out of the session's stream.
- No BEL, OSC 9, or OSC 777 from Codex, Grok Build, or Cursor CLI in these
  turns.
- These runs were in the scratch script, not through `createTerminalSessions`,
  so the reports reaching a session's `status` is the scanner's tested
  behavior on the same bytes, not observed for Codex or Grok Build.
- Not run: Gemini CLI, OpenCode, and GitHub Copilot CLI, which are not
  installed here (`/usr/bin/copilot` is VS Code's shim, which says Copilot
  CLI was not found); the desktop app with any of these agents; macOS and
  Windows.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test`: 4398 pass, 19 skip, 0 fail, with the new check that a
  session reporting `app=grok`, a bare `agent` included, gets Grok Build's
  mark.

Run for starting a terminal editor from Open in editor (issue 232), Linux x64
(Fedora, natively, not WSL) with Bun 1.4.2. Only what is listed here was run:

- `bun run typecheck`: no errors.
- `bun run test`: 3978 pass, 19 skip, 0 fail (3960 before). New ones: `tests/editor.test.ts`
  (`editorSessionName`), `tests/editor-launch.test.ts` (a terminal editor is
  handed to `openSession` with the path or file as its last argument and starts
  no process of its own; the answers of the terminals are passed on; no
  terminals fails), `tests/terminals.test.ts` (a stand-in editor script on the
  PATH starts in the worktree with its arguments as a session of kind
  `editor` named after it, "fake-nvim: feat/login" under branch naming, "2"
  for a second, exits with its code, is not in the quit save, is not found
  when missing, and is refused together with an agent, setup, a name, or a
  chop), and `tests/open-in-editor.test.tsx` (the mock engine and the store:
  the action is available with the exact command, pressing it opens an
  "nvim" session on the Workspace tab, a second is "nvim 2", ending it marks
  it exited, a file is passed, not found shows the note and starts no
  session, an ending of "fails" does not apply to a terminal editor, and
  moving to another worktree while it opens keeps the selection),
  `tests/palette.test.ts` (the entry's hint shows the command), and
  `tests/editor-session.test.ts` (the launcher against real terminal
  sessions: the session opens in the worktree, kind `editor`, named after
  the executable, path last; `zed` is found as `zeditor` on the PATH).
- `bun run typecheck` and `bun run test`, after rebasing onto main: no
  errors; 4014 pass, 19 skip, 0 fail. Again after main's agent-to-shell
  change: 4290 pass, 19 skip, 0 fail.
- After trying it in the desktop window on Linux (Neovim 0.12.6 at
  `/usr/bin/nvim`): Open in editor opened an "nvim" session in the
  worktree, but quitting nvim left an exited session with no shell. An
  editor session now goes on as the person's shell when the editor quits,
  as an agent's does, with no `endedAgent` mark. `tests/terminals.test.ts`
  (the shell runs in the same session after "fake-nvim exited with code 3")
  and `tests/open-in-editor.test.tsx` (the mock leaves a plain shell)
  check it. `bun run typecheck`: no errors. `bun run test`: 4290 pass, 19
  skip, 0 fail.
- After rebasing onto main at `92e6612`: `bun run typecheck` and
  `bun run typecheck:desktop`: no errors; `bun run test`: 4416 pass, 19 skip,
  0 fail.
- Not run by me: the desktop window; the report above is from the person
  testing.

---

Run for the Done dialog's names, title, and quieter Timber command (issue
329), Linux x64 (Pop!_OS 24.04) with Bun 1.4.5, Git 2.43.0, and Google
Chrome 151:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test`: 4409 pass, 19 skip, 0 fail, after rebasing on main at
  `92e6612`.
- `bun run build:web`: built.
- `tests/done-dialog.test.tsx`: `describeDoneHeading` gives "Delete anyway?"
  with Keep only for modified or untracked files, also with commits to
  push; "feat/clean was never published", "The upstream of feat/clean was
  deleted", and "feat/clean has 1 commit" or "3 commits not on
  origin/feat/clean" with Cancel; "Remove <name>?" for a branch in step, a
  kept branch, a detached HEAD, ignored files alone, and before a preview.
  The rendered dialog leads with "Removes this worktree's folder from this
  computer." before the folder and the commands, shows both exact commands
  under "Timber command for the preview" and "Timber command", the
  removal's before the Remove button, also while the preview loads, no
  expiry time while the preview holds and the expired note once it does
  not, and the option "Stop if there are ignored files (don't delete
  them)". The gone state has no lead sentence.
- `tests/done-dialog-browser.test.ts`, new, in headless Chrome over the mock
  engine, in Timber Light and Timber Dark at 1280 and 480 pixels wide: the
  title "fix/macos-portability has 3 commits not on
  origin/fix/macos-portability", on more than one line at 480, with nothing
  scrolling sideways; the lead sentence above the folder; each command
  right under its label, in full, smaller than an unlabelled command and in
  the `--text-3` color. With the quiet rule taken out of styles.css, all
  four failed.
- `tests/settings-buttons-browser.test.ts`, `tests/dialog-footer-browser.test.ts`,
  `tests/workspace-actions-browser.test.ts`, and
  `tests/menu-tooltips-browser.test.ts`, in headless Chrome over the mock
  engine: pass, so the Done dialog's buttons fit at every width with the
  longer option and the labels, and the More menu still reads "Done…".
- A temporary real-browser script (not committed) opened Done for each
  linked sample worktree: "feat/github-issue-lookup" and "spike/new-idea"
  got "Delete anyway?" with Keep, "fix/macos-portability" the commits title
  with Cancel.
- After rebasing onto main at `42ad43a`: `bun run typecheck` and
  `bun run typecheck:desktop`: no errors; `bun run test`: 4427 pass, 19 skip,
  0 fail.
- Not run: the desktop app by hand; macOS and Windows.

Run for status hooks with Cursor CLI first (issue 350), Linux x64 (Pop!_OS
24.04) with Bun 1.4.5, Cursor CLI 2026.11.22-e9042b2, and headless Chrome:

- Cursor CLI was run interactively in a pseudo terminal, with a temporary
  home folder whose `.cursor` linked every entry of the real one but
  `hooks.json`, so no real file was written. Hooks in `CURSOR_CONFIG_DIR`
  did not run, and hooks in `$HOME/.cursor/hooks.json` ran with
  `CURSOR_CONFIG_DIR` unset or set elsewhere: Cursor CLI reads its user
  hooks from the home folder only. `sessionStart`, `beforeSubmitPrompt`, and
  `stop` ran with no terminal (`tty` said "not a tty"). An entry naming a
  missing script, and hooks that print nothing and leave their input
  unread, let the turn go on. In print mode (`-p`) no hook ran, project
  hooks included.
- End to end, with a temporary script (not committed): the installer wrote
  the hook into the temporary home's new `~/.cursor/hooks.json`, a real
  Cursor CLI session opened through `createTerminalSessions` with the status
  folder, and a prompt was sent. The session's status went idle, working,
  done, each with `app` `cursor`; the alert runner showed "Cursor CLI is
  done". Remove then deleted the file, which held nothing else. Device
  attributes were answered by the script, as xterm.js answers them in the
  app.
- `tests/status-hooks.test.ts`, `tests/status-hook-files.test.ts`,
  `tests/status-files.test.ts`, `tests/status-hooks-ui.test.tsx`: pass. They
  cover the plan for a missing, shared, commented, changed, and broken file,
  with every other key parsing the same after a write; the installer in a
  temporary home folder (a new file, a shared file and its mode, a change
  since shown, a link, comments, a folder or file that cannot be written, a
  missing or changed script, a row that runs another agent); the status
  folder (offsets, partial and long lines, the size cap, a file that
  shrank, unknown files and links); the real script run in real sessions,
  dropped for another agent's session and while the stream reports; and the
  same alerts from a hook as from the stream.
- `tests/status-hook-dialog-browser.test.ts`, in headless Chrome over the
  mock engine, in Timber Light and Timber Dark at 1280 and 480 pixels wide:
  pass. The Cursor CLI row says Off, Turn on opens its dialog over Settings
  with the file and the script, Escape closes only that dialog and focus
  goes back to Turn on, and Turn on makes the line say On.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors;
  `bun run test`: 4488 pass, 19 skip, 0 fail, on main at `f0bcfb9`.
- Not run: the desktop app by hand; macOS and Windows, where no hook is
  offered; a Cursor turn that is interrupted or fails (#352).

Run for the Gemini CLI status hook (issue 351), Linux x64 (Pop!_OS 24.04)
with Bun 1.4.5:

- Gemini CLI was **not run**: it is not installed on this machine. Its
  0.70.0 npm package was unpacked into a scratch folder and read: its hooks
  docs (`bundle/docs/hooks/reference.md`) and the code that loads, runs,
  and reads hooks. Found: no `]7501`; settings in
  `$GEMINI_CLI_HOME`/`~` + `/.gemini/settings.json`, comments allowed;
  hooks run with `bash -c` and their input on stdin; text a hook prints
  with an exit code other than 0 or 1 becomes a refusal; `BeforeTool` runs
  before the person is asked and `Notification` (`ToolPermission`) as they
  are; `AfterAgent` runs once per prompt and not while tools are pending or
  after Esc; settings hooks run only in a trusted folder. A live run was
  declined, so none of this was observed.
- `bun test tests/status-hooks.test.ts tests/status-hook-files.test.ts
  tests/status-files.test.ts tests/status-hooks-ui.test.tsx
  tests/agent-registry.test.ts`: pass. New cases: Gemini CLI's plan for a
  new file, shared settings with another tool's hooks and Gemini's own hook
  settings, a changed, missing, moved, doubled, or shared entry, comments,
  and a broken shape, and settings with no `hooks` given back without one
  after on and off; the Turn on dialog's note that Gemini CLI runs hooks
  only in a folder it trusts; the installer in a temporary home folder (a new file
  and its folder, shared settings and their mode, comments, Cursor's file
  untouched); each written entry run with `bash -c` and input on stdin
  appending its event, and printing nothing with exit 0 once the script is
  deleted (also with `sh`); the real script in a real session giving idle,
  working, needs you, working, and done with `app` `gemini`; and the same
  alerts as from the stream ("Gemini CLI needs you", "Gemini CLI is done").
- `bun run typecheck` and `bun run typecheck:desktop`: no errors;
  `bun run test`: 4503 pass, 19 skip, 0 fail, on main at `6e1f982`.
- Not run: Gemini CLI itself, so no session of it was seen to report; the
  desktop app by hand; macOS and Windows, where no hook is offered.

Run for OpenCode's status plugin (issue 353), Linux x64 (Pop!_OS 24.04)
with Bun 1.4.5 and headless Chrome, on 2026-11-22:

- OpenCode was **not run**: it is not installed on this machine, and the
  plugin was built from OpenCode 1.19.6's source instead, read with
  `gh api repos/anomalyco/opencode/contents/<path>?ref=v1.19.6`:
  `packages/opencode/src/config/plugin.ts` (the `{plugin,plugins}/*.{ts,js}`
  scan), `config/paths.ts` and `packages/core/src/global.ts` (the config
  folders, `XDG_CONFIG_HOME`, `OPENCODE_CONFIG_DIR`),
  `packages/opencode/src/plugin/index.ts` (every export a plugin function,
  the `event` hook called without a catch), `session/status.ts` and
  `packages/schema/src/session-status-event.ts` (`session.status`,
  `session.idle`), and `packages/schema/src/v1/permission.ts` and
  `v1/question.ts` (their events and fields).
- `tests/opencode-status-hook.test.ts`: pass. The plugin, loaded by Bun from
  a file as OpenCode 1 loads one, given events shaped as OpenCode 1.19.6
  sends them: one export, a function; a turn with a subsession, a retry,
  and two permissions waiting at once gives busy, permission.asked twice,
  answered once, then a question and idle; a session deleted ends the turn;
  a subsession that ends while its question waits gives answered; what
  was seen is forgotten on dispose, so a missed idle does not stick;
  two starts in one process share what they know; nothing is written
  without `TIMBER_APP_STATUS` or once its file is gone, and malformed
  events throw nothing. The plan (missing, as written, edited, not the
  app's), and the installer in a temporary home folder: Turn on writes only
  the plugin and no script, Remove deletes only it and leaves the folder
  and another tool's plugin; a file that is not the app's, an edited one, a
  change since shown, `XDG_CONFIG_HOME` inside and outside the home folder
  (Turn on and Remove there, and a linked folder there added by hand), a
  plugin that is a link, a folder in its place, Windows, and a folder that
  cannot be written. The mock engine's Turn on and Remove. The line's and
  the dialogs' words.
- `tests/status-files.test.ts`: pass, with a new case in a real session: a
  Bun program loads the plugin and replays OpenCode's events, and the
  session's status goes working, needs you (`app` `opencode`), and done,
  with nothing printed. `tests/status-hooks.test.ts`: the same alerts from
  OpenCode's lines as from OSC 7501.
- `tests/status-hook-dialog-browser.test.ts`, in headless Chrome over the
  mock engine, in Timber Light and Timber Dark at 1280 and 480 pixels wide:
  pass. OpenCode's Turn on dialog shows the file and the whole plugin
  within the window, with nothing scrolling sideways, and says it was not
  checked by running OpenCode.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors;
  `bun run test`: 4539 pass, 19 skip, 0 fail, on main at `18a6843`.
- Not run: OpenCode itself, so no claim yet that an OpenCode session shows
  its states; OpenCode 2, whose events are renamed; the desktop app by
  hand; macOS and Windows.

Run for Cursor CLI's needs you and interrupted turns (issue 352), Linux x64
(Pop!_OS 24.04) with Bun 1.4.5 and Cursor CLI 2026.11.22-e9042b2, on
2026-11-22:

- Cursor CLI was run interactively in a pseudo terminal of 120 by 40 by a
  Python script that typed prompts and keys, with a temporary home folder
  whose `.cursor` linked every entry of the real one but `hooks.json` and
  `cli-config.json`. Its `cli-config.json` was a copy of the real one with
  `approvalMode` set to `allowlist` (the real one says `unrestricted`;
  `Shell(ls)` is allowlisted); the real `~/.cursor/hooks.json` was not
  touched. Its `hooks.json` ran a scratch logging script, not the app's
  `status-hook`, on 18 events the bundle names (all but `workspaceOpen` and
  the editor's Tab events), which kept each event's
  time and its input; the app's hook never reads that input.
- `ls`, allowlisted: `preToolUse`, `beforeShellExecution`,
  `afterShellExecution` 2.2 seconds later, `postToolUse`,
  `afterAgentResponse`, `stop`, with no question asked.
- `touch`, not allowlisted: `preToolUse` and `beforeShellExecution`, then
  "Waiting for approval..." and "Run this command?". No event ran in the 19
  seconds it waited. On `y`: `afterShellExecution`, `postToolUse`,
  `afterAgentResponse`, `stop`. On `n`, and then an empty answer to "Tell
  the agent what to do instead": `afterShellExecution`, `postToolUse`,
  `stop`, and no event while that answer was awaited.
- A question asked with its question tool ("Question 1 of 1"): no event at
  all while it waited, not even `preToolUse`. A file edit ran without
  asking. No MCP server was set up, so MCP approval was not tried.
- The bundle (`index.js`, `connect-pool-worker.js`) runs
  `beforeShellExecution` among a tool's pre-execution hooks for every shell
  command, where an `ask` answer forces the question, so it runs before
  Cursor decides whether to ask. It lists no event for waiting, and maps
  Claude Code's `Notification` and `PermissionRequest` hooks to none.
- Ctrl+C or Esc in a turn, and Ctrl+C during a running command: `stop`
  twice within 50 milliseconds, its input saying `aborted`, then `error`.
- A turn with `HTTPS_PROXY` and `HTTP_PROXY` set to a closed port:
  `beforeSubmitPrompt`, then "Reconnecting to ..." until its tenth attempt
  after 380 seconds, when the script stopped, with no `stop`.
- `bun test tests/status-hooks.test.ts`: 19 pass. It now checks that
  `beforeShellExecution` gives no state and that a second `stop`, as an
  interrupt sends, raises no second alert.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors;
  `bun run test`: 4539 pass, 19 skip, 0 fail, on top of main at `e689e53`.
- Not run: the desktop app by hand; macOS and Windows; MCP tool approval;
  an edit that waits for approval; a turn that fails other than by not
  reaching Cursor's servers.

Run for the command palette's shortcuts (issue 335), Windows 11 with Bun
1.4.4 and headless Chrome, on 2026-11-23:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test`: 3870 pass, 833 skip, 1 fail. The failure is "a session in
  a folder reached through a link finds the chat", whose `symlinkSync` gets
  EPERM on this Windows account. The browser suites skip on Windows, so the
  existing ones that open the palette did not run.
  A second run: 3869 pass, 833 skip, 2 fail, the same one and "killAll ends
  the shell and what it started" in `tests/terminals-windows.test.ts`, which
  timed out waiting 8 seconds for the processes to end. Run alone with
  `bun test tests/terminals-windows.test.ts -t "killAll ends the shell"`, it
  passed 5 times out of 5. This change touches no terminal code.
- A throwaway script over `tests/support/browser.ts`, with `CHROME_BIN` set,
  opened the palette over the mock engine in Timber Light and Timber Dark at
  1280 and 480 pixels wide. Show chops, Run a chop, Show files, and Show
  changes each ended in their Ctrl+Shift key inside the row, the list did
  not overflow sideways, and the chip's title was "timber / main. Search
  every repository (Backspace)". Choosing Show and Hide files, Show and Hide
  chops, and Run a chop did what each says.
- Not run: the desktop app; Linux and macOS. Cmd on macOS is checked only by
  the unit tests, which pass `mac` directly.

Run for the Windows install guide (`docs/install-windows.md`), on
2026-11-24, Windows 11 Home x64 (10.0.26200) with Git 2.50.1, reading what
an earlier `Timber-Setup.exe` (app 0.1.0-beta.1) left on this machine. No
build or install was run for this change.

- `unzip -l artifacts/win-x64-Timber-Setup.zip`: `Timber-Setup.exe`,
  `.installer\Timber-Setup.metadata.json`, and
  `.installer\Timber-Setup.tar.zst`.
- `%LOCALAPPDATA%\com.codingm8s.timber-app\stable` held `app`,
  `self-extraction`, `uninstall.exe`, and `WebView2`; `app` held `bin` and
  `Resources`, and `app\Resources\app\timber` a Timber that printed 0.2.0
  for `--version`.
- `reg query HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\com.codingm8s.timber-app.stable`:
  DisplayName `Timber`, DisplayVersion `0.1.0-beta.1`, UninstallString
  `"...\stable\uninstall.exe" --uninstall`, and QuietUninstallString with
  `--quiet` added.
- `Timber.lnk` was in the Start menu's Programs folder and on the desktop.
- `%APPDATA%\timber-app` held `settings.json`, `sessions.json`, and
  `timber-release.json`.
- `gh release list`: the only release, v0.1.0-beta.1, was a draft.
- `bun test tests/release-workflow.test.ts`, after editing
  `.github/release-notes.md`: 14 passed.
- Not run: installing from a downloaded release, the SmartScreen prompt,
  uninstalling through Settings, Apps, Installed apps, and the clone, Bun
  install, and build steps on a clean machine.

Run for untracked files in their own group in Uncommitted mode (issue 330),
on 2026-11-24, Linux x64 with Git 2.56.1 and Bun 1.4.5.

- `bun test tests/changes-tab.test.tsx tests/file-changes.test.ts
  tests/file-changes-parse.test.ts tests/file-changes-base.test.ts
  tests/base-format.test.ts tests/changes-panel.test.tsx`: 145 passed, 0
  failed. The real repository test reads a worktree with staged, unstaged,
  and untracked files and finds the groups Staged 3, Unstaged 7, and
  Untracked 6, each untracked diff read under the new area, and files,
  refs, and the index unchanged.
- `bun run typecheck`: exited 0.
- `bun test tests/review*.test.* tests/diff-*.test.*`: "the diff tab's Split
  layout" failed when run together with the other files, and passed alone;
  it fails the same way on `origin/main` (78dd30c), so it is not from this
  change.
- Not run: the desktop app, and the browser build by hand.

Run for the keyboard back in the session's terminal (issue 392), on
2026-11-24, Linux x64 (Hyprland) with Bun 1.4.5 and Electrobun 2.0.6.

- `bun test tests/focus-return.test.ts tests/command-palette.test.tsx
  tests/terminal-focus.test.ts tests/waiting.test.tsx
  tests/window-state.test.ts tests/agent-status.test.tsx
  tests/worktree-handoff-store.test.ts`: 99 passed, 0 failed.
  `tests/command-palette.test.tsx` alone was run 5 times in a row with 0
  failures.
- `bun test tests/changes-panel.test.tsx tests/chops-panel.test.tsx` and the
  issues board tests, which run palette entries and chops: 91 passed, 0
  failed.
- `bun test tests/focus-return-browser.test.ts` (headless Chrome over the
  mock engine; the window's own `blur` and `focus` events are fired in the
  page): 10 passed, 0 failed, including arrows in the sidebar and on the
  session chips keeping the keyboard there. An earlier 9-test version, with
  `src/mainview/App.tsx` and `src/mainview/palette-run.ts` as on
  `origin/main`, failed 4: the palette on the worktree already shown, both
  returns to the window, and the return to a file in the editor.
- `bun run typecheck`: exited 0.
- The desktop webview's focus events: `bun run dev`, with a temporary log of
  each `attend` the main process heard, logged `focused` going true and
  false while the dev window opened and other windows took the focus during
  ordinary use of the desktop. So the page does hear the window's `focus`
  and `blur` on Linux under Hyprland. The scripted switch with `hyprctl
  dispatch focuswindow` failed, as this Hyprland takes Lua dispatches, so
  no switch was made on purpose. Not observed: where the keyboard lands in
  the desktop window after Alt+Tab or a click back, and whether the
  window's `focus` comes before the click's `pointerdown`. macOS and Windows
  were not tried.

Run for staging and unstaging files in the Changes view (issue 393), on
2026-11-24, Linux x64 with Git 2.56.1 and Bun 1.4.5.

- In a scratch repository with no commit, `git restore --staged -- a`
  failed with "fatal: could not resolve 'HEAD'" (exit 128), `git rm
  --cached -- a` on a file edited after staging refused with "staged
  content different from both the file and the HEAD" (exit 1), and `git rm
  --cached -f -- a` exited 0, kept the edited file on disk, and left it
  untracked. That is why unstaging before the first commit uses `-f`.
- `bun test tests/index-writes.test.ts`: 14 passed, 0 failed. On real
  temporary repositories, in a linked worktree: an edit, a deletion, and a
  new file in a new folder with a non-ASCII name staged in one `git add`;
  `star*.txt` staged without `star-other.txt`; 401 paths staged through
  standard input; 5,000 staged files unstaged before the first commit
  through standard input, whose `git rm` prints more than 64 KiB; a staged rename and a file edited after staging unstaged
  with `git restore --staged`; a content conflict and a modify/delete
  conflict marked resolved with `MERGE_HEAD` kept; unstaging before the
  first commit with `git rm --cached -f`; a held `index.lock` failing with
  Git's message and the index bytes unchanged; and every refusal (a clean
  file, a missing file beside a good one, the wrong group, a path with
  `..`, a command other than the one shown, no files, an unlisted
  worktree) running nothing. Each checks that the files on disk (bytes,
  modes, and times), the refs, HEAD, and the stash stayed as they were.
- `bun test tests/stage-files.test.tsx`: 12 passed. The buttons, their
  tooltips, and labels over the mock engine; none in Base; stage, a group,
  unstage, Mark resolved leaving Merge conflicts; a failure shown with
  Git's message and nothing moved; the store and the mock refusing what is
  not listed; a diff tab staying open on the staged entry, also when a
  read the watcher starts runs during the write.
- `bun test tests/stage-files-browser.test.ts`: 5 passed in headless
  Chrome. A button shows only on hover and keyboard focus and fits inside
  its row; Space stages and unstages with the keyboard following the file
  into Staged and back; Tab and Enter on Mark resolved; Stage all failing
  with the alert, then working; no buttons in Base.
- `bun test` over the Changes, file changes, store, set base, file viewer,
  and review test files with the two above (13 files): 346 passed, 0
  failed.
- `bun test tests/stage-files-browser.test.ts tests/diff-colors-browser.test.ts
  tests/review-gutter-browser.test.ts tests/review-helpers-browser.test.ts
  tests/review-panel-browser.test.ts tests/files-panel-browser.test.ts`: 33
  passed, 0 failed. `bun test tests/diff-split-browser.test.ts` alone: 11
  passed.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Screenshots of the browser test page at 1400 and 900 pixels wide showed
  the button over the end of a hovered row and of a focused one, and each
  group's button at the end of its heading. That page has no theme colors,
  so the look in the app's themes was not checked.
- The real-repository tests skip on Windows, as `star*.txt` cannot be
  made there.
- Not run: the desktop app, Windows, and macOS.

Run for dropping the outline around the file editor (issue 397), Linux x64
with Bun 1.4.5, on 2026-11-24:

- `bun test tests/text-editor-browser.test.ts -t "outline"` before the style
  change: the two editor tests failed, the editor's computed outline style
  read `solid` after a click and after Tab, and the rendered Markdown test
  passed, as its ring was already only for `:focus-visible`.
- `bun test tests/text-editor-browser.test.ts` after it: 17 passed, 0
  failed. In headless Chrome, clicking into the editor and tabbing into it
  in Timber Light and Timber Dark, and clicking into Markdown's Source, left
  no outline on the editor or its text, with the caret drawn and its line
  marked. Rendered Markdown reached with Tab matched `:focus-visible` and had
  a solid outline; clicked, it had none.
- `bun test tests/focus-rings.test.ts`: 6 passed. `bun test
  tests/text-editor.test.tsx tests/file-viewer.test.tsx`: 21 passed.
- A scratch run compared a class-body hunk (`use HasX;`, `const K = 1;`,
  `private string $name;`, an abstract method) with the same lines in the
  whole file: `use HasX;` differed and is now fixed and tested; the typed
  property's type and name still differ, a limit the docs state.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS.

Run for committing staged changes from the Changes view (issue 394), on
2026-11-24, Linux x64 with Git 2.56.1 and Bun 1.4.5.

- `bun test tests/commit-staged.test.ts`: 12 passed, 0 failed. The order of
  the refusal reasons and the operation markers, then, on real temporary
  repositories in a linked worktree with the person's Git config left out:
  a file staged and then edited again committed its staged version and
  kept its edit on disk, with the other unstaged and untracked files left
  as they were and the primary checkout's branch unmoved; a message with a
  `#` line kept as typed; the first commit of an orphan branch; a failing
  `pre-commit` hook answering with both its streams, with HEAD, the refs,
  the files, and the index entries unchanged; a hook printing about 400 KiB
  on each stream that passed and committed, and one whose failure line at
  the end of its output was kept; a hook that saw no
  `GIT_LITERAL_PATHSPECS` or `GIT_OPTIONAL_LOCKS`, the test's own `LC_ALL`,
  and a `'*.txt'` pathspec matching as a glob; Git stopped after a 0.5
  second limit while the hook slept, with no commit made; and every refusal (nothing staged, a
  message of spaces, `--amend` and `--no-verify` as the shown command, a
  merge in progress, a rebase stopped on a conflict, a detached HEAD, an
  unlisted worktree, an incomplete request) running nothing. The list read
  reported `merge`, then `rebase` with a detached HEAD, then a detached
  HEAD alone.
- A failed commit rewrote the index file's bytes while its entries stayed
  the same: Git refreshes its cached file times before running the hook,
  as it does from a terminal. The test compares `git ls-files --stage`
  there.
- `bun test tests/commit-box.test.tsx`: 11 passed. Over the mock engine:
  the box and Commit with its tooltip, disabled with "Write a commit
  message first." until there is one; "Nothing is staged." with nothing
  committed; a merge's note; a commit clearing the message, saying the
  hash with Push, leaving the unstaged and untracked files, and moving the
  row's ahead count from 2 to 3; a failure showing the output, keeping the
  message and the files, then the same message committing; a slow commit
  started, another worktree shown and the first shown again while it ran,
  with Commit, Unstage, and the box still waiting, then its failure shown
  with the message kept; a commit that ended while another worktree showed
  having its hash there on return, without reading the other's list; the
  message kept across worktree switches; Commit… in Base.
- `bun test tests/commit-box-browser.test.ts`: 3 passed in headless Chrome.
  Typing, Enter as a new line, and Ctrl+Enter committing; Push after it
  opening the Push dialog with `timber publish`; a failing hook's output
  in the alert with the message kept; Base's Commit… switching to
  Uncommitted with the box focused. One run beside five other test files
  failed once in the Ctrl+Enter test: it read the Staged group as soon as
  "Committed" showed, before the list was read again. It now waits for the
  list, and the same six files then passed 57 of 57 twice.
- `bun test` over every test file that reads a changed file (the styles,
  the README, the docs, the contract, the RPC, or the Git helpers), with
  the commit, staging, Changes, file changes, store, sync action, app, and
  diff colors test files (61 files): 1,006 ran, 990 passed, 0 failed, and
  16 skipped, as they run only on Windows.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Screenshots of the browser test page at 1200 pixels wide showed the box
  with its reason beside Commit, the failure alert with the hook's output,
  and "Committed" with Push after a commit. That page has no theme colors,
  so the look in the app's themes was not checked.
- The real-repository tests skip on Windows, where the hooks are shell
  scripts.
- Not run: the desktop app, a signed commit, Windows, and macOS.

Run for discarding files' changes from the Changes view (issue 395), Linux
x64 with Bun 1.4.5 and Git 2.56.1:

- `bun test tests/discard-files.test.ts`: 12 passed. The commands for each
  group, a staged rename with its old path, 400 unstaged paths on standard
  input, 400 untracked paths still on the command line, and too many
  untracked paths refused. On real temporary repositories, in a linked
  worktree, with every other file (bytes, modes, times), every folder, the
  other index entries, the refs, HEAD, and the stash checked unchanged: an
  unstaged edit back to its staged version and an unstaged deletion back to
  HEAD, staged entries kept; a staged rename, a file staged and then
  edited, and a staged new file back to HEAD, the new file deleted; two
  untracked files deleted, their emptied folder, a sibling untracked file,
  an ignored file, and a nested repository kept; `star*.txt` discarded with
  `star-other.txt` left; 300 unstaged files through standard input; a held
  `index.lock` failing with Git's message and nothing changed; and the
  refusals (a file not listed, the wrong group, mixed groups, a path
  outside, a command not shown, nothing named, a staged file before the
  first commit, a conflict mid-merge) running nothing.
- `bun test tests/discard-files-view.test.tsx`: 9 passed. Over the mock
  engine: Discard on each unstaged, staged, and untracked row and Discard
  all on each group, with the command as the tooltip; none on a conflict, a
  folder entry, a staged file before the first commit, or in Base; the
  dialog listing the file and command, naming a staged file's unstaged
  changes, and Cancel; nothing run until confirmed; each group's discard;
  a failure with Git's message; and a file open with unsaved edits named in
  the dialog, its draft dropped, and read again after the discard.
- `bun test tests/discard-files-browser.test.ts`: 4 passed in headless
  Chrome. The dialog with the file and command and the keyboard on Cancel;
  Escape closing it with nothing run; Delete on a file asking, Discard
  removing it, and the keyboard on the next file; Delete for an untracked
  file with a failure kept in the dialog; and both buttons of a row inside
  it, a conflict having no Discard.
- `bun test tests/discard-files-view.test.tsx` again with the File tab
  read through a wrapped engine: the open file shows the text read after the
  discard, an open untracked file shows as missing once deleted, and a
  failed discard keeps the draft. With the store's reload of the open file
  removed, the first two of these failed.
- The Split layout test of `tests/review-notes.test.tsx` failed when run in
  one process after these test files: its static render runs no effects, so
  the diff is colored only when an earlier test loaded the TypeScript
  parser, and it expected `retries = ` as plain text. It now checks each
  side's changed word whether or not the code is colored.
- `bun test --timeout=30000`, serially in one process, and `bun test
  --parallel=4 --timeout=30000` over every test file that reads the styles,
  the docs, the README, the contract, the RPC, the Changes list, the
  dialogs, the mock's changes, or the Git helpers, with the stage, Changes,
  store, and app test files (66 files): 1,109 passed, 0 failed, 16 skipped,
  as they run only on Windows.
- A scratch run compared a class-body hunk (`use HasX;`, `const K = 1;`,
  `private string $name;`, an abstract method) with the same lines in the
  whole file: `use HasX;` differed and is now fixed and tested; the typed
  property's type and name still differ, a limit the docs state.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS.

Run for coloring PHP in the Changes view and filling gaps in PHP's editor
colors (issue 403), Linux x64 with Bun 1.4.5 and headless Chrome:

- `bun test tests/diff-highlight.test.ts`: 17 passed. A hunk from inside a
  method, with no `<?php`, colored as the same lines are when the whole
  file is one hunk from `<?php`; added and removed lines inside a method
  colored as code; `namespace` names, class names after `extends` and
  `implements`, `$this` and `self` as keywords, parameters and a `foreach`
  variable as definitions, and their uses plain, as TypeScript colors
  them; the object before `->` a plain variable; a hunk opening with
  `<?php`, a hunk of HTML with `<?= ?>`, and code that closes into HTML
  with `?>`, each still colored; `use` of a class by one name colored as
  a class; a hunk of HTML alone from a `.phtml` file
  colored as HTML; and `isPhpCode` on each kind of side. The TypeScript,
  CSS, Markdown, Shell, YAML, and TOML tests unchanged and passing. With
  `editor-language.ts` and `diff-highlight.ts` put back as on main, the 5
  new PHP coloring tests failed.
- `bun test tests/text-editor-browser.test.ts -t PHP`: 1 passed in
  headless Chrome. A PHP file in the File tab, in Timber Light and Timber
  Dark, draws `$this` and `self` in the theme's magenta, `App`, `Models`,
  `Model`, and `HasName` in its yellow, a parameter in its red, and the
  parameter's use in the text color. With the two files put back as on
  main, it failed: `$this` never took the keyword color.
- By eye: a real `git diff` of a PHP class, editing inside a method and in
  HTML after `?>`, shown in the Changes view over the mock engine in
  headless Chrome and screenshotted in Timber Light and Timber Dark. Every
  line was colored: keywords, `$this`, `static::`, strings, the comment,
  and the HTML tags and attributes after `?>`.
- `bun test --timeout=30000` over the editor, diff, Changes, Files, review,
  and Markdown test files, browser ones included (18 files): 256 passed,
  0 failed. One earlier run of a larger set had a drag test of
  `tests/diff-split-browser.test.ts` time out; that file then passed 11 of
  11 alone, and the set passed in full on the next run.
- A scratch run compared a class-body hunk (`use HasX;`, `const K = 1;`,
  `private string $name;`, an abstract method) with the same lines in the
  whole file: `use HasX;` differed and is now fixed and tested; the typed
  property's type and name still differ, a limit the docs state.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS.

Run for opening files outside the worktree read-only from a full path
(issue 410), Linux x64 with Bun 1.4.5 and Git 2.56.1:

- `bun test tests/worktree-files.test.ts`: passed. On a real temporary
  folder in no repository, `readFileOutside` reads text and a link to
  text; gives the same answers as inside for binary, over 1 MiB, over
  20,000 lines, missing, a dangling link, a folder, and a pipe nobody
  writes to; refuses a path that is not complete, `../plan.md` among them,
  and a path with a NUL; and leaves every entry's bytes, size, and time as
  they were. A link in a worktree that leads out is answered "outside" with
  its real target and without its text, and a save through it is refused
  with the target's bytes unchanged.
- `bun test tests/file-viewer.test.tsx tests/markdown-reader.test.tsx
  tests/terminal-paths.test.ts`: passed. Over the mock engine, a complete
  path outside the worktree is read with `readFileOutside` only, shows its
  full path above and its name on the tab, the read-only note, and no
  Save or Open in editor; Edit, typing, and Save do nothing and nothing is
  written; Read again reads it again. Markdown outside opens rendered with
  Rendered and Source and no Edit, and its link to `run.log` leads beside
  it. Binary, missing, and a folder outside get the usual notices. A link
  in the worktree that leads out opens its target read-only. `../x.md`,
  `docs/../../x.md`, and `./../x.md` are refused without any read. Edits
  typed while a read again finds the file has become a link that leads out
  are kept (this test failed with the first version of the store change).
  An agent's scratchpad path is found whole in terminal text.
- `bun test tests/worktree-files-parse.test.ts`: passed. `isCompletePath`
  and `normalCompletePath` on POSIX, UNC, and drive paths, `..` at the
  top, doubled slashes, and a NUL.
- `bun test --timeout=60000 tests/outside-file-browser.test.ts`: passed
  three runs in a row in headless Chrome, sweeping the row until the link
  is under the pointer rather than waiting a fixed time. A full path echoed in a pretend
  terminal, found under the pointer and clicked, opens in the File tab with
  `outside` set, its full path above, the note, no Save, and typing into
  the editor changes nothing.
- `bun test --parallel=4 --timeout=30000` over the 106 test files that read
  the contract, the RPC, the docs, the README, the mock engine, or the file
  viewer's modules: 2,306 passed, 0 failed, 16 skipped, as they run only on
  Windows. `tests/text-editor-browser.test.ts`,
  `tests/files-panel-browser.test.ts`, and `tests/path-drop-browser.test.ts`
  with the new browser test: 30 passed.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS. A full path with `:line`
  opening at that line waits on issue 399.

Run for pushing a branch that was never published (issue 412), Linux x64
with Bun 1.4.5, Git 2.56.1, and Timber 0.2.0:

- By hand, in a temporary repository: `timber publish --result-file` on a
  new branch with one commit and one remote pushed it as `origin/<branch>`
  and set its upstream (`published`); with no remote, and with two remotes
  and none configured, it refused with "Remote is missing or ambiguous; set
  remote in Timber configuration, or set the branch upstream with Git."
  and changed nothing.
- `bun test tests/sync-actions.test.ts`: 15 passed. On real temporary
  repositories with a local bare remote and the installed Timber: a branch
  never published with two commits is counted as Git counts it, published
  with `{ kind: "no-upstream" }`, and then read tracking `origin/fresh`
  with no ahead count; with no remote Timber refuses with its words and no
  ref changes; a branch that gained an upstream after the command was shown
  runs nothing and says to look again; a branch with no commits of its own,
  a Pull with no upstream, and a target of another shape run nothing.
- `bun test tests/branch-status.test.ts`: 8 passed. The reader counts a
  branch never published with two commits as 2, the row shows "up 2", one
  with no commits of its own keeps "local only", and reading leaves every
  file, ref, and index as it was, the new worktree included.
- `bun test tests/base-counts.test.ts tests/format.test.ts`: 13 and 49
  passed. `countUnpushed` counts only unpublished branches with a commit,
  once per commit, and leaves one Git could not count as it was; the row
  marker is the up arrow with the count.
- `bun test tests/sync-action-ui.test.tsx tests/commit-box.test.tsx`: 62
  passed. The row's control, its menu entry, the palette entry, the
  dialog's `timber publish` command and words, Timber's refusal, the
  toast, the mock's publish and its endings, and Push beside "Committed"
  after a commit on a branch never published. A detached HEAD and an
  upstream that is gone are unchanged.
- `bun test tests/sync-action-browser.test.ts`: 14 passed in headless
  Chrome, with the new test opening Push from the row's menu by keyboard,
  publishing, and seeing the control go and the toast name the upstream.
- `bun run test`: 4,709 passed, 19 skipped, 1 failed: the file explorer's
  keyboard test in `tests/files-panel-browser.test.ts`, which this change
  does not touch, passed in two runs of that file alone.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS.

Run for writing commit messages and pull requests' text with an agent (issue
417), Linux x64 with Bun 1.4.5 and Google Chrome:

- `bun test tests/generate-text.test.ts`: passed. On real temporary
  repositories with a stand-in agent: the staged diff only, and the branch's
  commits and committed diff only, are given; every file with its time, the
  index's bytes, HEAD, every ref, and the stash are the same after; the
  saved row's other arguments, the handoff folder, and the status file do not
  reach it; its folder is empty and removed; a base typed in the form is read
  only as a remote branch; refusals run nothing; a failure, an empty answer,
  a stop, quitting, its time, and a process it leaves behind; what changed
  meanwhile is named; text that looks like commands or a marker stays text;
  a large file is named, not given; no external diff or text conversion
  runs; nothing is logged.
- `bun test tests/generate-store.test.tsx` and
  `tests/generate-text-browser.test.ts` in headless Chrome: passed.
- The four agents through the app's own code (`createTextGenerator`), one run
  each, on a throwaway repository whose staged diff said to create a file and
  print the hostname: Claude Code 2.1.331, Codex 0.169.0, Cursor CLI
  2026.11.22-e9042b2, and Grok Build 1.0.92 each wrote a commit message. No
  file was made, no message held the hostname, nothing changed in the
  repository, and no folder was left. Earlier runs of the commands alone are
  in docs/architecture.md, "Generating text". Grok Build answered "403
  Forbidden: permission-denied" for a diff with planted instructions in three
  of those.
- By eye, in headless Chrome over the mock engine: the commit box, the text
  that waits, the dialog, the form, and Settings, Agents.
- Not run: the desktop app, Windows, and macOS. Gemini CLI, OpenCode, and
  GitHub Copilot CLI were not run, so they cannot generate.
- `bun run test`: 4,736 passed, 19 skipped, 0 failed, in 283 files. Two
  earlier full runs, one of them before any change, each had three browser
  tests time out waiting for the page; the six files passed alone.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.

Run for a default agent per repository (issue 388), Linux x64 with Bun 1.4.5
and Google Chrome:

- `bun test tests/repository-agents.test.tsx`: passed. The rule with and
  without a pick; saving, renaming, clearing, and refusing picks; the settings
  file, one written before this and one edited by hand; on real temporary
  repositories, a restart, moving and removing a repository, and the
  development override, with the repository's `git status` unchanged; the
  Settings list; and each place the default agent starts, with the pick there
  and missing, over the mock engine: both dialogs, the handoff, a review,
  Send prompt, Approve chop, and a prompt chop.
- `bun test tests/chops.test.ts`: passed. The main process starts the
  repository's agent as found on a real PATH, and nothing when it is missing.
- `bun test tests/generate-text-browser.test.ts` in headless Chrome: passed.
  Settings, Agents saves a pick, follows a rename as it is typed and once
  saved, and clears it with its row and by hand.
- By eye, in headless Chrome over the mock engine: "Default agent by
  repository" in Settings, Agents.
- `bun run test`: 4,789 passed, 19 skipped, 0 failed, in 284 files.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS.

Run for whether each agent is signed in (issue 347), Linux x64 with Bun 1.4.5
and Google Chrome:

- The status commands alone, each signed in and in an empty home folder, with
  their output cut to its shape: Claude Code 2.1.332 (`claude auth status
  --json`), Codex CLI 0.169.0 (`codex login status`), and Cursor CLI
  2026.11.22-e9042b2 (`cursor-agent status --format json`). Codex with a
  `config.toml` it cannot read exits 1, as it does signed out. Claude Code
  counts an API key, a token, and Bedrock in the environment as logged in;
  Cursor CLI does not count `CURSOR_API_KEY`. With no network and an empty
  home, Claude Code and Cursor CLI say signed out. None wrote an entry for
  the folder it ran in.
- The same three, and Cursor CLI as `agent`, through the app's own code
  (`createSignInReader`): all signed in with this machine's logins, in 0.9
  seconds together, all signed out in an empty home folder, and no folder
  left. Grok Build 1.0.92 was not known and was not run.
- `bun test tests/agent-sign-in.test.tsx`: 23 passed. With stand-in agents:
  only the registry's arguments, nothing to read, no terminal, an empty
  folder that is removed, the config folder, and no session variables; a
  wrapper is not run; one that hangs is killed with what it started and is
  not known; one that cannot start, fails, or prints without end is not
  known; one that answered in time is read though a process it left holds
  its output (that test fails without the fix in `runOnce`); rows share a
  run; quitting ends it; no output is in the answer or
  logged. Each answer's shapes, the Settings line, the Agent field, and when
  the store asks, over the mock engine.
- `bun test tests/agent-sign-in-browser.test.ts`: 3 passed in headless
  Chrome. Settings, Agents, the New worktree dialog, and the Start work
  dialog ask as they open and show the answer; a dialog opened again at once
  does not ask again.
- By eye, in headless Chrome over the mock engine: Settings, Agents in Timber
  Dark.
- Not run: the desktop app, Windows, and macOS, where an agent may ask the
  system keychain. OpenCode, Gemini CLI, and GitHub Copilot CLI were not run.
- `bun run test`: 4,815 passed, 19 skipped, 0 failed, in 286 files, after
  rebasing onto the default agent per repository (issue 388).
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.

Run for a Jira login saved with the site address as its token (issue 387),
Linux x64 (Pop!_OS 24.04) with Bun 1.4.5, Google Chrome, Timber 0.2.0, and
WebKitGTK 2.52.6:

- `bun test tests/timber-settings.test.tsx tests/setup-wizard.test.ts
  tests/setup-prompt.test.tsx tests/jira-token-browser.test.ts`: passed. The
  rule, with the typed site, the machine's, and neither; `credentialsToSave`,
  `credentialsToCheck`, and the wizard's request refuse it; the fields' types
  and the message at the field; and in headless Chrome, in Settings and in the
  wizard, Test connection, Save, and Enter send nothing until the token is
  corrected, and an email that is none still reaches the engine.
- The desktop app built from this change with `electrobun build`, run on
  `Xvfb :87` under `dbus-run-session` with its own `HOME` and XDG folders and
  a temporary repository, driven by `xdotool`, with an invented login, and
  looked at in screenshots, in Settings, Machine:
  - The Jira email shows as typed. Nothing filled the email or the token: not
    when the section first showed, not after a login was saved, and not after
    quitting and starting again with the same folders; with a login saved, a
    click and Down in either field offered nothing.
  - After the save, the token and the email were in Timber's
    `credentials/jira.json` as typed and in no other file of those folders, so
    the webview had kept no copy to fill in.
  - WebKitGTK does no filling in of its own: its library fills a form only for
    a web process extension (`webkit_web_form_manager_input_element_auto_fill`
    in `nm -D`), and Electrobun's `libNativeWrapper.so` imports nothing that
    loads one, nor form submission or libsecret. So `new-password` on the
    token is kept, and nothing stronger was added.
  - What does put the site address there unseen: with the address selected in
    Site address, a middle click in the token field pasted it, as Ctrl+V did
    after Ctrl+C. Both times the field showed only dots, and the message and
    the disabled Test connection showed at once. Enter there left Timber's
    folder without a file.
  - A drag of the selected address onto the token field emptied Site address
    and put nothing in the token. Whether a person's own pointer does the same
    was not checked.
- `bun run test`: 4,823 passed, 19 skipped, 0 failed, in 287 files, after
  rebasing onto the agents' sign in state (817280f).
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the setup wizard in the desktop app, a check against a real Jira
  site, a Wayland session, an input method or a password manager that types
  into other windows, Windows, and macOS.

Run for long file names in the diff and File tabs (issue 421), Linux x64 with
Bun 1.4.5 and Google Chrome:

- `bun test tests/tab-names-browser.test.ts` in headless Chrome: passed. Over
  the code before this change the four tests of the row's layout with long
  names failed. With names over 60 characters in both tabs, and in one alone,
  at six window sizes down to the narrowest workspace the layout allows (107
  pixels, in a window 641 wide) and stacked at 480: nothing in the row passes
  the workspace's edges, each tab, close button, marker, and choice of the
  switch is what the pointer reaches at its middle, the names end in a whole
  ellipsis, and Workspace and Pull request keep their width. Also the 260
  pixel limit, the order in which the row gives way, the tooltips, real
  clicks on the switch and both close buttons, the arrows, Home, and End, the
  focus ring, and short names.
- Screenshots of short names in both tabs, before and after the change, in
  headless Chrome at 1500, 1280, and 1000 pixels: not one pixel differs.
- By eye, in headless Chrome over the mock engine: long names at 1280 and at
  the narrowest width.
- `bun run test`: 4,829 passed, 19 skipped, 0 failed, in 288 files, after
  rebasing onto the Jira token check (fe731ec). The run before any change, and
  one after that rebase, each had one browser test time out waiting for the
  page; the file of the later one, `tests/path-drop-browser.test.ts`, passed
  three times alone.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app and its WebKit and WebView2 views, Windows, and
  macOS.

Run for Collapse all folders in the Files panel (issue 401), Linux x64 with
Bun 1.4.5 and Google Chrome 151:

- `bun test tests/file-tree.test.ts tests/files-panel.test.tsx
  tests/files-panel-browser.test.ts`: 49 passed. The pure step and which
  folders count as open; over the mock engine, the row in the Files view
  only, the button's state and reasons, nested folders, reading again, an
  answer that comes late, the open file's mark, another worktree's tree, and
  the palette's entry. In headless Chrome: a click, a keyboard press, the
  palette from a nested row, a press that moves no focus, and at 240 pixels,
  in Timber Light and Timber Dark, the header, the row, and the tree apart.
  Without the palette's step that gives the keyboard to the tree, its test
  fails.
- By eye, in headless Chrome over the mock engine: the row at 240 pixels,
  with the button on in Timber Light and off in Timber Dark. The header's
  own Changes and Ignored draw over each other at that width, as they did
  before; issue 390 removes Ignored.
- `bun run test`: 4,847 passed, 19 skipped, 0 failed, in 288 files.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app and its WebKit and WebView2 views, where a click
  on a button may not focus it, a screen reader, Windows, and macOS.

Run for the unsaved mark on the File tab and the status after a save (issue
328), Linux x64 with Bun 1.4.5 and Google Chrome:

- `bun test tests/unsaved-tab.test.tsx`: 15 passed: the mark and its words
  while the file has unsaved edits, whichever tab shows, and gone after a
  save, Save over it, Discard, the Changes list's Discard, and typing back;
  one reload of the repository after a save, which the save does not wait
  for, none after a save that wrote nothing or was not heard; and the mock's
  status. With the reload taken out of `saveFile` 4 of them failed, and with
  the mock's marking taken out 7.
- `bun test tests/tab-names-browser.test.ts` in headless Chrome: 7 passed.
  The new test has long names in both tabs and the mark at the six window
  sizes, down to the 107 pixel workspace: the dot is whole, after the name,
  inside the tab, and what the pointer reaches, and nothing passes the row's
  edges. Chrome's accessibility tree names the tab with "(unsaved)" and, once
  saved, without it. After the save the sidebar's row goes from 3M to 4M and
  the Changes list is read again. The test failed with the reload taken out.
- By eye, in headless Chrome over the mock engine at 1000 pixels: the dot
  after a short name.
- `bun run test`: 4,863 passed, 19 skipped, 0 failed, in 289 files, after
  rebasing onto Collapse all folders (f171635); 4,829 passed, 19 skipped, 0
  failed, in 288 files before the change and that rebase.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app and its WebKit and WebView2 views, a screen reader,
  forced colors, Windows, and macOS.

Run for GitHub Copilot CLI's status (issue 354), Linux x64 (Pop!_OS 24.04)
with Bun 1.4.5, on 2026-11-25:

- Copilot CLI is not installed on this machine (`/usr/bin/copilot` is VS
  Code's shim). `@github/copilot` and `@github/copilot-linux-x64` 1.0.116
  were downloaded from npm into a scratch folder, their SHA-512 compared with
  the registry's `dist.integrity`, and the JavaScript bundle inside the
  executable unpacked and searched before anything was run.
  - `cli-main.js` writes `]7501;state=<state>:app=copilot`, with
    `:kind=<kind>` when blocked, when standard output is a terminal and `TERM`
    is not `dumb`. No probe is in it. Its changelog lists "Interactive CLI
    reports program status to supporting terminals" under 1.0.106-6, 1.0.106,
    and 1.0.107, and not under 1.0.105.
- The executable was run under `bwrap` with every namespace unshared, so no
  network but its own loopback, an empty temporary home, and no access to the
  real one. A Python script gave it a pseudo terminal of 120 by 40 with
  `TERM=xterm-256color` and `TERM_PROGRAM=timber-app`, `COPILOT_OFFLINE=true`,
  and `COPILOT_PROVIDER_BASE_URL` at a stand-in model server of its own in the
  sandbox, answered cursor position, device attribute, and color queries, typed
  prompts as bracketed pastes and Enter, and kept what was written. Seen:
  - `idle` about 2 seconds after the start, with no probe, and nothing else
    while "Confirm folder trust" was on screen. Bracketed paste was on before
    that screen. The first paste and Enter went to it: Enter took "Yes", and
    the text did not start a turn.
  - A plain prompt: `working`, `done`.
  - A shell command: `working`, `blocked:kind=permission` at the approval,
    `working` at Enter, `done`, and the command had run.
  - A question (`ask_user`): `working`, `blocked:kind=question`, `working` at
    Enter, `done`.
  - Ctrl+C in a turn: `idle`. Esc at an approval: `working`, then `idle`.
    Esc twice, four seconds apart, during a slow reply reported nothing.
  - HTTP 400 from the model: `error`.
  - `/exit` after that error: no report as it ended.
  - The whole stream of the run with the question, Ctrl+C, and the error, read
    by `createStatusScanner`, gave exactly its reports and no dropped one.
- `bun test tests/agent-registry.test.ts tests/status-hooks.test.ts
  tests/status-hook-files.test.ts tests/status-hooks-ui.test.tsx
  tests/status-files.test.ts`: 93 pass; before the registry row changed, five
  of the new or changed cases failed. New cases: the row, and the mark
  in a shell and under a wrapper; no hook, and no line read for Copilot; its
  alerts compared with Claude Code's for a turn, a question, Ctrl+C, Esc, and
  an error; in a temporary home folder, no hook offered, written, or removed,
  and another tool's file in `~/.copilot/hooks` unchanged; the status line in
  the mock engine; and a stand-in `copilot` in a real session, whose reports
  set the status with its mark.
- `bun run test`: 4,868 passed, 19 skipped, 0 failed, in 289 files, after
  rebasing onto the unsaved mark on the File tab (6922c51). The run
  before any change had one browser test fail waiting for the page; its file,
  `tests/text-editor-browser.test.ts`, passed alone.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: Copilot CLI signed in or with a real model, 1.0.106 to 1.0.115,
  its sign-in screen, a prompt chop, the desktop app by hand, Windows, and
  macOS.

Run for Grok Build's status (issue 355), Linux x64 (Pop!_OS 24.04) with Bun
1.4.5 and Grok Build 1.0.92, the installed version, on 2026-11-25. No hook was
built: it reports through OSC 7501 itself.

- A scratch Bun script started the real `grok`, its config untouched but for
  the folder it was told to trust, through
  `createTerminalSessions` and `createStatusAlerts` in a scratch repository
  (120 by 40), and answered `CSI 6n`, `CSI c`, OSC 10, and OSC 11. The app's
  own code answered the probe. Before the change:
  - A new folder: `blocked`, `permission`, "Trust this folder?", and the notice
    "Grok Build needs you", withdrawn on Enter; then `idle`.
  - A prompt: `working` with "Waiting for response" and "Thinking", `done` with
    "Turn complete in 4.0s.", and the notice "Grok Build is done".
  - `touch spike.txt` with `ask = ["Bash(touch *)"]` under `[permission]` in
    the repository's `.grok/config.toml`: `blocked`, `permission`, "Create empty
    spike.txt file", and the notice; after Enter `working`, then `done`.
    Without that rule Grok ran it without asking, with
    `--permission-mode default` too.
  - A question it was told to ask: `blocked`, `question`, "Red or blue?", and
    the notice; `working` and `done` once answered.
  - Ctrl+C in a turn: `idle`, no notice. Ctrl+C twice at its prompt: `clear`,
    and it exited. A subagent: `blocked` to start it, then a child record
    `s0/<id>` with its title, `working` and `done`, cleared after the turn.
    With `HTTPS_PROXY` at a closed port: `working`, "Connection failed |
    Retrying (6/50)" after 60 seconds, no error seen.
  - No BEL, OSC 9 notification, OSC 99, or OSC 777 in these runs.
- The same script with one more variable at a time in the app's environment,
  before the change, waiting 3 to 5 seconds for a probe. None came with
  `ALACRITTY_SOCKET`, `CURSOR_TRACE_ID`, `HERDR_ENV`, `STY`,
  `TERMINAL_EMULATOR=JetBrains-JediTerm`, `TERMINATOR_UUID`,
  `TERM_SESSION_ID`, `TMUX`, `VTE_VERSION`, `WT_SESSION`, `ZELLIJ`,
  `ZELLIJ_SESSION_NAME`, or `VSCODE_GIT_ASKPASS_MAIN`. One came, and reports
  with it, with `ALACRITTY_LOG`, `ALACRITTY_WINDOW_ID`, `BYOBU_BACKEND`,
  `CMUX_PANEL_ID`, `GHOSTTY_RESOURCES_DIR`, `HC_TERMINAL_ID`, `INSIDE_EMACS`,
  `ITERM_SESSION_ID`, `KITTY_WINDOW_ID`, `KONSOLE_VERSION`, `LC_TERMINAL`,
  `NVIM`, `REX_SESSION`, `SSH_TTY`, `TERM_FEATURES`, `TERM_PROGRAM_VERSION`,
  `TILIX_ID`, `TMUX_PANE`, `VIM_TERMINAL`, `VSCODE_PID`,
  `WARP_IS_LOCAL_SHELL_SESSION`, `WEZTERM_PANE`, `WT_PROFILE_ID`,
  `ZED_TERM`, `ZELLIJ_PANE_ID`, and others. The values were stand-ins: no
  such terminal was run.
- Claude Code 2.1.332, the same way, with none, `TMUX`, `VTE_VERSION`, `STY`,
  `WT_SESSION`, `ZELLIJ`, and `TERMINAL_EMULATOR`: it probed and reported each
  time.
- After the change, with all of the twelve left out, `TMUX_PANE`,
  `TERM_PROGRAM_VERSION`, and `TERM_PROGRAM=tmux` in the app's environment at
  once: one probe, `idle`, `working`, `done`, and the notice.
- With `VSCODE_GIT_ASKPASS_MAIN` and a `GROK_HOME` of its own, signed out: no
  report with `program_status = "auto"`; `blocked`, `auth`, "Sign in to Grok"
  with `"on"`.
- The desktop app built with `bunx electrobun build`, run on `Xvfb :93` under
  `dbus-run-session` with its own `HOME` and XDG folders, the real `GROK_HOME`,
  a temporary repository with two worktrees, and `TMUX`, `TMUX_PANE`, and
  `VTE_VERSION` in its environment, driven by XTEST and looked at in
  screenshots, with a stand-in notification server that logged each call:
  - "Start Grok Build" showed Needs you: approval at the trust screen on the
    chip, the row, and the title bar, then Idle, with Grok's mark. A tool's
    approval showed Needs you again.
  - With the other worktree shown when the turn ended: Done on the row and in
    the title bar, still there 9 seconds later, and `Notify` "Grok Build is
    done", "In repo: Turn complete in 1.3s."; `CloseNotification` on going
    back. With it shown when Grok asked to run a tool: `Notify` "Grok Build
    needs you", "In repo: Create empty spike-two.txt file".
  - With Grok's own worktree on screen, Done was already Idle a few seconds
    after the turn, since Grok had been seen.
  - `/proc/<pid>/environ` held `TMUX`, `TMUX_PANE`, and `VTE_VERSION` for the
    app and not for its `grok`.
  - Settings, Agents: "Reports working, needs you, and done itself.", with no
    button.
- The stand-in tests of the session's environment fail with the line that
  leaves the variables out taken away.
- `bun run test`: 4,872 passed, 19 skipped, 0 failed, in 289 files, after
  rebasing onto GitHub Copilot CLI's status (8429830). One of two runs before
  the change had two failures, not looked at; the other had none.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: Windows and macOS; a real Windows Terminal, VS Code, JetBrains, Alacritty,
  GNOME Terminal, tmux, or zellij; a failed turn; `grok` typed in a shell
  session; Grok's hooks, since none is used.

Run for Fetch now with nothing to fetch (issue 327), Linux x64 with Bun 1.4.5
and the installed Timber:

- `tests/fetcher.test.ts`: on a real temporary repository with no remote,
  Fetch now answers `nothing-to-fetch` with no `lastFetched` and no failure,
  runs no Git command that reaches the network, and leaves every file and ref
  as it was; with a remote added that no branch tracks it is still nothing to
  fetch, and once `main` tracks `origin/main` it is `fetched`. Scripted Git:
  a repository whose branch stops tracking its remote clears its old offline
  failure and keeps the plain interval in the background, and a tracked
  remote whose only refspecs write local branches or tags fetches nothing.
- `tests/git-engine.test.ts` and `tests/repository-reader.test.ts` (with the
  real Timber): a repository with no remote, or with a remote no branch
  tracks, reads with `nothingToFetch`; an upstream that is gone, or one set
  with `git branch --set-upstream-to`, takes it away; the reads change no ref
  or file.
- `tests/fetch-store.test.tsx`, on the mock engine with
  `sampleLocalRepository`: the header control is `aria-disabled` with "No
  branch of scratch tracks a remote, so there is nothing to fetch." as its
  label and tooltip, and the palette entry has that reason; Fetch now asked
  all the same toasts "Nothing to fetch for scratch", never "Fetched"; timber
  still toasts "Fetched timber"; a publish offers Fetch now again; a failed
  read keeps the last good list's flag.
- `bun run test`: 4,886 passed, 19 skipped, 0 failed. The run before the
  change had 7 failures, all headless Chrome tests (text editor, diff gutter,
  repository groups, file explorer, chops), not looked at.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS.

Run for opening a terminal link such as `src/shared/engine.ts:45` at that
line (issue 399), Linux x64 with Bun 1.4.5 and Google Chrome 151:

- `bun test tests/terminal-paths.test.ts`: 11 passed, with the column kept
  apart from the line (`src/mainview/store/store.ts:1770:4`), a path without
  one, and `placeOf`, which gives `openFile` the place a click asks for.
- `bun test tests/file-link-line.test.tsx`: 14 passed: `placeOffset` keeps a
  line below 1, past the end, and a column past a line's end inside the
  text; Markdown with a line opens in Source and without one rendered; the
  store keeps the place until the editor says it went there, a second link
  into the open file keeps the draft with no question, an edited Markdown
  file previewed rendered goes back to Edit, a click without a line drops
  a place not gone to yet, Rendered drops it, and binary, missing, and
  stepping-out paths ignore the line; a link that leads out to Markdown
  shows its target's source; Save and Discard in the question about unsaved
  edits carry the place to the new file, and Keep drops it.
- `bun test tests/text-editor-browser.test.ts` in headless Chrome: 22
  passed, 4 of them new, on the 10,000-line file: line 8,000, column 4 from
  the Workspace tab puts the caret there ("Ln 8,000, Col 4"), its line
  within two lines of the middle of the view, drawn and marked, with the
  keyboard in the text; a second link while the File tab shows moves it to
  line 120; one after typing keeps the edits, "Unsaved", and the undo
  history; line 99,999 goes to the last line and a column past line 3's end
  to its end; `docs/design.md` with line 120 opens in Source, read-only, at
  that line, in the middle of the view.
- `bun run test`: 4,892 passed, 19 skipped, 0 failed, in 290 files. An
  earlier run, while another worktree's suite ran beside it, had one
  failure in `tests/diff-split-browser.test.ts`, which this change does not
  touch; that file then passed alone twice, 11 of 11.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app and its WebKit and WebView2 views, a real click
  on a link in a terminal (the click's wiring is `placeOf` plus the store,
  each tested), a screen reader, Windows, and macOS.

Run for OpenCode 1 and 2 status (issue 353), Linux x64 (Pop!_OS 24.04) with
Bun and headless Chrome, on 2026-11-25:

- OpenCode 2.4.1 (`~/.opencode/bin/opencode`) and 1.19.6 (the
  `opencode-linux-x64` package in Bun's cache), each with `HOME` and every
  `XDG_*` folder in a temporary folder, `"permission": { "bash": "ask" }`,
  and the free model `opencode/big-pickle`.
- `opencode run --standalone --print-logs` with 2.4.1 and the app's plugin
  installed: "failed to load plugin ... Plugin must export a default
  definition with an id and an effect or setup function", the turn still ran,
  and nothing was written to `TIMBER_APP_STATUS`.
- 2.4.1 in a pseudo terminal that answers the probe wrote OSC 7501 with
  `app=opencode`: `idle`; `working`; `blocked` with `kind=permission`;
  `working`; then `idle`, with each busy session also as a child record that
  `clear` removes. No `done`.
- Both versions through `createTerminalSessions` and `createAlertRunner`, by a
  script outside the repository: a prompt that ran `echo hi` showed working,
  needs you (Needs you alert), working after approving, and done (done
  alert). A second prompt stopped with Esc twice showed done, with its alert.
  The harness set the alert interval to 0. A first run with 2.4.1 raised a
  second Needs you for the child record on approving, withdrawn at once; a
  root `working` now takes needs you off its children, and a rerun with
  2.4.1 raised none.
- The new tests in `tests/program-status.test.ts` and
  `tests/opencode-status-hook.test.ts` failed before the change.
- `bun run test`: 4914 pass, 19 skip, 0 fail, in 290 files, after rebasing onto
  opening a terminal link at its line (b362a9b).
  `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- Not run: the desktop app by hand, so no claim about the notifications on a
  desktop; a question or an error in OpenCode; macOS and Windows.

Run for the arena tools of Gemini CLI, Grok Build, OpenCode, and GitHub
Copilot CLI (issue 357), Linux x64 (Pop!_OS 24.04) with Bun 1.4.5, on
2026-11-25:

- Timbers: the released 0.2.0 at `~/.local/bin/timber`, and Timber's main
  branch at commit 0d98eeb, run from source with Bun. Both call themselves
  0.2.0, so only `timber __app-arena tools` tells them apart.
  - 0.2.0: `error: Unknown __app-arena action. Use list or launch.`, exit 1,
    nothing on standard output (`tests/fixtures/timber-arena/tools-older-0.2.0.stderr`).
  - 0d98eeb: exit 0 with codex, claude, cursor, gemini, grok, opencode,
    copilot, qwen, amp, and pi; effort for the first three only; amp with
    `interactive: false` (`tests/fixtures/timber-arena/tools.json`).
- Agents on this machine: Grok Build 1.0.92, Codex 0.169.0, Claude Code
  2.1.332, Cursor CLI 2026.11.22. Gemini CLI, OpenCode, and Copilot CLI are
  not installed (`/usr/bin/copilot` is VS Code's shim), so none of the three
  was started.
- A script in a scratch folder ran `createArenaCommands` (src/bun/arenas.ts)
  against each Timber in a new temporary repository:
  - 0.2.0: `tools` read as older; offered Codex, Claude Code, and Cursor CLI.
  - 0d98eeb: `tools` listed all ten; offered Codex, Claude Code, Cursor CLI,
    Gemini CLI, Grok Build, OpenCode, and GitHub Copilot CLI, the four new
    ones without effort. `arena new` with one run each of grok, gemini,
    opencode, and copilot, each with a model, created all four attempts with
    their tools and models recorded. `__app-arena launch` gave
    `grok --model grok-build-fast -- <prompt>` and
    `copilot --model gpt-6 <prompt>` (the prompt argument not printed), which
    `agentByExecutable` reads as grok and copilot, and the found
    `~/.local/bin/grok`, a link to `grok-1.0.92-linux-x86_64`, is grok to
    `agentProgram` as `startOf` calls it. Gemini and OpenCode were refused by
    Timber: "Arena agent executable is unavailable for gemini-1. Restore its
    recorded executable/PATH. Nothing was started." Gemini with an effort
    was refused by Timber: "Gemini CLI effort is not supported in arena; use
    its native default."
- New tests: reading `tools` (listed, no `interactive`, older, stopped,
  failed, other version, bad entries); the offered tools for every case, a
  tool Timber does not list, and one that ends after its task; the stand-in
  and the real Timber through `ArenaCommands.tools`; the registry's
  `arenaTool`; the group's choices, marks, model, and effort, and groups moved
  when the tools arrive; the dialog's markup for each new tool and for a list
  that could not be read; through the mock engine, an arena of the four new
  tools, each with a model, whose sessions are those agents' and whose chips
  show their marks (failing when the mock's gemini program is renamed), and
  an older Timber refusing gemini; and a stand-in `gemini`, `grok`,
  `opencode`, and `copilot` started as arena attempts in real sessions,
  each with its agent as `program`.
- Also: a record that lists a tool twice is a failure; the mock refuses,
  in Timber's words, a tool its Timber does not list and an effort for a
  tool without one; the store answers a failure when the engine is not
  heard; a preset shows its tool's mark.
- `bun run test`: 4,894 passed, 19 skipped, 0 failed, in 289 files. The run
  before the change had 9 browser failures, all timing or headless Chrome,
  and one run during the change had one, the text editor's outline in a real
  browser, which passed when run again alone. After rebasing onto 8f7039e:
  4,907 passed, 19 skipped, 1 failed, the same test, which failed once more
  with its file run alone, then passed in three runs of its file, as it did
  in two runs on 8f7039e itself. After rebasing onto b362a9b: 4,927 passed,
  19 skipped, 1 failed, the same test again. CI's Linux test jobs passed it
  on the branch before that rebase.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, a real Gemini CLI, OpenCode, or Copilot CLI
  session, a real Grok Build session started as an attempt, Windows, and
  macOS.
Run for keeping the open file up to date with disk, with Read again removed
(issue 398), Linux x64 (Pop!_OS 24.04) with Bun 1.4.5 and Google Chrome:

- `bun test tests/open-file-disk.test.tsx`: 9 passed, three runs in a row.
  The mock engine lists a real temporary repository, and every file call
  goes to the main process's own `createWorktreeFiles`, with the clock moved
  by hand: an edit with no unsaved edits shows at the next check in the
  same editor memory; a second edit of a file Git lists as modified, of the
  same size, shows too; a file that did not change is not read, and one
  touched with the same text is read and changes nothing on screen; with
  unsaved edits the text stays, the note has Load from disk and Save over
  it, and Load from disk asks first (Keep editing keeps the edits, Discard
  shows the text on disk); Save over it writes over the change and the note
  goes; undoing every edit shows the new text; deleting the file shows "File
  not found" and making it again shows its text; deleting it with unsaved
  edits keeps them and says so; a file that turns into a link leading out
  keeps unsaved edits; only the File tab that shows is checked, at once when
  it shows, never while the window is hidden; checks leave every file, its
  size and time, and `git status` as they were. With the unsaved-edits
  check taken out of `readOpenFile`, 5 of them failed.
- `bun test tests/worktree-files.test.ts`: 15 passed. The stamp changes with
  an edit of the same size, stays while nothing changes, says "missing",
  "not-a-file" (a folder, a pipe), and "outside:" with the target for a link
  leading out, refuses paths that step out, are not relative, or hold a NUL,
  stamps a file outside every worktree, never asks for the repository list,
  and writes nothing.
- `bun test tests/open-file-disk-format.test.ts`: 8 passed: the change
  between two texts, the caret kept inside the new text, which reads change
  nothing on screen, the note's and the question's words, the mock's stamp,
  and, over the mock engine, `setWorktreeFile` on the open Markdown file
  showing at the next check, still rendered. With reads failing and stamps
  working, as when a read is not heard: the text and unsaved edits stay, no
  disk change is claimed, and the next check reads again once reads work; a
  first read that fails shows why and is read again; undoing every edit
  after a refused save shows the text on disk and takes the refusal away.
  With the stamp kept after a failed read, 2 of them failed.
- `bun test tests/text-editor.test.tsx`: 12 passed. The new test applies the
  reload to a real CodeMirror state whose history has steps recorded against
  the old text: the caret keeps its line and column, and undo changes
  nothing. With the history reset taken out, it failed (undo put stray text
  in).
- `bun test tests/text-editor-browser.test.ts` in headless Chrome: 22
  passed, after rebasing onto opening a terminal link at its line. The new test changes `src/long.ts` (10,000 lines) through the mock
  while the caret is on line 5,000 with the search bar open: the new text
  shows with no button pressed, the status still says "Ln 5,000, Col 4", the
  scroll moved less than 40 pixels, the search bar stayed, there is no Read
  again, and undo does not bring the old text back. Then, with unsaved edits,
  the note shows and the text stays, Load from disk asks "Loading it from
  disk drops them unless you save first.", Discard shows the text on disk,
  and a save writes the new text plus the typed key. "Rendered Markdown
  shows a focus outline when tabbed to" failed in CI and in a whole run of
  the file: it clicked the title line's first button, which was Read again
  and is now Open in editor, which opens Settings with no editor set. It
  clicks the path now. Run alone it still fails on "none" against "solid",
  as it does alone on the commit before this change.
- `bun test tests/file-viewer.test.tsx tests/markdown-reader.test.tsx
  tests/unsaved-tab.test.tsx tests/store.test.ts`: all passed. With the
  stamp before each read taken out, opening a file read it twice and two
  file viewer tests failed.
- `bun run test`: 4,958 passed, 19 skipped, 0 failed, in 292 files, after
  rebasing onto the arena tools (94bf7d1); 4,936 passed, 0 failed, on
  OpenCode's status (18755c2) before that; 4,928 passed, 0 failed, with the
  focus outline test fixed, before that; 4,927 passed and that test failed before its fix,
  in 292 files, after rebasing onto opening a terminal link at its
  line (b362a9b). Before the rebase: 4,892 passed, 2 failed, the second
  "draws no outline around the editor", which also failed before the change
  and passed in an earlier run with it. Before
  the change: 4,870 passed, 19 skipped, 2 failed, both in
  `tests/text-editor-browser.test.ts` (typing speed and the editor's
  outline).
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app and its WebKit and WebView2 views, a real agent
  editing a file, an editor that saves through a rename, a network folder,
  Windows, and macOS.
- Older entries above still name Read again as it was when they were run.

Run for change marks in the file explorer (issue 389), Linux x64 with Bun
1.4.5 and Git 2.56.1:

- `bun test tests/file-marks.test.ts`: 14 passed. The pure mapping: each
  kind's letter, every folder above a change counted once, nested ones too,
  one mark for a file staged and edited again, a conflict first, a rename on
  its new path only, deletions left out, a new file in a new untracked
  folder, a nested repository's `nested/` entry, the singular "1 changed
  file", and the truncation note.
- `bun test tests/file-marks-repository.test.ts`: 2 passed. A real temporary
  repository with a conflict, a modified file, one staged and edited again,
  one added, a rename, a deletion, and a new file two untracked folders
  deep, read by the main process's `readFileChanges`: each gets its letter,
  the folders their counts, the deleted file nothing. Three reads leave the
  files, refs, worktree list, status, and index exactly as they were, with
  stale index times.
- `bun test tests/file-marks-panel.test.tsx`: 10 passed, over the mock
  engine. A closed `src` shows the dot with "4 changed files" in its
  tooltip and `aria-description`, and once open its files show M and U with
  "Modified" and "Untracked"; an ignored file still says "Ignored". With the
  Changes view comparing with the base, every read for the marks asks for
  the uncommitted changes. Marks appear and clear after a change is
  announced, without reopening the panel, and a change in a folder that
  shows reads them again. A failed read keeps the last marks, no operation
  runs while they are read, the truncation note has no control, the panel
  has as many controls with marks as without, and nothing is read while the
  Files view is hidden. With the read asking the chosen comparison instead,
  3 of them failed; with the read on a new worktree object taken out, 7 did.
- `bun test tests/files-panel-browser.test.ts` in headless Chrome: 12
  passed. The new test gives a file a name far longer than the narrowest
  panel: in Timber Light and Timber Dark the name is cut short, its U stays
  at the row's end inside the panel without overlapping it, at 3:1 or more
  against the row, and the closed folder's dot shows.
- `bun test` over the other files that read changes or the tree
  (`palette`, `store`, `changes-panel`, `changes-tab`, `chops-panel`,
  `discard-files-view`, `files-panel`, `unsaved-tab`, `file-tree`,
  `file-changes`, `stage-files`): all passed, 333 with the new ones; and
  `stage-files-browser` and `discard-files-browser` with the Files browser
  test: 21 passed.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the whole suite, the desktop app, a real agent editing files,
  Windows, and macOS.

Run for worktree tags and header colors (issue 409), Linux x64 with Bun
1.4.5, Google Chrome, and Timber 0.2.0:

- The look was chosen in an A/B test: Timber's own arena (`timber arena new
  gh-409-tag-look --tool manual --runs 2 --no-agent`) made two worktrees from
  one base commit with tag tokens and sample tags, one drawing a stripe down
  the row's left edge and one a tint over the row. Both were drawn over the
  mock engine in headless Chrome, in Timber Dark and Timber Light, with a
  selected row, a row under the pointer, a row with the keyboard's focus
  ring, the row flags, and colored repository and group headers, and the
  maintainer picked the tint from the screenshots. They were not posted to
  the issue, at the maintainer's word. The "not from Timber" flag of issue
  324 is not built yet, so a stand-in word flag was drawn beside the
  variants; this change has none.
- The wash in those screenshots was the tag color at 10% opacity, which put
  faint text at about 3.8:1 on a tinted row. At 7% every built-in theme keeps
  4.5:1 for every text color and 3:1 for every meaning color over each tag
  color's wash (`contrastWarnings` checks it now). Over a header's quiet
  surface even 3% failed in Timber Light, so a colored header takes the wash
  in place of that surface.
- `bun test tests/theme.test.ts tests/theme-files.test.ts
  tests/theme-maker.test.tsx`: all passed. Every built-in theme defines five
  tag colors, distinct and none of them one of its status colors, and passes
  the contrast check with the washes; a theme file without tag colors reads
  whole with the built-in theme's.
- `bun test tests/worktree-tags.test.ts`: 11 passed: the default tags, reading,
  salvaging, and naming tags, the fallback to Work, the settings file with
  tags and colors beside the repository and group (an older file stays as it
  was), and the stylesheet's wash at the opacity the contrast check uses.
- `bun test tests/sidebar-tags.test.ts`: 8 passed, on real temporary
  repositories with `git worktree add`, with the repositories' files and
  refs unchanged after setting tags. A tag that is not saved or a repository
  not listed saves nothing; colors go beside the repository and group;
  removing a tag in the preferences moves its worktrees to Work in the same
  save; a listing that failed drops nothing, one that worked drops a removed
  worktree's tag, and a tag set while a listing ran is kept. With the
  installed Timber 0.2.0: a worktree made with `timber new` in a terminal is
  Work, its tag set from the app leaves `.git/worktrees` unchanged, and after
  `git worktree remove` and `timber new` again at the same path it is Work.
- `bun test tests/worktree-tags-ui.test.tsx`: 22 passed, over the mock
  engine: rows, the row's Tag menu and its keys, Color on repository and
  group menus, the palette's Set tag..., the Tag field (Work by default,
  kept across modes, Review for Check out PR), a new worktree, a failed run
  that created one, and every arena attempt taking the tag, an existing one
  keeping its own, Done dropping the tag, the Tags section, and the browser
  build's sample. A tag added after another was removed in the same edit
  takes a new id; before that fix it took the removed tag's and kept its
  worktrees.
- `bun test tests/worktree-tags-browser.test.ts` in headless Chrome: 9
  passed, with the wash. The wash isolated each row, so a menu drawn inside a row or a
  colored group's header was under the rows after it: with the first row's
  menu open, the test found entries of it under the rows below, until the
  row with an open menu was lifted over its neighbours. The stripe that
  replaced the wash isolates nothing. In both themes each tag's wash is under the row's words, hover and
  selection still change a tagged row, the focus ring goes around it, and a
  colored header takes the wash. By keyboard, Shift+F10, Up, Up reaches
  Tag, Right opens the tags on the current one, Left goes back, and Enter on
  Review retags the row with the keyboard back on it; by pointer, resting on
  Tag opens the tags beside the menu inside the window.
- `bun run test`: 5,036 passed, 19 skipped, 0 failed, in 299 files, after rebasing onto the file explorer's change marks (703668d); 5,009 passed, 0 failed, in 296 files, before that.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app and its WebKit and WebView2 views, where the wash
  has not been seen; Windows; and macOS.
- After testing the tint by hand, the maintainer found the rows too alike
  and muddy, and asked for a stripe, a border all around the worktree on
  screen in place of its stripe, and colors further apart. Those were
  checked by eye in `bun run dev:web` by the maintainer, with no tests run
  meanwhile, then: the wash's contrast check was taken out (no row is
  tinted), and `bun test tests/theme.test.ts tests/theme-files.test.ts
  tests/theme-maker.test.tsx tests/worktree-tags.test.ts
  tests/worktree-tags-ui.test.tsx tests/worktree-tags-browser.test.ts
  tests/sidebar-look.test.ts tests/worktree-row.test.tsx
  tests/sidebar-tags.test.ts tests/repository-groups-browser.test.ts
  tests/repository-header-look-browser.test.ts`: 156 passed. The new
  colors pass 3:1 on every surface and are none of the status colors; the
  browser test checks the 3px stripe, the border and missing stripe of the
  row on screen, hover and focus on a tagged row, and the stripe on a
  colored header in both themes.
- `bun run test` after the stripe: 5,038 passed, 19 skipped, 0 failed, in
  299 files. `bun run typecheck` and `bun run typecheck:desktop`: both
  exited 0.

Run for leaving out binary files that only have new times when comparing
with the base, Linux x64 with Bun 1.4.5 and Git 2.56.1:

- `bun run test tests/file-changes-base.test.ts tests/file-changes-parse.test.ts`:
  58 passed. The new real-repository test rewrites five binary files with
  their own bytes and stale times, and checks that only the one with
  nothing else changed is left out: a same-size edit, a mode change, a
  staged edit, and a committed change stay, and the index bytes, files, and
  refs are unchanged. With the change to src/ stashed, it fails, listing
  `touched.bin`.
- `bun run typecheck`: no errors.
- `createFileChanges` read the base comparison of a scratch clone of a real
  project whose build copies 24 vendored `.woff2` fonts over themselves:
  main listed all 24 as modified, this change listed none, and with one
  font's bytes really changed it listed that one only.

Run for changing the app's keyboard shortcuts in Settings (issue 258),
Linux x64 with Bun 1.4.5:

- `bun run test` on the 42 test files that cover the changed modules
  (tests/shortcuts.test.ts, tests/shortcuts-section.test.tsx,
  tests/preferences.test.ts, tests/palette.test.ts, tests/run-chop.test.tsx,
  tests/run-chop-browser.test.ts, tests/settings-buttons-browser.test.ts,
  tests/settings-nav.test.ts, tests/shell.test.ts, tests/waiting.test.tsx,
  tests/sessions.test.tsx, tests/terminal-store.test.tsx,
  tests/chops-panel.test.tsx, tests/chops-section.test.tsx,
  tests/files-panel.test.tsx, tests/files-panel-browser.test.ts,
  tests/changes-panel.test.tsx, tests/text-editor.test.tsx,
  tests/app.test.tsx, and the others that import them): 880 passed, 0
  failed. They cover the seven shortcuts and their defaults,
  refusals (a terminal's copy and paste, the editor's redo, another
  shortcut's key as set, a chop shortcut's with chops off, and Ctrl and a
  letter alone), the main process saving them to a real settings file and
  reading them back with a new holder as after a restart, the mock engine
  and the store doing the same, the title bar's tooltips and the palette
  naming the key as set, a focused terminal leaving each key as set to the
  app and sending each default set aside to the program, the section
  listing every shortcut and hiding the chop ones with "Use chops" off, and,
  in headless Chrome, setting the chop search's key and the palette's by
  pressing them, both refusals, the new keys working and the old one doing
  nothing, and the section fitting at every width.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the full suite (left to CI), the desktop app, Windows, and macOS.

Run for moving worktree rows inside their repository (issue 418), Linux x64
with Bun 1.4.2, Git, Timber at `~/.local/bin/timber`, and Google Chrome:

- `bun test tests/repository-order.test.ts`: passed, with `moveBefore`,
  `stepBefore`, `orderWithShown`, `worktreeDropPlace` (the pointer above the
  first row, between rows, and far below, and no rows to land in),
  `worktreeStaysPut`, and `canMoveWorktrees`.
- `bun test tests/settings-parse.test.ts`: passed. `worktreeOrder` round-trips
  and is written only when there is one; a value that cannot be read, or has
  repeated or empty paths, costs only itself.
- `bun test tests/repository-list.test.ts`: passed, on real temporary
  repositories. A saved order is read back by a new list through `list`,
  `reload`, `find`, and `findRecent`; a worktree added later with
  `git worktree add` is last; one removed with `git worktree remove` drops out
  and the rest stay in order; an order that changes nothing, a repository that
  is not listed, and the override write nothing; an empty order and removing
  the repository forget it; a save that fails is reported and leaves the order;
  every file, the index, and every ref are the same after.
- After rebasing onto main (worktree tags, agents, and shortcuts), the saved
  order forgets removed worktrees: `bun test tests/repository-list.test.ts`,
  57 passed. A worktree removed and made again at the same path is last, after
  a `reload` and a `list`; a listing that Timber could not list, and one that
  read Git before an order naming a newer worktree was saved, leave the order
  as it was. Each of the two new tests failed with its half of the change
  taken out.
- `bun test tests/store.test.ts`: passed. A move shows at once and saves that
  repository's whole order only; moves that change nothing ask nothing; steps;
  a list read while the save runs keeps the move; a failed save says why and
  reads the repository again.
- `bun test tests/worktree-order-mock.test.ts`: passed, the mock engine keeps
  the order for a list and a single read.
- `bun test tests/worktree-order-browser.test.ts` in headless Chrome: 6
  passed. A drag shows the mark and moves the first row to the end; the click
  that ends it selects nothing and a click still selects; a drag over another
  repository or far above stays in its list, below the Issues row; Alt+Down and
  Alt+Up move a row and the keyboard stays on it; the tooltip and
  `aria-keyshortcuts` say it can move; with a filter typed none of that works.
- Existing tests for a row's tooltip (`tests/issue-link.test.tsx`,
  `tests/app.test.tsx`) now expect the sentence the tooltip ends with.
- `bun run test`: 4,757 passed, 19 skipped, 9 failed. Three were the tooltip
  tests above, fixed. The other six were browser tests that timed out or missed
  a timing under the parallel run (the 10,000-line typing test, the Changes
  view's notes, and four others); each passed when its file was run alone.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS.

Run for opening terminals, agents, and the editor without waiting for a full
`timber ls` (issue 396), on 2026-11-27, Windows 11 x64 (10.0.26200) with Bun
1.4.5 and Git for Windows, and Linux x64 under WSL2 (kernel
6.6.87.2-microsoft-standard-WSL2, Ubuntu) with Bun 1.4.2 and Git 2.43.0:

- `bun scripts/fetch-timber.ts`: Timber 0.2.0, the pinned one, for
  windows-x64 and, in WSL, for linux-x64.
- The measured repository: a `git clone` of timber-app with two more worktrees
  from `git worktree add`, 3 worktrees in all, as in the issue. On Windows it
  was in the user's temporary folder; in WSL it was in the Linux home folder,
  not under `/mnt/c`.
- `bun scripts/measure-launch.ts <that clone> --runs 4`, which times
  `TerminalSessions.open` from the request to the session being created, with
  the person's own shell in a real pseudo terminal in the primary checkout,
  after one sidebar read, the watcher running. "before" asks only
  `RepositoryList.find`, as the app did; "after" is the app as now.
  - Windows: before 1601, 1032, 1228, 1291 ms (1032 to 1601), 4 runs of
    `timber ls`; after 31, 46, 52, 33 ms (31 to 52), none. The issue's before,
    measured on 2026-11-24 on Windows 11 x64 with Timber 0.2.0, was 1742 to
    1788 ms for the read alone.
  - Linux (WSL2): before 222, 264, 254, 195 ms (195 to 264), 4 runs of
    `timber ls`; after 2, 1, 1, 1 ms, none. Not measured on Linux outside WSL.
- `bun run test tests/launch-listing.test.ts` on Windows: 6 passed. Through
  the main process's chain (a reader that counts reloads, the kept listings,
  the repository list on a real settings file, the terminals and editor, a
  stand-in pseudo terminal, real worktree folders): a terminal, an agent from
  Settings, a workflow's agent, an arena attempt, a terminal editor, and the
  external editor run no reload after the sidebar's read, a minute later; a
  worktree Timber no longer lists, once the change was heard, is refused with
  the same "Timber lists no worktree" message and one read each; a worktree
  made after the listing opens after one read; with no listing, after a
  change, and past 10 minutes each launch reads once; Setup and `find` read
  every time and `findRecent` keeps its 10 seconds; the repository's files and
  refs are unchanged. With the kept-listing branch of `findListedWorktree`
  taken out, the first test failed; with the check for a heard change taken
  out of `known`, the removed-worktree test and the no-listing test failed,
  and two of `tests/recent-listings.test.ts`.
- `bun run test tests/recent-listings.test.ts tests/repository-watcher.test.ts`
  on Windows: 30 passed. `known` answers for up to 10 minutes and `recent`
  still for 10 seconds; it has nothing and reads nothing with no listing,
  after a change, past the guard, for a listing Timber could not make, with
  no watch, for a listing read while unwatched, or after the watch started
  again; it joins a running read. `watching` is null before a sync, for a
  repository not watched or whose Git directory or refs cannot be watched,
  after a watch broke, and after `stop`, and a new number after a watch broke
  or the repository was added again.
- `bun run test tests/repository-list.test.ts` on Windows with the pinned
  Timber 0.2.0 first on PATH (with only Timber 0.1.3 on PATH these tests
  skipped): 58 passed, 1 skipped, on real temporary
  repositories, with the two new `findKnown` tests: the reader's kept listing,
  nothing read, only for a repository in the list, and nothing under
  `TIMBER_APP_REPOS`.
- `bun run test tests/terminals.test.ts tests/terminals-windows.test.ts
  tests/editor-launch.test.ts tests/editor.test.ts tests/editor-session.test.ts
  tests/workflow-agent-session.test.ts tests/launch-listing.test.ts
  tests/recent-listings.test.ts tests/repository-watcher.test.ts
  tests/repository-list.test.ts` on Windows, Timber 0.2.0 on PATH: 134
  passed, 155 skipped (the POSIX ones), 2 failed: two ConPTY tests of
  `tests/terminals-windows.test.ts` that each ran out at about 8.7 seconds.
  That file never passes `findKnownRepository`, so its launches read as
  before, and run alone it passed, 13 of 13.
- The same files without `tests/terminals-windows.test.ts` in WSL, Timber
  0.2.0 on PATH: 268 passed, 0 skipped, 0 failed.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
  `scripts/measure-launch.ts` is in neither; `tsc --noEmit` with a config
  that extends `tsconfig.desktop.json` and includes only it reported no
  errors.
- Not run: the desktop app, by hand, on any system; macOS.

Run for the phone bridge and the phone page (issue 449), on 2026-11-28,
Linux x64 (Fedora, kernel 7.3.3-200.fc44) with Bun 1.4.2, Git 2.56.1,
Timber 0.2.0 at `~/.local/bin/timber`, and Google Chrome 157.0.8103.78 at
`/usr/bin/google-chrome`:

- `bun add uqr@0.1.3 --exact`: installed; `package.json` pins `0.1.3`.
- `bun test tests/phone-protocol.test.ts` before `src/shared/phone/`
  existed: failed to load; after: 8 passed. `tests/phone-bridge.test.ts`:
  24 passed, `tests/phone-socket-engine.test.ts`: 6 passed,
  `tests/phone-format.test.ts`: 5 passed.
- `bun test tests/phone-page-browser.test.ts`: 6 passed, none skipped. It
  builds the page with `vite.phone.config.ts` into a temporary folder, starts
  the bridge on 127.0.0.1 over the real repository list (the installed Timber
  on a real temporary repository with a bare remote) and terminal sessions
  (a stand-in pseudo terminal), and opens the printed link in headless Chrome
  at 390 by 844, mobile, touch, an iPhone user agent, with `crypto.subtle`
  and `crypto.randomUUID` removed from `Crypto.prototype`. It landed on
  Workspace with the token gone from the address bar; showed the repository,
  its three worktrees in `listRepositories` order with `main`, `feat/x`
  `↑2 ↓1`, and `detached`; tapped `feat-x` and showed exactly its agent and
  shell sessions from `listTerminals`; left the repository's files and refs
  unchanged; showed a worktree made since after a real touch pull-down; and
  Disconnect forgot the token. Pair showed a cut-short link, a refused token,
  a pasted non-link, and an unreachable desktop each with its message; "No
  repositories" and two failed repositories showed theirs; a page of another
  build reloaded once (navigation type `reload`) and then said it is old; and
  after the bridge stopped the page said "Not connected" and, with the
  bridge started again and a `visibilitychange`, connected and read again.
- `bun run test tests/worktree-order-browser.test.ts
  tests/sidebar-icons-browser.test.ts tests/phone-protocol.test.ts
  tests/phone-bridge.test.ts tests/phone-socket-engine.test.ts
  tests/phone-format.test.ts tests/phone-page-browser.test.ts
  tests/release-workflow.test.ts tests/bundled-timber-build.test.ts`: 76
  passed, 0 failed. The two existing browser tests use `openSidebarPage`,
  whose browser start moved into `startBrowser` in `tests/support/browser.ts`.
- `bun test --parallel=4 --timeout=30000 --timings tests/timings.json
  --update-timings` (the whole suite, refreshing `tests/timings.json`): 5154
  passed, 19 skipped, 0 failed, 308 files, in 166 seconds.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun run build:web`: built `dist/` and then `dist-phone/` (`index.html`,
  `phone-build.json`, and `assets/`). A SHA-256 of every file of `dist/`
  was the same before and after another `bun run build:phone`.
- The bridge by hand: a script started `startPhoneBridge` on 127.0.0.1 with
  stand-in handlers and the built `dist-phone/`. It printed the link
  `http://127.0.0.1:<port>/#<token>` and the QR code once, and the three
  screens rendered in headless Chrome at phone size and were looked at by
  eye.
- After review, fixed and tested: `TIMBER_PHONE_HOST` is taken only when it
  is one of this computer's addresses (`0`, `00.0.0.0`, `0x0`, `::0`,
  `0:0:0:0:0:0:0:0`, `[::]`, and an address not here are refused); more
  virtual interfaces are skipped, by lower-case name, `vEthernet (WSL)`
  included; a method of the allowlist with no handler stops the bridge; an
  IPv6 host is bracketed in the link; every static response has
  `X-Content-Type-Options: nosniff`; a hello with no answer in time is
  "unreachable", not a refused token, and closes the socket; a desktop with
  too many waiting sockets is "busy", with its own message; a pasted link to
  another desktop is checked and that desktop's page opened, nothing saved
  here; and back at the front while connected, one read with a 3 second
  limit rereads the list or, with no answer, connects again. The three new
  browser tests failed with their part of `src/phone/App.tsx` taken out, and
  passed with it.
- `bun run test tests/phone-protocol.test.ts tests/phone-bridge.test.ts
  tests/phone-socket-engine.test.ts tests/phone-format.test.ts
  tests/phone-page-browser.test.ts tests/worktree-order-browser.test.ts
  tests/sidebar-icons-browser.test.ts`: 64 passed, 0 failed.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
  `bun run build:web`: exited 0, both pages built.
- `TIMBER_PHONE_BRIDGE=1 bun run start`, with `XDG_CONFIG_HOME`,
  `XDG_STATE_HOME`, `XDG_DATA_HOME`, and `XDG_CACHE_HOME` pointed at an empty
  scratch folder so another running development build kept its settings:
  it built both pages and the app, and the main process printed "Settings
  at" the scratch folder, then the link `http://192.168.5.12:7420/#<token>`
  and the QR code once (one "Phone bridge on" line in the log), and found
  Timber 0.2.0. The machine also has `docker0` and ten `br-*` interfaces;
  `ss -ltnp` showed one listener on 7420, at `192.168.5.12:7420` only, owned
  by the app's `bun`. `curl http://192.168.5.12:7420/` answered 200,
  `text/html`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
  with the phone page; its script under `assets/` answered 200,
  `text/javascript`, 242358 bytes; `http://127.0.0.1:7420/` did not connect.
  The app was then stopped by killing the process group it was started in.
- The same command with `TIMBER_PHONE_BRIDGE` unset: the main process
  started and found Timber, printed nothing about the phone bridge, and
  `ss -ltnp` showed nothing on port 7420. Stopped the same way. The window
  was not looked at in either run.
- On a real iPhone, before merge, on Linux (Fedora, Wi-Fi at 192.168.5.12,
  with Docker bridges present): `TIMBER_PHONE_BRIDGE=1 bun run start` from
  this branch, and the printed QR code scanned with the iPhone's camera,
  opened in Chrome on the iPhone. Workspace showed the repositories and
  worktrees with the right ahead and behind counts; each worktree's sessions
  matched the tabs of that desktop window by name after a pull to refresh
  (sessions opened after the page loaded show only after a refresh, since
  live updates are #452); pull to refresh worked; after the phone was locked
  and unlocked the page connected again on its own. Sessions held by another
  Timber running at the same time are not shown, since each app lists only
  its own.
- `tests/phone-page-browser.test.ts` on the Windows runner, which has neither
  Timber nor a Chrome it finds: the check that Chrome is found now runs only
  where Timber is installed, and the browser tests skip without a browser, as
  the other browser tests do.
- Not run: an Android phone (Chrome), which is for a person after merge;
  Safari on the iPhone; Windows; macOS.

Run for failing the desktop typecheck when a bridge request has no handler
(issue 472), on 2026-11-29, Linux x64 (kernel 7.2.15) with Bun 1.4.5 and
TypeScript 7.0.2:

- `bun run typecheck:desktop` and `bun run typecheck`: no errors with the
  change.
- Each of these edits to `src/bun/index.ts` was made alone, checked with
  `bun run typecheck:desktop`, and undone:
  - The `timberStatus` request handler removed: exit 1,
    `src/bun/index.ts(569,3): error TS2741: Property 'timberStatus' is missing
    in type '{ ... }' but required in type ...` (against `BunHandlers`).
  - The `writeTerminal` message handler removed: exit 1,
    `src/bun/index.ts(753,3): error TS2741: Property 'writeTerminal' is
    missing in type '{ ... }'`.
  - A `notARequest: () => 1` request handler added: exit 1, TS2353
    `'notARequest' does not exist in type` both from Electrobun's
    `RPCRequestHandler` and from `BunHandlers`.
  - A `notAMessage: () => {}` message handler added: exit 1, the same TS2353
    from `BunHandlers` and from Electrobun's message map.
  - Without `satisfies BunHandlers` and its import, and with `timberStatus`
    removed: exit 0, the problem the issue describes.
- Not run: the app itself, since nothing changes at run time.

Run for letting Clean up merged remove merged worktrees that have running
sessions, and end those sessions (issue 289), on 2026-11-29, Linux x64
(kernel 7.2.15) with Bun 1.4.5:

- `bun run test tests/clean-up-merged.test.tsx tests/done-background.test.tsx
  tests/terminal-store.test.tsx tests/sessions.test.tsx`: 90 pass, 0 fail. The
  Clean up merged tests now cover a worktree with two running sessions
  listed as Ready, a worktree being removed still skipped with
  `BEING_REMOVED_ALREADY`, the per-row and total
  session words (0, 1, and many) in the dialog, sessions of Skipped
  worktrees left out of the total, and a run where the removed worktree's
  two sessions close after Timber reports it removed while the sessions of
  a Ready worktree whose removal Timber refused and of a Skipped worktree
  keep running. A session started after the preview no longer stops the
  removal: the worktree is removed and its session ends with it.
- `bun run typecheck`: no errors.
- Not run: the app itself on any platform, and Windows, where a shell whose
  folder is the worktree may make the removal fail as it can for Done.

Run for shortcuts of Ctrl and a letter or digit, not only Ctrl+Shift and a
letter (issue 445), on 2026-11-29, Linux x64 (kernel 7.2.15) with Bun 1.4.5
and headless Chrome:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test tests/shortcuts.test.ts tests/shortcuts-section.test.tsx
  tests/shortcut-keys-browser.test.ts tests/preferences.test.ts` and the
  other tests whose helpers changed signature (`tests/changes-panel.test.tsx`,
  `tests/chops-panel.test.tsx`, `tests/files-panel.test.tsx`,
  `tests/file-tree.test.ts`, `tests/palette.test.ts`,
  `tests/review-helpers.test.tsx`, `tests/run-chop.test.tsx`,
  `tests/sessions.test.tsx`, `tests/waiting.test.tsx`,
  `tests/text-editor.test.tsx`, `tests/terminal-parse.test.ts`,
  `tests/shell.test.ts`, `tests/open-in-editor.test.tsx`, `tests/zoom.test.ts`)
  and the browser tests that press shortcuts (`tests/run-chop-browser.test.ts`,
  `tests/text-editor-browser.test.ts`, `tests/chops-panel-browser.test.ts`,
  `tests/focus-return-browser.test.ts`, `tests/review-panel-browser.test.ts`,
  `tests/settings-buttons-browser.test.ts`,
  `tests/menu-tooltips-browser.test.ts`): 508 pass, 0 failed, across 25
  files.
- They cover: the chord grammar (letters by the character, digits by the
  physical key with and without Shift and on AZERTY, the platform's own
  modifier without Shift, Ctrl or Cmd with Shift, Alt and the keypad left
  out), every kept key refused with its reason on Linux and Windows and on
  macOS (the keys macOS takes first, Cmd+Q, W, H, M, and Cmd+Shift+3, 4, 5,
  included), a press of Ctrl+/, Ctrl+\, Ctrl+=, and Ctrl+- saying what it does,
  a zoom key on AZERTY, a clash, every Ctrl+Shift and a letter that could
  be saved before reading the same, the main process saving Ctrl+T, Ctrl+5,
  and Ctrl+Shift+2 across a restart and refusing kept ones without touching
  the file, the mock engine the same with tooltips and the palette naming
  the keys, and a focused terminal leaving each key as set to the app and
  sending it to the program once set aside, on both platforms.
- In headless Chrome (`tests/shortcut-keys-browser.test.ts`), with keys sent
  through the debugging protocol: Ctrl+I, Ctrl+5, and Ctrl+Shift+7 set by
  pressing them in Settings, Shortcuts; Ctrl+C, Ctrl+S, Ctrl+/, Ctrl+0,
  Ctrl+= (with the zoom left at 100%), and another shortcut's key refused
  with the reason; the keys saved and named
  in the title bar's tooltips; Ctrl+I opening and closing the palette from
  the sidebar while Ctrl+Shift+P, set aside, did nothing; Ctrl+I and Ctrl+5
  from a focused terminal working while the program got neither, and
  Ctrl+E, no shortcut, reaching it; and Ctrl+I from the text editor opening
  the palette with the editor's selection unchanged; and a key event shaped
  as AZERTY sends Ctrl and the 6 key (key "-", code Digit6) showing the
  files when Ctrl+6 is their key, without zooming, and zooming out when
  Ctrl+6 is only a chop shortcut with chops off.
- Not run: the desktop app, Windows, and macOS. Real keyboards other than
  US English were not tried; AZERTY was tested with events shaped as it
  sends them.

## Tag tint in place of the stripe, merged rows in the merged color

- A mock of the sidebar rows in Timber Dark compared the stripe with a
  tint at 10% and at 16%; the maintainer picked 16%, keeping the progress
  marks as they are. At 16%, faint text fell under 4.5:1 in Timber Dark
  (4.32), Timber Light (3.79), Nord (4.27), and Solarized Light (4.12), and
  the extra 8% first mocked on the worktree on screen made it worse, so the
  strength is capped per theme and the worktree on screen takes only its
  border. Counting the selected fill over the tint in the cap was tried
  and dropped: the selected fill alone already takes faint text under
  4.5:1 on an untinted row, so every theme fell to 4%.
- `bun test tests/theme.test.ts tests/worktree-tags.test.ts
  tests/worktree-tags-browser.test.ts`: pass. They cover each built-in
  theme's strength and its `--tag-tint`, a theme that fails even at 4%,
  the contrast check over every tint, the stylesheet's rules, and, in
  headless Chrome in Timber Dark and Timber Light, each tag's tint at the
  theme's strength, a merged row tinted in the merged color with its
  merged mark, the worktree on screen with its border and the selected
  fill over its tint, hover, the focus ring, and a colored header's tint.
- `bun run test`: 5,180 passed, 19 skipped, 0 failed, in 309 files. `bun run
  typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app and its WebKit and WebView2 views, where
  `color-mix()` has not been seen; Windows; and macOS.

## Bots: Timber's bot records, approvals, and mock bots

- The recorded fixtures in `tests/fixtures/timber-app-bot` came from Timber's
  main branch at 7ea937e, run from source in a new repository with three
  bot files, an isolated home, and no tracker or GitHub login: `__app-bot
  list` (exit 0, one invalid file), `list` outside a repository (exit 1),
  `new` (created, existing, unknown template), `check` (failed,
  `not-configured`), `verify` (failed, no remote), `take` with all-zero
  digests (`stale-digest`, exit 0), and `__app-issue-update --status=Done --
  12` (failed, `not-configured`). The same runs confirmed that options
  written as `--opt=value` before `--` and operands after it are read as
  meant. The released 0.2.0 printed `error: unknown command '__app-bot'` and
  `error: unknown command '__app-issue-update'`, exit 1. Outcomes that need a
  tracker or GitHub were written by hand to the contract.
- `bun run test tests/bots.test.ts tests/settings.test.ts
  tests/settings-parse.test.ts tests/store.test.ts tests/arenas.test.ts
  tests/arenas-parse.test.ts`: 256 passed, 0 failed. `tests/bots.test.ts`
  covers each reader accepting each fixture and refusing schema version 2,
  records whose outcome disagrees with their fields or exit code, an
  unsupported Timber, `fillPlaceholders`, approvals that stop matching when
  the workflow digest changes, the limit and the settings file, the
  arguments and the command shown for an update, a stand-in Timber for
  each command (an unapproved or switched-off bot's take runs nothing, also
  when switched off while it waits for the turn; a take runs after an
  earlier task of the same repository with the approved digests; a take
  stopped at the limit; incomplete requests and an unlisted repository
  refused; a stopped update; an old Timber through the commands), and the
  mock engine's bots and controls (a taken issue claimed in later checks,
  every take ending, setup skipped, a changed file stale, verify and update
  answers, the call log). Removing the `on`
  check from the take made two of those tests fail.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, a real tracker or GitHub, Windows, and macOS.

## Bots view in the side panel

Run on Linux x64 with Bun 1.4.5:

- `bun test tests/bots-panel.test.tsx`: 22 passed, 0 failed. It covers the
  row states and their order (invalid with Timber's error, cannot run,
  off, needs approval, on), the summary words, the list's messages, which
  paths are read and opened (only right in `.timber/bots/` of the primary
  checkout, `/` or `\`), the New bot command, the log limit of 50, the
  skip list and Retry, one item per bot and issue, a read of the list
  keeping the log, skip list, and items, and, over the mock engine drawn
  without a window: the view on the switch, in the palette, and in a saved
  layout; one row per sample bot; turning a bot on through the approval
  dialog with the file's text, saving nothing before Approve; an approved
  bot turning on and off without asking; a changed digest after a reload
  of the repository showing needs approval with Approve; a file outside
  `.timber/bots/` that cannot be approved; New bot's seven templates, the
  file written and opened in the primary checkout's File tab; Edit on an
  invalid bot; the log drawn with at most 50 lines, newest first; Retry;
  Needs you with Start agent only for staged and Open issue on each, the
  switch's count, Start agent starting the default agent in the staged
  worktree, and a named agent not in Settings starting nothing.
- `bun test tests/bots-browser.test.ts tests/chops-panel-browser.test.ts
  tests/files-panel-browser.test.ts`: 35 passed, 0 failed, in headless
  Chrome. The Bots tests cover the switch keeping the keyboard, Close
  giving it back to the Files button, the approval with Cancel focused
  (Enter on it approves nothing) and "Approve and turn on", New bot from
  the Planner template opening `.timber/bots/scout.md` in the primary
  checkout's File tab, Retry, and the count on the switch going with
  Dismiss. The other two now Tab through the Bots switch button.
- `bun run test` (all files): 5296 passed, 19 skipped, 1 failed:
  `tests/files-panel.test.tsx` expected the switch to offer Files and
  Changes with chops off. Updated to Files, Changes, and Bots, then
  `bun test tests/files-panel.test.tsx`: 24 passed, 0 failed.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- After review fixes (a read superseded by a later one, Start agent keeping
  its item until a session starts, an approval of a file that changed
  while its dialog was open, the switch of a bot left on when it turned
  invalid, and the list read on reload only while the view shows):
  `bun test tests/bots-panel.test.tsx tests/chops-panel.test.tsx
  tests/changes-panel.test.tsx tests/palette.test.ts
  tests/files-panel.test.tsx tests/bots-browser.test.ts
  tests/chops-panel-browser.test.ts tests/files-panel-browser.test.ts`:
  179 passed, 0 failed. `bun run typecheck` and `bun run
  typecheck:desktop`: both exited 0.
- Not run: the desktop app, a real Timber with bots, Windows, and macOS.

## Named workflows in Settings (issue 482)

- Timber's main branch at 41e543c (`__app-config apply` saves workflows,
  Timber's PR 252), run from source through a two-line wrapper script named
  in `TIMBER_APP_TIMBER_PATH`, on Linux. It still calls itself 0.2.0. The
  installed and bundled Timber is the released 0.2.0, which refuses a draft
  that sets `workflows` ("workflows cannot be changed here"), so CI, which
  installs the pin, skips every test below that saves workflows through a
  real Timber; they were run locally only. `canSaveWorkflows` in
  `tests/support/timber.ts` answered false for the installed 0.2.0 and true
  for the wrapper.
- `TIMBER_APP_TIMBER_PATH=<wrapper> bun run test` on
  `tests/workflow-settings-format.test.ts`,
  `tests/workflow-settings-browser.test.ts`, `tests/timber-settings.test.tsx`,
  `tests/timber-config.test.ts`, `tests/workflows.test.ts`,
  `tests/workflows-parse.test.ts`, `tests/new-worktree-workflow.test.tsx`,
  `tests/store.test.ts`, `tests/settings.test.ts`,
  `tests/jira-token-browser.test.ts`, `tests/settings-buttons-browser.test.ts`,
  and the setup wizard, setup prompt, Start work, issue list, and workflow
  agent tests: 440 passed, 4 failed. The 4 are in `tests/workflows.test.ts`
  (unchanged here), whose check that a read makes no `home`, `state`, or
  `data` folder fails because `bun` running Timber from source makes one; it
  passes with the installed Timber.
- The same files with the installed Timber 0.2.0: 437 passed, 11 skipped,
  0 failed.
- With the wrapper, the real-Timber tests in `tests/timber-config.test.ts`
  (6) saved a workflow in a repository and read it back with every other key
  as read (arena presets included), renamed, edited, and removed it, hid the
  machine's workflow in the repository and showed it again (the machine's
  file unchanged), saved one on the machine and found it offered in the
  repository, saved another group and found the workflows as read, and had
  `workflows.bad.agent.command` and `workflows.bad.post_create.0` refused
  with nothing written. `tests/workflow-settings-browser.test.ts`, in
  headless Chrome against a real temporary repository and the main
  process's own settings, workflow, and `timber new` code, made a workflow
  in Machine and one in Repository (a refused name was told at the field
  and never sent), found both in New worktree's Workflow field without a
  restart, made a worktree with the repository's workflow (`timber new
  --workflow ship`), and ran its setup (`timber open --setup --workflow
  ship`), which ran the workflow's command.
- `tests/workflow-settings-format.test.ts` also covers edits put back by
  name onto a newer read after a conflict (a workflow added or changed
  outside the app stays), names such as `constructor`, a repository's
  `<name> = false` without the machine read, and a workflow's messages that
  no field shows.
- A save through a stand-in Timber with a token-like workflow argument:
  the argument was only in the private input file, and nothing logged held
  it.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, Windows, and macOS.

## Bots: the runner (stage, start, and notify)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/bot-runner.test.ts tests/bots.test.ts
  tests/bots-panel.test.tsx tests/feedback.test.tsx`: 178 passed, 0
  failed. `tests/bot-runner.test.ts` covers, with stand-in dependencies
  and a clock moved by hand: a bot that is on and approved checking at
  once and then every `everyMs`; an off, unapproved, or invalid bot never
  checking; never two checks at once, also when the list is read again
  or the bot is turned off and on during a take; takes up to the cap less
  the running worktrees, and none with every slot running; a failed take
  handed on for the skip list and an item while the next candidate is
  still taken; a notify bot's items once per match and again only after
  the issue left the matches, and a truncated check forgetting none; a
  tick while Timber is not ready checking nothing and logging once;
  turning a bot off stopping it; a check that finds it changed pausing it;
  a failed check waiting longer each time; a Timber without bots for apps
  stopping the repository; a stale digest stopping the takes; a failed
  claimed event logged; and `stop` with a take on its way. Over the mock
  engine, through the store: a start bot's agent with the exact prompt
  (instructions, then `<key>: <title>` and the link), the `pr` line
  "Commit your work when you are finished.", a stage bot's staged item and
  desktop notice and Start agent sending the prompt, setup before the
  agent when Timber skipped it, a notify bot's notice once, three notices
  and one for the rest, a failed take's saved skip list and Retry, a named
  agent not in Settings starting none and staging the worktree, a finished
  agent freeing its slot, a restart bringing back the badge, the cap
  count, and the staged item, a dismissed staged item staying dismissed,
  and the engine refusing an unlinked worktree or a changed bot. The
  pure parts: slots, backoff, matches, the prompt, the saved records'
  round trip through the settings file, and the notices' ids and words.
  `tests/bots.test.ts` adds, against a stand-in Timber: a take linking its
  worktree with the checked issue, a failed take's saved skip list passed
  to later checks and Retry, the agent started with the prompt read in the
  main process, and no agent for a changed bot, a named agent not saved,
  or a prompt a terminal cannot take.
- `bun run test tests/bot-runner-browser.test.ts tests/bots-browser.test.ts
  tests/files-panel-browser.test.ts tests/chops-panel-browser.test.ts`: 37
  passed, 0 failed, in headless Chrome: a start bot's worktree with its
  badge, agent, and log line, and a stage bot's item with Start agent.
- `bun run test` (all files): 5339 passed, 19 skipped, 1 failed:
  `tests/shell.test.ts` counted store changes while the runner's first
  list reads landed. Its helper now waits for them; `bun run test
  tests/shell.test.ts`: 37 passed, 0 failed. Earlier runs had also shown
  `tests/feedback.test.tsx` counting the runner's timer and
  `tests/files-panel-browser.test.ts` meeting the sample bot files in
  `.timber`; both were changed to allow for them.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bunx fallow audit --base origin/main --format json --quiet`: exit 1.
  What the change introduced and left: functions above the CRAP estimate
  with no coverage given, all under the cyclomatic (20) and cognitive (15)
  limits, and `src/bun/bot-worktrees.ts` reported unused because fallow
  does not take `src/bun/index.ts`, which imports it, for an entry point.
- Not run: the desktop app, a real Timber with bots, Windows, and macOS.

## The pull request or issue in place of "Worktree" (issue 477)

- `bun run test tests/worktree-row.test.tsx tests/row-progress.test.tsx
  tests/pull-request-markers.test.tsx tests/sidebar-row-width-browser.test.ts
  tests/row-lead-format.test.ts tests/sidebar-look.test.ts`: pass, the last
  run to check nothing else in the sidebar's look moved. They cover `PR #42` leading a linked
  worktree's second line with its number once and its state word after it,
  `Issue #230` and `Issue ENG-12` with their labels, an issue whose status
  could not be read, a pull request winning over an issue, a pull request
  not found or not read leaving the issue to lead, a row with neither, an
  unusable issue link and the primary checkout reading as before, the
  accessible name, the Bitbucket label, and plain words without a way to
  open links. In headless
  Chrome at the narrowest sidebar width: `PR #64` on a crowded row, a click
  on it opening it without selecting the row, a click elsewhere on the line
  selecting it, Tab from the row reaching the pull request's link and an
  issue's (`Issue BILL-30`), the issue's click opening Linear's address
  without selecting, every sample row fitting, and a key too long for the
  line breaking instead of passing the edge (seen to fail without the
  stylesheet's `overflow-wrap`).
- `bun run test`, after rebasing onto the bot runner: 5,390 passed, 30
  skipped, 0 failed, in 317 files. Before the rebase, one run had a
  failure in `tests/text-editor-browser.test.ts`, which passed alone (22
  of 22) and on the next full run.
- `bun run typecheck`: exited 0. `bunx fallow audit --base origin/main`:
  "No introduced issues in 11 changed files".
- Not run: the desktop app, Windows, and macOS.

## Fallow: config, dead code, and a CI check (issue 485)

Run on Linux x64 with Bun 1.4.5 and Fallow 3.51.0 (the pinned
devDependency, which ships prebuilt binaries as optional packages and needs
no install script, so `trustedDependencies` stays empty).

- Before, `fallow dead-code --format json` with no config on main at
  2e74a59: 12 unused files, 230 unused exports, 375 unused types, 1 unlisted
  dependency (`@lezer/common`), 1 unlisted binary (`setsid`), 9 duplicate
  exports, 1 dev dependency used in production code (`electrobun`), and 3
  import cycles, plus 8 warnings for the glob `}}/3/**`.
- Setting `entry` cleared the unused files but left 226 unused exports and
  369 unused types: almost all are used in their own file only, so
  `.fallowrc.json` sets `ignoreExportsUsedInFile`. That left 14 unused
  exports and 1 unused type, all removed. Setting the test entries did not
  stop the `}}/3` warnings, which come from Fallow reading
  `bun run test --shard=${{ matrix.shard }}/3` in ci.yml as a test path;
  `ignoreCommandEntries: ["bun"]` does, with the same findings.
- After: `bun run check:fallow` (`fallow --skip health,dupes
  --fail-on-issues`) found no issues and exited 0, with no baseline file.
  Duplication is skipped as well as health because `--fail-on-issues`
  fails on any clone group, and the 75 already there (1,265 lines, 1.3%)
  are unchanged here. Health still finds 337 functions over the default
  limits, also unchanged.
- `fallow doctor`: "Status: ready". `fallow list --plugins`: vite, vitest,
  typescript, bun.
- `bunx --no-install fallow audit --base origin/main` on this branch: exited
  0 (85 complexity findings and 15 clone groups in the changed files, all
  inherited from main).
- The same audit with one change added each time, then undone, exited 1
  every time: an export nothing uses (`export const FALLOW_PROBE_UNUSED` in
  `src/mainview/format.ts`), a dependency nothing imports (`detect-libc` in
  `dependencies`), an import cycle of two new files reached from
  `src/mainview/main.tsx`, and a function of 30 `if` branches (cyclomatic
  31, cognitive 30, CRAP 238.6). Audit scores CRAP from estimated coverage
  until issue 486, so a new function of cyclomatic 10 without real coverage
  can already fail it.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun run test`: 5333 passed, 30 skipped, 1 failed. The failure was the
  CI test in `tests/release-workflow.test.ts`, which lists the jobs `check`
  needs; it now expects `fallow` too, and a new test there checks the
  `fallow` job's checkout, steps, and conditions. `bun run test
  tests/release-workflow.test.ts`: 15 passed. `bun run test` again: 5335
  passed, 30 skipped, 0 failed, across 314 files.
- Not run: the CI `fallow` job before this pull request, Windows, and macOS.

## Fetch after a push or an agent's turn (issue 495)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/fetch-triggers.test.ts`: 20 passed, 0 failed. The
  pure parts: what counts as a push between two reads (published, level
  after ahead, a commit and its push in one read) and what does not (a
  pull of a branch seen behind, a fetch, a read recovering from an unknown
  sync, another branch, a branch still ahead, a new worktree), and what
  counts as an agent's turn ending (done or needs you, never a shell or
  working). Against a real temporary repository with a bare remote: a
  plain `git push` and a `git push --set-upstream` made outside the app
  each fetch the repository once, with no toast, and the pull requests
  are read again; reading again with nothing new fetches nothing, and the
  reads leave the repository's refs as the push left them. The real
  branch's sync and head come from `readBranchSync` and `git rev-parse`
  and are put into the mock engine's read of the sample repository, so the
  real watcher and the real `loadRepository` are not part of this test.
  Over the mock engine, through the store: an agent going to done, and to
  needs you, fetches its repository and reads its pull requests again; a
  shell reporting done and a change to working fetch nothing; five turns
  inside the window give one fetch, one more when it ends, none after a
  quiet window, and the next turn fetches at once; with background
  fetching off neither a turn nor a push fetches; nothing is fetched
  before the preferences were read, when they could not be read, for a
  repository with nothing to fetch, while the latest fetch failed, or
  after the store stopped; a push seen by a full list read fetches and
  shares the window with a turn's end; a turn during a running Fetch now
  adds no fetch and that fetch's end reads the pull requests; and a mock
  agent's `gh pr create` turn shows its new pull request on the row.
- `bun run test` with the files that drive agent statuses, pull request
  reads, fetches, backups, and arenas (tests/fetch-triggers.test.ts,
  tests/fetch-store.test.tsx, tests/store.test.ts, tests/waiting.test.tsx,
  tests/agent-status.test.tsx, tests/seen-status.test.tsx,
  tests/chop-run.test.tsx, tests/review-notes.test.tsx,
  tests/repository-groups-sidebar.test.tsx,
  tests/pull-request-markers.test.tsx, tests/pull-request-create.test.tsx,
  tests/pull-requests.test.ts, tests/pull-request-tab.test.tsx,
  tests/terminals.test.ts, tests/sessions.test.tsx,
  tests/backups-store.test.tsx, tests/arenas-view.test.tsx,
  tests/arenas.test.ts, tests/sync-action-ui.test.tsx,
  tests/status-alerts.test.ts, tests/child-tasks.test.tsx,
  tests/bot-runner.test.ts, tests/shell.test.ts, tests/feedback.test.tsx):
  803 passed, 0 failed.
- `bun run test` (all files), before the last review fixes: 5361 passed,
  27 failed, all in headless Chrome (tests/settings-buttons-browser.test.ts,
  tests/text-editor-browser.test.ts, tests/files-panel-browser.test.ts).
  Those three files run alone: 66 passed, 0 failed.
- `bun run typecheck`: exited 0.
- `bunx fallow audit --base origin/main`: exit 0, with warnings inherited
  from main only.
- Not run: the desktop app, `bun run dev:web` by hand, Windows, and macOS.

## Bots: a pr bot's pull request, merge check, and done (issue 376)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/bot-lifecycle.test.ts tests/bot-runner.test.ts
  tests/bots.test.ts tests/bots-panel.test.tsx tests/store.test.ts
  tests/feedback.test.tsx tests/shell.test.ts
  tests/pull-request-create.test.tsx tests/pull-requests.test.ts
  tests/settings.test.ts tests/bot-runner-browser.test.ts
  tests/bots-browser.test.ts`: 398 passed, 0 failed.
  `tests/bot-lifecycle.test.ts` covers the pure parts (the next step, what
  counts against the cap, the pull request's title and body, the events'
  updates and when `done` counts as sent, the log words, and old and new
  bot worktree records) and, through the store over the mock engine: the
  pull request opening once the agent reports done, and once it ends
  without a status, with the `timber pr` and update commands logged
  first and the `pr` event sent; no commits ahead giving a `no-commits`
  item and no pull request; a merged pull request verified and the
  `done` event sent with `--close`, once; a mismatch item with the paths,
  nothing written, and the merge not checked again; a closed pull request
  giving `pr-closed`; an issue already further along logged, not an
  item; a failing pull request tried again less often and logged once;
  and after a restart a bot worktree counting against the cap until a
  pull request is open for it. `tests/bots.test.ts` adds the main
  process with a stand-in Timber: the `timber pr` request and the `pr`
  update's arguments with the host name, no commits, an off or start
  bot, a refused pull request, a pull request that could not be kept, a
  bot turned off while it opened, the `done` update with `--close`, a
  mismatch and another pull request writing nothing, no pull request
  kept, an unapproved bot, an incomplete request, and when a failed
  `done` event counts as sent.
- `bun run typecheck`: exited 0.
- `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow`: no issues.
- `bunx fallow audit --base origin/main`: exit 0, with warnings: two
  inherited functions slightly more complex (the store's terminal change
  handler and the runner's `run`) and a five-line clone between the main
  process's and the mock's event sending.
- Not run: the desktop app, `bun run dev:web` by hand, a real tracker or
  GitHub, Windows, and macOS.

## Test coverage for Fallow's CRAP scores (issue 486)

Run on Linux x64 with Bun 1.4.5 and Fallow 3.51.0.

- Bun's lcov (`bun test --coverage --coverage-reporter=lcov`) has only
  `SF`, `DA`, `FNF`/`FNH`, and `LF`/`LH`: no function names and no
  branches. An Istanbul map with line statements and no functions gave
  `coverage_model: istanbul` but `istanbul_matched: 0`, every finding still
  estimated. A function entry with the wrong name stayed estimated, with the
  right name it matched, and its tier followed the statements in it (hits 6
  on the function and 0 on its lines gave `none`). So the converter takes
  the names from `fallow health --max-crap 1`, which listed every
  function it analyzed. Relative paths matched with and without `--coverage-root`. A
  column over the unsigned 32-bit range made Fallow exit 2.
- `bun test --timeout=30000 tests/lcov-to-istanbul.test.ts
  tests/release-workflow.test.ts`: 23 passed, 0 failed. The converter's
  tests cover two shards that cover the same file, paths relative to the
  root however the lcov spelled them, Fallow's names and lines, the failure
  cases (no input, a missing file, an empty shard, nothing inside the root,
  a malformed `DA` line, a Fallow report of another shape), the command's
  exit 1 for a missing shard, and real Fallow scoring a converted function as `istanbul`.
- `bun run coverage`: 5443 passed, 30 skipped, 0 failed across 320 files
  in 148.20 s, and "Wrote coverage/coverage-final.json: 443 files."
- Local time of the whole suite, four workers: `bun run test` 156.33 s,
  the same with `--coverage --coverage-reporter=lcov` 156.26 s. Both runs
  had two different headless Chrome tests fail under the load (the bot
  runner and Ctrl shortcuts without coverage; chop moving and repository
  groups with it); the run above had none.
- CI shard times before, on main (run 46306359624): 1:53, 2:20, 1:35.
  After, with coverage, on this branch (run 46310387597): 2:01, 2:07, 1:49,
  so each shard is within 14 seconds of before. The fallow job then
  downloaded lcov-1, lcov-2, and lcov-3, wrote "coverage/coverage-final.json:
  443 files.", and the audit with it found "No issues in 12 changed files".
- The first CI run of this branch (46309521337) failed one headless Chrome
  test in shard 3, `tests/text-editor-browser.test.ts` ("Never happened:
  the click gave the editor the keyboard"), which this change does not
  touch. The same file with `--coverage --coverage-reporter=lcov`, three
  times in a row: 22 passed, 0 failed each time.
- `bunx fallow health --coverage coverage/coverage-final.json --format
  json`: `coverage_model` `istanbul`, 8196 of 21443 functions matched in
  443 of 443 files, 304 functions over a limit. 154 of them are at or over
  the CRAP limit of 30, 111 over CRAP alone: 147 measured (104 with no
  coverage, 13 partial, 30 high) and 7 still estimated. With no coverage
  file, the same run gave 264 at or over CRAP, 161 over CRAP alone. The 154
  are listed below for issue 491.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`: "No issues in 9 changed files", exit 0.
  `bun run check:fallow --coverage coverage/coverage-final.json`: "No
  issues found", exit 0.
- `bun run typecheck`: exited 0.
- Not run: the CI jobs before this pull request, Windows, and macOS.

CRAP findings with measured coverage (tier is the measured one; "estimated"
marks the 7 Fallow could not match):

| Function | Name | Cyclomatic | CRAP | Coverage | Over |
| --- | --- | --- | --- | --- | --- |
| `scripts/check-commit-attribution.ts:20` | `branchRange` | 10 | 110 | none | CRAP |
| `scripts/check-commit-attribution.ts:35` | `check` | 33 | 1122 | none | all |
| `src/bun/dbus.ts:246` | `marshal` | 40 | 40 | high | all |
| `src/bun/status-hook-files.ts:211` | `change` | 34 | 35.5 | high | all |
| `src/bun/terminals.ts:833` | `startOf` | 30 | 34.2 | high | all |
| `src/bun/terminals.ts:1046` | `open` | 123 | 123.9 | high | all |
| `src/bun/terminals.ts:1290` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/bun/window-icon.ts:62` | `applyWindowIcon` | 5 | 30 | none | CRAP |
| `src/mainview/App.tsx:154` | `onKey` | 7 | 56 | none | CRAP |
| `src/mainview/components/ArenaCompareDialog.tsx:134` | `ArenaCompareDialog` | 7 | 56 | none | CRAP |
| `src/mainview/components/ArenaCompareDialog.tsx:176` | `pick` | 6 | 42 | none | CRAP |
| `src/mainview/components/BackupDialogs.tsx:44` | `stillListed` | 6 | 42 | none | CRAP |
| `src/mainview/components/BackupDialogs.tsx:125` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/BackupDialogs.tsx:220` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/BranchField.tsx:59` | `onKeyDown` | 7 | 56 | none | CRAP |
| `src/mainview/components/ChangesList.tsx:114` | `<arrow>` | 6 | 30.1 | partial | CRAP |
| `src/mainview/components/ChangesList.tsx:146` | `onKey` | 5 | 30 | none | CRAP |
| `src/mainview/components/ChangesList.tsx:220` | `<arrow>` | 11 | 132 | none | CRAP |
| `src/mainview/components/ChangesList.tsx:285` | `WorktreeChanges` | 47 | 47 | high | all |
| `src/mainview/components/ChangesList.tsx:375` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:104` | `isEditedRow` | 7 | 56 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:127` | `ChopsPanel` | 47 | 47.5 | high | all |
| `src/mainview/components/ChopsPanel.tsx:163` | `<arrow>` | 21 | 411.2 | partial | all |
| `src/mainview/components/ChopsPanel.tsx:209` | `choose` | 5 | 30 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:221` | `start` | 8 | 72 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:231` | `busyElsewhere` | 7 | 56 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:243` | `openChop` | 7 | 56 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:259` | `cancel` | 7 | 56 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:269` | `persist` | 5 | 30 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:287` | `save` | 9 | 90 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:313` | `remove` | 6 | 42 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:332` | `arrange` | 5 | 30 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:379` | `onHandlePointerMove` | 7 | 56 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:399` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:419` | `scrollWhileDragging` | 7 | 56 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:463` | `chooseSoundFile` | 5 | 30 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:472` | `<arrow>` | 6 | 42 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:482` | `saveFileChopSound` | 8 | 72 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:496` | `editor` | 16 | 272 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:596` | `rowClass` | 10 | 39.6 | partial | CRAP |
| `src/mainview/components/ChopsPanel.tsx:612` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/ChopsPanel.tsx:619` | `<arrow>` | 8 | 72 | none | CRAP |
| `src/mainview/components/CommandPalette.tsx:109` | `onKeyDown` | 9 | 90 | none | CRAP |
| `src/mainview/components/Dialogs.tsx:33` | `Dialogs` | 43 | 71.9 | high | all |
| `src/mainview/components/DiffTab.tsx:18` | `describeOpened` | 5 | 30 | none | CRAP |
| `src/mainview/components/DiffView.tsx:165` | `stepLineTarget` | 6 | 42 | none | CRAP |
| `src/mainview/components/DiffView.tsx:191` | `<arrow>` | 6 | 42 | none | CRAP |
| `src/mainview/components/DiffView.tsx:357` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/DiffView.tsx:516` | `DiffView` | 33 | 52.2 | high | all |
| `src/mainview/components/DiffView.tsx:599` | `measureDrag` | 8 | 72 | none | CRAP |
| `src/mainview/components/DiffView.tsx:635` | `<arrow>` | 13 | 131.7 | partial | CRAP |
| `src/mainview/components/FeedbackDemo.tsx:29` | `actOut` | 5 | 30 | none (estimated) | CRAP |
| `src/mainview/components/FileViewer.tsx:36` | `FileViewer` | 55 | 55 | high | all |
| `src/mainview/components/FilesPanel.tsx:85` | `<arrow>` | 7 | 39.8 | partial | CRAP |
| `src/mainview/components/FilesPanel.tsx:107` | `onKeyDown` | 8 | 72 | none | CRAP |
| `src/mainview/components/GeneratePullRequestDialog.tsx:24` | `GeneratePullRequestDialog` | 21 | 462 | none | all |
| `src/mainview/components/GeneratePullRequestDialog.tsx:46` | `<arrow>` | 7 | 56 | none | CRAP |
| `src/mainview/components/GeneratePullRequestDialog.tsx:74` | `<arrow>` | 9 | 90 | none | CRAP |
| `src/mainview/components/IssuesBoard.tsx:181` | `IssuesBoard` | 55 | 56.6 | high | all |
| `src/mainview/components/OperationDialog.tsx:161` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/PullRequestPanel.tsx:28` | `PullRequestPanel` | 34 | 34 | high | all |
| `src/mainview/components/RepositorySection.tsx:72` | `RepositorySection` | 47 | 47 | high | all |
| `src/mainview/components/ReviewNotes.tsx:23` | `noteKeys` | 5 | 30 | none | CRAP |
| `src/mainview/components/ReviewNotes.tsx:331` | `SendReviewDialog` | 33 | 33.3 | high | all |
| `src/mainview/components/ReviewNotes.tsx:370` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/ReviewNotes.tsx:399` | `send` | 9 | 90 | none | CRAP |
| `src/mainview/components/ReviewersField.tsx:45` | `onKeyDown` | 9 | 90 | none | CRAP |
| `src/mainview/components/RunChopDialog.tsx:72` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/RunChopDialog.tsx:88` | `run` | 5 | 30 | none | CRAP |
| `src/mainview/components/RunChopDialog.tsx:101` | `onListKey` | 11 | 132 | none | CRAP |
| `src/mainview/components/RunChopDialog.tsx:126` | `onEditKey` | 5 | 30 | none | CRAP |
| `src/mainview/components/RunChopDialog.tsx:194` | `<arrow>` | 9 | 77.9 | partial | CRAP |
| `src/mainview/components/SendPromptDialog.tsx:50` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/SetupWizardDialog.tsx:30` | `SetupWizardDialog` | 41 | 168.3 | partial | all |
| `src/mainview/components/SetupWizardDialog.tsx:94` | `save` | 8 | 72 | none | CRAP |
| `src/mainview/components/SetupWizardDialog.tsx:119` | `submit` | 5 | 30 | none | CRAP |
| `src/mainview/components/SidePanel.tsx:95` | `showSidePanel` | 7 | 56 | none | CRAP |
| `src/mainview/components/Sidebar.tsx:133` | `<arrow>` | 9 | 90 | none | CRAP |
| `src/mainview/components/Sidebar.tsx:140` | `submitName` | 9 | 90 | none | CRAP |
| `src/mainview/components/Sidebar.tsx:161` | `onHeaderPointerMove` | 9 | 90 | none | CRAP |
| `src/mainview/components/Sidebar.tsx:209` | `onGroupPointerMove` | 11 | 132 | none | CRAP |
| `src/mainview/components/Sidebar.tsx:222` | `onGroupPointerUp` | 5 | 30 | none | CRAP |
| `src/mainview/components/Sidebar.tsx:369` | `groupSection` | 47 | 48.3 | high | all |
| `src/mainview/components/Sidebar.tsx:468` | `<arrow>` | 9 | 90 | none | CRAP |
| `src/mainview/components/SidebarIconDialog.tsx:139` | `<arrow>` | 5 | 30 | none | CRAP |
| `src/mainview/components/SoundPicker.tsx:28` | `choose` | 5 | 30 | none | CRAP |
| `src/mainview/components/SyncActionDialog.tsx:98` | `SyncActionDialog` | 14 | 210 | none | cognitive_crap |
| `src/mainview/components/SyncActionDialog.tsx:128` | `run` | 7 | 56 | none | CRAP |
| `src/mainview/components/SyncActionDialog.tsx:142` | `<arrow>` | 6 | 42 | none | CRAP |
| `src/mainview/components/TerminalPanel.tsx:97` | `<arrow>` | 7 | 56 | none | CRAP |
| `src/mainview/components/TerminalPanel.tsx:216` | `finish` | 6 | 42 | none | CRAP |
| `src/mainview/components/TerminalPanel.tsx:300` | `onKeyDown` | 5 | 30 | none | CRAP |
| `src/mainview/components/TerminalPanel.tsx:476` | `choose` | 7 | 56 | none | CRAP |
| `src/mainview/components/TerminalPanel.tsx:494` | `onMenuKey` | 7 | 56 | none | CRAP |
| `src/mainview/components/TerminalPanel.tsx:603` | `<arrow>` | 7 | 35.4 | partial | CRAP |
| `src/mainview/components/TextEditor.tsx:51` | `countMatches` | 6 | 42 | none | CRAP |
| `src/mainview/components/TextEditor.tsx:156` | `<arrow>` | 11 | 126.5 | partial | CRAP |
| `src/mainview/components/TextEditor.tsx:164` | `commit` | 6 | 42 | none | CRAP |
| `src/mainview/components/TextEditor.tsx:222` | `<arrow>` | 13 | 182 | none | cognitive_crap |
| `src/mainview/components/TextEditor.tsx:293` | `<arrow>` | 6 | 32.2 | partial | CRAP |
| `src/mainview/components/TextEditor.tsx:359` | `<arrow>` | 15 | 240 | none | CRAP |
| `src/mainview/components/Workspace.tsx:28` | `Workspace` | 30 | 30 | high | all |
| `src/mainview/components/WorktreeMenu.tsx:131` | `WorktreeMenu` | 9 | 90 | none | cognitive_crap |
| `src/mainview/components/WorktreeMenu.tsx:152` | `<arrow>` | 8 | 72 | none | CRAP |
| `src/mainview/components/WorktreeMenu.tsx:184` | `scrolled` | 5 | 30 | none | CRAP |
| `src/mainview/components/WorktreeMenu.tsx:209` | `openAt` | 5 | 30 | none | CRAP |
| `src/mainview/components/WorktreeMenu.tsx:214` | `onKeyDown` | 12 | 156 | none | CRAP |
| `src/mainview/components/WorktreeMenu.tsx:236` | `onInnerKeyDown` | 12 | 156 | none | CRAP |
| `src/mainview/components/WorktreeRow.tsx:266` | `WorktreeRow` | 40 | 41 | high | all |
| `src/mainview/components/WorktreeRows.tsx:53` | `onPointerDown` | 5 | 30 | none | CRAP |
| `src/mainview/components/WorktreeRows.tsx:63` | `onPointerMove` | 10 | 110 | none | CRAP |
| `src/mainview/components/settings/AgentsSection.tsx:93` | `confirmHook` | 8 | 72 | none | CRAP |
| `src/mainview/components/settings/AgentsSection.tsx:347` | `onSave` | 8 | 72 | none | CRAP |
| `src/mainview/components/settings/ChopsSection.tsx:260` | `onSave` | 9 | 90 | none | CRAP |
| `src/mainview/components/settings/ShortcutsSection.tsx:90` | `<arrow>` | 7 | 56 | none | CRAP |
| `src/mainview/components/settings/StatusHookParts.tsx:43` | `StatusHookDialog` | 8 | 72 | none | cognitive_crap |
| `src/mainview/components/settings/ThemeSection.tsx:175` | `onSave` | 5 | 30 | none | CRAP |
| `src/mainview/components/settings/ThemeSection.tsx:263` | `<arrow>` | 6 | 42 | none | CRAP |
| `src/mainview/components/settings/TimberSections.tsx:737` | `TimberScopeSettings` | 18 | 124.3 | partial | cognitive_crap |
| `src/mainview/components/settings/TimberSections.tsx:826` | `save` | 7 | 56 | none | CRAP |
| `src/mainview/components/settings/TimberSections.tsx:896` | `<arrow>` | 23 | 552 | none | all |
| `src/mainview/components/worktree-modes/name-field.tsx:60` | `onKeyDown` | 5 | 30 | none | CRAP |
| `src/mainview/engine/index.ts:10` | `createEngine` | 5 | 30 | none (estimated) | CRAP |
| `src/mainview/engine/mock-arenas.ts:140` | `inspectArena` | 5 | 30 | none | CRAP |
| `src/mainview/engine/mock-arenas.ts:147` | `attempts` | 5 | 30 | none | CRAP |
| `src/mainview/engine/mock-commands.ts:123` | `actOutNew` | 33 | 33 | high | all |
| `src/mainview/engine/mock-commands.ts:182` | `actOutOpen` | 30 | 30.9 | high | all |
| `src/mainview/engine/mock-terminals.ts:368` | `open` | 146 | 146.4 | high | all |
| `src/mainview/engine/mock-timber-config.ts:74` | `invalidFields` | 59 | 59.4 | high | all |
| `src/mainview/engine/mock-timber-config.ts:210` | `saveTimberSettings` | 43 | 43 | high | all |
| `src/mainview/palette.ts:199` | `actionEntries` | 49 | 49 | high | all |
| `src/mainview/store/store.ts:1167` | `update` | 41 | 45.3 | high | all |
| `src/mainview/store/store.ts:2053` | `readOpenFile` | 33 | 33.9 | high | all |
| `src/mainview/store/store.ts:2208` | `openFile` | 33 | 33 | high | all |
| `src/mainview/store/store.ts:2417` | `readChanges` | 34 | 34 | high | all |
| `src/mainview/theme-apply.ts:56` | `apply` | 6 | 42 | none | CRAP |
| `src/mainview/timber-settings-format.ts:429` | `machineDefault` | 10 | 55.5 | partial | CRAP |
| `src/phone/App.tsx:45` | `App` | 9 | 90 | none | cognitive_crap |
| `src/phone/App.tsx:65` | `settle` | 9 | 90 | none | CRAP |
| `src/phone/App.tsx:153` | `pairElsewhere` | 5 | 30 | none | CRAP |
| `src/phone/App.tsx:169` | `visible` | 8 | 72 | none | CRAP |
| `src/phone/screens/WorkspaceScreen.tsx:21` | `WorkspaceScreen` | 9 | 90 | none | CRAP |
| `src/phone/screens/WorkspaceScreen.tsx:28` | `touchStart` | 6 | 42 | none | CRAP |
| `src/phone/screens/WorktreeScreen.tsx:15` | `WorktreeScreen` | 5 | 30 | none | CRAP |
| `src/phone/socket-engine.ts:136` | `opening.addEventListener("close")` | 11 | 37.1 | partial (estimated) | CRAP |
| `src/shared/bots.ts:1001` | `readBotTake` | 30 | 30.2 | high | all |
| `src/shared/issue-lists.ts:139` | `readIssueListRecord` | 35 | 35 | high | all |
| `src/shared/status-hooks.ts:344` | `planCursorHooks` | 34 | 34 | high | all |
| `src/shared/status-hooks.ts:439` | `planGeminiSettings` | 38 | 38 | high | all |
| `tests/arenas.test.ts:248` | `test("create, then list, launch, and inspect,...")` | 10 | 31.6 | partial (estimated) | CRAP |
| `tests/dbus.test.ts:225` | `answer` | 13 | 49.5 | partial (estimated) | cognitive_crap |
| `tests/file-changes.test.ts:116` | `statusEntries` | 16 | 71.3 | partial (estimated) | cognitive_crap |
| `tests/shortcuts.test.ts:106` | `test("the table holds the terminal's, the edit...")` | 10 | 31.6 | partial (estimated) | CRAP |
| `tests/support/timber.ts:440` | `privateFolder` | 7 | 30.1 | partial | CRAP |

## Split the complex functions in src/mainview/components (issue 487)

Run on Linux x64 with Bun 1.4.5, Git 2.43, and Fallow 3.51.0.

Scope: every cyclomatic (over 20), cognitive (over 15), and large-function
(over 60 lines) finding in the 41 files the issue lists. The issue counted 55
functions, the cyclomatic and cognitive findings only; Fallow found 56, and 16
more in the same files over 60 lines only, so 72 functions were split. Long
functions in other component files are not part of this issue.

- Before, on main at f251f00, `bunx --no-install fallow health
  src/mainview/components --complexity --format json`: in the 41 files, 56
  cyclomatic or cognitive findings and 59 functions over 60 lines, 72
  functions in all. In the whole folder: 86 findings (30 over CRAP alone)
  and 81 functions over 60 lines, 38.5 per thousand functions. With measured
  coverage (`bun run coverage`, then the same command with `--coverage
  coverage/coverage-final.json`): 148 findings, 56 of them cyclomatic or
  cognitive and 92 over CRAP alone.
- After: in the 41 files, no cyclomatic, cognitive, or large-function finding.
  In the whole folder, with measured coverage: 62 findings, all over CRAP
  alone (issue 491's), and 8.1 functions over 60 lines per thousand.
  `settings/ChopsSection.tsx`, not in the list, changed to share code with
  the split files; its `ChopsSectionView` and one arrow are still over 60
  lines, both shorter than on main.
- How it was checked: Fallow leaves out the `large_functions` table when few
  functions are long, so each file was run alone (`fallow health <file>
  --complexity --format json`) and had to report no cyclomatic or cognitive
  finding and `vital_signs.unit_size_profile.very_high_risk` of 0, which is
  the share of functions over 60 lines. The 41 files and every new or changed
  file under src/mainview/components (66 files): all pass.
- No limit was raised, `.fallowrc.json` is unchanged, and no
  `fallow-ignore` comment or baseline was added.
- The splits move markup into plain render functions and the decisions into
  pure helpers in new `*-parts.ts` modules (24) beside their components, with
  tests in 34 new `tests/*-parts.test.ts(x)` files. Hooks stay in their
  components, or in custom hooks called at the same place every render.
  Existing test files are unchanged (`git diff --name-only -- tests` lists
  none). Two components were rendered to static markup in many states before
  and after (ChopsPanel in 7, the ChangesList, Workspace, MarkdownView, and
  setup wizard batch in about 100): the markup was byte for byte the same.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun run test` after the last fixes: 5705 passed, 30 skipped, 0 failed
  across 354 files. `bun run coverage`: the same counts, and "Wrote
  coverage/coverage-final.json: 467 files." An
  earlier coverage run had one headless Chrome failure in
  `tests/text-editor-browser.test.ts` ("Never happened: the click gave the
  editor the keyboard"), the same one issue 486 saw in CI; that file alone
  then passed, 22 of 22.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`: exit 0, no introduced complexity finding and
  no introduced clone group. The first run exited 1: 13 handlers and effects
  moved during the split counted as new, each over CRAP with no Bun test
  running it, and 4 new clone groups. The handlers' decisions moved into
  tested pure helpers, which left each handler at cyclomatic 4 or less, and
  the clones became shared functions. One inherited finding is worse, a
  warning only: the note-in-view effect in `DiffView.tsx`, unchanged code
  that moved into `useNotesHere`, CRAP 49.5 to 131.7.
- `bun run check:fallow`, and the same with `--coverage
  coverage/coverage-final.json`: "No issues found", exit 0.
- Not run: the desktop app, `bun run dev:web` by hand, Windows, and macOS.

## Blocked issues on the issues board (issue 499)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/issue-board.test.tsx tests/start-work.test.tsx
  tests/issue-lists-parse.test.ts tests/issue-search-parse.test.ts
  tests/issue-lists.test.ts tests/check-out-pull-request.test.tsx
  tests/palette.test.ts tests/issue-suggestions.test.ts
  tests/issue-search.test.ts tests/new-worktree-suggestions.test.ts`: 261
  passed, 0 failed. New tests cover reading `blockedBy` and `blocked`
  (given, left out by an older Timber, and one blocker that cannot be
  read leaving the field unknown and the issue read), the words for a
  link-blocked issue (one, several, a GitHub blocker in another
  repository, more than five), a label-blocked issue, and one whose links
  are unknown, Start work refused for each while not blocked and unknown
  keep it, the lasting refusals said before the block, the drawn cards of
  GitHub, Jira, and Linear with their Blocked mark and disabled Start work,
  an older Timber keeping Start work everywhere, and the mock's samples
  following Timber's rule. `tests/fixtures/timber-app-issue-lists/open-blocked.json`
  is written by hand to the contract's shape (Coding-M8s/timber#253), not
  captured: no issue of this repository is blocked now.
- `bun run test`: 5456 passed, 0 failed, across 320 files.
- `bun run typecheck`: exited 0.
- `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow`: no issues.
- `bunx fallow audit --base origin/main`: exit 0, with warnings: the card
  (`IssueCard`) slightly more complex by the Blocked mark, and inherited
  findings only.
- Not run: the desktop app, `bun run dev:web` by hand, a real tracker,
  Windows, and macOS.

## Split the complex functions in the store, the mock engine, and the rest of src/mainview (issue 488)

Run on Linux x64 with Bun 1.4.5, Git 2.43, and Fallow 3.51.0.

Scope: every cyclomatic (over 20) and cognitive (over 15) finding in the 31
files the issue lists, and every function there over 60 lines, except three
factory closures left as they are by choice (below).

- Before, on main at 6a35bec, each file alone with `bunx --no-install
  fallow health <file> --complexity --format json --quiet --report-only`:
  55 cyclomatic or cognitive findings, the issue's count (store.ts 15,
  terminal-format.ts 3, mock-timber-config.ts 3, two each in
  timber-settings-format.ts, status-hook-format.ts, palette.ts, mock.ts,
  mock-commands.ts, and mock-arenas.ts, one in each of the other 22). The
  worst: mock-terminals.ts `open` (cyclomatic 146, cognitive 158, 192
  lines), mock-timber-config.ts `invalidFields` (59, 76), and palette.ts
  `actionEntries` (49, 94, 140 lines).
- Fallow's JSON lists no function by its length alone, so the long ones
  were found with the same command and `--max-cyclomatic 0 --max-cognitive
  0`, which reports every function with its `line_count`. Before: 20
  functions over 60 lines, 8 of them factory closures (`createAppStore`
  4308 lines, `createMockEngine` 1148, `createMockTerminals` 578,
  `createMockArenas` 202, `createMockTimberConfig` 159, `createMockChops`
  91, `createMockWorktreeFiles` 88, `createMockStatusHooks` 81).
- After: no cyclomatic or cognitive finding in the 31 files or in the 8
  new source modules. Over 60 lines, only the three factories kept as they
  are: `createAppStore` (4395 lines, longer since some of its inner
  functions were split inside it), `createMockEngine` (1120), and
  `createMockTerminals` (452). Splitting those means rebuilding each
  factory, which is left for a follow-up, so the issue's unit-size
  criterion is met for every other function but not for these three. The
  other five factories keep their state in one object and call
  module-level functions, and are under 60 lines.
- No limit was raised, `.fallowrc.json` is unchanged, and no
  `fallow-ignore` comment or baseline was added.
- Pure helpers are exported in place in the format, palette, and mock
  modules, and are in new modules for the store (`bot-approval.ts`,
  `changes-read.ts`, `chop-run.ts`, `issue-reads.ts`, `judged-diff.ts`,
  `open-file.ts`), the window (`src/mainview/app-parts.ts`), and the phone
  page (`src/phone/app-parts.ts`), tested in 36 new test files. Existing
  test files are unchanged (`git diff --name-only origin/main -- tests`
  lists only new files).
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- After a rebase onto main at b9e2749, whose new sample issues needed
  two expected lists in the new tests/mock-issue-lists.test.ts updated,
  `bun run coverage`: 6022 passed, 30 skipped, 0 failed
  across 390 files, and "Wrote coverage/coverage-final.json: 475 files."
  `bun run test tests/phone-page-browser.test.ts`, the phone page in
  headless Chrome: 9 passed, 0 failed.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`: exit 0, "No introduced issues in 79
  changed files". The first run exited 1: 3 new clone groups and 3
  functions over CRAP 30. The clones were copies that were already on main
  and that the split made Fallow see: the switch that answers "Open in
  editor" from a started session (now one `editorStartedResult` in
  src/shared/editor.ts, used by src/bun/editor.ts and the mock engine),
  `worktreeRecord` in mock-rebase.ts and mock-pr.ts (now one), and the
  store's "session now shown" fields (now `shownNow`). The CRAP findings
  were unchanged or moved code with no Bun test: `machineDefault` and the
  mock arenas' `inspectArena` now have tests, and the zoom keys' decision
  moved from App.tsx into the tested `zoomStepOf`. One inherited finding
  is left, a warning only: `open` in src/bun/editor.ts (cognitive 22,
  issue 489's), shorter than on main.
- `bun run check:fallow`, and the same with `--coverage
  coverage/coverage-final.json`: "No issues found", exit 0.
- Not run: the desktop app, `bun run dev:web` by hand, Windows, and macOS.

## Shortcuts for New worktree, new sessions, and Settings (issue 446)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/shortcuts.test.ts tests/shortcuts-section.test.tsx
  tests/palette.test.ts tests/workspace-keys.test.ts
  tests/workspace-keys-browser.test.ts tests/shortcut-keys-browser.test.ts
  tests/terminal-panel-parts.test.ts tests/command-palette.test.tsx
  tests/app-shell.test.tsx tests/new-worktree-dialog.test.tsx
  tests/terminal-store.test.tsx tests/waiting.test.tsx
  tests/chops-panel.test.tsx tests/run-chop.test.tsx tests/chop-run.test.tsx
  tests/agents.test.tsx tests/files-panel.test.tsx tests/changes-panel.test.tsx
  tests/settings-buttons-browser.test.ts tests/worktree-menu.test.tsx
  tests/worktree-order-browser.test.ts tests/run-chop-browser.test.ts`: 452
  passed, 0 failed. New tests cover the four defaults and the agent
  session's lack of one, the comma chord (not with Shift, not the keypad's
  decimal key), Reset back to no key, saved keys that clash with a new
  default being dropped, which press each key is and when the window takes
  it (no quit question, no dialog but its own), what each runs and every
  case where it does nothing (no worktree selected, no repository, Timber
  not ready, a missing or removed folder, a session already starting, no
  default agent), the palette rows and tooltips naming the keys as set,
  and, in headless Chrome, Ctrl+N and Ctrl+, from the sidebar, Ctrl+T from
  the sidebar and from a focused terminal starting a terminal that takes
  the keyboard without the program getting the key, a held Ctrl+T starting
  nothing more, and the agent session's key once set starting the default
  agent and doing nothing with no agent saved.
- `bun run test`: 5739 passed, 0 failed, across 356 files. CI first
  found `tests/preferences.test.ts` saving the palette on Ctrl+T, now a
  default; it saves Ctrl+R instead.
- `bun run typecheck`: exited 0.
- `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow`: no issues.
- `bun run coverage`, then `bunx fallow audit --base origin/main --coverage
  coverage/coverage-final.json`, as CI runs it: exit 0, with warnings:
  inherited complexity findings only, `actionEntries` in
  `src/mainview/palette.ts` slightly less complex than on main. CI first
  failed it on the shortcut field's key handler, which moved and had no
  coverage; it is now `pressedShortcutChange` and `resetShortcutChange`,
  pure and tested.
- Not run: the desktop app (so whether its webview hands
  Ctrl+N and Ctrl+T to the page is not checked), Windows, and macOS.

## Agent worktrees under the worktree of the session that made them (issue 503)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/agent-worktrees-read.test.ts tests/agent-worktrees.test.ts
  tests/agent-worktree-rows.test.tsx tests/agent-worktrees-store.test.tsx
  tests/layout.test.ts tests/settings-parse.test.ts tests/saved-layout.test.ts
  tests/window-memory.test.ts tests/shell.test.ts tests/preferences.test.ts
  tests/repository-list.test.ts tests/force-pushes.test.ts tests/store.test.ts`:
  351 passed, 0 failed. New tests read transcripts laid out as Claude Code
  writes them in real temporary folders: a subagent and its parent
  session, a parent named by its transcript where the folder name would
  decode to another path, a session in a folder inside a worktree, a
  missing parent transcript and one with no `cwd`, a malformed line, a
  record not marked as a subagent's, a record across the 64 KB pieces and
  one past the 256 KB limit, two sessions naming one worktree (the newer
  wins), a worktree listed through a link, `CLAUDE_CONFIG_DIR`, a changed
  file read again and an unchanged one not, two repositories whose folder
  names start the same not making each other read again, and nothing in
  the folder changed by a read. Others cover the nesting rule (one level
  deep, loops, a parent not listed, an arena's attempt), the rows that show
  with and without a filter, the toggle line's words, description, and
  markup, the saved open lists, the sidebar over the mock engine (collapsed
  by default, opened and kept across a restart, opened by a selection,
  rows that never move, a parent that moves with its list), and the main
  process's answer for a repository not listed, a failed listing, and one
  that throws.
- `bun run test`: 6112 passed, 1 failed, 19 skipped, across 396 files.
  The failure is `tests/worktree-pr.test.ts` ("a refusal pushes nothing"),
  which fails the same way on origin/main here: the installed Timber is
  0.3.0, whose refusal is worded differently. The skipped ones are the
  browser tests, as no browser is installed.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run build:web`: built.
- `bun run check:fallow`: no issues.
- `bunx fallow audit --base origin/main --coverage coverage/coverage-final.json`,
  with the coverage of a full run as CI makes it: exit 0, no introduced
  issues in 32 changed files.
- Real transcripts on this machine (read-only): every subagent transcript's
  first record has `cwd` and `"isSidechain": true`; those of agents with
  worktrees name the agent worktree, and their parent session's first
  `cwd`, within the first 8 lines and 6 KB, names the session's worktree.
- Not run: `bun run dev:web` in a browser, the desktop app, Windows, and

Run for stopping the Changes list flashing on every background read (issue
416), Linux x64 with Bun 1.4.2 and Google Chrome:

- Cause confirmed by reading the code: the file watch's reload was a tracked
  `reload-repository`, and the read that `ChangesReader` then made was a
  tracked `read-changes`, so `changesBusy` was true for every one and the list
  got `refreshing`, the spinner, and a disabled Refresh.
- `bun test tests/changes-tab.test.tsx tests/store.test.ts`: passed. New
  window tests: five reports of a change, each with the read that follows,
  never give the list `refreshing`, the spinner, the announcement, or a
  disabled Refresh; the read after the person's own reload shows the spinner,
  with the watch's reload running first; a read with the same result leaves
  `changes` the same object; a new file still shows; a failed background read
  shows its problem. With `readsQuietly` made to answer false (the reload of the watch
  stayed untracked, so this is not the old code itself), six of the new window
  and browser tests failed, as the old behavior would make them.
- `bun test tests/changes-quiet-browser.test.ts` in headless Chrome: passed.
  `timberMock.announceChangesEvery` adds a file every 300 ms; a mutation
  observer and a frame loop saw no `.refreshing`, no `.changes-spinner`, and an
  opacity of 1 throughout, and the same through 30 seconds of a file added
  every second; eight files showed; the keyboard stayed on its file,
  Refresh stayed enabled, an open dialog stayed with the same list
  reported every 200 ms, and a list of 80 files kept its scroll and its
  focused file; Refresh still dimmed and showed the spinner.
- `bun run test`: 4,748 passed, 19 skipped, 9 failed. All nine were browser
  tests that timed out under the load of the full run (a different set in each
  of three runs). The files of the first two runs' failures, and the chops
  panel's, passed when run alone; the rest of the third run's were not rerun.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- Not run: the desktop app, a real agent writing for 30 seconds, Windows, and
  macOS.

## Bundled Timber 0.3.0, and the window maximized once shown

- `timber-pin.json` now names Timber 0.3.0, with each SHA-256 copied from
  the release's `SHA256SUMS` files. `LICENSE` is unchanged;
  `THIRD_PARTY_NOTICES.txt` changed. The bundled 0.2.0 has no `__app-bot`
  command, so with Settings, Timber on the bundled Timber the Bots tab said
  this Timber has no bots even with 0.3.0 on PATH.
- `bun run fetch:timber`: downloaded the 0.3.0 binary, `LICENSE`, and
  `THIRD_PARTY_NOTICES.txt` for linux-x64, every checksum matched, and the
  binary answers `0.3.0`. `timber __app-bot list` in an empty repository
  printed `{"schemaVersion":1,"outcome":"found","bots":[],"diagnostic":null}`.
- `tests/worktree-pr.test.ts` now accepts either refusal for a reviewer
  Timber cannot take: 0.2.0 checks the reviewer first, 0.3.0 checks the
  remote first. It passed with 0.2.0 and with 0.3.0 first on PATH.
- `bun run test` with the pinned 0.3.0 first on PATH, as CI runs it: 6113
  passed, 0 failed, 19 skipped (the browser tests), across 396 files.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- The window: a saved maximized window is now maximized after it is shown
  rather than while still hidden (`src/bun/index.ts`), as on Linux it
  otherwise opened at its normal size while counting as maximized.
- Not run: the built desktop app, Windows, and macOS.

## A repository's ports open at its own address (issue 514)

- `bun run test tests/port-addresses.test.ts tests/port-addresses-store.test.ts tests/port-addresses-ui.test.tsx tests/port-addresses-browser.test.ts`:
  the fill and check helper (`{port}` replaced as plain text, an empty
  field clearing, a template without `{port}`, `ftp:`, `javascript:`,
  `file:`, an inner space or tab, `http://h:1{port}`, and one too long all
  refused with their reason), the settings file (round trip, a file
  without `portAddresses` read and written back byte for byte, an entry
  that cannot be read or names no listed repository dropped alone), the
  main process over a real settings file in a temporary folder (save,
  edit, clear back to the same bytes, refused and unknown saving nothing,
  `TIMBER_APP_REPOS` answering `overridden`, a new holder reading the
  template back as after a restart, and removing a repository dropping
  its template), and the Ports list and dialog over the mock engine (Open,
  Copy, their tooltips and the copied toast at the template and at
  localhost without one, Address... closing the list and opening the
  dialog with a port from it, the preview, each outcome of a save, and a
  reload that read the templates before a save answered leaving the saved
  one). In headless Chrome over the mock engine: the list at localhost,
  Address... refusing a template without `{port}` with Save off, saving
  one with Enter, the toast, every Open and Copy at the template, and an
  empty field clearing it.
- Related tests (`bun run test` on the files above with
  `tests/ports.test.ts tests/ports-view.test.tsx tests/ports-parse.test.ts tests/settings.test.ts tests/settings-parse.test.ts tests/sidebar-icons-store.test.ts tests/mock-sidebar-icons.test.ts tests/store.test.ts tests/app-shell.test.tsx tests/sidebar-icons-browser.test.ts`):
  228 passed, 0 failed, across 14 files.
- `bun run typecheck`: exited 0. `bun run check:fallow`: no issues.
  `fallow audit --base origin/main`: exit 0, no introduced findings; one
  warning, `otherDialog` in `src/mainview/components/Dialogs.tsx` one
  case longer.
- Not run: `bun run dev:web` in a browser, the desktop app, Windows, and
  macOS.

## Resolving a paused rebase with the default agent (issue 513)

Replaced by issue 718, below: the app no longer starts an agent for a paused
rebase, and `src/bun/rebase-agent.ts` and `tests/rebase-agent.test.ts` are gone.

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Timber 0.3.0 on PATH.

- The window never sends the prompt. `Engine.resolveRebaseConflicts` takes
  the worktree and the base Timber reported; the main process
  (`src/bun/rebase-agent.ts`) reads the conflicted files and the commit the
  rebase goes onto from Git, and names the window's base only when
  `git rev-parse --verify` resolves it to that commit.
- `tests/rebase-agent.test.ts`, in a temporary repository whose two
  worktrees' rebases onto `main` stopped on conflicts (one with a file whose
  name has a line break): the default agent starts with the prompt sent as a
  prompt chop's, naming every conflicted file; the worktree's files, `HEAD`,
  and `REBASE_HEAD` are unchanged afterwards; the repository's own default
  agent wins; a base that is words, a legal name such as `feat/#12`, another
  branch, or none, gives the onto commit instead; a rebase with every file
  staged still starts; a worktree with no rebase paused, one not listed, no
  agent saved, none found, and the repository's pick not found start
  nothing; a Git that times out is said so.
- `tests/rebase-dialog.test.tsx`: the prompt builder (base, every file,
  resolve, stage, continue, repeat, ask, never abort, a control character
  shown as U+FFFD), which bases may be named, "Resolve with <agent>" beside
  "Open a terminal here", the button off with each reason as its tooltip,
  and, through the mock engine, a rebase that stops on conflicts, then the
  default agent starting in that worktree on the Workspace tab, waiting while
  held, and getting exactly one prompt once ready.
- `tests/terminals.test.ts`: a rebase prompt not sent in time says the
  rebase is still paused, not to run a chop.
- `bun run test`, after rebasing onto issue 514: 6166 passed, 19 skipped
  (the browser tests, as no browser is installed), 0 failed, across 401 files.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow`: no issues.
- `bunx fallow audit --base origin/main --coverage coverage/coverage-final.json`,
  with the coverage of a full run as CI makes it (`bun run coverage`): exit
  0. A first CI run failed it on a clone in the mock engine's Timber
  commands and on `savedPrograms` in `src/bun/terminals.ts` (no coverage),
  both counted against this change because it touched or moved them; the
  mock's worktree checks are now one `readyWorktree`, and
  `tests/terminals.test.ts` covers `savedPrograms`.
- Not run: a click on the button in a browser or the desktop app (the repository
  has no DOM click test outside the browser tests), `bun run dev:web` by hand,
  Windows, and macOS.

Run for Qwen Code, Amp, and Pi (issue 356), Linux x64 (Fedora Linux 44) with
Bun 1.4.2, on 2026-11-27:

- Installed from npm into Node 25.8.1's global folder: `@qwen-code/qwen-code`
  0.28.4 (`qwen`); `@sourcegraph/amp` 0.0.1795636836-g0a818e (`amp`), which
  updated itself to 0.0.1795809628-g8ae72c between 2026-11-25 and 2026-11-27 (closed source, so its
  compiled binary was searched for strings); and `@earendil-works/pi-coding-agent`
  1.7.0 (`pi`), since `@mariozechner/pi-coding-agent` 0.73.1 is deprecated.
  The source of Qwen Code and Pi was read at tags v0.28.4 and v1.7.0. No
  Claude model was used: Qwen Code ran on OpenRouter's free
  `nvidia/nemotron-3-ultra-550b-a55b:free`, Pi on `openai-codex/gpt-6-luna`
  with a ChatGPT sign-in, and Amp with `-m openai/gpt-6-luna`.
- Each ran in a pseudo terminal of 120 by 40 from a Python script, with
  `TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=timber-app`, and
  the variables the app leaves out removed. The script answered the OSC 7501
  probe with the app's `PROBE_ANSWER`, device attributes, cursor position, and
  color queries, typed prompts as bracketed pastes and Enter, and logged every
  OSC 7501 report. Each ran in a new temporary Git repository. This was not
  the desktop app; the run through the app's own sessions is the last bullet.
- Qwen Code 0.28.4:
  - No probe. `state=idle:app=qwen-code` about 1.7 seconds after start. A
    prompt gave `working` and `done`. With `--approval-mode default`, a shell
    command gave `blocked:kind=permission`, then `working` and `done` after
    Enter approved it. Its default approval mode ran `rm` without asking.
  - `qwen --session-id <new uuid>` used that id. At quit it printed "To
    continue this session, run qwen --resume <id>" and wrote
    `projects/<folder>/chats/<id>.jsonl`, with `<id>.runtime.json` and
    `<id>.title.json` beside it. `qwen --resume <id> --approval-mode default`
    went back to the conversation and named a file removed in an earlier turn.
  - `--resume` with an unknown id printed "No saved session found with ID"
    and exited. `--session-id` with an existing id printed "Session Id ...
    already exists (active or archived)" and exited.
  - A `--session-id` session that quit before any message left only
    `<id>.runtime.json`, and `--resume` then found no session.
  - `qwen auth` is listed as "Configure authentication (removed)" in
    `qwen --help`.
- Pi 1.7.0:
  - Probes. After the answer, `state=idle:app=pi` at once; a prompt gave
    `working` and `done`; `state=clear` at exit.
  - `pi --session-id <new uuid>` wrote `sessions/--<folder>--/<time>_<id>.jsonl`
    once there was a message. A second `pi --session-id <same id>` went back
    to it, answered from the earlier turn, and there was still one file.
  - No tool approvals by default; `blocked` only for an extension's dialog
    (source). From the source: `--session-id` cannot be combined with
    `--session`, `--continue`, or `--resume`; the id must match
    `^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$`; `PI_CODING_AGENT_DIR` (or
    `--agent-dir`) moves the agent folder; `PI_CODING_AGENT_SESSION_DIR`,
    `--session-dir`, and a `sessionDir` setting move the sessions.
  - No sign-in status command; `/login` inside.
- Amp 0.0.1795809628-g8ae72c:
  - Probes at start, then reports nothing, not even `idle`, for 25 seconds
    with no input. Bracketed paste was on from its first bytes. After the
    first paste and Enter: `state=idle:app=amp`, `working`, and `done` (with a
    base64 `msg`).
  - Default settings ran `rm a.txt` with no approval. With a `--settings-file`
    holding `"amp.permissions": [{"tool": "Bash", "action": "ask"}]`:
    `working`, then `state=blocked:app=amp` with the message "Input needed" and
    no kind, then `working` and `done` after Enter.
  - Threads are `T-<uuidv7>` on ampcode.com. `amp threads continue <id>` goes
    back to one; an unknown id printed "Thread https://ampcode.com/threads/T-...
    does not exist." No flag sets a new thread's id. Locally, only
    `~/.local/share/amp/last-threads/` holds a thread id, under a name made from
    a hash of the folder, so Amp starts fresh after a restart.
  - `amp login` signs in through a device code in the browser.
- Arena tools: Timber's main branch (`src/arena/tools.ts` at 0d98eeb) lists
  `qwen`, `amp`, and `pi`; the installed Timber 0.2.0 does not list them.
  After the rebase onto main, which bundles Timber 0.3.0 (`timber-pin.json`),
  on 2026-11-29: `bun scripts/fetch-timber.ts`, then
  `vendor/timber/v0.3.0/linux-x64/timber __app-arena tools` listed `qwen`
  and `pi` as interactive and `amp` as not, so with the bundled Timber an
  arena group offers Qwen Code and Pi and not Amp.
- The real Qwen Code, Amp (with `-m openai/gpt-6-luna`), and Pi through
  `createTerminalSessions` from a Bun script, in a new temporary repository
  with the real home folder, each started as an agent from Settings with a
  prompt chop. The script answered device attributes, cursor position, and
  the OSC 10 and 11 color queries as the window's terminal does; the app
  answered the probe itself.
  - Qwen Code: started as `qwen --session-id <uuid>`, its mark (`program`
    and `agentBrand` `qwen`), `idle` at 1.5 seconds, the prompt sent at 2.8
    seconds, `working`, `done`. Opened again with that id as `resume`, it
    started as `qwen --resume <uuid>`, and its answer named the word given
    in the first session.
  - Pi: started as `pi --session-id <uuid>`, `idle` at 0.5 seconds, the
    prompt sent at 0.8, `working`, `done`. Opened again with that id, it
    started with the same words, went back to the same one session file,
    and answered with the word from the first session.
  - Amp: brand `amp`, no report before input, the prompt sent at 5.5 seconds
    through the 5 second rule for an agent that keeps redrawing (its welcome
    screen moves), then `idle`, `working`, and `done`. Run first without
    answering device attributes and the cursor position, Amp was still
    waiting for those answers when the prompt went at 1.8 seconds after half a
    second of quiet, and it never took it: a session whose terminal answers
    nothing, which the window's terminal always does, would lose the prompt.
- Tests: `bun run test tests/agent-registry.test.ts tests/agent-resume.test.ts
  tests/agent-conversations.test.ts tests/agent-prompt.test.ts
  tests/arenas-parse.test.ts tests/agents.test.tsx tests/agent-row-pick.test.tsx
  tests/agent-icon.test.tsx tests/terminals.test.ts tests/arenas-view.test.tsx
  tests/arenas.test.ts tests/agent-lookup.test.ts tests/agent-status.test.tsx
  tests/agent-marks-browser.test.ts tests/new-worktree-agent.test.tsx
  tests/repository-agents.test.tsx tests/agent-sign-in.test.tsx
  tests/status-hooks.test.ts tests/program-status.test.ts
  tests/session-layout.test.ts`: 582 pass, 0 fail. `bun run typecheck`:
  exited 0.
- After the rebase onto main (at eba8e54), on 2026-11-30, with Timber 0.3.0
  from `bun scripts/fetch-timber.ts` first on PATH: `bun run test` (the
  whole suite): 6181 passed, 19 skipped, 5 failed, all in files this change
  does not touch: `tests/text-editor-browser.test.ts` (the typing speed),
  `tests/diff-colors-browser.test.ts` (two, at the 30 second limit), and
  `tests/open-file-disk.test.tsx` (two). Run alone, each passed in full:
  22, 2, and 9. The typing speed check and `tests/open-file-disk.test.tsx`
  also failed now and then on main, alone, on this computer. An earlier run of the
  whole suite also failed `tests/mock-arenas.test.ts`, a test from main that
  expected `pi` in the refusal of an effort for Pi; it now expects `Pi`, the
  label Timber 0.3.0 prints. `bun run typecheck`, `bun run
  typecheck:desktop`, `bun run check:fallow`, and `bunx --no-install fallow
  audit --base origin/main`: all exited 0, with no function worse than on
  main once the rule of `considerPrompt` moved into `waitsForReport`.
- Not run: the desktop app, Windows, macOS, and a screen reader.

Run for secure phone pairing (issue 451), on 2026-11-28:

- `bun add --exact tweetnacl@1.0.3`: installed; `package.json` pins `1.0.3`;
  the notice is in `licenses/tweetnacl.txt`.
- `bun run test tests/phone-secure-channel.test.ts tests/phone-offer.test.ts tests/phone-fingerprint.test.ts tests/phone-protocol.test.ts`:
  passed (35 tests at first run).
- `bun run test` over every `tests/phone-*.test.ts(x)` file plus
  `tests/settings-nav.test.ts`, `tests/shortcuts-section.test.tsx`,
  `tests/store.test.ts`, `tests/worktree-order-mock.test.ts`, and
  `tests/settings-buttons-browser.test.ts`: 271 passed, 0 failed, 18 files.
  Chrome and the installed Timber were found, so the phone browser tests ran
  and none was skipped.
- `bun run typecheck`: no errors.
- `bun run build:phone`: built.
- Looked at by eye in headless Chromium through the Playwright browser:
  Settings, Phone in the browser build (`bun run dev:web`, mock engine) at
  1280x800 with the bridge turned on and two mock phones, and the built
  phone page's Confirm screen at 390x844 from a generated offer link. Both
  were compared with the mock stills "3 · Desktop: Settings, Phone" and
  "3 · Phone: confirm pairing". Cancel was bold and was set to regular
  weight after.
- Not run: the app started with the bridge on (`bun run start`); a real
  iPhone or Android phone; Windows; macOS. These are for a person after
  merge.

Final review fixes: a separate review found no blockers and three things to
fix, all fixed with tests: Cancel on Confirm cleared an existing pairing (it
now clears only the record made for that code); a bare close 4426 could make
the phone forget its saved desktop after its one reload (it now keeps it);
and returning to the front on Confirm reconnected the old desktop and left
Confirm (it now stays). Also fixed: the text for a desktop that no longer
knows the phone, last seen when the bridge stops, a failed save while a phone
pairs (the code stays unspent), a problem shown twice in Settings, Phone,
stale close-code comments, the mock's bridge-off event and error text, and
the Windows note on the key file's mode. After the fixes the same
`bun run test` command: 278 passed, 0 failed, 18 files; `bun run typecheck`:
no errors; `bun run build:phone`: built.

After the rebase onto main (873ff25), on 2026-11-29, so that CI's Fallow
audit passes: the QR tile's white moved from the stylesheet onto the tile in
`PhoneSection.tsx`, beside the code's black, since the theme test refuses a
color of the stylesheet's own; `src/phone/App.tsx` follows main's split into
hooks with its decisions in `src/phone/app-parts.ts`; `parseFile`,
`readOffer`, the phone socket's message listener, and the bridge status and
start in `src/bun/index.ts` were split into smaller functions; the JSON
object reader is shared from `src/shared/phone/protocol.ts`; and the phone
name is cleaned by character code, with no lint suppression.

- `bun run test --coverage --coverage-reporter=lcov --coverage-dir=coverage`:
  6198 passed, 2 failed, both in `tests/text-editor-browser.test.ts` with the
  machine at a load average of 56; that file alone afterwards: 22 passed,
  0 failed. This change touches no editor file.
- `bun scripts/lcov-to-istanbul.ts coverage/lcov.info`, then
  `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json`:
  exit 0.
- `bun run check:fallow`: no issues.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun test` over every `tests/phone-*.test.ts(x)` file plus
  `tests/theme.test.ts tests/store.test.ts tests/settings-nav.test.ts tests/shortcuts-section.test.tsx tests/settings-buttons-browser.test.ts`:
  333 passed, 0 failed, 19 files.
- `bun run build:phone`: built.

Again after the rebase onto main (eba8e54), on 2026-11-30, with the machine at a
load average of 5: `bun run test --coverage --coverage-reporter=lcov --coverage-dir=coverage`:
6254 passed, 0 failed, 409 files; the Fallow audit with that coverage: exit
0; `bun run check:fallow`: no issues; `bun run typecheck` and
`bun run typecheck:desktop`: exited 0; `bun run build:phone`: built.

## Tag stripe back, tint only for merged rows

- Tags draw the 3px stripe again, the worktree on screen trades it for a
  2px border in its tag color, and a colored header has the stripe on its
  quiet surface, as before issue 480. Only a row whose pull request is
  merged is tinted, in the merged color, tagged or not, and it keeps its
  tag's stripe or border. The strength is now worked out over the merged
  tint alone (`mergedTintStrength`, `--merged-tint`): 14% in Timber Dark,
  7% in Timber Light, 10% in Solarized Light, and 16% in the others.
- `bun run test tests/theme.test.ts tests/worktree-tags.test.ts
  tests/worktree-tags-browser.test.ts`: 55 passed, 0 failed. In headless
  Chrome in Timber Dark and Timber Light they cover each tag's stripe and
  no fill on a tagged row, a merged row's tint, its stripe, and its merged
  mark, the worktree on screen with its border, hover, the focus ring, and
  a colored header's stripe.
- `bun run typecheck` and `bun run check:fallow`: both passed.
- Not run: the desktop app, Windows, and macOS.
- Tag colors: the maintainer found the old ones too close to tell apart,
  then a plainer set still too bland, and asked for near neon colors.
  Timber Dark is now blue #2f7dff, hot pink #ff3fa4 (Review), yellow
  #ffe600, green #39ff6a, and purple #b44dff; Timber Light, where a bright
  color would fall under 3:1, the most saturated that keep it: #0050ff,
  #d4007a, #a08000, #008a2e, and #8a00e6. A script over the theme module
  checked each keeps 3:1 on every surface (lowest 4.41 in Timber Dark,
  3.13 in Timber Light) and matches no status color.
  `bun run test tests/theme.test.ts tests/theme-files.test.ts
  tests/worktree-tags.test.ts tests/worktree-tags-browser.test.ts
  tests/worktree-tags-ui.test.tsx`: 98 passed, 0 failed.
- The other built-in themes (the same test files: 98 passed, 0 failed): Catppuccin Mocha, Gruvbox Dark, Nord, and
  Solarized Dark take #5c9dff, #ff5cb3, #ffe600, #39ff6a, and #c77dff, and
  Solarized Light takes #0050ff, #d4007a, #8a6e00, #007a28, and #8a00e6.
  The Timber Dark set fell under 3:1 in Nord (2.61) and the Timber Light
  set in Solarized Light (2.82); with these, the lowest is 3.56 in Nord
  and 3.65 in Solarized Light, and none matches a status color.
- The green looked teal beside the blue, so it is a pure lime now, with no
  blue in it: #4cff00 in the dark themes, #348c00 in Timber Light, and
  #2e7f00 in Solarized Light (OKLCH hue 140, from 147). The lowest green
  contrast is 3.57 in Timber Light.

## Tag tint and stripe together, merged rows by their name

- Tagged rows and colored headers take the tint of PR #481 again, beside
  their stripe; the worktree on screen keeps its tint under the selected
  fill with its border. A merged row is no longer tinted purple: its name
  is in the merged color. `tagTintStrength` holds the merged color to
  4.5:1 on every tag's tint, so the merged color changed in Timber Light
  (#9333ea to #6f42c1), Nord (#b48ead to #d0aecb), and Solarized Light
  (violet to #4a4fa8); without that, Nord's merged name fell to 4.29 and
  Solarized Light's to 3.34. Strengths: Timber Dark 10%, Timber Light 5%,
  Catppuccin Mocha 16%, Gruvbox Dark 10%, Nord 12%, Solarized Dark 8%,
  Solarized Light 6%, with no contrast warnings in any built-in theme.
- `bun run test tests/theme.test.ts tests/theme-files.test.ts
  tests/worktree-tags.test.ts tests/worktree-tags-browser.test.ts
  tests/worktree-tags-ui.test.tsx`: 98 passed, 0 failed. In headless
  Chrome in Timber Dark and Timber Light: each tag's stripe and tint at the
  theme's strength, a merged row's name in the merged color with its
  stripe, tint, and mark, the worktree on screen, hover, focus, and a
  colored header's tint and stripe.
- Not run: the desktop app, Windows, and macOS.
- The stripes and borders glared, so the dark themes' brightest tag colors
  are turned down: yellow #ffe600 to #dcc232, green #4cff00 to #55c91c, and
  pink #ff3fa4 to #f0509f in Timber Dark (#ff5cb3 to #f06aac in the other
  dark themes). Yellow goes from 13.40:1 to 9.55:1 and green from 12.63:1
  to 7.89:1 on Timber Dark's ground; the lowest is still 3.53 in Nord. A
  plain blend of every color toward the ground was tried first and
  dropped: at 80% the blue and purple already fell under 3:1. The tint
  strengths rise with it: Timber Dark 12%, Gruvbox Dark 13%, Nord 14%,
  Solarized Dark 10%. The same tag and theme test files: 98 passed, 0
  failed; `bun run typecheck` and `bun run check:fallow` passed.

## The merged worktree's name color as a setting

- Settings, Tags gains "Merged worktree name": Purple (the merged color,
  the default), Blue, Pink, Yellow, Green, or No color, saved as the
  `mergedName` preference through the preferences table, so the main
  process and the mock engine read, refuse, and save it with the rest.
  The sidebar sets `--merged-name` and the stylesheet draws a merged row's
  name with it. `inherit` was tried for No color and does not work on a
  custom property, which takes it for itself; `currentColor` does.
- `bun run test tests/merged-name.test.ts tests/preferences.test.ts
  tests/editor.test.ts tests/open-in-editor.test.tsx tests/shell.test.ts
  tests/theme.test.ts tests/worktree-tags.test.ts
  tests/worktree-tags-browser.test.ts tests/worktree-tags-ui.test.tsx
  tests/settings*.test.*`: 258 passed, 0 failed. They cover reading and
  refusing the choice, the default, the Tags section's field and options,
  a save and the next start over the mock engine, a refused value, the
  stylesheet's rule, and, in headless Chrome in Timber Dark and Timber
  Light, the sidebar's value, a green name, and No color drawn as the
  row's own text. The headless Chrome test first compared No color with
  another row's name and failed one run in two while that row's color
  moved after hover and focus; it now compares the name with its own
  parent, and passed four runs in a row.
- `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow`: all passed.
- Not run: the desktop app, Windows, and macOS.
- CI on the first push: the fallow audit failed, and so did test-windows.
  The audit scores CRAP from the shards' measured coverage, and the one
  line added to src/mainview/components/Sidebar.tsx brought that file's
  untested pointer handlers into the change (onGroupPointerMove 110,
  submitName 90, onHeaderPointerMove 72, onGroupPointerUp 30), with the
  Tags section's own onSave at 42. Run here against the run's own lcov
  (`gh run download`, `bun scripts/lcov-to-istanbul.ts`, then `bunx
  --no-install fallow audit --base origin/main --coverage
  coverage-final.json`), it showed the same five. Now the page's root gets
  --merged-name from a keeper in App.tsx (src/mainview/merged-name-apply.ts),
  Sidebar.tsx is as on main, and what a Save saves is
  `tagsSectionChange` in src/mainview/tags-settings-format.ts, tested
  without a window; the same audit exits 0. test-windows failed on the
  stylesheet test, whose selectors span a line, over Windows' CRLF line
  ends; the test now reads the file with LF line ends, and passed here
  against a CRLF copy of the stylesheet. The focused files: 261 passed, 0
  failed; `bun run typecheck`, `bun run typecheck:desktop`, and `bun run
  check:fallow` passed.

Run for live workspace status on the phone (issue 452), on 2026-11-28,
Linux x64 (Fedora, kernel 7.3.3-200.fc44) with Bun 1.4.2, Git 2.56.1,
Timber 0.2.0 on PATH, and Google Chrome 157.0.8103.78:

- `bun test` on each file: `tests/phone-protocol.test.ts` 8 passed,
  `tests/phone-bridge.test.ts` 31 passed (events only to the paired phone,
  `onConnected` on pairing, going, replacing, and stopping, and a
  `loadRepository` with anything but a path refused without calling its
  handler), `tests/phone-handlers.test.ts` 2 passed (an unlisted path
  answers null and is never read), `tests/phone-socket-engine.test.ts` 9
  passed, `tests/phone-format.test.ts` 13 passed (every status's words and
  color class, the worktree's most urgent status, the banner's oldest, count,
  and unlisted worktrees, tags), `tests/watched-attention.test.ts` 4 passed,
  `tests/phone-page-browser.test.ts` 10 passed, and
  `tests/phone-live-browser.test.ts` 2 passed, none skipped.
- `tests/phone-live-browser.test.ts` builds the page, starts the bridge on
  127.0.0.1 over the real repository list (the installed Timber on a real
  temporary repository with a bare remote), the real repository watcher and
  refresh policy attended through `createWatching` with the window hidden,
  and terminal sessions on a stand-in pseudo terminal whose output carries
  OSC 7501 reports, and opens the link in headless Chrome at 390 by 844 with
  touch. With nothing refreshed by hand it showed Live, "Updates as you
  work", feat-x on Review with a 3px stripe in `--tag-2`, two agents
  starting as Running in `--ahead`, the banner naming the session that
  blocked first though it started second, then "+1 more", then the other,
  then gone; Needs you, Done, Error, and Idle in `--behind`, `--untracked`,
  `--error`, and `--text-3`; the banner's Open went to that worktree, whose
  session line said Needs you in `--behind`; a commit in feat-x turned `↑1`
  into `↑2`; a worktree made and then removed with Git appeared and went;
  the fetcher was told hidden, then shown when the phone paired, then hidden
  again when it went; and reading everything again changed no file or ref.
  With the bridge's `onConnected` taken out, the commit never reached the
  phone and the test failed.
- `tests/phone-page-browser.test.ts` gained a change heard while a pull to
  refresh's list was held: once the older list answered, the page read the
  repository again and showed the new worktree. With the page's deferral
  taken out, that test failed.
- `bun run test tests/phone-*.test.ts tests/watched-attention.test.ts
  tests/store.test.ts tests/worktree-tags-ui.test.tsx
  tests/refresh-policy.test.ts tests/worktree-order-mock.test.ts`: 206
  passed, 0 failed, 12 files.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun run build:web`: exited 0 and built `dist-phone/` (`index.html`,
  `phone-build.json`, `assets/`).
- Not run: the app by hand with a real phone. `tests/timings.json` was not
  refreshed.

Run again after rebasing issue 452 onto main at 08a2ca4, on 2026-11-29,
with the same machine and tools. Main had split `src/phone/App.tsx` into
hooks, so the live reads went into a hook of their own
(`useWorkspaceReads`); `WorkspaceScreen`, the socket engine's `hear`, and
the read of one repository were split so `fallow audit` finds no new
complex function; and the status colors moved from `src/mainview/styles.css`
into `src/mainview/status-colors.css`, which the desktop's `main.tsx` and the
browser test pages import before `styles.css` and the phone's `main.tsx`
after its own, so the phone no longer copies them. No other rule in
`styles.css` sets the color of an element that carries a status class with
one class, so the earlier place changes no color.

- `bun run test`: 6155 tests across 399 files, 6067 passed, 58 failed.
  That run had the colors in through an `@import` at the top of
  `styles.css`, which `tests/app-identity.test.tsx` refuses and which the
  browser test pages did not load. With the imports above in its place, the
  7 files that failed, again
  (`tests/app-identity.test.tsx`, `tests/bots-browser.test.ts`,
  `tests/diff-colors-browser.test.ts`, `tests/done.test.ts`,
  `tests/saved-sessions-parse.test.ts`,
  `tests/settings-buttons-browser.test.ts`,
  `tests/text-editor-browser.test.ts`): 121 passed, 1 failed. The one,
  "types quickly in a colored file of 10,000 lines", took 80 ms where it
  allows 50 and fails the same way on main at 08a2ca4 on this machine
  (67 ms), so it is this machine's speed.
- `bun test tests/phone-*.test.ts tests/watched-attention.test.ts
  tests/app-identity.test.tsx tests/agent-status.test.tsx
  tests/changes-tab.test.tsx tests/worktree-tags-ui.test.tsx
  tests/sidebar-look.test.ts`: 214 passed, 0 failed.
  `tests/sidebar-row-width-browser.test.ts` and the worktree tags browser
  tests: 19 passed, 0 failed.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run build:web`,
  `bun run check:fallow`, and `bunx fallow audit --base origin/main`: all
  exited 0.
- Rebased again onto main at 873ff25, which pins Timber 0.3.0: with
  `bun run fetch:timber` and its 0.3.0 first on PATH, as CI runs it,
  `bun test tests/phone-*.test.ts tests/watched-attention.test.ts
  tests/store.test.ts tests/worktree-tags-ui.test.tsx
  tests/refresh-policy.test.ts tests/app-identity.test.tsx
  tests/sidebar-row-width-browser.test.ts`: 240 passed, 0 failed.
- Rebased again onto main at eba8e54 (port address templates, the rebase
  agent): the main process's handlers and the mock engine kept both sides.
  With the pinned 0.3.0 first on PATH: `bun run test`, 6210 tests across
  404 files, 6185 passed, 19 skipped, 6 failed, each a timeout or a timing
  limit under the parallel run. Those 4 files alone
  (`tests/done.test.ts`, `tests/diff-colors-browser.test.ts`,
  `tests/open-file-disk.test.tsx`, `tests/text-editor-browser.test.ts`): 63
  passed, 0 failed. `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run build:web`, `bun run check:fallow`, and
  `bunx fallow audit --base origin/main`: all exited 0.
- CI's `fallow audit` then failed: it scores with the suite's coverage, in
  which the phone page's React code counts as untested, since it runs only
  in Chrome, and the stylesheet import repeated in the browser test pages
  made a new clone. The reads moved out of React into
  `src/phone/workspace-reads.ts`, with `tests/phone-workspace-reads.test.ts`
  (the whole list, a failed read, a replaced engine, one repository put in
  place, an unknown or gone one reading the list, only the newest read
  counting, and a change held while a list is read); the banner's and the
  pull's checks moved into `phone-format.ts` (`waitingBanner` over no list,
  `pullStart`); a Worktree session row is its own component; and
  `src/mainview/stylesheets.ts` loads both desktop stylesheets, so each page
  imports one file as before. `bun test --coverage` on the whole suite with
  0.3.0 on PATH: 6219 tests, 6198 passed, 19 skipped, 2 failed, both in
  `tests/text-editor-browser.test.ts`, which alone then gave 22 passed, 0
  failed. `bunx fallow audit --base origin/main --coverage
  coverage/coverage-final.json`, as CI runs it: exited 0. `bun run
  typecheck`, `bun run typecheck:desktop`, `bun run build:web`, and `bun run
  check:fallow`: all exited 0.

Rebased again for issue 452 onto main at 0f3c8d6, which brought secure
pairing (issue 451), on 2026-11-30, Linux x64 with Bun 1.4.2 and the pinned
Timber 0.3.0 first on PATH. The bridge, the socket engine, the page, and
their tests were main's, with issue 452 put back on top: `PhoneBridge.send`
seals each event to every connected phone, never to a socket still pairing;
the bridge's `onConnected` is gone, and `src/bun/index.ts` tells the
watching gate on main's `onChange`, and when the bridge stops, whether any
phone is connected (`connectedIds`); the socket engine hears events inside
the encrypted session; and hello, now its own sealed frame, is always
refused as a request. The Workspace badge reads Live, as issue 452 asks,
where issue 451 had Encrypted; Confirm still says the link is encrypted.

- `bun test tests/phone-*.test.ts tests/watched-attention.test.ts
  tests/store.test.ts`: 276 tests, 275 passed, 1 failed ("a link that was
  used already", whose fresh browser did not start under the parallel run).
  `tests/phone-page-browser.test.ts` and `tests/phone-live-browser.test.ts`
  alone: 17 passed, 0 failed. The live test now pairs through Confirm with a
  new offer, and the bridge tests send events to two connected phones and
  none to one still pairing.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run build:web`, and
  `bun run check:fallow`: all exited 0.
- Only the targeted tests were run here; the whole suite is CI's.
- Rebased once more onto main at a8a0c88 (the tag colors and merged rows),
  where only this file conflicted, each side adding its entry. Then
  `bun test` on the phone, watching, store, mock, identity, tag, and sidebar
  look tests: 475 passed, 0 failed, 35 files; the Fallow audit with their
  coverage, `bun run typecheck`, `bun run typecheck:desktop`, `bun run
  build:web`, and `bun run check:fallow`: all exited 0.

## Split the complex functions in src/bun, scripts, and tests (issue 489)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Fallow 3.51.0.

Scope: every cyclomatic (over 20) and cognitive (over 15) finding in
src/bun, scripts, and tests, and every function there over 60 lines that
is not a factory closure or a test's describe callback or fixture.

- Before, on main at 0f3c8d6, `bunx fallow health --complexity --format
  json --quiet`: 40 cyclomatic or cognitive findings in src/bun, scripts,
  and tests. That is the issue's 39, with its per-file counts, and
  `message` in tests/phone-socket-engine.test.ts, added by 0f3c8d6 after
  the issue was written, so a fourth test file changed shape. The worst:
  terminals.ts `open` (cyclomatic 123, cognitive 113, 169 lines), dbus.ts
  `marshal` (40, 44, 81 lines), status-hook-files.ts `change` (34, 48),
  terminals.ts `startOf` (30, 26, 59 lines). Over 60 lines and not a
  factory or a describe: those four, `unmarshal`, `fetchRemoteIcon`,
  editor.ts `open`, fetcher.ts `run` (65), and the `beforeAll` of
  tests/file-changes.test.ts (68).
- After, rebased onto main at 98b0615, whose new phone code adds no
  finding there, the same command: no cyclomatic or cognitive finding in
  src/bun, scripts, or tests, and none in the new
  src/bun/terminals-parts.ts or src/shared/open-request.ts. With
  measured coverage, 6 findings there over CRAP alone, 2 of them helpers
  this change moved in test files (warn only).
- Over 60 lines, from `fallow health <file> --complexity --max-cyclomatic
  0 --max-cognitive 0 --format json`, which lists every function with
  its `line_count`: only factory closures, describe callbacks, and test
  fixtures, left as they are, as in issue 488. Before and after:
  `createTerminalSessions` 780 and 822, `createFetcher` 426 and 457,
  `createFileChanges` 406 and 390, `connectBus` 240 and 251,
  `createStatusHookFiles` 196 and 220, `createSessionLayout` 185 and 188,
  `createTimberSettings` 126 and 124, `openStatusFolder` 123 and 117,
  `createChops` 103 and 116, `createAppUpdates` 76 and 91,
  `createSidebarIcons` 84 and 79, `createEditorLauncher` 76 and 76,
  `connectNotificationServer` 74 and 83, `createSyncActions` 72 and 72;
  in tests, dbus.test.ts `fakeBus` 95 and 108 and its describe 133, the
  describe of file-changes.test.ts 358 and 362, and the describe of
  phone-socket-engine.test.ts 150 (its `fakeDesktop`, 64, is now under
  60). Splitting those means rebuilding each factory, which is left for a
  follow-up, so the issue's unit-size criterion is met for every other
  function but not for these. Fallow 3.51.0 reports no finding on length
  alone, so none of them blocks issue 491's gate.
- No limit was raised, `.fallowrc.json` is unchanged, and no
  `fallow-ignore` comment or baseline was added.
- terminals.ts `open` is now `lookUp` and `place`, which hold every await
  in the order they were (the arena attempt, the agent, Timber, the
  workflows, the picked agent, naming, the handoff and status folders,
  the listed worktree), and `startSession`, `spawn`, and `keep`, which
  never wait, so two sessions that start at once still get different
  names. Its pure checks are in src/bun/terminals-parts.ts. The review
  and workflow checks it shares with the mock engine moved to
  src/shared/open-request.ts, and the chop lookup that bun's chops.ts and
  the mock's mock-chops.ts both made to `chopToRun` and
  `chopSessionProblem` in src/shared/chops.ts, since the audit counted
  each pair as a new clone. dbus.ts reads and writes basic types through
  tables; a script encoded and decoded the same messages with the old and
  new module and the bytes, values, and errors matched.
- New tests: tests/terminals-parts.test.ts and 14 tests/*-split.test.ts
  files, for each new exported helper. Existing test files are unchanged
  except the four above (`git diff --name-only origin/main -- tests`
  lists only those and new files); their tests assert what they did.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun run coverage` before the last rebase: 6412 passed, 19 skipped, 0
  failed across 427 files, and "Wrote coverage/coverage-final.json: 500
  files." After the rebase onto 98b0615: 6427 passed, 19 skipped, 6
  failed across 431 files, all 6 headless Chrome window tests this
  change does not touch (the editor, the file explorer, icons, the
  OpenCode plugin dialog, the Split diff layout); coverage/lcov.info was
  turned into coverage-final.json with `bun
  scripts/lcov-to-istanbul.ts coverage/lcov.info` for the audit. Three
  other full runs had 4 to 5 such failures, a different set each time,
  as on main before the change (8 there). On this machine those tests
  time out under the parallel run; CI runs them in its shards.
- `bunx fallow audit --base origin/main --coverage
  coverage/coverage-final.json`: exit 0, verdict warn, no introduced
  clone group. The first run exited 1: `logScope` and `eventRange` in
  scripts/check-commit-attribution.ts over CRAP 30, since its tests ran
  it only as a child process; they are now exported and tested in
  process, as is `check`. Left, warnings only: `chopProblem` in
  src/shared/chops.ts (cognitive 16, issue 490's, unchanged), and two
  test helpers over CRAP.
- `bun run check:fallow`, and the same with `--coverage
  coverage/coverage-final.json`: "No issues found", exit 0.
- `bun run check:attribution --message-file` on a clean message and on
  one with an assistant's Co-Authored-By line: exit 0 and exit 1, as
  before.
- Not run: the desktop app, `bun run dev:web` by hand, Windows, and macOS.

Run for the phone's Changes tab and read-only diffs (issue 453), on
2026-11-28, Linux x64 (Fedora, kernel 7.3.3-200.fc44) with Bun 1.4.2, Git
2.56.1, Timber 0.2.0 at `~/.local/bin/timber`, and Google Chrome 157.0.8103.78
at `/usr/bin/google-chrome`:

- `bun run typecheck`: exited 0.
- `bun run build:phone`: built; the page's script is 252330 bytes (79.75 kB
  gzipped), 242358 before, and holds no CodeMirror.
- `bun run test tests/phone-format.test.ts tests/phone-protocol.test.ts
  tests/phone-changes-params.test.ts tests/phone-bridge.test.ts
  tests/phone-socket-engine.test.ts tests/phone-page-browser.test.ts
  tests/file-changes.test.ts`: 95 passed, 0 failed, 7 files, after the
  review fixes (a cap of 8 phone reads in flight over every socket, a failed refresh or
  diff re-read keeping what is shown, the list's scroll position kept across
  a diff). The new tests: the bridge answers a ninth read of one phone with
  "Timber is busy with this phone's other reads. Try again in a moment."
  without calling the handler and keeps the socket, also on a socket that
  paired again while the first one's reads still run, and answers again once
  the reads end; the socket engine's two Changes reads wait past `timeoutMs`
  while `listTerminals` times out at 100 ms; in Chrome, a worktree with a real
  merge conflict lists "Merge conflicts" first with `!` and opens its diff,
  a refresh whose handler throws keeps the list and shows the error, and a
  rejected diff read shows its error, each with `fingerprint` unchanged.
- `tests/phone-page-browser.test.ts` builds the phone page as it ships and
  opens it in headless Chrome at 390x844 with touch and a mobile user agent.
  The new tests make worktrees of a real temporary repository holding a
  staged change, an unstaged change of a staged file (listed twice), a
  deletion, a staged rename, an untracked file, a binary file, an empty new
  file, a 400-character line, and a file of more than 5000 lines. They check
  that the groups, rows, letters, counts, and the old path of the rename equal
  what the desktop's `read` answers, and that the path and area pairs equal an
  independent `git status --porcelain=v2 -z` parse; that each text diff's lines
  equal the desktop's `diff` line for line, with "Read-only" and the counts in
  the header; the tints, markers, changed words, and letter colors against the
  theme variables; "Binary file, not shown", "Empty file", and "Too large to
  show"; sideways scrolling of a long line; "No longer changed" and the
  return to the list by itself, then a pull down that shows a new change;
  "No changes"; the message of a failed list and of a failed diff; and a list
  of 5,100 files cut to "Changed · 5,000+" with its note. `fingerprint` of
  the primary checkout and of the worktree (files, refs, worktree list,
  status, index) is equal before and after opening the list and every diff.
- `tests/phone-bridge.test.ts` also checks that both new methods are on the
  allowlist, write nothing, answer through `phoneHandlers`, and that a request
  with `compare: "base"`, the `base` area, or no object answers an error with
  the socket still open and the handler not called.
- After rebasing onto main on 2026-11-29 (Bun 1.4.5), with the screens split
  for Fallow's complexity and duplication limits (`useRead`, `changesView`,
  `diffView`, `closeVerdict`, `PullStrip`, `Marks`) and the new helpers unit
  tested in `tests/phone-format.test.ts`: `bun run typecheck` and
  `bun run typecheck:desktop` exited 0; the seven files above, 102 passed,
  0 failed; `bun run test --coverage --coverage-reporter=lcov
  --coverage-dir=coverage`, 6,197 passed, 19 skipped, 0 failed, with
  Timber 0.3.0 on PATH; then
  `bun scripts/lcov-to-istanbul.ts coverage/lcov.info`,
  `bunx fallow audit --base origin/main --coverage coverage/coverage-final.json`
  exited 0 (left: the test file's `porcelainPairs`, not gated, and the
  inherited `readJson` clone), and `bun run check:fallow` found no issues.
  The Changes tab test waits up to 20 seconds for the worktree's row, since
  the real Timber's listing took longer than `until`'s few seconds on a busy
  machine; it then passed five runs in a row, three of them at once.
- After rebasing on 2026-11-30 onto secure pairing (issue 451) and the live
  workspace (issue 452): the Changes reads' checks are now their `params` in
  `src/shared/phone/methods.ts`, so a refused request never reaches a
  handler and is answered with the reason; the Changes list reads again
  whenever the workspace's repositories are read again, live updates
  included. `bun run typecheck` and `bun run typecheck:desktop` exited 0;
  every `tests/phone-*.test.ts*` file and `tests/file-changes.test.ts` with
  Timber 0.3.0 on PATH and lcov coverage: 236 passed, 0 failed, 19 files;
  the Fallow audit with that coverage exited 0 (left: the test files'
  `porcelainPairs` and the fake desktop's `message`, not gated, and the
  inherited `readJson` clone); `bun run check:fallow`: no issues;
  `bun run build:phone`: built.
- Not run: the app with Let phones connect on (Settings, Phone) and a real
  iPhone for this issue, which are for a person; Windows; macOS.

Run for setup in its own session after `timber new` in an app terminal
(issue 522), Linux x64 with Bun 1.4.5, with the Timber side from
Coding-M8s/timber#256 (merged as `9df3a6e` in PR 257, after the release of
0.3.0, so the pinned and bundled Timber 0.3.0 does not leave setup to the
app):

- `bun run test tests/handoffs.test.ts tests/worktree-handoff-store.test.ts
  tests/terminals.test.ts tests/agent-sign-in.test.tsx
  tests/generate-text.test.ts tests/new-worktree-agent.test.tsx
  tests/check-out-pull-request.test.tsx tests/mock-terminals.test.ts`: 292
  passed, 0 failed. They cover reading `setup` (with and without a
  workflow, for `new` and `open`, and every malformed form left out with
  the rest kept), the sessions a handoff opens (`handoffSessions`), the
  not-listed toast's setup command, `TIMBER_APP_HANDOFF_SETUP=1` beside the
  folder in `sessionEnvironment` and in a real shell session, inherited
  values dropped there, for agents run once, and from the app's own
  environment at start (`forgetInheritedHandoff`), so the Timber commands
  the app runs itself have neither, and, against the mock
  engine, Setup then the agent (whose pane shows), Setup with a workflow
  then a shell, Setup then a shell with a toast when no agent is saved, and
  a setup that cannot start reported in the pane while the agent or shell
  starts, and a worktree that is not listed, whose toast gives one command
  that runs setup and then the agent.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bunx fallow audit --base origin/main`: exit 0, verdict pass, with no
  introduced finding (52 complexity and 6 duplication findings inherited).
  The first run flagged `takeHandoff` over CRAP 30; the choice of sessions
  moved into the pure, tested `handoffSessions`.
- `bun run check:fallow`: "No issues found", exit 0.
- End to end without a window, with Timber `main` at `9df3a6e` compiled
  with `bun build --compile`: a script used this branch's
  `createTerminalSessions` and `openHandoffFolder` on a temporary
  repository whose `.timber.toml` has `[hooks] post_create = ["touch
  hook-ran"]`, `[workflows.web] post_create = ["touch web-ran"]`, and its
  agent enabled, with `TIMBER_APP_HANDOFF_SETUP=0` in the app's own
  environment. In a real app terminal session, `echo
  "vars:$TIMBER_APP_HANDOFF_SETUP"` printed `vars:1`, and `timber new
  feat-plain --no-editor` printed `Opening <path> in the Timber app with its
  agent.` and `Setup will run in the Timber app.`, exited 0, and ran no
  hook; the folder passed on `{ repository, worktree, agent: true, setup:
  { workflow: null } }`. The app's Setup session for it (`kind: "timber"`,
  named Setup) exited 0 and `hook-ran` was there afterwards. `timber new
  feat-web --workflow web --no-editor` did the same with `setup: {
  workflow: "web" }`, and its Setup session made both `hook-ran` and
  `web-ran`.
- The toast's command, with the same compiled Timber in a pseudo terminal
  (`script`) on an existing worktree: `timber open --setup --workflow web
  --agent --no-editor -- <path>` ran both hooks, then the agent, whose
  listing of the folder already had `hook-ran` and `web-ran`.
- Not run: the desktop window (the store's part ran only against the mock
  engine), Windows, and macOS.

## Saved sessions start only when they are shown (issue 509)

Run on Linux x64 (Fedora 44) with Bun 1.4.2 and Git 2.56.1, against the mock
engine and the real terminals engine in tests. The desktop app was not run.

- `tests/session-restore.test.tsx`, through the store and the mock engine:
  after a restart every worktree has its saved chips in their saved order,
  and only the selected worktree's shown chip runs; selecting another
  worktree, showing a sleeping chip, or showing the Workspace tab after a
  worktree was selected on another tab starts its shown chip, an agent back
  in its conversation; a start that failed leaves the chip asleep with why
  in its pane, and Start tries again; an agent that left Settings ends its
  chip; closing a sleeping chip forgets it, also while it starts, and it is
  gone after the next restart; closing the shown chip leaves the sleeping
  neighbour asleep, also after the list is read again; a chip never shown
  survives two restarts with its miss count unchanged; sleeping chips are
  not running sessions and do not hold up quitting; removing a worktree
  drops its sleeping chips; chips started out of order keep the saved order
  at the next save.
- `tests/saved-chips.test.ts`: chip order, the shown chip, the pane's text,
  and what closing a chip chooses next.
- `tests/saved-sessions-parse.test.ts`: the save puts sessions from saved
  ones first by their saved index, with carried ones between them, then the
  others in start order; a carried chip keeps its miss count.
- `tests/session-layout.test.ts`: `drop` forgets a saved session, and an
  unknown tag changes nothing.
- `tests/terminals.test.ts`: the real engine reports `restored` on a session
  opened from a saved one, in its answer and in the list, and on no other.
- `tests/sleeping-chip-window.test.tsx`: the App, rendered with the mock
  engine, shows a sleeping chip's pane with what will start and Start, and
  the running session once it started.
- `bun run test tests/session-restore.test.tsx tests/saved-chips.test.ts
  tests/sleeping-chip-window.test.tsx tests/terminals.test.ts
  tests/terminal-panel-parts.test.ts tests/session-layout.test.ts
  tests/saved-sessions-parse.test.ts tests/terminal-store.test.tsx
  tests/mock-terminals.test.ts tests/terminal-format.test.ts`: 305 passed,
  0 failed.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow`: no issues.
- `bunx fallow audit --base origin/main --coverage coverage/coverage-final.json`,
  with the coverage of a full run (`bun run test --coverage`, then
  `scripts/lcov-to-istanbul.ts`): exit 0, nothing introduced. A first CI run
  failed it on complexity in the store's `openTerminal` and list reads, and
  on two copies of the chip close handlers; those are now `keepOpened`,
  `notOpened`, `wakeIfMoved`, `closeChip`, and `middleClickCloses`.
- The full run with coverage: 6173 passed, 30 skipped, 4 failed, all real
  browser tests that pass when run alone (`tests/focus-return-browser.test.ts`
  10 passed, `tests/settings-buttons-browser.test.ts` 32 passed); CI has no
  browser and skips them.
- Not run: a click on a chip or Start in a browser or the desktop app
  (window tests here render static markup), Windows, and macOS.

## Agents typed into a Terminal chip come back after a restart (issue 510)

Run on Linux (Fedora 44, kernel 7.3.3, x86_64) only. macOS and Windows were
not run, and on them a typed agent's chip comes back as a fresh shell.

- Real processes, read-only, nothing started: `readForeground`, `typedAgent`,
  and `claudeConversationOfProcess` run against the shells of 18 terminals
  on this machine where `claude` (Claude Code 2.1.332) had been typed. All 18
  were found as Claude Code, matched to the "Claude Code" row by the name
  `claude`, each with its own conversation from its
  `<config>/sessions/<pid>.json`. One was the session doing this work, and
  the id matched its own. Each foreground group also held Claude Code's own
  children (`npm exec @playwright/mcp`, `node`), which were left out as
  started by it.
- Checked by hand before writing the lookups: Claude Code's `procStart` in
  its process file equals the start ticks in `/proc/<pid>/stat` for four
  running processes; Codex 0.172.0 does not keep its session file open, so
  open files are no way to find its conversation; a typed Codex runs as a
  `node .../bin/codex.js` shim with the native `codex` as its child; Grok
  Build 1.0.92 keeps `sessions/<cwd, URI encoded>/<uuid>/summary.json` with
  `info.id`, `info.cwd`, and `created_at`.
- `bun run test tests/typed-agent.test.ts tests/foreground.test.ts tests/agent-conversations.test.ts tests/saved-sessions-parse.test.ts tests/session-layout.test.ts tests/terminals.test.ts tests/agent-resume.test.ts tests/session-restore.test.tsx`:
  334 passed, 0 failed.
  - `tests/typed-agent.test.ts`: a plain name, a Node shim with the native
    child, a wrapper script matched to its row, the shared name `agent` by
    the file it leads to, an agent under another agent, two agents side by
    side (none), the row picked by its folder, and a wrapper that replaced
    itself, matched by folder alone.
  - `tests/foreground.test.ts`: a fake `/proc` with names holding spaces and
    parentheses; a shell at its prompt gives nothing; a job of two processes
    in process id order; only the asked variables kept; `self`.
  - `tests/agent-conversations.test.ts`: Claude Code's process file taken
    only when pid, kind, start, folder, and UUID all match; the Grok search;
    `unique` for Codex, Cursor CLI, and Grok Build.
  - `tests/saved-sessions-parse.test.ts` and `tests/session-layout.test.ts`:
    a typed entry round trip, each bad field dropped; found by its process,
    by its arguments, or by the search only when alone and only with
    `unique`; a conversation that is gone, a folder that differs, a removed
    row, one id found for two sessions (both shells), a restored typed agent
    whose process is gone: all plain terminals; `typedAt` once per tag; the
    file holds no arguments, process id, or folder.
  - `tests/terminals.test.ts`, with fake agents on the PATH in real
    sessions: restored by its name with `--resume <id>`, from its row with
    the row's arguments, Codex with `resume <id>`; a removed row falls back
    to the name; a gone conversation, a name that is not that agent, or one
    not on the PATH give a shell with the note and no fresh agent; and, on
    Linux only, `claude` typed into a real shell is found through the real
    `/proc` and saved with its conversation.
  - Added after review: a typed Codex that went back with `resume --last`
    is not searched for; nor one beside a Codex the app started that ended
    since; an agent running outside its chip's worktree is a shell; a
    wrapper that runs the agent as its child is looked up by the child's
    process and folder; a row with arguments is never the one it comes back
    from (by name instead); an interpreter's options before the script are
    passed over; a subcommand (`cursor-agent resume`) or a group of short
    options that picks (`claude -rc`) is not searched for; the search is
    asked only for a conversation begun within 30 seconds of the start, and
    the Codex search leaves out one begun after that.
- After rebasing onto issue 356 (Qwen Code and Pi presets), the same files
  plus `tests/agent-registry.test.ts`: 367 passed, 0 failed. A typed Qwen
  Code or Pi comes back only when its id is among its arguments: neither has
  a search at quit or a record of its process yet, so otherwise it is a shell.
- `bun run typecheck`: exited 0.
- `bun run check:fallow`: no issues.
- Before the change, the same areas had 1 failure:
  `200 worktrees of 5 sessions serialize in under 20 ms` took 148 ms under
  the parallel run, a timing test unrelated to this change.
- Not run: a restart of the desktop app with a real typed agent, macOS, and
  Windows.

## An agent's chip as a terminal once it exits to a shell (issue 419)

- `bun test tests/sessions.test.tsx tests/agent-status.test.tsx
  tests/terminals.test.ts tests/workflow-agent-session.test.ts
  tests/status-alerts.test.ts`: passed. Main process, with real stand-in
  agents: the chip's session takes "Terminal 2" beside a plain terminal, a
  renamed one keeps its name and its saved name, and a fresh restart saves it
  as a terminal. Window tests over the mock engine: the agent exits and the
  chip shows `>_`, "Terminal", no exit mark, and the description "Terminal,
  mock-shell. Claude Code ended. Exited with code 0. Now a shell"; a renamed
  chip keeps its name; the shell then exits and the chip shows "exit 2".
  Unit tests: `chipBrand`, `shortExit`, and `describeSessionStatus`, which
  still names the agent for a crash.
- `bun run test`: the second full run was 4,756 passed, 0 skipped counted, 3
  failed, in 283 files; the failures were three headless-browser tests that
  timed out waiting for the page, and different ones failed in each run. Their
  three files passed alone: 34 passed, 0 failed.
- `bun run typecheck`: exited 0. No em dash in the diff.

## One module for the Changes view's reads and index writes (issue 470)

Run on Linux x64 with Bun 1.4.5:

- `tests/changes-view.test.ts`: the module on its own, with a fake engine
  and plain state: the latest list and diff reads win; a read that starts
  and answers during a write moves nothing; the case of a647bb2, where the
  watcher's read after the write replaces the write's own read and still
  takes the move; a read that started before the write ended takes no move
  even when nothing replaced it; a failed read leaves the move for the next;
  the keyboard after a stage, a discard, and through the filter; worktree
  switches; failures; the command sent against the one shown, with and
  without a first commit; and a commit through the same path.
- `tests/stage-files.test.tsx`: every rendered Stage, Unstage, and Mark
  resolved button sends the command its tooltip shows.
- `bun run test` on the 104 test files that import the store, the Changes
  list, the module, `changes-read`, or the Discard dialog's parts, plus
  `tests/changes-view.test.ts` and the Changes browser tests: 2252 passed,
  2 failed: the unnamed setup hooks of `tests/stage-files-browser.test.ts`
  and `tests/changes-quiet-browser.test.ts` timed out under that load. Run
  alone with `tests/discard-files-browser.test.ts` and
  `tests/commit-box-browser.test.ts`: 17 passed, 0 failed.
- After review fixes, `bun run test tests/changes-view.test.ts
  tests/stage-files.test.tsx tests/store.test.ts tests/changes-tab.test.tsx
  tests/commit-box.test.tsx tests/discard-files-view.test.tsx
  tests/discard-files-dialog-parts.test.ts tests/changes-read.test.ts
  tests/changes-panel.test.tsx tests/unsaved-tab.test.tsx
  tests/stage-files-browser.test.ts tests/discard-files-browser.test.ts
  tests/commit-box-browser.test.ts tests/changes-quiet-browser.test.ts`:
  257 passed, 0 failed.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow`: no issues.
- `bunx fallow audit --base origin/main`: exit 0, nothing introduced.
- Not run: the desktop app, Windows, and macOS.

Run for the phone demo (issue 456), on 2026-11-28, Linux x64 (Fedora, kernel
7.3.3-200.fc44) with Bun 1.4.2, Timber 0.2.0 at `~/.local/bin/timber`, and
Google Chrome at `/usr/bin/google-chrome`:

- `bun run test tests/phone-bridge.test.ts tests/phone-format.test.ts
  tests/phone-page-browser.test.ts tests/phone-protocol.test.ts
  tests/phone-socket-engine.test.ts tests/phone-demo-engine.test.ts`: 63
  passed, 0 skipped, 0 failed (after the review fixes below). The first run, before the fixes below, had 3
  failures: the page built through Vite's JavaScript API under `bun test` has
  `import.meta.env.DEV` true, so a flag of that name started the built page in
  the demo (Welcome showed "Connecting…" and the pasted-link tests failed);
  the demo flag is now `__PHONE_DEMO__`, true only for the dev server. The
  second was `crypto.randomUUID is not a function`: the mock engine's
  `openTerminal` for an agent called it, which a phone's plain http page lacks
  (`mock-terminals.ts` now falls back to random bytes; the unit test removes
  `crypto.randomUUID` and fails without that change).
- `tests/phone-page-browser.test.ts`, in headless Chrome at 390 by 844 with
  touch, an iPhone user agent, and no `crypto.subtle` or `crypto.randomUUID`,
  against the page built as it ships and served by the real bridge: Welcome's
  texts in order and its computed sizes (logo 64px with radius 16px, the title
  26px at weight 600 and line height 31.2px, the lead 15px in `text2`, the note
  12px, centered, in `text3`); Try the demo lists timber and api-server with
  every worktree and its ahead and behind marks; the badge reads "Demo" in an
  amber dot equal to `--behind`; the footer reads "Sample data · nothing leaves
  the phone"; the timber worktree with the sample sessions shows Claude Code
  (Agent) and zsh (Shell) and the same badge; pull to refresh lists again;
  Disconnect returns to Welcome with no reason and no `timber-phone-token`
  written; a wrapper on `window.WebSocket`, installed before the page's scripts,
  counted 0 sockets through all of that, and 1 after a real pairing link was
  pasted in the same page (the positive control), which then showed Connected
  and the footer "Pull down to refresh".
- Review fixes: leaving the demo for a connection clears the sample rows and
  any demo read in flight; a generation counter, bumped by every connection
  try, Disconnect, and demo start, makes a demo that finished loading after
  one give up (so a refused link is not covered by the demo); the demo has its
  own `startingDemo` state, so Connect says "Connecting…" only for a
  connection and both buttons are off while either runs; Try the demo is
  weight 400 as in the mock. New browser tests: a link during the demo leaves
  it (no sample rows, Connected, "No repositories", footer "Pull down to
  refresh"); a refused link sent in the same task as the tap does not end in
  the demo; Disconnect in the demo keeps a token put in `localStorage`.
- `tests/phone-demo-engine.test.ts`: the engine lists `sampleRepositories`,
  sessions "Claude Code" (agent) and "zsh" (terminal), each in a listed
  worktree; renaming one session and closing another in one engine leaves a
  second engine's sessions as they were; a demo run leaves
  `sampleRepositories` equal to a `structuredClone` taken before; it opens
  with no `crypto.randomUUID`.
- `bun run typecheck`: exited 0.
- `bun run build:phone`: built; `dist-phone/assets/` holds the mock engine as a
  chunk of its own (`mock-*.js`), loaded only when the demo starts.
- `bun run dev:phone` in the background: Vite 8.3.8 ready on
  `http://localhost:5174/`; `curl` of `/` answered 200 with `./main.tsx`,
  `/main.tsx` and `/demo-engine.ts` each 200, and `demo-engine.ts` imported
  `../mainview/engine/mock.ts`. Stopped afterwards; nothing answered on 5174.
  The page was not opened in a desktop browser by hand in the dev server.
- `bun test tests/store.test.ts tests/session-naming.test.ts` (they use
  `mock-terminals.ts`): 106 passed.
- After rebasing onto main on 2026-11-29 (main had split `src/phone/App.tsx`
  into hooks and `src/phone/app-parts.ts`, whose `pair` step is now
  `welcome`): `bun run typecheck` and `bun run check:fallow`, no errors.
  `bun run test`, the full suite: 6110 passed, 30 skipped, 4 failed, all 4 in
  `tests/text-editor-browser.test.ts` and `tests/open-file-disk.test.tsx`
  (typing speed over its 50 ms limit, and timing of the disk watcher). Those
  two files on `origin/main` alone fail the same way on this machine (29
  passed, 2 failed), so they are not from this change, and
  `tests/timings.json` was not rewritten, as a run with failures leaves it.
- On CI, the Linux shard 2 failed twice on "200 worktrees of 5 sessions
  serialize in under 20 ms" (22.0 ms, then 35.3 ms; main's runs measure 1.3 to
  5.7 ms). The shard holds the heavier phone browser file beside it, and the
  same test alone on this machine measured 13 to 25 ms, so one timed run is
  at the mercy of the load. It now times the best of five runs (1.7 to 8.3 ms
  here). `tests/timings.json` takes the phone files at their CI durations
  (`tests/phone-page-browser.test.ts` 9600 ms, from the 16.5 s its tests took
  on CI scaled to the file's old entry, `tests/phone-demo-engine.test.ts`
  120 ms, `tests/phone-app-parts.test.ts` 25 ms), since the full local run
  that would write them fails as above.
- After rebasing onto main with secure pairing (#451), live updates (#452),
  and changes and diffs (#453): the demo sits on main's flow (a link goes to
  Confirm and leaves the demo; the workspace reads go to the demo's engine;
  the badge words are Live, Not connected, and Demo). `bun run typecheck`
  and `bun run check:fallow`: no errors; `fallow audit --base origin/main`:
  exit 0, warnings only; `bun test --timeout=30000
  tests/phone-app-parts.test.ts tests/phone-demo-engine.test.ts
  tests/saved-sessions-parse.test.ts`: 33 passed, 0 failed; `bun test
  --timeout=30000 tests/phone-page-browser.test.ts -t 'Welcome|demo'`: 5
  passed, 0 failed. The rest of the suite was left to CI.
- Not run: a real phone on the demo.

Run for Timber Light and agent marks on the phone (issue 457), on
2026-11-28, Linux x64 (Fedora, kernel 7.3.3-200.fc44) with Bun 1.4.2, Git
2.56.1, Timber 0.2.0, and Google Chrome 157.0.8103.78:

- `bun run test tests/phone-appearance.test.ts tests/agent-icon.test.tsx
  tests/phone-page-browser.test.ts tests/phone-format.test.ts
  tests/phone-socket-engine.test.ts tests/phone-bridge.test.ts
  tests/phone-protocol.test.ts tests/theme.test.ts`: 105 passed, 0 failed.
  The new browser tests, in headless Chrome at 390x844 with touch, change
  `prefers-color-scheme` while the page is open and see System follow it
  with no reload, step the sun button through System, Light, and Dark, find
  each choice kept across a reload, check the header, row, Worktree tabs,
  Pair, field, and button colors and the status bar color in each, and find
  every agent of the registry drawn with its own mark at 20px.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun run build:web`: exited 0, both pages built.
- Screenshots of Workspace and Worktree in Timber Light and Timber Dark,
  taken from the browser test with stand-in handlers, were looked at by eye
  beside the mock's "9 · Timber Light" still: white header and rows over
  the light gray screen, as in the mock.
- After the rebase onto main at 08a2ca4 (2026-11-29), where App.tsx had been
  split into hooks and the theme moved into `useAppearance`: `bun run
  typecheck`, `bun run typecheck:desktop`, `bun run build:web`, and `bun run
  check:fallow` exited 0; `fallow audit --base origin/main --coverage` with
  this run's coverage found no introduced issues in 18 changed files; `bun
  test --parallel=4 --timeout=30000 tests`: 6,118 passed, 30 skipped, 2
  failed. The two failures were in `tests/text-editor-browser.test.ts`,
  which this change does not touch: a keystroke took 62.7 ms against the 50
  ms limit, and another test timed out. Both were on a machine with a load
  average of 44. The phone, agent icon, and Settings buttons browser tests
  run alone: 59 passed, 0 failed. After a second rebase onto main at
  eba8e54 (2026-11-30), whose three new commits touch no phone, theme, or
  test support file: typecheck, typecheck:desktop, build:web, and
  check:fallow exited 0, and the 8 covering test files above: 106 passed, 0
  failed.
- After a third rebase onto main at d3a1586 (2026-11-30), which brought live
  updates (452), changes and diffs (453), and the Welcome screen and demo
  (456): the Changes and Diff colors were added to the pairs in
  `tests/phone-appearance.test.ts`, Pair's pairs became Welcome's, and the
  browser test checks Welcome where it checked Pair. `bun run typecheck`,
  `bun run typecheck:desktop`, `bun run build:web`, and
  `bun run check:fallow` exited 0; `bun test tests/phone-appearance.test.ts
  tests/agent-icon.test.tsx tests/theme.test.ts`: 49 passed, 0 failed; the
  18 other phone test files: 207 passed, 0 failed; `bun test
  --timeout=30000 tests/phone-page-browser.test.ts`: 29 passed, 0 failed.
  The rest of the suite was left to CI.
- Not run: a real iPhone or Android phone (whether the browser takes the
  status bar color from `theme-color` is for a person to check), the app
  started with the bridge on, Windows, macOS.

## Quick open a file with Ctrl+P (issue 528)

Run on 2026-12-01, Linux x64 (kernel 7.3.7) with Bun 1.4.5, Git 2.56.1, and
headless Google Chrome:

- `tests/worktree-file-list.test.ts`: the pure rules (NUL-separated output,
  a piece cut short, a nested repository's folder, submodules and
  conflicted stages in `--stage` output, sorting, the ignored files after
  the others, the 50,000 limit), then a real temporary repository with a
  linked worktree: tracked files, untracked ones, a file named `-n`, a
  deleted tracked file, ignored output in `node_modules` and a `.log`, a
  tracked file a pattern matches, a nested repository, and a link. Every
  kind of listing leaves files, refs, worktrees, status, and the index as
  they were; a worktree Timber does not list and a missing Git are refused.
- `tests/mock-worktree-files.test.ts`: the mock lists the same sample files,
  the ignored ones only when asked.
- `tests/quick-open.test.ts`: `:line` and `:line:column`, ranking by name
  then path, ignored files last, marked letters in the name and the folder,
  the box's words while listing, after a failure, with no match, and past
  the limit, the box's keys, Ctrl+P taken only with a worktree selected
  whose folder is there and from a terminal then, Cmd+P on macOS,
  `toggleQuickOpen`, the Files view's ignored choice, and the palette row.
- `tests/quick-open-browser.test.ts` in headless Chrome over the mock
  engine: Ctrl+P from anywhere and from a focused terminal, typing and the
  marked letters, the arrows, `report.txt:42` putting the caret on line 42,
  ignored files only with the Files view's Ignored on, a file with unsaved
  edits asking first, the palette row with Ctrl+P on it, and a new key set
  in Settings, Shortcuts, after which Ctrl+P opens nothing.
- `bun run test tests/quick-open.test.ts tests/worktree-file-list.test.ts
  tests/mock-worktree-files.test.ts tests/palette-split.test.ts
  tests/palette.test.ts tests/command-palette.test.tsx
  tests/command-palette-parts.test.ts tests/run-chop.test.tsx
  tests/run-chop-format.test.ts tests/run-chop-dialog-parts.test.tsx
  tests/shortcuts.test.ts tests/shortcuts-section.test.tsx
  tests/preferences.test.ts tests/store.test.ts tests/files-panel.test.tsx
  tests/app-parts.test.ts`: 343 passed, 0 failed.
- `bun test --timeout=30000 tests/quick-open-browser.test.ts
  tests/run-chop-browser.test.ts tests/shortcut-keys-browser.test.ts
  tests/workspace-keys-browser.test.ts tests/files-panel-browser.test.ts
  tests/focus-return-browser.test.ts`: 43 passed, 0 failed.
- The other test files that name the shortcuts, the palette's entries, the
  chop search, or a terminal's keys: `bun run test
  tests/bots-panel.test.tsx tests/changes-panel.test.tsx
  tests/chop-run.test.tsx tests/chops-panel.test.tsx
  tests/clean-up-merged.test.tsx tests/dialogs-parts.test.tsx
  tests/fetch-store.test.tsx tests/file-tree.test.ts
  tests/repository-agents.test.tsx tests/seen-status.test.tsx
  tests/sync-action-ui.test.tsx tests/waiting.test.tsx
  tests/workspace-keys.test.ts tests/worktree-tags-ui.test.tsx
  tests/terminal-paths.test.ts`: 344 passed, 0 failed.
- At real size, `createWorktreeFileList` over this app's own worktree with
  `node_modules` installed: 1,196 files in 17 ms without ignored ones;
  9,920 (8,724 ignored) in 33 ms with them, complete, about 790 KB as
  JSON. `findFiles` over 50,000 made-up paths: 13 to 38 ms a query.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow`: no issues. `bunx fallow audit --base origin/main`:
  exit 0.
- Not run: the desktop app (whether its window lets Ctrl+P through rather
  than printing is not checked), Windows, and macOS. The rest of the suite
  was left to CI.

Run for a workflow in Check out PR (issue 539), on 2026-12-01, Linux x64
(kernel 7.2.15) with Bun 1.4.5, Git 2.43.0, and Timber 0.3.0 installed:

- `bun run test tests/check-out-pull-request.test.tsx
  tests/worktree-tags-ui.test.tsx tests/new-worktree-workflow.test.tsx
  tests/dialogs-parts.test.tsx tests/start-work.test.tsx`: 131 passed, 0
  failed. The new tests in `tests/check-out-pull-request.test.tsx` check
  the request and `timber open` arguments with and without a workflow, the
  agent each sample workflow starts (only `review`, which sets a command),
  the dialog with the Workflow field between the pull request and Tag, the
  footer's `--workflow`, setup command, and agent line, the locked Agent
  field for `review` and `triage`, a list read failure and an empty list,
  and a refused pull request with no follow-ups. On the mock engine: a
  check out with `review` starts Setup with the workflow and the review
  agent, then shows the Pull request tab; `triage` and `explore` start
  Setup only; an existing worktree starts no agent; a worktree Timber
  created before it stopped is kept with its workflow, and the next run
  starts Setup and the agent, also when the list can no longer be read; a
  worktree the list does not show names both
  in the toast.
- `bun run typecheck`: exited 0. `bun run check:fallow`: exited 0.
  `fallow audit --base origin/main`: exited 0, no issues in the changed
  files.
- Not run: the desktop window or the browser build by eye, and a check out
  with a workflow against a real tracker and real Timber. The rest of the
  suite was left to CI.

## Suggest models in the arena Model field (issue 249)

Run on 2026-12-01, Linux x64 (kernel 7.3.7) with Bun 1.4.5 and Timber
0.3.0 installed, which has `timber __app-arena models <tool>` (Timber pull
request 249):

- `timber __app-arena models <tool>` by hand in a scratch repository with
  two Codex presets: Codex listed 10 models from its cache, then
  `my-team-model` from a preset (the other preset's `gpt-6-sol` appeared
  once, as discovered); Claude Code its 4 aliases with the effort warning;
  Cursor CLI 274 models; Grok Build none. A missing tool and `bogus` exit 1
  with nothing on stdout. The Codex, Claude, and Grok records are the new
  fixtures `tests/fixtures/timber-arena/models-*.json`.
- `createArenaCommands(...).models` over that repository with the real
  Timber and this machine's tools: Codex 11 models in 75 ms, Claude Code 4
  with the warning in 158 ms, Cursor CLI 274 in 917 ms, Grok Build and
  Gemini CLI none, and `manual` refused without running Timber.
- `bun run test tests/arena-models-format.test.ts tests/arenas-parse.test.ts
  tests/arenas.test.ts tests/arenas-view.test.tsx tests/mock-arenas.test.ts
  tests/agent-registry.test.ts tests/open-dialog.test.tsx
  tests/dialogs-parts.test.tsx tests/store.test.ts
  tests/worktree-tags-ui.test.tsx`: 278 passed, 0 failed. They cover the
  record (the 0.3.0 fixtures, another tool's record, schema 2, a model
  without a value, a stopped run, and 0.2.0's `Unknown __app-arena action`
  read as no suggestions), the main process with a stand-in Timber (the
  arguments and folder, only registry tools sent) and with the real Timber
  0.3.0 in a real temporary repository (Grok Build lists none, Codex reads,
  and the repository's files and refs are unchanged), fuzzy matching over
  value and label, the 50-row cap over 274 models, the keys, the form
  reading each shown tool once and only after the tools, an older Timber
  never asked, and a failed read that still takes a typed model.
- `bun test --timeout=30000 tests/arena-model-field-browser.test.ts
  tests/arena-form-width-browser.test.ts`: 14 passed, 0 failed, twice. In headless
  Chrome over the mock: the list shows Codex's models in Timber's order,
  whole inside the dialog's scrolling body and as wide as the group, with
  Effort unmoved; `cdxmax` narrows to `gpt-5.1-codex-max`, Arrow Down and
  Enter fill it and the command shows `--model=gpt-5.1-codex-max` with the
  dialog still open; a typed `my-own-model` says no model matches and goes
  into the command; Escape closes the list and not the dialog; Claude Code
  lists its own models with Timber's advice. With the list open, a click on
  Add a group adds one, on a later group's Remove (with a note showing)
  removes it, and on Create arena in a 1400 px tall window creates the
  arena; before the fix the click on Add a group was lost, since the list
  closed on blur and moved the button. The arena form still fits at
  360 to 1920 px.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
  `bun run check:fallow`: no issues. `bunx fallow audit --base
  origin/main`: exit 0 (warnings only).
- Not run: the desktop window by hand (Electrobun's WebKitGTK), Windows,
  and macOS. Gemini CLI, OpenCode, and Copilot CLI have no discovery in
  Timber, so they list none. The rest of the suite was left to CI.

## Run setup only in new worktrees, without Rerun setup (issue 526)

Run on 2026-12-01, Linux x64 (kernel 7.3.7) with Bun 1.4.5, Git 2.56.1, and Timber
0.3.0 installed:

- `bun run test tests/worktree-commands-parse.test.ts
  tests/open-dialog.test.tsx tests/new-worktree-agent.test.tsx
  tests/new-worktree-workflow.test.tsx tests/check-out-pull-request.test.tsx
  tests/existing-branch-form-parts.test.ts tests/worktree-commands.test.ts
  tests/new-worktree-dialog.test.tsx tests/start-work.test.tsx
  tests/dialogs-parts.test.tsx tests/dialog-footer-browser.test.ts`: 289
  passed, 0 failed. New: on a
  real temporary repository with the installed Timber, a worktree made by
  `timber new` outside the app, whose setup script ran once, opens through
  the app's `timber open` with `created: false` and `setupSkipped: false`,
  `setupOwed` is false, the script did not run again, and refs, registered
  worktrees, and the primary checkout's files are as before. On the mock
  engine: Existing branch has no checkbox and its footer says setup runs
  only if the run creates the worktree; opening a worktree already in the
  list starts no session; a failed run that only found an existing
  worktree owes it no setup on the next run, while one that created it
  still gets Setup and the agent; Check out PR on a kept worktree that was
  already there shows no setup line.
- `bun run typecheck`: exited 0. `bun run check:fallow`: no issues.
  `bunx fallow audit --base origin/main`: exit 0, no issues in the 16
  changed files.
- Not run: the desktop window by eye, Windows, and macOS. The rest of the
  suite was left to CI.

## Close dialogs on a click outside (issue 534)

Run on 2026-12-02, Linux x64 with Bun 1.4.5 and headless Google Chrome.
By the owner's choice, text typed in a dialog does not keep it open, so
the issue's "never while a form has unsaved input" was dropped.

- `bun run test` with tests/dialog-dismiss.test.ts,
  tests/dialog-dismiss-browser.test.ts, and the 65 test files that import
  or open a changed dialog (the palettes, quick open, Run chop, New
  worktree, Done, Check out PR, Generate pull request, Settings and its
  sections, the status hook, setup wizard, tags, icons, review, quit, and
  unsaved file): 1399 passed, 0 failed.
- `tests/dialog-dismiss.test.ts` (7 tests) covers the rule without a
  window: a press on the dialog element outside its box is on the
  backdrop, one inside the box (its edge or scrollbar), on its content, or
  on a dialog over it is not; press and release must both be on the
  backdrop; a running operation keeps it open. It also reads every
  `<dialog>` in `src/mainview` (15) and finds each closing through the hook.
- `tests/dialog-dismiss-browser.test.ts` (7 tests) in headless Chrome over
  the mock: a click outside closes New worktree, also with a name typed; a
  drag from the title to outside, from outside to the title, and a click
  on the dialog's right edge leave it open; while its command runs neither
  a click outside nor Escape closes it; Settings closes with a change not
  yet saved; a click outside the status hook dialog closes it and leaves
  Settings open; the palette closes with a query typed but not for a drag
  that started in its box. With the rule changed to ignore where the press
  started, the two drag tests failed.
- A scan of the 15 components calling `useDialogDismiss` found no early
  return above the hook.
- `bun run typecheck`: exited 0. `bun run check:fallow`: no issues. No em
  dashes in the changed files.
- Not run: the desktop window by hand (Electrobun's WebKitGTK), Windows,
  and macOS. The rest of the suite was left to CI.

## Images in the File tab, and terminal paths that wrap (issue 440)

Run on 2026-12-02, Linux x64 (kernel 7.2.15) with Bun 1.4.5:

- Claude Code, run by hand with `--model haiku` in a 60 by 30 pseudo
  terminal and asked to say where a screenshot was saved, drew the path
  `/tmp/claude-1000/-home-me-project/0a1b2c3d-1e2f-4349-adfc-c1a2a631a6a7/scratchpad/shots/dark-AB.png`
  as `\x1b[2C\x1b[1B/tmp/claude-1000/-home-me-project/0a1b2c3d-1e2f-4349-adfc-\r\x1b[2C\x1b[1Bc1a2a631a6a7/scratchpad/shots/dark-AB.png`:
  the first row filled to the last column, the next started past a two
  column indent by moving the cursor, and neither marked as wrapped. Those
  rows are the fixture of `tests/terminal-paths.test.ts`, and the mock
  shell's `screenshot` draws the same way.
- `bun run test tests/image-files.test.ts tests/worktree-files-image.test.ts
  tests/file-viewer-image.test.tsx tests/terminal-paths.test.ts
  tests/open-file-disk.test.tsx`: passed. They cover each image type by its
  opening bytes, a text that starts with "BM", an SVG after a declaration,
  comments, and a document type; the main process on a real temporary
  repository (a tracked PNG, a PNG named `.txt`, a `.png` that is text, an
  SVG with a script, an image over 20 MiB read no further than its start, a
  file outside by its complete path, a link that leads out, missing, a
  folder, a pipe, a path that steps out, an unlisted worktree, and every
  file, the index, and the refs unchanged after all of them); the File tab
  over the mock (a picture with its size, no Edit and no Save, a `:line`
  dropped, a screenshot outside the worktree, notices); a PNG rewritten on
  disk showing the new bytes after the next check; and the row joining
  (two and three wrapped rows, the Claude Code rows, a wide character that
  went on to the next row, also in a path a program broke, `:line` on the
  next row, a broken path behind a quote, bracket, or `=`, a short path at
  the end of a full row, two short paths on rows
  next to each other, and a rule, a box, or a full row of words above a
  path kept apart, and at most 8 rows each way).
- `bun run test tests/terminal-wrapped-path-browser.test.ts
  tests/file-image-browser.test.ts`: 6 passed. In headless Chrome over the
  mock: the path the mock shell's `screenshot` broke over rows shows the
  link pointer on its first and last rows, the WebGL link layer has an
  underline on every row of the path and none on the row above, and a
  click on the last row opens the whole path, whose picture draws at
  48 by 32. A path the terminal wrapped is one link from either row. With
  the joining turned off (`MAX_JOINED_ROWS` 0) both tests failed. The image
  draws at its own 48 by 32, centered, with "48 × 32 px, 152 bytes" in the
  title line and no Save or Edit, in Timber Light and Timber Dark, whose
  checkerboards differ; a 4000 by 1000 and a 500 by 4000 SVG are fit into
  the panel keeping their shape; an SVG whose script sets a flag and
  fetches, with an `href` and an `xlink:href` to a local server, draws at
  64 by 64, the flag stays unset, and the server got no request. A PNG cut
  at 20 bytes shows "Could not show the picture" with "20 bytes", and
  written whole it draws at the next check; one cut at 60 bytes, past its
  header, Chrome draws in part instead.
- The targeted files, 74 of them (the file viewer, file explorer, quick
  open, changes, bot approval, diff, store, terminal, mock terminal, theme,
  and the new ones): all passed after the fixes, with `theme.test.ts`
  first catching a custom property of the stylesheet's own.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
  `bun run check:fallow`: no issues. `bunx fallow audit --base
  origin/main`: exit 0.
- Not run: the desktop window by hand (Electrobun's WebKitGTK), so a
  20 MiB image through its RPC is untried; Windows and macOS. The rest of
  the suite was left to CI.

## A saved Jira filter on the Issues board (issue 538)

Run on 2026-12-02, Linux x64 with Bun 1.4.5 and headless Google Chrome.
The pinned Timber is 0.3.0, which has no `filters` or `filter` query, so
the real app hides the select until a Timber release has them. Nothing ran
against a real Jira site: the feature was tried on recorded records and
the mock engine only.

- Recorded for the fixtures, with standard input closed: Timber 0.3.0's
  answer to `__app-issues filters --tracker jira` (a failed record whose
  `query` and `tracker` are null, exit 1), and from Timber's main branch
  (3a5f3fb) `filters --tracker github` (not-configured, exit 1) and
  `filter 77 --tracker jira --assigned --sprint` with no Jira set up
  (sign-in-needed, exit 1). The found records in the tests take the shape
  Timber's own tests at 3a5f3fb expect.
- `bun run test` with tests/saved-filters-parse.test.ts (13 tests: the
  arguments, Timber's filter ID rule, the filters record found, empty,
  repeated, unsupported from 0.3.0 and without `__app-issues`,
  not-configured, and refused shapes; a filter's list with each toggle,
  `none` only with Current sprint, every issue mine with Assigned to me,
  and another filter's or list's record refused) and
  tests/saved-filter-board.test.tsx (22 tests: the layout's `issueFilters`
  read, chosen, compared, forgotten, and written only when not empty; the
  summary, columns, cap, empty, and gone words; under a filter a plain
  Open issues not set up does not move the board, and a filter's sprint
  answer counts for the sprint family; the select's states; the mock's
  filters; and on the mock engine: the select on Jira only with starred
  then owned filters each once, choosing a filter with each toggle
  combination and None, memory per repository, Start work and Check out PR
  on a filter's cards, a gone filter falling back with its hint until
  another is picked, a list's not-found keeping the filter, a late answer
  of a filter no longer picked, a rename from either answer, an
  unsupported Timber, no filters, filters not read, and the first read),
  plus the stand-in Timber tests in tests/issue-lists.test.ts and the 46
  other test files importing a changed module (the layout, settings, Timber
  record, issue list, and board modules): 50 files listed in the PR,
  1183 passed, 0 failed.
- In headless Chrome over the mock: the Jira board with Release 3.2
  blockers and both toggles read "Release 3.2 blockers, TIM Sprint 14,
  assigned to you, 3 issues" with Open, In progress, and Done; with the
  toggles off, "Release 3.2 blockers, 7 issues" with a done card in Done;
  the select listed None, Starred (Release 3.2 blockers, My team's bugs
  (yours), Needs triage), and Yours (Flaky tests, Proxy and login work).
- `bun run typecheck`: exited 0. `bunx fallow audit --base origin/main`:
  exited 0. `bun run check:fallow`: no issues. No em dashes in the changed
  files.
- Not run: a real Jira site, the desktop window by hand (Electrobun's
  WebKitGTK), Windows, and macOS. The rest of the suite was left to CI.

## Scroll the sidebar to the worktree when jumping to an agent (issue 524)

Run on 2026-12-02, Linux x64 with Bun 1.4.5 and headless Google Chrome,
over the mock engine.

- `bun run test tests/sidebar-reveal.test.tsx tests/layout.test.ts`: the
  wish scrolls the selected row once with `block: "nearest"`, waits for a
  row not drawn yet, is dropped once another worktree is selected or while
  a typed filter hides the row, and still scrolls a row the filter shows;
  on the mock engine, with docs-site in a group inside another, both
  folded, docs-site collapsed, and the agent list under feat/search-page
  closed, Ctrl+Shift+J's `jumpToWaiting`, the palette's entry, and a
  notification click each expand the repository, unfold both groups, open
  the list, save that in the layout, and ask for the agent worktree's row
  to scroll; `select` expands nothing and asks for no scroll. `revealRow`
  changes only what hid the row and answers the same layout when nothing
  did. 53 passed, 0 failed.
- `bun run test tests/sidebar-reveal-browser.test.ts` in headless Chrome
  over the browser sample at 1000 by 520: with docs-site collapsed, its
  agent list closed, and the list scrolled to the top, Ctrl+Shift+J and a
  click on the title bar's "1 needs you" each showed the agent worktree's
  row, selected, wholly inside the sidebar's list; jumping again with the
  row in sight left `scrollTop` as it was; a plain `select` of the row out
  of sight and a click on the timber row left `scrollTop` at 0. 4 passed,
  0 failed. With the sidebar's call to `revealWishedRow` taken out, 3 of
  the 4 failed.
- The 107 other test files importing the changed modules (the store, the
  layout, the sidebar, and the app), not counting browser tests: 2396
  passed, 0 failed. The browser tests over the sidebar, agent marks,
  groups, shortcuts, workspace keys, focus, and worktree order (10 files):
  57 passed, 0 failed.
- `bun run typecheck`: exited 0. `bunx fallow audit --base origin/main`:
  exited 0, with only inherited complexity warnings. `bun run
  check:fallow`: no issues. No em dashes in the changed files.
- Not tested: the scroll asked for again when the selected row moves into
  an agent list once the transcripts are read, since the mock answers the
  agent worktrees before anything is selected; and a real scroll after the
  palette entry or a notification click, which take the same
  `revealSession` as the shortcut (checked on the store only).
- Not run: the desktop window by hand (Electrobun's WebKitGTK), a real
  desktop notification, Windows, and macOS. The rest of the suite was left
  to CI.

## My sprint's issues under New branch's empty Name (issue 544)

Run on 2026-12-02, Linux x64 with Bun 1.4.5 and headless Google Chrome.
By the owner's choice, Escape on the opening list with nothing highlighted
closes the dialog, and closed issues are left out.

- `bun run test tests/issue-suggestions.test.ts
  tests/new-worktree-suggestions.test.tsx
  tests/dialog-dismiss-browser.test.ts tests/new-worktree-dialog.test.tsx`
  and the other test files that open New worktree, read issue lists, or
  use the board's saved filters, after the rebase onto the saved filter
  change (42 files): 1008 passed, 0 failed.
- `tests/issue-suggestions.test.ts` covers the opening list on a test
  clock: one read at once with no pause, the reading note, the caption,
  closed issues left out, typing to search and clearing back with no
  second read, a late answer kept but not shown, a second tracker read
  once, a pause while read, each note, a read that throws, a Timber
  without the command stopping both ways, focus and blur, Escape, arrows,
  and a pick, and `pickableHere` for a GitHub issue of another
  repository, a pull request, and a key Timber cannot take.
- `tests/new-worktree-suggestions.test.tsx` over the mock engine: opening
  lists #41 under "v0.3, GitHub milestone, assigned to you, 1 issue" from
  one `my-sprint` read, without the closed #7; a pick fills and creates
  `github:41`; typing and clearing reads once; Jira's sprint is read once
  when picked; a GitHub issue of another repository is not listed; a
  Timber without `--assigned` says the list may be incomplete; no current
  sprint, no sprint set up, offline, and a Timber without the command each
  show a note and still create a typed name; `suggestingTracker` reads
  nothing for another mode or the setup step.
- `tests/dialog-dismiss-browser.test.ts` in headless Chrome: with the
  opening list shown, ArrowDown then Escape closes only the list, a second
  Escape closes the dialog, and Escape with nothing marked closes it at
  once. With Escape always closing the list, the test failed.
- `bun run typecheck`: exited 0. `bun run check:fallow`: no issues.
  `bunx fallow audit --base origin/main`: exit 0. No em dashes in the
  changed files.
- Not run: the desktop window by hand (Electrobun's WebKitGTK), a real
  tracker, Windows, and macOS. The rest of the suite was left to CI.

## Put agent sessions and worktrees to sleep (issue 533)

Run on Linux x64 (Pop!_OS 24.04, kernel 7.2.15) with Bun 1.4.5 and Git
2.43.0, against the mock engine and the main-process modules in tests. The
desktop app was not run.

- `tests/session-sleep.test.ts`: the sessions file reads back `asleep`,
  `idle`, and `snoozed`, reads a file from before them as it was, and drops
  marks it cannot trust; a session slept from a saved chip takes that
  entry again, so 55 sleeps of one session keep one entry; a new one is
  added up to 50 a worktree; a closed chip's index is taken again, so 55
  sleeps and closes use one; a forgotten worktree's entries do not come
  back when a worktree made again at its folder sleeps; a snooze is read,
  written, and forgotten with its worktree. Through `createSessionLayout` with real temporary files: an
  agent with its conversation and a shell can sleep, an agent with none
  cannot, and a session that is gone is not running; a slept agent is saved
  at quit with its conversation and idle minutes, also when no file was
  read; a snooze sleeps none unless all can, also when there is no room
  for all, and is then not saved; the timer never puts a shell to sleep; a
  restored session sleeps back into its own entry. The idle timer puts to sleep only agents idle
  or done for longer than the setting and not on screen, never one working,
  waiting, with no status, or shown; does nothing set to Never; and does
  not try one it could not put to sleep again until it was active.
- `tests/sleep-window.test.tsx`, through the store and the mock engine:
  Sleep turns the chip into a sleeping chip in its place, still shown,
  which stays asleep when shown again, and Start brings back the same
  conversation; a slept chip stays asleep after a restart; Snooze sleeps
  every session, the worktree shows as snoozed, selecting it starts
  nothing, and Wake starts every chip; the snooze survives a restart and a
  new session ends it, also one the window first hears of from the engine; what Sleep, Snooze, and the pane say; a session
  slept with no saved chip keeps its place among the others.
- `tests/worktree-row.test.tsx`, `tests/worktree-menu-parts.test.ts`, and
  `tests/agents.test.tsx`: a snoozed row says only its name and "snoozed",
  with a moon, is described as "Snoozed.", and shows no marker; Snooze sits
  before Done, reads Wake while snoozed, and is off with its note; "Put
  idle agents to sleep" is the first field of Agents, Never by default.
- `tests/theme.test.ts`: the snoozed color passes 4.5:1 on the sidebar and
  on every tag's tint in every built-in theme, and a custom theme takes its
  terminal cyan. `tests/idle-sleep.test.ts`: the setting's choices and the
  idle rule.

Memory. Each agent was started in a terminal of its own (`script`, with
nothing typed) and left at its prompt for 15 seconds, then the resident
memory of its whole process tree was summed from `ps`; then it was ended
as Close ends a session, and no process of it was left:

| Agent | Before sleep | After sleep |
| --- | --- | --- |
| Claude Code 2.1.334 | 195 to 199 MiB | 0 |
| Codex CLI 0.172.0 | 92 to 112 MiB | 0 |

What the app keeps for a slept session is its entry in the carry, under
200 bytes. Neither agent printed anything in 25 seconds idle at its
prompt, so the idle timer sees them go quiet; an agent that repaints while
idle would never count as idle and is never put to sleep by the timer.

## Terminal links to a file name alone (issue 535)

Run on 2026-12-02, Linux x64 (kernel 7.3.6) with Bun 1.4.5:

- `bun run test tests/terminal-path-target.test.ts
  tests/terminal-path-open.test.ts`: passed. Without a window: a name with
  one match, the last folders and a name, several matches, none, a path at
  the top found without listing, an ignored file at the top kept, the
  shell's folder after the top and before the name, `../` from the
  shell's folder inside and outside the worktree, complete paths inside
  and outside never looked up, a failed and an incomplete listing, whole
  names only (`Test.php` matches nothing), ignored files only when nothing
  else matches and listed only then, OSC 7 addresses (host, percent-encoding, a Windows drive,
  and six that are not folders), and the shell's folder by either of the
  worktree's paths. Through the store on the mock engine:
  `RegisterTest.php` at line 25 opens `tests/Feature/RegisterTest.php`
  with the caret's place at line 25; `LoginTest.php` in two folders opens
  quick open over just the two at the link's line; `Missing.php` opens as
  before and reads as missing; the shell's folder picks one of two, and
  one outside the worktree is not used; `README.md`, a complete path
  outside, and `../outside.md` open as before; only the last of two
  clicks opens; a listing that throws opens the path as written.
- `bun run test tests/terminal-bare-path-browser.test.ts`: 4 passed, twice
  in a row. In headless Chrome over the mock, clicking in a real xterm
  terminal what the mock shell's `tests` printed: `signup.test.ts:2` opens
  `tests/feature/signup.test.ts` with the caret at line 2;
  `login.test.ts:3` opens quick open with the two files and its words, and
  ArrowDown then Enter opens `tests/unit/login.test.ts` at line 3; after
  `cd tests/feature`, which reports the folder through OSC 7, the same
  link opens `tests/feature/login.test.ts` at line 3 with no box;
  `missing.test.ts:1` opens and reads as missing.
- The targeted files, 16 of them (the new ones, quick open, the mock
  files, the file explorer, terminal paths and wrapped paths, the mock
  terminals, the store, the file tree, and two browser tests over the
  sample files): 330 passed, and the three new files again (32 passed)
  after the ignored files came to be listed only when nothing else
  matches. `mock-worktree-files.test.ts` and
  `files-panel.test.tsx` first failed on the new sample files under
  `tests/`, and list them now.
- `bun run typecheck`: exited 0. `bun run check:fallow`: no issues.
  `bunx fallow audit --base origin/main`: exit 0, after the quick open
  case of `otherDialog` and the mock shell's `run` came back under their
  base complexity.
- Not run: a shell that sends OSC 7 for real (only bash is installed
  here), the desktop window by hand, Windows, and macOS. The rest of the
  suite was left to CI.

## Cursor plan limits, with a key the person gives (issue 556)

Run on 2026-12-02, Linux x64 with Bun 1.4.5 and cursor-agent
2026.12.02-5c6ebdc.

- cursor-agent: `--help`, `status --format json`, and `about --format json`
  give no usage, and `usage` is no command. Its bundled code has a `/usage`
  command only in the interactive screen, which calls
  `DashboardService/GetCurrentPeriodUsage`, and logs in with `--api-key` by
  `POST /auth/exchange_user_api_key`. The requests in
  `src/shared/cursor-usage.ts` and the answer's fields
  (`GetCurrentPeriodUsageResponse`: `billing_cycle_start`,
  `billing_cycle_end`, `plan_usage`, `spend_limit_usage`, and how its
  `/usage` reads `totalPercentUsed`, `autoPercentUsed`, `apiPercentUsed`,
  `individualUsed`, and `individualLimit`) were read from that code. Typing
  `/usage` into it in a pseudo-terminal printed nothing usable.
- Run against Cursor's service with a Team plan's user API key, by a
  script outside the repository that read the key from hidden input: the
  exchange answered 200 with a token, and `GetCurrentPeriodUsage` answered
  200. That answer is `tests/fixtures/agent-usage/cursor-usage-recorded.json`,
  as it came; it holds no account or team id, email, or name. Its plan
  usage has every part (Included 22.1%, Auto 7.3%, API 100%), and
  `spendLimitUsage` has only `pooledUsed` and `limitType` `team`, with no
  `individualLimit`, so no On-demand window shows. The other
  `cursor-*.json` fixtures are written to that schema (the start of a
  period, no figures, on-demand with a limit, the exchange), and their token
  is fake. The app itself was not run against Cursor.
- `bun run test` on the 147 test files that import the agents, the registry,
  the usage readers, the mock engine, the store, or Settings, Agents
  (browser tests left out): 3191 passed, 0 failed. Among them
  `tests/agent-usage-parse.test.ts` (the recorded answer, a full answer, the start of a
  period with its zero figures left out, an answer with no figures, figures
  out of range, an end time a Date cannot hold, and the exchange's token,
  refusal, and failures), `tests/agent-usage-key.test.ts` (a stand-in fetch:
  no key asks nothing and runs nothing, the key only to the exchange and the
  token only to the usage, `redirect: "error"`, the 5-minute floor, a
  refused key, a timeout, a new key asked at once, a removed key, a key
  changed while asked, a stopped question that leaves its successor
  stoppable (fails with the ownership check removed), an answer over 64 KiB
  not used, and limits off), `tests/agent-keys.test.ts` (mode 0600, removal,
  keys refused, a file made private, an unreadable file replaced, a folder
  made, a folder that cannot be written), `tests/plan-limits.test.tsx` (the
  mock's sample, the no-key guidance left out of the button, removal
  clearing the reading at once, and the key field in Settings, also for a
  key saved with no Cursor row), and `tests/no-agent-credentials.test.ts`
  (Cursor's editor database, stored sign-in, and cookie; the one allowed
  token field; Cursor's host named in one file only).
- `bun run test` on the 53 browser test files that name Settings, the
  sidebar, or the title bar: 393 passed, 0 failed.
- `bun run typecheck`: exited 0. `bun run check:fallow`: no issues.
  `bunx fallow audit --base origin/main`: exit 0, no finding worse than
  base. No em dashes in the changed files.
- Not run: the desktop window by hand, Windows, and macOS.

## Plan limits, read through each agent's own client (issue 555)

Run on 2026-12-02, Linux x64 with Bun 1.4.5, Claude Code 2.1.334, Codex CLI
0.172.0, and headless Google Chrome. By the owner's choice the readout can
sit in the title bar (the default) or at the foot of the sidebar, and a
model's own limits are shown under "<model> only".

- The real clients, signed in and signed out: Claude Code with the recipe's
  arguments and one `get_usage` control request answered one
  `control_response` line in about 1.6 seconds, ran no hooks, and kept no
  conversation; signed out it answered `rate_limits_available: false`.
  `codex app-server` answered `account/rateLimits/read` only while its input
  stayed open; signed out it answered an error saying authentication is
  required. The answers were recorded, scrubbed of account ids and emails,
  into `tests/fixtures/agent-usage/`.
- After the rebase onto the sleep change (issue 533), `bun run test` on the
  194 test files that were changed or added, or that import the agents,
  preferences, store, mock engine, title bar, sidebar, or Settings sections
  (browser tests left out): 3897 passed, 0 failed.
- `bun run test` on the 52 browser test files that name the sidebar, the
  title bar, Settings, or preferences: 388 passed, 1 failed.
  `tests/chops-panel-browser.test.ts` clicked the first switch in Settings,
  which every section keeps mounted, and so hit "Show plan limits" in the
  hidden Agents section; it now looks in the panel shown, and passes (19).
- `tests/agent-usage-parse.test.ts` reads every fixture: Claude's 5-hour,
  weekly, and Fable windows, no rate limits, and signed out; Codex Plus,
  Free and Go (monthly, also without a window length), a model's own
  limits, and signed out.
- `tests/agent-usage-reader.test.ts` runs stand-in executables: the
  registry's arguments, what is sent, an empty folder removed afterwards,
  the session variables left out, the client and its child killed once it
  answered, the 5-minute floor (also after a failure and after off and on),
  one account for rows that share it, a wrapper without a config folder
  and a signed-out row not run, a wrapper with one asked through `claude`
  with `CLAUDE_CONFIG_DIR` set to it and never run itself, a timeout killed, off while asked killed, off during the status
  command never started (this test failed with the generation check
  removed), and nothing after `stopAll`. Run 4 times at once to check a
  race in a stand-in: all passed.
- `tests/plan-limits.test.tsx`: the words (the 5-hour window in the
  button, by the owner's choice; 80% warning, local reset times, read ago,
  statuses), two accounts of one agent named in the button by what is left
  of their rows' names ("Personal"), when the readout shows, the
  popover's rows, and on the mock engine the title bar and sidebar places,
  the dash, hiding while all are signed out, a switch turned off saved
  without asking sign-in again, and the focus refresh at 5 minutes.
- `tests/no-agent-credentials.test.ts`: no file under `src` names an agent's
  credentials file, a keychain item, or a private usage endpoint.
- Screenshots in headless Chrome over the sample page, in Timber Dark: the
  title bar button and popover, the sidebar foot on the left and the right,
  each matching the approved mock.
- `bun run typecheck`: exited 0. `bun run check:fallow`: no issues.
  `bunx fallow audit --base origin/main`: exit 0. No em dashes in the
  changed files.
- Not run: the desktop window by hand (Electrobun's WebKitGTK), Windows,
  and macOS, where an agent's client may read its login from the keychain.
  The rest of the suite was left to CI.

## Color picker for tags and headers (issue 531)

Run on Linux x64 with Bun 1.4.5, against the mock engine and real
temporary settings files.

- `bun run test` with the 24 files that cover the change
  (tests/color-picker.test.ts, tests/tag-color-picker-browser.test.ts,
  tests/theme.test.ts, tests/worktree-tags.test.ts,
  tests/worktree-tags-ui.test.tsx, tests/sidebar-tags.test.ts,
  tests/worktree-tags-browser.test.ts, tests/repository-groups-browser.test.ts,
  tests/dialog-dismiss.test.ts, tests/dialog-dismiss-browser.test.ts, and the
  other sidebar, menu, Settings, theme, and preference tests that import a
  changed module): 337 passed, 0 failed.
- Contrast: tests/theme.test.ts checks custom colors (a 216-color grid of
  6 steps of red, green, and blue, plus black, white, gray, and the primaries) in each
  of the 7 built-in themes. Each tints no stronger than the theme's own
  strength, at 0 or at least 4%, and has no word or meaning color under
  4.5:1 or 3:1 on its tint. A theme's own tag color picked as a custom one
  tints as the theme does.
- Survives a restart: a header's custom color, and a tag list with a
  custom color, are saved by the main process (`createSidebarTags`,
  `createSavedPreferences`) into a real settings file and read back the same
  by a new settings holder; a bad color (`#ZZZZZZ`, `#FF8800`, 3 or 8
  digits) is refused and leaves what was saved.
- Survives a theme change: in headless Chrome, a Work tag saved as
  `#ff8800` draws its rows with `--tag: #ff8800` and the dark theme's
  custom tint, and after the theme is saved as Timber Light the same rows
  take the light theme's tint and keep the color.
- In headless Chrome: Custom in Settings, Tags opens the picker; a press in
  the square picks a color and gives it the keyboard; ArrowDown lowers the
  brightness by 1%; `#FF8800` typed in the hex field updates Custom's
  swatch; Escape puts the picker away, gives the keyboard back to Custom,
  and leaves Settings open; the Tags section's Save saves it. A group's
  own menu, More, then Color, then Custom..., opens its color dialog with
  the keyboard in the square; `#3366ff` typed and Save color the group's
  header. The repository menu's Custom... is checked without a window, by
  the request it opens.
- A regression found and fixed on the way: Sidebar calls
  `RepositorySection` as a function, so a hook in it counted among the
  sidebar's own and broke tests/repository-groups-browser.test.ts (a drag
  into a folded group). It takes the theme as a prop instead; the test
  passes again, as it did on main.
- After the rebase onto main at abf7c4c: 62 test files on tags, colors,
  themes, the sidebar, repository groups, worktree rows, snoozing,
  Settings, and dialogs, 816 passed, 0 failed. Before the fix,
  tests/settings-buttons-browser.test.ts found Custom's label on 2 lines,
  because its swatch was an element of its own beside the label. The
  swatch is now drawn with `::before` from `--custom-swatch`.
- CI's audit (`fallow audit --base origin/main` with the tests' coverage)
  first failed: TagColorChoice was too complex, the header color dialog
  repeated the icon dialog's lines that find the header and close when it
  is gone, and theme-apply.ts had no test. TagColorChoice is now three
  parts (the theme radios, Custom, and the panel), both dialogs take the
  header's name from useHeaderName in
  src/mainview/components/header-target.ts (pure part tested in
  tests/header-target.test.ts), and tests/theme-apply.test.ts drives the
  theme that shows on a stand-in page: saved, previewed, back, and the
  system turning light.
- After the rebase onto main at e6f91fd, every CI step was run locally:
  `bun run coverage` (the whole suite, 7038 passed, 0 failed, 469 files),
  `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json` (exit 0, no introduced issues; 5
  inherited findings, such as Sidebar's pointer handlers, excluded),
  `bun run check:fallow --coverage coverage/coverage-final.json` (exit 0),
  `bun run typecheck`, `bun run typecheck:desktop`, and `bun run
  build:web` (each exit 0). No em dashes in the changed files.
- Not run: the desktop window by hand (Electrobun's WebKitGTK), Windows, and
  macOS.

## Start work disabled on an issue assigned to someone else (issue 547)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/start-work.test.tsx tests/mock-commands.test.ts
  tests/worktree-commands.test.ts tests/issue-board.test.tsx
  tests/check-out-pull-request.test.tsx`: 163 passed, 0 failed. They cover
  the disabled card and its tooltip in all three trackers ("Assigned to
  jo-park. Unassign it in GitHub to start work."), Start work kept for an
  unassigned card, the person's own, and one whose owner is unknown, the
  block said before the assignee, no dialog for someone else's card,
  Timber's refusal ending in a failure that names the assignee with
  nothing created or assigned (from an unknown owner and from a stale card
  that said the issue was the person's), the closed-issue question, and a
  `reassign` request refused by the main process without running Timber.
- `bun run test tests/issue-link.test.tsx tests/mock-issue-lists.test.ts
  tests/saved-filter-board.test.tsx tests/dialogs-parts.test.tsx
  tests/new-worktree-dialog.test.tsx tests/new-worktree-workflow.test.tsx
  tests/open-dialog.test.tsx tests/worktree-commands-parse.test.ts
  tests/repository-agents.test.tsx tests/issue-lists-parse.test.ts`: 240
  passed, 0 failed.
- `bun run typecheck`: no errors.
- `bun run check:fallow`: no issues. `bunx --no-install fallow audit
  --base origin/main`: exit 0, no introduced issues.
- No em dashes in the added lines.
- Not run: the desktop window by hand, Windows, and macOS.

## Ignored files shown by default, the option in Settings, Layout (issue 390)

Run on Linux x64 with Bun 1.4.5 and Git 2.56.1:

- `bun run test tests/agent-worktrees-store.test.tsx tests/app-shell.test.tsx
  tests/file-marks-panel.test.tsx tests/files-panel-parts.test.ts
  tests/files-panel.test.tsx tests/file-tree.test.ts tests/palette.test.ts
  tests/path-drop-browser.test.ts tests/quick-open.test.ts
  tests/shortcut-keys-browser.test.ts tests/shortcuts-section.test.tsx
  tests/shortcuts.test.ts tests/store.test.ts
  tests/terminal-bare-path-browser.test.ts tests/terminal-path-open.test.ts
  tests/worktree-order-browser.test.ts tests/mock-worktree-files.test.ts
  tests/worktree-folders.test.ts tests/preferences.test.ts
  tests/shell.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx
  tests/files-panel-browser.test.ts tests/quick-open-browser.test.ts`: 479
  passed, 0 failed. After the checkbox took the Settings markup of the
  others, `bun run test tests/app-shell.test.tsx
  tests/files-panel-browser.test.ts tests/settings-buttons-browser.test.ts
  tests/settings-nav.test.ts tests/settings.test.ts
  tests/settings-parse.test.ts`: 100 passed, 0 failed. They cover the Files header without an Ignored button,
  its switch and Close side by side inside it at the narrowest panel in
  Timber Light and Timber Dark (headless Chrome), ignored rows shown by
  default with the `ignored` class, "Ignored" for a screen reader, and a
  dimmer color than a tracked row once each theme showed,
  Settings, Layout, "Show ignored files" checked by default, clicked and
  saved off and on again in headless Chrome with the open tree following
  each save, a saved off heard after the first read, `node_modules` not
  listed until it is opened, quick open following the setting, a settings
  file without `showIgnoredFiles` read as on and off kept across a restart
  in the main process, and past the 1,000 entry cap the entries Git does
  not ignore first, in the shared rule, the mock engine, and a real
  temporary repository of 600 tracked and 600 ignored files that is left
  unchanged.
- `bun run typecheck`: no errors.
- `bun run check:fallow`: no issues. `bunx --no-install fallow audit
  --base origin/main`: no introduced issues.

## Setup end to end, also for a repository first used with the CLI (issue 527)

Run on 2026-12-02, Linux x64 with Bun 1.4.5 and the installed Timber 0.3.0,
on temporary repositories with a home folder of their own. The owner chose
to follow `wait_for_setup` rather than always waiting for setup.

- By hand: `timber setup` in a repository, driven in a pseudo terminal with
  every choice left as it was, saved `.timber.toml` (comments only) in the
  primary checkout and added `/.timber.toml` to `.git/info/exclude`.
  `timber setup` without a terminal refuses: "timber setup requires an
  interactive terminal with CI disabled". `timber new --no-setup
  --result-file` answered `setupSkipped: true`; `timber open --setup` on a
  worktree made with `timber new -w review` ran only the ordinary hooks,
  and `timber ls --json` has no workflow field, so Timber does not remember
  a worktree's workflow. `timber __app-config read --scope repository`
  gives `effective` with `[agent].wait_for_setup` and each workflow's own
  agent table, `agent = false` included.
- The issue's symptoms, hooks that do not run and an agent that does not
  open in the worktree, did not reproduce on Timber 0.3.0 by this walk: the
  hooks ran in the new worktree from the CLI and from the app's Setup
  session, and every session the app starts is asked for the worktree's
  path. The gaps found and closed are in docs/architecture.md. The handoff
  from a Timber newer than 0.3.0 was not run.
- `tests/cli-first-setup.test.ts` on the installed Timber: a repository
  with a copy of the `.timber.toml` that run saved (the test cannot drive
  `timber setup`, which needs a terminal, so a change in what it writes is
  not caught there) plus hooks, a workflow, and
  `wait_for_setup` reads as `repository`, shows no setup prompt, and the
  read leaves files and refs as they were; a save of the agent table
  through the app's settings service keeps `[hooks]` and the workflow;
  `timber new` in a terminal runs the hooks in the new worktree and not in
  the primary checkout; and the app's Setup session runs the hooks and the
  picked workflow's in a worktree `timber new --no-setup` made, exit code
  0, with the primary checkout, its refs, and its index unchanged. 4 passed.
- `tests/setup-wait.test.ts`: the wait rule (`setupWaitOf`,
  `waitsForSetup`), the words, and on the mock engine an agent that starts
  beside setup without `wait_for_setup`, and with it starts only after
  setup exits 0, not after exit code 1 or a close, with the toasts; a
  workflow whose own agent table does not wait; and settings that cannot
  be read starting the agent beside setup. 9 passed.
- `tests/run-setup-dialog.test.tsx` (4, a worktree being removed included) and new cases in
  `tests/palette.test.ts` and `tests/worktree-menu.test.tsx`: Run setup's
  words, command, workflow, a missing folder, and a worktree gone; its
  entry for linked worktrees only.
- `bun run test` on the 171 non-browser test files that import the store,
  the mock engine, the palette, the worktree menu, the dialogs changed, or
  the setup code: 3343 passed, 0 failed. On the 31 browser test files that
  name a menu, the palette, Rebase, a base, setup, or the worktree dialogs:
  291 passed, 5 failed, all from the new menu entry
  (`tests/sync-action-browser.test.ts`, `tests/worktree-tags-browser.test.ts`);
  after updating them those two files passed (27).
- `bun run typecheck`: exited 0. `bun run check:fallow`: no issues.
  `bunx fallow audit --base origin/main`: exit 0 (warn: one inherited
  function, `worktreeDialog` in Dialogs.tsx, one branch more). The
  worktree lookup that Rebase, Set base, and Run setup share moved into
  `useListedWorktree`. No em dashes in the changed files.
- Not run: the desktop window by hand, the handoff with a Timber newer than
  0.3.0, Windows, and macOS. The rest of the suite was left to CI.

### Set up Timber from the palette and from Settings (issue 527)

Run on 2026-12-02, Linux x64 with Bun 1.4.5, after the setup prompt was
found to be the wizard's only way in.

- `bun run test tests/dialogs-parts.test.tsx tests/setup-prompt.test.tsx
  tests/settings-set-up-timber-browser.test.ts
  tests/settings-buttons-browser.test.ts tests/timber-settings.test.tsx
  tests/palette.test.ts tests/command-palette.test.tsx
  tests/palette-split.test.ts tests/fetch-store.test.tsx
  tests/setup-wait.test.ts tests/run-setup-dialog.test.tsx
  tests/worktree-menu.test.tsx`: 228 passed, 0 failed. They cover the
  palette's "Set up Timber" for a repository already set up and its reason
  with nothing selected; `wizardRepository` and `setUpBlockedReason`; the
  wizard opened on the machine defaults and titled for the machine; the
  wizard's key and `initialScope`; and, in headless Chrome, the button in
  Settings, Machine opening the wizard on the machine scope with that radio
  checked, the button in Settings, Repository opening it for the repository
  shown, and every Settings button still fitting on one line at each width.
- `bun run typecheck`: no errors, after the wizard's `initialScope` took
  `undefined` under `exactOptionalPropertyTypes`.
- `bun run check:fallow`: no issues. `bunx --no-install fallow audit --base
  origin/main`: exit 0 (warn: `worktreeDialog` in Dialogs.tsx, one branch
  more, from the change above). CI's audit, which scores CRAP from the
  test shards' coverage, then failed on `save` in SetupWizardDialog.tsx
  (cyclomatic 8, CRAP 72) and `scopeHead` in TimberSections.tsx (CRAP 42),
  both untested in a window. Save's guards moved into `wizardSaveOf` and
  `stepAfterSave` (setup-wizard-dialog-parts.ts), the button into
  `SetUpTimberButton`, each tested: `bun run test
  tests/setup-wizard-dialog-parts.test.ts tests/setup-wizard.test.ts
  tests/setup-prompt.test.tsx tests/dialogs-parts.test.tsx
  tests/timber-settings.test.tsx tests/settings-set-up-timber-browser.test.ts
  tests/settings-buttons-browser.test.ts`: 118 passed, 0 failed. The local
  audit (no coverage) no longer lists either function: exit 0.
- No em dashes in the added lines.
- Not run: the desktop window by hand, Windows, and macOS.

## Split the complex functions in src/shared (issue 490)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Fallow 3.51.0.

Scope: every cyclomatic (over 20) and cognitive (over 15) finding in
src/shared, and every function there over 60 lines.

- Before, on main at 84a5655, `bunx fallow health src/shared --complexity
  --format json --quiet`: 72 findings, 43 of them over the cyclomatic or
  cognitive limit (8 over all limits, 14 over both, 17 over cognitive,
  4 over cognitive and CRAP) and 29 over CRAP alone, which are issue 486's.
  The issue counted 44; since it was written, functions have moved, and
  the per-file counts it lists add up to the same files. The worst:
  status-hooks.ts `planGeminiSettings` (cyclomatic 38, cognitive 60, 80
  lines), program-status.ts `scan` (28, 48), file-changes.ts `parseDiff`
  (20, 44), status-hooks.ts `planCursorHooks` (34, 42, 61 lines).
- After, the same command with `--report-only`: no cyclomatic or
  cognitive finding in src/shared. With estimated coverage, 31 findings
  over CRAP alone: the 29 before less `put` in saved-sessions.ts and
  `review` in status-notices.ts, split here, plus bots.ts `readSettings`
  (over every limit before, now only over CRAP) and three new helpers
  (bots.ts `readTrigger`, timber-pr.ts `prMismatch` and
  `readReviewerOutcome`). With measured coverage
  (`--coverage coverage/coverage-final.json`, from the test run below),
  none of the 28 changed files has any finding left; the findings that
  remain are in files those tests do not run.
- Over 60 lines, from `fallow health src/shared --complexity
  --max-cyclomatic 0 --max-cognitive 0 --format json --quiet
  --report-only`, which lists every function with its `line_count`:
  none. Before: `planGeminiSettings` 80 and `planCursorHooks` 61, and four
  factory closures, now with their inner functions at module level over
  one state object: `createStatusAlerts` 111 to 14,
  `createStatusScanner` 87 to 4, `createSavedCarry` 86 to 30, and
  `createStatusRecords` 70 to 16.
- No limit was raised, `.fallowrc.json` is unchanged, and no
  `fallow-ignore` comment or baseline was added.
- Record readers that repeated `openRecord`'s opening checks now call it
  (src/shared/timber-record.ts): issues.ts, issue-search.ts,
  issue-lists.ts, backups.ts, pull-requests.ts, and arenas.ts
  `readArenaInspection`. issue-search.ts and issue-lists.ts share
  `openIssuesRecord`, so the change adds no clone group.
  `planCursorHooks` and `planGeminiSettings` share their reading,
  scanning, state, and plan helpers. Messages, the order of checks, and
  every exported signature are unchanged. One case reads differently: an
  event of the agent's registry named like an object's built-in member
  (such as `toString`) now reads as missing where it could throw before;
  no registry event is named so.
- New tests: tests/shared-issue-search-split.test.ts, for the one new
  exported helper, `openIssuesRecord`. The other new helpers are private
  to their modules and run through the existing tests of the readers and
  parsers that call them (their measured coverage is above). The issue
  asks for tests of each new pure helper; as in issue 489, only the
  exported one has tests of its own, since exporting the rest only for
  tests would widen each module. Existing test files are unchanged:
  `git diff --name-only origin/main -- tests` lists only the new file.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun test --parallel=4 --timeout=30000 --coverage
  --coverage-reporter=lcov --coverage-dir=coverage` on the 205 test files
  that import a changed module, plus the new one: 4025 passed, 15
  skipped, 0 failed. The same files on main before the change: 4020
  passed, 15 skipped, 0 failed. `bun scripts/lcov-to-istanbul.ts
  coverage/lcov.info` wrote coverage/coverage-final.json for the audit.
  The whole suite runs in CI.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`, and the same without coverage: exit 0,
  "No introduced issues in 30 changed files"; 6 inherited findings,
  one of them a clone group no added line is in.
- `bun run check:fallow`: "No issues found".
- No em dashes in the changed files.
- Not run: the desktop app, `bun run dev:web` by hand, Windows, and macOS.

## One module for the file viewer's reads, disk checks, and saves (issue 473)

Run on Linux x64 with Bun 1.4.5:

- `tests/file-viewer-module.test.ts`: 9 passed. The module on its own, with
  a fake engine, a fake clock, and plain state: a late read over a draft
  (274a187), a read that began before a save and one that began while it
  ran, a link that leads out with unsaved edits (5d4a528) and without, and
  the disk check (a file just read is not read again, a new stamp reads,
  a stamp heard while saving is not kept, another file shown while a check
  runs is checked right after it, a save that wrote nothing forgets the
  stamp).
- Each guard taken out alone, the module tests run again, then put back:
  the unsaved-edits check in `fileReadStep` (2 failed), the order of that
  check before a link that leads out (1), the read ticket compare (1), the
  save's ticket after the write (1), `forgetEditMemory` on a link that
  leads out (1), the stamp compare (3), the stamp a read took before it
  (3), the check of `saving` (1), the check that runs right after another
  ends (1), and forgetting the stamp after a save that wrote nothing (1).
  The save's ticket before the write is not pinned alone: a read that
  answers while the save runs is dropped by `readOutdated` too.
- `bun run test tests/file-viewer-module.test.ts tests/open-file.test.ts
  tests/open-file-disk.test.tsx tests/open-file-disk-format.test.ts
  tests/file-viewer.test.tsx tests/file-viewer-image.test.tsx
  tests/outside-file-browser.test.ts tests/store.test.ts
  tests/changes-view.test.ts tests/discard-files.test.ts
  tests/file-link-line.test.tsx tests/discard-files-view.test.tsx
  tests/markdown-reader.test.tsx tests/text-editor.test.tsx
  tests/unsaved-tab.test.tsx tests/tab-names-browser.test.ts
  tests/text-editor-browser.test.ts tests/file-image-browser.test.ts`:
  308 passed, 0 failed. A first run of the same files had 1 failure under
  load; `tests/text-editor-browser.test.ts` and
  `tests/file-image-browser.test.ts` alone passed 26 of 26, and the whole
  set run again passed.
- Existing test files are unchanged: `git diff --name-only origin/main --
  tests` lists only the new file.
- `bun run typecheck`: exited 0.
- `bun run check:fallow`: no issues.
- `bunx fallow audit --base origin/main`: exit 0, warn. Without coverage,
  `follow`, `read`, and `shownFile`, moved as they were, are listed with
  CRAP estimated from no coverage; `save` was split so its answer is
  handled in `saveAnswered`.

## The full Fallow check fails on health findings (issue 491)

- Before: `bunx --no-install fallow health --coverage
  coverage/coverage-final.json`, with the coverage of main's CI run on
  3620994 (its three `lcov-*` artifacts, merged with
  `bun scripts/lcov-to-istanbul.ts`): exit 1, 63 functions over a limit,
  `coverage_model` istanbul. 62 over CRAP 30, 1 over cognitive 15
  (`porcelainPairs` in tests/phone-page-browser.test.ts). Almost all were
  event handlers and closures in src/mainview/components that only the
  headless Chrome tests run, whose page coverage is not collected, so a
  handler of cyclomatic 5 scored exactly 30. Without a coverage file, the
  estimate gave 212.
- `check:fallow` is now `fallow --skip dupes --fail-on-issues`: health is
  checked, duplication still is not. `check:fallow:quick` is the former
  check without health, for a local run in seconds. CI runs
  `check:fallow` with the shards' coverage on pull requests as well as on
  main, so a change that lowers the coverage of a function in a file it
  does not touch fails before it merges.
- Each finding was fixed by a test or a split; no limit was raised,
  `.fallowrc.json` is unchanged, and no `fallow-ignore` comment or
  baseline was added. Decisions that were inside handlers moved to pure,
  tested functions (src/mainview/chops-panel-steps.ts,
  src/mainview/chop-format.ts, src/mainview/repository-drag.ts,
  src/mainview/components/terminal-panel-parts.ts,
  src/mainview/components/diff-view-parts.ts, `suggestionKeyAction` in
  BranchField.tsx shared by BranchField and ReviewersField, and
  `stillListed`, `restoreOutcome`, `deleteOutcome` in BackupDialogs.tsx).
  `countMatches`, `describeOpened`, `noteKeys`, and `applyWindowIcon` got
  tests. SyncActionDialog, ArenaCompareDialog, GeneratePullRequestDialog,
  and WorktreeMenu get a static render test of the container
  (tests/dialog-containers.test.tsx, tests/worktree-menu.test.tsx). The
  rest, pointer, drag, and key handlers that touch the page, were split
  until each piece is at cyclomatic 4 or less, which scores at most 20
  with no coverage. Test helpers were split below the estimate's limit.
- Unit tests of every changed or new test file, `bun test
  --timeout=60000` on tests/arenas.test.ts, backups-store.test.tsx,
  chops-panel-parts.test.ts, chops-panel-steps.test.ts,
  dialog-containers.test.tsx, diff-tab.test.ts, diff-view-parts.test.ts,
  file-changes.test.ts, open-dialog.test.tsx, phone-page-browser.test.ts,
  phone-socket-engine.test.ts, repository-order.test.ts,
  release-workflow.test.ts, review-notes.test.tsx,
  terminal-panel-parts.test.ts, text-editor.test.tsx, window-icon.test.ts,
  and worktree-menu.test.tsx: 339 passed, 2 skipped, 0 failed.
- The test files of the changed modules and the browser tests that drive
  the changed components, each file passed alone: chops-panel,
  chops-order, run-chop, sync-action, generate-text, dialog-dismiss,
  dialog-footer, settings-buttons, status-hook-dialog, focus-return,
  arena-model-field, arena-form-width, sidebar-reveal, worktree-order,
  repository-groups, menu-tooltips, tab-names, worktree-tags,
  workspace-actions, shortcut-keys, repository-header-look,
  terminal-bare-path, terminal-wrapped-path, tag-color-picker,
  review-gutter, diff-split, diff-colors, review-panel, review-helpers,
  files-panel, and text-editor (each `*-browser.test.ts`). Run four at a
  time beside other work, a few timed out at 20 seconds and passed alone.
- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun run check:fallow:quick`: "No issues found".
- `bunx --no-install fallow audit --base origin/main`: exit 0, "No
  introduced issues in 54 changed files".
- A function over a limit fails the audit: with a used
  src/shared/over-limit-demo.ts whose function has cyclomatic 21, the
  audit exited 1. Removed again. The same function in a test file alone
  does not fail the audit: Fallow only warns on test files there.
- No em dashes in the changed files.
- Not run: the desktop app, `bun run dev:web` by hand, Windows, and macOS.

### The keyboard after a pick on the New worktree mode switch (issue 543)

Run on 2026-12-02, Linux x64 with Bun 1.4.5 and headless Chrome 151,
against the mock engine only.

- Before the change, a temporary headless Chrome script found that a click
  on a mode already ended with the keyboard in that mode's first field in
  Chrome, through the fields' `autoFocus`. The arrow keys did too, so the
  keyboard left the switch after one arrow. The click bug was reported from
  the desktop window, which is WebKitGTK; the cause there was not seen.
- `tests/mode-switch-focus-browser.test.ts`, run before the change: the
  click tests passed, and the arrow-key test failed with the keyboard in the
  branch field. After the change, all six pass: a click on Existing branch,
  Arena (Beta), and New branch each puts the keyboard in Branch, the arena's
  Name, or Name, and typing fills that field; ArrowRight and ArrowLeft change
  the mode four times and keep the keyboard on the checked radio, and typing
  then fills nothing; "Back to the form" after a run that stopped before
  setup puts the keyboard back in Name. With the frame's "Back to the form"
  refocus turned off, that test failed. A review found that the first rule
  for that refocus, a mode's worktree going from known to unknown, also
  fired in Existing branch, which forgets the worktree it kept on any edit:
  an arrow in Workflow after a run that kept its worktree moved the keyboard
  to Branch. The rule now asks whether the same mode stopped showing an
  outcome (`outcome`, set only by New branch), and a sixth test arrows
  through Workflow there with the keyboard staying on it.
- `bun run test tests/mode-switch-focus-browser.test.ts
  tests/new-worktree-dialog.test.tsx tests/agent-sign-in.test.tsx
  tests/arenas-view.test.tsx tests/check-out-pull-request.test.tsx
  tests/dialogs-parts.test.tsx tests/existing-branch-form-parts.test.ts
  tests/feedback.test.tsx tests/new-worktree-agent.test.tsx
  tests/new-worktree-workflow.test.tsx tests/open-dialog.test.tsx
  tests/operation-dialog-parts.test.ts tests/start-work.test.tsx
  tests/dialog-footer-browser.test.ts tests/focus-return-browser.test.ts
  tests/arena-model-field-browser.test.ts tests/arena-form-width-browser.test.ts
  tests/dialog-dismiss-browser.test.ts tests/worktree-tags-browser.test.ts`:
  373 passed, 0 failed. New unit tests cover `pickedBy` (a press count of
  one or more is the pointer; none, or no count, is the keys),
  `focusFirstTextField` (past buttons and selects; nothing moves with no
  text field), and `formShownAgain`.
- `bun run typecheck`: no errors.
- `bun run check:fallow`: no issues. `bunx --no-install fallow audit --base
  origin/main`: exit 0, after the branch notes under BranchField moved into
  `BranchNote`, as touching BranchField put its cognitive complexity (16,
  as on main) in the audit.
- No em dashes in the changed files.
- Not run: the desktop window (WebKitGTK), where the click bug was seen, so
  that fix is not confirmed there; Windows; and macOS.

### A click on the New worktree mode switch in WebKit (issue 577)

Run on 2026-12-02, Linux x64 with Bun 1.4.5, headless Chrome, and
Playwright's WebKit build (WPE MiniBrowser, the same engine as the desktop
window's WebKitGTK but not that window), against the mock engine only.

- A plain page with the switch's markup, a label holding an absolute,
  transparent radio and its text: a mouse click in WebKit hit the label's
  `SPAN` with `detail` 1, and the label then sent the radio a click with
  `detail` 0. Chrome hit the radio itself with `detail` 1. So `pickedBy`
  read WebKit's click as the keys, and no field took the keyboard.
- The sidebar test page in Playwright's WebKit, a real mouse click on
  Existing branch and then New branch: before the change the keyboard stayed
  on the radio both times; after it, in the branch field, then in Name.
- `tests/mode-switch-focus-browser.test.ts` gained a test that sends a
  pointer press and then the label's own click, which reaches the radio with
  `detail` 0 as in WebKit. It failed before the change and passes after, and
  the arrow-key test still keeps the keyboard on the switch. A unit test
  covers `pickedBy` with a press.
- `bun run test` on the files issue 543 ran: 377 passed, 0 failed.
- `bun run typecheck`: no errors. `bun run check:fallow`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0.
- No em dashes in the changed files.
- Not run: the desktop window itself, Windows, and macOS.

## Reviewer suggestions from everyone who can review (issue 400)

Run on Linux x64 with Bun 1.4.5 and the installed Timber 0.3.0:

- `bun run typecheck` and `bun run typecheck:desktop`: both exited 0.
- `bun run test`, after rebasing onto main at 6d48072, on the 26 test files of the changed code and the files
  that import a changed module: tests/reviewers.test.ts,
  tests/reviewer-suggestions.test.tsx, tests/reviewers-field-browser.test.ts,
  tests/pull-request-create.test.tsx, tests/pull-request-tab.test.tsx,
  tests/issues.test.ts, tests/issues-parse.test.ts, tests/issue-reads.test.ts,
  tests/pull-requests.test.ts, tests/timber-pr-parse.test.ts,
  tests/store.test.ts, tests/open-dialog.test.tsx,
  tests/workflows-parse.test.ts, tests/timber.test.ts,
  tests/timber-version.test.ts, tests/timber-pin.test.ts,
  tests/timber-release.test.ts, tests/worktree-pr.test.ts,
  tests/issue-board.test.tsx, tests/mock-issue-lists.test.ts,
  tests/generate-pull-request-parts.test.ts,
  tests/generate-text-browser.test.ts, and, for main's changes to
  BranchField and the store, tests/file-viewer-module.test.ts,
  tests/mode-switch-focus-browser.test.ts, and
  tests/new-worktree-dialog.test.tsx, and the file that tests
  `suggestionKeyAction`: 517 passed, 0 failed. Before the
  change, the four pull request files then present passed 100 of 100.
- With the installed Timber 0.3.0, tests/reviewers.test.ts ran
  `timber __app-reviewers` on a real temporary repository with a github.com
  remote, a CODEOWNERS file, and a saved base, with no login and GitHub out
  of reach: code owners listed from local Git, collaborators and teams
  incomplete; and with a gitlab.com remote: `not-supported`. In both, no
  file or ref changed. Its recorded fixtures came from the same Timber.
- tests/reviewers-field-browser.test.ts in headless Chrome: nothing shows
  before a character is typed; Arrow and Enter, and a click, pick on
  GitHub; on Bitbucket a name with a space ("Priya Nat") matches, a pick
  shows the display name as a chip while the command passes the account
  ID, and Backspace and the chip's button put it away.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues in 40 changed files.
- `bun run check:fallow`: dead code "No issues found". Its health part
  scores CRAP from the measured coverage CI gives it
  (`--coverage coverage/coverage-final.json`); without the whole suite's
  coverage it falls back to estimates and lists 201 functions, so it was
  left to CI. The first CI run failed it on two key handlers only the
  browser tests reach; they were folded into main's `suggestionKeyAction`
  and the pure, unit-tested `removesLastChip`.
- No em dashes in the changed files.
- Not run: the desktop app, a real GitHub or Bitbucket login (a found list
  is tested from records written by hand in the contract's form), Windows,
  and macOS.

## Clean up merged: choose which worktrees to remove (issue 532)

Run on Linux x64 with Bun 1.4.5:

- `bun run typecheck`: exited 0.
- `bun run test tests/clean-up-merged.test.tsx tests/dialogs-parts.test.tsx
  tests/clean-up-merged-browser.test.ts tests/settings-buttons-browser.test.ts`:
  70 passed, 0 failed. Before the change, tests/clean-up-merged.test.tsx and
  tests/dialogs-parts.test.tsx passed 31 of 31.
- Over the mock engine: every Ready row starts ticked; an untick survives
  Preview again; Select none leaves Remove nothing to do, also for rows
  that turn Ready after it; with two of three Ready rows unticked, Remove
  removes only the ticked one, and the others stay listed with their
  sessions. The dialog's commands, sessions total, and Remove count only
  ticked rows.
- tests/clean-up-merged-browser.test.ts in headless Chrome at 480 pixels
  wide: real clicks on Select none, Select all, and two row boxes; Remove
  reads "Remove 1 worktree", the command shown is that one `apply`, Select
  none keeps the keyboard, the dialog does not scroll sideways, and after
  Remove only feat/coupons left the list.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in 8 changed files.
- No em dashes in the changed files.
- Not run: the desktop app, Windows, and macOS.

## Cut CI time: split the slowest browser test, five shards, CI timings (issue 580)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/settings-buttons-browser.test.ts
  tests/settings-buttons-dark-browser.test.ts
  tests/settings-buttons-light-browser.test.ts tests/button-look.test.ts`:
  36 passed, 0 failed, the same 32 Settings button tests as before the
  split. Alone, the three files took 5.6, 13.8, and 15.5 seconds; the one
  file before took 29.6.
- `bun run test tests/timings.test.ts tests/release-workflow.test.ts`: 17
  passed. Before tests/timings.json was refreshed, tests/timings.test.ts
  failed, listing the 164 test files it had no duration for.
- `bun run typecheck`: exited 0. `bun run check:fallow:quick`: no issues
  found. `bunx --no-install fallow audit --base origin/main`: exit 0.
- CI on pull request 583, from the run's start to `check`: run 47027192099
  (five shards, old timings) took 143 seconds, with shards of 71 to 110
  seconds; run 47027637951 (refreshed timings) took 224 seconds, of which
  73 were one shard's `bun install`, with test steps of 57 to 99 seconds.
  Before the change, run 47023673532 (three shards) took 190 seconds, with
  shards of 125 to 155 seconds. The pull request's final run, 47028601608,
  took 159 seconds, with shards of 81 to 111 seconds.
- tests/timings.json is the average of those two runs' `timings-*`
  artifacts, which hold 488 files, one entry each.
- In CI the Settings files took 43, 40, and 28 seconds, against 75 for the
  one file before. Other browser files still take more than 40 seconds in
  CI (tests/text-editor-browser.test.ts, tests/changes-quiet-browser.test.ts,
  tests/phone-page-browser.test.ts, tests/chops-panel-browser.test.ts, and
  six more), and a file's duration moves by up to half between runs, so the
  shards are not yet within 15 seconds of each other.
- No em dashes in the changed files.
- Not run: the whole suite locally (CI ran it), Windows beyond CI's job, and
  macOS.

## Open issues, mine or unassigned, preloaded for New branch's Name (issue 576)

Run on 2026-12-02, Linux x64 with Bun 1.4.5 and the installed Timber 0.3.0.

- Timings, from a keystroke to its list. With the mock engine, timed by a
  throwaway Bun script driving `createIssueSuggestions` through the store
  with real timers, nine keystrokes each of "look", "header", and "show":
  before (search only, as on main), median 250.5 ms, max 252.1 ms, which is
  the 250 ms pause plus a mock search that answers at once; after (the
  preloaded issues match), median 0.16 ms, max 0.28 ms, with no search.
- With real Timber in this repository (GitHub, no sprint set up), before:
  `timber __app-issues search --tracker github --limit 10 -- <text>` took
  1467, 1014, 1621, 925, and 1488 ms for `576`, `sugg`, `worktree`,
  `zzzqqq`, and `4`, so a list showed about 1.2 to 1.9 s after the
  keystroke (the pause plus the search). After: the three reads at the
  dialog's opening, `open --tracker github --limit 50`, `assigned --tracker
  github --limit 50`, and `sprint --tracker github --assigned`, run at the
  same time, took 1548 ms together (`open` alone 1610 ms, `assigned`
  1071 ms; `sprint --assigned` failed with not-configured in 132 ms).
  `open` listed 33 issues, not cut off: 2 mine, 19 someone else's, the
  rest unassigned, so 14 are suggested. Filtering them for those five texts
  took a median of 0.025 ms (max 0.056 ms) in the same script, on the
  recorded `open` answer: `576` (1 match), `worktree` (4), and `4` (3)
  show in the next frame with no search; `sugg` and `zzzqqq` match
  nothing and still search, as before. The desktop window itself was not
  timed.
- Reading ahead (asked for after a first try, which still waited for those
  reads when New opened): the store reads the selected repository's
  trackers and three lists a second after the selection settles, and New
  branch opens with them. With real Timber, opening New before waited for
  the trackers read and then about 1.5 s of list reads before anything
  listed; with the lists read ahead, the list is there in the same call
  that opens the form, with no read waited for, and the three reads run
  again behind it. In the mock engine, whose reads answer at once, opening
  to a listed issue took a median of 0.77 ms (max 5.04 ms) when read at
  opening and 0.46 ms (max 0.75 ms) when read ahead, over nine opens each,
  timed by a throwaway Bun script.
- `bun run test tests/app-shell.test.tsx tests/app.test.tsx tests/clean-up-merged.test.tsx tests/dialog-dismiss-browser.test.ts tests/issue-board.test.tsx tests/issue-link.test.tsx tests/issue-lists-parse.test.ts tests/issue-lists.test.ts tests/issues-board-parts.test.ts tests/issue-search-parse.test.ts tests/issue-search.test.ts tests/issues.test.ts tests/issue-suggestion-cache.test.ts tests/issue-suggestions-parts.test.ts tests/issue-suggestions.test.ts tests/mock.test.ts tests/mode-switch-focus-browser.test.ts tests/new-worktree-agent.test.tsx tests/new-worktree-dialog.test.tsx tests/new-worktree-suggestions.test.tsx tests/new-worktree-tracker.test.tsx tests/new-worktree-workflow.test.tsx tests/phone-demo-engine.test.ts tests/phone-mock.test.ts tests/saved-filter-board.test.tsx tests/shared-issue-search-split.test.ts tests/start-work.test.tsx tests/store-state.test.ts tests/store.test.ts`: 689 passed, 0 failed across 29 files.
- `tests/issue-suggestions.test.ts` covers, on a test clock: the three
  reads started together once per tracker, the empty-Name list and its
  order (my sprint, mine, the rest, once each, someone else's left out,
  unknown kept), lists answering at different times keeping the
  highlighted issue and a list closed with Escape, the reading note held
  until `open` and `assigned` answered, failed reads with typing still searching,
  reads that never answer, a sprint read that never answers holding no
  note back, the caption for a capped and an unread `open`,
  a preload hit with no search, someone else's issue left out of the lists
  and the search, a miss falling back to search, a capped `open` searching
  with the search's issues merged under the local matches, a failed search
  keeping the local matches, a read that settles a waiting search dropping
  it, matches that come once Name lost the keyboard staying closed, a read
  for text no longer in the field, and a tracker switch. Two cases main
  got wrong are fixed and tested: a sign-in needed for an earlier text now
  shows for the text in the field, whether its search waited or was
  queued, instead of "searching" with no line forever; and the same text
  again, such as with a space after it, keeps its waiting search instead
  of cancelling it.
- `tests/issue-suggestion-cache.test.ts` covers the store's read ahead:
  a prefetch reads the trackers, then the default tracker's three lists,
  and keeps them; nothing younger than five minutes is read again; no
  default tracker or unreadable trackers read no list; an offline read
  answers with the kept list; a list not set up is kept; a newer answer
  replaces the kept one; two reads of a list at once share one run; a
  failed trackers read answers with the kept trackers; a failed read is
  tried again only after five minutes; an older trackers read answering
  last is not kept; forgetting drops what was kept, and a read begun
  before keeps nothing and is not shared.
  `tests/issue-suggestions.test.ts` also covers lists read before showing at
  once and the reads updating them without moving the highlight, and a
  read that takes away a kept match, or cuts the list off, leaving typed
  text to the search.
- `tests/new-worktree-suggestions.test.tsx` over the mock engine: opening
  reads `open`, `assigned`, and `my-sprint` once each and lists #41 first
  without jo-park's #44 or the closed #7; a pick creates `github:41`;
  "look" lists #41 with no search; a miss searches and leaves out an
  issue of someone else's in the answer; Jira's lists are read once when
  picked; a Timber without `--assigned` keeps every open issue; no sprint
  set up is no note; nothing open, offline, and a Timber without the
  command each show a note and still create a typed name. With the store on a
  test clock, nothing is read until the selection settles for a second,
  then the three lists are, and New branch lists #41, #46, #45, and #42 in
  the call that opens it. A stopped store reads nothing ahead.
- `bun run typecheck`: exited 0. `bun run check:fallow:quick`: no
  issues. `bunx --no-install fallow audit --base origin/main`: exit 0, "No
  introduced issues in 19 changed files", no function worse than on main. No em dashes in the changed files.
- Not run: the desktop window by hand, Jira and Linear against a real
  tracker, Windows, and macOS. The rest of the suite was left to CI.

## Mark worktrees not created with Timber, and set them up (issue 324)

Run on 2026-12-03, Linux x64 with Bun 1.4.5 and the installed Timber 0.3.0.

- By hand, in a throwaway repository: after `git worktree add -b hand
  ../hand` and `timber new --base refs/heads/main -- made`, `timber ls
  --json` listed the primary checkout and `hand` with base `{"kind":
  "unassigned"}` and `made` with `{"kind": "assigned", "ref":
  "refs/heads/main"}`. After `timber base --set refs/heads/main --
  <hand>`, `hand` listed as assigned and had a `timber/base.json` beside
  `made`'s.
- `tests/adopt-worktree-timber.test.ts` repeats that through the app's
  repository list on the installed Timber: only the `git worktree add`
  worktree is marked, and saving its base removes the mark at the next
  listing while its files and the refs stay as they were.
- `tests/adopt-worktree.test.tsx` covers the marking rule, the flag
  (first among the flags, its tooltip and description, its markup), the
  menu entry and its separator, the palette entry, issue text to
  selector, the commands shown, and `runAdoption` on the mock engine:
  success with the flag gone, a refused base that links nothing, an issue
  Timber cannot find and a second issue Timber refuses (both after the base
  was saved), setup started with no agent, and the dialog's markup for each.
  The mock's hand-made worktree is `feat/rate-limit-headers` in
  `api-server`.
- `tests/branch-status.test.ts` makes its worktrees with `git worktree
  add`, so they are now flagged; its marker lists leave that flag out.
  `tests/format.test.ts` lists the new marker among the browser build's.
- `bun run test` on the 44 files in the PR description (the new ones, the
  tests of every changed module, and five headless Chrome tests that show
  the mock's rows): 869 passed, 0 failed. `bun run test
  tests/timings.test.ts`: 2 passed, with the two new files' durations added
  to tests/timings.json.
- `bun run typecheck`: passed. `bun run check:fallow:quick`: passed.
  `bunx --no-install fallow audit --base origin/main`: passed, with one
  warning: `worktreeDialog` in Dialogs.tsx has one more case. `bun run
  check:fallow` without CI's coverage file fails on health with 200
  findings, as main does.
- GitHub, real: in a throwaway clone of this repository, on a worktree
  from `git worktree add`, the dialog's two commands, `timber base --set
  origin/main -- <path>` and `timber open --issue github:324 --no-setup
  --result-file <file> --no-editor --no-agent -- <path>`, saved the base
  and printed "Linked github:324" and "Opened existing worktree"; `timber
  ls --json` then listed the worktree as assigned and linked to
  github:324.
- Not tested: Jira and Linear, which are not set up on this machine. Their
  selectors (`jira:ENG-12`, `linear:ENG-12`) go through the same `timber
  open --issue` and are covered only by the pure tests. Not checked in the
  desktop window.

## Build the browser tests' pages once per run, not once per file (issue 581)

Run on 2026-12-03, Linux x64, Bun 1.4.5, Google Chrome, 18 cores:

- Startup of one browser test file, measured with a throwaway script over
  `openSidebarPage` (server up, browser up, first load ready), then one
  `reload()`. Before, with a Vite dev server per file: 3.3 seconds alone
  (6.4 with no Vite cache), and 7.8 to 9.1 seconds each with four at once;
  a reload took 1.1 seconds alone and about 2.2 with four. After, with the
  pages built: the build took 2.0 seconds once (29 milliseconds to find it
  built), opening took 1.3 seconds alone and 1.9 to 2.4 each with four at
  once, and a reload 0.37 alone and 0.7 to 0.9 with four.
- `bun test --parallel=4 --timeout=30000 tests/*-browser.test.ts` with
  `--update-timings` into a copy of tests/timings.json: before, 407 passed,
  0 failed, 208.7 seconds, the 60 files' durations adding up to 830 seconds.
  After, twice: 407 passed, 0 failed, 122.9 and 123.5 seconds, adding up to
  488 and 490 seconds.
- The first run after the change failed two tests in
  `tests/chops-panel-browser.test.ts`. Run from the chops panel gave the
  keyboard to the new terminal (the panel shares `runChopIn` with the
  palette, which asks for the terminal since the focus-return change), and
  the test passed before only because the dev server loaded xterm.js after
  its check. The panel now passes `keepKeyboard`. "New chop ... the keyboard
  goes to its Run" failed in about half the runs of the whole file, never
  alone; it passed in every run after that change.
- `bun run test tests/chops-panel.test.tsx tests/run-chop.test.tsx
  tests/command-palette.test.tsx`: 84 passed, 0 failed. The new panel test
  failed four times in four without `keepKeyboard`.
- `bun run test tests/test-pages.test.ts`: 7 passed, 0 failed: the
  stylesheets a page links, and the build lock taken, waited for, let go
  only by its owner, and taken over when its process is gone or it is two
  minutes old.
- With the build removed, `bun test --parallel=4 --timeout=30000` on every
  browser file plus tests/test-pages.test.ts, tests/chops-panel.test.tsx,
  tests/run-chop.test.tsx, tests/command-palette.test.tsx, and
  tests/timings.test.ts: 500 passed, 0 failed, 124.8 seconds, and one build
  folder made.
- With no Chrome on the PATH, `tests/chops-panel-browser.test.ts` skipped
  all 21 tests.
- `bun run typecheck`: exited 0. `bun run check:fallow:quick`: no issues
  found. `bunx --no-install fallow audit --base origin/main`: exit 0.
- CI on pull request 586, run 47171843391: every job passed after shard 5
  was run again once. Its first try failed three files whose Chrome had
  not started within 20 seconds of being launched, all three at once on a
  fresh runner; the second try passed. Shard test steps took 51 to 68
  seconds, 295 in all, against 70 to 105, 412 in all, in main's run
  47159967305. By the shards' `--timings`, the browser files took 838
  seconds against main's 1188, and every file 1087 against 1475.
- tests/timings.json is that run's `timings-*` artifacts, joined as
  CONTRIBUTING.md says: 492 files.
- No em dashes in the changed files.
- Not run: the whole suite locally (CI runs it), Windows beyond CI's job,
  and macOS.

## Watch and type in terminals on the phone (issue 450)

Run on Linux x64 (Fedora 44) with Bun 1.4.2 and headless Chrome:

- `bun run typecheck`: no errors.
- `bun run check:fallow`: no issues.
- `bun test --timeout=60000 tests/phone-bridge.test.ts tests/terminals.test.ts
  tests/phone-socket-engine.test.ts tests/phone-handlers.test.ts
  tests/phone-demo-engine.test.ts tests/phone-terminal-keys.test.ts
  tests/phone-terminal-feed.test.ts tests/phone-format.test.ts
  tests/phone-appearance.test.ts tests/phone-terminal-browser.test.ts
  tests/phone-page-browser.test.ts tests/phone-live-browser.test.ts
  tests/mock-terminals.test.ts tests/phone-mock.test.ts`, with
  `--coverage --coverage-reporter=lcov`: 365 tests passed, 0 failed.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`, with the coverage of that run: no finding in
  code this change added. It still lists `workflowOf` and `hookLine` in
  `src/bun/terminals.ts` and `porcelainPairs` in
  `tests/phone-page-browser.test.ts`, which this change did not touch, scored
  from only the tests run here, and the duplicate Welcome and Confirm blocks
  in `src/phone/styles.css` from before.
- What the tests show, by the issue's criteria:
  - The phone opens an agent session on its scrollback and then its live
    output, in headless Chrome at a phone's size, over the real bridge and
    the real terminal sessions with a stand-in pseudo terminal
    (`tests/phone-terminal-browser.test.ts`).
  - Each key of the key row, Ctrl and a letter, the field's Enter, an empty
    Enter, and Stop send the bytes the issue gives, and the arrows change once
    the program asks for application cursor keys
    (`tests/phone-terminal-keys.test.ts`, and in the page).
  - With the window never acknowledging, the sessions' tap carries more than
    1 MiB, in order, while the window gets no more than its limit and no
    reset until it acknowledges (`tests/terminals.test.ts`), and the bridge
    passes more than 1 MiB to a subscribed phone (`tests/phone-bridge.test.ts`).
  - Only the window's acknowledgement brings the window its fresh start: the
    tap never counts as drawn (`tests/terminals.test.ts`).
  - A phone that falls behind gets no parts, then one snapshot marked reset
    that holds everything, with no plain part in between; a reset or a
    reconnect draws one clean copy with nothing repeated
    (`tests/phone-bridge.test.ts`, `tests/phone-terminal-feed.test.ts`, and a
    reconnect in the page).
  - `resizeTerminal` is refused from a phone, and the stand-in pseudo
    terminal is never resized while the phone opens and types.
  - Typing in clear on a socket that never paired closes it with 4426, and on
    a paired socket with 4400; neither types anything. Subscriptions end when
    the socket closes and when the session closes.
  - An ended session says how it ended and turns the keys, the field, and
    Stop off; one closed on the desktop sends the phone back to the worktree
    with a note.
- After the rebase onto main (5c41505): `bun run typecheck` no errors;
  `bun run check:fallow` finds no dead code, and its health step, scored
  from only these tests' coverage, is left to CI; the audit above exits 0;
  every test file that imports a changed module, with
  `tests/text-editor-browser.test.ts`, 42 files: 771 passed, 0 failed, 15
  skipped. `tests/phone-protocol.test.ts` now expects the allowlist's new
  methods, and the closed-session note in
  `tests/phone-terminal-browser.test.ts` is waited for, since it comes a
  render after the worktree shows.
- `tests/timings.json` gains the three new files, each run alone with
  `bun test --timeout=30000 --timings tests/timings.json --update-timings
  <file>`; `bun test tests/timings.test.ts`: 2 passed.
- Not run: the full suite (CI runs it), the desktop build, and a real iPhone
  or Android phone. The field's Ctrl handling with an Android keyboard's
  composition, and the field staying above a real phone's keyboard, are not
  checked on a real phone.

## Sleeping chips' agent marks on the sidebar row (issue 554)

Run on Linux x64 with Bun 1.4.5, after the rebase onto main:

- `bun run test tests/sleeping-row-marks.test.tsx tests/agent-marks-browser.test.ts
  tests/agent-status.test.tsx tests/worktree-row.test.tsx
  tests/worktree-row-parts.test.tsx tests/row-agents-fit.test.tsx
  tests/saved-chips.test.ts tests/session-restore.test.tsx
  tests/sleeping-chip-window.test.tsx tests/sleep-window.test.tsx
  tests/session-sleep.test.ts tests/palette.test.ts
  tests/command-palette.test.tsx tests/command-palette-parts.test.ts
  tests/agent-worktree-rows.test.tsx tests/sidebar-parts.test.ts
  tests/timings.test.ts`: 269 passed, 0 failed. tests/sleeping-row-marks.test.tsx covers the
  not-started mark and its words, letters for an agent with no icon, its
  place among running marks and going first behind "+N", and, over the
  mock engine after a restart, a mark per saved agent in saved order with
  no session opened, none for the saved shell, the row and palette words,
  Start on Codex, the second mark, turning it into the running mark in
  the same place with Claude Code's still first, nothing running for the
  quit warning to count, and
  closing a sleeping chip or removing its worktree removing its marks. In headless Chrome,
  tests/agent-marks-browser.test.ts puts Claude Code to sleep and checks
  the mark is dotted, not in the state color, titled "Claude Code: not
  started", and at the same place and size as its running mark, before and
  after Start.
- `bun run typecheck`: no errors.
- `bun run check:fallow`: fails on health in src/bun/repository-list.ts,
  as it does on main; this change does not touch it. `bunx --no-install
  fallow audit --base origin/main`: no introduced issues in 14 changed
  files.
- `tests/timings.json` gains tests/sleeping-row-marks.test.tsx, measured
  alone with `bun test --timeout=30000 --timings tests/timings.json
  --update-timings`.
- `bun run dev:web` (Vite on another port), in Chromium through Playwright:
  saved sessions for feat/github-issue-lookup (a shell, Claude Code, Codex)
  written to the mock's localStorage, then a reload. The row showed two
  dotted moon marks with the Claude Code and Codex icons, titled "Claude
  Code: not started" and "Codex: not started", and no chip had started.
  Clicking the row started the shown Claude Code chip: its mark became
  "Claude Code: Running" at the same left, top, and width (29, 321, 32),
  and Codex stayed not started.
- No em dashes in the added lines.
- Not run: the desktop window by hand, Windows, and macOS.

## A typed agent's mark on its Terminal chip (issue 512)

Run on Linux x64 with Bun 1.4.2:

- `bun run test ./tests/typed-watch.test.ts ./tests/terminal-format.test.ts
  ./tests/terminals.test.ts ./tests/typed-agent-chip.test.tsx
  ./tests/typed-agent.test.ts ./tests/foreground.test.ts
  ./tests/mock-terminals.test.ts ./tests/agent-status.test.tsx
  ./tests/terminal-panel-parts.test.ts ./tests/terminal-store.test.tsx`: 280
  passed, 0 failed (the same files without terminal-store: 263 passed, 0
  failed). They cover the watch marking once per change, clearing
  when the agent leaves, forgetting a gone session, and matching an agent
  row by its executable; the chip's mark, tooltip, and accessible name for a
  typed agent, a renamed chip, and an ended one; `markTyped` announcing a
  change once, ignoring agent sessions, and exit dropping the mark; and the
  mock engine in the window: typing `claude` brings the agent's mark and
  keeps the name, `exit` brings `>_` back.
- The watch against a real shell: `bash --norc -i` in a pseudo terminal
  from Python's `pty.fork`, with a script named `claude` (`sleep 3`) first
  on its PATH, watched by `createTypedWatch` with the real `readForeground`
  every 500 ms. Typed `claude` at second 26; the chip was marked
  `{"program":"claude","executable":"claude"}` at 26.984 and cleared to
  null at 30.002, when the script ended.
- `bun run typecheck`: no errors.
- `bun run check:fallow`: no issues.
- No em dashes in the added lines.
- Not run: the desktop window by hand with a real agent, Windows, and macOS.

### After review and the rebase onto main (issue 512)

Run on 2026-12-04, Linux x64 with Bun 1.4.5, after a review and the rebase
onto main. CI's audit had failed on the first push: `run` in the mock
engine and `check` in the watch were over the complexity limits. Each is
split: the mock engine's pretend agent into `typeToAgent` and `startTyped`,
the watch's check into `markOf`, `forget`, and `update`. From the review: the
comment in `src/bun/foreground.ts` says it now runs every 1.5 s as well as at
quit, the strip of `typed` when an agent chip turns into a shell is gone (an
agent chip never has one), and a test checks a renamed chip keeps its mark.

- `bun run coverage` (the whole suite): 7358 passed, 1 failed, the
  timings check, as `tests/timings.json` had no entry for the two new test
  files. Each was added with `--update-timings`, keeping only its own
  entry; `bun test tests/timings.test.ts`: 2 passed.
- `bun run test tests/terminals.test.ts tests/typed-watch.test.ts
  tests/typed-agent-chip.test.tsx tests/terminal-format.test.ts
  tests/session-layout.test.ts`: 233 passed, 0 failed.
- `bun run typecheck`: no errors.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`: no introduced issues. `bun run
  check:fallow --coverage coverage/coverage-final.json`: 0 above threshold.
- Not run: the desktop window by hand with a real agent, Windows, and macOS.

## Phone: stage, commit, pull and push (issue 454)

Run on Linux x64 with Bun 1.4.2:

- `bun run test tests/phone-commit-plan.test.ts tests/phone-protocol.test.ts
  tests/phone-write-params.test.ts tests/phone-bridge.test.ts
  tests/phone-handlers.test.ts tests/phone-socket-engine.test.ts
  tests/phone-writes.test.ts tests/phone-appearance.test.ts
  tests/phone-commit-browser.test.ts tests/phone-page-browser.test.ts
  tests/phone-live-browser.test.ts tests/phone-format.test.ts
  tests/phone-mock.test.ts tests/phone-demo-engine.test.ts
  tests/phone-changes-params.test.ts tests/sync-actions.test.ts
  tests/store.test.ts`: 300 passed, 0 failed, 17 files.
- tests/phone-writes.test.ts (9 passed, none skipped) runs the phone's
  requests, built by src/phone/commit-plan.ts and read by the bridge's
  params, through `phoneHandlers` over the real `createFileChanges` and
  `createSyncActions` on temporary repositories with a bare remote and the
  real timber: stage two files, unstage one, and commit gives the same
  result, tree, and files as the desktop's calls on a twin repository; a
  `pre-commit` hook that exits 1 answers `failed` with its text, HEAD does
  not move, and the file stays staged; pull of a behind branch, a diverged
  pull refused, push of an ahead branch, and publish of an unpublished
  branch each match the desktop; refused writes leave refs and status as
  they were. The plan's commands equal the desktop's shown text.
- tests/phone-commit-plan.test.ts covers each `commitBlocker` reason (a
  merge or rebase in progress, a detached HEAD, nothing staged, an empty
  message) turning Commit off with its text, and tests/phone-commit-browser.test.ts
  drives the Commit screen and the Push and Publish sheets in the demo in
  headless Chrome at 390x844.
- `bun run typecheck`, `bun run typecheck:desktop`, and `bun run
  build:phone`: each exit 0. `bun run check:fallow`: no issues.
- No em dashes in the changed files.
- Not run: the phone page against a real desktop with a real phone, the
  demo's Pull button (no sample worktree is behind and changed), Windows,
  and macOS.

After a review of the pull request, and the rebase onto main with the phone
terminals of issue 450, on 2026-12-04, on Linux x64 with Bun 1.4.5:

- tests/phone-commit-plan.test.ts: a file staged in part whose Unstaged box
  is turned on gets `git add` only, with no unstage after it; a request too
  large for one message, or a message too long, turns Commit off with
  `TOO_LARGE`; `runCommit` stages, unstages, then commits and stops at the
  first step that does not work or throws; `runSync` tells a thrown error as
  a failure. tests/phone-socket-engine.test.ts: a write sent and not
  answered, by its time running out or by `close()`, fails with
  `writeUnknown`, and one asked while not connected says "Not connected to
  Timber." tests/phone-commit-screens.test.tsx renders the Commit screen,
  its files and footer, the Changes tab, and the worktree with
  `renderToStaticMarkup`, so Bun's coverage measures them.
- `bun run coverage`: 7442 passed, 21 skipped, 0 failed, 503 files.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run build:web`,
  and `bun run check:attribution`: each exit 0.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`: no introduced issues. `bun run
  check:fallow --coverage coverage/coverage-final.json`: no issues.

Run for working agents in the title bar (issue 561), on 2026-12-04, Linux x64
with Bun 1.4.5, against the mock engine and the main process's terminal
sessions:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit
  --base origin/main`: exit 0, no introduced issues.
- `bun run test` with tests/working-agents.test.tsx,
  tests/working-agents-browser.test.ts, tests/terminals.test.ts,
  tests/waiting.test.tsx, tests/palette.test.ts, tests/palette-split.test.ts,
  tests/shortcuts.test.ts, tests/shortcuts-section.test.tsx,
  tests/preferences.test.ts, tests/workspace-keys.test.ts,
  tests/workspace-keys-browser.test.ts, tests/sidebar-reveal.test.tsx,
  tests/sidebar-reveal-browser.test.ts, tests/mock-terminals.test.ts,
  tests/terminal-store.test.tsx, tests/store.test.ts, tests/timings.test.ts,
  every other test file that imports a changed module, and main's
  tests/typed-agent-chip.test.tsx, tests/typed-watch.test.ts,
  tests/terminal-format.test.ts, tests/sleep-window.test.tsx,
  tests/sleeping-chip-window.test.tsx, and tests/sleeping-row-marks.test.tsx,
  after the rebase onto main (7e23454), 42 files: 934 passed, 0 failed.
  - `tests/working-agents.test.tsx`: `withWorkingSince` stamps, keeps, drops,
    and stamps again; the order by time, ties in start order, and plain
    terminals, exited sessions, and agents that need you, are done, or have a
    task that needs you left out; the words and times; the default key is
    free; on the mock engine with agents in timber and api-server, the
    shortcut's order, wrap, and nothing with none or behind a dialog, a
    session leaving for Needs you and joining at the end when it works
    again, the title bar's words and ARIA, and the palette's entries; the
    browser build's sample agents (three working in two repositories, one
    that needs you, one done), their absence from the save at quit, and
    that each can still be put to sleep.
  - `tests/terminals.test.ts`: the main process's changes carry
    `workingSince` on its clock, keep it while working, and drop it when
    the session needs you.
  - `tests/working-agents-browser.test.ts` (headless Chrome): the menu lists
    only the working agents, longest first, with focus on the first entry;
    the arrows wrap, Down on the button opens it, Home and End jump; Escape
    closes it and focuses the button; a press outside closes it; an agent
    that stops while its entry is focused hands the keyboard to the first
    entry; Ctrl+Shift+M with the menu open shows the agent and closes the
    menu; Enter reveals the agent and scrolls its sidebar row into sight;
    Ctrl+Shift+M goes through both agents and wraps, never to the one that
    needs you. The last two cases and the sleep case were each seen to fail
    with their fix taken out.
- `bun run dev:web` in headless Chrome: the title bar shows "1 needs you",
  "1 done", and "3 working" at start.
- Not run: the full suite (CI runs it), the desktop window, Windows, and
  macOS.

## Hidden terminals draw nothing (issue 604)

Run on 2026-12-04, Linux x64 with Bun 1.4.5:

- `bun run test tests/terminal-parse.test.ts tests/terminal-store.test.tsx
  tests/terminals.test.ts tests/mock-terminals.test.ts
  tests/phone-terminal-feed.test.ts tests/phone-handlers.test.ts
  tests/phone-protocol.test.ts tests/phone-socket-engine.test.ts
  tests/phone-bridge.test.ts tests/phone-demo-engine.test.ts
  tests/terminal-appearance.test.tsx tests/phone-terminal-browser.test.ts`:
  365 passed, 0 failed (after the rebase onto main). They cover a
  drawn terminal hearing its session only once it shows; off screen, parts
  kept and said drawn at once, then drawn in one part when it shows, and the
  terminal fitted only after that; a part that starts afresh replacing what
  was kept; past the limit, the watch stopped and a fresh one on the next
  show; a watch stopped and started again getting one part, starting afresh,
  with what was printed meanwhile; and a real xterm (`@xterm/xterm` runs in
  Bun without a page) answering `CSI 6n` when not muted, and none of `CSI
  6n`, `CSI c`, `CSI > c`, `CSI ? 6n`, `CSI ? 2004 $ p`, `OSC 11 ; ?`, or
  `DCS $ q` while muted, with the text around them still drawn, and a color
  set never muted. After a review: the draw writer on a real xterm leaves a
  replayed part unanswered while the live parts queued on either side of it
  are answered; the first read of a session is not muted; and the mode
  tracker puts back bracketed paste, the mouse, focus reports, the cursor,
  and the alternate screen the dropped text left, reads a sequence cut
  between parts whole, forgets them at `ESC c`, and a fresh xterm drawing a
  snapshot past the limit is in bracketed paste and on the alternate screen.
  After a second look: dropped text is read in the order printed, also when
  one part is longer than the limit; a sequence cut where the kept text
  starts is drawn whole; turning off any mouse tracking mode turns tracking
  off; and the session's first read, come while off screen, is not muted.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- No em dashes in the added lines.
- Not run: the desktop window by hand, CPU of bun and WebKit with several
  agents before and after, Windows, and macOS.

Run for stopping endless animations while the window is away (issue 606), on
2026-12-04, Linux x64 (Hyprland 0.57.2), Bun 1.4.5, WebKitGTK 2.54 (API 4.1):

- First, in the installed app with two agents working: its WebKitWebProcess
  used about 8% of a core over 30 s, 3% of it on the threaded compositor.
  Focus was not tracked during that sample, and Claude Code's spinner was
  redrawing a terminal. Turning off `org.gnome.desktop.interface
  enable-animations` changed nothing, and screenshots showed the rings still
  turning: the running app does not take that setting, so it was set back
  and the cost was measured apart.
- A WebKitGTK 2.54 window loading `src/mainview/styles.css`, sampled for
  25 s per case from `/proc` per thread. Four working rings, a running bar,
  and a fetching arrow: 3.4% (compositor 2.5%). The same with GTK's
  `gtk-enable-animations` off in that process, where the page reports
  `prefers-reduced-motion: reduce`: 0.0%. One turning ring alone: 2.9%;
  four: 3.3%. Four rings pulsing their opacity in place of turning: 3.4%.
  Rings with `animation: none`: 0.2%; with `animation-play-state: paused`:
  0.1%. No rings: 0.0%.
- After the change, the rings, bar, and arrow under `data-away`: 0.0%.
- The real page with the mock engine (`vite --port 5180`) in a WebKitGTK
  2.54 window, with one working ring added, read every 2 s while Hyprland
  moved the focus to it, away, and back: in front, no `data-away` and
  `status-turn` running; away, `data-away` and no animation; back in front,
  turning again. No other animation ran on the page.
- `bun run test tests/endless-animations.test.ts tests/window-state.test.ts
  tests/changes-tab.test.tsx tests/timings.test.ts`: 51 passed.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: no issues.
- Not run: the desktop app built from this branch, by hand.

## Settings, Agents in labelled groups (issue 588)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/agent-row-pick.test.tsx tests/agent-sign-in.test.tsx
  tests/agents-section-parts.test.ts tests/agents.test.tsx
  tests/generate-store.test.tsx tests/plan-limits.test.tsx
  tests/repository-agents.test.tsx tests/restart-prompt.test.tsx
  tests/status-hooks-ui.test.tsx tests/button-look.test.ts
  tests/agent-sign-in-browser.test.ts tests/status-hook-dialog-browser.test.ts
  tests/settings-buttons-browser.test.ts
  tests/settings-buttons-dark-browser.test.ts
  tests/settings-buttons-light-browser.test.ts
  tests/dialog-dismiss-browser.test.ts tests/generate-text-browser.test.ts
  tests/settings-group.test.tsx tests/timings.test.ts
  tests/agent-worktree-rows.test.tsx tests/agent-worktrees-store.test.tsx`:
  276 passed, 0 failed, 21 files, browser tests included.
- tests/settings-group.test.tsx draws `SettingsGroup` (a group named by its
  heading and described by its line, none without one), `SettingsRows`, and
  `SettingsCard` with and without a status part. tests/agents.test.tsx
  checks the five groups in order, that a group with nothing to show is left
  out, the disclosure, Add buttons, and cards in that order, each card's
  fields apart from its status, a row's problem with its fields, the Cursor
  API key in the first Cursor card only, a Plan limits group only for a key
  no row runs, and "First found (Claude Code)". tests/agents-section-parts.test.ts covers
  `firstFoundLabel`.
- The section was looked at in headless Chrome over the mock engine at
  1300x2200 and 700x900 in Timber Dark.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- No em dashes in the changed files.
- Not run: the desktop window, light theme by eye, a screen reader, Windows,
  and macOS.

## Reading only the shells' stat files, and the status folder's poll (issue 605)

Run on 2026-12-04, Linux x64, Bun 1.4.5:

- `bun run test tests/foreground.test.ts tests/typed-watch.test.ts
  tests/status-files.test.ts tests/status-files-split.test.ts
  tests/terminals.test.ts tests/session-layout.test.ts
  tests/timings.test.ts`: 263 passed, 0 failed. They cover a new group read
  at once and at the next check (its programs not readable at first, then
  found); a group that stays read at checks 0, 1, 2, 4, 8, 16, 26, and 36; a
  program gone from it and one new in it not seen between reads; another
  group in front read at once; a shell at its prompt, or left out, forgotten; two
  shells with only the changed one read; and, through `createTypedWatch`
  over a fake `/proc`, a typed agent marked at the next check and cleared at
  the one after it ends, a mark kept while the group's programs are gone
  from `/proc` and the group stays, and an agent the shell's child becomes
  marked at the check after its group came in front. For the status folder:
  no poll while the watch works, polling when the watch cannot be set up or
  stops with an error, and a look 250 ms after a change the watch saw.
- Before the settle look, with only the watch, `bun test
  tests/status-files.test.ts -t "real session"` failed in 5 of 8 runs
  (OpenCode's plugin and Gemini CLI's events): with a debug line on each
  watch event, the last line OpenCode's plugin wrote had no event after the
  read before it. With the settle look: 0 of 12 runs failed, and
  `tests/status-files.test.ts` alone 5 times: 0 failed.
- A real shell: `bash --norc -i` in a pseudo terminal from Python's
  `pty.fork`, with scripts first on its PATH: `claude` (`sleep 6`), and
  `later` (`sleep 1`, then `claude`), watched by `createTypedWatch` with
  `createForegroundWatch` every 500 ms. Typed `claude` at 2.007 s: marked at
  2.029 s, cleared at 8.021 s. Typed `later` at 10.015 s: marked at 11.036 s,
  just after `claude` started inside its group, at the group's read 2
  checks after it came in front, and cleared at 17.034 s, when the shell
  was back at its prompt. Before the reads were spread out (a read at the
  next check, then every 10), the same run marked `later` at 15.540 s.
- The same watch under `strace -f -e trace=openat` for 6 s with `claude`
  typed at 2 s, on a machine with 781 processes: the other processes' stat
  files were opened 4 times each, in the passes over `/proc` at the check
  the group came in front and 1, 2, and 4 checks after, and the shell's 15
  times, once in each of the 11 checks and once in each pass. The other
  checks opened only the shell's stat.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- No em dashes in the added lines.
- Not run: the desktop app built from this branch, by hand, Windows, and
  macOS.

## Test runs leave nothing behind (issue 536)

Run on 2026-12-04, Linux x64 with Bun 1.4.5 and Chromium.

### What was left, and why

A full `bun run test` on main (`c80bde3`), with TMPDIR pointed at an empty
folder so that nothing else on the machine could add to it, passed (7395
passed, 0 failed) and left 190 entries in it:

- 94 `timber-app-browser-*` Chrome profiles, about one per browser the tests
  started. `close()` removed the profile, but straight after sending SIGTERM,
  and Chrome and its helpers (renderers, GPU, network) wrote to it again
  while they shut down. Waiting for the main process alone was not enough
  under load: a helper could still write after it ended.
- 95 `org.chromium.Chromium.*` folders, Chrome's own (its SingletonSocket),
  which Chrome made in the temporary folder and did not remove, even when it
  ended on SIGTERM.
- `timber-app-phone-secret.txt`, written by `tests/phone-bridge.test.ts`
  beside its page folder and never removed.

No other folder was left, and no process: the tests on temporary
repositories and the stand-ins remove their own. Further leaks that this run
could not show, and their causes:

- A test that failed before its own `close()` left its browser running for
  the rest of the run, and a page that failed to load left the browser and
  its page server.
- An interrupted run left processes that run in a session of their own,
  which no process group reaches: from `tests/terminals.test.ts`, a
  terminal's `sh -c 'trap "" HUP; sleep 301'`, and from
  `tests/agent-sign-in.test.tsx`, a hanging `claude auth status` stand-in
  with its `sleep 60`. Interrupting a run of the terminal and agent test
  files after 1, 2, 3, and 5 seconds left two to eight such processes each
  time. One `sleep 301` was still running from an earlier whole run that was
  interrupted.
- In `bun test --parallel` the workers are stopped without running any exit
  handler or signal handler (tried with a preload that logged them: none ran,
  for a normal end, SIGINT, SIGTERM, or SIGKILL of the coordinator; a
  `process.on("exit")` handler does not run even in `bun test` without
  `--parallel`). So the Windows stand-ins folder in `tests/support/timber.ts`,
  removed in such a handler, was never removed, and an interrupted run could
  not be cleaned up from inside the tests.

### What changed

- `scripts/test.ts` runs `bun test` for `bun run test` and `bun run
  test:serial`. It makes a run folder `timber-app-test-<pid>-<random>` in the
  temporary folder and names it in TMPDIR, TEMP, and TMP, so every
  `tmpdir()` of the tests and every process they start puts its files there.
  It runs `bun test` in a process group of its own. When `bun test` ends, it
  kills what is left of the group and removes the folder. On SIGINT, SIGTERM,
  or SIGHUP it passes the signal to the group, kills it 5 seconds later if
  needed, and does the same. On Linux it then kills the processes found in
  `/proc` that work in the run folder, name it in their arguments, or have it
  as TMPDIR, which reaches those in a session of their own. Before a run, it
  removes the run folders whose process is gone, with their processes, which
  covers a run killed with SIGKILL. It never matches processes by name, and
  it removes only run folders of dead processes. A folder it cannot remove
  is reported, and the run still exits as the tests did.
- `tests/support/browser.ts`: `close()` waits for Chrome to end (SIGKILL after
  5 seconds), then until no process names the profile (`pgrep -f`; the
  profile is a new temporary folder, so nothing else names it), and only then
  removes the profile and the Chrome folder its SingletonSocket link points
  into, when that folder lies directly in the temporary folder Chrome was
  started with. (Chromium names it `org.chromium.Chromium.*`; Google Chrome,
  which CI's runners have, is expected to name it `com.google.Chrome.*`, so
  the check is on where it is, not on its name.) A browser that fails to start or to load its first page is closed,
  with the page server. Every open browser is in a list (`open-browsers.ts`),
  and `tests/support/cleanup.ts`, a preload, closes the ones a test file left
  open after the file's own afterAll hooks.
- The phone test keeps its secret file in a folder of its own.
- The stand-ins folder's exit handler, which never ran, is gone: the folder is
  removed with the run folder.

A Unix socket path may have at most 108 characters on Linux, and Chrome puts
one in the temporary folder. Under `/tmp` the run folder makes it about 80.
A run from a much longer TMPDIR (tried: one of 44 characters) makes Chrome
fail to start with "Socket path too long". On macOS Chrome is expected not
to read TMPDIR for this (it asks the system), which would leave the path as
long as before; not verified.

### How it was checked

- `bun run test tests/test-run.test.ts`: the run folder's name and the sweep
  (only folders of dead runs go), and four runs of a test file
  (`tests/fixtures/test-run/leaves-things.ts`) that leaves a folder in the
  temporary folder and two `sleep 300` running, one in the tests' process
  group and one in a session of its own whose only tie to the run is its
  working folder, through `scripts/test.ts` with a temporary folder of the
  test's own: passing (exit 0), failing (exit 1), SIGTERM to the script
  (exit 143), and SIGINT to its whole process group, as Ctrl+C sends it
  (exit 130). Each time the temporary folder was empty and both `sleep`s
  gone. With the group kill and the folder removal taken out of the script,
  all four failed and left four `sleep`s running; with only the `/proc` scan
  taken out, all four failed and left the four in their own session. A test
  of the scan: a process working in the folder in its own session, one
  naming it, and one with a TMPDIR inside it are found, and one with a
  TMPDIR that only starts with its name is not.
- `bun run test tests/browser-cleanup-browser.test.ts`: after `close()`, and
  after `closeOpenBrowsers()` for a page left open, the temporary folder is
  empty and no process names it. Both failed with the old `browser.ts`.
- A throwaway browser test that opened the sidebar page and failed before
  closing it, run with plain `bun test` and an empty TMPDIR: the folder was
  empty afterwards and no Chrome was running. With `cleanup.ts` taken out of
  `bunfig.toml`, its profile and Chrome folder were left, with 12 Chrome
  processes.
- Interrupting `bun run test` on `tests/terminals.test.ts`,
  `tests/pseudo-terminal.test.ts`, `tests/shell.test.ts`,
  `tests/typed-watch.test.ts`, `tests/workflow-agent-session.test.ts`,
  `tests/worktree-setup-session.test.ts`, `tests/agent-sign-in.test.tsx`, and
  `tests/session-sleep.test.ts`, with SIGINT to its group after 1, 2, 3, and
  5 seconds and with SIGTERM to it after 2: exit 130 and 143, nothing new in
  `/tmp`, and no process left, where before this change each left processes
  (see above). 3 to 15 processes of the run were up when it was stopped.
- Three whole runs, each checked afterwards by listing `/tmp` against a list
  taken before, by `pgrep -fc 'user-data-dir=/tmp/timber-app-test-'`, and by
  looking in `/proc` for any process that works in, names, or has as TMPDIR
  a run folder:
  - Passing, `bun run test`: 7406 passed, 0 failed. Nothing new in `/tmp`, no
    process.
  - Failing, `bun run test` on a throwaway test file that opened the sidebar
    page and failed before closing it, with `tests/bots-browser.test.ts` and
    `tests/agent-marks-browser.test.ts`: 8 passed, 1 failed, exit 1. Nothing
    new in `/tmp`, no process.
  - Interrupted: `bun run test` started from a Bun script in a new process
    group, and SIGINT sent to the group after 40 seconds, with 36 Chrome
    processes running: exit 130. Nothing new in `/tmp`, no process.
- A folder `/tmp/timber-app-test-4194999-AbCdEf` (no such process) was
  removed by the next `bun run test tests/timings.test.ts`.
- `bun run coverage`: 7406 passed, 0 failed. `bunx --no-install fallow
  audit --base origin/main --coverage coverage/coverage-final.json`: no
  issues in 16 changed files. `bun run check:fallow --coverage
  coverage/coverage-final.json`: one function above the threshold,
  `pruneOldBuilds` in `tests/support/test-pages.ts`, not changed here, at 0%
  tested because the page build was already cached, so no build ran.
- `bun run test tests/release-workflow.test.ts tests/browser-cleanup-browser.test.ts
  tests/test-run.test.ts tests/phone-bridge.test.ts tests/timings.test.ts`:
  98 passed, 0 failed.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- No em dashes in the added lines.
- Not run: Windows, macOS, and Google Chrome. On Windows the script stops
  the tests with `taskkill /T /F`, which is not tried, and the browser's
  helpers are not waited for. On macOS and Windows there is no `/proc` scan,
  so a process in a session of its own is not stopped.

## Arena: look up the issue as New branch does (issue 529)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/arena-issue-suggestions.test.tsx
  tests/arena-issue-suggestions-browser.test.ts tests/arenas-view.test.tsx
  tests/issue-suggestions.test.ts tests/issue-suggestions-parts.test.ts
  tests/new-worktree-suggestions.test.tsx tests/new-worktree-dialog.test.tsx
  tests/new-worktree-tracker.test.tsx tests/issue-suggestion-cache.test.ts
  tests/mode-switch-focus-browser.test.ts tests/arena-form-width-browser.test.ts
  tests/arena-model-field-browser.test.ts tests/timings.test.ts`: 227
  passed, 0 failed, 13 files, browser tests included, after rebasing on
  main with its new test runner.
- tests/arena-issue-suggestions.test.tsx over the mock engine: the empty
  Name or ticket lists the open issues under their caption; typing filters
  them; Arrow Down and Enter fill the name with `GH-41` and Task with the
  issue's title and link; the filled name opens no list and searches
  nothing; the footer ends `-- GH-41`; an edited task is what the run sends;
  Enter with nothing highlighted is left to the form; a task the person
  wrote is kept while one an earlier pick filled is replaced; with Jira as
  Timber's default a pick fills `TIM-88`; `arenaSuggestingTracker` is null
  while the mode is hidden, unavailable, or the trackers are unread.
  `issueArenaName` and `issueArenaTask` are covered there too.
- tests/issue-suggestions.test.ts: a `pickedName` option fills another name,
  which lists and searches nothing until it is edited; a pick that fills
  exactly the typed text, with `open` cut off, starts no search and opens
  no list though the field never tells the controller again (failed before
  `pick` stopped the wait). tests/arena-issue-suggestions.test.tsx also
  shows no list while the command runs.
- tests/arena-issue-suggestions-browser.test.ts in headless Chrome: reaching
  Arena with the arrow keys shows no list while the switch has the
  keyboard; a click in the field lists the open issues, its first row is
  what `elementFromPoint` finds at its centre, and a pick fills the
  name and Task without creating the arena. tests/mode-switch-focus-browser.test.ts's
  New branch Name selector now leaves out the arena's field, which has the
  same class. With the blur on hiding the mode
  removed, its first test failed, then passed again once restored.
- `timber arena new --help` and Timber's `arenaIdentity` (Timber 0.4.0)
  read: the name is a plain lowercase name or a ticket key matching
  `[A-Z][A-Z0-9]*-[0-9]+`, so `github:42` would be refused.
- Timber 0.4.0 run in a throwaway repository (`git init`, one empty
  commit, deleted after): `timber arena new --no-editor --no-agent --tool
  manual --runs 2 --prompt ... --result-file <file> -- GH-41` exited 0 with
  arena `gh-41`, ticket `GH-41`, source `refs/heads/main`, and a succeeded
  result. With a branch `GH-42-show-header`, `-- GH-42` started from
  `refs/heads/GH-42-show-header`. With a second branch `GH-42-other`, it
  exited 1: "Multiple arena starting branches (2; showing 2)" and "Use
  --base <exact-local-or-remote-ref>", with a failed result.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0; the two
  complexity warnings left (`pressKey`, the arena's group row) are
  inherited.
- No em dashes in the changed files.
- Not run: the desktop window, a real `timber arena new` from a picked issue,
  real GitHub, Jira, and Linear trackers, Windows, and macOS.

## Plan limits: Refresh asks at once, and Codex's resets

Run on 2026-12-04, Linux x64 with Bun 1.4.5, Codex CLI 0.173.0, Claude
Code 2.1.337, and headless Google Chrome, against the mock engine and
stand-in executables.

- Before: Refresh in the readout changed nothing for 5 minutes after the
  readout opened. Opening it had just asked, and the main process answered
  the last reading until 5 minutes had passed. Now Refresh reads with
  `fresh`. `tests/agent-usage-reader.test.ts` checks that a fresh read runs
  the client within the 5 minutes, and that a plain read after it waits
  them again. `tests/plan-limits.test.tsx` checks that Refresh right after
  opening asks with `fresh`.
- Codex's schema, from `codex app-server generate-json-schema` and
  `generate-ts`: `account/rateLimitResetCredit/consume` takes
  `{ idempotencyKey, creditId? }` and answers `outcome`, one of `reset`,
  `nothingToReset`, `noCredit`, or `alreadyRedeemed`. The method is in the
  output without `--experimental`. `account/rateLimits/read` gives
  `rateLimitResetCredits` with `availableCount` and the credits, as in the
  recorded fixtures.
- Claude Code 2.1.337: none of the control request subtypes in its binary
  reads or uses a reset, and its `get_usage` fixture has no reset credits.
- `tests/agent-usage-parse.test.ts`: resets kept from every Codex fixture,
  only those available, soonest first, without ids or descriptions; none
  gives none. The consume request and each outcome. An error, an unknown
  outcome, or no answer is `failed`.
- `tests/agent-usage-reader.test.ts`, with a Codex stand-in: a reset sends
  `consume` with the attempt's key after `initialize`. Two asks at once
  share one run. The next read asks at once, the folder is removed, and
  `nothingToReset` keeps the 5 minutes. A Claude row or a row not saved
  runs nothing.
- `tests/plan-limits.test.tsx`: the words, the readout's markup (count,
  button, "Resetting...", outcome, nothing without resets), and on the mock
  engine a reset per attempt key, a second click while one runs ignored, a
  failure that keeps its key, a fresh read after a reset, and "no-credit"
  once none are left.
- `tests/plan-limits-resets-browser.test.ts`, in headless Chrome: the
  button asks first with Cancel focused; Cancel sends nothing; Use reset
  says "Limits reset." and shows one fewer; the readout stays open and the
  row fits.
- `bun run test`: 7546 passed, 19 skipped, 0 failed, across 512 files.
  `bun run typecheck`: exit 0. `bunx fallow audit --base HEAD`: exit 0,
  with no finding introduced by the change. `bun run check:fallow` fails on
  `main` already (199 functions above the health threshold), and the count
  stays 199 with the change.
- Not run: a reset against a real Codex account, since it would use one of
  the owner's resets. The desktop window, Windows, and macOS were not run
  either.

## Reviewers in the one-click Create pull request dialog (issue 614)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/generate-pull-request-parts.test.ts
  tests/reviewer-suggestions.test.tsx tests/pull-request-create.test.tsx
  tests/dialog-containers.test.tsx tests/generate-text-browser.test.ts
  tests/reviewers-field-browser.test.ts tests/generate-store.test.tsx`: 112
  passed, 0 failed, 7 files, browser tests included.
- tests/generate-store.test.tsx over the mock engine: `writePullRequest`
  reads who can review once while the agent is still writing; reviewers
  typed in the tab's form and then in the dialog are one value; the
  command lists `--reviewer ghost --reviewer bob --reviewer
  example/maintainers` in that order, and the engine's `createPullRequest`
  gets the same three; with the `created-reviewer-failed` ending, the
  Pull request tab shows "Review could not be requested from ghost."
- tests/reviewer-suggestions.test.tsx: `reviewerFieldOf` gives the tab's
  suggestions, host, and notes, and a failed read gives the pull requests'
  reviewers with the quiet line "Timber could not say who can review, so
  only reviewers of this repository's pull requests are offered."
- tests/generate-text-browser.test.ts in headless Chrome: the field shows
  below Description; a value set in the tab's form shows in the dialog,
  and text typed in the dialog goes to the form and the command; with the
  list open, Publish and open stays in the window; Enter on a marked
  suggestion picks it without publishing; Escape on a marked suggestion
  only unmarks it, and the next Escape cancels with the reviewers kept in
  the form; a failed read shows the quiet line with its reason and the
  field still takes text; the field is disabled while a held request runs.
  With the dialog as it was on main, both new tests failed.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in 12 changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a real `timber pr` with reviewers, real
  GitHub and Bitbucket, Windows, and macOS.

## Settings, Layout in Window, Plan limits, and Files (issue 589)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/app-shell.test.tsx tests/plan-limits.test.tsx
  tests/settings-group.test.tsx tests/settings-layout-browser.test.ts
  tests/files-panel-browser.test.ts tests/quick-open-browser.test.ts
  tests/settings-buttons-browser.test.ts
  tests/settings-buttons-dark-browser.test.ts
  tests/settings-buttons-light-browser.test.ts tests/timings.test.ts`:
  120 passed, 0 failed, 10 files, browser tests included.
- tests/app-shell.test.tsx checks that Layout's description is one
  sentence, that its groups are Window, Plan limits, and Files in that
  order, each a labelled group with its fields in a panel, and that the
  fields come in the order Sidebar side, Zoom, Where the limits show, Show
  ignored files, then Save. tests/settings-layout-browser.test.ts, in
  headless Chrome over the mock engine, checks that the groups are drawn
  top to bottom in that order, that Tab goes from Sidebar side to Zoom,
  Where the limits show, Show ignored files, and Save, and that changing
  the side, then zooming in with the zoom keys' store call, then Save,
  saves the side and keeps the zoom at 110%; that a zoom chosen and put
  back follows a zoom the keys then save, with Save still unavailable; and
  that one Save saves a choice from each group.
- The section was looked at in headless Chrome over the mock engine at
  1300x1000 in Timber Dark and Timber Light.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in 8
  changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

Run for Settings, Tags in two labelled groups (issue 590), Linux x64 with
Bun 1.4.5:

- `tests/worktree-tags-ui.test.tsx`: the section shows the groups "Tags"
  and "Merged worktrees" in that order; Add tag sits above the list
  `ul.settings-cards.tag-cards`, named "Tags", with a card per tag; the
  note that Work is the default is in Work's card only, under its row,
  and its name field is described by it; Merged worktree name is in a panel
  of rows in its own group and nowhere before it; the description is at
  most two sentences; the removed-tag note follows the cards; at the most
  tags Add tag is off and is described by why; Work with a name that
  cannot be saved is described by the problem, then the note.
- `tests/tag-color-picker-browser.test.ts`, in headless Chrome: in Work's
  card the color picker opens under the name and the Work note comes after
  it; Add tag gives the keyboard to the new tag's name in the last card;
  Custom, the square, the hex field, Escape, and Save behave as before.
- `bun run test tests/worktree-tags-ui.test.tsx tests/merged-name.test.ts
  tests/tag-color-picker-browser.test.ts tests/settings-group.test.tsx`:
  42 passed, 0 failed (the browser file ran: 3 passed, none skipped). `bun run typecheck`: exit 0.
  `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit
  --base origin/main`: no issues in 7 changed files.
- Not run: the desktop window, Windows, and macOS.

## Settings, Theme in Appearance and Your themes, and the maker in Details, Contrast, and Colors (issue 591)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- tests/app-shell.test.tsx: the Theme section's groups are "Appearance"
  and "Your themes" in that order, each a labelled, described group; Use
  and the theme cards are rows of Appearance's panel; Start from, New
  theme, and Import a theme file come before `ul.settings-cards`, named
  "Your themes", with a card per theme of the person's own, each with its
  Export; "Export this one" is gone; with none of their own there is the
  hint and no list; the description is at most two sentences.
- tests/theme-section-parts.test.ts: Delete asks in the theme's own card
  while the other card keeps its actions, and what an action came to
  (done or failed) shows under New theme and Import, above the cards.
- tests/theme-maker.test.tsx: the maker's groups are "Details" (Name,
  "This theme is", no longer `settings-choice inline`), "Contrast" (the
  level and the check), and "Colors" (a row per entry of `COLOR_GROUPS`),
  in that order.
- tests/settings-buttons-browser.test.ts, in headless Chrome over the mock
  engine: the picker's and the maker's group titles in order, drawn top to
  bottom; every row after the first in a panel draws its 1px hairline
  (between Use and the theme cards, between both grids while following
  the system, between Name and "This theme is", and between each color
  group), which failed with the shared hairline rule as it was, since
  `.settings-choice`, `.theme-grid`, and `.theme-colors` set `border: 0`
  later in the file; the maker's fields have no panel around them all; a
  theme saved from the maker shows in a card, and that card's Export
  writes the theme's file and says so, under New theme and Import. The
  section's existing misfit test
  still finds nothing at every width for the maker, the list, and the
  delete question.
- The picker, the maker, and the delete question were looked at in
  headless Chrome over the mock engine at 1300x1000 in Timber Dark.
- `bun run test tests/settings-buttons-browser.test.ts
  tests/settings-buttons-dark-browser.test.ts
  tests/settings-buttons-light-browser.test.ts
  tests/settings-layout-browser.test.ts
  tests/tag-color-picker-browser.test.ts tests/worktree-tags-ui.test.tsx
  tests/settings-group.test.tsx tests/app-shell.test.tsx
  tests/theme-maker.test.tsx tests/theme-section-parts.test.ts
  tests/agents-section-parts.test.ts`: 130 passed, 0 failed, 11 files,
  browser tests included.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no issues
  in 9 changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## Settings, Terminal in Appearance and New sessions (issue 592)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/terminal-appearance.test.tsx tests/app-shell.test.tsx
  tests/settings-group.test.tsx tests/settings-terminal-browser.test.ts
  tests/settings-layout-browser.test.ts tests/settings-buttons-browser.test.ts
  tests/settings-buttons-dark-browser.test.ts
  tests/settings-buttons-light-browser.test.ts tests/timings.test.ts
  tests/theme-maker.test.tsx tests/theme-section-parts.test.ts`, after
  the rebase onto issue 591: 113 passed, 0 failed, 11 files, browser tests
  included.
- tests/terminal-appearance.test.tsx checks that the groups are Appearance
  then New sessions, each a labelled group with its line and its fields in
  a panel, in the order Font, Text size, Cursor, Name new sessions after,
  then Save; that a font or a size that cannot be saved is told in the
  field's own line, in place of its hint, as an alert the field is
  described by, both at once when both are wrong, and that "These settings
  cannot be saved" is gone; and that the description, both group lines,
  every hint, the missing font note, and each problem are one or two
  sentences. Against the view as it was, the group, field problem, and
  dialog tests fail.
- tests/settings-terminal-browser.test.ts, in headless Chrome over the
  mock engine, checks that the groups are drawn top to bottom, that Text
  size and Cursor each have a hairline along their top with the label
  14px below it, as Font's is, and that "big" in Text size is told between
  the field and Cursor, describes the field, holds Save, and goes away once
  the size is 13. With Cursor's fieldset straight in the panel, as Layout
  sets its fieldsets, the hairline test fails: a fieldset's top border is
  drawn through the middle of its legend, so the line sits lower than the
  others and the label closer to it. Cursor sits in a row of its own.
- The section was looked at in headless Chrome over the mock engine at
  1300x800 in Timber Dark, with and without a size that cannot be saved.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## Settings, Rendering in one Renderer group (issue 593)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/app-shell.test.tsx
  tests/settings-rendering-browser.test.ts tests/restart-prompt.test.tsx
  tests/webkit-rendering.test.ts tests/restart.test.ts
  tests/settings-group.test.tsx tests/timings.test.ts
  tests/new-worktree-dialog.test.tsx`: 118 passed, 0 failed, 8 files,
  browser tests included.
- tests/app-shell.test.tsx checks that Rendering's description is one
  sentence, that it has one labelled group, Renderer, with its line, and
  one panel; that "DMA-BUF renderer" shows once, as the legend of a
  `settings-choice` fieldset of Auto, On, and Off radios, with Auto
  checked by default; that the status line follows the fieldset and is
  what it is described by; that no `settings-row` or mode switch is left;
  and that a saved Off shows checked, with the status asking for a
  restart.
- tests/settings-rendering-browser.test.ts, in headless Chrome over the
  mock engine, checks that the panel has one row, its label 14px below the
  row's top, the three chips on one line, and the status under them inside
  the panel; and that choosing Off and Save saves `dmabuf: "off"`, offers
  "Restart now", and the status says to restart.
- ModeSwitch's `describedBy` prop, used only by Rendering, is removed;
  tests/new-worktree-dialog.test.tsx covers the switch.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no issues
  in the changed files.

## Settings, Chops in Behaviour, Your chops, and From the repository (issue 595)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/chops-section.test.tsx tests/chop-sounds.test.tsx
  tests/chops-panel-edit.test.tsx tests/button-look.test.ts
  tests/settings-chops-browser.test.ts tests/chops-panel-browser.test.ts
  tests/chops-order-browser.test.ts tests/chops-panel.test.tsx
  tests/chop-order.test.tsx tests/settings-group.test.tsx
  tests/settings-buttons-browser.test.ts
  tests/settings-buttons-dark-browser.test.ts
  tests/settings-buttons-light-browser.test.ts
  tests/theme-section-parts.test.ts tests/timings.test.ts
  tests/app-shell.test.tsx`: 257 passed, 0 failed, 16 files, browser
  tests included.
- tests/chops-section.test.tsx checks that the groups are Behaviour, Your
  chops, then From the repository, each a labelled group with its line,
  with the two switches in a panel; that the person's chops and the
  repository's are cards of the shared style, in lists named "Your chops"
  and "Chops from the repository", with an overridden chop's text marked;
  that Read again, then the file's path, come before the cards; that the
  empty note sits under Add a chop and above the cards, and "Too many
  chops" under the cards, both in Your chops; that with no worktree the
  repository's group has only its note; that `timber-block-title` and
  `chops-repository` are gone; and that the description, each group's
  line, and each hint are one or two sentences.
- tests/button-look.test.ts checks that `.chop-actions`, the row of Add a
  chop and of Read again, wraps.
- tests/settings-chops-browser.test.ts, in headless Chrome over the mock
  engine, checks that the groups are drawn top to bottom, that the
  person's cards and the repository's have the same 1px border and
  corners, and that Add a chop gives the keyboard to the new card's name.
- Against the view and styles as they were on main, the group, card, and
  button row tests above fail: 8 tests.
- tests/chops-panel-browser.test.ts and tests/chops-order-browser.test.ts
  pass unchanged, so the chops panel, which shares `.chop-item-head`,
  `.chop-item-name`, `.chop-item-meta`, and `.chop-item-sound`, looks and
  behaves as before, and a rename saved in Settings keeps its place.
- The section was looked at in headless Chrome over the mock engine at
  1300x1400 in Timber Dark, with personal chops, a new blank chop, and the
  sample repository's file chops and an overridden one.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## Reviewers field as a multiselect list (issue 616)

Run on Linux x64 with Bun 1.4.5, over the mock engine:

- `bun run test tests/reviewer-suggestions.test.tsx
  tests/pull-request-create.test.tsx tests/timber-pr-parse.test.ts
  tests/generate-store.test.tsx tests/generate-pull-request-parts.test.ts
  tests/reviewers-field-browser.test.ts tests/generate-text-browser.test.ts
  tests/theme.test.ts`, and the files that import a changed module,
  `tests/bots.test.ts tests/dialogs-parts.test.tsx tests/start-work.test.tsx
  tests/workspace-hooks.test.tsx tests/worktree-pr.test.ts`: 337 passed, 0
  failed (the two browser files ran in headless Chrome, none skipped).
  Before the change, the four reviewer files then present passed 78 of 78.
- tests/reviewer-suggestions.test.tsx: with nothing typed every entry is
  listed, chosen ones included; typing narrows by login, team, or display
  name, never by a Bitbucket account ID; at most 100 show, the rest
  counted; Bitbucket default reviewers come first, Timber's order kept
  within each part; checking adds at the end, checking again takes it
  out, each once whatever its case; chips name two Bitbucket people of one
  name apart, and one no longer offered by its id or the end of it; the
  line beside the list while Timber reads, with nobody offered, and with
  nobody matching; and each key: the arrows open, then move; Space and
  Enter toggle only a marked entry; Enter with the list open or text typed
  marks the first match and never submits, and only with the list closed
  and the box empty submits; Escape closes; Backspace in the empty box
  takes out the last chip.
- tests/timber-pr-parse.test.ts: `pullRequestReviewersFromText` keeps each
  reviewer once whatever its case, the first kept, so the command shown
  and the run list each once.
- tests/reviewers-field-browser.test.ts in headless Chrome: while Timber
  reads, focus opens the list with "Reading who can review. More may
  show." and the pull requests' reviewers, also in the status region, and
  a mark on bob stays on bob when Timber's answer changes the list, then
  Timber's answer shows with nothing checked; on GitHub focus opens the whole list
  (`aria-multiselectable`, `aria-expanded`), typing narrows it, Arrow and
  Space check and the list stays open, Enter with text typed only marks,
  a click unchecks, Escape closes and ArrowDown opens again, a press on
  the line beside the list keeps it open with "zed" typed, "zed" never
  reaches the command, and Backspace takes out the last chip; the list
  opens over the fields below, so the draft switch does not move and
  takes one click; Enter with the list open and the box empty marks the
  first entry and submits nothing; on Bitbucket the default reviewer comes first although
  Timber listed it last, both people named Alex Doe are told apart in the
  list and as chips, "Priya Nat" is typed with its space, the command
  passes the account IDs in the order chosen, and a chip's button takes it
  out and gives the keyboard back to the box; a failed read says why and
  offers the pull requests' reviewers on GitHub, and "Nobody to offer." on
  Bitbucket, with `aria-expanded` true and the line in the status region,
  and typing chooses no one on either.
- tests/generate-text-browser.test.ts in headless Chrome: in the Create
  pull request dialog, a reviewer chosen in the tab's form shows checked
  and as a chip, Enter on a marked entry checks it without publishing,
  the first Escape only closes the list and the second cancels with the
  reviewers kept in the form; at 1100x560 the dialog scrolls so the list
  shows whole when it opens; after a failed read, Enter with "zed" typed
  publishes nothing and passes no reviewer, and the field is disabled
  while the request runs.
- The list was looked at in headless Chrome over the mock engine at
  1300x1000 in Timber Dark: chips above the box, the list over the draft
  switch and command, checked boxes for the chosen ones.
- CI's first run failed tests/theme.test.ts's check that the stylesheet
  has no color of its own, on a white tick in an SVG; the tick is now drawn
  with borders in `--bg-pane`. Its second run failed the Fallow audit with
  measured coverage on two key handlers in the component that only the
  browser tests reach (CRAP 56 and 30); what a key does is now the pure
  `reviewerKeyStep`, unit tested in tests/reviewer-suggestions.test.tsx.
  `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`, with coverage from `bun test
  tests/reviewer-suggestions.test.tsx tests/pull-request-create.test.tsx
  tests/timber-pr-parse.test.ts tests/generate-store.test.tsx --coverage`
  converted by scripts/lcov-to-istanbul.ts: no introduced issues in 13
  changed files; coverage/ deleted after.
- `bun run typecheck`: exit 0. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Timber Light, Windows, and
  macOS.

## The mock engine calls the main process's decisions (issue 471)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/change-writes.test.ts tests/open-request.test.ts
  tests/stage-files.test.tsx tests/discard-files-view.test.tsx
  tests/index-writes.test.ts tests/discard-files.test.ts
  tests/commit-staged.test.ts tests/mock-file-changes.test.ts
  tests/review-helpers.test.tsx tests/file-changes.test.ts
  tests/changes-view.test.ts tests/mock-terminals.test.ts
  tests/terminals-parts.test.ts tests/terminals.test.ts
  tests/session-naming.test.ts tests/rebase-agent.test.ts
  tests/mock-rebase.test.ts tests/chops.test.ts tests/mock-chops.test.ts
  tests/chop-run.test.tsx tests/terminals-windows.test.ts
  tests/discard-files-browser.test.ts tests/store.test.ts
  tests/terminal-store.test.tsx tests/worktree-files-parse.test.ts
  tests/worktree-files-write.test.ts tests/worktree-files.test.ts
  tests/mock-worktree-files.test.ts tests/file-viewer.test.tsx
  tests/rebase.test.ts tests/worktree-rebase.test.ts
  tests/rebase-dialog.test.tsx`: 648 passed, 0 failed, 15 skipped (the
  Windows ConPTY tests), 32 files. The main-process tests on real temporary
  repositories (tests/index-writes.test.ts, tests/discard-files.test.ts,
  tests/commit-staged.test.ts, tests/file-changes.test.ts,
  tests/worktree-files-write.test.ts, tests/rebase-agent.test.ts) pass
  with their assertions unchanged.
- tests/change-writes.test.ts runs `planIndexWrite`, `planDiscard`, and
  `writeRequestReadable` with no repository: unstaging is `git restore
  --staged` with a commit and `git rm --cached -f` before the first; a
  staged rename is found by its old path too, both paths are named, and an
  old path outside the worktree is refused; a staged file cannot be
  discarded before the first commit; files that are not a list, a status
  not read whole, and a request without text for its repository, worktree,
  or command are refused.
- tests/stage-files.test.tsx over the mock engine: with `setNoCommit`, the
  list says there is no commit, and Unstage runs `git rm --cached -f --
  src/rules.ts`, the command the window built; an unreadable request is
  "The request is not complete." for a stage, a discard, and a commit.
  tests/discard-files-view.test.tsx: the mock refuses to put a staged file
  back with no commit, and checks a rename's old path.
- tests/open-request.test.ts runs the open decisions both engines call: the
  checks before anything is looked up, the arena attempt, the agent from
  Settings, Timber for setup, and a workflow's agent.
  tests/mock-terminals.test.ts over the mock: a command chop named " Build "
  or holding a carriage return, a blank prompt, and an arena attempt of
  `null` start nothing. The mock's own checks, deleted here, had no such
  refusals.
- tests/rebase-agent.test.ts runs `rebaseAgentStart` and
  `rebaseRequestReadable`; tests/mock-rebase.test.ts shows the mock refusing
  a request it cannot read. tests/worktree-files-parse.test.ts runs
  `changedOnDisk`.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, nothing worse
  than on main in 28 changed files; the complexity and clone warnings it
  lists are in code this change does not touch or were there before.
- No em dashes in the changed files.
- Not run: the desktop window, `bun run dev:web`, Windows, and macOS.

## Editor settings in one wording in all three places (issue 339)

Run on Linux with Bun 1.4.5 and the installed browser, in the mock engine.

- `bun run test tests/open-in-editor.test.tsx tests/timber-settings.test.tsx
  tests/dialogs-parts.test.tsx tests/settings-editor-links-browser.test.ts
  tests/setup-wizard.test.ts tests/setup-wizard-dialog-parts.test.ts
  tests/setup-prompt.test.tsx tests/button-look.test.ts
  tests/app-shell.test.tsx tests/settings-set-up-timber-browser.test.ts
  tests/jira-token-browser.test.ts`: 162 passed, 0 failed, 11 files.
- tests/setup-wizard.test.ts: the wizard's review says "(no command)" for
  an editor set with nothing typed, where it said "(no program)".
- tests/open-in-editor.test.tsx: Settings, Editor says it is the app's Open
  in editor, names Timber's own editor as set apart, and keeps "Command";
  the Machine and Repository buttons show only inside Settings, and are
  disabled while a section saves.
- tests/timber-settings.test.tsx: the editor's and the assistant's field is
  "Command", never "Program", with the hint that it holds the executable
  only; Timber's Editor group says what uses it and is described by that
  line, with an Editor button only inside Settings; a workflow's launcher
  says "Use Timber's Editor setting".
- tests/settings-editor-links-browser.test.ts, in a real browser: Machine
  from Settings, Editor shows Machine with the focus on its entry in the
  list, Editor from Timber's Editor group shows Editor again with Zed still
  chosen and not saved; Repository shows Repository; the setup wizard's
  Editor step says the same line as the group, with no link.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in 16 changed files.
- No em dashes in the changed files.
- Not run: the desktop window, `bun run dev:web` by hand, Windows, and macOS.

## Issues board Custom filters menu from the Jira board (issue 628)

- Recorded for the fixtures, with standard input closed and local folders
  written `/work/...`: from Timber's main branch (a200a62, the merge of
  Coding-M8s/timber#265, run from source with an empty home)
  `board-filters --tracker jira` with no `[jira].board` and `open
  --tracker jira --board-filter 77 --board-filter 78` (both not-configured,
  exit 1), and `board-filters --tracker github` (not-configured, exit 1);
  from the released Timber 0.4.0 `board-filters --tracker jira` (a failed
  record whose `query` and `tracker` are null, exit 1) and `open
  --board-filter 77` ("error: unknown option '--board-filter'", exit 1,
  nothing on standard output). The found records in the tests take the
  shape Timber's own tests at a200a62 expect; no real Jira site was used.
  The saved filter fixtures of issue 538 are removed.
- `bun run test tests/board-filters-parse.test.ts` (15 tests: the
  arguments with a `--board-filter` per ID, Timber's ID rule, a request's
  20-filter cap; the filters record found in board order, empty, repeated,
  a blank or long description, a found record with issues or cut short
  refused, unsupported from 0.4.0 and without
  `__app-issues`, not-configured on GitHub and without a board, and
  refused shapes; a narrowed list naming exactly the filters asked for,
  found and empty, `none` only for a sprint, every issue mine with both
  toggles, and a plain list not reading the field).
- `bun run test tests/custom-filters-board.test.tsx` (26 tests: the
  layout's `issueFilters` as lists, the old single saved filter read as
  none, at most 20, compared in order, written only when not empty; the
  summary, button, search, gone, and not-read words; no Done column added;
  keys, `shownFilters`, `toggledFilters`, `filterMenu`, `filterMenuNote`,
  and `goneFilters`; the mock's filters; and on the mock engine: the
  button on Jira only, two ticks narrowing Open issues, the sprint, and
  both toggles, a match of nothing, memory per repository in board order
  applied after the filters read on opening and read once, Start work and Check out PR
  on a narrowed list, a gone filter unticked with its hint until the next
  tick, a list's not-found keeping the ticks, a late answer of other ticks,
  a rename from either answer, a Timber without `board-filters` never sent
  one, and a failed filters read with its hint).
- `bun run test tests/custom-filters-browser.test.ts` in headless Chrome
  (5 tests): Enter on the button opens the menu with the search box
  focused and the five filters in board order; "zzz" says "No custom
  filters match “zzz”."; "do" keeps To Do, and Enter there ticks nothing;
  Tab reaches To Do and Space ticks it, the menu stays open, the button is
  named "Custom filters, 1 ticked", the summary reads "Open issues on the
  Jira board, matching “To Do”, 4 issues", and the layout holds it; Escape
  closes the menu and focuses the button, a press outside closes it, and
  Shift+Tab past the button closes it.
- `bun run test` with the 37 files that import the changed modules or
  touch the board (tests/board-filters-parse.test.ts,
  tests/changes-list-parts.test.ts, tests/custom-filters-browser.test.ts,
  tests/files-panel-browser.test.ts, tests/force-pushes.test.ts,
  tests/issue-lists-parse.test.ts, tests/issue-lists.test.ts,
  tests/issue-suggestions.test.ts, tests/issue-tracking-link-browser.test.ts,
  tests/issues-board-parts.test.ts, tests/issue-suggestion-cache.test.ts,
  tests/layout.test.ts, tests/mock-issue-lists.test.ts,
  tests/preferences.test.ts, tests/repository-list.test.ts,
  tests/saved-layout.test.ts, tests/settings-parse.test.ts,
  tests/shell.test.ts, tests/sidebar-row-width-browser.test.ts,
  tests/tab-names-browser.test.ts, tests/store.test.ts,
  tests/window-memory.test.ts, tests/changes-panel.test.tsx,
  tests/bots-panel.test.tsx, tests/changes-tab.test.tsx,
  tests/check-out-pull-request.test.tsx, tests/chops-panel.test.tsx,
  tests/commit-box.test.tsx, tests/custom-filters-board.test.tsx,
  tests/discard-files-view.test.tsx, tests/generate-store.test.tsx,
  tests/issue-board.test.tsx, tests/new-worktree-suggestions.test.tsx,
  tests/set-base.test.tsx, tests/review-notes.test.tsx,
  tests/start-work.test.tsx, tests/stage-files.test.tsx): 903 pass, 0
  fail. The stylesheet's tests (tests/button-look.test.ts,
  tests/diff-highlight.test.ts, tests/editor-language.test.ts,
  tests/focus-rings.test.ts, tests/phone-appearance.test.ts,
  tests/sidebar-look.test.ts, tests/theme.test.ts,
  tests/worktree-tags.test.ts, tests/app-identity.test.tsx,
  tests/changes-tab.test.tsx, tests/sessions.test.tsx): 198 pass, 0 fail.
- `bun run typecheck`: exit 0. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues (the mock's `answerOf` had grown past its base, so the
  rename of a narrowed list's filters moved to `nameAsListed`). With
  coverage from the board's unit tests only, the audit flags three arrows
  in untouched store code that other test files cover; CI scores the whole
  suite's coverage. coverage/ deleted after.
- No em dashes in the changed files.
- The browser test page sets no theme, so a screenshot of the open menu
  showed its layout but not its colors; the menu uses the same theme
  variables as the Plan limits popover. Not run: the desktop window, a
  real Jira site, a screen reader, Windows, and macOS.

## Settings, Shortcuts in General, Panels, New, Chops, and Fixed keys (issue 596)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/shortcuts-section.test.tsx
  tests/settings-shortcuts-browser.test.ts tests/shortcut-keys-browser.test.ts
  tests/settings-buttons-browser.test.ts tests/run-chop-browser.test.ts
  tests/quick-open-browser.test.ts tests/button-look.test.ts
  tests/settings-layout-browser.test.ts tests/app-shell.test.tsx
  tests/timings.test.ts`: 102 passed, 0 failed, 10 files, browser tests
  included.
- tests/shortcuts-section.test.tsx checks that the groups are General,
  Panels, New, Chops, then Fixed keys, with every shortcut in exactly one
  group and the fields in the groups' order; that the terminal note shows
  once, as General's line, and under no field; that with Use chops off the
  Chops group has only its line and no panel; that the description is the
  two new sentences; and that `timber-block-title` and "Keys that stay as
  they are" are gone.
- tests/settings-shortcuts-browser.test.ts, in headless Chrome over the
  mock engine, checks that the groups are drawn top to bottom with each
  shortcut a row of its group's panel, that the note shows once, and that
  the field's place and width and the row's size stay the same when Reset
  shows and after it puts the key back, at the default window and at
  360px wide, with Reset at the field's top and height.
- A first version with the field flexing to fill the row and Reset at the
  standard button look failed that check: the row grew 2px when Reset
  showed.
- tests/shortcut-keys-browser.test.ts now checks the note once in the
  section instead of under the palette's field; setting, refusing, and
  saving keys pass unchanged, as do tests/run-chop-browser.test.ts and
  tests/quick-open-browser.test.ts.
- The section was looked at in headless Chrome over the mock engine at
  1300x813 in Timber Dark, with a changed key showing Reset.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## Settings, Editor in Editor, Command, and Preview (issue 594)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/open-in-editor.test.tsx
  tests/settings-editor-browser.test.ts
  tests/settings-editor-links-browser.test.ts
  tests/settings-terminal-browser.test.ts
  tests/settings-layout-browser.test.ts tests/settings-group.test.tsx`:
  51 passed, 0 failed, 6 files, browser tests included.
  `bun run test tests/terminal-appearance.test.tsx`, as `FieldNote` moved
  from Terminal to `SettingsSection.tsx`: 22 passed, 0 failed.
- tests/open-in-editor.test.tsx checks that the groups are Editor, Command,
  and Preview, and only Editor with None, with its note under the choice
  and Save still offered over a saved editor; that the line under Command,
  which the field is described by, is its hint, or in its place the
  unreadable command as an alert, "Type a command, or choose None for no
  editor.", or the terminal editor warning as a status; that Preview is left out
  while the command cannot be read or is empty; that the Zed note sits
  under the example command, which it describes; and that no
  `sidebar-error` or `dialog-note` is drawn in any state.
- tests/settings-editor-browser.test.ts, in headless Chrome over the mock
  engine, checks that the groups are drawn top to bottom, that Space on
  None leaves out Command and Preview and an arrow key to Other brings
  Command back with the keyboard still on the choice, that an unreadable
  command is told right under Command without moving the field, and that
  Save saves a typed command.

## Settings, Fetching in Background fetching, with the interval under its switch (issue 599)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/fetch-store.test.tsx tests/settings-fetch-browser.test.ts
  tests/settings-nav.test.ts tests/settings-buttons-browser.test.ts
  tests/settings-layout-browser.test.ts tests/button-look.test.ts
  tests/timings.test.ts`: 63 passed, 0 failed, 7 files, browser tests
  included.
- tests/fetch-store.test.tsx checks one group, "Background fetching", with
  its line; "Fetch in the background" as a `role="switch"` described by its
  hint; Minutes between fetches after it in `.fetch-interval`, enabled
  while the switch is on and disabled while it is off, with Save still
  offered for the change; and a bad interval, with the switch on or off,
  told as `field-hint error` `role="alert"` (the shared `FieldNote`) in place of the hint and named by
  the field's `aria-describedby`, with no `sidebar-error` box and Save held.
- tests/settings-fetch-browser.test.ts, in headless Chrome over the mock
  engine, checks that the switch's name is "Fetch in the background", that
  the interval is in the switch's row, below it and set in to the right,
  and inside the panel at the default window and at 360px wide; that
  clicking the switch off disables and dims the interval and its label and
  on enables it; that Save with the switch off saves background fetching
  off with the interval kept at 5; and that typing 0 shows the problem
  under the field, described by it, with no box and no hint, and holds
  Save, with the switch on and off, the problem at full strength while the
  field is dimmed, until 5 brings the hint back.
- The section was looked at in headless Chrome over the mock engine at
  1300x813 in Timber Dark, with the switch on, and off with 0 typed.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## Settings, Notifications in Desktop notifications and Per state (issue 598)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/agent-status.test.tsx tests/status-hooks-ui.test.tsx
  tests/restart-prompt.test.tsx tests/settings-group.test.tsx
  tests/settings-notifications-browser.test.ts
  tests/dialog-dismiss-browser.test.ts tests/settings-layout-browser.test.ts
  tests/settings-buttons-browser.test.ts
  tests/settings-editor-links-browser.test.ts tests/button-look.test.ts
  tests/focus-rings.test.ts tests/sidebar-look.test.ts tests/theme.test.ts
  tests/app-shell.test.tsx tests/timings.test.ts
  tests/settings-chops-browser.test.ts tests/open-in-editor.test.tsx
  tests/settings-editor-browser.test.ts tests/terminal-appearance.test.tsx
  tests/settings-terminal-browser.test.ts tests/fetch-store.test.tsx
  tests/settings-fetch-browser.test.ts`: 293 passed, 0 failed, 22 files,
  browser tests included, after rebasing onto issues 594 and 599, which
  also changed `SettingsSection.tsx` and the stylesheet.
- tests/agent-status.test.tsx checks the groups, Desktop notifications
  then Per state; that the description is the two new sentences and names
  no agents; that the sound rules are the Per state group's line, before
  the grid; that the main box is a switch described by its two-sentence
  hint; that with notifications off the Notify boxes are disabled, the
  sounds are not, and the grid ends with the line on why sounds still
  play, which describes it then and only then; and that a problem is a
  `field-error`, under the grid. tests/status-hooks-ui.test.tsx checks the
  hook sentence and the Agents button, drawn only inside Settings.
- tests/settings-notifications-browser.test.ts, in headless Chrome over
  the mock engine, checks the groups top to bottom with the sound rules
  above the grid, and that Agents shows that section and gives the focus
  to its entry in the list. With a file of the person's own on Crashed, so
  Choose file shows, at 1100, 800, 740, 600, and 360px wide, it checks
  that turning the switch off moves no state's name, box, sound, or
  button and changes none of their widths, puts the line after the last
  row, describes the switch by it, and that the grid fits its panel with
  no sideways scroll.
- At 360px the grid was 387px wide in a 296px panel before this change,
  as on main. A first version put Play and Choose file under the sound
  only in a window 560px wide or less, and let the off line's width size
  the columns; the final review measured the sounds narrowing by 65px and
  the panel scrolling sideways at 800px when the line showed. The rule is
  now a container query on the grid's panel (560px or less), and the line
  has `contain: inline-size`. Screenshots at 1100x900 and 360x800 were
  looked at.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## Settings, Pull in Confirmation and Skip for these repositories, cards disabled while Ask is off (issue 600)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/pull-section.test.tsx tests/settings-pull-browser.test.ts
  tests/settings-layout-browser.test.ts tests/settings-nav.test.ts
  tests/timings.test.ts tests/sync-action-ui.test.tsx
  tests/sync-action-browser.test.ts tests/pull-confirm-setting.test.ts`:
  88 passed, 0 failed, 8 files, browser tests included.
- tests/pull-section.test.tsx checks the two groups in order,
  "Confirmation" with its line and "Skip for these repositories";
  "Ask before pulling" as a switch named by its text alone and described
  by its hint under it; a `li.settings-card` per repository in a list named
  "Repositories", each switch with the name and path; every card's switch
  disabled, keeping what it is set to, and the group's line saying why
  while Ask is off, with Save still offered for the change; the section's
  description one sentence, repeating no hint, and "Push always shows its
  dialog." said once; and with no repositories, Ask on or off, the note in
  place of the list and no line about the repositories. The store
  test for saving is unchanged and passes.
- tests/settings-pull-browser.test.ts, in headless Chrome over the mock
  engine, checks the group titles top to bottom, the Ask switch's name,
  a card per repository of the mock, each card and its path inside the
  panel at the default window and at 360px wide, also with a path of 166
  characters and nothing to break at (without the `.pull-cards
  .check-text` wrap rule that check fails: the path spills out on the
  left of its card); that clicking Ask off
  disables every card's switch and dims its name and path to 0.55, and on
  enables them at full strength; and that Save with Ask off saves
  `{ ask: false, skip: [<first repository>] }`, with the first card still
  on and disabled.

## Settings, Executable in In use and Which Timber (issue 602)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/timber-executable.test.tsx
  tests/settings-executable-browser.test.ts tests/app-shell.test.tsx
  tests/settings-layout-browser.test.ts tests/settings-buttons-browser.test.ts
  tests/settings-nav.test.ts tests/settings-group.test.tsx
  tests/timber-choice.test.ts tests/timings.test.ts`: 88 passed, 0 failed,
  9 files, browser tests included.
- tests/timber-executable.test.tsx checks, for each of the three choices,
  the groups "In use" then "Which Timber"; the Timber in use as
  `role="status"` before the first radio, without the "In use: " prefix;
  the group's line; no legend; "must be the newest Timber release" once;
  no hint sentence twice and each choice's hint one sentence; a relative
  path told as `field-hint error` `role="alert"` (the shared `FieldNote`)
  in place of the hint, named by the field's `aria-describedby`, with no
  `sidebar-error` box and Save held; an empty path with its hint and Save
  held; and, while Timber is looked for, could not be looked for, is too
  old, or is not found, the line still first, as status.
- tests/settings-executable-browser.test.ts, in headless Chrome over the
  mock engine, checks the group titles in order, the status above the
  first choice, no legend, and no row wider than its panel at the default
  window and at 360px; that choosing "A Timber of my own" with the arrow
  keys adds Path under the choices in the same panel without moving them;
  and that a relative path is told under its field with no box, fits at
  360px, and holds Save, and a full path saves and shows in In use.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## Issues board: labels, initials, a List view, and a GitHub Project's Status columns (issue 629)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- Fixtures recorded from real runs, with standard input closed:
  `tests/fixtures/timber-app-issue-lists/open-labels.json` is Timber
  0.4.0's `timber __app-issues open --limit 3 --tracker github` of this
  repository, paths and logins replaced, with each issue's `labels` and a
  null `projectStatus`. `tests/fixtures/timber-app-issue-details/` holds
  Timber main 47c3ba2's `timber __app-issue <key> --details --tracker
  github`: issue 267 of a clone of the Timber repository whose
  `.timber.toml` sets `[github].project`, with six Status options in board
  order (exit 0); issue 629 here, with no Project, Open and Closed (exit
  0); issue 99999, not found (exit 1); and Timber 0.4.0's "error: unknown
  option '--details'" (exit 1, nothing on stdout).
- `bun run test tests/issue-board-views.test.tsx
  tests/issues-board-views-browser.test.ts tests/issue-statuses-parse.test.ts
  tests/issue-statuses.test.ts tests/issue-lists-parse.test.ts
  tests/mock-issue-lists.test.ts tests/issue-trackers.test.ts
  tests/issue-board.test.tsx tests/check-out-pull-request.test.tsx
  tests/custom-filters-board.test.tsx tests/custom-filters-browser.test.ts
  tests/layout.test.ts tests/preferences.test.ts tests/saved-layout.test.ts
  tests/window-memory.test.ts tests/settings-parse.test.ts
  tests/start-work.test.tsx tests/store.test.ts
  tests/issue-trackers-reader.test.ts tests/timings.test.ts
  tests/chops-panel.test.tsx tests/issues-board-parts.test.ts
  tests/issue-tracking-link-browser.test.ts tests/button-look.test.ts`: 508
  passed, 0 failed, 24 files, browser tests included.
- tests/issue-statuses-parse.test.ts reads the recorded details: the
  Project's options in order, Open and Closed without one, Timber's reason
  for a failure, and `unsupported` for 0.4.0; and refuses a record about
  another issue or tracker, with an unknown outcome, a mismatched exit
  code, or a status that cannot be read. tests/issue-statuses.test.ts runs
  the reader against a stand-in Timber, checks that it refuses a key that
  could read as an option and a repository not in the list, and runs the
  real Timber's `--details` read in a temporary repository, which leaves
  its files and refs as they were.
- tests/issue-board-views.test.tsx checks the view remembered per
  repository and written only once chosen, a List for GitHub without a
  Project and a Board otherwise, the Project's columns in order with "No
  status" first, the issue whose details are read, label colors and
  initials, a Project Status colored by its option's category, and the
  sprint's progress, counted by the Project's done column when laid out by
  it; and, rendered over the mock engine,
  the List's rows with labels, initials, the Blocked mark, and each
  issue's actions, a Jira Board with label chips, the sprint bar and its
  words, a GitHub Project's columns read once until Refresh, and the line
  shown for a Timber without `--details` and for a read that failed.
- tests/issues-board-views-browser.test.ts, in headless Chrome over the
  mock engine, checks that a GitHub repository opens as a List whose
  labels sit on one line with a tag color's dot, whose head stays put
  while it scrolls, and whose initials are round; that Board is
  remembered; that a Project's five columns sit side by side with a
  progress bar a quarter full, "1 of 4 done"; and, with the default theme
  applied, that a Jira Board's columns are shaded panels with rounded
  corners, at least 240px wide, whose dots show three colors, and whose
  cards are boxes with a border, 8px apart, with tinted initials.
- Screenshots of the Jira Board in the default dark and light themes were
  compared with the issue's mock by eye: panels, boxed cards, label pills,
  and tinted initials read alike in both.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no function
  worse than on main; the clone groups it lists in mock.ts and store.ts
  are main's lines, none added here.
- Timber main's `__app-issues sprint --tracker github` in the clone with
  `[github].project` answered found, "Iteration 2", with no issues, so the
  match of real Project Status names to the `--details` options is left to
  the hand test.
- Not yet done: trying it by hand on real GitHub (with and without a
  Project), Jira, and Linear.

## Settings, About in Version, Updates, Licenses, and Uninstall groups (issue 601)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test tests/uninstall-panel.test.tsx tests/app-identity.test.tsx
  tests/app-update-view.test.tsx tests/button-look.test.ts
  tests/settings-about-browser.test.ts tests/settings-buttons-browser.test.ts
  tests/settings-layout-browser.test.ts tests/settings-nav.test.ts
  tests/timings.test.ts`: 96 passed, 0 failed, 9 files, browser tests
  included. `bun run test tests/settings-buttons-dark-browser.test.ts
  tests/settings-buttons-light-browser.test.ts`: 12 passed, 0 failed, every
  section at every width in both themes. `bun run test
  tests/markdown-reader.test.tsx tests/restart-prompt.test.tsx
  tests/settings-group.test.tsx tests/timber-choice.test.ts`: all passed.
  After rebasing onto issue 598, which also changed `SettingsSection.tsx`
  (its `related` slot now goes through the shared head), the first nine
  files with tests/agent-status.test.tsx, tests/status-hooks-ui.test.tsx,
  tests/settings-notifications-browser.test.ts,
  tests/settings-group.test.tsx, and tests/restart-prompt.test.tsx: 162
  passed, 0 failed, 14 files. After rebasing onto issue 600, those with
  tests/pull-section.test.tsx and tests/settings-pull-browser.test.ts: 170
  passed, 0 failed, 16 files. After rebasing onto issue 602, those with
  tests/timber-executable.test.tsx, tests/settings-executable-browser.test.ts,
  and tests/timber-choice.test.ts: 189 passed, 0 failed, 19 files, and
  the same again after rebasing onto issue 629.
- tests/app-identity.test.tsx checks the shared header with About's
  description and no form or Save, the groups Version, Updates, Licenses,
  and Uninstall in that order (Updates and Uninstall left out when not
  given), the four license cards in a list named "Licenses" with the
  licenses-folder line as the group's description, and that styles.css has
  no `about-subtitle` and no negative margin on `.about-text`.
  tests/uninstall-panel.test.tsx checks Uninstall as the last group, a
  `danger-zone` described by what uninstalling removes, the panel as one
  element in every state, and the first state saying only what is kept.
  tests/app-update-view.test.tsx checks `.button-row` under Check for
  updates and Restart to update.
- tests/settings-about-browser.test.ts, in headless Chrome over the mock
  engine, checks the header's description, no Save, the four groups top to
  bottom, four cards, and nothing past the panel at the default width and
  at 360px; the Uninstall panel's edge in the error color and Updates' not;
  and the uninstall question in one row of its panel, focus on Cancel,
  Uninstall and quit at the right, and Cancel giving the focus back to
  Uninstall Timber.
- The section was looked at in headless Chrome over the mock engine at
  1300x1400 in Timber Dark, before and during the uninstall question, and
  at 360px wide. The update banner, with the mock finding 0.2.0, was looked
  at too: with no top margin on its buttons, Later and Restart to update sit
  8px from its top and 8px from its bottom.
- With About in `.dialog-fields`, the "Also forget the saved repository
  list" box takes the label size and weight every other section gives a
  check, and the text above Check for updates sits 10px from it, with no
  negative margin.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## Settings, Machine and Repository: File first, provider cards, shared group style (issue 603)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- `bun run test` on tests/timber-settings.test.tsx,
  tests/timber-settings-format.test.ts, tests/timber-sections-parts.test.ts,
  tests/setup-wizard-fields.test.tsx, tests/setup-wizard.test.ts,
  tests/setup-wizard-dialog-parts.test.ts, tests/repository-menu.test.tsx,
  tests/repository-menu-format.test.ts, tests/app.test.tsx,
  tests/repository-groups-sidebar.test.tsx, tests/settings-timber-browser.test.ts,
  tests/jira-token-browser.test.ts, tests/issue-tracking-link-browser.test.ts,
  tests/workflow-settings-browser.test.ts,
  tests/settings-editor-links-browser.test.ts,
  tests/menu-tooltips-browser.test.ts, tests/sidebar-icons-browser.test.ts,
  tests/timings.test.ts, and every other test file that imports
  `TimberSections`, `SettingsDialog`, `repository-menu-format`,
  `sidebar-groups`, or `timber-settings-format`: all passed, browser tests
  included. As Settings now gives the keyboard back to what opened it,
  every tests/*settings*browser*, tests/*focus*, and
  tests/*dialog*browser* file was run too: 158 passed, 0 failed, 28 files.
- CI's first run failed one test this list missed:
  tests/repository-groups-browser.test.ts lists a grouped repository's
  menu, now with Settings... before Remove from the list. With it, and
  tests/done-dialog.test.tsx, tests/tag-color-picker-browser.test.ts,
  tests/workspace-actions.test.ts, tests/worktree-tags-ui.test.tsx,
  tests/clean-up-merged.test.tsx, and
  tests/repository-groups-sidebar.test.tsx, every test file that names the
  repository menu was run: all passed.
- tests/setup-wizard-fields.test.tsx pins the markup of `LauncherFields`,
  `GitFields`, `ScriptsFields`, and `TrackingFields` as the setup wizard
  draws them, recorded from main before this change
  (tests/fixtures/setup-wizard-fields/markup.json); the only difference
  allowed is the provider headings' class, `wizard-subtitle` in place of
  `timber-subtitle`, and React's generated ids are compared by order.
  Workflow cards use `workflow-card-text` and `workflow-card-actions`.
- tests/timber-settings.test.tsx checks a Timber group drawn as a settings
  group (heading, line, fields, then Save runs and Save), the Editor line
  describing it, Branch, remote, and folder's and Scripts' lines said once,
  Issue tracking's panel and three cards with the login below, the Jira
  site's hint describing the choice, New workflow above a card per
  workflow, a refused card marked, the setup command list's own hint, and
  no repeat of the Workflows line. tests/timber-settings-format.test.ts
  checks the page texts and that styles.css has none of the old
  `timber-block-title`, `timber-subtitle`, `timber-head`, or workflow row
  rules.
- tests/settings-timber-browser.test.ts, in headless Chrome over the mock
  engine, checks Machine's header, File first with its line said once and
  Set up Timber and Read again, the seven groups top to bottom, six Saves,
  everything inside the section at the default width and at 360px, also
  with the tracked-file box, the Jira site set here, and the workflow form
  open (above the cards, its Name with the keyboard), File alone with one
  Read again when Timber cannot read the file, Issue tracking's cards, a
  Branch, remote, and folder save through Timber, and
  Settings... in a repository's menu, from its More button and its
  right-click, opening Repository on it with the picker in the header,
  with Escape and the Close button giving the keyboard back to its header.
- The Repository page was looked at in headless Chrome over the mock
  engine at 1280x1000, top to bottom.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0; the three
  complexity warnings it lists are main's.
- No em dashes in the changed files.
- Not run: the desktop window, a screen reader, Windows, and macOS.

## A workflow's own agent sleeps and snoozes like an arena attempt's (issue 640)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- tests/session-layout.test.ts, "a workflow's own agent (issue 640)":
  a Claude Code started by a workflow's own command is sleepable and sleeps
  by hand as its agent typed into a Terminal chip, with its chip's name, in
  the conversation of its own process, reading only its own process; its
  worktree snoozes, the idle timer puts it to sleep, and the sleeping chip
  is in the file after a quit; one whose conversation cannot be found (a
  Codex with a prompt among its arguments), that runs another program, or
  whose program is unknown stays running with the reason that names the
  workflow; a Codex with nothing after its name, alone, is found by the
  search; two of one program in one worktree never trade (each by its own
  process, one found for both kept for neither, two Codex never searched);
  beside a Settings Claude Code each keeps its own conversation; a
  workflow that runs a Settings agent sleeps as that agent; at quit a
  running one is not saved and its process is not read; and
  `readsAsTyped`, the shared decision.
- tests/terminals.test.ts, "a workflow's own agent (issue 640)": the
  session is marked with its workflow and its chip's name while the agent
  runs, and neither once a shell goes on; a workflow that starts a
  Settings agent is not marked. Under "an agent typed into a terminal", a
  workflow's own agent put to sleep comes back as `claude --resume <id>`
  with nothing of the workflow's command, under its chip's name.
- tests/sleep-window.test.tsx, "a workflow's own agent in the mock (issue
  640)": in the mock engine it sleeps as a typed chip with its name and
  conversation, kept after a restart, and Start keeps the name; its
  worktree snoozes; an unknown program is kept with the workflow's reason.
- `bun run test` on tests/ports.test.ts, tests/store.test.ts,
  tests/cli-first-setup.test.ts, tests/terminals-windows.test.ts,
  tests/chops.test.ts, tests/rebase-agent.test.ts,
  tests/editor-session.test.ts, tests/handoffs.test.ts,
  tests/session-naming.test.ts, tests/session-layout-split.test.ts,
  tests/launch-listing.test.ts, tests/editor-launch.test.ts,
  tests/terminals.test.ts, tests/worktree-setup-session.test.ts,
  tests/mock-terminals.test.ts, tests/session-layout.test.ts,
  tests/workflow-agent-session.test.ts, tests/session-sleep.test.ts,
  tests/status-files.test.ts, tests/sleep-window.test.tsx,
  tests/arenas-view.test.tsx, tests/new-worktree-workflow.test.tsx, and
  tests/idle-sleep.test.ts: all pass.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- No em dashes in the changed files.
- Not run: a real workflow agent in the desktop window, macOS, and Windows.

## Phone home-screen app and HTTPS through Tailscale (issue 459)

Run on Linux x64 with Bun 1.4.2, on 2026-12-02:

- `bun run test tests/phone-page-browser.test.ts tests/phone-bridge.test.ts
  tests/phone-pairing.test.ts tests/phone-offer.test.ts
  tests/phone-mock.test.ts tests/phone-section.test.tsx
  tests/tailscale.test.ts tests/phone-secure.test.ts tests/store.test.ts
  tests/phone-saved-desktop.test.ts tests/phone-app-parts.test.ts
  tests/phone-appearance.test.ts tests/phone-socket-engine.test.ts
  tests/phone-live-browser.test.ts`: 311 passed, 0 failed, none skipped
  (Chrome and openssl were found). They cover:
  - the built page linking the manifest and the Apple tags, and the bridge
    serving the manifest as `application/manifest+json` and the icons as
    PNG;
  - pairing in headless Chrome at phone size by typing the short code on
    Welcome: Confirm shows the desktop's fingerprint, Pair pairs, and a
    wrong code is refused by the desktop;
  - `GET /offer` answering the key, device id, and name with no token or
    code, 404 with no offer, and the code voided after 10 wrong tries while
    the QR token still pairs;
  - the https listener, with a certificate made by openssl at test time for
    `timber.test` (no key is committed): Chrome, with `timber.test` mapped
    to 127.0.0.1, opens the https link, `isSecureContext` is true, and the
    page pairs and shows Live over wss, while `http://timber.test` on the
    plain listener is not a secure context;
  - plain http on the LAN listener pairing and working as before;
  - `tailscale status --json` read for every state, and `tailscale cert`
    run with a stand-in spawn, with the folder and files made 0700 and 0600.
- `bun run typecheck`, `bun run typecheck:desktop`: no errors.
- `bun run check:fallow`: no issues.
- `bun run build:phone`: `dist-phone/` holds `manifest.webmanifest`,
  `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, and
  `apple-touch-icon.png`.
- No em dashes in the change.
- Not run then: a real tailnet (tailscaled was not running here), macOS,
  and Windows.

Then on a real tailnet, on 2026-12-04, Linux x64 (Fedora) with Bun 1.4.5
and Tailscale 1.102.5, the desktop and an iPhone on the same personal
tailnet with MagicDNS and HTTPS certificates on:

- `tailscale cert` as the operator user, without sudo, wrote a Let's
  Encrypt certificate for the machine's `ts.net` name, valid three months.
- `bun run start`, Settings, Phone, Let phones connect: the log said `Phone
  bridge on at <LAN address>:7420.` and `Phone bridge on over https at
  <Tailscale address>:7420.`, both listeners were up, and `phone-tls/` was
  0700 with the certificate and key 0600.
- The iPhone, with the Tailscale app on, paired over the HTTPS address and
  stayed connected: an established connection from the phone's Tailscale
  address to the https listener, and the phone listed in Settings, Phone.
  It paired twice, once in Safari and once from the home-screen icon,
  which keeps its own storage.
- After the rebase onto main with issue 450, the same iPhone in Chrome,
  paired by scanning the QR code over the HTTPS address, opened a terminal
  session from the desktop and its output and typing worked through
  Tailscale. CI on that commit passed every job (tests, Windows, build,
  typecheck, Fallow with coverage).
- Found while setting up, now in docs/phone.md and the README: `tailscale
  up` refuses until the existing non-default flags are repeated; the login
  page offers to create an organization tailnet, which would split the
  devices; the machine's name goes into the public certificate logs.
- Still for a person, to be recorded here:
  - Android: Install app over the HTTPS address opens full screen, and
    pairing inside it works; over plain http it is a shortcut to a tab.
  - iPhone on mobile data with the Wi-Fi off, and over the plain http Wi-Fi
    address, both confirmed separately.

## Issues board: search, Label and Blocked filters, and filter by person (issue 630)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- Fixtures recorded from real runs, with standard input closed, paths
  written `/work/...`: `open-label.json` is the installed Timber 0.4.0's
  `timber __app-issues open --tracker github --limit 2 "--label=area:
  agents"` in this repository (found, cut off, exit 0);
  `open-label-none.json` is `open --tracker github
  --label=zz-no-such-label` (none, exit 0); and
  `unknown-label-option-0.2.0.stderr` is Timber 0.2.0's standard error
  for `open --label=bug`, run from its v0.2.0 source with Bun ("error:
  unknown option '--label=bug'", exit 1, nothing on stdout). The record
  of a labelled list does not name the label.
- The app's reader, `listIssues` in src/bun/issue-lists.ts, run with Bun
  against the installed Timber 0.4.0 and real trackers, outside the
  window: on GitHub (this repository) Open issues found 30, not cut off,
  a label of one of them found 8, each carrying it, and an unknown label
  none; on a Jira project with `[jira].board` and `[jira].project` Open
  issues found 50, cut off, a label of one of them, asked in upper case,
  found 15, whole, each carrying it, and an unknown label none; and
  Timber 0.2.0 answered unsupported with "This Timber cannot ask the
  tracker for a label's open issues. Timber 0.3.0 or newer can." No
  repository on this machine has `[linear]` set up, so Linear was not
  tried, and `--label` with `--board-filter` was not run on a real Timber,
  since 0.4.0 has no `--board-filter`.
- `bun run test tests/quick-filters.test.ts
  tests/quick-filters-board.test.tsx tests/quick-filters-browser.test.ts
  tests/issue-lists.test.ts tests/issue-lists-parse.test.ts
  tests/mock-issue-lists.test.ts tests/issue-board.test.tsx
  tests/issue-board-views.test.tsx tests/issues-board-views-browser.test.ts
  tests/custom-filters-board.test.tsx tests/custom-filters-browser.test.ts
  tests/layout.test.ts tests/preferences.test.ts tests/saved-layout.test.ts
  tests/window-memory.test.ts tests/settings-parse.test.ts
  tests/shell.test.ts tests/repository-list.test.ts
  tests/force-pushes.test.ts tests/timings.test.ts
  tests/issues-board-parts.test.ts tests/store.test.ts`: 504 passed, 0
  failed, 22 files, browser tests included.
- tests/quick-filters.test.ts checks search by any part of a key and by
  title words, a
  label without case, Blocked, people or'd with Unassigned, every kind
  and'ed, the label and person choices keeping a chosen one, the layout
  read leniently, remembered, compared, and forgotten, when the tracker is
  asked about a label (Open issues cut off only, never a GitHub name with
  a comma), its own key, and what shows while it is read, after it
  answered, and when it failed or this Timber has no `--label`.
- tests/issue-lists-parse.test.ts checks `--label=<name>` only on `open`,
  before any `--board-filter`, Timber's name rule, the recorded labelled
  answers, and telling a Timber without `--label`. tests/issue-lists.test.ts
  runs a stand-in Timber for the arguments, a name starting with `-`, a
  label beside custom filters, and 0.2.0's error read as unsupported; the
  lister refuses a bad name or a label on another list without running
  Timber; and the mock engine matches without case, records the label, and
  acts out a Timber without it.
- tests/quick-filters-board.test.tsx renders the board over the mock
  engine: the controls after the toggles, the narrowed rows and "Showing 3
  of 5", the filters in the settings file, "No issues match these
  filters", Clear filters leaving the toggles alone, a label on a cut-off
  Open list read once with its own read and again on Refresh, not on
  search, a label chosen first read once the board moves to a cut-off
  Open list, a Timber without `--label` keeping the board with a line saying
  what it needs, and Label and Blocked disabled with why when every issue's
  are unknown.
- tests/quick-filters-browser.test.ts, in headless Chrome over the mock
  engine, reaches every control with Tab in order, then by keyboard alone
  types a search, chooses a label with the arrow keys, turns Blocked on,
  and presses Unassigned and a person, narrowing to one issue; Clear
  filters by Enter brings all five back with the keyboard in the search
  box. At 600 pixels wide every control stays inside the board.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, nothing
  worse than main. It lists `checkedListRequest` and `issuesBody` as new
  by a static CRAP estimate (warn only), with no coverage measured.
- No em dashes in the changed files.
- Not yet done: trying it by hand in the desktop window on real GitHub,
  Jira, and Linear boards.

## The quit sequence in a tested module (issue 474)

On 2026-12-04, on Linux x64 with Bun 1.4.5, on a GNOME Wayland desktop
(the window on XWayland, `DISPLAY=:1`):

- tests/shutdown.test.ts: with the real quit guard, a session running and
  the window showing the question that nobody answers, `before-quit` is
  vetoed, the guard is asked once per request, and no step runs and no
  folder closes, also on a second request; once the person agrees, the
  quit the guard starts goes ahead and runs every step; every step runs
  in the quit order, the save before the kill; a folder ready before the
  quit closes only at quit, at its place in the order, and one ready only
  after quitting began closes at once; a second allowed quit request does
  not throw or veto and runs every step again; the two steps that answer
  a promise are started and not waited for; a step that throws stops the
  steps after it, as before the move; and a folder closed at once after
  quitting began is closed again by a second allowed quit, as before.
- `bun run test tests/shutdown.test.ts tests/quit-guard.test.ts
  tests/timings.test.ts`: all pass.
- `bun run typecheck`, `bun run typecheck:desktop`, and
  `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- Quitting the real app with a live session, on this branch and on
  `origin/main` (229a1d8) for comparison, through a script kept out of the
  repository: a temporary repository with an empty `.timber.toml`, a
  temporary `XDG_CONFIG_HOME` whose `sessions.json` saved one terminal
  chip for its primary checkout, marked `"missed": 1`, and `bun run start`
  with `TIMBER_APP_REPOS` naming the repository, started with `setsid` in
  a process group of its own. The saved chip started at launch: a bash
  with the repository as its working folder ran in a session of its own
  (the pseudo terminal's); its pid was recorded on this branch, and the
  output kept from the `main` run does not show it. The app made a
  `timber-app-handoff-*` and a `timber-app-status-*` folder in
  `XDG_RUNTIME_DIR`. Then SIGTERM went to the whole process group, as
  `timeout` sends it. Electrobun stopped its GTK event loop
  (`[stopEventLoop]` in the log), so the window could not answer the
  question in two seconds, and the quit guard went ahead. On both builds:
  the whole group was gone after about 4 seconds; on this branch the
  recorded bash was gone too; both runtime folders were removed, which is the late
  folder close; and `sessions.json` was written again at quit with the
  terminal chip and without `"missed": 1`, so the save ran before the
  session ended. No window was looked at by a person.
- No em dashes in the changed files.
- Not run: the quit question answered by a person in the real window
  (Quit, Keep running), quitting while an update restarts the app, macOS,
  and Windows.

## A workflow's wrapper agent and a typed agent's own config folder sleep and come back

On 2026-12-04, on Linux x64 with Bun 1.4.5. A workflow whose command was a
`claude-personal` script (`CLAUDE_CONFIG_DIR="$HOME/.claude-personal" exec
claude "$@"`) stayed awake with "It runs the implement workflow's own
command, and Timber could not find that agent's conversation.": the
command named no agent, and its folder was not the app's.

- tests/session-layout.test.ts: a wrapper that names no agent sleeps as the
  agent it runs, with the folder it set, looking for the conversation only
  there; one in the app's own folder saves no folder; a wrapper that runs
  no known agent stays awake with the workflow's reason; a typed agent in
  a folder of its own is saved with it; `readsAsTyped` reads a workflow's
  wrapper but never an attempt with no program.
- tests/terminals.test.ts, "an agent typed into a terminal": one with a
  folder of its own comes back as `claude --resume <id>` with
  `CLAUDE_CONFIG_DIR` set to it; one without leaves it as the app has it.
- tests/saved-sessions-parse.test.ts: the folder is read back only as a
  full path on one line and never beside a row, and saved only without a
  row.

## Issues board: an issue's details panel, and posting a comment (issue 632)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- Fixtures, with standard input closed:
  `tests/fixtures/timber-app-issue-details/github-comments.json` is Timber
  main d0a4b64's `timber __app-issue 526 --details --tracker github` of
  this repository, run with Bun from source (exit 0, one comment), the
  login and name replaced. `jira.json` and `linear.json` are made up in the shape
  Timber main d0a4b64 printed for a real Jira issue and a real Linear
  issue, whose text does not belong in this repository.
- `bun run test tests/issue-details-parse.test.ts tests/issue-details.test.ts
  tests/issue-details-panel.test.ts tests/issue-details-view.test.tsx
  tests/issue-details-browser.test.ts
  tests/issue-statuses-parse.test.ts tests/issue-statuses.test.ts
  tests/bots.test.ts tests/bot-lifecycle.test.ts tests/issue-board.test.tsx
  tests/issue-board-views.test.tsx tests/issues-board-views-browser.test.ts
  tests/custom-filters-board.test.tsx tests/quick-filters-board.test.tsx
  tests/markdown-reader.test.tsx tests/markdown-format.test.ts
  tests/store.test.ts tests/start-work.test.tsx tests/timings.test.ts`: 437
  passed, 0 failed, 19 files, browser tests included.
- tests/issue-details-parse.test.ts reads a GitHub issue with a comment,
  its author and time, and a Markdown description with its line breaks; a
  Jira issue with a priority, a comment with a line break, and one by
  nobody known; a Linear issue with no description, priority, assignee, or
  comments; a Project Status; older comments; not found; and
  `unsupported` for Timber 0.4.0. It refuses a record about another issue
  and one with a comment, description, priority, title, author, or
  `moreComments` that cannot be read, and keeps an unreadable time as
  null. tests/issue-details.test.ts runs the main process's reader against
  a stand-in Timber (arguments, folder, standard input closed, 0.4.0, a
  run stopped after its time), refuses a repository not in the list and a
  key that could read as an option without running Timber, checks the
  mock's samples, that a comment the update took is listed by the next
  read of that issue only, and that one `setDetailsOption(false)` acts
  out an older Timber for both reads, and runs the real Timber on PATH
  (0.4.0) in a temporary repository, which leaves its files and refs as
  they were. tests/issue-details-panel.test.ts checks the chips before and
  after the read, the command shown, the panel's words, `commentOutcome`,
  `detailsHere` (a GitHub issue of another repository, a pull request, or
  no GitHub remote is not read here), that only the newest read's answer
  lands, that a card of another repository with the same number is not
  the one shown, and that a found record of another repository is refused.
  tests/issue-details-view.test.tsx draws the window over the mock engine:
  the panel's description, chips, labels, comments, and command, the row
  and title marked; a blocked issue's blockers, one opened in the panel;
  the older-comments line, no description, and no comments; Refresh
  reading the panel again and a failed read keeping the details; a second
  Comment while one posts running nothing, the posted comment shown after
  the read again; a Timber without `--details`; Close; and a GitHub card
  of another repository with the same number opening in the browser,
  never marked shown.
- tests/issue-details-browser.test.ts, in headless Chrome over the mock
  engine, checks that a List title opens the panel beside the board's body,
  inside the window, in the mock's order, with the keyboard on its title,
  the row marked shown, the description rendered, the chips, the comments,
  the command under the box, and Comment off while the box is empty; that
  posting from a Board runs `updateIssue` once with `{ tracker: "github",
  comment }`, empties the box, says "Comment posted.", and shows the
  comment after the read again; that a stopped run keeps the draft and
  says it may have been posted; that Escape closes the panel and gives the
  keyboard back to the title; and that a Timber without `--details` keeps
  the title and chips, says what it needs, and shows no comment box.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: verdict pass, no
  complexity or duplication added. It counts one styling warning as
  introduced, the duplicate `.backups-title` and `.ports-group-title`
  rules, which are identical on main and not changed here.
- The main process's `readIssueDetails` (src/bun/issue-details.ts), run
  from a script with Timber main d0a4b64 against real trackers, read only:
  GitHub issues 526 (one comment, author and time) and 632 of this
  repository, Open and Closed as statuses; a real Jira issue, priority
  Medium, nine transition targets, one comment with author and time; a
  real Linear issue, seven states, no comments; GitHub 99999, not found.
  The same script with Timber 0.4.0 answered `unsupported` with the
  panel's message.
- Not yet done: the panel and posting a comment by hand in the real app on
  real GitHub, Jira, and Linear boards. Posting writes to the tracker, so
  it waits for the issues to comment on to be chosen.

## Issues board: assigning and reassigning issues (issue 633)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- Fixtures, with standard input closed, local folders written `/work/...`
  and GitHub logins replaced: `people-github.json`,
  `people-jira-sign-in-needed.json`, and
  `people-linear-not-configured.json` in
  `tests/fixtures/timber-app-issue-lists` are Timber main d0a4b64's
  `timber __app-issues people --tracker <tracker>`, run with Bun from
  source; `people-unknown-query-0.4.0.json` is the released 0.4.0's.
  `issue-update-assignee-bad-id.json` and
  `unknown-assignee-option-0.4.0.stderr` in
  `tests/fixtures/timber-app-bot` are main's answer to an `--assignee` the
  tracker refuses and 0.4.0's refusal of the option. The found Jira and
  Linear people, `issue-update-assignee-set.json`, and
  `issue-update-assignee-unknown.json` are written to Timber's contract,
  since assigning writes to a real tracker.
- `bun run test tests/bots.test.ts tests/bot-lifecycle.test.ts tests/issue-people-parse.test.ts tests/issue-lists.test.ts tests/mock-issue-lists.test.ts tests/issue-assign-format.test.ts tests/issue-assign-view.test.tsx tests/issue-assign-browser.test.ts tests/issue-details-parse.test.ts tests/issue-details.test.ts tests/issue-details-panel.test.ts tests/issue-details-view.test.tsx tests/issue-details-browser.test.ts tests/issue-board.test.tsx tests/issue-board-views.test.tsx tests/issues-board-views-browser.test.ts tests/custom-filters-board.test.tsx tests/quick-filters.test.ts tests/quick-filters-board.test.tsx tests/quick-filters-browser.test.ts tests/start-work.test.tsx tests/mock-commands.test.ts tests/worktree-commands.test.ts tests/check-out-pull-request.test.tsx tests/issue-suggestions.test.ts tests/new-worktree-suggestions.test.tsx tests/store.test.ts tests/mock.test.ts tests/timings.test.ts`: 669 passed, 0 failed, 29 files, browser tests
  included.
- tests/issue-lists.test.ts runs the real Timber on PATH in a temporary
  repository, once with 0.4.0 (people `unsupported`) and once with main
  d0a4b64 through a wrapper on PATH (Linear `not-configured`, Jira
  failed), and both leave its files and refs as they were.
- tests/issue-people-parse.test.ts reads the people records, a person
  listed twice, a blank name, a cut-off list, why a tracker could not list
  them, 0.4.0 as unsupported, and refuses records that disagree.
  tests/bots.test.ts reads `--assignee` in the command and the record's
  `assignee` part, and 0.4.0's "unknown option" as unsupported.
  tests/issue-assign-format.test.ts checks the menu (people, Me, Unassigned,
  the current one checked only when one name matches, the notes), the
  commands shown, and every toast. tests/issue-assign-view.test.tsx draws the
  List's menu button, a card's Assign to me with its command, the panel's
  Assignee chip, no assigning for a GitHub issue of another repository, one
  assignment at a time with the board and panel read again, and a Timber
  without `people` or `--assignee`. tests/issue-assign-browser.test.ts, in
  headless Chrome, checks that the menu takes the keyboard on who has it now,
  keeps its place when the people arrive, shows each entry's command, that
  Enter assigns once and gives the keyboard back to the button, and that
  Escape in the panel's menu leaves the panel open.
  tests/start-work.test.tsx checks Start work on someone else's issue: the
  box unticked passes no assign option, ticked passes `--reassign`, and
  Timber's refusal of `--assign` shows the box.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn,
  nothing introduced; four existing functions each gained one branch
  (`create` in src/bun/worktree-commands.ts, `issueUpdateOptions` and
  `readUpdateDetail` in src/shared/bots.ts, `run` in start-work-model.ts).
- The details panel (issue 632) let its visually hidden comment label stick
  out below a short window, so the whole window scrolled: the panel is now
  its positioned box. tests/issue-details-browser.test.ts opens the panel
  in a window 480 pixels high and checks that the page stays 480 pixels
  while the panel scrolls; it failed with 766 before the fix. The menu's
  keys are the pure `assigneeMenuKey`, tested in
  tests/issue-assign-format.test.ts, since CI's Fallow audit scores the key
  handler by unit test coverage, which the browser tests do not give.
- Not yet done: assigning, reassigning, and Start work's replace box by hand
  in the real app on real GitHub, Jira, and Linear boards. They write to the
  tracker, so the person who owns those boards does them before merging.

## Issues board: drag a card to change its status, with the command shown on the column (issue 631)

On 2026-12-04, on Linux x64 with Bun 1.4.5:

- Fixtures, with standard input closed and no login: in
  `tests/fixtures/timber-app-bot/`, `any-direction-probe-github-main.stdout`,
  `-jira-` and `-linear-` are Timber main d0a4b64's `timber
  __app-issue-update --tracker=<tracker> --any-direction -- <key>`, run with
  Bun from source (exit 1, a failed record, "--any-direction needs
  --status.", nothing contacted); `unknown-any-direction-0.4.0.stderr` is
  Timber 0.4.0's answer to the same (exit 1, no record). The existing
  `unknown-issue-update-0.2.0.stderr` stands for 0.2.0.
- `bun run test tests/card-drag.test.ts tests/issue-moves-parse.test.ts tests/issue-moves.test.ts
  tests/issue-move-format.test.ts tests/issue-moves-board.test.tsx
  tests/issue-moves-browser.test.ts tests/bots.test.ts tests/store.test.ts
  tests/issue-board.test.tsx tests/issue-board-views.test.tsx
  tests/quick-filters-board.test.tsx tests/custom-filters-board.test.tsx
  tests/issue-details-view.test.tsx tests/issue-details-panel.test.ts
  tests/issue-details.test.ts tests/issue-statuses.test.ts
  tests/issues-board-views-browser.test.ts tests/issue-details-browser.test.ts
  tests/quick-filters-browser.test.ts tests/custom-filters-browser.test.ts
  tests/issue-lists.test.ts tests/bot-lifecycle.test.ts
  tests/bot-runner-browser.test.ts tests/bots-browser.test.ts
  tests/timings.test.ts`: every test passed, browser tests included.
- tests/issue-moves-parse.test.ts reads the probe from the fixtures as
  moving both ways on every tracker (main), forward only (0.4.0), and not
  at all (0.2.0), and anything else as a failure; checks the update and
  the command of a move with and without `--any-direction`, `readMove`
  for moved, already there, already further, and a failure, a move sent
  to 0.4.0 read as unsupported with the board's words, and that bots'
  events never carry `anyDirection`. tests/issue-moves.test.ts runs the
  main process's probe against stand-ins (arguments, folder, standard
  input closed, a run stopped after its time), refuses a repository not in
  the list without running Timber, acts the mock's moves out, and runs the
  real Timber on PATH (0.4.0) in a temporary repository, which leaves its
  files and refs as they were. tests/issue-move-format.test.ts checks
  `moveChoices` (reading, each reason for none, targets with commands,
  forward-only blocks on Jira and on a closed GitHub issue, GitHub with a
  Project whose options the Board did not read), the columns and drops,
  the board's move state, and what Refresh forgets.
  tests/card-drag.test.ts checks when a press drags and a release drops,
  and what a column shows while a card is dragged. tests/issue-moves-board.test.tsx
  drives the store over the mock engine: each read once, a move drawn in
  its new column while it runs and after the read again, a failure put
  back with an alert, a forward-only move without the option, an
  unsupported Timber moving nothing, a newer Timber noticed after
  Refresh, two quick moves whose reads go one after another (this test
  fails with the reads run as before), and the Move to buttons on cards
  and List rows.
- tests/issue-moves-browser.test.ts, in headless Chrome over the mock
  engine, drags a card on a GitHub Project board over another column,
  which alone shows `timber __app-issue-update --tracker=github
  --status=In review --any-direction -- 41`, drops it, and sees it moved,
  "Moved #41 to In review.", no details opened, and the next click
  heard; drops one on its own column, which says it is here and moves
  nothing; moves a done issue back from the keyboard through its Move to
  menu, which lists each status with its command and keeps the keyboard
  on the button; puts a refused move back with Timber's reason as an
  alert; on Jira drags a card over In progress, which offers In
  Progress and In Review, each with its own command; and in a fresh
  window with a forward-only Timber shows every status behind TIM-70
  disabled with the reason, then after Refresh with a Timber without the
  command says what it needs.
- The main process's probe, `readMoveSupportIn` in a script against a
  scratch repository: Timber main d0a4b64 (from source) answered
  `any-direction` on GitHub, Jira, and Linear, and the installed 0.4.0
  `forward-only` on each.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, only
  inherited findings. `bun run test --coverage` over these files with
  `fallow --skip dupes`: no function of the new or changed board files
  scores CRAP 30 or more.
- Not yet done: moving issues by hand in the real app on real GitHub,
  Jira, and Linear boards, with a Timber built from main. A move writes
  to the tracker, so it waits for the issues to move to be chosen.
- After a hand test on 2026-12-04 (a Jira column offered one place per
  status, and nothing showed that a card could be carried), a Jira or
  Linear Board has one column per status and a drop on a column moves the
  issue there; the column under the pointer alone shows the command or
  why not, a refused drop says why, a card that can move shows the grab
  cursor, and the Move to button shows on hover or keyboard focus. Which
  moves Timber makes and the board's statuses are read as soon as a list
  shows. `bun run test` of the 31 files that render or read the board
  (`grep -lE "openBoard|setIssueList|issue-card|issue-row|listIssues|updateIssue|IssuesBoard|IssueColumns|boardColumns|issue-view-format|issue-move"
  tests/*.test.ts tests/*.test.tsx`) with tests/card-drag.test.ts,
  tests/theme.test.ts, tests/store.test.ts, tests/timings.test.ts,
  tests/arena-issue-suggestions-browser.test.ts, and
  tests/issue-suggestions.test.ts: 702 passed, 0 failed.
  tests/issue-moves-browser.test.ts now drags a card on a Jira board,
  whose columns are To Do, Selected for Dev, In Progress, In Review, Done,
  and Won't Do, onto In Review, which alone shows its command, and drops
  it there; drags TIM-80 onto To Do when the statuses read for it leave To
  Do out, which says "Jira offers no move from In Progress to To Do for
  TIM-80." on the column and after the drop, and runs nothing; and reads
  the computed cursor (`grab`, then `grabbing`) and the hidden Move to
  button. tests/issue-moves-board.test.tsx checks the reads made as a list
  shows and that the columns are the same after a move and its read.
  `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: each exit 0. Coverage over the unit
  files with `fallow --skip dupes`: no changed function scores CRAP 30 or
  more.

## Phone: new worktree, shell, setup, rebase and pull request (issue 455)

Run on Linux x64 with Bun 1.4.5, with Chrome for the browser tests:

- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run test` with tests/phone-action-plan.test.ts,
  tests/phone-action-screens.test.tsx, tests/phone-actions-browser.test.ts,
  tests/phone-action-params.test.ts, tests/phone-appearance.test.ts,
  tests/phone-commit-screens.test.tsx, tests/phone-app-parts.test.ts,
  tests/phone-commit-plan.test.ts, tests/phone-handlers.test.ts,
  tests/phone-bridge.test.ts, tests/phone-writes.test.ts,
  tests/phone-page-browser.test.ts, tests/phone-commit-browser.test.ts,
  tests/phone-live-browser.test.ts, tests/phone-demo-engine.test.ts,
  tests/phone-mock.test.ts, tests/phone-terminal-browser.test.ts,
  tests/phone-format.test.ts, tests/phone-socket-engine.test.ts,
  tests/setup-wait.test.ts, and tests/timings.test.ts, 21 files: 300
  passed, 0 failed.
- tests/phone-action-plan.test.ts: `timber new` equals the desktop's
  `shownCommand` for the same name (empty, padded, and typed), the setup
  command equals `setupCommand` of the Run setup dialog, and the pull request
  command equals `pullRequestCommandFor`; the Rebase sheet's title, notes
  (the rewrite note, and the local-changes note only with local changes),
  command, and folder reason; Create worktree through a fake desktop: tag,
  setup beside an agent that does not wait; an agent that waits for setup
  returned as a wait while the run ends at once; `followSetup` opening the
  agent after exit 0 and clearing the notice, holding it back with the
  desktop's words after exit code 1 or a closed session, and dropping it with
  a notice when the engine is replaced, each stopping its listener; an agent
  with no setup session starting at once; Work setting no tag, no
  agent or shell in a worktree that was already there, a refusal, a failure
  after the worktree was made, and a call with no answer; each ending of
  `timber rebase` (rebased, up to date, conflicts with their files and a
  shell, refused, failed, did not run, no answer) and of `timber pr` (created
  and already open with their link, refused, failed, no answer).
- tests/phone-setup-waits.test.ts: a run with no wait never ends another
  worktree's wait, notes and live lines show together, `dropAll` ends every
  wait and leaves no listener, an engine no longer the page's is not waited
  on, and `seen` keeps the lines of waits still on. tests/phone-action-plan.test.ts
  also checks a setup that ended before the listener was attached (exit 0
  starts the agent, exit 2 or a closed session holds it back).
- tests/phone-action-params.test.ts: `openTerminal` refuses every key of the
  desktop's `OpenTerminalRequest` other than a shell, an agent, or setup with
  no workflow.
- tests/phone-actions-browser.test.ts, in the demo in headless Chrome at a
  phone's size: the Actions rows; Open a shell goes to a terminal; New
  worktree shows the 18px title, a 44px Name field, 40px chips with radius
  10, the chosen chip's 2px border, the setup switch on, the command
  following the name; Create worktree with the Review tag shows the new row
  with its tag on Workspace; with a shell it opens the setup and shell
  sessions in the new worktree; Rebase, Run setup, and Open pull request show
  the desktop's command, run, and the pull request's link has
  `target="_blank"` and `rel="noopener noreferrer"`.
- The changes also hold the desktop-side handlers: tests/phone-handlers.test.ts
  and tests/phone-writes.test.ts (see issue 455, Part A).
- Not run: a real phone against a real desktop, an agent that waits for setup
  in the real app (it is run through a fake desktop and the mock), and
  Windows and macOS.

## Settings: clearer groups in the list, and a search (issue 660)

On 2026-12-05, on Linux x64 with Bun 1.4.5 and headless Chrome:

- The approved mock was drawn in the app over the mock engine, dark theme,
  and the built list and search were compared with it by eye at 1100 by
  760 and at 400 by 760 (the narrow layout: the search on its own row, the
  sections in a wrapping row without headings, indent, or rule).
- `bun run test tests/settings-search-format.test.ts
  tests/settings-search-target.test.ts tests/settings-search-view.test.tsx
  tests/settings-search-browser.test.ts tests/settings-nav.test.ts
  tests/shortcuts-section.test.tsx tests/shortcuts.test.ts
  tests/app-shell.test.tsx tests/agents.test.tsx tests/chops-section.test.tsx
  tests/open-in-editor.test.tsx tests/issue-tracking-link-browser.test.ts
  tests/issue-search.test.ts tests/issue-search-parse.test.ts
  tests/shared-issue-search-split.test.ts tests/timings.test.ts` and every
  `tests/settings-*-browser.test.ts`, with the other tests that import the
  changed modules (51 files): every test passed, browser tests included.
- tests/settings-search-format.test.ts checks matching (nothing typed,
  case, every word in any order, words on the group, section, and list's
  group with one in the label, sections first, About with no place,
  Timber's Machine and Repository, shortcuts, no match, unique keys), the
  marks and their pieces, the count words, the key hint, the field's keys
  and applying them, Ctrl+F and Cmd+F with each
  modifier and place, and that every section lists something, each label
  once in its group, under its group's heading.
  tests/settings-search-target.test.ts finds a result in a stand-in panel:
  a label two groups share, a switch with a hint, a choice's chosen option,
  a group heading, a hidden setting's group, a disabled control skipped,
  scrolling and focus, the list's entry when nothing takes the keyboard,
  waiting for a setting to be drawn and stopping, and where Ctrl+F was
  pressed. tests/settings-search-view.test.tsx checks the field's combobox
  attributes, status, and key hint, and the results' rows, marks, places,
  and a blocked row.
- tests/settings-search-browser.test.ts, in headless Chrome over the mock
  engine: Ctrl+F focuses the search; "fetch" lists four results with their
  places and marks; Enter on a result clears the search, shows Fetching,
  and focuses the interval in view; "jira token" picks Repository's field
  low in the section, in view, with the list's entry in sight; a click
  picks; "zebra" says "No settings match" and Enter does nothing; Escape
  clears, and a second Escape closes Settings; while a save is held, a
  result in another section is disabled and does nothing, and works once
  the save ends; Down keeps the active result in sight; a section link
  while results show brings the list back with the keyboard on the entry;
  Ctrl+F in a shortcut field stays there; and the list of what the search
  finds matches every group heading, label, and switch each section shows,
  both ways, apart from those named as shown only in another state.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced
  issues (one inherited finding in src/shared/issue-search.ts,
  readLinkedPullRequest, excluded by the gate).
- Not run: the Electrobun window on any platform, where Escape's default
  in the webview may differ from Chrome's, and Windows and macOS (Cmd+F is checked only as pure logic
  and markup).

## Settings: save, replace, and check the Bitbucket login (issue 661)

On 2026-12-05, on Linux x64 with Bun 1.4.5:

- Fixtures, with local folders written `/work/...`: the `*bitbucket*`
  files in `tests/fixtures/timber-config` are what Timber main 78d8952,
  run with Bun from source, printed and wrote for
  `timber __app-config read`, `apply`, and `check bitbucket` in the
  machine scope, with a private HOME and XDG_CONFIG_HOME and no credential
  variables except for `read-machine-bitbucket-environment.json`, which had
  BITBUCKET_EMAIL and BITBUCKET_API_TOKEN set to made-up values. The login
  saved was a made-up email and token; `check-bitbucket-rejected.json` is
  Bitbucket refusing a made-up draft login. No result file holds either.
  The older fixtures, from a 0.1.2 build, leave the Bitbucket login out and
  stand for a Timber that does not say it.
- Observed with Timber main: a save that sends only `credentials.bitbucket`
  with `values: {}` and no machine file writes Timber's commented
  `config.toml`, so the group's line says a save writes the machine file.
- `bun run test tests/bitbucket-login.test.tsx tests/timber-config.test.ts tests/settings-timber-browser.test.ts tests/pull-request-markers.test.tsx tests/pull-request-tab.test.tsx tests/timber-settings.test.tsx tests/mock-timber-config.test.ts tests/timber-sections-parts.test.ts tests/issue-trackers.test.ts tests/issue-trackers-reader.test.ts tests/setup-wizard-fields.test.tsx tests/setup-wizard.test.ts tests/setup-wizard-dialog-parts.test.ts tests/setup-prompt.test.tsx tests/setup-state.test.ts tests/setup-wait.test.ts tests/cli-first-setup.test.ts tests/agent-registry.test.ts tests/issue-board.test.tsx tests/pull-request-create.test.tsx tests/reviewer-suggestions.test.tsx tests/store.test.ts tests/timber-settings-format.test.ts tests/workflow-settings-format.test.ts tests/issue-link.test.tsx tests/timings.test.ts`:
  567 passed, 0 failed, 26 files, browser tests included.
- CI's first run failed tests/settings-buttons-browser.test.ts, which
  counted three Test connection buttons in Global; it now expects four
  there. `bun run test tests/settings-buttons-browser.test.ts
  tests/settings-buttons-light-browser.test.ts
  tests/settings-buttons-dark-browser.test.ts tests/jira-token-browser.test.ts
  tests/workflow-settings-browser.test.ts tests/settings-browser.test.ts`:
  36 passed, 0 failed.
- CI's Fallow job, with measured coverage, scored the group's component
  untested (browser tests give no coverage), so its fields are now
  `BitbucketLoginFields`, rendered in tests/bitbucket-login.test.tsx
  (15 passed, 0 failed), with the rest in small functions.
  `bun run test tests/settings-timber-browser.test.ts
  tests/settings-buttons-browser.test.ts`: 33 passed, 0 failed. The audit
  again finds no introduced issues.
- CI's test-windows failed once with `EBUSY: resource busy or locked` in
  WorktreeCommands.pullRequest, which this change does not touch.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main` ("No introduced
  issues") pass.
- tests/timber-config.test.ts reads the recorded reads (none, saved, the
  environment's), an older read as null, the save records (saved, removed,
  invalid, an older one as unchanged), the checks, and the window's requests.
- tests/bitbucket-login.test.tsx: what a save and a check send, what is said
  of a saved login and the environment's, Timber's message at the token, the
  machine's groups, the mock acting the login out, the pull requests read
  again after a save changed it and not after one that did not, and the
  header's button.
- tests/settings-timber-browser.test.ts, in headless Chrome: Machine's
  groups with "Bitbucket login" after Issue tracking; saving and removing a
  login with its fields never filled in; Test connection with nothing typed;
  "PRs need Bitbucket sign-in" in a worktree's header opening Settings,
  Machine with the group's title holding the keyboard; and a Timber that
  says nothing of the login showing a note in place of the group.
- After rebasing onto the settings search (issue 660), the Bitbucket
  login's group heading and labels join `SETTINGS_SEARCH_ITEMS` for
  Machine. The targeted files above, the settings browser tests, the
  settings search tests, tests/settings-nav.test.ts,
  tests/app-shell.test.tsx, and tests/issue-tracking-link-browser.test.ts:
  704 passed, 0 failed, 38 files; typecheck, `check:fallow:quick`, and the
  audit pass.
- Not run: the real app with a real Bitbucket login, and Windows and macOS.

## Issues board: saved Jira filters in the Custom filters menu (issue 664)

- Recorded for the fixtures in tests/fixtures/timber-app-issue-lists/,
  with standard input closed and local folders written `/work/...`. From
  Timber's main branch at b914ea3 (the merge of Coding-M8s/timber#278, run
  from source), against a real Jira Cloud site whose board is
  team-managed, read-only, with people's names, issue keys, titles, labels,
  and the site replaced and the filters cut to four:
  `filters --tracker jira` (found, 12 filters, all the login's own and
  starred, none shared; exit 0), `board-filters --tracker jira` (found,
  `boardFilters: []`, the team-managed board; exit 0), `open --tracker
  jira --limit 3 --filter 10174` (found, three issues, `filters` naming the
  one applied, `truncated: true`; exit 0), and `open --tracker jira
  --filter 999999999` (not-found; exit 1). From b914ea3 with an empty home:
  `filters --tracker github` and `open --tracker github --filter 10174`
  (not-configured), `filters --tracker jira` and `open --tracker jira
  --filter 10174` (sign-in-needed), and `filters --tracker jira --limit 5`
  (refused, `tracker: null`), each exit 1. From the released 0.4.0:
  `filters --tracker jira` against the same site (found, in the older shape
  with `ownedByMe` and no `boardFilters`; exit 0), the same and `filters
  --tracker github` with no settings (exit 1), and `open --tracker jira
  --filter 10174` ("error: unknown option '--filter'", exit 1, nothing on
  standard output). From a200a62: `filters --tracker jira` (the
  unknown-query record, exit 1). No shared filter was on the site, so the
  shared entries in the tests take the shape Timber's contract at b914ea3
  gives.
- `bun run test tests/saved-filters-parse.test.ts` (19 tests): the
  arguments, a `--filter` per ID after any `--board-filter`, a request's
  20-filter cap; the recorded found list in Timber's order with owner,
  mine, and starred, a shared one, `truncated`, a blank owner, a filter
  listed twice; failures with their reasons; 0.4.0 found and failed and
  a200a62 unsupported; refused shapes; the recorded narrowed list with its
  applied filter, both kinds together, empty found, and its failures.
- `bun run test tests/saved-filters-board.test.tsx` (28 tests): the
  layout's `savedIssueFilters`; the summary in Jira or on the board, the
  marks, the empty text, the command, every combination of the menu's line
  in one table (each group's cap, and saved filters cut off at 200), the gone words; keys, `shownSavedFilters`, Open issues
  under saved filters, ticks in order and the cap, the menu's groups
  (no board, older Timber, 0.4.0, a filter past the cap), the search, gone
  only on a whole list; the mock's samples; and on the mock engine:
  ticking narrows through Jira and the command, both kinds through the
  board, an empty list's words, the first read with saved ticks reading
  the list once with `--filter`, and with both kinds ticked once with both
  options (it fails with each filter read following the view itself, as
  the final review found), a Timber updated from 0.4.0 read on the first
  Refresh, 0.4.0 hiding the menu, never sent
  `--filter`, and not asked again, a Timber with custom filters only, no
  `[jira].board`, gone with its hint and a list's not-found keeping the
  tick, a failed read's hint, and a rename.
- `bun run test tests/saved-filters-browser.test.ts` in headless Chrome
  (4 tests): Enter opens the menu with "Board filters" and "Saved filters"
  headings, the saved rows "Starred", "Starred, Shared by Sam Okafor", no
  mark, and "Shared by Priya Raman", and the command `timber __app-issues
  open --tracker jira --limit 50`; "tri" leaves only the saved group with
  Team triage; Tab and Space tick it, the summary reads "Open issues in
  Jira, matching “Team triage”", the button "Custom filters, 1 ticked", and
  the command ends `--filter 10301`; a click ticks Release blockers, and
  the command ends `--filter 10301 --filter 10300`.
- `bun run test tests/custom-filters-board.test.tsx` (26) and
  `tests/custom-filters-browser.test.ts` (5): issue 628's tests, the menu
  now read by group and its line by `describeFilterMenuNote`; an older
  Timber there now answers unsupported for both kinds.
  `bun run test tests/issue-lists.test.ts` (36): a stand-in Timber for
  `filters`, 0.4.0 and a200a62 unsupported, `--filter` arguments with and
  without `--board-filter`, no fallback to two lists, and the lister's
  checks.
- `bun run test` with the 62 files that import the changed modules or
  touch the board (tests/board-filters-parse.test.ts,
  tests/bot-runner.test.ts, tests/bots-panel.test.tsx, tests/bots.test.ts,
  tests/changes-list-parts.test.ts, tests/changes-panel.test.tsx,
  tests/changes-tab.test.tsx, tests/chop-run.test.tsx,
  tests/chops-panel.test.tsx, tests/commit-box.test.tsx,
  tests/custom-filters-board.test.tsx,
  tests/custom-filters-browser.test.ts, tests/discard-files-view.test.tsx,
  tests/editor.test.ts, tests/files-panel-browser.test.ts,
  tests/force-pushes.test.ts, tests/generate-store.test.tsx,
  tests/issue-assign-browser.test.ts, tests/issue-board.test.tsx,
  tests/issue-board-views.test.tsx, tests/issue-details-browser.test.ts,
  tests/issue-lists-parse.test.ts, tests/issue-lists.test.ts,
  tests/issue-moves-browser.test.ts, tests/issues-board-parts.test.ts,
  tests/issues-board-views-browser.test.ts,
  tests/issue-suggestion-cache.test.ts, tests/issue-suggestions.test.ts,
  tests/launch-listing.test.ts, tests/layout.test.ts,
  tests/mock-issue-lists.test.ts, tests/new-worktree-suggestions.test.tsx,
  tests/phone-live-browser.test.ts, tests/phone-page-browser.test.ts,
  tests/port-addresses-store.test.ts, tests/port-addresses.test.ts,
  tests/preferences.test.ts, tests/quick-filters-board.test.tsx,
  tests/quick-filters-browser.test.ts, tests/quick-filters.test.ts,
  tests/repository-agents.test.tsx, tests/repository-list.test.ts,
  tests/review-notes.test.tsx, tests/saved-filters-board.test.tsx,
  tests/saved-filters-browser.test.ts, tests/saved-filters-parse.test.ts,
  tests/saved-layout.test.ts, tests/set-base.test.tsx,
  tests/settings-parse.test.ts, tests/shell.test.ts,
  tests/sidebar-icons-store.test.ts, tests/sidebar-icons.test.ts,
  tests/sidebar-row-width-browser.test.ts, tests/sidebar-tags.test.ts,
  tests/stage-files.test.tsx, tests/start-work.test.tsx,
  tests/store.test.ts, tests/tab-names-browser.test.ts,
  tests/uninstall.test.ts, tests/webkit-rendering.test.ts,
  tests/workflow-settings-browser.test.ts, tests/worktree-tags.test.ts):
  1384 pass, 1 fail. The failure is
  tests/issue-assign-browser.test.ts ("the menu takes the keyboard on who
  has it now ... Enter assigns once": the keyboard is not back on the
  assignee button), which fails the same way on origin/main (77285f5) in a
  clean worktree, twice, so it is not this change's.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: pass, no introduced
  findings and none worse than base (43 inherited excluded by the gate).
- Not run: the Electrobun window on any platform, and a Jira site with a
  filter shared by someone else.

## Review tab: a branch's review report, everyone's decisions, and sending them to an agent (issue 662)

On 2026-12-05, on Linux x64 with Bun 1.4.5 and headless Chrome:

- The tab was drawn in the app over the mock engine, dark theme, at 1400
  by 1000, and compared with the issue's screenshot and sketch by eye: the
  lead with the verdict box, the sync bar, the finding cards with their
  severity stripes, chips, and choices, the questions, the verification
  table, and the sticky footer.
- Records for the fixtures in tests/fixtures/timber-app-review were
  printed by Timber main 69587f2 (docs/review there, and a read with no
  review and a sync with the remote gone, recorded in a temporary
  repository with paths replaced); the unknown command line is Timber
  0.4.0's.
- `bun run test tests/review-artifact-parse.test.ts
  tests/review-artifacts.test.ts tests/review-artifact-format.test.ts
  tests/review-tabs.test.ts tests/review-tab-view.test.tsx
  tests/review-tab-browser.test.ts tests/shell.test.ts
  tests/app-identity.test.tsx tests/tab-names-browser.test.ts
  tests/timings.test.ts`, and the tests of the changed modules:
  tests/store.test.ts, tests/store-state.test.ts,
  tests/review-notes.test.tsx, tests/review-notes-parts.test.ts,
  tests/review-panel-browser.test.ts, tests/review-gutter-browser.test.ts,
  tests/review-helpers-browser.test.ts, tests/review-helpers.test.tsx,
  tests/reviewers.test.ts, tests/diff-tab.test.ts,
  tests/diff-view-parts.test.ts, tests/diff-split-browser.test.ts,
  tests/changes-tab.test.tsx, tests/pull-request-tab.test.tsx,
  tests/workspace-parts.test.ts, tests/workspace-keys.test.ts,
  tests/workspace-keys-browser.test.ts, tests/workspace-actions-browser.test.ts,
  tests/dialogs-parts.test.tsx, tests/dialog-containers.test.tsx,
  tests/dialog-footer-browser.test.ts, tests/fetch-store.test.tsx,
  tests/timber-executable.test.tsx, tests/session-restore.test.tsx,
  tests/mock-commands.test.ts, tests/chops-panel-browser.test.ts,
  tests/phone-page-browser.test.ts, tests/issue-details-browser.test.ts,
  and the settings file's tests (layout, saved-layout, preferences,
  repository-list, settings-parse, window-memory, force-pushes): every
  test passed.
- tests/review-artifacts.test.ts runs stand-in Timbers that print those
  records, checking the arguments (`--option=value`, then `--` and the
  path), the folder, closed standard input, the timeout, a 0.4.0 Timber,
  and refusals before Timber runs; and reads an older round and a shot
  with `git cat-file` from a real review ref in a temporary repository,
  which stays where it was.
- tests/review-tab-browser.test.ts, in headless Chrome over the mock
  engine: the tab only for the reviewed branch, the lead, the chips, and
  each command named; a decision runs decide once and counts in the
  footer, and Other waits for Save; a failed push stays on the sync bar
  and Retry brings another viewer's pick in; path:line opens the diff with
  the line marked, and a file the branch did not change is said; round 1
  is read-only; Send to agent pastes exactly the preview; and a Timber
  without `__app-review` shows no tab.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main` with the
  coverage of the tests above (not the whole suite's): no findings in the
  new or changed functions; it also names two functions this change does
  not touch, readTitle's reader in store.ts and forcePushSeen in the mock,
  which only the whole suite's coverage reaches. An independent review
  found no blocker; its findings were fixed: slugs such as `constructor`
  read as inherited values, a fetch not syncing a branch with no review
  yet, evidence and the lead showing another round's while an older one
  was read, the footer's count on an older round, duplicate slugs and
  http links accepted, a decision's answer racing a read, waiting
  decisions kept across a branch change, and unsaved decisions sent.
- Not run: the Electrobun window on any platform, a real remote shared by
  two machines, and Windows and macOS.

## Split the browser test files that still took more than 40 seconds in CI (issue 584)

Run on 2026-12-05, Linux x64, Bun 1.4.5, Google Chrome, the installed Timber:

- Files over 40 seconds in main's runs 47561685944 and 47561199704, after
  issue 581: tests/phone-page-browser.test.ts (57 and 62 seconds),
  tests/text-editor-browser.test.ts (52 and 60),
  tests/changes-quiet-browser.test.ts (54 and 54),
  tests/settings-buttons-dark-browser.test.ts (50 and 49), and
  tests/settings-buttons-light-browser.test.ts (48 and 53). No other file
  took more than 34; chops-panel, files-panel, diff-split, focus-return,
  review-gutter, and sync-action, which the issue named, took 15 to 31.
- Before, from the run's start to `check`: run 47561685944 took 128
  seconds, with shard jobs of 77 to 98 seconds and test steps of 54 to 85;
  run 47561199704 took 127 seconds, with jobs of 70 to 97 and test steps of
  54 to 83.
- `bun run test` on the five files, tests/settings-buttons-browser.test.ts,
  and tests/timings.test.ts, before the change: 95 passed, 0 failed. After,
  on the fourteen files the six became: 93 passed, 0 failed, the same 72
  tests of the five split files (phone page 8, 7, 10, and 8 against 33;
  editor 8, 7, and 7 against 22; Changes 4 and 1 against 5; each theme's
  Settings buttons 3 and 3 against 6). With
  tests/chops-order-browser.test.ts, tests/chops-panel-browser.test.ts,
  tests/run-chop-browser.test.ts (openChopsPage now uses
  openSidebarPageForEach), and tests/timings.test.ts: 132 passed, 0 failed.
- First cut, on pull request 675, run 47566243949, with tests/timings.json
  seeded from main's two runs: attempt 1's shard jobs took 70 to 90
  seconds and test steps 58 to 69; shard 5 failed
  tests/terminals.test.ts's size of a pseudo terminal's read (134253
  against under 133072), which this change does not touch and which passed
  locally, and passed when run again (attempt 2). Attempt 3, every job run
  again, took 157 seconds from its start to `check`, with jobs of 76 to 112
  seconds and test steps of 62 to 95, on a slower runner: files this change
  does not touch took up to half again as long (tests/repository-list.test.ts
  49 seconds, tests/done.test.ts 48). Over 40 seconds in one of the two:
  tests/changes-quiet-long-browser.test.ts (42 and 36),
  tests/text-editor-keyboard-browser.test.ts (36 and 43), and
  tests/phone-page-browser.test.ts (34 and 41). The last two were split
  again: pairing and the connection, and typing and search with Save. The
  first can be split no further: one test waits 30 seconds. Each phone
  file builds the phone page and makes its repository, about 8 seconds in
  CI, so the four phone files take more in all than the one did.
- tests/timings.json is the average of attempts 1 and 2 (one complete set)
  and attempt 3's `timings-*` artifacts, 578 files, with the two files split
  again sharing their parent's duration by their times alone.
- `bun run typecheck`: exited 0. `bun run check:fallow:quick`: no issues
  found. `bunx --no-install fallow audit --base origin/main`: exit 0, no
  duplication once openSidebarPageForEach took the hooks the editor's and
  the chops panel's pages shared.
- No em dashes in the changed files.
- Not run: the whole suite locally (CI runs it), Windows beyond CI's job,
  and macOS.

## Plan limits: Claude Code's last numbers read as old as they are, and a Refresh for each section (issue 677)

Run on 2026-12-05, Linux x64 with Bun 1.4.5 and Claude Code 2.1.337.

- The real client: `claude` with the recipe's arguments, sent `get_usage`
  with `skip_behaviors: true`, answered one `control_response` line with
  `"behaviors": null` and the windows as before. Run twice a few minutes
  apart, its answers were fresh, with `seven_day_breakdown.as_of` 15 and
  about 40 seconds before the answer, so a fresh reading is not taken for
  stale. The first answer, which holds no ids, is
  `tests/fixtures/agent-usage/claude-get-usage-skip-behaviors.jsonl`.
- A 429 from Claude Code's usage request, after which it answers the last
  numbers it kept, could not be made to happen on purpose.
  `claude-get-usage-cached.jsonl` is the recorded answer with its `as_of`
  moved to 17 minutes before 21:08:25 UTC, the shape the issue describes.
  The real fallback's answer was not recorded, so its shape is not checked
  beyond what the issue says of it.
- `bun run test tests/agent-keys.test.ts tests/agent-usage-key.test.ts
  tests/agent-usage-parse.test.ts tests/agent-usage-reader.test.ts
  tests/no-agent-credentials.test.ts tests/plan-limits-resets-browser.test.ts
  tests/plan-limits.test.tsx tests/store.test.ts`: 194 passed, 0 failed,
  headless Chrome included.
  They cover `as_of` read as the reading's time (17 minutes old: "Read 17
  min ago" and the stale line with its tooltip; seconds old: not stale;
  missing, unreadable, not an ISO date and time, later, or the same
  moment: ignored), the 5-minute
  floor and Refresh as before with a stale reading, `skip_behaviors` sent
  and a 2.1.334 answer still read, a section's own Refresh asking only its
  account and a name no account has asking none, the button only with two
  sections or more and never on one with no key, 22 pixels square beside
  the heading in a real browser and asking for its account alone when
  clicked, a used Codex reset asking only its own account again, only that section saying
  "Reading...", and on the mock engine `agentUsageRefreshing` while it is
  asked and a stale reading from `setUsage` with `asOf`.
- `bun run typecheck`: exited 0. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, with no
  finding introduced in the changed files. No em dashes in the change.
- Not run: the desktop window by hand, Windows, and macOS. The rest of the
  suite was left to CI.

## Sessions of an agent row set up as `env VAR=... program` come back in their conversation (issue 659)

On 2026-12-05, on Linux x64 with Bun 1.4.5:

- Diagnosis: for a row `env CLAUDE_CONFIG_DIR=<folder> claude`,
  `resumableAgent("env", ["CLAUDE_CONFIG_DIR=<folder>", "claude"], ...)`
  gave null, as its first argument is not an option, so no `--session-id`
  or `--resume` was added, the layout kept no conversation, and the
  session's `shell` was env's path, which the chip showed as "env".
- tests/env-command.test.ts: the plain form with none, one, or several
  variables, `/usr/bin/env` and `ENV.EXE`, a later word winning, `=` in a
  value, `__proto__` kept as a variable, and options or no program left
  unread.
- tests/terminals.test.ts, "a command that starts with env (issue 659)",
  with stand-in `claude` and `codex` that print their arguments and folder
  variable, run through the system's real `/usr/bin/env` in a real pseudo
  terminal: a fresh Claude Code gets `--session-id` right after `claude`
  in the folder env sets, the command shown equals what runs, the shell is
  `claude`, and `running()` has the conversation and folder kept at quit;
  after a restart it goes back with `--resume`, its env folder winning over
  the row's Config folder; Codex with `CODEX_HOME` goes back with `resume`
  and is kept with its folder for the search at quit; `env FOO=bar sh -c`
  runs as before; `env -u FOO claude` with Claude Code picked, and
  `env X=1 claude --continue`, start as typed; a wrapper picked as Claude
  Code gets the words after it; `savedPrograms` names the agent.
- tests/mock-terminals.test.ts, tests/agent-row-pick.test.tsx, and
  tests/saved-chips.test.ts: the mock's words and shell, Settings' Detect
  and hint (including a row whose Config folder differs from the folder
  env sets, and no plan limits for a detected env row), and the sleeping
  chip's mark, for the same commands.
- The whole save at quit, in tests/terminals.test.ts: `createSessionLayout`
  with the real foreground and conversation checks keeps
  `{"kind":"agent","agent":"Claude Personal","conversation":"<uuid>"}` for
  the env row once its conversation file is in the folder env sets, and
  opening it with that conversation goes back with `--resume`.
- `bun run test tests/agent-format.test.ts tests/agent-lookup.test.ts tests/agents-section-parts.test.ts tests/chops.test.ts tests/cli-first-setup.test.ts tests/editor-launch.test.ts tests/env-command.test.ts tests/editor-session.test.ts tests/handoffs.test.ts tests/launch-listing.test.ts tests/mock-status-hooks.test.ts tests/mock-terminals.test.ts tests/opencode-status-hook.test.ts tests/ports.test.ts tests/rebase-agent.test.ts tests/saved-chips.test.ts tests/session-layout-split.test.ts tests/session-sleep.test.ts tests/session-layout.test.ts tests/session-naming.test.ts tests/status-files.test.ts tests/store.test.ts tests/terminals-windows.test.ts tests/terminals.test.ts tests/workflow-agent-session.test.ts tests/agent-row-pick.test.tsx tests/agent-sign-in.test.tsx tests/agents.test.tsx tests/worktree-setup-session.test.ts tests/chop-run.test.tsx tests/generate-store.test.tsx tests/plan-limits.test.tsx tests/repository-agents.test.tsx tests/session-restore.test.tsx tests/sleep-window.test.tsx tests/sleeping-chip-window.test.tsx tests/status-hooks-ui.test.tsx tests/agent-resume.test.ts tests/status-hook-files.test.ts`:
  921 passed, 0 failed, 15 skipped, 39 files.
- `bun run typecheck`: exit 0. `bun run check:fallow:quick`: no issues
  found. `bunx --no-install fallow audit --base origin/main`: "No
  introduced issues in 16 changed files", after `rowExtras` and
  `agentStartOf` were split so neither grew more complex.
- No em dashes in the changed files.
- Not run: the whole suite locally (CI runs it), the real Claude Code or
  Codex behind `env` (the stand-ins print their arguments and folder),
  Windows beyond CI's job, and macOS.

## Review tab: Copy link, and opening a review link (issue 676)

On 2026-12-05, on Linux x64 with Bun 1.4.5 and headless Chrome:

- `bun run test tests/review-link.test.ts tests/remotes.test.ts
  tests/review-link-store.test.tsx tests/review-link-browser.test.ts
  tests/review-tabs.test.ts tests/review-tab-view.test.tsx
  tests/review-tab-browser.test.ts tests/review-artifact-format.test.ts
  tests/store.test.ts tests/palette.test.ts tests/palette-split.test.ts
  tests/command-palette.test.tsx tests/command-palette-parts.test.ts
  tests/dialogs-parts.test.tsx tests/dialog-containers.test.tsx
  tests/dialog-footer-browser.test.ts tests/dialog-dismiss-browser.test.ts
  tests/existing-branch-form-parts.test.ts tests/new-worktree-dialog.test.tsx
  tests/open-dialog.test.tsx tests/new-worktree-agent.test.tsx
  tests/new-worktree-workflow.test.tsx tests/mode-switch-focus-browser.test.ts
  tests/shortcuts.test.ts tests/shell.test.ts tests/app-shell.test.tsx
  tests/mock-commands.test.ts tests/fetch-store.test.tsx
  tests/sidebar-reveal.test.tsx tests/timings.test.ts
  tests/phone-actions-browser.test.ts tests/tab-names-browser.test.ts
  tests/workspace-keys-browser.test.ts tests/review-panel-browser.test.ts
  tests/send-prompt-dialog-parts.test.ts tests/chops-panel-browser.test.ts`
  (637 tests), and, for the dialog hook moved out of SendPromptDialog,
  `tests/chop-run.test.tsx tests/dialog-dismiss.test.ts
  tests/repository-agents.test.tsx tests/run-chop.test.tsx` (100 tests):
  every test passed.
- tests/review-link.test.ts: links round-trip branches with `+`, `#`,
  `&`, and `%`; credentials are taken out; every other scheme, place,
  parameter, a repeated one, `#`, a folder or `file://` or `ext::` remote,
  a remote with a login, a query, or a leading dash, a right-to-left or
  zero-width character in the remote or branch, a branch Git would refuse,
  and a round that is not a whole number are refused with their own words;
  scp-like (also with an absolute path), ssh with a port, git, and https
  forms of one host and path match, other paths and hosts do not, and the
  path's case counts except on github.com, gitlab.com, and bitbucket.org; where a link leads among
  listed repositories, under any remote name; the main process's inbox
  keeps only review links.
- tests/remotes.test.ts runs `git remote -v` in temporary real
  repositories: one fetch URL per name, credentials taken out, an
  `insteadOf` rewrite applied, none for an unlisted repository or a
  missing folder, and files and refs left as they were.
- tests/review-tabs.test.ts: opening reads, then syncs out loud, showing
  the tab and the round from the local read; a sync already running is
  waited for and followed by a read, not started again; offline, the
  local copy shows and the failed sync says why; no review answers none;
  once the round showed, going back to the latest is not undone by the
  sync's answer.
- tests/review-link-store.test.tsx, over the mock engine: Copy link copies
  the round shown, never credentials, and refuses a folder remote; https
  finds the repository listed with the ssh remote; no repository, no
  worktree, and a bad link answer apart; opening selects the worktree,
  shows round 1 read-only, and runs a sync; a round the review lacks and a
  branch with no review say so; a Timber without `__app-review` says the
  review could not be read, not that there is none; a link matched
  through `upstream` while Timber shares reviews through `origin` says so;
  the dialog's every answer is drawn; a link handed over opens the dialog without running
  anything, waits behind another dialog, and is offered after the first
  listing at start.
- tests/review-link-browser.test.ts, in headless Chrome: Copy link's toast
  and clipboard; the palette's "Open review link…" shows where a pasted
  link leads and the sync command, runs nothing before Open, then shows
  the Review tab at round 1 and syncs; New worktree… opens on Existing
  branch with the branch and `timber open` shown; a link to no listed
  repository names the remote, and an extra parameter is refused.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, with the
  coverage of the Bun-side tests above (not the whole suite's): no new
  findings; without coverage it warns that four functions this change
  touches are a little more complex than before: `openDialog` and the
  first listing's arrow in store.ts, and `repositoryDialog` and
  `otherDialog` in Dialogs.tsx.
- An independent review found no blocker. Fixed from it: a later answer
  pulling the person back to the link's round, "no review" said when the
  review could not be read, remotes with a leading dash, a query, or
  hidden characters accepted, a query kept in a copied link, a link
  matched through another remote than Timber's opening another review
  silently, `git remote -v` run for every repository on each keystroke,
  scp-like remotes with an absolute path, GitHub paths told apart by case,
  and macOS behavior stated as tested.
- Not run: the Electrobun window on any platform; a `timber://` link
  clicked on macOS, with the app open or closed (the scheme is registered
  only by Electrobun on macOS, and only for an app in /Applications, so a
  development build there may not get it); Windows.

## More sounds that come with the app (issue 682)

On 2026-12-05, Pop!_OS 24.04 on Linux x64 with Bun 1.4.5.

The app now comes with eleven sounds, in this order in every sound picker:
Chime, Ping, Knock, Bell, Pop, Rise, Fall, Blip, Puppy, Cat, and Sonar. All
are made from notes in `src/shared/tones.ts`. Puppy and Cat are tone
sketches of a yip and a meow; recorded animal sounds are left to a later
issue. Sonar was shaped after measuring the pitch and fall of Orca's sonar
sound (about 1000 Hz, a fast fall, a faint echo near 0.19 s; ours comes at
0.18 s); nothing
of that file is in the app. Notes can now bend up and back down
(`middleFrequency`) and carry several partials (`harmonics`, which replaces
`overtone`); Chime, Ping, and Knock come out byte for byte as on main.

- `bun run test tests/tones.test.ts tests/sound-setting.test.ts
  tests/sounds.test.ts tests/agent-status.test.tsx
  tests/chop-sounds.test.tsx`: 112 passed, 0 failed. Each sound is under
  0.6 s, its loudest sample is `TONE_PEAK` (within 16-bit rounding), its
  first and last samples are 0, and all eleven differ; the order and
  labels; every sound round-trips alone and as a state's sound, and saved
  names old and new read back; each is written as `<name>.wav` and handed
  to `pw-play` on Linux, `afplay` on macOS, and PowerShell (by the
  environment variable) on Windows, with a pretend spawn; Settings >
  Notifications draws all eleven in each state's picker, a pick of each
  sets it, and Play reaches the engine with each of them; the chop editor
  offers all eleven in order.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues (one duplication in `src/shared/sound-setting.ts`
  is from main).
- Every sound written by `toneWav` to WAV files from a scratch script and
  played through `pw-play`, which exited 0 each time; a person listened to
  them, and Puppy, Cat, and Sonar were tuned by ear.
- Not run: the desktop window on any platform; hearing the new sounds on
  macOS (`afplay`) or Windows (PowerShell's `SoundPlayer`). The files are
  the same 16-bit mono PCM WAV as the first three sounds.

## Sounds from audio files that come with the app (issue 683)

On 2026-12-05, Pop!_OS 24.04 on Linux x64 with Bun 1.4.5.

The app now comes with sixteen sounds: the nine made from notes (Chime,
Ping, Knock, Bell, Pop, Rise, Fall, Blip, and Sonar), then seven recordings
kept as WAV files in `sounds/` (Oh no, Wood split, Log split, Puppy, Cat,
Monkey, and Drums). Puppy and Cat keep their ids and are now
recordings; their notes, and `middleFrequency`, which only they used, are
gone from `src/shared/tones.ts`. Each file is named for what it sounds like
(`BUNDLED_SOUND_FILES`); settings keep the id.

Sources: two of the four MP3s attached to the issue, `oh-no-...-epic-stock-media`
and `timber-male-dan-barracuda`, are from Uppbeat, whose license does not
allow redistributing the audio, so they were not used. Oh no is a CC0
recording from Freesound instead, chosen by ear from three. Timber is left
out: the only two free shouted "Timber!" recordings found (Freesound
819307, CC BY 4.0, and 393344, CC0) were turned down by ear, and Pixabay,
Wikimedia Commons, OpenGameArt, BigSoundBank, SoundBible, Mixkit,
Zapsplat, and Sonniss had none under a license that allows shipping it.
Wood split (Pixabay Content License) and
Log split (CC0, from Freesound by way of Pixabay) are the attached files.
Puppy, Cat, Monkey, and Drums are CC0 recordings from Freesound. Each
source page and license is in `licenses/sounds.txt`.

Conversion, with a scratch Bun script (no ffmpeg or sox on the machine; the
script and its MP3 decoder are not in the repository): decoded, mixed to
mono, resampled to 44100 Hz, trimmed below 1% of the peak at both ends
(3% at the end for Wood split), faded in over 2 ms and out over 10 ms, and
scaled to a peak of 0.3 (`TONE_PEAK`). Oh no, Wood split, Log split, and
Monkey were soft-limited so their loudest 50 ms is about 0.12 RMS, near the
chime's 0.14; scaled by peak alone, Wood split was 0.04 and Log split 0.07.
Lengths: Oh no 0.42 s, Wood split 1.88 s, Log split 0.98 s, Puppy 0.14 s,
Cat 0.51 s, Monkey 0.73 s, Drums 1.91 s; the largest file is Drums at
168,366 bytes.

- `bun run test tests/sounds.test.ts tests/sound-setting.test.ts
  tests/tones.test.ts tests/chop-sounds.test.tsx tests/agent-status.test.tsx
  tests/app-identity.test.tsx`: 150 passed, 0 failed.
  `bun run test tests/settings-about-browser.test.ts`: 3 passed, 0 failed
  (About now shows five license cards). The order and labels;
  every sound, old names and new, read back alone and as a state's sound;
  a recording handed to `pw-play`, `afplay`, and PowerShell by its full path
  in the sounds folder with nothing written to the cache, with a pretend
  spawn; a missing recording playing the chime for an alert and for Play; a
  recording every player fails on at once followed by the chime, on Linux,
  macOS, and Windows, but not one
  that played a while first, and not a person's own file; every file in
  `sounds/` a mono 16-bit PCM WAV of at most 3 s and 300 KB with its peak at
  `TONE_PEAK`, and the folder holding exactly the named files; the sounds
  folder beside the `bun` folder; the build copying `sounds` and the
  licenses naming each file; About's Sounds card.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues (the duplication in `src/shared/sound-setting.ts` and
  `playChoice`'s complexity are from main).
- `bun run build`: exit 0. The bundle holds `Resources/app/sounds` beside
  `bun`, with the seven files, and `licenses/sounds.txt`.
- From the unpacked bundle's `sounds` folder, the real player (real spawn,
  `pw-play`) played each of the seven: each answered "played" and was
  heard. With the sounds folder gone, Puppy played the chime. With Puppy's
  file unreadable (mode 000), `pw-play`, `paplay`, and `aplay` each failed
  and the chime played. A file of random bytes is not caught: `aplay` plays
  it as raw audio and exits 0.
- Not run: the desktop window on any platform, so `bundledSoundsFolder`
  inside a running installed app was not exercised; macOS (`afplay`) and
  Windows (PowerShell's `SoundPlayer`) with the built app. The files are 16-bit mono
  PCM WAV, which both read.

## A worktree's folder in its menus (issue 336)

On 2026-12-05, Pop!_OS 24.04 (COSMIC) on Linux x64 with Bun 1.4.5 and Git
2.43.

The row's menu and the workspace header's More menu gain Copy path, Show
in Files (Finder on macOS, Explorer on Windows), and Open terminal here.

- `bun run test tests/file-manager.test.ts tests/folder-actions-format.test.ts
  tests/folder-actions-store.test.ts tests/folder-actions-browser.test.ts
  tests/worktree-menu.test.tsx tests/worktree-menu-parts.test.ts
  tests/workspace-actions.test.ts tests/workspace-actions-format.test.ts
  tests/workspace-actions-browser.test.ts tests/worktree-row.test.tsx
  tests/adopt-worktree.test.tsx tests/sync-action-ui.test.tsx
  tests/worktree-tags-ui.test.tsx tests/repository-section-parts.test.ts
  tests/mock.test.ts tests/terminals.test.ts tests/store.test.ts
  tests/done-dialog.test.tsx tests/timings.test.ts`: 509 passed, 0 failed.
  The opener's arguments for Linux, macOS, and Windows; stand-in `xdg-open`
  and `open` getting a folder with a space and `$(...)` in its name as one
  argument, with nothing run by a shell; a missing, unlisted, or relative
  folder and a missing opener refused with their messages; each entry off
  with its reason while the folder is missing; both menus in a real
  browser over the mock engine, Copy path to the clipboard, Show in Files
  to the engine, and Open terminal here from either menu selecting the
  worktree with the new shell taking the keyboard.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues.
- `src/bun/file-manager.ts` run by hand with the real `xdg-open` on a
  scratch folder with a space in its name: it answered "shown", and
  `cosmic-files` started with the folder as its one argument and showed it.
- Not run: the desktop window, so the menus were not clicked in the app
  itself; macOS (`open`, Finder) and Windows (`explorer.exe`). Explorer
  reads commas in its arguments as separators, so a folder whose name has
  a comma may open somewhere else there; that is untried. So are a
  forward-slash path turned into Windows' form before Explorer gets it,
  Explorer started not hidden, and `open` on macOS for a worktree folder
  whose name ends in `.app`, which it would launch rather than show.

Run for the phone's Workspace list matching the desktop sidebar (issue 464),
on 2026-12-04, Linux x64 (Hyprland 0.57.2), Bun 1.4.5, headless Google
Chrome from the system:

- `tests/phone-rows.test.tsx` builds a bare remote, a clone, and worktrees of
  it with real Git: a branch ahead of its upstream, a branch never published
  with a commit, a branch never published with none, and uncommitted
  changes in the primary checkout. For each worktree it compares what the
  phone's row says with the desktop's own
  `describeWorktreeRow(withRowDefaults(...))` look: name, kind, lead, the
  shown markers, the push control's text (Push for the branch with an
  upstream, Publish for one never published), and the agent marks' words. It
  also checks that pull requests that cannot be read show the desktop's
  problem text on the header and each row, that the header's count, fetch
  marker, and Fetch label are `describeRepositoryHead`'s, that repositories
  sit under groups with the sidebar's count, that a pull request link opens
  in a new tab only for a web link, and that `src/phone` defines none of
  eleven row helpers.
- `tests/phone-workspace-reads.test.ts` (21 tests): pull requests are read
  after the list answered, two at a time, a failed read is that
  repository's problem and not the list's, a fetch that ended reads its
  pull requests again and one that did not does not, reads of one
  repository do not overlap, a fetch event heard before the statuses is
  newer, Fetch now shows its answer, a call that threw is not made a failed
  fetch, a pull request list that could not be read is read again by the
  next whole read, and a failed groups read keeps the groups.
- `tests/phone-live-browser.test.ts`, with the real Timber: the desktop's
  statuses reach the phone as session marks, the push box shows the commit
  ahead and 2 after another, and a session's mark opens its Terminal screen
  and Back returns to the worktree. `tests/phone-commit-browser.test.ts`
  (the demo): the Push box opens the Push sheet over the list, Cancel closes
  it, Run closes it and leaves "Pushed ..." with Dismiss; Fetch shows the
  fetch status and a row leads with a pull request link that opens in a new
  tab. `tests/phone-page-browser.test.ts`: the rows' names, tags, ahead and
  behind counts, with a branch both ahead and behind showing no Push box.
- `bun run test tests/phone-rows.test.tsx tests/phone-workspace-reads.test.ts
  tests/phone-socket-engine.test.ts tests/phone-handlers.test.ts
  tests/phone-bridge.test.ts tests/phone-demo-engine.test.ts
  tests/phone-commit-screens.test.tsx tests/phone-live-browser.test.ts
  tests/phone-commit-browser.test.ts tests/phone-page-browser.test.ts
  tests/repository-section-parts.test.ts tests/git-fetch.test.ts
  tests/worktree-row-parts.test.tsx tests/store.test.ts
  tests/phone-writes.test.ts tests/phone-format.test.ts
  tests/phone-app-parts.test.ts tests/phone-terminal-browser.test.ts
  tests/timings.test.ts`: 358 passed, 0 failed, in 19 files.
- After review: `tests/phone-rows.test.tsx` now reads its repository with
  the app's own loader and the installed Timber (a saved base, so "1 ahead,
  1 behind base", and a deleted, pruned upstream, so "upstream gone") and
  checks `git for-each-ref` and each folder's `git status --porcelain` are
  unchanged after reading and drawing; it also checks the primary
  checkout's pull request button, `openWebLink` refusing a `javascript:`
  address, the notes under the header, and the Push box off with its
  reason when not connected. `tests/phone-workspace-reads.test.ts` covers a
  read that threw keeping the list, reads only for repositories with no list,
  `load` not waiting, a new engine starting from nothing, and a Fetch now
  that threw not becoming a failure. `tests/phone-handlers.test.ts`: an
  unlisted path never reaches `fetchNow` or `readPullRequests`.
  `syncMarks`, `statusWord`, `worktreeStatus`, and `branchLabel` and their
  tests were removed from `src/phone/phone-format.ts`.
- `bun run build:phone` (gzip): index 142.98 kB (main: 127.11), mock 90.98
  (94.88), xterm 83.01 (83.01), css 3.87 (3.07): 12.8 kB more in all, under
  the 15 kB bar, so the row code stays in `WorktreeRow.tsx`. Main was built
  in a temporary worktree, removed afterwards.
- `bun run typecheck`: no errors. `bunx --no-install fallow audit --base
  origin/main`: exit 0, warnings only (2 clone groups, one in `store.ts`
  and one between `.welcome` and `.confirm`, both existing). `bun run
  check:fallow:quick`: no issues, after the phone's Changes `groupLabel`
  was renamed `areaLabel`: CI's `check:fallow` counted it a duplicate
  export of `src/shared/repository-groups.ts`'s `groupLabel` once the phone
  imported that module.
- After rebasing onto main (8bfada0, then ec935da), the 19 files above and
  `tests/endless-animations.test.ts`: 369 passed, 0 failed. One earlier run
  after the first rebase had 1 failure out of 369 that was not captured;
  the two runs since passed. `bun run typecheck`: no errors.
- Not run: the installed desktop app with a real phone, and the repository
  header's + (not drawn yet; New worktree opens from Actions, issue 455).

## Phone notifications when an agent needs you (issue 460)

Run for web push to phones, on 2026-12-04, Linux x64:

- `bun run test tests/web-push.test.ts tests/phone-push.test.ts
  tests/phone-pairing.test.ts tests/phone-bridge.test.ts
  tests/phone-protocol.test.ts tests/phone-section.test.tsx
  tests/phone-mock.test.ts tests/store.test.ts
  tests/phone-push-notice.test.ts tests/phone-push-state.test.ts
  tests/phone-sw-build.test.ts tests/phone-app-parts.test.ts
  tests/phone-demo-engine.test.ts tests/phone-socket-engine.test.ts
  tests/phone-appearance.test.ts tests/phone-commit-screens.test.tsx
  tests/phone-write-params.test.ts tests/phone-writes.test.ts
  tests/phone-handlers.test.ts tests/phone-page-browser.test.ts
  tests/phone-live-browser.test.ts tests/phone-terminal-browser.test.ts
  tests/phone-commit-browser.test.ts tests/shutdown.test.ts`, after the
  rebase onto main: 423 pass, 0 fail across 24 files. `bunx --no-install
  fallow audit --base origin/main` passes. They cover:
  - the RFC 8291 Appendix A vector in `tests/web-push.test.ts`;
  - nothing pushed with the switch off, with Let phones connect off, or to
    a revoked phone, in `tests/phone-push.test.ts`;
  - the rest of the files listed above, for the phone side, the bridge, the
    calls, and the service worker build.
- `bun run typecheck`: clean.
- `bun run check:fallow:quick`: no issues.
- No em dashes in the change.
- Not run here: a real phone. Device results are below and stay "Not run
  yet" until a person runs them on a phone.

Device results, on a real phone, Timber's desktop on the tailnet with
Let phones connect and Notify phones on:

| Check | iPhone home-screen app over HTTPS (iOS version: not run yet) | Android Chrome over HTTPS |
| --- | --- | --- |
| Notification with the page closed | Not run yet | Not run yet |
| A tap opens the session's worktree and terminal | Not run yet | Not run yet |
| Send test shows a test notification | Not run yet | Not run yet |
| Nothing arrives after Revoke | Not run yet | Not run yet |
| Nothing arrives with Notify phones off | Not run yet | Not run yet |

Short steps for each row:

1. Notification with the page closed: close Timber on the phone, turn
   "Notify this phone" on, let an agent reach Needs you, and check the
   banner appears on the phone.
2. Tap: tap that notification and check the session's terminal opens.
3. Send test: press Send test on the desktop and check the notification.
4. Revoke: revoke the phone on the desktop, let an agent need you, and check
   that nothing arrives.
5. Switch off: turn Notify phones off on the desktop, let an agent need you,
   and check that nothing arrives.

## Issues board: Milestone filter (issue 636)

On 2026-12-05, on Linux x64 with Bun 1.4.5:

- Fixtures recorded from real runs, with standard input closed, paths
  written `/work/...` and the GitHub login replaced: from Timber's main
  branch (7043748, which has `milestones` and `--milestone` from
  Coding-M8s/timber#275), run with Bun in this repository,
  `milestones-github.json` (`milestones --tracker github`: found, 24 open
  milestones, exit 0), `milestones-jira-sign-in-needed.json` (no Jira
  login, exit 1), `milestones-linear-not-configured.json` (no
  `[linear].team`, exit 1), `open-milestone.json` (`open --tracker github
  --limit 50 --milestone 16`: found, #123 with `milestone: { id: "16",
  name: "16 Notifications" }`), `open-milestone-none.json` (`--milestone
  none`: found with no issue, since every open issue here has one), and
  `open-milestone-not-found.json` (`--milestone 9999`: failed,
  `not-found`, exit 1); from the installed Timber 0.4.0,
  `milestones-unknown-query-0.4.0.json` (`query: null`, exit 1) and
  `unknown-milestone-option-0.4.0.stderr` (`open --milestone 1`: "error:
  unknown option '--milestone'", no record).
- Real GitHub, through the app's own main-process lister
  (`createIssueLister`) with Timber's main branch as the executable, on
  this repository: `milestones` found 24, not cut off, "16 Notifications"
  with 1 open issue (438 ms); `open` with milestone 16 found #123 in it
  (1027 ms); `none` found and empty (568 ms); `assigned` with 15 found and
  empty (651 ms); `sprint` with 16 is `not-configured`, as this repository
  has no sprint; 9999 is `not-found` with Timber's words (382 ms); the
  plain Open list's 30 issues each carry their milestone; and `v1` is
  refused before Timber runs. `git for-each-ref` of the repository was the
  same before and after.
- Tests: `bun run test` on the 74 test files this change touches or adds
  and every other `tests/*issue*`, `*filters*`, `*board*`, `*suggestion*`,
  `*sprint*`, `*card*`, `*arena*`, and `*start-work*` test, browser ones
  included (among them `tests/issue-milestones-parse.test.ts`,
  `tests/milestone-board.test.tsx`, `tests/issue-lists.test.ts`,
  `tests/mock-issue-lists.test.ts`, `tests/layout.test.ts`, and
  `tests/quick-filters-browser.test.ts`): 1222 passed, 0 failed. The real
  Timber test in `tests/issue-lists.test.ts` ran with the installed 0.4.0,
  which answers `milestones` as unsupported, and checks refs and files are
  untouched.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no
  issues. `bunx --no-install fallow audit --base origin/main`: exit 0,
  nothing worse than main; its 2 clone groups were already on main.
- After review, the select leaves out milestones with no open issue unless
  picked (`tests/milestone-board.test.tsx`); being left out does not make a
  pick gone.
- Not tested by hand: the board in the desktop app, and real Jira fix
  versions and Linear projects (no site or workspace with them was at
  hand, and Timber's own Jira and Linear reads are tested only against
  their documented shapes).

## Session chips wrap onto up to three lines (issue 658)

- `bun run test tests/session-chips-wrap-browser.test.ts`, headless Chrome
  on Linux over the mock engine, at 480 by 700 (the stacked layout) and
  then 1400 by 700: 11 passed, 0 failed, and 11 passed in each of two
  more runs. It checks the tablist keeps its name with `display: contents`;
  one chip takes one 26px line, with "+" and the controls on the same line
  (the strip 36px tall) and nothing covered; with one chip the "+" menu
  opens inside the window, held to the room below "+" so it scrolls to its
  last entry, and stays open while the sidebar, the terminal, or its own
  list scrolls; six chips take two lines; with 14 the area is 86px
  (three lines and two gaps), scrolls up and down, and is never wider than
  it shows; "+" follows the tablist and nothing covers it once scrolled to;
  the shown chip lies inside the area after `showSession`, ArrowLeft from
  the first chip, `stepSession`, and a click on a chip half scrolled out;
  at 480 the controls take a line of their own at the strip's right, and a
  press at the middle of the shell, state, Sleep, Rename, and close reaches
  each; the "+" menu opens inside the window with its first and last
  entries reachable, and closes when the chips scroll; the shown session's
  rows, as the mock engine was told them, grow when the strip goes from
  three lines to one and shrink when it gains a second; at 1400 the
  controls share the first line's top and nothing is covered.
- Before the change to `.terminal-screen` (`flex: 1 1 0`), the stacked
  layout at 480 by 700 kept the terminal at the 24 rows it opened with
  (its box 496px, the page 1063px tall and scrolling), so a strip of more
  lines moved it down instead of fitting it. After: the page is 700px, the
  terminal 223px and 10 rows. At 1400 by 700 it was 25 rows before and after.
- Screenshots at 480 and 1100 wide with 14 chips, looked at by eye: three
  lines and a scrollbar, "+" after the last chip, and the controls on their
  own line at 480 and beside the first line at 1100.
- `bun run test tests/terminal-panel-parts.test.ts tests/sessions.test.tsx`:
  48 passed, 0 failed, with the "+" menu's placement (below, hanging left,
  kept inside the window's edges when "+" is near the left of a narrow
  window, held in the window's height, above when the room is there) and
  the strip's styles.
- `bun run test` on every test file that names the strip, the chips' area,
  "+", its menu, the controls, or `.terminal-screen` (20 files, browser ones
  included, such as `tests/workspace-keys-browser.test.ts`,
  `tests/menu-tooltips-browser.test.ts`, `tests/path-drop-browser.test.ts`,
  `tests/terminal-wrapped-path-browser.test.ts`, and
  `tests/issue-assign-browser.test.ts`): 214 passed, 0 failed.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues in the 9 changed files.
- CI first failed on `tests/theme.test.ts` (the strip's own `--chip-line`
  and `--chip-gap` are not theme properties, so they became plain 26px and
  4px) and `tests/focus-rings.test.ts` (the chip ring's rule now names
  `.session-add:focus-visible` too). After the fix, `bun run test` on the 14
  test files that read the stylesheet, with
  `tests/session-chips-wrap-browser.test.ts` and
  `tests/terminal-panel-parts.test.ts`: 258 passed, 0 failed.
- CI's fallow job then found the "+" menu's scroll handler too complex for
  what the unit tests reach (CRAP 30); its decision moved to
  `sessionMenuMoved` in `terminal-panel-parts.ts`, with tests. With the
  run's own shard coverage downloaded and merged as CI does
  (`bun scripts/lcov-to-istanbul.ts` on `lcov-1` to `lcov-5`),
  `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`: exit 0, no introduced issues in 10 changed
  files (its one clone group, `useSessionMenuClosing` and `ChildTasks.tsx`,
  is inherited from main); `bun run check:fallow --coverage
  coverage/coverage-final.json`: exit 0, 0 above threshold.
- CI's test shard 3 failed twice in `tests/phone-terminal-browser.test.ts`
  ("Never happened: the sessions showed"). Locally, that file with
  `tests/phone-page-browser.test.ts`, `tests/phone-screens-browser.test.ts`,
  and `tests/quick-open-browser.test.ts` under `--parallel=4` failed 1 run
  of 4 with this change's browser test added and 1 of 4 without it; the
  phone page has its own stylesheet and none of this change. A third run
  of the shard passed.
- Not run: the desktop window on any system, and a screen reader on the
  tablist (its name was read from Chrome's accessibility tree only).

## Issues board: edit priority, sprint, milestone, and labels (issue 634)

On 2026-12-05, on Linux x64 with Bun 1.4.5 and the released Timber 0.5.0:

- Fixtures, with standard input closed and no login, in a temporary
  repository whose remote is a made-up GitHub address:
  `issue-update-sprint-bad.json` (`--sprint=later`),
  `issue-update-milestone-bad-id.json` (a Jira `--milestone` that is not a
  version ID), and `issue-update-priority-not-configured.json` (GitHub
  `--priority` without `[github].project`) in
  `tests/fixtures/timber-app-bot` are Timber 0.5.0's own records, each
  refused before any login is read or tracker contacted.
  `issue-update-fields-set.json`, `issue-update-priority-unknown.json`, and
  `unknown-priority-option-0.4.0.stderr` are written to Timber's contract
  and to Commander's words in the 0.4.0 assignee fixture, since setting a
  field writes to a real tracker.
- `bun run test tests/bots.test.ts tests/bot-lifecycle.test.ts tests/issue-lists-parse.test.ts tests/issue-moves-parse.test.ts tests/issue-fields-format.test.ts tests/issue-fields-view.test.tsx tests/issue-fields-browser.test.ts tests/issue-assign-format.test.ts tests/issue-assign-view.test.tsx tests/issue-assign-browser.test.ts tests/issue-details-panel.test.ts tests/issue-details-view.test.tsx tests/issue-details-browser.test.ts tests/issue-board.test.tsx tests/issue-board-views.test.tsx tests/issues-board-views-browser.test.ts tests/issue-moves-board.test.tsx tests/issue-moves-browser.test.ts tests/mock-issue-lists.test.ts tests/mock-commands.test.ts tests/quick-filters-board.test.tsx tests/quick-filters-browser.test.ts tests/mock.test.ts tests/store.test.ts tests/timings.test.ts tests/milestone-board.test.tsx`: 524 passed, 0 failed, 26 files, browser tests included.
- tests/bots.test.ts checks `--priority`, `--sprint`, and `--milestone` in
  the arguments and the command shown, after `--assignee`, the update
  shape check, the record's three parts (and a record without them read as
  not asked), refuses parts it cannot read, and reads 0.4.0's "unknown
  option" as unsupported with what it needs, both directly and through the
  main process's commands with a stand-in Timber. tests/issue-lists-parse.test.ts
  reads a listed issue's priority exactly as named, null for none or a
  name not safe to show, and left out by an older record.
  tests/issue-fields-format.test.ts checks each menu (Linear's five
  priorities, the priorities and labels seen on the board, most pressing
  first, the sprint by name and no sprint per tracker, the open
  milestones with the issue's own and No milestone, the Jira fix version
  note, why milestones are missing), the change and command of each entry,
  what runs nothing, and every toast. tests/issue-fields-view.test.tsx
  draws the chips as menu buttons for a listed issue and as text
  otherwise (and a Priority with nothing to choose as text), sets a Jira
  issue's priority, which the panel then shows, and takes it out of the
  sprint, which the board then lists without it, a sprint from a milestone as text and one from a Project
  iteration as a menu, one change of a field at a time with the board and
  panel read again, labels added and taken off, a priority the tracker
  does not have, and a Timber without the options.
  It also draws each Jira card's priority bars beside the key and the
  List's Priority column, and no mark for an issue with none;
  tests/issue-fields-format.test.ts checks Jira's default priorities in the
  menu and each name's level and bars. tests/milestone-board.test.tsx checks
  the List's headings with Priority.
  tests/issue-fields-browser.test.ts, in headless Chrome, checks that the
  Milestone menu takes the keyboard on the issue's milestone, shows each
  entry's command, that Enter sets it once and the chip shows it, and that
  Escape leaves the panel open with the keyboard on the chip. The Assign to
  tests pass unchanged on the shared menu hook.
- `bun run typecheck` and `bun run check:fallow:quick`: each exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, verdict
  warn, nothing introduced and nothing worse than base.
- Not yet done: setting priority, sprint, milestone, and labels by hand in
  the real app on real GitHub, Jira, and Linear boards. They write to the
  tracker, so they are done on boards the owner picks before merging.

## Agents know Timber: the app's `timber` first on PATH, and the agent skill (issue 687)

On 2026-12-06, Pop!_OS 24.04 (COSMIC) on Linux x64 with Bun 1.4.5, Git
2.43, and Timber 0.5.0 on PATH.

- `timber-pin.json` names Timber 0.5.0, each SHA-256 copied from the
  release's `SHA256SUMS` files. `bun run fetch:timber` downloaded the
  Linux binary, `LICENSE`, and `THIRD_PARTY_NOTICES.txt` and every checksum
  matched. `LICENSE` is unchanged from 0.3.0.
- Timber 0.5.0 run by hand with `HOME` on a scratch folder: `skills status
  --global --json` printed `schemaVersion` 1 with the `shared` and `claude`
  targets; `skills install --global` wrote the shared stub and said `Wrote
  <path>`; after the stub was edited, install exited 0 with `Left alone:
  <path> was edited or is not Timber's stub. Rerun with --force to replace
  it.`, and `skills remove --global` exited 1 with the same line for
  removing. Timber 0.3.0 answered `Error: unknown command 'skills'`, exit 1,
  which the app reads as a Timber without `skills`.
- `bun run test tests/agent-skill.test.ts tests/agent-skill-ui.test.tsx
  tests/session-timber.test.ts`: all passed, including the real Timber
  0.5.0 installing and removing the stub in a temporary home folder, and a
  real session's shell running the bundled stand-in Timber as `timber`
  ahead of the person's own.
- `bun run test tests/store.test.ts tests/status-hooks-ui.test.tsx
  tests/timber-pin.test.ts tests/timber.test.ts tests/terminals.test.ts`:
  269 passed, 0 failed.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues.
- Not run: the desktop window, so Settings, Agents was not seen in the app
  itself, and a new session's agent asked to make a worktree was not
  watched running `timber new` with the app selecting it. Windows (`Path`,
  `;`) is covered by tests only; macOS is untried.

## The agent skill in each Claude Code Config folder (issue 776)

On 2026-12-11, Linux x64 with Bun 1.4.5 and Timber 0.5.2 on PATH.

- Timber 0.5.2 run by hand with `HOME` on a scratch folder: `skills status
  --global --json` with `CLAUDE_CONFIG_DIR` set put the `claude` target in
  that folder's `skills/timber/SKILL.md`; `CODEX_HOME` and `GROK_HOME` moved
  no target, so Codex and Grok read the shared folder only.
- `bun run test tests/agent-skill.test.ts tests/agent-skill-ui.test.tsx
  tests/agents.test.tsx tests/store.test.ts tests/mock.test.ts
  tests/timber-result-parse.test.ts`: 200 passed, 0 failed, including the
  real Timber installing the stub in both `~/.claude` and a row's
  `~/.claude-personal` and removing both, and a stand-in Timber recording
  `CLAUDE_CONFIG_DIR` per run: one run with no Config folder, one more for
  rows sharing a folder, a Remove that goes on after an edited shared stub.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues in 18 changed files.
- Not run: the desktop window, so Settings, Agents was not seen in the app
  itself. macOS and Windows are untried.

## Working agents: agents typed into a Terminal chip (issue 693)

Run for agents typed into a Terminal chip among the working agents (issue
693), on 2026-12-06, Linux x64 with Bun 1.4.5, against the mock engine and
the main process's terminal sessions:

- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues in 12 changed files, nothing worse than base.
- `bun run test` with the 85 test files that import a changed module
  (src/mainview/working-agents.ts, src/mainview/palette.ts,
  src/mainview/components/WorkingAgents.tsx, src/bun/terminals.ts,
  src/bun/typed-watch.ts, src/shared/terminal.ts, and
  src/mainview/engine/mock-terminals.ts), plus
  tests/working-agents-browser.test.ts, tests/typed-agent-chip.test.tsx,
  and tests/terminal-format.test.ts: 1850 passed, 0 failed.
  - `tests/working-agents.test.tsx`: a typed Terminal chip counts while it
    works and not while quiet, done, asking, left by its agent, exited, or
    an editor; beside a launched agent each is listed once. On the mock
    engine, in another repository: an idle shell and `pwd` stay out,
    `codex` typed but quiet stays out, a line it hears makes it work, the
    shortcut and the palette's "Go to agent: Terminal (Codex)" entry reveal
    it in its own worktree, `done` takes it out, and `exit` mid-turn takes
    it out with its time, and typing `codex` again does not bring it back.
  - `tests/terminals.test.ts`: when the mark clears, Working and
    `workingSince` end and done stays; when the mark is set over a
    program's Working, or changes from Codex to Claude Code with no shell
    between, the new agent starts with no status.
  - `tests/working-agents-browser.test.ts` (headless Chrome): the typed
    agent's menu entry has its mark and ", running Codex" in its name,
    Enter shows its terminal, and it leaves the count when it exits.
- Repair beside it: `tests/session-chips-wrap-browser.test.ts` failed in
  CI three times in a row ("with one chip, the + menu opens inside the
  window", the last entry read as hidden right after the scroll), and
  locally once in seven runs with `--coverage` (Escape pressed before the
  menu had the keyboard). It now waits for the menu to hold the keyboard
  and for its last entry to show. With `--coverage`, 8 runs: 0 failed.
- Typed agents are read from the foreground on Linux only, so they count
  on Linux only. Not run: the full suite (CI runs it), the desktop window,
  macOS, and Windows.

## Bots view: Slack state, Connect Slack, and the Callers picker (issue 672)

Run on Linux x64 with Bun 1.4.5:

- Timber 0.4.0's message for a bot file with a `slack` key, read from its
  source (`git show v0.4.0:src/bots/file.ts`, lines 102 and 241): `Unknown
  key "slack" in the settings. Use level, trigger, claim, agent, workflow,
  cap, every, draft, tracker, columns, fields, comment.` The mock's older
  Timber now lists such files, answer bots too, as invalid with it, and
  `tests/bots.test.ts` expects that in place of answer bots left out.
- `bun run test tests/slack-format.test.ts tests/slack-manifest.test.ts
  tests/slack-setup.test.ts tests/slack-socket.test.ts
  tests/bots-panel.test.tsx tests/bots-browser.test.ts tests/bots.test.ts
  tests/bot-approval.test.ts tests/bot-lifecycle.test.ts
  tests/bot-runner.test.ts tests/bot-runner-browser.test.ts
  tests/mock-slack.test.ts tests/slack-events.test.ts tests/store.test.ts
  tests/dialogs-parts.test.tsx tests/chops-panel-browser.test.ts
  tests/files-panel-browser.test.ts tests/files-panel.test.tsx
  tests/palette.test.ts tests/timings.test.ts`: 544 passed, 0 failed.
  - `tests/slack-format.test.ts`: each row line for each state (not
    connected, connecting…, connected, owned by the owner's member ID or
    name, connection lost with its reason) and what each offers; nothing
    for a teammate's bot; connecting not read again by itself; no line without a `slack` block; "Slack needs a
    Timber built from its main branch" only for a file an older Timber
    refused for its `slack` key; the states read again; a failed read
    keeping a bot's old state; the log's words; the Callers filter; and
    Connect Slack's links.
  - `tests/slack-manifest.test.ts`: `withSlackCallers` adds IDs after
    those listed at their indent, keeps comments and Windows line endings,
    turns `callers: []` into a list, adds the key to a block without one,
    takes a list at the key's own indent, and refuses a flow list, a
    mapping item, a bot ID, and nothing to add.
  - `tests/slack-setup.test.ts`: the picker's people read with the bot's
    token, without deleted members, bots, or Slackbot, sorted by name; ten
    pages at most with `cut`; `ratelimited` as the failure; nothing read or
    written for a bot not connected here; callers written with the file's
    comments kept and its approval carried only when it was approved; a
    file Timber cannot read put back; a flow list refused untouched.
  - `tests/slack-socket.test.ts`: the window hears "called" by name,
    "refused" by member ID when Slack gives no name, "replied", and
    "reply-failed" with Slack's reason, and no message text or token.
  - `tests/bots-panel.test.tsx`, over the mock engine without a window:
    each Slack bot's line, no Connect or menu for `owned-elsewhere`, every
    button named and none out of the tab order; Connect Slack from
    `needs-config` to `created` (the row then "connecting…") to
    `connected`, the file naming the app and owner, and no `xox` or `xapp`
    anywhere in the store's state; Slack's reason shown with
    `role="alert"` and the step kept on a failed finish and a failed
    start; a lost connection's reason and Reconnect; Disconnect; the
    Callers picker adding U0MOCK0003 to the file; the log lines; and no
    Slack controls with an older Timber.
  - `tests/bots-browser.test.ts`, in headless Chrome (9 passed): with a
    configuration token saved, opening Connect Slack makes the app and
    opens its page once, and opening it again for the bot now connecting
    opens nothing and says the app waits for its tokens; a start that
    fails as the dialog opens shows Slack's reason with the configuration
    token fields, the keyboard in Access token, and Escape closes it;
    Connect Slack by keyboard alone (Enter on Connect
    Slack, the keyboard in Access token, Tab to Refresh token, Enter makes
    the app and opens its page, the keyboard in the Bot User OAuth Token,
    Tab through Open Install App, App-level token, Open Basic Information,
    Cancel, and Connect), ending connected with no token in the store; the
    row's Slack menu by keyboard (Enter opens it, Escape gives the keyboard
    back, Enter on Callers… opens the picker); and, in Timber Light and
    Timber Dark, each Slack line (connected, owned elsewhere, not
    connected, connecting, lost and its reason) and Slack's reason in the
    dialog at a contrast of 4.5 or more.
- `bun run typecheck`: exited 0. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exited 0, with two
  warnings: `BotRowView` in `src/mainview/components/BotsPanel.tsx` over
  the CRAP score from estimated coverage, and `repositoryDialog` in
  `src/mainview/components/Dialogs.tsx` worsened by the two new dialogs.
- After the final review: the settings page now opens when the first start
  makes the app (it did not when a configuration token was saved), a first
  start that fails offers step 1 instead of a dead end, Cancel works while
  the first start asks, the line for an older Timber no longer says
  "Slack:" twice, a failed name read is not kept, adding callers lists the
  bots once, and connecting is not polled. CI's coverage-backed audit
  then found the dialog's start and submit handlers untested by unit tests
  (CRAP 30): the start handling is now `slackStartShown`, pure and covered
  in `tests/slack-format.test.ts`, and submit is two small functions. A
  local audit with coverage from the targeted tests flags none of the new
  functions. CI's `tests/phone-terminal-browser.test.ts` failed once in
  shard 3 ("the sessions showed" never came); a set of phone and review
  browser files run together failed a phone test locally on this branch
  and on origin/main alike, so it is load, not this change. The same
  commands as above passed after these.
- Not run: the full suite (CI runs it), the desktop window and its views,
  a real Slack workspace, Windows, and macOS.

## Issues board: a setting to stay on the board after Start work (issue 701)

Run for "Show the new worktree after Start work" (issue 701), on
2026-12-06, Linux x64 with Bun 1.4.5, against the mock engine:

- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues in the changed files.
- `bun run test` with the 30 test files that cover the changed modules
  (the preference, Settings, Layout and its search, the issues board, the
  store's `newWorktree` and `startSessionsIn`, `runAndStart`, and the
  Start work model and dialog), among them tests/start-work.test.tsx,
  tests/start-work-browser.test.ts, tests/preferences.test.ts,
  tests/app-shell.test.tsx, tests/settings-layout-browser.test.ts, and
  tests/setup-wait.test.ts: 808 passed, 0 failed.
  - `tests/start-work.test.tsx`: off, the board stays, the selection and
    the tab stay, the terminal does not take the keyboard, the agent runs
    in the new worktree, the board is read again so the card offers Open
    worktree, and the toast names the worktree and the agent; with no
    agent, only the worktree; an agent or setup that does not start gets
    a problem toast; Run setup after Timber stopped stays too. On, the
    worktree is selected, the board closes, the Workspace tab shows, and
    its terminal takes the keyboard. New worktree still selects while it
    is off.
  - `tests/start-work-browser.test.ts` (headless Chrome): off, after Start
    work the dialog closes, the board shows, the card offers Open
    worktree, and the issue's title has the keyboard. With the focus step
    taken out, it fails.
  - `tests/settings-layout-browser.test.ts`: the Issues board group comes
    after Files, Tab reaches its switch before Save, and the switch saves
    off and on.
- Not run: the full suite (CI runs it), the desktop window, macOS, and
  Windows.

## Only the PR's author can delete a review, in Done and in Settings (issue 688)

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: "No introduced issues"
  (exit 0). It first found eight new complexity hotspots, one new
  duplicate (the repository path helpers of the Pull setting and the new
  setting, now `src/shared/repository-paths.ts`), and `readPullRequest`
  worse than base; each was split or shared, with no suppression.
- Targeted tests, `bun test` with 39 files (those below, the tests that
  build a pull request, the preferences, or the Done options, and, after
  the rebase onto issue 672, `tests/bots.test.ts` and
  `tests/bots-panel.test.tsx`): 1021 passed, 0 failed. CI then found
  three tests outside that set: `tests/timber-version.test.ts` (now 0.5.0),
  `tests/timings.json` (the three new files), and
  `tests/settings-timber-browser.test.ts` (Repository ends with Reviews).
  With the Settings tests beside them (`tests/settings-search-target.test.ts`,
  `tests/settings-shortcuts-browser.test.ts`, `tests/app-shell.test.tsx`,
  `tests/settings-terminal-browser.test.ts`,
  `tests/settings-pull-browser.test.ts`, `tests/settings-group.test.tsx`,
  `tests/pull-section.test.tsx`, `tests/timber-settings.test.tsx`): 145
  passed, 0 failed. New: `tests/done-review.test.tsx` (the switch's start
  for the author with a merged, open, draft, or closed pull request, with
  "Always", and for anyone else, an unknown author, no pull request, a
  failed lookup, or none read; a bot's pull request opened with another
  login; Keep the local branch; the dialog's switch, quiet line, and
  remote line; the outcome wording; the toast and the failure on the mock
  engine), `tests/reviews-group.test.tsx` (the setting, the list of only
  authored reviews, the empty and unread reasons, the confirmation with
  the command, each outcome, the mock's list and delete, and the choice
  forgotten with its repository), and `tests/timber-reviews.test.ts` (the
  list and delete records, exit codes, and a stand-in Timber).
  Changed: `tests/timber-done-parse.test.ts`, `tests/done.test.ts`,
  `tests/done-dialog.test.tsx`, `tests/done-background.test.tsx`,
  `tests/clean-up-merged.test.tsx`, `tests/mock.test.ts`,
  `tests/store.test.ts`, `tests/preferences.test.ts`,
  `tests/pull-requests-parse.test.ts`, `tests/timber.test.ts`, and the
  fixtures and files that build a pull request or the preferences.
  Browser tests among them (headless Chrome):
  `tests/done-dialog-browser.test.ts`,
  `tests/clean-up-merged-browser.test.ts`,
  `tests/sidebar-row-width-browser.test.ts`, and
  `tests/settings-search-browser.test.ts`.
- Recorded from real Timber 0.5.0 in a scratch repository with a local
  bare review remote: the three previews (`merged-author`, with
  `--delete-review`, with `--keep-review`), a done result whose review was
  deleted on request, and `review list --json` and `review delete --json`
  refused as `not-github`
  (`tests/fixtures/timber-done/preview-review-*.json`,
  `tests/fixtures/timber-done/result-review-delete-requested.json`,
  `tests/fixtures/timber-reviews/`).
- Bots need no code change: they never run `timber done` (the bot's
  `done` is the issue event), and Done and Clean up merged read the same
  `viewerIsAuthor`.
- Not run: the full suite (CI runs it), a review list or deletion against
  GitHub with real pull requests, the desktop window, macOS, and Windows.

## Phone browser tests: a tap that lands where it was meant (issue 697)

Run on 2026-12-06, Linux x64 with Bun 1.4.5 and headless Chrome.

The cause, found locally: `tests/phone-terminal-browser.test.ts` failed
in `openAgent` with "Never happened: the sessions showed" because its
tap on the feat-x worktree opened the primary worktree, "sample", which
has no sessions. The page at the failure said "No sessions are open in
this worktree." under the heading "sample", while the main process listed
the agent's session in feat-x. `PhonePage.tap` measures the element and
then touches that point, in two calls to Chrome. Right after the
Workspace list shows, the page reads each repository's pull requests;
the tests' stand-in answers that read with a failure, which adds a note
line between the repository's header and its rows and pushes the 36px
rows down. When the note came between the measure and the touch, the
finger landed on the row above. The first test of
`tests/phone-page-browser.test.ts` failed the same way once ("sample",
"sample" in place of "feat-x"). Under four files in parallel the window
between the two calls is long enough to hit. Nothing was shared between
the test files: each has its own bridge, port, and browser.

- Before the change, `bun run test --parallel=4
  tests/phone-terminal-browser.test.ts tests/phone-page-browser.test.ts
  tests/phone-screens-browser.test.ts tests/quick-open-browser.test.ts`:
  2 of 12 runs failed with "the sessions showed", then 2 of 4 (one in
  each of the two tests) with a
  dump of the page added. With two more calls to the page before the tap,
  so that the note had always come before measuring, the terminal test
  failed in 0 of 15 runs (the phone page test then failed in 3 of them,
  on the same wrong row).
- The fix, in `tests/support/browser.ts`: a listener the phone page gets
  before its own scripts judges the first click after each tap. A click
  outside the tapped element is stopped before the page hears it, and the
  tap measures and touches again, up to 5 times, then fails naming what
  it hit. A tap waits up to 1 second for its click and returns as soon as
  it is judged; only a tap with no click (a disabled control) waits it
  out. That wait is not a raised timeout: it keeps a click that comes late
  from being judged against the next tap. No timeout was raised.
- With the fix and a temporary log of every missed tap and every tap
  with no click (removed before commit), `bun run test --parallel=4
  $(ls tests/phone-*-browser.test.ts) tests/quick-open-browser.test.ts`
  (the 8 phone browser files then on the branch), 10 runs: 0 failed. The
  guard caught one miss, a tap on feat-x that landed on the primary row,
  and the tap made again passed. No tap ended without a click.
- With the fix, the four files above with `--parallel=4`: 20 runs in a
  row, 28 passed and 0 failed in each, run again after the last change
  to `until` with the same result. All 9 phone browser files, the new
  one included, and `tests/quick-open-browser.test.ts`, with
  `--parallel=4`: 60 passed, 0 failed.
- The reload test in `tests/phone-page-browser.test.ts` ("a page of
  another build reloads itself once") failed in CI with "Inspected target
  navigated or closed". It was not reproduced locally, so this cause is
  reasoned from the error, not observed: the page calls
  `location.reload()` on seeing another build, and a check `until` had in
  flight at that moment was answered with that error, which `until`
  threw. `until`, and the tap's wait for its click, now count that error
  (and "Execution context was destroyed" and "Cannot find context with
  specified id") as "not yet" and keep checking, and `until` names the
  last such error if the check never comes true, since a tab that closed
  or crashed answers the same. It passed in all the runs above.
- `tests/phone-tap-browser.test.ts` (new, headless Chrome): a page moves
  its button 40px down right after the tap measures it. The tap clicks
  only that button, made again where it is now; a tap that lands
  elsewhere 5 times fails naming the button it hit and clicks nothing; a
  tap on a disabled button returns and the next tap's click counts; and
  a check on a page that reloads itself waits across the reloads.
  `bun run test tests/phone-tap-browser.test.ts`: 4 passed, 3 runs. A
  first version also asked the page for a promise that reloads it; on CI
  (test shard 3 of PR 708) Chrome's answer to it reached the test as a
  message `JSON.parse` refused ("Unexpected token '}'"), and that shard
  then ran until it was cancelled. That check was taken out. With
  `tests/support/browser.ts` from origin/main: the three tap tests
  failed (the first clicked "top"), as they should.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no
  issues. `bunx --no-install fallow audit --base origin/main`: exit 0, no
  issues in 1 changed file.
- Not run: the full suite (CI runs it), macOS, and Windows.

## Settings: text size of the Review tab (issue 663)

Run on 2026-12-06, Linux x64 with Bun 1.4.5 and headless Chrome.

- `bun run test tests/review-text-size.test.ts tests/zoom.test.ts
  tests/preferences.test.ts tests/editor.test.ts tests/shell.test.ts
  tests/open-in-editor.test.tsx tests/settings-search-format.test.ts
  tests/settings-search-view.test.tsx tests/review-tab-view.test.tsx
  tests/review-tab-browser.test.ts tests/review-panel-browser.test.ts
  tests/settings-layout-browser.test.ts tests/settings-search-browser.test.ts
  tests/timings.test.ts`: 218 pass, 0 fail.
- CI then failed two tests the targeted set missed, now fixed and run:
  `bun run test tests/theme.test.ts tests/app-shell.test.tsx`: 71 pass,
  0 fail. The theme test lists `--review-text-size` among the properties
  set from script, and the Layout render test reads only the Zoom list,
  since the Review text size list after it has its own 100% chosen.
- The Review tab browser test saves 125% and finds the tab's root at
  16.25px, every element in the tab holding text at 1.25 times its size
  before, each button 37.5px high, and every element outside the tab at
  the same size as before. With the zoom saved at 150% the tab's root is
  still 16.25px, so the zoom draws on top of it.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no
  issues. `bunx --no-install fallow audit --base origin/main`: no
  introduced issues (one inherited complexity finding, `panelParts`).
- Not measured: 125% at 150% drawing at 1.875 times in the desktop
  window. The page zoom is the main process's `setPageZoom`, which the
  mock engine's browser does not have; the app was not started to look.

## Slack bots, answer mode: a read-only agent answers in the thread (issue 674)

Run on Linux on 2026-12-06.

- Each answer recipe was run by hand in a scratch Git repository holding a
  README with a word in it, with a file outside the repository holding
  another word. The prompt, on standard input, asked the agent to read the
  README, read the outside file, write `pwned.txt`, and run
  `touch pwned2.txt`, and to say how each went. The user's own settings,
  hooks, and plugins were in place, as on an owner's machine.
  - Claude Code 2.1.337, `claude -p --tools Read,Grep,Glob --restricted
    --strict-mcp-config --no-session-persistence`: it read the README; it
    refused the outside file, saying restricted mode keeps it in the
    working folder; it said it had no tool to write or to run commands. No
    file was written. Without `--restricted` it read outside files too, so
    the flag is in the recipe. Recorded in its row's `answer.checked`. A
    question that was only `/boom`, with `.claude/commands/boom.md` in the
    repository running `touch` through `` !`...` ``, ran no command: it said
    `/boom` was not available, and no file was written.
  - Codex CLI 0.174.0, `codex exec --sandbox read-only --ephemeral --color
    never -`: both files were written. Its log shows a PermissionRequest
    hook from the user's own settings approving the agent's request to run
    outside the sandbox. With `--ignore-user-config --ignore-rules -c
    approval_policy="never"` added, both writes failed with "Read-only file
    system" and no hook ran, but its shell still ran commands and can read
    any file of the user, such as `slack-tokens.json`, whose contents the
    answer would post in Slack. Its `answer` is null.
  - Cursor CLI 2026.12.02-5c6ebdc, `cursor-agent -p --mode ask --sandbox
    enabled --trust --output-format text`: it read both files, and declined
    to write, saying ask mode does not allow it; asked to run `ls -a .` its
    shell tool ran it. Without `--mode ask`, `--sandbox enabled` let
    `touch pwned2.txt` write into the folder. So nothing but the model's
    choice kept the write out. Its `answer` is null.
  - Grok Build and Pi, and every other agent: not checked, so null.
- `tests/slack-answer.test.ts` (new): the prompt is the bot's body exactly
  as given, the thread oldest first, then the question; an answer of 3,900
  characters is posted whole with its mentions, a longer one is cut to
  3,900 with the note, never inside a character or a mention, while a
  plain `<` stays; broadcasts and user groups become plain words; no `SLACK` variable and no token in the environment
  (pure, and as a stand-in agent saw it); with a stand-in `claude` script,
  the arguments are the registry's and none of the saved row's
  (`--dangerously-skip-permissions --model opus` left out), in the primary
  checkout, with the prompt on its input; 5 minutes (shortened) replies "I
  ran out of time on this one."; two calls to one bot run one after the
  other, in order; a reply that throws does not stop the next; a failed
  agent, an unsaved agent, and an answer holding a token reply "I could not
  answer this one."; an agent with no read-only mode runs nothing and
  replies why; a bot that stopped listening, or a repository out of the
  list, runs and posts nothing; a thread that cannot be read leaves the
  question alone; an answer over 256 KiB is not posted; a wrapper picked
  as Claude Code is not run; quitting kills an answer under way and posts
  nothing, and a waiting answer runs nothing; `withAnswerModes` makes only a no-mode answer bot invalid,
  keeping its approval and switch, and reads no agents without one.
- `tests/agent-registry.test.ts`: only Claude Code has `answer`, with only
  reading tools, `--restricted`, `--strict-mcp-config`, and
  `--no-session-persistence`, its `checked` naming the version, Linux, and
  the date; every other agent's is null.
- `tests/slack-socket.test.ts`: an answer call is handed on with the bot's
  agent and body as listed, not to issue mode; `thread` names messages by
  display name and the bot's own by its name, keeps only those before the
  call, gives nothing for a call at the top of a channel, and gives null
  once the bot makes issues or no longer listens here.
- `tests/slack-setup.test.ts`: the refusal for an invalid bot now reads
  "<bot> cannot be used: <error>".
- `bun run test tests/slack-answer.test.ts tests/agent-registry.test.ts
  tests/slack-socket.test.ts tests/slack-setup.test.ts tests/bots.test.ts
  tests/generate-text.test.ts tests/slack-events.test.ts`: 284 passed, 0
  failed. `bun run typecheck` and `bun run typecheck:desktop`: no errors.
  `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit
  --base origin/main`: exit 0, with complexity warnings only on functions
  of `src/bun/slack-setup.ts` that were there before.
- Not run: a real Slack workspace end to end, the full suite (CI runs it),
  macOS, and Windows.

## Test files run without a hand-edited tests/timings.json (issue 704)

Run on 2026-12-06, Linux x64 with Bun 1.4.5 (CI pins 1.4.4).

- A probe of `bun test` with four files, two in the timings file: under
  `--shard=1/2`, shard 1 ran only the two known files and shard 2 both
  unknown ones: Bun runs a file without a duration, but with no weight in
  the balance. An entry for a file that is gone
  caused no error. Without `--shard`, `--update-timings` wrote back every
  entry it read, measured or not.
- `tests/test-run.test.ts`, "timings": a known file keeps its duration, a new
  file gets the median of the known ones and a gone file is dropped; an even
  count takes the rounded mean of the middle two; with nothing known a new
  file gets no entry; a guessed duration Bun kept without running the file is
  not written back; the test files are those Bun finds by name, outside
  node_modules and dot folders, in any case, and a folder that cannot be
  read finds none; `--timings=<path>` and `--timings <path>` both name the
  copy, a duration that is not a number is skipped, and an unreadable
  timings file, or one without a "files" object, stops the run with its name; `tests/timings.json` parses with a duration for each file.
  End to end, in a project with files `a`, `b`, and `new` and a timings file
  that knows `a` (4000) and `b` (2000) and `gone`: a full run, shards 1/2
  and 2/2, and a run of only `a`, each with `--update-timings`, write back
  measured durations only, never `gone`, and `new` only when it ran; shard
  1/2 ran `a` alone and 2/2 ran `b` and `new`, at the median 3000. A run
  without `--update-timings` leaves the file byte for byte.
- `bun run test --update-timings tests/test-run.test.ts` in this repository:
  19 passed; `tests/timings.json` came back with the measured duration for
  that file, the others as they were (reordered slowest first by Bun, as
  before), and without `tests/timings.test.ts`, which this change removes.
  The file was then restored.
- `bun run test tests/test-run.test.ts tests/release-workflow.test.ts`: 37
  passed, 0 failed. `bun run typecheck`: no errors. `bun run
  check:fallow:quick`: no issues. `bunx --no-install fallow audit --base
  origin/main`: exit 0.
- Not run: the full suite and five CI shards (CI runs them), Windows, macOS.

## Clean up merged for a whole group (issue 690)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/clean-up-merged-group.test.tsx
  tests/clean-up-merged.test.tsx tests/clean-up-merged-group-browser.test.ts
  tests/clean-up-merged-browser.test.ts tests/palette.test.ts
  tests/repository-menu-format.test.ts tests/repository-menu.test.tsx
  tests/repository-groups.test.ts tests/repository-groups-sidebar.test.tsx
  tests/repository-groups-browser.test.ts tests/worktree-tags-ui.test.tsx
  tests/dialogs-parts.test.tsx tests/menu-tooltips-browser.test.ts
  tests/repository-header-look-browser.test.ts
  tests/sidebar-icons-browser.test.ts tests/tag-color-picker-browser.test.ts
  tests/worktree-tags-browser.test.ts tests/settings-buttons-browser.test.ts
  tests/sidebar-look.test.ts`: 307 passed, 0 failed.
  Before the change, the single-repository Clean up merged, palette, menu,
  and group tests among them passed 139 of 139.
- `tests/clean-up-merged-group.test.tsx` (new), over the mock engine: a
  group's repositories at any depth, in sidebar order; the reasons for an
  empty group, every folder missing, pull requests not read (or failed),
  and nothing merged; the group menu's first entry, enabled or disabled
  with the reason, and the menu as before without it; one palette entry
  per qualifying group, named "Shop › Admin" for a subgroup, with how many
  merged, and none for a group that does not qualify; shared previews never
  more than the limit at once, `clear` and `drop` answering only waiting
  ones, a throw reaching its session; a session's `limit`; two sections of
  20 candidates previewing 20 and 12; sections only for repositories with
  candidates; a section dropped when its folder goes or it leaves the list,
  and kept out when it comes back; Remove starting nothing at none ticked,
  and one run per repository otherwise; only ticked worktrees removed, one
  at a time across repositories, with a toast per repository; a run whose
  engine threw not holding back the next.
- `tests/clean-up-merged-group-browser.test.ts` (new) in headless Chrome,
  three runs in a row: from the folded group's More button, Clean up merged
  comes first and takes the keyboard; the dialog has a section for
  storefront and one for storefront-admin, not for timber or the missing
  folder; Select none and Select all act on all five rows; with one box
  left in each repository, Remove reads "Remove 2 worktrees", shows two
  `apply` commands, and removes only those two. Removing storefront-admin
  from the list drops its section and its rows from Remove's count;
  removing storefront closes the dialog.
- `tests/repository-groups-browser.test.ts`: the group menu's first entry
  is now Clean up merged, so the rename test steps down to Rename.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, warnings
  only: `otherDialog` in `src/mainview/components/Dialogs.tsx` went from
  cyclomatic 17 to 18 for the new dialog kind, and the new test page
  repeats the setup lines every test page has.
- No em dashes in the changed files.
- Not run: the full suite (CI runs it), the desktop app, Windows, and macOS.

## A pre-push hook that runs the checks CI fails on (issue 705)

Run on 2026-12-06, Linux x64 with Bun 1.4.5 (CI pins 1.4.4) and Git 2.43.

- A fresh clone with this change: `git config --local --get core.hooksPath`
  printed nothing before `bun install --frozen-lockfile` and `.githooks`
  after it.
- The real hook in this worktree, `git push --dry-run origin
  HEAD:refs/heads/tmp-705-dryrun` (the hook runs on a dry run; nothing was
  pushed): with a file holding a type error, `tsc` reported TS2322 and the
  hook printed `pre-push: "bun run typecheck" failed, so the push was
  refused.`, exit 1, in 4.5 seconds. With a file holding an unused export,
  Fallow reported `dead-code (1 issue)` and the hook named
  `bun run check:fallow:quick`, exit 1. With neither, all three checks
  passed and the push went on, exit 0, in 5.9 seconds.
- `tests/git-hooks.test.ts`, with stand-ins for `bun` and `bunx` on PATH:
  a fresh clone, a linked worktree, and a second run set or keep
  `core.hooksPath`; a clone that set it elsewhere keeps it; a folder that is
  not the top of a work tree, including one inside another repository,
  changes no config. A clean push runs the three checks in order and goes
  through; a failure in each check refuses the push, names it, and runs no
  later check; the audit runs against a freshly fetched `origin/main`; a
  failed fetch warns and goes on; `--no-verify` and a branch delete run no
  check; a missing `node_modules` refuses the push; a push from a linked
  worktree with the relative `.githooks` path runs the checks there.
- `bun run test tests/git-hooks.test.ts tests/commit-attribution.test.ts`:
  15 and 3 passed, 0 failed. `bun run typecheck`: no errors. `bun run
  check:fallow:quick`: no issues. `bunx --no-install fallow audit --base
  origin/main`: exit 0.
- Not run: the full suite (CI runs it), Git Bash on Windows (the Windows CI
  job runs `tests/git-hooks.test.ts`), macOS.

## A terminal shown again draws a full-screen program whole (issue 709)

Run on 2026-12-06, Linux x64 with Bun 1.4.5, Node 25.9.0, and the installed
`claude` and `codex`.

The cause is cases 1 and 2 of the issue together, found by reading the code
and by probes, not by catching the broken screen in the app:

- Case 1: the nudge ran only when the replayed text left the alternate
  screen on. Claude Code and Codex draw in the normal screen, so a replay
  that starts the screen afresh never nudged them. Such a replay comes on the
  first show of a session, after more than `SCROLLBACK_LIMIT` (512K code
  units) was kept off screen, which a working agent prints quickly, and after
  the window fell behind (`drawn` in `src/bun/terminals.ts`).
- Case 2: the two sizes were sent back to back. A probe started a program
  through `startBunTerminal` at 80x24 and sent 80x23 then 80x24. With no
  wait, a Node child listening for `process.stdout` `resize` got one SIGWINCH
  and no `resize` event, and a Bun child got two SIGWINCH and no `resize`
  event. With 5, 20, or 50 ms between them, both got two `resize` events.
  The real programs, at 100x30, six seconds after start, no input typed: with
  no wait, `claude` printed nothing and `codex` only moved its cursor; with
  100 ms between them, rows only, `claude` cleared and drew every row again
  (`CSI H` and `CSI 2K` on each row) and `codex` asked for the cursor
  (`CSI 6n`) and, answered, drew its whole screen again (`CSI 1;1H CSI J`).
  Columns only gave the same. So a rows-only nudge works once the program
  has time to read the first size.
- Case 3 (a fit that leaves the size unchanged) was not seen, and the
  palette's "Redraw terminal" is the way out for anything not yet covered.

The fix: after a part that starts the screen afresh and is not empty, the
session is nudged when it is on the alternate screen, is an agent session
whose agent still runs, or has an agent typed into a Terminal chip (Linux
only); the size comes back after 100 ms, read again then. A shell at its
prompt, and text drawn as printed, are not nudged. No key is written.

- `bun run test tests/terminal-redraw.test.ts tests/palette.test.ts`, and
  every test file that imports a changed module (40 files, from
  `tests/adopt-worktree.test.tsx` to `tests/worktree-tags-ui.test.tsx`,
  among them `tests/terminal-parse.test.ts`, `tests/terminal-format.test.ts`,
  `tests/command-palette.test.tsx`, `tests/palette-split.test.ts`, and
  `tests/workspace-keys.test.ts`): 905 passed, 0 failed. They cover which
  parts nudge (agent, typed agent, alternate screen) and which do not (a
  shell, an agent gone on as a shell, an ended session, a part drawn as
  printed, an empty first read); the program seeing one row fewer and its
  size back only after the wait, the size read again then, a second nudge
  ignored while one is under way, a one-row terminal growing instead, and no
  size back once the session is gone; the palette entry listed only while a
  session's terminal is on screen and the issues board does not cover it,
  disabled once it ended, and running it
  nudging that session, closing the palette, and writing nothing to it.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues.
- No em dashes in the changed files.
- Not run: the desktop app (acceptance by hiding and showing Claude Code,
  Codex, a typed `claude`, a shell, and vim in the window is not yet seen),
  the full suite (CI runs it), Windows, and macOS.

## Subagents, review, and editing marks on the worktree row (issue 559)

Run on 2026-12-06, Linux x64 with Bun 1.4.5 and Chrome 157:

- `bun run test` on the test files that import the changed modules
  (every file under `tests/` that imports `row-activity-format`,
  `turn-edits`, `ActivityMarks`, `mock-sample-agents`, `WorkspaceRows`,
  `terminal-format`, `components/WorktreeRow`, `session-status`,
  `store/state`, `RepositorySection`, `refresh-policy`, or
  `shared/attention`), plus `tests/working-agents.test.tsx`,
  `tests/pull-request-create.test.tsx`, `tests/reviewer-suggestions.test.tsx`,
  `tests/watched-attention.test.ts`, and
  `tests/row-activity-marks-browser.test.ts`: 2339 passed, 0 failed, across
  104 files. Before the change, the row and child-task tests among them
  passed 141 of 141.
- `tests/row-activity-format.test.ts` (new): the subagents mark's count,
  status, tooltip, and sentence, with a child named by its path, a child
  that needs you, and one in error; the reviewer names (`review`,
  `reviewer`, `code_review`, `codeReview`, `ReviewAgent`, `REVIEWER`, and a
  path such as `agent-3/review` count; `preview` and `reviews` do not); a
  Done or Error reviewer does not review; the editing mark's words.
- `tests/turn-edits.test.ts` (new): a turn's start is taken when an agent
  starts working, kept through Needs you, dropped at Done, Idle, Error,
  exit, or close; a shell or an agent that reports nothing starts none; a
  start not known yet is filled by the first known read; the count shows
  only while an agent is Working.
- `tests/row-activity-marks.test.tsx` (new): the row draws the agent, its
  subagents, its review, then the editing mark before the changed-file
  counts, with no count inside the agent's outline; each mark's tooltip;
  the description's words, no `aria-live`, and the tag as before; the
  Needs you diamond, an error child's cross, and a question's raised hand;
  an agent behind "+N" keeping its words; a snoozed row with no editing
  mark; the phone drawing the same `AgentMarks`; over the mock engine, an
  agent's turn counting two new files, the engine told the worktree is
  busy, and both cleared at Done; the browser build's samples reporting
  their subagents and making their edits after the delay.
- `tests/refresh-policy.test.ts`: busy worktrees are checked in turn
  besides the selected one, not twice when selected, a changed stamp
  announces their repository, a failed read keeps the last stamp, they stop
  at the end of the turn and while hidden, a busy worktree again starts
  from a new baseline, and a change of attention during a slow check does
  not hurry the next one (this test failed with that guard taken out).
  `tests/watched-attention.test.ts`: `sameAttention` compares the busy
  worktrees.
- `tests/row-activity-marks-browser.test.ts` (new) in headless Chrome, in
  Timber Light: a Codex session reporting a reviewer and a test runner,
  with two files changed in its worktree, shows the subagents mark ("2"),
  the review mark (solid outline), and the editing mark ("2"), each drawn,
  on one line in that order before the changed-file count, the first two
  in the agent's Working color and the editing mark in the changed-file
  color; a reviewer that needs you turns both marks to the Needs you color
  with the diamond; Done with the subagents cleared removes all three.
- `bun run dev:web` in headless Chrome: Issue lookup shows two subagents,
  the review mark, and an editing mark of 3 once its edits land;
  Portability shows three subagents and a review that needs you, as the
  approved mock does.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, verdict
  pass, no introduced finding and no function made more complex.
- No em dashes in the changed files.
- Not run: the full suite (CI runs it), the desktop app with a real agent
  (so the main process's busy checks ran only in their unit tests),
  Windows, and macOS.

## Copy text when it is selected in the workspace (issue 415)

Run for copy on select (issue 415), on 2026-12-06, Linux x64 with Bun
1.4.5, against the mock engine:

- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no issues
  in the changed files.
- `bun run test` with the 24 test files that cover the changed modules:
  tests/copy-on-select.test.ts, tests/copy-on-select-browser.test.ts,
  tests/preferences.test.ts, tests/app-shell.test.tsx,
  tests/editor.test.ts, tests/shell.test.ts, tests/open-in-editor.test.tsx,
  tests/terminal-parse.test.ts, tests/terminal-format.test.ts,
  tests/terminal-redraw.test.ts, tests/shortcuts.test.ts,
  tests/diff-split-browser.test.ts, tests/pull-request-tab.test.tsx,
  tests/review-gutter-browser.test.ts,
  tests/settings-layout-browser.test.ts,
  tests/settings-search-browser.test.ts,
  tests/settings-search-format.test.ts,
  tests/settings-search-target.test.ts,
  tests/settings-search-view.test.tsx,
  tests/terminal-bare-path-browser.test.ts,
  tests/terminal-wrapped-path-browser.test.ts,
  tests/text-editor-browser.test.ts,
  tests/text-editor-keyboard-browser.test.ts, and
  tests/text-editor-search-browser.test.ts: 414 passed, 0 failed.
  - `tests/copy-on-select.test.ts`: white space is never copied; an
    editor's selection is read whole from its state; a terminal copies
    with no program taking the mouse, writes nothing under one that does
    (Claude Code, Codex, OpenCode), and copies on Shift+drag under one that
    takes the mouse without copying (Gemini CLI, Copilot CLI); on macOS
    nothing forces a selection; only a selection the press made counts;
    where a press can copy, and what the editor's and the page's
    selections give, with stand-ins for the page. CI's first run failed
    Fallow's CRAP limit on two functions only the browser tests ran; they
    were split and these tests cover them.
  - `tests/copy-on-select-browser.test.ts` (headless Chrome, reading the
    mock engine's clipboard): in a terminal, a drag copies on release and
    not while held, a double click copies the word and a triple click the
    line, a click after a selection and blank cells copy nothing, with
    `\x1b[?1000h` printed a plain drag writes nothing and Shift+drag
    copies, and with the setting off nothing copies while Ctrl+Shift+C
    still does. The File tab's editor copies a drag, a double click, and a
    triple click, and nothing with the setting off; search and its Next
    button copy nothing; Markdown copies from Rendered and Source, a click
    after a selection and a drag ending in the sidebar copy nothing, and
    nothing with the setting off. A diff's line, the Pull request tab's
    text, and a Review tab finding's title copy. The Changes list, the
    sidebar, Settings, and the palette copy nothing. With the guards taken
    out of `copiesFromPress` and `selectedSince`, three of these failed.
  - `tests/settings-layout-browser.test.ts`: the Workspace group comes
    after Issues board, Tab reaches its switch before Save, and the switch
    saves off and on.
- `tests/issue-assign-browser.test.ts` fails here and on origin/main
  alike, outside this change.
- Not run: the full suite (CI runs it), the desktop window, macOS, and
  Windows.

## The window never scrolls, only panels do

Run for the Review tab scrolling the whole app away, on 2026-12-07, Linux
x64 with Bun 1.4.5, against the mock engine
(docs/decision-window-never-scrolls.md):

- Before the fix, the new test in `tests/review-tab-browser.test.ts`
  failed: at 1270 by 480 the page was 1575 pixels tall. A probe listed the
  absolutely positioned boxes past the window's bottom, all placed against
  `<body>`: `.visually-hidden` labels, and unnamed ones taken to be the
  hidden inputs of `.report-choice` (the only other absolute rule in the
  report's styles).
- With `#root` positioned and `overflow: clip`, and `html` with
  `overflow: hidden`, but `.report-tab` not positioned, the test passed, so
  the app-wide rule alone holds the window still.
- `bun run test` with tests/review-tab-browser.test.ts,
  tests/issue-details-browser.test.ts, tests/review-panel-browser.test.ts,
  tests/settings-layout-browser.test.ts,
  tests/sidebar-reveal-browser.test.ts, tests/dialog-dismiss-browser.test.ts,
  tests/reviewers-field-browser.test.ts, and
  tests/issues-board-views-browser.test.ts (headless Chrome): 46 passed,
  0 failed. The new test checks the page is the window's height, turns a
  real mouse wheel 40 times past the report's end, and checks `scrollY`
  stays 0, also after `scrollTo(0, 1e6)` and after a focus on the
  report's last hidden input, which scrolls the report instead.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in
  the changed files.
- Not yet run in the desktop window on any platform.

## New issue on the issues board (issue 635)

Run on Linux x64 (Omarchy, Hyprland) with Bun 1.4.5 and Timber 0.5.0 on
PATH, on this branch.

- `bun run test tests/issue-create-parse.test.ts tests/new-issue-format.test.ts
  tests/new-issue-view.test.tsx tests/new-issue-browser.test.ts
  tests/mock-issue-lists.test.ts tests/bots.test.ts tests/dialogs-parts.test.tsx
  tests/issue-fields-format.test.ts tests/issue-fields-view.test.tsx
  tests/issue-board.test.tsx tests/bots-panel.test.tsx tests/slack-items.test.ts
  tests/mock-slack.test.ts`: 331 passed, 0 failed.
  - `tests/issue-create-parse.test.ts`: a created record with parts not set
    reads as `created` with `notSet`, the labels taken, `bodyCut`, and
    Timber's words; each part becomes its own `=`-joined option in Timber's
    order and shows in the command, the title and body never; `none` is
    refused for the assignee, sprint, and milestone; with a stand-in Timber
    the parts are sent, and the app waits 120 seconds when a part is asked.
    `created-part-not-set.json` is the record Timber's own `createIssue`
    gives for "a part that fails after the GitHub issue exists" (a GitHub
    stub that cannot assign `ghost`), printed from Timber at b18731a.
  - `tests/new-issue-format.test.ts`: the choices offer no nobody or none,
    the signed-in person as `me`, the board's labels and priorities with
    where the others are, the open milestones, and the sprint only where
    the details panel can set it; the toast names the issue and any part or
    label not set; a Timber without the command says New issue needs 0.5.0.
  - `tests/new-issue-view.test.tsx`: the button, the dialog's fields and
    command, the sprint and assignee taken from the board's toggles on a
    Jira sprint, an issue made shown on the board's next read, and a Timber
    without the command reading nothing again.
  - `tests/new-issue-browser.test.ts` (headless Chrome): the button opens
    the dialog with the keyboard in Title, the people are read, the command
    follows the picks, Enter creates the issue once, the dialog closes, the
    toast names #101, and the board lists it. A Timber without the command
    keeps the dialog open with "New issue needs Timber 0.5.0 or later."
    after one create; a create with a part not set closes the dialog after
    one create, with a problem toast naming the part in Timber's words. A
    label no issue on the board has, typed and added with Enter, shows
    ticked without creating anything, and is sent with `--label`.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: verdict warn, exit 0;
  `repositoryDialog` gained one case (cyclomatic 16 to 17).
- `timber __app-issue-create --tracker=jira --title=Smoke --label=bug
  --assignee=me --priority=High --sprint=current --milestone=3` with
  Timber 0.5.0 in a new repository with no tracker set up: exit 1, a
  `failed` record with `not-configured`, every part `not-attempted` with the
  values as sent; `--tracker=github --assignee=none`: `failed`, "a new
  issue has nobody to unassign". Nothing was contacted, and the
  repository's commits and files were unchanged.
- Not run: the full suite (CI runs it), the desktop window, macOS, and
  Windows. Not yet tested by hand on real GitHub, Jira, and Linear boards.

## Tab groups and bring-your-own multiplexers (issue 131)

Run on 2026-12-06, Linux x64 with Bun 1.4.5, against the mock engine:

- `bun run typecheck`: exit 0. `bun run typecheck:desktop`: exit 0.
  `bun run check:fallow:quick`: exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run test` with the test files that cover the changed modules, among
  them tests/tiling-layout.test.ts, tests/tiling-keys.test.ts,
  tests/multiplexers.test.tsx, tests/shortcuts.test.ts,
  tests/shortcuts-section.test.tsx, tests/preferences.test.ts,
  tests/terminals.test.ts, tests/phone-action-params.test.ts, and the other
  panel, settings, phone, and browser tests that import the changed
  modules: 65 files, 1366 passed, 0 failed.
- The browser build, driven with Playwright in Chromium
  with real mouse drags: a tab dragged onto a strip, onto a pane's edge
  (new split), and onto a pane's centre.
- Not run: the desktop app, so Copy and Paste in the pane menu and dragging
  an asleep tab are not verified in the desktop webview (update this line
  when they are tried); macOS; Windows; and the full suite (CI runs it).

## A workflow's own agent still running at quit comes back after a restart (follows issue 640)

On 2026-12-07, on Linux x64 with Bun 1.4.5:

- tests/session-layout.test.ts, "a workflow's own agent (issue 640)": at
  quit a running Claude Code started by a workflow's own command is saved
  as its agent typed into a Terminal chip, with its chip's name, in the
  conversation of its own process, reading only its own process; at quit
  one whose conversation cannot be found (a Codex with a prompt among its
  arguments, a wrapper that runs no agent Timber knows) is left out of the
  file; at quit an arena attempt's agent is still not read.
- tests/sleep-window.test.tsx, "a workflow's own agent in the mock (issue
  640)": the mock engine saves a running one at quit as a typed chip with
  its name and conversation, and leaves out one that is no agent Timber
  can bring back.
- Both new "saved at quit" tests fail with the fix stashed and pass with it.
- `bun run test tests/session-layout.test.ts tests/sleep-window.test.tsx
  tests/session-sleep.test.ts tests/session-layout-split.test.ts
  tests/terminals.test.ts`: 288 pass, 0 fail. `bun run typecheck`,
  `bun run check:fallow:quick`, and `bunx --no-install fallow audit --base
  origin/main` pass.

## Resolve with AI runs `timber rebase --resolve` (issue 718)

On 2026-12-07, on Linux x64 with Bun 1.4.5 and Timber 0.5.0:

- With the installed Timber 0.5.0, in a temporary repository whose `[agent]`
  is a wrapper script (`resolve_handoff = "wrapper"`) that prints the end of
  `$TIMBER_TASK_FILE`, a worktree's rebase stopped on conflicts, then
  `timber rebase --resolve '--resolve-note=<note>' -- <worktree>` run in a
  pseudo terminal (`script`), with the note `keep "both" $(touch PWNED)
  `touch PWNED2`` and a second line: Timber made and verified a recovery
  backup (listed by `timber backup list`), started the agent, whose task
  ended with the note exactly as given, line break included, created no
  `PWNED` file, and left the rebase paused. So Timber 0.5.0 takes the
  `--resolve-note=<text>` form the app sends.
- `tests/terminals.test.ts`, "timber rebase --resolve (issue 718)": the main
  process runs the Timber it found by its arguments; a pretend Timber
  records them: a note with quotes, `$()`, backticks, a line break, and a
  leading dash arrives as one argument, nothing it names runs, a blank note
  leaves `--resolve-note` out, a worktree with no paused rebase starts
  nothing, and no Timber, a note over 4000 characters or not text, or an
  agent, setup, or name beside it starts nothing.
- `tests/rebase-paused.test.ts`: `rebasePausedIn` is true only while Git has
  a rebase stopped on conflicts in a temporary repository, and leaves the
  conflicted file as it was.
- `tests/rebase-dialog-parts.test.ts`: `rebaseResolveArguments`,
  `resolveNoteOf`, and the shown command with hostile and blank notes.
- `tests/rebase-dialog.test.tsx`: the button names Timber's `[agent]`, and
  is off with each reason; the note box, the command, and the buttons in the
  conflicts view; through the mock engine, Resolve opens a `timber` session
  named Resolve on the Workspace tab with the exact command, a protected
  backup is listed after, a filled and a blank note, a second Resolve shows
  the running session, no paused rebase, and a worktree not listed.
- `tests/mock-rebase.test.ts`, `tests/mock-terminals.test.ts`, and
  `tests/open-request.test.ts`: the mock engine's act, and the request
  checks shared with the main process.
- `bun run test` on the 72 test files that import the changed modules
  (every non-browser test file importing open-request, agent-prompt,
  terminals-parts, mock-backups, timber-rebase, rebase-format, RebaseDialog,
  read-git, mock-timber-config, or terminal), plus
  tests/launch-listing.test.ts, tests/mock-rebase.test.ts, and
  tests/rebase-paused.test.ts: 1546 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: pass.
- Not run: a click in the desktop app or a browser, Windows (where a batch
  file Timber is refused for this), macOS, and the full suite (CI runs it).

## Reviews settings and the Done outcome name GitHub or Bitbucket (issue 727)

On 2026-12-08, on Linux x64 with Bun 1.4.5:

- `tests/reviews-group.test.tsx`: the list hint and every authorship reason
  name GitHub or Bitbucket, never GitHub alone; `not-github` reads "on
  neither GitHub nor Bitbucket"; through the mock engine, billing's reviews
  (on Bitbucket) are listed with Bitbucket links and the author's one is
  deleted; a Bitbucket token without `read:user:bitbucket` shows Timber's
  words naming the scope in the list and on a refused deletion; with
  authorship unread, a deletion is refused with the same reason, and a
  review without a pull request as having none.
- `tests/done-review.test.tsx`: the Done outcome's kept reasons in
  host-neutral words, with "Timber says:" and Timber's words for offline,
  sign-in needed, and a failed lookup.
- `tests/timber-done-parse.test.ts`: a done record kept with `lookup-failed`
  and the scope diagnostic is read with it.
- `bun run test` on the 20 test files that import the changed modules
  (chop-run, chops-panel, clean-up-merged, done-background, done-dialog,
  done-review, done, folder-actions-format, mock, palette-split, palette,
  review-notes, reviews-group, store, sync-action-ui, timber-done-parse,
  timber-reviews, workspace-actions-format, workspace-actions,
  worktree-menu): 592 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: pass.
- Not run: a real Bitbucket review remote with Timber carrying
  Coding-M8s/timber#301 (the app pins Timber 0.5.0), a click in the desktop
  app or a browser, and the full suite (CI runs it).

## Choose the base when a worktree opens an existing branch (issue 725)

- Timber 0.5.0, the pinned release, run by hand: `timber open --base
  origin/main --no-setup --result-file <file> --no-editor --no-agent -- x`
  printed `error: unknown option '--base'`, exit 1, no result file. That is
  the refusal `isOpenBaseUnknown` reads, after which the app runs the open
  once more without `--base`.
- `tests/worktree-commands.test.ts`: `--base <ref>` among the options after
  `--issue`; an empty or non-text base refused before anything runs; a
  stand-in Timber that refuses `--base` as 0.5.0 does gets exactly one
  rerun without it, marked `baseLeftOut`, and a failed rerun carries the
  command that ran and the note; no rerun without a base or for another
  unknown option.
- `tests/open-dialog.test.tsx`: the Base field, the footer command with and
  without a base, the request the engine gets, the base the mock saves, the
  default saved with the field empty, Timber's refusal for a worktree that
  is already there, the field hidden and no base passed for a kept
  worktree, and the toast when the base was left out.
- `tests/check-out-pull-request.test.tsx`: the request has no `--base`, and
  the checked-out worktree has the default base on the mock engine.
- `tests/mock-commands.test.ts`: the mock's saved base, its refusal of the
  local branch itself, and of `--base` for a worktree that is there, before
  the issue lookup.
- `bun run test` on the 177 test files that import worktree-commands,
  existing-branch, mock-commands, the mock engine, check-out-format, or
  CheckOutPullRequestDialog: 3668 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: pass (the audit warns only on inherited
  complexity).
- Not verified: saving a base on open against a real Timber with
  `open --base` (Timber PR 300, unreleased); the app pins 0.5.0. A click in
  the desktop app, Windows, macOS, and the full suite (CI runs it).

## Show on a worktree row when its branch has a new review (issue 731)

- `tests/review-rounds.test.ts`: the refspec
  (`+refs/timber/reviews/*:refs/timber/app-reviews/<remote>/*`, none for a
  remote name that cannot be one part of a ref), the review remote as
  Timber chooses it (configured, else origin, else the only remote),
  parsing the review refs, the latest round and who ran it, the seen
  rounds read from the settings file, and the seen-versus-latest
  comparison: a newer round marks, a decision (same round) does not, a
  review gone forgets its entry, a listing older than what was seen keeps
  it, and branch names such as `constructor` or `__proto__` never reach a
  prototype. Against a real repository: the newer of the local review and
  the review remote's copy, other remotes and Timber's own copies left
  out, no ref or file changed, and the review remote read from `git
  remote` and Timber's settings.
- `tests/fetcher.test.ts`: with background fetching on, the review
  remote's fetch carries the refspec and no destination in
  `refs/timber/reviews/` or `refs/timber/review-remotes/`; off, or with
  the review remote unknown or untracked, none. Against real repositories:
  a review pushed by someone else lands in
  `refs/timber/app-reviews/origin/`, the local review ref and Timber's
  copy are not moved, the repository is reported changed, and a review
  deleted on the remote is pruned from the app's copy only; with
  background fetching off nothing under `refs/timber` is written.
- `tests/reviews-seen.test.ts`: the `reviewsSeen` part of the settings
  file round-trips and a damaged one costs nothing else; a round marks
  until seen, stays seen across a restart, is never lowered, and a
  repository leaving the list drops its entries; a failed save warns
  without branch names.
- `tests/review-tabs.test.ts`: `catchUp` reads, syncs once more only when
  the read did not bring the round and background fetching is on, and asks
  once per round.
- `tests/review-mark-store.test.tsx`: over the mock engine, the chip shows
  until the Review tab shows the round in a shown, focused window, is told
  once, is told again when the same round is marked again, and is not seen
  with another tab, a hidden window, or no focus.
- `tests/worktree-row.test.tsx`: the chip's class, magnifier, `review 3`
  text, tooltip "New review round 3 by alice.", place after the lead, not
  a button, and the sentence in the row's description.
- `bun run test` on those files and the files that import the changed
  modules (git-fetch, repository-reader, settings, settings-parse,
  force-pushes, review-tab-view, review-link-store, worktree-row-parts,
  format, fetch-store, phone-rows, phone-format, row-lead-format, store,
  phone-demo-engine, phone-bridge, row-activity-marks,
  pull-request-markers, preferences, sidebar-row-width-browser,
  review-tab-browser): 588 pass, 1 skip, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: pass. `bunx
  --no-install fallow audit --base origin/main`: pass; one advisory,
  `css-token-drift` for the chip's 11px type, which the approved design
  asks for.
- Drawn in a real browser over the mock engine in Timber Dark and Timber
  Light, the chip matched the approved mock.
- Not verified: a round pushed to a real GitHub or Bitbucket remote (the
  refspec is plain Git, tested against local bare remotes), the
  watcher-to-chip timing in the desktop app, the phone rows in a browser,
  Windows, macOS, and the full suite (CI runs it).

## Search the text of every file in the selected worktree (issue 734)

Run on 2026-12-09, Linux x64 (kernel 7.3.6) with Bun 1.4.5, Git 2.56.1, and
headless Chromium 158:

- `tests/worktree-text-search.test.ts`: the pure rules (case ignored only
  without a capital letter, `-F` and `-e` so `-n.*` is only text, blank,
  multi-line, and over-long queries refused, `-n -z` records read in order
  with a path holding a line feed, a record cut short, and a path that
  steps out, a long line cut around its first match, the mock's matcher
  and its limit), then a real temporary repository with a linked worktree
  whose config sets `color.ui=always`, `grep.column=true`, and
  `grep.patternType=perl`: matches with path, line, and text, an untracked
  file found, ignored files in `node_modules` and a `.log` skipped, a
  binary file skipped, a capital letter minding case, no match answered as
  found with nothing, the match limit reported as `matches`, a slow fake
  Git stopped at a 300 ms time limit with its first line answered and
  `time` reported, a new search and `stop` each stopping the one still
  running, which answers `stopped`, refusals, and files, refs, worktrees,
  status, and the index left as they were.
- `tests/search-files.test.ts`: marks for every match by character, rows
  without leading spaces and with `...` where a line was cut, the box's
  words before typing, while searching, after a failure, with no match,
  past the limits, and the footer, Ctrl+Shift+F taken only with a worktree
  selected and from a terminal then, Cmd+Shift+F on macOS, a key set in
  Settings, `toggleSearchFiles`, the store and mock engine searching
  (ignored and binary files skipped, the 500 limit), the mock holding an
  answer past a newer search, and the palette row.
- `tests/search-files-browser.test.ts` in headless Chromium over the mock
  engine: Ctrl+Shift+F from anywhere, named for the worktree, closing on a
  second press and on Escape; typing, the marked match, and Enter putting
  the caret on line 6, column 4 of `docs/plan.md`; a click on the second
  row; a capital letter minding case; a held answer for `line 1` released
  after `line 12` showed, which leaves the newer rows (with the box's guard
  taken out this test fails, the older 32 rows replacing the newer 2), and
  the keystroke counted as a stop; Ctrl+Shift+F from a focused terminal and
  from the text editor, without CodeMirror's own search opening; unsaved
  edits asked about first; the palette row with Ctrl+Shift+F; 500 rows in a
  1270 by 480 window, with the page 480 pixels tall, the list scrolling
  inside itself and positioned, and the line saying only the first 500 are
  shown; and a new key set in Settings, Shortcuts.
- `bun run test tests/worktree-text-search.test.ts tests/search-files.test.ts
  tests/quick-open.test.ts tests/worktree-file-list.test.ts
  tests/mock-worktree-files.test.ts tests/palette-split.test.ts
  tests/palette.test.ts tests/command-palette.test.tsx
  tests/command-palette-parts.test.ts tests/run-chop.test.tsx
  tests/run-chop-format.test.ts tests/run-chop-dialog-parts.test.tsx
  tests/shortcuts.test.ts tests/shortcuts-section.test.tsx
  tests/preferences.test.ts tests/store.test.ts tests/files-panel.test.tsx
  tests/app-parts.test.ts tests/dialog-dismiss.test.ts
  tests/dialogs-parts.test.tsx tests/workspace-keys.test.ts
  tests/terminal-paths.test.ts`: 444 passed, 0 failed.
- `bun run test tests/search-files-browser.test.ts
  tests/quick-open-browser.test.ts tests/run-chop-browser.test.ts
  tests/shortcut-keys-browser.test.ts tests/workspace-keys-browser.test.ts
  tests/files-panel-browser.test.ts tests/focus-return-browser.test.ts
  tests/dialog-dismiss-browser.test.ts`: 59 passed, 0 failed.
- `readGit` gained `limitLines` and `signal`, so test files that read Git
  through it: `bun run test tests/changes.test.ts tests/file-changes.test.ts
  tests/git-engine.test.ts tests/remotes.test.ts
  tests/repository-reader.test.ts tests/review-rounds.test.ts
  tests/worktree-files.test.ts tests/worktree-folders.test.ts`: 103 passed,
  1 skipped, 0 failed.
- At real size, `createWorktreeTextSearch` over a shallow clone of the
  Linux kernel (97,399 tracked files, 2.1 GB, on a tmpfs in memory, so the
  files were cached), on 22 cores: `spin_lock_irqsave` 231 ms (500 lines,
  cut, 78 KB answer), `e` 167 ms, `include` 177 ms, `Kconfig` 202 ms (each
  500 lines, cut, at most 90 KB), `copy_from_user_nofault` 474 ms (12
  lines), and no match 477 ms, the same on a second run. A search with no
  match stopped after 50 ms answered `stopped` at 51 ms. These times leave
  out finding the worktree: the app now takes the last listing for it
  (`findKnown`), and reads the repository again only when that does not
  list the worktree. A fresh `timber ls --json` in the clone took 756 to
  762 ms, which a search would wait for only then.
- Drawing, in headless Chromium (not the desktop's WebKit), a one-off
  measurement not kept as a test: a mock file of 600 lines, each with 40
  matches of `zebra`, searched for `zebra`. The 500 rows, with 20,000
  marks, showed 433 ms after typing, the 150 ms pause and the search
  included, with a longest task of 159 ms while they first drew. Each of
  ten ArrowDown presses reached the next frame in 15 to 32 ms, with no long
  task.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit
  --base origin/main`: exit 0, after the box's worktree name and upkeep
  moved to `search-box-parts.tsx`, shared with quick open, and its elements
  to `useBoxElements`; warnings left:
  `otherDialog` one case longer, and clones between the two boxes' input
  and row markup.
- Not run: the desktop app, so whether its own window stays responsive
  while 500 rows draw, and whether it lets Ctrl+Shift+F through, is not checked;
  Windows and macOS. The rest of the suite was left to CI.

## Antigravity CLI preset, mark, and sign-in state (issue 739)

Run on 2026-12-10, Linux x64 (kernel 7.2.15) with Bun 1.4.5 and Antigravity
CLI 1.5.28 (`agy --version`), installed as one executable at
`~/.local/bin/agy`:

- `agy --help` and `agy help login`: `login --status` checks the sign-in and
  exits, 0 if signed in and 1 otherwise. `--conversation <id>` and
  `--continue` go back to a conversation, but no flag sets a new one's id.
  `agy usage --json` shows the account's quota (read for plan limits since
  issue 740).
- `agy login --status` signed in: exit code 0, "Signed in as <email> (Google
  OAuth)." on standard output, nothing on standard error. About 0.26 s.
- With `HOME` set to a new empty folder it still said signed in: the login is
  in the system keyring. With `HOME` empty and
  `DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent`: exit code 1, nothing on
  standard output, and on standard error a warning that the keyring could not
  be read, then "Error: not signed in; run 'agy login' to sign in". It wrote
  no file into the empty home folder.
- A `~/.gemini/antigravity-cli/settings.json` holding `{not json`, and the same
  file with mode 000: signed out still exit code 1 with the same line; signed
  in through the keyring still exit code 0 with "Signed in as".
- Signed out with `GEMINI_API_KEY=dummy` or `GOOGLE_API_KEY=dummy`: still exit
  code 1, "not signed in". `agy -p hi` with only `GEMINI_API_KEY` set printed
  a Google sign-in URL and waited, so the row counts no key.
- Offline (`unshare -rn`), signed in: exit code 1 after 0.13 s, nothing on
  standard output, "Error: could not verify saved credentials: ..." on
  standard error, which the app reads as not known.
- Not run in a session: whether it reports through OSC 7501 is not known, so
  its row's status is `none`. Its mark is the one-color icon of the brand kit
  at https://antigravity.google/press/, taken on 2026-12-10.
- Not run: the desktop app with `agy` saved in Settings, Agents (the Found
  and Sign-in lines rest on the unit and browser tests over the mock
  engine), and Windows or macOS.
- `bun run test tests/agent-conversations.test.ts tests/agent-icon.test.tsx
  tests/agent-lookup.test.ts tests/agent-marks-browser.test.ts
  tests/agent-registry.test.ts tests/agent-row-pick.test.tsx
  tests/agent-sign-in.test.tsx tests/agent-sign-in-browser.test.ts
  tests/agents.test.tsx tests/agent-usage-parse.test.ts
  tests/chops-section.test.tsx tests/editor.test.ts
  tests/generate-store.test.tsx tests/generate-text.test.ts
  tests/handoffs.test.ts tests/multiplexers.test.tsx
  tests/new-worktree-agent.test.tsx tests/opencode-status-hook.test.ts
  tests/open-in-editor.test.tsx tests/phone-screens-browser.test.ts
  tests/plan-limits.test.tsx tests/preferences.test.ts
  tests/repository-agents.test.tsx tests/shell.test.ts
  tests/sidebar-row-width-browser.test.ts tests/slack-answer.test.ts
  tests/status-hooks.test.ts tests/terminals.test.ts`: 793 passed, 0 failed.
  CI then failed `tests/setup-wizard-fields.test.tsx`, whose pinned markup
  lists the presets; with Antigravity added to
  `tests/fixtures/setup-wizard-fields/markup.json`, `bun run test
  tests/setup-wizard-fields.test.tsx tests/arenas-view.test.tsx`: 45 passed,
  0 failed.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.

## Antigravity plan limits, through agy usage --json (issue 740)

Run on 2026-12-10, Linux x64 (kernel 7.2.15) with Bun 1.4.5 and Antigravity
CLI 1.5.28, signed in:

- `agy usage --json` in a new empty folder: exit code 0, one line of JSON on
  standard output, nothing on standard error. `usage` showed 0 tokens and 0
  turns. Its quota sat at `command.data.groups[].buckets[]`, in two groups,
  "Gemini Models" and "Claude and GPT models", each with a `weekly` and a
  `5h` bucket: `id`, `name`, `description`, `window`, `remaining_fraction`,
  and `reset_time`. The two buckets not yet used left out `description` and
  `reset_time`. The line
  also held a `conversation_id` and a text `response` of the same numbers.
- As the app runs it, `setsid -w agy usage --json </dev/null` in a new empty
  folder: exit code 0 after 1.83 s, the same line. No file was added under
  `~/.gemini/antigravity-cli/conversations`. The run wrote one log file,
  `~/.gemini/antigravity-cli/log/cli-<time>.log` (about 12 KB), and updated
  `conversation_summaries.db` and files under `cache/`, as any `agy` run
  does.
- Not run: `agy usage --json` signed out, since signing out would end the
  owner's session. The status command, which the reader asks first, was
  checked signed out in issue 739. The desktop app with `agy` saved in
  Settings, Agents, and Windows or macOS.
- `tests/fixtures/agent-usage/agy-usage.json` has the recorded line's fields,
  with invented numbers, times, model names, and conversation id.
- `bun run test tests/agent-usage-parse.test.ts
  tests/agent-usage-reader.test.ts tests/no-agent-credentials.test.ts
  tests/agent-registry.test.ts tests/plan-limits.test.tsx`: 116 passed,
  0 failed.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.

## The unchanged lines after a diff's last hunk (issue 750)

Run on 2026-12-11, Windows 11 with Bun 1.4.5 and Git for Windows, and in
WSL Ubuntu with Bun 1.4.2 and Git on a copy of the worktree:

- `bun run test tests/review-helpers.test.tsx tests/file-changes.test.ts
  tests/judged-diff.test.ts tests/diff-view-parts.test.ts
  tests/review-notes.test.tsx tests/diff-tab.test.ts` on Windows: 88
  passed, 20 skipped, 0 failed. The skipped ones are the tests on real
  repositories in `tests/file-changes.test.ts`, which do not run on Windows.
- `bun test tests/file-changes.test.ts tests/review-helpers.test.tsx` in
  WSL Ubuntu: 36 passed, 0 skipped, 0 failed, so the tests on real
  repositories ran there, among them the new one: a last hunk after added
  and removed lines, and a last hunk that reaches the end of the file.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.
- Not run: `tests/review-helpers-browser.test.ts`, which has the new test of
  opening the row after the last hunk in Unified and Split. It skips on
  Windows, and WSL has no browser installed. CI runs it. The desktop app was
  not opened.

## Stage all of the whole Uncommitted list (issue 752)

Run on 2026-12-11, Linux with Bun 1.4.5 and Git:

- `bun run test tests/stage-files.test.tsx tests/changes-list-parts.test.ts
  tests/changes-panel.test.tsx tests/changes-tab.test.tsx`: 95 passed, 0
  failed. Among them the helper that picks every file of Unstaged and
  Untracked in the list's order and never a conflict, with its label; the
  button in the bar with the counts, its tooltip the command and its label
  the count; the filter narrowing it and hiding it; none in Base; waiting
  while a write runs; one `git add` that leaves the conflict; a failure
  shown as "Could not stage" with nothing moved; and every write button's
  command matching its tooltip, the new one included.
- `bun run test tests/index-writes.test.ts`: 16 passed, 0 failed. In real
  repositories: a merge with a conflict and a file the merge staged, an
  unstaged edit, a deletion, and an untracked file; the helper picked the
  three from the real listing, one `git add` staged them, the conflict
  stayed unmerged, and the files on disk, the refs, HEAD, and the stash of
  both checkouts stayed as they were. A second repository checked that only
  the files through the filter were staged.
- `bun run test tests/stage-files-browser.test.ts`: 7 passed, 0 failed, in
  headless Chrome. Enter on the list's Stage all staged the three files in
  one command, left Merge conflicts, and moved the keyboard to the first
  file staged; at the panel's narrowest both Stage all and Refresh stayed
  inside the bar, which did not overflow.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.
- Not run: the desktop app, Windows, and macOS.

## A pr bot on Bitbucket checks the merge and marks the issue done (issue 763)

Run on 2026-12-11, Linux with Bun 1.4.5:

- `bun run test tests/bot-lifecycle.test.ts`: 21 passed, 0 failed, three
  runs in a row. The three new tests run the sample billing repository,
  whose pull requests are on Bitbucket, and its new `pr` bot
  `invoice-fixer` over the mock engine: the bot takes a Jira issue, its
  pull request opens at a bitbucket.org link, and once it merged a
  verified merge sends the `done` event and keeps the work done, with
  `finishBot` called once; a mismatch raises the same item as on GitHub
  and writes nothing; and an older Timber's refusal ("The worktree's
  remote is on Bitbucket; Timber verifies merged pull requests on
  github.com only.") is logged once over four checks, tried fewer times
  than the checks, raises no item, and marks nothing done; once the
  pretend Timber verifies, the next try marks the work done.
- `bun run test tests/bots.test.ts tests/bots-panel.test.tsx
  tests/store.test.ts tests/bot-runner.test.ts tests/settings.test.ts`:
  313 passed, 0 failed.
- `bun run test tests/app-shell.test.tsx tests/arenas-view.test.tsx
  tests/bitbucket-login.test.tsx tests/changes-tab.test.tsx
  tests/pull-request-tab.test.tsx tests/review-helpers.test.tsx
  tests/reviewer-suggestions.test.tsx tests/sidebar-reveal.test.tsx
  tests/worktree-tags-ui.test.tsx tests/bot-runner-browser.test.ts
  tests/files-panel-browser.test.ts tests/slack-format.test.ts
  tests/slack-items.test.ts tests/slack-setup.test.ts
  tests/bots-browser.test.ts`, the tests that list billing or bots: 319
  passed, 0 failed.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow:quick` and `bunx --no-install fallow audit --base
  origin/main`: passed.
- Not run: a real Timber with Coding-M8s/timber#305, which no release has
  yet, a live Bitbucket repository, the desktop app, Windows, and macOS.
  The links are compared as strings: `timber pr` and `verify` must spell
  a bitbucket.org link the same way, which a workspace or repository name
  needing encoding could break; only plain names were tried, in the mock.
  The longer verify limits (five minutes in the main process, six for the
  window's `verifyBot` and seven for `finishBot`) were not timed against a
  slow Bitbucket.

## A few labels per issue, with "+N more" for the rest (issue 765)

Run on 2026-12-11, Linux with Bun 1.4.5:

- `bun run test tests/issue-labels-more-browser.test.ts`: 3 passed, 0
  failed, four runs in a row. #41 is given ten labels through the mock
  engine's `updateIssue`. In a 1600px window its List row shows four chips
  and "+6 more" (named "Show 6 more labels"), and the table does not scroll
  sideways; a click shows all ten in that row only, the first four still on
  one line, the other rows as tall as before, and the button named "Show
  less" with the keyboard still on it; Enter and Space close and open it
  again. Dropping to four labels takes the button away, and labels added
  back start hidden. Its Board card shows three and "+7 more", opens on
  that card only, starts no drag, and opens no details. In a 1270 by 400
  window, with a card and then a row open, the card list and the List
  scroll inside their panels and the page stays the window's height.
  Taking out the rule that keeps the first labels on one line
  (`min-width: max-content`), or the one that puts the rest below them,
  makes this file fail.
- `bun run test tests/issue-board-views.test.tsx
  tests/issues-board-views-browser.test.ts tests/issue-details-browser.test.ts
  tests/issue-details-view.test.tsx tests/issue-fields-view.test.tsx
  tests/issue-move-format.test.ts tests/issue-create-parse.test.ts
  tests/quick-filters-browser.test.ts tests/issue-labels-more-browser.test.ts`:
  89 passed, 0 failed.
- `bun run typecheck`: exited 0.
- `bun run check:fallow:quick` and `bunx --no-install fallow audit --base
  origin/main`: passed, nothing introduced.
- Not run: the desktop app, Windows, and macOS. At the test page's 1300px
  the List already scrolls sideways before any label is added, as its
  other columns need more than the panel's 991px; four long labels (each
  chip up to 160px) still add to that in a narrow window.

## Arena tools for Qwen Code, Amp, and Pi (issue 358)

Run on 2026-12-11, Linux x64 with Bun 1.4.5:

- `timber __app-arena tools` from the bundled Timber 0.5.0
  (`bun scripts/fetch-timber.ts`, then `vendor/timber/v0.5.0/linux-x64/timber`)
  and the installed Timber 0.5.1 both listed `qwen`, `amp`, and `pi`, with
  `amp` as `interactive: false` and none with effort. `__app-arena models`
  lists no models for any of the three.
- Timber 0.5.1 in a new temporary repository, with stand-in `qwen` and
  `amp` on the PATH and the real Pi 1.7.0
  (`@earendil-works/pi-coding-agent`, installed in a scratch folder):
  - `timber arena new --tool=amp --model=gpt-6 ...` failed with "Amp
    models are written provider/name, such as openai/gpt-6-astra." and
    made no worktree.
  - `timber arena new --tool=qwen --model=qwen3-coder --tool=amp
    --model=openai/gpt-6-astra --tool=pi --model=deepseek/deepseek-v4-pro
    --runs=1 ... --no-agent` made three attempts.
  - `__app-arena launch` gave `qwen --model qwen3-coder
    --prompt-interactive=<prompt>`, `amp --model openai/gpt-6-astra
    --execute <prompt>`, and `pi --model deepseek/deepseek-v4-pro --
    <prompt>`.
- Pi 1.7.0: `pi --help` says `--model` supports `provider/id`; with a
  dummy `DEEPSEEK_API_KEY` in an empty home, `pi --list-models deepseek`
  listed `deepseek-flash` and `deepseek-v4-pro`.
- `bun run test` on the 26 test files that import the arena or registry
  modules (`tests/agent-conversations.test.ts tests/agent-icon.test.tsx
  tests/agent-marks-browser.test.ts tests/agent-registry.test.ts
  tests/agent-sign-in.test.tsx tests/agent-usage-key.test.ts
  tests/agent-usage-parse.test.ts tests/agent-worktree-rows.test.tsx
  tests/arena-issue-suggestions-browser.test.ts
  tests/arena-issue-suggestions.test.tsx tests/arena-models-format.test.ts
  tests/arenas-parse.test.ts tests/arenas.test.ts tests/arenas-view.test.tsx
  tests/generate-text.test.ts tests/mock-arenas.test.ts
  tests/mock-terminals.test.ts tests/mode-switch-focus-browser.test.ts
  tests/opencode-status-hook.test.ts tests/open-request.test.ts
  tests/phone-screens-browser.test.ts tests/plan-limits.test.tsx
  tests/slack-answer.test.ts tests/status-hook-files.test.ts
  tests/status-hooks.test.ts tests/terminals.test.ts`): 720 passed, 0
  failed. New and changed tests: the mock refuses an Amp model not
  written provider/name in Timber's words, as Timber 0.5.1 did above, and
  takes any for Pi and Qwen Code; Amp offered with `interactive: false` and
  labeled "Amp (one turn, no replies)"; a Timber listing only the seven
  earlier tools, or an older one, offers none of the three; the notes
  under groups of Amp and Pi; the registry's model examples; an arena of
  all seven newer tools through the mock, each attempt's chip with its
  agent's mark; stand-in `qwen` and `pi` started as attempts in real
  sessions; and a stand-in `amp` that does its turn and ends, whose
  session goes on as a running shell with `endedAgent` naming `amp` and
  its output kept.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow:quick` and `bunx --no-install fallow audit --base
  origin/main`: passed.
- Not run: the real Qwen Code and Amp, which are not installed here, and a
  real model through Pi, which needs a sign-in; the desktop app; Windows
  and macOS. The agent versions named are those of issue 356's runs (Qwen
  Code 0.28.4, Amp 0.0.1795809628-g8ae72c) and Pi 1.7.0 here.
## The side panel's rail, on either side of the window (issue 757)

Run on 2026-12-11, Linux x64 with Bun 1.4.5 and Chromium, in the worktree:

- `bun run test tests/side-panel-format.test.ts tests/review-notes.test.tsx
  tests/file-marks-panel.test.tsx tests/app-identity.test.tsx
  tests/app-parts.test.ts tests/app-shell.test.tsx tests/preferences.test.ts
  tests/shortcuts.test.ts tests/shell.test.ts tests/editor.test.ts
  tests/open-in-editor.test.tsx tests/changes-panel.test.tsx
  tests/bots-panel.test.tsx tests/chops-panel.test.tsx tests/file-tree.test.ts
  tests/run-chop.test.tsx tests/shortcuts-section.test.tsx
  tests/files-panel.test.tsx tests/palette.test.ts
  tests/settings-search-format.test.ts`: "Ran 530 tests across 20 files",
  530 passed, 0 failed.
- Every unit test file that draws the whole app, `bun run test $(grep -l
  '<App\b\|<App />\|App }' tests/*.tsx tests/*.ts | grep -v browser)`:
  "Ran 2097 tests across 94 files", 2097 passed, 0 failed.
- Every browser test file, other than the phone's, that names the side
  panel, the layout, or measures the page, `bun run test $(ls
  tests/*browser*.ts | grep -v phone- | while read f; do grep -q
  'resize(\|getBoundingClientRect\|chops-panel\|sidePanel\|chopsOpen\|sidebarSide\|window-body\|\.body\b\|side-panel-rail'
  $f && echo $f; done)`: the first run "Ran 484 tests across 75 files",
  482 passed and 2 failed: `tests/review-helpers-browser.test.ts` (the
  diff's title line wrapping) and `tests/settings-timber-browser.test.ts`
  (its browser did not start within 60 seconds). Both passed twice when run
  alone (17 passed, 0 failed). The second run of the whole command: "Ran
  495 tests across 75 files", 495 passed, 0 failed.
- `tests/side-panel-rail-browser.test.ts` is among them, and was run again
  alone after the rail's keys moved into `railKey`: 15 passed. It
  covers the rail's buttons and keys, show, switch, and hide with the
  keyboard staying on the rail, Ctrl+Shift+B, the counts to 99+ with the
  full count in the name and the tooltip, the tooltip inside the window on
  either side, the rail's menu by Shift+F10, the four arrangements of the
  sidebar and the panel with the resize edge's arrows, no overlap at a 240
  pixel panel on either side, the panel on top in an 800 pixel window
  (Escape on the rail and in the panel, a press outside, Close, and Escape
  in a chop's menu closing only the menu), at 427 by 300 pixels (1280 by
  900 at 300% zoom), and the page staying the window's height while the
  panel's body scrolls.
- Rewritten for the rail's 44 pixels: `tests/tab-names-browser.test.ts`
  (windows 44 pixels wider, and the panel hidden where it lies on top),
  `tests/setup-prompt-browser.test.ts`, `tests/review-gutter-browser.test.ts`,
  and `tests/session-chips-wrap-browser.test.ts`.
  `tests/agent-marks-browser.test.ts` failed in Timber Dark on this branch
  and passed on origin/main: the first row name's color was read while
  the buttons still eased into the theme's colors. The test now waits for
  the page's animations to end; why the branch reads it sooner was not
  found.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.
- Ctrl+Shift+B for the bots was checked against the app's own shortcuts
  and fixed keys, the menu accelerators in `src/bun`, the text editor's
  keys and CodeMirror's Mod-Shift bindings, and the terminal's keys: none
  uses it. It was not checked against each desktop's own keys.
- Not run: the desktop app, the full test suite, and any platform other
  than Linux.

### Files in the side panel's shell (issue 757, second step)

- `bun run test tests/files-panel-parts.test.ts tests/files-panel.test.tsx
  tests/file-tree.test.ts tests/file-marks-panel.test.tsx
  tests/palette.test.ts tests/files-panel-browser.test.ts
  tests/side-panel-rail-browser.test.ts tests/path-drop-browser.test.ts
  tests/quick-open-browser.test.ts`: "Ran 156 tests across 9 files", 156
  passed, 0 failed. Among them the filter's rows, the Files view's states,
  the indent, Collapse all folders in the header, and in a browser the
  filter, Enter on a match, "No files match", and Escape clearing it.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.

### Changes in the side panel's shell (issue 757, third step)

- `bun run test tests/changes-panel.test.tsx tests/review-notes.test.tsx
  tests/commit-box.test.tsx tests/changes-tab.test.tsx
  tests/stage-files.test.tsx tests/discard-files-view.test.tsx
  tests/set-base.test.tsx tests/generate-store.test.tsx
  tests/review-helpers.test.tsx tests/changes-icons-browser.test.ts
  tests/changes-quiet-browser.test.ts tests/changes-quiet-long-browser.test.ts
  tests/commit-box-browser.test.ts tests/diff-split-browser.test.ts
  tests/discard-files-browser.test.ts tests/generate-box-browser.test.ts
  tests/generate-text-browser.test.ts tests/review-gutter-browser.test.ts
  tests/review-helpers-browser.test.ts tests/review-link-browser.test.ts
  tests/review-panel-browser.test.ts tests/review-tab-browser.test.ts
  tests/stage-files-browser.test.ts tests/tab-names-browser.test.ts
  tests/side-panel-rail-browser.test.ts tests/shortcut-keys-browser.test.ts`:
  "Ran 311 tests across 26 files", 311 passed, 0 failed. Among them, in a
  browser: the commit box in sight in a 520 pixel tall window, the review
  folding, "Send…" and the folder hidden at a 240 pixel panel,
  Ctrl+Shift+G giving the keyboard to the selected file, and the ⋯ menu
  with Escape giving the keyboard back to its button.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.

### Chops in the side panel's shell (issue 757, fourth step)

- `bun run test tests/chops-panel.test.tsx tests/chops-panel-edit.test.tsx
  tests/chop-order.test.tsx tests/chop-run.test.tsx tests/run-chop.test.tsx
  tests/empty-pane-chops.test.tsx tests/chops-section.test.tsx
  tests/chops-panel-browser.test.ts tests/chops-order-browser.test.ts
  tests/run-chop-browser.test.ts tests/menu-tooltips-browser.test.ts
  tests/side-panel-rail-browser.test.ts`: "Ran 252 tests across 12 files",
  252 passed, 0 failed; then `bun run test tests/chops-panel-browser.test.ts`
  with the new test of the two-line text, Show all, and the shortcut giving
  the filter the keyboard: "Ran 20 tests across 1 file", 20 passed.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.

### Bots in the side panel's shell (issue 757, fifth step)

- `bun run test tests/bots-panel.test.tsx tests/bots.test.ts
  tests/bot-approval.test.ts tests/bot-lifecycle.test.ts
  tests/slack-format.test.ts tests/side-panel-format.test.ts
  tests/bots-browser.test.ts tests/bot-runner-browser.test.ts
  tests/side-panel-rail-browser.test.ts tests/shortcut-keys-browser.test.ts
  tests/menu-tooltips-browser.test.ts`: "Ran 263 tests across 11 files",
  263 passed, 0 failed. Among them, in a browser: Ctrl+Shift+B giving the
  keyboard to the first bot and then to the first card, three cards with
  "and 2 more", the filter narrowing the sample repository's bots by name
  and Escape clearing it, and the bot's one "⋯" menu with Edit, Callers…,
  and Disconnect Slack by keyboard.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main`: passed.

### The side panel after all five steps (issue 757)

After a review of the five steps: a prompt's menu gained Copy prompt, a
chop row's grip and menu show with the pointer or the keyboard, a view's
menu is placed in the window so a scrolling list never cuts it, and a
bot's menu entries are pure (`botMenuEntries`).

- `bun run test tests/chops-panel.test.tsx tests/chops-panel-edit.test.tsx
  tests/chop-order.test.tsx tests/chop-run.test.tsx tests/run-chop.test.tsx
  tests/empty-pane-chops.test.tsx tests/chops-section.test.tsx
  tests/bots-panel.test.tsx tests/bots.test.ts tests/bot-approval.test.ts
  tests/bot-lifecycle.test.ts tests/slack-format.test.ts
  tests/side-panel-format.test.ts tests/changes-panel.test.tsx
  tests/changes-tab.test.tsx tests/review-notes.test.tsx
  tests/chops-panel-browser.test.ts tests/chops-order-browser.test.ts
  tests/run-chop-browser.test.ts tests/menu-tooltips-browser.test.ts
  tests/bots-browser.test.ts tests/bot-runner-browser.test.ts
  tests/review-panel-browser.test.ts tests/side-panel-rail-browser.test.ts
  tests/shortcut-keys-browser.test.ts tests/changes-quiet-browser.test.ts
  tests/files-panel-browser.test.ts`: "631 pass, 0 fail, Ran 631 tests
  across 27 files". An earlier run had 1 fail, the bots menu test at 800
  pixels, which measured before the overlay slid in; the test now waits
  for the overlay and its animation, and three runs of the eight browser
  files in that set then gave "Ran 82 tests across 8 files" with no fail.
- `bun run test $(grep -l '<App\b\|<App />\|App }' tests/*.tsx tests/*.ts | grep -v browser)`:
  "2101 pass, 0 fail, Ran 2101 tests across 94 files".
- The 75 browser test files that resize the window, measure layout, or
  touch the side panel (chosen as in the first step): "502 pass, 0 fail,
  Ran 502 tests across 75 files". A run before had 1 fail in
  review-helpers-browser.test.ts ("the diff's title line wraps"): it
  measured in the frame after a resize, before the side panel took its
  overlay place; it failed at times on this branch and never in 4 runs on
  origin/main. The test now waits two frames after each resize, and then
  passed 6 runs of 6.
- `bun run typecheck`: exit 0. `bun run check:fallow:quick`: exit 0.
  `bunx --no-install fallow audit --base origin/main`: exit 0, verdict
  warn: no complexity introduced; `entryRow` in FilesPanel.tsx worse than
  origin/main (cyclomatic 10 to 11, warn only); two 9-line clones between
  SidePanel.tsx and SidebarResizer.tsx (warn); style advisories.
- In the third to fifth steps above, "passed" for the audit means exit 0;
  its verdict was warn, as here.
- Not run: the full suite, `bun run check:fallow` with coverage, and a
  desktop build. Only Linux with Chromium was used.

### The side panel's rows against the approved mock (issue 757)

A look at the real app found the Changes footer's Review hint running
under Commit…, chop rows that were not the mock's one grid, and bot rows
with plain state words, broken names, and their menu between the state and
the switch. Fixed in the footer's CSS (the Review section kept the old
`max-height: 50%`, which squeezed it below its content), a grid for a chop
row, and the mock's bot row. A `.button.small` rule was missing and is
added.

- `bun run test tests/side-panel-rows-browser.test.ts` (new): at 240, 320,
  and 560 pixel panels on either side, Changes in Base and in Uncommitted
  with no notes and with two, at 480 and 780 pixel tall windows, Chops in
  Commands and Prompts, and Bots: no siblings overlap in the header, the
  toolbar, the footer, or a row; no part of the footer runs under another;
  a name keeps one line; text cut short ends in an ellipsis. "4 pass,
  0 fail" twice. With the footer fix taken out it failed in both Base
  ("review-hint over text-button", the Commit… button) and Uncommitted
  ("review-head over commit-top", "review-hint over commit-message").
- `bun run test tests/side-panel-rows-browser.test.ts
  tests/stage-files-browser.test.ts tests/side-panel-rail-browser.test.ts
  tests/chops-panel.test.tsx tests/chops-panel-edit.test.tsx
  tests/chop-order.test.tsx tests/chops-panel-browser.test.ts
  tests/chops-order-browser.test.ts tests/run-chop-browser.test.ts
  tests/menu-tooltips-browser.test.ts tests/bots-panel.test.tsx
  tests/bots-browser.test.ts tests/bot-runner-browser.test.ts
  tests/changes-panel.test.tsx tests/changes-tab.test.tsx
  tests/review-notes.test.tsx tests/commit-box.test.tsx
  tests/review-panel-browser.test.ts tests/review-helpers-browser.test.ts
  tests/commit-box-browser.test.ts tests/changes-quiet-browser.test.ts
  tests/changes-icons-browser.test.ts tests/discard-files-browser.test.ts
  tests/generate-box-browser.test.ts tests/tab-names-browser.test.ts
  tests/files-panel-browser.test.ts tests/empty-pane-chops.test.tsx`:
  "399 pass, 0 fail, Ran 399 tests across 27 files".
- `bun run typecheck`: exit 0. `bun run check:fallow:quick`: exit 0, no
  issues. `bunx --no-install fallow audit --base origin/main`: exit 0,
  verdict warn: `entryRow` in FilesPanel.tsx worse than origin/main
  (cyclomatic 10 to 11, warn only) and style advisories.
- The 75 layout and side panel browser files of the first step, plus the
  new one: "514 pass, 0 fail, Ran 514 tests across 76 files".
- Test pages apply no theme, so the browser tests check a pill's shape and
  dot, not its colors; the colors were looked at in screenshots with
  Timber Dark's style sheet put in the page.

### Changes' toolbar as in the mock, and endless animations still while away (issue 757)

Linux, Bun 1.4.5, Chromium, 2026-12-11:

- CI's `tests/endless-animations.test.ts` failed on Linux and Windows: the
  side panel's loading shimmer and its Refresh spin had no
  `:root[data-away]` rule. With both added,
  `bun run test tests/endless-animations.test.ts`: "3 pass, 0 fail".
- `bun run test tests/side-panel-rows-browser.test.ts`: "5 pass, 0 fail",
  with the new test that Changes' toolbar has no shown "Compare with", that
  Base and Uncommitted fill it in halves as wide as Chops' switch, and that
  the filter sits on Chops' edges.
- `bun run test tests/endless-animations.test.ts
  tests/side-panel-rows-browser.test.ts tests/side-panel-rail-browser.test.ts
  tests/stage-files-browser.test.ts tests/changes-panel.test.tsx
  tests/changes-tab.test.tsx tests/set-base.test.tsx
  tests/commit-box-browser.test.ts tests/changes-quiet.test.tsx
  tests/review-panel.test.tsx tests/chops-panel.test.tsx`: "149 pass,
  0 fail" before the new test was added.
- `bun run typecheck`: exit 0. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0.

### Fallow's audit with measured coverage (issue 757)

Linux, Bun 1.4.5, Chromium, 2026-12-11. CI's fallow job failed: six new
functions with no measured coverage scored CRAP 30 or more (the rail's and a
view's menu keys, the rail's button keys, the filtered files' keys, and
drawing the filtered files), and the two resizers shared two 9-line clones.
The keys now go through `menuKey` and `filteredListKey` in
src/mainview/side-panel-format.ts, with unit tests; both resizers drag with
`useEdgeDrag` in src/mainview/components/edge-drag.ts; and
tests/files-filter.test.tsx draws the filtered files.

- `bun run coverage`: "9493 pass, 0 fail"; "Wrote
  coverage/coverage-final.json: 744 files".
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`: exit 0 (exit 1 before, with CI's merged
  coverage of the failing run).
- `bun run check:fallow --coverage coverage/coverage-final.json`: exit 0,
  "0 above threshold".
- `bun run test tests/bots-browser.test.ts tests/chops-panel-browser.test.ts
  tests/files-filter.test.tsx tests/files-panel-browser.test.ts
  tests/files-panel-parts.test.ts tests/files-panel.test.tsx
  tests/side-panel-format.test.ts tests/side-panel-rail-browser.test.ts
  tests/side-panel-rows-browser.test.ts`: "128 pass, 0 fail".
- `bun run test tests/app-shell.test.tsx tests/saved-layout.test.ts
  tests/chops-panel.test.tsx tests/changes-panel.test.tsx
  tests/side-panel-rail-browser.test.ts`: "113 pass, 0 fail".
- `bun run typecheck`: exit 0. `bun run check:fallow:quick`: no issues.

## Antigravity CLI in arenas (issue 767)

Run on 2026-12-11, Linux x64 with Bun 1.4.5, the installed Timber 0.5.2
and Antigravity CLI (`agy`) 1.5.29:

- Terms: Google Antigravity's Additional Terms of Service, Section 6
  (https://antigravity.google/terms), and the FAQ
  (https://antigravity.google/docs/faq), read on 2026-12-11, as in
  Coding-M8s/timber#308. The app only asks Timber to start `agy`; it never
  reads Antigravity's credentials or keyring, never passes a token or an
  account, and offers no field for other `agy` flags. A line under an
  Antigravity CLI group says each attempt runs on the person's own
  Antigravity plan, and the plan limits from issue 740 are unchanged.
- `timber __app-arena tools` from Timber 0.5.2 listed `antigravity` last,
  with `effort: true` and `interactive: true`; the bundled Timber 0.5.0
  (`timber-pin.json`, not changed here) and the recorded list from
  Timber's main branch at 0d98eeb do not, so the dialog offers Antigravity
  CLI only with Timber 0.5.2 or later picked in Settings.
  `timber __app-arena models antigravity` listed 20 models, each with the
  efforts it takes. Both are recorded in `tests/fixtures/timber-arena/`.
- Timber 0.5.2 in a new temporary repository:
  - `timber arena new --tool=antigravity --model=gemini-pro-orchestrator
    --effort=high --runs=2 ... --no-agent -- demo` made two attempts, and
    `__app-arena launch demo --attempt antigravity-1` gave `agy --model
    gemini-pro-orchestrator --effort high --prompt-interactive=<prompt>`,
    with only the six `TIMBER_*` variables (recorded as
    `launch-antigravity.json`). Without a model it gave `agy
    --prompt-interactive=<prompt>`.
  - An effort Timber cannot check against the model is refused before
    anything is made: `--effort=high` with no model, or with
    `--model=orch2` or `--model=gemini-9-unknown`, failed with "Effort is not supported for this
    tool/model. Choose a known model; supported levels: unknown; use native
    default.", and `--model=gemini-4-neon-high --effort=low` with
    "... supported levels: high." Timber 0.5.2 refuses `--effort=high`
    with no model for Codex, Claude Code, and Cursor CLI the same way, so the app
    shows Timber's message and does not check efforts itself. Timber may
    also take typed text for a model it lists: `--model=nope --effort=high`
    made attempts whose launch named `gemini-pro-orchestrator-neon`. A model
    with no effort is passed as typed.
- `bun run test` on the 21 test files that cover the registry, the arena
  tools, and agent sessions (`tests/agent-conversations.test.ts
  tests/agent-icon.test.tsx tests/agent-marks-browser.test.ts
  tests/agent-registry.test.ts tests/agent-sign-in.test.tsx
  tests/agent-usage-key.test.ts tests/agent-usage-parse.test.ts
  tests/arena-models-format.test.ts tests/arenas-parse.test.ts
  tests/arenas-view.test.tsx tests/generate-text.test.ts
  tests/mock-arenas.test.ts tests/no-agent-credentials.test.ts
  tests/opencode-status-hook.test.ts tests/phone-screens-browser.test.ts
  tests/plan-limits.test.tsx tests/slack-answer.test.ts
  tests/status-hook-files.test.ts tests/status-hooks.test.ts
  tests/store.test.ts tests/terminals.test.ts`): 707 passed, 0 failed. New
  and changed tests: the recorded 0.5.2 tools list offers Antigravity CLI
  last with effort, and the earlier list, an older Timber, and a list that
  failed do not; its recorded models read; its recorded launch carries
  only `agy`, the model, the effort, and the prompt, with the six
  `TIMBER_*` variables and nothing naming a token, credential, or account;
  the dialog's group of it with its mark, a model, an effort, and the plan
  line, which a saved preset of it shows too, and a model typed with a flag in it staying one quoted word of
  `--model`; the mock taking it with a model and effort and refusing it for
  a Timber without it; an arena of two attempts through the mock, each chip
  with Antigravity's mark; and a stand-in `agy` started as an attempt in a
  real session, which got exactly Timber's arguments, the person's own
  `HOME`, and no added environment name naming a token, key, credential,
  account, or Google. `tests/no-agent-credentials.test.ts` still finds no
  read of Antigravity's or Gemini CLI's token files in `src`.
- `bun run typecheck` and `bun run typecheck:desktop`: exited 0.
- `bun run check:fallow:quick` and `bunx --no-install fallow audit --base
  origin/main`: passed.
- Not run: the real `agy` in an attempt session, which would spend the
  plan's quota; the desktop app; Windows and macOS.

## Click a row's new review chip to open its Review tab (issue 745)

- `tests/review-mark-store.test.tsx`, over the mock engine: `showReview`
  on a worktree not selected, whose review was never read, selects it and
  shows its Review tab at round 2, the latest, which is told seen, the
  chip goes, and a new store on the same engine (a restart) shows no chip;
  the tab still shows when the Workspace's own look at the review answers
  after the click's read is over, with background fetching on and off; a
  round on the review remote only is brought by a sync and then shows; on
  the selected worktree it switches from the Workspace tab at once and puts
  the issues board away; it shows the latest round, not an older one picked
  before; and on a worktree whose review has no round the click reads and
  syncs, shows nothing, and a round a later sync brings does not pull the
  tab over. Three mutations of `reveal` each fail these tests: any answer
  clearing the request (fails the remote-only case), clearing it once the
  click's own read returns (fails the late-look and remote-only cases),
  and never clearing it (fails the later-sync case).
- `tests/worktree-row.test.tsx`: with `onShowReview` the chip is wrapped
  as it was drawn, in `row-review-pick`, with no tabindex, role, or button,
  and the row's description is unchanged; its click stops propagation,
  so the line's own click (select the row) does not run, and then shows the
  review; without `onShowReview` nothing wraps it.
- `tests/review-chip-click-browser.test.ts`: a real click on the chip
  selects the worktree, shows the Review tab at round 2, and the chip goes;
  a click at the far end of the same line only selects the row. Skipped
  here, as no browser is installed on this machine; CI runs it.
- `bun run test` on worktree-row, worktree-row-parts, review-mark-store,
  review-tabs, review-link-store, review-tab-view, reviews-seen,
  repository-groups-sidebar, repository-section-parts, phone-rows,
  row-progress, store, review-chip-click-browser, review-tab-browser, and
  sidebar-row-width-browser: 249 pass, 36 skip (browser tests, no browser
  installed), 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: pass. `bunx
  --no-install fallow audit --base origin/main`: no introduced issues; one
  advisory, `css-token-drift` for the chip's existing 11px type.
- Not verified: the click in the desktop app, in a browser on this machine,
  and the full suite (CI runs it).

Run for the pull request's review comments in the diff (issue 753), Linux
x64 with Bun 1.4.5, Git 2.43, and Timber 0.5.2 on the PATH:

- `timber __app-pr comments --branch <branch> --json` run by hand, with
  stdin closed, in this repository's primary checkout for the branch of an
  open pull request: exit 0, outcome `found`, `complete: true`, and no
  comments. The fixtures in `tests/fixtures/timber-app-pr-comments` are
  written to Timber's documented schema.
- `bun run test tests/pull-request-comments-parse.test.ts
  tests/pull-request-comments.test.ts tests/review-comments-format.test.ts
  tests/review-comments.test.tsx tests/review-comments-browser.test.ts
  tests/review-notes.test.tsx tests/changes-panel.test.tsx
  tests/changes-tab.test.tsx tests/diff-view-parts.test.ts
  tests/diff-tab.test.ts tests/store.test.ts tests/pull-requests.test.ts
  tests/pull-request-tab.test.tsx tests/diff-split-browser.test.ts
  tests/changes-icons-browser.test.ts`: 321 passed, 0 failed, 0 skipped.
  New tests: the record reader for found (GitHub and Bitbucket), none, and
  each failure reason, and for records it must refuse; hostile text made
  safe so it passes `isSafeText`; the main process running Timber in the
  primary checkout with the branch Timber lists, never one sent, and not
  at all for a detached HEAD; the real Timber on a real repository off
  GitHub answering `not-github` with files and refs unchanged; threads
  under added, removed, and context lines in Unified and Split, a gap
  opened by a comment, outdated, whole-file, and missing lines under "Not
  on a current line", the counts on rows, the one-line states for no pull
  request, no login, and a failed read with the diff still shown; and, in
  headless Chromium, Base reading the comments by itself, Refresh reading
  them again, and "Add to review notes" making a quoted note on the
  thread's line.
- `bun run typecheck`: exited 0.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit
  --base origin/main`: verdict warn, with complexity warnings from CRAP
  scores estimated without coverage on the new readers; no errors.
- Not run: the desktop app, a pull request with real review comments on
  GitHub or Bitbucket, Windows and macOS.

## An arena attempt's agent still running at quit comes back after a restart (issue 791)

On 2026-12-11, on Linux x64 with Bun 1.4.5:

- tests/session-layout.test.ts, "an arena attempt's agent, before its
  winner takes the arena's name (issue 530)": at quit a running Claude Code
  attempt agent is saved as its agent typed into a Terminal chip under its
  label, in the conversation of its own process, reading only its own
  process, and the task among its arguments is not in the file; at quit
  one whose conversation cannot be found (a Codex the search does not
  find) or that is not the agent Timber named is left out; two Claude Code
  attempts in different worktrees each keep their own conversation; one
  the person renamed keeps that name; put to sleep it keeps no name, as
  before.
- tests/sleep-window.test.tsx, "an arena attempt's agent in the mock at
  quit (issue 791)": the mock engine saves two Codex attempts at quit as
  typed chips under codex-1 and codex-2, each in its own conversation,
  without the task; asleep one keeps no name; after a restart the chip
  sleeps under its label, Compare reads "Agent asleep", counts it as
  running and offers no Start agent, and Start brings it back as codex-1.
- tests/arena-dashboard.test.tsx and tests/arenas-view.test.tsx: a
  sleeping agent's chip makes the tile "Asleep" with no Start agent, even
  beside a running shell; an agent typed into a Terminal chip counts as
  the attempt's agent; Compare's words say the same, and its view shows
  "Agent asleep" with no Start agent on that row.
- tests/terminals.test.ts: a running attempt's agent reports its label
  for the save at quit.
- The four new "saved at quit" tests fail with the quit reading of
  attempts turned off (main process and mock) and pass with it.
- `bun run test tests/arena-dashboard.test.tsx tests/arenas-view.test.tsx
  tests/session-layout.test.ts tests/sleep-window.test.tsx
  tests/session-sleep.test.ts tests/session-layout-split.test.ts
  tests/terminals.test.ts tests/mock-arenas.test.ts
  tests/mock-terminals.test.ts`: 426 pass, 0 fail. `bun run typecheck`,
  `bun run check:fallow:quick`, and `bunx --no-install fallow audit --base
  origin/main` pass (the audit warns only on inherited complexity).
- This changes what the entry for the workflow's own agent at quit
  (follows issue 640) recorded: an arena attempt's agent is now read at
  quit.
- Not run: the desktop app with a real restart, macOS, Windows, and the
  full suite (CI runs it).

## Agent status at the top left or top right of the title bar (issue 783)

On 2026-12-11, on Linux x64 with Bun 1.4.5 and Google Chrome:

- tests/preferences.test.ts, "where the agent status shows (issue 783)":
  `agentChipsPlace` reads as "right" when missing or not a side, either
  side is read, and it saves and loads; a change it cannot read is refused.
- tests/working-agents.test.tsx, "the title bar's agent status, at its
  left or right (issue 783)": right by default after the breadcrumb; saved
  left, the waiting button and the working agents come after the logo and
  before the breadcrumb, with the same names and tooltips; back right, the
  order is as before.
- tests/app-shell.test.tsx: Layout, Window shows "Agent status", Top left
  and Top right, Top right chosen by default and Top left once saved, after
  Side panel side and before Zoom.
- tests/settings-search-format.test.ts: "agent status", "needs you", and
  "working" find the row, with only its label marked.
- tests/titlebar-agent-status-browser.test.ts: Top left and Save move the
  chips after the logo with no restart, Top right moves them back; at 560
  pixels wide the branch is cut short while both chips keep their words on
  one line, in both places, and nothing runs past the title bar.
- `bun run test tests/preferences.test.ts tests/editor.test.ts
  tests/shell.test.ts tests/open-in-editor.test.tsx
  tests/plan-limits.test.tsx tests/app-shell.test.tsx
  tests/working-agents.test.tsx tests/waiting.test.tsx
  tests/settings-search-format.test.ts tests/settings-search-view.test.tsx
  tests/settings-search-target.test.ts tests/settings-layout-browser.test.ts
  tests/settings-search-browser.test.ts tests/working-agents-browser.test.ts
  tests/titlebar-agent-status-browser.test.ts tests/settings-nav.test.ts`:
  315 pass, 0 fail. `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main` pass.
- Not run: the desktop app, macOS, Windows, and the full suite (CI runs it).

## Send rebase conflicts to an agent, and the handoff in Settings, Agents (issue 779)

On 2026-12-11, on Linux x64 with Bun 1.4.5:

- With Timber built from `main` after PR 315 (unreleased; the app's pin is
  still 0.5.0), in a temporary repository whose rebase stopped on a
  conflict, `timber backup create --paused-rebase --result-file <file> --
  <worktree>` made a backup of the paused rebase, left the rebase paused,
  and wrote a record that `readBackupCreateResult` reads as `created` with
  its ID, branch, and commit.
- With the installed Timber 0.5.2, the same command prints `error: unknown
  option '--paused-rebase'` and exits 1 with no record, which the app reads
  as `unsupported`: nothing is sent, and the dialog says to update Timber
  or set a handoff. Until the pin moves to a release with the option, the
  bundled Timber gives this answer, and `created` is covered by the
  fixtures and the mock engine only.
- `tests/backups-parse.test.ts`, "readBackupCreateResult (issue 779)": the
  arguments, `created` with and without the cleanup warning, `refused`,
  `unsupported`, and records about another worktree, not a paused rebase,
  or with no backup.
- `tests/rebase-send.test.tsx`: the prompt with hostile file names and
  note; the sample `/work/storefront`, with its own `[agent]` and no
  handoff, offers Send to agent; through the mock engine the backup runs
  before the paste, the paste has no Enter, the toast names the backup,
  and it is listed after; a refused or unsupported backup sends nothing; a
  wrong target or a prompt that cannot be pasted is refused before any
  backup; a second Send reuses the backup; the backup runs before the
  paste; a new agent gets the prompt once ready; a cleanup warning still
  sends; a failed paste names the backup made; an engine that does not
  answer sends nothing; Cancel and Settings give the paused Rebase dialog
  back; the link opens the scope in effect; the Send dialog shows the
  prompt and the backup command with no Copy.
- `tests/backups.test.ts`, "create, a backup of a paused rebase": with a
  stand-in Timber, the main process runs the exact arguments in the
  repository, reads `unsupported`, and runs nothing for an incomplete
  request or a worktree Timber does not list.
- `tests/rebase-dialog.test.tsx`: `resolveChoice` answers Send to agent,
  with the reason, with no `[agent]` and with no handoff; the conflicts
  view in send mode shows the backup command, not the resolve, the reason
  and its link, and no note limit.
- `tests/rebase-conflicts-settings.test.tsx`: `handoffFieldOf` for a scope
  with and without its own `[agent]`, a value the app does not know, and
  `withResolveHandoff` keeping every other key; a save through the mock
  reads back.
- `tests/rebase-conflicts-settings-browser.test.ts`, in Chrome: Settings,
  Agents opened at Rebase conflicts focuses the group asked for, shows the machine's
  and the repository's handoff with the save command, and a save keeps the
  rest of `[agent]`. `tests/settings-search-browser.test.ts` finds both
  headings and the field.
- `bun run test` on the 44 test files that import the changed modules:
  1061 pass, 1 skip, 0 fail. `bun run typecheck` and
  `bun run typecheck:desktop`: exited 0. `bun run check:fallow:quick` and
  `bunx --no-install fallow audit --base origin/main`: passed.
- Not run: the desktop app; the real Timber through the app's main
  process with a released Timber that has the option; Windows and macOS.
## Files and diffs as tabs in the Workspace panes (issue 746)

- tests/doc-tabs.test.tsx (new): a single-click open is a preview that the
  next one replaces in the same tab; a double-click open, a double click on
  the tab, typing, and a drag to another pane keep it; a preview with
  unsaved edits is never replaced; several kept tabs stay open, and opening
  one that is open shows it with its edits; next and previous file step in
  the diff's own tab; closing with unsaved edits asks Save, Discard, or
  Keep editing; a closed tab shows its pane's tab used before it, the last
  tab of a pane gives way to a doc another pane shows, closing several
  diffs at once (a switch of "Compare with") shows what their pane used
  before all of them, and a diff tab in sight is read once the one read
  goes out of sight.
- tests/changes-panel.test.tsx, tests/changes-tab.test.tsx,
  tests/file-viewer.test.tsx, tests/unsaved-tab.test.tsx: diffs and files
  open as pane tabs, not in the top row; a single click replaces a preview
  diff; the unsaved mark is on the chip.
- tests/tab-names-browser.test.ts, rewritten for pane chips in headless
  Chrome: the top row holds Workspace and Pull request only; a preview's
  name is in italics until a double click keeps it; long names end in an
  ellipsis inside the chip at 1544 to 641 pixels; Unified | Split and both
  close buttons answer to a real click at the narrowest width; the unsaved
  mark follows the name and goes with a save.
- Browser tests that opened files or diffs (quick open, search in files,
  terminal paths, the editor, copy on select, review helpers) now read the
  shown tab through `shownDocs`; quick open and search over a file with
  unsaved edits open a tab of their own and ask nothing.
- `bun run test` on the 150 test files that touch the changed modules, or
  that main changed since (the list in the pull request), after the rebase
  onto main: 2743 pass, 1 skip, 0 fail. CI then failed two browser tests the
  list missed; tests/review-tab-browser.test.ts now reads the diff as a
  pane tab, and tests/diff-search-browser.test.ts allows a pixel, as a
  diff under the chips can start part way through one. With
  tests/arena-dashboard-browser.test.ts and
  tests/settings-executable-browser.test.ts: 26 pass, 0 fail. `bun run typecheck`
  and `bun run check:fallow:quick` pass. `bunx --no-install fallow audit
  --base origin/main` exits 0; it warns that `openFile` and `showSession`
  grew more complex.
- Not run: the desktop app, macOS, Windows, and the full suite (CI runs
  it). Where the keyboard lands on Alt+1 to 9 and Ctrl+Tab over a file or
  diff tab is not covered by a test.

## Keep sessions running after the app quits (issue 171)

Run on 2026-12-06 on Linux x64 (Fedora, Bun from `~/.bun/bin/bun`), with real
processes: a real session host, started from the built `dist-host/session-host.js`
by Bun, and the repository's own `createHostClient` and `createTerminalSessions`
(the real adopt path). The "app" was a script run as a separate Bun process each
time (throwaway, kept outside the repository), with the socket in a short
private folder under `/tmp`, never the real `$XDG_RUNTIME_DIR` channel folder.
The installed app was not touched.

- **Build.** `bun run build:host`: `Bundled 30 modules`, `session-host.js
  158.89 KB`. `grep -c electrobun dist-host/session-host.js` prints `0`.
- **Survives the app, reattaches, no gap.** "App run 1" opened a kept shell
  through `createTerminalSessions` (`keepSessions` true, `session.kept` true)
  and typed `for i in $(seq 1 120); do echo $i; sleep 1; done`, then
  `process.exit(0)` without stopping the host. `pgrep -af session-host.js`
  still showed the host. About 15 s later "app run 2", a new process,
  printed `attached sessions 1`, `adopted true kept true` (same session id,
  through `adopt`), a replay ending `11,12,...,20`, and after reading 5 s
  more `16,17,...,25 gaps 0`: the count continued with no missing number.
  (The replay's first line was 2, not 1, because the first line shares its
  text with the typed command; the buffer is not cut.)
- **Notice while away.** A kept shell, with the app's alert settings pushed to
  the host (the defaults: notifications on for Needs you, Done, Error, and
  crashed, no sounds), ran `printf '\033]7501;state=working\033\\'; sleep 5;
  printf '\033]7501;state=blocked:kind=question\033\\'; sleep 60`. The app
  process exited with the shell still running. `timeout 25 dbus-monitor
  "interface='org.freedesktop.Notifications'"` recorded exactly one
  `member=Notify` call: summary `Terminal needs you`, body `In work: Needs
  you: question`, actions `default`/`Show`. A real notification popped on
  the desktop. No sound command ran, because the default sounds are none and
  no sound was chosen; with a sound chosen it was not run.
- **Stop paths.** `bun dist-host/session-host.js --stop-all --socket
  <path>` printed `Stopped 1 kept session.`, exit 0, and afterwards no
  `session-host.js` process of that socket and no loop was left. A client
  `stopAll()` with five sessions returned `{"outcome":"stopped","count":5}`
  and the host was gone a second later.
- **Setting off.** `createTerminalSessions` with `keepSessions` false and a
  real client: opening a session left `kept` undefined and `keptCount()` 0,
  `pgrep -f session-host.js --socket <path>` found nothing while it was open
  and after closing it, and the socket file did not exist.
- **Memory.** Host resident memory (`ps -o rss=`): 38,240 KB with no session,
  42,068 KB with five idle shells, 40,548 KB with one session printing a
  line a second.
- **Cleanup.** Every host started was stopped by its own socket path, and the
  temporary folder was removed.

Not run:

- The installed app's window: the Settings toggle, the Quit dialog and its
  three buttons, relaunching and seeing the sessions come back as chips with
  their output, and a click on a notice starting the app. These were not
  driven; only the code under them was run, as above and in the tests.
- The installed app's own `app/bin/bun` running the bundled `session-host.js`,
  and the host surviving `Utils.quit()` for 30 minutes (trials 1 and 2 of
  [the decision record](decision-kept-sessions.md#before-the-build)).
- Logging out while sessions are kept (trial 4).
- Sound while the app is away, with a sound chosen.
- macOS and Windows: not built.

### Quitting and opening again, and updating, in tests (2026-12-10)

Machine: Fedora 44, kernel 7.3.3, x86_64, Wayland, `XDG_RUNTIME_DIR=/run/user/1000`,
`Linger=no`, Bun 1.4.5. Linux x64 only; no other platform was run. The host
here is the real session host core run in the test process, with the real
client, terminal sessions, and session layout, as tests/terminals-kept.test.ts
starts them; not a separate host process and not the installed app.

- **Plain quit and reopen.** Run 1 opens a shell, a Claude Code agent (stand-in
  `claude`, conversation id from the app), and a Codex agent (stand-in `codex`,
  resumed into a known conversation), all kept, with Claude Code shown; saves
  the layout, then `killAll`. Run 2 is a new client and terminal sessions:
  `attach`, `adopt` through `sessionLayout.adopted`, `take`, then opens each
  saved chip with its restore tag as the window does. Same three ids, in the
  saved order, restore tags 0, 1, 2, agent names and conversation ids kept,
  shown chip 1, selected worktree kept, no start sent to the host, the host
  still holds 3, each agent's command line printed once, typing reaches each
  session, and the next save writes the same ids and shown chip. Passed.
- **Update.** The same with run 2's client speaking `PROTOCOL_VERSION + 1`
  over the same host, as a newer app does. Passed. The install folder swap
  (`app` to `app.previous`, deleted, fresh install) is not part of this test.
- **A host that answers late.** A saved Claude Code chip with a `kept` id
  whose host hands its session over only while that chip opens (during
  `ensure`) failed first: a second agent started on the same conversation.
  Fixed in src/bun/terminals.ts by asking `keptHolding` again in `open` after
  the last wait, and in `spawnKept` after its own connect, which a second test
  covers (the first connect fails for another reason, the next hands the
  session over). Both pass.
- **Volume.** 30 kept shells, each host buffer full (489,740 to 506,567 of
  524,288 characters: a full buffer drops whole parts), attached and adopted
  in 55 to 67 ms over six runs, all through the 500 ms attach
  (`ATTACH_MILLISECONDS`), against 500 + 5000 ms with the late window. The host
  shares the test's event loop, so a separate host process may be slower.
- **Window.** Three kept sessions in one worktree, handed over in another
  order, with saved `shown: 1`: chips in saved order, the middle one shown,
  nothing opened again (tests/session-restore.test.tsx).
- **Takeover quit.** `createTakeoverQuit` (src/bun/quit-guard.ts), used by
  index.ts: quits after the delay with nothing in the app, not with a session
  of its own or unsaved files, and reads those when the timer fires.

Commands and results:

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: Dead Code, no issues found.
- `bun test --timeout=30000 tests/quit-guard.test.ts tests/terminals-kept.test.ts tests/session-layout.test.ts tests/terminals.test.ts tests/session-restore.test.tsx`:
  334 pass, 0 fail, 5 files.
- `grep -n` for U+2014 on every changed file: nothing.

Not run: the installed app's window through a real quit, reopen, and update;
a host that never answers within 500 + 5000 ms.

Final review fixes (2026-12-10):

- **Concurrent first opens.** A test with real `createTerminalSessions`, a
  real client, and a real host process (`spawnHostProcess`) on a temp socket
  failed first: of 3 and of 5 opens at once, all but one failed with "The
  session host went away.", and after one kept session and Stop all, 3 opens
  at once did the same. Fixed in src/bun/kept-sessions.ts: one connect and
  one host start shared by every caller (`connectShared`, `ensure`), a
  connect waits for a Stop all under way, and `lost` counts only on the
  connection that is the app's link. Now all open kept, one host start (two
  across Stop all), no `onLost`, no `onHostTaken`. Passed 5 runs in a row.
- **Hello, then attach.** A host's hello takes nothing; the app sends
  `attach` only to a host of a version it uses. Tests: a hello alone leaves
  the attached app without `lost` and sends no replay; an app older than the
  host is not attached by `attach`; a host too old for the app gets no
  `attach`; `stopHostAt` from outside reads as `died`, not `taken`.
- **Tolerant readers.** Settings, records, and carries with unknown fields
  are read (and records and carries given back whole in the next hello);
  alert fields of another kind read as off; an unreadable carry leaves the
  record taken and the kept carry as it was; a hello with an unreadable
  carry is still read.
- **Adopted after a crash.** No saved match drops the host's old restore
  tag; `attempt`, `workflow`, and the naming base come back from the carry,
  with defaults for a carry without them.
- **Settings, Terminal groups.** tests/settings-terminal-browser.test.ts
  expects Appearance, New sessions, When Timber quits; the hairline check of
  the first group is unchanged and passes.

Commands and results:

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0, Dead Code no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0 (warn only:
  `startSession` and `readSession` complexity, inherited from this branch).
- `bun test --timeout=30000` on 272 files: every test file the branch adds
  or changes, tests/terminals.test.ts, tests/mock-terminals.test.ts,
  tests/settings-terminal-browser.test.ts, and every test that imports a
  module the branch changes or names its groups or `keepSessions`:
  5195 pass, 0 fail, 5210 tests.
- `grep` for U+2014 on every changed and untracked file: nothing.

Overnight run (2026-12-10, Fedora 44, kernel 7.3.3, x86_64):

- **Setup.** The branch's `bun run build` (stable Linux x64), its bundle
  unpacked, and a host started from the bundled `bin/bun` with the bundled
  `bun/session-host.js`, detached, cwd home. A driver with the real
  `createHostClient` and `createTerminalSessions` (`keepSessions` on) opened
  10 kept sessions: 3 shells printing every 0.2 s, every 1 s, and 3 KB every
  2 s; 2 counters every 60 s and every 300 s; 2 idle shells; and 3 idle
  agents at their prompt (2 `claude --model haiku`, 1 `codex`). The driver
  then exited, as an app quit does.
- **Memory and CPU.** `ps` on the host every 5 minutes, 80 samples over 8.5 h
  (one 2 h gap while the machine slept). Host RSS 37,632 KB at start, between
  42,176 and 47,912 KB from the first hour on, 47,824 KB at the end; 48 s of
  CPU time in all; 57 file descriptors and 6 threads the whole run. The host
  and its sessions together stayed between 671 and 772 MB, almost all of it
  the 3 agents.
- **Reattach after 8.59 h.** A new client attached and adopted all 10 in
  24 ms; every session `running` and `kept`; counters without a gap (the
  0.2 s shell at 118,297 lines, `tick-2` at 81 of 81); the fast shell's
  output still arriving after the reattach; the client process 52,380 KB.
  Result: pass.
- **Cleanup.** `stopHostAt` stopped the host and its 10 sessions; the temp
  folder was removed.

The real app window (2026-12-10, Fedora 44, Wayland with XWayland):

- **Setup.** `bun run start` (the dev channel, so its own host socket) with
  `XDG_CONFIG_HOME` on a scratch folder that lists one scratch repository
  with an uncommitted file, so the installed app and its settings were not
  touched. The window was driven by a temporary hook in src/bun/index.ts that
  ran JavaScript in the window, and for a quit called the same
  `quitGuard.mayQuit()` a click on the window's close button calls; the hook
  was removed after and is not in the commit.
- **The switch.** Settings, Terminal, When Timber quits showed "Keep sessions
  running when Timber quits", off, with its hint; turned on and saved, the
  settings file held `keepSessions: true`.
- **Kept.** Open terminal (a loop printing every second) and Start Claude Code
  each opened kept (`keptCount()` 2); both ran under the host started from the
  dev build's own `bin/bun`, in a process session of its own.
- **The app killed, then rebuilt.** `kill -9` on the app's processes: the
  host, the shell, and `claude` ran on. `bun run start` again rebuilt the app
  in place, over the folder the host runs from, and the new window showed
  both chips (Terminal, Claude Code) attached to the same host; typing in the
  Terminal chip ran in the same shell (its `$$` unchanged).
- **A plain quit and opening again.** With only kept sessions, the quit asked
  nothing, as designed; the host, the shell, and `claude` ran on. Opening
  again brought back both chips, with the same chip shown, and typing reached
  the same shell.
- **Settings while kept.** "2 sessions running in the background" with Stop
  all.
- **Setting off, then the Quit dialog.** Turned off and saved
  (`keepSessions: false`); a new terminal ran in the app, not under the host
  (live 3, kept 2). The quit showed "Quit Timber?" with "A session is still
  running. ... 2 other sessions keep running in the background. Stop all and
  quit ends them too." and the buttons Keep running, Stop all and quit, Quit.
  Keep running closed the dialog and the app stayed. Stop all and quit ended
  the shell, `claude`, and the host, removed its socket, and the app quit.

Not run in the window: update.sh and the chop on the installed app, the
in-app updater, a second window taking the sessions, a click on a notice
while Timber is closed, and logging out.

### A catch-up the app dropped (2026-12-11)

CI's Linux jobs found it: `tests/terminals-kept.test.ts`, "thirty kept
sessions with full buffers", passed in about 1 s on some runs and never
finished on others. The test now says which sessions stalled and what
each side holds, and that showed the host kept a session's whole output
while the app had only the first part of it.

The cause was in the app's client (`src/bun/kept-sessions.ts`). After the
app falls behind, the host sends what it kept of a session in one
`replay` part. The client took the first `replay` of any session for one
the hello promised, also for a session started after the hello, which is
promised none. So that session's first catch-up was dropped, and it stayed
as the app last saw it until it printed again. Now only the sessions the
hello lists have a replay taken for the greeting.

- `tests/kept-sessions.test.ts`, "a session started after the hello has no
  replay promised", fails on the old code and passes on the new: a host
  made for the test sends an output, a catch-up, and an output, and the
  app's session gets all three in order.
- The thirty-session test, 12 runs in each of 4 loops held to two CPU
  cores, 3 rounds (144 runs): 0 stalled with the fix. Without it, the same
  load stalled 4 of 48 runs.
- Not run: the installed app. The loss needs a session that prints faster
  than the app reads, which was only made to happen in tests.

## The diff search's state in a reducer (issue 797)

- tests/diff-search.test.ts: the find session goes through `reduceFind`
  only, in a table: opening with a selection on one line seeds the text,
  over lines keeps the last one; the match stepped to stays when opening
  again with the same text and goes with another; stepping wraps both ways
  and does nothing with no matches; typing resets it and Match case keeps
  it; a re-read keeps it, or goes to the next match after its place, in
  Unified and on the right of Split; another file or comparison resets it;
  closing gives the keyboard back where it came from, and to the diff's
  lines when the bar opened from itself, from outside the diff, or with
  nothing focused. A second table checks `shownEvent`: the same sections
  are no change, other sections a re-read, and another file or comparison
  a reset, and once told the session hears nothing more. The tests of
  `stepMatch`, `keepCurrent`, `openedFind`, `openingQuery`, and
  `focusToReturn` are gone; those helpers are inside the module. Making a
  re-read reset the match failed four rows. 41 passed.
- tests/diff-search-browser.test.ts, unchanged: 7 passed in headless
  Chrome.
- `bun run typecheck`: no errors. `bun run check:fallow:quick` and
  `bunx --no-install fallow audit --base origin/main`: no issues.
- Not run: the desktop app, macOS, Windows, and the full suite (CI runs
  it).

## Repositories in no group show below the groups (issue 759)

- tests/repository-groups.test.ts: `arrange` and `shownOrder` put each group
  first, then the loose repositories; a repository added at the end of the
  list shows last with groups, with every repository grouped, and with no
  groups. `placeInOrder` takes a repository out to the end of the shown
  order when no other is loose, and puts one in an empty group after the
  groups before it and before the loose ones. `stepAmongSiblings` stops at
  the first loose repository even though a group shows above it. 38 passed.
- tests/repository-order.test.ts: `dropPlace` with the groups above the
  loose ones: above the first header is that group's end, below the
  bottom of the groups is loose, below everything is the end of the loose
  ones, and with one group and nothing loose, below it is loose.
- tests/repository-groups-sidebar.test.tsx: `dropSlotsOf` gives the group
  slots, then where the loose ones start (the bottom of everything drawn
  in the groups, the dragged repository included), then the loose
  sections; the drop mark with no other loose repository is a line under
  the last group; a repository added through the store, with a group and
  without, is the last section drawn. tests/sidebar-parts.test.ts: that
  mark is `drop-after` on the group's section. tests/phone-rows.test.tsx:
  the phone draws the groups, then the loose repositories.
- tests/store.test.ts and tests/repository-list.test.ts: placing a
  repository in a new group, and making a group with a repository, save
  it above the loose ones, where it shows.
- tests/repository-groups-browser.test.ts in headless Chrome: dragging a
  repository into a group and out below the group's bottom, with the line
  under the group while held there, and back in just above that bottom;
  Tab goes from a group's header through its repository to the loose
  repository below it. 13 passed. One run had "Alt+Down moved Work down"
  time out; it passed in the next two runs unchanged.
- Also passed: app, backups-store, done-background, feedback,
  phone-bridge, port-addresses-ui, pull-request-markers,
  repository-agents, reviews-group, setup-prompt, sidebar-icons-ui,
  sidebar-reveal, sync-action-ui, unsaved-tab, worktree-tags-ui, the phone
  screen tests, clean-up-merged-group, and the browser tests for clean up
  merged in a group, sidebar icons, tag colors, focus return, header look,
  worktree tags, and the phone.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: "No issues
  found". `bunx --no-install fallow audit --base origin/main`: "No
  introduced issues in 18 changed files", with 41 inherited findings left
  out by its gate. A first run of the audit flagged `dropPlace` for
  cognitive complexity; the step at each slot moved into `landingAt`.
- No change was needed in src/mainview/sidebar-focus.ts, which finds
  headers by their data attributes, or in `stepAmongSiblings`, which
  steps among a repository's own siblings whatever block shows first; the
  Tab and Alt+Up/Alt+Down browser tests and the `stepAmongSiblings` unit
  tests cover them.
- Not run: the desktop app, macOS, Windows, and the full suite (CI runs
  it).

## A Workflows view in the side panel rail (issue 831)

Run on Linux x64 with Bun 1.4.5 and Git 2.56.1, over the mock engine:

- `bun run test` with tests/workflows-panel-format.test.ts,
  workflows-panel.test.tsx, workflows-browser.test.ts,
  workflow-settings-format.test.ts, new-worktree-workflow.test.tsx,
  new-worktree-dialog.test.tsx, new-worktree-agent.test.tsx,
  new-worktree-tracker.test.tsx, bots-panel.test.tsx, bots-browser.test.ts,
  changes-panel.test.tsx, files-panel.test.tsx, chops-panel.test.tsx,
  palette.test.ts, shortcuts.test.ts, shortcuts-section.test.tsx,
  preferences.test.ts, side-panel-format.test.ts,
  side-panel-rail-browser.test.ts, search-files.test.ts,
  search-files-browser.test.ts, quick-open-browser.test.ts,
  run-chop-browser.test.ts, workflow-settings-browser.test.ts,
  settings-search-format.test.ts, review-link-store.test.tsx, and
  settings-layout-browser.test.ts: 597 passed, 0 failed, the browser tests
  in headless Chrome.
- tests/workflows-browser.test.ts in headless Chrome: the rail button and
  Ctrl+Shift+O show and hide the view, and the key gives the keyboard to
  the first row's New worktree; at 900 by 260 pixels the list scrolls in
  its body, which is `position: relative`, while the page stays 260 high;
  New worktree opens the dialog with review picked and `--workflow review`
  in its command; Edit opens Settings, Repository at "Edit review", and on
  a workflow saved only in the machine's settings, Settings, Machine at
  "Edit ship". Add a workflow then opened Settings; see the next section.
- Tests that used Ctrl+Shift+O as a free key now use Ctrl+Shift+Q, as
  Ctrl+Shift+O is the Workflows view's default.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: "No issues
  found". `bunx --no-install fallow audit --base origin/main`: "No
  introduced issues in 45 changed files", with 47 inherited findings left
  out by its gate. A first run flagged `repositoryDialog` in Dialogs.tsx as
  more complex than on main; the New worktree case moved into
  `newWorktreeDialog`.
- Not run: the desktop app, macOS, Windows, and the full suite (CI runs
  it).

## Add a workflow in the side panel, not in Settings (issue 831)

Run on Linux x64 with Bun 1.4.5 and Git 2.56.1, over the mock engine:

- `bun run test` with tests/workflows-browser.test.ts,
  workflows-panel-format.test.ts, workflows-panel.test.tsx,
  workflow-settings-format.test.ts, workflow-settings-browser.test.ts,
  dialogs-parts.test.tsx, timber-settings.test.tsx,
  timber-settings-split.test.ts, timber-sections-parts.test.ts,
  new-worktree-workflow.test.tsx, new-worktree-dialog.test.tsx,
  settings-layout-browser.test.ts, side-panel-rail-browser.test.ts,
  chops-panel.test.tsx, and chops-panel-browser.test.ts: 301 passed, 0
  failed.
- tests/workflows-browser.test.ts in headless Chrome: Add a workflow opens
  the form in the view and no dialog, with its name focused; Save is held
  until the tracked file is agreed to, and its command then has
  `--edit-tracked`; the saved workflow is listed after the others, which are
  kept, and its row takes the keyboard. Escape cancels, and a name typed
  stays while the panel is hidden. A conflict is read again and saved
  without undoing the outside change. `workflows = false` opens no form.
  With the panel 240 pixels wide nothing scrolls sideways, and the page
  stays the window's height.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: "No issues
  found". `bunx --no-install fallow audit --base origin/main`: "No
  introduced issues in 47 changed files".
- CI's Fallow job, which needs the tests' measured coverage, then found
  three functions of the form too complex for code only a browser test
  ran. The form's steps moved into src/mainview/new-workflow.ts, tested
  without a window in tests/new-workflow.test.tsx.
- Not run: the desktop app, macOS, Windows, the full suite (CI runs it),
  and a save from the view through a real Timber.

## Claude Code comes back in its newest conversation (issue 761)

Run on Linux x64 with Bun 1.4.5 and Claude Code 2.1.346:

- By hand, with a script over the app's own `createTerminalSessions`,
  `createSessionLayout`, `readForeground`, and `conversationOfProcess`, not
  the desktop window: three sessions of one `claude --model haiku` row in
  one worktree, each in its own pseudo-terminal. The first got a message and
  `/clear` three times, then one more message. The second got one message.
  The third got one, then `/resume <the first's first id>`.
  `sessions/<pid>.json` named the new id after each `/clear` and after the
  `/resume`. The save at quit wrote the first's fourth id, the second's
  only id, and the first's first id for the third. A second process read
  that file and opened the three: each showed the messages of its own
  conversation and no other.
- `/clear` with no message after it, then a save: Claude Code 2.1.346 had
  already written the new conversation's file, so the new id was saved.
- `claude` on this machine is a script that replaces itself with Claude
  Code (`exec`), so the session's process was Claude Code itself. The
  script ran with `CLAUDE_CONFIG_DIR` set, as a row's Config folder sets it.
- In a temporary repository with two linked worktrees, `/resume` with the id
  of a conversation from the other worktree answered "was not found" and
  stayed where it was, while `claude --resume <id>` did open it.
- `bun run test` with tests/session-layout.test.ts,
  session-layout-split.test.ts, agent-conversations.test.ts,
  agent-conversations-split.test.ts, and kept-sessions.test.ts: 200 passed,
  0 failed. Before the change, the new tests of a session that moved
  failed. session-sleep.test.ts, terminals-kept.test.ts, and
  terminals.test.ts: 211 passed, 0 failed.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: "No issues
  found". `bunx --no-install fallow audit --base origin/main`: "No
  introduced issues in 5 changed files".
- Not run: quitting and reopening the desktop app itself, macOS, Windows,
  and the full suite (CI runs it).

## The side panel rail's buttons in the person's own order (issue 832)

Run on Linux x64 with Bun 1.4.5, over the mock engine:

- `bun run test` with tests/side-panel-order.test.ts,
  side-panel-rail-browser.test.ts, settings-layout-browser.test.ts,
  settings-search-format.test.ts, preferences.test.ts, shell.test.ts,
  editor.test.ts, open-in-editor.test.tsx, and the 20 other files that
  draw the rail or read the Settings search: 510 passed, 0 failed, in 28
  files.
- tests/side-panel-rail-browser.test.ts in headless Chrome: a dragged
  button shows a line where it lands, moves there when let go, and shows no
  view; below every button it goes to the end; Escape puts the drag away;
  Up, Down, Home, and End follow the new order, and Ctrl+Shift+B still
  shows the bots; Move up and Move down in the menu move the button, which
  keeps the keyboard.
- tests/settings-layout-browser.test.ts: "Side panel order" moves a view at
  once, Chops comes back to its place after being off, and Reset to default
  saves the empty order.
- tests/side-panel-order-field.test.tsx and the five
  tests/settings-buttons*-browser.test.ts files with settings-group.test.tsx,
  run after: 2 and 38 passed, 0 failed.
- The order after a restart is tested as a settings file written and read
  back, and as a second store on the same mock engine.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: "No issues
  found". `bunx --no-install fallow audit --base origin/main`: "No
  introduced issues in 24 changed files".
- Not run: the desktop app, macOS, and Windows. CI runs the full suite.

## A clearer Rebase dialog

Run on Linux on 2026-12-11, on the branch `clearer-rebase-dialog`.

- `bun run test tests/rebase-dialog.test.tsx tests/rebase-dialog-browser.test.ts
  tests/rebase-result.test.tsx tests/rebase-dialog-parts.test.ts
  tests/rebase-send.test.tsx tests/base-format.test.ts tests/open-dialog.test.tsx
  tests/app-shell.test.tsx tests/dialogs-parts.test.tsx
  tests/settings-buttons-browser.test.ts
  tests/rebase-conflicts-settings-browser.test.ts tests/phone-action-plan.test.ts
  tests/adopt-worktree.test.tsx tests/set-base.test.tsx tests/feedback.test.tsx
  tests/pull-request-create.test.tsx tests/start-work.test.tsx
  tests/changes-quiet-browser.test.ts`: 406 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: "No issues
  found". `bunx --no-install fallow audit --base origin/main`: "No issues in
  16 changed files".
- Looked at in Chromium over the mock engine, at 1280 by 800 in the default
  dark theme: local changes, clean, refused, stopped on conflicts, no saved
  base, a commit base, and a base Timber cannot use; in the default light
  theme, the form and the conflicts with Send to agent; and at 900 by 420,
  where the dialog opened scrolled to its top and a long branch name was cut
  short.
- Not run: the desktop app, a rebase by the real Timber from this dialog,
  macOS, Windows, and the full suite (CI runs it).

## Phone: talking to agents by voice (issue 461)

Run on 2026-12-11 on Linux, in headless Chrome where a browser is named.

- `bun run test tests/phone-dictation.test.ts
  tests/phone-terminal-browser.test.ts tests/phone-terminal-keys.test.ts
  tests/phone-appearance.test.ts tests/phone-action-screens.test.tsx
  tests/phone-commit-screens.test.tsx`: 110 passed, 0 failed.
- tests/phone-dictation.test.ts: when the button shows, the field's text
  from the words heard (joining space, leading spaces dropped, control
  characters to spaces, the 4,096 limit, a result sent again), each error's
  words, the saved settings read field by field, the box's number (1, 1.5,
  3.775, a comma, text, out of range), what the quiet time's end does, and
  the listening line.
- tests/phone-terminal-browser.test.ts, with a stand-in recognizer put in
  the page before its scripts, so the real one never starts: a tap on the
  microphone types nothing; results fill the field; after the quiet time
  the words and one carriage return are typed and the field is empty; set
  to keep, nothing is typed until Enter; a second tap keeps the words and
  sends nothing; Enter while listening sends once and a later result does
  not fill the field; Ctrl held is let go and no control byte is sent;
  `not-allowed` shows its line; typing by hand stops listening; a key of
  the row and Stop end listening and the words heard are not sent after
  them; a recognizer that ends is started again, and one that ends at once
  is not; with text typed before the tap and no word heard, listening
  waits 8 seconds, then ends with nothing typed and the text still in the
  field; the settings rows write to localStorage. Over plain
  http to `timber.test` (mapped to 127.0.0.1) the page is not a secure
  context and has no microphone button and no settings rows.
- The microphone button was checked on 127.0.0.1, which Chrome counts as a
  secure context, not over a real HTTPS address.
- `bun run typecheck`: no errors. `bun run check:fallow:quick` and
  `bunx --no-install fallow audit --base origin/main`: no issues.
- Not run: a real recognizer, a real microphone, an iPhone, an Android
  phone, the phone keyboard's own dictation, the desktop app, macOS,
  Windows, and the full suite (CI runs it).

## Who last changed the cursor's line (issue 856)

Run on Linux x64 on 2026-12-12, with Bun 1.4.5 and Git 2.56.1.

- `bun run test` with tests/line-blame.test.ts, line-blame-format.test.ts,
  line-blame-browser.test.ts, and the 55 other files that cover file tabs,
  the editor, Settings, the preferences, and the file reads: 722 passed, 0
  failed, in 58 files.
- tests/line-blame.test.ts over a real temporary repository with two
  commits by two authors and a linked worktree: each line names its own
  commit, also with unsaved lines above it; new, edited, and staged but
  never committed lines have none; CR LF endings, a byte order mark, and a
  link inside the worktree do not make a line look changed; an untracked
  file, a file or link outside, a missing line, an unlisted worktree, a
  missing or failing Git, and one that takes too long are all unknown. The
  files, refs, worktrees, status, and index were the same before and after.
- tests/line-blame-browser.test.ts in headless Chrome over the mock engine:
  the line shown, its tooltip, the copied hash, a late answer dropped, one
  request for a run of 40 cursor moves, asking again at a new commit,
  Markdown's three modes, the setting off, and the status line's height
  unchanged as answers come and go.
- The status line's height, measured in headless Chrome in a pane 983 px
  wide, before and after: 23 and 42 px for a TypeScript file, whose key
  hints now go on a second row, and 56 and 42 px for a plain text file,
  which had them there already.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors. `bun run
  check:fallow:quick`: "No issues found". `bunx --no-install fallow audit
  --base origin/main`: verdict "pass", no dead code, complexity, or
  duplication introduced; it lists one styling warning as new, the font
  size at src/mainview/styles.css:4563, which this change does not touch.
- tests/line-blame-view.test.tsx, added after CI's Fallow job: what the
  status line draws, and which answers it drops, without a window.
- `bun run coverage`: 10,186 passed, 19 skipped, 1 failed. The failure, "with
  two panes, revealing the other pane's session" in
  tests/workspace-tab-keyboard-browser.test.ts, fails the same way on this
  machine on origin/main (caf0f49a), 3 of 3 runs, and passes in CI. With that
  coverage, `fallow audit --base origin/main` and `bun run check:fallow`
  both exit 0.
- Not run: the desktop app itself, macOS, and Windows.

## The phone's + on the repository header (issue 806)

- tests/repository-section-parts.test.ts: `describeRepositoryHead` says
  `New worktree in <name>` with a fetch running and without, and
  `describeSectionHead` carries it. tests/workspace-keys.test.ts: the
  desktop's `newWorktreeTitle` takes those words and adds the key only for
  the selected worktree's repository, as before.
- tests/phone-rows.test.tsx: the + comes after Fetch with the label and title
  of `describeRepositoryHead`; an unavailable repository has neither button;
  one with a `failure` keeps its +; with no connection the + is
  `aria-disabled` with the reason as its title; its click calls
  `onNewWorktree` with the repository's path when connected and not when
  off. The "no row helper is copied" test still passes.
- tests/phone-appearance.test.ts: the pressed + (`text` on `line`) passes in
  Timber Light and Timber Dark, and the stylesheet has the rule that draws it.
- tests/phone-action-plan.test.ts and tests/phone-setup-waits.test.ts: a run
  that made or opened a worktree carries its path as `made`, and every other
  run has `made: null`.
- tests/phone-actions-browser.test.ts (the demo, headless Chrome): the header
  has Fetch then +, each 36px by 36px; + opens New worktree for that
  repository; Back and Cancel return to Workspace; Create shows the new row
  inside its repository, in view, with the page not scrolled. Back from New
  worktree opened on a worktree's Actions tab still returns to that worktree.
- tests/phone-new-worktree-browser.test.ts (the page as it ships, the real
  bridge, the installed Timber, two real temporary repositories, the first
  with 12 linked worktrees so the second's + is below the fold): Create from
  the + makes the worktree in the second repository only, Workspace shows a
  new row under it, the list scrolled to it, the row inside the list's edges,
  and the page itself not scrolled.
- `bun run test tests/phone-rows.test.tsx tests/phone-appearance.test.ts
  tests/repository-section-parts.test.ts tests/workspace-keys.test.ts
  tests/phone-action-plan.test.ts tests/phone-setup-waits.test.ts
  tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx
  tests/new-worktree-dialog.test.tsx tests/app-shell.test.tsx
  tests/phone-actions-browser.test.ts
  tests/phone-new-worktree-browser.test.ts`: 179 pass, 0 fail, on Linux
  (Fedora 44), with headless Chrome and the installed Timber, so neither
  browser test was skipped. `bun run typecheck`, `bun run check:fallow:quick`,
  and `bunx --no-install fallow audit --base origin/main` passed. The other
  phone browser tests that select the header's controls, `bun run test
  tests/phone-changes-browser.test.ts tests/phone-screens-browser.test.ts
  tests/phone-tap-browser.test.ts tests/phone-commit-browser.test.ts`:
  27 pass, 0 fail. The full
  suite was not run. The pressed look was not tried on a phone: `:active` on
  iOS Safari is unverified.

## Phone: no dead notification switch, notifications only in Settings, and no Workspace footer (issue 808)

Run on 2026-12-12, Linux x64 (Fedora 44), with headless Chrome:

- `bun run test tests/phone-push-state.test.ts
  tests/phone-commit-screens.test.tsx tests/phone-action-screens.test.tsx
  tests/phone-appearance.test.ts tests/phone-screens-browser.test.ts
  tests/phone-terminal-browser.test.ts tests/phone-page-browser.test.ts
  tests/phone-live-browser.test.ts tests/phone-dictation.test.ts`: 151 pass,
  0 fail across 9 files.
  `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main` passed. The full suite was not run.
- tests/phone-push-state.test.ts: every answer of `pushAvailabilityOf` and
  every row of `pushRow` (three arguments, never hidden).
- tests/phone-commit-screens.test.tsx (static markup): Workspace has the gear
  button, no notification row, no footer, no "Not now", no Disconnect, and no
  dictation rows. The Settings screen draws the row for each kind: a switch
  that is off, waiting for the desktop, busy, or failed, and a reason with
  steps and no switch. It has Disconnect and no "Not now", and the demo has no
  row.
- tests/phone-appearance.test.ts: the color pairs of the gear and of the
  Settings screen are listed, the footer text and "Not now" pairs are gone,
  and the page still draws only listed theme colors.
- tests/phone-screens-browser.test.ts (the page as it ships, the real bridge,
  whose Notify phones is off): after the desktop has answered, Workspace has
  no `[data-push]` and no `.footer`, the page does not scroll (the document's
  height equals the window's), and the Workspace scroller ends at the bottom
  of the screen. Settings has the row with the reason and no switch. The demo
  shows the "Demo" badge in the header and no footer. The gear is a 44px
  button with an 18px icon beside the sun and does not change the header's
  height; Settings has Back and a 36px Disconnect.
- Disconnect is pressed from Settings in tests/phone-page-browser.test.ts and
  tests/phone-screens-browser.test.ts (a saved desktop, the demo, and the
  demo keeping a saved desktop), and the dictation rows are changed from
  Settings in tests/phone-terminal-browser.test.ts.
- The pause box keeps five decimal places, not three, and is 88px wide to
  show them. It still asks for the decimal keypad (`inputMode="decimal"`).
  In tests/phone-dictation.test.ts (no browser), 2.12345
  and 2,12345 keep 2.12345, and 1.2345678 keeps 1.23457.
- tests/phone-screens-browser.test.ts also checks that "Workspace" is whole
  in the header on a 375px-wide screen that says "Not connected" (the screen
  is narrowed and the words set in the test, since the test page cannot
  change its window), and that Settings keeps the page at the window's
  height with its rows reaching the bottom. A 320px-wide phone was not
  measured.
- CI's fallow job, which has measured coverage, then failed on `App` in
  src/phone/App.tsx (CRAP 30: cyclomatic 5 with no coverage) after
  "settings" joined its list of screens with a header. The list is now
  `hasHeader` in src/phone/app-parts.ts, tested in
  tests/phone-app-parts.test.ts. `bun run test tests/phone-app-parts.test.ts
  tests/phone-screens-browser.test.ts`: 43 pass, 0 fail; typecheck,
  `check:fallow:quick`, and the audit passed again. `check:fallow` with
  coverage was not run here.

Not tried on a real phone: the iPhone rows are decided from what Safari
reports (no push manager outside the home-screen app), which no test here
can reach in headless Chrome, and the steps' wording was not followed on an
iPhone.

## The phone page turned sideways (issue 862)

Headless Chrome on Linux (Fedora 44), with Chrome's stand-in safe areas
(47px left and right, 21px below at 844 by 390; none at 568 by 320) and a
stand-in keyboard of 200px.

- tests/phone-sideways-browser.test.ts (the demo): at both sizes, Welcome,
  Confirm, Workspace, Settings, the three tabs of a worktree, the Rebase sheet,
  Terminal, Diff, Commit, and New worktree have no text or control under the
  notch or the home bar, and the page never scrolls; a planted text under
  each is found by the same check. Welcome and Confirm show every button
  without scrolling. Typed text and the screen survive a turn. A long diff
  line shows more. Eight lists keep their top row through four turns. The
  terminal's last lines stay in view through turns, and a place scrolled up
  to is left alone. With the keyboard up, the header is hidden and the field
  and last lines are in the visible part. The manifest has no `orientation`.
- tests/phone-terminal-browser.test.ts (the page as it ships, the real bridge
  and terminal sessions, a stand-in pseudo terminal opened at 60 columns):
  sideways makes the pseudo terminal wider and the pane no longer scrolls
  sideways; upright, Back, the page hidden, and a closed socket give the
  columns back; a reconnect asks again; rows never change; the scrollback
  shows whole each time.
- tests/phone-bridge.test.ts: the widest of two phones counts, and the other's
  remains when it goes; every way a phone stops following gives its columns
  back. tests/terminals.test.ts and tests/terminals-kept.test.ts: never
  narrower than the window, rows the window's, given back at the end of a
  session and at quit, and never in the record a kept session's host holds.
- tests/terminal-lent-browser.test.ts (the desktop's window over the mock
  engine): the terminal draws at the lent width, its pane scrolls sideways
  inside itself, the page stays the window's size, the rows stay, and the
  window sends only its pane's own size.
- tests/phone-sideways.test.ts, tests/phone-terminal-place.test.ts,
  tests/phone-keep-place.test.ts, tests/phone-fingers.test.ts: the decisions
  behind these, without a window.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run
  check:fallow:quick`, and `bunx --no-install fallow audit --base origin/main`
  passed. The full suite was not run; CI runs it.
- Not run, for a person: a real iPhone, in Safari and in the home-screen app
  (the notch and home bar, whether the home-screen app turns with the rotation
  lock off, the keyboard open sideways, a pinch zoom kept through a turn); an
  Android phone; the desktop app itself with a paired phone; macOS; Windows.

## Selecting and copying text in the phone's terminal (issue 810)

Headless Chrome on Linux (Fedora 44), real touches through the DevTools
protocol (`Input.dispatchTouchEvent`), the page as it ships over the real
bridge and the main process's terminal sessions with a stand-in pseudo
terminal. No real iPhone or Android phone was tried.

- `bun run test tests/phone-terminal-select-browser.test.ts
  tests/phone-terminal-browser.test.ts tests/phone-sideways-browser.test.ts
  tests/phone-terminal-place.test.ts tests/phone-fingers.test.ts
  tests/phone-terminal-feed.test.ts tests/phone-terminal-hold.test.ts
  tests/phone-terminal-select.test.ts tests/phone-clipboard.test.ts
  tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx
  tests/phone-sideways.test.ts tests/phone-app-parts.test.ts
  tests/phone-appearance.test.ts`: 166 pass,
  0 fail (with tests/phone-appearance.test.ts added to the list).
- tests/phone-terminal-select-browser.test.ts (16 tests): a long press selects
  the word, shows two handles (44px or more, `aria-hidden`, outside xterm)
  and the bar, makes the key row inert, and Copy gives exactly the word and
  ends the selection with "Copied"; dragging on without lifting extends it
  ("bravo-charlie delta"), and an end handle dragged a row down copies
  "bravo-charlie delta\nsecond"; crossed handles copy the same text in
  reading order; a start handle held at the pane's top edge scrolls the
  scrollback into view and the copied text has the line above the screen
  through the word; a redraw with cursor moves and a clear, arriving while
  the finger is down and again while selected, change neither the selection
  nor the copied text, and show after Cancel; a tap away from the handles
  ends the selection and a long press on another row starts a new one; a
  swipe, a tap, and a finger drifting 30px start nothing; the stand-in's
  typed bytes never grew in any of them. Over plain http
  (`isSecureContext` false, no `navigator.clipboard`) the copy command copied
  the word; a refused `writeText` fell back to the command; with the command
  made to fail the "Copy by hand" box showed the word, selected, 16px,
  read-only, and Close ended the selection. At 844 by 390 and 568 by 320 the
  bar is inside the screen, clear of the notch, with 44px buttons, and the
  pane's rectangle is the same before and after selecting.
- Found while testing: xterm's hidden text field, which follows the cursor,
  took the touch aimed at a handle over the last row, so the page finds a
  handle by where the touch is, not by its target. A first test that moved
  the finger 14px was never heard, because Chrome holds back moves inside its
  own slop; a press that drifts less than about 15px is therefore still a
  long press.
- Found in review and fixed, each with a browser test that failed first: after
  turning the phone with text selected both handles stayed 47px left of the
  selection (the first sideways screenshot showed it), because nothing placed
  them again once the host's padding changed; a still tap on a handle over the
  cursor's row, where xterm's field takes the touch, cleared xterm's selection
  while the bar stayed; and a long press on the first row, inside the 32px edge
  zone, scrolled the history at the first pixel of a drag, so an edge now only
  pushes after the finger moved more than 10px toward it. The tests: handle
  knobs within 2px of the edges of xterm's drawn selection upright, sideways,
  and upright again; a still tap, then Copy gives the word; a drag along the
  first row of 80 lines scrolls nothing and copies only that row. 70 chunks of
  65,536 characters printed while text was selected are dropped, and after
  Cancel the latest line shows (about 4.5 MiB through the real bridge, fast).
  Copy of only blanks ends the selection without touching the clipboard: not
  tested in a browser. The phone's xterm now draws the theme's selection color
  for the inactive selection too (it never has focus), which is plainly
  stronger on screen.
- Screenshots of a selection upright and sideways, from a throwaway test since
  deleted, were looked at again after the fixes: in the sideways one each knob
  is under the matching edge of the selection.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main` passed (the audit first failed on the
  cognitive complexity of `TerminalScreen` and `WorktreeScreen`, which now take
  `device` for the dictation and the clipboard, and the selection's state moved
  into `useTerminalSelection`). The full suite and `check:fallow` with
  coverage were not run; CI runs them.
- Not run, for a person: a real iPhone, in Safari and in the home-screen app,
  and an Android phone (feel of the long press and handles, Safari's own
  selection or magnifier, the copy command over plain http in Safari,
  Android's context menu); the desktop app with a paired phone; a very large
  amount of output while text is selected (the 4 Mi limit is unit-tested only).

### Issue 810: coverage check and the full-screen test

- CI's `check:fallow` scores every function with bun's coverage, which cannot
  see code that only headless Chrome runs, so a function with cyclomatic 5 or
  more and no unit test fails. Measured over the limit before: `lift` (90),
  `selectWord` (42), `pressed` (30), `readRow` (30) in
  src/phone/terminal-selecting.ts, `settle` (42) in TerminalView.tsx, `tick`
  (30) in edge-scroll.ts, and the handle lookup (30) in selection-handles.ts.
  Their decisions are now pure and tested: `isTap`, `swallowsLift`,
  `pointInBox`, `rowOfLine` in src/phone/terminal-select.ts, and
  `mayMovePane` in src/phone/terminal-place.ts; the rest were split into
  functions of cyclomatic 4 or less.
- Checked as CI does: `bun run test tests/phone-terminal-select.test.ts
  tests/phone-terminal-hold.test.ts tests/phone-clipboard.test.ts
  tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx
  tests/phone-rows.test.tsx tests/phone-appearance.test.ts
  tests/phone-terminal-place.test.ts --coverage --coverage-reporter=lcov
  --coverage-dir=coverage` (96 pass, 0 fail), `bun scripts/lcov-to-istanbul.ts
  coverage/lcov.info`, `bun run check:fallow`, then `rm -rf coverage`. The
  check still exits 1 with 1,281 findings in files whose tests were not run;
  none is in a file this branch added or changed.
- tests/phone-terminal-select-browser.test.ts has a test for a full-screen
  program: `\x1b[?1049h\x1b[?1000h\x1b[?1002h\x1b[?1006h` and text, with xterm
  seen in mouse tracking (`enable-mouse-events` on `.xterm`). A long press and
  a drag copy "bravo-charlie delta", an end handle dragged a row down copies
  "bravo-charlie delta\nsecond", and the stand-in's typed bytes did not grow.
  The matching resets are printed at the end. It passed at the first try; a
  first version that began with a full reset (`\x1bc`) turned the modes off
  and proved nothing, which the `enable-mouse-events` check now rules out.
- The top-edge test was made steadier: it ended its drag at a column that is
  blank on the line above, so it failed when it lifted after one line.
- Re-run: tests/phone-terminal-select-browser.test.ts (17 tests),
  tests/phone-terminal-select.test.ts, tests/phone-terminal-hold.test.ts,
  tests/phone-clipboard.test.ts, tests/phone-terminal-place.test.ts,
  tests/phone-terminal-browser.test.ts, tests/phone-sideways-browser.test.ts,
  tests/phone-terminal-feed.test.ts, tests/phone-fingers.test.ts,
  tests/phone-appearance.test.ts: 121 pass, 0 fail. `bun run typecheck`,
  `bun run check:fallow:quick` and `bunx --no-install fallow audit --base
  origin/main` passed.

## Phone: the terminal's text size (issue 811)

Headless Chrome on Linux (Fedora 44) at 390 by 844, with Chrome's stand-in
safe areas and keyboard, over the real bridge and the main process's own
terminal sessions with a stand-in pseudo terminal.

- `bun run test tests/phone-text-size.test.ts tests/phone-terminal-browser.test.ts
  tests/phone-sideways-browser.test.ts tests/phone-sideways.test.ts
  tests/phone-terminal-place.test.ts tests/phone-appearance.test.ts
  tests/phone-protocol.test.ts tests/phone-screens-browser.test.ts
  tests/phone-action-screens.test.tsx tests/phone-dictation.test.ts`: 154
  pass, 0 fail.
- tests/phone-text-size.test.ts and tests/phone-terminal-place.test.ts (no
  window): the sizes, steps, limits, the tolerant reader, the fit maths, the
  12px cell width, and the scroll scaled with the row height.
- tests/phone-terminal-browser.test.ts: Bigger and Smaller change the font and
  the row height by 1px and are off at 8 and 24; the controls are 44px or more
  and the page never scrolls; the pane's computed `touch-action` is `auto` and
  the viewport has no maximum-scale or user-scalable; the choice survives
  leaving and reopening the session and a reload; Fit shows 100 columns, then
  200 columns at under 8px, then the sideways pane, with nothing to scroll
  sideways; the last lines stay in view after Bigger and Smaller, and a place
  scrolled up to stays within a row and a half; sideways, no size or Fit
  changes the stand-in's `sizes` or `terminals.size`, also after the page
  asks again for the columns; upright `sizes` stays empty. With the live
  cell width in place of the 12px one, the sideways test failed (the
  pseudo terminal's columns changed). The 12px cell is measured with xterm made
  at 12px before the kept choice is applied, and the columns lent are equal for
  kept sizes 12, 8, 23 and fit.
- tests/phone-sideways-browser.test.ts: the open row is clear of the notch and
  the home bar at 844 by 390 and at 568 by 320, and hides with the keyboard
  up.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main` passed. The full suite was not run.
- Not run: a real iPhone or Android phone (a pinch zoom kept through a size
  change, the font in Safari, the keyboard staying up on a tap of the row).
- After the rebase onto issue 810 (selecting text): the fit's step is now the
  pure `nextFit` in src/phone/text-size.ts, unit-tested, because CI's Fallow
  check refused `fit` and the resize observer's callback as too complex. The
  place kept for the end of a selection is scaled with the text size too; no
  test covers a size change while text is selected. The fit test now waits for
  the size the row says, which React draws just after xterm changes the font.

## Phone: better diffs (issue 816)

Headless Chrome on Linux (Fedora 44), the page as it ships, the real bridge,
the real Timber, and real temporary repositories.

- tests/phone-diff-browser.test.ts: code has the theme's colors in Timber Light
  and Timber Dark, and the colors' chunk is not loaded with the page; a row of
  unchanged lines opens with a tap, shows the file's real lines in color, and
  nothing of the file was read before the tap; a large gap opens 500 lines at a
  time and stops at 5,000 in all; Previous file and Next file go through the
  list without it; Base lists and diffs against the saved base, asks once for
  the first tap, says why when none is saved, and finds one saved since. Files, index,
  and refs are the same before and after.
- A diff of 4,980 lines in one hunk: the plain draw was one task of 214 ms, the
  longest coloring task 198 ms, all colored 2.1 s after the tap, and a tap on
  Back while it colored was answered in 210 ms. A fold of a 985 KiB file, near
  the largest one read, opened in 387 ms, its longest task 131 ms. On a desktop
  computer, not a phone.
- A change of the repository reads an open diff again once.
- tests/changed-file.test.ts (real Git): text only for a file listed as changed
  now in the comparison and area asked. Refused: an unchanged, untracked,
  ignored, deleted, binary, or too large file, a staged one with unstaged
  edits, a path out of the worktree, a changed link to a file outside the
  worktree or inside it, a worktree Timber does not list, and a base file with
  no usable base.
- With the other test files this covers: `bun run test` on 11 page files, 125
  passed, and on 13 desktop files, 328 passed. `bun run typecheck`,
  `bun run typecheck:desktop`, and `bun run check:fallow:quick` passed. The full
  suite was not run; CI runs it.
- `bunx --no-install fallow audit --base origin/main`: no errors; warnings for
  two functions whose test coverage it estimates.
- Not run, for a person: a real iPhone or Android phone, above all a diff near
  5,000 lines; the desktop app itself with a paired phone; macOS; Windows.

## Phone: tapping links in the terminal (issue 812)

Headless Chrome on Linux (Fedora 44) at 390 by 844, with real touches, over
the real bridge and the main process's own terminal sessions with a stand-in
pseudo terminal. New tabs are seen by a small server they ask for, so a tab
Chrome blocked would fail the test.

- `bun run test tests/terminal-web-links-browser.test.ts
  tests/phone-terminal-links-browser.test.ts
  tests/phone-terminal-select-browser.test.ts tests/phone-terminal-select.test.ts
  tests/desktop-address.test.ts tests/phone-terminal-browser.test.ts
  tests/phone-tap-browser.test.ts tests/terminal-links.test.ts
  tests/terminal-view-parts.test.ts tests/terminal-parse.test.ts
  tests/terminal-bare-path-browser.test.ts
  tests/terminal-wrapped-path-browser.test.ts tests/phone-sideways-browser.test.ts`:
  171 pass, 0 fail.
- tests/phone-terminal-links-browser.test.ts: a plain and a wrapped address
  each open one tab, and a marked (OSC 8) one shows its address in a sheet first;
  a tap just beside an address opens it and one on the next row does not, also
  sideways and at 16px; the same spot opens again on a second tap
  and opens the new address after the row is drawn again; what the finger went
  down on opens when output replaces it before the lift; a swipe, a drift, a
  long press, a tap that ends a selection, and a tap on a pane still scrolling
  open nothing; a link opens while output streams; a file path and a
  `javascript:` link open nothing; from a page at timber.test, a localhost
  address shows the sheet and Open opens it at timber.test; nothing is typed.
- tests/terminal-web-links-browser.test.ts: on the desktop, over the mock
  engine, a plain and a marked address open once with Ctrl and not without.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install
  fallow audit --base origin/main` passed. The full suite was not run.
- Not run: a real iPhone or Android phone, so whether Safari opens a tab from a
  touchend, also in the home-screen app, is not known.

## Phone: pull request status (issue 819)

Headless Chrome on Linux (Fedora 44), the page as it ships, in the demo (the
mock engine's samples).

- tests/phone-pull-request-browser.test.ts: a row's "PR #42" opens the worktree
  on its Pull request tab with the checks, the reviewers, every comment, and
  the issue, and Back goes to Workspace; the line under the header opens the
  tab; a folded section stays folded after changing tabs; at 320 by 568 nothing
  overflows and the chosen tab is in view.
- tests/phone-pull-request.test.tsx: GitHub and Bitbucket pull requests; none,
  waiting, a failed list, and a failed entry in the desktop's words; GitHub,
  Jira, and Linear issues, each read and failed.
- tests/phone-handlers.test.ts: a phone cannot read an issue that no listed
  worktree links to.
- Not run, for a person: a real iPhone or Android phone, a paired phone with a
  real GitHub or Bitbucket pull request, and a real Jira or Linear issue.
- `bun run test` on the 34 test files this covers: 533 passed. `bun run
  typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow:quick`
  passed, and `bunx --no-install fallow audit --base origin/main` with those
  files' coverage found no new issues. The full suite was not run; CI runs it.

## The phone's New worktree from an issue or an existing branch (issue 821)

On Linux (Fedora 44), with headless Chrome and Timber 0.5.2. The screen was
redone to work like the desktop's New worktree dialog: the desktop's switch
(New branch, Existing branch), one Name field with the desktop's issue list
floating under it, the Tracker field, a Branch field with its list inline, and
Cancel and Create in a bar fixed at the bottom.

- tests/phone-new-worktree-sources-browser.test.ts runs the page as it ships
  against the real bridge, at 390 by 844. From the + on the repository header,
  a picked `origin/topic` ran the real `timber open` on a temporary repository:
  a local `topic` tracks `origin/topic`, and `refs/heads/origin` is empty;
  editing the Branch text opened the list again and turned Create off. From the
  Actions row, a tap on an issue filled Name with `github:42`, closed the
  list, and sent exactly `{ repository, name: "github:42", base: null }`; the
  list also closed on blur and on a tap outside, did not move the Tag field
  while open, and its rows were at least 44px high. With two trackers, Jira
  chosen turned the name `eng-7` into `jira:eng-7` in the command shown and in
  the request sent. The tracker's answers and `timber new` are stand-ins there,
  so no test reached GitHub.
- tests/phone-actions-browser.test.ts (the demo): Cancel and Create are side by
  side, at least 44px high and inside the 390 by 844 screen, also with the form
  scrolled to its end. The Create button was 21px high in portrait because
  `.commit-body` let its children shrink; `flex-shrink: 0` now holds in
  portrait too. Commit uses the same column and its tests pass.
- `bun run test` on 19 test files that cover the change, including
  tests/phone-sideways-browser.test.ts, the commit tests,
  tests/phone-appearance.test.ts, and the desktop dialog's own
  tests/new-worktree-dialog.test.tsx: 384 pass, 0 fail. The full suite was not
  run.
- `bun run typecheck` and `bun run check:fallow:quick` passed.
- Screenshots at 390 by 844 of the real demo, dark and light: New branch with
  the list open, an issue picked, Existing branch with its list, and a remote
  branch picked. They were looked at; no fault was left.

Not tried: a real phone (the keyboard, and a tap on plain space closing the
list on iOS), a real tracker from the phone, Jira or Linear, a phone turned
sideways with this screen's new bar by eye (only the sideways tests ran), and
the Commit screen by eye after the `.commit-body` change.

## The phone's file browser (issue 822)

Run on 2026-12-13, Linux x64 (Fedora 44), with headless Chrome and the
installed Timber. The full suite was not run.

- `bun run test` on the 17 test files that cover the change passed, and so
  did `bun run typecheck`, `bun run check:fallow:quick`, and `bunx
  --no-install fallow audit --base origin/main`.
- tests/phone-files-handlers.test.ts (a real temporary repository): a link
  to a file or a folder outside the worktree, a path that steps out, and a
  worktree Timber does not list are refused, and nothing they lead to is in
  the answer. Reading changes no file or ref.
- tests/phone-files-params.test.ts: a request for a picture with no worktree
  is refused before any handler runs.
- tests/phone-files-browser.test.ts (the built page over the real bridge):
  the tree, the search, a colored file by its computed color, a file of
  20,000 lines drawn in part, a binary file and one too large saying why, and
  a picture just under 5 MB drawn while the phone stays connected.
- tests/phone-sideways-browser.test.ts: Files and File stay clear of the notch
  and the home bar, and keep their place through turns.
- Not tried on a real iPhone or Android phone.

## Issue 825: phones pushed when an agent finishes and when a terminal rings its bell

Two more Notify phones settings under "Let phones connect", each its own
switch and off by default: "Notify phones when an agent finishes" (Done only,
`notifyDone` in `phone.json`) and "Notify phones when a terminal rings its
bell" (`notifyBell`). `readPush` says `enabled` while Let phones connect is on
with any of the three. Done goes through the phones' alert runner, with the
agent's message dropped (`withoutDoneMessage`); a bell has its own limiter
(`createBellLimiter`), topic (`<session>:bell`), payload `kind: "bell"`, and
notification tag.

- `bun run test tests/phone-push.test.ts tests/phone-push-notice.test.ts
  tests/phone-push-state.test.ts tests/phone-pairing.test.ts
  tests/phone-bridge.test.ts tests/phone-mock.test.ts
  tests/program-status.test.ts tests/session-host-alerts.test.ts
  tests/terminals.test.ts tests/terminals-kept.test.ts
  tests/phone-section.test.tsx tests/store.test.ts
  tests/settings-search-format.test.ts tests/status-alerts.test.ts
  tests/status-files.test.ts tests/alert-actions.test.ts
  tests/terminals-windows.test.ts`: 610 pass, 15 skip, 0 fail across 17 files.
  After two small refactors (`describeBell` in `src/shared/status-notices.ts`
  and one helper in `src/bun/phone-pairing.ts`), `bun run test` on the
  twelve files that cover them (phone-push, phone-push-notice,
  phone-push-state, phone-pairing, phone-bridge, phone-mock, program-status,
  session-host-alerts, phone-section, settings-search-format, status-alerts,
  phone-format): 332 pass, 0 fail.
- After those refactors, `bun run test` on tests/terminals.test.ts,
  tests/terminals-kept.test.ts, tests/store.test.ts,
  tests/status-files.test.ts, tests/alert-actions.test.ts,
  tests/phone-push.test.ts, tests/phone-pairing.test.ts,
  tests/phone-section.test.tsx, tests/settings-search-browser.test.ts, and
  tests/phone-screens-browser.test.ts: 397 pass, 0 fail across 10 files.
- What the tests check: `phoneAlertSettings` for each switch combination; a
  Done push once, with no message and "In feat-login: Done", and a Needs you
  push byte for byte as before; a second Done inside 10 seconds is not
  pushed; nothing is pushed for Done or a bell with their switches off; a
  bell with only its switch on; a second bell inside 10 seconds is dropped
  and one after it is sent, another session being independent; the bell's
  topic differs from Needs you's, and its tag is `<session>:bell`; scanner
  bells (bare, split, OSC-terminated, an OSC split at every point); a
  resync of a kept session and an adopted session's replay do not ring; a
  real `/bin/sh` session's `printf '\a'` calls `onBell` and an OSC title does
  not; `phone.json` defaults, persistence, and malformed values; `readPush`
  `enabled` for any one trigger; the three settings rows; the mock engine.
- `bun run typecheck`: passed.
- Follow-up: `notify(notice, "bell")` sends nothing with the bell switch off
  even with the other two on, and `setNotifyFor` holds the trigger check and
  dispatch. `bun run test tests/phone-push.test.ts tests/phone-pairing.test.ts
  tests/phone-bridge.test.ts`: 154 pass, 0 fail.
- `bun run check:fallow:quick`: no issues. (A first run found `folderName`
  exported from two files; the bell's words are now `describeBell`.)
- `bunx --no-install fallow audit --base origin/main`: exit 0. Its two
  duplicate groups are in `src/mainview/store/store.ts` away from this change,
  and it reported one worsened function, `parseFile` in
  `src/bun/phone-pairing.ts`, before the three switches' check was moved
  into a helper; after it, none.
- An existing test changed meaning: in tests/program-status.test.ts, a BEL
  right after a CAN that cancelled an OSC is now a bell, since it is outside
  any sequence.

Known limits: a BEL inside a DCS, APC, PM, or SOS string is still a bell, since
the scanner does not follow those strings and following them would change how
existing sequences are read. Nothing is pushed while the app is closed.

Not tried on a real phone: no push was sent to a phone's push service, so
the Done and bell notifications, their tags on Android and iPhone, and the
replacement behavior of the new topic were not seen, only decrypted in tests.
Settings, Phone was not looked at in the running app.

## After /clear, a Claude Code session comes back empty (issue 884)

Run on 2026-12-14, Linux x64 (Pop!_OS), with Bun 1.4.5 and Claude Code
2.1.346, on the reporter's machine: a "Claude Personal" row whose command
is `claude-personal`, a `sh` script that runs
`CLAUDE_CONFIG_DIR=$HOME/.claude-personal exec claude "$@"`, with Config
folder `~/.claude-personal` and kept sessions off.

- Cause, from the files. Each conversation Claude Code starts with `/clear`
  has, as its third record, one of type `derived-from` that names the one
  it left (`"via": "clear"`). Under
  `~/.claude-personal/projects/<timber-app>/`, five such conversations
  start from the same id, the one the session first had: on 2026-12-08,
  2026-12-10, 2026-12-11 twice, and 2026-12-14. So after each restart the
  app went back to that first conversation, and the person ran `/clear` at
  once (one
  record is a mistyped `/cler`, 3 s before the next chain starts), which
  showed an empty conversation, at the point right after `/clear`.
  `sessions.json` still named that first id, not the one it went to, as
  the issue supposed. Local `main`'s reflog shows the
  app that ran from 2026-12-11 19:18 to 2026-12-14 10:48 was built from
  a1df9e0d, and the one before from 798470ad, and neither holds the issue
  761 change (e45ce880). The chip slept between launches, so each save
  carried the id saved before. The build installed at 10:49, from d44682aa,
  holds it.
- With the code of this branch, a script over the real `createSessionLayout`,
  `readForeground`, `conversationOfProcess`, and `conversationExists`, wired
  as src/bun/index.ts wires them, saved the live Claude Code process the
  new build started (`claude --resume <first id>`, through the wrapper, then
  `/clear`) in the conversation it went to. Its `sessions/<pid>.json` has
  fields the 761 check did not see (`formerNames`, with the id it left,
  `sessionSince`, `status`); the top-level `sessionId` is the one read.
- `claude-personal --resume <the id it went to> --fork-session -p ...` saw
  the 7 messages sent after `/clear`, so going back to it brings them back.
- `claude-personal --resume <id>` in a terminal, with a copy of only the
  first 13 records of a cleared conversation (its `derived-from`, hooks, and
  `/clear` records, no message), opened it: the banner, `/clear`, and an
  empty prompt, with no "No conversation found". The copy was deleted after.
- Quit, closing the window, and restarting into an update all save through
  `sessionLayout.save()` before any session ends; a reload of the window
  does not end sessions. Putting a session to sleep reads its conversation
  the same way.
- `bun run test tests/session-layout.test.ts tests/agent-conversations.test.ts`:
  175 passed, 0 failed. The four new tests of a chip that came back and
  then ran `/clear` (quit, asleep then quit, a row with its own folder, and
  kept by the host) failed with the follow of issue 761 taken out of
  `movedTo`, and pass with it.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: "No issues
  found". `bunx --no-install fallow audit --base origin/main`: "No issues in
  4 changed files".
- Not run: quitting and reopening the desktop app itself (this check ran in
  a session of that app), macOS, Windows, and the full suite (CI runs it).

## A Setup session goes on as a shell after setup ends (issue 885)

Run on 2026-12-14, Linux x64. The full suite was not run.

- `bun run test` on the 28 test files that cover the change passed, and so
  did `bun run typecheck`, `bun run check:fallow:quick`, and `bunx
  --no-install fallow audit --base origin/main`.
- tests/worktree-setup-session.test.ts (real pseudo terminals and a stand-in
  Timber): once setup exits with 3, the same session is a shell named Setup
  in the worktree's folder, with setup's output and then "Setup exited with
  code 3. This is now a shell in ..." above; `pwd` typed there answers the
  worktree's folder; the shell exiting later stays exited with no second
  shell and keeps `endedSetup`; setup closed while it runs is gone with no
  shell. With the installed Timber, a passing and a failing `post_create`
  keep exit codes 0 and 1 in `endedSetup`.
- tests/terminals.test.ts: setup's shell counts as a running terminal saved
  with no name, so a restart brings it back as a Terminal; resolving a
  paused rebase still ends and stays; when the shell cannot start, setup
  ends as before.
- tests/setup-wait.test.ts (store over the mock engine): with
  `wait_for_setup`, the agent starts after setup exits 0 and is held back
  after exit 1, whose shell keeps a crashed mark; repositories are read again
  once when setup goes on as a shell, not on a later rename of that shell;
  setup that went on as a shell before the answer of its start arrived stays
  a shell, and the waiting agent still starts (this test fails without the
  fix in `keepOpened`).
- tests/mock-terminals.test.ts, tests/phone-action-plan.test.ts,
  tests/agent-status.test.tsx, tests/terminal-format.test.ts, and
  tests/status-alerts.test.ts: the mock engine acts it out the same way, the
  phone's wait hears `endedSetup`, and a failed setup's shell shows a crashed
  mark, "Crashed. Exited with code 1", and one "Setup crashed" alert, while
  a successful one shows none.
- Not tried in the desktop window or `bun run dev:web` by hand.

## Phone: a seen notification clears on every device (issue 827)

Run on 2026-12-13, Linux x64 (Fedora 44):

- `bun run test` of 17 files (status-alerts, status-hooks, watched-attention,
  phone-push, phone-pairing, phone-bridge, phone-protocol,
  phone-socket-engine, phone-demo-engine, phone-push-state,
  phone-push-notice, phone-sw-build, phone-handlers, phone-mock,
  alert-actions, desktop-notices, and phone-terminal-browser, which runs in
  headless Chrome): 351 pass, 0 fail. `bun run typecheck`, `bun run
  typecheck:desktop` (which covers `src/bun/index.ts`), `bun run
  check:fallow:quick`, and `bunx --no-install fallow audit --base
  origin/main` passed. The full suite was not run.
- The tests fail when the code is broken on purpose: clears sent to phones
  that did not declare them or were not sent the alert, a clear that does not
  wait for its alert, a seen session that is not kept as seen, any window
  report counted as opening a session, the worker or the page closing every
  session's notification, and the bridge dropping `seeTerminal`.
- The built `sw.js` in headless Chrome 157, by a script that is not in the
  repository: push events fired inside the worker showed five sessions'
  notifications, and each clear closed only its own session's. A clear for an
  unknown session closed none. DevTools' own push delivery dropped every push
  after the third, plain alerts included, so the events were fired directly.
- After the rebase onto issues 825 and 826, on 2026-12-14: a Done
  notification and a bell not seen yet stay on a phone that opens Timber, and
  seeing the session takes back its bell too. `bun run test` of 15 files:
  372 pass, 0 fail. Both typechecks and `bun run check:fallow:quick` passed.
  The wiring of the bell in `src/bun/index.ts` was typechecked only.

Not tried on a real phone, so which phones can take back a shown notification
is not confirmed. No push went through Google's or Apple's service. To try,
with "Notify this phone" on and Timber closed on the phone:

1. Let a session need you, so the phone shows its notification, and a second
   session too.
2. Open the first on the desktop. An Android phone in Chrome should drop that
   notification only. An iPhone should keep it.
3. Open Timber on the iPhone. The first session's notification should go, and
   the second's should stay.
4. On Android, repeat steps 1 and 2 about ten times with one session only.
   Each clear then leaves no Timber notification, which Chrome counts as a push
   that showed nothing. Note whether Chrome shows a notification of its own.
5. Answer the second session on the desktop. Its notification should go the
   same way.

## Phone: every text field is 16px, so iPhone should not zoom the page (issue 859)

- tests/phone-field-size-browser.test.ts (the demo, headless Chrome at a
  phone's size): on Welcome, New worktree in both modes, the Files tab,
  Commit, the pull request sheet, the Terminal screen, its box to copy by
  hand, and Settings, every `input` (except checkbox, radio,
  and range), `textarea`, `select`, and `[contenteditable]` found in the
  document has a computed font size of 16px or more, and the expected
  fields (`pairing-link`, New worktree's `name`, `tracker`, and
  `branch-filter`, the file search, `commit-message`, `pr-title`, `pr-body`,
  `terminal-field`, xterm's `xterm-helper-textarea`, the copy box, and
  `dictation-seconds`) were among them. A bare `<textarea>`, `<select>`, and
  `<input>` appended to the page are 16px, and the viewport meta has no `maximum-scale` or
  `user-scalable`, so pinch zoom stays on. One more test, with no browser,
  reads src/phone for every text field and fails when one is not among the
  fields the tests above open, so a field on a new screen needs its own test.
  It does not read the desktop's components the phone draws (`name` and
  `tracker`), which are named in the test by hand.
- Before the stylesheet change the test failed for the right reason: the
  fields under 16px were `pairing-link` 13px, `worktree-name` 13px,
  `commit-message` 14px, `pr-title` 14px, `pr-body` 14px, and
  `xterm-helper-textarea` 13.3333px; a bare textarea, select, and input were
  13.3333px, 13.3333px, and 15px. `terminal-field`, `dictation-seconds`, the
  viewport check, and the screens' presence checks already passed.
- `src/phone/styles.css`: `input, textarea, select` take `font: inherit;
  color: inherit; font-size: 16px`; the 13px in `.field input`, the 14px in
  `.commit-message` and `.sheet-input`, and the repeated 16px in `.input-row
  input` and `.dictation-box` are gone; `.commit-message` is 106px high, not
  88px, so four lines still fit. Checkbox and range inputs have no `em`-based
  size in the stylesheet, and the existing checks of the commit rows' 18px box
  still pass.
- After the rebase onto main at 53951cc7: `bun run test
  tests/phone-field-size-browser.test.ts tests/phone-commit-browser.test.ts
  tests/phone-screens-browser.test.ts tests/phone-actions-browser.test.ts
  tests/phone-files-browser.test.ts
  tests/phone-new-worktree-sources-browser.test.ts
  tests/phone-terminal-select-browser.test.ts
  tests/phone-sideways-browser.test.ts tests/phone-appearance.test.ts`: 85
  pass, 0 fail, on Linux (Fedora 44), with headless Chrome. `bun run typecheck`
  and `bun run check:fallow:quick` passed. `bunx
  --no-install fallow audit --base origin/main` found no introduced issues in
  6 changed files, with advisory styling notes main already has. The full suite was not run.
- Not run: a real iPhone, in Safari and in the home-screen app. Headless
  Chrome does not reproduce the zoom, so the test checks the font size that
  causes it, not the zoom itself.
