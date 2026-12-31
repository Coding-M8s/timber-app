# Agents installed by npm start from their launchers (issue 1597)

- **Try:** in the built app, `npm install -g` of Claude Code, Codex, or Gemini CLI into `%APPDATA%\npm`; the agent shown as found in Settings, Agents; a session starting from it, and going back to its conversation after a restart; an editor or multiplexer installed by npm the same way.
- **Start at:** `programBehindLauncher` in `src/shared/windows-launcher.ts`, `foundOf` in `src/shared/session-launch.ts`
- **Tests that skip Windows:** none. The tests of real launchers on a ConPTY in `tests/terminals-windows.test.ts` run only on Windows.
