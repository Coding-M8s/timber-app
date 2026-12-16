# The stylesheet in layers, first areas out (issue 931)

Run on Linux x64 with Bun 1.4.5 and headless Chrome, against the mock engine:

- `bun run test` on tests/screens-desktop-browser.test.ts,
  screens-settings-browser.test.ts, screens-phone-browser.test.ts,
  plan-limits-resets-browser.test.ts, bots-browser.test.ts,
  diff-search-browser.test.ts, line-blame-browser.test.ts,
  focus-return-browser.test.ts, text-editor-keyboard-browser.test.ts, and
  diff-colors-browser.test.ts: all passed, and no kept screenshot changed.
- Before `components/diff-words.css`, with the changed-word rule still in
  the components layer, diff-colors-browser.test.ts failed: a changed word
  showed in its code color (`rgb(138, 97, 0)`), not the text color, because
  the code color's class is on the page outside the layers.
- `bun run test` on tests/desktop-stylesheets.test.ts, button-look.test.ts,
  focus-rings.test.ts, sidebar-look.test.ts, theme.test.ts,
  timber-settings-format.test.ts, worktree-tags.test.ts,
  app-identity.test.tsx, changes-tab.test.tsx, sessions.test.tsx, and
  endless-animations.test.ts: all passed.
- Order check, a one-off script: the rules of `styles.css` with its imports
  inlined, compared with the old `status-colors.css`, `styles.css`, and
  `review-chip.css` in turn. The same 2019 rules, and the same order apart
  from the tokens and resets (now in their own place and layer), the
  CodeMirror block and the changed-word rule (now outside the layers), and
  the review chip's rules, which no other rule ties with.
- `vite build`: the built stylesheet has xterm.js's rules outside the
  layers, then the `reset` block, then one `components` block with the
  imported files in order and the rest after them, then the CodeMirror
  rules outside the layers (built before the changed-word rule moved out).
- Mutation check: dropping the last `}` of `components/codemirror.css` fails
  tests/desktop-stylesheets.test.ts.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: passed, the audit
  with advisory styling warnings on the moved CodeMirror rules (CodeMirror's
  own class names, which fallow does not see used).
- Not tried: the desktop app, macOS, Windows, and the full suite.
