import { describe, expect, test } from "bun:test";
import { browserSampleTags, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { nestedRowsOf } from "../src/mainview/agent-worktree-rows";
import { createAppStore } from "../src/mainview/store/store";
import type { SidebarTags } from "../src/shared/worktree-tags";

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};
// A linked worktree the sample gives no tag, so Work.
const [repository, worktree] = sampleRepositories.filter(candidate => candidate.available).flatMap(candidate =>
	candidate.worktrees.filter(each => !each.primary && browserSampleTags.sidebarTags.worktrees[candidate.path]?.[each.path] === undefined).map(each => [candidate, each] as const))[0]!;
const tagOf = (tags: SidebarTags) => tags.worktrees[repository.path]?.[worktree.path];

async function started() {
	const engine = createMockEngine(sampleRepositories, undefined, { sidebar: browserSampleTags });
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store };
}

describe("the window hearing the sidebar change", () => {
	test("a tag another side set shows at once", async () => {
		const { engine, store } = await started();
		expect(tagOf(store.getState().sidebarTags)).toBeUndefined();
		// Not through the store: as a phone's setWorktreeTag reaches the main process.
		await engine.setWorktreeTag({ repository: repository.path, worktree: worktree.path, tag: "tag-3" });
		expect(tagOf(store.getState().sidebarTags)).toBe("tag-3");
	});

	test("a header color another side set shows too", async () => {
		const { engine, store } = await started();
		await engine.setHeaderColor({ kind: "repository", path: repository.path }, 5);
		expect(store.getState().sidebarTags.repositories[repository.path]).toBe(5);
	});

	test("a read of the tags asked for before the event never replaces it", async () => {
		const engine = createMockEngine(sampleRepositories, undefined, { sidebar: browserSampleTags });
		const older = await engine.listSidebarTags();
		let open!: () => void;
		const gate = new Promise<void>(resolve => (open = resolve));
		// The first read waits, and answers with the tags as they were.
		engine.listSidebarTags = async () => {
			await gate;
			return older;
		};
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		// The change reaches the window while the read is still on its way.
		await engine.setWorktreeTag({ repository: repository.path, worktree: worktree.path, tag: "tag-3" });
		expect(tagOf(store.getState().sidebarTags)).toBe("tag-3");
		open();
		await settle();
		expect(tagOf(store.getState().sidebarTags)).toBe("tag-3");
	});
});

describe("the window hearing that a phone changed the pull requests", () => {
	test("it reads that repository's pull requests again", async () => {
		const { engine, store } = await started();
		const asked: string[] = [];
		const read = engine.readPullRequests.bind(engine);
		engine.readPullRequests = repositoryPath => {
			asked.push(repositoryPath);
			return read(repositoryPath);
		};
		engine.announcePullRequestsChange(repository.path);
		await settle();
		expect(asked).toEqual([repository.path]);
		expect(store.getState().pullRequests[repository.path]).toBeDefined();
	});
});

describe("rows grouped by tag (issue 1526)", () => {
	const REPOSITORY = sampleRepositories[0]!.path;
	const [a, b, c, d] = sampleRepositories[0]!.worktrees.map(each => each.path) as [string, string, string, string];
	const topOf = (store: ReturnType<typeof createAppStore>) => {
		const state = store.getState();
		return nestedRowsOf(state, state.repositories.find(each => each.path === REPOSITORY)!).top.map(each => each.path);
	};
	const RELEASE = { id: "tag-1", name: "Release", color: 3 as const };

	/** A store over an engine with a Release tag and nothing tagged: every row is Work. */
	async function untagged() {
		const engine = createMockEngine(sampleRepositories);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.savePreferences({ tags: [...store.getState().preferences.tags, RELEASE] });
		return { engine, store };
	}

	test("a tag set here or by a phone moves the row at once, and the selected row stays selected", async () => {
		const { engine, store } = await untagged();
		expect(topOf(store)).toEqual([a, b, c, d]);
		const { selection } = store.getState();
		await store.setWorktreeTag(REPOSITORY, a, "tag-1");
		expect(topOf(store)).toEqual([b, c, d, a]);
		// Not through the store: as a phone's setWorktreeTag reaches the main process.
		await engine.setWorktreeTag({ repository: REPOSITORY, worktree: b, tag: "review" });
		expect(topOf(store)).toEqual([c, d, b, a]);
		expect(store.getState().selection).toEqual(selection);
	});

	test("a tag removed in Settings puts its rows among Work's, in the saved order", async () => {
		const { store } = await untagged();
		await store.setWorktreeTag(REPOSITORY, b, "tag-1");
		expect(topOf(store)).toEqual([a, c, d, b]);
		await store.savePreferences({ tags: store.getState().preferences.tags.filter(tag => tag.id !== RELEASE.id) });
		expect(topOf(store)).toEqual([a, b, c, d]);
	});

	test("a move stays in the pin's and the tag's group, and the order in each is there after a restart", async () => {
		const { engine, store } = await untagged();
		await store.setWorktreeTag(REPOSITORY, a, "review");
		await store.setWorktreeTag(REPOSITORY, c, "review");
		expect(topOf(store)).toEqual([b, d, a, c]);
		await store.moveWorktree(REPOSITORY, b, a);
		await store.stepWorktree(REPOSITORY, d, 1);
		await store.stepWorktree(REPOSITORY, a, -1);
		expect(topOf(store)).toEqual([b, d, a, c]);
		await store.moveWorktree(REPOSITORY, b, null);
		await store.stepWorktree(REPOSITORY, c, -1);
		expect(topOf(store)).toEqual([d, b, c, a]);
		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle();
		expect(topOf(again)).toEqual([d, b, c, a]);
		// Pinned, a row is among the pinned ones, by tag too.
		store.setPinned(REPOSITORY, a, true);
		store.setPinned(REPOSITORY, b, true);
		expect(topOf(store)).toEqual([b, a, d, c]);
		await store.stepWorktree(REPOSITORY, a, -1);
		await store.stepWorktree(REPOSITORY, a, 1);
		expect(topOf(store)).toEqual([b, a, d, c]);
	});
});
