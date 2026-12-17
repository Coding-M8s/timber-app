import { describe, expect, test } from "bun:test";
import { treeRows, withFolder } from "../src/mainview/file-tree";
import { BLOCK_LINES, LINE_HEIGHT, blockCount, blockHeight, blockRange, centeredPlace, gutterDigits, nearBlocks } from "../src/phone/file-blocks";
import { INCOMPLETE_LIST_NOTE, SEARCH_LIMIT, fileView, pictureCaption, previewNotice, rootLine, searchView, sizeLabel, unreadList } from "../src/phone/files-format";
import { emptyTree, startReading, withAnswer } from "../src/phone/files-tree";
import { MAX_PHONE_IMAGE_BYTES } from "../src/shared/phone/files-params";
import type { WorktreeFileResult } from "../src/shared/worktree-files";
import type { FolderEntry } from "../src/shared/worktree-folders";

const read = (content: Extract<WorktreeFileResult, { outcome: "read" }>["content"]): WorktreeFileResult => ({ outcome: "read", path: "a", content });

describe("the sentences for a file that is not shown", () => {
	test("text is shown, an empty file and a binary one say so", () => {
		expect(previewNotice(read({ kind: "text", text: "x\n", lines: 1 }))).toBeNull();
		expect(previewNotice(read({ kind: "text", text: "", lines: 0 }))).toEqual({ text: "Empty file", failed: false });
		expect(previewNotice(read({ kind: "binary" }))).toEqual({ text: "Binary file, not shown", failed: false });
	});

	test("a file too large names its size or lines and the real limits", () => {
		expect(previewNotice(read({ kind: "too-large", bytes: 3 * 1024 * 1024, lines: null }))?.text).toBe("Too large to show: this file is 3 MB. The phone shows files up to 1 MB and 20,000 lines.");
		expect(previewNotice(read({ kind: "too-large", bytes: 900_000, lines: 25_000 }))?.text).toContain("25,000 lines");
	});

	test("a picture is shown with its bytes and says why not without them", () => {
		expect(previewNotice(read({ kind: "image", type: "png", bytes: 10, data: "AAAA" }))).toBeNull();
		const over = previewNotice(read({ kind: "image", type: "png", bytes: 6 * 1024 * 1024, data: null }));
		expect(over?.text).toBe(`This picture is 6 MB. The phone shows pictures up to ${sizeLabel(MAX_PHONE_IMAGE_BYTES)}.`);
		expect(over?.text).toContain("5 MB");
	});

	test("every refusal has its own sentence, none of which sends a person to their editor or a complete path", () => {
		const answers: WorktreeFileResult[] = [
			{ outcome: "missing", path: "a", message: "desktop words" },
			{ outcome: "not-a-file", path: "a", message: "desktop words" },
			{ outcome: "outside", path: "a", message: "desktop words", target: "/etc/x" },
			{ outcome: "not-listed", message: "desktop words" },
			{ outcome: "failed", message: "Disk gone." },
		];
		const notices = answers.map(previewNotice);
		expect(notices.map(notice => notice?.failed)).toEqual([false, false, true, true, true]);
		for (const notice of notices) {
			expect(notice!.text).not.toContain("desktop words");
			expect(notice!.text).not.toMatch(/editor|complete path|\u2014/);
		}
		expect(notices[4]!.text).toContain("Disk gone.");
		expect(notices[2]!.text).not.toContain("/etc/x");
	});

	test("sizes read as a person writes them", () => {
		expect([0, 1, 1023, 1024, 1536, 1024 * 1024, 1.5 * 1024 * 1024].map(sizeLabel)).toEqual(["0 bytes", "1 byte", "1023 bytes", "1 KB", "1.5 KB", "1 MB", "1.5 MB"]);
		expect(pictureCaption("png", 2048)).toBe("PNG · 2 KB");
	});
});

describe("the File screen's view of its read", () => {
	const text = read({ kind: "text", text: "x\n", lines: 1 });

	test("reading, then the answer", () => {
		expect(fileView(null, null)).toMatchObject({ loading: true, result: null, notice: null });
		expect(fileView(text, null)).toMatchObject({ loading: false, result: text, notice: null, kept: null });
	});

	test("a failed first read is the notice, and a failed re-read keeps the answer and says why above it", () => {
		expect(fileView(null, "Timber did not answer in time.")).toMatchObject({ loading: false, result: null, notice: { failed: true } });
		expect(fileView(text, "Timber did not answer in time.")).toMatchObject({ result: text, notice: null, kept: "Timber did not answer in time." });
	});
});

describe("searching files by name", () => {
	const files = [{ path: "src/app.ts", ignored: false }, { path: "src/util/app-log.ts", ignored: false }, { path: "node_modules/app/index.js", ignored: true }];
	const list = { files, complete: true, problem: null, reading: false };

	test("rows name the file, its folder, and whether it is ignored, the ones Git ignores last", () => {
		const view = searchView(list, "app");
		expect(view.rows.map(row => [row.name, row.folder, row.ignored])).toEqual([["app.ts", "src", false], ["app-log.ts", "src/util", false], ["index.js", "node_modules/app", true]]);
		expect(view.line).toBeNull();
		expect(view.note).toBeNull();
	});

	test("at most 50 rows show", () => {
		const many = Array.from({ length: 80 }, (_, index) => ({ path: `f${index}.ts`, ignored: false }));
		expect(searchView({ ...list, files: many }, "f").rows).toHaveLength(SEARCH_LIMIT);
	});

	test("no match, a list still being read, a failed read, and an incomplete list each say so", () => {
		expect(searchView(list, "zzz")).toMatchObject({ rows: [], line: 'No files match "zzz".', failed: false });
		expect(searchView({ ...unreadList(), reading: true }, "a")).toMatchObject({ line: "Listing the files…", failed: false });
		expect(searchView({ ...unreadList(), problem: "Git stopped." }, "a")).toMatchObject({ line: "Git stopped.", failed: true });
		expect(searchView({ ...list, complete: false }, "app").note).toBe(INCOMPLETE_LIST_NOTE);
		expect(searchView({ ...list, complete: false }, "zzz").note).toBe(INCOMPLETE_LIST_NOTE);
	});

	test("a failed re-read keeps the files it had", () => {
		expect(searchView({ ...list, problem: "Git stopped." }, "app").rows).toHaveLength(3);
	});
});

describe("the tree as reads change it", () => {
	const entry = (name: string, kind: FolderEntry["kind"], folder = "", ignored = false): FolderEntry => ({ name, path: folder === "" ? name : `${folder}/${name}`, kind, ignored });
	const listed = (folder: string, entries: FolderEntry[], more = 0) => ({ outcome: "listed" as const, folder, entries, more });

	test("the worktree's own folder reads first, then an opened folder's entries are indented under it", () => {
		let tree = emptyTree("/r", "/r/w");
		expect(rootLine(tree)).toEqual({ text: "Reading files…", failed: false });
		tree = withAnswer(startReading(tree, ""), "", listed("", [entry("src", "folder"), entry("a.md", "file"), entry(".env", "file", "", true)]));
		expect(rootLine(tree)).toBeNull();
		tree = withFolder(tree, "src", true);
		expect(treeRows(tree).map(row => row.kind === "note" ? row.text : `${row.level}:${row.id}:${row.expanded}`)).toEqual(["1:src:true", "Reading", "1:a.md:null", "1:.env:null"]);
		tree = withAnswer(tree, "src", listed("src", [entry("x.ts", "file", "src")]));
		expect(treeRows(tree).map(row => row.id)).toEqual(["src", "src/x.ts", "a.md", ".env"]);
		expect(treeRows(tree).find(row => row.id === ".env")).toMatchObject({ entry: { ignored: true } });
	});

	test("a failed read keeps the entries on screen and says why, and an empty folder and a cut one say so", () => {
		let tree = withAnswer(emptyTree("/r", "/r/w"), "", listed("", [entry("src", "folder")]));
		tree = withFolder(tree, "src", true);
		tree = withAnswer(tree, "src", listed("src", [entry("x.ts", "file", "src")], 3));
		tree = withAnswer(startReading(tree, "src"), "src", { outcome: "failed", message: "Disk gone." });
		expect(treeRows(tree).map(row => row.kind === "note" ? row.text : row.id)).toEqual(["src", "Disk gone.", "src/x.ts", "3 more not shown"]);
		tree = withAnswer(tree, "src", listed("src", []));
		expect(treeRows(tree).map(row => row.kind === "note" ? row.text : row.id)).toEqual(["src", "Empty"]);
		const failedRoot = withAnswer(emptyTree("/r", "/r/w"), "", { outcome: "outside", folder: "", message: "Not inside." });
		expect(rootLine(failedRoot)).toEqual({ text: "Not inside.", failed: true });
	});

	test("an answer for a folder that was closed meanwhile changes nothing", () => {
		let tree = withAnswer(emptyTree("/r", "/r/w"), "", listed("", [entry("src", "folder")]));
		tree = withFolder(tree, "src", true);
		const closed = withFolder(tree, "src", false);
		expect(withAnswer(closed, "src", listed("src", [entry("x.ts", "file", "src")]))).toBe(closed);
	});
});

describe("drawing lines in blocks", () => {
	test("blocks cover the lines, the last one shorter, and every block keeps its height", () => {
		expect(blockCount(0)).toBe(0);
		expect(blockCount(BLOCK_LINES)).toBe(1);
		expect(blockCount(BLOCK_LINES + 1)).toBe(2);
		expect(blockRange(1, 250)).toEqual({ from: 200, to: 250 });
		expect(blockHeight(0, 250)).toBe(BLOCK_LINES * LINE_HEIGHT);
		expect(blockHeight(1, 250)).toBe(50 * LINE_HEIGHT);
		const total = Array.from({ length: blockCount(20_000) }, (_, block) => blockHeight(block, 20_000)).reduce((sum, height) => sum + height, 0);
		expect(total).toBe(20_000 * LINE_HEIGHT);
	});

	test("only the blocks the screen touches and one on each side are near", () => {
		expect(nearBlocks(0, 800, 0)).toBeNull();
		expect(nearBlocks(0, 800, 100)).toEqual({ first: 0, last: 0 });
		const blockPixels = BLOCK_LINES * LINE_HEIGHT;
		expect(nearBlocks(blockPixels * 10, 800, 20_000)).toEqual({ first: 9, last: 11 });
		expect(nearBlocks(1e9, 800, 20_000)).toEqual({ first: 98, last: 99 });
		const near = nearBlocks(0, 800, 20_000)!;
		expect((near.last - near.first + 1) * BLOCK_LINES).toBeLessThan(1000);
	});

	test("a line is centered in its pane, as far as the pane can scroll", () => {
		const foot = 100 * LINE_HEIGHT + 30;
		// Line 50's middle, under 30 pixels of something else, is at the middle of a 400 pixel view.
		expect(centeredPlace(30, 50, 400, foot)).toBe(30 + 49.5 * LINE_HEIGHT - 200);
		expect(centeredPlace(30, 1, 400, foot)).toBe(0);
		expect(centeredPlace(30, 100, 400, foot)).toBe(foot - 400);
		// A file shorter than the pane does not scroll.
		expect(centeredPlace(0, 2, 400, 100)).toBe(0);
	});

	test("the gutter has the digits of the last line", () => {
		expect([0, 9, 10, 20_000].map(gutterDigits)).toEqual([1, 1, 2, 5]);
	});
});
