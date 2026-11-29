import { describe, expect, test } from "bun:test";
import type { Repository } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import { EMPTY, type ReadingEngine, type Workspace, createWorkspaceReads } from "../src/phone/workspace-reads";

/** A promise and the hands that settle it, so a test says when each read answers. */
function held<T>() {
	let answer!: (value: T) => void;
	let fail!: (error: Error) => void;
	const promise = new Promise<T>((resolve, reject) => {
		answer = resolve;
		fail = reject;
	});
	return { promise, answer, fail };
}

const repository = (path: string, name = path): Repository => ({ path, name, worktrees: [] }) as unknown as Repository;
const session = (id: string): TerminalSession => ({ id }) as unknown as TerminalSession;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** An engine whose every read waits until the test answers it, counting what was asked. */
function heldEngine() {
	const asked = { repositories: [] as ReturnType<typeof held<Repository[]>>[], terminals: [] as ReturnType<typeof held<TerminalSession[]>>[], loads: [] as { path: string; read: ReturnType<typeof held<Repository | null>> }[] };
	const engine: ReadingEngine = {
		listRepositories: () => {
			const read = held<Repository[]>();
			asked.repositories.push(read);
			return read.promise;
		},
		listTerminals: () => {
			const read = held<TerminalSession[]>();
			asked.terminals.push(read);
			return read.promise;
		},
		listSidebarTags: async () => emptySidebarTags(),
		listTags: async () => [...DEFAULT_TAGS],
		loadRepository: path => {
			const read = held<Repository | null>();
			asked.loads.push({ path, read });
			return read.promise;
		},
	};
	return { engine, asked };
}

/** The reads over one engine, with the workspace they keep. */
function reading(start: Workspace = EMPTY) {
	const { engine, asked } = heldEngine();
	let current: ReadingEngine | null = engine;
	let workspace = start;
	const reads = createWorkspaceReads({
		engine: () => current,
		update: change => void (workspace = change(workspace)),
		shown: () => workspace.repositories,
	});
	return { engine, asked, reads, workspace: () => workspace, replace: () => void (current = heldEngine().engine) };
}

describe("reading the whole workspace", () => {
	test("shows the repositories, sessions, and tags, and says it refreshes only over a list already shown", async () => {
		const page = reading();
		const loaded = page.reads.load();
		expect(page.workspace().refreshing).toBe(false);
		page.asked.terminals[0]!.answer([session("s")]);
		page.asked.repositories[0]!.answer([repository("/a")]);
		await loaded;
		expect(page.workspace()).toMatchObject({ repositories: [repository("/a")], sessions: [session("s")], problem: null, refreshing: false });
		expect(page.workspace().tags).toEqual(DEFAULT_TAGS);

		const again = page.reads.load();
		expect(page.workspace().refreshing).toBe(true);
		page.asked.terminals[1]!.answer([]);
		page.asked.repositories[1]!.answer([]);
		await again;
		expect(page.workspace().refreshing).toBe(false);
	});

	test("says why a read failed, and an engine since replaced only stops refreshing", async () => {
		const page = reading();
		const failed = page.reads.load();
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.fail(new Error("Timber could not list"));
		await failed;
		expect(page.workspace().problem).toBe("Timber could not list");

		const page2 = reading({ ...EMPTY, repositories: [repository("/old")] });
		const late = page2.reads.load();
		page2.replace();
		page2.asked.terminals[0]!.answer([session("late")]);
		page2.asked.repositories[0]!.answer([repository("/new")]);
		await late;
		expect(page2.workspace()).toMatchObject({ repositories: [repository("/old")], sessions: [], refreshing: false });
	});

	test("does nothing without an engine", async () => {
		let workspace = EMPTY;
		const reads = createWorkspaceReads({ engine: () => null, update: change => void (workspace = change(workspace)), shown: () => null });
		await reads.load();
		expect(workspace).toBe(EMPTY);
	});
});

describe("reading one repository again", () => {
	test("puts it in place of the one shown", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a"), repository("/b")] });
		const reloaded = page.reads.reload(page.engine, "/b");
		await settle();
		page.asked.loads[0]!.read.answer(repository("/b", "B again"));
		await reloaded;
		expect(page.workspace().repositories?.map(each => each.name)).toEqual(["/a", "B again"]);
	});

	test("reads the whole list for a repository the page does not have, or one gone", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		const unknown = page.reads.reload(page.engine, "/new");
		await settle();
		page.asked.loads[0]!.read.answer(repository("/new"));
		await unknown;
		expect(page.asked.repositories).toHaveLength(1);
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([repository("/a"), repository("/new")]);
		await settle();
		expect(page.workspace().repositories?.map(each => each.path)).toEqual(["/a", "/new"]);

		const gone = page.reads.reload(page.engine, "/a");
		await settle();
		page.asked.loads[1]!.read.answer(null);
		await gone;
		expect(page.asked.repositories).toHaveLength(2);
	});

	test("counts only the newest read, never one of an engine since replaced, and shrugs off a failed one", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		const first = page.reads.reload(page.engine, "/a");
		const second = page.reads.reload(page.engine, "/a");
		await settle();
		page.asked.loads[1]!.read.answer(repository("/a", "newest"));
		await second;
		page.asked.loads[0]!.read.answer(repository("/a", "older"));
		await first;
		expect(page.workspace().repositories?.[0]?.name).toBe("newest");

		const failed = page.reads.reload(page.engine, "/a");
		await settle();
		page.asked.loads[2]!.read.fail(new Error("gone"));
		await failed;
		expect(page.workspace().repositories?.[0]?.name).toBe("newest");

		const replaced = page.reads.reload(page.engine, "/a");
		await settle();
		page.replace();
		page.asked.loads[3]!.read.answer(repository("/a", "replaced"));
		await replaced;
		expect(page.workspace().repositories?.[0]?.name).toBe("newest");
	});

	test("waits for a whole list being read, and is read again once it answers", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		const loaded = page.reads.load();
		await page.reads.reload(page.engine, "/a");
		expect(page.asked.loads).toHaveLength(0);
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([repository("/a", "listed")]);
		await loaded;
		expect(page.asked.loads.map(each => each.path)).toEqual(["/a"]);
		await settle();
		page.asked.loads[0]!.read.answer(repository("/a", "after the list"));
		await settle();
		expect(page.workspace().repositories?.[0]?.name).toBe("after the list");
	});

	test("a read that answers while a whole list is read waits for it too", async () => {
		const page = reading({ ...EMPTY, repositories: [repository("/a")] });
		const reloaded = page.reads.reload(page.engine, "/a");
		await settle();
		const loaded = page.reads.load();
		page.asked.loads[0]!.read.answer(repository("/a", "before the list"));
		await reloaded;
		page.asked.terminals[0]!.answer([]);
		page.asked.repositories[0]!.answer([repository("/a", "listed")]);
		await loaded;
		expect(page.workspace().repositories?.[0]?.name).toBe("listed");
		expect(page.asked.loads).toHaveLength(2);
	});
});
