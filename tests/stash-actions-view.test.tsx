import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { factsBody, readFacts } from "../src/mainview/components/FactsSection";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type MockFileChange, samplePatch } from "../src/mainview/engine/mock-file-changes";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import type { Stash } from "../src/shared/repository-facts";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const REPOSITORY = sampleRepositories[0]!;
const FEATURE = REPOSITORY.worktrees[1]!;
const TOTAL: MockFileChange = { change: { area: "unstaged", kind: "modified", path: "src/total.ts", previousPath: null, added: null, removed: null, version: "" }, patch: samplePatch("src/total.ts") };

async function started(files: MockFileChange[] = [TOTAL]) {
	const engine = createMockEngine();
	engine.setFileChanges(FEATURE.path, files);
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	store.showSidePanel("changes");
	await store.readChanges(REPOSITORY.path, FEATURE.id);
	const stashes = async (): Promise<Stash[]> => {
		const read = await engine.readStashes({ repository: REPOSITORY.path, worktree: FEATURE.path });
		if (read.outcome !== "read") throw new Error(read.message);
		return read.stashes;
	};
	return { engine, store, stashes };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

describe("acting on a stash from the Changes view", () => {
	test("each row has its message and branch apart, Pop, and a menu, under a note that worktrees share them", async () => {
		const { store } = await started();
		const markup = renderToStaticMarkup(<StoreProvider store={store}>{factsBody(await readFacts(store, "stashes", FEATURE.id), { repository: REPOSITORY, worktree: FEATURE })}</StoreProvider>);
		expect(markup).toContain('<span class="facts-name">try the lanes as a canvas</span>');
		expect(markup).toMatch(/class="facts-meta stash-branch"><span class="visually-hidden">, on <\/span>/);
		expect(markup).toContain('aria-label="Pop stash@{0}"');
		expect(markup.match(/class="facts-row" title="[^"]*" aria-keyshortcuts="Shift\+F10 ContextMenu"[^>]*aria-haspopup="menu"/g)).toHaveLength(2);
		expect(markup).toContain("All worktrees of this repository share these stashes.");
	});

	test("the dialog names the worktree and shows the commands, and Drop says no file changes", async () => {
		const { store, stashes } = await started();
		const stash = (await stashes())[0]!;
		store.openDialog({ kind: "stash-action", repository: REPOSITORY.path, worktree: FEATURE.id, action: "pop", stash });
		const popping = render(store);
		expect(popping).toContain("Pop stash@{0}");
		expect(popping).toContain(`into ${FEATURE.branch}.`);
		expect(popping).toContain(`git stash apply --index ${stash.hash}\ngit stash drop &#x27;stash@{0}&#x27;`);
		expect(popping).toContain(`git stash apply ${stash.hash} runs in place of the first command.`);
		store.closeDialog();
		store.openDialog({ kind: "stash-action", repository: REPOSITORY.path, worktree: FEATURE.id, action: "drop", stash });
		const dropping = render(store);
		expect(dropping).toContain("No file of any worktree changes");
		expect(dropping).not.toContain("runs in place of");
		expect(dropping).toContain('class="button danger"');
	});

	test("a Pop takes the stash from the list and reads Stashes again, and nothing is sent for another worktree", async () => {
		const { store, stashes } = await started();
		const [first] = await stashes();
		expect(await store.stashAction(REPOSITORY.worktrees[0]!.id, "pop", first!)).toBeNull();
		const writes = store.getState().stashWrites;
		expect(await store.stashAction(FEATURE.id, "pop", first!)).toMatchObject({ outcome: "done", note: null });
		expect(store.getState().stashWrites).toBe(writes + 1);
		expect((await stashes()).map(stash => stash.index)).toEqual([0]);
		expect(await store.stashAction(FEATURE.id, "drop", first!)).toMatchObject({ outcome: "refused" });
	});

	test("an engine that does not answer says the action may have run", async () => {
		const { engine, store, stashes } = await started();
		engine.stashAction = () => Promise.reject(new Error("gone"));
		const result = await store.stashAction(FEATURE.id, "apply", (await stashes())[0]!);
		expect(result).toMatchObject({ outcome: "failed", message: expect.stringContaining("It may have run") });
	});

	test("an apply reads the open files again, keeping unsaved edits, and a refused one reads none", async () => {
		const { engine, store, stashes } = await started();
		let text = "on disk\n";
		let reads = 0;
		engine.readWorktreeFile = async request => {
			reads += 1;
			return { outcome: "read", path: request.path, content: { kind: "text", text, lines: 1 } };
		};
		store.openFile(FEATURE.id, "src/other.ts");
		await settle();
		const id = Object.keys(store.getState().files)[0]!;
		store.changeDraft(id, "typed\n");
		const opened = reads;
		const [first] = await stashes();
		expect(await store.stashAction(FEATURE.id, "apply", { index: 0, hash: "f".repeat(40) })).toMatchObject({ outcome: "refused" });
		await settle();
		expect(reads).toBe(opened);
		text = "changed\n";
		await store.stashAction(FEATURE.id, "apply", first!);
		await settle();
		expect(reads).toBeGreaterThan(opened);
		expect(store.getState().files[id]!.draft).toBe("typed\n");
	});
});

