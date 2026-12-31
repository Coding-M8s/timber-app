# Crew folders a killed run left, removed at the next launch (issue 1591)

- **State:** not tried.
- **Try:** force quit the app while sessions run, start it again, and check
  that `/tmp` no longer holds their `timber-app-crew-*` folders, while a kept
  session's folder stays.
- **Start at:** `cleanup` and `removeLeftovers` in `src/bun/crew.ts`
- **Tests that skip macOS:** none.
