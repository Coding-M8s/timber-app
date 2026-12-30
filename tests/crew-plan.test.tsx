import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CrewPlanBoard, CrewPlanCard, type CrewPlanViewProps } from "../src/mainview/components/CrewPlanCard";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { orchestratorIn } from "../src/mainview/components/Orchestrator";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import { PLAN_TEXT, approvedHeading, briefLine, changedIssue, describeRowState, describeRowWho, editedRow, hasPlanToShow, movedRow, rowCommands, workerCommands } from "../src/mainview/crew-plan-format";
import { addAnswer, addRows, modelTools, problemOf, raceChange, raceHereOf, sentRow } from "../src/mainview/crew-plan-rows";
import { type CrewPlanView, type CrewRow, matchDelegation, parsePlanFile, parseWorker, readCrewPlanSaved, sameWorker } from "../src/shared/crew-plan";
import { readCollapsedPlans, withPlanCollapsed } from "../src/shared/collapsed-plans";
import { type DispatchState, readDispatchRequest } from "../src/shared/dispatch";
import { choosePlanCollapsed, defaultLayout, forgetRepository, readLayout, sameLayout } from "../src/shared/layout";
import { manualClock } from "./support/clock";

/** The orchestrator's plan (issue 1238): how it is read, and what its card says. The runner is tests/crew-plan-runner.test.ts's. */

const REPOSITORY = "/work/timber";
const row = (change: Partial<CrewRow> = {}): CrewRow => ({ id: 1, title: "Fix the port", brief: "Make the port 8080.", issue: { kind: "use", tracker: "github", key: "12" }, agent: "Codex", ...change });
const fresh = row({ id: 2, title: "Document it", issue: { kind: "new", tracker: "github", title: "Document the port", body: "Say which." } });
const typo = row({ id: 3, title: "Fix a typo", issue: { kind: "none", branch: "fix-typo" } });
const view = (change: Partial<CrewPlanView> = {}): CrewPlanView => ({ repository: REPOSITORY, paused: false, deciding: false, proposed: null, approved: null, asks: [], ...change });
const proposed = (rows: CrewRow[], heard = true) => ({ id: "p", session: "s", goal: "Tidy up.", rows, revision: 0, heard });
const dispatches = (change: Partial<Record<keyof DispatchState, unknown>>) => ({ repository: REPOSITORY, starting: [], failures: [], workers: [], queue: [], limit: 2, taken: 0, notOffered: [], ...change }) as DispatchState;

function card(change: Partial<CrewPlanViewProps> & { view: CrewPlanView }): string {
	const nothing = () => {};
	return renderToStaticMarkup(
		<CrewPlanBoard
			dispatches={undefined} draft={{ rows: change.view.proposed?.rows ?? [], comment: "" }} busy={false} failure={null}
			agents={[{ name: "Codex", command: "codex" }]} locations={null} signIns={null} kinds={{}} lists={{}}
			onDraft={nothing} onApprove={nothing} onSendBack={nothing} onClear={nothing} onRemoveAdded={nothing} onAsk={nothing} onPause={nothing} onMerge={nothing}
			onAnswerAdd={nothing} addDrafts={{ read: () => undefined, keep: nothing }} collapsed={false} onCollapse={nothing}
			{...change}
		/>,
	);
}

describe("reading a plan and a worker", () => {
	test("each kind of task, with the choices it names", () => {
		const read = parsePlanFile(JSON.stringify({ tasks: [{ title: "A", brief: "B", issue: "linear:ENG-12", agent: "Codex", model: "m", effort: "high" }] }));
		expect(read).toMatchObject({ ok: true, value: { goal: "", tasks: [{ issue: { kind: "use", tracker: "linear", key: "ENG-12" }, agent: "Codex", model: "m", effort: "high" }] } });
		expect(parsePlanFile('{"tasks": []}')).toMatchObject({ ok: false });
		expect(parsePlanFile(JSON.stringify({ tasks: [{ title: "A", brief: "", issue: "GH-1" }] }))).toMatchObject({ ok: false });
	});

	test("one worker however it is typed", () => {
		expect(parseWorker("github:12")).toEqual({ tracker: "github", key: "12" });
		expect(parseWorker("worker:../x")).toBeNull();
		expect(sameWorker("GH-12", "github:12")).toBe(true);
		expect(sameWorker("ENG-1", "linear:eng-1")).toBe(true);
		expect(sameWorker("jira:ENG-1", "linear:ENG-1")).toBe(false);
	});

	test("a delegation is outside the plan by its model, and once its row was handed out", () => {
		const plan = { id: "a", goal: "", rows: [row({ model: "opus" })] };
		const asked = { worker: "GH-12", brief: "Make the port 8080." };
		expect(matchDelegation(plan, asked).outside).toBeNull();
		expect(matchDelegation(plan, { ...asked, model: "haiku" }).outside).toBe("The plan does not set the model haiku for GH-12.");
		expect(matchDelegation({ ...plan, rows: [row({ delegatedBy: "x" })] }, asked).outside).toBe("GH-12 was handed out once already.");
	});

	test("what was saved is read, and what cannot be is left out", () => {
		const saved = { proposed: { id: "p", session: "s", goal: "", rows: [fresh], revision: 3 }, approved: { id: "a", goal: "", rows: [row({ delegatedBy: "x" })] }, asks: [{ id: "q" }], replies: [], events: [{ type: "finished", worker: "GH-1", text: "Done." }, { type: "asked", worker: "GH-2", text: "?" }], running: ["GH-12"], reported: [], paused: true };
		expect(readCrewPlanSaved(saved)).toMatchObject({ proposed: saved.proposed, approved: saved.approved, asks: [], events: [saved.events[0]], running: ["GH-12"], paused: true });
		expect(readCrewPlanSaved({ ...saved, approved: { id: "a", goal: "", rows: [{ id: 1 }] } })!.approved).toBeUndefined();
		expect(readCrewPlanSaved("x")).toBeNull();
	});

	test("what was seen of pull requests is read, and a plan from before it has a record per worker told of", () => {
		const pull = { number: 7, url: "https://example.test/7", state: "open" };
		const record = { worker: "GH-1", worktree: "/w", pull, standing: "stuck", reason: "review", read: { commit: "abc", checks: "passing", since: 5 }, ready: "abc", stuck: "review:abc" };
		const event = { type: "stuck", worker: "GH-1", text: "Stuck.", reason: "review", report: null, branch: null, pullRequest: pull, checks: null };
		const saved = { asks: [], replies: [], events: [event], running: [], reported: ["GH-2"], asked: [], passed: [] };
		expect(readCrewPlanSaved({ ...saved, pulls: [record, { worker: "GH-3", read: { commit: 1 }, pull: {} }, {}] })).toMatchObject({ events: [event], pulls: [record, { worker: "GH-3" }] });
		expect(readCrewPlanSaved(saved)!.pulls).toEqual([{ worker: "GH-2" }]);
	});

	test("a dispatch request cannot set what only the orchestrator's plan sets", () => {
		const read = readDispatchRequest({ repository: REPOSITORY, issues: [{ tracker: "github", key: "1", workflow: null, agent: "Codex", brief: "x", delegated: "GH-1" }], fixes: [{ branch: "b", brief: "y", agent: "Codex", workflow: null, delegated: "worker:b" }] })!;
		expect(read.issues[0]).not.toHaveProperty("brief");
		expect(read.issues[0]).not.toHaveProperty("delegated");
		expect(read.fixes![0]).not.toHaveProperty("delegated");
	});
});

describe("what the plan card shows", () => {
	test("the commands each choice runs", () => {
		expect(rowCommands(REPOSITORY, row().issue)).toEqual(["timber new --assign --no-setup --result-file <temporary file> --no-editor --no-agent -- github:12"]);
		expect(rowCommands(REPOSITORY, typo.issue)).toEqual(["timber new --no-setup --result-file <temporary file> --no-editor --no-agent -- fix-typo"]);
		const [create, after] = rowCommands(REPOSITORY, fresh.issue);
		expect(create).toContain("<title>");
		expect(after).toEndWith("--no-agent -- github:<the new issue>");
		for (const tracker of ["linear", "jira"] as const) expect(rowCommands(REPOSITORY, { kind: "new", tracker, title: "t", body: "" })[1]).toEndWith(`-- ${tracker}:<the new issue>`);
		expect(rowCommands(REPOSITORY, { kind: "new", tracker: null, title: "t", body: "" })).toHaveLength(1);
		expect(workerCommands(REPOSITORY, "worker:fix-typo")).toEqual(rowCommands(REPOSITORY, typo.issue));
		expect(workerCommands(REPOSITORY, "GH-12")).toEqual(rowCommands(REPOSITORY, row().issue));
		expect([workerCommands(REPOSITORY, "ENG-1"), workerCommands(REPOSITORY, "nonsense")]).toEqual([[], []]);
	});

	test("the line above a brief", () => {
		expect(briefLine(row().issue)).toEndWith("It is for issue GH-12.");
		expect(briefLine(fresh.issue)).toEndWith("It is for issue <the new issue>.");
		expect(briefLine(typo.issue)).toEndWith("approved in the Timber app.");
	});

	test("the person's changes to a row", () => {
		expect(changedIssue(row().issue, "new", "T")).toEqual({ kind: "new", tracker: "github", title: "T", body: "" });
		expect(changedIssue(typo.issue, "use", "T")).toEqual({ kind: "use", tracker: "github", key: "" });
		expect(changedIssue(row().issue, "none", "T")).toEqual({ kind: "none", branch: "" });
		const unsure = row({ model: "m", unsure: "Look first." });
		expect(editedRow(unsure, { title: "New" })).toMatchObject({ title: "New", model: "m", unsure: "Look first." });
		expect(editedRow(unsure, { agent: "Claude Code" })).not.toHaveProperty("model");
		expect(editedRow(unsure, { unsure: undefined })).not.toHaveProperty("unsure");
		expect(editedRow(unsure, { issue: { kind: "none", branch: "b" } })).not.toHaveProperty("unsure");
		expect(movedRow([row(), typo], 0, 1).map(one => one.id)).toEqual([3, 1]);
		expect(movedRow([row(), typo], 0, -1).map(one => one.id)).toEqual([1, 3]);
	});

	test("where an approved task stands", () => {
		const handed = row({ delegatedBy: "x" });
		const task = { tracker: "github" as const, key: "12", workflow: null, agent: "Codex", delegated: "GH-12" };
		expect(describeRowState(row(), undefined)).toBe("Not handed out yet");
		expect(describeRowState(handed, undefined)).toBe("Not queued or running");
		// Said while an agent starts all the same.
		expect(describeRowState(handed, dispatches({ workers: [{ ...task, worktree: "/w", place: true }], failures: [{ ...task, kind: "setup", message: "no", worktree: "/w" }] }))).toBe("Running");
		expect(describeRowState(handed, dispatches({ queue: [task] }))).toBe("Queued");
		expect(describeRowState(handed, dispatches({ queue: [{ ...task, held: "The orchestrator is paused." }] }))).toBe("The orchestrator is paused.");
		expect(describeRowState(handed, dispatches({ failures: [{ ...task, kind: "not-created", message: "no" }] }))).toBe("Did not start");
		expect(describeRowState(handed, dispatches({ workers: [{ ...task, worktree: "/w", place: true }] }))).toBe("Running");
		expect(describeRowState(handed, dispatches({ workers: [{ ...task, worktree: "/w" }] }))).toBe("Finished");
		// A phone is told which did not start by name alone (issue 1560).
		expect(describeRowState(handed, dispatches({ notStarted: ["GH-12"] }))).toBe("Did not start");
	});

	test("is there only with something to show", () => {
		expect(hasPlanToShow(undefined, undefined)).toBe(false);
		expect(hasPlanToShow(view(), undefined)).toBe(false);
		expect(hasPlanToShow(view({ paused: true }), undefined)).toBe(true);
		expect(hasPlanToShow(view(), dispatches({ queue: [{ tracker: "github", key: "1", workflow: null, agent: "Codex", delegated: "GH-1" }] }))).toBe(true);
	});

	test("a proposed plan: why a task holds approval, and what was not confirmed", () => {
		const shown = card({ view: view({ proposed: proposed([row({ agent: "Gone" }), { ...fresh, unsure: "Look in the tracker." }, typo]) }) });
		expect(shown).toContain(PLAN_TEXT.nothingYet);
		expect(shown).toContain("There is no agent named Gone in Settings, Agents.");
		expect(shown).toContain("Gone (not saved)");
		expect(shown).toContain("Look in the tracker.");
		expect(shown).toContain(PLAN_TEXT.createAgain);
		expect(shown).toMatch(new RegExp(`<button type="button" class="button primary" disabled="">${PLAN_TEXT.approve}<`));
	});

	test("says when the orchestrator will not hear, and when a decision is on its way", () => {
		expect(card({ view: view({ proposed: proposed([row()], false) }) })).toContain("will not hear your decision");
		expect(card({ view: view({ deciding: true, proposed: proposed([row()]) }) })).toContain(PLAN_TEXT.approving);
	});

	test("an approved plan, a task outside it, and Pause", () => {
		const shown = card({
			view: view({
				paused: true, approved: { id: "a", goal: "Tidy up.", rows: [row(), typo] },
				asks: [{ id: "q", session: "s", worker: "GH-99", brief: "More work.", agent: "Codex", reason: "GH-99 is not in the approved plan." }],
			}),
			failure: "Not now.",
		});
		for (const words of [PLAN_TEXT.paused, PLAN_TEXT.resume, PLAN_TEXT.clear, "Not handed out yet", "GH-99 is not in the approved plan.", "More work.", "-- github:99", "Not now."]) expect(shown).toContain(words);
	});
});

describe("a collapsed approved plan (issue 1513)", () => {
	const approved = { id: "a", goal: "Tidy up.", rows: [row(), typo] };
	const waiting = view({
		paused: true, proposed: proposed([fresh]), approved,
		asks: [{ id: "q", session: "s", worker: "GH-99", brief: "More work.", agent: "Codex", reason: "GH-99 is not in the approved plan." }],
		adds: [{ id: "b".repeat(32), session: "s", from: "Claude Code", path: "/work/timber-side", worker: "GH-13", brief: "Do it.", agent: "Codex", heard: true }],
	});

	test("is one line with the number of tasks, its goal and tasks gone, and everything that waits still there", () => {
		const open = card({ view: view({ approved }) });
		expect(open).toContain('aria-expanded="true" aria-controls="crew-plan-approved-a"');
		expect(open).toContain('id="crew-plan-approved-a"');
		expect(open).toContain("Tidy up.");

		const shut = card({ view: waiting, collapsed: true });
		expect(shut).toContain('aria-expanded="false">');
		expect(shut).not.toContain("aria-controls");
		expect(shut).toContain("Approved plan: 2 tasks</button>");
		// The goal and the tasks are the approved plan's alone: the proposed one above has the same goal and stays.
		expect(shut).not.toContain("Not handed out yet");
		expect(shut).not.toContain("-- fix-typo");
		for (const words of [PLAN_TEXT.clear, PLAN_TEXT.resume, PLAN_TEXT.paused, PLAN_TEXT.proposed, PLAN_TEXT.approve, PLAN_TEXT.sendBack, PLAN_TEXT.start, PLAN_TEXT.addToPlan]) expect(shut).toContain(words);
	});

	test("says one task or several", () => {
		expect(approvedHeading(1, false)).toBe("Approved plan: 1 task");
		expect(approvedHeading(8, false)).toBe("Approved plan: 8 tasks");
		expect(approvedHeading(8, true)).toBe(PLAN_TEXT.approved);
	});

	test("is kept by repository and plan, so a newly approved one starts open, and an open one is not kept", () => {
		const shut = withPlanCollapsed({ "/work/other": "z" }, REPOSITORY, "a", true);
		expect(shut).toEqual({ "/work/other": "z", [REPOSITORY]: "a" });
		expect(withPlanCollapsed(shut, REPOSITORY, "a", true)).toBe(shut);
		expect(withPlanCollapsed(shut, REPOSITORY, "next", false)).toBe(shut);
		expect(withPlanCollapsed(shut, REPOSITORY, "a", false)).toEqual({ "/work/other": "z" });
		expect(readCollapsedPlans({ "/a": "p", "/b": 7, "/c": "", "": "p" })).toEqual({ "/a": "p" });
		for (const bad of [null, "x", ["/a"]]) expect(readCollapsedPlans(bad)).toEqual({});
	});

	test("is saved with the window's layout, and forgotten with its repository", () => {
		const layout = choosePlanCollapsed(defaultLayout(), REPOSITORY, "a", true);
		const read = readLayout(JSON.parse(JSON.stringify(layout)));
		expect(read.collapsedPlans).toEqual({ [REPOSITORY]: "a" });
		expect(sameLayout(layout, read)).toBe(true);
		expect(sameLayout(layout, defaultLayout())).toBe(false);
		expect(choosePlanCollapsed(layout, REPOSITORY, "a", true)).toBe(layout);
		expect(forgetRepository(layout, REPOSITORY).collapsedPlans).toEqual({});
	});
});

describe("the card over the app's store", () => {
	const settle = async () => {
		for (let round = 0; round < 12; round++) await Bun.sleep(0);
	};

	test("shows the plan the orchestrator proposed through the mock engine", async () => {
		const engine = createMockEngine(sampleRepositories);
		const store = createAppStore(engine, manualClock().schedule);
		store.start();
		await settle();
		await store.savePreferences({ showOrchestration: true });
		await store.locateAgents();
		await settle();
		await store.runOrchestrator(REPOSITORY, orchestratorIn(store.getState(), REPOSITORY).target!, null);
		await settle();
		const session = store.getState().terminals.find(one => one.orchestrator)!.id;
		const request = (await engine.crewCommand(session, { command: "propose", text: JSON.stringify({ tasks: [{ title: "Fix a typo", brief: "Fix it.", branch: "fix-typo" }] }) }))!;
		expect(await engine.crewReply(request)).toBeNull();
		await settle();
		const shown = () => renderToStaticMarkup(<StoreProvider store={store}><CrewPlanCard repository={REPOSITORY} /></StoreProvider>);
		expect(shown()).toContain("-- fix-typo");
		const { proposed } = store.getState().crewPlans[REPOSITORY]!;
		expect(await store.decideCrewPlan({ repository: REPOSITORY, planId: proposed!.id, revision: proposed!.revision, decision: "send-back", comment: "Later." })).toEqual({ outcome: "done" });
		expect(await engine.crewReply(request)).toMatchObject({ decision: "rejected", text: "Later." });
		await settle();
		expect(shown()).toBe("");
	});

	test("a collapsed plan is saved, and the one approved next starts open (issue 1513)", async () => {
		const engine = createMockEngine(sampleRepositories);
		const store = createAppStore(engine, manualClock().schedule);
		store.start();
		await settle();
		await store.savePreferences({ showOrchestration: true });
		await store.locateAgents();
		await settle();
		await store.runOrchestrator(REPOSITORY, orchestratorIn(store.getState(), REPOSITORY).target!, null);
		await settle();
		const session = store.getState().terminals.find(one => one.orchestrator)!.id;
		const approve = async (branch: string) => {
			const request = (await engine.crewCommand(session, { command: "propose", text: JSON.stringify({ tasks: [{ title: "Do it", brief: "Do it.", branch }] }) }))!;
			expect(await engine.crewReply(request)).toBeNull();
			await settle();
			const { proposed } = store.getState().crewPlans[REPOSITORY]!;
			await store.decideCrewPlan({ repository: REPOSITORY, planId: proposed!.id, revision: proposed!.revision, decision: "approve", rows: proposed!.rows });
			await settle();
			return store.getState().crewPlans[REPOSITORY]!.approved!.id;
		};
		const shown = () => renderToStaticMarkup(<StoreProvider store={store}><CrewPlanCard repository={REPOSITORY} /></StoreProvider>);
		const first = await approve("tidy-one");
		store.setPlanCollapsed(REPOSITORY, first, true);
		await settle();
		expect(shown()).toContain("Approved plan: 1 task");
		expect((await engine.loadLayout()).collapsedPlans).toEqual({ [REPOSITORY]: first });
		expect(await approve("tidy-two")).not.toBe(first);
		expect(shown()).toContain('aria-expanded="true"');
		expect(shown()).toContain("-- tidy-two");
	});
});

describe("a raced task (issue 1244)", () => {
	const agents = [{ name: "Codex", command: "codex" }, { name: "Claude Code", command: "claude" }];
	const racers = [{ agent: "Codex" }, { agent: "Claude Code", model: "opus" }];
	const raced = row({ agent: "", racers });
	const from = { agents, locations: null, signIns: null, kinds: {}, lists: {} };

	test("shows the arena command and the assignee one, also for an issue not made yet", () => {
		const [arena, assign, ...rest] = rowCommands(REPOSITORY, raced.issue, { racers, agents });
		expect(rest).toEqual([]);
		expect(arena).toStartWith("timber arena new --tool=codex --runs=1 --tool=claude ");
		expect(arena).toEndWith("-- github:12");
		expect(assign).toBe("timber __app-issue-update --tracker=github --assignee=me -- 12");
		const unmade = rowCommands(REPOSITORY, fresh.issue, { racers, agents });
		expect(unmade).toHaveLength(3);
		expect(unmade[1]).toEndWith("-- github:<the new issue>");
		expect(unmade[2]).toEndWith("-- <the new issue>");
	});

	test("the card has each agent's fields, and unticking Race gives the row back to the first", () => {
		const markup = card({ view: view({ proposed: proposed([raced]) }), agents });
		expect(markup).toContain('aria-label="Race task 1"');
		expect(markup).toContain('aria-label="Agent for task 1, racer 2"');
		expect(markup).not.toContain('aria-label="Agent for task 1"');
		expect(markup).toContain("timber arena new");
		expect(editedRow(raced, raceChange(raced, null))).toEqual(row({ agent: "Codex" }));
		expect(editedRow(row({ model: "gpt" }), raceChange(row({ model: "gpt" }), [{ agent: "Codex" }, { agent: "Claude Code", fields: { agent: "claude", model: "opus", effort: "" } }]))).toEqual(raced);
		expect(sentRow(raced, from)).toEqual(raced);
	});

	test("says on the task why it cannot race here, and holds Approve (issue 1325)", () => {
		const held = new RegExp(`<button type="button" class="button primary" disabled="">${PLAN_TEXT.approve}<`);
		const shown = (here: ReturnType<typeof raceHereOf>) => card({ view: view({ proposed: proposed([raced]) }), agents, here });
		const wide = shown(raceHereOf({ limit: 1 }, null, false));
		expect(wide).toContain("A race of 2 agents needs 2 places, and Workers at once is 1. Raise it or pick fewer agents.");
		expect(wide).toMatch(held);
		const noTool = shown(raceHereOf({ limit: 3 }, { state: "listed", tools: [{ tool: "claude", effort: true, interactive: true }] }, false));
		expect(noTool).toContain("Codex cannot race. The Timber found does not run it in an arena.");
		expect(noTool).toMatch(held);
		const none = shown(raceHereOf({ limit: 3 }, null, true));
		expect(none).toContain('role="alert">The Timber found has no arenas, so nothing can race.');
		expect(none).toMatch(held);
		expect(problemOf(raced, { ...from, here: raceHereOf({ limit: 2 }, null, false) })).toBeNull();
		// A limit not read, or a tool list that could not be read, is left to the desktop on the press.
		expect(raceHereOf(undefined, { state: "failed", message: "Too slow." }, false)).toEqual({ limit: null, tools: null, noArenas: null });
		// A task with one agent is held to none of it.
		expect(problemOf(row(), { ...from, here: raceHereOf({ limit: 1 }, null, true) })).toBeNull();
	});

	test("once approved it names its agents, and says it races, then that it waits for the person's pick", () => {
		const approved = { ...raced, delegatedBy: "r1" };
		const workers = (attempt: object) => dispatches({ workers: ["codex-1", "claude-1"].map(label => ({ tracker: "github", key: "12", worktree: `/w/${label}`, agent: label, workflow: null, attempt: { arena: "gh-12", label, ...attempt } })) });
		expect(describeRowState(approved, workers({}))).toBe("Racing");
		expect(describeRowState(approved, workers({ stopped: true }))).toBe("Pick a winner");
		// One racer that did not start is not the row's failure.
		const failed = { ...workers({}), failures: [{ tracker: "github" as const, key: "12", delegated: "GH-12", kind: "agent" as const, message: "No.", worktree: "/w/codex-1" }] };
		expect(describeRowState(approved, failed)).toBe("Racing");
		expect(describeRowWho(raced)).toBe("Race: Codex; Claude Code \u00b7 opus");
	});
});

describe("a request to add (issue 1343)", () => {
	const request = { id: "a".repeat(32), session: "s", from: "Claude Code", path: "/work/timber-side", worker: "GH-12", brief: "Make the port 8080.", agent: "Codex", heard: true };

	test("one with no worker shows who asked, its brief and agent to edit, and the command that would run", () => {
		const html = card({ view: view({ adds: [request] }) });
		expect(html).toContain(PLAN_TEXT.askedBy("Claude Code", "/work/timber-side"));
		expect(html).toContain(`aria-label="Brief for GH-12"`);
		expect(html).toContain(`aria-label="Agent for GH-12"`);
		expect(html).toContain("-- github:12");
		expect(html).toContain(PLAN_TEXT.briefEnd);
		expect(html).not.toContain(PLAN_TEXT.askerEnded);
		expect(hasPlanToShow(view({ adds: [request] }), undefined)).toBe(true);
	});

	test("one with no brief or no agent cannot be added yet, and one that may not be heard says so", () => {
		const blocked = /disabled=""[^>]*>Add to plan</;
		expect(card({ view: view({ adds: [request] }) })).not.toMatch(blocked);
		expect(card({ view: view({ adds: [{ ...request, brief: "" }] }) })).toMatch(blocked);
		expect(card({ view: view({ adds: [{ ...request, agent: "" }] }) })).toMatch(blocked);
		expect(card({ view: view({ adds: [{ ...request, heard: false }] }) })).toContain(PLAN_TEXT.askerEnded);
	});

	test("one whose worker runs says nothing is run, and what the orchestrator may do with it", () => {
		const html = card({ view: view({ adds: [{ ...request, agent: "", running: true }] }) });
		expect(html).toContain(PLAN_TEXT.runsAlready);
		expect(html).toContain("it hears its results and questions");
		expect(html).not.toContain("timber new");
		expect(html).not.toContain(`aria-label="Agent for GH-12"`);
	});

	test("Add to plan sends the task as the card has it, or nothing of it for a worker that runs", () => {
		const from = { agents: [{ name: "Codex", command: "codex" }], locations: null, signIns: null, kinds: {}, lists: {} };
		expect(addAnswer(false, row({ fallback: { agent: "Claude Code" } }), from)).toEqual({ approve: true, running: false, brief: "Make the port 8080.", agent: "Codex", fallback: { agent: "Claude Code" } });
		expect(addAnswer(true, row(), from)).toEqual({ approve: true, running: true });
	});

	test("the models of each request's agent are read, the one the person picked included", () => {
		const from = { agents: [{ name: "Codex", command: "codex" }, { name: "Claude", command: "claude" }], locations: null, signIns: null, kinds: {}, lists: {} };
		const { heard: _heard, ...saved } = request;
		expect(modelTools(addRows([saved], () => undefined), from)).toBe("codex");
		expect(modelTools(addRows([saved], () => ({ brief: "", agent: "Claude", reason: "" })), from)).toBe("claude");
		expect(addRows([{ ...saved, running: true }], () => undefined)).toEqual([]);
	});

	test("it is kept in the settings file, and a plan with only that is not empty", () => {
		const { heard: _heard, ...saved } = request;
		expect(readCrewPlanSaved({ adds: [saved, { id: "half" }] })!.adds).toEqual([saved]);
		expect(readCrewPlanSaved({ adds: [] })).toBeNull();
	});
});

describe("the plan card's Merge when ready (issue 1554)", () => {
	const rows = [typo];
	const approved = { id: "a", goal: "Ship it.", rows };
	const ticked = (html: string) => /type="checkbox" checked=""\/>Merge when ready/.test(html);

	test("is there before approval, off, and on once the person ticks it", () => {
		const shown = view({ proposed: proposed(rows) });
		expect(card({ view: shown })).toContain("Merge when ready");
		expect(ticked(card({ view: shown }))).toBe(false);
		expect(ticked(card({ view: shown, draft: { rows, comment: "", merge: true } }))).toBe(true);
	});

	test("stays on the approved plan's card, where it can be turned off", () => {
		expect(ticked(card({ view: view({ approved }) }))).toBe(false);
		expect(ticked(card({ view: view({ approved: { ...approved, merge: true }, merge: { on: true, cards: [] } }) }))).toBe(true);
	});

	test("on Bitbucket is not offered, and the card says why", () => {
		const html = card({ view: view({ approved, merge: { on: false, cards: [], unavailable: "Not here." } }) });
		expect(html).toContain("Not here.");
		expect(html).not.toContain(">Merge when ready<");
		expect(html).not.toContain("Merge when ready</label>");
	});
});
