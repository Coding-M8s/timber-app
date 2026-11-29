import { describe, expect, test } from "bun:test";
import { phoneHandlers } from "../src/bun/phone-handlers";
import type { Repository } from "../src/shared/model";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/** The phone's handler table as src/bun/index.ts builds it, over stand-ins that count what they are asked. */
describe("the phone's handlers", () => {
	const listed: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [] };
	const loaded: string[] = [];
	const handlers = phoneHandlers({
		listRepositories: async () => [listed],
		listTerminals: () => [],
		listSidebarTags: async () => emptySidebarTags(),
		listTags: async () => [...DEFAULT_TAGS],
		includes: async path => path === listed.path,
		loadRepository: async path => (loaded.push(path), listed),
	});

	test("read one repository again only when it is in the app's list, so no other folder is ever read", async () => {
		expect(await handlers.loadRepository(listed.path)).toEqual(listed);
		expect(await handlers.loadRepository("/home/someone/secret-project")).toBeNull();
		expect(await handlers.loadRepository("/work")).toBeNull();
		expect(loaded).toEqual([listed.path]);
	});

	test("answer the window's own reads", async () => {
		expect(await handlers.listRepositories(undefined)).toEqual([listed]);
		expect(await handlers.listTerminals(undefined)).toEqual([]);
		expect(await handlers.listTags(undefined)).toEqual([...DEFAULT_TAGS]);
	});
});
