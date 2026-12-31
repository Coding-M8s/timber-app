import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findCodexConversation, findCursorConversation, listCodexConversations } from "../src/bun/agent-conversations";
import { SESSIONS_FILE_LIMIT, createSessionLayout, endedKey, sessionsFilePath, type SessionLayoutDependencies } from "../src/bun/session-layout";
import type { RunningSession } from "../src/bun/terminals";
import type { AgentSetting } from "../src/shared/agent";
import { parseSavedSessions } from "../src/shared/saved-sessions";
import type { Attention } from "../src/shared/attention";
import { SLEEP_REFUSALS, readsAsTyped, workflowSleepRefusal } from "../src/shared/sleep";
import type { ForegroundProcess } from "../src/shared/typed-agent";

const CLAUDE = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
const CODEX = "01a17995-a303-7160-8d6d-d7587e0d5d50";
const FOUND = "01a17995-a303-7160-8d6d-d7587e0d5d51";
const THIRD = "01a17995-a303-7160-8d6d-d7587e0d5d52";

let root: string;
let file: string;
let live: RunningSession[];
let warnings: string[];
let searches: { cwd: string; since: number; taken: string[]; budget: number }[];
let answer: (cwd: string) => string | null;

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-layout-")));
	file = sessionsFilePath(join(root, "settings.json"));
	live = [];
	warnings = [];
	searches = [];
	answer = () => null;
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function layout(overrides: Partial<SessionLayoutDependencies> = {}) {
	return createSessionLayout({
		file,
		running: () => live,
		find: (_store, options) => {
			searches.push({ cwd: options.cwd, since: options.since, taken: [...options.taken].sort(), budget: options.budget });
			return answer(options.cwd);
		},
		warn: message => warnings.push(message),
		// The saves while the app runs are tested with their own timers (tests/session-layout-running.test.ts).
		heldBack: { timers: { set: () => 0, clear: () => undefined } },
		...overrides,
	});
}

const session = (id: string, worktree: string, more: Partial<RunningSession> = {}): RunningSession => ({
	id, worktree, path: `/r/${worktree}`, kind: "terminal", agent: null, resumable: null, conversation: null, startedAt: 10_000, name: null, restored: null, program: null, conversationFolder: null, pid: 0, typed: null, attempt: false, label: null, workflow: null, ...more,
});
const claude = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "agent", agent: "Claude Code", resumable: "claude", program: "claude", conversation: CLAUDE, conversationFolder: "/home/a/.claude", ...more });
const codex = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "agent", agent: "Codex", resumable: "codex", program: "codex", conversationFolder: "/home/a/.codex", ...more });
const grok = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "agent", agent: "Grok Build", resumable: "grok", program: "grok", conversation: CLAUDE, conversationFolder: "/home/a/.grok", ...more });
const cursor = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "agent", agent: "Cursor CLI", resumable: "cursor", program: "cursor", conversationFolder: "/home/a/.cursor", ...more });
const multiplexer = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "multiplexer", multiplexer: "Zellij", ...more });
const attention = (worktree: string | null, chip: string | null): Attention => ({
	visible: true, focused: true, selected: worktree === null ? null : { repository: "/r", worktree: `/r/${worktree}`, id: worktree }, session: chip,
});

async function reopened() {
	const next = layout();
	await next.load();
	return next.take();
}

describe("the sessions saved at quit", () => {
	test("no file gives nothing to restore and no warning", async () => {
		expect(await reopened()).toBeNull();
		expect(warnings).toEqual([]);
	});

	test("the file is beside the settings file", () => {
		const folder = join("/home/a", ".config", "timber-app");
		expect(sessionsFilePath(join(folder, "settings.json"))).toBe(join(folder, "sessions.json"));
	});

	test("what one run saves, the next takes once", async () => {
		live = [session("1", "w1"), claude("2", "w1"), session("3", "w1", { name: "dev server" })];
		const first = layout();
		first.attend(attention("w1", "2"));
		first.save();
		const next = layout();
		await next.load();
		expect(next.take()).toEqual({ selected: "w1", worktrees: { w1: { shown: 1, sessions: [{ kind: "terminal" }, { kind: "agent", agent: "Claude Code", conversation: CLAUDE }, { kind: "terminal", name: "dev server" }] } } });
		expect(next.take()).toBeNull();
		expect(warnings).toEqual([]);
	});

	test("a multiplexer is saved by its name in Settings, with the name the person gave its chip, and carried until it starts (issue 1115)", async () => {
		live = [session("1", "w1"), multiplexer("2", "w1"), multiplexer("3", "w1", { multiplexer: "tmux", name: "logs" })];
		const first = layout();
		first.attend(attention("w1", "2"));
		first.save();
		const sessions = [{ kind: "terminal" as const }, { kind: "multiplexer" as const, multiplexer: "Zellij" }, { kind: "multiplexer" as const, multiplexer: "tmux", name: "logs" }];
		const next = layout();
		await next.load();
		expect(next.take()?.worktrees.w1).toEqual({ shown: 1, sessions });
		// One started again, one never shown, and one whose multiplexer left Settings: the last two are kept, the last with a miss (issue 1221).
		live = [session("4", "w1", { restored: { worktree: "w1", index: 0 } })];
		next.restored({ worktree: "w1", index: 0 }, "opened");
		next.restored({ worktree: "w1", index: 2 }, "not-configured");
		next.save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([...sessions.slice(0, 2), { ...sessions[2]!, missed: 1 }]);
	});

	test("a multiplexer is never put to sleep, by hand, by the timer, or with its worktree (issue 1115)", () => {
		live = [session("1", "w1"), multiplexer("2", "w1")];
		const first = layout();
		const kept = { id: "2", outcome: "kept", reason: SLEEP_REFUSALS.multiplexer };
		expect(first.sleepable(["2"])).toEqual({ 2: SLEEP_REFUSALS.multiplexer });
		expect(first.sleep(["2"])).toEqual([kept] as never);
		expect(first.sleep(["2"], { idle: 30 })).toEqual([kept] as never);
		expect(first.sleep(["1", "2"], { snooze: "w1" })).toEqual([{ id: "1", outcome: "kept", reason: SLEEP_REFUSALS.others }, kept] as never);
	});

	test("the file on disk is the minimal shape", () => {
		live = [session("1", "w1"), claude("2", "w1")];
		const first = layout();
		first.attend(attention("w1", "2"));
		first.save();
		const text = readFileSync(file, "utf8");
		expect(Object.keys(JSON.parse(text)).sort()).toEqual(["selected", "version", "worktrees"]);
		for (const left of ["\"id\"", "\"path\"", "\"repository\"", "\"command\"", "\"shell\"", "/r/w1", "startedAt", "resumable", "null"]) expect(text).not.toContain(left);
		// Nothing is left beside it.
		expect(readdirSync(root)).toEqual(["sessions.json"]);
	});

	test("the shown chip of every worktree is remembered as the selection moves", async () => {
		live = [session("a", "w1"), session("c", "w1"), session("x", "w2"), session("b", "w2")];
		const first = layout();
		first.attend(attention("w1", "a"));
		first.attend(attention("w2", "b"));
		first.attend(attention("w1", "c"));
		// While Timber is not ready the window reports no selection. That changes nothing.
		first.attend(attention(null, null));
		first.save();
		const taken = await reopened();
		expect(taken?.selected).toBe("w1");
		expect(taken?.worktrees.w1!.shown).toBe(1);
		expect(taken?.worktrees.w2!.shown).toBe(1);
	});

	test("a damaged file is moved aside and saving works again", async () => {
		writeFileSync(file, "{oops");
		const damaged = layout();
		await damaged.load();
		expect(damaged.take()).toBeNull();
		expect(readFileSync(`${file}.damaged`, "utf8")).toBe("{oops");
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain("damaged");
		live = [session("1", "w1")];
		damaged.save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "terminal" }]);
	});

	test("a newer file is left byte for byte and nothing is saved in this run", async () => {
		const text = "{\"version\":2,\"worktrees\":{\"w\":{\"anything\":true}}}";
		writeFileSync(file, text);
		const newer = layout();
		await newer.load();
		expect(newer.take()).toBeNull();
		live = [session("1", "w1")];
		newer.save();
		newer.resume();
		newer.save();
		expect(readFileSync(file, "utf8")).toBe(text);
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain("newer");
	});

	test("saving twice writes once; after resume it writes again", async () => {
		live = [session("1", "w1")];
		const first = layout();
		first.save();
		// As closeAll would leave it.
		live = [];
		first.save();
		expect(JSON.parse(readFileSync(file, "utf8")).worktrees.w1.sessions).toHaveLength(1);
		first.resume();
		first.save();
		expect(JSON.parse(readFileSync(file, "utf8")).worktrees).toEqual({});
	});

	test("a saved session opened again and then closed does not come back", async () => {
		writeFileSync(file, "{\"version\":1,\"worktrees\":{\"w1\":{\"shown\":0,\"sessions\":[{\"kind\":\"terminal\"}]}}}");
		const first = layout();
		await first.load();
		first.take();
		first.restored({ worktree: "w1", index: 0 }, "opened");
		first.save();
		expect(await reopened()).toBeNull();
	});

	test("the one Codex session of a worktree gets the conversation found for its folder", async () => {
		live = [session("1", "w1"), codex("2", "w1", { conversation: CODEX, startedAt: 50_000 })];
		answer = () => FOUND;
		// A clock that stands still, so the budget is exactly what is left.
		const first = layout({ now: () => 1_000 });
		first.save();
		expect(searches).toEqual([{ cwd: "/r/w1", since: 48_000, taken: [], budget: 300 }]);
		expect((await reopened())?.worktrees.w1!.sessions[1]).toEqual({ kind: "agent", agent: "Codex", conversation: FOUND });
	});

	test("when nothing is found the Codex session keeps the conversation it was opened with, or has none", async () => {
		live = [codex("1", "w1", { conversation: CODEX }), codex("2", "w2")];
		layout().save();
		const taken = await reopened();
		expect(taken?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Codex", conversation: CODEX }]);
		expect(taken?.worktrees.w2!.sessions).toEqual([{ kind: "agent", agent: "Codex" }]);
	});

	test("two Codex sessions in one worktree are never guessed apart", async () => {
		live = [codex("1", "w1", { conversation: CODEX }), codex("2", "w1")];
		answer = () => FOUND;
		layout().save();
		expect(searches).toEqual([]);
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Codex", conversation: CODEX }, { kind: "agent", agent: "Codex" }]);
	});

	test("a conversation is never given to two sessions", async () => {
		live = [claude("0", "w0"), codex("1", "w1"), codex("2", "w2")];
		answer = () => FOUND;
		layout().save();
		expect(searches.map(search => search.taken)).toEqual([[CLAUDE], [CLAUDE, FOUND].sort()]);
		const taken = await reopened();
		expect(taken?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Codex", conversation: FOUND }]);
		expect(taken?.worktrees.w2!.sessions).toEqual([{ kind: "agent", agent: "Codex" }]);
	});

	test("the searches at quit have 300 ms in all", () => {
		let clock = 0;
		live = [codex("1", "w1"), codex("2", "w2"), codex("3", "w3")];
		const first = layout({
			now: () => clock,
			find: (_store, options) => {
				searches.push({ cwd: options.cwd, since: options.since, taken: [], budget: options.budget });
				clock += 200;
				return null;
			},
		});
		first.save();
		expect(searches.map(search => search.budget)).toEqual([300, 100]);
		expect(existsSync(file)).toBe(true);
	});

	test("a search that throws does not stop the save", async () => {
		live = [codex("1", "w1", { conversation: CODEX })];
		layout({ find: () => { throw new Error("broken"); } }).save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Codex", conversation: CODEX }]);
	});

	test.skipIf(process.platform === "win32")("a folder that cannot be written warns and never throws", () => {
		live = [session("1", "w1")];
		const broken = layout({ file: "/proc/nope/sessions.json" });
		expect(() => broken.save()).not.toThrow();
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain("/proc/nope/sessions.json");
	});

	test("discard deletes the file, the damaged copy, and temp files, and nothing is written after", () => {
		live = [session("1", "w1")];
		writeFileSync(`${file}.damaged`, "x");
		writeFileSync(`${file}.123.abc.tmp`, "x");
		writeFileSync(join(root, "settings.json"), "{}");
		const first = layout();
		first.save();
		first.discard();
		expect(readdirSync(root)).toEqual(["settings.json"]);
		first.resume();
		first.save();
		expect(readdirSync(root)).toEqual(["settings.json"]);
	});

	test("200 worktrees with 5 sessions each are all saved, in under 100 KiB", async () => {
		for (let worktree = 0; worktree < 200; worktree += 1) {
			const id = `/home/someone/work/timber/.git\u0000verified\u0000/home/someone/work/timber-worktrees/feature-${worktree}`;
			live.push(
				session(`${worktree}-1`, id), session(`${worktree}-2`, id, { name: "dev server" }), claude(`${worktree}-3`, id, { conversation: crypto.randomUUID() }),
				codex(`${worktree}-4`, id, { conversation: crypto.randomUUID() }), session(`${worktree}-5`, id),
			);
		}
		layout({ find: () => null }).save();
		expect(readFileSync(file).length).toBeLessThan(100 * 1024);
		expect(Object.keys((await reopened())!.worktrees)).toHaveLength(200);
	});

	test("the worst case, a real Codex search in 200 worktrees over 600 session files, still saves every worktree", async () => {
		const home = join(root, "codex home");
		const since = Date.now() - 60_000;
		// Session files of other folders, as many as a busy month leaves, with first lines as long as Codex writes them.
		for (let at = 0; at < 600; at += 1) {
			const time = new Date(since - (at % 3) * 86_400_000 + at * 10);
			const day = join(home, "sessions", String(time.getFullYear()), String(time.getMonth() + 1).padStart(2, "0"), String(time.getDate()).padStart(2, "0"));
			mkdirSync(day, { recursive: true });
			const id = `${String(at).padStart(8, "0")}-0000-4000-8000-000000000000`;
			const meta = { type: "session_meta", payload: { id, timestamp: time.toISOString(), cwd: "/elsewhere", source: "cli", base_instructions: { text: "x".repeat(20_000) } } };
			writeFileSync(join(day, `rollout-${time.getTime()}-${id}.jsonl`), `${JSON.stringify(meta)}\n`);
		}
		for (let worktree = 0; worktree < 200; worktree += 1) {
			live.push(session(`${worktree}-1`, `w${worktree}`), codex(`${worktree}-2`, `w${worktree}`, { startedAt: since }));
		}
		layout({ find: (_store, options) => findCodexConversation({ ...options, folder: home }) }).save();
		expect(Object.keys((await reopened())!.worktrees)).toHaveLength(200);
	});
});

describe("saved sessions that did not open again in this run", () => {
	const saved = (worktrees: Record<string, unknown>, selected?: string) => writeFileSync(file, JSON.stringify({ version: 1, ...(selected ? { selected } : {}), worktrees }));
	const T = (name: string) => ({ kind: "terminal" as const, name });

	async function loaded(overrides: Partial<SessionLayoutDependencies> = {}) {
		const first = layout(overrides);
		await first.load();
		first.take();
		return first;
	}

	test("quitting before any opened keeps them all, with the selection", async () => {
		saved({ w1: { shown: 1, sessions: [T("a"), T("b")] }, w2: { shown: 0, sessions: [T("c")] } }, "w2");
		(await loaded()).save();
		expect(await reopened()).toEqual({ selected: "w2", worktrees: { w1: { shown: 1, sessions: [T("a"), T("b")] }, w2: { shown: 0, sessions: [T("c")] } } });
	});

	test("quitting while a worktree still opens keeps the rest in their saved order", async () => {
		saved({ w1: { shown: 2, sessions: [T("a"), T("b"), T("c")] } });
		const first = await loaded();
		live = [session("1", "w1", { name: "a", restored: { worktree: "w1", index: 0 } })];
		first.restored({ worktree: "w1", index: 0 }, "opened");
		first.save();
		expect(await reopened()).toEqual({ worktrees: { w1: { shown: 2, sessions: [T("a"), T("b"), T("c")] } } });
	});

	test("a session that runs counts even before its answer was noted", async () => {
		saved({ w1: { shown: 0, sessions: [T("a")] } });
		const first = await loaded();
		live = [session("1", "w1", { name: "a", restored: { worktree: "w1", index: 0 } })];
		first.save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([T("a")]);
	});

	test("a session opened in this run goes after the saved ones still to come", async () => {
		saved({ w1: { shown: 0, sessions: [T("a"), T("b")] } });
		const first = await loaded();
		live = [session("1", "w1", { name: "a", restored: { worktree: "w1", index: 0 } }), session("2", "w1", { name: "new" })];
		first.restored({ worktree: "w1", index: 0 }, "opened");
		first.save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([T("a"), T("b"), T("new")]);
	});

	test("one that failed to start is kept with a miss, and dropped after three launches in a row", async () => {
		saved({ w1: { shown: 0, sessions: [{ kind: "agent", agent: "Codex" }] } });
		for (const missed of [1, 2]) {
			const run = await loaded();
			run.restored({ worktree: "w1", index: 0 }, "not-found");
			run.restored({ worktree: "w1", index: 0 }, "not-found");
			run.save();
			expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Codex", missed }]);
		}
		const last = await loaded();
		last.restored({ worktree: "w1", index: 0 }, "failed");
		// It sleeps on in this run, where its chip shows and a phone lists it (issue 1221); only the file leaves it out.
		expect(last.sleepingIn("w1").map(({ index }) => index)).toEqual([0]);
		expect(last.asleep()).toMatchObject([{ worktree: "w1", snoozed: false, sessions: [{ index: 0 }] }]);
		last.save();
		expect(await reopened()).toBeNull();
	});

	test("one whose agent left Settings is kept with a miss, for when it is added again (issue 1221)", async () => {
		saved({ w1: { shown: 0, sessions: [{ kind: "agent", agent: "Gone" }, T("a")] } });
		const first = await loaded();
		first.restored({ worktree: "w1", index: 0 }, "not-configured");
		first.save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Gone", missed: 1 }, T("a")]);
	});

	test("a sleeping chip the person closed is dropped, one that never started is kept without a miss, and a tag that is not one drops nothing", async () => {
		saved({ w1: { shown: 0, sessions: [T("a"), { kind: "agent", agent: "Codex", missed: 1 }, T("c")] } });
		const first = await loaded();
		first.drop({ worktree: "w1", index: 0 });
		first.drop({ worktree: "w1", index: -1 });
		first.drop("w1");
		first.save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Codex", missed: 1 }, T("c")]);
	});

	test("a worktree the window found gone is dropped; only strings are read", async () => {
		saved({ w1: { shown: 0, sessions: [T("a")] }, w2: { shown: 0, sessions: [T("b")] } });
		const first = await loaded();
		first.forget(["w1", 7]);
		first.forget("w2");
		first.save();
		expect(Object.keys((await reopened())!.worktrees)).toEqual(["w2"]);
	});

	test("a tag that is not one, or names nothing saved, changes nothing", async () => {
		saved({ w1: { shown: 0, sessions: [T("a")] } });
		const first = await loaded();
		for (const tag of [null, "w1", { worktree: "w1", index: -1 }, { worktree: "w1", index: 0.5 }, { worktree: "w9", index: 0 }, { worktree: "w1", index: 4 }]) first.restored(tag, "opened");
		first.save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([T("a")]);
	});

	test("a worktree not visited in this run keeps its shown chip over a second restart", async () => {
		saved({ w1: { shown: 0, sessions: [T("a")] }, w2: { shown: 2, sessions: [T("b"), T("c"), T("d")] } }, "w1");
		const first = await loaded();
		live = [
			session("1", "w1", { name: "a", restored: { worktree: "w1", index: 0 } }),
			...["b", "c", "d"].map((name, index) => session(`w2-${index}`, "w2", { name, restored: { worktree: "w2", index } })),
		];
		for (const index of [0, 1, 2]) first.restored({ worktree: "w2", index }, "opened");
		first.restored({ worktree: "w1", index: 0 }, "opened");
		first.attend(attention("w1", "1"));
		first.save();
		expect((await reopened())?.worktrees.w2!.shown).toBe(2);
	});

	test("when the saved shown chip did not open, the nearest one before it shows", async () => {
		saved({ w1: { shown: 2, sessions: [T("a"), T("b"), { kind: "agent", agent: "Gone" }] } });
		const first = await loaded();
		live = [0, 1].map(index => session(`${index}`, "w1", { name: ["a", "b"][index]!, restored: { worktree: "w1", index } }));
		for (const index of [0, 1]) first.restored({ worktree: "w1", index }, "opened");
		first.drop({ worktree: "w1", index: 2 });
		first.save();
		expect((await reopened())?.worktrees.w1).toEqual({ shown: 1, sessions: [T("a"), T("b")] });
	});

	test("a worktree id like __proto__ is only a key", async () => {
		writeFileSync(file, '{"version":1,"worktrees":{"__proto__":{"shown":0,"sessions":[{"kind":"terminal"}]}}}');
		const read = await reopened();
		expect(Object.getPrototypeOf(read!.worktrees)).toBeNull();
		expect(Object.keys(read!.worktrees)).toEqual(["__proto__"]);
		const first = await loaded();
		first.save();
		expect(readFileSync(file, "utf8")).toContain('"__proto__"');
	});

	test("a file over the limit is not read, and is moved aside", async () => {
		writeFileSync(file, `{"version":1,"worktrees":{},"pad":"${"x".repeat(SESSIONS_FILE_LIMIT)}"}`);
		expect(await reopened()).toBeNull();
		expect(existsSync(`${file}.damaged`)).toBe(true);
	});
});

describe("conversations checked at quit", () => {
	test("a Codex session is not given the conversation of a sibling that ran meanwhile and closed", () => {
		live = [codex("A", "w1", { startedAt: 50_000 })];
		answer = () => FOUND;
		layout({ endedAgents: () => new Map([[endedKey("codex", "w1"), 60_000]]), now: () => 1_000 }).save();
		expect(searches).toEqual([]);
	});

	test("a sibling that ended before this one started does not stop the search", () => {
		live = [codex("A", "w1", { startedAt: 50_000 })];
		answer = () => FOUND;
		layout({ endedAgents: () => new Map([[endedKey("codex", "w1"), 40_000], [endedKey("codex", "w2"), 90_000], [endedKey("cursor", "w1"), 90_000]]), now: () => 1_000 }).save();
		expect(searches.map(search => search.cwd)).toEqual(["/r/w1"]);
	});

	test("with real Codex files: open A, open B, close B, quit, and A keeps its own", async () => {
		const home = join(root, "codex");
		const at = (seconds: number) => Date.UTC(2026, 10, 20, 12, 0, seconds);
		const write = (id: string, seconds: number) => {
			const day = new Date(at(seconds));
			const folder = join(home, "sessions", String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0"));
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, `rollout-${seconds}-${id}.jsonl`), `${JSON.stringify({ type: "session_meta", payload: { id, cwd: "/r/w1", source: "cli", timestamp: new Date(at(seconds)).toISOString() } })}\n`);
		};
		write(CODEX, 10);
		write(FOUND, 20);
		live = [codex("A", "w1", { startedAt: at(10) })];
		const real = (ended: Map<string, number>) => layout({
			endedAgents: () => ended,
			find: (_store, options) => findCodexConversation({ ...options, folder: home }),
		});
		real(new Map([[endedKey("codex", "w1"), at(30)]])).save();
		expect((await reopened())?.worktrees.w1!.sessions[0]).toEqual({ kind: "agent", agent: "Codex" });
		real(new Map()).save();
		expect((await reopened())?.worktrees.w1!.sessions[0]).toEqual({ kind: "agent", agent: "Codex", conversation: FOUND });
	});

	test("a Codex started as typed counts when Codex conversations are told apart, running or ended", () => {
		answer = () => FOUND;
		live = [codex("A", "w1", { startedAt: 50_000 }), session("B", "w1", { kind: "agent", agent: "Codex fix", program: "codex", conversationFolder: "/home/a/.codex" })];
		layout({ now: () => 1_000 }).save();
		expect(searches).toEqual([]);
		// The one Codex of the worktree started as typed: it has no conversation of its own to look for.
		live = [session("B", "w1", { kind: "agent", agent: "Codex fix", program: "codex", conversationFolder: "/home/a/.codex" })];
		layout({ now: () => 1_000 }).save();
		expect(searches).toEqual([]);
	});

	test("each session is looked for in the folder its agent kept its conversations in, and Codex sessions with their own home folders are told apart", async () => {
		const claudeAsked: [string, string][] = [];
		const homes: string[] = [];
		live = [
			claude("C", "w1", { conversationFolder: "/home/a/.claude-work" }),
			codex("A", "w1", { startedAt: 50_000 }),
			codex("B", "w1", { startedAt: 50_000, conversationFolder: "/home/a/.codex-work" }),
		];
		answer = () => FOUND;
		layout({
			now: () => 1_000,
			exists: (_store, id, folder) => (claudeAsked.push([id, folder]), true),
			find: (_store, options) => (homes.push(options.folder), options.folder === "/home/a/.codex-work" ? FOUND : CODEX),
		}).save();
		expect(claudeAsked).toEqual([[CLAUDE, "/home/a/.claude-work"]]);
		expect(homes.sort()).toEqual(["/home/a/.codex", "/home/a/.codex-work"]);
		expect((await reopened())?.worktrees.w1!.sessions.map(saved => (saved as { conversation?: string }).conversation)).toEqual([CLAUDE, CODEX, FOUND]);
	});

	test("the ids the app gave are checked before a search can use up the time", async () => {
		let clock = 0;
		live = [codex("A", "w1"), claude("C", "w2")];
		layout({
			now: () => clock,
			find: () => {
				clock += 1_000;
				return null;
			},
			exists: () => false,
		}).save();
		expect((await reopened())?.worktrees.w2!.sessions[0]).toEqual({ kind: "agent", agent: "Claude Code" });
	});

	test("a Claude Code id is saved only when Claude Code wrote that conversation", async () => {
		live = [claude("1", "w1"), claude("2", "w1", { conversation: FOUND })];
		layout({ exists: (_store, id) => id === FOUND }).save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Claude Code" }, { kind: "agent", agent: "Claude Code", conversation: FOUND }]);
	});

	test("a Grok Build id is saved only when Grok wrote that session, checked in Grok's own layout", async () => {
		const asked: [string, string, string][] = [];
		live = [grok("1", "w1"), grok("2", "w1", { conversation: FOUND })];
		layout({ exists: (store, id, folder) => (asked.push([store, id, folder]), id === FOUND) }).save();
		expect(asked).toEqual([["grok-sessions", CLAUDE, "/home/a/.grok"], ["grok-sessions", FOUND, "/home/a/.grok"]]);
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Grok Build" }, { kind: "agent", agent: "Grok Build", conversation: FOUND }]);
	});

	test("a Cursor CLI chat is looked for at quit in Cursor's own layout, and a Codex that ended does not stop it", async () => {
		const stores: string[] = [];
		live = [cursor("A", "w1", { startedAt: 50_000 })];
		layout({
			now: () => 1_000,
			endedAgents: () => new Map([[endedKey("codex", "w1"), 60_000]]),
			find: (store, options) => (stores.push(store), options.folder === "/home/a/.cursor" ? FOUND : null),
		}).save();
		expect(stores).toEqual(["cursor-chats"]);
		expect((await reopened())?.worktrees.w1!.sessions[0]).toEqual({ kind: "agent", agent: "Cursor CLI", conversation: FOUND });
	});

	test("two Cursor CLI sessions in a worktree, or one after another ended there, are not told apart", () => {
		answer = () => FOUND;
		live = [cursor("A", "w1"), cursor("B", "w1")];
		layout({ now: () => 1_000 }).save();
		live = [cursor("A", "w1", { startedAt: 50_000 })];
		layout({ now: () => 1_000, endedAgents: () => new Map([[endedKey("cursor", "w1"), 60_000]]) }).save();
		// A Cursor started as typed has no chat of its own to look for.
		live = [cursor("A", "w1", { resumable: null })];
		layout({ now: () => 1_000 }).save();
		expect(searches).toEqual([]);
	});

	test("with real Cursor files: the chat started in the worktree after the session did is saved", async () => {
		const config = join(root, "cursor");
		const work = join(root, "w1");
		const write = (id: string, at: number, hasConversation = true) => {
			const folder = join(config, "chats", createHash("md5").update(work).digest("hex"), id);
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, "meta.json"), JSON.stringify({ schemaVersion: 1, createdAtMs: at, hasConversation, updatedAtMs: at, cwd: work }));
		};
		write(CODEX, 5_000);
		write(FOUND, 12_000);
		write(CLAUDE, 13_000, false);
		live = [cursor("A", "w1", { path: work, conversationFolder: config, startedAt: 10_000 })];
		layout({ find: (store, options) => store === "cursor-chats" ? findCursorConversation(options) : null }).save();
		expect((await reopened())?.worktrees.w1!.sessions[0]).toEqual({ kind: "agent", agent: "Cursor CLI", conversation: FOUND });
	});

	describe("two or more Codex sessions in one worktree and folder, told apart by when each started (issue 952)", () => {
		const MINUTE = 60_000;
		/** The `list` dependency over these conversations, as the real one filters them, noting each search. */
		const listing = (conversations: { id: string; startedAt: number }[], asked: { since: number; folder: string; cwd: string }[] = []): NonNullable<SessionLayoutDependencies["list"]> => (_store, options) => {
			asked.push({ since: options.since, folder: options.folder, cwd: options.cwd });
			return conversations.filter(conversation => conversation.startedAt >= options.since && !options.taken.has(conversation.id));
		};
		const conversationsOf = async () => (await reopened())?.worktrees.w1!.sessions.map(saved => (saved as { conversation?: string }).conversation ?? null);

		for (const [name, folder] of [["the default Codex home", "home/a/.codex"], ["another CODEX_HOME", "cfg/codex-work"]] as const) {
			test(`with real current Codex files in ${name}, each comes back in its own`, async () => {
				// Each session's folder is the one its Codex started with (`RunningSession.conversationFolder`), and the real list reads it.
				const home = join(root, folder);
				const write = (id: string, at: number) => {
					const day = new Date(at);
					const dayFolder = join(home, "sessions", String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0"));
					mkdirSync(dayFolder, { recursive: true });
					const payload = { id, session_id: id, cwd: "/r/w1", source: "vscode", originator: "codex-tui", cli_version: "0.177.4", thread_source: "user", timestamp: new Date(at).toISOString() };
					writeFileSync(join(dayFolder, `rollout-${at}-${id}.jsonl`), `${JSON.stringify({ type: "session_meta", payload })}\n`);
				};
				const start = Date.UTC(2026, 11, 17, 12, 0, 0);
				write(CODEX, start + 5_000);
				write(FOUND, start + 2 * MINUTE + 8_000);
				live = [codex("A", "w1", { startedAt: start, conversationFolder: home }), codex("B", "w1", { startedAt: start + 2 * MINUTE, conversationFolder: home })];
				layout({ list: (_store, options) => listCodexConversations(options), find: () => { throw new Error("a group is not searched one by one"); } }).save();
				expect(await conversationsOf()).toEqual([CODEX, FOUND]);
			});
		}

		test("the search starts at the earliest start, in the group's folder and worktree", () => {
			const asked: { since: number; folder: string; cwd: string }[] = [];
			live = [codex("A", "w1", { startedAt: 5 * MINUTE }), codex("B", "w1", { startedAt: MINUTE })];
			layout({ list: listing([], asked) }).save();
			expect(asked).toEqual([{ since: MINUTE - 2_000, folder: "/home/a/.codex", cwd: "/r/w1" }]);
		});

		test("three are told apart", async () => {
			live = [codex("A", "w1", { startedAt: MINUTE }), codex("B", "w1", { startedAt: 3 * MINUTE }), codex("C", "w1", { startedAt: 5 * MINUTE })];
			layout({ list: listing([{ id: THIRD, startedAt: 5 * MINUTE + 1_000 }, { id: CODEX, startedAt: MINUTE + 1_000 }, { id: FOUND, startedAt: 3 * MINUTE + 29_000 }]) }).save();
			expect(await conversationsOf()).toEqual([CODEX, FOUND, THIRD]);
		});

		test("two started within the window of each other cannot be told apart", async () => {
			live = [codex("A", "w1", { startedAt: MINUTE }), codex("B", "w1", { startedAt: MINUTE + 10_000 })];
			layout({ list: listing([{ id: CODEX, startedAt: MINUTE + 13_000 }, { id: FOUND, startedAt: MINUTE + 15_000 }]) }).save();
			expect(await conversationsOf()).toEqual([null, null]);
		});

		test("one that went to a new conversation, or never got a message, gives none to either", async () => {
			live = [codex("A", "w1", { startedAt: MINUTE }), codex("B", "w1", { startedAt: 3 * MINUTE })];
			layout({ list: listing([{ id: CODEX, startedAt: MINUTE + 1_000 }, { id: FOUND, startedAt: 3 * MINUTE + 1_000 }, { id: THIRD, startedAt: 9 * MINUTE }]) }).save();
			expect(await conversationsOf()).toEqual([null, null]);
			layout({ list: listing([{ id: FOUND, startedAt: 3 * MINUTE + 1_000 }]) }).save();
			expect(await conversationsOf()).toEqual([null, null]);
		});

		test("a session with a known conversation, whose /new could fall in another's window, stops the group: it keeps its own and the others get none", async () => {
			// K came back in CODEX; A waits at Codex's update prompt; K's /new at 10 s would fit A's window.
			live = [codex("K", "w1", { startedAt: 0, conversation: CODEX }), codex("A", "w1", { startedAt: 0 }), codex("B", "w1", { startedAt: MINUTE })];
			const asked: { since: number; folder: string; cwd: string }[] = [];
			layout({ list: listing([{ id: THIRD, startedAt: 10_000 }, { id: FOUND, startedAt: MINUTE + 5_000 }], asked) }).save();
			expect(asked).toEqual([]);
			expect(await conversationsOf()).toEqual([CODEX, null, null]);
		});

		test("a session of the agent that ended there since the earliest start stops the group", async () => {
			live = [codex("A", "w1", { startedAt: MINUTE }), codex("B", "w1", { startedAt: 3 * MINUTE })];
			const asked: { since: number; folder: string; cwd: string }[] = [];
			const conversations = [{ id: CODEX, startedAt: MINUTE + 1_000 }, { id: FOUND, startedAt: 3 * MINUTE + 1_000 }];
			layout({ endedAgents: () => new Map([[endedKey("codex", "w1"), 2 * MINUTE]]), list: listing(conversations, asked) }).save();
			expect(asked).toEqual([]);
			expect(await conversationsOf()).toEqual([null, null]);
			// One that ended before the earliest start does not.
			layout({ endedAgents: () => new Map([[endedKey("codex", "w1"), MINUTE - 5_000]]), list: listing(conversations) }).save();
			expect(await conversationsOf()).toEqual([CODEX, FOUND]);
		});

		test("a session not started as Codex's own row, a list that ran out of time, or one that throws gives none", async () => {
			const conversations = [{ id: CODEX, startedAt: MINUTE + 1_000 }, { id: FOUND, startedAt: 3 * MINUTE + 1_000 }];
			live = [codex("A", "w1", { startedAt: MINUTE }), codex("B", "w1", { startedAt: 3 * MINUTE, resumable: null })];
			layout({ list: listing(conversations) }).save();
			expect(await conversationsOf()).toEqual([null, null]);
			live = [codex("A", "w1", { startedAt: MINUTE }), codex("B", "w1", { startedAt: 3 * MINUTE })];
			layout({ list: () => null }).save();
			expect(await conversationsOf()).toEqual([null, null]);
			layout({ list: () => { throw new Error("no"); } }).save();
			expect(await conversationsOf()).toEqual([null, null]);
		});

		test("a matched session can be put to sleep, with its conversation", () => {
			live = [codex("A", "w1", { startedAt: MINUTE }), codex("B", "w1", { startedAt: 3 * MINUTE })];
			const sleepy = layout({ list: listing([{ id: CODEX, startedAt: MINUTE + 1_000 }, { id: FOUND, startedAt: 3 * MINUTE + 1_000 }]) });
			expect(sleepy.sleepable(["A", "B"])).toEqual({ A: null, B: null });
		});
	});

	test("a Claude Code check that throws keeps the id", async () => {
		live = [claude("1", "w1")];
		layout({ exists: () => { throw new Error("no"); } }).save();
		expect((await reopened())?.worktrees.w1!.sessions[0]).toEqual({ kind: "agent", agent: "Claude Code", conversation: CLAUDE });
	});
});

// The foreground is read from /proc on Linux only, and these use POSIX paths.
describe.skipIf(process.platform === "win32")("agents typed into a terminal, saved at quit", () => {
	const HOME = "/home/a";
	/** A program of a terminal's foreground, as /proc would give it. */
	const program = (pid: number, argv: string[], more: Partial<ForegroundProcess> = {}): ForegroundProcess => ({
		pid, parent: 0, argv, realPath: `/usr/bin/${argv[0]}`, cwd: "/r/w1", environment: { HOME }, startedAt: 20_000, startTicks: "500", ...more,
	});
	let seen: { leaders: number[]; self: number[] }[];
	let found: { store: string; cwd: string; since: number; taken: string[]; unique: boolean | undefined; folder: string }[];
	beforeEach(() => {
		seen = [];
		found = [];
	});

	/** A layout whose foreground is `programs` by the process id of the session's leader. */
	function typedLayout(programs: Record<number, ForegroundProcess[]>, more: Partial<SessionLayoutDependencies> = {}) {
		return layout({
			foreground: (leaders, self) => {
				seen.push({ leaders: [...leaders], self: [...self] });
				return new Map(Object.entries(programs).map(([pid, list]) => [Number(pid), list]));
			},
			agents: () => [],
			environment: { HOME },
			home: HOME,
			...more,
		});
	}
	const shell = (id: string, pid: number, more: Partial<RunningSession> = {}) => session(id, "w1", { pid, ...more });
	const saved = async () => (await reopened())?.worktrees;
	const typed = (program: "claude" | "codex", conversation: string, executable: string = program) => ({ kind: "terminal" as const, typed: { program, executable, conversation } });

	test("a Claude Code found by its own process file is saved as a terminal with its conversation", async () => {
		live = [shell("1", 100)];
		const asked: unknown[] = [];
		typedLayout({ 100: [program(101, ["claude"])] }, { byProcess: (store, process, folder) => (asked.push([store, process, folder]), CLAUDE) }).save();
		expect((await saved())?.w1!.sessions).toEqual([typed("claude", CLAUDE)]);
		expect(asked).toEqual([["claude-projects", { pid: 101, startTicks: "500", cwd: "/r/w1" }, `${HOME}/.claude`]]);
		expect(seen).toEqual([{ leaders: [100], self: [] }]);
	});

	test("one conversation found for two typed sessions is kept for neither", async () => {
		live = [shell("1", 100), session("2", "w2", { pid: 200, path: "/r/w2" })];
		typedLayout({ 100: [program(101, ["claude"])], 200: [program(201, ["claude"], { cwd: "/r/w2" })] }, { byProcess: () => CLAUDE }).save();
		const worktrees = await saved();
		expect(worktrees?.w1!.sessions).toEqual([{ kind: "terminal" }]);
		expect(worktrees?.w2!.sessions).toEqual([{ kind: "terminal" }]);
	});

	test("the file holds no process id, command line, or folder", () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["claude", "--model", "opus", "secret prompt"], { cwd: "/r/w1" })] }, { byProcess: () => CLAUDE }).save();
		const text = readFileSync(file, "utf8");
		for (const left of ["secret prompt", "--model", "\"pid\"", "/usr/bin", "/r/w1", "500", "startedAt"]) expect(text).not.toContain(left);
	});

	test("a Codex found by the words of its recipe is saved, with the id as the words give it in lower case", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["codex", "resume", CODEX.toUpperCase()])] }).save();
		expect((await saved())?.w1!.sessions).toEqual([typed("codex", CODEX)]);
	});

	test("two ids in the words is no answer", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["codex", "resume", CODEX, "resume", FOUND])] }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
	});

	test("the search runs for one alone in its worktree and folder, asks for only one fit, and starts before the program did", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["codex"])] }, {
			findTyped: (store, options) => (found.push({ store, cwd: options.cwd, since: options.since, taken: [...options.taken], unique: options.unique, folder: options.folder }), FOUND),
		}).save();
		expect((await saved())?.w1!.sessions).toEqual([typed("codex", FOUND)]);
		expect(found).toEqual([{ store: "codex-sessions", cwd: "/r/w1", since: 18_000, taken: [], unique: true, folder: `${HOME}/.codex` }]);
		// The search for launched agents is not used for it.
		expect(searches).toEqual([]);
	});

	test("a typed Codex that went back to a conversation with no id given is not searched for", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["codex", "resume", "--last"])] }, { findTyped: () => (found.push({} as never), FOUND) }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
		expect(found).toEqual([]);
	});

	test("a subcommand or a group of short options that picks a conversation is not searched for, as the start would not add to it", async () => {
		live = [shell("1", 100), session("2", "w2", { pid: 200, path: "/r/w2" })];
		typedLayout({ 100: [program(101, ["cursor-agent", "resume"])], 200: [program(201, ["claude", "-rc"], { cwd: "/r/w2" })] }, { findTyped: () => (found.push({} as never), FOUND) }).save();
		const read = await saved();
		expect(read?.w1!.sessions).toEqual([{ kind: "terminal" }]);
		expect(read?.w2!.sessions).toEqual([{ kind: "terminal" }]);
		expect(found).toEqual([]);
	});

	test("a typed Claude Code that started with a prompt began a new conversation, so it is searched for, but a subcommand is not (issue 1043)", async () => {
		live = [shell("1", 100), session("2", "w2", { pid: 200, path: "/r/w2" })];
		typedLayout({ 100: [program(101, ["claude", "fix it"])], 200: [program(201, ["claude", "mcp", "list"], { cwd: "/r/w2" })] }, { findTyped: (store, options) => (found.push({ store, cwd: options.cwd, since: options.since, taken: [...options.taken], unique: options.unique, folder: options.folder }), FOUND) }).save();
		const read = await saved();
		expect(read?.w1!.sessions).toEqual([typed("claude", FOUND)]);
		expect(read?.w2!.sessions).toEqual([{ kind: "terminal" }]);
		expect(found).toMatchObject([{ store: "claude-projects", cwd: "/r/w1" }]);
	});

	test("the search takes only a conversation begun within 30 seconds of the program's start", async () => {
		live = [shell("1", 100)];
		const until: (number | undefined)[] = [];
		typedLayout({ 100: [program(101, ["codex"])] }, { findTyped: (_store, options) => (until.push(options.until), FOUND) }).save();
		expect(until).toEqual([50_000]);
	});

	test("a typed Codex is not searched for when another Codex ended in its worktree since it started", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["codex"])] }, { endedAgents: () => new Map([[endedKey("codex", "w1"), 30_000]]), findTyped: () => (found.push({} as never), FOUND) }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
		expect(found).toEqual([]);
	});

	test("an agent that runs in another folder than its chip's worktree is a terminal", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["claude"], { cwd: "/r/other" })] }, { byProcess: () => CLAUDE }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
	});

	test("a wrapper that runs the agent as its child is looked up by the child's process and folder", async () => {
		live = [shell("1", 100)];
		const asked: number[] = [];
		typedLayout({ 100: [
			program(101, ["bash", "/home/a/bin/claude-work"], { realPath: "/usr/bin/bash" }),
			program(102, ["claude"], { parent: 101, environment: { HOME, CLAUDE_CONFIG_DIR: "/home/a/work" } }),
		] }, {
			agents: () => [{ name: "Claude work", command: "claude-work", agent: "claude", configFolder: "/home/a/work" }],
			byProcess: (_store, process) => (asked.push(process.pid), CLAUDE),
		}).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal", typed: { program: "claude", row: "Claude work", executable: "claude-work", conversation: CLAUDE } }]);
		expect(asked).toEqual([102]);
	});

	test("a row with arguments is never the one it comes back from", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["claude"])] }, { agents: () => [{ name: "Claude YOLO", command: "claude --dangerously-skip-permissions" }], byProcess: () => CLAUDE }).save();
		expect((await saved())?.w1!.sessions).toEqual([typed("claude", CLAUDE)]);
	});

	test("two typed Codex in one worktree are both saved as terminals, with no search", async () => {
		live = [shell("1", 100), shell("2", 200)];
		typedLayout({ 100: [program(101, ["codex"])], 200: [program(201, ["codex"])] }, { findTyped: () => (found.push({} as never), FOUND) }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }, { kind: "terminal" }]);
		expect(found).toEqual([]);
	});

	describe("several Codex in one worktree, told apart by when each started (issue 952)", () => {
		const MINUTE = 60_000;
		const listing = (conversations: { id: string; startedAt: number }[]): NonNullable<SessionLayoutDependencies["list"]> => (_store, options) =>
			conversations.filter(conversation => conversation.startedAt >= options.since && !options.taken.has(conversation.id));

		test("two typed Codex started apart each come back in their own", async () => {
			live = [shell("1", 100), shell("2", 200)];
			typedLayout({ 100: [program(101, ["codex"], { startedAt: MINUTE })], 200: [program(201, ["codex"], { startedAt: 3 * MINUTE })] }, {
				list: listing([{ id: FOUND, startedAt: 3 * MINUTE + 4_000 }, { id: CODEX, startedAt: MINUTE + 4_000 }]),
				findTyped: () => (found.push({} as never), THIRD),
			}).save();
			expect((await saved())?.w1!.sessions).toEqual([typed("codex", CODEX), typed("codex", FOUND)]);
			expect(found).toEqual([]);
		});

		test("a typed Codex and one the app started are told apart too", async () => {
			live = [shell("1", 100), codex("2", "w1", { startedAt: 3 * MINUTE, conversationFolder: `${HOME}/.codex` })];
			typedLayout({ 100: [program(101, ["codex"], { startedAt: MINUTE })] }, { list: listing([{ id: CODEX, startedAt: MINUTE + 4_000 }, { id: FOUND, startedAt: 3 * MINUTE + 4_000 }]) }).save();
			expect((await saved())?.w1!.sessions).toEqual([typed("codex", CODEX), { kind: "agent", agent: "Codex", conversation: FOUND }]);
		});

		test("a typed Codex that went back to a conversation, or in another folder of the worktree, gives none to either", async () => {
			const conversations = [{ id: CODEX, startedAt: MINUTE + 4_000 }, { id: FOUND, startedAt: 3 * MINUTE + 4_000 }];
			live = [shell("1", 100), shell("2", 200)];
			typedLayout({ 100: [program(101, ["codex"], { startedAt: MINUTE })], 200: [program(201, ["codex", "resume", THIRD], { startedAt: 3 * MINUTE })] }, { list: listing(conversations) }).save();
			expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }, typed("codex", THIRD)]);
			typedLayout({ 100: [program(101, ["codex"], { startedAt: MINUTE })], 200: [program(201, ["codex", "resume", "--last"], { startedAt: 3 * MINUTE })] }, { list: listing(conversations) }).save();
			expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }, { kind: "terminal" }]);
		});

		test("a typed Codex and one the app started in another folder of the worktree give none to either", async () => {
			live = [shell("1", 100), codex("2", "w1", { startedAt: 3 * MINUTE, conversationFolder: `${HOME}/.codex` })];
			typedLayout({ 100: [program(101, ["codex"], { startedAt: MINUTE, cwd: "/r/w1/src" })] }, { list: listing([{ id: CODEX, startedAt: MINUTE + 4_000 }, { id: FOUND, startedAt: 3 * MINUTE + 4_000 }]) }).save();
			expect((await saved())?.w1!.sessions[1]).toEqual({ kind: "agent", agent: "Codex" });
		});

		test("a conversation that is not there is not given", async () => {
			live = [shell("1", 100), shell("2", 200)];
			typedLayout({ 100: [program(101, ["codex"], { startedAt: MINUTE })], 200: [program(201, ["codex"], { startedAt: 3 * MINUTE })] }, {
				list: listing([{ id: CODEX, startedAt: MINUTE + 4_000 }, { id: FOUND, startedAt: 3 * MINUTE + 4_000 }]),
				exists: (_store, id) => id !== FOUND,
			}).save();
			expect((await saved())?.w1!.sessions).toEqual([typed("codex", CODEX), { kind: "terminal" }]);
		});
	});

	test("a typed Codex beside a Codex the app started is not alone, so it is a terminal", async () => {
		live = [shell("1", 100), codex("2", "w1", { conversation: CLAUDE })];
		typedLayout({ 100: [program(101, ["codex"])] }, { findTyped: () => (found.push({} as never), FOUND) }).save();
		expect((await saved())?.w1!.sessions[0]).toEqual({ kind: "terminal" });
		expect(found).toEqual([]);
	});

	test("typed Codex in two worktrees are each alone", async () => {
		live = [shell("1", 100), session("2", "w2", { pid: 200, path: "/r/w2" })];
		typedLayout({ 100: [program(101, ["codex"])], 200: [program(201, ["codex"], { cwd: "/r/w2" })] }, { findTyped: (_store, options) => options.cwd === "/r/w1" ? FOUND : CODEX }).save();
		const read = await saved();
		expect(read?.w1!.sessions).toEqual([typed("codex", FOUND)]);
		expect(read?.w2!.sessions).toEqual([typed("codex", CODEX)]);
	});

	test("a conversation the agent says is gone is a terminal", async () => {
		live = [shell("1", 100)];
		const asked: unknown[] = [];
		typedLayout({ 100: [program(101, ["claude"])] }, { byProcess: () => CLAUDE, exists: (store, id, folder) => (asked.push([store, id, folder]), false) }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
		expect(asked).toEqual([["claude-projects", CLAUDE, `${HOME}/.claude`]]);
	});

	test("an agent that keeps its conversations where the app would not look, as a wrapper sets it, is saved with that folder", async () => {
		live = [shell("1", 100)];
		const asked: string[] = [];
		typedLayout({ 100: [program(101, ["claude"], { environment: { HOME, CLAUDE_CONFIG_DIR: "/elsewhere/claude" } })] }, { byProcess: (_store, _process, folder) => (asked.push(folder), CLAUDE) }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal", typed: { program: "claude", executable: "claude", conversation: CLAUDE, folder: "/elsewhere/claude" } }]);
		expect(asked).toEqual(["/elsewhere/claude"]);
	});


	test("an environment that could not be read is a terminal", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["claude"], { environment: null })] }, { byProcess: () => CLAUDE }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
	});

	test("the folder a restart would use may come from the app's own environment", async () => {
		live = [shell("1", 100)];
		typedLayout({ 100: [program(101, ["claude"], { environment: { HOME, CLAUDE_CONFIG_DIR: "/cfg/claude" } })] }, { byProcess: () => CLAUDE, environment: { HOME, CLAUDE_CONFIG_DIR: "/cfg/claude" } }).save();
		expect((await saved())?.w1!.sessions).toEqual([typed("claude", CLAUDE)]);
	});

	test("a conversation another session of the app has is not taken a second time", async () => {
		live = [shell("1", 100), claude("2", "w1")];
		typedLayout({ 100: [program(101, ["claude"])] }, { byProcess: () => CLAUDE }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }, { kind: "agent", agent: "Claude Code", conversation: CLAUDE }]);
	});

	test("an agent without a way back to a conversation, a non-agent, and two agents side by side are terminals", async () => {
		live = [shell("1", 100), shell("2", 200), shell("3", 300)];
		typedLayout({
			100: [program(101, ["gemini"])],
			200: [program(201, ["vim", "a.txt"])],
			300: [program(301, ["claude"]), program(302, ["codex"])],
		}, { byProcess: () => CLAUDE, findTyped: () => FOUND }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }, { kind: "terminal" }, { kind: "terminal" }]);
	});

	test("a terminal with nothing in front of its shell is a terminal, and an agent the app started is not read as typed", async () => {
		live = [shell("1", 100), claude("2", "w1", { pid: 300 })];
		typedLayout({}, { byProcess: () => TWO_ID }).save();
		expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }, { kind: "agent", agent: "Claude Code", conversation: CLAUDE }]);
		// The agent is read by its own process, apart from the typed ones.
		expect(seen).toEqual([{ leaders: [100], self: [] }, { leaders: [], self: [300] }]);
	});
	const TWO_ID = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a99";

	test("nothing is read when no terminal runs, nor an agent that was given its conversation's id", () => {
		live = [codex("1", "w1")];
		typedLayout({}).save();
		expect(seen).toEqual([]);
	});

	test("a foreground that throws is a failed save, which warns and leaves no file", () => {
		live = [shell("1", 100)];
		layout({ foreground: () => { throw new Error("no proc"); } }).save();
		expect(warnings).toHaveLength(1);
		expect(existsSync(file)).toBe(false);
	});

	describe("by the row it was started from", () => {
		const work: AgentSetting = { name: "Claude work", command: "claude-work", agent: "claude", configFolder: "/cfg/work" };
		const script = (environment: Record<string, string>) => program(101, ["bash", "/home/a/bin/claude-work"], { realPath: "/usr/bin/bash", environment });

		test("the row is saved with the agent when its folder is the one the process uses", async () => {
			live = [shell("1", 100)];
			typedLayout({ 100: [script({ HOME, CLAUDE_CONFIG_DIR: "/cfg/work" })] }, { agents: () => [work], byProcess: () => CLAUDE }).save();
			expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal", typed: { program: "claude", row: "Claude work", executable: "claude-work", conversation: CLAUDE } }]);
		});

		test("a script that no row names is a terminal", async () => {
			live = [shell("1", 100)];
			typedLayout({ 100: [script({ HOME, CLAUDE_CONFIG_DIR: "/cfg/work" })] }, { agents: () => [], byProcess: () => CLAUDE }).save();
			expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
		});

		test("a name that is not the agent's own, and not a row's, is a terminal even when the agent is known", async () => {
			live = [shell("1", 100)];
			// Settings names the wrapper, with a folder the process does not use.
			typedLayout({ 100: [script({ HOME })] }, { agents: () => [work], byProcess: () => CLAUDE }).save();
			expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
		});

		describe("that was started again by the app", () => {
			const carried = { program: "claude", row: "Claude work", executable: "claude-work" } as const;
			const again = () => [shell("1", 100, { kind: "agent", typed: carried })];

			test("it is read by its own process, and saved the same", async () => {
				live = again();
				typedLayout({ 100: [program(100, ["claude", "--resume", CLAUDE], { environment: { HOME, CLAUDE_CONFIG_DIR: "/cfg/work" } })] }, { agents: () => [work], byProcess: () => CLAUDE }).save();
				expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal", typed: { ...carried, conversation: CLAUDE } }]);
				expect(seen).toEqual([{ leaders: [], self: [100] }]);
			});

			test("whose process is gone is saved as a terminal, never as an agent", async () => {
				live = again();
				typedLayout({}, { agents: () => [work], byProcess: () => CLAUDE }).save();
				expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
			});

			test("whose row left Settings is saved as a terminal", async () => {
				live = again();
				typedLayout({ 100: [program(100, ["claude"], { environment: { HOME, CLAUDE_CONFIG_DIR: "/cfg/work" } })] }, { agents: () => [], byProcess: () => CLAUDE }).save();
				expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
			});

			test("whose row now runs another agent, or keeps its conversations elsewhere, is saved as a terminal", async () => {
				const running = { 100: [program(100, ["claude"], { environment: { HOME, CLAUDE_CONFIG_DIR: "/cfg/work" } })] };
				for (const row of [{ ...work, agent: "codex" as const }, { ...work, configFolder: "/cfg/moved" }, { ...work, command: "" }]) {
					live = again();
					typedLayout(running, { agents: () => [row], byProcess: () => CLAUDE }).save();
					expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
				}
			});

			test("whose conversation cannot be found now is saved as a terminal", async () => {
				live = again();
				typedLayout({ 100: [program(100, ["claude"], { environment: { HOME, CLAUDE_CONFIG_DIR: "/cfg/work" } })] }, { agents: () => [work], byProcess: () => null }).save();
				expect((await saved())?.w1!.sessions).toEqual([{ kind: "terminal" }]);
			});

			describe("can sleep again (issue 1195)", () => {
				const tag = { worktree: "w1", index: 0 };
				const typedClaude = { program: "claude", row: null, executable: "claude" } as const;
				/** The agent as the app started it from the saved chip at `tag`. */
				const woken = (id: string, pid: number) => session(id, "w1", { kind: "agent", pid, typed: typedClaude, conversation: CLAUDE, conversationFolder: `${HOME}/.claude`, restored: tag });
				const resumed = (pid: number) => program(pid, ["claude", "--resume", CLAUDE]);
				const asleep = { ...typed("claude", CLAUDE), asleep: true as const };

				test("after each wake, in the same conversation and the same place", async () => {
					const next = typedLayout({ 100: [program(101, ["claude"])], 200: [resumed(200)], 300: [resumed(300)] }, { byProcess: () => CLAUDE });
					await next.load();
					live = [shell("a", 100)];
					expect(next.sleep(["a"])).toEqual([{ id: "a", outcome: "asleep", tag, saved: asleep }]);
					for (const [id, pid] of [["b", 200], ["c", 300]] as const) {
						expect(next.typedAt(tag)).toEqual(asleep.typed);
						live = [woken(id, pid)];
						next.restored(tag, "opened");
						expect(next.sleepable([id])).toEqual({ [id]: null });
						expect(next.sleep([id])).toEqual([{ id, outcome: "asleep", tag, saved: asleep }]);
					}
					live = [];
					next.save();
					expect((await saved())?.w1!.sessions).toEqual([asleep]);
				});

				test("one that came back after a restart sleeps, wakes, and sleeps", async () => {
					live = [shell("a", 100)];
					typedLayout({ 100: [program(101, ["claude"])] }, { byProcess: () => CLAUDE }).save();
					const next = typedLayout({ 200: [resumed(200)], 300: [resumed(300)] }, { byProcess: () => CLAUDE });
					await next.load();
					for (const [id, pid] of [["b", 200], ["c", 300]] as const) {
						expect(next.typedAt(tag)?.conversation).toBe(CLAUDE);
						live = [woken(id, pid)];
						next.restored(tag, "opened");
						expect(next.sleep([id])).toEqual([{ id, outcome: "asleep", tag, saved: asleep }]);
					}
				});

				test("its worktree snoozes with a shell beside it", () => {
					live = [woken("b", 200), shell("s", 201)];
					expect(typedLayout({ 200: [resumed(200)] }, { byProcess: () => CLAUDE }).sleep(["b", "s"], { snooze: "w1" }).map(outcome => outcome.outcome)).toEqual(["asleep", "asleep"]);
				});

				test("one whose conversation is not found is refused with the reason, and keeps its worktree awake", () => {
					live = [woken("b", 200), shell("s", 201)];
					const next = typedLayout({ 200: [resumed(200)] }, { byProcess: () => CLAUDE, exists: () => false });
					const kept = { id: "b", outcome: "kept" as const, reason: SLEEP_REFUSALS.conversation };
					expect(next.sleepable(["b"])).toEqual({ b: SLEEP_REFUSALS.conversation });
					expect(next.sleep(["b"])).toEqual([kept]);
					expect(next.sleep(["b"], { idle: 30 })).toEqual([kept]);
					expect(next.sleep(["b", "s"], { snooze: "w1" })).toEqual([kept, { id: "s", outcome: "kept", reason: SLEEP_REFUSALS.others }]);
					// Its process cannot be read: the same.
					expect(typedLayout({}).sleepable(["b"])).toEqual({ b: SLEEP_REFUSALS.conversation });
				});
			});
		});
	});

	describe("coming back", () => {
		const entry = { program: "claude", row: "Claude work", executable: "claude-work", conversation: CLAUDE } as const;
		const previous = async () => {
			writeFileSync(file, JSON.stringify({ version: 1, worktrees: { w1: { shown: 0, sessions: [{ kind: "terminal", typed: entry }, { kind: "terminal" }, { kind: "agent", agent: "Claude Code", conversation: CLAUDE }] } } }));
			const next = layout();
			await next.load();
			return next;
		};

		test("the typed agent of a saved terminal is handed out once", async () => {
			const next = await previous();
			expect(next.typedAt({ worktree: "w1", index: 0 })).toEqual(entry);
			expect(next.typedAt({ worktree: "w1", index: 0 })).toBeNull();
		});

		test("a look does not use it up, and a start that was called off or failed hands it out again (issue 1164)", async () => {
			const next = await previous();
			const tag = { worktree: "w1", index: 0 };
			expect(next.typedAt(tag, true)).toEqual(entry);
			expect(next.typedAt(tag)).toEqual(entry);
			expect(next.typedAt(tag, true)).toBeNull();
			next.giveBack(tag);
			expect(next.typedAt(tag)).toEqual(entry);
			next.restored(tag, "failed");
			expect(next.typedAt(tag)).toEqual(entry);
			next.restored(tag, "opened");
			expect(next.typedAt(tag)).toBeNull();
		});

		test("the sleeping sessions of a worktree are those not started again, and each change of them is told once (issue 1164)", async () => {
			writeFileSync(file, JSON.stringify({ version: 1, worktrees: { w1: { shown: 0, sessions: [{ kind: "terminal", typed: entry }, { kind: "terminal", name: "Notes" }] } } }));
			let told = 0;
			const next = layout({ sleepingSessionsChanged: () => void (told += 1) });
			await next.load();
			expect(next.sleepingIn("w1")).toEqual([{ index: 0, session: { kind: "terminal", typed: entry }, snoozed: false }, { index: 1, session: { kind: "terminal", name: "Notes" }, snoozed: false }]);
			expect(next.sleepingIn("w2")).toEqual([]);
			const start = told;
			next.restored({ worktree: "w1", index: 0 }, "opened");
			expect([told - start, next.sleepingIn("w1").map(({ index }) => index)]).toEqual([1, [1]]);
			next.snooze("w1", true);
			expect([told - start, next.sleepingIn("w1")[0]!.snoozed]).toEqual([2, true]);
			next.snooze("w1", true);
			expect(told - start).toBe(2);
			next.drop({ worktree: "w1", index: 1 });
			expect([told - start, next.sleepingIn("w1")]).toEqual([3, []]);
		});

		test("a plain terminal, an agent, and a tag that is no saved session give nothing", async () => {
			const next = await previous();
			expect(next.typedAt({ worktree: "w1", index: 1 })).toBeNull();
			expect(next.typedAt({ worktree: "w1", index: 2 })).toBeNull();
			expect(next.typedAt({ worktree: "w1", index: 3 })).toBeNull();
			expect(next.typedAt({ worktree: "w9", index: 0 })).toBeNull();
			for (const tag of [null, undefined, "w1", { worktree: "w1" }, { worktree: "", index: 0 }, { worktree: "w1", index: -1 }, { worktree: "w1", index: 1.5 }, { worktree: "w1", index: 50 }, { worktree: "__proto__", index: 0 }]) expect(next.typedAt(tag)).toBeNull();
			// Those did not use it up.
			expect(next.typedAt({ worktree: "w1", index: 0 })).toEqual(entry);
		});

		test("it is handed out after the sessions were taken, and nothing without a file", async () => {
			const next = await previous();
			expect(next.take()).not.toBeNull();
			expect(next.typedAt({ worktree: "w1", index: 0 })).toEqual(entry);
			expect(layout().typedAt({ worktree: "w1", index: 0 })).toBeNull();
		});
	});

	describe("an arena attempt's agent, before its winner takes the arena's name (issue 530)", () => {
		/** The agent Timber started for an attempt: the session's own process, with Timber's arguments and the task after `--`. */
		const attempt = (id: string, pid: number, program: "claude" | "codex", label: string | null = null, worktree = "w1") => session(id, worktree, {
			kind: "agent", agent: null, pid, attempt: true, label, program, resumable: null, conversationFolder: `${HOME}/.${program}`,
		});

		test("sleeps only when asked to, as its agent typed into a Terminal chip, in the conversation of its own process", () => {
			live = [attempt("a", 300, "claude")];
			const processes = { 300: [program(300, ["claude", "--model", "opus", "--", "the task"])] };
			expect(typedLayout(processes, { byProcess: () => CLAUDE }).sleepable(["a"])).toEqual({ a: SLEEP_REFUSALS.conversation });
			const outcomes = typedLayout(processes, { byProcess: () => CLAUDE }).sleep(["a"], { snooze: "w1", attempts: true });
			expect(outcomes).toEqual([{ id: "a", outcome: "asleep", tag: { worktree: "w1", index: 0 }, saved: { ...typed("claude", CLAUDE), asleep: true } }]);
			// Its own process is read alone, as a typed agent the app started is.
			expect(seen.at(-1)).toEqual({ leaders: [], self: [300] });
		});

		test("Timber starts it in a new conversation, so the task among its arguments does not stop the search", () => {
			live = [attempt("a", 300, "codex")];
			const outcomes = typedLayout({ 300: [program(300, ["codex", "--model", "gpt-5", "--", "the task"])] }, {
				findTyped: (store, options) => (found.push({ store, cwd: options.cwd, since: options.since, taken: [...options.taken], unique: options.unique, folder: options.folder }), FOUND),
			}).sleep(["a"], { attempts: true });
			expect(outcomes).toMatchObject([{ id: "a", outcome: "asleep", saved: { ...typed("codex", FOUND), asleep: true } }]);
			expect(found).toMatchObject([{ store: "codex-sessions", cwd: "/r/w1", folder: `${HOME}/.codex` }]);
		});

		test("at quit a running one is saved as its agent typed into a Terminal chip, under its chip's name, without the task (issue 791)", async () => {
			live = [attempt("a", 300, "claude", "claude-1")];
			typedLayout({ 300: [program(300, ["claude", "--model", "opus", "--", "the task"])] }, { byProcess: () => CLAUDE }).save();
			const sessions = (await saved())?.w1?.sessions;
			expect(sessions).toEqual([{ ...typed("claude", CLAUDE), name: "claude-1" }]);
			expect(JSON.stringify(sessions)).not.toContain("the task");
			// Its own process is read alone, never as a terminal's foreground.
			expect(seen.at(-1)).toEqual({ leaders: [], self: [300] });
		});

		test("at quit one whose conversation cannot be found, or that is not the agent Timber named, is left out", async () => {
			live = [attempt("a", 300, "codex"), attempt("b", 301, "claude", "claude-1", "w2")];
			typedLayout({ 300: [program(300, ["codex"])], 301: [program(301, ["vim"], { cwd: "/r/w2" })] }, { findTyped: () => null }).save();
			expect(await saved()).toBeUndefined();
		});

		test("at quit two of the same program in different worktrees each keep their own conversation", async () => {
			const other = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a12";
			live = [attempt("a", 300, "claude", "claude-1"), attempt("b", 301, "claude", "claude-2", "w2")];
			const processes = { 300: [program(300, ["claude"])], 301: [program(301, ["claude"], { cwd: "/r/w2" })] };
			typedLayout(processes, { byProcess: (_store, process) => process.pid === 300 ? CLAUDE : other }).save();
			const worktrees = await saved();
			expect(worktrees?.w1?.sessions).toEqual([{ ...typed("claude", CLAUDE), name: "claude-1" }]);
			expect(worktrees?.w2?.sessions).toEqual([{ ...typed("claude", other), name: "claude-2" }]);
		});

		test("at quit one the person renamed keeps the name they gave", async () => {
			live = [attempt("a", 300, "claude", "claude-1")];
			live[0] = { ...live[0]!, name: "the fast one" };
			typedLayout({ 300: [program(300, ["claude"])] }, { byProcess: () => CLAUDE }).save();
			expect((await saved())?.w1?.sessions).toEqual([{ ...typed("claude", CLAUDE), name: "the fast one" }]);
		});

		test("asleep it keeps no name, so Pick's winner does not keep the attempt's label", () => {
			live = [attempt("a", 300, "claude", "claude-1")];
			const outcomes = typedLayout({ 300: [program(300, ["claude"])] }, { byProcess: () => CLAUDE }).sleep(["a"], { attempts: true });
			expect(outcomes).toEqual([{ id: "a", outcome: "asleep", tag: { worktree: "w1", index: 0 }, saved: { ...typed("claude", CLAUDE), asleep: true } }]);
		});

		test("one whose process is not the agent Timber named, or runs elsewhere, stays awake", () => {
			live = [attempt("a", 300, "codex")];
			expect(typedLayout({ 300: [program(300, ["claude"])] }, { byProcess: () => CLAUDE }).sleep(["a"], { attempts: true })).toEqual([{ id: "a", outcome: "kept", reason: SLEEP_REFUSALS.conversation }]);
			live = [attempt("b", 301, "claude")];
			expect(typedLayout({ 301: [program(301, ["claude"], { cwd: "/elsewhere" })] }, { byProcess: () => CLAUDE }).sleep(["b"], { attempts: true })).toEqual([{ id: "b", outcome: "kept", reason: SLEEP_REFUSALS.conversation }]);
		});
	});

	describe("a workflow's own agent (issue 640)", () => {
		/** The agent a workflow's own command started: the session's own process, with the workflow's arguments, named as its chip. */
		const workflowAgent = (id: string, pid: number, program: "claude" | "codex", more: Partial<RunningSession> = {}) => session(id, "w1", {
			kind: "agent", agent: null, pid, workflow: "loop-review", program, resumable: null, conversationFolder: `${HOME}/.${program}`, name: "loop-review", ...more,
		});
		const asleep = (program: "claude" | "codex", conversation: string, name = "loop-review") => ({ ...typed(program, conversation), name, asleep: true as const });
		const refusal = workflowSleepRefusal("loop-review");

		test("sleeps by hand as its agent typed into a Terminal chip, with its chip's name, in the conversation of its own process", () => {
			live = [workflowAgent("a", 300, "claude")];
			const processes = { 300: [program(300, ["claude", "/loop-review"])] };
			expect(typedLayout(processes, { byProcess: () => CLAUDE }).sleepable(["a"])).toEqual({ a: null });
			expect(typedLayout(processes, { byProcess: () => CLAUDE }).sleep(["a"])).toEqual([{ id: "a", outcome: "asleep", tag: { worktree: "w1", index: 0 }, saved: asleep("claude", CLAUDE) }]);
			// Its own process is read alone, never as a terminal's foreground.
			expect(seen.at(-1)).toEqual({ leaders: [], self: [300] });
		});

		test("its worktree snoozes, the idle timer puts it to sleep, and the sleeping chip is there after a restart", async () => {
			live = [workflowAgent("a", 300, "claude"), session("s", "w1", { pid: 100 })];
			const processes = { 300: [program(300, ["claude", "/loop-review"])] };
			const first = typedLayout(processes, { byProcess: () => CLAUDE });
			expect(first.sleep(["a", "s"], { snooze: "w1" }).map(outcome => outcome.outcome)).toEqual(["asleep", "asleep"]);
			live = [];
			first.save();
			const worktree = (await saved())?.w1;
			expect(worktree?.snoozed).toBe(true);
			expect(worktree?.sessions[0]).toEqual(asleep("claude", CLAUDE));
			live = [workflowAgent("b", 301, "claude")];
			expect(typedLayout({ 301: [program(301, ["claude"])] }, { byProcess: () => CLAUDE }).sleep(["b"], { idle: 30 })).toMatchObject([{ id: "b", outcome: "asleep", saved: { ...asleep("claude", CLAUDE), idle: 30 } }]);
		});

		test("one whose conversation cannot be found, or that runs another program, stays running with a reason that names the workflow", () => {
			live = [workflowAgent("a", 300, "codex")];
			// A prompt among the workflow's arguments may pick a conversation, so the search is not trusted.
			const kept = typedLayout({ 300: [program(300, ["codex", "/review"])] }, { findTyped: () => FOUND }).sleep(["a"], { snooze: "w1" });
			expect(kept).toEqual([{ id: "a", outcome: "kept", reason: refusal }]);
			expect(refusal).toBe("It runs the loop-review workflow's own command, and Timber could not find that agent's conversation.");
			expect(typedLayout({ 300: [program(300, ["claude"])] }, { byProcess: () => CLAUDE }).sleepable(["a"])).toEqual({ a: refusal });
			// A wrapper that names no agent and runs none Timber knows.
			live = [workflowAgent("b", 301, "claude", { program: null })];
			expect(typedLayout({ 301: [program(301, ["vim"])] }, { byProcess: () => CLAUDE }).sleep(["b"])).toEqual([{ id: "b", outcome: "kept", reason: refusal }]);
		});

		test("a wrapper that names no agent, such as claude-personal, sleeps as the agent it runs, with the folder it set", () => {
			const personal = `${HOME}/.claude-personal`;
			live = [workflowAgent("a", 300, "claude", { program: null, conversationFolder: null })];
			const asked: string[] = [];
			const processes = { 300: [program(300, ["claude", "/implement"], { environment: { HOME, CLAUDE_CONFIG_DIR: personal } })] };
			const layout = typedLayout(processes, { byProcess: (_store, _process, folder) => (asked.push(folder), CLAUDE) });
			expect(layout.sleepable(["a"])).toEqual({ a: null });
			const outcomes = layout.sleep(["a"], { snooze: "w1" });
			expect(outcomes).toMatchObject([{ id: "a", outcome: "asleep", saved: { kind: "terminal", name: "loop-review", asleep: true, typed: { program: "claude", executable: "claude", conversation: CLAUDE, folder: personal } } }]);
			expect(asked.every(folder => folder === personal)).toBe(true);
		});

		test("one in the app's own folder saves no folder", () => {
			live = [workflowAgent("a", 300, "claude", { program: null })];
			const outcomes = typedLayout({ 300: [program(300, ["claude"], { environment: { HOME, CLAUDE_CONFIG_DIR: `${HOME}/.claude` } })] }, { byProcess: () => CLAUDE }).sleep(["a"]);
			expect(outcomes).toMatchObject([{ id: "a", outcome: "asleep", saved: asleep("claude", CLAUDE) }]);
			expect((outcomes[0] as { saved: { typed: object } }).saved.typed).not.toHaveProperty("folder");
		});

		test("a Codex started with nothing after its name, alone in its worktree, is found by the search", () => {
			live = [workflowAgent("a", 300, "codex")];
			const outcomes = typedLayout({ 300: [program(300, ["codex"])] }, {
				findTyped: (store, options) => (found.push({ store, cwd: options.cwd, since: options.since, taken: [...options.taken], unique: options.unique, folder: options.folder }), FOUND),
			}).sleep(["a"]);
			expect(outcomes).toMatchObject([{ id: "a", outcome: "asleep", saved: asleep("codex", FOUND) }]);
			expect(found).toMatchObject([{ store: "codex-sessions", cwd: "/r/w1", folder: `${HOME}/.codex` }]);
		});

		test("two of the same program in one worktree never trade conversations", () => {
			const other = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a12";
			live = [workflowAgent("a", 300, "claude"), workflowAgent("b", 301, "claude", { name: "loop-review 2" })];
			const processes = { 300: [program(300, ["claude"])], 301: [program(301, ["claude"])] };
			// Each by its own process.
			const byOwn = typedLayout(processes, { byProcess: (_store, process) => process.pid === 300 ? CLAUDE : other }).sleep(["a", "b"]);
			expect(byOwn).toMatchObject([{ id: "a", saved: asleep("claude", CLAUDE) }, { id: "b", saved: asleep("claude", other, "loop-review 2") }]);
			// One conversation for both is kept for neither.
			expect(typedLayout(processes, { byProcess: () => CLAUDE }).sleep(["a", "b"])).toEqual([{ id: "a", outcome: "kept", reason: refusal }, { id: "b", outcome: "kept", reason: refusal }]);
			// Two Codex: neither is alone, so the search never runs.
			live = [workflowAgent("c", 302, "codex"), workflowAgent("d", 303, "codex", { name: "loop-review 2" })];
			const searched = typedLayout({ 302: [program(302, ["codex"])], 303: [program(303, ["codex"])] }, {
				findTyped: (store, options) => (found.push({ store, cwd: options.cwd, since: options.since, taken: [...options.taken], unique: options.unique, folder: options.folder }), FOUND),
			}).sleep(["c", "d"]);
			expect(searched.map(outcome => outcome.outcome)).toEqual(["kept", "kept"]);
			expect(found).toEqual([]);
		});

		test("beside a Settings Claude Code in the same worktree, each keeps its own conversation", () => {
			const other = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a12";
			live = [workflowAgent("a", 300, "claude"), claude("b", "w1", { conversationFolder: `${HOME}/.claude` })];
			const outcomes = typedLayout({ 300: [program(300, ["claude"])] }, { byProcess: () => other }).sleep(["a", "b"]);
			expect(outcomes).toMatchObject([{ id: "a", saved: asleep("claude", other) }, { id: "b", saved: { kind: "agent", agent: "Claude Code", conversation: CLAUDE, asleep: true } }]);
		});

		test("one Timber gave a new conversation sleeps in it, read from its arguments and never searched for, and its chip goes back to it (issue 1043)", async () => {
			live = [workflowAgent("a", 300, "claude", { resumable: "claude", conversation: FOUND })];
			const processes = { 300: [program(300, ["claude", "--session-id", FOUND, "/implement ABU-1162"])] };
			const searched = { findTyped: () => (found.push({} as never), CLAUDE), find: () => (found.push({} as never), CLAUDE) };
			const first = typedLayout(processes, searched);
			expect(first.sleepable(["a"])).toEqual({ a: null });
			expect(first.sleep(["a"], { snooze: "w1" })).toEqual([{ id: "a", outcome: "asleep", tag: { worktree: "w1", index: 0 }, saved: asleep("claude", FOUND) }]);
			expect(found).toEqual([]);
			live = [];
			first.save();
			expect((await saved())?.w1?.sessions[0]).toEqual(asleep("claude", FOUND));
		});

		test("one Timber gave a new conversation that it has not written yet stays running, since its chip would come back as a shell (issue 1043)", () => {
			live = [workflowAgent("a", 300, "claude", { resumable: "claude", conversation: FOUND })];
			const processes = { 300: [program(300, ["claude", "--session-id", FOUND, "/implement ABU-1162"])] };
			expect(typedLayout(processes, { exists: () => false }).sleep(["a"], { snooze: "w1" })).toEqual([{ id: "a", outcome: "kept", reason: refusal }]);
		});

		test("a workflow that runs a Settings agent sleeps as that agent, as before", () => {
			live = [claude("a", "w1", { pid: 300 })];
			expect(typedLayout({}).sleep(["a"])).toMatchObject([{ id: "a", outcome: "asleep", saved: { kind: "agent", agent: "Claude Code", conversation: CLAUDE, asleep: true } }]);
		});

		test("the shared decision reads a workflow's own agent, and an attempt's only when asked", () => {
			const own = { kind: "agent", program: "claude", attempt: false, workflow: "loop-review" };
			expect(readsAsTyped(own, { attempts: false, workflows: true })).toBe(true);
			expect(readsAsTyped(own, { attempts: true, workflows: false })).toBe(false);
			// A workflow's wrapper may name no agent; an attempt's command always names its own.
			expect(readsAsTyped({ ...own, program: null }, { attempts: false, workflows: true })).toBe(true);
			expect(readsAsTyped({ ...own, program: null, workflow: null, attempt: true }, { attempts: true, workflows: true })).toBe(false);
			expect(readsAsTyped({ ...own, kind: "terminal" }, { attempts: true, workflows: true })).toBe(false);
			expect(readsAsTyped({ ...own, workflow: null }, { attempts: false, workflows: true })).toBe(false);
			expect(readsAsTyped({ ...own, workflow: null, attempt: true }, { attempts: true, workflows: false })).toBe(true);
		});

		test("at quit a running one is saved as its agent typed into a Terminal chip, with its chip's name, in its conversation", async () => {
			live = [workflowAgent("a", 300, "claude")];
			typedLayout({ 300: [program(300, ["claude", "/loop-review"])] }, { byProcess: () => CLAUDE }).save();
			expect((await saved())?.w1?.sessions).toEqual([{ ...typed("claude", CLAUDE), name: "loop-review" }]);
			// Its own process is read alone, never as a terminal's foreground.
			expect(seen.at(-1)).toEqual({ leaders: [], self: [300] });
		});

		test("at quit a running one whose conversation cannot be found is left out", async () => {
			live = [workflowAgent("a", 300, "codex"), workflowAgent("b", 301, "claude", { program: null })];
			// A prompt among the workflow's arguments may pick a conversation; a wrapper that runs no agent Timber knows.
			typedLayout({ 300: [program(300, ["codex", "/review"])], 301: [program(301, ["vim"])] }, { findTyped: () => FOUND }).save();
			expect(await saved()).toBeUndefined();
		});
	});
});

// A process is read from /proc on Linux only, and these use POSIX paths.
describe.skipIf(process.platform === "win32")("a Claude Code the app started that moved to another conversation (issue 761)", () => {
	const FIRST = CLAUDE;
	const SECOND = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a12";
	const THIRD = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a13";
	/** The process of the session led by `pid`, as /proc would give it. */
	const own = (pid: number, more: Partial<ForegroundProcess> = {}): ForegroundProcess => ({
		pid, parent: 0, argv: ["claude", "--session-id", FIRST], realPath: "/usr/bin/claude", cwd: "/r/w1", environment: {}, startedAt: 20_000, startTicks: String(pid * 10), ...more,
	});
	/** A layout where each process's own file names the conversation in `now`, by process id. */
	function moved(now: Record<number, string | null>, more: Partial<SessionLayoutDependencies> = {}) {
		return layout({
			foreground: (leaders, self) => new Map([...leaders, ...self].map(pid => [pid, [own(pid)]])),
			byProcess: (_store, process) => now[process.pid] ?? null,
			agents: () => [],
			environment: { HOME: "/home/a" },
			home: "/home/a",
			...more,
		});
	}
	const conversations = async () => (await reopened())?.worktrees.w1!.sessions.map(saved => saved.kind === "agent" ? saved.conversation ?? null : saved.kind === "terminal" ? saved.typed?.conversation ?? "shell" : saved.multiplexer);

	test("after /clear or /resume it is saved as the same agent, in the conversation it is in at quit", async () => {
		live = [claude("1", "w1", { pid: 100 })];
		const asked: unknown[] = [];
		moved({}, { byProcess: (store, process, folder) => (asked.push([store, process, folder]), SECOND) }).save();
		expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Claude Code", conversation: SECOND }]);
		expect(asked).toEqual([["claude-projects", { pid: 100, startTicks: "1000", cwd: "/r/w1" }, "/home/a/.claude"]]);
	});

	test("one that never changed conversation keeps the one from its start", async () => {
		live = [claude("1", "w1", { pid: 100 })];
		moved({ 100: FIRST }).save();
		expect(await conversations()).toEqual([FIRST]);
	});

	test("one that left its first conversation before writing it is saved in the one it went to", async () => {
		live = [claude("1", "w1", { pid: 100 })];
		moved({ 100: SECOND }, { exists: (_store, id) => id !== FIRST }).save();
		expect(await conversations()).toEqual([SECOND]);
	});

	test("with no answer from its process file it keeps the id the app gave", async () => {
		live = [claude("1", "w1", { pid: 100 })];
		moved({ 100: null }).save();
		expect(await conversations()).toEqual([FIRST]);
	});

	test("a lookup or a process read that throws keeps the id the app gave", async () => {
		live = [claude("1", "w1", { pid: 100 })];
		moved({}, { byProcess: () => { throw new Error("unreadable"); } }).save();
		expect(await conversations()).toEqual([FIRST]);
		moved({ 100: SECOND }, { foreground: () => { throw new Error("no proc"); } }).save();
		expect(await conversations()).toEqual([FIRST]);
		expect(warnings).toEqual([]);
	});

	test("a process that is gone, has no start or folder, or runs in another folder is not looked up", async () => {
		live = [claude("1", "w1", { pid: 100 })];
		for (const processes of [[], [own(100, { startTicks: null })], [own(100, { cwd: null })], [own(100, { cwd: "/r/other" })]]) {
			moved({ 100: SECOND }, { foreground: () => new Map([[100, processes]]) }).save();
			expect(await conversations()).toEqual([FIRST]);
		}
	});

	test("a conversation that is not there is not taken", async () => {
		live = [claude("1", "w1", { pid: 100 })];
		moved({ 100: SECOND }, { exists: (_store, id) => id !== SECOND }).save();
		expect(await conversations()).toEqual([FIRST]);
	});

	test("two in one worktree each keep their own, also when one went to the conversation the other left", async () => {
		live = [claude("1", "w1", { pid: 100 }), claude("2", "w1", { pid: 200, conversation: SECOND })];
		moved({ 100: FIRST, 200: THIRD }).save();
		expect(await conversations()).toEqual([FIRST, THIRD]);
		moved({ 100: SECOND, 200: THIRD }).save();
		expect(await conversations()).toEqual([SECOND, THIRD]);
	});

	test("a conversation two sessions are in is never saved twice", async () => {
		live = [claude("1", "w1", { pid: 100 }), claude("2", "w1", { pid: 200, conversation: SECOND })];
		// Both went to the same one: each keeps the one from its start.
		moved({ 100: THIRD, 200: THIRD }).save();
		expect(await conversations()).toEqual([FIRST, SECOND]);
		// One went to the other's, which is still in it.
		moved({ 100: SECOND, 200: SECOND }).save();
		expect(await conversations()).toEqual([FIRST, SECOND]);
		// One keeps its first after all, so one that went there goes back to its own too.
		live.push(claude("3", "w1", { pid: 300, conversation: THIRD }));
		moved({ 100: SECOND, 200: THIRD, 300: THIRD }).save();
		expect(await conversations()).toEqual([FIRST, SECOND, THIRD]);
	});

	test("a Claude Code typed into a Terminal chip can have the conversation it left, not the one it is in", async () => {
		live = [claude("1", "w1", { pid: 100 }), session("2", "w1", { pid: 200 })];
		const typed = { foreground: (leaders: readonly number[], self: readonly number[]) => new Map([...leaders, ...self].map(pid => [pid, [own(pid, { argv: ["claude"], environment: { HOME: "/home/a" } })]])) };
		moved({ 100: SECOND, 200: FIRST }, typed).save();
		expect(await conversations()).toEqual([SECOND, FIRST]);
		moved({ 100: SECOND, 200: SECOND }, typed).save();
		expect(await conversations()).toEqual([SECOND, "shell"]);
	});

	test("put to sleep, it wakes in the conversation it is in", () => {
		live = [claude("1", "w1", { pid: 100 })];
		expect(moved({ 100: SECOND }).sleep(["1"])).toMatchObject([{ id: "1", outcome: "asleep", saved: { kind: "agent", conversation: SECOND } }]);
	});

	test("once the time at quit is used up, it keeps the id the app gave", async () => {
		live = [claude("1", "w1", { pid: 100 })];
		let clock = 0;
		moved({ 100: SECOND }, { now: () => (clock += 200) }).save();
		expect(await conversations()).toEqual([FIRST]);
	});

	// The paths issue 884 lists, after /clear moved the session to SECOND. The session's process is Claude Code itself, also through a wrapper that `exec`s it, so its file is the one looked up.
	describe("after /clear, the conversation it went to is kept (issue 884)", () => {
		const KEPT = "6f1c2a3e-1111-4222-8333-444455556666";
		const FOLDER = "/home/a/.claude-personal";
		/** A launch that opens the file the last quit saved, with a shell first and the agent in FIRST second, as the window takes it, and starts both again in their places. */
		async function launchedAgain() {
			live = [session("0", "w1"), claude("1", "w1", { pid: 100 })];
			moved({ 100: FIRST }).save();
			const next = moved({ 100: SECOND });
			await next.load();
			expect(next.take()?.worktrees.w1!.sessions[1]).toEqual({ kind: "agent", agent: "Claude Code", conversation: FIRST });
			live = [session("0", "w1", { restored: { worktree: "w1", index: 0 } }), claude("1", "w1", { pid: 100, restored: { worktree: "w1", index: 1 } })];
			return next;
		}

		test("one that came back after a restart is saved at quit in the conversation it went to, in its place, once", async () => {
			(await launchedAgain()).save();
			expect(await conversations()).toEqual(["shell", SECOND]);
		});

		test("one that came back after a restart, put to sleep and then quit, is saved asleep in the conversation it went to", async () => {
			const next = await launchedAgain();
			expect(next.sleep(["1"])).toMatchObject([{ id: "1", outcome: "asleep", saved: { conversation: SECOND } }]);
			live = [live[0]!];
			next.save();
			expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "terminal" }, { kind: "agent", agent: "Claude Code", conversation: SECOND, asleep: true }]);
		});

		test("from a row with its own config folder, it is looked for in that folder only", async () => {
			const asked: string[] = [];
			live = [claude("1", "w1", { pid: 100, agent: "Claude Personal", conversationFolder: FOLDER })];
			moved({}, { byProcess: (_store, _process, folder) => (asked.push(folder), SECOND), exists: (_store, _id, folder) => (asked.push(folder), true) }).save();
			expect((await reopened())?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Claude Personal", conversation: SECOND }]);
			expect(new Set(asked)).toEqual(new Set([FOLDER]));
		});

		test("kept by the host, the next launch takes it over in the conversation it went to, not the one the host started it in", async () => {
			live = [claude("1", "w1", { pid: 100, kept: KEPT })];
			moved({ 100: SECOND }).save();
			const next = layout();
			await next.load();
			expect(next.adopted({ id: KEPT, worktree: "w1", kind: "agent", conversation: FIRST })).toEqual({ restored: { worktree: "w1", index: 0 }, agent: "Claude Code", conversation: SECOND, name: null });
		});
	});
});

describe("sessions the host kept, taken over at launch", () => {
	const KEPT = "6f1c2a3e-1111-4222-8333-444455556666";

	/** What a run saved at quit, with the kept ids, read by the next launch. */
	async function nextLaunch(saved: RunningSession[]) {
		live = saved;
		layout().save();
		const next = layout();
		await next.load();
		return next;
	}

	test("a kept session takes the place of the chip saved with its id, once, and carries what the file knew of it", async () => {
		const next = await nextLaunch([session("a", "w1", { kept: KEPT, name: "dev server" }), claude("b", "w1", { kept: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a99" })]);
		expect(next.adopted({ id: KEPT, worktree: "w1", kind: "terminal", conversation: null })).toEqual({ restored: { worktree: "w1", index: 0 }, agent: null, conversation: null, name: "dev server" });
		expect(next.adopted({ id: KEPT, worktree: "w1", kind: "terminal", conversation: null })).toBeNull();
		expect(next.adopted({ id: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a99", worktree: "w1", kind: "agent", conversation: null })).toEqual({ restored: { worktree: "w1", index: 1 }, agent: "Claude Code", conversation: CLAUDE, name: null });
	});

	test("it is settled, so the next save does not carry the chip it replaced", async () => {
		const next = await nextLaunch([session("a", "w1", { kept: KEPT })]);
		next.adopted({ id: KEPT, worktree: "w1", kind: "terminal", conversation: null });
		live = [session("a", "w1", { kept: KEPT, restored: { worktree: "w1", index: 0 } })];
		next.save();
		const saved = parseSavedSessions(readFileSync(file, "utf8"));
		expect(saved.ok && saved.saved.worktrees.w1!.sessions).toEqual([{ kind: "terminal", kept: KEPT }]);
	});

	test("a kept session saved with no match, or one in another worktree, adopts nothing", async () => {
		const next = await nextLaunch([session("a", "w1", { kept: KEPT })]);
		expect(next.adopted({ id: "6f1c2a3e-1111-4222-8333-000000000000", worktree: "w1", kind: "terminal", conversation: null })).toBeNull();
		expect(next.adopted({ id: KEPT, worktree: "w2", kind: "terminal", conversation: null })).toBeNull();
		// The saved chip is still there to start as today.
		expect(next.take()?.worktrees.w1!.sessions).toEqual([{ kind: "terminal", kept: KEPT }]);
	});

	test("after a crash left no ids, an agent is matched by its worktree and conversation", async () => {
		const next = await nextLaunch([claude("b", "w1")]);
		expect(next.adopted({ id: KEPT, worktree: "w1", kind: "agent", conversation: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" })).toEqual({ restored: { worktree: "w1", index: 0 }, agent: "Claude Code", conversation: CLAUDE, name: null });
		const other = await nextLaunch([claude("b", "w1")]);
		expect(other.adopted({ id: KEPT, worktree: "w1", kind: "agent", conversation: "11111111-7a52-4f0e-9d53-2f1f6f0c7a11" })).toBeNull();
		expect(other.adopted({ id: KEPT, worktree: "w1", kind: "terminal", conversation: null })).toBeNull();
	});

	test("a session put to sleep is saved with no kept id", async () => {
		live = [claude("b", "w1", { kept: KEPT })];
		const next = layout();
		const outcomes = next.sleep(["b"]);
		expect(outcomes[0]).toMatchObject({ id: "b", outcome: "asleep" });
		expect((outcomes[0] as { saved: object }).saved).not.toHaveProperty("kept");
	});
});

describe("the worktrees where an agent sleeps (issue 920)", () => {
	const write = (worktrees: Record<string, unknown>) => writeFileSync(file, JSON.stringify({ version: 1, worktrees }));
	const agentOf = (conversation = CLAUDE) => ({ kind: "agent", agent: "Claude Code", conversation });
	const typedTerminal = { kind: "terminal", typed: { program: "claude", executable: "claude", conversation: CLAUDE } };

	async function started() {
		const told: string[][] = [];
		const first = layout({ sleepingChanged: worktrees => told.push(worktrees) });
		await first.load();
		return { first, told };
	}

	test("lists a worktree with a saved agent or a typed agent, not one with only shells, in order", async () => {
		write({ w3: { shown: 0, sessions: [{ kind: "terminal" }] }, w2: { shown: 0, sessions: [{ kind: "terminal" }, typedTerminal] }, w1: { shown: 0, sessions: [agentOf()] } });
		const { first, told } = await started();
		expect(first.sleepingAgents()).toEqual(["w1", "w2"]);
		// What the window is handed at launch is known to nobody who listens, so it is not told.
		expect(told).toEqual([]);
	});

	test("is empty with no file", async () => {
		const { first } = await started();
		expect(first.sleepingAgents()).toEqual([]);
	});

	test("names the saved agent of each sleeping orchestrator, and of no other agent (issue 1230)", async () => {
		write({ w1: { shown: 0, sessions: [{ ...agentOf(), orchestrator: true }] }, w2: { shown: 0, sessions: [agentOf(CODEX)] } });
		const { first } = await started();
		expect(first.sleepingOrchestrators()).toEqual(["Claude Code"]);
		expect(first.sleepingOrchestratorWorktrees()).toEqual(["w1"]);
		first.restored({ worktree: "w1", index: 0 }, "opened");
		expect(first.sleepingOrchestrators()).toEqual([]);
		expect(first.sleepingOrchestratorWorktrees()).toEqual([]);
	});

	test("sleeping chats another chat took over from lead no more, and keep what they were sent (issue 1557)", async () => {
		write({ w1: { shown: 0, sessions: [{ ...agentOf(), orchestrator: true }, agentOf(CODEX)] } });
		const { first } = await started();
		first.unleadSleeping("w1");
		expect(first.sleepingOrchestratorWorktrees()).toEqual([]);
		expect(first.sleepingOrchestrators()).toEqual([]);
		expect(first.sleepingAgents()).toEqual(["w1"]);
	});

	test("tells the whole set when it changes, and only then", async () => {
		write({ w1: { shown: 0, sessions: [agentOf()] }, w2: { shown: 0, sessions: [{ kind: "terminal" }] } });
		const { first, told } = await started();
		first.take();
		// A shell that starts again changes nothing about agents.
		first.restored({ worktree: "w2", index: 0 }, "opened");
		first.snooze("w2", true);
		expect(told).toEqual([]);
		// An agent put to sleep joins, as the window slept it.
		live = [claude("a", "w2")];
		const outcomes = first.sleep(["a"], { snooze: "w2" });
		expect(outcomes[0]).toMatchObject({ outcome: "asleep" });
		expect(told).toEqual([["w1", "w2"]]);
		first.snooze("w1", true);
		expect(told).toHaveLength(1);
		// It starts again: it no longer sleeps. A saved one the window found gone is forgotten.
		first.restored({ worktree: "w1", index: 0 }, "opened");
		expect(told.at(-1)).toEqual(["w2"]);
		first.forget(["w2"]);
		expect(told.at(-1)).toEqual([]);
		expect(first.sleepingAgents()).toEqual([]);
	});

	test("a closed sleeping chip leaves the set, and a move carries it to the new worktree", async () => {
		write({ w1: { shown: 0, sessions: [agentOf()] }, w2: { shown: 0, sessions: [agentOf(CODEX)] } });
		const { first, told } = await started();
		expect(first.move("w1", "w9")).toBe(true);
		expect(told.at(-1)).toEqual(["w2", "w9"]);
		first.drop({ worktree: "w2", index: 0 });
		expect(told.at(-1)).toEqual(["w9"]);
		expect(first.sleepingAgents()).toEqual(["w9"]);
	});
});
