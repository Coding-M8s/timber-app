import { describe, expect, test } from "bun:test";
import { type CrewNoticeItem, type CrewNoticeKind, createCrewNoticeTracker, crewNotice, crewNoticeId } from "../src/shared/crew-notices";
import { defaultStateSounds } from "../src/shared/sound-setting";
import { type AlertSettings, clickedNoticeSession, crewNoticeRepository, mutedNoticeId } from "../src/shared/status-notices";

const TIMBER = "/work/timber";
const away = { visible: true, focused: true, selected: null, session: null };
const board = { ...away, cover: { kind: "orchestration" as const, repository: TIMBER } };
const all: AlertSettings = { notify: true, notifyStates: ["needs-you"], sounds: defaultStateSounds() };
const item = (kind: CrewNoticeKind = "plan", key = "p1"): CrewNoticeItem => ({ kind, repository: TIMBER, key, who: "GH-12", text: "Add the thing" });

describe("crew notices (issue 1514)", () => {
	test("says what waits, and where", () => {
		const kinds: CrewNoticeKind[] = ["plan", "delegate", "add", "follow-up", "question", "race", "stopped"];
		expect(kinds.map(kind => crewNotice(item(kind)).title)).toEqual([
			"A plan waits for your approval", "The orchestrator asks to start another task", "A session asks to add an issue to the plan",
			"A message waits for Send or Remove", "GH-12 asks you a question", "Pick a winner for GH-12", "GH-12 stopped with no pull request",
		]);
		expect(crewNotice(item()).body).toBe("In timber: Add the thing");
	});

	test("an id names its repository, and a click on it shows no session", () => {
		const id = crewNoticeId(item());
		expect(crewNoticeRepository(id)).toBe(TIMBER);
		expect(crewNoticeRepository(mutedNoticeId(TIMBER))).toBe(TIMBER);
		expect(crewNoticeRepository("session-1")).toBeNull();
		expect(clickedNoticeSession(id, () => [])).toBeNull();
	});

	test("each thing is told once, and taken back once it is gone", () => {
		const tracker = createCrewNoticeTracker();
		expect(tracker.next([item()], away, all)).toEqual([{ kind: "show", notice: crewNotice(item()), sound: null }]);
		expect(tracker.next([item()], away, all)).toEqual([]);
		expect(tracker.held()).toEqual([crewNoticeId(item())]);
		expect(tracker.next([], away, all)).toEqual([{ kind: "withdraw", session: crewNoticeId(item()) }]);
		expect(tracker.held()).toEqual([]);
	});

	test("none while the repository's board is on screen, then or later, and one shown is taken back when it comes up", () => {
		const tracker = createCrewNoticeTracker();
		expect(tracker.next([item()], board, all)).toEqual([]);
		expect(tracker.next([item()], away, all)).toEqual([]);
		tracker.next([item(), item("add", "a1")], away, all);
		expect(tracker.next([item(), item("add", "a1")], board, all)).toEqual([{ kind: "withdraw", session: crewNoticeId(item("add", "a1")) }]);
	});

	test("follows the Needs you checkbox and sound, as a session that needs the person does", () => {
		const sound = { kind: "bundled" as const, name: "ping" as const };
		const ringing = { ...all, sounds: { ...all.sounds, "needs-you": sound } };
		expect(createCrewNoticeTracker().next([item()], away, ringing)).toEqual([{ kind: "show", notice: crewNotice(item()), sound }]);
		expect(createCrewNoticeTracker().next([item()], away, { ...ringing, notify: false })).toEqual([{ kind: "sound", session: crewNoticeId(item()), sound }]);
		expect(createCrewNoticeTracker().next([item()], away, { ...all, notifyStates: ["done"] })).toEqual([]);
	});
});
