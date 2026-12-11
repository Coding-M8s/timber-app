import { describe, expect, test } from "bun:test";
import type { WorktreeFileResult } from "../src/shared/worktree-files";
import { fileFrom, fileReadStep, isOpenAlready, movesOpenFiles, newFileView, readOutdated, reopened, unheardRead } from "../src/mainview/store/open-file";
import type { FileView } from "../src/mainview/store/state";

const text = (body: string): WorktreeFileResult => ({ outcome: "read", path: "a.ts", content: { kind: "text", text: body, lines: 1 } });

function view(change: Partial<FileView> = {}): FileView {
	return {
		repository: "/repo", worktreePath: "/repo", path: "a.ts", outside: false, from: "workspace", result: text("old"),
		mode: "source", draft: null, saving: false, saveProblem: null, diskChange: null, goTo: null, ...change,
	};
}

describe("movesOpenFiles", () => {
	test("is true for a change to the tab, selection, files, diffs, or repositories", () => {
		expect(movesOpenFiles({ tab: "file" })).toBe(true);
		expect(movesOpenFiles({ selection: null })).toBe(true);
		expect(movesOpenFiles({ files: {} })).toBe(true);
		expect(movesOpenFiles({ diffs: {} })).toBe(true);
		expect(movesOpenFiles({ repositories: [] })).toBe(true);
	});

	test("is false for any other change", () => {
		expect(movesOpenFiles({ toasts: [] })).toBe(false);
	});
});

describe("unheardRead and readOutdated", () => {
	test("a failed or not-listed read is unheard", () => {
		expect(unheardRead({ outcome: "failed", message: "no" })).toBe(true);
		expect(unheardRead({ outcome: "not-listed", message: "no" })).toBe(true);
		expect(unheardRead(text("x"))).toBe(false);
	});

	test("a read is outdated by a save, or another file open", () => {
		const before = view();
		expect(readOutdated(view(), before)).toBe(false);
		expect(readOutdated(view({ saving: true }), before)).toBe(true);
		expect(readOutdated(view({ path: "b.ts" }), before)).toBe(true);
		expect(readOutdated(view({ outside: true }), before)).toBe(true);
		expect(readOutdated(view({ worktreePath: "/other" }), before)).toBe(true);
	});
});

describe("fileReadStep", () => {
	test("an unheard read keeps a file read before, or one with unsaved edits", () => {
		expect(fileReadStep(view(), { outcome: "failed", message: "no" }, null)).toEqual({ kind: "keep" });
		expect(fileReadStep(view({ draft: "edited" }), { outcome: "not-listed", message: "no" }, null)).toEqual({ kind: "keep" });
	});

	test("an unheard read of a file never read shows why", () => {
		const failed: WorktreeFileResult = { outcome: "failed", message: "no" };
		const step = fileReadStep(view({ result: null }), failed, null);
		expect(step.kind).toBe("show");
		if (step.kind === "show") expect(step.view.result).toBe(failed);
	});

	test("the same file as shown clears a disk change, or keeps the view", () => {
		expect(fileReadStep(view({ diskChange: "changed" }), text("old"), null)).toEqual({ kind: "change", change: { diskChange: null } });
		expect(fileReadStep(view(), text("old"), null)).toEqual({ kind: "keep" });
	});

	test("unsaved edits only note that the disk changed", () => {
		expect(fileReadStep(view({ draft: "edited" }), text("new"), null)).toEqual({ kind: "change", change: { diskChange: "changed" } });
		expect(fileReadStep(view({ draft: "edited" }), { outcome: "missing", path: "a.ts", message: "gone" }, null)).toEqual({ kind: "change", change: { diskChange: "deleted" } });
		expect(fileReadStep(view({ draft: "edited", diskChange: "changed" }), text("new"), null)).toEqual({ kind: "keep" });
	});

	test("a link that leads out shows its target read-only", () => {
		const goTo = { line: 2, column: null };
		const step = fileReadStep(view({ goTo }), text("target"), "/outside/b.ts");
		expect(step.kind).toBe("leads-out");
		if (step.kind === "leads-out") expect(step.view).toMatchObject({ path: "/outside/b.ts", outside: true, draft: null, diskChange: null, goTo });
	});

	test("a link out to a file with no text has no place to go to", () => {
		const step = fileReadStep(view({ goTo: { line: 2, column: null } }), { outcome: "read", path: "b", content: { kind: "binary" } }, "/outside/b");
		if (step.kind === "leads-out") expect(step.view.goTo).toBeNull();
		else throw new Error("expected leads-out");
	});

	test("new text shows in place, and a draft follows it while it can be edited", () => {
		const shown = fileReadStep(view({ saveProblem: { kind: "failed", message: "x" } }), text("new"), null);
		expect(shown.kind).toBe("show");
		if (shown.kind === "show") expect(shown.view).toMatchObject({ result: text("new"), draft: null, saveProblem: null });
		const markdown = fileReadStep(view({ path: "a.md", mode: "edit" }), text("new"), null);
		if (markdown.kind === "show") expect(markdown.view.draft).toBe("new");
		else throw new Error("expected show");
	});

	test("a file shown as a notice drops its place to go to", () => {
		const step = fileReadStep(view({ goTo: { line: 1, column: null } }), { outcome: "read", path: "a.ts", content: { kind: "binary" } }, null);
		if (step.kind === "show") expect(step.view.goTo).toBeNull();
		else throw new Error("expected show");
	});
});

describe("isOpenAlready", () => {
	test("matches the same path, side, and worktree", () => {
		expect(isOpenAlready(view(), "a.ts", false, "/repo")).toBe(true);
		expect(isOpenAlready(view(), null, false, "/repo")).toBe(false);
		expect(isOpenAlready(view(), "b.ts", false, "/repo")).toBe(false);
		expect(isOpenAlready(view(), "a.ts", true, "/repo")).toBe(false);
		expect(isOpenAlready(view(), "a.ts", false, "/other")).toBe(false);
	});
});

describe("reopened", () => {
	const place = { line: 3, column: null };

	test("without a place, drops the one not gone to yet and keeps the mode", () => {
		expect(reopened(view({ goTo: place, mode: "rendered" }), null)).toEqual({ goTo: null, mode: "rendered" });
	});

	test("goes to a place in a file with text, or one not read yet", () => {
		expect(reopened(view(), place)).toEqual({ goTo: place, mode: "source" });
		expect(reopened(view({ result: null }), place).goTo).toBe(place);
	});

	test("a file with no text has no place to go to", () => {
		expect(reopened(view({ result: { outcome: "read", path: "a.ts", content: { kind: "binary" } } }), place).goTo).toBeNull();
	});

	test("leaves Rendered for Edit with a draft, or for Source without", () => {
		expect(reopened(view({ path: "a.md", mode: "rendered", draft: "x" }), place).mode).toBe("edit");
		expect(reopened(view({ path: "a.md", mode: "rendered" }), place).mode).toBe("source");
	});
});

describe("fileFrom", () => {
	test("is the tab that shows in the worktree, unless it is the File tab", () => {
		expect(fileFrom({ selection: { repository: "/repo", worktree: "w" }, main: null, repositories: [], arenas: {}, tab: "pull-request" }, "w", undefined)).toBe("pull-request");
	});

	test("otherwise keeps the open file's, or the Workspace tab", () => {
		const shown = { selection: { repository: "/repo", worktree: "w" }, main: null, repositories: [], arenas: {}, tab: "file" as const };
		expect(fileFrom(shown, "w", view({ from: "pull-request" }))).toBe("pull-request");
		expect(fileFrom(shown, "w", undefined)).toBe("workspace");
		expect(fileFrom({ selection: { repository: "/repo", worktree: "other" }, main: null, repositories: [], arenas: {}, tab: "pull-request" }, "w", undefined)).toBe("workspace");
	});
});

describe("newFileView", () => {
	const file = { repository: "/repo", worktreePath: "/repo", path: "a.ts", wanted: "a.ts", outside: false, from: "workspace" as const, place: { line: 2, column: null } };

	test("a path that opens waits for its first read and keeps its place", () => {
		expect(newFileView(file)).toMatchObject({ path: "a.ts", result: null, goTo: { line: 2, column: null }, draft: null, saving: false });
	});

	test("a path that does not open says why, with no place to go to", () => {
		const shown = newFileView({ ...file, path: "../out.ts", wanted: null });
		expect(shown.path).toBe("../out.ts");
		expect(shown.goTo).toBeNull();
		expect(shown.result).not.toBeNull();
	});
});
