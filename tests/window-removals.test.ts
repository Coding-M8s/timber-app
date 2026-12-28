import { describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { describeCleanUpEnded } from "../src/mainview/clean-up-format";
import { describeRemovalFailed } from "../src/mainview/done-format";
import { worktreeLabel } from "../src/mainview/format";
import { createRemovals, type RemovalsHost } from "../src/mainview/store/removals";
import type { DialogRequest } from "../src/mainview/store/state";
import type { Worktree } from "../src/shared/model";
import { BEING_REMOVED_ALREADY, type RemovalRow } from "../src/shared/removals";
import type { DoneApplyRequest, DoneApplyResult, DonePreview } from "../src/shared/timber-done";

/*
 * The window's removals (issue 1404), driven with a fake engine and a host of plain state.
 */

const [timber, api] = [sampleRepositories[0]!, sampleRepositories[1]!];
const [first, second, third] = timber.worktrees.filter(worktree => !worktree.primary) as [Worktree, Worktree, Worktree];
const apiWorktree = api.worktrees.find(worktree => !worktree.primary)!;

const REMOVED: DoneApplyResult = { outcome: "removed", review: null };
const FAILED: DoneApplyResult = { outcome: "failed", ran: true, failure: { command: null, diagnostic: "no", output: null } };

const shownPreview = (review: DonePreview["review"] = null) => ({ worktree: { branch: null }, options: { keepBranch: false }, review }) as unknown as DonePreview;
const item = (worktree: Worktree) => ({ worktree, preview: `preview of ${worktree.path}`, shown: shownPreview() });
const single = (worktree: Worktree, repository = timber.path) => ({ repository, worktree, preview: "p", toast: "Removed it" });
const doneDialog = (worktree: Worktree): DialogRequest => ({ kind: "done-worktree", repository: timber.path, worktree: worktree.id });
const settle = () => Bun.sleep(1);

function fake() {
	const state: ReturnType<RemovalsHost["state"]> = { repositories: [timber, api], removals: [], phoneRemovals: [], dialog: null };
	const asked: DoneApplyRequest[] = [];
	const answers: { answer(result: DoneApplyResult): void; fail(error: Error): void }[] = [];
	const toasts: { text: string; problem: boolean }[] = [];
	const reported: (readonly RemovalRow[])[] = [];
	const log: string[] = [];
	const broken = { report: false, toast: false };
	const removals = createRemovals({
		engine: {
			applyDone: request => new Promise<DoneApplyResult>((answer, fail) => {
				asked.push(request);
				answers.push({ answer, fail });
			}),
			reportRemovals: rows => {
				if (broken.report) throw new Error("not heard");
				reported.push(rows);
			},
		},
		state: () => state,
		update: change => void Object.assign(state, change),
		showToast: (text, problem = false) => {
			if (broken.toast) throw new Error("no toast");
			toasts.push({ text, problem });
		},
		reload: async repository => void log.push(`reload ${repository}`),
		removed: (_repository, path) => void log.push(`removed ${path}`),
	});
	/** Answer the removal Timber was asked for at this turn, from 0. */
	const answer = async (turn: number, result: DoneApplyResult = REMOVED) => {
		answers[turn]!.answer(result);
		await settle();
	};
	const statuses = () => state.removals.map(removal => [removal.worktree.path, removal.status.kind]);
	return { removals, state, asked, answers, answer, toasts, reported, log, broken, statuses };
}

describe("one removal", () => {
	test("runs as a record, then ends the worktree's sessions before the list is read again", async () => {
		const app = fake();
		const done = app.removals.remove(single(first));
		expect(app.statuses()).toEqual([[first.path, "running"]]);
		await app.answer(0);
		expect(await done).toEqual(REMOVED);
		expect(app.statuses()).toEqual([]);
		expect(app.log).toEqual([`removed ${first.path}`, `reload ${timber.path}`]);
		expect(app.toasts).toEqual([{ text: "Removed it", problem: false }]);
	});

	test("a failed one stays as a record until dismissed, and the toast points at it", async () => {
		const app = fake();
		const done = app.removals.remove(single(first));
		app.removals.dismiss(timber.path, first.path);
		expect(app.statuses()).toEqual([[first.path, "running"]]);
		await app.answer(0, FAILED);
		await done;
		expect(app.state.removals).toMatchObject([{ status: { kind: "failed", gone: false } }]);
		expect(app.toasts).toEqual([{ text: describeRemovalFailed(worktreeLabel(first), true), problem: true }]);
		app.removals.dismiss(timber.path, first.path);
		expect(app.statuses()).toEqual([]);
	});

	test("an engine that does not answer is a failure, and the list is still read again", async () => {
		const app = fake();
		const done = app.removals.remove(single(first));
		app.answers[0]!.fail(new Error("gone"));
		expect(await done).toMatchObject({ outcome: "failed", ran: true, failure: { diagnostic: "The removal did not answer, so what it did is unknown: gone" } });
		expect(app.log).toEqual([`reload ${timber.path}`]);
		expect(app.statuses()).toEqual([[first.path, "failed"]]);
	});

	test("a second one of a running worktree asks Timber nothing", async () => {
		const app = fake();
		void app.removals.remove(single(first));
		expect(await app.removals.remove(single(first))).toBeNull();
		expect(app.asked).toHaveLength(1);
	});

	test("none starts for a worktree a phone holds", async () => {
		const app = fake();
		app.state.phoneRemovals = [{ repository: timber.path, path: first.path, status: "waiting" }];
		expect(await app.removals.remove(single(first))).toMatchObject({ outcome: "failed", ran: false, failure: { diagnostic: BEING_REMOVED_ALREADY } });
		expect(app.asked).toEqual([]);
	});

	test("no record is kept when the repository left the list meanwhile", async () => {
		const app = fake();
		const done = app.removals.remove(single(first));
		app.state.repositories = [api];
		await app.answer(0, FAILED);
		await done;
		expect(app.statuses()).toEqual([]);
		expect(app.toasts).toEqual([{ text: describeRemovalFailed(worktreeLabel(first), false), problem: true }]);
	});

	test("the Done dialog closes as it starts, and one opened again closes when it worked", async () => {
		const app = fake();
		app.state.dialog = doneDialog(first);
		const done = app.removals.remove(single(first));
		expect(app.state.dialog).toBeNull();
		app.state.dialog = doneDialog(first);
		await app.answer(0);
		await done;
		expect(app.state.dialog).toBeNull();
	});

	test("a Done dialog opened again stays on a failure, which needs no toast", async () => {
		const app = fake();
		const done = app.removals.remove(single(first));
		app.state.dialog = doneDialog(first);
		await app.answer(0, FAILED);
		await done;
		expect(app.state.dialog).toEqual(doneDialog(first));
		expect(app.toasts).toEqual([]);
	});
});

describe("Clean up merged", () => {
	const run = (app: ReturnType<typeof fake>, ...worktrees: Worktree[]) => app.removals.cleanUp({ repository: timber.path, items: worktrees.map(item) });

	test("queues all at once and removes one at a time, each keeping its place", async () => {
		const app = fake();
		const done = run(app, first, second, third);
		expect(app.statuses()).toEqual([[first.path, "running"], [second.path, "waiting"], [third.path, "waiting"]]);
		expect(app.asked).toHaveLength(1);
		await app.answer(0);
		expect(app.statuses()).toEqual([[second.path, "running"], [third.path, "waiting"]]);
		await app.answer(1);
		await app.answer(2);
		await done;
		expect(app.asked.map(request => request.path)).toEqual([first.path, second.path, third.path]);
		expect(app.toasts).toEqual([{ text: describeCleanUpEnded(timber.name, 3, 0), problem: false }]);
	});

	test("one that fails does not stop the others", async () => {
		const app = fake();
		const done = run(app, first, second);
		await app.answer(0, FAILED);
		await app.answer(1);
		await done;
		expect(app.statuses()).toEqual([[first.path, "failed"]]);
		expect(app.toasts).toEqual([{ text: describeCleanUpEnded(timber.name, 1, 1), problem: true }]);
	});

	test("a second run, in another repository, waits for the first", async () => {
		const app = fake();
		const one = run(app, first);
		const two = app.removals.cleanUp({ repository: api.path, items: [item(apiWorktree)] });
		expect(app.asked).toHaveLength(1);
		expect(app.statuses()).toEqual([[first.path, "running"], [apiWorktree.path, "waiting"]]);
		await app.answer(0);
		expect(app.asked).toHaveLength(2);
		await app.answer(1);
		await Promise.all([one, two]);
	});

	test("a run that rejected does not hold the next one back", async () => {
		const app = fake();
		app.broken.toast = true;
		const one = run(app, first).catch((error: Error) => error.message);
		const two = run(app, second);
		await app.answer(0);
		expect(await one).toBe("no toast");
		app.broken.toast = false;
		expect(app.asked).toHaveLength(2);
		await app.answer(1);
		await two;
		expect(app.statuses()).toEqual([]);
	});

	test("a worktree that left the list is passed over, and an empty run says nothing", async () => {
		const app = fake();
		app.state.repositories = [{ ...timber, worktrees: timber.worktrees.filter(worktree => worktree.path !== first.path) }];
		await run(app, first);
		expect(app.asked).toEqual([]);
		expect(app.statuses()).toEqual([]);
		expect(app.toasts).toEqual([]);
	});

	test("nothing is left waiting once the repository left the list", async () => {
		const app = fake();
		const done = run(app, first, second, third);
		app.state.repositories = [api];
		await app.answer(0, FAILED);
		await done;
		expect(app.statuses()).toEqual([]);
		expect(app.asked).toHaveLength(1);
	});

	test("the toast names a review that was to be deleted and was not", async () => {
		const app = fake();
		const shown = shownPreview({ remote: "origin", ref: "refs/timber/reviews/x", when: "always" });
		const done = app.removals.cleanUp({ repository: timber.path, items: [{ ...item(first), shown }] });
		await app.answer(0, { outcome: "removed", review: { kind: "failed", ref: "refs/timber/reviews/x", diagnostic: "refused" } });
		await done;
		expect(app.toasts).toHaveLength(1);
		expect(app.toasts[0]).toMatchObject({ problem: true });
		expect(app.toasts[0]!.text).toContain(`Review not deleted: ${worktreeLabel(first)} (refused).`);
	});
});

describe("what else hears of the removals", () => {
	test("the main process is told of the running and waiting ones, once per change", async () => {
		const app = fake();
		app.removals.report();
		app.removals.report();
		expect(app.reported).toEqual([[]]);
		void app.removals.cleanUp({ repository: timber.path, items: [item(first), item(second)] });
		app.removals.report();
		expect(app.reported.at(-1)).toEqual([
			{ repository: timber.path, path: first.path, status: "removing" },
			{ repository: timber.path, path: second.path, status: "waiting" },
		]);
		await app.answer(0, FAILED);
		app.removals.report();
		expect(app.reported.at(-1)).toEqual([{ repository: timber.path, path: second.path, status: "removing" }]);
	});

	test("a report that was not heard is sent again", () => {
		const app = fake();
		app.broken.report = true;
		app.removals.report();
		app.broken.report = false;
		app.removals.report();
		expect(app.reported).toEqual([[]]);
	});

	test("a list change marks a failed removal whose worktree left as gone, and drops one whose repository left", async () => {
		const app = fake();
		const done = app.removals.remove(single(first));
		await app.answer(0, FAILED);
		await done;
		expect(app.removals.settled()).toBeNull();
		app.state.repositories = [{ ...timber, worktrees: [] }];
		expect(app.removals.settled()).toMatchObject({ removals: [{ status: { kind: "failed", gone: true } }] });
		app.state.repositories = [];
		expect(app.removals.settled()).toEqual({ removals: [] });
	});

	test("a phone's removal is held until its repository was read again, and nothing is run or reported for it", async () => {
		const app = fake();
		const row: RemovalRow = { repository: timber.path, path: first.path, status: "removing" };
		await app.removals.followPhones([row]);
		expect(app.state.phoneRemovals).toEqual([row]);
		const ended = app.removals.followPhones([]);
		expect(app.state.phoneRemovals).toEqual([row]);
		await ended;
		expect(app.log).toEqual([`reload ${timber.path}`]);
		expect(app.state.phoneRemovals).toEqual([]);
		expect(app.asked).toEqual([]);
		expect(app.reported).toEqual([]);
	});
});
