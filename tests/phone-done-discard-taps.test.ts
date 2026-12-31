import { describe, expect, test } from "bun:test";
import type { PhoneEngine } from "../src/shared/phone/methods";
import type { DonePreview } from "../src/shared/timber-done";
import type { DiscardSheetPlan } from "../src/phone/discard-plan";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { type DiscardTapState, createDiscardTapper } from "../src/phone/use-discard-tap";
import { type DoneSnapshot, createDoneController } from "../src/phone/use-done";

/** The cores behind the Done and Discard sheets' hooks (issue 458), driven without a window: refusals, stale answers, and the double tap. */

const settled = () => Bun.sleep(0);
const failure = (diagnostic: string) => ({ command: null, diagnostic, output: null });

describe("the Discard taps", () => {
	const plan = (command: string, key = command): DiscardSheetPlan => ({ command, key, blocker: null, request: { repository: "/r", path: "/r/w", files: [], shown: command } } as unknown as DiscardSheetPlan);

	function tapper(answer: () => Promise<unknown>) {
		let clock = 0;
		const sent: unknown[] = [];
		let state: DiscardTapState | null = null;
		let discarded = 0;
		const running: (string | null)[] = [];
		const made = createDiscardTapper({
			engine: { discardFiles: ((request: unknown) => { sent.push(request); return answer(); }) as PhoneEngine["discardFiles"] },
			now: () => clock,
			onRunning: held => void running.push(held?.key ?? null),
			onDiscarded: () => void (discarded += 1),
			changed: next => void (state = next),
		});
		return { ...made, sent, running, armed: (p: DiscardSheetPlan) => state?.armedFor === p.key, state: () => state, discarded: () => discarded, wait: (ms: number) => void (clock += ms) };
	}

	test("the first tap arms, the second runs, and a refusal draws its problem and disarms the button", async () => {
		const t = tapper(async () => ({ outcome: "failed", message: "Git refused." }));
		const p = plan("git clean -f -- a");
		t.wait(RUN_GUARD_MS);
		await t.tap(p);
		expect(t.armed(p)).toBe(true);
		expect(t.sent).toEqual([]);
		t.wait(RUN_GUARD_MS);
		await t.tap(p);
		expect(t.sent).toHaveLength(1);
		expect(t.state()).toEqual({ armedFor: null, running: false, problem: "Git refused." });
		expect(t.armed(p)).toBe(false);
		expect(t.discarded()).toBe(0);
	});

	test("a rejection, such as the bridge's refusal, is the problem too, and arming again clears it", async () => {
		const t = tapper(() => Promise.reject(new Error("Done and Discard from phones and computers are off.")));
		const p = plan("git clean -f -- a");
		t.wait(RUN_GUARD_MS);
		await t.tap(p);
		t.wait(RUN_GUARD_MS);
		await t.tap(p);
		expect(t.state()?.problem).toBe("Done and Discard from phones and computers are off.");
		t.wait(RUN_GUARD_MS);
		await t.tap(p);
		expect(t.state()).toEqual({ armedFor: p.key, running: false, problem: null });
	});

	test("a plan with another command is not armed, and its first tap arms again instead of running", async () => {
		const t = tapper(async () => ({ outcome: "written" }));
		const first = plan("git clean -f -- a");
		const second = plan("git clean -f -- a b");
		t.wait(RUN_GUARD_MS);
		await t.tap(first);
		expect(t.armed(second)).toBe(false);
		t.shown(second);
		t.wait(RUN_GUARD_MS);
		await t.tap(second);
		expect(t.sent).toEqual([]);
		expect(t.armed(second)).toBe(true);
	});

	test("a double tap cannot arm and fire: a tap soon after arming is ignored", async () => {
		const t = tapper(async () => ({ outcome: "written" }));
		const p = plan("git clean -f -- a");
		t.wait(RUN_GUARD_MS);
		await t.tap(p);
		t.wait(RUN_GUARD_MS - 1);
		await t.tap(p);
		expect(t.sent).toEqual([]);
		t.wait(1);
		await t.tap(p);
		expect(t.sent).toHaveLength(1);
		expect(t.discarded()).toBe(1);
	});

	test("the same command for other contents, another file, or a file that went is another plan: the button is disarmed and its first moments begin again", async () => {
		const t = tapper(async () => ({ outcome: "written" }));
		// For many files the command names none of them, so it is the same for both.
		const first = plan("git restore --worktree --pathspec-from-file=-", "a, b");
		const second = plan("git restore --worktree --pathspec-from-file=-", "a, b, c");
		t.shown(first);
		t.wait(RUN_GUARD_MS);
		await t.tap(first);
		expect(t.armed(first)).toBe(true);
		t.wait(RUN_GUARD_MS);
		t.shown(second);
		expect(t.state()?.armedFor).toBeNull();
		// The tap meant for the first plan lands right after the change: nothing arms.
		await t.tap(second);
		expect([t.armed(second), t.sent]).toEqual([false, []]);
		t.wait(RUN_GUARD_MS);
		await t.tap(second);
		expect(t.armed(second)).toBe(true);
		// Shown again unchanged, it stays armed.
		t.shown(second);
		expect(t.armed(second)).toBe(true);
		t.wait(RUN_GUARD_MS);
		await t.tap(second);
		expect(t.sent).toHaveLength(1);
	});

	test("the sheet's owner hears the plan that runs, and that it ended when it did not discard, so the sheet stays with why", async () => {
		const answer = Promise.withResolvers<unknown>();
		const t = tapper(() => answer.promise);
		const p = plan("git clean -f -- a");
		t.wait(RUN_GUARD_MS);
		await t.tap(p);
		t.wait(RUN_GUARD_MS);
		const ran = t.tap(p);
		expect([t.running, t.busy()]).toEqual([[p.key], true]);
		answer.resolve({ outcome: "refused", message: "The desktop has edits." });
		await ran;
		expect([t.running, t.busy(), t.state()?.problem]).toEqual([[p.key, null], false, "The desktop has edits."]);
	});

	test("a plan with a blocker never arms", async () => {
		const t = tapper(async () => ({ outcome: "written" }));
		t.wait(RUN_GUARD_MS);
		await t.tap({ ...plan("git clean -f -- a"), blocker: "This phone has edits that are not saved." });
		expect([t.state(), t.sent]).toEqual([null, []]);
	});

	test("a tap in the first moments after the sheet drew is ignored", async () => {
		const t = tapper(async () => ({ outcome: "written" }));
		await t.tap(plan("git clean -f -- a"));
		expect(t.state()).toBeNull();
	});
});

describe("the Done controller", () => {
	const preview = (name: string) => ({ worktree: { path: `/r/${name}`, branch: name, changes: { kind: "known", modified: [], untracked: [] } }, options: { keepBranch: false, discardIgnored: true }, ignored: [], expiresAt: 0 }) as unknown as DonePreview;

	function controller() {
		const previews: { options: unknown; answer: PromiseWithResolvers<unknown> }[] = [];
		const applies: { preview: string; answer: PromiseWithResolvers<unknown> }[] = [];
		let snapshot: DoneSnapshot | null = null;
		let removed = 0;
		const engine = {
			previewDone: (request: { options: unknown }) => {
				const answer = Promise.withResolvers<unknown>();
				previews.push({ options: request.options, answer });
				return answer.promise;
			},
			applyDone: (request: { preview: string }) => {
				const answer = Promise.withResolvers<unknown>();
				applies.push({ preview: request.preview, answer });
				return answer.promise;
			},
		} as unknown as PhoneEngine;
		const made = createDoneController({ repository: "/r", path: "/r/w", label: "w", reviewOffered: false, latest: () => ({ engine, onRemoved: () => void (removed += 1) }), changed: next => void (snapshot = next) });
		return { ...made, previews, applies, snapshot: () => snapshot, removed: () => removed };
	}
	const previewed = (id: string) => ({ outcome: "previewed", id, preview: preview(id) });

	test("an answer to an earlier preview is dropped when a keep box asked again", async () => {
		const c = controller();
		c.start();
		c.keepBranch(true);
		expect(c.previews).toHaveLength(2);
		c.previews[0]!.answer.resolve(previewed("old"));
		await settled();
		expect(c.snapshot()?.state).toEqual({ kind: "previewing" });
		c.previews[1]!.answer.resolve(previewed("new"));
		await settled();
		expect(c.snapshot()?.state).toMatchObject({ kind: "ready", id: "new" });
		expect(c.snapshot()?.choices).toEqual({ keepBranch: true, keepIgnored: false, deleteReview: false });
	});

	test("a refusal shows as refused with its reason, and Preview again asks with the same choices", async () => {
		const c = controller();
		c.start();
		c.keepIgnored(true);
		c.previews[1]!.answer.resolve({ outcome: "failed", failure: failure("There are ignored files.") });
		await settled();
		expect(c.snapshot()?.state).toEqual({ kind: "refused", problem: "There are ignored files." });
		c.again();
		expect(c.previews).toHaveLength(3);
		expect(c.previews[2]!.options).toMatchObject({ keepIgnored: true });
		expect(c.snapshot()?.state).toEqual({ kind: "previewing" });
	});

	test("an apply that stopped is spent: Preview again sends a fresh preview and Remove never reuses the old id", async () => {
		const c = controller();
		c.start();
		c.previews[0]!.answer.resolve(previewed("p1"));
		await settled();
		c.apply();
		expect(c.applies.map(sent => sent.preview)).toEqual(["p1"]);
		c.apply();
		expect(c.applies).toHaveLength(1);
		c.applies[0]!.answer.resolve({ outcome: "failed", ran: false, failure: failure("The worktree changed.") });
		await settled();
		expect(c.snapshot()?.state).toMatchObject({ kind: "stopped", problem: "The worktree changed." });
		c.apply();
		expect(c.applies).toHaveLength(1);
		c.again();
		expect(c.previews).toHaveLength(2);
		c.previews[1]!.answer.resolve(previewed("p2"));
		await settled();
		c.apply();
		expect(c.applies.map(sent => sent.preview)).toEqual(["p1", "p2"]);
		c.applies[1]!.answer.resolve({ outcome: "removed", review: null });
		await settled();
		expect(c.snapshot()?.state).toEqual({ kind: "removed" });
		expect(c.removed()).toBe(1);
	});

	test("a removal that ended after its sheet was gone still says the worktree is removed, and one that stopped says nothing", async () => {
		for (const [end, removed] of [[{ outcome: "removed", review: null }, 1], [{ outcome: "failed", ran: false, failure: failure("no") }, 0]] as const) {
			const c = controller();
			c.start();
			c.previews[0]!.answer.resolve(previewed("p1"));
			await settled();
			c.apply();
			// The list lost the worktree first, so its screen and this sheet with it are gone.
			c.dispose();
			c.applies[0]!.answer.resolve(end);
			await settled();
			expect(c.removed()).toBe(removed);
		}
	});

	test("the connection going or coming asks again for the preview on screen, and leaves a removal that runs or stopped as it is", async () => {
		const c = controller();
		c.start();
		c.previews[0]!.answer.resolve(previewed("p1"));
		await settled();
		// Gone: the answer is the refusal the page gives at once, and nothing can be removed.
		c.start();
		c.previews[1]!.answer.reject(new Error("Not connected."));
		await settled();
		expect(c.snapshot()?.state).toEqual({ kind: "refused", problem: "Not connected." });
		c.apply();
		expect(c.applies).toEqual([]);
		c.start();
		c.previews[2]!.answer.resolve(previewed("p3"));
		await settled();
		c.apply();
		c.start();
		expect([c.previews.length, c.snapshot()?.state.kind]).toEqual([3, "applying"]);
		c.applies[0]!.answer.reject(new Error("It may have run."));
		await settled();
		c.start();
		expect([c.previews.length, c.snapshot()?.state]).toMatchObject([3, { kind: "stopped", problem: "It may have run." }]);
	});

	test("a sheet that is gone hears no answer", async () => {
		const c = controller();
		c.start();
		c.dispose();
		c.previews[0]!.answer.resolve(previewed("late"));
		await settled();
		expect(c.snapshot()?.state).toEqual({ kind: "previewing" });
	});
});
