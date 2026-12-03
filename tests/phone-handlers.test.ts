import { describe, expect, test } from "bun:test";
import { phoneHandlers } from "../src/bun/phone-handlers";
import type { Repository } from "../src/shared/model";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/** The phone's handler table as src/bun/index.ts builds it, over stand-ins that count what they are asked. */
describe("the phone's handlers", () => {
	const listed: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [] };
	const loaded: string[] = [];
	const changesAsked: unknown[] = [];
	const terminalsRead: string[] = [];
	const typed: [string, string][] = [];
	const handlers = phoneHandlers({
		listRepositories: async () => [listed],
		listTerminals: () => [],
		listSidebarTags: async () => emptySidebarTags(),
		listTags: async () => [...DEFAULT_TAGS],
		includes: async path => path === listed.path,
		loadRepository: async path => (loaded.push(path), listed),
		fileChanges: {
			read: async request => (changesAsked.push(request), { outcome: "not-listed", message: "none" }),
			diff: async request => (changesAsked.push(request), { outcome: "failed", message: "none" }),
		},
		terminals: {
			read: id => (terminalsRead.push(id), id === "s1" ? { data: "hello", seq: 3 } : null),
			write: (id, data) => void typed.push([id, data]),
		},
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

	test("the Changes reads run the window's own reads with the request as checked", async () => {
		const list = { repository: "/work/sample", worktree: "/work/sample", compare: "uncommitted" } as const;
		const file = { area: "staged", path: "a.txt", previousPath: null } as const;
		expect(await handlers.readFileChanges(list)).toEqual({ outcome: "not-listed", message: "none" });
		expect(await handlers.readFileDiff({ ...list, file })).toEqual({ outcome: "failed", message: "none" });
		expect(changesAsked).toEqual([list, { ...list, file }]);
	});
	test("read a terminal and type into it through the sessions' own read and write, the write before anything is awaited", async () => {
		expect(await handlers.readTerminal("s1")).toEqual({ data: "hello", seq: 3 });
		expect(await handlers.readTerminal("gone")).toBeNull();
		expect(terminalsRead).toEqual(["s1", "gone"]);
		void handlers.writeTerminal({ id: "s1", data: "a" });
		void handlers.writeTerminal({ id: "s1", data: "b" });
		expect(typed).toEqual([["s1", "a"], ["s1", "b"]]);
	});
});
