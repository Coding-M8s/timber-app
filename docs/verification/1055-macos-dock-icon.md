# macOS Dock icon margin (issue 1055)

Run on macOS 26.6.2 arm64 with Bun 1.4.4, Git 2.56.0, and ImageMagick 7.1.2-39.

## Commands

- `bun run icons`: wrote `icons/`. `icons/icon.png` and `icons/icon.ico` kept
  the same SHA-256 as before the run. The phone icons under
  `src/phone/public` were rewritten with different bytes by this ImageMagick,
  so those four files were put back from the copies taken before the run.
  Only `icons/icon.iconset` changed.
- `bun run test tests/app-identity.test.tsx`: 26 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. Two complexity
  warnings, both in the test file, which the audit does not gate.
- `bun run check:audit`: exit 0, with the same two warnings.
- `bun run build`: `build/stable-macos-arm64/Timber.app`.

The first CI run failed `check:fallow`: `pngAlpha` had cognitive complexity
41 and CRAP 79.4, and `opaqueBox` had cognitive complexity 18. The audit does
not gate test files; the whole-repository health check does. The PNG reader
was split into smaller functions. After that:

- `bun run test tests/app-identity.test.tsx`: 26 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run coverage` wrote `coverage/lcov.info`. Several tests that this
  change does not touch failed in that local run, so the file is not the
  full passing coverage CI measures. Converted with
  `bun scripts/lcov-to-istanbul.ts coverage/lcov.info`.
- `bunx --no-install fallow health --coverage coverage/coverage-final.json`:
  `tests/app-identity.test.tsx` had no function above the threshold. Its
  highest CRAP score was 26.5, under the ceiling of 30. The health run
  still failed on other files whose coverage was missing because those
  local tests failed. CI measures coverage from the passing shards.

## What the pictures measure

Before the change, the 256 pixel macOS icon's shape, at alpha 250, was 254
pixels wide. Notes on this Mac, drawn at 256 pixels, was 206 pixels wide at
alpha 128 and 204 at alpha 250.

After `bun run icons`:

- `icons/icon.iconset/icon_256x256.png`: canvas 256, shape 205 at alpha 128,
  starting at 26, 26. The corner alpha is 0.
- The built `AppIcon.icns`, converted to PNG: canvas 1024, shape 821,
  starting at 103, 103.
- `icons/icon.png` stayed the Linux icon, full size.

## On this Mac

The built app was opened with `HOME` set to `/tmp/timber-1055-home`. The Dock
was restarted so it would not keep the previous icon.

In a screenshot of the Dock, Timber's icon was 36 by 35 pixels. Preview,
beside it, was 35 by 35. The light blue folder on the other side was the
same size to the eye.

Command-Tab showed Timber, Device Hub, and Finder. In a crop enlarged to
twice the screen pixels, Timber's icon was 214 pixels wide, Device Hub's was
210, and Finder's was 210.

Not tried: the original macOS 15.8.3 from the issue, Linux, Windows, and the
full suite.
