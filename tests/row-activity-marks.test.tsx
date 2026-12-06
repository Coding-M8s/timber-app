import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { AgentMarks, WorktreeRow } from "../src/mainview/components/WorktreeRow";
import { describeRowSessions } from "../src/mainview/terminal-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type SampleTerminals, browserSampleAgents, startSampleAgents } from "../src/mainview/engine/mock-sample-agents";
import { editedThisTurnOf, sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import type { Worktree } from "../src/shared/model";
import type { ChildStatus } from "../src/shared/program-status";
import type { TerminalSession } from "../src/shared/terminal";
import { DEFAULT_TAGS } from "../src/shared/worktree-tags";

const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const feature = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!;

const child = (id: string, state: ChildStatus["state"], more: Partial<Omit<ChildStatus, "id" | "state">> = {}): ChildStatus =>
	({ id, state, kind: null, progress: null, app: null, title: null, message: null, ...more });
const claude = (children: ChildStatus[]): TerminalSession => ({
	id: "s1", kind: "agent", name: "Issue lookup", repository: TIMBER, worktree: feature.id, path: FEATURE, shell: "/usr/local/bin/claude", command: "claude",
	state: { kind: "running" }, status: { state: "working", kind: null, progress: null, app: null, title: null, message: "Reading the issue" }, children,
});
const worktree: Worktree = { ...feature, changes: { kind: "known", modified: ["a.ts", "b.ts", "c.ts"], untracked: ["d.ts"] } };
const reviewing = [child("review", "working", { title: "review", message: "Reading the diff" }), child("tests", "working", { title: "tests" })];
const render = (sessions: TerminalSession[], edited: number | null) =>
	renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={false} onSelect={() => {}} sessions={sessions} edited={edited} tag={DEFAULT_TAGS[1]!} />);

describe("a row's subagents, review, and editing marks (issue 559)", () => {
	const markup = render([claude(reviewing)], 3);

	test("follow the agent's outline in order, and the editing mark comes before the changed-file counts", () => {
		const order = ["row-agent ", "row-subagents ", "row-review ", "row-editing", "count modified"].map(name => markup.indexOf(`class="${name}`));
		expect(order.every(at => at >= 0)).toBe(true);
		expect([...order].sort((one, other) => one - other)).toEqual(order);
		// The count is no longer drawn inside the agent's outline on the row.
		expect(markup).not.toContain("child-badge");
	});

	test("each has its words as its tooltip", () => {
		expect(markup).toContain('<span class="row-subagents status-working" title="Issue lookup: 2 subagents running.\nreview: working\ntests: working" aria-hidden="true">');
		expect(markup).toContain('<span class="row-review status-working" title="Issue lookup: reviewing.\nreview: working, Reading the diff" aria-hidden="true">');
		expect(markup).toContain('<span class="row-editing" title="Editing: 3 files changed this turn.\nWhile an agent works, every change in the worktree counts as its edits: Timber cannot tell them from yours." aria-hidden="true">');
		expect(markup).toMatch(/<span class="row-subagents[^>]*><svg class="activity-glyph"[^]*?<\/svg>2<\/span>/);
		expect(markup).toMatch(/<span class="row-editing"[^>]*><svg class="activity-glyph"[^]*?<\/svg>3<\/span>/);
	});

	test("are said in the row's description, which is no live region, and the tag is said as before", () => {
		expect(markup).toContain("Issue lookup: Working. Reading the issue. 2 subagents running: review working; tests working. Reviewing. Editing: 3 files changed this turn.");
		expect(markup).not.toContain("aria-live");
		expect(markup).toContain(`data-tag="${DEFAULT_TAGS[1]!.id}"`);
		expect(render([claude([])], null)).toContain(`data-tag="${DEFAULT_TAGS[1]!.id}"`);
	});

	test("a child that needs you shows its diamond on the subagents and review marks", () => {
		const waiting = render([claude([child("review", "blocked", { kind: "permission", title: "review" })])], null);
		expect(waiting).toMatch(/<span class="row-subagents status-needs-you"[^>]*><svg class="activity-glyph"[^]*?<svg class="status-glyph status-needs-you"/);
		expect(waiting).toMatch(/<span class="row-review status-needs-you" title="Issue lookup: the review needs you\.\nreview: needs you: approval"/);
	});

	test("the phone's rows draw the same agent marks, its subagents and review beside it", () => {
		const [mark] = describeRowSessions([claude(reviewing)]).marks;
		const drawn = renderToStaticMarkup(<AgentMarks mark={mark!} />);
		expect(drawn.startsWith('<span class="row-agent ')).toBe(true);
		expect(drawn).toContain('class="row-subagents status-working"');
		expect(drawn).toContain('class="row-review status-working"');
		expect(readFileSync(join(import.meta.dir, "..", "src", "phone", "screens", "WorkspaceRows.tsx"), "utf8")).toContain("<AgentMarks mark={mark} />");
	});

	test("a child in error shows red with its cross, and one with a question the raised hand", () => {
		const failed = render([claude([child("lint", "error", { title: "lint" })])], null);
		expect(failed).toMatch(/<span class="row-subagents status-error" title="Issue lookup: 1 subagent, 1 error\.\nlint: error"[^>]*><svg class="activity-glyph"[^]*?<svg class="status-glyph status-error"/);
		// An error child is counted, but it does not review.
		expect(render([claude([child("review", "error", { title: "review" })])], null)).not.toContain("row-review");
		const asking = render([claude([child("review", "blocked", { kind: "question", title: "review" })])], null);
		expect(asking).toMatch(/<span class="row-review status-needs-you"[^>]*><svg class="activity-glyph"[^]*?<path class="status-hand"/);
	});

	test("an agent past the row's places keeps its subagents and review in the words of its count", () => {
		const agents = [0, 1, 2, 3].map(index => ({ ...claude(index === 3 ? reviewing : []), id: `s${index}`, name: `Agent ${index}` }));
		const row = describeRowSessions(agents);
		expect(row.hidden.count).toBe(2);
		expect(row.hidden.words).toContain("Agent 3: Working. Reading the issue. 2 subagents running: review working; tests working. Reviewing.");
	});

	test("a snoozed row shows no editing mark", () => {
		const snoozed = renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={false} onSelect={() => {}} sessions={[claude(reviewing)]} edited={3} snooze={{ snoozed: true, note: null }} />);
		expect(snoozed).not.toContain("row-editing");
		expect(snoozed).not.toContain("Editing:");
	});

	test("none shows for an agent with no children and no edits this turn", () => {
		const quiet = render([claude([])], null);
		for (const name of ["row-subagents", "row-review", "row-editing"]) expect(quiet).not.toContain(name);
		expect(render([claude([])], 0)).not.toContain("row-editing");
	});
});

describe("the editing mark in the app (issue 559)", () => {
	const settle = async () => {
		for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
	};

	test("counts the files changed while the agent works, and clears when its turn ends", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, agent: "Codex" });
		await settle();
		const [agent] = sessionsOf(store.getState(), feature.id);
		const listed = () => store.getState().repositories.flatMap(repository => repository.worktrees).find(candidate => candidate.id === feature.id)!;
		const { changes } = listed();
		const before = changes.kind === "known" ? changes : { modified: [], untracked: [] };
		engine.agentStatus(agent!.id, "state=working");
		await settle();
		expect(store.getState().turnStarts[feature.id]).not.toBeUndefined();
		expect(editedThisTurnOf(store.getState(), listed())).toBe(0);
		// The main process is told to check the worktree for edits while it is not selected.
		const selectedId = store.getState().selection?.worktree;
		expect(engine.attention()?.busy?.map(worktree => worktree.id)).toEqual(selectedId === feature.id ? undefined : [feature.id]);

		engine.setChanges(FEATURE, { modified: [...before.modified, "src/edited.ts"], untracked: [...before.untracked, "src/added.ts"] });
		engine.announceChange(TIMBER);
		await settle();
		expect(editedThisTurnOf(store.getState(), listed())).toBe(2);
		expect(renderToStaticMarkup(<App store={store} />)).toContain("Editing: 2 files changed this turn.");

		engine.agentStatus(agent!.id, "state=done");
		await settle();
		expect(store.getState().turnStarts).toEqual({});
		expect(engine.attention()?.busy).toBeUndefined();
		expect(editedThisTurnOf(store.getState(), listed())).toBeNull();
		expect(renderToStaticMarkup(<App store={store} />)).not.toContain("row-editing");
	});
});

describe("the browser build's sample agents (issue 559)", () => {
	test("report their subagents after their own status, and make their edits once the delay passed", async () => {
		const reports: string[] = [];
		const edits: { worktree: string; paths: readonly string[] }[] = [];
		let opened = 0;
		const terminals: SampleTerminals = {
			openTerminal: async () => ({ outcome: "opened", session: { id: `s${++opened}` } }) as Awaited<ReturnType<SampleTerminals["openTerminal"]>>,
			agentStatus: (id, report) => void reports.push(`${id} ${report}`),
			editFiles: (_repository, worktree, paths) => void edits.push({ worktree, paths }),
		};
		await startSampleAgents(terminals, browserSampleAgents, () => {}, 0);
		const lookup = browserSampleAgents.findIndex(sample => sample.name === "Issue lookup") + 1;
		expect(reports.filter(report => report.startsWith(`s${lookup} `))).toHaveLength(3);
		expect(reports.some(report => report.includes("id=agent-2/lint"))).toBe(true);
		expect(edits).toEqual([]);
		await Bun.sleep(10);
		expect(edits).toEqual([{ worktree: FEATURE, paths: ["src/issue-lookup.ts", "src/issue-lookup-format.ts", "tests/issue-lookup.test.ts"] }]);
	});

	test("in the mock engine, the issue lookup agent reviews and Portability's reviewer needs you", async () => {
		const engine = createMockEngine(undefined, undefined, { sampleAgents: browserSampleAgents });
		const store = createAppStore(engine, () => () => {});
		store.start();
		for (let round = 0; round < 20 && store.getState().terminals.length < browserSampleAgents.length; round += 1) await Bun.sleep(0);
		await Bun.sleep(0);
		const named = (name: string) => store.getState().terminals.find(session => session.name === name)!;
		const [lookup] = describeRowSessions([named("Issue lookup")]).marks;
		expect(lookup?.subagents?.count).toBe(2);
		expect(lookup?.review?.sentence).toBe("Reviewing");
		const [portability] = describeRowSessions([named("Portability")]).marks;
		expect(portability?.subagents?.status.kind).toBe("needs-you");
		expect(portability?.review?.sentence).toBe("The review needs you");
	});
});
