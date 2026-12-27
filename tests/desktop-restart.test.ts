import { afterEach, describe, expect, test } from "bun:test";
import { processesOf } from "../scripts/test";
import { type Sandbox, createRepository, createSandbox, desktopLauncher, isRunning, launchApp, openShell, outputOf, removeSandbox, sessionHosts, shellsIn, tty } from "./support/desktop-app";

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

describe.skipIf(desktopLauncher === null)("the desktop app", () => {
	test("opens a terminal in a real repository, and has it back after a quit and a second launch", async () => {
		const launcher = desktopLauncher!;
		sandbox = createSandbox();
		const repository = createRepository(sandbox, { preferences: { keepSessions: false } });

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

	test("keeps a shell running through a quit in a new install, and has the same one back on the next launch", async () => {
		const launcher = desktopLauncher!;
		sandbox = createSandbox();
		// No preference saved: keeping sessions is on in a new install (issue 1223).
		const repository = createRepository(sandbox);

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
