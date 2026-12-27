import { describe, expect, test } from "bun:test";
import type { DispatchedWorker } from "../src/shared/dispatch";
import type { SavedDispatches } from "../src/shared/dispatch-queue";
import type { PullRequestHistory, PullRequestHistoryAnswer } from "../src/shared/pull-request-history";
import type { PullRequest, PullRequestList, PullRequestState } from "../src/shared/pull-requests";
import { SCORECARD_LIMIT, readScorecardEntries, scorecardAfterRemoval, withSeenPull } from "../src/shared/scorecard";
import { createScorecardRunner } from "../src/shared/scorecard-runner";

const REPOSITORY = "/repo";
const NOW = Date.UTC(2026, 11, 20, 12);
const url = (number: number) => `https://github.com/acme/app/pull/${number}`;

const worker = (key: string, change: Partial<DispatchedWorker> = {}): DispatchedWorker =>
	({ tracker: "github", key, workflow: null, agent: "Codex", worktree: `/trees/${key}`, since: "2026-12-10T00:00:00.000Z", ...change }) as DispatchedWorker;

/** A listing with each worktree's pull request. Its checks say nothing of the first ones. */
const list = (...found: [key: string, number: number, state: PullRequestState][]): PullRequestList => ({
	ok: true,
	worktrees: found.map(([key, number, state]) => ({
		path: `/trees/${key}`, branch: `GH-${key}`, outcome: "found",
		pullRequest: { number, url: url(number), state, checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] } } as unknown as PullRequest,
	})),
});

const history = (number: number, change: Partial<PullRequestHistory> = {}): PullRequestHistoryAnswer =>
	({ ok: true, pullRequest: { number, state: "merged", createdAt: "2026-12-11T10:00:00Z", mergedAt: "2026-12-11T13:00:00Z", firstChecks: "passing", ...change } });

function setUp(...workers: DispatchedWorker[]) {
	let saved: SavedDispatches = { workers, queue: [], limit: 3 };
	const asked: string[] = [];
	const scene = {
		agents: [{ name: "Codex", command: "codex" }, { name: "Claude Code", command: "claude --model opus" }],
		answers: new Map<string, PullRequestHistoryAnswer>(),
		answer: (_branch: string): PullRequestHistoryAnswer => ({ ok: false, message: "No history yet." }),
		elsewhere: null as string | null,
		workflowsOk: true,
		writes: 0,
		asked,
		saved: () => saved,
		entries: () => saved.scorecard ?? [],
		set: (change: Partial<SavedDispatches>) => void (saved = { ...saved, ...change }),
	};
	const runner = createScorecardRunner({
		saved: {
			read: async () => structuredClone(saved),
			change: async (_repository, next) => {
				scene.writes += 1;
				saved = next(structuredClone(saved));
			},
		},
		includes: async repository => repository === REPOSITORY,
		preferences: async () => ({ agents: scene.agents }),
		workflows: async () => (scene.workflowsOk ? { ok: true, workflows: [{ name: "implement", description: "", agent: { kind: "command", command: "claude", args: ["--effort", "high"] } }] } : { ok: false, message: "No." }) as never,
		history: async (_repository, branch) => {
			asked.push(branch);
			return scene.answers.get(branch) ?? scene.answer(branch);
		},
		elsewhere: () => scene.elsewhere,
		now: () => NOW,
	});
	return { ...scene, scene, runner, listed: (read: PullRequestList) => runner.pullRequestsRead(REPOSITORY, read) };
}

describe("the scorecard's record", () => {
	test("notes a worker's pull request with what it ran with, and reads its history once it merged", async () => {
		const { runner, listed, entries, scene, asked } = setUp(worker("1", { model: "gpt-6", effort: "high" }));
		await listed(list(["1", 7, "open"]));
		expect(entries()).toMatchObject([{ number: 7, agent: "Codex", model: "gpt-6", effort: "high", state: "open" }]);
		expect(asked).toEqual([]);
		scene.answers.set("GH-1", history(7));
		await listed(list(["1", 7, "merged"]));
		expect(entries()).toMatchObject([{ state: "merged", seen: new Date(NOW).toISOString(), opened: "2026-12-11T10:00:00Z", merged: "2026-12-11T13:00:00Z", firstChecks: "passing", final: true }]);
		await listed(list(["1", 7, "merged"]));
		expect(asked).toEqual(["GH-1"]);
		expect(await runner.read(REPOSITORY)).toMatchObject({ entries: [{ number: 7 }], unread: 0 });
	});

	test("writes nothing when a listing changes nothing", async () => {
		const { listed, scene } = setUp(worker("1"));
		await listed(list(["1", 7, "open"]));
		const writes = scene.writes;
		await listed(list(["1", 7, "open"]));
		expect(scene.writes).toBe(writes);
	});

	test("takes the model and effort the command sets, of a saved agent or a workflow's own", async () => {
		const { listed, entries } = setUp(worker("1", { agent: "Claude Code" }), worker("2", { agent: null, workflow: "implement" }), worker("3"));
		await listed(list(["1", 1, "open"], ["2", 2, "open"], ["3", 3, "open"]));
		expect(entries().map(({ agent, workflow, model, effort }) => ({ agent, workflow, model, effort }))).toEqual([
			{ agent: "Claude Code", workflow: null, model: "opus", effort: undefined },
			{ agent: null, workflow: "implement", model: undefined, effort: "high" },
			{ agent: "Codex", workflow: null, model: undefined, effort: undefined },
		]);
	});

	test("never takes what is not known for a result: the listing's checks are not the first ones", async () => {
		const { listed, entries, scene } = setUp(worker("1"));
		scene.answers.set("GH-1", history(7, { firstChecks: null }));
		await listed(list(["1", 7, "merged"]));
		expect(entries()[0]).toMatchObject({ final: true, merged: "2026-12-11T13:00:00Z" });
		expect(entries()[0]).not.toHaveProperty("firstChecks");
		expect(entries()[0]).not.toHaveProperty("rounds");
		// First seen merged, so when it was seen says nothing of when it merged.
		expect(entries()[0]).not.toHaveProperty("seen");
	});

	test("reads checks that still run again", async () => {
		const { runner, listed, entries, scene } = setUp(worker("1"));
		scene.answers.set("GH-1", history(7, { firstChecks: "pending" }));
		await listed(list(["1", 7, "merged"]));
		expect(entries()[0]!.final).toBeUndefined();
		scene.answers.set("GH-1", history(7, { firstChecks: "failing" }));
		await runner.read(REPOSITORY);
		expect(entries()[0]).toMatchObject({ firstChecks: "failing", final: true });
	});

	test("counts a worktree removed before the app saw the merge", async () => {
		const { runner, listed, entries, scene, saved, set } = setUp(worker("1"));
		await listed(list(["1", 7, "open"]));
		set({ workers: [], scorecard: scorecardAfterRemoval({ ...saved(), reviews: [{ worktree: "/trees/1", rounds: 2, extra: 0, points: [], state: { kind: "passed" } }] }, () => false) });
		await listed(list());
		scene.answers.set("GH-1", history(7));
		expect(await runner.read(REPOSITORY)).toMatchObject({ entries: [{ number: 7, rounds: 2, merged: "2026-12-11T13:00:00Z" }] });
		expect(entries()).toHaveLength(1);
	});

	test("does not ask about an open one the latest listing still shows", async () => {
		const { runner, listed, asked } = setUp(worker("1"));
		await listed(list(["1", 7, "open"]));
		await runner.read(REPOSITORY);
		expect(asked).toEqual([]);
	});

	test("keeps the review loop's rounds, and says where several agents worked", async () => {
		const { listed, entries, set } = setUp(worker("1"));
		set({
			reviews: [{ worktree: "/trees/1", rounds: 3, extra: 0, points: [], state: { kind: "passed" } }],
			switches: [{ worktree: "/trees/1", history: [{ agent: "Claude Code" }, { agent: "Codex" }] as never }],
		});
		await listed(list(["1", 7, "open"]));
		expect(entries()[0]).toMatchObject({ rounds: 3, several: "switched" });
		// A second pull request of the same worker has the first one's rounds in its count, so it has none of its own.
		await listed(list(["1", 7, "merged"]));
		await listed(list(["1", 8, "merged"]));
		expect(entries()[1]).not.toHaveProperty("rounds");
	});

	test("leaves an earlier pull request's rounds alone once the worker has a later one", async () => {
		const { listed, entries, set, saved } = setUp(worker("1"));
		const rounds = (count: number) => set({ reviews: [{ worktree: "/trees/1", rounds: count, extra: 0, points: [], state: { kind: "passed" } }] });
		rounds(1);
		await listed(list(["1", 7, "open"]));
		await listed(list(["1", 7, "merged"]));
		await listed(list(["1", 8, "open"]));
		rounds(4);
		expect(scorecardAfterRemoval(saved(), () => false).map(entry => entry.rounds)).toEqual([1, undefined]);
		expect(entries()[0]!.rounds).toBe(1);
	});

	test("counts one closed, then merged before the next read, for its own worker", async () => {
		const { listed, entries, set } = setUp(worker("1"));
		await listed(list(["1", 7, "open"]));
		await listed(list(["1", 7, "closed"]));
		set({ workers: [worker("1", { agent: "Claude Code", since: "2026-12-19T00:00:00.000Z" })] });
		await listed(list(["1", 7, "merged"]));
		expect(entries()).toMatchObject([{ agent: "Codex", state: "merged" }]);
	});

	test("an open one handed to a worker dispatched again counts for that one, as switched", async () => {
		const { listed, entries, scene, set } = setUp(worker("1"));
		scene.answers.set("GH-1", history(7));
		await listed(list(["1", 7, "open"]));
		set({ workers: [worker("1", { agent: "Claude Code", since: "2026-12-19T00:00:00.000Z" })] });
		await listed(list(["1", 7, "open"]));
		await listed(list(["1", 7, "merged"]));
		expect(entries()).toHaveLength(1);
		expect(entries()).toMatchObject([{ agent: "Claude Code", model: "opus", several: "switched", state: "merged", merged: "2026-12-11T13:00:00Z" }]);
	});

	test("one that merged before the next worker was seen with it stays with the first", async () => {
		const { listed, entries, set } = setUp(worker("1"));
		await listed(list(["1", 7, "open"]));
		set({ workers: [worker("1", { agent: "Claude Code", since: "2026-12-19T00:00:00.000Z" })] });
		await listed(list(["1", 7, "merged"]));
		expect(entries()).toMatchObject([{ agent: "Codex", state: "merged", seen: new Date(NOW).toISOString() }]);
		expect(entries()[0]).not.toHaveProperty("several");
	});

	test("waits for a command it could not read, rather than call it the agent's own", async () => {
		const { listed, entries, scene, set } = setUp(worker("1", { agent: null, workflow: "implement", model: "opus" }));
		scene.workflowsOk = false;
		await listed(list(["1", 7, "open"]));
		expect(entries()).toEqual([]);
		scene.workflowsOk = true;
		await listed(list(["1", 7, "open"]));
		expect(entries()).toMatchObject([{ model: "opus", effort: "high" }]);
		// A switch saved after the command was read: read again for the new choice.
		set({ workers: [worker("1", { agent: "Claude Code" })] });
		await listed(list(["1", 7, "open"]));
		expect(entries()).toMatchObject([{ agent: "Claude Code", model: "opus" }]);
		expect(entries()[0]).not.toHaveProperty("effort");
	});

	test("counts a Bitbucket pull request by Timber's history, never by the listing's checks", async () => {
		const { listed, entries, scene } = setUp(worker("1"));
		const read = list(["1", 7, "merged"]) as Extract<PullRequestList, { ok: true }>;
		const found = read.worktrees[0]!;
		if (found.outcome !== "found") throw new Error("No pull request");
		found.pullRequest.url = "https://bitbucket.org/acme/app/pull-requests/7";
		scene.answers.set("GH-1", history(7, { firstChecks: null }));
		await listed(read);
		expect(entries()).toMatchObject([{ url: found.pullRequest.url, state: "merged", opened: "2026-12-11T10:00:00Z", merged: "2026-12-11T13:00:00Z", final: true }]);
		expect(entries()[0]).not.toHaveProperty("firstChecks");
	});

	test("counts a race only once it is picked", async () => {
		const attempt = { arena: "github-1", label: "a" };
		const { listed, entries, set } = setUp(worker("1", { attempt }));
		await listed(list(["1", 7, "open"]));
		expect(entries()).toEqual([]);
		set({ workers: [worker("1", { attempt: { ...attempt, kept: true } })] });
		await listed(list(["1", 7, "open"]));
		expect(entries()[0]).toMatchObject({ several: "raced" });
	});

	test("never moves a finished pull request to a worker dispatched again on the branch", async () => {
		const { listed, entries, set } = setUp(worker("1"));
		await listed(list(["1", 7, "open"]));
		await listed(list(["1", 7, "merged"]));
		set({ workers: [worker("1", { agent: "Claude Code", since: "2026-12-19T00:00:00.000Z" })] });
		await listed(list(["1", 7, "merged"]));
		expect(entries()).toMatchObject([{ agent: "Codex", state: "merged" }]);
	});

	test("does not count a pull request opened before its worker was dispatched", async () => {
		const { runner, listed, entries, scene } = setUp(worker("1", { since: "2026-12-19T00:00:00.000Z" }));
		scene.answers.set("GH-1", history(7));
		await listed(list(["1", 7, "merged"]));
		expect(entries()).toMatchObject([{ state: "skipped" }]);
		expect((await runner.read(REPOSITORY))!.entries).toEqual([]);
	});

	test("an answer about another pull request fills nothing, and is not asked again", async () => {
		const { runner, listed, entries, scene, asked } = setUp(worker("1"));
		scene.answers.set("GH-1", history(9));
		await listed(list(["1", 7, "merged"]));
		expect(entries()[0]).toMatchObject({ final: true });
		expect(entries()[0]).not.toHaveProperty("merged");
		await runner.read(REPOSITORY);
		expect(asked).toHaveLength(1);
	});

	test("stops asking after a failure, says why, and asks again when the scorecard is opened", async () => {
		const workers = Array.from({ length: 9 }, (_, index) => worker(String(index)));
		const { runner, listed, scene, asked } = setUp(...workers);
		scene.answer = () => ({ ok: false, message: "Dates and first checks need Timber 0.5.8 or newer." });
		await listed(list(...workers.map((_, index) => [String(index), index + 1, "merged"] as [string, number, PullRequestState])));
		// Four are asked at once; none after the first failure.
		expect(asked.length).toBeLessThanOrEqual(4);
		const before = asked.length;
		await listed(list(["0", 1, "merged"]));
		expect(asked).toHaveLength(before);
		expect(await runner.read(REPOSITORY)).toMatchObject({ unread: 9, problem: "Dates and first checks need Timber 0.5.8 or newer." });
		expect(asked.length).toBeGreaterThan(before);
		// Those never tried come first.
		expect(asked[before]).not.toBe(asked[0]);
		scene.answer = branch => history(Number(branch.slice(3)) + 1);
		expect(await runner.read(REPOSITORY)).toMatchObject({ unread: 0 });
	});

	test("clearing keeps open work, and what finished is not counted again", async () => {
		const { runner, listed, entries, set } = setUp(worker("1"), worker("2"), worker("3"));
		await listed(list(["1", 1, "merged"], ["2", 2, "open"], ["3", 3, "merged"]));
		set({ workers: [worker("1"), worker("2")] });
		expect(await runner.clear(REPOSITORY)).toEqual({ outcome: "cleared" });
		expect(entries().map(({ number, state }) => [number, state])).toEqual([[1, "skipped"], [2, "open"]]);
		await listed(list(["1", 1, "merged"], ["2", 2, "merged"]));
		expect((await runner.read(REPOSITORY))!.entries.map(entry => entry.number)).toEqual([2]);
	});

	test("an answer that comes after the record was cleared does not bring an entry back", async () => {
		const { runner, listed, entries, scene } = setUp(worker("1"));
		await listed(list(["1", 1, "merged"]));
		let answer: (value: PullRequestHistoryAnswer) => void = () => {};
		scene.answers.set("GH-1", new Promise<PullRequestHistoryAnswer>(resolve => (answer = resolve)) as never);
		const reading = runner.read(REPOSITORY);
		await Bun.sleep(0);
		await runner.clear(REPOSITORY);
		answer(history(1));
		expect((await reading)!.entries).toEqual([]);
		expect(entries()).toMatchObject([{ state: "skipped" }]);
	});

	test("writes nothing while another copy of the app has the workers, and says so to a clear", async () => {
		const { runner, listed, scene, asked } = setUp(worker("1"));
		scene.elsewhere = "Another running copy of the app has the queue.";
		await listed(list(["1", 7, "merged"]));
		await runner.read(REPOSITORY);
		expect(await runner.clear(REPOSITORY)).toEqual({ outcome: "refused", message: "Another running copy of the app has the queue." });
		expect([scene.writes, asked.length]).toEqual([0, 0]);
	});

	test("counts no worker added to the plan that Dispatch did not start (issue 1341)", () => {
		const seen = { worktree: "/trees/1", branch: "GH-1", pull: { url: url(1), number: 1, state: "open" as const }, ran: { picked: JSON.stringify(["Codex", null, null]), model: "gpt-6" } };
		const at = new Date(NOW).toISOString();
		expect(withSeenPull([], { workers: [{ ...worker("1"), added: "outside" }] }, seen, at)).toEqual([]);
		expect(withSeenPull([], { workers: [{ ...worker("1"), added: "dispatch" }] }, seen, at)).toHaveLength(1);
	});

	test("keeps at most the newest entries, and reads back what it saved", () => {
		let entries = readScorecardEntries([]);
		const records = { workers: [worker("1")] };
		for (let number = 1; number <= SCORECARD_LIMIT + 2; number++) {
			entries = withSeenPull(entries, records, { worktree: "/trees/1", branch: "GH-1", pull: { url: url(number), number, state: "open" }, ran: { picked: JSON.stringify(["Codex", null, null]), model: "gpt-6" } }, new Date(NOW).toISOString());
		}
		expect(entries).toHaveLength(SCORECARD_LIMIT);
		expect(entries[0]!.number).toBe(3);
		expect(readScorecardEntries(JSON.parse(JSON.stringify(entries)))).toEqual(entries);
		expect(readScorecardEntries([{ url: "x" }, null, entries[0]])).toEqual([entries[0]!]);
	});
});
