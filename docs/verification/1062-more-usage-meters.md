# Usage meters for OpenCode, GitHub Copilot CLI, Qwen Code, Amp, and Pi (issue 1062)

Run on Linux x86_64 (kernel 7.2.15) with Bun 1.4.5 on 2026-12-20.

## What each agent offers

Only OpenCode was installed. GitHub Copilot CLI, Qwen Code, Amp, and Pi were
not, and were not installed for this issue: their meters were settled from
their vendors' documentation, and issue 1069 runs each client.

- `opencode --version`: `opencode v2.4.1`.
- `opencode --help`: lists `stats` ("Show shareable usage statistics") and
  no command for plan limits or quota.
- `opencode stats --help`: flags `--days`, `--year`, `--all`, `--project`,
  `--models`, `--tools`, `--cost`, `--full`, `--limit`, `--json`, all about
  statistics kept on this computer. Not a plan's limits. `opencode stats`
  itself was not run.
- OpenCode Go's usage endpoint, from https://opencode.ai/docs/go/ (read on
  2026-12-20): `GET https://opencode.ai/inference/go/v1/usage` with
  `Authorization: Bearer <key>`, a personal API key from the OpenCode
  Console. The documented 200 answer and 403 `EntitlementError` answer are
  the fixtures `tests/fixtures/agent-usage/opencode-go-usage.json` and
  `opencode-go-entitlement-error.json`, as given.
- `curl -s -o /dev/null -w "%{http_code}\n" https://opencode.ai/inference/go/v1/usage`
  with no key: `401`. Its body:
  `{"type":"error","error":{"type":"AuthError","message":"Unauthorized"}}`.
  `curl -s -i -H "Authorization: Bearer not-a-key" <same URL>`: `HTTP/2 401`
  with the same body.
  No redirect.
- Not run: the endpoint with a real OpenCode Go key, since none was at hand.
  The 200 and 403 shapes are the documentation's.
- GitHub Copilot CLI: `/usr/bin/copilot` here is VS Code's shim, which
  answered "GitHub Copilot CLI was not found". From
  https://docs.github.com/en/rest/billing/usage, the user report
  `GET /users/{username}/settings/billing/premium_request/usage` has usage
  quantities and amounts, no allowance. GitHub's Copilot billing pages show
  usage on GitHub.com and, in the CLI, only a warning near the limit. No
  meter.
- Qwen Code: its README and news of 2026-04 say the free Qwen OAuth tier was
  discontinued on 2026-04-15. No meter.
- Amp: https://ampcode.com/docs/pricing says `amp usage` shows the credit
  balance. Its output is not documented, and Amp was not run. No meter yet.
- Pi: its `docs/providers.md` lists API keys and sign-in to other vendors'
  plans (ChatGPT, Claude, GitHub Copilot, and others), and no plan of its
  own. No meter.

## Settings

OpenCode's key gets its field in Settings, Agents (the same
`AgentUsageKeyField` Cursor's uses, in the first OpenCode card) and its
label in the Settings search, which now lists every keyed agent's label from
the registry. It gets no `PREFERENCE_PARTS` entry: the key is not a
preference. It is kept by the main process in `agent-keys.json`
(`src/bun/agent-keys.ts`) and never sent to the window, as Cursor's is, and
Cursor's has no such entry either. The one preference involved, the row's
"Show plan limits" (`AgentSetting.planLimits`), already exists.

## Checks

- `bun run test tests/agent-usage-key.test.ts tests/agent-usage-parse.test.ts tests/agent-usage-reader.test.ts tests/no-agent-credentials.test.ts tests/plan-limits.test.tsx tests/settings-search-browser.test.ts tests/settings-search-format.test.ts tests/settings-search-view.test.tsx tests/workflows-panel.test.tsx tests/agents.test.tsx tests/mock.test.ts`:
  226 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no dead code.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 24 changed files.
- Not tried: the full suite, macOS, Windows, the desktop build, an OpenCode
  Go key against the real endpoint.
