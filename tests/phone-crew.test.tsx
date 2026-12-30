import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ORCHESTRATION_OFF } from "../src/bun/phone-dispatch";
import { type PhoneCrewParts, NOT_LISTED_TO_PLAN, ORCHESTRATOR_CHANGED, ORCHESTRATOR_SLEEPS, crewHandlers } from "../src/bun/phone-crew";
import { phoneOrchestrator } from "../src/phone/orchestration";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { withPlanCollapsed } from "../src/shared/collapsed-plans";
import { changedKept, readPlanFolds } from "../src/phone/folded";
import type { Repository, Worktree } from "../src/shared/model";
import type { OrchestratorOffer } from "../src/shared/orchestrator-start";
import type { TerminalSession } from "../src/shared/terminal";
import { createPhoneOrchestration } from "../src/phone/orchestration-reads";
import { CLEAR_PLAN_TEXT, ClearPlanSheet, clearPlanCounts } from "../src/phone/screens/ClearPlanSheet";
import { CLEAR_UNKNOWN, sendPlanClear } from "../src/phone/plan-send";
import { NOT_CONNECTED, writeUnknown } from "../src/phone/socket-engine";
import { type CrewDecisionAnswer, type CrewRow, PLAN_CHANGED } from "../src/shared/crew-plan";
import type { DispatchState } from "../src/shared/dispatch";
import { PlanCardView } from "../src/phone/screens/PlanCard";
import { IssueTicks, PlanStartScreen, Runs, planTarget } from "../src/phone/screens/PlanStartScreen";
import { PLAN_REVIEW_TEXT, PlanReviewScreen, ProposedRow, takePlan, whyNotApprove } from "../src/phone/screens/PlanReviewScreen";
import type { CrewPlanDecision, CrewPlanView } from "../src/shared/crew-plan";
import { ORCHESTRATOR_TEXT, PLAN_BOX_TEXT } from "../src/mainview/orchestrator-format";
import { PLAN_TEXT } from "../src/mainview/crew-plan-format";

/** The orchestrator and its plan on a phone (issue 1243): what the desktop takes from one, and what the phone makes of what it reads. */

const R = "/work/timber";
const ID = "a".repeat(32);
const plan = { issues: [{ tracker: "github" as const, key: "12" }], goal: "Fix the port." };
const shown = { agent: "Claude Code", command: "claude" };
const offer: OrchestratorOffer = { asleep: false, start: { agent: "Claude Code", command: "claude", note: null, model: "opus" }, why: null };
const row = { id: 1, title: "Fix the port", brief: "Make the port 8080.", issue: { kind: "none" as const, branch: "fix-port" }, agent: "Claude Code" };
const approve = { repository: R, planId: ID, decision: "approve" as const, revision: 1, rows: [row] };
const start = { repository: R, worktree: R, cols: 80, rows: 24, orchestrator: { plan, shown } };

describe("what a phone may send", () => {
	const takes = (method: keyof typeof PHONE_METHODS, value: unknown) => (PHONE_METHODS[method].params as (params: unknown) => { ok: boolean })(value).ok;

	test("a decision is approve, send back, or clear, with exactly its parts", () => {
		expect(takes("decideCrewPlan", approve)).toBe(true);
		expect(takes("decideCrewPlan", { repository: R, planId: ID, decision: "send-back", revision: 1, comment: "No." })).toBe(true);
		const clear = { repository: R, planId: ID, decision: "clear" };
		expect(takes("decideCrewPlan", clear)).toBe(true);
		expect(PHONE_METHODS.decideCrewPlan.permissionOf!(clear)).toBeNull();
		for (const bad of [
			{ ...clear, revision: 1 }, { ...clear, rows: [] }, { ...clear, comment: "" }, { ...clear, planId: 7 }, { ...approve, comment: "x" }, { ...approve, rows: [{ ...row, title: 7 }] },
			{ ...approve, rows: "all" }, { ...approve, revision: "1" }, { ...approve, by: "desktop" }, null,
		]) expect(takes("decideCrewPlan", bad)).toBe(false);
	});

	test("an approval that creates an issue needs what creating one needs", () => {
		const permissionOf = PHONE_METHODS.decideCrewPlan.permissionOf!;
		expect(permissionOf(approve)).toBeNull();
		expect(permissionOf({ ...approve, rows: [row, { ...row, id: 2, issue: { kind: "new", tracker: "github", title: "T", body: "" } }] })).toBe("issues");
	});

	test("Pause, a task outside the plan, and a start of the orchestrator take their own parts only", () => {
		expect(takes("pauseCrew", { repository: R, paused: true })).toBe(true);
		expect(takes("pauseCrew", { repository: R, paused: "yes" })).toBe(false);
		expect(takes("decideCrewTask", { repository: R, id: ID, approve: false })).toBe(true);
		expect(takes("decideCrewTask", { repository: R, id: ID })).toBe(false);
		expect(takes("openTerminal", start)).toBe(true);
		expect(takes("openTerminal", { ...start, orchestrator: { plan } })).toBe(false);
		expect(takes("openTerminal", { ...start, orchestrator: { shown } })).toBe(false);
		expect(takes("openTerminal", { ...start, orchestrator: { plan, shown, prompt: "x" } })).toBe(false);
	});
});

/** The phone's rules over a desktop that records what reaches it. */
function desktop(over: { on?: boolean; offer?: OrchestratorOffer | null; listed?: boolean; repository?: boolean } = {}) {
	const reached: [string, unknown][] = [];
	const state = { on: over.on ?? true, offer: over.offer === undefined ? offer : over.offer };
	const note = (name: string, value: unknown) => void reached.push([name, value]);
	const shared = {
		readShowOrchestration: async () => state.on,
		readOrchestrator: async () => state.offer,
		readCrewPlan: async () => null,
		pauseCrew: async (request: unknown) => (note("pause", request), { outcome: "done" as const }),
		planWithOrchestrator: async (request: unknown) => (note("plan", request), { outcome: "pasted" as const }),
	};
	const parts: PhoneCrewParts = {
		repositories: { includes: async () => over.repository ?? true },
		listed: { allowsAll: async () => over.listed ?? true },
		wakes: { open: async request => (note("open", request), { outcome: "failed" as const, message: "Recorded." }) },
		removals: { holds: () => false },
		crewPlans: {
			decide: async (decision, whyNot) => (note("decide", [decision, whyNot?.()]), { outcome: "done" as const }),
			decideAsk: async (decision, whyNot) => (note("task", [decision, whyNot?.()]), { outcome: "done" as const }),
			changeMerge: async (request, whyNot) => (note("merge", [request, whyNot?.()]), { outcome: "done" as const }),
		},
	};
	return { handlers: crewHandlers(shared as never, parts), reached, state };
}

const stays = () => null;

describe("the desktop's rules for a phone", () => {
	test("while Orchestration is off a phone reads nothing of it and changes nothing", async () => {
		const { handlers, reached } = desktop({ on: false });
		const off = { outcome: "refused" as const, message: ORCHESTRATION_OFF };
		expect(await handlers.readOrchestrator(R)).toBeNull();
		expect(await handlers.readCrewPlan(R)).toBeNull();
		expect(await handlers.pauseCrew({ repository: R, paused: true })).toEqual(off);
		expect(await handlers.decideCrewPlan(approve, stays)).toEqual(off);
		expect(await handlers.decideCrewTask({ repository: R, id: ID, approve: true }, stays)).toEqual(off);
		expect(await handlers.planWithOrchestrator({ repository: R, session: "s1", ...plan }, stays)).toEqual(off);
		expect(await handlers.openTerminal(start, stays)).toEqual({ outcome: "failed", message: ORCHESTRATION_OFF });
		expect(reached).toEqual([]);
	});

	test("a decision asks again in its own turn whether the phone may still make it", async () => {
		const { handlers, reached } = desktop();
		let gone: string | null = null;
		await handlers.decideCrewPlan(approve, () => gone);
		gone = "This phone was removed.";
		await handlers.decideCrewTask({ repository: R, id: ID, approve: true }, () => gone);
		expect(reached.map(([, value]) => (value as unknown[])[1])).toEqual([null, "This phone was removed."]);
	});

	test("merging when ready (issue 1554) is changed only while Orchestration is on, by a phone that may still ask", async () => {
		const change = { repository: R, planId: ID, change: { kind: "plan" as const, on: true } };
		const off = desktop({ on: false });
		expect(await off.handlers.changeCrewMerge(change, stays)).toEqual({ outcome: "refused", message: ORCHESTRATION_OFF });
		expect(off.reached).toEqual([]);
		const { handlers, reached } = desktop();
		await handlers.changeCrewMerge(change, () => "This phone was removed.");
		expect(reached).toEqual([["merge", [change, "This phone was removed."]]]);
	});

	test("a clear is refused while Orchestration is off, and asks in its own turn whether the phone was removed", async () => {
		const clear = { repository: R, planId: ID, decision: "clear" as const };
		const off = desktop({ on: false });
		expect(await off.handlers.decideCrewPlan(clear, stays)).toEqual({ outcome: "refused", message: ORCHESTRATION_OFF });
		expect(off.reached).toEqual([]);
		const { handlers, reached } = desktop();
		await handlers.decideCrewPlan(clear, () => "This phone was removed.");
		expect(reached).toEqual([["decide", [clear, "This phone was removed."]]]);
	});

	test("a plan takes only issues that a list answered to a phone holds, of a listed repository, from a phone that may still send it", async () => {
		const request = { repository: R, session: "s1", ...plan };
		expect(await desktop({ listed: false }).handlers.planWithOrchestrator(request, stays)).toEqual({ outcome: "refused", message: NOT_LISTED_TO_PLAN });
		expect(await desktop({ repository: false }).handlers.planWithOrchestrator(request, stays)).toMatchObject({ outcome: "refused" });
		expect(await desktop().handlers.planWithOrchestrator(request, () => "Gone.")).toEqual({ outcome: "refused", message: "Gone." });
		const { handlers, reached } = desktop({ listed: false });
		expect(await handlers.planWithOrchestrator({ ...request, issues: [] }, stays)).toEqual({ outcome: "pasted" });
		expect(reached.map(([name]) => name)).toEqual(["plan"]);
	});

	test("the orchestrator starts with the desktop's agent and model, only as the phone showed it", async () => {
		const { handlers, reached, state } = desktop();
		await handlers.openTerminal(start, stays);
		expect(reached).toEqual([["open", { repository: R, worktree: R, cols: 80, rows: 24, agent: "Claude Code", model: "opus", orchestrator: { plan } }]]);
		reached.length = 0;
		const refused = async (message: string) => expect(await handlers.openTerminal(start, stays)).toEqual({ outcome: "failed", message });
		state.offer = { ...offer, start: { ...offer.start!, command: "claude --dangerously-skip-permissions" } };
		await refused(ORCHESTRATOR_CHANGED);
		state.offer = { ...offer, start: { ...offer.start!, agent: "Codex" } };
		await refused(ORCHESTRATOR_CHANGED);
		state.offer = null;
		await refused(ORCHESTRATOR_CHANGED);
		state.offer = { asleep: true, start: null, why: null };
		await refused(ORCHESTRATOR_SLEEPS);
		state.offer = { asleep: false, start: null, why: "No agent." };
		await refused("No agent. Nothing was started.");
		expect(reached).toEqual([]);
		state.offer = offer;
		expect(await handlers.openTerminal({ ...start, worktree: `${R}-other` }, stays)).toMatchObject({ outcome: "failed" });
		expect(await handlers.openTerminal(start, () => "Gone.")).toEqual({ outcome: "failed", message: "Gone." });
		expect(reached).toEqual([]);
	});

	test("a start that is not the orchestrator's is the window's own, from a phone that may still ask", async () => {
		const { handlers, reached } = desktop({ on: false });
		const plain = { repository: R, worktree: R, cols: 80, rows: 24 };
		await handlers.openTerminal(plain, stays);
		expect(await handlers.openTerminal(plain, () => "Gone.")).toEqual({ outcome: "failed", message: "Gone." });
		expect(reached).toEqual([["open", plain]]);
	});
});

const primary = { id: "id:primary", path: R } as Worktree;
const repository = { path: R, worktrees: [primary] } as unknown as Repository;
const session = (id: string, over: Record<string, unknown> = {}) =>
	({ id, worktree: primary.id, repository: R, kind: "agent", name: "Claude Code", state: { kind: "running" }, status: null, children: [], ...over }) as unknown as TerminalSession;
const card = (sessions: TerminalSession[], sleeping: string[] = [], offered: OrchestratorOffer | null = offer) =>
	phoneOrchestrator(repository, { arenas: undefined, pullRequests: undefined, sessions, sleeping }, offered);

describe("the orchestrator's card", () => {
	test("holds the marked orchestrator, then one asleep, then an agent of the main checkout, as the desktop's tile does", () => {
		const asleep: OrchestratorOffer = { asleep: true, start: null, why: null };
		expect(card([session("plain"), session("marked", { orchestrator: true })], [], asleep).running?.session.id).toBe("marked");
		expect(card([session("plain")], [], asleep)).toMatchObject({ running: null, asleep: true });
		expect(card([session("plain")], [primary.id]).running?.session.id).toBe("plain");
		expect(card([], [primary.id])).toMatchObject({ running: null, asleep: true });
		expect(card([])).toMatchObject({ running: null, asleep: false, agent: "Claude Code", worktree: primary.id });
	});

	test("Plan goes to the running session, else starts what was shown, and waits while the starting prompt does", () => {
		expect(planTarget(card([session("s1")]), offer)).toEqual({ session: "s1" });
		expect(planTarget(card([]), offer)).toEqual(shown);
		expect(planTarget(card([session("s1", { prompt: { state: "pending" } })]), offer)).toBeNull();
		expect(planTarget(card([], [primary.id]), offer)).toBeNull();
		expect(planTarget(card([], [], null), null)).toBeNull();
		expect(planTarget(card([]), { asleep: false, start: null, why: "No agent." })).toBeNull();
	});
});

test("Plan work says what runs, and before a send to a running one how the message reaches it", () => {
	const draw = (sessions: TerminalSession[]) => {
		const orchestrator = card(sessions);
		return renderToStaticMarkup(<Runs orchestrator={orchestrator} offer={offer} target={planTarget(orchestrator, offer)} />);
	};
	expect(draw([])).toContain("claude");
	expect(draw([])).not.toContain(PLAN_BOX_TEXT.asking);
	expect(draw([session("s1")])).toContain(PLAN_BOX_TEXT.asking);
	expect(draw([session("s1", { kind: "terminal", orchestrator: true, typed: { program: "claude" } })])).toContain(PLAN_BOX_TEXT.typed);
});

test("a task whose issue may exist already says so, and is created again only by a press", () => {
	const draw = (unsure: boolean) => renderToStaticMarkup(
		<ProposedRow
			repository={R} row={{ ...row, issue: { kind: "new", tracker: "github", title: "T", body: "" }, ...(unsure ? { unsure: "The tracker did not answer." } : {}) }} at={0} count={1} off={false}
			from={{ agents: [{ name: "Claude Code", command: "claude" }], locations: null, signIns: null, kinds: {}, lists: {} }} read edit={() => undefined} move={() => undefined} remove={() => undefined}
		/>,
	);
	expect(draw(false)).not.toContain(PLAN_TEXT.createAgain);
	expect(draw(true)).toContain(PLAN_TEXT.createAgain);
	expect(draw(true)).toContain("The tracker did not answer.");
});

const nothing = () => undefined;
const planView = (over: Partial<CrewPlanView> = {}): CrewPlanView => ({ repository: R, proposed: null, approved: null, asks: [], paused: false, deciding: false, ...over });
const proposed = { id: ID, revision: 1, session: "s1", goal: "Ship the port", heard: true, rows: [row] };
/** A board that already read this. */
function boardWith(over: { plan?: CrewPlanView; offer?: OrchestratorOffer | null }) {
	const board = createPhoneOrchestration(R);
	const state = { ...board.getState(), ...over };
	return { ...board, getState: () => state };
}
const named = { ...repository, name: "timber" } as Repository;

test("Plan work says why nothing can be sent", () => {
	const why = (sessions: TerminalSession[], sleeping: string[], offered: OrchestratorOffer | null | undefined) => {
		const orchestrator = phoneOrchestrator(repository, { arenas: undefined, pullRequests: undefined, sessions, sleeping }, offered);
		return renderToStaticMarkup(<Runs orchestrator={orchestrator} offer={offered} target={planTarget(orchestrator, offered)} />);
	};
	expect(why([session("s1", { prompt: { state: "pending" } })], [], offer)).toContain(ORCHESTRATOR_TEXT.starting);
	expect(why([], [primary.id], offer)).toContain(ORCHESTRATOR_TEXT.startFirst);
	expect(why([], [], undefined)).toContain("Reading what would start.");
	expect(why([], [], null)).toContain("could not be read");
	expect(why([], [], { asleep: false, start: null, why: "No agent." })).toContain("No agent.");
});

test("the open issues are read, said to be unread, or ticked", () => {
	const draw = (open: Record<string, unknown>) => renderToStaticMarkup(<IssueTicks open={{ refresh: nothing, ...open } as never} issues={[{ tracker: "github", key: "12" }]} off={false} tick={nothing} />);
	expect(draw({ body: { kind: "loading" }, found: null, tracker: null })).toContain("Reading the open issues.");
	expect(draw({ body: { kind: "quiet", message: "No tracker here." }, found: null, tracker: null })).toContain('data-action="refresh"');
	expect(draw({ body: { kind: "issues" }, found: null, tracker: null })).toBe("");
	const listed = draw({ body: { kind: "issues" }, found: { issues: [{ key: "12", title: "Fix the port" }], truncated: true }, tracker: "github" });
	expect(listed).toContain("Fix the port");
	expect(listed).toContain("checked");
});

test("Plan work waits for a goal or an issue before it sends", () => {
	const markup = renderToStaticMarkup(
		<PlanStartScreen engine={{} as never} repository={named} board={boardWith({ offer })} pullRequests={undefined} sessions={[]} sleeping={[]} status="demo" onBack={nothing} onOpen={nothing} />,
	);
	expect(markup).toContain(PLAN_BOX_TEXT.empty);
	expect(markup).toContain('data-action="plan" disabled=""');
});

test("the review screen shows the proposed plan, or says it is not there", () => {
	const draw = (plan: CrewPlanView | undefined) => renderToStaticMarkup(
		<PlanReviewScreen engine={{} as never} repository={named} board={boardWith(plan === undefined ? {} : { plan })} pullRequests={undefined} status="demo" onBack={nothing} />,
	);
	expect(draw(undefined)).toContain("Reading the plan.");
	expect(draw(planView())).toContain(PLAN_REVIEW_TEXT.gone);
	const shownPlan = draw(planView({ proposed }));
	expect(shownPlan).toContain("Ship the port");
	expect(shownPlan).toContain(PLAN_REVIEW_TEXT.reading);
	expect(shownPlan).toContain('data-action="approve" disabled=""');
	expect(shownPlan).toContain(PLAN_TEXT.briefEnd);
});

test("an approval is kept back until the desktop is read, allows its issues, and fits one message", () => {
	const approval = approve as CrewPlanDecision;
	const why = (over: Partial<Parameters<typeof whyNotApprove>[0]>) => whyNotApprove({ read: true, creates: false, allowsIssues: false, approval, ...over });
	expect(why({})).toBeNull();
	expect(why({ approval: null })).toBeNull();
	expect(why({ read: false })).toBe(PLAN_REVIEW_TEXT.reading);
	expect(why({ creates: true, allowsIssues: undefined })).toBe(PLAN_REVIEW_TEXT.reading);
	expect(why({ creates: true })).toBe(PLAN_REVIEW_TEXT.issuesOff);
	expect(why({ creates: true, allowsIssues: true })).toBeNull();
	expect(why({ approval: { ...approve, rows: [{ ...row, brief: "x".repeat(70_000) }] } as CrewPlanDecision })).toBe(PLAN_REVIEW_TEXT.tooLarge);
});

test("a plan that takes another's place is news, and gets a draft of its own", () => {
	const board = createPhoneOrchestration(R);
	expect(takePlan(board, [row], "one", null)).toBe(false);
	board.keepPlanDraft({ base: "one", draft: { rows: [row], comment: "Mine." } });
	expect(takePlan(board, [row], "one", "one")).toBe(false);
	expect(board.planDraft()?.draft.comment).toBe("Mine.");
	expect(takePlan(board, [row], "two", "one")).toBe(true);
	expect(board.planDraft()).toMatchObject({ base: "two", draft: { comment: "" } });
});

test("the plan's card shows what waits, and what was approved", () => {
	const draw = (view: CrewPlanView) => renderToStaticMarkup(<PlanCardView view={view} dispatches={undefined} off={false} onPause={nothing} onAsk={nothing} onMerge={nothing} onReview={nothing} onClear={nothing} collapsed={false} onCollapse={nothing} />);
	const waiting = draw(planView({ proposed, paused: true, asks: [{ id: "a1", worker: "GH-12", reason: "One more.", brief: "Do it." }] as never }));
	expect(waiting).toContain(PLAN_TEXT.paused);
	expect(waiting).toContain("data-plan-review");
	expect(waiting).toContain("One more.");
	// What is added under the brief is there to read before "Start it" (issue 1242).
	expect(waiting).toContain(PLAN_TEXT.briefEnd);
	expect(draw(planView({ proposed }))).not.toContain(PLAN_TEXT.briefEnd);
	// A request to add is answered at the desktop only (issue 1343).
	expect(draw(planView({ adds: [{ id: "a1" }] as never }))).toContain("1 request to add waits at the desktop.");
	expect(draw(planView({ proposed: { ...proposed, heard: false } }))).toContain(renderToStaticMarkup(<>{PLAN_TEXT.unheard}</>));
	const approved = draw(planView({ approved: { goal: "Ship the port", rows: [row] } as never }));
	expect(approved).toContain(PLAN_TEXT.approved);
	expect(approved).not.toContain("data-plan-review");
	// A worker added while it ran (issue 1341) has no command, and a new plan says it keeps them.
	const kept = { ...row, issue: { kind: "use", tracker: "github", key: "12" }, added: {} };
	const added = draw(planView({ approved: { goal: "", rows: [kept] } as never }));
	expect(added).toContain(PLAN_TEXT.added);
	expect(added).not.toContain("--no-agent");
	expect(draw(planView({ proposed, approved: { goal: "", rows: [kept] } as never }))).toContain("keeps the workers you added: GH-12");
});

test("a collapsed approved plan is one line in the desktop's words, and what waits stays (issue 1513)", () => {
	const view = planView({ approved: { id: "a", goal: "Ship the port", rows: [row] } as never, asks: [{ id: "a1", worker: "GH-12", reason: "One more.", brief: "Do it." }] as never });
	const shut = renderToStaticMarkup(<PlanCardView view={view} dispatches={undefined} off={false} onPause={nothing} onAsk={nothing} onMerge={nothing} onReview={nothing} onClear={nothing} collapsed onCollapse={nothing} />);
	expect(shut).toContain("Approved plan: 1 task</button>");
	expect(shut).toContain('aria-expanded="false"');
	expect(shut).not.toContain("Ship the port");
	expect(shut).not.toContain("data-plan-row");
	for (const words of [PLAN_TEXT.pause, PLAN_TEXT.start, "One more."]) expect(shut).toContain(words);
});

test("what is collapsed is read back, the demo's is never saved, and an unreadable value is nothing collapsed (issue 1513)", () => {
	const kept = { saved: { "/work/a": "p" }, demo: {} };
	expect(changedKept(kept, true, plans => withPlanCollapsed(plans, "/demo/a", "d", true))).toEqual({ folds: { demo: { "/demo/a": "d" } }, save: null });
	const saved = changedKept(kept, false, plans => withPlanCollapsed(plans, "/work/b", "q", true))!;
	expect(readPlanFolds(saved.save)).toEqual({ "/work/a": "p", "/work/b": "q" });
	for (const bad of [null, "{", "[]"]) expect(readPlanFolds(bad)).toEqual({});
});

describe("what the sheet that clears a plan counts (issue 1560)", () => {
	const task = (id: number, branch: string, handed = true): CrewRow => ({ ...row, id, issue: { kind: "none", branch }, ...(handed ? { delegatedBy: "d" } : {}) });
	const worker = (branch: string) => ({ branch, delegated: `worker:${branch}`, agent: null, workflow: null, brief: "" });
	const state = (over: Partial<DispatchState> = {}): DispatchState => ({ repository: R, starting: [], failures: [], workers: [], queue: [], limit: 3, taken: 0, notOffered: [], ...over });

	test("each count says one task or several, and one that is zero is left out", () => {
		const rows = [task(1, "a", false), task(2, "b"), task(3, "c"), task(4, "d")];
		const workers = [{ ...worker("b"), worktree: "/b", place: true as const }, { ...worker("c"), worktree: "/c", place: true as const }, { ...worker("d"), worktree: "/d" }];
		expect(clearPlanCounts(rows, state({ workers }))).toEqual(["1 task not handed out.", "2 tasks still running."]);
		expect(clearPlanCounts(rows.slice(1, 2), state({ notStarted: ["worker:b"] }))).toEqual(["1 task did not start."]);
		expect(clearPlanCounts(rows.slice(3), state({ workers }))).toEqual([]);
	});

	test("a queued task is not counted, and the sheet says it stays in the queue", () => {
		expect(clearPlanCounts([task(1, "a")], state({ queue: [{ ...worker("a"), now: false }] as never }))).toEqual([CLEAR_PLAN_TEXT.queued]);
	});

	test("without where Dispatch stands, it says that running and not started are not known", () => {
		for (const unread of [undefined, null]) {
			expect(clearPlanCounts([task(1, "a", false), task(2, "b")], unread)).toEqual(["1 task not handed out.", CLEAR_PLAN_TEXT.unread]);
			expect(clearPlanCounts([task(1, "a", false)], unread)).toEqual(["1 task not handed out."]);
		}
	});
});

describe("a clear sent from the phone (issue 1560)", () => {
	const send = (decideCrewPlan: () => Promise<CrewDecisionAnswer>) => sendPlanClear({ decideCrewPlan }, { repository: R, planId: ID });

	test("says it was done, or why nothing was cleared", async () => {
		expect(await send(async () => ({ outcome: "done" }))).toEqual({ outcome: "done" });
		expect(await send(async () => ({ outcome: "refused", message: PLAN_CHANGED }))).toEqual({ outcome: "refused", message: PLAN_CHANGED });
		expect(await send(async () => Promise.reject(new Error(NOT_CONNECTED)))).toEqual({ outcome: "refused", message: `${NOT_CONNECTED} Nothing was cleared.` });
	});

	test("with no answer says it is not known whether the plan was cleared", async () => {
		const lost = writeUnknown("The connection was lost.");
		expect(await send(async () => Promise.reject(new Error(lost)))).toEqual({ outcome: "unknown", message: `${lost} ${CLEAR_UNKNOWN}` });
	});
});

describe("the sheet that clears a plan, drawn (issue 1560)", () => {
	const nothing = () => undefined;
	const draw = (over: { changed?: boolean; running?: boolean; connected?: boolean }) =>
		renderToStaticMarkup(<ClearPlanSheet counts={["1 task not handed out."]} changed={false} running={false} connected onClear={nothing} onCancel={nothing} {...over} />);
	const clear = (html: string) => /<button[^>]*data-action="clear-plan"[^>]*>[^<]*<\/button>/.exec(html)?.[0];

	test("says what clearing does and what it counts, and takes the press while connected", () => {
		const html = draw({});
		for (const words of [CLEAR_PLAN_TEXT.title, CLEAR_PLAN_TEXT.note, "1 task not handed out."]) expect(html).toContain(words);
		expect(clear(html)).toContain(PLAN_TEXT.clear);
		expect(clear(html)).not.toContain("disabled");
	});

	test("takes no press while the desktop cannot be asked, or while the clear runs", () => {
		expect(clear(draw({ connected: false }))).toContain("disabled");
		const running = clear(draw({ running: true }));
		expect(running).toContain("disabled");
		expect(running).toContain(CLEAR_PLAN_TEXT.clearing);
	});

	test("for a plan that was replaced, says so and offers only Close", () => {
		const html = draw({ changed: true });
		expect(html).toContain(PLAN_CHANGED);
		expect(clear(html)).toBeUndefined();
		expect(html).toContain(">Close</button>");
		expect(html).not.toContain(CLEAR_PLAN_TEXT.note);
	});
});
