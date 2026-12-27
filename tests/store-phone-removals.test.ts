import { describe, expect, test } from "bun:test";
import { BEING_REMOVED_ALREADY } from "../src/shared/removals";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { isBeingRemoved } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import type { DoneApplyRequest, DoneApplyResult } from "../src/shared/timber-done";
import type { RemovalRow } from "../src/shared/removals";

/*
 * The window's side of the removals a phone asks for (issue 1346): it draws them beside its own, starts no second one,
 * and tells the main process what it has in hand, so that phones are kept off it.
 */

const repository = sampleRepositories[0]!;
const worktree = repository.worktrees.find(each => !each.primary)!;
const row: RemovalRow = { repository: repository.path, path: worktree.path, status: "removing" };
const settle = () => Bun.sleep(0);
const request = { repository: repository.path, worktree, preview: "p", toast: "Removed" };

async function opened() {
	const mock = createMockEngine();
	const reported: (readonly RemovalRow[])[] = [];
	const applied: DoneApplyRequest[] = [];
	const finish: ((result: DoneApplyResult) => void)[] = [];
	const reads: (() => void)[] = [];
	let holding = false;
	const listRepositories = mock.listRepositories;
	const engine = Object.assign(mock, {
		reportRemovals: (rows: readonly RemovalRow[]) => void reported.push(rows),
		applyDone: (asked: DoneApplyRequest) => {
			applied.push(asked);
			return new Promise<DoneApplyResult>(done => finish.push(done));
		},
		listRepositories: async () => {
			if (holding) await new Promise<void>(go => reads.push(go));
			return listRepositories();
		},
		loadRepository: async (path: string) => {
			if (holding) await new Promise<void>(go => reads.push(go));
			return (await listRepositories()).find(each => each.path === path)!;
		},
	});
	const store = createAppStore(engine);
	const stop = store.start();
	await settle();
	await settle();
	return {
		store, engine, reported, applied, finish, stop,
		/** Make every read of the list wait, and let them go. */
		hold: () => void (holding = true),
		release: async () => {
			holding = false;
			for (const go of reads.splice(0)) go();
			await Bun.sleep(5);
		},
	};
}

describe("a removal a phone asked for, in the window", () => {
	test("the first report after a load is sent even when empty, so what an earlier load said is dropped", async () => {
		const app = await opened();
		expect(app.reported).toEqual([[]]);
		app.stop();
	});

	test("it is drawn as being removed, and the window starts no second one", async () => {
		const app = await opened();
		app.engine.setPhoneRemovals([row]);
		expect(isBeingRemoved(app.store.getState(), repository.path, worktree.path)).toBe(true);
		expect(await app.store.removeWorktree(request)).toEqual({ outcome: "failed", ran: false, failure: { command: null, diagnostic: BEING_REMOVED_ALREADY, output: null } });
		expect(app.applied).toEqual([]);
		app.stop();
	});

	test("one that ended stays held until its repository was read again", async () => {
		const app = await opened();
		app.engine.setPhoneRemovals([row]);
		app.hold();
		app.engine.setPhoneRemovals([]);
		await settle();
		expect(isBeingRemoved(app.store.getState(), repository.path, worktree.path)).toBe(true);
		await app.release();
		expect(isBeingRemoved(app.store.getState(), repository.path, worktree.path)).toBe(false);
		app.stop();
	});

	test("what the window removes is reported while it runs, and no longer once it ends", async () => {
		const app = await opened();
		const done = app.store.removeWorktree(request);
		await settle();
		expect(app.reported.at(-1)).toEqual([row]);
		app.finish[0]!({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "no", output: null } });
		await done;
		expect(app.reported.at(-1)).toEqual([]);
		app.stop();
	});
});
