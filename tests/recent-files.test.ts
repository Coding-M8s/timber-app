import { describe, expect, test } from "bun:test";
import type { ListedFile } from "../src/shared/worktree-file-list";
import { findFiles, recentFirst } from "../src/mainview/find-files";
import {
	MAX_RECENT_FILES, MAX_RECENT_WORKTREES, readRecentFiles, recentIn, serializeRecentFiles, withRecentFile,
} from "../src/shared/recent-files";

const listed = (...paths: string[]): ListedFile[] => paths.map(path => ({ path, ignored: false }));

describe("the files opened lately", () => {
	test("an opened file goes first, once, in its own worktree", () => {
		let recents = readRecentFiles(null);
		for (const path of ["a.ts", "b.ts", "c.ts", "a.ts"]) recents = withRecentFile(recents, "/w", path);
		recents = withRecentFile(recents, "/other", "z.ts");
		expect(recentIn(recents, "/w")).toEqual(["a.ts", "c.ts", "b.ts"]);
		expect(recentIn(recents, "/other")).toEqual(["z.ts"]);
		// A worktree with none gets the same list every time, so a memo over it is not run again at each render.
		expect(recentIn(recents, "/none")).toEqual([]);
		expect(recentIn(recents, "/none")).toBe(recentIn(recents, "/other-none"));
		expect(recentIn(recents, "/never")).toEqual([]);
	});

	test("a worktree keeps its newest 20 files", () => {
		let recents = readRecentFiles(null);
		for (let index = 0; index < MAX_RECENT_FILES + 5; index++) recents = withRecentFile(recents, "/w", `f${index}.ts`);
		const kept = recentIn(recents, "/w");
		expect(kept).toHaveLength(MAX_RECENT_FILES);
		expect(kept[0]).toBe(`f${MAX_RECENT_FILES + 4}.ts`);
		expect(kept).not.toContain("f0.ts");
	});

	test("20 worktrees are kept, and the one used least lately is dropped", () => {
		let recents = readRecentFiles(null);
		for (let index = 0; index < MAX_RECENT_WORKTREES; index++) recents = withRecentFile(recents, `/w${index}`, "a.ts");
		expect(recents.size).toBe(MAX_RECENT_WORKTREES);
		// Using the first again makes the second the one used least lately.
		recents = withRecentFile(recents, "/w0", "b.ts");
		recents = withRecentFile(recents, "/new", "a.ts");
		expect(recents.size).toBe(MAX_RECENT_WORKTREES);
		expect(recentIn(recents, "/w1")).toEqual([]);
		expect(recentIn(recents, "/w0")).toEqual(["b.ts", "a.ts"]);
		expect(recentIn(recents, "/new")).toEqual(["a.ts"]);
	});

	test("what is saved is read back as it was, and it changes nothing it was made from", () => {
		const before = withRecentFile(withRecentFile(readRecentFiles(null), "/w", "a.ts"), "/v", "b.ts");
		const after = withRecentFile(before, "/w", "c.ts");
		expect(recentIn(before, "/w")).toEqual(["a.ts"]);
		const read = readRecentFiles(serializeRecentFiles(after));
		expect([...read]).toEqual([...after]);
	});

	test("anything missing or malformed is none", () => {
		for (const bad of [null, "", "not json", "{}", "5", "[1]", "[[\"/w\"]]", "[[\"/w\", \"a\"]]", "[[\"/w\", [1]]]", "[[1, [\"a\"]]]", "[[\"/w\", [\"a\"], 3]]"]) {
			expect(readRecentFiles(bad).size).toBe(0);
		}
	});

	test("a saved value too long is cut to the limits, a repeated path counts once, and an empty worktree is not kept", () => {
		const many = Array.from({ length: 30 }, (_, index) => `f${index}`);
		const worktrees = Array.from({ length: 25 }, (_, index) => [`/w${index}`, ["a", "a", ...many]]);
		const read = readRecentFiles(JSON.stringify([...worktrees, ["/empty", []]]));
		expect(read.size).toBe(MAX_RECENT_WORKTREES);
		expect(recentIn(read, "/w24")).toHaveLength(MAX_RECENT_FILES);
		expect(recentIn(read, "/w24").slice(0, 2)).toEqual(["a", "f0"]);
		expect(recentIn(read, "/w0")).toEqual([]);
	});

	test("a worktree path that is an object's own key breaks nothing", () => {
		let recents = withRecentFile(readRecentFiles(null), "__proto__", "a.ts");
		recents = withRecentFile(recents, "constructor", "b.ts");
		expect(recentIn(recents, "__proto__")).toEqual(["a.ts"]);
		expect(recentIn(recents, "constructor")).toEqual(["b.ts"]);
		expect(recentIn(recents, "toString")).toEqual([]);
		const read = readRecentFiles(serializeRecentFiles(recents));
		expect(recentIn(read, "__proto__")).toEqual(["a.ts"]);
		expect(({} as Record<string, unknown>).a).toBeUndefined();
	});
});

describe("recent files first", () => {
	const files = listed("src/app.ts", "src/other.ts", "docs/app-notes.md", "README.md", "lib/application.ts");

	test("recent files that match come first in the order they were opened, then the other matches as findFiles orders them", () => {
		const rows = recentFirst(files, ["lib/application.ts", "README.md", "docs/app-notes.md"], "app", 50);
		const rest = findFiles(files, "app").map(row => row.path).filter(path => !["lib/application.ts", "docs/app-notes.md"].includes(path));
		expect(rows.map(row => row.path)).toEqual(["lib/application.ts", "docs/app-notes.md", ...rest]);
		expect(new Set(rows.map(row => row.path)).size).toBe(rows.length);
	});

	test("a row is findFiles' row, with its highlighted positions", () => {
		const [row] = recentFirst(files, ["src/app.ts"], "app", 50);
		expect(row).toEqual(findFiles(files, "app").find(found => found.path === "src/app.ts")!);
		expect(row!.namePositions.length).toBeGreaterThan(0);
	});

	test("a recent file that is not listed, or does not match, is left out", () => {
		const rows = recentFirst(files, ["gone/deleted.ts", "README.md"], "app", 50);
		expect(rows.map(row => row.path)).not.toContain("gone/deleted.ts");
		expect(rows.map(row => row.path)).not.toContain("README.md");
	});

	test("with nothing typed, the recent files come first and then the listing", () => {
		expect(recentFirst(files, ["README.md", "lib/application.ts", "gone.ts"], "", 50).map(row => row.path)).toEqual(
			["README.md", "lib/application.ts", "src/app.ts", "src/other.ts", "docs/app-notes.md"],
		);
	});

	test("there are at most limit rows, recent ones first, and a repeated recent path is shown once", () => {
		const rows = recentFirst(files, ["lib/application.ts", "lib/application.ts", "src/app.ts"], "app", 2);
		expect(rows.map(row => row.path)).toEqual(["lib/application.ts", "src/app.ts"]);
		expect(recentFirst(files, ["src/app.ts"], "app", 0)).toEqual([]);
	});

	test("a recent file that ranks below the cut of findFiles still comes first", () => {
		const many = [...Array.from({ length: 80 }, (_, index) => `a${index}/needle.ts`), "deep/folder/needle-old.ts"];
		const rows = recentFirst(listed(...many), ["deep/folder/needle-old.ts"], "needle", 5);
		expect(rows[0]!.path).toBe("deep/folder/needle-old.ts");
		expect(rows).toHaveLength(5);
	});
});

describe("finding among 20,000 files", () => {
	const paths = Array.from({ length: 20_000 }, (_, index) => `packages/p${index % 97}/src/module${index % 311}/file${index}.ts`);
	const files = listed(...paths);

	test("the recent files come first among 20,000, and nothing typed lists them first", () => {
		const recent = [paths[19_999]!, paths[10_000]!, paths[3]!, "gone/file.ts"];
		const one = findFiles(files, "file1999", 50);
		const two = recentFirst(files, recent, "file1999", 50);
		const nothing = recentFirst(files, recent, "", 50);
		// "file1999" matches letters in order, so more than the ten files of that number are found, fewer than the limit here.
		expect(one.length).toBeGreaterThan(10);
		expect(one.length).toBeLessThanOrEqual(50);
		expect(two).toHaveLength(one.length);
		expect(two[0]!.path).toBe(paths[19_999]!);
		expect(nothing.map(row => row.path).slice(0, 3)).toEqual([paths[19_999]!, paths[10_000]!, paths[3]!]);
		expect(nothing).toHaveLength(50);
	});
});
