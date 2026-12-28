import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentSetting } from "../src/shared/agent";
import type { Repository } from "../src/shared/model";
import { type OpenTerminalRequest, type TerminalChange, type TerminalOutput, SCROLLBACK_LIMIT } from "../src/shared/terminal";
import { REDRAW_WAIT_MILLISECONDS } from "../src/shared/terminal-redraw";
import { type HostSession, type KeptCarry, PROTOCOL_VERSION, createFrameReader, encodeProtocolMessage, parseHostMessage } from "../src/shared/host-protocol";
import { type RestoreTag, type SavedSession, parseSavedSessions } from "../src/shared/saved-sessions";
import { savedRequest } from "../src/shared/sleeping-sessions";
import { shownStatus } from "../src/shared/session-status";
import { seenIn, unseenStatuses, withSeenStatuses } from "../src/mainview/seen-status";
import { withFinishedOrder } from "../src/mainview/waiting";
import { loadToken, readToken } from "../src/bun/host-paths";
import { type HostClient, type HostPort, type KeptData, type KeptSession, type KeptTerminal, type LostReason, HostCannotStart, ATTACH_MILLISECONDS, LATE_MILLISECONDS, createHostClient, spawnHostProcess, stopHostAt } from "../src/bun/kept-sessions";
import { shellInFront } from "../src/bun/foreground";
import { startBunTerminal } from "../src/bun/pseudo-terminal";
import { type SessionHost, createSessionHost } from "../src/bun/session-host-core";
import { createWakes } from "../src/bun/engine-parts";
import { createSessionLayout } from "../src/bun/session-layout";
import { createCrewAsks } from "../src/bun/crew";
import { type RunningSession, type TerminalDependencies, type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { ProgramStatus } from "../src/shared/program-status";
import { until } from "./support/runtime";

const linux = process.platform === "linux";
const posix = process.platform !== "win32";

/** A host that records every call and does nothing, with the program of a session its test drives. With `realProcesses`, an adopted session has the process its record names. */
function fakeHost({ realProcesses = false } = {}) {
	const calls: string[] = [];
	const datas = new Map<string, KeptData>();
	const lost: Array<(reason: LostReason) => void> = [];
	const foreign = { count: 0, other: false };
	const terminals = new Map<string, ReturnType<typeof fakeTerminal>>();
	/** Each carry sent with a session's record, in order. */
	const carries: KeptCarry[] = [];
	/** Each record sent with them, and each size the host was given, with the session it was for. */
	const records: Array<{ id: string; session: Record<string, unknown> }> = [];
	const resizes: Array<[string, number, number]> = [];
	function fakeTerminal(id: string, pid = 4242) {
		let exit: { exitCode: number | null; signal: string | null } | null = null;
		let finish: () => void = () => {};
		const exited = new Promise<void>(resolve => {
			finish = resolve;
		});
		const written: string[] = [];
		const terminal: KeptTerminal & { written: string[]; end(code: number): void; killedBy(signal: string): void } = {
			pid,
			ended: () => exit,
			exited,
			drained: exited,
			write: text => void written.push(text),
			resize: (cols, rows) => void resizes.push([id, cols, rows]),
			close: () => void calls.push(`close ${id}`),
			kill: () => {},
			leftovers: () => exit === null ? null : [],
			meta: (session, carry) => {
				calls.push(`meta ${id}`);
				records.push({ id, session: { ...session } });
				carries.push(carry);
			},
			closeAndWait: async () => {
				calls.push(`closeAndWait ${id}`);
				exit = { exitCode: null, signal: null };
				finish();
			},
			dismiss: () => void calls.push(`dismiss ${id}`),
			written,
			end(code) {
				exit = { exitCode: code, signal: null };
				finish();
			},
			killedBy(signal) {
				exit = { exitCode: null, signal };
				finish();
			},
		};
		return terminal;
	}
	const port: HostPort = {
		ensure: async () => void calls.push("ensure"),
		folders: () => {
			calls.push("folders");
			return { handoff: "/host/handoff", status: "/host/status" };
		},
		start: async (request, data) => {
			calls.push(`start ${request.id}`);
			datas.set(request.id, data);
			const terminal = fakeTerminal(request.id);
			terminals.set(request.id, terminal);
			return terminal;
		},
		adopt: (session, data) => {
			calls.push(`adopt ${session.id}`);
			datas.set(session.id, data);
			const terminal = fakeTerminal(session.id, realProcesses ? session.pid : undefined);
			terminals.set(session.id, terminal);
			return terminal;
		},
		settings: () => void calls.push("settings"),
		detach: () => void calls.push("detach"),
		stopAll: async () => {
			calls.push("stopAll");
			return { outcome: "stopped", count: 0 };
		},
		count: () => {
			calls.push("count");
			return 0;
		},
		foreign: () => {
			calls.push("foreign");
			return foreign.count;
		},
		otherVersion: () => foreign.count > 0 || foreign.other,
		slow: async () => void calls.push("slow"),
		look: async () => void calls.push("look"),
		onAttached: () => void calls.push("onAttached"),
		onLost: listener => {
			calls.push("onLost");
			lost.push(listener);
		},
		onHook: () => void calls.push("onHook"),
		onHandoff: () => void calls.push("onHandoff"),
	};
	return { port, calls, datas, lost, terminals, foreign, carries, records, resizes };
}

describe.skipIf(!posix)("terminal sessions with the setting on or off", () => {
	let root: string;
	let repository: string;
	let worktree: string;
	let sessions: TerminalSessions;
	let outputs: TerminalOutput[];
	let changes: TerminalChange[];

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-kept-")));
		repository = join(root, "repo");
		worktree = join(root, "repo-worktrees", "feat");
		mkdirSync(repository, { recursive: true });
		mkdirSync(worktree, { recursive: true });
	});

	afterEach(() => {
		sessions?.killAll();
		rmSync(root, { recursive: true, force: true });
	});

	const listed = (): Repository => ({
		path: repository, name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [repository, worktree].map((path, index) => ({
			id: `id:${path}`, path, canonicalPath: path, branch: index === 0 ? "main" : "feat", head: null, primary: index === 0, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	});

	const request = (extra: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ repository, worktree, cols: 80, rows: 24, ...extra });

	function start(overrides: Partial<TerminalDependencies> = {}): TerminalSessions {
		outputs = [];
		changes = [];
		sessions = createTerminalSessions({
			findRepository: async path => path === repository ? listed() : null,
			onOutput: output => outputs.push(output),
			onChange: change => changes.push(change),
			environment: { PATH: process.env.PATH, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
			closeMilliseconds: 500,
			platform: "linux",
			...overrides,
		});
		return sessions;
	}

	const printed = (id: string) => outputs.filter(output => output.id === id).map(output => output.data).join("");

	test("with the setting off, the host gets no call at all across open, write, close, closeAll, and killAll", async () => {
		const { port, calls } = fakeHost();
		const run = start({ host: port, keepSessions: async () => false });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		expect(opened.session.kept).toBeUndefined();
		run.write(opened.session.id, "echo hi\n");
		expect(await until(() => printed(opened.session.id).includes("hi"))).toBe(true);
		run.resize(opened.session.id, 100, 30);
		await run.close(opened.session.id);
		const second = await run.open(request());
		expect(second.outcome).toBe("opened");
		await run.closeAll();
		const third = await run.open(request());
		expect(third.outcome).toBe("opened");
		run.killAll();
		expect(run.keptCount()).toBe(0);
		expect(run.running().every(session => session.kept === undefined)).toBe(true);
		expect(calls).toEqual([]);
	});

	test("with no host, or a setting that cannot be read, sessions start in the app", async () => {
		const run = start({ keepSessions: async () => true });
		const opened = await run.open(request());
		expect(opened.outcome === "opened" && opened.session.kept).toBeFalsy();
		await run.closeAll();
		const { port, calls } = fakeHost();
		const failing = start({ host: port, keepSessions: async () => { throw new Error("unreadable"); } });
		const again = await failing.open(request());
		expect(again.outcome === "opened" && again.session.kept).toBeFalsy();
		expect(calls).toEqual([]);
	});

	test("a host the app cannot start leaves the session failed, with the host's own message", async () => {
		const { port } = fakeHost();
		port.ensure = async () => {
			throw new Error("A session host of another version holds sessions. Stop them in Settings, Terminal first.");
		};
		const run = start({ host: port, keepSessions: async () => true });
		const result = await run.open(request());
		expect(result.outcome).toBe("failed");
		expect(result.outcome === "failed" && result.message).toBe("A session host of another version holds sessions. Stop them in Settings, Terminal first.");
		expect(run.list()).toEqual([]);
	});

	test("a host that cannot be started leaves the session running in the app (issue 1223)", async () => {
		const { port, calls } = fakeHost();
		port.ensure = async () => {
			throw new HostCannotStart("The session host could not start: no bun");
		};
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		expect(opened.outcome).toBe("opened");
		expect(opened.outcome === "opened" && opened.session.kept).toBeFalsy();
		expect(calls).toEqual([]);
		await run.closeAll();
	});

	test("two kept sessions that open at once are named apart", async () => {
		const { port } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const [one, two] = await Promise.all([run.open(request()), run.open(request())]);
		if (one.outcome !== "opened" || two.outcome !== "opened") throw new Error("not opened");
		expect([one.session.name, two.session.name].sort()).toEqual(["Terminal", "Terminal 2"]);
		expect(one.session.kept).toBe(true);
		expect(run.keptCount()).toBe(2);
		expect(run.running().map(session => session.kept).sort()).toEqual([one.session.id, two.session.id].sort());
	});

	test("an answer to a probe is the host's, so a kept session writes none", async () => {
		const { port, datas, terminals } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		datas.get(opened.session.id)!("\x1b]7501;?\x07");
		await new Promise(resolve => setTimeout(resolve, 40));
		expect(terminals.get(opened.session.id)!.written).toEqual([]);
	});

	test("after the app fell behind, what the host kept replaces the session's output in one part", async () => {
		const { port, datas } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		const id = opened.session.id;
		datas.get(id)!("old output\r\n");
		await until(() => printed(id).includes("old output"));
		const before = outputs.at(-1)!.seq;
		datas.get(id)!("fresh screen", true);
		expect(run.read(id)!.data).toBe("fresh screen");
		const last = outputs.at(-1)!;
		expect(last.reset).toBe(true);
		expect(last.data).toBe("fresh screen");
		expect(last.seq).toBeGreaterThan(before);
		datas.get(id)!(" and more");
		await until(() => run.read(id)!.data === "fresh screen and more");
		expect(run.read(id)!.data).toBe("fresh screen and more");
	});

	test("a full replay stays when the session prints on, after the app fell behind and after a takeover (issue 1121)", async () => {
		const { port, datas } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const replay = "0123456789abcde\n".repeat(SCROLLBACK_LIMIT / 16);
		const more = "x".repeat(300);
		const printsOn = async (id: string) => {
			const before = run.read(id)!;
			expect(before.data).toBe(replay);
			datas.get(id)!(more);
			expect(await until(() => run.read(id)!.data.endsWith(more))).toBe(true);
			const after = run.read(id)!;
			expect(after.data.length).toBeGreaterThan(SCROLLBACK_LIMIT - 1024);
			expect((replay + more).endsWith(after.data)).toBe(true);
			expect(after.seq).toBeGreaterThan(before.seq);
		};
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		datas.get(opened.session.id)!(replay, true);
		await printsOn(opened.session.id);

		const held: KeptSession = {
			id: "11111111-2222-4333-8444-999999999999", pid: 9, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay,
			session: { id: "11111111-2222-4333-8444-999999999999", kind: "terminal", name: "Terminal", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "sh", state: { kind: "running" }, status: null, children: [], kept: true },
			cols: 80, rows: 24,
			carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 5 },
		} satisfies HostSession & { replay: string };
		run.adopt([held], () => null);
		await printsOn(held.id);
	});

	describe("an agent's status after the app fell behind the host (issue 897)", () => {
		const report = (text: string) => `\x1b]7501;${text}\x1b\\`;

		/** One kept agent, in a worktree that is never shown, that said it is at work, with a task under it. */
		async function working() {
			const { port, datas } = fakeHost();
			const run = start({ host: port, keepSessions: async () => true });
			const opened = await run.open(request());
			if (opened.outcome !== "opened") throw new Error("not opened");
			const { id } = opened.session;
			const told = () => changes.filter(change => change.id === id).at(-1)?.session;
			datas.get(id)!(report("state=working:app=codex") + report("state=working:id=lint"));
			expect(await until(() => told()?.status?.state === "working")).toBe(true);
			return { run, id, told, data: datas.get(id)! };
		}

		const at = (state: "working" | "done", more: Partial<ProgramStatus> = {}): ProgramStatus => ({ state, kind: null, progress: null, app: null, title: null, message: null, ...more });

		test("a report too old to be in what the host kept still counts, so a working agent stays Working", async () => {
			const { run, told, data } = await working();
			const since = told()!.workingSince;
			// An agent says it works once, at the start of its turn: the kept output, the newest part only, does not say it again. The host does.
			data("the newest output", true, { root: at("working", { app: "codex" }), children: [{ id: "lint", ...at("working") }], native: true });
			expect(run.activity()[0]).toMatchObject({ status: { state: "working" }, children: [{ id: "lint" }] });
			// The next report, a task's, sends what is known of them all.
			data(report("state=working:id=tests"));
			expect(await until(() => told()?.children.some(child => child.id === "tests") === true)).toBe(true);
			expect(told()).toMatchObject({ status: { state: "working" }, children: [{ id: "lint", state: "working" }, { id: "tests", state: "working" }], workingSince: since });
		});

		test("what a status hook said stays, though the kept output holds only an older prompt", async () => {
			const { port, datas } = fakeHost();
			let hook: Parameters<HostPort["onHook"]>[0] = () => {};
			const run = start({ host: { ...port, onHook: listener => void (hook = listener) }, keepSessions: async () => true });
			const opened = await run.open(request());
			if (opened.outcome !== "opened") throw new Error("not opened");
			const { id } = opened.session;
			const state = () => run.activity()[0]!.status?.state;
			hook(id, { agent: "cursor", event: "beforeSubmitPrompt" });
			expect(state()).toBe("working");
			datas.get(id)!("\x1b]133;A\x07the newest output", true, { root: at("working", { app: "cursor" }), children: [], native: false });
			expect(state()).toBe("working");
			// Its hook is still listened to.
			hook(id, { agent: "cursor", event: "stop" });
			expect(state()).toBe("done");
		});

		test("a change the app missed is told at once: a turn that ended meanwhile is Done, and a task that went is gone", async () => {
			const { told, data } = await working();
			data("the newest output", true, { root: at("done", { app: "codex" }), children: [], native: true });
			expect(told()).toMatchObject({ status: { state: "done" }, children: [] });
			data("fresh", true, { root: null, children: [], native: false });
			expect(told()).toMatchObject({ status: null, children: [] });
		});

		test("a host too old to say the status has it read from what it kept", async () => {
			const { told, data } = await working();
			data(report("state=done:app=codex"), true);
			expect(told()).toMatchObject({ status: { state: "done" }, children: [] });
		});

		test("a report cut at the end of the kept output is read once the rest comes", async () => {
			const { told, data } = await working();
			const [head, tail] = ["\x1b]7501;state=do", "ne:app=codex\x1b\\"];
			data(head, true, { root: at("working", { app: "codex" }), children: [], native: true });
			data(tail);
			expect(await until(() => told()?.status?.state === "done")).toBe(true);
		});
	});

	test("a bell a kept session's program rings is heard, but not one in output read again after the app fell behind, nor one in what an adopted session replays (issue 825)", async () => {
		const { port, datas } = fakeHost();
		const bells: string[] = [];
		const run = start({ host: port, keepSessions: async () => true, onBell: session => void bells.push(session.id) });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		const id = opened.session.id;
		datas.get(id)!("beep \x07 and an OSC title \x1b]0;title\x07");
		expect(bells).toEqual([id]);
		// What the host kept is scanned again for status, and its old bells do not ring.
		datas.get(id)!("old screen \x07\x07", true);
		expect(bells).toEqual([id]);
		expect(run.read(id)!.data).toBe("old screen \x07\x07");
		datas.get(id)!("\x07");
		expect(bells).toEqual([id, id]);
		const held: KeptSession = {
			id: "11111111-2222-4333-8444-777777777777", pid: 7, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "earlier \x07",
			session: { id: "11111111-2222-4333-8444-777777777777", kind: "terminal", name: "Terminal", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "sh", state: { kind: "running" }, status: null, children: [], kept: true },
			cols: 80, rows: 24,
			carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 5 },
		} satisfies HostSession & { replay: string };
		run.adopt([held], () => null);
		expect(bells).toEqual([id, id]);
		datas.get(held.id)!("a new bell \x07");
		expect(bells).toEqual([id, id, held.id]);
	});

	describe("what a follow-up may do after a restart (issue 1239)", () => {
		const ID = "11111111-2222-4333-8444-666666666666";
		/** An agent the host held at its prompt, in the worktree, with what the app knew of its input. */
		const heldAgent = (state: "done" | "working", input: KeptCarry["input"]): KeptSession => ({
			id: ID, pid: 6, status: { root: { state, app: "claude" } as ProgramStatus, children: [], native: true }, pasteMode: true, exit: null, leftovers: null, bytes: 0, replay: "",
			session: { id: ID, kind: "agent", name: "Claude Code", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "claude", program: "claude", state: { kind: "running" }, status: null, children: [], kept: true },
			cols: 80, rows: 24,
			carry: { agent: "Claude Code", resumable: "claude", conversation: null, conversationFolder: null, typed: null, startedAt: 5, ...(input === undefined ? {} : { input }) },
		});

		function adopted(state: "done" | "working", input: KeptCarry["input"]) {
			const host = fakeHost();
			const turns: string[] = [];
			const run = start({ host: host.port, onTurn: (_session, turn) => void turns.push(turn) });
			run.adopt([heldAgent(state, input)], () => null);
			return { run, turns, host, block: () => run.followUpSessions(worktree)[0]!.block };
		}

		const clean = { draft: false, touched: false, awaiting: false, worked: true };

		test("what was typed and not sent still holds it", () => {
			expect(adopted("done", clean).block()).toBeNull();
			expect(adopted("done", { ...clean, draft: true, touched: true }).block()).toBe("typing");
		});

		test("with no word of its input, nothing is known until it reports ready", async () => {
			const { block, host } = adopted("done", undefined);
			expect(block()).toBe("unknown");
			host.datas.get(ID)!("\x1b]7501;state=working\x1b\\\x1b]7501;state=done\x1b\\");
			expect(await until(() => block() === null)).toBe(true);
		});

		test("a turn that ended while the app was closed is told of, and one still running is not", () => {
			expect(adopted("done", clean).turns).toEqual(["restored"]);
			expect(adopted("working", clean).turns).toEqual([]);
			// Text the app typed and the agent never started on is no ended turn.
			expect(adopted("done", { ...clean, awaiting: true }).turns).toEqual([]);
		});

		test("what was entered to start a turn holds nothing after a restart in the middle of it", () => {
			const first = adopted("done", clean);
			first.run.write(ID, "go");
			first.run.write(ID, "\r");
			first.host.datas.get(ID)!("\x1b]7501;state=working\x1b\\");
			// What the host was last told, which the next app is given: the turn ended while none ran.
			expect(adopted("done", first.host.carries.at(-1)!.input).block()).toBeNull();
		});

		test("what is typed is told to the host, so it holds over the next restart", () => {
			const { run, host } = adopted("done", clean);
			run.write(ID, "hi");
			expect(host.carries.at(-1)!.input).toEqual({ draft: true, touched: true, awaiting: false, worked: true });
		});
	});

	test("an orchestrator the host held comes back as the orchestrator (issue 1229)", () => {
		const { port } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const id = "11111111-2222-4333-8444-888888888888";
		run.adopt([{
			id, pid: 7, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "",
			session: { id, kind: "agent", name: "Orchestrator", repository, worktree: `id:${repository}`, path: repository, shell: "/bin/sh", command: "claude", state: { kind: "running" }, status: null, children: [], kept: true, orchestrator: true },
			cols: 80, rows: 24,
			carry: { agent: "Claude Code", resumable: "claude", conversation: null, conversationFolder: null, typed: null, startedAt: 5 },
		} satisfies HostSession & { replay: string }], () => null);
		expect(run.list()).toMatchObject([{ id, orchestrator: true }]);
	});

	test.skipIf(!linux)("a command chop the host held runs on while another program is in front, and ended once the shell reads a line (issue 1455)", async () => {
		const { port } = fakeHost({ realProcesses: true });
		const run = start({ host: port, keepSessions: async () => true });
		const chop = { name: "Dev", kind: "command" as const, mark: "m", state: "running" as const };
		// A real shell with a terminal, as the host's session has, in front of it or behind what it runs.
		const adopt = (id: string, pid: number, pasteMode: boolean) => run.adopt([{
			id, pid, status: { root: null, children: [], native: false }, pasteMode, exit: null, leftovers: null, bytes: 0, replay: "",
			session: { id, kind: "terminal", name: "Dev", repository, worktree: `id:${repository}`, path: repository, shell: "/bin/sh", command: "sh", state: { kind: "running" }, status: null, children: [], kept: true, chop },
			cols: 80, rows: 24,
			carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 5 },
		} satisfies HostSession & { replay: string }], () => null);
		const stateOf = (id: string) => run.list().find(session => session.id === id)?.chop;
		const shell = Bun.spawn([Bun.which("bash")!, "--norc", "-i"], { terminal: { cols: 80, rows: 24, data() {} }, cwd: root });
		try {
			expect(await until(() => shellInFront(shell.pid) === true)).toBe(true);
			adopt("11111111-2222-4333-8444-000000000001", shell.pid, true);
			expect(stateOf("11111111-2222-4333-8444-000000000001")).toEqual({ name: "Dev", kind: "command", mark: "m" });
			shell.terminal!.write("sleep 30\r");
			expect(await until(() => shellInFront(shell.pid) === false)).toBe(true);
			adopt("11111111-2222-4333-8444-000000000002", shell.pid, false);
			expect(stateOf("11111111-2222-4333-8444-000000000002")).toEqual(chop);
			// No process to read: the app cannot tell.
			adopt("11111111-2222-4333-8444-000000000003", 2 ** 30, false);
			expect(stateOf("11111111-2222-4333-8444-000000000003")?.state).toBeUndefined();
		} finally {
			shell.kill(9);
			shell.terminal!.close();
		}
	});

	test("a prompt still waited for when the app quit comes back as not sent, so a plan is not held off (issue 1229)", () => {
		const { port } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const id = "11111111-2222-4333-8444-999999999999";
		run.adopt([{
			id, pid: 7, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "",
			session: { id, kind: "agent", name: "Orchestrator", repository, worktree: `id:${repository}`, path: repository, shell: "/bin/sh", command: "claude", state: { kind: "running" }, status: null, children: [], kept: true, orchestrator: true, prompt: { state: "pending" } },
			cols: 80, rows: 24,
			carry: { agent: "Claude Code", resumable: "claude", conversation: null, conversationFolder: null, typed: null, startedAt: 5 },
		} satisfies HostSession & { replay: string }], () => null);
		expect(run.list()).toMatchObject([{ prompt: { state: "not-sent", message: expect.stringContaining("Timber closed") } }]);
	});

	test("activity is heard when a session prints or is typed into, and when one is adopted, but not for empty output (issue 732)", async () => {
		const { port, datas } = fakeHost();
		const active: string[] = [];
		const run = start({ host: port, keepSessions: async () => true, onActive: session => void active.push(session.id) });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		const id = opened.session.id;
		active.length = 0;
		datas.get(id)!("prompt$ ");
		expect(active).toEqual([id]);
		datas.get(id)!("");
		expect(active).toEqual([id]);
		run.write(id, "claude\r");
		expect(active).toEqual([id, id]);
		const held: KeptSession = {
			id: "11111111-2222-4333-8444-888888888888", pid: 8, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "earlier",
			session: { id: "11111111-2222-4333-8444-888888888888", kind: "terminal", name: "Terminal", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "sh", state: { kind: "running" }, status: null, children: [], kept: true },
			cols: 80, rows: 24,
			carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 5 },
		} satisfies HostSession & { replay: string };
		run.adopt([held], () => null);
		expect(active).toEqual([id, id, held.id]);
	});

	test("a bell that comes after the session is gone is not heard", async () => {
		const { port, datas } = fakeHost();
		const bells: string[] = [];
		const run = start({ host: port, keepSessions: async () => true, onBell: session => void bells.push(session.id) });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		await run.close(opened.session.id);
		datas.get(opened.session.id)!("late \x07");
		expect(bells).toEqual([]);
	});

	test("a host that goes away ends its sessions, with a note", async () => {
		const { port, lost } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		for (const listener of lost) listener("died");
		expect(run.list()[0]!.state).toEqual({ kind: "exited", exitCode: null, signal: null });
		expect(run.read(opened.session.id)!.data).toContain("The session host went away");
		expect(run.keptCount()).toBe(0);
	});

	test("a host that goes away leaves each agent found in its conversation asleep, asked while still running, and ends the rest with a note (issue 953)", async () => {
		const { port, lost } = fakeHost();
		const asked: Array<{ ids: string[]; cause: string; running: string[] }> = [];
		const agent: AgentSetting = { name: "Sh", command: "/bin/sh -c 'sleep 60'" };
		const run = start({
			host: port, keepSessions: async () => true, agents: async () => [agent],
			asleepInstead: (ids, cause) => {
				asked.push({ ids: [...ids], cause, running: run.running().map(session => session.id) });
				return new Set(ids.slice(0, 1));
			},
		});
		const first = await run.open(request({ agent: "Sh" }));
		const second = await run.open(request({ agent: "Sh" }));
		const shell = await run.open(request());
		if (first.outcome !== "opened" || second.outcome !== "opened" || shell.outcome !== "opened") throw new Error("not opened");
		changes.length = 0;
		for (const listener of lost) listener("died");
		const ids = [first.session.id, second.session.id, shell.session.id];
		expect(asked).toEqual([{ ids, cause: "host", running: ids }]);
		// The one put to sleep is forgotten, as a session put to sleep is; the window was told by the caller.
		expect(run.list().map(session => session.id)).toEqual([second.session.id, shell.session.id]);
		expect(changes.find(change => change.id === first.session.id)).toEqual({ id: first.session.id, session: null });
		expect(run.read(second.session.id)!.data).toContain("Timber did not know the agent's conversation");
		expect(run.read(shell.session.id)!.data).toContain("The session host went away");
		expect(run.read(shell.session.id)!.data).not.toContain("Timber did not know");
		expect(run.keptCount()).toBe(0);
	});

	test("an agent killed by a signal is asked about, and sleeps instead of going on as a shell (issue 953)", async () => {
		const { port, terminals, calls } = fakeHost();
		const asked: Array<{ ids: string[]; cause: string }> = [];
		const agent: AgentSetting = { name: "Sh", command: "/bin/sh -c 'sleep 60'" };
		const run = start({ host: port, keepSessions: async () => true, agents: async () => [agent], asleepInstead: (ids, cause) => (asked.push({ ids: [...ids], cause }), new Set(ids)) });
		const opened = await run.open(request({ agent: "Sh" }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		const id = opened.session.id;
		terminals.get(id)!.killedBy("SIGKILL");
		expect(await until(() => run.list().length === 0)).toBe(true);
		expect(asked).toEqual([{ ids: [id], cause: "killed" }]);
		// No shell was started in its place, and the host lets the ended session go, so the next launch does not take it over in place of the sleeping chip.
		expect(calls.filter(call => call === `start ${id}`).length).toBe(1);
		expect(calls).toContain(`dismiss ${id}`);
	});

	test.each(["SIGINT", "SIGHUP", "SIGTERM", "SIGQUIT"])("an agent ended on purpose by %s is not asked about: it goes on as a shell", async signal => {
		const { port, terminals } = fakeHost();
		let asked = 0;
		const agent: AgentSetting = { name: "Sh", command: "/bin/sh -c 'sleep 60'" };
		const run = start({ host: port, keepSessions: async () => true, agents: async () => [agent], asleepInstead: () => (asked += 1, new Set()) });
		const opened = await run.open(request({ agent: "Sh" }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		terminals.get(opened.session.id)!.killedBy(signal);
		expect(await until(() => run.list()[0]?.kind === "terminal")).toBe(true);
		expect(asked).toBe(0);
	});

	test("an agent that Stop all killed is not asked about, even when its end is heard after Stop all failed", async () => {
		const { port, terminals } = fakeHost();
		let asked = 0;
		port.stopAll = async () => ({ outcome: "failed", message: "The session host did not end its sessions in time." });
		const agent: AgentSetting = { name: "Sh", command: "/bin/sh -c 'sleep 60'" };
		const run = start({ host: port, keepSessions: async () => true, agents: async () => [agent], asleepInstead: () => (asked += 1, new Set(["x"])) });
		const opened = await run.open(request({ agent: "Sh" }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		expect((await run.stopKept()).outcome).toBe("failed");
		terminals.get(opened.session.id)!.killedBy("SIGKILL");
		await Bun.sleep(100);
		expect(asked).toBe(0);
	});

	test("an agent killed by a signal whose conversation is not known goes on as a shell, as before", async () => {
		const { port, terminals } = fakeHost();
		const agent: AgentSetting = { name: "Sh", command: "/bin/sh -c 'sleep 60'" };
		const run = start({ host: port, keepSessions: async () => true, agents: async () => [agent], asleepInstead: () => new Set() });
		const opened = await run.open(request({ agent: "Sh" }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		terminals.get(opened.session.id)!.killedBy("SIGKILL");
		expect(await until(() => run.list()[0]?.kind === "terminal")).toBe(true);
		expect(run.list()[0]!.endedAgent?.signal).toBe("SIGKILL");
	});

	test("an agent that exits by itself is never asked about: it goes on as a shell", async () => {
		const { port, terminals } = fakeHost();
		let asked = 0;
		const agent: AgentSetting = { name: "Sh", command: "/bin/sh -c 'sleep 60'" };
		const run = start({ host: port, keepSessions: async () => true, agents: async () => [agent], asleepInstead: () => (asked += 1, new Set()) });
		const opened = await run.open(request({ agent: "Sh" }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		terminals.get(opened.session.id)!.end(0);
		expect(await until(() => run.list()[0]?.kind === "terminal")).toBe(true);
		expect(asked).toBe(0);
	});

	test("another window taking the sessions ends none of them, says so, and asks the app to quit", async () => {
		const { port, lost, calls } = fakeHost();
		let asked = 0;
		const run = start({ host: port, keepSessions: async () => true, onHostTaken: () => void asked++ });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		for (const listener of lost) listener("taken");
		expect(asked).toBe(1);
		expect(run.list()[0]!.state).toEqual({ kind: "running" });
		expect(run.read(opened.session.id)!.data).toContain("Another Timber window took over these sessions");
		expect(run.read(opened.session.id)!.data).not.toContain("went away");
		// Quitting then lets them go: nothing is closed, stopped, or dismissed at the host.
		await run.closeAll();
		expect(calls.some(call => call.startsWith("closeAndWait") || call === "stopAll" || call.startsWith("dismiss"))).toBe(false);
	});

	test("with a host of another version running, a new session runs in the app", async () => {
		const { port, foreign, calls } = fakeHost();
		foreign.count = 2;
		port.ensure = async () => {
			throw new Error("A session host of another version holds sessions. Stop them in Settings, Terminal first.");
		};
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		expect(opened.outcome).toBe("opened");
		expect(opened.outcome === "opened" && opened.session.kept).toBeFalsy();
		expect(calls.some(call => call.startsWith("start "))).toBe(false);
		await run.closeAll();
	});

	test("a look at a start never touches the host, and a gate that closes while the host is waited for starts nothing (issue 1164)", async () => {
		const { port, calls } = fakeHost();
		let allowed = true;
		const run = start({ host: port, keepSessions: async () => true });
		expect(await run.preview(request())).toMatchObject({ ok: true });
		expect(calls).toEqual([]);
		port.ensure = async () => {
			calls.push("ensure");
			allowed = false;
		};
		const opened = await run.open(request(), undefined, undefined, () => allowed ? null : "Off now.");
		expect(opened).toEqual({ outcome: "failed", message: "Off now." });
		expect(calls).toContain("ensure");
		expect(calls.some(call => call.startsWith("start "))).toBe(false);
		expect(run.list()).toEqual([]);
		await run.closeAll();
	});

	test("a host of another version with no session in it also sends a new session to the app, at once", async () => {
		const { port, foreign, calls } = fakeHost();
		foreign.other = true;
		let ensures = 0;
		port.ensure = async () => {
			ensures += 1;
			throw new Error("A session host of another version is running.");
		};
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		expect(opened.outcome === "opened" && opened.session.kept).toBeFalsy();
		expect(ensures).toBe(1);
		expect(calls.some(call => call.startsWith("start "))).toBe(false);
		await run.closeAll();
	});

	test("stopping the kept sessions goes through the sessions: they are forgotten, the app's own run on", async () => {
		const { port, calls } = fakeHost();
		let keep = true;
		const run = start({ host: port, keepSessions: async () => keep });
		const kept = await run.open(request());
		keep = false;
		const own = await run.open(request());
		if (kept.outcome !== "opened" || own.outcome !== "opened") throw new Error("not opened");
		expect(await run.stopKept()).toEqual({ outcome: "stopped", count: 0 });
		expect(calls).toContain("stopAll");
		expect(run.list().map(session => session.id)).toEqual([own.session.id]);
		expect(changes.some(change => change.id === kept.session.id && change.session === null)).toBe(true);
		port.stopAll = async () => ({ outcome: "failed", message: "Too slow." });
		keep = true;
		const again = await run.open(request());
		if (again.outcome !== "opened") throw new Error("not opened");
		expect(await run.stopKept()).toEqual({ outcome: "failed", message: "Too slow." });
		expect(run.list().map(session => session.id)).toContain(again.session.id);
	});

	test("a session the host held is taken over with what the app said of it: agent, conversation, folder, start time, size", async () => {
		const { port } = fakeHost();
		const run = start({ host: port });
		const held: KeptSession = {
			id: "11111111-2222-4333-8444-555555555555", pid: 7, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "",
			session: { id: "11111111-2222-4333-8444-555555555555", kind: "agent", name: "Claude", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "claude", state: { kind: "running" }, status: null, children: [], program: "claude", kept: true },
			cols: 132, rows: 40,
			carry: { agent: "Claude", resumable: "claude", conversation: "conv-1", conversationFolder: "/home/me/.claude", typed: null, startedAt: 1234 },
		} satisfies HostSession & { replay: string };
		let matched = null as string | null;
		run.adopt([held], found => {
			matched = found.conversation;
			return null;
		});
		// The conversation the host carried is what an after-crash match goes by.
		expect(matched).toBe("conv-1");
		const [running] = run.running();
		expect(running).toMatchObject({ agent: "Claude", resumable: "claude", conversation: "conv-1", conversationFolder: "/home/me/.claude", startedAt: 1234 });
		expect(run.keptCount()).toBe(1);
	});

	test("agents at work in one worktree are taken over as Working, and stay so at the next report, with none shown (issue 897)", async () => {
		const { port, datas } = fakeHost();
		const run = start({ host: port });
		const working: ProgramStatus = { state: "working", kind: null, progress: null, app: "codex", title: null, message: null };
		const held = ["11111111-2222-4333-8444-555555555551", "11111111-2222-4333-8444-555555555552"].map((id): KeptSession => ({
			id, pid: 7, status: { root: working, children: [], native: true }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "only the newest output",
			session: { id, kind: "agent", name: "Codex", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "codex", state: { kind: "running" }, status: working, children: [], program: "codex", kept: true },
			cols: 80, rows: 24, carry: null,
		}));
		run.adopt(held);
		const told = (id: string) => changes.filter(change => change.id === id).at(-1)?.session;
		for (const { id } of held) {
			expect(told(id)?.status?.state).toBe("working");
			datas.get(id)!("\x1b]7501;state=working:id=lint\x1b\\");
			expect(await until(() => told(id)?.children.length === 1)).toBe(true);
			expect(told(id)?.status?.state).toBe("working");
		}
	});

	test("a session taken over after a crash, with no saved session matched, drops the place the host kept, and keeps its workflow, attempt, and naming base", async () => {
		const { port, carries } = fakeHost();
		const run = start({ host: port });
		const id = "11111111-2222-4333-8444-666666666666";
		const held: KeptSession = {
			id, pid: 7, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "",
			session: { id, kind: "agent", name: "review", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "agent", state: { kind: "running" }, status: null, children: [], kept: true, restored: { worktree: `id:${worktree}`, index: 2 } },
			cols: 80, rows: 24,
			carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 5, attempt: true, workflow: "review", terminalBase: "feat" },
		} satisfies HostSession & { replay: string };
		const [taken] = run.adopt([held], () => null);
		// The tag named a place in a file read at an earlier launch: kept, it would bring back another chip.
		expect(taken!.restored).toBeUndefined();
		expect(run.list()[0]!.restored).toBeUndefined();
		const [running] = run.running();
		expect(running).toMatchObject({ restored: null, attempt: true, workflow: "review" });
		// What the host is told back keeps all three, and the record it keeps has no stale place.
		expect(carries.at(-1)).toMatchObject({ attempt: true, workflow: "review", terminalBase: "feat" });
		// A carry from an app before these fields reads them as their defaults.
		const older = { ...held, id: "11111111-2222-4333-8444-777777777777", session: { ...held.session, id: "11111111-2222-4333-8444-777777777777" }, carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 6 } };
		run.adopt([older], () => null);
		expect(run.running().find(session => session.id === older.id)).toMatchObject({ attempt: false, workflow: null });
		expect(carries.at(-1)).toMatchObject({ attempt: false, workflow: null, terminalBase: "Terminal" });
	});

	/** A kept shell renamed "Mine", as the host would hold it for the next app: the last record and carry it was sent. */
	async function renamedAndHeld(): Promise<KeptSession> {
		const { port, records, carries } = fakeHost();
		const first = start({ host: port, keepSessions: async () => true });
		const opened = await first.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		first.rename(opened.session.id, "Mine");
		return {
			id: opened.session.id, pid: 7, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "",
			session: records.at(-1)!.session as unknown as KeptSession["session"], carry: carries.at(-1)!, cols: 80, rows: 24,
		};
	}

	const fromFile = (name: string | null) => () => ({ restored: { worktree: `id:${worktree}`, index: 0 }, agent: null, conversation: null, name });

	test("a renamed session taken back keeps its name as the person's when the saved file lacks it (issue 1151)", async () => {
		const held = await renamedAndHeld();
		for (const match of [fromFile(null), () => null]) {
			const next = start({ host: fakeHost().port });
			next.adopt([held], match);
			expect(next.running()[0]).toMatchObject({ name: "Mine" });
		}
	});

	test("the host's name for a renamed session is taken over a name the saved file was not written with yet (issue 1151)", async () => {
		const next = start({ host: fakeHost().port });
		next.adopt([await renamedAndHeld()], fromFile("Older"));
		expect(next.running()[0]).toMatchObject({ name: "Mine" });
	});

	test("a carry from an older app does not say who named a session, so it is read from the saved file as before (issue 1151)", async () => {
		const held = await renamedAndHeld();
		const { renamed: _unsaid, ...carry } = held.carry!;
		const named = start({ host: fakeHost().port });
		named.adopt([{ ...held, carry }], fromFile("Older"));
		expect(named.running()[0]).toMatchObject({ name: "Older" });
		const unnamed = start({ host: fakeHost().port });
		unnamed.adopt([{ ...held, carry }], fromFile(null));
		expect(unnamed.list()[0]!.name).toBe("Mine");
		expect(unnamed.running()[0]).toMatchObject({ name: null });
	});

	test("a kept session nobody renamed is still named automatically, though the file holds its workflow's or attempt's chip name (issue 1151)", async () => {
		const held = await renamedAndHeld();
		for (const [chip, extra, saved] of [["review", { workflow: "review" }, "review"], ["codex-1", { attempt: true }, "codex-1"], ["Claude Code", {}, null]] as const) {
			const { port, terminals } = fakeHost();
			const next = start({ host: port });
			next.adopt([{ ...held, session: { ...held.session, kind: "agent", name: chip }, carry: { ...held.carry!, ...extra, terminalBase: "feat", renamed: false } }], fromFile(saved));
			expect(next.list()[0]!.name).toBe(chip);
			// Its agent ends and a shell goes on in the same chip, which takes a terminal's numbered name.
			terminals.get(held.id)!.end(0);
			expect(await until(() => next.list()[0]!.kind === "terminal")).toBe(true);
			expect(next.list()[0]!.name).toBe("feat");
			expect(next.running()[0]).toMatchObject({ name: null });
			next.killAll();
		}
	});

	test("renaming a session to the name it has still tells the host it is the person's (issue 1151)", async () => {
		const { port, carries } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		expect(carries.at(-1)!.renamed).toBe(false);
		run.rename(opened.session.id, opened.session.name);
		expect(carries.at(-1)!.renamed).toBe(true);
	});

	test("a quit while a kept agent draws its screen again for a phone gives it its row back, since it runs on (issue 1123)", async () => {
		const { port, datas, resizes } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		const { id } = opened.session;
		datas.get(id)!("\x1b[?1049hfull screen");
		run.redraw(id);
		expect(resizes.at(-1)).toEqual([id, 80, 23]);
		run.killAll();
		expect(resizes.slice(-2)).toEqual([[id, 80, 23], [id, 80, 24]]);
		await Bun.sleep(REDRAW_WAIT_MILLISECONDS + 50);
		expect(resizes.filter(([, , rows]) => rows === 24)).toHaveLength(1);
	});

	const DONE = "\x1b]7501;state=done\x07";
	const WORKING = "\x1b]7501;state=working\x07";

	/** A shell at Done as the host would hold it for the next app, its record carrying the seen mark an app sent. `seen` is the host's own word that the mark holds. */
	function heldDone(seen?: HostSession["seen"]): KeptSession {
		const id = "11111111-2222-4333-8444-999999999999";
		const status: ProgramStatus = { state: "done", kind: null, progress: null, app: null, title: null, message: null };
		return {
			id, pid: 7, status: { root: status, children: [], native: true }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "",
			session: { id, kind: "terminal", name: "Terminal", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "sh", state: { kind: "running" }, status, children: [], kept: true, seen: "done" },
			cols: 80, rows: 24,
			carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 5 },
			...(seen === undefined ? {} : { seen }),
		};
	}

	test("a seen mark goes to the host with the record, and one the host vouches for is taken over (issue 1206)", async () => {
		const { port, datas, records } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		const { id } = opened.session;
		datas.get(id)!(DONE);
		expect(await until(() => run.list()[0]!.status?.state === "done")).toBe(true);
		run.see(id);
		expect(records.at(-1)!.session.seen).toBe("done");
		const taken = fakeHost();
		const next = start({ host: taken.port });
		const [adopted] = next.adopt([heldDone("done")], () => null);
		expect(adopted!.seen).toBe("done");
		expect(next.list()[0]!.seen).toBe("done");
		// Told back, so the host keeps it for the app after this one.
		expect(taken.records.at(-1)!.session.seen).toBe("done");
	});

	test("an older host gives back the mark it was sent and never drops it, so its statuses are unseen (issue 1206)", () => {
		const { port, records } = fakeHost();
		const run = start({ host: port });
		const [adopted] = run.adopt([heldDone()], () => null);
		expect(adopted!.status?.state).toBe("done");
		expect(adopted!.seen).toBeUndefined();
		expect("seen" in records.at(-1)!.session).toBe(false);
	});

	test("a vouched mark for another state than the session shows is dropped (issue 1206)", () => {
		const { port, records } = fakeHost();
		const run = start({ host: port });
		const [adopted] = run.adopt([heldDone("error")], () => null);
		expect(adopted!.seen).toBeUndefined();
		expect("seen" in records.at(-1)!.session).toBe(false);
	});

	test.each(["before the session is bound", "once it is bound"] as const)("a turn that came and went in one part, %s, leaves the session unseen (issue 1206)", async when => {
		const { port, datas, records } = fakeHost();
		if (when === "before the session is bound") {
			const adopt = port.adopt;
			port.adopt = (session, data) => {
				const child = adopt(session, data);
				data(WORKING + DONE);
				return child;
			};
		}
		const run = start({ host: port });
		run.adopt([heldDone("done")], () => null);
		if (when === "once it is bound") datas.get(heldDone().id)!(WORKING + DONE);
		expect(await until(() => !("seen" in records.at(-1)!.session))).toBe(true);
		expect(run.list()[0]).toMatchObject({ status: { state: "done" } });
		expect(run.list()[0]!.seen).toBeUndefined();
	});

	test("a turn that came and went in status hook lines leaves the session unseen (issue 1206)", async () => {
		const { port, records } = fakeHost();
		const run = start({ host: port });
		const held = heldDone("done");
		run.adopt([{ ...held, status: { ...held.status, native: false } }], () => null);
		const { id } = held;
		run.hookLine(id, { agent: "cursor", event: "beforeSubmitPrompt" });
		run.hookLine(id, { agent: "cursor", event: "stop" });
		expect(await until(() => run.list()[0]!.status?.app === "cursor")).toBe(true);
		expect(run.list()[0]!.seen).toBeUndefined();
		expect("seen" in records.at(-1)!.session).toBe(false);
	});

	test("closing a kept session asks the host and waits for it", async () => {
		const { port, calls } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request());
		if (opened.outcome !== "opened") throw new Error("not opened");
		await run.close(opened.session.id);
		expect(calls).toContain(`closeAndWait ${opened.session.id}`);
		expect(run.list()).toEqual([]);
		expect(changes.at(-1)).toEqual({ id: opened.session.id, session: null });
	});

	test("closing all lets kept sessions go and ends the ones the app runs; stopping all ends every one", async () => {
		const { port, calls } = fakeHost();
		let keep = true;
		const run = start({ host: port, keepSessions: async () => keep });
		const kept = await run.open(request());
		keep = false;
		const own = await run.open(request());
		if (kept.outcome !== "opened" || own.outcome !== "opened") throw new Error("not opened");
		expect(run.liveCount()).toBe(2);
		expect(run.keptCount()).toBe(1);
		await run.closeAll();
		expect(calls).toContain("detach");
		expect(calls).not.toContain("stopAll");
		expect(run.list()).toEqual([]);
		keep = true;
		const again = await run.open(request());
		keep = false;
		await run.open(request());
		expect(again.outcome).toBe("opened");
		await run.stopAll();
		expect(calls).toContain("stopAll");
		expect(run.list()).toEqual([]);
	});

	test("an agent in the host that ends by itself goes on as a shell in the same session", async () => {
		const { port, calls, terminals } = fakeHost();
		const agent: AgentSetting = { name: "Sh", command: "/bin/sh -c ':'" };
		const run = start({ host: port, keepSessions: async () => true, agents: async () => [agent] });
		const opened = await run.open(request({ agent: "Sh" }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		expect(opened.session.kind).toBe("agent");
		expect(opened.session.kept).toBe(true);
		const id = opened.session.id;
		terminals.get(id)!.end(2);
		expect(await until(() => run.list()[0]?.kind === "terminal")).toBe(true);
		const session = run.list()[0]!;
		expect(session.id).toBe(id);
		expect(session.kept).toBe(true);
		expect(session.state).toEqual({ kind: "running" });
		expect(session.endedAgent?.exitCode).toBe(2);
		// Started again by the host with the same id, taking over from the ended program.
		expect(calls.filter(call => call === `start ${id}`).length).toBe(2);
		expect(run.read(id)!.data).toContain("exited with code 2");
	});

	test("a request for a saved session a kept one took over starts nothing", async () => {
		const { port, calls } = fakeHost();
		const run = start({ host: port, keepSessions: async () => true });
		const opened = await run.open(request({ restore: { worktree: `id:${worktree}`, index: 0 } }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		const starts = calls.filter(call => call.startsWith("start ")).length;
		const second = await run.open(request({ restore: { worktree: `id:${worktree}`, index: 0 } }));
		expect(second.outcome === "opened" && second.session.id).toBe(opened.session.id);
		expect(calls.filter(call => call.startsWith("start ")).length).toBe(starts);
	});

	async function lateHostChip(failFirst: boolean, phone = false) {
		const KEPT = "6f1c2a3e-1111-4222-8333-444455556666";
		const CONVERSATION = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
		const file = join(root, "sessions.json");
		const tag = { worktree: `id:${worktree}`, index: 0 };
		// What the run before saved at quit: Claude Code, kept in the host, in its conversation.
		const savedRun: RunningSession = {
			id: KEPT, worktree: `id:${worktree}`, path: worktree, kind: "agent", agent: "Claude Code", resumable: "claude", program: "claude", conversation: CONVERSATION,
			conversationFolder: join(root, ".claude"), startedAt: 1, name: null, restored: null, pid: 0, typed: null, attempt: false, label: null, workflow: null, kept: KEPT,
		};
		createSessionLayout({ file, running: () => [savedRun], find: () => null }).save();
		const layout = createSessionLayout({ file, running: () => sessions.running(), find: () => null });
		await layout.load();
		const held: KeptSession = {
			id: KEPT, pid: 7, status: { root: null, children: [], native: false }, pasteMode: false, exit: null, leftovers: null, bytes: 0, replay: "claude is still here\r\n",
			session: { id: KEPT, kind: "agent", name: "Claude Code", repository, worktree: `id:${worktree}`, path: worktree, shell: "/bin/sh", command: "claude", state: { kind: "running" }, status: null, children: [], program: "claude", kept: true },
			cols: 80, rows: 24,
			carry: { agent: "Claude Code", resumable: "claude", conversation: CONVERSATION, conversationFolder: join(root, ".claude"), typed: null, startedAt: 1 },
		};
		const { port, calls } = fakeHost();
		const bin = join(root, "bin");
		mkdirSync(bin);
		writeFileSync(join(bin, "claude"), "#!/bin/sh\nexec /bin/sh\n");
		chmodSync(join(bin, "claude"), 0o755);
		// The launch attach missed the host. It answers as the chip opens: the connect that opening makes hands its sessions over, as index.ts takes them.
		// With `failFirst`, the first connect fails for another reason than a host of another version, and the one just before the start hands them over.
		let ensures = 0;
		port.ensure = async () => {
			calls.push("ensure");
			ensures += 1;
			if (failFirst && ensures === 1) throw new Error("not yet");
			sessions.adopt([held], found => layout.adopted(found));
		};
		const run = start({
			host: port, keepSessions: async () => true, agents: async () => [{ name: "Claude Code", command: "claude" }],
			environment: { PATH: `${bin}:${process.env.PATH}`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
			conversations: { exists: () => true, newId: () => "aaaaaaaa-0000-4000-8000-000000000001" },
		});
		const saved = layout.take();
		expect(saved?.worktrees[tag.worktree]!.sessions).toEqual([expect.objectContaining({ kind: "agent", kept: KEPT, conversation: CONVERSATION })]);
		const find = async (path: string) => path === repository ? listed() : null;
		const wakes = createWakes(layout, run, { known: find, fresh: find });
		const place = { repository, worktree };
		const opened = phone
			? await wakes.wake({ ...place, index: 0, key: (await wakes.list(place))[0]!.key }, () => null)
			: await wakes.open(request({ agent: "Claude Code", resume: CONVERSATION, restore: tag }));
		expect(opened.outcome === "opened" && opened.session.id).toBe(KEPT);
		expect(calls.some(call => call.startsWith("closeAndWait"))).toBe(false);
		expect(calls.some(call => call.startsWith("start "))).toBe(false);
		expect(run.list().map(session => session.id)).toEqual([KEPT]);
		expect(run.running()[0]).toMatchObject({ id: KEPT, conversation: CONVERSATION, restored: tag, kept: KEPT });
	}

	test("a saved agent chip whose host answers only as the chip opens is that session, and no second agent starts on its conversation", async () => {
		await lateHostChip(false);
	});

	test("the same when the host answers only to the connect just before the start", async () => {
		await lateHostChip(true);
	});

	test("a phone's wake is answered that session too, and never ends it (issue 1164)", async () => {
		await lateHostChip(false, true);
	});

	test("the same for a phone when the host answers only to the connect just before the start (issue 1164)", async () => {
		await lateHostChip(true, true);
	});
});

// The real host, in this process, and the real client, as the entry and the app run them.
describe.skipIf(!linux)("kept sessions through a real session host", () => {
	let folder: string;
	let worktree: string;
	let host: SessionHost | null;
	let clients: HostClient[];
	let runs: TerminalSessions[];
	let outputs: TerminalOutput[];

	beforeEach(() => {
		folder = mkdtempSync("/tmp/tk-");
		worktree = join(folder, "work");
		mkdirSync(worktree);
		host = null;
		clients = [];
		runs = [];
		outputs = [];
	});

	afterEach(async () => {
		for (const run of runs) run.killAll();
		for (const client of clients) client.detach();
		await host?.stopAll();
		rmSync(folder, { recursive: true, force: true });
	});

	const tokenFile = () => join(folder, "token");
	const socket = () => join(folder, "h.sock");

	function client(options: { protocolVersion?: number } = {}): HostClient {
		const made = createHostClient({
			socketPath: socket(), tokenFile: tokenFile(), startupMilliseconds: 3000, ...options,
			spawnHost: () => {
				host = createSessionHost({ socketPath: socket(), token: loadToken(tokenFile()), folder, startTerminal: startBunTerminal, closeMilliseconds: 300 });
				void host.listen();
			},
		});
		clients.push(made);
		return made;
	}

	test("says it cannot start when its process cannot be spawned, so no host holds anything (issue 1223)", async () => {
		const made = createHostClient({
			socketPath: socket(), tokenFile: tokenFile(),
			spawnHost: () => {
				throw new Error("no bun");
			},
		});
		clients.push(made);
		await expect(made.ensure()).rejects.toBeInstanceOf(HostCannotStart);
	});

	const listed = (): Repository => ({
		path: worktree, name: "work", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [{
			id: "id:work", path: worktree, canonicalPath: worktree, branch: "main", head: null, primary: true, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}],
	});

	function run(port: HostPort, overrides: Partial<TerminalDependencies> = {}): TerminalSessions {
		const made = createTerminalSessions({
			findRepository: async () => listed(),
			onOutput: output => outputs.push(output),
			onChange: () => {},
			environment: { PATH: process.env.PATH, HOME: folder, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
			host: port,
			keepSessions: async () => true,
			closeMilliseconds: 500,
			...overrides,
		});
		runs.push(made);
		return made;
	}

	test("a session started in the host outlives the app's client, and a new launch takes it over with what it printed meanwhile", async () => {
		const first = run(client());
		const opened = await first.open({ repository: worktree, worktree, cols: 80, rows: 24 });
		if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
		const id = opened.session.id;
		first.write(id, "echo before-quit\n");
		expect(await until(() => first.read(id)!.data.includes("before-quit"))).toBe(true);
		const saved = first.running();
		expect(saved[0]!.kept).toBe(id);
		await first.closeAll();
		expect(first.list()).toEqual([]);
		expect(host?.count()).toBe(1);
		// A second launch: attach, adopt, and see what the first printed.
		const second = client();
		const attached = await second.attach();
		expect(attached?.sessions.length).toBe(1);
		const next = run(second);
		const taken = next.adopt(attached!.sessions, () => ({ restored: { worktree: "id:work", index: 0 }, agent: null, conversation: null, name: null }));
		expect(taken.length).toBe(1);
		expect(taken[0]!.id).toBe(id);
		expect(taken[0]!.kept).toBe(true);
		expect(taken[0]!.restored).toEqual({ worktree: "id:work", index: 0 });
		expect(next.read(id)!.data).toContain("before-quit");
		expect(next.running()[0]!.restored).toEqual({ worktree: "id:work", index: 0 });
		// It is the same shell: typing reaches it, and it answers.
		next.write(id, "echo after-adopt\n");
		expect(await until(() => next.read(id)!.data.includes("after-adopt"))).toBe(true);
		// Nothing was typed by adopting.
		expect(next.read(id)!.data.split("before-quit").length).toBeLessThan(5);
		await next.stopAll();
		expect(await until(() => host?.count() === 0)).toBe(true);
	});

	test("a session started in the host is told how agents review, as one in the app is (issue 775)", async () => {
		const made = run(client(), { agentReviews: async () => ({ timberReviews: true, publishWithoutAsking: true }) });
		const opened = await made.open({ repository: worktree, worktree, cols: 80, rows: 24 });
		if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
		const id = opened.session.id;
		expect(opened.session.kept).toBe(true);
		made.write(id, 'echo "reviews:$TIMBER_AGENT_REVIEWS:$TIMBER_REVIEW_PUBLISH:end"\n');
		expect(await until(() => made.read(id)!.data.includes("reviews:on:auto:end"))).toBe(true);
		await made.stopAll();
		expect(await until(() => host?.count() === 0)).toBe(true);
	});

	// The app makes the folder, so the host needs to know nothing of it: any version passes the variable on (issue 1235).
	test("a kept session keeps its crew folder over a quit, and the next launch takes it up", async () => {
		const crews = () => createCrewAsks({ root: folder, mapFile: join(folder, "crew-folders.json"), session: () => ({ repository: worktree, worktree: "id:work", path: worktree, name: "Shell" }), enabled: () => true, onChange: () => {}, beatMilliseconds: 0 });
		const before = crews();
		await before.beat();
		const first = run(client(), { crew: before });
		const opened = await first.open({ repository: worktree, worktree, cols: 200, rows: 24 });
		if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
		const id = opened.session.id;
		first.write(id, 'echo "crew:$TIMBER_APP_CREW:end"\n');
		const told = () => /crew:(\/[^:$]+):end/.exec(first.read(id)!.data)?.[1];
		expect(await until(() => told() !== undefined)).toBe(true);
		const crewFolder = told()!;
		writeFileSync(join(crewFolder, "ask-a.request.json"), JSON.stringify({ schemaVersion: 1, id: "a".repeat(32), command: "ask", session: id, text: "Which port?" }));
		await first.closeAll();
		expect(readdirSync(crewFolder)).toEqual(["ask-a.request.json"]);
		const second = client();
		const attached = await second.attach();
		const after = crews();
		const next = run(second, { crew: after });
		next.adopt(attached!.sessions, () => ({ restored: { worktree: "id:work", index: 0 }, agent: null, conversation: null, name: null }));
		await after.beat();
		expect(after.questions().map(question => [question.session, question.text])).toEqual([[id, "Which port?"]]);
		await next.stopAll();
		expect(existsSync(crewFolder)).toBe(false);
		expect(after.questions()).toEqual([]);
	});

	test("an ended kept session is dismissed when the app lets go, so the host does not outlive the app for nothing", async () => {
		const first = run(client());
		const opened = await first.open({ repository: worktree, worktree, cols: 80, rows: 24 });
		if (opened.outcome !== "opened") throw new Error("not opened");
		first.write(opened.session.id, "exit 4\n");
		expect(await until(() => first.list()[0]?.state.kind === "exited")).toBe(true);
		await first.closeAll();
		// The host is told to forget an ended session, so it does not outlive the app for nothing.
		expect(await until(() => host?.count() === 0)).toBe(true);
	});

	describe("quitting and opening again, and updating, with sessions kept", () => {
		const NEW = "aaaaaaaa-0000-4000-8000-000000000001";
		const OLD = "bbbbbbbb-0000-4000-8000-000000000002";
		const WORKTREE = "id:work";
		const sessionsFile = () => join(folder, "sessions.json");

		/** Pretend `claude` and `codex` that print their arguments, then wait as a shell. */
		function standIns(): string {
			const bin = join(folder, "bin");
			mkdirSync(bin, { recursive: true });
			for (const name of ["claude", "codex"]) {
				writeFileSync(join(bin, name), "#!/bin/sh\necho \"ARGS:$*\"\nexec /bin/sh\n");
				chmodSync(join(bin, name), 0o755);
			}
			return bin;
		}

		const withAgents = (bin: string): Partial<TerminalDependencies> => ({
			environment: { PATH: `${bin}:${process.env.PATH}`, HOME: folder, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
			agents: async () => [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }],
			conversations: { exists: () => true, newId: () => NEW },
		});

		/** The client as a run sees it, counting each session it asks the host to start. */
		function counting(port: HostClient): { port: HostPort; starts: () => number } {
			let starts = 0;
			return { port: { ...port, start: (request, data) => (starts += 1, port.start(request, data)) }, starts: () => starts };
		}

		const layoutOf = (sessions: () => TerminalSessions) => createSessionLayout({ file: sessionsFile(), running: () => sessions().running(), find: () => null });

		async function opened(sessions: TerminalSessions, extra: Partial<OpenTerminalRequest> = {}) {
			const result = await sessions.open({ repository: worktree, worktree, cols: 80, rows: 24, ...extra });
			if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
			return result.session;
		}

		const shows = (sessions: TerminalSessions, id: string, text: string) => until(() => sessions.read(id)?.data.includes(text) === true, 5000);

		/**
		 * Run 1 opens a shell, Claude Code, and Codex, all kept, with Claude Code
		 * shown, and quits as the app does: save, then end. Run 2 is a new app,
		 * which attaches and takes them over as index.ts does, then opens each
		 * saved chip as the window does.
		 */
		async function quitAndOpenAgain(options: { protocolVersion?: number } = {}) {
			const bin = standIns();
			const firstClient = counting(client());
			const first = run(firstClient.port, withAgents(bin));
			const shell = await opened(first);
			const claude = await opened(first, { agent: "Claude Code" });
			const codex = await opened(first, { agent: "Codex", resume: OLD });
			expect([shell, claude, codex].map(session => session.kept)).toEqual([true, true, true]);
			// The spy sees starts: run 1 sent one for each session.
			expect(firstClient.starts()).toBe(3);
			expect(await shows(first, claude.id, `ARGS:--session-id ${NEW}`)).toBe(true);
			expect(await shows(first, codex.id, `ARGS:resume ${OLD}`)).toBe(true);
			first.write(shell.id, "echo before-$((1+1))\n");
			expect(await shows(first, shell.id, "before-2")).toBe(true);
			const layout = layoutOf(() => first);
			await layout.load();
			layout.attend({ visible: true, focused: true, selected: { repository: worktree, worktree, id: WORKTREE }, session: claude.id });
			layout.save();
			first.killAll();
			expect(host?.count()).toBe(3);

			const second = client(options);
			const { port, starts } = counting(second);
			const next = run(port, withAgents(bin));
			const nextLayout = layoutOf(() => next);
			await nextLayout.load();
			second.onAttached(found => next.adopt(found.sessions, session => nextLayout.adopted(session)));
			const attached = await second.attach();
			expect(attached?.sessions.length).toBe(3);
			next.adopt(attached!.sessions, session => nextLayout.adopted(session));
			// What takeSavedSessions answers the window, after any slow hello.
			await second.slow();
			const saved = nextLayout.take();
			return { first: { shell, claude, codex }, next, nextLayout, saved, starts };
		}

		async function expectSameSessions(options: { protocolVersion?: number } = {}) {
			const { first, next, nextLayout, saved, starts } = await quitAndOpenAgain(options);
			const ids = [first.shell.id, first.claude.id, first.codex.id];
			// The file names the same worktree, the same shown chip, and each session by its id at the host.
			expect(saved?.selected).toBe(WORKTREE);
			expect(saved?.worktrees[WORKTREE]!.shown).toBe(1);
			const chips = saved!.worktrees[WORKTREE]!.sessions;
			expect(chips.map(chip => chip.kept)).toEqual(ids);
			expect(chips.map(chip => chip.kind)).toEqual(["terminal", "agent", "agent"]);
			// Each session took the place of its chip, in the same order, with the same agent and conversation.
			const back = [...next.running()].sort((one, other) => one.restored!.index - other.restored!.index);
			expect(back.map(session => session.id)).toEqual(ids);
			expect(back.map(session => session.restored)).toEqual([0, 1, 2].map(index => ({ worktree: WORKTREE, index })));
			expect(back.map(session => session.agent)).toEqual([null, "Claude Code", "Codex"]);
			expect(back.map(session => session.conversation)).toEqual([null, NEW, OLD]);
			expect(back.map(session => session.kept)).toEqual(ids);
			// The window opens each chip with its tag, as it does for a saved chip, and each is the session already there.
			for (const [index, chip] of chips.entries()) {
				const restore = { worktree: WORKTREE, index };
				const agent = chip.kind === "agent" ? { agent: chip.agent, ...(chip.conversation ? { resume: chip.conversation } : {}) } : {};
				const result = await next.open({ repository: worktree, worktree, cols: 80, rows: 24, restore, ...agent });
				nextLayout.restored(restore, result.outcome);
				expect(result.outcome === "opened" && result.session.id).toBe(ids[index]!);
			}
			// Nothing started a second time: no start went to the host, it holds the same three, and each agent started once.
			expect(starts()).toBe(0);
			expect(host?.count()).toBe(3);
			expect(next.list().map(session => session.id).sort()).toEqual([...ids].sort());
			expect(next.read(first.claude.id)!.data.split(`ARGS:--session-id ${NEW}`).length).toBe(2);
			expect(next.read(first.codex.id)!.data.split(`ARGS:resume ${OLD}`).length).toBe(2);
			expect(next.read(first.shell.id)!.data).toContain("before-2");
			// They are still running: each answers what is typed now.
			for (const [index, id] of ids.entries()) {
				next.write(id, `echo after-$((${index}+10))\n`);
				expect(await shows(next, id, `after-${index + 10}`)).toBe(true);
			}
			// The next quit saves them the same way again.
			nextLayout.save();
			const again = parseSavedSessions(readFileSync(sessionsFile(), "utf8"));
			expect(again.ok && again.saved.worktrees[WORKTREE]!.shown).toBe(1);
			expect(again.ok && again.saved.worktrees[WORKTREE]!.sessions.map(chip => chip.kept)).toEqual(ids);
		}

		test("a plain quit and opening again bring back the same sessions, in order, with the same chip shown, and start none again", async () => {
			await expectSameSessions();
		}, 30_000);

		test("the model and effort chosen for a kept agent are still its own after a restart", async () => {
			const bin = standIns();
			const first = run(client(), withAgents(bin));
			const claude = await opened(first, { agent: "Claude Code", model: "haiku", effort: "high" });
			expect(await shows(first, claude.id, "--model haiku --effort high")).toBe(true);
			const layout = layoutOf(() => first);
			await layout.load();
			layout.save();
			first.killAll();
			const again = await launch(bin, true);
			expect(again.sessions.running()).toMatchObject([{ id: claude.id, model: "haiku", effort: "high" }]);
			await again.sessions.closeAll();
		}, 30_000);

		test("an update, a newer app over the same host, brings them back the same way", async () => {
			await expectSameSessions({ protocolVersion: PROTOCOL_VERSION + 1 });
		}, 30_000);

		/** One run of the app, as index.ts and the window make it: it takes over what the host holds, then opens each saved chip. */
		async function launch(bin: string, keep: boolean) {
			const port = client();
			let conversations = 0;
			const sessions = run(port, {
				...withAgents(bin), keepSessions: async () => keep,
				conversations: { exists: () => true, newId: () => `cccccccc-0000-4000-8000-${String(Date.now() % 1e6).padStart(6, "0")}${String(conversations += 1).padStart(6, "0")}` },
			});
			const layout = layoutOf(() => sessions);
			await layout.load();
			const attached = await port.attach();
			if (attached) sessions.adopt(attached.sessions, session => layout.adopted(session));
			await port.slow();
			const chips = layout.take()?.worktrees[WORKTREE]?.sessions ?? [];
			for (const [index, chip] of chips.entries()) await wake(sessions, layout, { worktree: WORKTREE, index }, chip);
			return { sessions, layout, port };
		}

		type App = Awaited<ReturnType<typeof launch>>;

		async function wake(sessions: TerminalSessions, layout: ReturnType<typeof layoutOf>, tag: RestoreTag, chip: SavedSession): Promise<void> {
			const result = await sessions.open(savedRequest({ repository: worktree, path: worktree }, tag, chip));
			layout.restored(tag, result.outcome);
			expect(result.outcome).toBe("opened");
		}

		/** As the app quits: saved first, then its own sessions end and the kept ones run on. */
		async function quit({ sessions, layout, port }: App): Promise<void> {
			layout.save();
			await sessions.closeAll();
			port.detach();
		}

		/** The computer restarts after the app quit: the host and what it held are gone. */
		async function restartComputer(): Promise<void> {
			await host?.stopAll();
			host = null;
		}

		const namesOf = ({ sessions }: App) => [...sessions.running()].sort((one, other) => one.restored!.index - other.restored!.index)
			.map(running => sessions.list().find(session => session.id === running.id)!.name);
		const savedNames = () => {
			const read = parseSavedSessions(readFileSync(sessionsFile(), "utf8"));
			return read.ok ? read.saved.worktrees[WORKTREE]!.sessions.map(chip => chip.name ?? null) : null;
		};

		/** The renamed chips under the person's names, the others under an automatic one, numbered as free names are. */
		const CHIPS = ["Logs", expect.stringMatching(/^Terminal( \d)?$/), "Review", "Review", expect.stringMatching(/^Claude Code( \d)?$/)];
		const CHOSEN = ["Logs", null, "Review", "Review", null];

		/** Two shells and three chips of one agent, two of those renamed alike, and one shell and one agent left as named. */
		async function renamedChips(bin: string, keep: boolean): Promise<App> {
			const app = await launch(bin, keep);
			const ids: string[] = [];
			for (const extra of [{}, {}, { agent: "Claude Code" }, { agent: "Claude Code" }, { agent: "Claude Code" }]) ids.push((await opened(app.sessions, extra)).id);
			app.sessions.rename(ids[0]!, "Logs");
			app.sessions.rename(ids[2]!, "Review");
			app.sessions.rename(ids[3]!, "Review");
			expect(app.sessions.list().map(session => session.name)).toEqual(CHIPS);
			return app;
		}

		for (const keep of [true, false]) {
			test(`renamed chips keep their names through restarts of the app and of the computer, with sessions ${keep ? "kept" : "not kept"} (issue 1151)`, async () => {
				const bin = standIns();
				let app = await renamedChips(bin, keep);
				await quit(app);
				expect(savedNames()).toEqual(CHOSEN);
				// The file has no name for a session that still runs: the host's word puts it back.
				if (keep) writeFileSync(sessionsFile(), readFileSync(sessionsFile(), "utf8").replaceAll(/"name":"(Logs|Review)",/g, ""));
				if (keep) expect(savedNames()).toEqual([null, null, null, null, null]);
				for (const restart of ["app", "app", "computer"]) {
					if (restart === "computer") await restartComputer();
					app = await launch(bin, keep);
					expect(namesOf(app)).toEqual(CHIPS);
					await quit(app);
					expect(savedNames()).toEqual(CHOSEN);
				}
			}, 60_000);

			test(`renamed chips keep their names when put to sleep and woken, with sessions ${keep ? "kept" : "not kept"} (issue 1151)`, async () => {
				const app = await renamedChips(standIns(), keep);
				for (const session of app.sessions.list()) if (session.kind === "agent") expect(await shows(app.sessions, session.id, "ARGS:")).toBe(true);
				const outcomes = app.layout.sleep(app.sessions.list().map(session => session.id));
				expect(outcomes.map(outcome => outcome.outcome)).toEqual(CHIPS.map(() => "asleep"));
				for (const { id } of outcomes) await app.sessions.close(id);
				const slept = outcomes.flatMap(outcome => outcome.outcome === "asleep" ? [outcome] : []);
				expect(slept.map(outcome => outcome.saved.name ?? null)).toEqual(CHOSEN);
				for (const { tag, saved } of slept) await wake(app.sessions, app.layout, tag, saved);
				expect(namesOf(app)).toEqual(CHIPS);
			}, 30_000);
		}

		/** The line that makes a session's shell report a status, as typed into it. The typed text echoes with no escape byte, so only what runs is read. */
		const report = (state: string, more = "") => `printf '\\033]7501;state=${state}${more}\\007'\n`;
		const recordOf = (app: App, id: string) => app.sessions.list().find(session => session.id === id)!;
		const shownAs = (app: App, ids: string[]) => ids.map(id => shownStatus(recordOf(app, id)).kind);

		/** What the host says of its sessions to a visitor, which attaches nothing: no app is its client meanwhile. */
		async function visit(): Promise<HostSession[]> {
			const reader = createFrameReader();
			let sessions: HostSession[] | null = null;
			const peer = await Bun.connect({
				unix: socket(),
				socket: {
					data(_socket, bytes) {
						for (const frame of reader.push(bytes)) {
							const message = parseHostMessage(frame);
							if (message?.type === "hello") sessions = message.sessions;
						}
					},
				},
			});
			peer.write(encodeProtocolMessage({ type: "hello", version: PROTOCOL_VERSION, token: readToken(tokenFile())! }));
			await until(() => sessions !== null);
			peer.end();
			return sessions ?? [];
		}

		test("what was seen stays seen through quits, and what was not stays unseen (issue 1206)", async () => {
			const bin = standIns();
			let app = await launch(bin, true);
			const done = (await opened(app.sessions, { agent: "Claude Code" })).id;
			const failed = (await opened(app.sessions)).id;
			const crashed = (await opened(app.sessions, { agent: "Claude Code" })).id;
			const unread = (await opened(app.sessions)).id;
			const blocked = (await opened(app.sessions)).id;
			const ids = [done, failed, crashed, unread, blocked];
			for (const id of [done, crashed]) expect(await shows(app.sessions, id, "ARGS:")).toBe(true);
			app.sessions.write(done, report("done"));
			app.sessions.write(failed, report("error"));
			// The agent ends with a failure, and a shell goes on in its chip, shown as crashed.
			app.sessions.write(crashed, "exit 3\n");
			app.sessions.write(unread, report("done"));
			app.sessions.write(blocked, report("blocked"));
			const statuses = ["done", "error", "crashed", "done", "needs-you"] as const;
			expect(await until(() => shownAs(app, ids).join() === statuses.join())).toBe(true);
			// Nothing is awaited between the last of these and the quit.
			for (const id of [done, failed, crashed, blocked]) app.sessions.see(id);
			await quit(app);
			for (let restart = 0; restart < 2; restart += 1) {
				app = await launch(bin, true);
				expect(shownAs(app, ids)).toEqual([...statuses]);
				expect(ids.map(id => recordOf(app, id).seen)).toEqual(["done", "error", "crashed", undefined, undefined]);
				const list = app.sessions.list();
				// The window's finished order and repository summary, and what a phone draws quiet.
				expect(withFinishedOrder([], { before: [], now: list, shownBefore: null, shownNow: null })).toEqual([unread]);
				expect(unseenStatuses(list, withSeenStatuses({}, list, null)).map(status => status.kind).sort()).toEqual(["done", "needs-you"]);
				expect(seenIn(list)).toEqual({ [done]: "done", [failed]: "error", [crashed]: "crashed" });
				await quit(app);
			}
		}, 60_000);

		test("what was seen stays seen when the app was killed, with nothing saved (issue 1206)", async () => {
			const bin = standIns();
			let app = await launch(bin, true);
			const id = (await opened(app.sessions)).id;
			app.sessions.write(id, report("done"));
			expect(await until(() => shownAs(app, [id])[0] === "done")).toBe(true);
			app.sessions.see(id);
			// Killed: no save and nothing closed, only the connection goes.
			app.port.detach();
			app = await launch(bin, true);
			expect(recordOf(app, id).seen).toBe("done");
		}, 30_000);

		test("an agent that went from Done to Working to Done while the app was closed is unseen (issue 1206)", async () => {
			const bin = standIns();
			let app = await launch(bin, true);
			const id = (await opened(app.sessions)).id;
			const go = join(folder, "go");
			app.sessions.write(id, report("done"));
			expect(await until(() => shownAs(app, [id])[0] === "done")).toBe(true);
			app.sessions.see(id);
			// The next turn waits for a file, so it runs only once the app is gone. Its Done says "again".
			app.sessions.write(id, `while [ ! -e ${go} ]; do sleep 0.02; done; ${report("working").trim()}; ${report("done", ":msg=YWdhaW4=")}`);
			await quit(app);
			writeFileSync(go, "");
			expect(await until(async () => (await visit())[0]?.status.root?.message === "again")).toBe(true);
			app = await launch(bin, true);
			expect(shownAs(app, [id])).toEqual(["done"]);
			expect(recordOf(app, id).seen).toBeUndefined();
		}, 30_000);
	});

	test("thirty kept sessions with full buffers are all taken over, timed against the attach limit and the late window", async () => {
		const COUNT = 30;
		const first = run(client());
		const ids: string[] = [];
		for (let index = 0; index < COUNT; index += 1) {
			const result = await first.open({ repository: worktree, worktree, cols: 80, rows: 24 });
			if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
			ids.push(result.session.id);
		}
		// More than the buffer holds, so each host buffer is full.
		for (const id of ids) first.write(id, `yes 0123456789abcdefghijklmnopqrstuvwxyz | head -c ${SCROLLBACK_LIMIT + 100_000}; echo; echo full-$((40+2))\n`);
		if (!await until(() => ids.every(id => first.read(id)!.data.includes("full-42")), 60_000)) {
			// What each session that did not finish holds, so a run that stalls says where.
			const stuck = ids.map((id, index) => ({ index, text: first.read(id)?.data ?? null, state: first.list().find(session => session.id === id)?.state })).filter(one => !one.text?.includes("full-42"));
			// What the host itself kept of them says which side stalled: a full host buffer means the app was not sent it.
			const probe = await client().attach();
			const kept = new Map((probe?.sessions ?? []).map(session => [session.session.id, session.replay] as const));
			throw new Error(`${stuck.length} of ${COUNT} sessions never printed full-42; the host holds ${host?.count()}. ${stuck.slice(0, 4).map(one => `#${one.index} ${JSON.stringify(one.state)} ${one.text === null ? "unread" : `app has ${one.text.length} chars`}, host kept ${kept.get(ids[one.index]!)?.length ?? "nothing"} chars${kept.get(ids[one.index]!)?.includes("full-42") ? " with full-42" : " without full-42"}`).join(" | ")}`);
		}
		first.killAll();
		expect(host?.count()).toBe(COUNT);

		const second = client();
		const next = run(second);
		let path = "attach";
		let replays: number[] = [];
		const started = performance.now();
		second.onAttached(found => {
			path = "late";
			replays = found.sessions.map(session => session.replay.length);
			next.adopt(found.sessions);
		});
		const attached = await second.attach();
		if (attached !== null) {
			replays = attached.sessions.map(session => session.replay.length);
			next.adopt(attached.sessions);
		}
		else await second.slow();
		const elapsed = performance.now() - started;
		console.log(`${COUNT} kept sessions, shortest buffer ${Math.min(...replays)} of ${SCROLLBACK_LIMIT}: taken over in ${elapsed.toFixed(0)} ms through ${path}; attach limit ${ATTACH_MILLISECONDS} ms, late window ${LATE_MILLISECONDS} ms`);
		expect(next.list().length).toBe(COUNT);
		expect(ids.every(id => next.read(id)!.data.includes("full-42"))).toBe(true);
		// A full buffer drops whole parts as it reads them, so it holds the limit less at most one part read from the terminal. A part can be more than a quarter of the limit: a run on a slow machine read one of 132 thousand characters.
		expect(replays.length).toBe(COUNT);
		expect(replays.every(length => length <= SCROLLBACK_LIMIT && length > SCROLLBACK_LIMIT * 0.5)).toBe(true);
		expect(elapsed).toBeLessThan(ATTACH_MILLISECONDS + LATE_MILLISECONDS);
	}, 120_000);
});

describe.skipIf(!linux)("first opens at once, through a host process of its own", () => {
	let folder: string;
	let worktree: string;
	let runs: TerminalSessions[];
	let clients: HostClient[];

	beforeEach(() => {
		folder = realpathSync(mkdtempSync("/tmp/tr-"));
		worktree = join(folder, "work");
		mkdirSync(worktree);
		runs = [];
		clients = [];
	});

	afterEach(async () => {
		for (const run of runs) run.killAll();
		for (const client of clients) client.detach();
		// A failed check leaves the detached host holding shells: it is stopped whatever happened.
		const socketPath = join(folder, "h.sock");
		const token = readToken(join(folder, "token"));
		if (token !== null) await stopHostAt(socketPath, token, 5000);
		rmSync(folder, { recursive: true, force: true });
	});

	const listed = (): Repository => ({
		path: worktree, name: "work", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [{
			id: "id:work", path: worktree, canonicalPath: worktree, branch: "main", head: null, primary: true, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}],
	});

	/** The app's sessions with a client whose host is a real process, as the app starts it, counting each start. */
	function app() {
		const socketPath = join(folder, "h.sock");
		const spawns = { count: 0 };
		const client = createHostClient({
			socketPath, tokenFile: join(folder, "token"), startupMilliseconds: 10_000,
			spawnHost: path => {
				spawns.count += 1;
				spawnHostProcess(path, { PATH: process.env.PATH, HOME: folder }, folder);
			},
		});
		clients.push(client);
		const lost: LostReason[] = [];
		client.onLost(reason => void lost.push(reason));
		const taken = { count: 0 };
		const sessions = createTerminalSessions({
			findRepository: async () => listed(),
			onOutput: () => {},
			onChange: () => {},
			environment: { PATH: process.env.PATH, HOME: folder, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
			host: client, keepSessions: async () => true, closeMilliseconds: 500, onHostTaken: () => void (taken.count += 1),
		});
		runs.push(sessions);
		return { client, sessions, spawns, lost, taken };
	}

	async function openAtOnce(sessions: TerminalSessions, count: number): Promise<string[]> {
		const results = await Promise.all(Array.from({ length: count }, () => sessions.open({ repository: worktree, worktree, cols: 80, rows: 24 })));
		return results.map(result => result.outcome === "opened" ? (result.session.kept ? "kept" : "app") : `${result.outcome}: ${"message" in result ? result.message : ""}`);
	}

	for (const count of [3, 5]) {
		test(`${count} first opens at once all start in one host, and none is taken for another window's`, async () => {
			const { client, sessions, spawns, lost, taken } = app();
			expect(await openAtOnce(sessions, count)).toEqual(Array.from({ length: count }, () => "kept"));
			// Long enough for a lost connection to be told.
			await Bun.sleep(500);
			expect(spawns.count).toBe(1);
			expect(lost).toEqual([]);
			expect(taken.count).toBe(0);
			expect(client.count()).toBe(count);
			expect(sessions.list().every(session => session.state.kind === "running")).toBe(true);
		}, 30_000);
	}

	test("after one kept session and Stop all, three opens at once start one new host, and none is taken", async () => {
		const { client, sessions, spawns, lost, taken } = app();
		expect(await openAtOnce(sessions, 1)).toEqual(["kept"]);
		expect((await sessions.stopKept()).outcome).toBe("stopped");
		expect(await openAtOnce(sessions, 3)).toEqual(["kept", "kept", "kept"]);
		await Bun.sleep(500);
		expect(spawns.count).toBe(2);
		expect(lost).toEqual([]);
		expect(taken.count).toBe(0);
		expect(client.count()).toBe(3);
		expect(sessions.list().every(session => session.state.kind === "running")).toBe(true);
	}, 30_000);
});
