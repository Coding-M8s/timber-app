# Watch bots (issue 1553)

- **Try:** a watch bot with a job every minute, connected to Slack. Its command should run in the primary checkout, its findings should post once, and turning the bot off during a long command should end the command and what it started. Try `run` naming `bun`, `node`, and a `.cmd` program such as `bunx` or `npx`, which start differently on Windows. Then an `agent: true` job.
- **Start at:** `src/bun/watch-runner.ts`, `src/bun/run-agent.ts`
- **Tests that skip Windows:** `tests/watch-runner.test.ts`, `tests/bots-browser.test.ts`
