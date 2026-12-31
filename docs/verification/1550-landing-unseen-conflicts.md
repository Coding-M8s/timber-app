# Landing: conflicts the merge has never seen (issue 1550)

Run on Linux x64 (Fedora 44) with Bun 1.4.5 and Git 2.56.1.

The goal of the issue, 90% right on held-out conflicts, is not shown here. The
held-out score is run by someone else and is not in this record. What is here:
a practice set from other projects, the rules it led to, and the scores on it,
which are far below 90%, with the reasons.

## The practice set

`bun scripts/practice-landing.ts mine <name> <url>` clones a project bare into
`~/.cache/timber-landing-practice/repos`, and makes a case of each merge commit
with two parents, one merge base, and a conflict under Git's line rules: both
parents, their base, and what the merge commit holds. It reads Git objects only
(`git clone --bare`, `rev-list`, `merge-base`, `merge-tree`, `cat-file`), and
never checks a tree out, installs, or runs anything of the project.

A merge commit is left out, by rules that never run the merge under test:

- the landed text has words neither side has, in a conflicted file;
- the merge commit also changed lines outside the conflict, or other files;
- a conflicted file is generated (lock files, snapshots, `dist`, minified),
  not text, or over 400,000 bytes;
- more than one merge base, or no common history.

Mined, up to 150 cases each, newest first: apollo-client (115 cases),
excalidraw (2), ionic-framework (62), jupyterlab (93), matrix-react-sdk (150),
mobx (28), nest (78), pixijs (76), TanStack query (7), react-router (72),
redux-toolkit (29), storybook (150), typeorm (46), vuejs core (8). 916 cases.
Left out: 27,063 merges without a conflict, 517 generated file in conflict, 308
lines changed outside the conflict, 301 more than one merge base, 280 other
files changed, 81 words neither side has, 36 no common history, 24 too large,
14 not text, 1 same as another.

A third is kept aside: the cases whose `sha256("practice " + id)` leaves 0 when
divided by 3, which is 282 of the 916. `score --part aside` prints one line of
totals and writes nothing else, and no case of that part was opened. The other
634 are the learning part.

## Scores

The scorer is the replay's (`scoreCase`): "right" is byte for byte what landed,
or the same but for order and formatting as its comparison reads them.
"Different" is every other merged result. No typecheck or test of the other
projects was run, so "the same but for order" was not checked by running code.

Before is the merge at origin/main (76c1983d), after is this change.

| Set | Cases | Exact | Same but for order | Right | Different | Refused |
| --- | --- | --- | --- | --- | --- | --- |
| Kept aside, before | 282 | 67 | 16 | 83 (29.4%) | 18 | 181 |
| Kept aside, after | 282 | 78 | 19 | 97 (34.4%) | 24 | 161 |
| Kept aside, plain Git | 282 | 0 | 0 | 0 | 0 | 282 |
| Learning part, before | 634 | 122 | 32 | 154 (24.3%) | 44 | 436 |
| Learning part, after | 634 | 140 | 33 | 173 (27.3%) | 59 | 402 |
| Open conflicts of this repository, before | 343 | 265 | 33 | 298 (86.9%) | 25 | 20 |
| Open conflicts of this repository, after | 343 | 265 | 33 | 298 (86.9%) | 25 | 20 |

The change moved no open conflict of this repository: the same cases are
exact, different, and refused before and after. What it adds is on kinds of
code this repository's history does not have.

Plain Git refuses every case, since a case is a merge Git's line rules cannot
do. "Resolve with AI" was not run on these cases.

Commands, each printing the line of totals above:

- `bun scripts/practice-landing.ts score ~/.cache/timber-landing-practice/sets/* --part aside`
- the same with `--merge <a copy of origin/main's src>/shared/structural-merge.ts`
- the same with `--merge scripts/replay-landing/git-merge.ts`
- the three again with `--part learn`
- `bun scripts/practice-landing.ts score ~/.cache/timber-landing-open --part all`

### Why the practice score is low

Most of these conflicts are true disagreements, which a person settled by
choosing: both sides changed one line, or one side removed what the other
changed. The merge has no way to choose and refuses. The reasons of the files
refused in the learning part, after:

| Files | Reason |
| --- | --- |
| 160 | Both sides changed one line or entry differently |
| 121 | One side removed or renamed what the other changed (statements 82, Markdown blocks 13, the rest members, keys, properties, children) |
| 73 | One side deleted the file, which the other changed |
| 63 | A kind of file that is not merged by structure (`.mdx`, `.yml`, `.scss`, `.sh`, no ending) |
| 50 | Both sides added the file with different content |
| 39 | The second check: would lose, add, double, or reorder a word |
| 23 | Both sides added one name with different content |
| 22 | A side does not parse |
| 18 | One side removed what the other replaced |

The cases among these where the landing kept both sides whole, which a better
rule could merge, are few. Seen in the learning part and not done:

- Changelog bullets both sides added or reworded under one heading.
- A function one side changed inside while the other changed its signature.
- A list a project keeps sorted, where the place of a new entry is known.
- Files of plain lines (`.gitignore`, `AUTHORS`), `.yml`, `.scss`, `.mdx`.
- JSON with comments (`tsconfig.json`), `import x = require()`, a class index
  signature, a bare class property without a type.

### The different results

All 108 different files of the 59 different cases in the learning part were
read against base, ours, theirs, and what landed. One was a wrong merge of this
merge's own making, now refused: a file both sides added, where one side's
file had `<<<<<<<` marks of an earlier merge committed in it, and "holds all of
the other" took it. In none of the others did the merge join two changes into
something neither side wrote. They are:

- landings where the person took one side's version of a file or function and
  dropped a change of the other side that Git's line rules merge cleanly
  (most of them);
- entries of an array, an enum, or a list of exports that both added at one
  place, landed in the other order;
- blank lines and comments placed differently.

The different results rose from 44 to 59 because 34 more cases merge, and some
of those landed with one side's change dropped. The 24 of the part kept aside
were not read, by its rule.

### The different results among this repository's open conflicts

26 files in 25 cases, the same before and after. None changes what code does.

Differs only in where a Markdown block stands, 12 files, all
`docs/verification.md`, both sides having appended sections at its end:
main-6d147e3c3-124d2b418, main-8b7195605-e11d48adc, main-ec935da66-318bbb2d7,
main-ee7c1aef8-e72302d70, pull-466-577ffd2a7-12428ea2f,
pull-540-4630a7aa9-19a260e88, pull-572-0fad1d233-01ca03b7a,
pull-618-eb5f0db01-fef9cb094, pull-618-fef9cb094-fffc02640,
pull-620-694c4c169-956693393, pull-620-7172db984-ffdf15045,
pull-620-7bb1e6f03-d77fe14d5.

A person wrote words into a Markdown record while landing, 7 files:

| Case | File | What landed that no side has |
| --- | --- | --- |
| pull-542-cdfcdff25-2d260c395 | docs/verification.md | A heading in place of the "Run for" line |
| pull-643-e4b2d607c-5555b3c0c | docs/verification.md | A longer list of test files and new counts |
| pull-646-11bb20317-2f2a25362 | docs/verification.md | "and the same again after rebasing onto issue 629" |
| pull-646-af3c62378-ea3d91b65 | docs/verification.md | "After rebasing onto issue 600, ..." |
| pull-647-72c157729-3fe21c42c | docs/verification.md | Five lines of one side were dropped |
| pull-68-2d30e38e8-f5dfd8a15 | docs/architecture.md | "and 1097 with 1 skipped after rebasing onto the issue 53 change" |
| pull-699-510effcfb-93024e4bd | docs/verification.md | A heading |

Code that differs only in the order of two additions at one place, 7 files:

| Case | File | What stands in another order |
| --- | --- | --- |
| main-030066ca4-417b8ab43 | src/mainview/components/ChopsPanel.tsx | Two imports |
| main-38b8eedd4-58154f2fa | src/mainview/store/store.ts | Two groups of `const` declarations that do not use each other |
| main-edd36f547-18bbdda35 | src/mainview/store/store.ts | Members of an interface |
| main-84298304e-c1fea43de | tests/status-hooks.test.ts | Two tests in one `describe` |
| pull-1148-641933dc3-880c8b5fc | tests/phone-terminal-browser.test.ts | Properties on one line of an object |
| pull-873-896e14d51-8d121935e | src/shared/phone/methods.ts | Names in one import |
| pull-873-896e14d51-8d121935e | tests/phone-protocol.test.ts | Lines of a list kept sorted |

The replay's comparison calls these different, not "the same but for order",
because it compares those places in order. They were not run through the
typecheck and tests here.

The 20 refused cases have 22 refused files: 4 where the replay's theirs does
not parse and 4 where a name is not in scope (the replay builds theirs from a
later commit than the pair's, so these are of the replay's making), 8 where
two statements were added at one place and the order may matter (two bare
calls, two guards, an `await`), 3 where one side removed or renamed what the
other changed or added beside, 2 where both replaced or added one thing
differently, and 1 that would leave an element alone as a statement.

## A finding left for a person: Markdown blocks both add at the end

Where both sides appended blocks at the end of one Markdown file, 89 of 89
landings among the open conflicts put ours' blocks before theirs', never the
reverse. A rule for it ("when both sides only append to the end of a Markdown
file, keep ours' then theirs'") was written and taken out again: the merge's
second check and the random edit pairs treat the order of two additions at one
place as free, and the rule fails them in Markdown subsections unless they are
changed, which this issue may not do. With the rule, 8 open cases would become
exact. Without it they stay in the table above as different, counted as not
right, under "differs only in where a Markdown block stands".

## What changed in the merge

- JavaScript files are merged by structure, read without types.
- The parser's gaps now also cover: a decorated class that is exported, a
  tuple member that may be missing, the type of what `catch` takes, the type
  parameters of an async arrow and of a call signature, `(a as T) = b`, a
  module declared by its path, `export type *`, `class implements` without a
  name, and `import ... with { ... }`. In the 485 learning cases of the 11
  projects mined first, files refused because a side does not parse fell from
  77 to 19, and files of a kind not merged by structure from 101 to 44.
- Changes to different parts of one `declare global` block are merged.
- The second check lets a sign (no letter or digit) stand as often as each
  side's own change allows, where both sides took out the same text. A name, a
  number, or a text keeps the old bound: with the wider bound for all words,
  the random edit pairs found 8 wrong merges in 5 shapes, and 0 with it for
  signs only.
- A file both added, where the larger one has the marks of an open merge, is
  refused.

Each has cases it must still refuse in `tests/structural-merge.test.ts`
("what other projects taught"), `tests/structural-merge-outline.test.ts`,
`tests/structural-merge-check.test.ts`, and `tests/structural-merge-count.test.ts`.

## Checks

- `bun run test tests/structural-merge.test.ts tests/structural-merge-check.test.ts
  tests/structural-merge-count.test.ts tests/structural-merge-outline.test.ts
  tests/structural-merge-trouble.test.ts tests/structural-merge-html.test.ts
  tests/structural-merge-lines.test.ts tests/merge-by-structure.test.ts
  tests/practice-landing.test.ts tests/replay-landing-cases.test.ts
  tests/replay-landing-score.test.ts tests/landing-merge.test.ts
  tests/land-script.test.ts`: 430 pass, 0 fail.
- The random edit pairs on the final code, in four runs so that none passes
  2 GB: `MERGE_SEEDS=2000 bun test --timeout 600000
  tests/structural-merge-properties.test.ts -t <shapes>` with the shapes
  `"object|interface|union|array on"`, `"CSS|nested|calls"`,
  `"describes|functions with|documented|HTML"`, and `"Markdown"`: all 21
  shapes, 2,000 pairs each, 0 wrong. The fewest merged is HTML head (881 of
  2,000), the most is describes with test bodies (1,663).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  19 changed files.
- `bun run check:audit`, as the pre-push hook runs it: first refused the push,
  with `main`, `writeDetails`, and `scoreFolders` of
  scripts/practice-landing.ts untested. After
  `tests/practice-landing.test.ts` came to run `mine` and `score` whole on a
  small real repository: no issues in 19 changed files.
- Tried and taken out: the wider count for every word (8 wrong in the random
  edit pairs: object properties 1, no trailing comma 1, interface with CRLF 1,
  HTML head 4, documented functions 1); a gap for function overloads (they
  parse without one, and it broke interface methods); the Markdown rule above.

## Later: three facts from the orchestrator

### An order that was said to matter (main-96a3f39d7-77ab990a9)

The merge of `src/bun/session-host-core.ts` differed from what landed in one
thing: theirs changed the import of `../shared/handoff` from a type import to
one with a value, the merge took that as an import taken out and one put in,
and stood it behind the two imports ours added after it. Nothing else
differed (4 lines of `diff`).

- Checked in a checkout of the landed commit with the merged file written
  over it, as the replay does: typecheck passed, and all 8 covering test
  files passed, `tests/phone-direct-typing-browser.test.ts` among them. The
  failure was not seen here.
- The three modules whose order differed load nothing in common and nothing
  that loads them back (`handoff` loads `timber-record` and `workflows`;
  `program-status` nothing; `status-tracker` loads `program-status`,
  `status-hooks`, `agent-registry`, `task-lines`). No reason was found why
  their order could matter.
- So the failure reads as a browser test that fails now and then on a busy
  computer: twice with the merged file, then once passing on the landed
  commit. The checker blamed the merge on that. It now runs the test once
  more with the merged files after the landed commit passed it, and blames
  only what fails again.
- The order was still not what a person would write, and there is a general
  rule for it, now in the merge: where one side put entries in place of ones
  it took out, and the other side kept those and added in front of or behind
  them, the first side's new entries stand where it took out. With it the
  case is byte for byte what landed. Close cases in
  `tests/structural-merge.test.ts`: an addition amid two entries taken out
  keeps "ours first", and where each side took an entry out it is refused as
  before.
- The scorer's "the same but for order" was read and left as it is: it
  already holds in place a statement that runs something when read, an import
  made for what it does, and two entries of which one sets what the other
  uses.

With the rule, on the 343 open conflicts: 275 exact (was 265), 25 the same
but for order (was 33), 23 different (was 25), 20 refused. Two that were
different are exact now (main-030066ca4-417b8ab43, main-84298304e-c1fea43de);
8 that were the same but for order are exact. Nothing became different. On
the practice set the totals stay: kept aside 79 exact and 18 the same but for
order (97 right, 24 different, 161 refused), learning part 140, 33, 59, 402.
One file of the learning part, already in a different case, went from exact
to different: nest pull-0-5f2fd92a6-a185e6328
`packages/core/router/router-explorer.ts`, where theirs added two imports in
front of two that ours replaced by one, and the landing stood ours' first.
Only the order of imports differs.

Random edit pairs again with the rule: 21 shapes, 2,000 each, 0 wrong.

### "The checks could not run"

The five cases were run here through `checkCase` with the real checkout, a
clone of this repository, every step printed. None threw:

| Case | Result here |
| --- | --- |
| pull-320-6883e3dd2-eeafb0bf5 | right: typecheck and 5 test files passed |
| pull-772-7f87ab841-14591258c | right: typecheck and 5 test files passed |
| pull-1044-cf3fabd4e-16f4de270 | right: typecheck and 10 test files passed |
| pull-934-7d2df66ed-ec2b3d871 | every file exact with this merge; typecheck passed, no test covers the change |
| pull-320-9ef47a82c-445d745dd | every file exact with this merge; typecheck passed, no test covers the change |

The cause was not found, since it does not happen in this checkout. By hand
in the checkout of pull-934's commit, the choice of tests ended with 0 for a
new source file, a new test file, a removed file, a broken `package.json`,
and a syntax error. What can throw is: a Git step or a setup step of `load`,
which already says why in its error, and the choice of tests ending with
anything but 0, which said only "The choice of tests failed". Changed:

- `checkCase` writes the first line of what was thrown into the evidence:
  "the checks could not run: ...".
- A failed choice of tests says whether it ran out of time or with which
  code it ended, and the last line it printed.

The next run with `--check` will name the cause.

### Refusals of the replay's own making

Of the 22 refused files among the 343 open cases here, 4 are "theirs does not
parse" and 4 use a name that is not in scope: the replay's "B without A" is
not code a person wrote. The 4 that do not parse are already left out by the
replay's rule from pull request #1539 (`unreadable`, checked here on the 4:
it answers for each); the folder of open cases used here was built before
it. The 4 scope cases stay in, as the orchestrator decided:
main-65acd0148-e790d0b2d, main-ba48a9ba7-fd4b2d2cc, main-db2936d11-c4232195f,
main-e45ce880f-46bfbd0f9. Nothing in the builder was changed.

Checks after these changes: `bun run test tests/structural-merge.test.ts
tests/structural-merge-check.test.ts tests/structural-merge-count.test.ts
tests/structural-merge-outline.test.ts tests/structural-merge-trouble.test.ts
tests/structural-merge-html.test.ts tests/structural-merge-lines.test.ts
tests/merge-by-structure.test.ts tests/practice-landing.test.ts
tests/replay-landing-cases.test.ts tests/replay-landing-score.test.ts
tests/replay-landing-check.test.ts tests/landing-merge.test.ts
tests/land-script.test.ts`: 449 pass, 0 fail. `bun run typecheck`: no errors.
`bun run check:fallow:quick`: no issues. `bun run check:audit`: first named
`runAt` as too complex; with the order moved into `orderOf`, no issues in 23
changed files. After that move, three shapes of the random edit pairs were
run again at 2,000 (object properties, describes with test bodies, Markdown
subsections): 0 wrong.

## Not tried

- The held-out score. It is not run here.
- "Resolve with AI" on the same conflicts.
- The typecheck and tests of the other projects on a merged result: their code
  is never installed or run.
- The full suite, a desktop build, other operating systems.
- The Markdown rule above, and the refusals listed as not done.
