import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { DispatchTasks } from "../src/mainview/components/DispatchTasks";
import type { DispatchSources } from "../src/mainview/dispatch-format";
import { createdIssue, draftOf, newDraft, replacesFailed, suggestedTitle, taskIssueRequest, taskRows } from "../src/mainview/dispatch-task-format";
import { createMockEngine } from "../src/mainview/engine/mock";
import { QUICK_FIX_LABEL, type WorkerSources, comparedWorktrees, workersOf } from "../src/mainview/orchestration-format";
import { createAppStore } from "../src/mainview/store/store";
import { type DispatchState, taskName } from "../src/shared/dispatch";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { Worktree } from "../src/shared/model";
import { issueCreateCommand } from "../src/shared/issue-create";
import { phoneWorkers, queuedCardKey } from "../src/phone/orchestration";
import { fix, fixPath, linked, unlinked } from "./support/dispatch-scene";

/** A quick fix without an issue (issue 1233) in the window: the typed tasks, the board's card, and the mock engine's run of it. */

const AGENTS = [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }];
const found = AGENTS.map(({ name, command }) => ({ name, command, lookup: { state: "found" as const, path: `/bin/${command}` } }));
const sources = (change: Partial<DispatchSources> = {}): DispatchSources => ({
	githubRepository: null, worktrees: [], starting: [], queue: [], free: 1, agents: AGENTS, locations: found, repositoryAgent: null, notOffered: [], workflows: undefined, ...change,
});
const typed = (id: number, text: string) => ({ ...newDraft(id), text });

describe("a typed task", () => {
	test("becomes a quick fix on a suggested branch with the default agent, the brief as typed", () => {
		const [row] = taskRows([typed(1, "  Fix the typo.\n")], sources(), 0);
		expect(row!.fix).toEqual({ branch: "fix-the-typo", brief: "Fix the typo.", agent: "Claude Code", workflow: null });
		expect([row!.problem, row!.note]).toEqual([null, "Starts now"]);
		expect(row!.start.command).toBeNull();
	});

	test("starts on the crew's implementer with its model and effort, and a picked agent in its place (issue 1231)", () => {
		const from = sources({ implementer: { agent: "Codex", model: "gpt-5", effort: "high" } });
		const fixOf = (change: object, source = from) => taskRows([{ ...typed(1, "Fix it"), ...change }], source, 0)[0]!;
		expect(fixOf({}).fix).toEqual({ branch: "fix-it", brief: "Fix it", agent: "Codex", workflow: null, model: "gpt-5", effort: "high" });
		expect(fixOf({ agent: "Claude Code" }).fix).toEqual({ branch: "fix-it", brief: "Fix it", agent: "Claude Code", workflow: null });
		// A deleted one counts as none, and the task says so.
		const gone = fixOf({}, sources({ implementer: { agent: "Helium", deleted: true } }));
		expect([gone.fix?.agent, gone.start.crewNote]).toEqual(["Claude Code", "The crew's implementer, Helium, is not saved in Settings, Agents, so the default agent is used."]);
		expect(renderToStaticMarkup(<DispatchTasks rows={[gone]} tracker="github" agents={AGENTS} locations={found} signIns={null} notOffered={[]} onAdd={() => {}} onChange={() => {}} onRemove={() => {}} onCreate={() => {}} />)).toContain("so the default agent is used.");
	});

	test("takes the free places after the ticked issues, and two alike get two branches", () => {
		const rows = taskRows([typed(1, "Tidy"), typed(2, "Tidy")], sources({ free: 2 }), 1);
		expect(rows.map(row => [row.branch, row.note])).toEqual([["tidy", "Starts now"], ["quick-fix-tidy-2", "Starts when a place is free"]]);
	});

	test("says why it cannot start", () => {
		const problem = (change: object, from = sources()) => taskRows([{ ...typed(1, "Fix it"), ...change }], from, 0)[0]!.problem;
		expect(problem({ text: "" })).toBe("Type what you want done.");
		expect(problem({ branch: "12" })).toContain("as an issue");
		expect(problem({ branch: "there" }, sources({ worktrees: [unlinked("there")] }))).toBe("A worktree is on the branch there already.");
		expect(problem({ branch: "there" }, sources({ queue: [{ branch: "there" }] }))).toBe("A quick fix on the branch there is queued already.");
		expect(problem({}, sources({ agents: [] }))).toBe("No agent is saved in Settings, Agents.");
		expect(problem({ kind: "issue" })).toBe("Create the issue or remove this task to dispatch.");
		expect(taskRows([{ ...typed(1, "One"), branch: "same" }, { ...typed(2, "Two"), branch: "same" }], sources(), 0)[1]!.problem).toBe("Another task has the branch same.");
	});

	test("a brief too long to keep is refused with words, and the field never cuts it", () => {
		const long = typed(1, "x".repeat(4001));
		expect(taskRows([long], sources(), 0)[0]!.problem).toBe("The brief is longer than 4000 characters.");
		expect(renderToStaticMarkup(<DispatchTasks rows={taskRows([long], sources(), 0)} tracker="github" agents={AGENTS} locations={found} signIns={null} notOffered={[]} onAdd={() => {}} onChange={() => {}} onRemove={() => {}} onCreate={() => {}} />).toLowerCase()).not.toContain("maxlength");
	});

	test("sent on another branch than it failed on, it takes the old line with it", () => {
		const again = fix("taken");
		const rows = (branch: string, id = 1) => taskRows([{ ...typed(id, "Do it"), branch }], sources(), 0);
		expect(replacesFailed(again, rows("other"))).toBe(true);
		// The runner clears the one on the same branch itself, and a task added since is another one.
		expect(replacesFailed(again, rows("taken"))).toBe(false);
		expect(replacesFailed(again, rows("other", 2))).toBe(false);
	});

	test("makes an issue of its first line and its whole text", () => {
		expect(suggestedTitle("\n Fix the typo \nIn the README.")).toBe("Fix the typo");
		expect(taskIssueRequest("github", { text: "Fix it\nsoon\n", title: null })).toEqual({ tracker: "github", title: "Fix it", body: "Fix it\nsoon" });
		expect(taskIssueRequest("github", { text: "Fix it", title: "Mine" }).title).toBe("Mine");
	});

	test("the row of an issue just made says nothing about blocking unless the list does", () => {
		const made = { outcome: "created" as const, key: "101", url: "u", title: "Fix it", bodyCut: false, labels: [], notSet: [], problem: null };
		expect(createdIssue("github", made, []).blocked).toBeNull();
		expect(createdIssue("github", made, [{ blocked: false } as SuggestedIssue]).blocked).toBe(false);
	});

	test("one that started nothing is typed in again with what was chosen", () => {
		expect(draftOf(1, fix("fix-typo", { model: "gpt-6.2-sol" }), AGENTS)).toMatchObject({ text: "Do fix-typo", branch: "fix-typo", agent: "Codex", fields: { agent: "codex", model: "gpt-6.2-sol", effort: "" } });
		// Sent with neither, it is sent with neither again, also as the crew's implementer (issue 1231).
		const from = sources({ implementer: { agent: "Codex", model: "gpt-5", effort: "high" } });
		expect(taskRows([draftOf(1, fix("fix-typo"), AGENTS)], from, 0)[0]!.fix).toEqual(fix("fix-typo"));
	});

	test("shows its branch and agent, or the issue's title and the command before Create issue", () => {
		const render = (kind: "fix" | "issue") => renderToStaticMarkup(<DispatchTasks
			rows={taskRows([{ ...typed(1, "Fix it"), kind }], sources(), 0)} tracker="github" agents={AGENTS} locations={found} signIns={null} notOffered={[]}
			onAdd={() => {}} onChange={() => {}} onRemove={() => {}} onCreate={() => {}}
		/>);
		expect(render("fix")).toContain('value="fix-it"');
		expect(render("fix")).not.toContain("Create issue</button>");
		expect(render("issue")).toContain(issueCreateCommand(taskIssueRequest("github", typed(1, "Fix it"))).replace(/</g, "&lt;").replace(/>/g, "&gt;"));
		expect(render("issue")).toContain("Create issue</button>");
	});
});

describe("the board", () => {
	const state = (workers: DispatchState["workers"]): DispatchState => ({ repository: "/work/timber", starting: [], failures: [], workers, queue: [], limit: 3, taken: 0, notOffered: [] });
	const read = (dispatches: DispatchState): WorkerSources => ({ arenas: undefined, pullRequests: undefined, issues: {}, dispatches, sessionsOf: () => [], asleep: () => false, seen: {} });
	const worker = { ...fix("fix-typo", { brief: "Fix the typo\nin the README" }), worktree: fixPath("fix-typo") };
	const repository = { path: "/work/timber", worktrees: [unlinked("fix-typo"), unlinked("mine")], remotes: ["origin"] };

	test("a quick fix is a card with its brief as the title, and a worktree made by hand is not", () => {
		const tiles = workersOf(repository, read(state([worker])));
		expect(tiles.map(tile => [tile.key, tile.title, tile.brief, tile.agent, tile.group])).toEqual([[QUICK_FIX_LABEL, "Fix the typo in the README", "Fix the typo\nin the README", "Codex", "idle"]]);
		// Its agent asking (issue 1235) puts it in Needs you, still named as the quick fix it is.
		const question = { session: "s1", id: "a".repeat(32), repository: "/work/timber", worktree: repository.worktrees[0]!.id, path: repository.worktrees[0]!.path, name: "Codex", text: "Which port?", askedAt: 1, waiting: true };
		expect(workersOf(repository, { ...read(state([worker])), questions: [question] }).map(tile => [tile.key, tile.title, tile.group])).toEqual([[QUICK_FIX_LABEL, "Fix the typo in the README", "needs-you"]]);
		expect(comparedWorktrees(repository, undefined, undefined, undefined, state([worker])).map(one => one.path)).toEqual([fixPath("fix-typo")]);
		expect(workersOf(repository, read(state([])))).toEqual([]);
	});

	test("one whose agent moved to another branch stays, and one with a pull request is in its group", () => {
		const moved: Worktree = { ...unlinked("fix-typo"), branch: "something-else" };
		const pullRequests = { ok: true, host: "github", worktrees: [{ path: fixPath("fix-typo"), branch: "something-else", outcome: "found", pullRequest: { number: 7, url: "u", title: "", state: "open", baseBranch: "main", checks: { summary: "passing", passing: 1, failing: 0, pending: 0, runs: [] }, review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: true } }] };
		const [tile] = workersOf({ worktrees: [moved], remotes: [] }, { ...read(state([worker])), pullRequests: pullRequests as never });
		expect([tile!.title, tile!.group]).toEqual(["Fix the typo in the README", "pull-request"]);
	});

	test("once its worktree is linked to an issue it is that issue's card", () => {
		const [tile] = workersOf({ worktrees: [{ ...linked("5"), path: fixPath("fix-typo") }], remotes: [] }, read(state([worker])));
		expect([tile!.key, tile!.brief]).toEqual(["#5", null]);
	});

	test("the phone has the same card, and a queued one has a key of its own", () => {
		expect(phoneWorkers(repository as never, { arenas: undefined, pullRequests: undefined, sessions: [], dispatches: state([worker]) }).map(tile => tile.title)).toEqual(["Fix the typo in the README"]);
		expect(queuedCardKey({ line: { branch: "a" } as never })).not.toBe(queuedCardKey({ line: { branch: "b" } as never }));
	});
});

describe("over the mock engine", () => {
	const TIMBER = "/work/timber";
	const settle = async () => {
		for (let round = 0; round < 60; round++) await Bun.sleep(1);
	};

	test("a window opened after the dispatch counts it in the sidebar before any board is opened", async () => {
		const engine = createMockEngine();
		await engine.savePreferences({ showOrchestration: true });
		const agent = (await engine.loadPreferences()).agents[0]!.name;
		expect(await engine.dispatchIssues({ repository: TIMBER, issues: [], fixes: [{ branch: "fix-typo", brief: "Fix the typo.", agent, workflow: null }] })).toEqual({ outcome: "started" });
		await settle();
		const store = createAppStore(engine);
		store.start();
		await settle();
		expect(store.getState().dispatches[TIMBER]!.workers.map(taskName)).toEqual(["fix-typo"]);
	});

	test("a quick fix gets a worktree with no issue, its brief is sent to its agent, and the board shows it with Copy brief", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		await store.savePreferences({ showOrchestration: true });
		store.openOrchestration(TIMBER);
		await settle();
		const agent = store.getState().preferences.agents[0]!.name;
		expect(await store.dispatchIssues({ repository: TIMBER, issues: [], fixes: [{ branch: "fix-typo", brief: "Fix the typo.", agent, workflow: null }] })).toBeNull();
		await settle();
		const [made] = store.getState().dispatches[TIMBER]!.workers;
		expect(taskName(made!)).toBe("fix-typo");
		const worktree = store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.find(one => one.path === made!.worktree)!;
		expect(worktree.issue?.kind).not.toBe("linked");
		const session = store.getState().terminals.find(one => one.path === made!.worktree && one.kind === "agent")!;
		expect(session.prompt).toBeDefined();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("Fix the typo.");
		expect(markup).toContain("Copy brief of ");
	});
});
