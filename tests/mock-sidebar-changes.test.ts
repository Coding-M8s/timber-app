import { describe, expect, test } from "bun:test";
import { browserSampleTags, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import type { SidebarState } from "../src/shared/sidebar-state";

const repository = sampleRepositories.find(candidate => candidate.available && candidate.worktrees.length > 1)!;
const worktree = repository.worktrees.find(candidate => !candidate.primary)!;

function setup() {
	const engine = createMockEngine(sampleRepositories, undefined, { sidebar: browserSampleTags });
	const heard: SidebarState[] = [];
	const stop = engine.onSidebarChanged(state => void heard.push(state));
	return { engine, heard, stop };
}

describe("the mock engine telling the sidebar's state", () => {
	test("a tag set is told, with the state that holds it", async () => {
		const { engine, heard } = setup();
		await engine.setWorktreeTag({ repository: repository.path, worktree: worktree.path, tag: "tag-3" });
		expect(heard).toHaveLength(1);
		expect(heard[0]!.sidebarTags.worktrees[repository.path]?.[worktree.path]).toBe("tag-3");
		expect(heard[0]!.repositories).toContain(repository.path);
	});

	test("a header color, a group, an order, the list, and the saved tags are each told", async () => {
		const { engine, heard } = setup();
		await engine.setHeaderColor({ kind: "repository", path: repository.path }, 4);
		await engine.createRepositoryGroup("Fresh");
		await engine.reorderRepositories([...sampleRepositories].reverse().map(each => each.path));
		await engine.reorderWorktrees(repository.path, [...repository.worktrees].reverse().map(each => each.path));
		await engine.removeRepository(repository.path);
		await engine.addRepository();
		const tags = (await engine.loadPreferences()).tags;
		await engine.savePreferences({ tags: [...tags, { id: "tag-9", name: "Nine", color: 5 }] });
		expect(heard).toHaveLength(7);
		expect(heard.at(-1)!.tags.some(tag => tag.id === "tag-9")).toBe(true);
	});

	test("a save that changes nothing is not told, and a stopped listener hears nothing", async () => {
		const { engine, heard, stop } = setup();
		await engine.setWorktreeTag({ repository: repository.path, worktree: worktree.path, tag: "work" });
		heard.length = 0;
		await engine.setWorktreeTag({ repository: repository.path, worktree: worktree.path, tag: "work" });
		expect(heard).toHaveLength(0);
		stop();
		await engine.setWorktreeTag({ repository: repository.path, worktree: worktree.path, tag: "tag-3" });
		expect(heard).toHaveLength(0);
	});

	test("pull requests changed is told as the main process tells it for a phone's pull request", () => {
		const engine = createMockEngine(sampleRepositories);
		const heard: string[] = [];
		const stop = engine.onPullRequestsChanged(path => void heard.push(path));
		engine.announcePullRequestsChange(repository.path);
		stop();
		engine.announcePullRequestsChange(repository.path);
		expect(heard).toEqual([repository.path]);
	});
});
