import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	claudeConfigFolder, claudeConversationExists, codexConversationExists, codexHomeFolder, conversationExists, conversationFinders, conversationFolder,
	cursorConversationExists, findCodexConversation, findCursorConversation, findOpenCodeConversation, grokConversationExists, opencodeConversationExists,
} from "../src/bun/agent-conversations";
import { agentById } from "../src/shared/agent-registry";
import { isUuid } from "../src/shared/saved-sessions";

const ONE = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
const TWO = "01a17995-a303-7160-8d6d-d7587e0d5d50";
const THREE = "01a17995-a303-7160-8d6d-d7587e0d5d51";

let root: string;
beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-conversations-")));
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

const pad = (value: number) => String(value).padStart(2, "0");

/** A Codex session file as Codex writes it: a first line of session_meta with a long `base_instructions`, then more lines. */
function rollout(home: string, options: { id: string; cwd: string; at: number; source?: unknown; parent?: string | null; filler?: number; dayOf?: number }): string {
	const at = new Date(options.at);
	const day = new Date(options.dayOf ?? options.at);
	const folder = join(home, "sessions", String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate()));
	mkdirSync(folder, { recursive: true });
	const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}-${pad(at.getMinutes())}-${pad(at.getSeconds())}`;
	const file = join(folder, `rollout-${stamp}-${options.id}.jsonl`);
	const payload = {
		id: options.id, timestamp: at.toISOString(), cwd: options.cwd, source: options.source ?? "cli",
		...(options.parent === undefined ? {} : { parent_thread_id: options.parent }),
		base_instructions: { text: "x".repeat(options.filler ?? 20_000) },
	};
	writeFileSync(file, `${JSON.stringify({ timestamp: at.toISOString(), type: "session_meta", payload })}\n{"type":"event_msg"}\n`);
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

	test("OpenCode's is the data folder of OpenCode: a full XDG_DATA_HOME, else ~/.local/share/opencode, and no variable of its own", () => {
		const opencode = agentById("opencode").resume!.conversations;
		expect(opencode.folderVariable).toBeNull();
		expect(conversationFolder(opencode, { XDG_DATA_HOME: "/xdg" }, "/home/a")).toBe(join("/xdg", "opencode"));
		expect(conversationFolder(opencode, { XDG_DATA_HOME: "relative" }, "/home/a")).toBe(join("/home/a", ".local/share/opencode"));
		expect(conversationFolder(opencode, { XDG_DATA_HOME: " " }, "/home/a")).toBe(join("/home/a", ".local/share/opencode"));
		// XDG_CONFIG_HOME is for configuration, not data.
		expect(conversationFolder(opencode, { XDG_CONFIG_HOME: "/cfg" }, "/home/a")).toBe(join("/home/a", ".local/share/opencode"));
		expect(conversationFolder(opencode, {}, "/home/a")).toBe(join("/home/a", ".local/share/opencode"));
	});

	test("every layout has its check, and the agents found at quit have their search", () => {
		expect(Object.keys(conversationExists).sort()).toEqual(["claude-projects", "codex-sessions", "cursor-chats", "grok-sessions", "opencode-sessions"]);
		expect(Object.keys(conversationFinders).sort()).toEqual(["codex-sessions", "cursor-chats", "opencode-sessions"]);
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
	const find = (extra: Partial<Parameters<typeof findCursorConversation>[0]> = {}) => findCursorConversation({ folder: root, cwd: work, since, taken: new Set(), ...extra });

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
		symlinkSync(join(root, "work"), link);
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
	const find = (extra: Partial<Parameters<typeof findCodexConversation>[0]> = {}) => findCodexConversation({ folder: root, cwd: "/w/feat", since, taken: new Set(), ...extra });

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

const SES_ONE = "ses_dd5046e40ffe49qTfvkIcYRRNk";
const SES_TWO = "ses_dd5046e40ffe49qTfvkIcYRRNl";
const SES_THREE = "ses_dd5046e40ffe49qTfvkIcYRRNm";

interface OpenCodeRow {
	id: string;
	directory: string;
	created: number;
	parent?: string | null;
	archived?: number | null;
}

/** A database as OpenCode writes it, with the columns the app reads and a title it must never read. */
function openCodeDatabase(folder: string, rows: OpenCodeRow[], options: { wal?: boolean; schema?: string } = {}): Database {
	mkdirSync(folder, { recursive: true });
	const db = new Database(join(folder, "opencode.db"));
	if (options.wal !== false) {
		db.run("PRAGMA journal_mode = WAL");
		db.run("PRAGMA wal_autocheckpoint = 0");
	}
	db.run(options.schema ?? "CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT NOT NULL, time_created INTEGER NOT NULL, time_archived INTEGER, title TEXT)");
	if (options.schema === undefined) {
		const insert = db.prepare("INSERT INTO session (id, parent_id, directory, time_created, time_archived, title) VALUES (?, ?, ?, ?, ?, 'a secret title')");
		for (const row of rows) insert.run(row.id, row.parent ?? null, row.directory, row.created, row.archived ?? null);
	}
	return db;
}

/** Every file in a folder, by name, with its bytes. */
function snapshot(folder: string): Record<string, string> {
	return Object.fromEntries(readdirSync(folder).sort().map(name => [name, readFileSync(join(folder, name)).toString("hex")]));
}

describe("whether an OpenCode session is there", () => {
	const folder = () => join(root, "opencode");
	const rows: OpenCodeRow[] = [
		{ id: SES_ONE, directory: "/work", created: 1_000 },
		{ id: SES_TWO, directory: "/work", created: 2_000, archived: 3_000 },
	];

	test("found in a database that is closed, and not found when it is not there or is archived", () => {
		openCodeDatabase(folder(), rows, { wal: false }).close();
		expect(existsSync(join(folder(), "opencode.db-wal"))).toBe(false);
		const before = snapshot(folder());
		expect(opencodeConversationExists(SES_ONE, folder())).toBe(true);
		expect(opencodeConversationExists(SES_TWO, folder())).toBe(false);
		expect(opencodeConversationExists(SES_THREE, folder())).toBe(false);
		expect(snapshot(folder())).toEqual(before);
	});

	test("an id of another form is never looked for, a UUID included", () => {
		openCodeDatabase(folder(), [...rows, { id: ONE, directory: "/work", created: 1_000 }], { wal: false }).close();
		for (const id of [ONE, "ses_short", `${SES_ONE}x`, "ses_dd5046e40ffe49qTfvkIcYRRN'", "' OR 1=1 --", "--session", ""]) expect(opencodeConversationExists(id, folder())).toBe(false);
	});

	test("a database a live OpenCode holds open is read, and only its -shm may change", () => {
		const writer = openCodeDatabase(folder(), rows);
		try {
			expect(existsSync(join(folder(), "opencode.db-wal"))).toBe(true);
			const before = snapshot(folder());
			expect(opencodeConversationExists(SES_ONE, folder())).toBe(true);
			expect(opencodeConversationExists(SES_THREE, folder())).toBe(false);
			const after = snapshot(folder());
			expect(Object.keys(after)).toEqual(Object.keys(before));
			expect(after["opencode.db"]).toBe(before["opencode.db"]);
			expect(after["opencode.db-wal"]).toBe(before["opencode.db-wal"]);
		} finally {
			writer.close();
		}
	});

	test("the files left by a crash are read and nothing changes, not even the -shm", () => {
		const writer = openCodeDatabase(folder(), rows);
		const crashed = join(root, "crashed");
		mkdirSync(crashed);
		try {
			for (const name of ["opencode.db", "opencode.db-wal", "opencode.db-shm"]) copyFileSync(join(folder(), name), join(crashed, name));
		} finally {
			writer.close();
		}
		const before = snapshot(crashed);
		expect(opencodeConversationExists(SES_ONE, crashed)).toBe(true);
		expect(snapshot(crashed)).toEqual(before);
	});

	test("a -wal without a -shm, a missing, a corrupt, or another database gives false and creates nothing", () => {
		const writer = openCodeDatabase(folder(), rows);
		const lonely = join(root, "lonely");
		mkdirSync(lonely);
		try {
			for (const name of ["opencode.db", "opencode.db-wal"]) copyFileSync(join(folder(), name), join(lonely, name));
		} finally {
			writer.close();
		}
		const corrupt = join(root, "corrupt");
		mkdirSync(corrupt);
		writeFileSync(join(corrupt, "opencode.db"), Buffer.from("this is not a database at all, ".repeat(200)));
		const other = join(root, "other");
		openCodeDatabase(other, [], { wal: false, schema: "CREATE TABLE message (id TEXT)" }).close();
		const missingColumn = join(root, "missing-column");
		openCodeDatabase(missingColumn, [], { wal: false, schema: "CREATE TABLE session (id TEXT, directory TEXT)" }).close();
		for (const place of [lonely, corrupt, other, missingColumn, join(root, "nowhere")]) {
			const before = existsSync(place) ? snapshot(place) : null;
			expect(opencodeConversationExists(SES_ONE, place)).toBe(false);
			if (before !== null) expect(snapshot(place)).toEqual(before);
			else expect(existsSync(place)).toBe(false);
		}
	});
});

describe("finding the OpenCode session a session is in", () => {
	const since = 100_000;
	let work: string;
	let data: string;
	beforeEach(() => {
		work = join(root, "work", "feat");
		data = join(root, "data");
		mkdirSync(work, { recursive: true });
	});
	const find = (extra: Partial<Parameters<typeof findOpenCodeConversation>[0]> = {}) => findOpenCodeConversation({ folder: data, cwd: work, since, taken: new Set(), ...extra });
	const make = (rows: OpenCodeRow[], options: { wal?: boolean } = { wal: false }) => openCodeDatabase(data, rows, options).close();

	test("the newest session of the folder, from the start on", () => {
		make([{ id: SES_ONE, directory: work, created: since + 1_000 }, { id: SES_TWO, directory: work, created: since + 2_000 }]);
		expect(find()).toBe(SES_TWO);
	});

	test("a subagent's, an archived, another folder's, an older, a taken, and a malformed id are passed over", () => {
		make([
			{ id: SES_ONE, directory: work, created: since + 1_000 },
			{ id: SES_TWO, directory: work, created: since + 2_000, parent: SES_ONE },
			{ id: SES_THREE, directory: work, created: since + 3_000, archived: since + 4_000 },
			{ id: "ses_dd5046e40ffe49qTfvkIcYRRNn", directory: join(root, "elsewhere"), created: since + 5_000 },
			{ id: "ses_dd5046e40ffe49qTfvkIcYRRNo", directory: work, created: since - 1 },
			{ id: "not-an-id", directory: work, created: since + 6_000 },
			{ id: ONE, directory: work, created: since + 7_000 },
		]);
		expect(find()).toBe(SES_ONE);
		expect(find({ taken: new Set([SES_ONE]) })).toBeNull();
		expect(find({ since: since + 1_001 })).toBeNull();
	});

	test("a session in a folder reached through a link finds the one filed under the real folder, and the other way round", () => {
		const link = join(root, "link");
		symlinkSync(join(root, "work"), link);
		make([{ id: SES_ONE, directory: work, created: since + 1_000 }]);
		expect(find({ cwd: join(link, "feat") })).toBe(SES_ONE);
		const filed = join(link, "feat");
		rmSync(data, { recursive: true });
		make([{ id: SES_TWO, directory: filed, created: since + 1_000 }]);
		expect(find({ cwd: filed })).toBe(SES_TWO);
	});

	test("a search that is already out of time opens nothing", () => {
		make([{ id: SES_ONE, directory: work, created: since + 1_000 }]);
		let clock = 0;
		expect(find({ budget: 0, now: () => (clock += 10) })).toBeNull();
		expect(find({ budget: 1_000 })).toBe(SES_ONE);
	});

	test("a live database, and the files a crash left, are read and nothing changes", () => {
		const writer = openCodeDatabase(data, [{ id: SES_ONE, directory: work, created: since + 1_000 }]);
		const crashed = join(root, "crashed");
		mkdirSync(crashed);
		try {
			const before = snapshot(data);
			expect(find()).toBe(SES_ONE);
			const after = snapshot(data);
			expect(Object.keys(after)).toEqual(Object.keys(before));
			expect(after["opencode.db"]).toBe(before["opencode.db"]);
			expect(after["opencode.db-wal"]).toBe(before["opencode.db-wal"]);
			for (const name of ["opencode.db", "opencode.db-wal", "opencode.db-shm"]) copyFileSync(join(data, name), join(crashed, name));
		} finally {
			writer.close();
		}
		const left = snapshot(crashed);
		expect(find({ folder: crashed })).toBe(SES_ONE);
		expect(snapshot(crashed)).toEqual(left);
	});

	test("a missing, corrupt, or other database finds nothing and does not throw", () => {
		expect(find()).toBeNull();
		mkdirSync(data, { recursive: true });
		writeFileSync(join(data, "opencode.db"), Buffer.from("garbage ".repeat(500)));
		const before = snapshot(data);
		expect(find()).toBeNull();
		expect(snapshot(data)).toEqual(before);
		rmSync(data, { recursive: true });
		openCodeDatabase(data, [], { wal: false, schema: "CREATE TABLE message (id TEXT)" }).close();
		expect(find()).toBeNull();
		rmSync(data, { recursive: true });
		openCodeDatabase(data, [], { wal: false, schema: "CREATE TABLE session (id TEXT, directory TEXT)" }).close();
		expect(find()).toBeNull();
	});

	test("a directory with quotes or SQL in it is only a value", () => {
		make([{ id: SES_ONE, directory: work, created: since + 1_000 }]);
		expect(find({ cwd: "/x' OR '1'='1" })).toBeNull();
	});
});

describe("a UUID test that keeps OpenCode's ids out of the other stores", () => {
	test("only a UUID passes", () => {
		expect(isUuid(ONE)).toBe(true);
		for (const value of [SES_ONE, "", 7, null]) expect(isUuid(value)).toBe(false);
	});

	test("the UUID stores never look for an OpenCode id, even when a file of that name is there", () => {
		const projects = join(root, "projects", "p");
		mkdirSync(projects, { recursive: true });
		writeFileSync(join(projects, `${SES_ONE}.jsonl`), "");
		expect(claudeConversationExists(SES_ONE, root)).toBe(false);
		expect(cursorConversationExists(SES_ONE, root)).toBe(false);
		expect(grokConversationExists(SES_ONE, root)).toBe(false);
		expect(codexConversationExists(SES_ONE, root)).toBe(false);
	});
});
