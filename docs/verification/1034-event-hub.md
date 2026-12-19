# Main-process event hub and derived phone events (issue 1034)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/event-hub.test.ts tests/pull-request-changes.test.ts tests/sidebar-state.test.ts tests/desktop-requests.test.ts tests/engine-events.test.ts tests/phone-socket-engine.test.ts tests/phone-bridge.test.ts tests/phone-live-changes-browser.test.ts tests/engine-contract/desktop.test.ts tests/engine-contract/mock.test.ts`: 253 pass, 5 skip, 0 fail (1115 expect() calls, 4.32s). The 5 skipped tests are in `tests/phone-live-changes-browser.test.ts` (no browser/real Timber in this run).
- After fixing `TS2367` in `src/bun/event-hub.ts` by widening `ENGINE_EVENTS[name].audience as EngineEventAudience`:
  - `bun run test tests/event-hub.test.ts tests/pull-request-changes.test.ts`: 8 pass, 0 fail (21 expect() calls, 36.00ms).
  - `bun run typecheck`: exit 0, no errors.
  - `bun run typecheck:desktop` (`electrobun prepare` and `tsc --noEmit -p tsconfig.desktop.json`): exit 0, no errors.
- `bun run build:phone`: exit 0, built in 630ms.
- `bun run check:fallow:quick`: exit 0, no issues found (0.74s).
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in 15 changed files (3.39s).
- Negative typecheck probe: temporarily added `probePhoneEvent: { audience: "both", open: asIs<{ ok: true }>() }` to `ENGINE_EVENTS` in `src/shared/engine-events.ts`; `tsc --noEmit` failed with `TS2741` on both `SocketEngine` (`onProbePhoneEvent` missing) and `EVENT_READERS` (`probePhoneEvent` missing) in `src/phone/socket-engine.ts`. Reverted the probe entry immediately.
- Not tried: Windows, macOS, the full test suite, running the 5 skipped browser tests in `tests/phone-live-changes-browser.test.ts`, a real paired phone, or a full desktop app build.
