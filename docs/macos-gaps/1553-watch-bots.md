# Watch bots (issue 1553)

- **Try:** a watch bot with a job every minute, connected to Slack: it runs, posts once, and stops when the bot is turned off or the app quits. Put the Mac to sleep past a job's time: it runs once on waking.
- **Start at:** `src/bun/watch-runner.ts`, `src/shared/watch-schedule.ts`
