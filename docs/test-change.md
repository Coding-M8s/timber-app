# Running only the tests a change can break

```bash
bun run test:change            # pick the test files, and run them
bun run test:change --list     # pick, and say why each was picked; run nothing
```

The command compares the working tree with the commit the **test map** was
recorded at, picks test files by what the map says each one uses
([test records](test-records.md)), and runs them: new and changed tests first,
then those that run what changed, then the rest, each group quickest first.
It changes no file of the working tree and no ref: it may keep a map in the Git
folder and fetch a commit. CI still runs every test.

| Option | Meaning |
| --- | --- |
| `--list` | The choice and the reasons, with each file's usual time. |
| `--paths` | The picked files alone, one a line. |
| `--map <file>` | Use this map. `TIMBER_TEST_MAP` names one too. |
| `--fetch` | Download the newest map recorded on `main`, even if one is kept. |
| `--as-recorded --base <ref>` | Compare with `<ref>`, and take the map as describing it. For [measuring](test-choice.md), not for daily use. |

Arguments after `--` go to `bun test`.

## The map

Without `--map`, the map is `timber-test-map.json.gz` in the repository's Git
folder, which every worktree shares. When there is none, the command downloads
the newest one that the
[Record test dependencies](../.github/workflows/record.yml) workflow made on
`main`, with `gh`. Start one with `gh workflow run record.yml --ref main`, and
run `bun run test:change --fetch` to take it.

An older map only adds tests: the comparison is with the map's own commit, so
what `main` changed since counts as part of the change.

**Every test runs** when there is no map, or it cannot be read, is of another
version, or names a commit that cannot be fetched; on any system but Linux,
since records are made there; when `.bun-version` changed; and when
`package.json` changed a key other than those [below](#packages-pins-and-build-settings).

## What picks a test

When in doubt, a test is picked.

### Code

TypeScript is compared function by function, on its syntax tree, so comments,
types, and formatting are no change.

| Change | Picks |
| --- | --- |
| Inside a function, its parameters included | the tests that ran it |
| A function removed | the tests that ran it |
| A function added | nothing by itself: what calls it changed too |
| A top-level value, or what an import names | what reads it: functions, other values, and across files through imports, re-exports, and `import()` |
| Top-level code that does something when the file loads, before or after | every test that loads the file |
| An import made for what it does, moved past another | every test that loads the file |
| An import that brings in a module, for the first time, that does something when loaded | every test that loads the importing file |
| A file removed | the tests that ran any of it |
| A file added | what the changes of its importers pick |
| A file that does not parse | every test that loads it |

For each changed source file, and each page build it is in, the quickest test
that loads it runs too: a file or a page that no longer loads fails.

### Style sheets

| Change | Picks |
| --- | --- |
| A rule's declarations changed, or the rule removed or moved past another | the tests whose pages used the rule |
| Only custom properties changed | the tests that use a rule or run code that reads them |
| A new rule, selector, or condition | the tests that could show its classes: those that run code spelling them, use another rule with them, or name them. Every test with the sheet when a selector needs no class, or no source spells it |
| `@keyframes`, `@font-face`, `@import`, or another at-rule | every test with the sheet |
| A sheet that a file now imports, or imports no longer | as if every rule of it were new, or removed, for the tests that load that file |
| Sheets that now apply in another order | every test with a sheet that moved |

A class that a package makes, such as `cm-*` or `xterm*`, counts as spelled by
no source.

### Files, folders, and tests

- A new or changed test file runs.
- A test that read a changed file is picked: a support file, a fixture, a
  document, or a source read as text. A support file or script changed in
  comments and types alone picks only the tests that read many files as text.
- A file added, removed, or renamed picks the tests that looked for it or
  listed its folder.
- A page build's own files reach every test with that build.

### Packages, pins, and build settings

- `bun.lock`: the tests and builds that read a changed package.
- `package.json`: a change of `scripts`, `name`, `version`, `description`,
  `license`, `private`, or the dependency lists picks the tests that name the
  file or a changed script, and for the name, version, and description what
  reads them. Any other key runs every test.
- `timber-pin.json`, `chrome-pin.json`, `tsconfig.json`, `bunfig.toml`, the
  Vite configurations: the tests and builds that read them.

### Unknown and missing records

- A test the map does not have runs on every change.
- So does one whose record is [unknown](test-records.md#why-a-record-is-unknown),
  except when all that was missed is a window a page opened or a browser's last
  words: that one runs when the change touches a file it or its builds name.

## What it cannot see

- What a record does not hold: see [the recorder's limits](test-records.md#limits).
- A class name that is put together from parts no source spells.
- Code that runs only on Windows, macOS, or WebKit.

CI runs every test, so a miss is caught there.

## Time

A change to a function that every page runs, such as the store's or the app's
root component, picks every browser test, and they are most of the suite's
time. `--list` says how long the choice takes before you run it.
