import { afterEach, describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { movesOpenFiles } from "../src/mainview/store/open-file";
import { type FileRequest, createOpenDocuments, describeUnsavedFileQuestion, type OpenDocumentsHost, type UnsavedFileStep } from "../src/mainview/store/open-documents";
import { type AppState, type ChangesView, type DialogRequest, type DiffTab, docsOf, initialState } from "../src/mainview/store/state";
import { host as layout } from "../src/mainview/tiling/layout-state";

/**
 * "Unsaved text is never dropped unasked" (issue 1577), without the store: a
 * plain state object, updates that settle as the store's do, and a fake file
 * viewer and store actions.
 */

const REPOSITORY = sampleRepositories[0]!;
const WORKTREE = REPOSITORY.worktrees[1]!;

function setup() {
	let state: AppState = { ...initialState, repositories: sampleRepositories };
	/** What was asked of the file viewer and the store, in order. */
	const calls: string[] = [];
	const answers = { save: true, during: () => {} };
	const file = (id: string) => state.files[id]!;
	function update(patch: Partial<AppState>): void {
		state = { ...state, ...patch };
		if (!movesOpenFiles(patch)) return;
		const settled = docs.settle();
		if (settled) state = { ...state, ...settled };
	}
	const edit = (id: string, change: Partial<AppState["files"][string]>) => update({ files: { ...state.files, [id]: { ...file(id), ...change } } });
	const viewer: ReturnType<OpenDocumentsHost["viewer"]> = {
		async save(id) {
			calls.push(`save ${file(id).path}`);
			answers.during();
			if (answers.save && state.files[id]) edit(id, { result: { outcome: "read", path: file(id).path, content: { kind: "text", text: file(id).draft!, lines: 1 } } });
			return answers.save;
		},
		load: id => void calls.push(`load ${file(id).path}`),
		changeDraft(id, text) {
			calls.push(`change ${file(id).path} preview ${file(id).preview}`);
			edit(id, { draft: text });
		},
		discardEdits(id) {
			calls.push(`discard ${file(id).path}`);
			edit(id, { draft: null });
		},
	};
	const docs = createOpenDocuments({
		state: () => state,
		update,
		viewer: () => viewer,
		actions: () => ({
			closeDiff(tab) {
				calls.push(`close-diff ${tab}`);
			},
			async stepChangedFile(by) {
				calls.push(`step ${by}`);
				return null;
			},
			async compareChanges(compare) {
				calls.push(`compare ${compare}`);
			},
		}),
	});

	function open(path: string, how: Partial<FileRequest> = {}): string {
		const { id, patch } = docs.showingFile({
			worktree: WORKTREE.id, repository: REPOSITORY.path, worktreePath: WORKTREE.path,
			path, wanted: path, outside: false, place: null, from: undefined, sticky: false, into: undefined, ...how,
		});
		update(patch);
		if (file(id).result === null) edit(id, { result: { outcome: "read", path, content: { kind: "text", text: "read\n", lines: 1 } } });
		return id;
	}
	/** A file open in a tab, with unsaved edits. */
	function typed(path: string): string {
		const id = open(path);
		docs.changeDraft(id, "typed\n");
		calls.length = 0;
		return id;
	}
	function diffTab(id: string, path: string, more: Partial<DiffTab> = {}): void {
		update({ diffs: { ...state.diffs, [id]: { id, worktree: WORKTREE.id, preview: true, file: { area: "unstaged", path, previousPath: null }, ...more } } });
	}
	/** The list of the worktree's changes, holding `paths`. */
	function listed(...paths: string[]): void {
		const files = paths.map(path => ({ area: "unstaged" as const, kind: "modified" as const, path, previousPath: null, added: 1, removed: 0, version: "1" }));
		update({ changes: { repository: REPOSITORY.path, worktree: WORKTREE.id, compared: "uncommitted", files, selected: null } as unknown as ChangesView });
	}
	const question = () => state.dialog as Extract<DialogRequest, { kind: "unsaved-file" }> | null;
	const tabs = () => docsOf(state, WORKTREE.id).map(doc => (doc.kind === "file" ? `file ${doc.view.path}` : `diff ${doc.diff.id}`));
	return { docs, calls, answers, update, open, typed, diffTab, listed, question, tabs, state: () => state };
}

afterEach(() => {
	layout.keep = null;
	layout.worktree = null;
});

describe("closing a file or loading it from disk", () => {
	test("goes ahead with nothing unsaved", () => {
		const { docs, calls, open, tabs, question } = setup();
		const id = open("a.ts");
		docs.loadFromDisk(id);
		docs.closeFile(id);
		expect(calls).toEqual(["load a.ts"]);
		expect(tabs()).toEqual([]);
		expect(question()).toBeNull();
	});

	test("asks with unsaved edits, showing the tab, and Keep editing keeps them", async () => {
		const { docs, calls, typed, open, tabs, question, state } = setup();
		const id = typed("a.ts");
		open("b.ts");
		docs.closeFile(id);
		expect(question()).toEqual({ kind: "unsaved-file", file: id, then: { kind: "close" } });
		expect(state().shownDocs[WORKTREE.id]).toBe(id);
		await docs.answerUnsavedFile("keep");
		expect(question()).toBeNull();
		expect(calls).toEqual([]);
		expect(tabs()).toEqual(["file a.ts", "file b.ts"]);
		expect(state().files[id]?.draft).toBe("typed\n");
	});

	test("Discard and Save take the step held back", async () => {
		const { docs, calls, typed, tabs } = setup();
		const a = typed("a.ts");
		docs.loadFromDisk(a);
		await docs.answerUnsavedFile("discard");
		expect(calls).toEqual(["discard a.ts", "load a.ts"]);
		const b = typed("b.ts");
		docs.closeFile(b);
		await docs.answerUnsavedFile("save");
		expect(calls).toEqual(["save b.ts"]);
		expect(tabs()).toEqual(["file a.ts"]);
	});

	test("a save that wrote nothing closes the question and takes no step", async () => {
		const { docs, answers, typed, tabs, question } = setup();
		answers.save = false;
		docs.closeFile(typed("a.ts"));
		await docs.answerUnsavedFile("save");
		expect(question()).toBeNull();
		expect(tabs()).toEqual(["file a.ts"]);
	});

	test("another dialog open leaves the step not taken", () => {
		const { docs, typed, update, tabs, state } = setup();
		const id = typed("a.ts");
		update({ dialog: { kind: "palette" } });
		docs.closeFile(id);
		expect(state().dialog).toEqual({ kind: "palette" });
		expect(tabs()).toEqual(["file a.ts"]);
	});

	test("does nothing while the file saves", () => {
		const { docs, calls, open, update, state, question } = setup();
		const id = open("a.ts");
		update({ files: { [id]: { ...state().files[id]!, saving: true } } });
		docs.loadFromDisk(id);
		expect(calls).toEqual([]);
		expect(question()).toBeNull();
		expect(docs.staysOnFile(state().files[id]!)).toBe(true);
	});
});

describe("a file edited in its diff", () => {
	test("a diff tab takes over the draft when the file tab closes, and gives it back", () => {
		const { docs, typed, open, diffTab, listed, tabs, question, state } = setup();
		const id = typed("a.ts");
		diffTab("doc-9", "a.ts");
		listed("a.ts");
		docs.closeFile(id);
		expect(question()).toBeNull();
		expect(tabs()).toEqual(["diff doc-9"]);
		expect(state().files[id]).toMatchObject({ diffOnly: true, draft: "typed\n" });
		expect(open("a.ts")).toBe(id);
		expect(state().files[id]?.diffOnly).toBeUndefined();
		expect(state().files[id]?.draft).toBe("typed\n");
	});

	test("the last diff tab with the draft asks before it closes or moves, showing the one in sight", () => {
		const { docs, typed, diffTab, listed, update, question, state } = setup();
		const id = typed("a.ts");
		diffTab("doc-8", "a.ts");
		diffTab("doc-9", "a.ts", { file: { area: "staged", path: "a.ts", previousPath: null } });
		listed("a.ts");
		docs.closeFile(id);
		update({ shownDocs: { [WORKTREE.id]: "doc-9" } });
		expect(docs.mayLeaveDiffs(["doc-8"], { kind: "close-diff", tab: "doc-8" })).toBe(true);
		expect(docs.mayLeaveDiffs(["doc-8", "doc-9"], { kind: "compare", compare: "base" })).toBe(false);
		expect(state().shownDocs[WORKTREE.id]).toBe("doc-9");
		expect(question()?.then).toEqual({ kind: "compare", compare: "base" });
	});

	test("each step on a diff tab is taken again by the store's own action", async () => {
		const steps: [UnsavedFileStep, string][] = [
			[{ kind: "close-diff", tab: "doc-9" }, "close-diff doc-9"],
			[{ kind: "step", by: -1 }, "step -1"],
			[{ kind: "compare", compare: "base" }, "compare base"],
		];
		for (const [then, taken] of steps) {
			const { docs, calls, typed, diffTab, listed } = setup();
			const id = typed("a.ts");
			diffTab("doc-9", "a.ts");
			listed("a.ts");
			docs.closeFile(id);
			expect(docs.mayLeaveDiffs(["doc-9"], then)).toBe(false);
			await docs.answerUnsavedFile("discard");
			expect(calls).toEqual(["discard a.ts", taken]);
		}
	});

	test("Discard takes the step also when the file left the list, so the question closes with the last tab", async () => {
		const { docs, calls, typed, diffTab, listed, tabs, question, state } = setup();
		const id = typed("a.ts");
		diffTab("doc-9", "a.ts");
		listed("a.ts");
		docs.closeFile(id);
		listed("b.ts");
		docs.mayLeaveDiffs(["doc-9"], { kind: "step", by: 1 });
		await docs.answerUnsavedFile("discard");
		expect(calls).toEqual(["discard a.ts", "step 1"]);
		expect(tabs()).toEqual([]);
		expect(state().files).toEqual({});
		expect(question()).toBeNull();
	});

	test("typing keeps the preview tabs, after the draft is in", () => {
		const { docs, calls, open, diffTab, state } = setup();
		const id = open("a.ts");
		diffTab("doc-9", "a.ts");
		docs.changeDraft(id, "typed\n");
		expect(calls).toEqual(["change a.ts preview true"]);
		expect(state().files[id]?.preview).toBe(false);
		expect(state().diffs["doc-9"]?.preview).toBe(false);
	});

	test("Staged only is refused while the file holds unsaved edits", () => {
		const { docs, typed, diffTab, state } = setup();
		const id = typed("a.ts");
		diffTab("doc-9", "a.ts");
		expect(docs.stagedOnlyDiffs("doc-9", false)).toBeNull();
		expect(docs.stagedOnlyDiffs("doc-9", true)).toBeNull();
		docs.discardEdits(id);
		expect(docs.stagedOnlyDiffs("doc-9", true)?.["doc-9"]?.stagedOnly).toBe(true);
		expect(state().diffs["doc-9"]?.stagedOnly).toBeUndefined();
	});
});

describe("settling", () => {
	test("says nothing when the tabs and the question agree", () => {
		const { docs, typed } = setup();
		docs.closeFile(typed("a.ts"));
		expect(docs.settle()).toBeNull();
	});

	test("a file only diff tabs showed gets its own tab when the last one goes with unsaved edits", () => {
		const { docs, typed, diffTab, listed, update, tabs } = setup();
		const id = typed("a.ts");
		diffTab("doc-9", "a.ts");
		listed("a.ts");
		docs.closeFile(id);
		update({ diffs: {} });
		expect(tabs()).toEqual(["file a.ts"]);
	});

	test("a question about a file whose worktree left the list closes", () => {
		const { docs, typed, update, question, state } = setup();
		docs.closeFile(typed("a.ts"));
		update({ repositories: [] });
		expect(state().files).toEqual({});
		expect(question()).toBeNull();
	});

	test("a worktree that goes while the answer saves leaves no question", async () => {
		const { docs, answers, typed, update, question, tabs } = setup();
		docs.closeFile(typed("a.ts"));
		answers.during = () => update({ repositories: [] });
		answers.save = false;
		await docs.answerUnsavedFile("save");
		expect(question()).toBeNull();
		expect(tabs()).toEqual([]);
	});
});

test("the question says what would drop the edits", () => {
	expect(describeUnsavedFileQuestion("src/a.ts", { kind: "load" })).toEqual({ title: "Save a.ts?", text: "src/a.ts has edits that are not saved. Loading it from disk drops them unless you save first." });
});
