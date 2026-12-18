import { afterEach, describe, expect, test } from "bun:test";
import type { ControlSession, ControlState } from "../src/bun/test-control";
import { processesOf } from "../scripts/test";
import { type RunningApp, type Sandbox, createRepository, createSandbox, desktopLauncher, isRunning, launchApp, removeSandbox, sessionHosts } from "./support/desktop-app";

/*
 * The built app, started, quit, and started again (issue 926), also with its
 * sessions kept running through the quit (issue 939). Bugs #884, #903, #761,
 * and #659 were all on this path and were found in the installed app. Runs
 * only with a development build: `bun run test:desktop` builds one and runs
 * this file under xvfb-run (docs/architecture.md, "The desktop test").
 */

let sandbox: Sandbox | null = null;

afterEach(() => {
	if (sandbox !== null) removeSandbox(sandbox);
	sandbox = null;
});

const shellsIn = (state: ControlState, path: string): ControlSession[] =>
	state.sessions.filter(session => session.kind === "terminal" && session.path === path && session.running);

const tty = /\/dev\/pts\/\d+/;

/** Open a shell as a person does: wait for the repository's row, select the worktree, then Open terminal. Answers the shell once it answers `tty`. */
async function openShell(app: RunningApp, repository: string): Promise<ControlSession> {
	await app.waitFor("the page and the repository's row", state => state.page.loaded && state.page.rows.length > 0, 60_000);
	expect(await app.page("select-first-worktree")).toBe(true);
	await app.waitFor("the worktree to be selected", state => state.page.selected !== null);
	expect(await app.page("open-terminal")).toBe(true);
	const opened = await app.waitFor("a shell in the repository", state => shellsIn(state, repository).length === 1);
	const shell = shellsIn(opened, repository)[0]!;
	// It runs in a real pseudo terminal: tty names one.
	await app.write(shell.id, "tty\r");
	await app.waitFor("tty's answer", state => tty.test(shellsIn(state, repository)[0]?.output ?? ""));
	await app.waitFor("the shell's chip", state => state.page.chips.some(chip => chip.id === shell.id && !chip.sleeping));
	return shell;
}

const outputOf = (state: ControlState, id: string): string => state.sessions.find(session => session.id === id)?.output ?? "";

describe.skipIf(desktopLauncher === null)("the desktop app", () => {
	test("opens a terminal in a real repository, and has it back after a quit and a second launch", async () => {
		const launcher = desktopLauncher!;
		sandbox = createSandbox();
		const repository = createRepository(sandbox);

		// First launch: the page loads, the repository shows in the sidebar, and a shell opens in it.
		const first = launchApp(sandbox, launcher);
		const shell = await openShell(first, repository);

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
		await second.waitFor("tty's answer after the restart", state => tty.test(outputOf(state, again.id)));

		await second.quit({ stopKept: true });
	}, 180_000);

	test("keeps a shell running through a quit with Keep sessions running on, and has the same one back on the next launch", async () => {
		const launcher = desktopLauncher!;
		sandbox = createSandbox();
		const repository = createRepository(sandbox, { preferences: { keepSessions: true } });

		// First launch: the shell opens in the session host, and sets a variable and prints a marker. Each is
		// matched by what the shell prints, which its typed command line does not hold.
		const first = launchApp(sandbox, launcher);
		const shell = await openShell(first, repository);
		const key = String(Math.floor(Math.random() * 1_000_000));
		await first.write(shell.id, `KEY=${key}; echo kept-$((${key} + 1))\r`);
		const marker = `kept-${Number(key) + 1}`;
		const marked = await first.waitFor("the shell's marker", state => outputOf(state, shell.id).includes(marker));
		expect(marked.sessions.find(session => session.id === shell.id)?.kept).toBe(true);

		await first.quit();

		// The session host still runs, under the sandbox's XDG_RUNTIME_DIR, with the shell under it.
		const hosts = sessionHosts(sandbox);
		expect(hosts).toHaveLength(1);
		const host = hosts[0]!;
		expect(host.socket?.startsWith(`${sandbox.runtime}/timber-app-host-dev-`)).toBe(true);
		expect(host.descendants.length).toBeGreaterThan(0);
		const keptProcesses = [host.pid, ...host.descendants];

		// Second launch: the same session (same id) is taken over from the host, restored from the saved session, with its chip shown and its
		// earlier output there.
		const second = launchApp(sandbox, launcher);
		const back = await second.waitFor(
			"the kept shell to be back",
			state => state.page.loaded && state.sessions.some(session => session.id === shell.id && session.running && session.kept)
				&& state.page.chips.some(chip => chip.id === shell.id && !chip.sleeping),
			60_000,
		);
		const again = back.sessions.find(session => session.id === shell.id)!;
		expect(again.restored).toBe(true);
		expect(again.output).toContain(marker);
		// Still the same processes: nothing was started again.
		for (const pid of keptProcesses) expect(isRunning(pid)).toBe(true);

		// Typing into it works, and it is the same shell: tty answers, then the variable set in the first launch is still there.
		await second.write(shell.id, "tty; echo again-$KEY\r");
		const answered = new RegExp(`/dev/pts/\\d+\\r?\\nagain-${key}`);
		await second.waitFor("tty's answer and the variable after the restart", state => answered.test(outputOf(state, shell.id)));
		// The saved session was taken by the kept one, not opened a second time.
		expect(shellsIn(await second.state(), repository)).toHaveLength(1);

		// Quitting with the kept sessions stopped leaves no host and no shell of the sandbox.
		await second.quit({ stopKept: true });
		expect(processesOf(sandbox.root)).toEqual([]);
	}, 180_000);
});
