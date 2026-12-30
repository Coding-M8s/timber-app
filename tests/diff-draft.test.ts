import { afterEach, describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import type { MockFileChange } from "../src/mainview/engine/mock-file-changes";
import { mockPatch } from "../src/mainview/engine/mock-patch";
import { NOT_THE_FILE, TOO_LARGE_TO_EDIT, diffEditing } from "../src/mainview/diff-draft";
import { hasUnsavedEdits } from "../src/mainview/file-view-format";
import { describeUnsavedFileQuestion } from "../src/mainview/store/open-documents";
import { docsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { host } from "../src/mainview/tiling/layout-state";
import type { ChangeArea, FileChange, FileDiffResult } from "../src/shared/file-changes";
import type { FileContent } from "../src/shared/worktree-files";

/**
 * Editing a file in its Uncommitted diff (issue 1213), without a window: the
 * one draft its diff tabs and its file tab share, what asks before dropping
 * it, a diff tab that stays while it holds one, and which diffs can be edited.
 */

const settle = () => Bun.sleep(1);
const REPO = sampleRepositories[0]!.path;
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

const change = (area: ChangeArea, path: string, before: string | null, text: string): MockFileChange =>
	({ change: { area, kind: before === null ? "untracked" : "modified", path, previousPath: null, added: null, removed: null, version: "" }, patch: mockPatch(path, before, text), text });

const A = change("unstaged", "a.ts", "one\ntwo\n", "one\nTWO\n");
const B = change("unstaged", "b.ts", "b\n", "B\n");

async function started(files: MockFileChange[] = [A, B]) {
	const engine = createMockEngine();
	engine.setFileChanges(FEATURE.path, files);
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	await store.readChanges(REPO, FEATURE.id);
	await store.compareChanges("uncommitted");
	await settle();
	return { store, engine };
}

type Store = Awaited<ReturnType<typeof started>>["store"];

const target = (path: string, area: ChangeArea = "unstaged") => ({ area, path, previousPath: null });
const fileOf = (store: Store, path: string) => Object.values(store.getState().files).find(view => view.path === path);
const tabs = (store: Store) => docsOf(store.getState(), FEATURE.id).map(doc => (doc.kind === "file" ? `file ${doc.view.path}` : `diff ${"area" in doc.diff.file ? doc.diff.file.area : ""} ${doc.diff.file.path}`));
const diffTab = (store: Store, path: string, area: ChangeArea = "unstaged") => Object.values(store.getState().diffs).find(tab => tab.file.path === path && tab.file.area === area)!;

async function typedIn(store: Store, path: string, text: string, area: ChangeArea = "unstaged") {
	await store.selectChangedFile(target(path, area));
	await settle();
	const { id } = fileOf(store, path)!;
	store.changeDraft(id, text);
	return id;
}

async function readAgain(store: Store) {
	await store.readChanges(REPO, FEATURE.id);
	await settle();
}

afterEach(() => {
	host.keep = null;
	host.worktree = null;
});

describe("the draft of a file edited in its diff", () => {
	test("opening a diff reads its file, which gets no tab of its own and goes with the diff", async () => {
		const { store } = await started();
		await store.selectChangedFile(target("a.ts"));
		await settle();
		expect(tabs(store)).toEqual(["diff unstaged a.ts"]);
		expect(fileOf(store, "a.ts")?.result).toMatchObject({ outcome: "read", content: { text: "one\nTWO\n" } });
		await store.stepChangedFile(1);
		await settle();
		expect(Object.values(store.getState().files).map(view => view.path)).toEqual(["b.ts"]);
	});

	test("typing keeps a preview diff tab, and a save writes the file and refreshes the diff", async () => {
		const { store } = await started();
		await store.selectChangedFile(target("a.ts"));
		expect(diffTab(store, "a.ts").preview).toBe(true);
		const id = await typedIn(store, "a.ts", "one\nthree\n");
		expect(diffTab(store, "a.ts").preview).toBe(false);
		expect(await store.saveFile(id)).toBe(true);
		await readAgain(store);
		const { diff } = store.getState().changes!;
		expect(diff?.outcome === "read" && diff.diff.kind === "text" && diff.diff.sections[0]!.hunks[0]!.lines.map(line => line.text)).toEqual(["one", "two", "three"]);
		expect(hasUnsavedEdits(fileOf(store, "a.ts")!)).toBe(false);
	});

	test("the diff tab and the file tab share one draft, and closing one of them does not ask", async () => {
		const { store } = await started();
		const id = await typedIn(store, "a.ts", "typed\n");
		store.openFile(FEATURE.id, "a.ts");
		await settle();
		expect(tabs(store).sort()).toEqual(["diff unstaged a.ts", "file a.ts"]);
		expect(Object.keys(store.getState().files)).toEqual([id]);
		expect(store.getState().files[id]?.draft).toBe("typed\n");
		store.closeFile(id);
		expect(store.getState().dialog).toBeNull();
		expect(tabs(store)).toEqual(["diff unstaged a.ts"]);
		expect(store.getState().files[id]?.draft).toBe("typed\n");
		store.openFile(FEATURE.id, "a.ts");
		store.closeDiff(diffTab(store, "a.ts").id);
		expect(store.getState().dialog).toBeNull();
		expect(tabs(store)).toEqual(["file a.ts"]);
		expect(store.getState().files[id]?.draft).toBe("typed\n");
	});

	test("a diff compared with the base takes over no draft: closing the file tab asks", async () => {
		const { store, engine } = await started();
		engine.setFileChanges(FEATURE.path, [A, { ...A, change: { ...A.change, area: "base" } }]);
		store.openFile(FEATURE.id, "a.ts", undefined, undefined, { sticky: true });
		await store.compareChanges("base");
		await store.selectChangedFile(target("a.ts", "base"));
		await settle();
		const { id } = fileOf(store, "a.ts")!;
		store.changeDraft(id, "typed\n");
		store.closeFile(id);
		expect(store.getState().dialog).toEqual({ kind: "unsaved-file", file: id, then: { kind: "close" } });
	});

	test("closing the last tab, stepping to another file, and switching the comparison ask first", async () => {
		const { store } = await started();
		const id = await typedIn(store, "a.ts", "typed\n");
		const tab = diffTab(store, "a.ts").id;
		const asked = async (step: () => unknown, then: object, words: string) => {
			await step();
			expect(store.getState().dialog).toEqual({ kind: "unsaved-file", file: id, then: then as never });
			expect(describeUnsavedFileQuestion("a.ts", then as never).text).toBe(`a.ts has edits that are not saved. ${words} drops them unless you save first.`);
			expect(store.getState().shownDocs[FEATURE.id]).toBe(tab);
			await store.answerUnsavedFile("keep");
			expect(tabs(store)).toEqual(["diff unstaged a.ts"]);
			expect(store.getState().changes?.compared).toBe("uncommitted");
			expect(store.getState().files[id]?.draft).toBe("typed\n");
		};
		await asked(() => store.closeDiff(tab), { kind: "close-diff", tab }, "Closing it");
		await asked(() => store.stepChangedFile(1), { kind: "step", by: 1 }, "Opening the next file");
		await asked(() => store.stepChangedFile(-1), { kind: "step", by: -1 }, "Opening the previous file");
		await asked(() => store.compareChanges("base"), { kind: "compare", compare: "base" }, "Switching Compare with");
	});

	test("the answer takes the step: Discard drops the edits, and Save writes them first", async () => {
		const { store, engine } = await started();
		await typedIn(store, "a.ts", "typed\n");
		await store.stepChangedFile(1);
		await store.answerUnsavedFile("save");
		await settle();
		expect(tabs(store)).toEqual(["diff unstaged b.ts"]);
		expect(await engine.readWorktreeFile({ repository: REPO, worktree: FEATURE.path, path: "a.ts" })).toMatchObject({ content: { text: "typed\n" } });
		await typedIn(store, "b.ts", "dropped\n");
		store.closeDiff(diffTab(store, "b.ts").id);
		await store.answerUnsavedFile("discard");
		expect(tabs(store)).toEqual([]);
		expect(store.getState().files).toEqual({});
	});

	test("a file opened from the list opens beside a diff with unsaved edits", async () => {
		const { store } = await started();
		await typedIn(store, "a.ts", "typed\n");
		await store.selectChangedFile(target("b.ts"));
		expect(store.getState().dialog).toBeNull();
		expect(tabs(store)).toEqual(["diff unstaged a.ts", "diff unstaged b.ts"]);
	});

	test("a file that leaves the list keeps its tab and text, which closes once the edits are dropped", async () => {
		const { store, engine } = await started();
		const id = await typedIn(store, "a.ts", "typed\n");
		engine.setFileChanges(FEATURE.path, [B]);
		await readAgain(store);
		expect(tabs(store)).toEqual(["diff unstaged a.ts"]);
		expect(store.getState().files[id]?.draft).toBe("typed\n");
		store.discardEdits(id);
		expect(tabs(store)).toEqual([]);
	});

	test("Discard on a step is taken also when the file left the list and its tab closes with the edits", async () => {
		const { store, engine } = await started();
		await typedIn(store, "a.ts", "typed\n");
		engine.setFileChanges(FEATURE.path, [B]);
		await readAgain(store);
		await store.compareChanges("base");
		expect(store.getState().dialog).toMatchObject({ then: { kind: "compare", compare: "base" } });
		await store.answerUnsavedFile("discard");
		await settle();
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().changes?.compared).toBe("base");
		expect(tabs(store)).toEqual([]);
	});

	test("the question goes when the worktree of its file leaves the list", async () => {
		const { store, engine } = await started();
		await typedIn(store, "a.ts", "typed\n");
		store.closeDiff(diffTab(store, "a.ts").id);
		expect(store.getState().dialog?.kind).toBe("unsaved-file");
		engine.setRepositories(sampleRepositories.map(repository => ({ ...repository, worktrees: repository.worktrees.filter(worktree => worktree.id !== FEATURE.id) })));
		await store.reloadRepository(REPO);
		await settle();
		expect(store.getState().files).toEqual({});
		expect(store.getState().dialog).toBeNull();
	});

	test("a diff with unsaved edits follows its file to another group", async () => {
		const { store, engine } = await started();
		await typedIn(store, "a.ts", "typed\n");
		engine.setFileChanges(FEATURE.path, [{ ...A, change: { ...A.change, area: "staged" } }, B]);
		await readAgain(store);
		expect(tabs(store)).toEqual(["diff staged a.ts"]);
	});

	test("text changed on disk while typing is not written over without Save over it", async () => {
		const { store, engine } = await started();
		const id = await typedIn(store, "a.ts", "typed\n");
		engine.setWorktreeFile(FEATURE.path, "a.ts", "an agent's\n");
		expect(await store.saveFile(id)).toBe(false);
		expect(store.getState().files[id]).toMatchObject({ draft: "typed\n", saveProblem: { kind: "changed" } });
		expect(await store.saveFile(id, { overwrite: true })).toBe(true);
	});
});

describe("a staged file", () => {
	const STAGED = change("staged", "a.ts", "one\ntwo\n", "one\nTWO\n");
	const shown = (store: Store) => {
		const diff = store.getState().changes!.diff;
		return diff?.outcome === "read" && diff.diff.kind === "text" ? { lines: diff.diff.sections[0]!.hunks.flatMap(hunk => hunk.lines.map(line => line.text)), notStaged: diff.notStaged } : null;
	};

	test("a save lists it as unstaged too, and its staged diff shows both, or only what is staged when asked", async () => {
		const { store } = await started([STAGED]);
		const id = await typedIn(store, "a.ts", "one\nTWO\nthree\n", "staged");
		await store.saveFile(id);
		await readAgain(store);
		expect(store.getState().changes!.files!.map(file => file.area)).toEqual(["staged", "unstaged"]);
		expect(shown(store)).toEqual({ lines: ["one", "two", "TWO", "three"], notStaged: [3] });
		const tab = diffTab(store, "a.ts", "staged").id;
		store.changeDraft(id, "typed\n");
		await store.showStagedOnly(tab, true);
		expect(store.getState().diffs[tab]?.stagedOnly).toBeUndefined();
		store.discardEdits(id);
		await store.showStagedOnly(tab, true);
		expect(shown(store)).toEqual({ lines: ["one", "two", "TWO"], notStaged: undefined });
		await store.showStagedOnly(tab, false);
		expect(shown(store)?.notStaged).toEqual([3]);
	});
});

describe("whether a diff can be edited", () => {
	const file = (area: ChangeArea, kind: FileChange["kind"] = "modified"): FileChange => ({ area, kind, path: "a.ts", previousPath: null, added: 1, removed: 1, version: "" });
	const read = (patchOf: MockFileChange, area: ChangeArea = "unstaged"): FileDiffResult => {
		const lines = patchOf.patch.split("\n").slice(5, -1).map(line => ({ kind: line[0] === "+" ? "added" as const : line[0] === "-" ? "removed" as const : "context" as const, text: line.slice(1) }));
		let [old, now] = [0, 0];
		return { outcome: "read", file: file(area), diff: { kind: "text", sections: [{ header: [], hunks: [{ header: "@@ -1,2 +1,2 @@", lines: lines.map(line => ({ ...line, oldLine: line.kind === "added" ? null : ++old, newLine: line.kind === "removed" ? null : ++now })) }] }] } };
	};
	const view = (content: FileContent, draft: string | null = null) => ({ path: "a.ts", outside: false, draft, result: { outcome: "read" as const, path: "a.ts", content } }) as never;
	const text = (value: string): FileContent => ({ kind: "text", text: value, lines: 2 });
	const ask = (asked: Partial<Parameters<typeof diffEditing>[0]>) => diffEditing({ file: file("unstaged"), listed: [], compared: "uncommitted", result: read(A), view: view(text("one\nTWO\n")), stagedOnly: false, ...asked });

	test("a modified, staged, or untracked text file whose text the diff shows can be, once read", () => {
		for (const area of ["unstaged", "staged", "untracked"] as const) expect(ask({ file: file(area) })).toEqual({ kind: "edit" });
		expect(ask({ view: null })).toEqual({ kind: "reading" });
		expect(ask({ view: view(text("one\nother\n")) })).toEqual({ kind: "read-only", reason: NOT_THE_FILE });
	});

	test("the others say why, or nothing where a notice or the comparison does", () => {
		const reason = (asked: Partial<Parameters<typeof diffEditing>[0]>) => {
			const editing = ask(asked);
			return editing.kind === "read-only" ? editing.reason : editing.kind;
		};
		expect(reason({ file: file("unstaged", "deleted") })).toBe("The file is deleted, so there is nothing on disk to edit.");
		expect(reason({ file: file("conflicted", "conflicted") })).toBe("The file has merge conflicts. Resolve them first, or open it in your editor.");
		expect(reason({ file: file("unstaged", "type-changed") })).toBe("The file changed type, such as from a link to a plain file.");
		expect(reason({ file: file("staged"), listed: [file("staged"), file("unstaged", "deleted")] })).toBe("The file is deleted, so there is nothing on disk to edit.");
		expect(reason({ view: view(text("one\r\nTWO\n")) })).toContain("both CR LF and LF");
		expect(reason({ view: view({ kind: "too-large", bytes: 2_000_000, lines: null } as never) })).toBe(TOO_LARGE_TO_EDIT);
		expect(reason({ compared: "base", file: file("base") })).toBeNull();
		expect(reason({ stagedOnly: true, file: file("staged") })).toBeNull();
		expect(reason({ result: { outcome: "read", file: file("unstaged"), diff: { kind: "binary" } } })).toBeNull();
	});

	test("unsaved edits stay editable whatever happens to the diff", () => {
		expect(ask({ view: view(text("one\n"), "typed"), result: null })).toEqual({ kind: "edit" });
		// A file tab has them, so the comparison with the base stays read-only.
		expect(ask({ view: view(text("one\n"), "typed"), compared: "base" })).toEqual({ kind: "read-only", reason: null });
	});
});

describe("a file tab that steps onto a file open in its diff", () => {
	test("takes over that file with its unsaved edits, so there is one draft", async () => {
		const { store } = await started();
		const id = await typedIn(store, "b.ts", "typed\n");
		store.openFile(FEATURE.id, "a.ts", undefined, undefined, { from: { path: "a.ts", order: [{ path: "a.ts", line: null }, { path: "b.ts", line: null }] } });
		await settle();
		const a = Object.values(store.getState().files).find(view => view.path === "a.ts")!;
		store.stepFile(a.id, 1);
		await settle();
		expect(Object.values(store.getState().files).filter(view => view.path === "b.ts")).toMatchObject([{ id, draft: "typed\n" }]);
		expect(tabs(store).sort()).toEqual(["diff unstaged b.ts", "file b.ts"]);
		expect(store.getState().shownDocs[FEATURE.id]).toBe(id);
	});
});
