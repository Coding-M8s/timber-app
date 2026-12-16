import { afterEach, describe, expect, test } from "bun:test";
import type { ControlSession, ControlState } from "../src/bun/test-control";
import { type Sandbox, createRepository, createSandbox, desktopLauncher, launchApp, removeSandbox } from "./support/desktop-app";

/*
 * The built app, started, quit, and started again (issue 926). Bugs #884,
 * #903, #761, and #659 were all on this path and were found in the installed
 * app. Runs only with a development build: `bun run test:desktop` builds one
 * and runs this file under xvfb-run (docs/architecture.md, "The desktop test").
 */

let sandbox: Sandbox | null = null;

afterEach(() => {
	if (sandbox !== null) removeSandbox(sandbox);
	sandbox = null;
});

const shellsIn = (state: ControlState, path: string): ControlSession[] =>
	state.sessions.filter(session => session.kind === "terminal" && session.path === path && session.running);

describe.skipIf(desktopLauncher === null)("the desktop app", () => {
	test("opens a terminal in a real repository, and has it back after a quit and a second launch", async () => {
		const launcher = desktopLauncher!;
		sandbox = createSandbox();
		const repository = createRepository(sandbox);

		// First launch: the page loads, and the repository shows in the sidebar.
		const first = launchApp(sandbox, launcher);
		await first.waitFor("the page and the repository's row", state => state.page.loaded && state.page.rows.length > 0, 60_000);

		// A shell opened as a person does: select the worktree, then Open terminal.
		expect(await first.page("select-first-worktree")).toBe(true);
		await first.waitFor("the worktree to be selected", state => state.page.selected !== null);
		expect(await first.page("open-terminal")).toBe(true);
		const opened = await first.waitFor("a shell in the repository", state => shellsIn(state, repository).length === 1);
		const shell = shellsIn(opened, repository)[0]!;

		// It runs in a real pseudo terminal: tty names one.
		await first.write(shell.id, "tty\r");
		await first.waitFor("tty's answer", state => /\/dev\/pts\/\d+/.test(shellsIn(state, repository)[0]?.output ?? ""));
		await first.waitFor("the shell's chip", state => state.page.chips.some(chip => chip.id === shell.id && !chip.sleeping));

		await first.quit();

		// Second launch: the session is back in its worktree, started again as a new shell, and its chip shows.
		const second = launchApp(sandbox, launcher);
		const back = await second.waitFor(
			"the shell to be back",
			state => state.page.loaded && shellsIn(state, repository).some(session => session.restored
				&& state.page.chips.some(chip => chip.id === session.id && !chip.sleeping)),
			60_000,
		);
		const again = shellsIn(back, repository).find(session => session.restored)!;
		expect(again.name).toBe(shell.name);
		await second.write(again.id, "tty\r");
		await second.waitFor("tty's answer after the restart", state => /\/dev\/pts\/\d+/.test(state.sessions.find(session => session.id === again.id)?.output ?? ""));

		await second.quit({ stopKept: true });
	}, 180_000);
});
