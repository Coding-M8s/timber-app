# Merge by code structure, part 1 (issue 1538)

Run on Linux x64 (Fedora 44) with Bun 1.4.5 and Git 2.56.1. The Landing
screen, part 2, is not built yet.

## After review round 1

The review found cases that merged wrongly without a refusal. Each is refused
now, whichever side is ours, and has a test:

- A `throw`, or a guard that throws, beside what the other side added. So is a
  call known to end the program, as `process.exit`. The second check refuses
  these by itself too.
- One property added as `b` and as `"b"`, `["b"]`, or `"\x62"`, and one number
  written two ways. Beyond the review, so is `b: 2` beside `get b()`.
- Two bare calls at one place, an `await` or `yield` beside something that
  acts, and two calls of one function at file level. Three tests of the
  earlier versions expected such calls to merge, and expect a refusal now.

The rule for the order of effects was chosen by its cost on the 343 open past
conflicts, by the author's own comparison:

| Rule | Exact or the same lines in another order | Refused | Different |
| --- | --- | --- | --- |
| Before the review | 317, 92.4% | 16 | 10 |
| The least the review asks | 316, 92.1% | 17 | 10 |
| Two bare effects are ordered (taken) | 314, 91.5% | 19 | 10 |
| Any two statements that act are ordered | 309, 90.1% | 24 | 10 |

- `bun run test` on `structural-merge`, `-check`, `-outline`, `-trouble`,
  `-html`, `merge-by-structure`, `landing-merge`, `landing-run`, and
  `land-script`: 359 pass, 0 fail, 9 files.
- `MERGE_SEEDS=1000 bun test tests/structural-merge-properties.test.ts`, in four
  parts by `-t`: 21 shapes, 1,000 pairs of random edits each, 0 wrong merges.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- Not run: the replay with its held-out third, which only the orchestrator
  runs. Whether it counts the 10 different cases as wrong is not known here.

## After review round 2

Two more inputs merged without a refusal. Both are refused now, whichever side
is ours, and have tests:

- Two tagged templates at one place, or one beside a call: a tagged template
  counts as a call of its tag. Beyond the review, so does `import("./one")`,
  which runs a module, and what stands in a template's placeholders counts as
  handed to the tag.
- A property written as `` [`b`] `` beside `b`. A template with a placeholder
  gives a name that is not known, and is still kept beside others.

- `bun run test` on the nine files of round 1 and `structural-merge-lines`:
  374 pass, 0 fail, 10 files.
- `MERGE_SEEDS=1000` on the property tests, in four parts: 21 shapes, 0 wrong
  merges.
- The 343 open past conflicts: each file as after round 1, so 314 right, 19
  refused, and 10 different.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.

## Third version, the refusals that were left

- `bun run test tests/merge-by-structure.test.ts tests/structural-merge*.test.ts`:
  325 pass, 0 fail, 7 files.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with 16
  complexity warnings. Coverage was not measured.
- `MERGE_SEEDS=2000 bun test tests/structural-merge-properties.test.ts`, in
  four parts by `-t`: 21 shapes of generated files, 2,000 pairs of random edits
  each, 0 wrong merges. The heads of HTML files and documented functions are
  new shapes. The first found one stylesheet that both sides add at two places
  written twice, which is refused now.
- The 343 open past conflicts, by the author's own comparison with what landed:
  267 exact, 50 the same lines in another order, 16 refused, 10 different. The
  first two are 317, 92.4%. 10 of the 16 refusals have a "theirs" that was
  rebuilt wrongly for the replay.
- Of 18 refused files read by hand, 10 merge now, 9 of them exactly as landed.
  `src/bun/index.ts` (pull 1128) has two additions in the other order. The
  other 8 stay refused.
- Time of one merge by hand, three fresh processes each. `store.ts`: 0.86 to
  0.89 seconds at a load of 12, 0.86 to 1.10 at a load of 20. Another large
  file, `tests/phone-bridge.test.ts`, took 1.14 once at that load and under 0.6
  twice. The other four took under 0.7. What is left for `store.ts` is mostly
  the parsing of the four texts.

New rules, each with tests of what must still be refused: a comment that a side
left above something new stays where it is and is written once; a list moved
into a new declaration is followed there; a renamed test that grew, and a
renamed `describe`, take the other side's change; guards that give one answer
and read no same value may stand in either order; and the tags in the `<head>`
of an HTML file merge by name, except where their order matters.

## Second version, tuned on open past conflicts

- `bun run test tests/merge-by-structure.test.ts tests/structural-merge*.test.ts`:
  266 pass, 0 fail, 6 files.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with 11
  complexity warnings. Coverage was not measured.
- `MERGE_SEEDS=2000 bun test tests/structural-merge-properties.test.ts`: 19
  shapes of generated files, 2,000 pairs of random edits each, 0 wrong merges.
- The 343 open past conflicts, compared with what landed by a script of the
  author's own, not by the replay's score:

  | Cases | First version | This version |
  | --- | --- | --- |
  | Exactly what landed | 229 | 259 |
  | The same lines in another order | 48 | 49 |
  | Refused | 57 | 25 |
  | Different | 9 | 10 |

  The first two rows are 308 of 343, 89.8%, just under the goal of 90%.
- The 10 different cases were read by hand, and none is a fault of the merge.
  In the landed file a person had added words, moved a section, or dropped
  lines, or only the order of names or the line breaks differ.
- Five refused cases have a "theirs" with lines outside the block they belong
  to, which an earlier state of this version carried along. Four more have a
  "theirs" that does not parse, which `tsc` rejects too.
- Time of one merge by hand, on a computer busy with other work (load 13),
  three runs each: `src/mainview/store/store.ts` 1.4 to 1.8 seconds,
  `docs/verification.md` 1.0 to 1.1, and four other large files under 1. With
  a load of 9 to 13 earlier, `store.ts` took 1.0 at best. The aim of 1 second
  is missed for `store.ts`.

New rules, each with a test of what must still be refused: changes to
different words of one text, statements that cannot disturb each other, a
renamed test, one side's text holding all of the other's, and an element that
one side wrapped. New refusals: a condition turned round beside a change of
what it guards, two expectations of one call, a name used where it is not in
scope, and an element standing alone as a statement.

## First version

Every case was written for the change. No past conflict had been read.

- `MERGE_SEEDS=20000 bun test tests/structural-merge-properties.test.ts`: 19
  shapes, 20,000 pairs of random edits each, 0 wrong merges. Swapping the
  sides never turned a merge into a refusal.
- One run over 3,257 files of the working tree: 3,249 are read and written
  back exactly. The other 8, all TypeScript, did not parse, so only Git's line
  rules merge them.
- One run of the line rules on 9,000 small random texts against
  `git merge-file`: no different text. In 3, Git merged and these rules found
  a conflict.

## Known limits

- An entry without a name, such as a bullet or a call, that both sides add far
  apart stands twice, as Git's own line rules leave it.
- When one side moves an entry and the other adds one beside it, the merge can
  be refused without need.
- Two additions to a union type of one member are refused.
- Items both sides add to an array are kept, ours first, also where the order
  of an array matters, such as the arguments of a command.
- Whether two statements disturb each other is judged by their own words, not
  by what the functions they call do.

Not tried: the held-out past conflicts, Windows, macOS, and the full suite.
