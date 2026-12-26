import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { CardFileOverlaps, type NamedOverlap } from "../src/mainview/components/card-addons/FileOverlaps";
import { createMockEngine, sampleChanges, sampleRepositories } from "../src/mainview/engine/mock";
import { comparedWorktrees } from "../src/mainview/orchestration-format";
import { createAppStore } from "../src/mainview/store/store";
import type { ArenaList } from "../src/shared/arenas";
import type { FileChange } from "../src/shared/file-changes";
import { type FileOverlapsRequest, MAX_OVERLAP_FILES, changedPaths, fileOverlaps, keptOverlaps, overlapsOf } from "../src/shared/file-overlaps";
import { type IssueLink, type Repository, type Worktree, worktreeId } from "../src/shared/model";
import type { PullRequestList, PullRequestState } from "../src/shared/pull-requests";
import { manualClock } from "./support/clock";

/*
 * The warning that two workers change the same file (issue 1234): which files
 * each pair shares, which workers are compared, what a card says, and when the
 * store reads. tests/file-overlaps-git.test.ts reads real repositories.
 */

const TIMBER = "/work/timber";

const settle = async () => {
	for (let round = 0; round < 20; round++) await Bun.sleep(0);
};

const linked = (key: string): IssueLink => ({ kind: "linked", tracker: "github", key, url: `https://github.com/example/timber/issues/${key}` });

/** A linked worktree with these files modified and no saved base, so the mock compares what is uncommitted. */
function worker(branch: string, modified: number, fields: Partial<Worktree> = {}): Worktree {
	const path = `${TIMBER}-worktrees/${branch}`;
	return {
		id: worktreeId(`${TIMBER}/.git`, { path, canonicalPath: path }), path, canonicalPath: path, branch, head: null, primary: false, detached: false, locked: false, prunable: false,
		pathExists: true, changes: sampleChanges(modified, 0), base: null, issue: linked(branch), sync: null, baseCounts: null, ...fields,
	};
}

const pulls = (entries: Record<string, PullRequestState>): PullRequestList => ({
	ok: true, host: "github",
	worktrees: Object.entries(entries).map(([path, state]) => ({
		path, branch: path.split("/").at(-1)!, outcome: "found" as const,
		pullRequest: {
			number: 1, url: "https://github.com/example/timber/pull/1", title: "", state, baseBranch: "main", checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] },
			review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: true,
		},
	})),
});

const change = (kind: FileChange["kind"], path: string, previousPath: string | null = null) => ({ kind, path, previousPath });

describe("which files two worktrees share", () => {
	test("a rename touches where it came from too, a copy does not", () => {
		expect(changedPaths([change("renamed", "b.ts", "a.ts"), change("copied", "d.ts", "c.ts"), change("modified", "b.ts")])).toEqual(["b.ts", "a.ts", "d.ts"]);
	});

	test("every pair with a file in common, in order, and no other", () => {
		expect(fileOverlaps([
			{ worktree: "/a", paths: ["z.ts", "a.ts", "only-a.ts"] },
			{ worktree: "/b", paths: ["a.ts", "z.ts"] },
			{ worktree: "/c", paths: ["z.ts"] },
			{ worktree: "/d", paths: ["only-d.ts"] },
		])).toEqual([
			{ worktrees: ["/a", "/b"], files: ["a.ts", "z.ts"], total: 2 },
			{ worktrees: ["/a", "/c"], files: ["z.ts"], total: 1 },
			{ worktrees: ["/b", "/c"], files: ["z.ts"], total: 1 },
		]);
	});

	test("a pair lists so many files and counts the rest, without hiding another pair", () => {
		const many = Array.from({ length: MAX_OVERLAP_FILES + 7 }, (_, index) => `file-${String(index).padStart(3, "0")}`);
		const [first, second] = fileOverlaps([{ worktree: "/a", paths: [...many, "zz"] }, { worktree: "/b", paths: many }, { worktree: "/c", paths: ["zz"] }]);
		expect([first!.files.length, first!.total]).toEqual([MAX_OVERLAP_FILES, MAX_OVERLAP_FILES + 7]);
		expect(second).toEqual({ worktrees: ["/a", "/c"], files: ["zz"], total: 1 });
	});

	test("what was held for a worktree Git could not read stays", () => {
		const held = [{ worktrees: ["/a", "/b"] as [string, string], files: ["x"], total: 1 }, { worktrees: ["/a", "/c"] as [string, string], files: ["y"], total: 1 }];
		expect(keptOverlaps(held, { overlaps: [], unread: [] })).toEqual([]);
		expect(keptOverlaps(held, { overlaps: [], unread: ["/b"] })).toEqual([held[0]!]);
	});

	test("a card's worktree shares with each other compared one, and with nobody once it is not compared", () => {
		const overlaps = fileOverlaps([{ worktree: "/a", paths: ["x", "y"] }, { worktree: "/b", paths: ["x"] }, { worktree: "/c", paths: ["y"] }]);
		expect(overlapsOf("/a", overlaps, ["/c", "/a", "/b"])).toEqual([{ worktree: "/c", files: ["y"], total: 1 }, { worktree: "/b", files: ["x"], total: 1 }]);
		expect(overlapsOf("/a", overlaps, ["/a", "/b"])).toEqual([{ worktree: "/b", files: ["x"], total: 1 }]);
		expect(overlapsOf("/a", overlaps, ["/b", "/c"])).toEqual([]);
	});

	test("the workers compared: linked, there, not an arena's attempt, and not merged", () => {
		const worktrees = [
			worker("open", 1), worker("merged", 1), worker("gone", 1, { pathExists: false }), worker("plain", 1, { issue: { kind: "none" } }),
			worker("arena-1", 1, { branch: "arena/try/1" }),
		];
		const arenas = {
			state: "listed",
			arenas: [{
				name: "try", outcome: "read", base: { ref: "refs/heads/main", commit: "abc" }, createdAt: null, ticket: null, active: false, winner: null,
				attempts: [{ label: "codex-1", tool: "codex", preset: "codex", model: null, effort: null, branch: "arena/try/1", path: worktrees[4]!.path, state: "launched", stage: "launched", git: "ok", archive: null }],
			}],
		} as ArenaList;
		const list = pulls({ [worktrees[0]!.path]: "open", [worktrees[1]!.path]: "merged" });
		expect(comparedWorktrees({ worktrees }, arenas, list).map(listed => listed.branch)).toEqual(["open"]);
	});
});

describe("what the card says", () => {
	const card = (...others: NamedOverlap[]) => renderToStaticMarkup(<CardFileOverlaps others={others} />);
	const files = (count: number) => Array.from({ length: count }, (_, index) => `src/file-${index + 1}.ts`);

	test("the other worker's name and the shared files", () => {
		const markup = card({ worktree: "/b", name: "fix/other", files: ["src/a.ts"], total: 1 });
		expect(markup).toContain("Also changed by fix/other");
		expect(markup).toContain("<li>src/a.ts</li>");
		expect(markup).not.toContain("<details>");
	});

	test("more than a few are under a line that opens, and those past the listed ones are counted", () => {
		const markup = card({ worktree: "/b", name: "b", files: files(8), total: 12 });
		expect(markup).toContain("<summary>7 more files</summary>");
		expect(markup).toContain("src/file-8.ts");
		expect(markup).toContain("4 more files not listed");
		expect(card({ worktree: "/b", name: "b", files: files(6), total: 6 })).toContain("<summary>1 more file</summary>");
	});

	test("nothing when nothing is shared", () => {
		expect(card()).toBe("");
	});
});

describe("when the board's files are read", () => {
	async function started(worktrees: Worktree[]) {
		const repository: Repository = { ...sampleRepositories[0]!, worktrees };
		const engine = createMockEngine([repository]);
		const asked: FileOverlapsRequest[] = [];
		const read = engine.readFileOverlaps;
		engine.readFileOverlaps = request => {
			asked.push(request);
			return read(request);
		};
		const clock = manualClock();
		const store = createAppStore(engine, clock.schedule);
		store.start();
		await settle();
		await store.savePreferences({ showOrchestration: true });
		const change = async (next: Worktree[]) => {
			engine.setRepositories([{ ...repository, worktrees: next }]);
			await store.reloadRepository(TIMBER);
			await settle();
		};
		/** Let the rest after a read end. */
		const rest = async () => {
			clock.advance(30_000);
			await settle();
		};
		const markup = () => renderToStaticMarkup(<App store={store} />);
		return { store, engine, asked, change, rest, markup };
	}

	test("not until the board shows, then once for the whole board, and both cards name the file and the other worker", async () => {
		const { store, asked, markup } = await started([worker("one", 1), worker("two", 1), worker("three", 0)]);
		expect(asked).toEqual([]);
		store.openOrchestration(TIMBER);
		await settle();
		expect(asked).toEqual([{ repository: TIMBER, worktrees: ["/work/timber-worktrees/one", "/work/timber-worktrees/two", "/work/timber-worktrees/three"] }]);
		expect(markup()).toContain("Also changed by one");
		expect(markup()).toContain("Also changed by two");
		expect(markup()).not.toContain("Also changed by three");
		expect(markup()).toContain("src/changed-1.ts");
	});

	test("the primary checkout is not compared while the orchestrator's tile holds its conversation (issue 1229)", async () => {
		const primary: Worktree = { ...worker("main", 1), path: TIMBER, canonicalPath: TIMBER, primary: true };
		const { store, asked, rest, markup } = await started([primary, worker("one", 1), worker("two", 1)]);
		store.openOrchestration(TIMBER);
		await settle();
		expect(asked.at(-1)!.worktrees).toContain(TIMBER);
		await store.openTerminal({ repository: TIMBER, worktree: TIMBER, cols: 80, rows: 24, agent: "Claude Code" });
		store.openOrchestration(TIMBER);
		await rest();
		expect(asked.at(-1)!.worktrees).toEqual(["/work/timber-worktrees/one", "/work/timber-worktrees/two"]);
		expect(markup()).not.toContain("Also changed by main");
	});

	test("the warning goes once one of them no longer changes the file", async () => {
		const { store, change, rest, markup } = await started([worker("one", 1), worker("two", 1)]);
		store.openOrchestration(TIMBER);
		await settle();
		expect(markup()).toContain("Also changed by");
		await change([worker("one", 1), worker("two", 0)]);
		await rest();
		expect(markup()).not.toContain("Also changed by");
	});

	test("changes that arrive together are read once more, after a rest, however many workers there are", async () => {
		const workers = Array.from({ length: 20 }, (_, index) => worker(`w${index}`, 1));
		const { store, asked, change, rest } = await started(workers);
		store.openOrchestration(TIMBER);
		await settle();
		for (let round = 0; round < 3; round++) await change(workers.map(each => ({ ...each })));
		expect(asked).toHaveLength(1);
		await rest();
		expect(asked).toHaveLength(2);
		await rest();
		expect(asked).toHaveLength(2);
	});

	test("an agent's status changing reads again, as at the end of a turn", async () => {
		const workers = [worker("one", 1), worker("two", 1)];
		const { store, engine, asked, rest } = await started(workers);
		await store.openTerminal({ repository: TIMBER, worktree: workers[0]!.path, cols: 80, rows: 24, agent: "Claude Code" });
		store.openOrchestration(TIMBER);
		await settle();
		await rest();
		const before = asked.length;
		const listed = store.getState().repositories;
		engine.agentStatus(store.getState().terminals[0]!.id, "state=blocked:kind=permission");
		await settle();
		await rest();
		expect(store.getState().repositories).toBe(listed);
		expect(asked).toHaveLength(before + 1);
	});

	test("nothing more is read once the board is put away", async () => {
		const workers = [worker("one", 1), worker("two", 1)];
		const { store, asked, change, rest } = await started(workers);
		store.openOrchestration(TIMBER);
		await settle();
		store.select(workers[0]!.id);
		await change(workers.map(each => ({ ...each })));
		await rest();
		expect(asked).toHaveLength(1);
	});

	test("a failed read keeps what was known", async () => {
		const workers = [worker("one", 1), worker("two", 1)];
		const { store, engine, change, rest, markup } = await started(workers);
		store.openOrchestration(TIMBER);
		await settle();
		engine.readFileOverlaps = async () => ({ ok: false, message: "No answer." });
		await change(workers.map(each => ({ ...each })));
		await rest();
		expect(markup()).toContain("Also changed by one");
	});
});
