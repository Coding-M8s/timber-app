import { describe, expect, test } from "bun:test";
import { MAX_PATH_LENGTH } from "../src/shared/phone/action-params";
import { readFileListParams, readFileParams, readFolderParams, readTextSearchParams } from "../src/shared/phone/files-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { MAX_TEXT_QUERY } from "../src/shared/worktree-text-search";

const place = { repository: "/r", worktree: "/r-worktrees/w" };

describe("the file browser's requests", () => {
	test("a file is read by repository, worktree, and relative path, and extra keys are dropped", () => {
		const request = { ...place, path: "src/a.ts" };
		expect(readFileParams(request)).toEqual(request);
		const read = readFileParams({ ...request, extra: 1, outside: "/etc/passwd" });
		expect(read).toEqual(request);
		expect(read).not.toBe(request);
		expect(Object.keys(read).sort()).toEqual(["path", "repository", "worktree"]);
	});

	test("a file with no worktree is refused, so a picture is never read from any path on the disk", () => {
		expect(() => readFileParams({ path: "/etc/passwd" })).toThrow();
		expect(() => readFileParams({ repository: "/r", path: "a.png" })).toThrow("worktree");
		expect(() => readFileParams({ ...place, worktree: "", path: "a.png" })).toThrow("worktree");
		expect(() => readFileParams({ worktree: "/r", path: "a.png" })).toThrow("repository");
	});

	test("a path that steps out, or is not relative, is refused", () => {
		for (const path of ["/etc/passwd", "../x", "a/../../x", "a/./b", "a//b", "a\\b", "C:/x", "", "a\0b", "a/..", "."]) {
			expect(() => readFileParams({ ...place, path })).toThrow();
		}
		expect(() => readFileParams({ ...place, path: "a".repeat(MAX_PATH_LENGTH + 1) })).toThrow("at most");
	});

	test("a shape that is not an object with text fields is refused", () => {
		for (const bad of [null, undefined, "x", 5, [], [place]]) expect(() => readFileParams(bad)).toThrow();
		expect(() => readFileParams({ ...place, path: 1 })).toThrow("path");
		expect(() => readFileParams({ ...place, repository: 1, path: "a" })).toThrow("repository");
	});

	test("a folder is the worktree's own as empty text, or a relative path, and says whether ignored entries are listed", () => {
		expect(readFolderParams({ ...place, folder: "", ignored: false })).toEqual({ ...place, folder: "", ignored: false });
		expect(readFolderParams({ ...place, folder: "src/ui", ignored: true, extra: 1 })).toEqual({ ...place, folder: "src/ui", ignored: true });
		for (const folder of ["/", "/etc", "..", "../x", "a/..", "a//b", "a\\b", "a\0"]) expect(() => readFolderParams({ ...place, folder, ignored: false })).toThrow();
		expect(() => readFolderParams({ ...place, ignored: false })).toThrow("folder");
		expect(() => readFolderParams({ ...place, folder: "", ignored: "yes" })).toThrow("ignored");
		expect(() => readFolderParams({ ...place, folder: "", ignored: true, worktree: undefined })).toThrow("worktree");
	});

	test("the list of files needs the worktree and ignored", () => {
		expect(readFileListParams({ ...place, ignored: true, path: "x" })).toEqual({ ...place, ignored: true });
		expect(() => readFileListParams({ ...place })).toThrow("ignored");
		expect(() => readFileListParams({ repository: "/r", ignored: true })).toThrow("worktree");
		expect(() => readFileListParams(null)).toThrow();
	});
});

describe("the text search's request (issue 915)", () => {
	test("a query in a listed worktree, with or without whole word, as a fresh object of the known keys", () => {
		const request = { ...place, query: "needle" };
		expect(readTextSearchParams(request)).toEqual(request);
		expect(Object.keys(readTextSearchParams(request)).sort()).toEqual(["query", "repository", "worktree"]);
		const read = readTextSearchParams({ ...request, wholeWord: false, extra: 1, path: "/etc" });
		expect(read).toEqual({ ...request, wholeWord: false });
		expect(read).not.toBe(request);
		expect(readTextSearchParams({ ...request, wholeWord: true })).toEqual({ ...request, wholeWord: true });
	});

	test("a blank, too long, or multi-line query is refused with the search's own reason", () => {
		expect(() => readTextSearchParams({ ...place, query: "" })).toThrow("Type some text");
		expect(() => readTextSearchParams({ ...place, query: "   " })).toThrow("Type some text");
		expect(() => readTextSearchParams({ ...place, query: "a".repeat(MAX_TEXT_QUERY + 1) })).toThrow("longer than");
		expect(() => readTextSearchParams({ ...place, query: "a\nb" })).toThrow("line break");
		expect(() => readTextSearchParams({ ...place, query: "a\0b" })).toThrow("NUL");
		expect(() => readTextSearchParams({ ...place, query: 5 })).toThrow("query");
		expect(() => readTextSearchParams({ ...place })).toThrow("query");
	});

	test("wholeWord must be true or false when it is there", () => {
		for (const wholeWord of ["yes", 1, null, {}]) expect(() => readTextSearchParams({ ...place, query: "a", wholeWord })).toThrow("wholeWord");
	});

	test("a missing worktree or repository, or a shape that is not an object, is refused", () => {
		expect(() => readTextSearchParams({ repository: "/r", query: "a" })).toThrow("worktree");
		expect(() => readTextSearchParams({ worktree: "/w", query: "a" })).toThrow("repository");
		expect(() => readTextSearchParams({ ...place, worktree: "", query: "a" })).toThrow("worktree");
		for (const bad of [null, undefined, "x", 5, [], [place]]) expect(() => readTextSearchParams(bad)).toThrow();
	});
});

describe("the file browser's place on the allowlist", () => {
	test("its calls are reads on the engine, and the file calls that write or leave the worktree are absent", () => {
		for (const name of ["listWorktreeFolder", "listWorktreeFiles", "readWorktreeFile", "readImageFile", "readShowIgnoredFiles", "searchWorktreeText"] as const) {
			expect(PHONE_METHODS[name]).toMatchObject({ kind: "engine", writes: false });
		}
		for (const name of ["readFileOutside", "readFileStamp", "writeWorktreeFile", "createWorktreeFile"]) {
			expect(Object.hasOwn(PHONE_METHODS, name)).toBe(false);
		}
	});

	test("each call's params take its request and refuse a bad one with a reason", () => {
		expect(PHONE_METHODS.readImageFile.params({ path: "/etc/passwd" })).toMatchObject({ ok: false });
		expect(PHONE_METHODS.readWorktreeFile.params({ ...place, path: "a.ts" })).toEqual({ ok: true, value: { ...place, path: "a.ts" } });
		expect(PHONE_METHODS.listWorktreeFolder.params({ ...place, folder: "..", ignored: false })).toMatchObject({ ok: false });
		expect(PHONE_METHODS.listWorktreeFiles.params({ ...place, ignored: false })).toEqual({ ok: true, value: { ...place, ignored: false } });
		expect(PHONE_METHODS.readShowIgnoredFiles.params()).toEqual({ ok: true, value: undefined });
		expect(PHONE_METHODS.searchWorktreeText.params({ ...place, query: "a" })).toEqual({ ok: true, value: { ...place, query: "a" } });
		expect(PHONE_METHODS.searchWorktreeText.params({ ...place, query: "a\nb" })).toMatchObject({ ok: false });
	});
});
