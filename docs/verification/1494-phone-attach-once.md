# Attaching a photo or file asks only once (issue 1494)

## Machine

Linux x86_64, Bun 1.4.5, Git 2.43.0. The browser tests ran in headless Chrome
with an iPhone's user agent; the Android cases override it.

## Commands

```
bun run test tests/phone-attachment-screens.test.tsx tests/phone-attachments-browser.test.ts tests/phone-direct-screens.test.tsx tests/phone-direct-typing-browser.test.ts tests/phone-terminal-input-browser.test.ts
```

75 pass, 0 fail.

With `DirectKeys.tsx` still opening the sheet, the new iPhone test in
`tests/phone-attachments-browser.test.ts` failed (7 pass, 1 fail).

```
bun run typecheck
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
bun run check:build
```

All passed. The fallow audit found no issues in 12 changed files, and
`check:build` exited 0 with no Vite warning.

## Not tried

- A real iPhone, in Safari or in the home-screen app. The user dropped this
  check from the issue. So it is not confirmed that Apple's menu offers Photo
  Library, Take Photo, and Choose Files once each, that closing it fires
  `cancel`, or whether it hands over a HEIC or a JPEG.
- WebKit. The phone page's tests open in Chrome also under
  `bun run test:webkit` (`tests/support/browser.ts`).
- A real Android phone.
- The full suite, left to CI.
