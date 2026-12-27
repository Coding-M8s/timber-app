import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDispatchedWorkers } from "../src/bun/dispatched-workers";
import { createSettingsHolder } from "../src/bun/settings";
import { type DispatchedWorker, withDispatchedWorker } from "../src/shared/dispatch";
import { asQueued } from "../src/shared/dispatch-queue";
import type { Repository } from "../src/shared/model";
import { crewRefusalFile } from "../src/shared/crew";
import type { CheckReturn } from "../src/shared/check-return";
import type { FollowUp } from "../src/shared/follow-up";

/** The dispatched workers in the settings file (issue 1091), over a real file. */

const REPOSITORY = "/work/timber";
const worker = (key: string, change: Partial<DispatchedWorker> = {}): DispatchedWorker => ({ worktree: `/w/${key}`, tracker: "github", key, workflow: "implement", agent: null, ...change });
const listing = (paths: string[], change: Partial<Repository> = {}) => [{ path: REPOSITORY, available: true, failure: null, worktrees: paths.map(path => ({ path })), ...change }] as unknown as Repository[];

describe("the saved dispatched workers", () => {
	let folder: string;
	let file: string;
	const open = (environment = {}) => {
		const store = createDispatchedWorkers(createSettingsHolder(file), environment);
		return {
			...store,
			add: (repository: string, added: DispatchedWorker) => store.change(repository, saved => ({ ...saved, workers: withDispatchedWorker(saved.workers, added) })),
			load: async (repository: string) => (await store.read(repository)).workers,
		};
	};
	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "timber-dispatched-"));
		file = join(folder, "settings.json");
		writeFileSync(file, JSON.stringify({ version: 1, repositories: [{ path: REPOSITORY, commonDir: `${REPOSITORY}/.git` }] }));
	});
	afterEach(() => rmSync(folder, { recursive: true, force: true }));
	const saved = () => JSON.parse(readFileSync(file, "utf8")).repositories[0];

	test("are there after a restart, with their workflow and agent", async () => {
		await open().add(REPOSITORY, worker("51"));
		await open().add(REPOSITORY, worker("52", { workflow: null, agent: "Codex" }));
		expect(await open().load(REPOSITORY)).toEqual([worker("51"), worker("52", { workflow: null, agent: "Codex" })]);
	});

	test("go once a good listing no longer has their worktree, but not one added since it began", async () => {
		const workers = open();
		await workers.add(REPOSITORY, worker("51"));
		await workers.forgetRemoved(listing([], { failure: "Not read" } as Partial<Repository>), workers.mark());
		expect(await workers.load(REPOSITORY)).toHaveLength(1);
		expect(saved().dispatched).toEqual([worker("51")]);
		const mark = workers.mark();
		await workers.add(REPOSITORY, worker("52"));
		expect(await workers.forgetRemoved(listing(["/w/51"]), mark)).toEqual([]);
		expect(await workers.load(REPOSITORY)).toHaveLength(2);
		expect(await workers.forgetRemoved(listing([]), workers.mark())).toEqual([listing([])[0]!.path]);
		expect(saved()).toEqual({ path: REPOSITORY, commonDir: `${REPOSITORY}/.git` });
	});

	test("a race's attempts stay though a listing no longer has them: the pick says what became of them (issue 1244)", async () => {
		const workers = open();
		const attempt = worker("51", { attempt: { arena: "gh-51", label: "codex-1" } });
		await workers.add(REPOSITORY, attempt);
		await workers.forgetRemoved(listing([]), workers.mark());
		expect(await workers.load(REPOSITORY)).toEqual([attempt]);
	});

	test("a follow-up goes with its worktree, with a refusal for a send not answered, but not one added since the listing began (issue 1239)", async () => {
		const workers = open();
		const waiting = (id: string, path: string, more: Partial<FollowUp> = {}): FollowUp => ({ id, worktree: path, from: "person", text: "Fix it.", ...more });
		const add = (followUp: FollowUp) => workers.change(REPOSITORY, kept => ({ ...kept, followUps: [...kept.followUps ?? [], followUp] }));
		await add(waiting("kept", "/w/51"));
		await add(waiting("asked", "/w/52", { from: "orchestrator", ask: { session: "orchestrator", why: "No plan is approved." } }));
		expect(saved().followUps).toHaveLength(2);
		const mark = workers.mark();
		await add(waiting("late", "/w/53"));
		// No worker is lost, and the repository is still told of.
		expect(await workers.forgetRemoved(listing(["/w/51"]), mark)).toEqual([REPOSITORY]);
		const after = await workers.read(REPOSITORY);
		expect(after.followUps!.map(each => each.id)).toEqual(["kept", "late"]);
		expect(after.crewPlan!.replies).toEqual([{ id: "asked", session: "orchestrator", text: crewRefusalFile("asked", "The worker's worktree was removed.") }]);
		expect((await open().read(REPOSITORY)).followUps).toEqual(after.followUps);
	});

	test("what was sent for a worker's failing checks is there after a restart, and goes with its worktree (issue 1246)", async () => {
		const workers = open();
		const sent = (path: string): CheckReturn => ({ worktree: path, pull: 5, tries: 3, commits: [{ commit: "abcdef1", sent: ["test"] }], told: true });
		const waiting: FollowUp = { id: "f", worktree: "/w/51", from: "checks", text: "A check failed.", check: { pull: 5, commit: "abcdef1", names: ["test"] } };
		await workers.change(REPOSITORY, kept => ({ ...kept, followUps: [waiting], checkReturns: [sent("/w/51"), sent("/w/52")] }));
		expect((await open().read(REPOSITORY)).checkReturns).toEqual([sent("/w/51"), sent("/w/52")]);
		expect((await open().read(REPOSITORY)).followUps).toEqual([waiting]);
		expect(await workers.forgetRemoved(listing(["/w/51"]), workers.mark())).toEqual([REPOSITORY]);
		expect((await open().read(REPOSITORY)).checkReturns).toEqual([sent("/w/51")]);
		await workers.forgetRemoved(listing([]), workers.mark());
		expect(saved()).toEqual({ path: REPOSITORY, commonDir: `${REPOSITORY}/.git` });
	});

	test("who led the run is kept, also on an entry with nothing else (issue 1249)", async () => {
		const lead = { history: [{ agent: "Claude Code", provider: "anthropic", account: null, out: true as const }], session: "old", pending: { to: "Codex", questions: ["Ship it?"] }, failed: "No." };
		await open().change(REPOSITORY, kept => ({ ...kept, lead }));
		expect((await open().read(REPOSITORY)).lead).toEqual(lead);
		await open().change(REPOSITORY, ({ lead: _lead, ...kept }) => kept);
		expect(saved()).toEqual({ path: REPOSITORY, commonDir: `${REPOSITORY}/.git` });
	});

	test("a review loop is there after a restart, and goes with its worktree (issue 1245)", async () => {
		const workers = open();
		const loop = { worktree: "/w/51", rounds: 1, extra: 0, points: [], state: { kind: "waiting" as const } };
		await workers.change(REPOSITORY, kept => ({ ...kept, reviews: [loop] }));
		expect((await open().read(REPOSITORY)).reviews).toEqual([loop]);
		expect(await workers.forgetRemoved(listing([]), workers.mark())).toEqual([REPOSITORY]);
		expect((await open().read(REPOSITORY)).reviews ?? []).toEqual([]);
	});

	test("the scorecard is there after a restart, and keeps a removed worker's last rounds (issue 1248)", async () => {
		const workers = open();
		const since = "2026-12-01T00:00:00.000Z";
		await workers.add(REPOSITORY, worker("51", { since }));
		const entry = { url: "https://github.com/acme/app/pull/7", number: 7, branch: "GH-51", worktree: "/w/51", since, task: { tracker: "github" as const, key: "51" }, agent: null, workflow: "implement", picked: "[null,null,null]", state: "open" as const };
		const skipped = { ...entry, url: "https://github.com/acme/app/pull/6", number: 6, state: "skipped" as const };
		await workers.change(REPOSITORY, saved => ({ ...saved, scorecard: [skipped, entry], reviews: [{ worktree: "/w/51", rounds: 2, extra: 0, points: [], state: { kind: "passed" } }] }));
		expect(await open().load(REPOSITORY)).toEqual([worker("51", { since })]);
		expect((await open().read(REPOSITORY)).scorecard).toEqual([skipped, entry]);
		await workers.forgetRemoved(listing([]), workers.mark());
		expect((await workers.read(REPOSITORY)).scorecard).toEqual([{ ...entry, rounds: 2 }]);
		expect(await workers.load(REPOSITORY)).toEqual([]);
	});

	test("one that cannot be read is dropped on its own", async () => {
		writeFileSync(file, JSON.stringify({ version: 1, repositories: [{ path: REPOSITORY, commonDir: `${REPOSITORY}/.git`, dispatched: [worker("51"), { ...worker("52"), tracker: "trello" }, "x", { ...worker("53"), worktree: 5 }] }] }));
		expect(await open().load(REPOSITORY)).toEqual([worker("51")]);
	});

	test("the orchestrator's plan and Pause are there after a restart (issue 1238)", async () => {
		const rows = [{ id: 1, title: "Fix the port", brief: "Make it 8080.", issue: { kind: "use" as const, tracker: "github" as const, key: "12" }, agent: "Codex", delegatedBy: "request" }];
		const crewPlan = { approved: { id: "plan", goal: "Fix it.", rows }, asks: [], replies: [{ id: "request", session: "orchestrator", text: "{}" }], events: [], running: [], reported: [], pulls: [], asked: [], passed: [], paused: true as const };
		await open().change(REPOSITORY, kept => ({ ...kept, crewPlan }));
		expect((await open().read(REPOSITORY)).crewPlan).toEqual(crewPlan);
	});

	test("the queue, in order, and the limit are there after a restart, and nothing is written of them before", async () => {
		await open().add(REPOSITORY, worker("51", { place: true }));
		expect(saved()).toEqual({ path: REPOSITORY, commonDir: `${REPOSITORY}/.git`, dispatched: [worker("51", { place: true })] });
		const issue = (key: string) => asQueued({ tracker: "github", key, workflow: null, agent: "Codex" });
		const queue = [
			{ ...issue("9"), title: "Nine", url: "https://github.com/example/timber/issues/9", wait: { on: "blockers" as const, blockers: [{ key: "7", url: "https://github.com/example/timber/issues/7" }] } },
			{ ...issue("8"), wait: { on: "label" as const }, unread: "GitHub is not reachable." },
		];
		await open().change(REPOSITORY, kept => ({ ...kept, queue, limit: 2 }));
		expect(await open().read(REPOSITORY)).toEqual({ workers: [worker("51", { place: true })], queue, limit: 2 });
	});

	test("a queued issue, a wait, or a limit that cannot be read is dropped on its own, and that wait still holds", async () => {
		const issue = { tracker: "github", key: "9", workflow: null, agent: "Codex" };
		writeFileSync(file, JSON.stringify({ version: 1, repositories: [{ path: REPOSITORY, commonDir: `${REPOSITORY}/.git`, workersAtOnce: 0, dispatchQueue: [{ ...issue, wait: { on: "moon" } }, issue, { ...issue, key: "not a key" }, 5] }] }));
		const read = await open().read(REPOSITORY);
		expect(read.limit).toBe(3);
		expect(read.queue).toMatchObject([{ key: "9", wait: null, unread: expect.any(String) }]);
	});

	test("while TIMBER_APP_REPOS names the list, they last as long as the app and the file is left alone", async () => {
		const before = readFileSync(file, "utf8");
		const workers = open({ TIMBER_APP_REPOS: REPOSITORY });
		await workers.add(REPOSITORY, worker("51"));
		expect(await workers.load(REPOSITORY)).toEqual([worker("51")]);
		expect(readFileSync(file, "utf8")).toBe(before);
	});
});
