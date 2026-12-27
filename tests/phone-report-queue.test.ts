import { describe, expect, test } from "bun:test";
import { CANNOT_OPEN_PICTURE, type PhotoBrowser, screenshotJpeg } from "../src/phone/photo";
import { MAX_KEPT_CHARS, MAX_WAITING, ONLY_IN_MEMORY, QUEUE_FULL, SHOT_DROPPED, type WaitingReport, createReportQueue } from "../src/phone/report-queue";
import { reportSwitches } from "../src/phone/report-switches";
import { KEPT_FOR_LATER, MAX_PICKED_BYTES, type ReportDraft, SCREENSHOT_TOO_LARGE, SENT, destination, pickedShot, sendDraft, sendOutcome, sendableTo } from "../src/phone/use-reports";
import { newSavedDesktop, serializeSavedDesktop } from "../src/phone/saved-desktop";
import type { PhoneReporting, ProblemReport } from "../src/shared/phone/reports";
import type { PhoneUploads } from "../src/shared/phone/uploads";
import { b64 } from "../src/shared/phone/secure-channel";

/* The problem reports waiting on the phone (issue 1188): kept until the desktop has them, over a stand-in store and desktop. */

const report = (id: string, more: Partial<WaitingReport> = {}): WaitingReport => ({ id, desktop: "desk", at: 1, note: `note ${id}`, text: "text", ...more });
const SHOT = b64(Uint8Array.from([0xff, 0xd8, 0xff, 1]));

/** A phone's storage that takes what is shorter than `room`, and a desktop that takes reports while `desktop` names it. */
function standIn(options: { room?: number; stored?: string } = {}) {
	let stored: string | null = options.stored ?? null;
	const state = { desktop: null as string | null, fail: null as string | null, cut: false };
	const sent: ProblemReport[] = [];
	const uploaded: number[] = [];
	const dropped: string[] = [];
	const engine: PhoneUploads & PhoneReporting = {
		startUpload: async () => ({ id: "u1" }),
		uploadPart: async ({ data }) => void uploaded.push(atob(data).length),
		dropUpload: async id => void dropped.push(id),
		sendUploads: async () => ({ outcome: "pasted" }),
		sendProblemReport: async next => {
			if (state.cut) {
				state.desktop = null;
				throw new Error("Not connected.");
			}
			if (state.fail !== null) throw new Error(state.fail);
			sent.push(next);
		},
	};
	const store = {
		get: () => stored,
		set: (value: string) => {
			if (value.length > (options.room ?? Infinity)) return false;
			stored = value;
			return true;
		},
		clear: () => void (stored = null),
	};
	const make = () => createReportQueue({ store, connected: () => (state.desktop === null ? null : { desktop: state.desktop, engine }) });
	return { make, state, sent, uploaded, dropped, kept: () => JSON.parse(stored ?? "[]") as WaitingReport[] };
}

describe("waiting problem reports", () => {
	test("one made with the connection lost is kept, also over a reload, and sent with its screenshot on connect", async () => {
		const { make, state, sent, uploaded, kept } = standIn();
		const first = make();
		expect(first.add(report("a", { shot: SHOT }))).toEqual({ kept: true, note: null });
		await first.flush();
		expect(sent).toEqual([]);
		const reloaded = make();
		expect(reloaded.waiting()).toEqual([report("a", { shot: SHOT })]);
		state.desktop = "desk";
		await reloaded.flush();
		expect(uploaded).toEqual([4]);
		expect(sent).toEqual([{ id: "a", note: "note a", text: "text", shot: "u1" }]);
		expect([reloaded.waiting(), kept()]).toEqual([[], []]);
	});

	test("goes only to the desktop it was made for", async () => {
		const { make, state, sent } = standIn();
		const queue = make();
		queue.add(report("a"));
		state.desktop = "another";
		await queue.flush();
		expect(sent).toEqual([]);
		expect(queue.waiting()).toHaveLength(1);
		// The same desktop paired again has the same key.
		state.desktop = "desk";
		await queue.flush();
		expect(sent).toHaveLength(1);
	});

	test("a desktop's refusal is kept with its reason and tried again; a lost connection gives none", async () => {
		const { make, state, sent } = standIn();
		const queue = make();
		queue.add(report("a"));
		queue.add(report("b"));
		state.desktop = "desk";
		state.fail = "Timber could not save this report: the disk is full";
		await queue.flush();
		expect(queue.waiting().map(each => each.problem)).toEqual([state.fail, state.fail]);
		state.fail = null;
		state.cut = true;
		queue.add(report("c"));
		await queue.flush();
		expect(queue.waiting().at(-1)?.problem).toBeUndefined();
		state.cut = false;
		state.desktop = "desk";
		await queue.flush();
		expect(sent.map(each => each.id)).toEqual(["a", "b", "c"]);
	});

	test("a refused send takes its screenshot back off the desktop", async () => {
		const { make, state, dropped } = standIn();
		const queue = make();
		queue.add(report("a", { shot: SHOT }));
		state.desktop = "desk";
		state.fail = "Timber could not save this report: the disk is full";
		await queue.flush();
		expect(dropped).toEqual(["u1"]);
		expect(queue.waiting()[0]?.shot).toBe(SHOT);
	});

	test("says what Send came to, and that it is kept only in memory only while it waits", () => {
		const waiting = (list: WaitingReport[]) => ({ waiting: () => list });
		expect(sendOutcome(waiting([]), "a", ONLY_IN_MEMORY)).toBe(SENT);
		expect(sendOutcome(waiting([]), "a", SHOT_DROPPED)).toBe(`${SENT} ${SHOT_DROPPED}`);
		expect(sendOutcome(waiting([report("a")]), "a", ONLY_IN_MEMORY)).toBe(`${KEPT_FOR_LATER} ${ONLY_IN_MEMORY}`);
		expect(sendOutcome(waiting([report("a", { problem: "No room." })]), "a", null)).toBe("Not sent: No room. It is kept on this phone and tried again.");
	});

	test("runs once at a time, and takes a report added while it runs", async () => {
		const { make, state, sent } = standIn();
		const queue = make();
		state.desktop = "desk";
		queue.add(report("a"));
		const running = queue.flush();
		expect(queue.flush()).toBe(running);
		queue.add(report("b"));
		await running;
		expect(sent.map(each => each.id)).toEqual(["a", "b"]);
		queue.add(report("c"));
		await queue.flush();
		expect(sent).toHaveLength(3);
	});

	test(`holds ${MAX_WAITING}, and Discard and forgetting make room`, () => {
		const { make, kept } = standIn();
		const queue = make();
		let told = 0;
		queue.subscribe(() => told++);
		for (const id of ["a", "b", "c"]) queue.add(report(id));
		expect(queue.add(report("d"))).toEqual({ kept: false, note: QUEUE_FULL });
		queue.discard("b");
		expect(kept().map(each => each.id)).toEqual(["a", "c"]);
		queue.forget();
		expect([queue.waiting(), kept(), told]).toEqual([[], [], 5]);
	});

	test("leaves a screenshot out where the phone has no room for it, and says so", () => {
		const large = "A".repeat(MAX_KEPT_CHARS);
		const budget = standIn().make();
		expect(budget.add(report("a", { shot: large }))).toEqual({ kept: true, note: SHOT_DROPPED });
		expect(budget.waiting()).toEqual([report("a")]);
		const refused = standIn({ room: 200 });
		expect(refused.make().add(report("a", { shot: "A".repeat(300) }))).toEqual({ kept: true, note: SHOT_DROPPED });
		expect(refused.kept()).toEqual([report("a")]);
		const full = standIn({ room: 10 }).make();
		expect(full.add(report("a", { shot: SHOT }))).toEqual({ kept: true, note: ONLY_IN_MEMORY });
		expect(full.waiting()).toEqual([report("a", { shot: SHOT })]);
	});

	test("reads nothing from a store that holds something else", () => {
		for (const stored of ["not json", "{}", `[null, 3, {"id": "a"}]`]) expect(standIn({ stored }).make().waiting()).toEqual([]);
	});
});

test("a picked picture becomes a small JPEG, or says why not", async () => {
	const drawn: (number | undefined)[][] = [];
	let released = 0;
	const browser = (opens: boolean, encodes: boolean): PhotoBrowser => ({
		open: async () => (opens ? { width: 1179, height: 2556, release: () => void released++ } : null),
		jpeg: async (_, width, height, quality) => {
			drawn.push([width, height, quality]);
			return encodes ? new Blob(["jpeg"]) : null;
		},
	});
	expect(await (await screenshotJpeg(new Blob(["png"]), browser(true, true))).text()).toBe("jpeg");
	expect(drawn).toEqual([[738, 1600, 0.8]]);
	await expect(screenshotJpeg(new Blob(["png"]), browser(false, true))).rejects.toThrow(CANNOT_OPEN_PICTURE);
	await expect(screenshotJpeg(new Blob(["png"]), browser(true, false))).rejects.toThrow("JPEG");
	expect(released).toBe(2);
});

const draft = (more: Partial<ReportDraft> = {}): ReportDraft => ({ note: "note", text: "text", shot: null, busy: false, problem: null, sent: null, ...more });

test("Send keeps the draft, sends it at once where it can, and says what came of it", async () => {
	const { make, state, sent } = standIn();
	const queue = make();
	const shown: Pick<ReportDraft, "sent" | "problem">[] = [];
	const show = (next: Pick<ReportDraft, "sent" | "problem">) => void shown.push(next);
	await sendDraft(queue, draft({ shot: SHOT }), "desk", show);
	expect(shown.map(each => each.sent)).toEqual([KEPT_FOR_LATER, KEPT_FOR_LATER]);
	state.desktop = "desk";
	await queue.flush();
	shown.length = 0;
	await sendDraft(queue, draft(), "desk", show);
	expect(shown.at(-1)).toEqual({ sent: SENT, problem: null });
	expect(sent.map(each => each.note)).toEqual(["note", "note"]);
	expect(sent[0]!.id).not.toBe(sent[1]!.id);
	state.desktop = null;
	for (let index = 0; index < MAX_WAITING; index++) await sendDraft(queue, draft(), "desk", show);
	await sendDraft(queue, draft(), "desk", show);
	expect(shown.at(-1)).toEqual({ sent: null, problem: QUEUE_FULL });
});

test("a draft can be sent only once it is whole, to a saved desktop, and not from the demo", () => {
	const saved = newSavedDesktop("http://192.168.1.20:7420", { publicKey: new Uint8Array(32).fill(7), desktopName: "Desk", deviceId: "d", token: "t" });
	const text = serializeSavedDesktop(saved);
	expect(sendableTo(draft(), false, text)).toBe(saved.desktopKey);
	for (const [made, demo, held] of [[null, false, text], [draft({ busy: true }), false, text], [draft({ sent: SENT }), false, text], [draft(), true, text], [draft(), false, null]] as const) {
		expect(sendableTo(made, demo, held)).toBeNull();
	}
});

test("a report goes to the connected desktop the held engine was made for", () => {
	const engine = {} as ReturnType<Parameters<typeof destination>[0]["engine"]>;
	const desktop = (held: "socket" | "demo", state: "connected" | "lost", key: string | null) => ({
		snapshot: () => ({ held, connection: state === "lost" ? { state, replaced: false } : { state }, startingDemo: false, notKept: false }),
		desktopKey: () => key,
		engine: () => engine,
	});
	expect(destination(desktop("socket", "connected", "desk"))).toEqual({ desktop: "desk", engine: engine! });
	expect([destination(desktop("demo", "connected", null)), destination(desktop("socket", "lost", "desk")), destination(desktop("socket", "connected", null))]).toEqual([null, null, null]);
});

test("a picked screenshot is held in base64, unless it would not fit what the phone keeps", async () => {
	const browser = (jpeg: Blob): PhotoBrowser => ({ open: async () => ({ width: 10, height: 10, release: () => {} }), jpeg: async () => jpeg });
	expect(await pickedShot(new Blob(["png"]), browser(new Blob(["jpeg"])))).toBe(btoa("jpeg"));
	await expect(pickedShot(new Blob(["png"]), browser(new Blob([new Uint8Array(MAX_PICKED_BYTES + 1)])))).rejects.toThrow(SCREENSHOT_TOO_LARGE);
	// The largest that is taken fits beside its report's text.
	expect(Math.ceil(MAX_PICKED_BYTES / 3) * 4).toBeLessThan(MAX_KEPT_CHARS - 50_000);
});

test("the report says each switch of the phone", () => {
	const store = (value: string | null) => ({ get: () => value, set: () => {} });
	const platform = { keyRow: store(`{"on":true}`), fitWidth: store("on"), tapCursor: store(null), answers: store("off"), settingsEverywhere: store("on"), planLimitsButton: store(null), dictation: { settings: store(`{"quietSeconds":2,"throughDesktop":true}`) } } as unknown as Parameters<typeof reportSwitches>[0];
	const shown = { orchestration: true, colors: "edge", appearance: "dark", notify: { kind: "switch", on: false, ready: true }, reportButton: true } as const;
	expect(reportSwitches(platform, shown)).toEqual([
		["Orchestration", "on"], ["Notify this phone", "off"], ["Theme", "dark"], ["Worktree colors", "edge"], ["Key row arranged", "on"],
		["Fit terminals to this phone", "on"], ["Tap to move the cursor", "off"], ["Answer buttons", "off"], ["Dictate through the desktop", "on"], ["Report button", "on"],
		["Settings on every screen", "on"], ["Plan limits on every screen", "off"],
	]);
	expect(reportSwitches(platform, { ...shown, notify: undefined })[1]).toEqual(["Notify this phone", "none"]);
	expect(reportSwitches(platform, { ...shown, notify: { kind: "desktop-off", reason: "off", steps: [] } })[1]).toEqual(["Notify this phone", "not available"]);
});
