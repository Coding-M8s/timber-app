import { describe, expect, test } from "bun:test";
import { browserSampleTags, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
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
