import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { sessionChopOf } from "../src/shared/session-chop";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openerCommand, openWebLink } from "../src/bun/open-link";
import { processTreeKillCommand, sessionMembers, sessionOfStat } from "../src/bun/process-session";
import { conversationExists, conversationOfProcess } from "../src/bun/agent-conversations";
import { readForeground } from "../src/bun/foreground";
import { FOLDER_VARIABLES, createSessionLayout, endedKey, sessionsFilePath } from "../src/bun/session-layout";
import { type SavedTyped, parseSavedSessions } from "../src/shared/saved-sessions";
import { typedAgent } from "../src/shared/typed-agent";
import type { ConversationStore } from "../src/shared/agent-registry";
import type { AgentLaunch } from "../src/shared/agent-launch";
import { OTHER_TERMINAL_VARIABLES, PART_LIMIT, type TerminalDependencies, type TerminalSessions, createTerminalSessions, sessionEnvironment } from "../src/bun/terminals";
import { startPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type AgentReviewSetting, AGENT_REVIEWS_VARIABLE, REVIEW_PUBLISH_VARIABLE } from "../src/shared/agent-review-setting";
import type { AgentSetting } from "../src/shared/agent";
import type { Repository } from "../src/shared/model";
import { describeSearchPath } from "../src/shared/search-path";
import { describeCommandLine } from "../src/shared/command-line";
import { PROBE_ANSWER } from "../src/shared/program-status";
import { agentBrand } from "../src/shared/session-status";
import { defaultStateSounds } from "../src/shared/sound-setting";
import { createStatusAlerts } from "../src/shared/status-notices";
import { PROMPT_STILL_STARTING } from "../src/shared/agent-prompt";
import { ORCHESTRATOR_ASKS, ORCHESTRATOR_RUNS, PICK_BLOCKS, orchestratorPrompt } from "../src/shared/orchestrator";
import { CHOP_NOT_TYPED, type OpenTerminalRequest, PASTE_NOT_READY, SCROLLBACK_LIMIT, type SessionNaming, type TerminalChange, type TerminalOutput, type TerminalSession, TERMINAL_UNSUPPORTED_REASON, WORKTREE_SETUP_SESSION_NAME, bracketedPaste } from "../src/shared/terminal";
import { REDRAW_LIMIT_MILLISECONDS } from "../src/shared/terminal-redraw";
import type { WorkflowList } from "../src/shared/workflows";

/** A short review as it is pasted. */
const PASTED = "Review notes\n\nsrc/a.ts:2\n> +x\nFix this.";
/** A prompt chop's text, with a line break that must not submit it early. */
const PROMPT = "Write tests for what changed.\nRun them before you stop.";
/** A phone's files (issue 866): one path plain, one that needs quotes. */
const ATTACHED_PATHS = ["/photos/a.jpg", "/photos/b c.jpg"];
const ATTACHED_BARE = `${bracketedPaste("/photos/a.jpg ")}${bracketedPaste("'/photos/b c.jpg' ")}\r`;
const ATTACHED_WITH_TEXT = `${bracketedPaste("/photos/a.jpg ")}${bracketedPaste("'/photos/b c.jpg' ")}${bracketedPaste("What is in these?")}\r`;
import { until } from "./support/runtime";
import { git } from "./support/timber";

const posix = process.platform !== "win32";
const linux = process.platform === "linux";

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

describe("reading a process's session", () => {
	test("the session is the fourth field after the name, which may hold spaces and parentheses", () => {
		expect(sessionOfStat("1234 (bash) S 1200 1234 1234 34816 1234 4194560")).toBe(1234);
		expect(sessionOfStat("99 (my (odd) name) R 1 98 77 0")).toBe(77);
		expect(sessionOfStat("garbage")).toBeNull();
		expect(sessionOfStat("1 (x) S 0 0 0")).toBeNull();
	});
});

describe("terminal sessions where Bun has no pseudo terminal", () => {
	test("nothing starts, and the answer says why", async () => {
		let asked = false;
		const sessions = createTerminalSessions({
			findRepository: async () => {
				asked = true;
				return null;
			},
			onOutput: () => {},
			onChange: () => {},
			platform: "win32",
			startTerminal: null,
		});
		const result = await sessions.open({ repository: "C:\\work\\repo", worktree: "C:\\work\\repo", cols: 80, rows: 24 });
		expect(result).toEqual({ outcome: "unsupported", message: TERMINAL_UNSUPPORTED_REASON });
		expect(asked).toBe(false);
		expect(sessions.list()).toEqual([]);
	});
});

describe("how a session is told agents review (issue 775)", () => {
	test("sessionEnvironment sets both variables from the setting, replacing inherited ones, and asks while agent reviews are off", () => {
		const told = (setting?: AgentReviewSetting) => {
			const env = sessionEnvironment({ PATH: "/usr/bin", [AGENT_REVIEWS_VARIABLE]: "off", [REVIEW_PUBLISH_VARIABLE]: "auto" }, null, null, null, "linux", setting);
			return [env[AGENT_REVIEWS_VARIABLE], env[REVIEW_PUBLISH_VARIABLE]];
		};
		expect(told()).toEqual(["on", "ask"]);
		expect(told({ timberReviews: true, publishWithoutAsking: false })).toEqual(["on", "ask"]);
		expect(told({ timberReviews: true, publishWithoutAsking: true })).toEqual(["on", "auto"]);
		expect(told({ timberReviews: false, publishWithoutAsking: false })).toEqual(["off", "ask"]);
		expect(told({ timberReviews: false, publishWithoutAsking: true })).toEqual(["off", "ask"]);
	});
});

describe("ending a process tree on Windows", () => {
	test("is taskkill from the system folder, by process id, with its children, forced", () => {
		expect(processTreeKillCommand(4242, { SystemRoot: "D:\\Win" })).toEqual(["D:\\Win\\System32\\taskkill.exe", "/PID", "4242", "/T", "/F"]);
		expect(processTreeKillCommand(7, {})[0]).toBe("C:\\Windows\\System32\\taskkill.exe");
	});
});

// These run a POSIX shell. Windows has its own set below.
describe.skipIf(!posix)("terminal sessions in a real temporary repository", () => {
	let root: string;
	let repository: string;
	let worktree: string;
	let unlisted: string;
	let sessions: TerminalSessions;
	let outputs: TerminalOutput[];
	let changes: TerminalChange[];

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-terminal-")));
		repository = join(root, "my repo");
		worktree = join(root, "my repo-worktrees", "feat login");
		unlisted = join(root, "elsewhere");
		mkdirSync(repository, { recursive: true });
		mkdirSync(unlisted);
		git(repository, "init", "-q", "-b", "main");
		writeFileSync(join(repository, "README.md"), "hello\n");
		git(repository, "add", "README.md");
		git(repository, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-q", "-m", "first");
		git(repository, "worktree", "add", "-q", "-b", "feat/login", worktree);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	/** The repository as the app's list would answer: the primary checkout and the linked worktree. */
	const listed = (): Repository => ({
		path: repository, name: "my repo", available: true, failure: null,
		setup: "repository",
		fallbackBase: null,
		worktrees: [repository, worktree].map((path, index) => ({
			id: `id:${path}`, path, canonicalPath: path, branch: index === 0 ? "main" : "feat/login", head: null, primary: index === 0, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	});

	function start(overrides: Partial<TerminalDependencies> = {}): TerminalSessions {
		outputs = [];
		changes = [];
		sessions = createTerminalSessions({
			findRepository: async path => path === repository ? listed() : null,
			onOutput: output => outputs.push(output),
			onChange: change => changes.push(change),
			// A plain shell with no startup files, so what it prints is known.
			environment: { PATH: process.env.PATH, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
			closeMilliseconds: 500,
			...overrides,
		});
		return sessions;
	}

	afterEach(() => {
		sessions?.killAll();
	});

	const printed = (id: string) => outputs.filter(output => output.id === id).map(output => output.data).join("");

	async function opened(path = worktree, size = { cols: 80, rows: 24 }) {
		const result = await sessions.open({ repository, worktree: path, ...size });
		if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
		return result;
	}

	async function run(id: string, line: string, expected: string | RegExp) {
		sessions.write(id, `${line}\r`);
		const matches = () => typeof expected === "string" ? printed(id).includes(expected) : expected.test(printed(id));
		const seen = await until(matches);
		if (!seen) throw new Error(`Did not see ${expected} after ${line}. Printed: ${JSON.stringify(printed(id))}`);
	}

	test("a session waits for the handoff folder and gets a folder of its own in it as TIMBER_APP_HANDOFF with TIMBER_APP_HANDOFF_SETUP=1, never the app's own", async () => {
		type Folder = { path: string; add(session: string): string | null };
		let ready = (_folder: Folder) => {};
		const folder = new Promise<Folder>(resolve => (ready = resolve));
		start({ handoffFolder: () => folder, environment: { PATH: process.env.PATH, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8", TIMBER_APP_HANDOFF: "/inherited", TIMBER_APP_HANDOFF_SETUP: "0" } });
		const opening = sessions.open({ repository, worktree, cols: 80, rows: 24 });
		await Bun.sleep(20);
		expect(sessions.list()).toEqual([]);
		ready({ path: "/run/handoff-now", add: session => `/run/handoff-now/${session}` });
		const result = await opening;
		if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
		await run(result.session.id, 'echo "handoff:$TIMBER_APP_HANDOFF:$TIMBER_APP_HANDOFF_SETUP:end"', `handoff:/run/handoff-now/${result.session.id}:1:end`);
	});

	test("a session whose own handoff folder cannot be made gets the run's folder, so it still hands off", async () => {
		start({ handoffFolder: async () => ({ path: "/run/handoff-now", add: () => null }) });
		const { session } = await opened();
		await run(session.id, 'echo "handoff:$TIMBER_APP_HANDOFF:end"', "handoff:/run/handoff-now:end");
	});

	describe("how agents review (issue 775)", () => {
		const inherited = { PATH: process.env.PATH, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8", TIMBER_AGENT_REVIEWS: "off", TIMBER_REVIEW_PUBLISH: "auto" };
		const REVIEWS_LINE = 'echo "reviews:$TIMBER_AGENT_REVIEWS:$TIMBER_REVIEW_PUBLISH:$(env | grep -c ^TIMBER_AGENT_REVIEWS=):end"';

		test("a new session gets the saved setting, in place of what the app's own environment had", async () => {
			let setting: AgentReviewSetting = { timberReviews: true, publishWithoutAsking: true };
			start({ agentReviews: async () => setting, environment: inherited });
			const first = await opened();
			await run(first.session.id, REVIEWS_LINE, "reviews:on:auto:1:end");
			// A change applies to the next session only; the running one keeps what it started with.
			setting = { timberReviews: true, publishWithoutAsking: false };
			const second = await opened();
			await run(second.session.id, REVIEWS_LINE, "reviews:on:ask:1:end");
			await run(first.session.id, REVIEWS_LINE, /reviews:on:auto:1:end[\s\S]*reviews:on:auto:1:end/);
		});

		test("with agent reviews off, a session is told to ask, whatever publishing was set to", async () => {
			start({ agentReviews: async () => ({ timberReviews: false, publishWithoutAsking: true }), environment: inherited });
			const result = await opened();
			await run(result.session.id, REVIEWS_LINE, "reviews:off:ask:1:end");
		});

		test("a setting that cannot be read gives the defaults, which never publish without asking", async () => {
			start({ agentReviews: () => Promise.reject(new Error("unreadable")), environment: inherited });
			const result = await opened();
			await run(result.session.id, REVIEWS_LINE, "reviews:on:ask:1:end");
		});
	});

	test("a session, and the shell an agent ends into, never see the terminal or multiplexer the app was started from", async () => {
		const bin = join(root, "ender bin");
		mkdirSync(bin, { recursive: true });
		// Prints which of them, and which that is kept, it was given.
		const names = [...OTHER_TERMINAL_VARIABLES, "SSH_TTY"].map(name => `-e ${name}`).join(" ");
		writeFileSync(join(bin, "fake-ender"), `#!/bin/sh\necho "given:$(env | cut -d= -f1 | grep -x ${names} | tr '\\n' ' '):end"\necho "reviews:$TIMBER_AGENT_REVIEWS:$TIMBER_REVIEW_PUBLISH:end"\n`);
		chmodSync(join(bin, "fake-ender"), 0o755);
		start({
			environment: {
				PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8", SSH_TTY: "/dev/pts/9",
				...Object.fromEntries(OTHER_TERMINAL_VARIABLES.map(name => [name, "inherited"])),
			},
			agents: async () => [{ name: "Ender", command: "fake-ender" }],
			agentReviews: async () => ({ timberReviews: true, publishWithoutAsking: true }),
		});
		const agent = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Ender" });
		if (agent.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(agent)}`);
		const { id } = agent.session;
		expect(await until(() => printed(id).includes("This is now a shell in"))).toBe(true);
		const given = (session: string) => [...printed(session).matchAll(/given:([^:]*):end/g)].map(match => match[1]);
		expect(given(id)).toEqual(["SSH_TTY "]);
		sessions.write(id, "fake-ender\r");
		expect(await until(() => given(id).length === 2)).toBe(true);
		const shell = await opened();
		sessions.write(shell.session.id, "fake-ender\r");
		expect(await until(() => given(shell.session.id).length === 1)).toBe(true);
		expect([...given(id), ...given(shell.session.id)]).toEqual(["SSH_TTY ", "SSH_TTY ", "SSH_TTY "]);
		// The shell that took over from the agent keeps how agents review, as the agent started with it (issue 775).
		expect([...printed(id).matchAll(/reviews:([a-z]+:[a-z]+):end/g)].map(match => match[1])).toEqual(["on:auto", "on:auto"]);
	});

	describe("the Program Status Protocol (OSC 7501)", () => {
		const statusOf = (id: string) => changes.filter(change => change.id === id).at(-1)?.session?.status ?? null;

		test("the probe is answered on the session's input, with exactly the states and kinds the app handles", async () => {
			start();
			const { session } = await opened();
			const length = Buffer.byteLength(PROBE_ANSWER);
			// Without canonical mode the answer, which has no line end, reaches the program at once.
			await run(
				session.id,
				`stty -icanon -echo; printf '\\033]7501;?\\033\\\\'; answer=$(dd bs=1 count=${length} 2>/dev/null | od -An -tx1 | tr -d ' \\n'); stty icanon echo; echo "got:$answer:end"`,
				/got:[0-9a-f]+:end/,
			);
			expect(printed(session.id)).toContain(`got:${Buffer.from(PROBE_ANSWER).toString("hex")}:end`);
		});

		test("the reports Grok Build writes show and alert as the same ones from Claude Code do", async () => {
			// What Grok Build 1.0.92 wrote, in the order it wrote it (see docs/verification.md): nothing until its probe is answered.
			const steps: [report: string, state: string, shown: object | null][] = [
				["state=blocked:kind=permission:app=APP:msg=VHJ1c3QgdGhpcyBmb2xkZXI/", "blocked", { title: "NAME needs you", body: "In feat login: Trust this folder?" }],
				["state=idle:app=APP", "idle", null],
				["state=working:app=APP:msg=VGhpbmtpbmc=", "working", null],
				["state=blocked:kind=question:app=APP:msg=UmVkIG9yIGJsdWU/", "blocked", { title: "NAME needs you", body: "In feat login: Red or blue?" }],
				["state=working:app=APP", "working", null],
				["state=done:app=APP:msg=VHVybiBjb21wbGV0ZSBpbiA0LjBzLg==", "done", { title: "NAME is done", body: "In feat login: Turn complete in 4.0s." }],
			];
			const bin = join(root, "reporting bin");
			mkdirSync(bin, { recursive: true });
			for (const name of ["grok", "claude"]) {
				const reports = steps.map(([report]) => `printf '\\033]7501;${report.replace("APP", name)}\\033\\\\'; head -c 1 > /dev/null`).join("\n");
				writeFileSync(join(bin, name), `#!/bin/sh\nstty raw -echo\nprintf '\\033]7501;?\\033\\\\'\nhead -c ${PROBE_ANSWER.length} > /dev/null\n${reports}\nprintf '\\033]7501;state=clear\\033\\\\'\nhead -c 1 > /dev/null\n`);
				chmodSync(join(bin, name), 0o755);
			}
			start({
				environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
				agents: async () => [{ name: "Grok Build", command: "grok" }, { name: "Claude Code", command: "claude" }],
			});
			for (const [name, brand] of [["Grok Build", "grok"], ["Claude Code", "claude"]] as const) {
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: name });
				if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
				const { id } = result.session;
				for (const [report, state] of steps) {
					expect([report, await until(() => statusOf(id)?.state === state)]).toEqual([report, true]);
					expect(statusOf(id)!.app).toBe(brand);
					sessions.write(id, "n");
				}
				// Quitting, Grok takes its report back.
				expect(await until(() => statusOf(id) === null)).toBe(true);
				// The same policy and settings the main process decides notifications with, for a window that is not shown.
				const alerts = createStatusAlerts();
				let now = 0;
				const shown = changes.filter(change => change.id === id).flatMap(change => alerts.changed(change, { visible: false, focused: false, selected: null, session: null }, { notify: true, notifyStates: ["needs-you", "done", "error", "crashed"], sounds: defaultStateSounds() }, now += 60_000));
				expect(shown.flatMap(action => action.kind === "show" ? [action.notice] : [])).toEqual(steps.flatMap(([, , notice]) => notice === null ? [] : [JSON.parse(JSON.stringify({ session: id, ...notice }).replace("NAME", name))]));
				const session = sessions.list().find(session => session.id === id)!;
				expect(session.program).toBe(brand);
				expect(agentBrand(session)).toBe(brand);
			}
		});

		test("the reports Antigravity CLI writes show and alert, and its sign-in while it starts does not", async () => {
			// What Antigravity CLI 1.6.1 wrote, in the order it wrote it (see docs/verification/1065-agy-status-generate.md): nothing until its probe is answered.
			const steps: [report: string, state: string][] = [
				["state=blocked:kind=auth:app=antigravity:msg=U2lnbiBpbiByZXF1aXJlZA==", "blocked"],
				["state=idle:app=antigravity", "idle"],
				["state=working:app=antigravity:title=UmVkIG9yIEJsdWUgUXVlc3Rpb24=", "working"],
				["state=blocked:kind=question:app=antigravity:title=UmVkIG9yIEJsdWUgUXVlc3Rpb24=:msg=UmVkIG9yIGJsdWU/", "blocked"],
				["state=working:app=antigravity:title=UmVkIG9yIEJsdWUgUXVlc3Rpb24=", "working"],
				["state=done:app=antigravity:title=QmFuYW5hIFJlcXVlc3QgSGFuZGxpbmc=:msg=YmFuYW5h", "done"],
			];
			const bin = join(root, "antigravity bin");
			mkdirSync(bin, { recursive: true });
			const reports = steps.map(([report]) => `printf '\\033]7501;${report}\\033\\\\'; head -c 1 > /dev/null`).join("\n");
			writeFileSync(join(bin, "agy"), `#!/bin/sh\nstty raw -echo\nprintf '\\033]7501;?\\033\\\\'\nhead -c ${PROBE_ANSWER.length} > /dev/null\n${reports}\n`);
			chmodSync(join(bin, "agy"), 0o755);
			start({
				environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
				agents: async () => [{ name: "Antigravity CLI", command: "agy" }],
			});
			const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Antigravity CLI" });
			if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
			const { id } = result.session;
			for (const [report, state] of steps) {
				expect([report, await until(() => statusOf(id)?.state === state)]).toEqual([report, true]);
				if (state !== "done") sessions.write(id, "n");
			}
			expect(agentBrand(sessions.list().find(session => session.id === id)!)).toBe("antigravity");
			const alerts = createStatusAlerts();
			const shown = changes.filter(change => change.id === id).flatMap((change, index) => alerts.changed(change, { visible: false, focused: false, selected: null, session: null }, { notify: true, notifyStates: ["needs-you", "done", "error", "crashed"], sounds: defaultStateSounds() }, index * 100));
			expect(shown.flatMap(action => action.kind === "show" ? [action.notice] : [])).toEqual([
				{ session: id, title: "Antigravity CLI needs you", body: "In feat login: Red or blue?" },
				{ session: id, title: "Antigravity CLI is done", body: "In feat login: banana" },
			]);
		});

		test("reports set the session's status, a new prompt ends working, and done stays through the exit", async () => {
			start();
			const { session } = await opened();
			await run(session.id, "printf '\\033]7501;state=working:progress=5\\007'; echo sent1", "sent1\r\n");
			expect(await until(() => statusOf(session.id)?.state === "working")).toBe(true);
			expect(statusOf(session.id)).toMatchObject({ state: "working", progress: 5 });
			// What the program printed goes on to the window as it was.
			expect(printed(session.id)).toContain("\x1b]7501;state=working:progress=5\x07");
			await run(session.id, "printf '\\033]133;A\\007'; echo sent2", "sent2\r\n");
			expect(await until(() => statusOf(session.id) === null)).toBe(true);
			await run(session.id, "printf '\\033]7501;state=done\\033\\\\'; echo sent3", "sent3\r\n");
			expect(await until(() => statusOf(session.id)?.state === "done")).toBe(true);
			sessions.write(session.id, "exit 4\r");
			expect(await until(() => changes.at(-1)?.session?.state.kind === "exited")).toBe(true);
			expect(changes.at(-1)!.session).toMatchObject({ state: { kind: "exited", exitCode: 4 }, status: { state: "done" } });
		});

		test("a bell the shell's program rings calls onBell with the session, and an OSC title ended by BEL does not (issue 825)", async () => {
			const bells: TerminalSession[] = [];
			start({ onBell: session => void bells.push(session) });
			const { session } = await opened();
			await run(session.id, "printf '\\033]0;a title\\007'; echo sent1", "sent1\r\n");
			expect(bells).toEqual([]);
			await run(session.id, "printf '\\a'; echo sent2", "sent2\r\n");
			expect(bells).toHaveLength(1);
			expect(bells[0]).toMatchObject({ id: session.id, kind: "terminal", name: session.name, path: worktree });
			// A bell is no status: nothing about the session changed because of it.
			expect(statusOf(session.id)).toBeNull();
			expect(sessions.list().find(each => each.id === session.id)!.status).toBeNull();
			// What the program printed goes on to the window as it was.
			expect(printed(session.id)).toContain("\x07");
		});

		test("a session that has ended rings nothing more", async () => {
			const bells: TerminalSession[] = [];
			start({ onBell: session => void bells.push(session) });
			const { session } = await opened();
			sessions.write(session.id, "exit 0\r");
			expect(await until(() => changes.at(-1)?.session?.state.kind === "exited")).toBe(true);
			expect(bells).toEqual([]);
		});

		test("a change says when the session started working, by the main process's clock, and drops it once it stops (issue 561)", async () => {
			let clock = 1000;
			start({ now: () => clock });
			const { session } = await opened();
			await run(session.id, "printf '\\033]7501;state=working\\007'; echo sent1", "sent1\r\n");
			expect(await until(() => statusOf(session.id)?.state === "working")).toBe(true);
			expect(changes.at(-1)!.session!.workingSince).toBe(1000);
			clock = 5000;
			await run(session.id, "printf '\\033]7501;state=working:msg=VGhpbmtpbmc=\\007'; echo sent2", "sent2\r\n");
			expect(await until(() => statusOf(session.id)?.message === "Thinking")).toBe(true);
			expect(changes.at(-1)!.session!.workingSince).toBe(1000);
			expect(sessions.list().find(listedSession => listedSession.id === session.id)!.workingSince).toBe(1000);
			await run(session.id, "printf '\\033]7501;state=blocked:kind=permission\\007'; echo sent3", "sent3\r\n");
			expect(await until(() => statusOf(session.id)?.state === "blocked")).toBe(true);
			expect(changes.at(-1)!.session!.workingSince).toBeUndefined();
			clock = 9000;
			await run(session.id, "printf '\\033]7501;state=working\\007'; echo sent4", "sent4\r\n");
			expect(await until(() => statusOf(session.id)?.state === "working")).toBe(true);
			expect(changes.at(-1)!.session!.workingSince).toBe(9000);
		});

		test("a phone's answer goes in once, only while the question it saw is the last thing printed (issue 1163)", async () => {
			let clock = 1000;
			start({ now: () => clock });
			const { session } = await opened();
			const { id } = session;
			const answer = (change: Partial<{ seq: number; question: string; key: string }> = {}) => sessions.answer({ id, seq: sessions.read(id)!.seq, question: "first", key: "2", ...change }).outcome;
			expect(sessions.answer({ id: "no-such-session", seq: 0, question: "first", key: "2" }).outcome).toBe("gone");
			expect(answer()).toBe("refused");
			const script = join(root, "asks.sh");
			// Each key it gets is told in the output, and it waits for the next one without a word.
			writeFileSync(script, "stty raw -echo\nprintf '\\033]7501;state=blocked:kind=permission\\007ready1:'\nfor turn in 2 3; do\nkey=$(head -c 1)\nprintf \"got-$key:ready$turn:\"\ndone\ncat > /dev/null\n");
			sessions.write(id, `sh ${script}\r`);
			expect(await until(() => printed(id).includes("ready1:") && statusOf(id)?.state === "blocked")).toBe(true);
			// The line that started it was typed this very moment.
			expect(answer()).toBe("typed");
			clock += 1000;
			expect(answer({ seq: sessions.read(id)!.seq - 1 })).toBe("moved");
			expect(answer()).toBe("sent");
			expect(await until(() => printed(id).includes("got-2:ready2:"))).toBe(true);
			clock += 1000;
			expect(answer()).toBe("refused");
			expect(answer({ question: "second", key: "3" })).toBe("sent");
			expect(await until(() => printed(id).includes("got-3:ready3:"))).toBe(true);
			// A swipe on the phone turns the wheel, which answers nothing.
			sessions.write(id, "\x1b[<65;10;4M");
			clock += 1000;
			// A click that printed nothing yet: what it does may be on its way, for a while.
			sessions.write(id, "\x1b[<0;10;4M");
			clock += 2999;
			expect(answer({ question: "third" })).toBe("typed");
			clock += 1;
			expect(answer({ question: "third" })).toBe("sent");
			expect(printed(id).match(/got-/g)).toHaveLength(2);
		});

		test("seeing a session marks its Done once, a new state clears it, and an unknown id or a state that cannot be seen is ignored (issue 815)", async () => {
			start();
			const { session } = await opened();
			sessions.see("gone");
			sessions.see(session.id);
			expect(sessions.list().find(each => each.id === session.id)!.seen).toBeUndefined();
			await run(session.id, "printf '\\033]7501;state=done\\007'; echo sent1", "sent1\r\n");
			expect(await until(() => statusOf(session.id)?.state === "done")).toBe(true);
			const before = changes.length;
			// The kind it is told must be the one it shows: an older list's mark does not stick to a newer state.
			sessions.see(session.id, "error");
			expect(changes).toHaveLength(before);
			sessions.see(session.id, "done");
			expect(changes).toHaveLength(before + 1);
			expect(changes.at(-1)!.session!.seen).toBe("done");
			expect(sessions.list().find(each => each.id === session.id)!.seen).toBe("done");
			// Announced once: seen again, with or without the kind, changes nothing.
			sessions.see(session.id, "done");
			sessions.see(session.id);
			expect(changes).toHaveLength(before + 1);
			// A new report in the same state stays seen; another state clears it in the change that says so.
			await run(session.id, "printf '\\033]7501;state=done:msg=TmV3\\007'; echo sent2", "sent2\r\n");
			expect(await until(() => statusOf(session.id)?.message === "New")).toBe(true);
			expect(changes.at(-1)!.session!.seen).toBe("done");
			await run(session.id, "printf '\\033]7501;state=working\\007'; echo sent3", "sent3\r\n");
			expect(await until(() => statusOf(session.id)?.state === "working")).toBe(true);
			expect(changes.at(-1)!.session!.seen).toBeUndefined();
			// Working cannot be seen.
			const working = changes.length;
			sessions.see(session.id);
			expect(changes).toHaveLength(working);
		});

		test("working ends with the process, in the same change that says it exited", async () => {
			start();
			const { session } = await opened();
			sessions.write(session.id, "printf '\\033]7501;state=blocked:kind=permission\\007'; exit 0\r");
			expect(await until(() => changes.at(-1)?.session?.state.kind === "exited")).toBe(true);
			expect(changes.at(-1)!.session!.status).toBeNull();
			expect(changes.filter(change => change.session?.state.kind === "exited")).toHaveLength(1);
		});

		test("child records reach the window in one change per part, with long messages cut, and working ones end with the process", async () => {
			start();
			const { session } = await opened();
			const childrenOf = () => changes.filter(change => change.id === session.id).at(-1)?.session?.children ?? [];
			const long = Buffer.from("x".repeat(500)).toString("base64");
			const before = changes.length;
			// Three reports in one part: the root and two children, told as one change.
			await run(session.id, `printf '\\033]7501;state=working\\007\\033]7501;state=working:id=a:msg=${long}\\007\\033]7501;state=done:id=a/b\\007'; echo sent1`, "sent1\r\n");
			expect(await until(() => childrenOf().length === 2)).toBe(true);
			expect(changes.slice(before).filter(change => change.id === session.id)).toHaveLength(1);
			expect(childrenOf().map(child => [child.id, child.state])).toEqual([["a", "working"], ["a/b", "done"]]);
			expect(Array.from(childrenOf()[0]!.message!)).toHaveLength(200);
			// The same child report again is no change at all.
			const told = changes.length;
			await run(session.id, `printf '\\033]7501;state=working:id=a:msg=${long}\\007'; echo sent2`, "sent2\r\n");
			await Bun.sleep(50);
			expect(changes.length).toBe(told);
			sessions.write(session.id, "exit 0\r");
			expect(await until(() => changes.at(-1)?.session?.state.kind === "exited")).toBe(true);
			expect(changes.at(-1)!.session!.children.map(child => child.id)).toEqual(["a/b"]);
		});

		test("a report that breaks the rules changes nothing", async () => {
			start();
			const { session } = await opened();
			await run(session.id, "printf '\\033]7501;state=idle\\007'; echo sent1", "sent1\r\n");
			expect(await until(() => statusOf(session.id)?.state === "idle")).toBe(true);
			// "line\nbreak" in base64: a control character in msg drops the whole report.
			await run(session.id, "printf '\\033]7501;state=error:msg=bGluZQpicmVhaw==\\007'; echo sent2", "sent2\r\n");
			await Bun.sleep(50);
			expect(statusOf(session.id)?.state).toBe("idle");
		});
	});

	test("a terminal opens in the worktree's folder, with the shell, and says so", async () => {
		start();
		const { session } = await opened();
		expect(session).toMatchObject({ kind: "terminal", name: "Terminal", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", state: { kind: "running" } });
		expect(changes).toEqual([{ id: session.id, session }]);
		await run(session.id, "pwd", `${worktree}\r\n`);
		await run(session.id, "echo $TERM", "xterm-256color");
		expect(sessions.liveCount()).toBe(1);
	});

	test("everything a start needs is looked up before the worktree is found, which is the last wait (issue 1285)", async () => {
		const calls: string[] = [];
		const noted = <Value>(name: string, value: Value) => async () => (calls.push(name), value);
		const startTerminal = startPseudoTerminal()!;
		start({
			agents: noted("agents", [{ name: "Plain", command: "/bin/sh" }]),
			workflows: noted("workflows", { ok: true as const, workflows: [] }),
			sessionNaming: noted("naming", "plain" as const),
			agentReviews: noted("reviews", { timberReviews: true, publishWithoutAsking: false }),
			findRepository: async path => (calls.push("repository"), path === repository ? listed() : null),
			startTerminal: (...options) => (calls.push("program"), startTerminal(...options)),
		});
		await Bun.sleep(20);
		calls.length = 0;
		const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "review", agent: "Plain" } });
		expect(result.outcome).toBe("opened");
		expect(calls).toEqual(["workflows", "agents", "naming", "reviews", "repository", "program"]);
	});

	test("a worktree can have several sessions, each with its own name, even when they start at once", async () => {
		start();
		const [first, second] = await Promise.all([opened(), opened()]);
		const third = await opened();
		const ids = [first, second, third].map(result => result.session.id);
		expect(new Set(ids).size).toBe(3);
		expect([first, second, third].map(result => result.session.name).sort()).toEqual(["Terminal", "Terminal 2", "Terminal 3"]);
		const primary = await opened(repository);
		// Names count per worktree.
		expect(primary.session.name).toBe("Terminal");
		expect(sessions.list().map(session => session.id)).toEqual([...ids, primary.session.id]);
		expect(sessions.liveCount()).toBe(4);
		// Each running session's shell leads its processes, for reading the ports they hold.
		expect(sessions.leaders().map(leader => [leader.id, leader.name, leader.path])).toEqual(sessions.list().map(session => [session.id, session.name, session.path]));
		expect(sessions.leaders().every(leader => Number.isInteger(leader.pid) && leader.pid > 0)).toBe(true);
	});

	test("every size a session's pseudo terminal gets is told, for the recordings: for a phone too (issue 900)", async () => {
		const sizes: string[] = [];
		start({ onSize: (id, cols, rows) => sizes.push(`${id === session.id} ${cols}x${rows}`) });
		const { session } = await opened();
		sessions.resize(session.id, 90, 20);
		expect(sizes).toEqual(["true 90x20"]);
	});

	describe("a full-screen program drawn again for a phone (issue 1123)", () => {
		/** Sessions whose pseudo terminals note each size and each key they are given. The agent draws its whole screen when its size changes, and otherwise prints only ticks. */
		async function idleAgent() {
			const bin = join(root, "drawing bin");
			mkdirSync(bin, { recursive: true });
			writeFileSync(join(bin, "drawer"), `#!/bin/sh
draw() { printf '\\033[2J\\033[Hwhole %s\\r\\n' "$(stty size)"; }
trap draw WINCH
printf 'first screen'
head -c ${SCROLLBACK_LIMIT + 1000} /dev/zero | tr '\\0' '.'
printf 'idle'
while :; do sleep 0.02; done
`);
			chmodSync(join(bin, "drawer"), 0o755);
			const sizes: string[] = [];
			const written: string[] = [];
			start({
				environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
				agents: async () => [{ name: "Drawer", command: "drawer" }],
				undrawnLimit: Number.POSITIVE_INFINITY,
				startTerminal: options => {
					const child = startPseudoTerminal(process.platform)!(options);
					return {
						...child,
						write: data => { written.push(data); child.write(data); },
						resize: (cols, rows) => { sizes.push(`${cols}x${rows}`); child.resize(cols, rows); },
					};
				},
			});
			const agent = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Drawer" });
			if (agent.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(agent)}`);
			const { id } = agent.session;
			expect(await until(() => printed(id).endsWith("idle"))).toBe(true);
			return { id, sizes, written };
		}

		test("an idle agent whose first screen is no longer kept draws its whole screen, once for two phones at once, with no key written", async () => {
			const { id, sizes, written } = await idleAgent();
			expect(sessions.read(id)!.data).not.toContain("first screen");
			expect(sessions.read(id)!.data).not.toContain("whole");
			sessions.redraw(id);
			sessions.redraw(id);
			// What the phones are told stays the size the session has.
			expect(sessions.size(id)).toEqual({ cols: 80, rows: 24 });
			expect(await until(() => printed(id).includes("whole 24 80"))).toBe(true);
			expect(sessions.read(id)!.data).toContain("whole 24 80");
			expect(sizes).toEqual(["80x23", "80x24"]);
			expect(written).toEqual([]);
			// A phone that comes later has it drawn again.
			sessions.redraw(id);
			expect(await until(() => sizes.length === 4)).toBe(true);
			expect(sizes.slice(2)).toEqual(["80x23", "80x24"]);
		});

		test("a size the window gives meanwhile goes through at once, and is the one that stays", async () => {
			const { id, sizes } = await idleAgent();
			sessions.redraw(id);
			sessions.resize(id, 90, 30);
			expect(sizes).toEqual(["80x23", "90x30"]);
			expect(await until(() => printed(id).includes("whole 30 90"))).toBe(true);
			expect(sizes.at(-1)).toBe("90x30");
		});

		test("a shell at its prompt is left alone, one with a program on the alternate screen is not", async () => {
			const sizes: string[] = [];
			start({ onSize: (_id, cols, rows) => sizes.push(`${cols}x${rows}`) });
			const { session } = await opened();
			await run(session.id, "echo at-$((40+1))", "at-41");
			sessions.redraw(session.id);
			sessions.redraw("no-such-session");
			expect(sizes).toEqual([]);
			await run(session.id, "printf '\\033[?1049h'; echo on-$((40+2))", "on-42");
			sessions.redraw(session.id);
			expect(sizes).toEqual(["80x23"]);
			expect(await until(() => sizes.length === 2)).toBe(true);
			expect(sizes).toEqual(["80x23", "80x24"]);
		});

		test("a session that is closed meanwhile gets no size back, and an ended one is not drawn again", async () => {
			const { id, sizes } = await idleAgent();
			sessions.redraw(id);
			await sessions.close(id);
			await Bun.sleep(REDRAW_LIMIT_MILLISECONDS + 100);
			expect(sizes).toEqual(["80x23"]);
			const told: string[] = [];
			start({ onSize: (_id, cols, rows) => told.push(`${cols}x${rows}`) });
			const { session } = await opened();
			sessions.write(session.id, "printf '\\033[?1049h'; exit 0\r");
			expect(await until(() => sessions.list()[0]!.state.kind === "exited")).toBe(true);
			sessions.redraw(session.id);
			expect(told).toEqual([]);
		});
	});

	test("three sessions in one worktree each keep their own output, and closing one leaves the others running", async () => {
		start();
		const one = (await opened()).session;
		const two = (await opened()).session;
		const three = (await opened()).session;
		await run(one.id, "echo first-$((40+1))", "first-41");
		await run(two.id, "echo second-$((40+2))", "second-42");
		await run(three.id, "echo third-$((40+3))", "third-43");
		const read = (id: string) => sessions.read(id)!.data;
		// A read says the size the pseudo terminal has now (issue 782), as resized since it opened.
		expect(sessions.read(one.id)).toMatchObject({ cols: 80, rows: 24 });
		sessions.resize(one.id, 120, 40);
		expect(sessions.read(one.id)).toMatchObject({ cols: 120, rows: 40 });
		expect(read(one.id)).toContain("first-41");
		expect(read(one.id)).not.toContain("second-42");
		expect(read(two.id)).toContain("second-42");
		expect(read(two.id)).not.toContain("third-43");
		expect(read(three.id)).not.toContain("first-41");

		await sessions.close(two.id);
		expect(sessions.read(two.id)).toBeNull();
		expect(sessions.list().map(session => [session.id, session.state.kind])).toEqual([[one.id, "running"], [three.id, "running"]]);
		await run(one.id, "echo still-$((1+1))", "still-2");
		await run(three.id, "echo still-$((2+1))", "still-3");
		expect(read(one.id)).toContain("first-41");
		expect(sessions.liveCount()).toBe(2);
		// A new session takes the first free name again.
		expect((await opened()).session.name).toBe("Terminal 2");
	});

	test("a session can be renamed in place, cleaned up, and an empty name changes nothing", async () => {
		start();
		const one = (await opened()).session;
		const two = (await opened()).session;
		changes.length = 0;
		expect(sessions.rename(one.id, "  dev\tserver\n ")).toMatchObject({ id: one.id, name: "dev server" });
		expect(changes).toEqual([{ id: one.id, session: { ...one, name: "dev server" } }]);
		expect(sessions.rename(one.id, " \n ")).toBeNull();
		expect(sessions.rename("no-such-session", "x")).toBeNull();
		expect(sessions.rename(one.id, 42 as unknown as string)).toBeNull();
		expect(sessions.rename(two.id, "x".repeat(100))!.name).toBe("x".repeat(40));
		// Renaming keeps the order, and the name survives the shell ending.
		expect(sessions.list().map(session => [session.id, session.name])).toEqual([[one.id, "dev server"], [two.id, "x".repeat(40)]]);
		sessions.write(one.id, "exit 3\r");
		expect(await until(() => sessions.list()[0]!.state.kind === "exited")).toBe(true);
		expect(sessions.list()[0]).toMatchObject({ name: "dev server", state: { kind: "exited", exitCode: 3 } });
		expect(sessions.rename(one.id, "done")!.name).toBe("done");
	});

	test("only a worktree Timber lists, in a listed repository, gets a terminal", async () => {
		start();
		const elsewhere = await sessions.open({ repository, worktree: unlisted, cols: 80, rows: 24 });
		expect(elsewhere.outcome).toBe("not-listed");
		const unknown = await sessions.open({ repository: unlisted, worktree: unlisted, cols: 80, rows: 24 });
		expect(unknown.outcome).toBe("not-listed");
		const relative = await sessions.open({ repository, worktree: "feat login", cols: 80, rows: 24 });
		expect(relative.outcome).toBe("not-listed");
		expect(sessions.list()).toEqual([]);
		expect(changes).toEqual([]);
	});

	test("input reaches an interactive program, and resizing reaches the terminal", async () => {
		start();
		const { session } = await opened(worktree, { cols: 100, rows: 30 });
		await run(session.id, "stty size", "30 100");
		sessions.resize(session.id, 132, 40);
		await run(session.id, "stty size", "40 132");
		// Sizes that make no sense are kept within limits, never passed on.
		sessions.resize(session.id, -5, 1e9);
		await run(session.id, "stty size", "500 1");
		sessions.write(session.id, "read answer; echo \"got:$answer\"\r");
		await Bun.sleep(100);
		await run(session.id, "hello there", "got:hello there");
	});

	test("a full-screen program switches screens and reads single keys", async () => {
		start();
		const { session } = await opened();
		// As vim and less do: the alternate screen, raw keys, and back.
		const script = "printf '\\033[?1049h'; stty raw -echo; key=$(dd bs=1 count=1 2>/dev/null); stty sane; printf '\\033[?1049l'; echo \"key:$key\"";
		sessions.write(session.id, `${script}\r`);
		expect(await until(() => printed(session.id).includes("\x1b[?1049h"))).toBe(true);
		await Bun.sleep(100);
		sessions.write(session.id, "q");
		expect(await until(() => printed(session.id).includes("key:q"))).toBe(true);
	});

	test("output comes in numbered parts, and a snapshot holds them up to its number", async () => {
		start();
		const { session } = await opened();
		await run(session.id, "echo one; echo two", "two\r\n");
		// The snapshot first: reading it sends what still waited, such as the shell's next prompt, as a part of its own.
		const snapshot = sessions.read(session.id)!;
		const seqs = outputs.filter(output => output.id === session.id).map(output => output.seq);
		expect(seqs).toEqual(seqs.map((_, index) => index + 1));
		expect(snapshot.seq).toBe(seqs.at(-1)!);
		expect(snapshot.data).toBe(printed(session.id));
		expect(sessions.read("no-such-session")).toBeNull();
	});

	test("markTyped announces a typed agent once, clears it once, and ignores agent sessions", async () => {
		start({ agents: async () => [{ name: "Quiet", command: "sleep 30" }] });
		const { session } = await opened();
		const mark = { program: "claude" as const, executable: "claude" };
		const before = changes.length;
		sessions.markTyped(session.id, mark);
		sessions.markTyped(session.id, { ...mark });
		expect(changes.slice(before)).toHaveLength(1);
		expect(sessions.list()[0]!.typed).toEqual(mark);
		sessions.markTyped(session.id, null);
		sessions.markTyped(session.id, null);
		expect(changes.slice(before)).toHaveLength(2);
		expect(sessions.list()[0]!.typed).toBeUndefined();
		expect("typed" in changes.at(-1)!.session!).toBe(false);
		sessions.markTyped("no-such-session", mark);
		const agent = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Quiet" });
		if (agent.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(agent)}`);
		const count = changes.length;
		sessions.markTyped(agent.session.id, mark);
		expect(changes).toHaveLength(count);
		expect(sessions.list().find(other => other.id === agent.session.id)!.typed).toBeUndefined();
	});

	test("a renamed Terminal chip keeps its typed agent", async () => {
		start();
		const { session } = await opened();
		const mark = { program: "claude" as const, executable: "claude" };
		sessions.markTyped(session.id, mark);
		expect(sessions.rename(session.id, "Mine")?.typed).toEqual(mark);
		expect(sessions.list()[0]!.typed).toEqual(mark);
	});

	test("a typed agent that leaves ends what it reported working on, so typing it again does not count as working (issue 693)", async () => {
		start();
		const { session } = await opened();
		const mark = { program: "codex" as const, executable: "codex" };
		sessions.markTyped(session.id, mark);
		await run(session.id, "printf '\\033]7501;state=working\\007'; echo sent1", "sent1\r\n");
		expect(await until(() => sessions.list()[0]!.status?.state === "working")).toBe(true);
		expect(sessions.list()[0]!.workingSince).toBeNumber();
		// It quits mid-turn: its shell is in front again, and Working ends with it, its time too.
		sessions.markTyped(session.id, null);
		expect(sessions.list()[0]).toMatchObject({ status: null });
		expect(changes.at(-1)!.session).toMatchObject({ status: null });
		expect("workingSince" in changes.at(-1)!.session!).toBe(false);
		// Typed again, it is not Working until it says so.
		sessions.markTyped(session.id, mark);
		expect(sessions.list()[0]).toMatchObject({ typed: mark, status: null });
		// Done stays when it leaves, as it does at a new prompt.
		await run(session.id, "printf '\\033]7501;state=done\\007'; echo sent2", "sent2\r\n");
		expect(await until(() => sessions.list()[0]!.status?.state === "done")).toBe(true);
		sessions.markTyped(session.id, null);
		expect(sessions.list()[0]!.status).toMatchObject({ state: "done" });
	});

	test("a typed agent does not take on the Working of what ran before it, a program or another agent (issue 693)", async () => {
		start();
		const { session } = await opened();
		// A program of the shell's reports working and leaves no prompt mark; then Codex is typed.
		await run(session.id, "printf '\\033]7501;state=working\\007'; echo sent1", "sent1\r\n");
		expect(await until(() => sessions.list()[0]!.status?.state === "working")).toBe(true);
		sessions.markTyped(session.id, { program: "codex", executable: "codex" });
		expect(sessions.list()[0]).toMatchObject({ typed: { program: "codex" }, status: null });
		expect("workingSince" in changes.at(-1)!.session!).toBe(false);
		// Codex works, then Claude Code takes its place within one look, with no shell between.
		await run(session.id, "printf '\\033]7501;state=working\\007'; echo sent2", "sent2\r\n");
		expect(await until(() => sessions.list()[0]!.status?.state === "working")).toBe(true);
		sessions.markTyped(session.id, { program: "claude", executable: "claude" });
		expect(sessions.list()[0]).toMatchObject({ typed: { program: "claude" }, status: null });
	});

	test("a shell that exits drops its typed agent, and a mark after that is ignored", async () => {
		start();
		const { session } = await opened();
		sessions.markTyped(session.id, { program: "codex", executable: "codex" });
		sessions.write(session.id, "exit 0\r");
		expect(await until(() => changes.at(-1)?.session?.state.kind === "exited")).toBe(true);
		expect(changes.at(-1)!.session!.typed).toBeUndefined();
		const count = changes.length;
		sessions.markTyped(session.id, { program: "codex", executable: "codex" });
		expect(changes).toHaveLength(count);
	});

	test("a shell that exits stays, with its exit code, until it is closed", async () => {
		start();
		const { session } = await opened();
		sessions.write(session.id, "exit 3\r");
		expect(await until(() => changes.some(change => change.session?.state.kind === "exited"))).toBe(true);
		const ended = changes.at(-1)!;
		expect(ended.session?.state).toEqual({ kind: "exited", exitCode: 3, signal: null });
		expect(sessions.list()[0]!.state).toEqual({ kind: "exited", exitCode: 3, signal: null });
		expect(sessions.liveCount()).toBe(0);
		// Typing into it does nothing, and does not throw.
		sessions.write(session.id, "echo nothing\r");
		await sessions.close(session.id);
		expect(sessions.list()).toEqual([]);
		expect(changes.at(-1)).toEqual({ id: session.id, session: null });
	});

	test.skipIf(!linux)("closing a session ends everything it started, even what ignores a hang-up, and leaves the repository as it was", async () => {
		start();
		const status = git(worktree, "status", "--porcelain");
		const refs = git(repository, "for-each-ref");
		const { session } = await opened();
		// The shell leads its own session, so its pid is the session id.
		await run(session.id, "echo leader:$$", /leader:\d+/);
		const leader = Number(/leader:(\d+)/.exec(printed(session.id))![1]);
		await run(session.id, "sleep 300 & echo started", "started\r\n");
		// In front, a program that ignores SIGHUP, as some do. The ":" after
		// the sleep keeps a sh that is bash (Arch) from replacing itself with
		// the sleep, which would leave three processes where four are counted.
		sessions.write(session.id, "sh -c 'trap \"\" HUP; sleep 301; :'\r");
		let members: number[] = [];
		expect(await until(() => (members = sessionMembers(leader) ?? []).length >= 4)).toBe(true);
		await sessions.close(session.id);
		expect(await until(() => members.every(pid => !alive(pid)))).toBe(true);
		expect(sessions.list()).toEqual([]);
		expect(sessions.liveCount()).toBe(0);
		expect(changes.at(-1)).toEqual({ id: session.id, session: null });
		expect(git(worktree, "status", "--porcelain")).toBe(status);
		expect(git(repository, "for-each-ref")).toBe(refs);
	});

	test.skipIf(!linux)("closing everything at once, for quitting, leaves nothing running", async () => {
		start();
		const one = await opened();
		const two = await opened(repository);
		await run(one.session.id, "echo leader:$$", /leader:\d+/);
		await run(two.session.id, "echo leader:$$", /leader:\d+/);
		await run(one.session.id, "sleep 302 & echo bg", "bg\r\n");
		const leaders = [one, two].map(({ session }) => Number(/leader:(\d+)/.exec(printed(session.id))![1]));
		const members = leaders.flatMap(leader => sessionMembers(leader) ?? []);
		expect(members.length).toBeGreaterThanOrEqual(3);
		sessions.killAll();
		expect(await until(() => members.every(pid => !alive(pid)))).toBe(true);
		expect(sessions.list()).toEqual([]);
	});

	test.skipIf(!linux)("closing gives everything in the session time to clean up after the hang-up, then kills the rest", async () => {
		start({ closeMilliseconds: 2000 });
		const { session } = await opened();
		const cleaned = join(root, "cleaned");
		// A program that needs a moment after SIGHUP, as a dev server that writes its state does.
		await run(session.id, `sh -c 'trap "sleep 0.3; echo done > \\"${cleaned}\\"; exit 0" HUP; while :; do sleep 1; done' & echo cleaner`, "cleaner\r\n");
		await Bun.sleep(200);
		const started = Date.now();
		await sessions.close(session.id);
		expect(await Bun.file(cleaned).exists()).toBe(true);
		expect(Date.now() - started).toBeLessThan(2000);
		rmSync(cleaned);
	});

	test.skipIf(!linux)("after the shell ended by itself, a program started with nohup goes on until the session is dismissed", async () => {
		start();
		const { session } = await opened();
		await run(session.id, "nohup sleep 303 >/dev/null 2>&1 & echo pid:$!", /pid:\d+/);
		const pid = Number(/pid:(\d+)/.exec(printed(session.id))![1]);
		sessions.write(session.id, "exit\r");
		expect(await until(() => sessions.list()[0]?.state.kind === "exited")).toBe(true);
		await Bun.sleep(300);
		expect(alive(pid)).toBe(true);
		await sessions.close(session.id);
		expect(await until(() => !alive(pid))).toBe(true);
	});

	test("a window that catches up while output is still being gathered gets all of it in the fresh start", async () => {
		start({ undrawnLimit: 1, flushMilliseconds: 500 });
		const { session } = await opened();
		// The prompt alone goes past the limit, so output is held from here on.
		expect(await until(() => outputs.length > 0)).toBe(true);
		await Bun.sleep(600);
		sessions.write(session.id, "echo kept-$((2+3))\r");
		// The answer sits in the part being gathered when the window says it caught up.
		await Bun.sleep(200);
		sessions.drawn(session.id, outputs.at(-1)!.seq);
		const reset = outputs.at(-1)!;
		expect(reset.reset).toBe(true);
		expect(reset.data).toContain("kept-5");
		expect(reset.seq).toBe(sessions.read(session.id)!.seq);
		// Every part before the reset has a lower number, so a reader never drops it.
		expect(outputs.slice(0, -1).every(output => output.seq < reset.seq)).toBe(true);
	});

	test("a window that falls behind stops getting parts, then gets what is kept in one part", async () => {
		start({ undrawnLimit: 2000 });
		const { session } = await opened();
		sessions.drawn(session.id, outputs.at(-1)?.seq ?? 0);
		const before = outputs.length;
		await run(session.id, "i=0; while [ $i -lt 6000 ]; do echo line-$i-xxxxxxxxxxxxxxxxxxxx; i=$((i+1)); done; echo done-$((6*7))", /line-\d+-x/);
		// Wait for the loop to finish while the window draws nothing.
		expect(await until(() => sessions.read(session.id)!.data.includes("done-42"))).toBe(true);
		const sent = outputs.slice(before);
		const sizeOf = (parts: typeof sent) => parts.reduce((total, output) => total + output.data.length, 0);
		// Parts go while no more than the limit is undrawn; the part that passes it is the last one sent.
		// A part is sent once it reaches PART_LIMIT, so it holds less than that plus the read that took it
		// there. Bun hands over what the pseudo terminal has in one read: about 25 KiB when measured
		// with a stalled event loop, as on a busy machine, so one more PART_LIMIT bounds it.
		expect(sizeOf(sent.slice(0, -1))).toBeLessThanOrEqual(2000);
		expect(sizeOf(sent)).toBeGreaterThan(2000);
		expect(sizeOf(sent)).toBeLessThan(2000 + 2 * PART_LIMIT);
		expect(sent.some(output => output.data.includes("done-42"))).toBe(false);
		// The window catches up: one part, marked to start afresh, that holds the end.
		sessions.drawn(session.id, sent.at(-1)!.seq);
		const reset = outputs.at(-1)!;
		expect(reset.reset).toBe(true);
		expect(reset.data).toContain("done-42");
		expect(reset.seq).toBe(sessions.read(session.id)!.seq);
	});

	test("the phone's tap gets every part past 1 MiB while the window never acknowledges, and only the window's acknowledgement brings its reset", async () => {
		const parts: TerminalOutput[] = [];
		start({ undrawnLimit: 2000, onPart: part => parts.push(part) });
		const { session } = await opened();
		// The window never says it drew anything.
		await run(session.id, "i=0; while [ $i -lt 40000 ]; do echo line-$i-xxxxxxxxxxxxxxxx; i=$((i+1)); done; echo done-$((6*7))", /line-\d+-x/);
		expect(await until(() => parts.some(part => part.data.includes("done-42")), 30_000)).toBe(true);
		const tapped = parts.filter(part => part.id === session.id);
		expect(tapped.reduce((total, part) => total + part.data.length, 0)).toBeGreaterThan(1024 * 1024);
		// In order, one by one, with nothing missing.
		expect(tapped.every((part, index) => part.seq === tapped[0]!.seq + index)).toBe(true);
		// The window was sent no more than the limit and the part that passed it, and no reset, since it acknowledged nothing.
		const toWindow = outputs.filter(output => output.id === session.id);
		expect(toWindow.reduce((total, output) => total + output.data.length, 0)).toBeLessThan(2000 + 2 * PART_LIMIT);
		expect(toWindow.some(output => output.reset)).toBe(false);
		// The tap never counts as drawn: the window's acknowledgement alone brings it its fresh start.
		sessions.drawn(session.id, toWindow.at(-1)!.seq);
		expect(outputs.at(-1)!.reset).toBe(true);
		expect(outputs.at(-1)!.data).toContain("done-42");
	}, 60_000);

	test("a session's size is what it was given, and a phone reading it changes nothing", async () => {
		start();
		const { session } = await opened(worktree, { cols: 100, rows: 30 });
		expect(sessions.size(session.id)).toEqual({ cols: 100, rows: 30 });
		sessions.resize(session.id, 90, 20);
		expect(sessions.size(session.id)).toEqual({ cols: 90, rows: 20 });
		expect(sessions.size("gone")).toBeNull();
	});

	describe("a command chop", () => {
		async function openedChop(name: string, text: string) {
			const result = await sessions.open({ repository, worktree, cols: 80, rows: 24 }, { kind: "command", name, text });
			if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
			return result.session;
		}
		// Gives up before the test's own 5 second timeout, so a failure says what was printed.
		const shows = async (id: string, expected: string) => {
			if (!await until(() => printed(id).includes(expected), 4000)) throw new Error(`Did not see ${expected}. Printed: ${JSON.stringify(printed(id))}`);
		};

		/**
		 * Start sessions in a shell that never asks for bracketed paste: it
		 * prints a prompt and runs each line it reads. `/bin/sh` will not do,
		 * as it is bash on some systems, and bash asks for bracketed paste
		 * even when started as `sh`.
		 */
		function startPlainShell(overrides: Partial<TerminalDependencies> = {}): string {
			const shell = join(root, "plain-shell");
			writeFileSync(shell, `#!/bin/sh\nwhile printf '$ ' && IFS= read -r line; do eval "$line"; done\n`);
			chmodSync(shell, 0o755);
			start({ environment: { PATH: process.env.PATH, HOME: root, SHELL: shell, LANG: "C.UTF-8" }, ...overrides });
			return shell;
		}

		test("runs in a shell named after it, whatever the naming, typed line by line when the shell has no bracketed paste, and the shell stays", async () => {
			const shell = startPlainShell({ chopWaitMilliseconds: 100, sessionNaming: async () => "branch" });
			const session = await openedChop("Two lines", "echo chop-$((40 + 2))\necho second-$((1 + 1))");
			expect(session).toMatchObject({ kind: "terminal", name: "Two lines", path: worktree, shell });
			await shows(session.id, "chop-42");
			await shows(session.id, "second-2");
			// The command ended; the shell is still there, so it can be run again.
			expect(sessions.list().find(listed => listed.id === session.id)?.state).toEqual({ kind: "running" });
			await run(session.id, "echo still-here", "still-here\r\n");
			// A second run of the same chop gets its own name, as sessions do.
			expect((await openedChop("Two lines", "true")).name).toBe("Two lines 2");
		});

		const bashForPaste = Bun.which("bash");
		test.skipIf(bashForPaste === null || !linux)("goes in whole, as one bracketed paste and Enter, as soon as the shell asks for bracketed paste", async () => {
			// Long enough that only the shell's own request can have typed it in time.
			start({ chopWaitMilliseconds: 60_000, chopQuietMilliseconds: 60_000, environment: { PATH: process.env.PATH, HOME: root, SHELL: bashForPaste!, PS1: "$ ", LANG: "C.UTF-8", INPUTRC: "/dev/null" } });
			const session = await openedChop("Pasted", "echo one-$((0 + 1)) && \\\necho two-$((1 + 1))");
			await shows(session.id, "one-1");
			await shows(session.id, "two-2");
		});

		describe("whether it runs (issue 1455)", () => {
			const bash = Bun.which("bash");
			const recorded = (text: string) => sessionChopOf({ name: "Chop", kind: "command", text });
			/** Every state its session told, in order, each once. */
			const states = (id: string) => changes.filter(change => change.id === id).map(change => change.session?.chop?.state ?? null).filter((state, index, all) => state !== all[index - 1]);
			const state = (id: string) => sessions.list().find(listed => listed.id === id)?.chop?.state ?? null;

			async function runs(text: string, overrides: Partial<TerminalDependencies> = {}) {
				start({ environment: { PATH: process.env.PATH, HOME: root, SHELL: bash!, PS1: "$ ", LANG: "C.UTF-8", INPUTRC: "/dev/null" }, ...overrides });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24 }, { kind: "command", name: "Chop", text, chop: recorded(text) });
				if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
				expect(result.session.chop).toEqual(recorded(text));
				return result.session.id;
			}

			test.skipIf(bash === null || !linux)("it does from when the shell takes it until the shell reads a line again, over every command in it", async () => {
				const id = await runs("sleep 0.3 && sleep 0.3\nsleep 0.3; echo last-$((1 + 1))");
				expect(await until(() => state(id) === "running", 4000)).toBe(true);
				await shows(id, "last-2");
				expect(await until(() => state(id) === null, 4000)).toBe(true);
				expect(states(id)).toEqual([null, "running", null]);
				expect(sessions.list()[0]?.state).toEqual({ kind: "running" });
				// What is typed later is not the chop.
				await run(id, "sleep 0.2; echo later-$((1 + 2))", "later-3");
				expect(states(id)).toEqual([null, "running", null]);
			});

			test.skipIf(bash === null || !linux)("a command that ends at once leaves no dot behind, also when its shell said all of it in one part", async () => {
				const id = await runs("true");
				await run(id, "echo after-$((2 + 2))", "after-4");
				expect(await until(() => state(id) === null, 4000)).toBe(true);
			});

			test.skipIf(bash === null || !linux)("a program that turns bracketed paste on itself still runs, and Ctrl+C ends it", async () => {
				const id = await runs("sh -c 'printf \"\\033[?2004h\"; echo in-$((3 + 3)); sleep 30'");
				await shows(id, "in-6");
				await Bun.sleep(200);
				expect(state(id)).toBe("running");
				sessions.write(id, "\x03");
				expect(await until(() => state(id) === null, 4000)).toBe(true);
			});

			test("a shell without bracketed paste never says it runs, as the app cannot tell when it ends", async () => {
				startPlainShell({ chopWaitMilliseconds: 100 });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24 }, { kind: "command", name: "Chop", text: "echo plain-$((4 + 4))", chop: recorded("x") });
				if (result.outcome !== "opened") throw new Error("Not opened");
				await shows(result.session.id, "plain-8");
				expect(states(result.session.id)).toEqual([null]);
			});

			test.skipIf(bash === null || !linux)("a chop saved under another name is still the one that runs", async () => {
				const id = await runs("sleep 30");
				expect(await until(() => state(id) === "running", 4000)).toBe(true);
				const saved = { name: "Chop", kind: "command" as const, text: "sleep 30", description: "", agent: null, repository: null, sound: null };
				sessions.chopsSaved([saved], [{ ...saved, name: "Renamed" }]);
				expect(sessions.list()[0]?.chop).toEqual({ ...recorded("sleep 30"), name: "Renamed", state: "running" });
			});
		});

		test("a shell that prints its prompt without asking for bracketed paste gets the chop once it is quiet, not after the longest wait", async () => {
			startPlainShell({ chopWaitMilliseconds: 60_000, chopQuietMilliseconds: 100 });
			const session = await openedChop("Quick", "echo quick-$((3 + 4))");
			await shows(session.id, "quick-7");
		});

		test("a tab is not typed into a shell without bracketed paste, where it would complete, and the session says why", async () => {
			startPlainShell({ chopWaitMilliseconds: 50 });
			const session = await openedChop("Tabbed", "printf 'a\tb'");
			await shows(session.id, CHOP_NOT_TYPED);
			// Nothing of the chop reached the shell, neither echoed nor run.
			await Bun.sleep(200);
			expect(printed(session.id)).not.toContain("a\tb");
			expect(sessions.list().find(listed => listed.id === session.id)?.state).toEqual({ kind: "running" });
		});

		test("is refused with an agent, or with text a paste must not hold", async () => {
			start();
			expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Claude Code" }, { kind: "command", name: "x", text: "true" })).toMatchObject({ outcome: "failed" });
			expect(await sessions.open({ repository, worktree, cols: 80, rows: 24 }, { kind: "command", name: "x", text: "a\x1b[201~b" })).toMatchObject({ outcome: "failed" });
			expect(sessions.list()).toEqual([]);
		});

		test("closing the session before the chop was typed types nothing later", async () => {
			start({ chopWaitMilliseconds: 50 });
			const session = await openedChop("Gone", "echo never");
			await sessions.close(session.id);
			await Bun.sleep(100);
			expect(printed(session.id)).not.toContain("never");
		});
	});

	describe("inserting text into a shell", () => {
		test("one line without bracketed paste goes in as typed, with no Enter", async () => {
			start();
			const { session } = await opened();
			await run(session.id, "echo ready", "ready\r\n");
			expect(sessions.paste(session.id, "echo inserted-$((2 + 2))")).toEqual({ outcome: "pasted" });
			await until(() => printed(session.id).includes("echo inserted-$((2 + 2))"));
			await Bun.sleep(100);
			expect(printed(session.id)).not.toContain("inserted-4");
			await run(session.id, "", "inserted-4");
		});
	});

	describe("agent sessions", () => {
		/** A folder of pretend agents, put on the PATH of the sessions, each printing its arguments and folder, then echoing lines. */
		function agentsBin(): string {
			const bin = join(root, "agent bin");
			mkdirSync(bin, { recursive: true });
			for (const name of ["fake-claude", "fake-codex"]) {
				const script = join(bin, name);
				writeFileSync(script, `#!/bin/sh\nprintf '${name} in %s args' "$(pwd)"\nfor arg in "$@"; do printf ' [%s]' "$arg"; done\necho\nwhile read line; do echo "${name} got $line"; done\n`);
				chmodSync(script, 0o755);
			}
			// Ends at once with code 3.
			const quitter = join(bin, "fake-quitter");
			writeFileSync(quitter, `#!/bin/sh\necho quitter-out\nexit 3\n`);
			chmodSync(quitter, 0o755);
			// Waits for a line, then ends with code 0.
			const leaver = join(bin, "fake-leaver");
			writeFileSync(leaver, `#!/bin/sh\necho leaver ready\nread line\necho "leaver got $line"\nexit 0\n`);
			chmodSync(leaver, 0o755);
			// Named as Claude Code is, so it gets a conversation of the app's choosing. Prints its arguments, waits for a line, then ends.
			const claude = join(bin, "claude");
			writeFileSync(claude, `#!/bin/sh\nprintf 'claude args'\nfor arg in "$@"; do printf ' [%s]' "$arg"; done\necho\nread line\nexit 0\n`);
			chmodSync(claude, 0o755);
			// Leaves a program running with nohup, then ends when it gets a line.
			const nohupper = join(bin, "fake-nohupper");
			writeFileSync(nohupper, `#!/bin/sh\nnohup sleep 304 >/dev/null 2>&1 &\necho "nohupper pid:$!"\nread line\nexit 0\n`);
			chmodSync(nohupper, 0o755);
			// Asks for bracketed paste, as Claude Code and Codex do, then prints the bytes of the first paste it is given, in hex.
			const paster = join(bin, "fake-paster");
			writeFileSync(paster, `#!/bin/sh\nstty raw -echo\nprintf '\\033[?2004hpaster ready\\r\\n'\nhead -c "$1" | od -An -tx1 | tr -d ' \\n'\nprintf ' done\\r\\n'\nsleep 5\n`);
			chmodSync(paster, 0o755);
			// Probes for the Program Status Protocol and reads the answer, waits on the person (blocked), then says it is idle,
			// and prints in hex the first bytes it is given after that.
			const reporter = join(bin, "fake-reporter");
			writeFileSync(reporter, String.raw`#!/bin/sh
stty raw -echo
printf '\033[?2004h\033]7501;?\033\\'
head -c ${PROBE_ANSWER.length} > /dev/null
printf '\033]7501;state=blocked:kind=permission\033\\trust this folder?\r\n'
sleep 0.6
printf '\033]7501;state=idle\033\\reporter ready\r\n'
head -c "$1" | od -An -tx1 | tr -d ' \n'
printf ' done\r\n'
sleep 5
`);
			chmodSync(reporter, 0o755);
			// The same, but it waits at its question until it is given a key.
			const truster = join(bin, "fake-truster");
			writeFileSync(truster, readFileSync(reporter, "utf8").replace("sleep 0.6", "head -c 1 > /dev/null"));
			chmodSync(truster, 0o755);
			// Probes and reads the answer, asks for bracketed paste, and then reports nothing, as Amp does until its first input;
			// prints in hex the first bytes it is given. `amp` is named as Amp, `fake-silent` is an agent of no known name.
			const silentBody = String.raw`#!/bin/sh
stty raw -echo
printf '\033[?2004h\033]7501;?\033\\'
head -c ${PROBE_ANSWER.length} > /dev/null
printf 'silent ready\r\n'
head -c "$1" | od -An -tx1 | tr -d ' \n'
printf ' done\r\n'
sleep 5
`;
			for (const name of ["amp", "fake-silent"]) {
				writeFileSync(join(bin, name), silentBody);
				chmodSync(join(bin, name), 0o755);
			}
			return bin;
		}

		const AGENTS = [
			{ name: "Claude Code", command: "fake-claude" },
			{ name: "Codex", command: `fake-codex --model "big one" --sandbox=workspace-write` },
			{ name: "Missing", command: "no-such-agent --flag" },
			{ name: "Quitter", command: "fake-quitter" },
			{ name: "Leaver", command: "fake-leaver" },
			{ name: "Claude Leaves", command: "claude" },
			{ name: "Nohupper", command: "fake-nohupper" },
			{ name: "Paster", command: `fake-paster ${bracketedPaste(PASTED).length}` },
			// The paste and the Enter after it.
			{ name: "Prompted", command: `fake-paster ${bracketedPaste(PROMPT).length + 1}` },
			// A phone's files: each path as a paste of its own, then the text as one, then Enter; and the same with no text.
			{ name: "Attached", command: `fake-paster ${ATTACHED_WITH_TEXT.length}` },
			{ name: "Attached bare", command: `fake-paster ${ATTACHED_BARE.length}` },
			{ name: "Reporter", command: `fake-reporter ${bracketedPaste(PROMPT).length + 1}` },
			{ name: "Truster", command: `fake-truster ${bracketedPaste(PROMPT).length + 1}` },
			{ name: "Amp", command: `amp ${bracketedPaste(PROMPT).length + 1}` },
			{ name: "Silent", command: `fake-silent ${bracketedPaste(PROMPT).length + 1}` },
		];

		function startWithAgents(overrides: Partial<TerminalDependencies> = {}): TerminalSessions {
			const bin = agentsBin();
			return start({
				environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
				agents: async () => AGENTS,
				...overrides,
			});
		}

		async function openedAgent(agent: string, path = worktree) {
			const result = await sessions.open({ repository, worktree: path, cols: 80, rows: 24, agent });
			if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
			return result.session;
		}

		const seen = async (id: string, text: string) => {
			const found = await until(() => printed(id).includes(text));
			if (!found) throw new Error(`Did not see ${text}. Printed: ${JSON.stringify(printed(id))}`);
		};

		test("a command's program follows the file a shared name leads to, through env too (issue 1232)", () => {
			startWithAgents();
			const bin = agentsBin();
			symlinkSync(join(bin, "cursor-agent"), join(bin, "agent"));
			writeFileSync(join(bin, "cursor-agent"), "#!/bin/sh\n", { mode: 0o755 });
			expect(sessions.commandProgram("agent", [], null)).toBe("cursor");
			expect(sessions.commandProgram("env", ["A=1", "agent"], null)).toBe("cursor");
			expect(sessions.commandProgram("agent", [], "claude")).toBe("claude");
			expect(sessions.commandProgram("no-such-agent", [], null)).toBeNull();
		});

		test("each saved agent's program is the one picked for its row, else the one its executable is by name, and nothing starts", async () => {
			startWithAgents({
				agents: async () => [
					{ name: "Claude Code", command: "fake-claude" },
					{ name: "Work Claude", command: "fake-claude --fast", agent: "claude" },
					{ name: "Codex", command: "codex --model big" },
					{ name: "Unreadable", command: "\"open", agent: "codex" },
				],
			});
			expect(await sessions.savedPrograms()).toEqual([
				{ name: "Claude Code", agent: null },
				{ name: "Work Claude", agent: "claude" },
				{ name: "Codex", agent: "codex" },
				{ name: "Unreadable", agent: "codex" },
			]);
			expect(sessions.list()).toEqual([]);
		});

		test("as Settings says, new sessions are named after the branch or its issue key, once, and a detached HEAD falls back", async () => {
			let naming: SessionNaming = "branch";
			let branch: string | null = "feat/login";
			startWithAgents({
				sessionNaming: async () => naming,
				findRepository: async path => {
					if (path !== repository) return null;
					const repo = listed();
					return { ...repo, worktrees: repo.worktrees.map(listedWorktree => listedWorktree.path === worktree ? { ...listedWorktree, branch, detached: branch === null } : listedWorktree) };
				},
			});
			const [one, two] = await Promise.all([opened(), opened()]);
			expect([one.session.name, two.session.name].sort()).toEqual(["feat/login", "feat/login 2"]);
			expect((await openedAgent("Codex")).name).toBe("Codex: feat/login");
			expect((await openedAgent("Codex")).name).toBe("Codex: feat/login 2");
			// The primary checkout is on main.
			expect((await opened(repository)).session.name).toBe("main");

			naming = "issue";
			branch = "gh-122-option-to-name-tab";
			expect((await opened()).session.name).toBe("GH-122");
			expect((await openedAgent("Claude Code")).name).toBe("Claude Code: GH-122");

			branch = null;
			expect((await opened()).session.name).toBe("Terminal");
			expect((await openedAgent("Codex")).name).toBe("Codex");

			// Sessions already open keep the names they got.
			expect(sessions.list().slice(0, 4).map(session => session.name).sort()).toEqual(["Codex: feat/login", "Codex: feat/login 2", "feat/login", "feat/login 2"]);
		});

		test("a naming that cannot be read names sessions as always", async () => {
			startWithAgents({ sessionNaming: async () => { throw new Error("unreadable"); } });
			expect((await opened()).session.name).toBe("Terminal");
			expect((await openedAgent("Codex")).name).toBe("Codex");
		});

		describe("an editor from Open in editor", () => {
			/** A pretend terminal editor in the sessions' PATH: prints its folder and arguments, then ends when it reads a line. */
			function startWithEditor(overrides: Partial<TerminalDependencies> = {}): AgentLaunch {
				startWithAgents(overrides);
				const script = join(root, "agent bin", "fake-nvim");
				writeFileSync(script, `#!/bin/sh\nprintf 'fake-nvim in %s args' "$(pwd)"\nfor arg in "$@"; do printf ' [%s]' "$arg"; done\necho\nread line\nexit 3\n`);
				chmodSync(script, 0o755);
				return { name: "fake-nvim", executable: "fake-nvim", arguments: ["-p", worktree], words: { what: "the editor", command: "The editor command", section: "Settings, Editor" }, section: "Settings, Editor", kind: "editor" };
			}
			const plainRequest = () => ({ repository, worktree, cols: 80, rows: 24 });

			test("starts in the worktree with its arguments, as a session of kind editor named after the executable, and a second is numbered", async () => {
				const launch = startWithEditor();
				const result = await sessions.open(plainRequest(), undefined, launch);
				if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
				const executable = join(root, "agent bin", "fake-nvim");
				expect(result.session).toMatchObject({ kind: "editor", name: "fake-nvim", path: worktree, shell: executable, state: { kind: "running" } });
				expect(result.session.command).toBe(`'${executable}' -p '${worktree}'`);
				await seen(result.session.id, `fake-nvim in ${worktree} args [-p] [${worktree}]\r\n`);
				const second = await sessions.open(plainRequest(), undefined, launch);
				expect(second.outcome === "opened" && second.session.name).toBe("fake-nvim 2");
			});

			test("under branch naming the name has the branch, and the session is not an agent to the quit save", async () => {
				const launch = startWithEditor({ sessionNaming: async () => "branch" });
				const result = await sessions.open(plainRequest(), undefined, launch);
				expect(result.outcome === "opened" && result.session.name).toBe("fake-nvim: feat/login");
				expect(sessions.running()).toEqual([]);
				expect(sessions.liveCount()).toBe(1);
			});

			test("quitting the editor leaves the person's shell in the same session, with no mark of an ended agent", async () => {
				const launch = startWithEditor();
				const result = await sessions.open(plainRequest(), undefined, launch);
				if (result.outcome !== "opened") throw new Error("Not opened");
				await seen(result.session.id, "args");
				sessions.write(result.session.id, "q\r");
				expect(await until(() => sessions.list().find(session => session.id === result.session.id)?.kind === "terminal")).toBe(true);
				const shell = sessions.list()[0]!;
				expect(shell).toMatchObject({ id: result.session.id, name: "fake-nvim", kind: "terminal", shell: "/bin/sh", state: { kind: "running" } });
				expect(shell.endedAgent).toBeUndefined();
				await seen(result.session.id, `fake-nvim exited with code 3. This is now a shell in ${worktree}.`);
				await run(result.session.id, "echo still-here", "still-here");
			});

			test("an editor that is not on the PATH starts nothing and says what would have run", async () => {
				const launch = startWithEditor();
				const result = await sessions.open(plainRequest(), undefined, { ...launch, executable: "no-such-editor", arguments: [worktree] });
				expect(result).toMatchObject({ outcome: "not-found", command: `no-such-editor '${worktree}'`, executable: "no-such-editor" });
				expect(sessions.list()).toEqual([]);
			});

			test("is refused together with an agent, setup, a name, or a chop", async () => {
				const launch = startWithEditor();
				for (const request of [{ ...plainRequest(), agent: "Codex" }, { ...plainRequest(), timberWorktreeSetup: {} }, { ...plainRequest(), name: "mine" }, { ...plainRequest(), resume: "x" }]) {
					const result = await sessions.open(request, undefined, launch);
					expect(result).toMatchObject({ outcome: "failed", message: expect.stringContaining("The editor was not started.") });
				}
				expect((await sessions.open(plainRequest(), { kind: "command", name: "go", text: "ls" }, launch)).outcome).toBe("failed");
				expect(sessions.list()).toEqual([]);
			});
		});

		test("an agent starts its command in the worktree's folder, named after the agent, with the executable as found", async () => {
			startWithAgents();
			const session = await openedAgent("Claude Code");
			const executable = join(root, "agent bin", "fake-claude");
			expect(session).toMatchObject({ kind: "agent", name: "Claude Code", path: worktree, shell: executable, state: { kind: "running" } });
			expect(session.command).toBe(`'${executable}'`);
			await seen(session.id, `fake-claude in ${worktree} args\r\n`);
			sessions.write(session.id, "hello\r");
			await seen(session.id, "fake-claude got hello");
		});

		test("nothing is added to an agent's command, and no agent config file is written", async () => {
			startWithAgents();
			const before = readdirSync(root).sort();
			const session = await openedAgent("Claude Code");
			await seen(session.id, `fake-claude in ${worktree} args\r\n`);
			// The status comes from what the agent writes to its terminal, so its command line and its home stay as they were.
			expect(session.command).toBe(`'${join(root, "agent bin", "fake-claude")}'`);
			expect(readdirSync(root).sort()).toEqual(before);
		});

		test("a custom command with arguments gets each argument as it was typed, with no shell", async () => {
			startWithAgents();
			const session = await openedAgent("Codex");
			await seen(session.id, "args [--model] [big one] [--sandbox=workspace-write]");
			expect(session.command).toBe(`'${join(root, "agent bin", "fake-codex")}' --model 'big one' --sandbox=workspace-write`);
		});

		test("two different agents and a terminal run in one worktree at the same time, each with its own output", async () => {
			startWithAgents();
			const claude = await openedAgent("Claude Code");
			const codex = await openedAgent("Codex");
			const terminal = (await opened()).session;
			const again = await openedAgent("Codex");
			expect([claude.name, codex.name, terminal.name, again.name]).toEqual(["Claude Code", "Codex", "Terminal", "Codex 2"]);
			sessions.write(claude.id, "one\r");
			sessions.write(codex.id, "two\r");
			await seen(claude.id, "fake-claude got one");
			await seen(codex.id, "fake-codex got two");
			expect(printed(claude.id)).not.toContain("got two");
			expect(printed(codex.id)).not.toContain("got one");
			expect(sessions.liveCount()).toBe(4);
		});

		test("a missing executable starts nothing, names the command and the PATH, and leaves the other sessions alone", async () => {
			startWithAgents();
			const claude = await openedAgent("Claude Code");
			const terminal = (await opened()).session;
			const before = sessions.list();
			const changesBefore = changes.length;
			const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Missing" });
			expect(result).toEqual({
				outcome: "not-found",
				command: "no-such-agent --flag",
				executable: "no-such-agent",
				message: `Could not start Missing. "no-such-agent" was not found on the PATH the app was started with: ${describeSearchPath(`${join(root, "agent bin")}:${process.env.PATH}`, ":")}. Use the full path in Settings, Agents.`,
			});
			expect(sessions.list()).toEqual(before);
			expect(changes.length).toBe(changesBefore);
			expect(sessions.liveCount()).toBe(2);
			sessions.write(claude.id, "still\r");
			await seen(claude.id, "fake-claude got still");
			await run(terminal.id, "echo alive-$((1+1))", "alive-2");
		});

		test("each saved agent is looked for as a session looks for it, and nothing starts", async () => {
			startWithAgents({
				agents: async () => [
					AGENTS[0]!, AGENTS[2]!,
					{ name: "Full", command: `"${join(root, "agent bin", "fake-codex")}"` },
					{ name: "Gone", command: join(root, "nowhere", "agent") },
					{ name: "Relative", command: "./bin/agent" },
				],
			});
			const changesBefore = changes.length;
			expect(await sessions.locateAgents()).toEqual([
				{ name: "Claude Code", command: "fake-claude", lookup: { state: "found", path: join(root, "agent bin", "fake-claude") } },
				{ name: "Missing", command: "no-such-agent --flag", lookup: { state: "not-found" } },
				{ name: "Full", command: `"${join(root, "agent bin", "fake-codex")}"`, lookup: { state: "found", path: join(root, "agent bin", "fake-codex") } },
				{ name: "Gone", command: join(root, "nowhere", "agent"), lookup: { state: "not-found" } },
				{ name: "Relative", command: "./bin/agent", lookup: { state: "unusable", message: "Starts with the relative path ./bin/agent, which the app does not start. Use a command found on the PATH, or a full path." } },
			]);
			expect(sessions.list()).toEqual([]);
			expect(changes.length).toBe(changesBefore);
		});

		test("a full path that is not there, or a relative path, starts nothing", async () => {
			startWithAgents({ agents: async () => [{ name: "Gone", command: join(root, "nowhere", "agent") }, { name: "Relative", command: "./bin/agent" }] });
			const gone = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Gone" });
			expect(gone).toMatchObject({ outcome: "not-found", message: `Could not start Gone. There is no executable file at ${join(root, "nowhere", "agent")}.` });
			const relative = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Relative" });
			expect(relative).toMatchObject({ outcome: "failed", command: "./bin/agent" });
			expect(relative.outcome === "failed" && relative.message).toContain("relative path ./bin/agent");
			expect(sessions.list()).toEqual([]);
		});

		test("an agent that is not in the saved settings starts nothing, not even a shell", async () => {
			startWithAgents();
			const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Aider" });
			expect(result).toEqual({ outcome: "not-configured", message: 'No agent called "Aider" is set in Settings, Agents. Nothing was started.' });
			// Names are matched exactly, as saved.
			expect((await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "codex" })).outcome).toBe("not-configured");
			expect(sessions.list()).toEqual([]);
			expect(changes).toEqual([]);
		});

		test("an agent goes only where a terminal may go", async () => {
			startWithAgents();
			const result = await sessions.open({ repository, worktree: unlisted, cols: 80, rows: 24, agent: "Claude Code" });
			expect(result.outcome).toBe("not-listed");
			expect(result.outcome === "not-listed" && result.message).toContain("Claude Code was not started.");
			expect(sessions.list()).toEqual([]);
		});

		test("closing an agent session ends the agent, and an agent that exits goes on as a shell with its exit code kept", async () => {
			startWithAgents();
			const claude = await openedAgent("Claude Code");
			await seen(claude.id, "fake-claude in");
			expect(running("fake-claude")).toBe(true);
			await sessions.close(claude.id);
			expect(sessions.list()).toEqual([]);
			expect(running("fake-claude")).toBe(false);
			const codex = await openedAgent("Codex");
			await seen(codex.id, "fake-codex in");
			// End of input ends the pretend agent's loop, and the script with it.
			sessions.write(codex.id, "\x04");
			expect(await until(() => sessions.list().find(session => session.id === codex.id)?.kind === "terminal")).toBe(true);
			expect(sessions.list()[0]!.state).toEqual({ kind: "running" });
			expect(sessions.list()[0]!.endedAgent).toMatchObject({ exitCode: 0, signal: null });
		});

		describe("pasting a review", () => {
			test("goes as one bracketed paste, line breaks as carriage returns, and nothing else", async () => {
				startWithAgents();
				const paster = await openedAgent("Paster");
				await seen(paster.id, "paster ready");
				expect(sessions.paste(paster.id, PASTED)).toEqual({ outcome: "pasted" });
				await seen(paster.id, " done");
				const hex = Buffer.from(bracketedPaste(PASTED)).toString("hex");
				expect(printed(paster.id)).toContain(`${hex} done`);
				expect(bracketedPaste(PASTED)).toBe("\x1b[200~Review notes\r\rsrc/a.ts:2\r> +x\rFix this.\x1b[201~");
			});

			test("an agent that has not asked for bracketed paste gets nothing, so no line break can send it early", async () => {
				startWithAgents();
				const claude = await openedAgent("Claude Code");
				await seen(claude.id, "fake-claude in");
				expect(sessions.paste(claude.id, PASTED)).toEqual({ outcome: "not-ready", message: PASTE_NOT_READY });
				sessions.write(claude.id, "after\n");
				await seen(claude.id, "fake-claude got after");
				expect(printed(claude.id)).not.toContain("got Review");
			});

			test("text that could end the paste early, a line break a program cannot take, and a session that is gone get nothing", async () => {
				startWithAgents();
				const paster = await openedAgent("Paster");
				await seen(paster.id, "paster ready");
				expect(sessions.paste(paster.id, "a\x1b[201~b").outcome).toBe("refused");
				expect(sessions.paste(paster.id, "  ").outcome).toBe("refused");
				const opened = await sessions.open({ repository, worktree, cols: 80, rows: 24 });
				if (opened.outcome !== "opened") throw new Error("No terminal");
				// The test's shell never asks for bracketed paste: a line break would act as Enter.
				expect(sessions.paste(opened.session.id, PASTED)).toEqual({ outcome: "not-ready", message: PASTE_NOT_READY });
				await sessions.close(paster.id);
				expect(sessions.paste(paster.id, PASTED).outcome).toBe("gone");
				expect(sessions.paste("no-such-session", PASTED).outcome).toBe("gone");
			});
		});

		describe("the orchestrator (issue 1229)", () => {
			const PLAN = { issues: [{ tracker: "github" as const, key: "41" }], goal: "Fix the login" };
			const recorded = () => existsSync(join(root, "recorded")) ? readFileSync(join(root, "recorded"), "utf8") : "";
			const entered = (text: string) => `${bracketedPaste(text)}\r`;
			const startsAt = () => ({ repository, worktree: repository, cols: 80, rows: 24 });

			function startOrchestrators(overrides: Partial<TerminalDependencies> = {}) {
				rmSync(join(root, "recorded"), { force: true });
				const recorder = join(agentsBin(), "fake-recorder");
				// Asks for bracketed paste, then keeps every byte it is given in a file.
				writeFileSync(recorder, `#!/bin/sh\nstty raw -echo\nprintf '\\033[?2004hrecorder ready\\r\\n'\nexec cat > "$HOME/recorded"\n`);
				chmodSync(recorder, 0o755);
				return startWithAgents({
					promptQuietMilliseconds: 50,
					promptEnterMilliseconds: 20,
					agents: async () => [...AGENTS, { name: "Recorder", command: "fake-recorder" }, { name: "Cursor", command: "fake-recorder", agent: "cursor" }],
					...overrides,
				});
			}

			async function orchestrator(more: Partial<OpenTerminalRequest> = {}) {
				const result = await sessions.open({ ...startsAt(), agent: "Recorder", orchestrator: {}, ...more });
				if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
				return result.session;
			}

			test("three chats picked in turn each lead alone, all keep running, and one is sent the starting prompt once (issue 1557)", async () => {
				const extra = ["", "-two", "-three"].map((suffix, index) => ({ name: `Chat ${index + 1}`, command: `fake-recorder ${suffix}` }));
				startOrchestrators({ agents: async () => [...AGENTS, ...extra] });
				const kept = (suffix: string) => existsSync(join(root, `recorded${suffix}`)) ? readFileSync(join(root, `recorded${suffix}`), "utf8") : "";
				for (const suffix of ["", "-two", "-three"]) rmSync(join(root, `recorded${suffix}`), { force: true });
				// Says it is at its prompt, as an agent does that can be sent something.
				writeFileSync(join(agentsBin(), "fake-recorder"), `#!/bin/sh\nstty raw -echo\nprintf '\\033[?2004h\\033]7501;?\\033\\\\'\nhead -c ${PROBE_ANSWER.length} > /dev/null\nprintf '\\033]7501;state=idle\\033\\\\recorder ready\\r\\n'\nexec cat > "$HOME/recorded$1"\n`);
				const chats = [];
				for (const { name } of extra) {
					const chat = await openedAgent(name, repository);
					await seen(chat.id, "recorder ready");
					chats.push(chat);
				}
				const leading = () => sessions.list().filter(session => session.orchestrator === true).map(session => session.id);
				for (const chat of chats) {
					expect(await sessions.lead(chat.id, repository, "Lead now.")).toMatchObject({ ok: true, session: { orchestrator: true, briefed: true } });
					expect(leading()).toEqual([chat.id]);
				}
				// Picked again with nothing to say, it takes the mark back and is sent nothing.
				expect(await sessions.lead(chats[0]!.id, repository, null)).toMatchObject({ ok: true });
				expect(leading()).toEqual([chats[0]!.id]);
				expect(sessions.list().filter(session => session.state.kind === "running")).toHaveLength(3);
				expect(await until(() => kept("-three") === entered("Lead now."))).toBe(true);
				expect(kept("")).toBe(entered("Lead now."));
			});

			test("one that asks something is sent nothing, and the orchestrator stays as it was (issue 1557)", async () => {
				startOrchestrators();
				const first = await orchestrator();
				const asking = await openedAgent("Reporter", repository);
				await seen(asking.id, "trust this folder?");
				expect(await sessions.lead(asking.id, repository, "Lead now.")).toEqual({ ok: false, message: PICK_BLOCKS.asking });
				expect(sessions.list().filter(session => session.orchestrator === true).map(session => session.id)).toEqual([first.id]);
			});

			test("one picked while the first still waits to be sent the prompt takes over, and the first is not sent it (issue 1557)", async () => {
				startOrchestrators({ promptWaitMilliseconds: 5_000, promptQuietMilliseconds: 2_000 });
				const first = await orchestrator();
				const other = await openedAgent("Claude Code", repository);
				expect(await sessions.lead(other.id, repository, null)).toMatchObject({ ok: true });
				const left = sessions.list().find(session => session.id === first.id)!;
				expect(left).toMatchObject({ briefed: false });
				expect(left.orchestrator).toBeUndefined();
				expect(left.prompt).toBeUndefined();
			});

			test("a shell, a chat elsewhere, and one that is gone cannot be picked (issue 1557)", async () => {
				startOrchestrators();
				const elsewhere = await openedAgent("Recorder", worktree);
				const shell = await opened(repository);
				for (const id of [elsewhere.id, shell.session.id, "no-such-session"]) expect(await sessions.lead(id, repository, null)).toMatchObject({ ok: false });
				expect(sessions.list().some(session => session.orchestrator === true)).toBe(false);
			});

			test("a new one is marked, named, and sent the starting prompt with Enter, and no second one starts", async () => {
				startOrchestrators();
				const session = await orchestrator();
				expect(session).toMatchObject({ orchestrator: true, name: "Recorder", prompt: { state: "pending" } });
				// Dispatch keeps more of its plan (issue 1230).
				expect(sessions.orchestratorAgents()).toEqual(["Recorder"]);
				expect(await until(() => recorded() === entered(orchestratorPrompt(null)))).toBe(true);
				expect(await sessions.open({ ...startsAt(), agent: "Recorder", orchestrator: {} })).toEqual({ outcome: "failed", message: `${ORCHESTRATOR_RUNS} Nothing was started.` });
				expect(sessions.list()).toHaveLength(1);
			});

			test("a plan goes after the starting prompt", async () => {
				startOrchestrators();
				await orchestrator({ orchestrator: { plan: PLAN } });
				expect(await until(() => recorded() === entered(orchestratorPrompt(PLAN)))).toBe(true);
			});

			test("it starts only in the main checkout, on its own, and only for an agent its provider's rules allow", async () => {
				startOrchestrators();
				for (const more of [{ worktree }, { command: "ls" }, { orchestrator: { plan: { issues: [], goal: " " } } }]) {
					expect(await sessions.open({ ...startsAt(), agent: "Recorder", orchestrator: {}, ...more })).toMatchObject({ outcome: "failed" });
				}
				expect(await sessions.open({ ...startsAt(), orchestrator: {} })).toMatchObject({ outcome: "failed" });
				expect(await sessions.open({ ...startsAt(), agent: "Cursor", orchestrator: {} })).toMatchObject({ outcome: "failed", message: expect.stringContaining("Cursor cannot be the orchestrator.") });
				expect(sessions.list()).toEqual([]);
			});

			test("a saved one comes back marked and is sent nothing, and beside a running one comes back unmarked", async () => {
				startOrchestrators();
				const restore = { worktree: `id:${repository}`, index: 0 };
				const session = await orchestrator({ restore });
				expect(session.orchestrator).toBe(true);
				expect(session.prompt).toBeUndefined();
				await seen(session.id, "recorder ready");
				await Bun.sleep(200);
				expect(recorded()).toBe("");
				const second = await orchestrator({ restore: { ...restore, index: 1 } });
				expect(second.orchestrator).toBeUndefined();
			});

			test("a saved one woken with a plan is sent the prompt and the plan, unless the rules or a running one bar it", async () => {
				startOrchestrators();
				const restore = { worktree: `id:${repository}`, index: 0 };
				const wake = (agent: string, index = 0) => sessions.open({ ...startsAt(), agent, restore: { ...restore, index }, orchestrator: { plan: PLAN } });
				expect(await wake("Cursor")).toMatchObject({ outcome: "failed", message: expect.stringContaining("Cursor cannot be the orchestrator.") });
				expect(await wake("Recorder")).toMatchObject({ outcome: "opened", session: { orchestrator: true, prompt: { state: "pending" } } });
				expect(await until(() => recorded() === entered(orchestratorPrompt(PLAN)))).toBe(true);
				expect(await wake("Recorder", 1)).toEqual({ outcome: "failed", message: `${ORCHESTRATOR_RUNS} Nothing was started.` });
			});

			test("rules that cannot be read allow nothing", async () => {
				startOrchestrators({ agentRules: async () => Promise.reject(new Error("unreadable")) });
				expect(await sessions.open({ ...startsAt(), agent: "Recorder", orchestrator: {} })).toMatchObject({ outcome: "failed", message: expect.stringContaining("could not be read") });
				const agent = await openedAgent("Recorder", repository);
				await seen(agent.id, "recorder ready");
				expect(await sessions.plan({ repository, session: agent.id, ...PLAN })).toMatchObject({ outcome: "refused" });
				expect(recorded()).toBe("");
			});

			test("a plan that arrives takes back the word that the starting prompt did not", async () => {
				startOrchestrators({ promptWaitMilliseconds: 40, promptQuietMilliseconds: 5_000 });
				const session = await orchestrator();
				expect(await until(() => sessions.list()[0]?.prompt?.state === "not-sent")).toBe(true);
				await seen(session.id, "recorder ready");
				expect(await sessions.plan({ repository, session: session.id, ...PLAN })).toEqual({ outcome: "pasted" });
				expect(sessions.list()[0]!.prompt).toBeUndefined();
			});

			test("a plan to a running agent of the main checkout sends it the prompt and the plan, and marks it", async () => {
				startOrchestrators();
				const agent = await openedAgent("Recorder", repository);
				expect(agent.orchestrator).toBeUndefined();
				await seen(agent.id, "recorder ready");
				expect(await sessions.plan({ repository, session: agent.id, ...PLAN })).toEqual({ outcome: "pasted" });
				expect(await until(() => recorded() === entered(orchestratorPrompt(PLAN)))).toBe(true);
				expect(sessions.list()[0]).toMatchObject({ orchestrator: true });
				// Another agent there is not the orchestrator while this one runs.
				const other = await openedAgent("Claude Code", repository);
				expect(await sessions.plan({ repository, session: other.id, ...PLAN })).toEqual({ outcome: "refused", message: ORCHESTRATOR_RUNS });
			});

			test("a plan whose Enter did not go leaves the starting prompt for the next one (issue 1557)", async () => {
				const bytes = Buffer.byteLength(bracketedPaste(orchestratorPrompt(PLAN)));
				startOrchestrators({ promptEnterMilliseconds: 400, agents: async () => [...AGENTS, { name: "Late asker", command: "fake-late-asker" }] });
				const script = join(agentsBin(), "fake-late-asker");
				// At its prompt, then asks something as soon as the paste is in, before its Enter.
				writeFileSync(script, `#!/bin/sh\nstty raw -echo\nprintf '\\033[?2004h\\033]7501;?\\033\\\\'\nhead -c ${PROBE_ANSWER.length} > /dev/null\nprintf '\\033]7501;state=idle\\033\\\\asker ready\\r\\n'\nhead -c ${bytes} > /dev/null\nprintf '\\033]7501;state=blocked:kind=permission\\033\\\\asking\\r\\n'\nsleep 1\nprintf '\\033]7501;state=idle\\033\\\\idle again\\r\\n'\nexec cat > "$HOME/recorded"\n`);
				chmodSync(script, 0o755);
				const agent = await openedAgent("Late asker", repository);
				await seen(agent.id, "asker ready");
				expect(await sessions.plan({ repository, session: agent.id, ...PLAN })).toEqual({ outcome: "pasted" });
				await seen(agent.id, "idle again");
				expect(sessions.list()[0]!.briefed).not.toBe(true);
				expect(await sessions.plan({ repository, session: agent.id, ...PLAN })).toEqual({ outcome: "pasted" });
				expect(await until(() => recorded().includes(entered(orchestratorPrompt(PLAN))))).toBe(true);
				expect(await until(() => sessions.list()[0]?.briefed === true)).toBe(true);
			});

			test("no plan is written to an agent that asks something, waits for its prompt, or is not of the main checkout, nor to a shell", async () => {
				startOrchestrators();
				const asking = await openedAgent("Reporter", repository);
				await seen(asking.id, "trust this folder?");
				expect(await sessions.plan({ repository, session: asking.id, ...PLAN })).toEqual({ outcome: "not-ready", message: ORCHESTRATOR_ASKS });
				expect(printed(asking.id)).not.toContain("done");
				await sessions.close(asking.id);
				const starting = await orchestrator();
				expect(await sessions.plan({ repository, session: starting.id, ...PLAN })).toEqual({ outcome: "not-ready", message: PROMPT_STILL_STARTING });
				await sessions.close(starting.id);
				const elsewhere = await openedAgent("Recorder", worktree);
				expect(await sessions.plan({ repository, session: elsewhere.id, ...PLAN })).toMatchObject({ outcome: "not-agent" });
				const shell = await opened(repository);
				expect(await sessions.plan({ repository, session: shell.session.id, ...PLAN })).toMatchObject({ outcome: "not-agent" });
				expect(await sessions.plan({ repository, session: "no-such-session", ...PLAN })).toMatchObject({ outcome: "gone" });
				expect(await sessions.plan({ repository, session: shell.session.id, issues: [], goal: "" })).toMatchObject({ outcome: "refused" });
			});

			test("an agent typed into a terminal gets the plan with no Enter, and a shell it left gets nothing", async () => {
				startOrchestrators();
				const { session } = await opened(repository);
				sessions.markTyped(session.id, { program: "claude", executable: "claude" });
				// The test's shell never asks for bracketed paste: a line break would act as Enter.
				expect(await sessions.plan({ repository, session: session.id, ...PLAN })).toEqual({ outcome: "not-ready", message: PASTE_NOT_READY });
				sessions.write(session.id, "fake-recorder\n");
				await seen(session.id, "recorder ready");
				expect(await sessions.plan({ repository, session: session.id, ...PLAN })).toEqual({ outcome: "pasted", waitsForEnter: true });
				expect(await until(() => recorded() === bracketedPaste(orchestratorPrompt(PLAN)))).toBe(true);
				await Bun.sleep(100);
				expect(recorded()).toBe(bracketedPaste(orchestratorPrompt(PLAN)));
				expect(sessions.list()[0]!.orchestrator).toBeUndefined();
			});

			test("one that ended goes on as a shell that keeps the mark, and another can start", async () => {
				startOrchestrators();
				const leaving = await openedAgent("Leaver", repository);
				await seen(leaving.id, "leaver ready");
				expect(await sessions.plan({ repository, session: leaving.id, ...PLAN })).toMatchObject({ outcome: "not-ready" });
				await sessions.close(leaving.id);
				const first = await orchestrator({ agent: "Claude Leaves" });
				await seen(first.id, "claude args");
				sessions.write(first.id, "\n");
				expect(await until(() => sessions.list().find(session => session.id === first.id)?.kind === "terminal")).toBe(true);
				const shell = sessions.list().find(session => session.id === first.id)!;
				expect(shell.orchestrator).toBe(true);
				expect(sessions.orchestratorAgents()).toEqual([]);
				expect(shell.name).not.toBe("Orchestrator");
				expect((await orchestrator()).orchestrator).toBe(true);
			});
		});

		describe("a prompt chop", () => {
			const prompt = { kind: "prompt" as const, text: PROMPT };
			const sent = `${Buffer.from(`${bracketedPaste(PROMPT)}\r`).toString("hex")} done`;
			const promptOf = (id: string) => sessions.list().find(session => session.id === id)?.prompt;

			async function openedWithPrompt(agent: string) {
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent }, prompt);
				if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
				return result.session;
			}

			test("an agent that never probes gets it once it asked for bracketed paste and went quiet: one paste, then Enter, never on its command line", async () => {
				startWithAgents({ promptQuietMilliseconds: 100, promptEnterMilliseconds: 20 });
				const plain = await openedAgent("Prompted");
				const session = await openedWithPrompt("Prompted");
				expect(session.prompt).toEqual({ state: "pending" });
				// Started exactly as the agent starts without a prompt.
				expect(session.command).toBe(plain.command);
				expect(session.name).toBe("Prompted 2");
				await seen(session.id, " done");
				expect(printed(session.id)).toContain(sent);
				expect(await until(() => promptOf(session.id)?.state === "sent")).toBe(true);
			});

			test("an agent that probes waits while it is blocked, such as on a trust question, and gets it once it says it is idle", async () => {
				startWithAgents({ promptQuietMilliseconds: 50, promptEnterMilliseconds: 20 });
				const session = await openedWithPrompt("Reporter");
				await seen(session.id, "trust this folder?");
				// Quiet long enough for an agent that never probed, but this one is blocked.
				await Bun.sleep(250);
				expect(printed(session.id)).not.toContain("done");
				expect(promptOf(session.id)).toEqual({ state: "pending" });
				await seen(session.id, " done");
				expect(printed(session.id)).toContain(sent);
				expect(await until(() => promptOf(session.id)?.state === "sent")).toBe(true);
			});

			test("a question it starts at can be answered while the prompt waits, which then goes in once (issue 1209)", async () => {
				startWithAgents({ promptQuietMilliseconds: 50, promptEnterMilliseconds: 20 });
				const session = await openedWithPrompt("Truster");
				await seen(session.id, "trust this folder?");
				const answer = () => sessions.answer({ id: session.id, seq: sessions.read(session.id)!.seq, question: "trust", key: "\r" }).outcome;
				expect(await until(() => answer() === "sent")).toBe(true);
				expect(promptOf(session.id)).toEqual({ state: "pending" });
				await seen(session.id, " done");
				expect(printed(session.id)).toContain(sent);
				expect(printed(session.id).split(sent)).toHaveLength(2);
				expect(await until(() => promptOf(session.id)?.state === "sent")).toBe(true);
			});

			test("Amp probes and reports nothing before its first input, so it gets its prompt by bracketed paste and quiet, while an unknown agent that acts the same still waits for idle", async () => {
				startWithAgents({ promptQuietMilliseconds: 100, promptEnterMilliseconds: 20, promptWaitMilliseconds: 1500 });
				const amp = await openedWithPrompt("Amp");
				expect(amp.prompt).toEqual({ state: "pending" });
				await seen(amp.id, " done");
				expect(printed(amp.id)).toContain(sent);
				expect(await until(() => promptOf(amp.id)?.state === "sent")).toBe(true);
				// The same behavior from an agent the registry does not know is a probed agent that never says idle.
				const silent = await openedWithPrompt("Silent");
				await seen(silent.id, "silent ready");
				await Bun.sleep(400);
				expect(printed(silent.id)).not.toContain(" done");
				expect(await until(() => promptOf(silent.id)?.state === "not-sent", 3000)).toBe(true);
				expect(promptOf(silent.id)).toMatchObject({ message: expect.stringContaining("Silent was not ready for the prompt") });
			});

			test("an agent that is never ready gets nothing, and the session says why", async () => {
				startWithAgents({ promptWaitMilliseconds: 300 });
				const session = await openedWithPrompt("Claude Code");
				expect(await until(() => promptOf(session.id)?.state === "not-sent")).toBe(true);
				expect(promptOf(session.id)).toMatchObject({ message: expect.stringContaining("Claude Code was not ready for the prompt") });
				sessions.write(session.id, "after\n");
				await seen(session.id, "fake-claude got after");
				expect(printed(session.id)).not.toContain("Write tests");
			});

			test("an agent that ends first gets nothing, and the session says so", async () => {
				startWithAgents();
				const session = await openedWithPrompt("Claude Code");
				await seen(session.id, "fake-claude in");
				sessions.write(session.id, "\x04");
				expect(await until(() => promptOf(session.id)?.state === "not-sent")).toBe(true);
				expect(promptOf(session.id)).toMatchObject({ message: expect.stringContaining("ended before it was ready") });
			});

			test("never goes to a shell, setup, or a workflow, and never with text a paste must not hold", async () => {
				startWithAgents();
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24 }, prompt)).toMatchObject({ outcome: "failed" });
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, timberWorktreeSetup: {} }, prompt)).toMatchObject({ outcome: "failed" });
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Codex" }, { kind: "prompt", text: "a\x1b[201~b" })).toMatchObject({ outcome: "failed" });
				expect(sessions.list()).toEqual([]);
			});

			test("goes to a running agent at once, as a paste then Enter; a shell, another worktree, or a session that is gone get nothing", async () => {
				startWithAgents({ promptEnterMilliseconds: 20 });
				const agent = await openedAgent("Prompted");
				await seen(agent.id, "paster ready");
				// Another worktree, or the right folder named under another repository.
				expect(sessions.sendPrompt(agent.id, repository, repository, PROMPT)).toMatchObject({ outcome: "not-agent" });
				expect(sessions.sendPrompt(agent.id, unlisted, worktree, PROMPT)).toMatchObject({ outcome: "not-agent" });
				expect(sessions.sendPrompt(agent.id, repository, worktree, PROMPT)).toEqual({ outcome: "pasted" });
				await seen(agent.id, " done");
				expect(printed(agent.id)).toContain(sent);
				const shell = await opened();
				expect(sessions.sendPrompt(shell.session.id, repository, worktree, PROMPT)).toMatchObject({ outcome: "not-agent" });
				expect(sessions.sendPrompt("no-such-session", repository, worktree, PROMPT).outcome).toBe("gone");
				// An agent that has not asked for bracketed paste gets no text with a line break.
				const claude = await openedAgent("Claude Code");
				await seen(claude.id, "fake-claude in");
				expect(sessions.sendPrompt(claude.id, repository, worktree, PROMPT)).toEqual({ outcome: "not-ready", message: PASTE_NOT_READY });
			});

			describe("a phone's files (issue 866)", () => {
				const hexOf = (text: string) => `${Buffer.from(text).toString("hex")} done`;

				test("an agent gets each path as a paste of its own, then the text as one, then Enter later", async () => {
					startWithAgents({ promptEnterMilliseconds: 20 });
					const agent = await openedAgent("Attached");
					await seen(agent.id, "paster ready");
					expect(sessions.sendAttachments(agent.id, ATTACHED_PATHS, "What is in these?")).toEqual({ outcome: "pasted" });
					await seen(agent.id, " done");
					expect(printed(agent.id)).toContain(hexOf(ATTACHED_WITH_TEXT));
				});

				test("with no text, the text paste is skipped and Enter follows the paths", async () => {
					startWithAgents({ promptEnterMilliseconds: 20 });
					const agent = await openedAgent("Attached bare");
					await seen(agent.id, "paster ready");
					expect(sessions.sendAttachments(agent.id, ATTACHED_PATHS, "  \n ")).toEqual({ outcome: "pasted" });
					await seen(agent.id, " done");
					expect(printed(agent.id)).toContain(hexOf(ATTACHED_BARE));
				});

				test("text a paste must not hold writes nothing: the first bytes the agent gets are the next, good, send", async () => {
					startWithAgents({ promptEnterMilliseconds: 20 });
					const agent = await openedAgent("Attached bare");
					await seen(agent.id, "paster ready");
					expect(sessions.sendAttachments(agent.id, ATTACHED_PATHS, "a\x1b[201~b").outcome).toBe("refused");
					expect(sessions.sendAttachments(agent.id, ["/photos/a\x07b.jpg"], "").outcome).toBe("refused");
					expect(sessions.sendAttachments(agent.id, ATTACHED_PATHS, "")).toEqual({ outcome: "pasted" });
					await seen(agent.id, " done");
					expect(printed(agent.id)).toContain(hexOf(ATTACHED_BARE));
				});

				test("an agent still starting gets nothing, and a session that is gone is said to be", async () => {
					startWithAgents();
					const session = await openedWithPrompt("Claude Code");
					expect(sessions.sendAttachments(session.id, ATTACHED_PATHS, "hi")).toEqual({ outcome: "not-ready", message: PROMPT_STILL_STARTING });
					expect(sessions.sendAttachments("no-such-session", ATTACHED_PATHS, "hi").outcome).toBe("gone");
				});

				test("an agent that has not asked for bracketed paste gets nothing, not even a path", async () => {
					startWithAgents({ promptEnterMilliseconds: 20 });
					const claude = await openedAgent("Claude Code");
					await seen(claude.id, "fake-claude in");
					expect(sessions.sendAttachments(claude.id, ATTACHED_PATHS, "hi")).toEqual({ outcome: "not-ready", message: PASTE_NOT_READY });
					sessions.write(claude.id, "after\n");
					await seen(claude.id, "fake-claude got after");
					expect(printed(claude.id)).not.toContain("/photos");
				});

				test("a shell gets one line, the text then the paths with a space quoted, and Enter", async () => {
					startWithAgents({ promptEnterMilliseconds: 20 });
					const shell = await opened();
					expect(sessions.sendAttachments(shell.session.id, ["/tmp/phone files/a b.jpg", "/tmp/plain.jpg"], "echo")).toEqual({ outcome: "pasted" });
					const found = await until(() => /[\r\n]\/tmp\/phone files\/a b\.jpg \/tmp\/plain\.jpg\r\n/.test(printed(shell.session.id)));
					expect(found).toBe(true);
					// What the shell was typed: the quoted path, on the one line with the text.
					expect(printed(shell.session.id)).toContain("echo '/tmp/phone files/a b.jpg' /tmp/plain.jpg");
				});

				test("without Enter (issue 949) an agent gets each path as a paste of its own and nothing after them until a Return is typed", async () => {
					startWithAgents({ promptEnterMilliseconds: 20 });
					const agent = await openedAgent("Attached bare");
					await seen(agent.id, "paster ready");
					expect(sessions.sendAttachments(agent.id, ATTACHED_PATHS, "", false)).toEqual({ outcome: "pasted" });
					// The stand-in says what it got once a Return came: this one is the test's, and the only one.
					sessions.write(agent.id, "\r");
					await seen(agent.id, " done");
					expect(printed(agent.id)).toContain(hexOf(ATTACHED_BARE));
				});

				test("without Enter an agent that has not asked for bracketed paste gets nothing", async () => {
					startWithAgents();
					const claude = await openedAgent("Claude Code");
					await seen(claude.id, "fake-claude in");
					expect(sessions.sendAttachments(claude.id, ATTACHED_PATHS, "", false)).toEqual({ outcome: "not-ready", message: PASTE_NOT_READY });
				});

				test("without Enter a shell gets the quoted path at its cursor, which runs only on a Return", async () => {
					startWithAgents();
					const shell = await opened();
					sessions.write(shell.session.id, "echo got ");
					expect(sessions.sendAttachments(shell.session.id, ["/tmp/phone files/a b.jpg"], "", false)).toEqual({ outcome: "pasted" });
					sessions.write(shell.session.id, "end\r");
					// What was typed shows with its quotes, so the path without them is what ran. A slow shell prints it behind its prompt.
					const found = await until(() => printed(shell.session.id).includes("got /tmp/phone files/a b.jpg end"));
					expect(found).toBe(true);
				});
			});

			test("an agent still waiting for its own prompt takes no other, since it may be on a first-run screen", async () => {
				startWithAgents();
				const session = await openedWithPrompt("Claude Code");
				expect(sessions.sendPrompt(session.id, repository, worktree, "one line")).toEqual({ outcome: "not-ready", message: PROMPT_STILL_STARTING });
				expect(sessions.paste(session.id, "one line")).toEqual({ outcome: "not-ready", message: PROMPT_STILL_STARTING });
			});
		});

		describe("a review for a new agent", () => {
			// The paste, and then "x" typed by the person: an Enter in between would show as 0d.
			const pastedThenX = `${Buffer.from(`${bracketedPaste(PROMPT)}x`).toString("hex")} done`;
			const promptOf = (id: string) => sessions.list().find(session => session.id === id)?.prompt;

			async function openedWithReview(agent: string, review = PROMPT) {
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent, review });
				if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
				return result.session;
			}

			test("is pasted once the agent is ready, as one paste with no Enter, never on its command line", async () => {
				startWithAgents({ promptQuietMilliseconds: 100, promptEnterMilliseconds: 20 });
				const plain = await openedAgent("Prompted");
				const session = await openedWithReview("Prompted");
				expect(session.prompt).toEqual({ state: "pending", what: "review" });
				expect(session.command).toBe(plain.command);
				expect(await until(() => promptOf(session.id)?.state === "sent")).toBe(true);
				expect(promptOf(session.id)).toEqual({ state: "sent", what: "review" });
				// Well past the pause before a prompt's Enter: still nothing after the paste.
				await Bun.sleep(100);
				expect(printed(session.id)).not.toContain(" done");
				sessions.write(session.id, "x");
				await seen(session.id, " done");
				expect(printed(session.id)).toContain(pastedThenX);
			});

			test("waits while the agent is blocked, such as on a trust question, and is pasted once it is idle", async () => {
				startWithAgents({ promptQuietMilliseconds: 50 });
				const session = await openedWithReview("Reporter");
				await seen(session.id, "trust this folder?");
				await Bun.sleep(250);
				expect(promptOf(session.id)).toEqual({ state: "pending", what: "review" });
				expect(await until(() => promptOf(session.id)?.state === "sent")).toBe(true);
				sessions.write(session.id, "x");
				await seen(session.id, " done");
				expect(printed(session.id)).toContain(pastedThenX);
			});

			test("an agent that is never ready, or ends first, gets nothing, and the session says why in a review's words", async () => {
				startWithAgents({ promptWaitMilliseconds: 300 });
				const late = await openedWithReview("Claude Code");
				expect(await until(() => promptOf(late.id)?.state === "not-sent")).toBe(true);
				expect(promptOf(late.id)).toMatchObject({ what: "review", message: expect.stringContaining("Claude Code was not ready for the text") });
				const ended = await openedWithReview("Codex");
				await seen(ended.id, "fake-codex in");
				sessions.write(ended.id, "\x04");
				expect(await until(() => promptOf(ended.id)?.state === "not-sent")).toBe(true);
				expect(promptOf(ended.id)).toMatchObject({ what: "review", message: expect.stringContaining("ended before it was ready for the text") });
			});

			test("goes to a new agent from Settings only, never with text a paste must not hold", async () => {
				startWithAgents();
				const where = { repository, worktree, cols: 80, rows: 24 };
				const refused: OpenTerminalRequest[] = [
					{ ...where, review: PROMPT },
					{ ...where, review: PROMPT, timberWorktreeSetup: {} },
					{ ...where, review: PROMPT, agent: "Codex", arenaAttempt: { arena: "demo", attempt: "codex-1" } },
					{ ...where, review: PROMPT, workflowAgent: { workflow: "review" } },
					{ ...where, review: PROMPT, agent: "Codex", resume: crypto.randomUUID() },
					{ ...where, review: PROMPT, agent: "Codex", restore: { worktree: "w", index: 0 } },
					{ ...where, review: "a\x1b[201~b", agent: "Codex" },
					{ ...where, review: "x".repeat(100_001), agent: "Codex" },
				];
				for (const request of refused) expect(await sessions.open(request)).toMatchObject({ outcome: "failed" });
				expect(await sessions.open({ ...where, review: PROMPT, agent: "Codex" }, { kind: "prompt", text: PROMPT })).toMatchObject({ outcome: "failed" });
				expect(sessions.list()).toEqual([]);
			});

			test("an agent still waiting to paste its review takes no other paste or prompt", async () => {
				startWithAgents();
				const session = await openedWithReview("Claude Code");
				expect(sessions.paste(session.id, "one line")).toEqual({ outcome: "not-ready", message: PROMPT_STILL_STARTING });
				expect(sessions.sendPrompt(session.id, repository, worktree, "one line")).toEqual({ outcome: "not-ready", message: PROMPT_STILL_STARTING });
			});
		});

		test("an agent named as other programs are too is known by the file it leads to, and still starts as found", async () => {
			// As Cursor's installer and Grok Build's each put an `agent` on the PATH, linked to a file of their own.
			const linked = (folder: string, file: string) => {
				const target = join(root, folder, file);
				mkdirSync(join(root, folder, "bin"), { recursive: true });
				writeFileSync(target, `#!/bin/sh\nprintf '%s ready\\n' "$(basename "$0")"\nread line\n`);
				chmodSync(target, 0o755);
				symlinkSync(target, join(root, folder, "bin", "agent"));
				return join(root, folder, "bin", "agent");
			};
			const cursor = linked("cursor-agent", "cursor-agent");
			const grok = linked("grok", "grok-1.0.92-linux-x86_64");
			startWithAgents({ agents: async () => [{ name: "Cursor CLI", command: cursor }, { name: "Other", command: grok }] });
			const one = await openedAgent("Cursor CLI");
			const other = await openedAgent("Other");
			expect(one).toMatchObject({ kind: "agent", shell: cursor, program: "cursor" });
			expect(other.shell).toBe(grok);
			expect(other.program).toBeUndefined();
			expect(sessions.running().map(session => session.program).sort()).toEqual(["cursor", null]);
			// Started by the name it was found as, which such a program may read.
			await seen(one.id, "agent ready");
		});

		describe("an agent that ends by itself", () => {
			const fallen = (id: string) => until(() => sessions.list().find(session => session.id === id)?.kind === "terminal");
			const changesOf = (id: string) => changes.filter(change => change.id === id);

			test("goes on as a shell in the worktree's folder, in the same session, with what it printed above", async () => {
				startWithAgents();
				const quitter = await openedAgent("Quitter");
				expect(await fallen(quitter.id)).toBe(true);
				const session = sessions.list()[0]!;
				expect(session).toMatchObject({
					id: quitter.id, name: "Terminal", kind: "terminal", path: worktree, shell: "/bin/sh", state: { kind: "running" }, status: null, children: [],
					endedAgent: { name: "Quitter", agent: "Quitter", program: null, resumable: null, conversation: null, exitCode: 3, signal: null },
				});
				expect(session.endedAgent!.command).toContain("fake-quitter");
				expect(session.command).not.toContain("fake-quitter");
				expect(printed(quitter.id)).toContain("quitter-out");
				expect(printed(quitter.id)).toContain(`Quitter exited with code 3. This is now a shell in ${worktree}.`);
				// The shell is the person's, in the worktree's folder.
				await run(quitter.id, "pwd", `${worktree}\r\n`);
				// The person's shell took the session over in one change, and the session never showed as exited.
				expect(changesOf(quitter.id).filter(change => change.session?.state.kind === "exited")).toEqual([]);
				expect(changesOf(quitter.id).filter(change => change.session?.kind === "terminal")).toHaveLength(1);
				expect(sessions.liveCount()).toBe(1);
				expect(sessions.leaders()).toHaveLength(1);
				expect(sessions.read(quitter.id)!.data).toContain("quitter-out");
			});

			test("keeps the conversation of Claude Code, and then is a terminal that restarts as one", async () => {
				const ID = "dddddddd-0000-4000-8000-000000000004";
				startWithAgents({ conversations: { exists: () => false, newId: () => ID } });
				const claude = await openedAgent("Claude Leaves");
				expect(sessions.running()).toMatchObject([{ kind: "agent", agent: "Claude Leaves", resumable: "claude", program: "claude", conversation: ID }]);
				await seen(claude.id, `claude args [--session-id] [${ID}]`);
				sessions.write(claude.id, "bye\n");
				expect(await fallen(claude.id)).toBe(true);
				expect(sessions.list()[0]!.endedAgent).toMatchObject({ name: "Claude Leaves", agent: "Claude Leaves", program: "claude", resumable: "claude", conversation: ID, exitCode: 0 });
				expect(sessions.liveCount()).toBe(1);
				expect(sessions.running()).toMatchObject([{ id: claude.id, kind: "terminal", agent: null, resumable: null, program: null, conversation: null, name: null }]);
			});

			test("never starts a shell when the session is closed meanwhile, by close or by killAll", async () => {
				startWithAgents();
				const closed = await openedAgent("Leaver");
				await seen(closed.id, "leaver ready");
				sessions.write(closed.id, "go\n");
				await sessions.close(closed.id);
				const killed = await openedAgent("Leaver");
				await seen(killed.id, "leaver ready");
				sessions.write(killed.id, "go\n");
				sessions.killAll();
				await Bun.sleep(600);
				expect(sessions.list()).toEqual([]);
				expect(changes.filter(change => change.session?.kind === "terminal")).toEqual([]);
				expect(changesOf(closed.id).at(-1)).toEqual({ id: closed.id, session: null });
			});

			test("takes a numbered terminal's name, and keeps one the person gave", async () => {
				startWithAgents();
				const plain = await sessions.open({ repository, worktree, cols: 80, rows: 24 });
				if (plain.outcome !== "opened") throw new Error(JSON.stringify(plain));
				const quitter = await openedAgent("Quitter");
				expect(await fallen(quitter.id)).toBe(true);
				// "Terminal" is taken by the plain terminal, so the shell that the agent left is "Terminal 2".
				expect(sessions.list().find(session => session.id === quitter.id)?.name).toBe("Terminal 2");
				const named = await openedAgent("Quitter");
				sessions.rename(named.id, "my agent");
				expect(await fallen(named.id)).toBe(true);
				expect(sessions.list().find(session => session.id === named.id)?.name).toBe("my agent");
				expect(sessions.running().find(session => session.id === named.id)?.name).toBe("my agent");
				expect(sessions.running().find(session => session.id === quitter.id)?.name).toBeNull();
			});

			test("stays exited when the shell ends later, with the agent's end kept", async () => {
				startWithAgents();
				const quitter = await openedAgent("Quitter");
				expect(await fallen(quitter.id)).toBe(true);
				sessions.write(quitter.id, "exit 5\r");
				expect(await until(() => sessions.list()[0]?.state.kind === "exited")).toBe(true);
				await Bun.sleep(300);
				expect(sessions.list()).toHaveLength(1);
				expect(sessions.list()[0]).toMatchObject({ kind: "terminal", state: { kind: "exited", exitCode: 5, signal: null }, endedAgent: { exitCode: 3 } });
				expect(sessions.liveCount()).toBe(0);
				expect(sessions.running()).toEqual([]);
			});

			test("drops a prompt it never sent, and nothing it was to be sent reaches the shell", async () => {
				startWithAgents();
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Quitter" }, { kind: "prompt", text: PROMPT });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(await fallen(result.session.id)).toBe(true);
				await Bun.sleep(400);
				expect(sessions.list()[0]!.prompt).toMatchObject({ state: "not-sent" });
				expect(printed(result.session.id)).not.toContain("Write tests");
				expect(sessions.list()[0]!.state).toEqual({ kind: "running" });
			});

			test.skipIf(!linux)("leaves nothing behind when closed: what the agent left running ends with the session", async () => {
				startWithAgents();
				const agent = await openedAgent("Nohupper");
				await seen(agent.id, "nohupper pid:");
				const pid = Number(/pid:(\d+)/.exec(printed(agent.id))![1]);
				sessions.write(agent.id, "go\n");
				expect(await fallen(agent.id)).toBe(true);
				await Bun.sleep(300);
				expect(alive(pid)).toBe(true);
				await sessions.close(agent.id);
				expect(await until(() => !alive(pid))).toBe(true);
			});

			/** A pretend Timber that prints and exits with 2, whatever it is asked to run. */
			function failingTimber(): NonNullable<TerminalDependencies["timber"]> {
				const bin = join(root, "setup bin");
				mkdirSync(bin, { recursive: true });
				const timber = join(bin, "timber");
				writeFileSync(timber, "#!/bin/sh\necho setup-out\nexit 2\n");
				chmodSync(timber, 0o755);
				return async () => ({ state: "ready", source: "path", path: timber, version: "0.5.7" });
			}

			test("happens to a worktree's setup too, which keeps its name and how it ended, not an agent's mark (issue 885)", async () => {
				startWithAgents({ timber: failingTimber() });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, timberWorktreeSetup: {} });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(await until(() => sessions.list()[0]?.endedSetup !== undefined)).toBe(true);
				expect(sessions.list()[0]).toMatchObject({ id: result.session.id, kind: "terminal", name: "Setup", state: { kind: "running" }, endedSetup: { command: result.session.command, exitCode: 2, signal: null } });
				expect(sessions.list()[0]!.endedAgent).toBeUndefined();
				// It counts as a running terminal, and is saved as one with no name of its own, so a restart brings it back as a Terminal.
				expect(sessions.running()).toEqual([expect.objectContaining({ id: result.session.id, kind: "terminal", name: null })]);
			});

			test("never happens to another Timber command, such as resolving a rebase, which stays exited", async () => {
				startWithAgents({ timber: failingTimber(), rebasePaused: async () => true });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, timberRebaseResolve: {} });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(await until(() => sessions.list()[0]?.state.kind === "exited")).toBe(true);
				await Bun.sleep(300);
				expect(sessions.list()[0]).toMatchObject({ kind: "timber", state: { kind: "exited", exitCode: 2 } });
				expect(sessions.list()[0]!.endedSetup).toBeUndefined();
			});

			test("leaves setup ended as before when the shell cannot start", async () => {
				const real = startPseudoTerminal(process.platform)!;
				let starts = 0;
				startWithAgents({
					timber: failingTimber(),
					startTerminal: options => {
						starts += 1;
						if (starts > 1) throw new Error("No shell here");
						return real(options);
					},
				});
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, timberWorktreeSetup: {} });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(await until(() => sessions.list()[0]?.state.kind === "exited")).toBe(true);
				expect(sessions.list()[0]).toMatchObject({ kind: "timber", name: "Setup", state: { kind: "exited", exitCode: 2 } });
				expect(sessions.list()[0]!.endedSetup).toBeUndefined();
			});
		});

		/** Whether a pretend agent of this temporary folder still runs. */
		function running(name: string): boolean {
			return Bun.spawnSync(["pgrep", "-f", join(root, "agent bin", name)], { stdout: "pipe" }).exitCode === 0;
		}

		describe("timber rebase --resolve (issue 718)", () => {
			/** A pretend Timber that writes each argument it got to `args`, ended by a NUL, as no shell would leave them. */
			function argvTimber(): { path: string; args: () => string[] } {
				const bin = mkdtempSync(join(root, "resolve bin "));
				const path = join(bin, "timber");
				const out = join(bin, "args");
				writeFileSync(path, `#!/bin/sh\nprintf '%s\\0' "$@" > '${out}'\necho resolve-ran\n`);
				chmodSync(path, 0o755);
				return { path, args: () => existsSync(out) ? readFileSync(out, "utf8").split("\0").slice(0, -1) : [] };
			}

			test("runs the Timber found, by its arguments, with a hostile note as one argument no shell reads", async () => {
				const timber = argvTimber();
				startWithAgents({ timber: async () => ({ state: "ready", source: "path", path: timber.path, version: "0.5.7" }), rebasePaused: async () => true });
				const note = "Keep \"both\" sides; don't run $(touch pwned) or `touch pwned2`\n-x --base main";
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, timberRebaseResolve: { note } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(result.session).toMatchObject({ kind: "timber", name: "Resolve" });
				expect(await until(() => timber.args().length > 0)).toBe(true);
				expect(timber.args()).toEqual(["rebase", "--resolve", `--resolve-note=${note}`, "--", worktree]);
				expect(existsSync(join(worktree, "pwned")) || existsSync(join(worktree, "pwned2"))).toBe(false);
			});

			test("a blank note leaves --resolve-note out", async () => {
				const timber = argvTimber();
				startWithAgents({ timber: async () => ({ state: "ready", source: "path", path: timber.path, version: "0.5.7" }), rebasePaused: async () => true });
				expect((await sessions.open({ repository, worktree, cols: 80, rows: 24, timberRebaseResolve: {} })).outcome).toBe("opened");
				expect(await until(() => timber.args().length > 0)).toBe(true);
				expect(timber.args()).toEqual(["rebase", "--resolve", "--", worktree]);
			});

			test("with no rebase paused, as Git says in the worktree, Timber is not started, since it would start a new rebase", async () => {
				const timber = argvTimber();
				startWithAgents({ timber: async () => ({ state: "ready", source: "path", path: timber.path, version: "0.5.7" }) });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, timberRebaseResolve: {} });
				expect(result).toEqual({ outcome: "failed", message: `No rebase is paused in ${worktree} now, so Timber was not asked to resolve one. Nothing was started.` });
				expect(sessions.list()).toEqual([]);
			});

			test("no usable Timber, a note Timber would refuse, or anything else asked beside it starts nothing", async () => {
				const timber = argvTimber();
				startWithAgents({ rebasePaused: async () => true });
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, timberRebaseResolve: {} })).toMatchObject({ outcome: "not-configured" });
				startWithAgents({ timber: async () => ({ state: "ready", source: "path", path: timber.path, version: "0.5.7" }), rebasePaused: async () => true });
				for (const extra of [{ agent: "Claude Code" }, { timberWorktreeSetup: {} }, { name: "mine" }, { timberRebaseResolve: { note: "x".repeat(4001) } }, { timberRebaseResolve: { note: 7 as never } }]) {
					expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, timberRebaseResolve: {}, ...extra })).toMatchObject({ outcome: "failed" });
				}
				expect(sessions.list()).toEqual([]);
				expect(timber.args()).toEqual([]);
			});

			/** A pretend Timber that runs this script body, in a folder of its own. */
			function scriptedTimber(body: string): string {
				const path = join(mkdtempSync(join(root, "resolve bin ")), "timber");
				writeFileSync(path, `#!/bin/sh\n${body}\n`);
				chmodSync(path, 0o755);
				return path;
			}

			test("one that ends keeps Timber's message and says how it ended below it, and stays ended (issue 1004)", async () => {
				const path = scriptedTimber("echo 'error: The rebase is still paused with unmerged paths' >&2\nexit 1");
				startWithAgents({ timber: async () => ({ state: "ready", source: "path", path, version: "0.5.7" }), rebasePaused: async () => true });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, timberRebaseResolve: {} });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(await until(() => sessions.list()[0]?.state.kind === "exited")).toBe(true);
				const text = printed(result.session.id);
				expect(text).toContain("Timber exited with code 1. Its message is above.");
				expect(text.indexOf("Timber exited with code 1")).toBeGreaterThan(text.indexOf("error: The rebase is still paused"));
				expect(sessions.list()[0]).toMatchObject({ kind: "timber", name: "Resolve", state: { kind: "exited", exitCode: 1 } });
			});
		});

		describe("arena attempts", () => {
			const wanted = { arena: "demo", attempt: "codex-1" };
			type Launch = Awaited<ReturnType<NonNullable<TerminalDependencies["arenaLaunch"]>>>;

			function startWithLaunch(launch: Launch) {
				const asked: unknown[] = [];
				startWithAgents({
					environment: { PATH: `${join(root, "agent bin")}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8", TIMBER_WORKFLOW: "inherited" },
					arenaLaunch: async request => {
						asked.push(request);
						return launch;
					},
				});
				return asked;
			}

			test("an attempt's agent starts with exactly the program, folder, and environment Timber gives, named after its label", async () => {
				const asked = startWithLaunch({
					outcome: "ready", argv: ["fake-arena-agent", "--task file", "/private/task.txt"], cwd: worktree,
					environment: { TIMBER_ARENA: "demo", TIMBER_ATTEMPT: "codex-1" }, unset: ["TIMBER_WORKFLOW"],
				});
				// This pretend agent also prints what it got from the environment.
				const script = join(root, "agent bin", "fake-arena-agent");
				writeFileSync(script, `#!/bin/sh\nprintf 'fake-arena-agent in %s args' "$(pwd)"\nfor arg in "$@"; do printf ' [%s]' "$arg"; done\necho\necho "arena=$TIMBER_ARENA attempt=$TIMBER_ATTEMPT workflow=\${TIMBER_WORKFLOW-unset}"\nwhile read line; do echo "got $line"; done\n`);
				chmodSync(script, 0o755);
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: wanted });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(asked).toEqual([{ repository, worktree, ...wanted }]);
				expect(result.session).toMatchObject({ kind: "agent", name: "codex-1", path: worktree, shell: script });
				// Running, it is an attempt's agent, which a pick that moves the winner puts to sleep as typed, and which the save at quit keeps under its label (issue 791).
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ attempt: true, label: "codex-1", name: null });
				await seen(result.session.id, "workflow=unset");
				expect(printed(result.session.id)).toContain(`fake-arena-agent in ${worktree} args [--task file] [/private/task.txt]`);
				expect(printed(result.session.id)).toContain("arena=demo attempt=codex-1 workflow=unset");
			});

			test("an attempt of Claude Code starts in a new conversation Timber gave it, before its task (issue 1043)", async () => {
				startWithLaunch({ outcome: "ready", argv: ["claude", "Read the task"], cwd: worktree, environment: {}, unset: [] });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: wanted });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ attempt: true, program: "claude", resumable: "claude" });
				const { conversation } = sessions.running().find(session => session.id === result.session.id)!;
				expect(conversation).toMatch(/^[0-9a-f-]{36}$/);
				expect(result.session.command).toContain(`--session-id ${conversation} 'Read the task'`);
			});

			test("an attempt of Grok Build, OpenCode, or Copilot CLI is that agent's session, for its mark", async () => {
				// Each pretend agent is named as the real one, and takes the prompt as Timber passes it to that tool.
				const prompts: Record<string, string[]> = {
					grok: ["--model", "grok-5", "--", "Read the task"],
					opencode: ["--model", "provider/model", "--prompt=Read the task"],
					copilot: ["--model", "gpt-6", "--interactive=Read the task"],
				};
				for (const [tool, rest] of Object.entries(prompts)) {
					const script = join(root, "agent bin", tool);
					writeFileSync(script, "#!/bin/sh\nwhile read line; do :; done\n");
					chmodSync(script, 0o755);
					startWithLaunch({ outcome: "ready", argv: [tool, ...rest], cwd: worktree, environment: { TIMBER_ARENA: "demo", TIMBER_ATTEMPT: `${tool}-1` }, unset: [] });
					const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: { arena: "demo", attempt: `${tool}-1` } });
					if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
					expect(result.session).toMatchObject({ kind: "agent", name: `${tool}-1`, shell: script, program: tool });
				}
			});

			test("an attempt of Qwen Code or Pi is that agent's session, for its mark", async () => {
				// The arguments are those Timber 0.5.1 gives each tool: Qwen Code takes the task interactively, Pi after `--`.
				const prompts: Record<string, string[]> = {
					qwen: ["--model", "qwen3-coder", "--prompt-interactive=Read the task"],
					pi: ["--model", "deepseek/deepseek-v4-pro", "--", "Read the task"],
				};
				for (const [tool, rest] of Object.entries(prompts)) {
					const script = join(root, "agent bin", tool);
					writeFileSync(script, "#!/bin/sh\nwhile read line; do :; done\n");
					chmodSync(script, 0o755);
					startWithLaunch({ outcome: "ready", argv: [tool, ...rest], cwd: worktree, environment: { TIMBER_ARENA: "demo", TIMBER_ATTEMPT: `${tool}-1` }, unset: [] });
					const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: { arena: "demo", attempt: `${tool}-1` } });
					if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
					expect(result.session).toMatchObject({ kind: "agent", name: `${tool}-1`, shell: script, program: tool });
				}
			});

			test("an attempt of Antigravity CLI runs agy with exactly Timber's arguments, in the person's own home, and the app adds no credential or account", async () => {
				// The arguments and environment Timber 0.5.2 gave an antigravity attempt (tests/fixtures/timber-arena/launch-antigravity.json).
				const argv = ["agy", "--model", "gemini-pro-orchestrator", "--effort", "high", "--prompt-interactive=Read the task instructions from the UTF-8 file at \"/private/task.txt\"."];
				const environment = { TIMBER_TASK_FILE: "/private/task.txt", TIMBER_ARENA: "demo", TIMBER_ATTEMPT: "antigravity-1", TIMBER_REPO: repository, TIMBER_WORKTREE: worktree, TIMBER_BRANCH: "arena/demo/antigravity-1" };
				startWithLaunch({ outcome: "ready", argv, cwd: worktree, environment, unset: ["TIMBER_TASK_ID", "TIMBER_WORKFLOW"] });
				// A stand-in agy that writes what it got, one argument and one environment name per line, then waits as the real one does.
				const report = join(root, "agy-report");
				const agy = join(root, "agent bin", "agy");
				writeFileSync(agy, `#!/bin/sh\nfor arg in "$@"; do printf 'arg %s\\n' "$arg"; done > "${report}.tmp"\nprintf 'home %s\\n' "$HOME" >> "${report}.tmp"\nenv | sed -n 's/^\\([A-Za-z_][A-Za-z0-9_]*\\)=.*/name \\1/p' >> "${report}.tmp"\nmv "${report}.tmp" "${report}"\nwhile read line; do :; done\n`);
				chmodSync(agy, 0o755);
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: { arena: "demo", attempt: "antigravity-1" } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(result.session).toMatchObject({ kind: "agent", name: "antigravity-1", shell: agy, program: "antigravity" });
				expect(await until(() => existsSync(report))).toBe(true);
				const lines = readFileSync(report, "utf8").split("\n").filter(line => line !== "");
				// No word added or dropped: the app passes no account, token, or flag of its own.
				expect(lines.filter(line => line.startsWith("arg ")).map(line => line.slice(4))).toEqual(argv.slice(1));
				// The person's own home, as the app was given it: no home or profile of its own for an attempt.
				expect(lines.filter(line => line.startsWith("home "))).toEqual([`home ${root}`]);
				const names = lines.filter(line => line.startsWith("name ")).map(line => line.slice(5));
				for (const name of Object.keys(environment)) expect(names).toContain(name);
				const given = ["PATH", "HOME", "SHELL", "PS1", "LANG"];
				const added = names.filter(name => !given.includes(name));
				expect(added.filter(name => /TOKEN|KEY|CREDENTIAL|SECRET|ACCOUNT|AUTH|OAUTH|GEMINI|GOOGLE|ANTIGRAVITY|CONFIG/i.test(name))).toEqual([]);
				expect(names).not.toContain("TIMBER_WORKFLOW");
			});

			test("an attempt of Amp, which ends after its one turn, goes on as a shell that keeps its mark and what it printed", async () => {
				startWithLaunch({ outcome: "ready", argv: ["amp", "--model", "openai/gpt-6-astra", "--execute", "Read the task"], cwd: worktree, environment: { TIMBER_ARENA: "demo", TIMBER_ATTEMPT: "amp-1" }, unset: [] });
				// In place of the suite's silent Amp, which starting the sessions wrote: this one does its turn and ends.
				const amp = join(root, "agent bin", "amp");
				writeFileSync(amp, "#!/bin/sh\necho amp-turn-done\n");
				chmodSync(amp, 0o755);
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: { arena: "demo", attempt: "amp-1" } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(result.session).toMatchObject({ kind: "agent", name: "amp-1", shell: amp, program: "amp" });
				expect(await until(() => sessions.list().find(session => session.id === result.session.id)?.kind === "terminal")).toBe(true);
				const after = sessions.list().find(session => session.id === result.session.id)!;
				expect(after.endedAgent).toMatchObject({ program: "amp", exitCode: 0 });
				expect(after.state.kind).toBe("running");
				expect(sessions.read(result.session.id)!.data).toContain("amp-turn-done");
			});

			test("a manual attempt, Timber's refusal, or another folder starts nothing", async () => {
				startWithLaunch({ outcome: "no-agent" });
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: wanted })).toMatchObject({ outcome: "not-configured", message: expect.stringContaining("manual attempt") });
				startWithLaunch({ outcome: "failed", message: "No attempt. Nothing was started." });
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: wanted })).toEqual({ outcome: "failed", message: "No attempt. Nothing was started." });
				startWithLaunch({ outcome: "ready", argv: ["fake-codex"], cwd: repository, environment: {}, unset: [] });
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: wanted })).toMatchObject({ outcome: "failed", message: expect.stringContaining(`not ${worktree}`) });
				expect(sessions.list()).toEqual([]);
			});

			test("names that could read as options, or an attempt with another kind of session, are refused before Timber is asked", async () => {
				const asked = startWithLaunch({ outcome: "no-agent" });
				expect((await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: { arena: "--x", attempt: "codex-1" } })).outcome).toBe("failed");
				expect((await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: wanted, agent: "Codex" })).outcome).toBe("failed");
				expect(asked).toEqual([]);
			});

			test("an attempt goes only where a terminal may go", async () => {
				startWithLaunch({ outcome: "ready", argv: ["fake-codex"], cwd: unlisted, environment: {}, unset: [] });
				const result = await sessions.open({ repository, worktree: unlisted, cols: 80, rows: 24, arenaAttempt: wanted });
				expect(result.outcome === "not-listed" && result.message).toContain("codex-1 was not started.");
			});

			test("an attempt whose agent ends goes on as a shell in its chip, named as a terminal", async () => {
				startWithLaunch({ outcome: "ready", argv: ["fake-quitter"], cwd: worktree, environment: { TIMBER_ARENA: "demo" }, unset: [] });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: wanted });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(await until(() => sessions.list()[0]?.kind === "terminal")).toBe(true);
				expect(sessions.list()[0]).toMatchObject({ id: result.session.id, name: "Terminal", state: { kind: "running" }, endedAgent: { name: "codex-1", agent: null, exitCode: 3 } });
				expect(printed(result.session.id)).toContain("codex-1 exited with code 3.");
				// The shell left is no attempt's agent.
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ attempt: false, label: null });
				// The shell does not get the attempt's own environment changes.
				sessions.write(result.session.id, "echo arena=${TIMBER_ARENA-unset}\r");
				expect(await until(() => printed(result.session.id).includes("arena=unset\r\n"))).toBe(true);
			});
		});

		describe("a workflow's own agent (issue 640)", () => {
			const listing = (agent: unknown) => async () => ({ ok: true, workflows: [{ name: "loop-review", description: null, agent }] }) as WorkflowList;

			const GIVEN = "eeeeeeee-0000-4000-8000-000000001043";

			test("is marked with its workflow and keeps its chip's name, until it ends and a shell goes on", async () => {
				sessions = startWithAgents({ workflows: listing({ kind: "command", command: "claude", args: ["/loop-review"] }), conversations: { exists: () => false, newId: () => GIVEN } });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review" } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(result.session).toMatchObject({ kind: "agent", name: "loop-review", program: "claude" });
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ workflow: "loop-review", name: "loop-review", agent: null, program: "claude", attempt: false });
				await seen(result.session.id, `claude args [--session-id] [${GIVEN}] [/loop-review]`);
				sessions.write(result.session.id, "bye\r");
				expect(await until(() => sessions.list()[0]?.kind === "terminal")).toBe(true);
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ workflow: null, name: null });
			});

			test("Claude Code with a prompt starts in a new conversation Timber gave it, shown in its command and kept on the session (issue 1043)", async () => {
				sessions = startWithAgents({ workflows: listing({ kind: "command", command: "claude", args: ["/implement ABU-1162"] }), conversations: { exists: () => false, newId: () => GIVEN } });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review" } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(result.session.command).toEndWith(`agent bin/claude' --session-id ${GIVEN} '/implement ABU-1162'`);
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ workflow: "loop-review", program: "claude", resumable: "claude", conversation: GIVEN });
				await seen(result.session.id, `claude args [--session-id] [${GIVEN}] [/implement ABU-1162]`);
			});

			test("a subcommand, an option that picks a conversation, or an agent that takes no new id starts as Timber gave it (issue 1043)", async () => {
				for (const [command, args] of [["claude", ["mcp", "list"]], ["claude", ["--continue"]], ["claude", ["-p", "fix it"]], ["fake-codex", ["/review"]]] as const) {
					sessions = startWithAgents({ workflows: listing({ kind: "command", command, args: [...args] }), conversations: { exists: () => false, newId: () => GIVEN } });
					const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review" } });
					if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
					expect(result.session.command).not.toContain(GIVEN);
					expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ workflow: "loop-review", resumable: null, conversation: null });
					await sessions.closeAll();
				}
			});

			test("the model and effort chosen go to the workflow's own command, as its command shows (issue 1226)", async () => {
				sessions = startWithAgents({ workflows: listing({ kind: "command", command: "claude", args: ["/implement"] }), conversations: { exists: () => false, newId: () => GIVEN } });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review" }, model: "haiku", effort: "high" });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(result.session.command).toEndWith(`agent bin/claude' --session-id ${GIVEN} /implement --model haiku --effort high`);
				await seen(result.session.id, `claude args [--session-id] [${GIVEN}] [/implement] [--model] [haiku] [--effort] [high]`);
			});

			test("a picked agent from Settings gets a new conversation, and the prompt waits to be pasted (issue 1043)", async () => {
				sessions = startWithAgents({ workflows: listing({ kind: "not-set" }), conversations: { exists: () => false, newId: () => GIVEN } });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review", agent: "Claude Leaves", override: true, prompt: "/loop-review" } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(result.session).toMatchObject({ kind: "agent", prompt: { state: "pending" } });
				expect(result.session.command).toContain(`--session-id ${GIVEN}`);
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ workflow: null, agent: "Claude Leaves", resumable: "claude", conversation: GIVEN });
			});

			test("a start that says what was shown starts only while the workflow still sets that (issue 918)", async () => {
				sessions = startWithAgents({ workflows: listing({ kind: "command", command: "claude", args: ["/loop-review"] }) });
				const changed = { outcome: "not-configured", message: "The agent of the loop-review workflow changed after it was shown. Nothing was started." } as const;
				for (const workflowAgent of [{ workflow: "loop-review", shown: "claude /other" }, { workflow: "loop-review", agent: "Claude Code", shown: null }]) {
					expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent })).toEqual(changed);
				}
				expect(sessions.list()).toEqual([]);
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review", shown: "claude /loop-review" } })).toMatchObject({ outcome: "opened", session: { name: "loop-review" } });
			});

			test("an override starts the picked agent from Settings and never reads the workflow (issue 769)", async () => {
				let reads = 0;
				sessions = startWithAgents({ workflows: async () => (reads += 1, { ok: true, workflows: [{ name: "loop-review", description: null, agent: { kind: "command", command: "claude", args: ["/loop-review"] } }] }) });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review", agent: "Claude Code", override: true } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(reads).toBe(0);
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ workflow: null, agent: "Claude Code" });
			});

			test("an override's prompt waits to be sent to the picked agent, as a prompt chop does", async () => {
				sessions = startWithAgents({ workflows: listing({ kind: "command", command: "claude", args: ["/loop-review"] }) });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review", agent: "Claude Code", override: true, prompt: "/loop-review" } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(result.session).toMatchObject({ kind: "agent", prompt: { state: "pending" } });
				expect(result.session.prompt).not.toHaveProperty("what");
			});

			test("a workflow that starts an agent from Settings is no workflow's own agent", async () => {
				sessions = startWithAgents({ workflows: listing({ kind: "not-set" }) });
				const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review", agent: "Claude Code" } });
				if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
				expect(sessions.running().find(session => session.id === result.session.id)).toMatchObject({ workflow: null, agent: "Claude Code", name: null });
			});
		});
	});

	describe("sessions that come back after a restart", () => {
		const NEW = "aaaaaaaa-0000-4000-8000-000000000001";
		const OLD = "bbbbbbbb-0000-4000-8000-000000000002";
		const GONE = "cccccccc-0000-4000-8000-000000000003";
		const NOTE = "The saved conversation was not found, so";
		/** Which agent each layout of conversation folders is, as the checks are written down. */
		const STORE_AGENT: Record<ConversationStore, string> = { "claude-projects": "claude", "codex-sessions": "codex", "grok-sessions": "grok", "cursor-chats": "cursor", "qwen-projects": "qwen", "pi-sessions": "pi" };

		/** Pretend `claude`, `codex`, `grok`, `cursor-agent`, and `timber` that print their arguments, then wait as a shell. */
		function resumeBin(): string {
			const bin = join(root, "resume bin");
			mkdirSync(bin, { recursive: true });
			for (const name of ["claude", "codex", "grok", "cursor-agent", "qwen", "pi", "amp", "timber"]) {
				writeFileSync(join(bin, name), `#!/bin/sh\necho "ARGS:$*"\n[ -z "$CLAUDE_CODE_EFFORT_LEVEL" ] || echo "EFFORT_VARIABLE:$CLAUDE_CODE_EFFORT_LEVEL"\nexec /bin/sh\n`);
				chmodSync(join(bin, name), 0o755);
			}
			return bin;
		}

		function startResumable(agents = [{ name: "Claude Code", command: "claude --model opus" }, { name: "Codex", command: "codex" }, { name: "Aider", command: "/bin/sh" }], variables: Record<string, string> = {}) {
			const bin = resumeBin();
			const existing = new Set([OLD]);
			const asked: string[] = [];
			start({
				environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8", ...variables },
				agents: async () => agents,
				timber: async () => ({ state: "ready", source: "path", path: join(bin, "timber"), version: "0.1.1" }),
				conversations: {
					exists: (store, id) => (asked.push(`${STORE_AGENT[store]}:${id}`), existing.has(id)),
					newId: () => NEW,
				},
				now: () => 1234,
			});
			return { asked };
		}

		async function openWith(extra: { agent?: string; resume?: string; name?: string; timberWorktreeSetup?: Record<string, never>; restore?: unknown }) {
			const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, ...extra } as OpenTerminalRequest);
			if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
			return result.session;
		}

		const shows = async (id: string, text: string) => {
			const found = await until(() => printed(id).includes(text));
			if (!found) throw new Error(`Did not see ${text}. Printed: ${JSON.stringify(printed(id))}`);
		};

		test("a fresh Claude Code gets an id of the app's choosing", async () => {
			startResumable();
			const session = await openWith({ agent: "Claude Code" });
			await shows(session.id, `ARGS:--session-id ${NEW} --model opus`);
			expect(session.command).toBe(`'${join(root, "resume bin", "claude")}' --session-id ${NEW} --model opus`);
			expect(sessions.running()).toEqual([{ id: session.id, worktree: `id:${worktree}`, path: worktree, kind: "agent", agent: "Claude Code", resumable: "claude", program: "claude", conversation: NEW, conversationFolder: join(root, ".claude"), startedAt: 1234, name: null, restored: null, pid: expect.any(Number), typed: null, attempt: false, label: null, workflow: null }]);
		});

		test("a model and effort chosen for the agent go after its own words, fresh and again", async () => {
			startResumable();
			const where = { repository, worktree, cols: 80, rows: 24, agent: "Claude Code" };
			const chosen = { effort: "max" };
			const fresh = await sessions.open({ ...where, ...chosen });
			if (fresh.outcome !== "opened") throw new Error(JSON.stringify(fresh));
			await shows(fresh.session.id, `ARGS:--session-id ${NEW} --model opus --effort max`);
			// The command shown is the one that ran.
			expect(fresh.session.command).toBe(`'${join(root, "resume bin", "claude")}' --session-id ${NEW} --model opus --effort max`);
			expect(sessions.running()[0]).toMatchObject(chosen);
			const again = await sessions.open({ ...where, ...chosen, resume: OLD });
			if (again.outcome !== "opened") throw new Error(JSON.stringify(again));
			await shows(again.session.id, `ARGS:--resume ${OLD} --model opus --effort max`);
		});

		test("a variable that would win over the chosen effort is cleared, and left alone when none is chosen", async () => {
			startResumable(undefined, { CLAUDE_CODE_EFFORT_LEVEL: "low" });
			const where = { repository, worktree, cols: 80, rows: 24, agent: "Claude Code" };
			const plain = await sessions.open(where);
			if (plain.outcome !== "opened") throw new Error(JSON.stringify(plain));
			await shows(plain.session.id, "EFFORT_VARIABLE:low");
			const chosen = await sessions.open({ ...where, effort: "max" });
			if (chosen.outcome !== "opened") throw new Error(JSON.stringify(chosen));
			// The shell prompt follows the stand-in's lines, so all of them are in.
			await shows(chosen.session.id, "$ ");
			expect(printed(chosen.session.id)).toContain("--effort max");
			expect(printed(chosen.session.id)).not.toContain("EFFORT_VARIABLE");
		});

		test("a model the agent's command sets already is never added again: a new start says why, a restore starts as the command says", async () => {
			startResumable();
			const where = { repository, worktree, cols: 80, rows: 24, agent: "Claude Code", model: "haiku" };
			expect(await sessions.open(where)).toMatchObject({ outcome: "failed", message: "Claude Code cannot start as chosen: its command already sets the model opus, not haiku. Nothing was started." });
			const restored = await sessions.open({ ...where, resume: OLD, restore: { worktree: "w", index: 0 } });
			if (restored.outcome !== "opened") throw new Error(JSON.stringify(restored));
			await shows(restored.session.id, `ARGS:--resume ${OLD} --model opus`);
			expect(restored.session.command).not.toContain("haiku");
		});

		test("Claude Code goes back to a conversation that is there", async () => {
			startResumable();
			const session = await openWith({ agent: "Claude Code", resume: OLD });
			await shows(session.id, `ARGS:--resume ${OLD} --model opus`);
			expect(sessions.running()[0]!.conversation).toBe(OLD);
			expect(printed(session.id)).not.toContain("started fresh");
			expect(printed(session.id)).not.toContain("--session-id");
		});

		test("a conversation that is gone starts fresh and says so", async () => {
			startResumable();
			const session = await openWith({ agent: "Claude Code", resume: GONE });
			await shows(session.id, `--session-id ${NEW}`);
			expect(printed(session.id)).toContain("The saved conversation was not found, so Claude Code started fresh.");
			// The note comes first, and is kept for drawing the session again.
			expect(printed(session.id).indexOf(NOTE)).toBeLessThan(printed(session.id).indexOf("ARGS:"));
			expect(sessions.read(session.id)!.data).toContain(NOTE);
			expect(sessions.running()[0]!.conversation).toBe(NEW);
		});

		test("Codex resumes with its subcommand, and starts plain otherwise", async () => {
			const { asked } = startResumable();
			const resumed = await openWith({ agent: "Codex", resume: OLD });
			await shows(resumed.id, `ARGS:resume ${OLD}`);
			const plain = await openWith({ agent: "Codex" });
			await shows(plain.id, "ARGS:\r\n");
			const gone = await openWith({ agent: "Codex", resume: GONE });
			await shows(gone.id, "ARGS:\r\n");
			expect(printed(gone.id)).toContain("The saved conversation was not found, so Codex started fresh.");
			expect(printed(plain.id)).not.toContain(NOTE);
			expect(sessions.running().map(session => session.conversation)).toEqual([OLD, null, null]);
			// Each agent's id is looked for only in that agent's own folder.
			expect(asked).toEqual([`codex:${OLD}`, `codex:${GONE}`]);
		});

		test("Qwen Code, Pi, and Amp: Qwen Code resumes and starts fresh by their own words, Pi uses --session-id for both, Amp starts as typed", async () => {
			const { asked } = startResumable([{ name: "Qwen Code", command: "qwen -m x" }, { name: "Pi", command: "pi --model y" }, { name: "Amp", command: "amp -m z" }]);
			const qwenNew = await openWith({ agent: "Qwen Code" });
			await shows(qwenNew.id, `ARGS:--session-id ${NEW} -m x`);
			const qwenBack = await openWith({ agent: "Qwen Code", resume: OLD });
			await shows(qwenBack.id, `ARGS:--resume ${OLD} -m x`);
			const piNew = await openWith({ agent: "Pi" });
			await shows(piNew.id, `ARGS:--session-id ${NEW} --model y`);
			const piBack = await openWith({ agent: "Pi", resume: OLD });
			await shows(piBack.id, `ARGS:--session-id ${OLD} --model y`);
			const amp = await openWith({ agent: "Amp", resume: OLD });
			await shows(amp.id, "ARGS:-m z");
			expect(sessions.running().map(session => [session.program, session.conversation, session.conversationFolder])).toEqual([
				["qwen", NEW, join(root, ".qwen")], ["qwen", OLD, join(root, ".qwen")], ["pi", NEW, join(root, ".pi/agent")], ["pi", OLD, join(root, ".pi/agent")], ["amp", null, null],
			]);
			expect(asked).toEqual([`qwen:${OLD}`, `pi:${OLD}`]);
		});

		test("a fresh Grok Build gets an id of the app's choosing, and goes back with --resume", async () => {
			const { asked } = startResumable([{ name: "Grok Build", command: "grok --model grok-4.7" }]);
			const fresh = await openWith({ agent: "Grok Build" });
			await shows(fresh.id, `ARGS:--session-id ${NEW} --model grok-4.7`);
			const resumed = await openWith({ agent: "Grok Build", resume: OLD });
			await shows(resumed.id, `ARGS:--resume ${OLD} --model grok-4.7`);
			expect(printed(resumed.id)).not.toContain("--session-id");
			const gone = await openWith({ agent: "Grok Build", resume: GONE });
			await shows(gone.id, `ARGS:--session-id ${NEW} --model grok-4.7`);
			expect(printed(gone.id)).toContain("The saved conversation was not found, so Grok Build started fresh.");
			expect(sessions.running().map(session => [session.resumable, session.conversation, session.conversationFolder])).toEqual([
				["grok", NEW, join(root, ".grok")], ["grok", OLD, join(root, ".grok")], ["grok", NEW, join(root, ".grok")],
			]);
			expect(asked).toEqual([`grok:${OLD}`, `grok:${GONE}`]);
		});

		test("Cursor CLI goes back with --resume, and starts as typed otherwise", async () => {
			const { asked } = startResumable([{ name: "Cursor CLI", command: "cursor-agent --model gpt-5" }, { name: "Cursor print", command: "cursor-agent -p hi" }]);
			const resumed = await openWith({ agent: "Cursor CLI", resume: OLD });
			await shows(resumed.id, `ARGS:--resume ${OLD} --model gpt-5`);
			const plain = await openWith({ agent: "Cursor CLI" });
			await shows(plain.id, "ARGS:--model gpt-5\r\n");
			const gone = await openWith({ agent: "Cursor CLI", resume: GONE });
			await shows(gone.id, "ARGS:--model gpt-5\r\n");
			expect(printed(gone.id)).toContain("The saved conversation was not found, so Cursor CLI started fresh.");
			const typed = await openWith({ agent: "Cursor print" });
			await shows(typed.id, "ARGS:-p hi\r\n");
			expect(sessions.running().map(session => [session.resumable, session.program, session.conversation])).toEqual([
				["cursor", "cursor", OLD], ["cursor", "cursor", null], ["cursor", "cursor", null], [null, "cursor", null],
			]);
			expect(asked).toEqual([`cursor:${OLD}`, `cursor:${GONE}`]);
		});

		test("an agent the app cannot resume starts as typed, and says so when a conversation was asked for", async () => {
			startResumable();
			const session = await openWith({ agent: "Aider", resume: OLD });
			expect(session.command).toBe("/bin/sh");
			await shows(session.id, "The saved conversation was not found, so Aider started fresh.");
			expect(sessions.running()[0]).toMatchObject({ agent: "Aider", resumable: null, conversation: null });
		});

		test("an id that is not a UUID never reaches the command line", async () => {
			const { asked } = startResumable();
			const session = await openWith({ agent: "Claude Code", resume: "--dangerously-skip-permissions" });
			await shows(session.id, `--session-id ${NEW}`);
			expect(session.command).not.toContain("dangerously");
			expect(printed(session.id)).not.toContain("dangerously");
			expect(printed(session.id)).not.toContain(NOTE);
			expect(asked).toEqual([]);
			const odd = await openWith({ agent: "Codex", resume: 42 as unknown as string });
			await shows(odd.id, "ARGS:\r\n");
		});

		test("a command that already picks a conversation is left alone", async () => {
			startResumable([{ name: "Pinned", command: "claude --continue" }]);
			const session = await openWith({ agent: "Pinned" });
			await shows(session.id, "ARGS:--continue\r\n");
			expect(session.command).not.toContain("--session-id");
			expect(sessions.running()[0]!.conversation).toBeNull();
		});

		test("a saved name comes back, a default one is made again", async () => {
			startResumable();
			const named = await openWith({ name: "dev   server" });
			expect(named.name).toBe("dev server");
			const plain = await openWith({});
			expect(sessions.running().map(session => session.name)).toEqual(["dev server", null]);
			sessions.rename(plain.id, "x");
			expect(sessions.running().map(session => session.name)).toEqual(["dev server", "x"]);
			// A saved name comes back as it was, though another session has it: names may repeat (issue 1151).
			expect((await openWith({ name: "dev server" })).name).toBe("dev server");
			// Nothing to clean is no name.
			expect((await openWith({ name: " \n " })).name).toBe("Terminal");
			const setup = await openWith({ timberWorktreeSetup: {}, name: "mine" });
			expect(setup.name).toBe(WORKTREE_SETUP_SESSION_NAME);
		});

		test("only running terminals and agents are listed, in order", async () => {
			startResumable();
			const terminal = await openWith({});
			const agent = await openWith({ agent: "Codex" });
			const setup = await openWith({ timberWorktreeSetup: {} });
			expect(setup.kind).toBe("timber");
			expect(sessions.running().map(session => session.id)).toEqual([terminal.id, agent.id]);
			sessions.write(terminal.id, "exit\r");
			expect(await until(() => sessions.list().find(session => session.id === terminal.id)?.state.kind === "exited")).toBe(true);
			expect(sessions.running().map(session => session.id)).toEqual([agent.id]);
		});

		test("a session opened again knows which saved one it is; a Timber command or a tag that is not one does not", async () => {
			startResumable();
			const tagged = await openWith({ restore: { worktree: "w1", index: 2 } });
			const agent = await openWith({ agent: "Codex", restore: { worktree: "w1", index: 3 } });
			await openWith({ restore: { worktree: "w1", index: -1 } });
			await openWith({ restore: "w1" });
			await openWith({ timberWorktreeSetup: {}, restore: { worktree: "w1", index: 4 } });
			expect(sessions.running().map(session => session.restored)).toEqual([{ worktree: "w1", index: 2 }, { worktree: "w1", index: 3 }, null, null]);
			expect([tagged.kind, agent.kind]).toEqual(["terminal", "agent"]);
			// The window learns it from the session itself, as it was opened and as listed.
			expect(tagged.restored).toEqual({ worktree: "w1", index: 2 });
			expect(sessions.list().find(session => session.id === tagged.id)?.restored).toEqual({ worktree: "w1", index: 2 });
			expect(sessions.list().find(session => session.id === agent.id)?.restored).toEqual({ worktree: "w1", index: 3 });
			expect(sessions.list().filter(session => session.restored === undefined)).toHaveLength(3);
		});

		test("when an agent's session ends or closes is kept by agent and worktree, and nothing for a program the registry does not know", async () => {
			startResumable();
			const aider = await openWith({ agent: "Aider" });
			await sessions.close(aider.id);
			expect(sessions.endedAgents().size).toBe(0);
			const first = await openWith({ agent: "Codex" });
			sessions.write(first.id, "exit\r");
			expect(await until(() => sessions.endedAgents().get(endedKey("codex", `id:${worktree}`)) === 1234)).toBe(true);
			const second = await openWith({ agent: "Codex" });
			await sessions.close(second.id);
			const claude = await openWith({ agent: "Claude Code" });
			await sessions.close(claude.id);
			expect([...sessions.endedAgents()]).toEqual([[endedKey("codex", `id:${worktree}`), 1234], [endedKey("claude", `id:${worktree}`), 1234]]);
		});

		test("a Codex started as typed is not resumed, and still counts when it ends", async () => {
			startResumable([{ name: "Codex fix", command: "codex \"fix it\"" }]);
			const typed = await openWith({ agent: "Codex fix" });
			await shows(typed.id, "ARGS:fix it");
			expect(sessions.running().map(session => [session.resumable, session.program, session.conversation])).toEqual([[null, "codex", null]]);
			await sessions.close(typed.id);
			expect([...sessions.endedAgents()]).toEqual([[endedKey("codex", `id:${worktree}`), 1234]]);
		});

		describe("a row whose agent and config folder are picked in Settings", () => {
			/*
			 * A wrapper like one many people keep for a second Claude account,
			 * which sets the folder itself and runs `claude`. The `claude` beside
			 * it is a stand-in that prints its arguments and folder, so the real
			 * Claude Code is never run, and HOME is the test's own folder, so no
			 * real configuration is read.
			 */
			function wrapperBin(): string {
				const bin = join(root, "wrapper bin");
				mkdirSync(bin, { recursive: true });
				writeFileSync(join(bin, "claude"), `#!/bin/sh\necho "ARGS:$*"\necho "DIR:$CLAUDE_CONFIG_DIR"\nexec /bin/sh\n`);
				writeFileSync(join(bin, "claude-personal"), `#!/bin/sh\nCLAUDE_CONFIG_DIR="$HOME/.claude-personal" exec claude "$@"\n`);
				writeFileSync(join(bin, "codex"), `#!/bin/sh\necho "ARGS:$*"\necho "DIR:$CODEX_HOME"\nexec /bin/sh\n`);
				for (const name of ["claude", "claude-personal", "codex"]) chmodSync(join(bin, name), 0o755);
				return bin;
			}

			/** A Claude Code conversation file, as Claude Code writes one, in a config folder under the test's HOME. */
			function conversationIn(folder: string, id: string) {
				mkdirSync(join(root, folder, "projects", "-work-app"), { recursive: true });
				writeFileSync(join(root, folder, "projects", "-work-app", `${id}.jsonl`), "{}\n");
			}

			function startRows(agents: AgentSetting[]) {
				// The temporary folder is shared by the file's tests: no conversation of another test is left in it.
				for (const folder of [".claude", ".claude-personal", ".claude-work", ".codex-work", "pinned"]) rmSync(join(root, folder), { recursive: true, force: true });
				start({
					environment: { PATH: `${wrapperBin()}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
					agents: async () => agents,
					// The real checks, in the folders under the test's HOME.
					conversations: { exists: (store, id, folder) => conversationExists[store](id, folder), newId: () => NEW },
					now: () => 1234,
				});
			}

			const personal: AgentSetting = { name: "Claude Personal", command: "claude-personal --model opus", agent: "claude", configFolder: "~/.claude-personal" };

			test("a wrapper picked as Claude Code gets an id of the app's choosing, and the folder is set", async () => {
				startRows([personal]);
				const session = await openWith({ agent: "Claude Personal" });
				await shows(session.id, `ARGS:--session-id ${NEW} --model opus`);
				await shows(session.id, `DIR:${join(root, ".claude-personal")}`);
				expect(session.program).toBe("claude");
				expect(sessions.running()[0]).toMatchObject({ resumable: "claude", program: "claude", conversation: NEW, conversationFolder: join(root, ".claude-personal") });
			});

			test("after a restart it goes back to a conversation that is in its own folder", async () => {
				startRows([personal]);
				conversationIn(".claude-personal", OLD);
				const session = await openWith({ agent: "Claude Personal", resume: OLD });
				await shows(session.id, `ARGS:--resume ${OLD} --model opus`);
				expect(printed(session.id)).not.toContain(NOTE);
			});

			test("a conversation only in the default folder is not taken: it starts fresh and says so", async () => {
				startRows([personal]);
				conversationIn(".claude", OLD);
				const session = await openWith({ agent: "Claude Personal", resume: OLD });
				await shows(session.id, `ARGS:--session-id ${NEW} --model opus`);
				expect(printed(session.id)).toContain("The saved conversation was not found, so Claude Personal started fresh.");
			});

			test("the same wrapper detected from its command starts as typed, as before", async () => {
				startRows([{ name: "Claude Personal", command: "claude-personal --model opus" }]);
				conversationIn(".claude-personal", OLD);
				const session = await openWith({ agent: "Claude Personal", resume: OLD });
				await shows(session.id, "ARGS:--model opus\r\n");
				expect(session.program).toBeUndefined();
				expect(sessions.running()[0]).toMatchObject({ resumable: null, program: null, conversation: null, conversationFolder: null });
			});

			test("the app sets the folder variable itself, also for a command it starts as typed", async () => {
				startRows([
					{ name: "Claude Work", command: "claude", configFolder: "~/.claude-work" },
					{ name: "Pinned", command: "claude --continue", configFolder: join(root, "pinned") },
					{ name: "Codex Work", command: "codex", configFolder: "~/.codex-work" },
				]);
				conversationIn(".claude-work", OLD);
				const work = await openWith({ agent: "Claude Work", resume: OLD });
				await shows(work.id, `ARGS:--resume ${OLD}`);
				await shows(work.id, `DIR:${join(root, ".claude-work")}`);
				const pinned = await openWith({ agent: "Pinned" });
				await shows(pinned.id, "ARGS:--continue\r\n");
				await shows(pinned.id, `DIR:${join(root, "pinned")}`);
				// A Codex conversation as Codex keeps one, in the row's own home folder.
				const day = join(root, ".codex-work", "sessions", "2026", "11", "20");
				mkdirSync(day, { recursive: true });
				writeFileSync(join(day, `rollout-2026-11-20T12-00-00-${OLD}.jsonl`), "{}\n");
				const codex = await openWith({ agent: "Codex Work", resume: OLD });
				await shows(codex.id, `ARGS:resume ${OLD}`);
				await shows(codex.id, `DIR:${join(root, ".codex-work")}`);
				expect(sessions.running().map(session => session.conversationFolder)).toEqual([join(root, ".claude-work"), join(root, "pinned"), join(root, ".codex-work")]);
			});

			test("with no config folder the folder variable is left as the app has it", async () => {
				startRows([{ name: "Claude Code", command: "claude" }]);
				const session = await openWith({ agent: "Claude Code" });
				await shows(session.id, "DIR:\r\n");
				expect(sessions.running()[0]!.conversationFolder).toBe(join(root, ".claude"));
			});

			test("the picked agent's mark stays once it ends into a shell, and the shell does not get the folder", async () => {
				startRows([personal]);
				const session = await openWith({ agent: "Claude Personal" });
				await shows(session.id, `ARGS:--session-id ${NEW}`);
				// The stand-in's own shell, then the person's shell the app starts in its place.
				sessions.write(session.id, "exit\r");
				expect(await until(() => sessions.list()[0]?.kind === "terminal")).toBe(true);
				expect(sessions.list()[0]!.endedAgent).toMatchObject({ name: "Claude Personal", program: "claude", resumable: "claude", conversation: NEW });
				expect(sessions.list()[0]!.program).toBeUndefined();
				sessions.write(session.id, "echo \"SHELL-DIR:[$CLAUDE_CONFIG_DIR]\"\r");
				await shows(session.id, "SHELL-DIR:[]");
			});

			describe("a command that starts with env (issue 659)", () => {
				const envPath = () => Bun.which("env", { PATH: process.env.PATH ?? "" })!;
				const claudePath = () => join(root, "wrapper bin", "claude");
				const personalSet = () => `CLAUDE_CONFIG_DIR=${join(root, ".claude-personal")}`;
				const personalRow = (more: Partial<AgentSetting> = {}): AgentSetting => ({ name: "Claude Personal", command: `env '${personalSet()}' claude --model opus`, ...more });

				test("detected from its program: a fresh one gets an id right after claude, in the folder env sets, and the command shown is what runs", async () => {
					startRows([personalRow()]);
					const session = await openWith({ agent: "Claude Personal" });
					await shows(session.id, `ARGS:--session-id ${NEW} --model opus`);
					await shows(session.id, `DIR:${join(root, ".claude-personal")}`);
					expect(session.command).toBe(describeCommandLine([envPath(), personalSet(), "claude", "--session-id", NEW, "--model", "opus"]));
					// The chip's executable is the agent, not env.
					expect(session.shell).toBe(claudePath());
					expect(session.program).toBe("claude");
					expect(sessions.running()[0]).toMatchObject({ resumable: "claude", program: "claude", conversation: NEW, conversationFolder: join(root, ".claude-personal") });
				});

				test("after a restart it goes back to its conversation in that folder, which wins over the row's config folder, as env sets it last", async () => {
					startRows([personalRow({ agent: "claude", configFolder: "~/.claude-work" })]);
					conversationIn(".claude-personal", OLD);
					const session = await openWith({ agent: "Claude Personal", resume: OLD });
					await shows(session.id, `ARGS:--resume ${OLD} --model opus`);
					await shows(session.id, `DIR:${join(root, ".claude-personal")}`);
					expect(session.command).toBe(describeCommandLine([envPath(), personalSet(), "claude", "--resume", OLD, "--model", "opus"]));
					expect(printed(session.id)).not.toContain(NOTE);
					expect(sessions.running()[0]).toMatchObject({ resumable: "claude", conversation: OLD, conversationFolder: join(root, ".claude-personal") });
				});

				test("the whole save at quit keeps its conversation, checked in the folder env sets, and opening it again goes back to it", async () => {
					const row = personalRow();
					startRows([row]);
					const session = await openWith({ agent: "Claude Personal" });
					await shows(session.id, `ARGS:--session-id ${NEW} --model opus`);
					// What Claude Code writes once the conversation has a first message.
					conversationIn(".claude-personal", NEW);
					const savedFile = sessionsFilePath(join(root, "env-settings.json"));
					createSessionLayout({
						file: savedFile,
						running: () => sessions.running(),
						find: () => null,
						foreground: (leaders, self, variables) => readForeground(leaders, variables, self),
						agents: () => [row],
						byProcess: (store, process, folder) => conversationOfProcess[store]?.(process, folder) ?? null,
						exists: (store, id, folder) => conversationExists[store](id, folder),
						environment: { HOME: root },
						home: root,
					}).save();
					const read = parseSavedSessions(readFileSync(savedFile, "utf8"));
					if (!read.ok) throw new Error("not read");
					const [saved] = Object.values(read.saved.worktrees)[0]!.sessions;
					expect(saved).toMatchObject({ kind: "agent", agent: "Claude Personal", conversation: NEW });
					const back = await openWith({ agent: "Claude Personal", resume: NEW });
					await shows(back.id, `ARGS:--resume ${NEW} --model opus`);
				});

				test("Codex with CODEX_HOME goes back the same way, and is found for the search at quit", async () => {
					const home = join(root, ".codex-work");
					startRows([{ name: "Codex Work", command: `env 'CODEX_HOME=${home}' codex` }]);
					const day = join(home, "sessions", "2026", "11", "20");
					mkdirSync(day, { recursive: true });
					writeFileSync(join(day, `rollout-2026-11-20T12-00-00-${OLD}.jsonl`), "{}\n");
					const resumed = await openWith({ agent: "Codex Work", resume: OLD });
					await shows(resumed.id, `ARGS:resume ${OLD}`);
					await shows(resumed.id, `DIR:${home}`);
					expect(resumed.command).toBe(describeCommandLine([envPath(), `CODEX_HOME=${home}`, "codex", "resume", OLD]));
					const fresh = await openWith({ agent: "Codex Work" });
					await shows(fresh.id, "ARGS:\r\n");
					expect(sessions.running().map(session => [session.resumable, session.program, session.conversation, session.conversationFolder])).toEqual([["codex", "codex", OLD, home], ["codex", "codex", null, home]]);
				});

				test("a program that is not an agent runs as before", async () => {
					startRows([{ name: "Plain", command: "env FOO=bar sh -c \"echo RAN:$FOO; exec /bin/sh\"" }]);
					const session = await openWith({ agent: "Plain", resume: OLD });
					await shows(session.id, "RAN:bar");
					expect(session.command).toBe(describeCommandLine([envPath(), "FOO=bar", "sh", "-c", "echo RAN:$FOO; exec /bin/sh"]));
					expect(session.shell).toBe(envPath());
					expect(session.program).toBeUndefined();
					expect(sessions.running()[0]).toMatchObject({ resumable: null, program: null, conversation: null });
				});

				test("an env option, or arguments that pick a conversation, start as typed; a wrapper picked as the row's agent gets the words after it", async () => {
					startRows([
						{ name: "Unset", command: "env -u FOO claude --model opus", agent: "claude" },
						{ name: "Continue", command: "env X=1 claude --continue" },
						{ name: "Wrapped", command: "env X=1 claude-personal --model opus", agent: "claude" },
					]);
					const unset = await openWith({ agent: "Unset" });
					await shows(unset.id, "ARGS:--model opus\r\n");
					expect(unset.command).toBe(describeCommandLine([envPath(), "-u", "FOO", "claude", "--model", "opus"]));
					const continued = await openWith({ agent: "Continue" });
					await shows(continued.id, "ARGS:--continue\r\n");
					const wrapped = await openWith({ agent: "Wrapped" });
					await shows(wrapped.id, `ARGS:--session-id ${NEW} --model opus`);
					expect(wrapped.command).toBe(describeCommandLine([envPath(), "X=1", "claude-personal", "--session-id", NEW, "--model", "opus"]));
					expect(sessions.running().map(session => [session.resumable, session.conversation])).toEqual([[null, null], [null, null], ["claude", NEW]]);
				});

				test("its status hook rows name the agent env runs", async () => {
					startRows([personalRow(), { name: "Plain", command: "env FOO=bar sh" }]);
					expect(await sessions.savedPrograms()).toEqual([{ name: "Claude Personal", agent: "claude" }, { name: "Plain", agent: null }]);
				});
			});

			test("Sign in runs the row's executable with only the registry's login and the row's folder, and stays ended once it ends (issue 348)", async () => {
				startRows([{ name: "Codex Work", command: "codex --full-auto", configFolder: "~/.codex-work" }, personal]);
				const opened = await sessions.open({ repository, worktree, cols: 80, rows: 24, signIn: { agent: "Codex Work", shown: "codex login" } });
				if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
				await shows(opened.session.id, "ARGS:login\r\n");
				await shows(opened.session.id, `DIR:${join(root, ".codex-work")}`);
				expect(opened.session).toMatchObject({ kind: "sign-in", name: "Sign in to Codex Work" });
				expect(opened.session.program).toBeUndefined();
				// Not a session the save at quit keeps, so a restart never runs the login again.
				expect(sessions.running()).toEqual([]);
				// The stand-in's own shell ends, and with it the login: no shell takes its place.
				sessions.write(opened.session.id, "exit\r");
				expect(await until(() => sessions.list()[0]?.state.kind === "exited")).toBe(true);
				expect(sessions.list()[0]).toMatchObject({ kind: "sign-in" });
				// A wrapper is never run to sign in, and a login that changed since it was shown starts nothing.
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, signIn: { agent: "Claude Personal", shown: "claude-personal auth login" } })).toMatchObject({ outcome: "not-configured" });
				expect(await sessions.open({ repository, worktree, cols: 80, rows: 24, signIn: { agent: "Codex Work", shown: "codex login --device-auth" } })).toMatchObject({ outcome: "not-configured" });
				expect(sessions.list()).toHaveLength(1);
			});
		});

		describe("an agent typed into a terminal", () => {
			const NOT_BACK = "could not go back to its conversation, so this is a shell.";
			const tag = () => ({ worktree: `id:${worktree}`, index: 0 });

			/** Starts with the pretend agents on the PATH, a saved typed agent to hand out, and `OLD` the only conversation there. */
			function startTyped(entry: SavedTyped | null, more: { agents?: AgentSetting[]; path?: string; exists?: boolean } = {}) {
				const bin = resumeBin();
				const handed: unknown[] = [];
				start({
					environment: { PATH: more.path ?? `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
					agents: async () => more.agents ?? [{ name: "Claude Code", command: "claude --model opus" }, { name: "Codex", command: "codex" }],
					conversations: { exists: (_store, id) => (more.exists ?? true) && id === OLD, newId: () => NEW },
					typedAt: given => (handed.push(given), entry),
					now: () => 1234,
				});
				return { handed };
			}

			test("comes back in its conversation, started by the name it was typed as", async () => {
				const { handed } = startTyped({ program: "claude", executable: "claude", conversation: OLD });
				const session = await openWith({ restore: tag() });
				await shows(session.id, `ARGS:--resume ${OLD}\r\n`);
				expect(handed).toEqual([tag()]);
				expect(printed(session.id)).not.toContain(NOT_BACK);
				expect(printed(session.id)).not.toContain("--session-id");
				expect(sessions.running()[0]).toMatchObject({ kind: "agent", agent: null, resumable: null, program: null, conversation: OLD, restored: tag(), typed: { program: "claude", row: null, executable: "claude" }, pid: expect.any(Number) });
			});

			test("a look at it shows the command and starts and takes nothing, and the gate is asked the same right before it runs (issue 1164)", async () => {
				const bin = resumeBin();
				const looks: unknown[] = [];
				start({
					environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
					agents: async () => [{ name: "Claude Code", command: "claude --model opus" }],
					conversations: { exists: (_store, id) => id === OLD, newId: () => NEW },
					typedAt: (_tag, peek) => (looks.push(peek), { program: "claude", executable: "claude", conversation: OLD }),
				});
				const request = { repository, worktree, cols: 80, rows: 24, restore: tag() };
				const looked = await sessions.preview(request);
				if (!looked.ok) throw new Error(JSON.stringify(looked));
				expect(looked.start).toMatchObject({ command: describeCommandLine([join(bin, "claude"), "--resume", OLD]), program: "claude", loss: null });
				expect([looks, sessions.list()]).toEqual([[true], []]);
				const asked: unknown[] = [];
				expect(await sessions.open(request, undefined, undefined, shown => (asked.push(shown), "Not now."))).toEqual({ outcome: "failed", message: "Not now." });
				expect(asked).toEqual([looked.start]);
				expect(sessions.list()).toEqual([]);
				// An agent from Settings whose conversation is gone: a new one's id is masked, so two looks are the same.
				const lost = await sessions.preview({ repository, worktree, cols: 80, rows: 24, agent: "Claude Code", resume: "22222222-2222-4222-8222-222222222222" });
				expect(lost).toMatchObject({ ok: true, start: { loss: "lost", command: `${describeCommandLine([join(bin, "claude"), "--session-id"])} <new id> --model opus` } });
				expect(JSON.stringify(lost)).not.toContain(NEW);
				expect(await sessions.preview({ ...request, worktree: "/nowhere" })).toMatchObject({ ok: false, result: { outcome: "not-listed" } });
			});

			test("an agent the app runs itself that is killed sleeps instead of going on as a shell (issue 953)", async () => {
				const asked: Array<[string[], string]> = [];
				start({
					environment: { PATH: `${resumeBin()}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
					agents: async () => [{ name: "Claude Code", command: "claude" }],
					conversations: { exists: () => true, newId: () => NEW },
					asleepInstead: (ids, cause) => (asked.push([[...ids], cause]), new Set(ids)),
				});
				const session = await openWith({ agent: "Claude Code" });
				await shows(session.id, "ARGS:");
				process.kill(sessions.running()[0]!.pid, "SIGKILL");
				await until(() => sessions.list().length === 0);
				expect(asked).toEqual([[[session.id], "killed"]]);
			});

			test("one typed in a subfolder of the worktree comes back in that subfolder (issue 953)", async () => {
				mkdirSync(join(worktree, "packages", "app"), { recursive: true });
				startTyped({ program: "claude", executable: "claude", conversation: OLD, cwd: "packages/app" });
				const session = await openWith({ restore: tag() });
				await shows(session.id, `ARGS:--resume ${OLD}\r\n`);
				sessions.write(session.id, "pwd\n");
				await shows(session.id, join(worktree, "packages", "app"));
				expect(printed(session.id)).not.toContain("is gone");
			});

			test("one whose subfolder is gone comes back in the worktree, and says so (issue 953)", async () => {
				startTyped({ program: "claude", executable: "claude", conversation: OLD, cwd: "packages/gone" });
				const session = await openWith({ restore: tag() });
				await shows(session.id, `ARGS:--resume ${OLD}\r\n`);
				expect(printed(session.id)).toContain("The folder packages/gone this agent ran in is gone, so it started in the worktree.");
				sessions.write(session.id, "pwd\n");
				// Not from the start of its line: a bash that is /bin/sh ends bracketed paste there first.
				await shows(session.id, `${worktree}\r\n`);
			});

			test("a workflow's own agent put to sleep comes back by its own name in its conversation, without the workflow's arguments, under its chip's name (issue 640)", async () => {
				startTyped({ program: "claude", executable: "claude", conversation: OLD });
				const session = await openWith({ restore: tag(), name: "loop-review" });
				// Exactly the resume words after the name: nothing of the workflow's command, such as /loop-review.
				await shows(session.id, `ARGS:--resume ${OLD}\r\n`);
				expect(session.name).toBe("loop-review");
				expect(sessions.running()[0]).toMatchObject({ name: "loop-review", workflow: null, conversation: OLD, typed: { program: "claude", row: null, executable: "claude" } });
			});

			test("one that kept its conversations in a folder of its own, as a claude-personal wrapper sets it, comes back with its folder variable set to it", async () => {
				const personal = join(root, ".claude-personal");
				startTyped({ program: "claude", executable: "claude", conversation: OLD, folder: personal });
				const session = await openWith({ restore: tag(), name: "implement" });
				await shows(session.id, `ARGS:--resume ${OLD}\r\n`);
				// The pretend agent goes on as a shell with its environment.
				sessions.write(session.id, "echo \"DIR:[$CLAUDE_CONFIG_DIR]\"\r");
				await shows(session.id, `DIR:[${personal}]`);
				expect(sessions.running()[0]).toMatchObject({ conversation: OLD, conversationFolder: personal, typed: { program: "claude", row: null, executable: "claude", folder: personal } });
			});

			test("one with no folder of its own leaves the folder variable as the app has it", async () => {
				startTyped({ program: "claude", executable: "claude", conversation: OLD });
				const session = await openWith({ restore: tag() });
				sessions.write(session.id, "echo \"DIR:[$CLAUDE_CONFIG_DIR]\"\r");
				await shows(session.id, "DIR:[]");
				expect(sessions.running()[0]!.conversationFolder).toBe(join(root, ".claude"));
			});

			test("comes back from its row in Settings when the row adds nothing after its executable", async () => {
				startTyped({ program: "claude", row: "Claude work", executable: "claude", conversation: OLD }, { agents: [{ name: "Claude work", command: "claude", agent: "claude", configFolder: "~/work" }] });
				const session = await openWith({ restore: tag() });
				await shows(session.id, `ARGS:--resume ${OLD}\r\n`);
				expect(sessions.running()[0]!.typed).toEqual({ program: "claude", row: "Claude work", executable: "claude" });
			});

			test("a row with arguments is not used, so nothing the person never typed is added", async () => {
				startTyped({ program: "claude", row: "Claude Code", executable: "claude", conversation: OLD });
				const session = await openWith({ restore: tag() });
				await shows(session.id, `ARGS:--resume ${OLD}\r\n`);
				expect(printed(session.id)).not.toContain("--model opus");
				expect(sessions.running()[0]!.typed).toEqual({ program: "claude", row: null, executable: "claude" });
			});

			test("Codex goes back with its subcommand", async () => {
				startTyped({ program: "codex", executable: "codex", conversation: OLD });
				const session = await openWith({ restore: tag() });
				await shows(session.id, `ARGS:resume ${OLD}`);
			});

			test("a row that was removed or now runs another agent falls back to the name it was typed as", async () => {
				startTyped({ program: "claude", row: "Gone", executable: "claude", conversation: OLD });
				const removed = await openWith({ restore: tag() });
				await shows(removed.id, `ARGS:--resume ${OLD}\r\n`);
				expect(sessions.running()[0]!.typed).toEqual({ program: "claude", row: null, executable: "claude" });
				startTyped({ program: "claude", row: "Codex", executable: "claude", conversation: OLD });
				const other = await openWith({ restore: tag() });
				await shows(other.id, `ARGS:--resume ${OLD}\r\n`);
				expect(sessions.running()[0]!.typed).toEqual({ program: "claude", row: null, executable: "claude" });
			});

			test("a conversation that is gone gives a shell and a note, never a fresh agent", async () => {
				startTyped({ program: "claude", executable: "claude", conversation: OLD }, { exists: false });
				const session = await openWith({ restore: tag() });
				await shows(session.id, NOT_BACK);
				expect(printed(session.id)).toContain(`Claude Code ${NOT_BACK}`);
				await run(session.id, "echo ready-$((3+4))", "ready-7");
				expect(printed(session.id)).not.toContain("ARGS:");
				expect(sessions.read(session.id)!.data).toContain(NOT_BACK);
				expect(sessions.running()[0]).toMatchObject({ kind: "terminal", resumable: null, program: null, conversation: null, typed: null });
			});

			test("a name that is not the agent it says, or is not on the PATH, gives a shell and a note", async () => {
				startTyped({ program: "claude", executable: "codex", conversation: OLD });
				const wrong = await openWith({ restore: tag() });
				await shows(wrong.id, NOT_BACK);
				expect(printed(wrong.id)).not.toContain("ARGS:");
				startTyped({ program: "claude", executable: "claude", conversation: OLD }, { path: join(root, "no agents here"), agents: [] });
				const missing = await openWith({ restore: tag() });
				await shows(missing.id, `Claude Code ${NOT_BACK}`);
				expect(printed(missing.id)).not.toContain("ARGS:");
				expect(sessions.running()[0]!.typed).toBeNull();
			});

			test("no saved typed agent is a shell, as before, with no note", async () => {
				startTyped(null);
				const session = await openWith({ restore: tag() });
				await run(session.id, "echo ready-$((3+4))", "ready-7");
				expect(printed(session.id)).not.toContain(NOT_BACK);
				expect(sessions.running()[0]).toMatchObject({ kind: "terminal", typed: null, restored: tag() });
			});

			test("a request that names an agent never asks for a typed one", async () => {
				const { handed } = startTyped({ program: "claude", executable: "claude", conversation: OLD });
				const session = await openWith({ agent: "Codex", restore: tag() });
				await shows(session.id, "ARGS:\r\n");
				expect(handed).toEqual([]);
			});

			/** A folder with a pretend Claude Code that writes what the real one writes for its running process, and prints its arguments. */
			function realClaudeBin(): string {
				const bin = join(root, "typed bin");
				mkdirSync(bin, { recursive: true });
				// What Claude Code writes for a running interactive process: its pid, its start in clock ticks, its folder, and its conversation.
				writeFileSync(join(bin, "claude"), `#!/bin/sh
arguments=$*
stat=$(cat /proc/$$/stat)
rest=\${stat##*) }
set -- $rest
mkdir -p "$HOME/.claude/sessions" "$HOME/.claude/projects/-work"
printf '{"pid":%s,"kind":"interactive","procStart":"%s","cwd":"%s","sessionId":"${OLD}"}' "$$" "\${20}" "$(pwd -P)" > "$HOME/.claude/sessions/$$.json"
echo "{}" > "$HOME/.claude/projects/-work/${OLD}.jsonl"
echo "started ARGS:$arguments"
sleep 30
`);
				chmodSync(join(bin, "claude"), 0o755);
				rmSync(join(root, ".claude"), { recursive: true, force: true });
				return bin;
			}

			/** The session layout as the app makes it: the real foreground, and the real files the agent wrote. */
			const realLayout = (file: string) => createSessionLayout({
				file,
				running: () => sessions.running(),
				find: () => null,
				foreground: (leaders, self, variables) => readForeground(leaders, variables, self),
				agents: () => [],
				byProcess: (store, process, folder) => conversationOfProcess[store]?.(process, folder) ?? null,
				exists: (store, id, folder) => conversationExists[store](id, folder),
				environment: { HOME: root },
				home: root,
				heldBack: { timers: { set: () => 0, clear: () => undefined } },
			});

			test.skipIf(!linux)("typed into a real shell, the agent is found from the foreground and saved with its conversation", async () => {
				const bin = realClaudeBin();
				start({
					environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
					agents: async () => [],
				});
				const { session } = await opened();
				sessions.write(session.id, "claude\r");
				await shows(session.id, "started");
				const [running] = sessions.running();
				const read = () => readForeground([running!.pid], FOLDER_VARIABLES, []).get(running!.pid) ?? [];
				expect(await until(() => typedAgent(read(), [])?.program === "claude")).toBe(true);
				expect(typedAgent(read(), [])).toMatchObject({ program: "claude", row: null, executable: "claude" });
				// The whole save: the real foreground, and the real file the agent wrote.
				const savedFile = sessionsFilePath(join(root, "typed-settings.json"));
				realLayout(savedFile).save();
				const read2 = parseSavedSessions(readFileSync(savedFile, "utf8"));
				if (!read2.ok) throw new Error("not read");
				expect(Object.values(read2.saved.worktrees)[0]!.sessions).toEqual([{ kind: "terminal", typed: { program: "claude", executable: "claude", conversation: OLD } }]);
			});

			test.skipIf(!linux)("typed into a real shell, it sleeps, wakes, and sleeps again, in its own conversation each time (issue 1195)", async () => {
				const bin = realClaudeBin();
				const layout = realLayout(sessionsFilePath(join(root, "sleep again", "settings.json")));
				await layout.load();
				start({
					environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
					agents: async () => [],
					typedAt: (given, peek) => layout.typedAt(given, peek),
				});
				let { session } = await opened();
				sessions.write(session.id, "claude\r");
				await shows(session.id, "started ARGS:\r\n");
				for (let wake = 0; wake < 3; wake += 1) {
					expect(await until(() => layout.sleepable([session.id])[session.id] === null)).toBe(true);
					// A shell with nothing in front sleeps too: only the saved agent tells that this one was found.
					expect(layout.sleep([session.id])).toEqual([{ id: session.id, outcome: "asleep", tag: tag(), saved: { kind: "terminal", typed: { program: "claude", executable: "claude", conversation: OLD }, asleep: true } }]);
					await sessions.close(session.id);
					session = await openWith({ restore: tag() });
					layout.restored(tag(), "opened");
					expect(session).toMatchObject({ kind: "agent", program: "claude" });
					await shows(session.id, `started ARGS:--resume ${OLD}\r\n`);
				}
			});
		});

		test("the shell needs no conversation", async () => {
			const { asked } = startResumable();
			const session = await openWith({ resume: OLD });
			expect(session.kind).toBe("terminal");
			await run(session.id, "echo ready-$((3+4))", "ready-7");
			expect(printed(session.id)).not.toContain(NOTE);
			expect(sessions.running()[0]!.conversation).toBeNull();
			expect(asked).toEqual([]);
		});
	});

	describe("multiplexer sessions", () => {
		/** A pretend multiplexer client that prints its folder and arguments, then echoes lines. */
		function startWithMultiplexers(overrides: Partial<TerminalDependencies> = {}): TerminalSessions {
			const bin = join(root, "mux bin");
			mkdirSync(bin, { recursive: true });
			writeFileSync(join(bin, "fake-mux"), `#!/bin/sh\nprintf 'fake-mux in %s args' "$(pwd)"\nfor arg in "$@"; do printf ' [%s]' "$arg"; done\necho\nwhile read line; do echo "fake-mux got $line"; done\n`);
			chmodSync(join(bin, "fake-mux"), 0o755);
			return start({
				environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
				agents: async () => [{ name: "Agent Only", command: "fake-mux --agent" }],
				multiplexers: async () => [
					{ name: "Mux", command: "fake-mux attach --create {session}" },
					{ name: "Named", command: "fake-mux --name={session} {session}x '{session}' $HOME" },
					{ name: "Gone", command: "no-such-multiplexer {session}" },
				],
				...overrides,
			});
		}

		const open = (multiplexer: string, extra: Record<string, unknown> = {}) => sessions.open({ repository, worktree, cols: 80, rows: 24, multiplexer, ...extra });
		const seen = async (id: string, text: string) => {
			if (!(await until(() => printed(id).includes(text)))) throw new Error(`Did not see ${text}. Printed: ${JSON.stringify(printed(id))}`);
		};

		test("starts like an agent, in the worktree's folder, with {session} made from the repository folder and the branch", async () => {
			startWithMultiplexers();
			const result = await open("Mux");
			if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
			const { session } = result;
			const executable = join(root, "mux bin", "fake-mux");
			expect(session).toMatchObject({ kind: "multiplexer", name: "Mux", path: worktree, shell: executable, state: { kind: "running" } });
			expect(session.command).toBe(`'${executable}' attach --create my-repo-feat-login`);
			await seen(session.id, `fake-mux in ${worktree} args [attach] [--create] [my-repo-feat-login]`);
			sessions.write(session.id, "hello\r");
			await seen(session.id, "fake-mux got hello");
		});

		test("replaces {session} inside an argument and nothing else, and the name is the same each time", async () => {
			startWithMultiplexers();
			const first = await open("Named");
			const second = await open("Named");
			if (first.outcome !== "opened" || second.outcome !== "opened") throw new Error("not opened");
			expect([first.session.name, second.session.name]).toEqual(["Named", "Named 2"]);
			await seen(first.session.id, "args [--name=my-repo-feat-login] [my-repo-feat-loginx] [my-repo-feat-login] [$HOME]");
			expect(second.session.command).toBe(first.session.command);
			// Another worktree of the same repository gets another name.
			const primary = await sessions.open({ repository, worktree: repository, cols: 80, rows: 24, multiplexer: "Mux" });
			expect(primary.outcome === "opened" && primary.session.command).toContain("my-repo-main");
		});

		test("a detached HEAD uses the worktree's folder name", async () => {
			startWithMultiplexers({
				findRepository: async path => {
					if (path !== repository) return null;
					const repo = listed();
					return { ...repo, worktrees: repo.worktrees.map(item => item.path === worktree ? { ...item, branch: null, detached: true } : item) };
				},
			});
			const result = await open("Mux");
			expect(result.outcome === "opened" && result.session.command).toContain(" my-repo-feat-login");
		});

		test("a name that is not saved starts nothing, not even a shell, and an agent's name is not a multiplexer's", async () => {
			startWithMultiplexers();
			const unsaved = await open("Zellij");
			expect(unsaved).toEqual({ outcome: "not-configured", message: 'No multiplexer called "Zellij" is set in Settings, Multiplexers. Nothing was started.' });
			expect((await open("mux")).outcome).toBe("not-configured");
			expect((await open("Agent Only")).outcome).toBe("not-configured");
			// A name saved only as a multiplexer is not an agent's.
			expect((await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Mux" })).outcome).toBe("not-configured");
			expect(sessions.list()).toEqual([]);
			expect(changes).toEqual([]);
		});

		test("a request that names both an agent and a multiplexer, or a multiplexer and a Timber command, starts nothing", async () => {
			startWithMultiplexers();
			expect((await open("Mux", { agent: "Agent Only" })).outcome).toBe("not-configured");
			expect((await open("Mux", { timberWorktreeSetup: {} })).outcome).toBe("failed");
			expect(sessions.list()).toEqual([]);
		});

		test("a missing executable starts nothing and points at Settings, Multiplexers", async () => {
			startWithMultiplexers();
			const result = await open("Gone");
			expect(result).toMatchObject({ outcome: "not-found", command: expect.stringMatching(/^no-such-multiplexer my-repo-feat-login$/), executable: "no-such-multiplexer" });
			expect(result.outcome === "not-found" && result.message).toContain("Settings, Multiplexers");
			expect(sessions.list()).toEqual([]);
		});

		test("without saved multiplexers nothing starts", async () => {
			start();
			expect((await open("Mux")).outcome).toBe("not-configured");
		});

		test("a running one is told for the save by its name in Settings, whatever its chip is called (issue 1115)", async () => {
			startWithMultiplexers();
			const result = await open("Mux");
			if (result.outcome !== "opened") throw new Error("not opened");
			const { id } = result.session;
			expect(sessions.running()).toMatchObject([{ id, kind: "multiplexer", multiplexer: "Mux", agent: null, conversation: null, program: null, resumable: null, name: null, restored: null }]);
			sessions.rename(id, "logs");
			expect(sessions.running()).toMatchObject([{ multiplexer: "Mux", name: "logs" }]);
		});

		test("one from before a restart gets its chip's name and restore tag, and its command from Settings only (issue 1115)", async () => {
			startWithMultiplexers();
			const restore = { worktree: listed().worktrees.find(item => item.path === worktree)!.id, index: 1 };
			const result = await open("Mux", { name: "logs", restore, resume: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" });
			if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
			expect(result.session).toMatchObject({ kind: "multiplexer", name: "logs", restored: restore });
			expect(result.session.command).toEndWith("fake-mux' attach --create my-repo-feat-login");
			expect(sessions.running()).toMatchObject([{ multiplexer: "Mux", name: "logs", restored: restore }]);
		});

		test("closing the chip ends the client", async () => {
			startWithMultiplexers();
			const result = await open("Mux");
			if (result.outcome !== "opened") throw new Error("not opened");
			await seen(result.session.id, "fake-mux in");
			await sessions.close(result.session.id);
			expect(sessions.list()).toEqual([]);
			expect(Bun.spawnSync(["pgrep", "-f", join(root, "mux bin", "fake-mux")], { stdout: "pipe" }).exitCode).not.toBe(0);
		});
	});
});

// Skipped on Windows: the stand-in openers are shell scripts named xdg-open and open, the Linux and macOS openers.
describe.skipIf(!posix)("opening a link from a terminal", () => {
	let bin: string;
	let record: string;

	beforeAll(() => {
		bin = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-opener-")));
		record = join(bin, "calls");
		// A stand-in opener that writes each argument on a line of its own.
		for (const name of ["xdg-open", "open"]) {
			writeFileSync(join(bin, name), `#!/bin/sh\nfor argument in "$@"; do printf '%s\\n' "$argument"; done > "${record}.tmp"\nmv "${record}.tmp" "${record}"\n`);
			chmodSync(join(bin, name), 0o755);
		}
	});

	afterAll(() => {
		rmSync(bin, { recursive: true, force: true });
	});

	async function opened(url: string, platform: NodeJS.Platform): Promise<string[] | null> {
		rmSync(record, { force: true });
		const started = openWebLink(url, platform, bin);
		if (!started) return null;
		expect(await until(() => existsSync(record))).toBe(true);
		return readFileSync(record, "utf8").split("\n").slice(0, -1);
	}

	test("the opener gets the link as one argument, never read by a shell", async () => {
		// Were a shell to read it, this would run `touch` in the folder the opener runs in.
		expect(await opened("http://x/$(touch${IFS}pwned)`touch${IFS}pwned`", "linux")).toEqual(["http://x/$(touch$%7BIFS%7Dpwned)%60touch$%7BIFS%7Dpwned%60"]);
		expect(existsSync("pwned")).toBe(false);
		expect(await opened("https://example.com/a?b=c", "darwin")).toEqual(["https://example.com/a?b=c"]);
	});

	test("anything that is not a plain web link, and any other system, opens nothing", async () => {
		expect(await opened(" http://x/", "linux")).toBeNull();
		expect(await opened("file:///etc/passwd", "linux")).toBeNull();
		expect(await opened("https://example.com/", "freebsd")).toBeNull();
		expect(openWebLink("https://example.com/", "linux", "")).toBe(false);
	});
});

describe("the command that opens a link", () => {
	test("on Windows, rundll32 hands the link whole to the default browser, with no cmd to read & ^ or %", () => {
		const link = "https://example.com/a?b=1&c=%5E^d%PATH%";
		expect(openerCommand("win32", link)).toEqual(["rundll32.exe", "url.dll,FileProtocolHandler", link]);
	});

	test("Linux and macOS keep their openers, and other systems have none", () => {
		expect(openerCommand("linux", "https://x/")).toEqual(["xdg-open", "https://x/"]);
		expect(openerCommand("darwin", "https://x/")).toEqual(["open", "https://x/"]);
		expect(openerCommand("freebsd", "https://x/")).toBeNull();
	});

	test("on Windows, a link that is not a plain web link starts nothing, and a missing rundll32 answers false", () => {
		expect(openWebLink("file:///C:/Windows/win.ini", "win32")).toBe(false);
		expect(openWebLink("https://example.com/", "win32", "")).toBe(false);
	});
});
