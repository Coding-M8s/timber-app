import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Done, createDone } from "../src/bun/done";
import { createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { endWorktreeSessions } from "../src/bun/worktree-sessions";
import { DEFAULT_DONE_OPTIONS } from "../src/shared/timber-done";
import type { TerminalOutput } from "../src/shared/terminal";
import { until, windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, git, isolatedEnvironment, listedWorktrees, makeRepository, ready, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

/*
 * Done on a worktree with a running session, on a real repository with the
 * installed Timber and a real pseudo terminal (issue 1367). On Windows the
 * shell's current folder is the worktree, which Windows will not delete while
 * the shell runs: the removal used to stop halfway, with the folder and the
 * branch left. The sessions now end first, on every platform.
 */

const SYSTEM_ROOT = process.env.SystemRoot ?? "C:\\Windows";
const SYSTEM32 = join(SYSTEM_ROOT, "System32");

/** cmd.exe on Windows with only the system folder on the PATH, and sh elsewhere, so what the shell prints is known and no profile runs. */
function shellEnvironment(home: string): Record<string, string> {
	return windows
		? { PATH: SYSTEM32, PATHEXT: ".COM;.EXE;.BAT;.CMD", SystemRoot: SYSTEM_ROOT, ComSpec: join(SYSTEM32, "cmd.exe"), PROMPT: "$G " }
		: { PATH: "/usr/bin:/bin", HOME: home, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" };
}

/** A program that runs for minutes in the worktree, as an agent or a server would. */
const LONG_RUN = windows ? "ping -n 600 127.0.0.1" : "sleep 600";

describe.skipIf(realTimber === null)("Done on a worktree with a running session, with the installed Timber and a real terminal", () => {
	let work: string;
	let primary: string;
	let scratch: string;
	let sessions: TerminalSessions;
	let outputs: TerminalOutput[];
	let done: Done;
	let count = 0;

	beforeAll(async () => {
		work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-done-sessions-")));
		primary = join(work, "sample");
		scratch = join(work, "temporary");
		mkdirSync(scratch);
		const environment = isolatedEnvironment(work);
		makeRepository(work, "sample");
		const timber = async () => ready(realTimber!);
		const list = createRepositoryList({
			settingsFile: join(work, "config", "timber-app", "settings.json"),
			pickFolder: async () => null,
			reader: createRepositoryReader(timber, environment),
			environment: {},
			warn: () => {},
		});
		expect((await list.addFolder(primary)).outcome).toBe("added");
		outputs = [];
		sessions = createTerminalSessions({
			findRepository: path => list.find(path),
			onOutput: output => outputs.push(output),
			onChange: () => {},
			environment: shellEnvironment(join(work, "home")),
			closeMilliseconds: 1000,
		});
		done = createDone({
			timber,
			findRepository: path => list.find(path),
			previewFinders: { known: path => list.findKnown(path), fresh: path => list.findRecent(path) },
			environment,
			temporaryRoot: scratch,
			endSessions: (repository, path) => endWorktreeSessions(sessions, repository, path),
		});
	});

	afterEach(() => {
		sessions.killAll();
		expect(readdirSync(scratch)).toEqual([]);
	});

	afterAll(() => {
		rmSync(work, { recursive: true, force: true });
	});

	const printed = (id: string) => outputs.filter(output => output.id === id).map(output => output.data).join("");

	/** A new linked worktree with a shell open in it that runs `LONG_RUN`. */
	async function busyTree(name: string): Promise<{ path: string; branch: string; session: string }> {
		const branch = `feat/${name}-${++count}`;
		const path = join(work, "sample-worktrees", `${name} ${count}`);
		git(primary, "worktree", "add", "-b", branch, path);
		const opened = await sessions.open({ repository: primary, worktree: path, cols: 80, rows: 24 });
		if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
		const { id } = opened.session;
		expect(await until(() => printed(id).includes(">") || printed(id).includes("$"), 8000)).toBe(true);
		sessions.write(id, `${LONG_RUN}\r`);
		expect(await until(() => printed(id).includes(windows ? "127.0.0.1" : LONG_RUN), 8000)).toBe(true);
		return { path, branch, session: id };
	}

	test("the worktree's folder and branch are gone after Done, and its session ended first", async () => {
		const busy = await busyTree("busy");
		const bystander = await busyTree("bystander");
		const previewed = await done.preview({ repository: primary, path: busy.path, options: DEFAULT_DONE_OPTIONS });
		if (previewed.outcome !== "previewed") throw new Error(previewed.failure.diagnostic);

		expect(await done.apply({ repository: primary, path: busy.path, preview: previewed.id })).toEqual({ outcome: "removed", review: null });
		expect(existsSync(busy.path)).toBe(false);
		expect(listedWorktrees(primary)).not.toContain(busy.path);
		expect(git(primary, "branch", "--list", busy.branch).trim()).toBe("");
		// Only the removed worktree's session ended.
		expect(sessions.list().map(session => session.id)).toEqual([bystander.session]);
		expect(sessions.list()[0]?.state.kind).toBe("running");
		expect(existsSync(bystander.path)).toBe(true);
	}, 60_000);

	test("a preview that is not approved ends nothing", async () => {
		const busy = await busyTree("unapproved");
		expect(await done.apply({ repository: primary, path: busy.path, preview: "not a preview" })).toMatchObject({ outcome: "failed", ran: false });
		expect(sessions.list().map(session => [session.id, session.state.kind])).toEqual([[busy.session, "running"]]);
		expect(existsSync(busy.path)).toBe(true);
	}, 60_000);
});
