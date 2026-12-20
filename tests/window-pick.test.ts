import { describe, expect, test } from "bun:test";
import { WINDOW_PICK_TIME_LIMIT_MS, createWindowPick } from "../src/bun/window-pick";
import { PICK_NOT_HEARD, askedPick } from "../src/mainview/engine/pick-asked";
import { type PickArenaRequest, type PickArenaResult, unsavedPickRefusal } from "../src/shared/arenas";

const request: PickArenaRequest = { repository: "/r", arena: "demo", winner: "codex-1", takeName: true };
const picked: PickArenaResult = { outcome: "picked", pick: { name: "demo", winner: "codex-1", attempts: [], rename: null, renameReason: null } };

const windowPick = (ask: (request: PickArenaRequest) => Promise<PickArenaResult>, unsaved: readonly string[] = []) => createWindowPick({ ask, unsavedWorktrees: () => unsaved });
/** A phone that stays connected. */
const stays = () => null;

describe("the main process asking the window to run a phone's pick (issue 920)", () => {
	test("hands the request to the window as it is and answers what the window answers", async () => {
		const asked: PickArenaRequest[] = [];
		const { pick } = windowPick(async asking => (asked.push(asking), picked));
		expect(await pick(request, stays)).toEqual(picked);
		expect(await pick(request, stays)).toEqual(picked);
		// Each carries a number of its own, so the main process knows it again when the window asks for the pick.
		expect(asked).toEqual([{ ...request, phonePick: 1 }, { ...request, phonePick: 2 }]);
		const refused: PickArenaResult = { outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: "A pick is running already. Nothing was run.", output: null } };
		expect(await windowPick(async () => refused).pick(request, stays)).toEqual(refused);
	});

	test("a question that ends without an answer is told as unknown, never as not run, and never throws", async () => {
		for (const failure of [new Error("The request timed out"), "no window", undefined]) {
			const answer = await windowPick(async () => { throw failure; }).pick(request, stays);
			expect(answer).toMatchObject({ outcome: "failed", ran: true, pick: null });
			expect(answer.outcome === "failed" && answer.failure.diagnostic).toContain("unknown");
		}
	});

	test("a repository that is not in the app's list is refused as not run, and the window is never asked (issue 1036)", async () => {
		const asked: PickArenaRequest[] = [];
		const { pick } = createWindowPick({ ask: async asking => (asked.push(asking), picked), unsavedWorktrees: () => [], isListed: async path => path === "/r" });
		expect(await pick({ ...request, repository: "/home/someone/secret" }, stays)).toEqual({
			outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: "/home/someone/secret is not a repository in this app's list. Nothing was run.", output: null },
		});
		expect(asked).toEqual([]);
		expect(await pick(request, stays)).toEqual(picked);
	});

	test("waits for minutes, not Electrobun's 15 seconds, and not forever", () => {
		expect(WINDOW_PICK_TIME_LIMIT_MS).toBeGreaterThan(5 * 60 * 1000);
		expect(Number.isFinite(WINDOW_PICK_TIME_LIMIT_MS)).toBe(true);
	});
});

describe("what stops a pick right before a session ends and Timber runs (issue 920)", () => {
	const attempts = [{ label: "codex-1", path: "/w/one" }, { label: "codex-2", path: "/w/two" }];

	test("a phone that is gone before the window is asked starts nothing", async () => {
		let asked = 0;
		expect(await windowPick(async () => (asked++, picked)).pick(request, () => "This phone is not connected. Connect again.")).toEqual({
			outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: "This phone is not connected. Connect again. Nothing was run.", output: null },
		});
		expect(asked).toBe(0);
	});

	test("a pick made in the window is never stopped by it, whatever is not saved", () => {
		expect(windowPick(async () => picked, ["/w/one", "/w/two"]).whyNot(request)(attempts)).toBeNull();
	});

	test("a phone's pick stops once the phone is gone, while text would be lost, and once its request has ended", async () => {
		const unsaved: string[] = [];
		let gone: string | null = null;
		const seen: (string | null)[] = [];
		const late: PickArenaRequest[] = [];
		const picks = windowPick(async asking => {
			const why = picks.whyNot(asking);
			seen.push(why(attempts));
			unsaved.push("/w/two");
			seen.push(why(attempts));
			gone = "This phone is not connected.";
			seen.push(why(attempts));
			late.push(asking);
			return picked;
		}, unsaved);
		await picks.pick(request, () => gone);
		expect(seen).toEqual([null, "The desktop has edits in codex-2 that are not saved. Save or discard them there first.", "This phone is not connected."]);
		expect(picks.whyNot(late[0]!)(attempts)).toBe("The phone's request has ended.");
	});

	test("the winner's own text counts only when it takes the arena's name, which moves its folder", () => {
		const unsaved = ["/w/one", "/elsewhere"];
		expect(unsavedPickRefusal(attempts, { winner: "codex-1", takeName: true }, unsaved)).toContain("edits in codex-1 that");
		expect(unsavedPickRefusal(attempts, { winner: "codex-1", takeName: false }, unsaved)).toBeNull();
		expect(unsavedPickRefusal(attempts, { winner: "codex-2" }, [...unsaved, "/w/two"])).toContain("edits in codex-1 that");
		expect(unsavedPickRefusal(attempts, { winner: "codex-1", takeName: true }, ["/w/two", "/w/one"])).toContain("edits in codex-1, codex-2 that");
	});
});

describe("the window answering a phone's pick", () => {
	test("runs the first listener, which is the store's own pick, and answers what it answers", async () => {
		const asked: PickArenaRequest[] = [];
		expect(await askedPick([async asking => (asked.push(asking), picked)], request)).toEqual(picked);
		expect(asked).toEqual([request]);
	});

	test("with no listener nothing runs, and the answer says so", async () => {
		const answer = await askedPick([], request);
		expect(answer).toEqual(PICK_NOT_HEARD);
		expect(answer).toMatchObject({ outcome: "failed", ran: false, pick: null });
	});

	test("a listener that throws may have run Timber, so it is told as unknown", async () => {
		const answer = await askedPick([async () => { throw new Error("boom"); }], request);
		expect(answer).toMatchObject({ outcome: "failed", ran: true, pick: null });
		expect(answer.outcome === "failed" && answer.failure.diagnostic).toContain("unknown");
	});
});
