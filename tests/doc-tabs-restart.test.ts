import { beforeEach, describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { samplePatch } from "../src/mainview/engine/mock-file-changes";
import { type MockSessionStorage, memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { PANE_REPORT_MILLISECONDS } from "../src/mainview/store/pane-saves";
import { chipId, chipsOf, sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { type Layout, leaves, single } from "../src/mainview/tiling/layout";
import { forgetLayout, getLayout, host, layoutFollowing, setLayout, splitTab } from "../src/mainview/tiling/layout-state";
import type { FileChange } from "../src/shared/file-changes";
import type { Repository } from "../src/shared/model";
import { parseSavedSessions } from "../src/shared/saved-sessions";

// Kept file and diff tabs across a restart, quit to launch, through the mock engine (issue 909).

const settle = async (rounds = 8) => {
	for (let round = 0; round < rounds; round += 1) await Bun.sleep(0);
};
async function until(check: () => boolean, milliseconds = 1000): Promise<void> {
	const end = Date.now() + milliseconds;
	while (!check() && Date.now() < end) await Bun.sleep(1);
	if (!check()) throw new Error("did not happen in time");
}

const TIMBER = sampleRepositories[0]!.path;
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const tabsOf = (layout: Layout | undefined) => (layout ? leaves(layout.tree).map(pane => pane.tabs) : []);
const CHANGED: FileChange = { area: "unstaged", kind: "modified", path: "src/c.ts", previousPath: null, added: 1, removed: 1, version: "" };

beforeEach(() => {
	for (const worktree of sampleRepositories.flatMap(repository => repository.worktrees.map(candidate => candidate.id))) forgetLayout(worktree);
	host.worktree = null;
});

/** A store on the saved sessions in `storage`, with these files on the pretend disk, whose pane reports run only when `flush` asks. */
function run(storage: MockSessionStorage, files: readonly string[] = ["a.md", "b.txt", "c.txt"], repositories: Repository[] = sampleRepositories) {
	const engine = createMockEngine(repositories, undefined, { savedSessions: storage });
	for (const path of files) engine.setWorktreeFile(FEATURE.path, path, `${path}\n`);
	engine.setFileChanges(FEATURE.path, [{ change: CHANGED, patch: samplePatch("src/c.ts") }]);
	const reports: (() => void)[] = [];
	const store = createAppStore(engine, (task, milliseconds) => {
		if (milliseconds === PANE_REPORT_MILLISECONDS) reports.push(task);
		return () => void reports.splice(reports.indexOf(task) >>> 0, 1);
	});
	store.start();
	const flush = async () => {
		await settle();
		for (const task of reports.splice(0)) task();
		await settle();
	};
	const quit = async () => {
		await flush();
		if (!engine.requestQuit()) await store.confirmQuit();
		host.worktree = null;
	};
	return { engine, store, flush, quit };
}

type Store = ReturnType<typeof run>["store"];
const fileId = (store: Store, path: string) => Object.values(store.getState().files).find(view => view.worktree === FEATURE.id && view.path === path)?.id;

/** The first run: a shell, a.md and b.txt kept, b.txt split out to the right and shown, c.txt a preview tab; then quit. */
async function firstRun(storage: MockSessionStorage) {
	const { store, quit } = run(storage);
	await settle();
	store.select(FEATURE.id);
	await store.openTerminal({ repository: TIMBER, worktree: FEATURE.path, cols: 80, rows: 24 });
	await settle();
	store.openFile(FEATURE.id, "a.md", undefined, undefined, { sticky: true });
	store.openFile(FEATURE.id, "b.txt", undefined, undefined, { sticky: true });
	store.openFile(FEATURE.id, "c.txt");
	await settle();
	const shell = sessionsOf(store.getState(), FEATURE.id)[0]!.id;
	const [a, b, c] = ["a.md", "b.txt", "c.txt"].map(path => fileId(store, path)!);
	// What the mounted Workspace does with these tabs.
	setLayout(FEATURE.id, single("first", [shell, a!, b!, c!], b!));
	host.worktree = FEATURE.id;
	splitTab(b!, "right");
	store.openFile(FEATURE.id, "b.txt", undefined, undefined, { sticky: true });
	await quit();
}

describe("kept file and diff tabs across a restart", () => {
	test("are saved by path in their panes, with the tab that showed; a preview tab is not", async () => {
		const storage = memorySessionStorage();
		await firstRun(storage);
		const read = parseSavedSessions(storage.read()!);
		const panes = read.ok ? read.saved.worktrees[FEATURE.id]!.panes : undefined;
		expect(panes?.tree).toEqual({ axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0, { file: "a.md" }], active: expect.anything() }, { tabs: [{ file: "b.txt" }], active: { file: "b.txt" } }] });
		expect(panes?.shownDoc).toEqual({ file: "b.txt" });
		expect(storage.read()).not.toContain("c.txt");
	});

	test("come back in their panes and places after a restart, with the same tab showing, read from the disk", async () => {
		const storage = memorySessionStorage();
		await firstRun(storage);
		forgetLayout(FEATURE.id);
		const { store } = run(storage);
		await until(() => chipsOf(store.getState(), FEATURE.id).length === 1 && fileId(store, "b.txt") !== undefined);
		await settle();
		const chip = chipId(chipsOf(store.getState(), FEATURE.id)[0]!);
		const [a, b] = [fileId(store, "a.md")!, fileId(store, "b.txt")!];
		expect(tabsOf(getLayout(FEATURE.id))).toEqual([[chip, a], [b]]);
		expect(store.getState().shownDocs[FEATURE.id]).toBe(b);
		expect(fileId(store, "c.txt")).toBeUndefined();
		await until(() => store.getState().files[b]?.result?.outcome === "read");
		expect(store.getState().files[a]?.preview).toBe(false);
		expect(store.getState().files[a]?.draft).toBeNull();
	});

	test("a file that is gone is left out with no word of it, and the next save forgets it", async () => {
		const storage = memorySessionStorage();
		await firstRun(storage);
		forgetLayout(FEATURE.id);
		const { store, quit } = run(storage, ["b.txt"]);
		await until(() => fileId(store, "b.txt") !== undefined);
		await until(() => fileId(store, "a.md") === undefined);
		await settle();
		const chip = chipId(chipsOf(store.getState(), FEATURE.id)[0]!);
		const b = fileId(store, "b.txt")!;
		// As the mounted Workspace makes the layout follow the tabs there are.
		expect(tabsOf(layoutFollowing(getLayout(FEATURE.id), [chip, b], b))).toEqual([[chip], [b]]);
		expect(store.getState().toasts ?? []).toEqual([]);
		await quit();
		expect(storage.read()).not.toContain("a.md");
	});

	test("the shown file that is gone gives way to another tab, with no word of it", async () => {
		const storage = memorySessionStorage();
		await firstRun(storage);
		forgetLayout(FEATURE.id);
		const { store } = run(storage, ["a.md"]);
		await until(() => fileId(store, "a.md") !== undefined && fileId(store, "b.txt") === undefined);
		await settle();
		expect(store.getState().shownDocs[FEATURE.id]).toBeUndefined();
		expect(store.getState().toasts ?? []).toEqual([]);
	});

	test("a diff tab comes back in its pane, and leaves with no word of it when its change is gone", async () => {
		const storage = memorySessionStorage();
		const diff = { diff: { area: "unstaged", path: "src/c.ts", previousPath: null } };
		storage.write(JSON.stringify({ version: 1, worktrees: { [FEATURE.id]: { shown: 0, sessions: [], panes: { tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [{ file: "a.md" }], active: { file: "a.md" } }, { tabs: [diff], active: diff }] }, shownDoc: diff } } } }));
		const { engine, store } = run(storage);
		await until(() => Object.keys(store.getState().diffs).length === 1);
		await settle();
		const id = Object.keys(store.getState().diffs)[0]!;
		expect(tabsOf(getLayout(FEATURE.id))).toEqual([[fileId(store, "a.md")!], [id]]);
		expect(store.getState().shownDocs[FEATURE.id]).toBe(id);
		engine.setFileChanges(FEATURE.path, []);
		await store.readChanges(TIMBER, FEATURE.id);
		await settle();
		expect(store.getState().diffs).toEqual({});
		expect(store.getState().toasts ?? []).toEqual([]);
	});

	test("a diff tab whose change was gone before the launch closes at the first read of the changes, with no word of it", async () => {
		const storage = memorySessionStorage();
		const gone = { diff: { area: "unstaged", path: "src/gone.ts", previousPath: null } };
		storage.write(JSON.stringify({ version: 1, worktrees: { [FEATURE.id]: { shown: 0, sessions: [], panes: { tree: { tabs: [{ file: "a.md" }, gone], active: gone }, shownDoc: gone } } } }));
		const { store } = run(storage);
		await until(() => Object.keys(store.getState().diffs).length === 1);
		await store.readChanges(TIMBER, FEATURE.id);
		await settle();
		expect(store.getState().diffs).toEqual({});
		expect(store.getState().shownDocs[FEATURE.id]).toBe(fileId(store, "a.md"));
		expect(store.getState().toasts ?? []).toEqual([]);
	});

	test("a missing, damaged, or newer save opens no tab and says nothing", async () => {
		for (const text of [null, "{", JSON.stringify({ version: 99, worktrees: {} })]) {
			const storage = memorySessionStorage();
			if (text !== null) storage.write(text);
			const { store } = run(storage);
			await settle();
			store.select(FEATURE.id);
			await settle();
			expect(store.getState().files).toEqual({});
			expect(store.getState().diffs).toEqual({});
			expect(store.getState().toasts ?? []).toEqual([]);
		}
	});

	test("a worktree with only kept tabs is saved, and its saved tabs go when the worktree is gone", async () => {
		const storage = memorySessionStorage();
		const first = run(storage);
		await settle();
		first.store.select(FEATURE.id);
		first.store.openFile(FEATURE.id, "a.md", undefined, undefined, { sticky: true });
		await settle();
		setLayout(FEATURE.id, single("only", [fileId(first.store, "a.md")!], fileId(first.store, "a.md")!));
		await first.quit();
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && read.saved.worktrees[FEATURE.id]).toEqual({ shown: 0, sessions: [], panes: { tree: { tabs: [{ file: "a.md" }], active: { file: "a.md" } }, shownDoc: { file: "a.md" } } });
		// The next launch lists the repository without the worktree.
		forgetLayout(FEATURE.id);
		const without = sampleRepositories.map(repository => (repository.path === TIMBER ? { ...repository, worktrees: repository.worktrees.filter(worktree => worktree.id !== FEATURE.id) } : repository));
		const second = run(storage, [], without);
		await settle();
		await second.quit();
		const after = parseSavedSessions(storage.read()!);
		expect(after.ok && after.saved.worktrees[FEATURE.id]).toBeUndefined();
	});
});
