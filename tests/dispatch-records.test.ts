import { describe, expect, test } from "bun:test";
import type { CheckReturn } from "../src/shared/check-return";
import { crewRefusalFile } from "../src/shared/crew";
import type { DispatchedWorker } from "../src/shared/dispatch";
import { createDispatchRecords, memoryDispatchStorage } from "../src/shared/dispatch-records";
import type { FollowUp } from "../src/shared/follow-up";
import type { Repository } from "../src/shared/model";

/** What goes with a removed worktree (issue 1399), over records kept in memory: the same rules the settings file's and the mock's are kept by. */

const REPOSITORY = "/work/timber";
const listing = (paths: string[], change: Partial<Repository> = {}) => [{ path: REPOSITORY, available: true, failure: null, worktrees: paths.map(path => ({ path })), ...change }] as unknown as Repository[];
const worker = (path: string, change: Partial<DispatchedWorker> = {}): DispatchedWorker => ({ worktree: path, tracker: "github", key: path.slice(3), workflow: null, agent: null, ...change });
const followUp = (id: string, path: string, change: Partial<FollowUp> = {}): FollowUp => ({ id, worktree: path, from: "person", text: "Fix it.", ...change });
const switched = (path: string) => ({ worktree: path, history: [] });
const sent = (path: string): CheckReturn => ({ worktree: path, pull: 5, tries: 1, commits: [], told: true });
const review = (path: string) => ({ worktree: path, rounds: 2, extra: 0, points: [], state: { kind: "passed" as const } });
const entry = { url: "https://github.com/acme/app/pull/7", number: 7, branch: "GH-51", worktree: "/w/51", since: "2026-12-01T00:00:00.000Z", task: { tracker: "github" as const, key: "51" }, agent: null, workflow: null, picked: "[null,null,null]", state: "open" as const };

/** A record of every kind for one worktree. */
const everything = (path: string) => ({
	workers: [worker(path, { since: entry.since })],
	followUps: [followUp(`f${path}`, path, { from: "orchestrator", ask: { session: "orchestrator", why: "No plan is approved." } })],
	switches: [switched(path)],
	checkReturns: [sent(path)],
	reviews: [review(path)],
});

async function kept() {
	const records = createDispatchRecords(memoryDispatchStorage());
	await records.change(REPOSITORY, saved => ({ ...saved, ...everything("/w/51"), scorecard: [entry] }));
	return records;
}

describe("the records of a removed worktree", () => {
	test("all go, a send not answered is refused, and the scorecard keeps the worker's rounds", async () => {
		const records = await kept();
		expect(await records.forgetRemoved(listing([]), records.mark())).toEqual([REPOSITORY]);
		const after = await records.read(REPOSITORY);
		expect(after).toMatchObject({ workers: [], followUps: [], switches: [], checkReturns: [], reviews: [], scorecard: [{ ...entry, rounds: 2 }] });
		expect(after.crewPlan!.replies).toEqual([{ id: "f/w/51", session: "orchestrator", text: crewRefusalFile("f/w/51", "The worker's worktree was removed.") }]);
	});

	test("stay while it is listed, after a listing that failed, and when added since the listing began", async () => {
		const records = await kept();
		const before = await records.read(REPOSITORY);
		expect(await records.forgetRemoved(listing(["/w/51"]), records.mark())).toEqual([]);
		expect(await records.forgetRemoved(listing([], { failure: "Not read" }), records.mark())).toEqual([]);
		expect(await records.forgetRemoved(listing([], { available: false }), records.mark())).toEqual([]);
		expect(await records.read(REPOSITORY)).toEqual(before);
		// The listing began before anything was added.
		expect(await records.forgetRemoved(listing([]), 0)).toEqual([]);
		expect(await records.read(REPOSITORY)).toEqual(before);
	});

	test("a race's attempt stays: its arena says what became of it", async () => {
		const records = createDispatchRecords(memoryDispatchStorage());
		const attempt = worker("/w/51", { attempt: { arena: "gh-51", label: "codex-1" } });
		await records.change(REPOSITORY, saved => ({ ...saved, workers: [attempt] }));
		expect(await records.forgetRemoved(listing([]), records.mark())).toEqual([]);
		expect((await records.read(REPOSITORY)).workers).toEqual([attempt]);
	});
});
