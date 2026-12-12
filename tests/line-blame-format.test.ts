import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { lineBefore } from "../src/mainview/engine/mock-line-blame";
import { shownTextForGit } from "../src/mainview/file-view-format";
import { describeAge, describeLineCommit } from "../src/mainview/line-blame-format";
import { createAppStore } from "../src/mainview/store/store";
import type { Engine } from "../src/shared/engine";
import type { WorktreeFileResult } from "../src/shared/worktree-files";
import { fileIdOf } from "./support/doc-tabs";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const HASH = "1cfe712a9b3c4d5e6f708192a3b4c5d6e7f80912";
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

describe("the words for who last changed a line", () => {
	test("says the age in the largest unit that fits", () => {
		const ages = [0, 1 / 24, 1, 6, 7, 22, 29, 30, 59, 364, 365, 800].map(days => describeAge(NOW - days * DAY, NOW));
		expect(ages).toEqual(["just now", "1 hour ago", "1 day ago", "6 days ago", "1 week ago", "3 weeks ago", "4 weeks ago", "1 month ago", "1 month ago", "12 months ago", "1 year ago", "2 years ago"]);
		// A clock ahead of this one.
		expect(describeAge(NOW + 3 * DAY, NOW)).toBe("just now");
	});

	test("shows author, age, subject, and seven characters of the hash, with everything in the tooltip", () => {
		const look = describeLineCommit({ hash: HASH, author: "Rafal", at: NOW - 22 * DAY, subject: "List worktrees from timber ls --json" }, NOW);
		expect(`${look.summary} ${look.hash}`).toBe("Rafal, 3 weeks ago: List worktrees from timber ls --json (1cfe712)");
		const [hash, author, date, subject] = look.tooltip.split("\n");
		expect([hash, author, subject]).toEqual([HASH, "Rafal", "List worktrees from timber ls --json"]);
		expect(date).toContain("2026");
	});

	test("a commit with no author name, no message, or a broken date still reads", () => {
		const look = describeLineCommit({ hash: HASH, author: "", at: 1e300, subject: "" }, NOW);
		expect(look.summary).toBe("Unknown author, just now: (no message)");
		expect(look.tooltip).toContain("Unknown date");
	});
});

describe("the text Git is asked about", () => {
	const view = (text: string): { result: WorktreeFileResult } => ({ result: { outcome: "read", path: "a.txt", content: { kind: "text", text, lines: 2 } } });

	test("keeps the file's own line endings, and a file that mixes them as it is", () => {
		expect(shownTextForGit(view("a\r\nb\r\n"), "new\na\nb\n")).toBe("new\r\na\r\nb\r\n");
		expect(shownTextForGit(view("a\nb\n"), "a\nb\nc\n")).toBe("a\nb\nc\n");
		expect(shownTextForGit(view("a\r\nb\n"), "a\nb\n")).toBe("a\r\nb\n");
		expect(shownTextForGit({ result: null }, "a\n")).toBeNull();
	});
});

describe("asking through the store, over the mock engine", () => {
	const settle = () => Bun.sleep(0);
	async function opened(path: string, engine: Engine = createMockEngine()) {
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, path);
		await settle();
		return { store, id: fileIdOf(store.getState(), FEATURE.id) };
	}

	test("a line keeps its commit below new lines, and a new line has none", async () => {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, "a.txt", "one\r\ntwo\r\n");
		const { store, id } = await opened("a.txt", engine);
		const first = await store.blameLine(id, "one\ntwo\n", 1);
		expect(first).toMatchObject({ outcome: "committed", commit: { author: "Rafal" } });
		expect(await store.blameLine(id, "new\none\ntwo\n", 2)).toMatchObject({ outcome: "committed", commit: { author: "Rafal" } });
		expect(await store.blameLine(id, "new\none\ntwo\n", 1)).toEqual({ outcome: "uncommitted" });
		expect(engine.lineBlames().at(-1)).toMatchObject({ worktree: FEATURE.path, path: "a.txt", text: "new\r\none\r\ntwo\r\n", line: 1 });
	});

	test("is unknown for a file outside the worktree, unasked, and when the engine does not answer", async () => {
		const engine = createMockEngine();
		const outside = await opened("/tmp/timber-notes/run.log", engine);
		expect((await outside.store.blameLine(outside.id, "started\n", 1)).outcome).toBe("unknown");
		expect(engine.lineBlames()).toEqual([]);
		const failing: Engine = { ...createMockEngine(), blameLine: () => Promise.reject(new Error("gone")) };
		const inside = await opened("report.txt", failing);
		expect((await inside.store.blameLine(inside.id, "line 1: checked\n", 1)).outcome).toBe("unknown");
		expect((await inside.store.blameLine("no such tab", "x", 1)).outcome).toBe("unknown");
	});

	test("finds the line an edited text's line was", () => {
		const before = ["a", "b", "c"];
		expect([1, 2, 3, 4].map(line => lineBefore(before, ["a", "x", "b", "c"], line))).toEqual([1, null, 2, 3]);
		expect([1, 2].map(line => lineBefore(before, ["a", "c"], line))).toEqual([1, 3]);
	});
});
