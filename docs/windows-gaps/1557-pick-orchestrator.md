# Picking the orchestrator (issue 1557)

Not tried on Windows. It should work: it adds window code and engine logic,
with no platform condition of its own.

- Pick a running chat, a sleeping one, and "+ New chat" from the dashboard
  card, the orchestrator tile, and the chip's arrow, with real agents. Check
  that the message is pasted and sent with Enter, and that the old chat's
  `timber crew` command is refused.
- The tests in `tests/terminals.test.ts` under "the orchestrator" and
  `tests/orchestrator-pick-browser.test.ts` skip Windows.
