import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createEventHub } from "../src/bun/event-hub";
import { ORCHESTRATION_OFF } from "../src/bun/phone-dispatch";
import { FOLLOW_UP_LOST, pressFollowUp } from "../src/phone/follow-up-send";
import { createPhoneOrchestration } from "../src/phone/orchestration-reads";
import { type CardAsking, WorkerScreen } from "../src/phone/screens/CardQuestions";
import { NOT_CONNECTED, writeUnknown } from "../src/phone/socket-engine";
import type { WorkerTile } from "../src/mainview/orchestration-format";
import type { FollowUpList } from "../src/shared/follow-up";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { defaultPreferences } from "../src/shared/preferences";
import type { TerminalSession } from "../src/shared/terminal";
import { phoneTable } from "./support/engine-parts";

/** The messages that wait for a worker, on a phone (issue 1529): what the desktop takes from one and tells it, and what the board keeps. */

const R = "/work/timber";
const list = (text: string, repository = R): FollowUpList => ({ repository, followUps: [{ id: "f1", worktree: "/w", from: "orchestrator", text, reason: "You are holding it.", send: "send", held: true, sending: false }], checks: [] });
const send = { kind: "send", id: "f1", paste: false } as const;

describe("what a phone may ask of a waiting message", () => {
	const takes = (change: unknown) => PHONE_METHODS.changeFollowUp.params({ repository: R, change }).ok;

	test("is Send and Remove, with their own parts alone", () => {
		for (const change of [send, { ...send, again: true }, { kind: "remove", id: "f1" }]) expect(takes(change)).toBe(true);
		for (const change of [
			{ kind: "add", worktree: "/w", session: null, text: "x" }, { kind: "edit", id: "f1", text: "x" }, { kind: "hold", id: "f1", held: true },
			{ kind: "checks", worktree: "/w", session: null }, { ...send, paste: "no" }, { ...send, text: "x" }, { kind: "remove" }, { kind: "remove", id: "f1", again: true }, null,
		]) expect(takes(change)).toBe(false);
		expect(PHONE_METHODS.changeFollowUp.params({ repository: R, change: send, by: "person" }).ok).toBe(false);
	});

	test("reaches nothing while Orchestration is off at the desktop", async () => {
		const reached: unknown[] = [];
		const table = (showOrchestration: boolean) => phoneTable({
			preferences: { load: async () => ({ ...defaultPreferences(), showOrchestration }) },
			followUps: { read: async () => list("Fix it."), change: async request => (reached.push(request), { outcome: "done" }) },
		});
		expect(await table(false).readFollowUps(R)).toBeNull();
		expect(await table(false).changeFollowUp({ repository: R, change: send })).toEqual({ outcome: "refused", message: ORCHESTRATION_OFF });
		expect(reached).toEqual([]);
		expect(await table(true).readFollowUps(R)).toEqual(list("Fix it."));
		expect(await table(true).changeFollowUp({ repository: R, change: send })).toEqual({ outcome: "done" });
		expect(reached).toEqual([{ repository: R, change: send }]);
	});

	test("a change of the list is told to the window and to phones", () => {
		const heard: string[] = [];
		const hub = createEventHub({ window: () => void heard.push("window"), phones: () => void heard.push("phones"), warn: () => undefined });
		hub.tell("followUpsChanged", list("Fix it."));
		expect(heard).toEqual(["window", "phones"]);
	});
});

test("a press that was not done, or that nobody answered, is told over the cards and the list is read again", async () => {
	const press = async (answer: () => Promise<unknown>, change: Parameters<typeof pressFollowUp>[2] = send) => {
		const done: unknown[] = [];
		await pressFollowUp({
			engine: { changeFollowUp: (request: unknown) => (done.push(request), answer()) as never },
			board: { tell: notice => void done.push(notice), rereadFollowUps: async () => void done.push("read") },
			failed: problem => void done.push(problem),
		}, R, change);
		return done;
	};
	const sent = [null, { repository: R, change: send }];
	expect(await press(async () => ({ outcome: "done" }))).toEqual(sent);
	expect(await press(async () => ({ outcome: "refused", message: "It is being typed now." }))).toEqual([...sent, "It is being typed now.", "read"]);
	expect(await press(async () => Promise.reject(new Error(NOT_CONNECTED)))).toEqual([...sent, NOT_CONNECTED, "read"]);
	expect(await press(async () => Promise.reject(new Error(writeUnknown(NOT_CONNECTED))))).toEqual([...sent, FOLLOW_UP_LOST, "read"]);
	// The card offers no other change, and none is sent.
	expect(await press(async () => ({ outcome: "done" }), { kind: "hold", id: "f1", held: true })).toEqual([]);
});

describe("a card with a waiting message", () => {
	const asking = (engine: CardAsking["engine"]): CardAsking => ({ engine, board: createPhoneOrchestration(R), agentFailed: () => undefined, crewFailed: () => undefined });
	const session = { id: "s1", kind: "agent", state: { kind: "running" }, status: null } as unknown as TerminalSession;
	const draw = (over: Partial<WorkerTile>, engine: CardAsking["engine"] = {} as never) => {
		const worker = { key: "#61", title: null, brief: null, session: null, questions: [], note: "No session runs.", worktree: { path: "/w" }, ...over } as unknown as WorkerTile;
		return renderToStaticMarkup(<WorkerScreen worker={worker} lines="at work" drawing={null} asking={asking(engine)} waiting={{ repository: R, followUps: list("Fix it.").followUps }} />);
	};

	test("shows it in place of the agent's last lines, or of the note where no agent runs", () => {
		for (const markup of [draw({ session }), draw({})]) {
			expect(markup).toContain("Fix it.");
			expect(markup).toContain("From the orchestrator. You are holding it.");
			expect(markup).toContain("worker-asks");
			expect(markup).not.toContain("at work");
			expect(markup).not.toContain("No session runs.");
			expect(markup).not.toContain("disabled");
		}
		expect(draw({ session })).toContain('data-screen-of="s1"');
	});

	test("takes no press while not connected", () => {
		expect(draw({}, null).match(/<button[^>]*disabled=""/g)).toHaveLength(2);
	});

	test("shows nothing of another worktree's message", () => {
		const markup = draw({ worktree: { path: "/other" } as never });
		expect(markup).not.toContain("Fix it.");
		expect(markup).toContain("No session runs.");
	});
});

test("the board reads the list, a told one beats a read begun before it, and another repository's is not its own", async () => {
	const answers: ((value: FollowUpList) => void)[] = [];
	let hear: (next: FollowUpList) => void = () => {};
	const none = () => () => undefined;
	const board = createPhoneOrchestration(R);
	board.open({
		readDispatches: async () => null, readIssue: () => new Promise(() => {}), readCrewPlan: async () => null, readOrchestrator: async () => null,
		onDispatchesTold: none, onCrewPlanChanged: none, onSleepingSessionsChanged: none, onAgentsChanged: none,
		readFollowUps: () => new Promise(resolve => answers.push(resolve)),
		onFollowUpsChanged: listener => {
			hear = listener;
			return () => undefined;
		},
	});
	hear(list("Another's.", "/other"));
	expect(board.getState().followUps).toBeUndefined();
	hear(list("Told."));
	answers[0]!(list("Read."));
	await Bun.sleep(0);
	expect(board.getState().followUps).toEqual(list("Told."));
	const again = board.rereadFollowUps();
	answers[1]!(list("Read again."));
	await again;
	expect(board.getState().followUps).toEqual(list("Read again."));
});
