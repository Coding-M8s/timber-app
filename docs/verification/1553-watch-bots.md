# Watch bots (issue 1553)

Run on Linux (kernel 7.3), Bun 1.4.5, 2026-12-30, and again on 2026-12-31 after rebasing onto `main` at e3235454.

## Checks

- `bun run typecheck` and `bun run typecheck:desktop`: pass.
- `bun run test:change --quick`: 2684 pass, 0 fail, across 162 files (it leaves the rest to CI).
- `bun run test tests/watch-schedule.test.ts tests/watch.test.ts tests/watch-runner.test.ts`: pass. The runner's tests run a real command and a stand-in agent in a temporary folder, over a pretend Slack.
- `bun test tests/engine-contract/bun.test.ts tests/engine-contract/phone.test.ts tests/engine-contract/mock.test.ts tests/bots-browser.test.ts`: 376 pass. The `watch` suite gives the main process's engine a watch bot itself, since the installed Timber 0.5.10 lists none.
- `bun test tests/bots-browser.test.ts`: 12 pass, in Chromium.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings.
- `bun run check:build`: pass. The main chunk is 3,299.10 kB, under `main`'s limit of 3300 kB, so the next growth of about 1 kB trips it.

## Timber

`tests/fixtures/timber-app-bot/list-watch-bots.json` is what Timber's `main` at 971037d (0.5.10 plus watch bots) printed for `__app-bot list --with-answer-bots --with-watch-bots`. The released 0.5.10 answers `error: unknown option '--with-watch-bots'`. No released Timber has watch bots yet, so `timber-pin.json` is unchanged.

## Trial against a real Slack workspace

2026-12-31. The app built from this branch before that rebase, with Timber's `main` at 22bd1d9, its own settings folder, and a throwaway repository whose watch bot had one job every minute, posting a finding to a channel and the owner and another to the owner only. The owner ran the steps and reported that everything worked, without further detail. The steps, and what each expected:

- Connect Slack made the app, and connected with its bot token alone.
- The app's scopes were `chat:write` and `users:read`, with Socket Mode off.
- The owner got the direct message, and the post to the channel failed while the bot was not invited.
- After `/invite`, the channel got its finding, `<!channel>` arrived as plain words, and the direct message did not repeat.
- After a restart of the app, nothing was posted again.
