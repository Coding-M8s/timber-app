import { describe, expect, test } from "bun:test";
import { LOCKED_NOTE, PICKER_TEXT, chatBriefed, messageFor, pickerEntries, waitingOf } from "../src/mainview/orchestrator-pick-format";
import type { OrchestratorSources } from "../src/mainview/orchestrator-format";
import { LAST, type PickList, askedOf, dialogWords, pickStep, planned } from "../src/mainview/orchestrator-pick-plan";
import type { SavedChip } from "../src/mainview/store/state";
import type { ApprovedPlan, CrewRow, WorkerPull } from "../src/shared/crew-plan";
import { readCrewPlanSaved, rowWorker } from "../src/shared/crew-plan";
import type { DispatchState } from "../src/shared/dispatch";
import { MOVED_ORCHESTRATOR, NOTHING_WAITS, ORCHESTRATOR_BRIEF, PICK_BLOCKS, PICK_CHANGED, PLAN_WAITS_NOTE, asksWaitNote, orchestratorOpen, pickMessage, planMessage, planText, unmarked, whyNotCommanding } from "../src/shared/orchestrator";
import { NOT_ORCHESTRATOR } from "../src/shared/crew";
import { readPick } from "../src/shared/orchestrator-pick";
import { planUnderWay } from "../src/shared/plan-standing";
import { parseSavedSessions, unmarkedSaved } from "../src/shared/saved-sessions";
import type { TerminalSession } from "../src/shared/terminal";

/** Picking the orchestrator (issue 1557): what a chat is sent, who is listed, and when nothing can be picked. */

const REPOSITORY = "/work/timber";
const PLAN = { issues: [{ tracker: "github" as const, key: "41" }], goal: "Fix the login" };

const session = (id: string, more: object = {}): TerminalSession => ({
	id, repository: REPOSITORY, worktree: "primary", path: REPOSITORY, name: id, shell: "/bin/sh", command: "claude", kind: "agent", state: { kind: "running" }, program: "claude", status: null, ...more,
}) as TerminalSession;

const chip = (id: string, more: object = {}): SavedChip => ({
	id, repository: REPOSITORY, path: REPOSITORY, worktree: "primary", index: 0,
	saved: { kind: "agent", name: id, agent: "Claude Code", ...more },
});

const sources = (sessions: TerminalSession[], sleeping: SavedChip[] = []): OrchestratorSources => ({
	listed: true, sessions, sleeping, agents: [{ name: "Claude Code", command: "claude" }], locations: null, pick: { kind: "none" } as never, signInKinds: {}, role: null as never, seen: {},
});

describe("what a picked chat is sent", () => {
	test("one that was not sent the starting prompt gets it, with what waits or the word to wait", () => {
		expect(pickMessage(false, NOTHING_WAITS)).toBe(`${ORCHESTRATOR_BRIEF}\n\nWait for the person to say what to plan.`);
		expect(pickMessage(false, { planWaits: true, asks: [] })).toBe(`${ORCHESTRATOR_BRIEF}\n\n${PLAN_WAITS_NOTE}`);
	});

	test("one that was sent it gets only what waits, and nothing with nothing waiting", () => {
		expect(pickMessage(true, NOTHING_WAITS)).toBeNull();
		expect(pickMessage(true, { planWaits: true, asks: ["issue:41"] })).toBe(`${PLAN_WAITS_NOTE}\n\n${asksWaitNote(["issue:41"])}`);
	});

	test("a plan goes to it alone", () => {
		expect(planText(PLAN, true)).toBe(planMessage(PLAN));
		expect(planText(PLAN, false)).toContain(ORCHESTRATOR_BRIEF);
	});

	test("a chat marked before that was kept counts as sent it, and a sleeping one with no conversation does not", () => {
		expect(chatBriefed({ kind: "running", session: session("old", { orchestrator: true }) })).toBe(true);
		expect(chatBriefed({ kind: "running", session: session("new", { orchestrator: true, briefed: false }) })).toBe(false);
		expect(chatBriefed({ kind: "asleep", chip: chip("gone", { briefed: true }) })).toBe(false);
		const kept = chip("kept", { briefed: true, conversation: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" });
		expect(chatBriefed({ kind: "asleep", chip: kept })).toBe(true);
		// A conversation that turns out to be gone starts anew.
		expect(messageFor({ kind: "asleep", chip: kept }, NOTHING_WAITS, true)).toContain(ORCHESTRATOR_BRIEF);
	});

	test("what waits is the proposed plan, or a decision nobody heard, and each ask", () => {
		expect(waitingOf(undefined)).toEqual(NOTHING_WAITS);
		expect(waitingOf({ proposed: null, unheard: true, asks: [{ worker: "issue:41" }] } as never)).toEqual({ planWaits: true, asks: ["issue:41"] });
	});
});

describe("the mark and what a chat knows", () => {
	test("a chat taken over from is unmarked, keeps what it was sent, and no longer waits to be sent the prompt", () => {
		const waiting = unmarked(session("a", { orchestrator: true, prompt: { state: "pending" } }));
		expect(waiting.orchestrator).toBeUndefined();
		expect(waiting.prompt).toBeUndefined();
		expect(waiting.briefed).toBe(false);
		expect(unmarked(session("b", { orchestrator: true })).briefed).toBe(true);
	});

	test("its saved chip says the same after a restart", () => {
		const saved = unmarkedSaved({ kind: "agent", name: "a", agent: "Claude Code", orchestrator: true });
		expect(saved).toEqual({ kind: "agent", name: "a", agent: "Claude Code", briefed: true });
		const read = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { primary: { shown: 0, sessions: [saved] } } }));
		expect(read.ok).toBe(true);
		expect(JSON.stringify(read)).toContain('"briefed":true');
	});

	test("a command of a chat that led is told another does now, and one that never led is told it is none", () => {
		expect(whyNotCommanding({ briefed: true }, true)).toBe(MOVED_ORCHESTRATOR);
		expect(whyNotCommanding({}, true)).toBe(NOT_ORCHESTRATOR);
		expect(whyNotCommanding({ briefed: true }, false)).toBe(NOT_ORCHESTRATOR);
		expect(whyNotCommanding(undefined, true)).toBe(NOT_ORCHESTRATOR);
	});
});

describe("how a picked chat starts", () => {
	const taken = { kind: "prompt" as const, text: "Lead now.", takes: true as const, orchestrator: true as const };
	const allowed = { runs: true, refusal: () => null };

	test("it takes the mark beside the one that runs, with its own words or none", () => {
		expect(orchestratorOpen({ orchestrator: {} }, { chop: taken, resumed: false, ...allowed })).toEqual({ ok: true, as: { orchestrator: true, briefed: false, takes: true, chop: taken } });
		expect(orchestratorOpen({ orchestrator: {}, briefed: true }, { chop: { ...taken, silent: true }, resumed: true, ...allowed })).toEqual({ ok: true, as: { orchestrator: true, briefed: true, takes: true, chop: undefined } });
	});

	test("nothing starts when its conversation is gone since its words were made, or the rules bar it", () => {
		const stale = orchestratorOpen({ orchestrator: {}, briefed: true }, { chop: taken, resumed: false, ...allowed });
		expect(stale).toEqual({ ok: false, result: { outcome: "failed", message: `${PICK_CHANGED} Nothing was started.` } });
		expect(orchestratorOpen({ orchestrator: {} }, { chop: taken, resumed: false, runs: false, refusal: () => "No." })).toMatchObject({ ok: false });
	});
});

describe("a pick as it crosses the bridge", () => {
	test("a chat to start keeps only what a pick may ask, in the main checkout, as the orchestrator", () => {
		const read = readPick({ repository: REPOSITORY, message: null, chat: { open: { agent: "Claude Code", worktree: "/elsewhere", command: "rm", briefed: true, cols: 100, rows: 30 } } });
		expect(read).toEqual({ repository: REPOSITORY, message: null, chat: { open: { repository: REPOSITORY, worktree: REPOSITORY, agent: "Claude Code", orchestrator: {}, briefed: true, cols: 100, rows: 30 } } });
	});

	test("anything else is refused", () => {
		for (const value of [null, {}, { repository: REPOSITORY, chat: { session: "a" } }, { repository: REPOSITORY, message: null, chat: { open: {} } }]) expect(readPick(value)).toBeNull();
	});
});

describe("when an approved plan is under way", () => {
	const row: CrewRow = { id: 1, title: "Login", brief: "", issue: { kind: "use", tracker: "github", key: "41" }, agent: "Codex", delegatedBy: "lead" } as CrewRow;
	const worker = rowWorker(row)!;
	const approved = { rows: [row] } as unknown as ApprovedPlan;
	const dispatches = (more: Partial<DispatchState> = {}): DispatchState => ({ repository: REPOSITORY, queue: [], workers: [], failures: [], notOffered: [], ...more }) as unknown as DispatchState;
	const task = (more: object = {}) => ({ tracker: "github", key: "41", agent: "Codex", ...more }) as never;
	const pull = (state: WorkerPull["state"]): WorkerPull[] => [{ worker, state }];

	test("no plan is none, and before Dispatch is read every task counts", () => {
		expect(planUnderWay(null, undefined)).toBe(false);
		expect(planUnderWay(approved, undefined)).toBe(true);
	});

	test("a task not handed out or running is", () => {
		expect(planUnderWay({ rows: [{ ...row, delegatedBy: undefined }] } as unknown as ApprovedPlan, dispatches())).toBe(true);
		expect(planUnderWay(approved, dispatches({ workers: [task({ place: "w" })] }))).toBe(true);
	});

	test("its pull request ends it once ready, merged, or closed, and not while opened or stuck", () => {
		const finished = dispatches({ workers: [task()] });
		for (const state of ["opened", "stuck"] as const) expect(planUnderWay(approved, finished, pull(state))).toBe(true);
		for (const state of ["ready", "merged", "closed"] as const) expect(planUnderWay(approved, finished, pull(state))).toBe(false);
		expect(planUnderWay(approved, finished)).toBe(false);
	});

	test("a worker that was removed with no pull request no longer counts", () => {
		expect(planUnderWay(approved, dispatches())).toBe(false);
	});
});

describe("the list", () => {
	const lead = session("lead", { orchestrator: true, briefed: true });
	const other = session("other");
	const typed = session("typed", { kind: "terminal", program: undefined, typed: { program: "claude" } as never });

	test("running agents, then sleeping ones, then typed ones, with the one that leads ticked", () => {
		const entries = pickerEntries(sources([typed, other, lead], [chip("asleep")]), NOTHING_WAITS, false);
		expect(entries.map(entry => [entry.id, entry.current, entry.off])).toEqual([["other", false, false], ["lead", true, false], ["asleep", false, false], ["typed", false, true]]);
		expect(entries[2]!.note).toBe(PICKER_TEXT.asleep);
		expect(entries[3]!.note).toBe(PICKER_TEXT.typed("Claude Code"));
	});

	test("a reviewer, one that ended, and a shell are not listed", () => {
		const entries = pickerEntries(sources([lead, session("reviewer", { reviewer: true }), session("ended", { state: { kind: "exited", exitCode: 0, signal: null } }), session("shell", { kind: "terminal", program: undefined })]), NOTHING_WAITS, false);
		expect(entries.map(entry => entry.id)).toEqual(["lead"]);
	});

	test("a chat in a turn is off only while it would be sent something, and says why", () => {
		const working = session("working", { status: { state: "working" } as never });
		const [entry] = pickerEntries(sources([working]), NOTHING_WAITS, false);
		expect(entry).toMatchObject({ off: true, note: PICK_BLOCKS.busy });
		const told = session("told", { status: { state: "working" } as never, briefed: true });
		expect(pickerEntries(sources([told]), NOTHING_WAITS, false)[0]!.off).toBe(false);
		expect(pickerEntries(sources([told]), { planWaits: true, asks: [] }, false)[0]!.off).toBe(true);
	});

	test("while an approved plan is under way, nothing is left on", () => {
		expect(pickerEntries(sources([lead, other], [chip("asleep")]), NOTHING_WAITS, true).map(entry => entry.off)).toEqual([true, true, true]);
	});
});

describe("a press in the list, and what the dialog says before its own", () => {
	const REPO = { path: REPOSITORY, name: "timber" };
	const lead = session("lead", { orchestrator: true, briefed: true });
	const list = (more: Partial<PickList> = {}): PickList => {
		const from = sources([lead, session("sent", { briefed: true }), session("fresh")], [chip("sleeps", { conversation: "c1", briefed: true })]);
		return { sources: from, waiting: NOTHING_WAITS, locked: false, entries: pickerEntries(from, NOTHING_WAITS, false), ...more };
	};
	const asked = (chat: string | null, more: Partial<PickList> = {}) => ({ ...list(more), old: askedOf(list(more), chat).old });
	const none = () => undefined;

	test("the leading chat does nothing, one with nothing to be sent is picked at once, and others open a dialog", () => {
		expect(pickStep(REPOSITORY, "lead", list())).toBeNull();
		expect(pickStep(REPOSITORY, "nothing", list())).toBeNull();
		expect(pickStep(REPOSITORY, "sent", list())).toEqual({ session: "sent" });
		expect(pickStep(REPOSITORY, "fresh", list())).toEqual({ dialog: { kind: "pick-orchestrator", repository: REPOSITORY, chat: "fresh" } });
		expect(pickStep(REPOSITORY, "sleeps", list())).toEqual({ dialog: { kind: "pick-orchestrator", repository: REPOSITORY, chat: "sleeps" } });
		expect(pickStep(REPOSITORY, LAST.new, list())).toEqual({ dialog: { kind: "pick-orchestrator", repository: REPOSITORY, chat: null } });
		expect(pickStep(REPOSITORY, LAST.switch, list())).toEqual({ dialog: { kind: "switch-orchestrator", repository: REPOSITORY } });
	});

	test("the dialog reads the command of a sleeping chat only", () => {
		expect(askedOf(list(), "sleeps")).toEqual({ old: "lead", asleep: "sleeps" });
		expect(askedOf(list(), "lead")).toEqual({ old: null, asleep: "" });
		expect(askedOf(list(), null)).toEqual({ old: "lead", asleep: "" });
	});

	test("a running chat starts nothing, and gets the starting prompt if it never did", () => {
		const fresh = planned(REPO, "fresh", asked("fresh"), none);
		expect(fresh).toMatchObject({ why: null, plan: { name: "fresh", command: PICKER_TEXT.running("fresh"), message: pickMessage(false, NOTHING_WAITS), choice: { session: "fresh" } } });
		expect(planned(REPO, "sent", asked("sent"), none).plan).toMatchObject({ command: PICKER_TEXT.nothing, message: null });
	});

	test("a sleeping chat shows its command once read, and starts without a conversation that is gone", () => {
		const unread = planned(REPO, "sleeps", asked("sleeps"), none);
		expect(unread.plan).toMatchObject({ command: null, message: null, choice: { chip: "sleeps", request: { resume: "c1", briefed: true } } });
		const read = planned(REPO, "sleeps", asked("sleeps"), () => ({ index: 0, command: "claude --resume c1", what: "Claude Code", problem: null }) as never);
		expect(read).toMatchObject({ why: null, plan: { command: PICKER_TEXT.runs("claude --resume c1") } });
		const lost = planned(REPO, "sleeps", asked("sleeps"), () => ({ index: 0, command: null, what: "Claude Code", problem: "Gone.", lost: true }) as never);
		expect(lost).toMatchObject({ why: "Gone.", plan: { command: "Claude Code", message: pickMessage(false, NOTHING_WAITS) } });
		expect(JSON.stringify(lost.plan!.choice)).not.toContain("resume");
	});

	test("with nothing to press, it says why", () => {
		expect(planned(REPO, "fresh", asked("fresh", { locked: true }), none)).toEqual({ plan: null, why: LOCKED_NOTE });
		expect(planned(REPO, "nothing", asked("nothing"), none)).toEqual({ plan: null, why: PICKER_TEXT.gone });
		const off = list().entries.map(entry => ({ ...entry, off: true, note: "Busy." }));
		expect(planned(REPO, "fresh", asked("fresh", { entries: off }), none)).toEqual({ plan: null, why: "Busy." });
	});

	test("a new chat says what starts, and names the one that goes on", () => {
		const nothing = planned(REPO, null, asked(null), none);
		expect(nothing.plan).toBeNull();
		expect(nothing.why).not.toBeNull();
		const located = { ...sources([lead]), pick: "Claude Code", locations: [{ name: "Claude Code", command: "claude", lookup: { state: "found" as const, path: "/bin/claude" } }] };
		const made = planned(REPO, null, asked(null, { sources: located }), none);
		expect(made.plan).toMatchObject({ name: "Claude Code", leads: PICKER_TEXT.newLeads("Claude Code", "timber", "lead"), choice: { chip: null, request: { agent: "Claude Code" } } });
		expect(dialogWords(null, made.plan)).toEqual({ title: PICKER_TEXT.newTitle, submitLabel: PICKER_TEXT.start, command: made.plan!.command });
		expect(dialogWords("fresh", null)).toEqual({ title: PICKER_TEXT.title("it"), submitLabel: PICKER_TEXT.make, command: null });
	});
});

test("a plan handed on is read back with what was decided, as far as that can be read (issue 1557)", () => {
	const read = (handedOn: unknown) => readCrewPlanSaved({ handedOn })?.handedOn;
	const row = { id: 1, title: "A", brief: "b", issue: { kind: "use", tracker: "github", key: "41" }, agent: "Codex" };
	const decided = { decision: "rejected", text: "Not now.", goal: "Tidy up.", rows: [row] };
	expect(read({ session: "s1" })).toEqual({ session: "s1" });
	expect(read({ session: "s1", decided })).toEqual({ session: "s1", decided } as never);
	expect(read({ session: "s1", decided: { ...decided, decision: "approved" } })).toEqual({ session: "s1" });
	expect(read({ session: "s1", decided: { ...decided, rows: [] } })).toEqual({ session: "s1" });
	expect(read({ decided })).toBeUndefined();
});
