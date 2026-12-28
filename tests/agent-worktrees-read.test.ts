import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeConfigFolder } from "../src/bun/agent-conversations";
import { createAgentWorktreeParents, createAgentWorktreeReader, firstCwd, firstRecord, projectFolderName } from "../src/bun/agent-worktrees";
import type { Repository, Worktree } from "../src/shared/model";

/**
 * Reading which session made an agent worktree from Claude Code's
 * transcripts, against real temporary folders laid out as Claude Code
 * writes them (issue 503).
 */

const SESSION = "0166c5d4-2b09-4b87-8b25-8a0b71ad2347";
const OTHER_SESSION = "27519b23-c72f-4b6e-af17-b2f7835bf987";

let root: string;
let config: string;
beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-agent-worktrees-")));
	config = join(root, "claude");
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

const primary = () => join(root, "app");
const parentWorktree = () => join(root, "app-worktrees", "GH-503-nest");
const agentWorktree = (id: string) => join(primary(), ".claude", "worktrees", `agent-${id}`);

/** The records Claude Code starts a session's transcript with, before the first one with a `cwd`. */
const sessionStart = (session: string) => [
	{ type: "last-prompt", leafUuid: "c1ca0c4a-e908-4049-af4f-0966cb4b2745", sessionId: session },
	{ type: "mode", mode: "normal", sessionId: session },
	{ type: "permission-mode", permissionMode: "auto", sessionId: session },
];

const lines = (records: readonly unknown[]) => records.map(record => typeof record === "string" ? record : JSON.stringify(record)).join("\n") + "\n";

/** A parent session's transcript, in the folder Claude Code names after the folder it ran in. */
function parentTranscript(cwd: string, session = SESSION, records: readonly unknown[] = [...sessionStart(session), { type: "user", cwd, sessionId: session, message: { content: "hello" } }]): string {
	const folder = join(config, "projects", projectFolderName(cwd));
	mkdirSync(folder, { recursive: true });
	const file = join(folder, `${session}.jsonl`);
	writeFileSync(file, lines(records));
	return file;
}

/** A subagent's transcript under its parent session, whose records carry the subagent's worktree as `cwd`. */
function subagentTranscript(parentCwd: string, id: string, cwd: string, session = SESSION, before: readonly unknown[] = [], sidechain: boolean | null = true): string {
	const folder = join(config, "projects", projectFolderName(parentCwd), session, "subagents");
	mkdirSync(folder, { recursive: true });
	const file = join(folder, `agent-${id}.jsonl`);
	const marks = sidechain === null ? {} : { isSidechain: sidechain };
	// The first record carries the whole prompt, several kilobytes.
	writeFileSync(file, lines([...before, { parentUuid: null, ...marks, agentId: id, type: "user", cwd, sessionId: session, message: { content: "p".repeat(5000) } }, { ...marks, agentId: id, type: "attachment", cwd, sessionId: session }]));
	return file;
}

/** Every file under a folder with its size, time, and contents, to show a read changed nothing. */
function snapshot(folder: string): string {
	const out: string[] = [];
	const walk = (path: string) => {
		for (const name of readdirSync(path).sort()) {
			const full = join(path, name);
			const stats = statSync(full);
			if (stats.isDirectory()) walk(full);
			else out.push(`${full} ${stats.size} ${stats.mtimeMs} ${readFileSync(full, "utf8")}`);
		}
	};
	walk(folder);
	return out.join("\n");
}

describe("firstCwd", () => {
	test("is the cwd of the first record that has one, past the records before it", () => {
		const file = parentTranscript(parentWorktree());
		expect(firstCwd(file)).toBe(parentWorktree());
	});

	test("passes over a malformed line, and a record whose cwd is not text", () => {
		const file = parentTranscript(parentWorktree(), SESSION, ["{not json", { type: "user", cwd: 42 }, ["an", "array"], { type: "user", cwd: "/the/first" }, { type: "user", cwd: "/the/second" }]);
		expect(firstCwd(file)).toBe("/the/first");
	});

	test("reads only the start of a file: a cwd past the limit, or on a line cut by it, is not found", () => {
		const file = parentTranscript(parentWorktree(), SESSION, [{ type: "filler", text: "x".repeat(2000) }, { type: "user", cwd: "/past/the/limit" }]);
		expect(firstCwd(file, 1000)).toBeNull();
		expect(firstCwd(file, 2020)).toBeNull();
		expect(firstCwd(file)).toBe("/past/the/limit");
	});

	test("a record across the pieces read is found whole, and reading stops at it", () => {
		const file = parentTranscript(parentWorktree(), SESSION, [{ type: "filler", text: "x".repeat(100_000) }, { type: "user", cwd: "/after/a/long/line", isSidechain: true }]);
		expect(firstRecord(file)).toEqual({ cwd: "/after/a/long/line", sidechain: true });
	});

	test("a file of one line with no line break at its end is read whole", () => {
		const file = join(root, "one.jsonl");
		writeFileSync(file, JSON.stringify({ cwd: "/only" }));
		expect(firstCwd(file)).toBe("/only");
	});

	test("is null for a missing file, an empty one, and one with no cwd", () => {
		expect(firstCwd(join(root, "missing.jsonl"))).toBeNull();
		writeFileSync(join(root, "empty.jsonl"), "");
		expect(firstCwd(join(root, "empty.jsonl"))).toBeNull();
		expect(firstCwd(parentTranscript(parentWorktree(), SESSION, sessionStart(SESSION)))).toBeNull();
	});
});

describe("the parents of agent worktrees", () => {
	const reader = () => createAgentWorktreeReader({ configFolder: () => config });
	const listed = () => [primary(), parentWorktree(), agentWorktree("a1"), agentWorktree("b2")];

	test("an agent worktree's parent is the cwd of its session's transcript, not the folder the transcripts are in", () => {
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		subagentTranscript(parentWorktree(), "b2", agentWorktree("b2"));
		expect(reader().parents(listed())).toEqual({ [agentWorktree("a1")]: parentWorktree(), [agentWorktree("b2")]: parentWorktree() });
	});

	test("the parent is what the transcript says even when the folder's name would decode to another path", () => {
		// "app-worktrees/GH-503-nest" and "app/worktrees/GH/503/nest" share a folder name: only the transcript tells them apart.
		const lookalike = join(root, "app", "worktrees", "GH", "503", "nest");
		expect(projectFolderName(lookalike)).toBe(projectFolderName(parentWorktree()));
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		expect(reader().parents([...listed(), lookalike])).toEqual({ [agentWorktree("a1")]: parentWorktree() });
	});

	test("a subagent whose parent transcript is missing, or names no cwd, gives no parent", () => {
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		expect(reader().parents(listed())).toEqual({});
		parentTranscript(parentWorktree(), SESSION, sessionStart(SESSION));
		expect(reader().parents(listed())).toEqual({});
	});

	test("a subagent transcript that is malformed before its cwd still names its worktree; one with no cwd names nothing", () => {
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"), SESSION, ["{\"broken\":", { type: "summary" }]);
		const empty = join(config, "projects", projectFolderName(parentWorktree()), SESSION, "subagents", "agent-b2.jsonl");
		writeFileSync(empty, "not json at all\n");
		expect(reader().parents(listed())).toEqual({ [agentWorktree("a1")]: parentWorktree() });
	});

	test("only listed worktrees are answered: a subagent of another folder, or one that ran in its session's own worktree, gives nothing", () => {
		parentTranscript(parentWorktree());
		// A subagent without a worktree of its own runs in the session's folder.
		subagentTranscript(parentWorktree(), "c3", parentWorktree());
		subagentTranscript(parentWorktree(), "d4", join(root, "elsewhere"));
		expect(reader().parents(listed())).toEqual({});
	});

	test("a session that ran in a folder inside a worktree has that worktree as its parent", () => {
		const inside = join(parentWorktree(), "src", "bun");
		parentTranscript(inside);
		subagentTranscript(inside, "a1", agentWorktree("a1"));
		expect(reader().parents(listed())).toEqual({ [agentWorktree("a1")]: parentWorktree() });
	});

	test("a record not marked as a subagent's names no worktree", () => {
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"), SESSION, [], null);
		subagentTranscript(parentWorktree(), "b2", agentWorktree("b2"), SESSION, [], false);
		expect(reader().parents(listed())).toEqual({});
	});

	test("when two sessions name the same worktree, the newer subagent transcript wins", () => {
		parentTranscript(parentWorktree());
		const older = subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		parentTranscript(primary(), OTHER_SESSION);
		const newer = subagentTranscript(primary(), "a1", agentWorktree("a1"), OTHER_SESSION);
		utimesSync(older, new Date(1_000_000), new Date(1_000_000));
		utimesSync(newer, new Date(2_000_000), new Date(2_000_000));
		expect(reader().parents(listed())).toEqual({ [agentWorktree("a1")]: primary() });
		utimesSync(older, new Date(3_000_000), new Date(3_000_000));
		expect(reader().parents(listed())).toEqual({ [agentWorktree("a1")]: parentWorktree() });
	});

	test("a worktree listed through a link is matched with the link followed, and answered by the path as listed", () => {
		mkdirSync(parentWorktree(), { recursive: true });
		const link = join(root, "link-to-worktrees");
		symlinkSync(join(root, "app-worktrees"), link, "junction");
		const throughLink = join(link, "GH-503-nest");
		// Claude Code names the real folder.
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		expect(reader().parents([primary(), throughLink, agentWorktree("a1")])).toEqual({ [agentWorktree("a1")]: throughLink });
	});

	test("only folders of listed worktrees are looked in", () => {
		const unlisted = join(root, "unlisted");
		parentTranscript(unlisted);
		subagentTranscript(unlisted, "a1", agentWorktree("a1"));
		expect(reader().parents(listed())).toEqual({});
		expect(reader().parents([...listed(), unlisted])).toEqual({ [agentWorktree("a1")]: unlisted });
	});

	test("sessions of the same folder each name their own parent", () => {
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		// A second session in the primary checkout.
		parentTranscript(primary(), OTHER_SESSION);
		subagentTranscript(primary(), "b2", agentWorktree("b2"), OTHER_SESSION);
		expect(reader().parents(listed())).toEqual({ [agentWorktree("a1")]: parentWorktree(), [agentWorktree("b2")]: primary() });
	});

	test("no worktrees, or no configuration folder, give nothing and no error", () => {
		expect(reader().parents([])).toEqual({});
		expect(reader().parents(listed())).toEqual({});
	});

	test("a transcript is read again only when its size or modification time changed", () => {
		const parent = parentTranscript(parentWorktree());
		const child = subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		const reads: string[] = [];
		const counting = createAgentWorktreeReader({ configFolder: () => config, read: path => (reads.push(path), firstRecord(path)) });
		expect(counting.parents(listed())).toEqual({ [agentWorktree("a1")]: parentWorktree() });
		expect(reads.sort()).toEqual([child, parent].sort());
		reads.length = 0;
		expect(counting.parents(listed())).toEqual({ [agentWorktree("a1")]: parentWorktree() });
		expect(reads).toEqual([]);
		// The session moved on to the primary checkout's transcript: its first record now names another folder.
		writeFileSync(parent, lines([{ type: "user", cwd: primary() }]));
		const later = new Date(Date.now() + 5_000);
		utimesSync(parent, later, later);
		expect(counting.parents(listed())).toEqual({ [agentWorktree("a1")]: primary() });
		expect(reads).toEqual([parent]);
	});

	test("reading changes nothing in Claude Code's folder", () => {
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		const before = snapshot(config);
		reader().parents(listed());
		expect(snapshot(config)).toBe(before);
	});

	test("CLAUDE_CONFIG_DIR chooses the folder, as for Resume", () => {
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		const environment: Record<string, string | undefined> = { CLAUDE_CONFIG_DIR: config };
		const configured = createAgentWorktreeReader({ configFolder: () => claudeConfigFolder(environment, join(root, "home")) });
		expect(configured.parents(listed())).toEqual({ [agentWorktree("a1")]: parentWorktree() });
		delete environment.CLAUDE_CONFIG_DIR;
		expect(configured.parents(listed())).toEqual({});
	});
});

describe("the engine's agentWorktreeParents in the main process", () => {
	const listing = (overrides: Partial<Repository> = {}): Repository => ({
		path: primary(), name: "app", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [primary(), parentWorktree(), agentWorktree("a1")].map(path => ({ path }) as Worktree),
		...overrides,
	});
	const answered = (recent: () => Promise<Repository | null>, isListed = true) => {
		const asked: (readonly string[])[] = [];
		const parents = createAgentWorktreeParents({ isListed: async () => isListed, recent, reader: { parents: worktrees => (asked.push(worktrees), { [agentWorktree("a1")]: parentWorktree() }) } });
		return { parents, asked };
	};

	test("reads the transcripts for the worktrees of the repository's latest listing", async () => {
		const { parents, asked } = answered(async () => listing());
		expect(await parents(primary())).toEqual({ [agentWorktree("a1")]: parentWorktree() });
		expect(asked).toEqual([[primary(), parentWorktree(), agentWorktree("a1")]]);
	});

	test("names nothing, and reads nothing, for a repository not in the list, one whose listing failed, or one that is gone", async () => {
		for (const { recent, isListed } of [
			{ recent: async () => listing(), isListed: false },
			{ recent: async () => listing({ failure: "Timber could not list the worktrees" }), isListed: true },
			{ recent: async () => listing({ available: false }), isListed: true },
			{ recent: async () => null, isListed: true },
		]) {
			const { parents, asked } = answered(recent, isListed);
			expect(await parents(primary())).toEqual({});
			expect(asked).toEqual([]);
		}
	});

	test("never fails: a listing that throws names nothing", async () => {
		const { parents } = answered(async () => {
			throw new Error("timber ls did not answer");
		});
		expect(await parents(primary())).toEqual({});
	});
});

describe("the reader's memory of transcripts", () => {
	test("a transcript that is gone is read again if it comes back, even with the same size and time", () => {
		parentTranscript(parentWorktree());
		const child = subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		const reads: string[] = [];
		const counting = createAgentWorktreeReader({ configFolder: () => config, read: path => (reads.push(path), firstRecord(path)) });
		const listedNow = [primary(), parentWorktree(), agentWorktree("a1")];
		counting.parents(listedNow);
		const kept = readFileSync(child, "utf8");
		const { mtime } = statSync(child);
		rmSync(child);
		expect(counting.parents(listedNow)).toEqual({});
		writeFileSync(child, kept);
		utimesSync(child, mtime, mtime);
		reads.length = 0;
		expect(counting.parents(listedNow)).toEqual({ [agentWorktree("a1")]: parentWorktree() });
		// The parent transcript was still there, so it was kept.
		expect(reads).toEqual([child]);
	});

	test("two repositories whose folder names start the same do not make each other read unchanged transcripts again", () => {
		// Claude Code's folder for `<root>/app` starts every folder name of `<root>/app-worktrees/...`.
		parentTranscript(parentWorktree());
		subagentTranscript(parentWorktree(), "a1", agentWorktree("a1"));
		const reads: string[] = [];
		const counting = createAgentWorktreeReader({ configFolder: () => config, read: path => (reads.push(path), firstRecord(path)) });
		const appWithAgents = [parentWorktree(), agentWorktree("a1")];
		const other = [join(root, "app")];
		expect(counting.parents(appWithAgents)).toEqual({ [agentWorktree("a1")]: parentWorktree() });
		counting.parents(other);
		counting.parents(appWithAgents);
		counting.parents(other);
		reads.length = 0;
		expect(counting.parents(appWithAgents)).toEqual({ [agentWorktree("a1")]: parentWorktree() });
		expect(counting.parents(other)).toEqual({});
		expect(reads).toEqual([]);
	});
});
