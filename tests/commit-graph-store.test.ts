import { describe, expect, test } from "bun:test";
import { HISTORY_PAGE } from "../src/shared/commit-history";
import { sectionFolded } from "../src/shared/layout";
import { modifiedSample, untrackedSample } from "../src/mainview/engine/mock-file-changes";
import { createMockHistory } from "../src/mainview/engine/mock-history";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { BRANCH_GRAPH, docsOf, shownDoc } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";

const settle = () => Bun.sleep(0);
const REPOSITORY = sampleRepositories[0]!;
const FEATURE = REPOSITORY.worktrees[1]!;

async function started() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	return { engine, store };
}

/** The feature worktree's first page, read through the store, and a commit of it with files. */
async function firstPage(store: Awaited<ReturnType<typeof started>>["store"]) {
	const page = await store.readHistory(FEATURE.id, BRANCH_GRAPH, null, 0);
	if (page.outcome !== "read") throw new Error(`No history: ${page.outcome}`);
	const commit = page.commits[0]!;
	const files = await store.readCommitFiles(FEATURE.id, commit.hash);
	if (files.outcome !== "read" || files.files.length < 2) throw new Error("The first commit should have two files or more");
	return { page, commit, files: files.files };
}

describe("the commit graph in the store (issue 836)", () => {
	test("the graph starts open on This branch, and the sections under it folded; both are kept as chosen", async () => {
		const { store } = await started();
		expect(store.getState().graphChoices[FEATURE.id]).toBeUndefined();
		expect(sectionFolded(store.getState().layout, "graph")).toBe(false);
		expect(sectionFolded(store.getState().layout, "branches")).toBe(true);
		store.setSectionFolded("graph", true);
		store.setSectionFolded("stashes", false);
		expect(sectionFolded(store.getState().layout, "graph")).toBe(true);
		expect(sectionFolded(store.getState().layout, "stashes")).toBe(false);
		store.setGraphChoice(FEATURE.id, { scope: "ref", ref: "spare" });
		const before = store.getState();
		// The same choice again changes nothing.
		store.setGraphChoice(FEATURE.id, { scope: "ref", ref: "spare" });
		expect(store.getState()).toBe(before);
		expect(store.getState().graphChoices[FEATURE.id]).toEqual({ scope: "ref", ref: "spare" });
	});

	test("commit details on hover that could not be turned off stay on, and a toast says why (issue 1214)", async () => {
		const { engine, store } = await started();
		engine.failPreferenceSaves("The disk is full.");
		await store.setCommitDetailsOnHover(false);
		expect(store.getState().preferences.commitDetailsOnHover).toBe(true);
		expect(store.getState().toasts.at(-1)?.text).toBe("Could not turn commit details on hover off. The disk is full.");
	});

	test("a restarted store has the parts as they were folded, and the defaults for the ones never touched", async () => {
		const { engine, store } = await started();
		store.setSectionFolded("graph", true);
		store.setSectionFolded("branches", false);
		store.setSectionFolded("remotes", false);
		store.setSectionFolded("remotes", true);
		await settle();
		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle();
		const folded = (["graph", "branches", "stashes", "remotes", "repository"] as const).map(section => sectionFolded(again.getState().layout, section));
		expect(folded).toEqual([true, false, true, true, true]);
		again.setSectionFolded("graph", false);
		await settle();
		expect((await engine.loadLayout()).foldedSections).toEqual({ graph: false, branches: false, remotes: true });
	});

	test("choosing what a part already shows saves nothing", async () => {
		const { store } = await started();
		const before = store.getState();
		store.setSectionFolded("graph", false);
		store.setSectionFolded("stashes", true);
		expect(store.getState()).toBe(before);
	});

	test("the history is read a page at a time from the tips the first page pinned", async () => {
		const { engine, store } = await started();
		const { page } = await firstPage(store);
		expect(page.commits).toHaveLength(HISTORY_PAGE);
		expect(page.more).toBe(true);
		const next = await store.readHistory(FEATURE.id, BRANCH_GRAPH, page.tips, page.commits.length);
		expect(next.outcome === "read" && next.commits[0]!.hash).not.toBe(page.commits[0]!.hash);
		expect(engine.historyRequests().at(-1)).toMatchObject({ worktree: FEATURE.path, scope: "branch", tips: page.tips, skip: HISTORY_PAGE });
	});

	test("a worktree no longer listed reads nothing", async () => {
		const { engine, store } = await started();
		const asked = engine.historyRequests().length;
		expect(await store.readHistory("gone", BRANCH_GRAPH, null, 0)).toMatchObject({ outcome: "not-listed" });
		expect(await store.readCommitFiles("gone", "a".repeat(40))).toMatchObject({ outcome: "not-listed" });
		for (const read of [store.readLocalBranches("gone"), store.readStashes("gone"), store.readRemoteBranches("gone"), store.readRepositoryCounts("gone")]) expect(await read).toMatchObject({ outcome: "not-listed" });
		expect(engine.factsRequests()).toEqual([]);
		expect(engine.historyRequests()).toHaveLength(asked);
	});

	test("a file of a commit opens in a preview tab, which the next file replaces; a double click keeps it", async () => {
		const { store } = await started();
		const { commit, files } = await firstPage(store);
		await store.openCommitFile(FEATURE.id, commit, files, files[0]!);
		let state = store.getState();
		const [tab] = Object.values(state.commitDiffs);
		expect(tab).toMatchObject({ worktree: FEATURE.id, commit: { hash: commit.hash }, file: files[0], preview: true, diff: { outcome: "read" } });
		expect(shownDoc(state, FEATURE.id)).toMatchObject({ kind: "commit", diff: { id: tab!.id } });
		expect(state.tab).toBe("workspace");

		await store.openCommitFile(FEATURE.id, commit, files, files[1]!);
		state = store.getState();
		expect(Object.keys(state.commitDiffs)).toEqual([tab!.id]);
		expect(state.commitDiffs[tab!.id]!.file).toEqual(files[1]!);

		await store.openCommitFile(FEATURE.id, commit, files, files[0]!, true);
		state = store.getState();
		expect(docsOf(state, FEATURE.id).filter(doc => doc.kind === "commit").map(doc => doc.diff.preview)).toEqual([true, false]);
	});

	test("with Always open a new tab, each file of a commit keeps a tab, and one with a tab shows it (issue 910)", async () => {
		const { store } = await started();
		await store.savePreferences({ fileOpensIn: "tab" });
		const { commit, files } = await firstPage(store);
		await store.openCommitFile(FEATURE.id, commit, files, files[0]!);
		await store.openCommitFile(FEATURE.id, commit, files, files[1]!);
		const kept = () => docsOf(store.getState(), FEATURE.id).filter(doc => doc.kind === "commit").map(doc => `${doc.diff.file.path} ${doc.diff.preview}`);
		expect(kept()).toEqual([`${files[0]!.path} false`, `${files[1]!.path} false`]);
		await store.openCommitFile(FEATURE.id, commit, files, files[0]!);
		expect(kept()).toHaveLength(2);
		expect(shownDoc(store.getState(), FEATURE.id)).toMatchObject({ kind: "commit", diff: { file: files[0] } });
	});

	test("with Always open a new tab, a step to the next file of a commit stays in its tab (issue 910)", async () => {
		const { store } = await started();
		await store.savePreferences({ fileOpensIn: "tab" });
		const { commit, files } = await firstPage(store);
		await store.openCommitFile(FEATURE.id, commit, files, files[0]!);
		const [id] = Object.keys(store.getState().commitDiffs);
		await store.stepCommitFile(id!, 1);
		expect(Object.values(store.getState().commitDiffs).map(tab => [tab.id, tab.file.path, tab.preview])).toEqual([[id!, files[1]!.path, false]]);
	});

	test("a file or a changed file's diff opened over a commit's preview tab takes its place", async () => {
		const { store } = await started();
		const { commit, files } = await firstPage(store);
		await store.openCommitFile(FEATURE.id, commit, files, files[0]!);
		const id = Object.keys(store.getState().commitDiffs)[0]!;
		await store.openFile(FEATURE.id, "README.md");
		const state = store.getState();
		expect(state.commitDiffs).toEqual({});
		expect(docsOf(state, FEATURE.id).map(doc => `${doc.kind} ${doc.kind === "file" ? doc.view.id : doc.diff.id}`)).toEqual([`file ${id}`]);
	});

	test("Previous file and Next file go round the commit's files in the same tab, and Close takes the tab away", async () => {
		const { store } = await started();
		const { commit, files } = await firstPage(store);
		await store.openCommitFile(FEATURE.id, commit, files, files[0]!, true);
		const id = Object.keys(store.getState().commitDiffs)[0]!;
		expect(await store.stepCommitFile(id, -1)).toEqual(files.at(-1)!);
		expect(store.getState().commitDiffs[id]).toMatchObject({ file: files.at(-1), preview: false, diff: { outcome: "read" } });
		expect(await store.stepCommitFile(id, 1)).toEqual(files[0]!);
		expect(Object.keys(store.getState().commitDiffs)).toEqual([id]);
		store.closeCommitDiff(id);
		expect(store.getState().commitDiffs).toEqual({});
		expect(shownDoc(store.getState(), FEATURE.id)).toBeNull();
	});

	test("Branches, Stashes, Remotes, and Repository are each read by themselves", async () => {
		const { engine, store } = await started();
		const branches = await store.readLocalBranches(FEATURE.id);
		if (branches.outcome !== "read") throw new Error(branches.message);
		expect(branches.branches.map(branch => branch.name)).toContain(FEATURE.branch!);
		expect(engine.factsRequests()).toEqual(["readLocalBranches"]);
		const stashes = await store.readStashes(FEATURE.id);
		expect(stashes.outcome === "read" && stashes.stashes.length).toBeGreaterThan(0);
		expect(await store.readRepositoryCounts(FEATURE.id)).toMatchObject({ outcome: "read", counts: { localBranches: branches.branches.length } });
		expect(await store.readRemoteBranches(FEATURE.id)).toMatchObject({ outcome: "read", remotes: [{ name: "origin" }] });
		expect(engine.factsRequests()).toEqual(["readLocalBranches", "readStashes", "readRepositoryCounts", "readRemoteBranches"]);
	});

	/** A stash of a staged and edited file, another, and two untracked ones, one at a tracked file's path, as after `git rm --cached`. */
	async function stashed() {
		const { engine, store } = await started();
		engine.addStash(REPOSITORY.path, "On main: both", [
			modifiedSample("src/a.ts"), modifiedSample("src/b.ts"), untrackedSample("src/a.ts", "again"), untrackedSample("src/new.ts", "new"),
		]);
		const read = await store.readStashes(FEATURE.id);
		if (read.outcome !== "read") throw new Error(read.message);
		const stash = read.stashes[0]!;
		const files = await store.readStashFiles(FEATURE.id, stash.hash);
		if (files.outcome !== "read") throw new Error(files.message);
		const commit = { hash: stash.hash, subject: "both", stash: true as const };
		return { engine, store, stash, commit, files: files.files };
	}

	test("a stash's files are its tracked changes and then its untracked ones, which diff from their own commit (issue 1609)", async () => {
		const { store, stash, commit, files } = await stashed();
		expect(files.map(file => [file.path, file.kind, file.from])).toEqual([
			["src/a.ts", "modified", undefined], ["src/b.ts", "modified", undefined], ["src/a.ts", "added", stash.untracked!], ["src/new.ts", "added", stash.untracked!],
		]);
		await store.openCommitFile(FEATURE.id, commit, files, files[2]!);
		const [tab] = Object.values(store.getState().commitDiffs);
		const lines = () => {
			const diff = store.getState().commitDiffs[tab!.id]!.diff;
			return diff?.outcome === "read" && diff.diff.kind === "text" ? diff.diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines.map(line => line.text))) : diff;
		};
		expect(lines()).toEqual(["again"]);
		// The same path as a tracked change is another file.
		expect(await store.stepCommitFile(tab!.id, 1)).toEqual(files[3]!);
		expect(lines()).toEqual(["new"]);
		expect(await store.stepCommitFile(tab!.id, 1)).toEqual(files[0]!);
		expect(lines()).toContain("export const retries = 5;");
		await store.stepCommitFile(tab!.id, -1);
		expect(await store.stepCommitFile(tab!.id, -1)).toEqual(files[2]!);
	});

	test("a stash of only untracked files lists them", async () => {
		const { engine, store } = await started();
		engine.addStash(REPOSITORY.path, "On main: new only", [untrackedSample("src/new.ts", "new")]);
		const read = await store.readStashes(FEATURE.id);
		if (read.outcome !== "read") throw new Error(read.message);
		expect(await store.readStashFiles(FEATURE.id, read.stashes[0]!.hash)).toMatchObject({ outcome: "read", files: [{ path: "src/new.ts" }], more: false });
	});

	test("files cut from either of a stash's two lists are said", async () => {
		const { engine, store, stash } = await stashed();
		const own = engine.readCommitFiles.bind(engine);
		for (const cut of [stash.hash, stash.untracked!]) {
			engine.readCommitFiles = async request => {
				const answer = await own(request);
				return answer.outcome === "read" && request.commit === cut ? { ...answer, more: true } : answer;
			};
			expect(await store.readStashFiles(FEATURE.id, stash.hash)).toMatchObject({ more: true });
		}
	});

	test("a stash dropped meanwhile says so for its files, a file opened, and one opened before, though its commit still reads", async () => {
		const { engine, store, stash, commit, files } = await stashed();
		await store.openCommitFile(FEATURE.id, commit, files, files[0]!, true);
		const id = Object.keys(store.getState().commitDiffs)[0]!;
		engine.dropStash(REPOSITORY.path, 0);
		expect(await engine.readCommitFiles({ repository: REPOSITORY.path, worktree: FEATURE.path, commit: stash.hash })).toMatchObject({ outcome: "read" });
		const gone = { outcome: "failed", message: "This stash is no longer in the list: it was dropped or popped since the list was read." } as const;
		expect(await store.readStashFiles(FEATURE.id, stash.hash)).toEqual(gone);
		await store.openCommitFile(FEATURE.id, commit, files, files[0]!);
		expect(store.getState().commitDiffs[id]!.diff).toEqual(gone);
		await store.stepCommitFile(id, 1);
		expect(store.getState().commitDiffs[id]!.diff).toEqual(gone);
	});

	test("a list of stashes that cannot be read says why, not that the stash is gone", async () => {
		const { engine, store, stash } = await stashed();
		engine.readStashes = async () => ({ outcome: "failed", message: "Git took too long." });
		expect(await store.readStashFiles(FEATURE.id, stash.hash)).toEqual({ outcome: "failed", message: "Git took too long." });
		expect(await store.readStashFiles("gone", stash.hash)).toMatchObject({ outcome: "not-listed" });
	});

	test("branches with no commit of their own keep their order from one read to the next", async () => {
		let time = Date.now();
		const spare = ["one", "two", "three"].map(selector => ({ kind: "local" as const, selector }));
		const history = createMockHistory({
			listed: () => ({ ok: true, worktree: FEATURE }),
			repository: () => sampleRepositories[0],
			branches: () => spare,
			remotes: async () => [],
			now: () => (time += 1000),
		});
		const read = async () => {
			const found = await history.readLocalBranches({ repository: sampleRepositories[0]!.path, worktree: FEATURE.path });
			return found.outcome === "read" ? found.branches.map(branch => branch.name) : found.message;
		};
		expect(await read()).toEqual(["one", "two", "three"]);
		expect(await read()).toEqual(["one", "two", "three"]);
	});

	test("remotes that could not be read say why, not that there are none", async () => {
		const { engine, store } = await started();
		engine.readRemoteBranches = async () => { throw new Error("Git is missing"); };
		expect(await store.readRemoteBranches(FEATURE.id)).toEqual({ outcome: "failed", message: expect.stringContaining("Git is missing") });
	});
});
