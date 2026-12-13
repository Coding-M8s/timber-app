import { describe, expect, test } from "bun:test";
import type { DiffHunk, DiffLine } from "../src/shared/file-changes";
import { COLOR_BLOCK_LINES, COLOR_PIECE_LINES, blockCount, blockOf, colorInTasks } from "../src/phone/diff-coloring";
import { compareView, comparedLine, emptyChangesText } from "../src/phone/changes-compare";
import type { BaseComparison, FileChangesResult } from "../src/shared/file-changes";
import type { Read } from "../src/phone/use-read";

const hunkOf = (count: number): DiffHunk => ({ header: "@@", lines: Array.from({ length: count }, (_, at): DiffLine => ({ kind: "added", text: `l${at}`, oldLine: null, newLine: at + 1 })) });

describe("coloring a diff in tasks", () => {
	test("colors a hunk in pieces, one task each, and puts one block of rows on at each step", async () => {
		const hunks = [hunkOf(900), hunkOf(10)];
		const steps: string[] = [];
		await colorInTasks({
			hunks,
			color: lines => { steps.push(`color ${lines.length}`); return lines.map(() => []); },
			put: (index, colors) => steps.push(`put ${index} ${colors.blocks.length}`),
			alive: () => true,
			pause: async () => void steps.push("pause"),
		});
		expect(steps).toEqual([
			"pause", "color 400", "put 0 1", "pause", "put 0 2",
			"pause", "color 400", "put 0 3", "pause", "put 0 4",
			"pause", "color 100", "put 0 5",
			"pause", "color 10", "put 1 1",
		]);
	});

	test("never changes a block's spans once put, so a block drawn with them is not drawn again", async () => {
		const seen: (readonly unknown[])[][] = [];
		await colorInTasks({ hunks: [hunkOf(450)], color: lines => lines.map(() => []), put: (_, colors) => void seen.push([...colors.blocks]), alive: () => true, pause: async () => {} });
		expect(seen.map(blocks => blocks.length)).toEqual([1, 2, 3]);
		expect(seen[2]![0]).toBe(seen[0]![0]);
		expect(seen[2]![1]).toBe(seen[1]![1]);
	});

	test("stops when the screen is gone or the diff changed, before the next parse or block", async () => {
		let live = true;
		const steps: string[] = [];
		await colorInTasks({
			hunks: [hunkOf(500), hunkOf(5)],
			color: lines => lines.map(() => []),
			put: (index, colors) => {
				steps.push(`${index}:${colors.blocks.length}`);
				live = false;
			},
			alive: () => live,
			pause: async () => {},
		});
		expect(steps).toEqual(["0:1"]);
	});

	test("skips a hunk with no lines", async () => {
		const colored: number[] = [];
		await colorInTasks({ hunks: [hunkOf(0)], color: lines => { colored.push(lines.length); return []; }, put: () => {}, alive: () => true, pause: async () => {} });
		expect(colored).toEqual([]);
	});

	test("cuts rows into blocks", () => {
		expect(COLOR_PIECE_LINES % COLOR_BLOCK_LINES).toBe(0);
		expect(blockCount(0)).toBe(0);
		expect(blockCount(201)).toBe(2);
		expect(blockOf(Array.from({ length: 450 }, (_, at) => at), 2)).toHaveLength(50);
	});
});

describe("the list that is shown for Base and Uncommitted", () => {
	const usable: BaseComparison = { usable: true, ref: "origin/main", name: "origin/main", commit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678" };
	const answer = (compared: "base" | "uncommitted", base: BaseComparison = usable, files: never[] = []): FileChangesResult => ({ outcome: "read", files, more: false, compared, base, hasCommit: true, operation: null, detached: false });
	const read = (result: FileChangesResult | null, reading = false): Read<FileChangesResult> => ({ result, problem: null, reading });

	test("shows Uncommitted as chosen, and never reads Base into it", () => {
		const view = compareView("uncommitted", read(answer("base")), read(answer("uncommitted")));
		expect(view.shown).toBe("uncommitted");
		expect(view.read.result).toMatchObject({ compared: "uncommitted" });
		expect(view.unavailable).toBeNull();
	});

	test("shows the Base answer while Base is chosen", () => {
		expect(compareView("base", read(answer("base")), read(null)).read.result).toMatchObject({ compared: "base" });
	});

	test("falls back to Uncommitted with the reason when the desktop could not serve Base", () => {
		const unusable: BaseComparison = { usable: false, reason: "No base is saved for this worktree." };
		const view = compareView("base", read(answer("uncommitted", unusable)), read(answer("uncommitted")));
		expect(view.shown).toBe("uncommitted");
		expect(view.unavailable).toBe("Base is not available: No base is saved for this worktree.");
		expect(view.read.result).toMatchObject({ compared: "uncommitted" });
	});

	test("never shows that fallback list as Base while Base is read again", () => {
		const unusable: BaseComparison = { usable: false, reason: "No base is saved for this worktree." };
		const view = compareView("base", read(answer("uncommitted", unusable), true), read(answer("uncommitted")));
		expect(view.shown).toBe("base");
		expect(view.read.result).toBeNull();
		expect(view.read.reading).toBe(true);
	});

	test("says what is compared and what an empty list means", () => {
		expect(comparedLine(answer("base"))).toMatchObject({ text: expect.stringMatching(/^origin\/main @ a1b2c3d$/) });
		expect(comparedLine(null)).toBeNull();
		expect(emptyChangesText(answer("uncommitted"))).toBe("No changes");
		expect(emptyChangesText(answer("base"))).toContain("This branch matches origin/main");
		expect(emptyChangesText(null)).toBe("No changes");
	});
});
