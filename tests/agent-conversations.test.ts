import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	claudeConfigFolder, claudeConversationExists, claudeConversationOfProcess, codexConversationExists, codexHomeFolder, conversationExists, conversationFinders, conversationFolder,
	cursorConversationExists, conversationLists, findCodexConversation, listCodexConversations, findCursorConversation, findGrokConversation, grokConversationExists, piConversationExists, qwenConversationExists,
} from "../src/bun/agent-conversations";
import { agentById } from "../src/shared/agent-registry";

const ONE = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
const TWO = "01a17995-a303-7160-8d6d-d7587e0d5d50";
const THREE = "01a17995-a303-7160-8d6d-d7587e0d5d51";

/** A clock that stands still, for a search that is not about its time budget: a busy machine must not spend it (issue 1386). */
const STANDING = () => 0;

let root: string;
beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-conversations-")));
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

const pad = (value: number) => String(value).padStart(2, "0");

/** Where Codex writes a session file started at `at`: `sessions/YYYY/MM/DD/rollout-<local time>-<id>.jsonl` in the folder of `day`, which is made. */
function rolloutFile(home: string, at: Date, day: Date, id: string): string {
	const folder = join(home, "sessions", String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate()));
	mkdirSync(folder, { recursive: true });
	const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}-${pad(at.getMinutes())}-${pad(at.getSeconds())}`;
	return join(folder, `rollout-${stamp}-${id}.jsonl`);
}

/** A Codex session file as Codex writes it: a first line of session_meta with a long `base_instructions`, then more lines. */
function rollout(home: string, options: { id: string; cwd: string; at: number; source?: unknown; parent?: string | null; filler?: number; dayOf?: number }): string {
	const at = new Date(options.at);
	const file = rolloutFile(home, at, new Date(options.dayOf ?? options.at), options.id);
	const payload = {
		id: options.id, timestamp: at.toISOString(), cwd: options.cwd, source: options.source ?? "cli",
		...(options.parent === undefined ? {} : { parent_thread_id: options.parent }),
		base_instructions: { text: "x".repeat(options.filler ?? 20_000) },
	};
	writeFileSync(file, `${JSON.stringify({ timestamp: at.toISOString(), type: "session_meta", payload })}\n{"type":"event_msg"}\n`);
	return file;
}

/**
 * A Codex session file whose first line is a real one from a Codex
 * terminal (tests/fixtures/codex-sessions, private values removed), with
 * its id, folder, and start set, and its source, originator, or parent
 * changed when given.
 */
function realRollout(home: string, fixture: string, options: { id: string; cwd: string; at: number; source?: unknown; originator?: string; parent?: string }): string {
	const line = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "codex-sessions", fixture), "utf8")) as { timestamp: string; payload: Record<string, unknown> };
	const at = new Date(options.at);
	const payload: Record<string, unknown> = { ...line.payload, id: options.id, session_id: options.id, cwd: options.cwd, runtime_workspace_roots: [options.cwd], timestamp: at.toISOString() };
	if (options.source !== undefined) payload.source = options.source;
	if (options.originator !== undefined) payload.originator = options.originator;
	if (options.parent !== undefined) payload.parent_thread_id = options.parent;
	const file = rolloutFile(home, at, at, options.id);
	writeFileSync(file, `${JSON.stringify({ ...line, timestamp: at.toISOString(), payload })}\n{"type":"event_msg"}\n`);
	return file;
}

describe("where the agents keep their conversations", () => {
	test("a full path in the environment wins, anything else is the home folder's", () => {
		expect(claudeConfigFolder({ CLAUDE_CONFIG_DIR: "/cfg/claude" }, "/home/a")).toBe("/cfg/claude");
		expect(claudeConfigFolder({ CLAUDE_CONFIG_DIR: "relative" }, "/home/a")).toBe(join("/home/a", ".claude"));
		expect(claudeConfigFolder({}, "/home/a")).toBe(join("/home/a", ".claude"));
		expect(codexHomeFolder({ CODEX_HOME: "/cfg/codex" }, "/home/a")).toBe("/cfg/codex");
		expect(codexHomeFolder({ CODEX_HOME: "" }, "/home/a")).toBe(join("/home/a", ".codex"));
	});

	test("Grok Build's is GROK_HOME or ~/.grok", () => {
		const grok = agentById("grok").resume!.conversations;
		expect(conversationFolder(grok, { GROK_HOME: "/cfg/grok" }, "/home/a")).toBe("/cfg/grok");
		expect(conversationFolder(grok, { XDG_CONFIG_HOME: "/cfg" }, "/home/a")).toBe(join("/home/a", ".grok"));
	});

	test("Cursor CLI's is CURSOR_CONFIG_DIR, else cursor in XDG_CONFIG_HOME, else ~/.cursor, as Cursor reads them", () => {
		const cursor = agentById("cursor").resume!.conversations;
		expect(conversationFolder(cursor, { CURSOR_CONFIG_DIR: "/cfg/cursor", XDG_CONFIG_HOME: "/xdg" }, "/home/a")).toBe("/cfg/cursor");
		expect(conversationFolder(cursor, { XDG_CONFIG_HOME: "/xdg" }, "/home/a")).toBe(join("/xdg", "cursor"));
		expect(conversationFolder(cursor, { XDG_CONFIG_HOME: "relative" }, "/home/a")).toBe(join("/home/a", ".cursor"));
		expect(conversationFolder(cursor, { XDG_CONFIG_HOME: " " }, "/home/a")).toBe(join("/home/a", ".cursor"));
		expect(conversationFolder(cursor, {}, "/home/a")).toBe(join("/home/a", ".cursor"));
	});

	test("every layout has its check, and the agents found at quit have their search", () => {
		expect(Object.keys(conversationExists).sort()).toEqual(["claude-projects", "codex-sessions", "cursor-chats", "grok-sessions", "pi-sessions", "qwen-projects"]);
		expect(Object.keys(conversationFinders).sort()).toEqual(["codex-sessions", "cursor-chats"]);
		// Only Codex sessions are told apart by when they started: a Cursor chat counts only once it has a message.
		expect(Object.keys(conversationLists)).toEqual(["codex-sessions"]);
	});
});

/** A Grok Build session folder as Grok writes one, under its working folder's URL-encoded name. */
function grokSession(home: string, cwd: string, id: string): string {
	const folder = join(home, "sessions", encodeURIComponent(cwd), id);
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, "summary.json"), JSON.stringify({ info: { id, cwd }, session_summary: "", num_messages: 0 }));
	writeFileSync(join(folder, "updates.jsonl"), "");
	return folder;
}

describe("whether a Grok Build conversation is there", () => {
	test("found under any working folder's folder, beside Grok's own files, and not found when it is not", () => {
		grokSession(root, "/w/feat", ONE);
		mkdirSync(join(root, "sessions", encodeURIComponent("/w/other"), TWO), { recursive: true });
		writeFileSync(join(root, "sessions", "session_search.sqlite"), "");
		expect(grokConversationExists(ONE, root)).toBe(true);
		// A folder without its summary is not a session Grok can go back to.
		expect(grokConversationExists(TWO, root)).toBe(false);
		expect(grokConversationExists(THREE, root)).toBe(false);
	});

	test("an id that is not a UUID, or a folder that is not there, gives false", () => {
		grokSession(root, "/w/feat", ONE);
		expect(grokConversationExists("../sessions", root)).toBe(false);
		expect(grokConversationExists(ONE, join(root, "nowhere"))).toBe(false);
	});
});

/** A Cursor CLI chat as Cursor writes one: `chats/<md5 of the folder>/<id>/meta.json` and its store. */
function cursorChat(config: string, options: { id: string; cwd: string; at: number; hasConversation?: boolean; folderOf?: string; meta?: string }): string {
	const hash = createHash("md5").update(options.folderOf ?? options.cwd).digest("hex");
	const folder = join(config, "chats", hash, options.id);
	mkdirSync(folder, { recursive: true });
	const meta = options.meta ?? JSON.stringify({ schemaVersion: 1, createdAtMs: options.at, hasConversation: options.hasConversation ?? true, title: "Private title", updatedAtMs: options.at + 5_000, cwd: options.cwd });
	writeFileSync(join(folder, "meta.json"), meta);
	writeFileSync(join(folder, "store.db"), "");
	return folder;
}

describe("whether a Cursor CLI chat is there", () => {
	test("found under any folder's chats, and not found when it is not", () => {
		cursorChat(root, { id: ONE, cwd: "/w/feat", at: 1 });
		mkdirSync(join(root, "chats", "0123", TWO), { recursive: true });
		expect(cursorConversationExists(ONE, root)).toBe(true);
		expect(cursorConversationExists(TWO, root)).toBe(false);
		expect(cursorConversationExists(THREE, root)).toBe(false);
		expect(cursorConversationExists("..", root)).toBe(false);
		expect(cursorConversationExists(ONE, join(root, "nowhere"))).toBe(false);
	});
});

describe("finding the Cursor CLI chat a session is in", () => {
	const since = Date.UTC(2026, 10, 22, 12, 0, 0);
	let work: string;
	beforeEach(() => {
		work = join(root, "work", "feat");
		mkdirSync(work, { recursive: true });
	});
	const find = (extra: Partial<Parameters<typeof findCursorConversation>[0]> = {}) => findCursorConversation({ folder: root, cwd: work, since, taken: new Set(), now: STANDING, ...extra });

	test("the newest chat with a message, in the session's folder, from its start on", () => {
		cursorChat(root, { id: ONE, cwd: work, at: since + 1_000 });
		cursorChat(root, { id: TWO, cwd: work, at: since + 2_000 });
		// No message yet: Cursor leaves such a folder behind when it is killed.
		cursorChat(root, { id: THREE, cwd: work, at: since + 3_000, hasConversation: false });
		expect(find()).toBe(TWO);
	});

	test("a chat from before the start, of another folder, taken, or unreadable is not taken", () => {
		cursorChat(root, { id: ONE, cwd: work, at: since - 1 });
		cursorChat(root, { id: TWO, cwd: "/elsewhere", at: since + 1_000, folderOf: work });
		cursorChat(root, { id: THREE, cwd: work, at: since + 1_000 });
		expect(find({ taken: new Set([THREE]) })).toBeNull();
		expect(find()).toBe(THREE);
		cursorChat(root, { id: "10000000-0000-4000-8000-000000000000", cwd: work, at: since + 9_000, meta: "{ not json" });
		cursorChat(root, { id: "20000000-0000-4000-8000-000000000000", cwd: work, at: since + 9_000, meta: JSON.stringify({ cwd: work, hasConversation: true, createdAtMs: "soon" }) });
		cursorChat(root, { id: "not-a-uuid", cwd: work, at: since + 9_000 });
		cursorChat(root, { id: "40000000-0000-4000-8000-000000000000", cwd: work, at: since + 9_000, meta: JSON.stringify({ cwd: work, hasConversation: true, createdAtMs: since + 9_000, isSubagent: true }) });
		cursorChat(root, { id: "30000000-0000-4000-8000-000000000000", cwd: work, at: since + 9_000, meta: JSON.stringify({ cwd: work, hasConversation: true, createdAtMs: since + 9_000, title: "x".repeat(70_000) }) });
		expect(find()).toBe(THREE);
	});

	test("a session in a folder reached through a link finds the chat Cursor filed under the real folder", () => {
		const link = join(root, "link");
		symlinkSync(join(root, "work"), link, "junction");
		cursorChat(root, { id: ONE, cwd: work, at: since + 1_000 });
		expect(find({ cwd: join(link, "feat") })).toBe(ONE);
	});

	test("a search that runs out of time finds nothing, since the chat folders are in no order", () => {
		cursorChat(root, { id: ONE, cwd: work, at: since + 1_000 });
		cursorChat(root, { id: TWO, cwd: work, at: since + 2_000 });
		let clock = 0;
		expect(find({ budget: 15, now: () => (clock += 10) })).toBeNull();
		clock = 0;
		expect(find({ budget: 1_000, now: () => (clock += 10) })).toBe(TWO);
	});

	test("nothing in Cursor's folder is changed", () => {
		const folder = cursorChat(root, { id: ONE, cwd: work, at: since + 1_000 });
		const before = { names: readdirSync(folder).sort(), meta: readFileSync(join(folder, "meta.json"), "utf8"), modified: statSync(join(folder, "meta.json")).mtimeMs };
		expect(find()).toBe(ONE);
		expect(cursorConversationExists(ONE, root)).toBe(true);
		expect({ names: readdirSync(folder).sort(), meta: readFileSync(join(folder, "meta.json"), "utf8"), modified: statSync(join(folder, "meta.json")).mtimeMs }).toEqual(before);
	});

	test("a folder that is not there finds nothing", () => {
		expect(findCursorConversation({ folder: join(root, "nowhere"), cwd: work, since, taken: new Set() })).toBeNull();
	});
});

describe("where Qwen Code and Pi keep theirs", () => {
	test("Qwen Code's is QWEN_HOME or ~/.qwen, and Pi's is PI_CODING_AGENT_DIR or ~/.pi/agent", () => {
		const qwen = agentById("qwen").resume!.conversations;
		const pi = agentById("pi").resume!.conversations;
		expect(conversationFolder(qwen, { QWEN_HOME: "/cfg/qwen" }, "/home/a")).toBe("/cfg/qwen");
		expect(conversationFolder(qwen, { QWEN_HOME: "relative" }, "/home/a")).toBe(join("/home/a", ".qwen"));
		expect(conversationFolder(pi, { PI_CODING_AGENT_DIR: "/cfg/pi" }, "/home/a")).toBe("/cfg/pi");
		expect(conversationFolder(pi, {}, "/home/a")).toBe(join("/home/a", ".pi", "agent"));
	});
});

describe("whether a Qwen Code conversation is there", () => {
	test("found as chats/<id>.jsonl under any project folder, and not found when it is not", () => {
		mkdirSync(join(root, "projects", "-work-a", "chats"), { recursive: true });
		mkdirSync(join(root, "projects", "-work-b", "chats"), { recursive: true });
		writeFileSync(join(root, "projects", "-work-b", "chats", `${ONE}.jsonl`), "{}\n");
		expect(qwenConversationExists(ONE, root)).toBe(true);
		expect(qwenConversationExists(TWO, root)).toBe(false);
	});

	test("a runtime file alone, as before the first message, is not a conversation, and nor is a file outside chats", () => {
		mkdirSync(join(root, "projects", "p", "chats"), { recursive: true });
		writeFileSync(join(root, "projects", "p", "chats", `${ONE}.runtime.json`), "{}");
		writeFileSync(join(root, "projects", "p", `${TWO}.jsonl`), "{}\n");
		expect(qwenConversationExists(ONE, root)).toBe(false);
		expect(qwenConversationExists(TWO, root)).toBe(false);
	});

	test("a folder that is not there, or an id that is not a UUID, gives false", () => {
		expect(qwenConversationExists(ONE, join(root, "nowhere"))).toBe(false);
		mkdirSync(join(root, "projects", "p", "chats"), { recursive: true });
		writeFileSync(join(root, "projects", "p", "chats", "--resume.jsonl"), "{}\n");
		expect(qwenConversationExists("--resume", root)).toBe(false);
		expect(qwenConversationExists(`../${ONE}`, root)).toBe(false);
	});
});

describe("whether a Pi conversation is there", () => {
	test("found as sessions/<folder>/<time>_<id>.jsonl, compared in lower case, and not found when it is not", () => {
		mkdirSync(join(root, "sessions", "--work-a--"), { recursive: true });
		mkdirSync(join(root, "sessions", "--work-b--"), { recursive: true });
		writeFileSync(join(root, "sessions", "--work-b--", `2026-11-27T10-00-00-000Z_${ONE.toUpperCase()}.jsonl`), "{}\n");
		expect(piConversationExists(ONE, root)).toBe(true);
		expect(piConversationExists(ONE.toUpperCase(), root)).toBe(true);
		expect(piConversationExists(TWO, root)).toBe(false);
	});

	test("a file of another name or kind is not a conversation", () => {
		mkdirSync(join(root, "sessions", "p"), { recursive: true });
		writeFileSync(join(root, "sessions", "p", `${ONE}.jsonl`), "{}\n");
		writeFileSync(join(root, "sessions", "p", `2026-11-27_${TWO}.json`), "{}");
		writeFileSync(join(root, "sessions", `x_${THREE}.jsonl`), "{}\n");
		expect(piConversationExists(ONE, root)).toBe(false);
		expect(piConversationExists(TWO, root)).toBe(false);
		expect(piConversationExists(THREE, root)).toBe(false);
	});

	test("a folder that is not there, or an id that is not a UUID, gives false", () => {
		expect(piConversationExists(ONE, join(root, "nowhere"))).toBe(false);
		mkdirSync(join(root, "sessions", "p"), { recursive: true });
		writeFileSync(join(root, "sessions", "p", "x_--resume.jsonl"), "{}\n");
		expect(piConversationExists("--resume", root)).toBe(false);
		expect(piConversationExists("resume", root)).toBe(false);
	});
});

describe("whether a Claude Code conversation is there", () => {
	test("found under any project folder, and not found when it is not", () => {
		mkdirSync(join(root, "projects", "-work-a"), { recursive: true });
		mkdirSync(join(root, "projects", "-work-b"), { recursive: true });
		writeFileSync(join(root, "projects", "-work-b", `${ONE}.jsonl`), "{}\n");
		expect(claudeConversationExists(ONE, root)).toBe(true);
		expect(claudeConversationExists(TWO, root)).toBe(false);
	});

	test("a folder that is not there gives false", () => {
		expect(claudeConversationExists(ONE, join(root, "nowhere"))).toBe(false);
	});

	test("an id that is not a UUID is never looked for, even when a file of that name is there", () => {
		mkdirSync(join(root, "projects", "p"), { recursive: true });
		writeFileSync(join(root, "projects", "p", "--resume.jsonl"), "{}\n");
		writeFileSync(join(root, "projects", "p", "..jsonl"), "{}\n");
		expect(claudeConversationExists("--resume", root)).toBe(false);
		expect(claudeConversationExists(".", root)).toBe(false);
		expect(claudeConversationExists(`../${ONE}`, root)).toBe(false);
	});
});

describe("whether a Codex conversation is there", () => {
	test("found in a day folder, and not found when it is not", () => {
		rollout(root, { id: TWO, cwd: "/w", at: Date.now() - 3 * 86_400_000, filler: 10 });
		expect(codexConversationExists(TWO, root)).toBe(true);
		expect(codexConversationExists(THREE, root)).toBe(false);
		expect(codexConversationExists("not-an-id", root)).toBe(false);
	});

	test("a folder that is not there gives false", () => {
		expect(codexConversationExists(TWO, join(root, "nowhere"))).toBe(false);
	});
});

describe("the Codex conversation of a folder since a session started", () => {
	const since = Date.parse("2026-11-20T12:00:00");
	const find = (extra: Partial<Parameters<typeof findCodexConversation>[0]> = {}) => findCodexConversation({ folder: root, cwd: "/w/feat", since, taken: new Set(), now: STANDING, ...extra });

	test("the one started in the folder after the session started", () => {
		rollout(root, { id: ONE, cwd: "/w/feat", at: since - 60_000 });
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 5_000 });
		expect(find()).toBe(TWO);
	});

	test("another folder, a subagent, a non-interactive run, and a taken id are passed over", () => {
		rollout(root, { id: ONE, cwd: "/w/other", at: since + 9_000 });
		rollout(root, { id: THREE, cwd: "/w/feat", at: since + 8_000, source: { subagent: { kind: "review" } } });
		rollout(root, { id: "11111111-1111-4111-8111-111111111111", cwd: "/w/feat", at: since + 7_000, parent: TWO });
		rollout(root, { id: "22222222-2222-4222-8222-222222222222", cwd: "/w/feat", at: since + 6_000, source: "exec" });
		rollout(root, { id: "33333333-3333-4333-8333-333333333333", cwd: "/w/feat", at: since + 5_500 });
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 5_000 });
		expect(find()).toBe("33333333-3333-4333-8333-333333333333");
		expect(find({ taken: new Set(["33333333-3333-4333-8333-333333333333"]) })).toBe(TWO);
		expect(find({ taken: new Set(["33333333-3333-4333-8333-333333333333", TWO]) })).toBeNull();
	});

	test("a current terminal's (source vscode, originator codex-tui) and an older one's (source cli) are found, from real first lines", () => {
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: TWO, cwd: "/w/feat", at: since + 5_000 });
		expect(find()).toBe(TWO);
		realRollout(root, "tui-0.169.0-first-line.jsonl", { id: THREE, cwd: "/w/feat", at: since + 6_000 });
		expect(find()).toBe(THREE);
	});

	test("the editor's and the desktop app's (source vscode, another originator), exec runs, and subagents are passed over, also in the current shape", () => {
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: ONE, cwd: "/w/feat", at: since + 1_000 });
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: TWO, cwd: "/w/feat", at: since + 2_000, originator: "Codex Desktop" });
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: THREE, cwd: "/w/feat", at: since + 3_000, originator: "Claude Code" });
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: "22222222-2222-4222-8222-222222222222", cwd: "/w/feat", at: since + 4_000, source: "exec", originator: "codex_exec" });
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: "33333333-3333-4333-8333-333333333333", cwd: "/w/feat", at: since + 5_000, source: { subagent: { other: "guardian" } }, parent: ONE });
		expect(find()).toBe(ONE);
	});

	test("the list has every one that fits, with its start, and none when the time ran out", () => {
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: ONE, cwd: "/w/feat", at: since + 1_000 });
		realRollout(root, "tui-0.169.0-first-line.jsonl", { id: TWO, cwd: "/w/feat", at: since + 90_000 });
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: THREE, cwd: "/w/feat", at: since - 1_000 });
		realRollout(root, "tui-0.177.4-first-line.jsonl", { id: "22222222-2222-4222-8222-222222222222", cwd: "/w/other", at: since + 2_000 });
		const list = (extra: Partial<Parameters<typeof listCodexConversations>[0]> = {}) => listCodexConversations({ folder: root, cwd: "/w/feat", since, taken: new Set(), now: STANDING, ...extra });
		expect(list()?.sort((one, other) => one.startedAt - other.startedAt)).toEqual([{ id: ONE, startedAt: since + 1_000 }, { id: TWO, startedAt: since + 90_000 }]);
		expect(list({ taken: new Set([ONE]) })).toEqual([{ id: TWO, startedAt: since + 90_000 }]);
		let clock = 0;
		expect(list({ budget: 1, now: () => clock++ })).toBeNull();
		expect(listCodexConversations({ folder: join(root, "nowhere"), cwd: "/w/feat", since, taken: new Set() })).toEqual([]);
	});

	test("none gives null", () => {
		expect(find()).toBeNull();
		rollout(root, { id: ONE, cwd: "/w/feat", at: since - 1 });
		expect(find()).toBeNull();
	});

	test("after /new the newest one wins", () => {
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 60_000 });
		rollout(root, { id: ONE, cwd: "/w/feat", at: since + 1_000 });
		expect(find()).toBe(TWO);
	});

	test("a first line that is not JSON, or 2 MiB long, is skipped without throwing", () => {
		const day = join(root, "sessions", "2026", "11", "20");
		mkdirSync(day, { recursive: true });
		writeFileSync(join(day, `rollout-2026-11-20T12-00-09-${THREE}.jsonl`), "not json\n");
		writeFileSync(join(day, `rollout-2026-11-20T12-00-08-${THREE}.jsonl`), `${"y".repeat(2 * 1024 * 1024)}\n`);
		writeFileSync(join(day, `rollout-2026-11-20T12-00-07-${THREE}.jsonl`), "");
		rollout(root, { id: ONE, cwd: "/w/feat", at: since + 1_000 });
		expect(find()).toBe(ONE);
	});

	test("a start just before midnight finds a file in the next day's folder", () => {
		const late = Date.parse("2026-11-20T23:59:30");
		rollout(root, { id: TWO, cwd: "/w/feat", at: late + 60_000 });
		expect(findCodexConversation({ folder: root, cwd: "/w/feat", since: late, taken: new Set() })).toBe(TWO);
	});

	test("day folders long before the start are not opened", () => {
		// A file whose own first line says it is new, in a folder of a week before: never read.
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 1_000, dayOf: since - 7 * 86_400_000 });
		expect(find()).toBeNull();
	});

	test("300 files of 20 KB first lines, 150 in range, are searched within the budget", () => {
		for (let at = 0; at < 300; at += 1) {
			const day = at < 150 ? since - 3 * 86_400_000 : since;
			const id = `${String(at).padStart(8, "0")}-0000-4000-8000-000000000000`;
			rollout(root, { id, cwd: at === 151 ? "/w/feat" : "/w/other", at: day + at * 1000 });
		}
		const started = performance.now();
		const found = find();
		const took = performance.now() - started;
		console.log(`Codex search of 300 session files, 150 in range: ${took.toFixed(1)} ms`);
		expect(found).toBe("00000151-0000-4000-8000-000000000000");
		expect(took).toBeLessThan(400);
		const none = performance.now();
		expect(find({ budget: 0 })).toBeNull();
		expect(performance.now() - none).toBeLessThan(5);
	});

	test("the search stops with what it has once the budget is spent", () => {
		rollout(root, { id: ONE, cwd: "/w/feat", at: since + 1_000 });
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 2_000 });
		let clock = 0;
		// Each look at the clock is 10 ms later: the newest file is opened, the next is not.
		expect(find({ budget: 25, now: () => (clock += 10) })).toBe(TWO);
		clock = 0;
		expect(find({ budget: 15, now: () => (clock += 10) })).toBeNull();
	});
});

describe("the Codex conversation when only one may fit", () => {
	const since = Date.parse("2026-11-20T12:00:00");
	const find = (extra: Partial<Parameters<typeof findCodexConversation>[0]> = {}) => findCodexConversation({ folder: root, cwd: "/w/feat", since, taken: new Set(), unique: true, now: STANDING, ...extra });

	test("one conversation fits, so it is the answer", () => {
		rollout(root, { id: ONE, cwd: "/w/feat", at: since - 60_000 });
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 1_000 });
		rollout(root, { id: THREE, cwd: "/w/other", at: since + 2_000 });
		expect(find()).toBe(TWO);
	});

	test("two fit, so there is no answer, where the newest is the answer without it", () => {
		rollout(root, { id: ONE, cwd: "/w/feat", at: since + 1_000 });
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 2_000 });
		expect(find()).toBeNull();
		expect(find({ unique: false })).toBe(TWO);
		// One of them taken by another session leaves one.
		expect(find({ taken: new Set([TWO]) })).toBe(ONE);
	});

	test("none gives null", () => {
		expect(find()).toBeNull();
	});

	test("with until, one begun after it does not fit, so it is no rival either", () => {
		rollout(root, { id: ONE, cwd: "/w/feat", at: since + 1_000 });
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 60_000 });
		expect(find({ until: since + 30_000 })).toBe(ONE);
		expect(find({ until: since })).toBeNull();
	});

	test("the time running out is no answer", () => {
		rollout(root, { id: ONE, cwd: "/w/feat", at: since + 1_000 });
		rollout(root, { id: TWO, cwd: "/w/feat", at: since + 2_000 });
		let clock = 0;
		expect(find({ budget: 25, now: () => (clock += 10) })).toBeNull();
	});
});

describe("the Cursor CLI chat when only one may fit", () => {
	const since = Date.UTC(2026, 10, 22, 12, 0, 0);
	let work: string;
	beforeEach(() => {
		work = join(root, "work", "feat");
		mkdirSync(work, { recursive: true });
	});
	const find = (extra: Partial<Parameters<typeof findCursorConversation>[0]> = {}) => findCursorConversation({ folder: root, cwd: work, since, taken: new Set(), unique: true, now: STANDING, ...extra });

	test("one chat fits, so it is the answer", () => {
		cursorChat(root, { id: ONE, cwd: work, at: since + 1_000 });
		cursorChat(root, { id: TWO, cwd: work, at: since - 1_000 });
		expect(find()).toBe(ONE);
	});

	test("two fit, so there is no answer, where the newest is the answer without it", () => {
		cursorChat(root, { id: ONE, cwd: work, at: since + 1_000 });
		cursorChat(root, { id: TWO, cwd: work, at: since + 2_000 });
		expect(find()).toBeNull();
		expect(find({ unique: false })).toBe(TWO);
		expect(find({ taken: new Set([TWO]) })).toBe(ONE);
	});
});

/** A Grok Build session as Grok writes one, with the start it records. */
function grokStarted(home: string, cwd: string, id: string, createdAt: number, more: { info?: Record<string, unknown>; created?: unknown } = {}): void {
	const folder = join(home, "sessions", encodeURIComponent(cwd), id);
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, "summary.json"), JSON.stringify({ info: { id, cwd, ...more.info }, created_at: more.created ?? new Date(createdAt).toISOString(), session_summary: "Private", num_messages: 3 }));
}

describe("finding the Grok Build conversation a session is in", () => {
	const since = Date.UTC(2026, 10, 22, 12, 0, 0);
	let work: string;
	beforeEach(() => {
		work = join(root, "work", "feat");
		mkdirSync(work, { recursive: true });
	});
	const find = (extra: Partial<Parameters<typeof findGrokConversation>[0]> = {}) => findGrokConversation({ folder: root, cwd: work, since, taken: new Set(), now: STANDING, ...extra });

	test("the newest conversation of the folder, from the start on", () => {
		grokStarted(root, work, ONE, since + 1_000);
		grokStarted(root, work, TWO, since + 5_000);
		grokStarted(root, work, THREE, since - 1_000);
		expect(find()).toBe(TWO);
	});

	test("one that started before the session did is not taken", () => {
		grokStarted(root, work, ONE, since - 1);
		expect(find()).toBeNull();
		expect(find({ since: since - 10 })).toBe(ONE);
	});

	test("a taken id, another folder, and a summary that names another id or folder are passed over", () => {
		grokStarted(root, work, ONE, since + 9_000);
		grokStarted(root, work, TWO, since + 8_000, { info: { id: THREE } });
		grokStarted(root, work, THREE, since + 7_000, { info: { cwd: "/w/elsewhere" } });
		grokStarted(root, join(root, "work", "other"), "11111111-1111-4111-8111-111111111111", since + 6_000);
		expect(find({ taken: new Set([ONE]) })).toBeNull();
		expect(find()).toBe(ONE);
	});

	test("a summary that is not JSON, has no start, or is no object is skipped", () => {
		const folder = (id: string) => {
			const path = join(root, "sessions", encodeURIComponent(work), id);
			mkdirSync(path, { recursive: true });
			return join(path, "summary.json");
		};
		writeFileSync(folder(THREE), "not json");
		writeFileSync(folder("22222222-2222-4222-8222-222222222222"), "[]");
		grokStarted(root, work, "33333333-3333-4333-8333-333333333333", 0, { created: "yesterday" });
		grokStarted(root, work, "44444444-4444-4444-8444-444444444444", 0, { created: 5 });
		mkdirSync(join(root, "sessions", encodeURIComponent(work), "not-an-id"), { recursive: true });
		grokStarted(root, work, ONE, since + 1_000);
		expect(find()).toBe(ONE);
	});

	test("the folder may be named by a link to it", () => {
		const link = join(root, "link");
		symlinkSync(work, link, "junction");
		grokStarted(root, work, ONE, since + 1_000);
		expect(find({ cwd: link })).toBe(ONE);
	});

	test("with unique, two that fit give null and one gives it", () => {
		grokStarted(root, work, ONE, since + 1_000);
		expect(find({ unique: true })).toBe(ONE);
		grokStarted(root, work, TWO, since + 2_000);
		expect(find({ unique: true })).toBeNull();
		expect(find()).toBe(TWO);
		expect(find({ unique: true, taken: new Set([TWO]) })).toBe(ONE);
	});

	test("no folder, or the budget spent, gives null", () => {
		expect(find({ folder: join(root, "nowhere") })).toBeNull();
		grokStarted(root, work, ONE, since + 1_000);
		expect(find({ budget: 0 })).toBeNull();
	});
});

describe("the Claude Code conversation of a running process", () => {
	const process = { pid: 4321, startTicks: "987654", cwd: "/w/feat" };
	const exact = { pid: 4321, kind: "interactive", procStart: "987654", cwd: "/w/feat", sessionId: ONE, name: "Private" };
	const write = (data: unknown, pid = 4321) => {
		mkdirSync(join(root, "sessions"), { recursive: true });
		writeFileSync(join(root, "sessions", `${pid}.json`), typeof data === "string" ? data : JSON.stringify(data));
	};

	test("the exact file gives its conversation", () => {
		write(exact);
		expect(claudeConversationOfProcess(process, root)).toBe(ONE);
	});

	test("each part that does not match gives nothing", () => {
		const refused = [
			{ ...exact, pid: 4322 }, { ...exact, pid: "4321" }, { ...exact, kind: "print" }, { ...exact, kind: undefined },
			{ ...exact, procStart: "987655" }, { ...exact, procStart: 987654 }, { ...exact, cwd: "/w/other" },
			{ ...exact, sessionId: "--resume" }, { ...exact, sessionId: undefined }, { ...exact, sessionId: `${ONE} ` },
			[], null, "text",
		];
		for (const data of refused) {
			write(data);
			expect(claudeConversationOfProcess(process, root)).toBeNull();
		}
		write("not json");
		expect(claudeConversationOfProcess(process, root)).toBeNull();
	});

	test("a file over 64 KiB is not read", () => {
		write({ ...exact, name: "x".repeat(70 * 1024) });
		expect(claudeConversationOfProcess(process, root)).toBeNull();
		write({ ...exact, name: "x".repeat(40 * 1024) });
		expect(claudeConversationOfProcess(process, root)).toBe(ONE);
	});

	test("no file, no folder, or a process id that is no number gives nothing", () => {
		expect(claudeConversationOfProcess(process, root)).toBeNull();
		write(exact, 1);
		expect(claudeConversationOfProcess({ ...process, pid: 1 }, join(root, "nowhere"))).toBeNull();
		for (const pid of [0, -1, 1.5, Number.NaN]) expect(claudeConversationOfProcess({ ...process, pid }, root)).toBeNull();
	});

	test("after /clear it gives the conversation the process is in, not the one it left (issue 884)", () => {
		// The shape Claude Code 2.1.346 writes: the conversation it left is named again in `formerNames`.
		write({
			...exact, sessionId: TWO, startedAt: 1_797_263_453_133, version: "2.1.346", peerProtocol: 1, entrypoint: "cli", status: "idle",
			sessionSince: 1_797_263_455_995, nameSource: "auto", formerNames: [{ name: "Private", until: 1_797_263_524_196, sessionId: ONE }],
		});
		expect(claudeConversationOfProcess(process, root)).toBe(TWO);
	});

	test("only the process's own file is read, never another's", () => {
		write({ ...exact, pid: 1, sessionId: TWO }, 1);
		expect(claudeConversationOfProcess(process, root)).toBeNull();
	});
});
