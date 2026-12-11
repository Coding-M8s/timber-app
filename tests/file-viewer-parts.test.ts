import { describe, expect, test } from "bun:test";
import { describeFileViewer, fileViewerControls, fileViewerDiskNote, fileViewerMode } from "../src/mainview/components/file-viewer-parts";
import type { FileView } from "../src/mainview/store/state";
import { countLines } from "../src/shared/worktree-files";

const view = (path: string, change: Partial<FileView> = {}): FileView => ({
	id: "doc-1", worktree: "feature", preview: false, repository: "/work/timber", worktreePath: "/work/timber-feature", path, outside: false,
	result: { outcome: "read", path, content: { kind: "text", text: "one\n", lines: countLines("one\n") } },
	mode: "rendered", draft: null, saving: false, saveProblem: null, diskChange: null, goTo: null, ...change,
});

describe("the File tab's mode", () => {
	test("any file but Markdown is always in the editor", () => {
		expect(fileViewerMode(view("src/a.ts", { mode: "rendered" }))).toBe("edit");
		expect(fileViewerMode(view("src/a.ts", { mode: "source" }))).toBe("edit");
	});

	test("Markdown's Edit shows the source until it has a draft", () => {
		expect(fileViewerMode(view("README.md", { mode: "edit" }))).toBe("source");
		expect(fileViewerMode(view("README.md", { mode: "edit", draft: "two\n" }))).toBe("edit");
		expect(fileViewerMode(view("README.md", { mode: "rendered" }))).toBe("rendered");
		expect(fileViewerMode(view("README.md", { mode: "source", draft: "two\n" }))).toBe("source");
	});
});

describe("the File tab's note about a change on disk", () => {
	test("shows only while the file holds unsaved edits", () => {
		const changed = view("src/a.ts", { draft: "two\n", diskChange: "changed" });
		expect(fileViewerDiskNote(changed, false)).toBeNull();
		expect(fileViewerDiskNote(changed, true)).not.toBeNull();
	});

	test("leaves it to a save that found the file changed, or gone", () => {
		const changedSave = view("src/a.ts", { draft: "two\n", diskChange: "changed", saveProblem: { kind: "changed", message: "Changed." } });
		expect(fileViewerDiskNote(changedSave, true)).toBeNull();
		const goneSave = view("src/a.ts", { draft: "two\n", diskChange: "deleted", saveProblem: { kind: "failed", message: "Gone." } });
		expect(fileViewerDiskNote(goneSave, true)).toBeNull();
		expect(fileViewerDiskNote(view("src/a.ts", { draft: "two\n", diskChange: "deleted" }), true)).not.toBeNull();
	});
});

describe("what the File tab shows", () => {
	test("the draft while there is one, otherwise the file as read", () => {
		expect(describeFileViewer(view("src/a.ts")).text).toBe("one\n");
		const drafting = describeFileViewer(view("src/a.ts", { draft: "two\n" }));
		expect(drafting.text).toBe("two\n");
		expect(drafting.onDisk).toBe("one\n");
		expect(drafting.unsaved).toBe(true);
	});

	test("no notice while reading or while there is a draft", () => {
		expect(describeFileViewer(view("src/a.ts", { result: null })).notice).toBeNull();
		const missing = view("src/a.ts", { result: { outcome: "missing", path: "src/a.ts", message: "Not there." } });
		expect(describeFileViewer(missing).notice).toEqual({ title: "File not found", text: "Not there." });
		expect(describeFileViewer({ ...missing, draft: "two\n" }).notice).toBeNull();
	});

	test("a file outside the worktree is read-only, with the reason", () => {
		const look = describeFileViewer(view("/etc/hosts", { outside: true }));
		expect(look.editable).toBe(false);
		expect(look.refusal).not.toBeNull();
		expect(look.markdown).toBe(false);
	});
});

describe("the File tab's title controls", () => {
	const look = (markdown: boolean, editable: boolean, onDisk: string | null = "one\n") => ({ markdown, editable, onDisk });

	test("an editable Markdown file has the switch and Save only with a draft", () => {
		expect(fileViewerControls({ draft: null }, look(true, true))).toEqual({ modeSwitch: true, readOnly: false, save: false });
		expect(fileViewerControls({ draft: "two\n" }, look(true, true))).toEqual({ modeSwitch: true, readOnly: false, save: true });
	});

	test("a Markdown draft keeps its switch and Save even when the file turned read-only", () => {
		expect(fileViewerControls({ draft: "two\n" }, look(true, false))).toEqual({ modeSwitch: true, readOnly: false, save: true });
	});

	test("a file that cannot be edited says Read-only, once it is read", () => {
		expect(fileViewerControls({ draft: null }, look(true, false))).toEqual({ modeSwitch: false, readOnly: true, save: false });
		expect(fileViewerControls({ draft: null }, look(false, false))).toEqual({ modeSwitch: false, readOnly: true, save: false });
		expect(fileViewerControls({ draft: null }, look(false, false, null))).toEqual({ modeSwitch: false, readOnly: false, save: false });
	});

	test("any other file has Save while it can be edited or has a draft", () => {
		expect(fileViewerControls({ draft: null }, look(false, true))).toEqual({ modeSwitch: false, readOnly: false, save: true });
		expect(fileViewerControls({ draft: "two\n" }, look(false, false))).toEqual({ modeSwitch: false, readOnly: false, save: true });
	});
});
