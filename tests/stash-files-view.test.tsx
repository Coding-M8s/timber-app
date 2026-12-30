import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { byPath, describeStashDialog, stashOutcome } from "../src/mainview/components/stash-files-dialog-parts";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type MockFileChange, sampleNewFilePatch, samplePatch } from "../src/mainview/engine/mock-file-changes";
import { createAppStore } from "../src/mainview/store/store";
import type { FileChange } from "../src/shared/file-changes";
import { fileIdOf, fileTabOf } from "./support/doc-tabs";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

const change = (area: FileChange["area"], kind: FileChange["kind"], path: string, previousPath: string | null = null): FileChange =>
	({ area, kind, path, previousPath, added: null, removed: null, version: "" });
const mock = (file: FileChange): MockFileChange => ({ change: file, patch: file.kind === "untracked" ? sampleNewFilePatch(file.path) : samplePatch(file.path) });
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

const FILES = [
	change("staged", "modified", "src/rules.ts"),
	change("unstaged", "modified", "src/rules.ts"),
	change("unstaged", "modified", "src/total.ts"),
	change("untracked", "untracked", "notes/todo.md"),
];

async function started(files: FileChange[] = FILES) {
	const engine = createMockEngine();
	engine.setFileChanges(FEATURE.path, files.map(mock));
	engine.readWorktreeFile = async request => ({ outcome: "read", path: request.path, content: { kind: "text", text: "on disk\n", lines: 1 } });
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	store.showSidePanel("changes");
	await store.readChanges(TIMBER, FEATURE.id);
	return { engine, store };
}

type Store = Awaited<ReturnType<typeof started>>["store"];
const listed = (store: Store) => (store.getState().changes?.files ?? []).map(file => `${file.area} ${file.path}`);
const picked = (store: Store, path: string) => store.getState().changes!.files!.filter(file => file.path === path);
/** What the dialog would show for `paths`, and so send. */
const look = (store: Store, paths: string[], message = "") => describeStashDialog({ worktree: FEATURE.id, files: paths.flatMap(path => picked(store, path).slice(0, 1)) }, store.getState(), FEATURE.branch!, message);
const stash = (store: Store, paths: string[], message = "") => {
	const shown = look(store, paths, message);
	return store.stashFiles(shown.files, message, shown.shown);
};

describe("how the Stash dialog ends", () => {
	test("a stash closes with a note; a refusal or failure can be tried again; a saved one cannot", () => {
		expect(stashOutcome({ outcome: "written", command: "git stash store" }, 2)).toEqual({ outcome: { ok: true, toast: "Stashed 2 files" }, saved: false });
		expect(stashOutcome({ outcome: "refused", message: "No." }, 1)).toEqual({ outcome: { ok: false, failure: { command: null, diagnostic: "No.", output: null } }, saved: false });
		expect(stashOutcome({ outcome: "failed", command: "git stash store", message: "No." }, 1).saved).toBe(false);
		expect(stashOutcome({ outcome: "saved-not-cleared", command: "git restore", message: "Kept." }, 1).saved).toBe(true);
		expect(stashOutcome(null, 1).outcome).toMatchObject({ ok: false });
	});
});

test("one line a path in the dialog keeps where a file was renamed from", () => {
	const renamed = change("staged", "renamed", "src/brackets.ts", "src/bands.ts");
	expect(byPath([renamed, change("unstaged", "modified", "src/brackets.ts")])).toEqual([renamed]);
});

describe("stashing from the Changes view", () => {
	test("the dialog shows the commands and the files, and says both sides of a file go", async () => {
		const { engine, store } = await started();
		store.openDialog({ kind: "stash-files", repository: TIMBER, worktree: FEATURE.id, files: picked(store, "src/rules.ts").slice(0, 1) });
		const markup = render(store);
		expect(markup).toContain("Stash 1 file");
		expect(markup).toContain("Message (optional)");
		expect(markup).toContain("src/rules.ts: the staged and the unstaged changes both go.");
		expect(markup).toContain("git restore --staged --worktree --source=HEAD -- src/rules.ts");
		expect(markup).toContain("git stash store -m");
		expect(engine.indexWrites()).toEqual([]);
	});

	test("a stash takes the files out of the list and puts a line in Stashes", async () => {
		const { store } = await started();
		const before = store.getState().stashWrites;
		expect((await stash(store, ["src/rules.ts", "notes/todo.md"], "for later"))?.outcome).toBe("written");
		expect(listed(store)).toEqual(["unstaged src/total.ts"]);
		expect(store.getState().stashWrites).toBe(before + 1);
		const stashes = await store.readStashes(FEATURE.id);
		expect(stashes.outcome === "read" && stashes.stashes[0]?.message).toEndWith(": for later");
	});

	test("a file open with unsaved edits is named, is not stashed with them, and keeps them", async () => {
		const { store } = await started();
		store.openFile(FEATURE.id, "src/total.ts");
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "unsaved text\n");
		expect(look(store, ["src/total.ts"]).unsaved).toEqual(["src/total.ts"]);
		store.openDialog({ kind: "stash-files", repository: TIMBER, worktree: FEATURE.id, files: picked(store, "src/total.ts") });
		expect(render(store)).toContain("Unsaved edits of src/total.ts are not saved to disk, so they are not stashed.");
		store.closeDialog();
		await stash(store, ["src/total.ts"]);
		await settle();
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("unsaved text\n");
	});

	test("a request that gets no answer may have stashed, so Stashes is read again and it is not offered as failed", async () => {
		const { engine, store } = await started();
		engine.stashFiles = () => Promise.reject(new Error("gone"));
		const before = store.getState().stashWrites;
		expect((await stash(store, ["src/total.ts"]))?.outcome).toBe("saved-not-cleared");
		expect(store.getState().stashWrites).toBe(before + 1);
	});

	test("conflicts, and files no longer listed, leave nothing to run", async () => {
		const { store } = await started([...FILES, change("conflicted", "conflicted", "src/rates.ts")]);
		expect(look(store, ["src/total.ts"])).toMatchObject({ command: "", problem: expect.stringContaining("in conflict") });
		expect(describeStashDialog({ worktree: FEATURE.id, files: [change("unstaged", "modified", "src/gone.ts")] }, store.getState(), FEATURE.branch!, "").problem).toContain("no longer what it was");
	});
});
