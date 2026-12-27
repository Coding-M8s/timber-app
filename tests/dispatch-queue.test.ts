import { isFix, taskName, type QueueLine } from "../src/shared/dispatch";
import { describe, expect, test } from "bun:test";
import { resetText } from "../src/mainview/agent-usage-format";
import { describeStarting } from "../src/mainview/dispatch-format";
import { describeQueued, describeQueuedCount, describeWait, freePlaces, limitWords, queuedRows, startLabel } from "../src/mainview/dispatch-queue-format";
import { describeQueuedWait } from "../src/phone/orchestration";
import type { DispatchIssue } from "../src/shared/dispatch";
import { asQueued, issueWait, readDispatchQueue, type QueuedIssue } from "../src/shared/dispatch-queue";
import type { WorktreeCommandResult } from "../src/shared/model";
import { pathOf, REPOSITORY, failed, issue, linked, listedIssue, made, setUp, settle } from "./support/dispatch-scene";

/**
 * The queue of dispatched issues (issue 1092): places, what an issue waits
 * for, and a restart. Nothing here waits on time: the runner has no timer,
 * and each step is something it hears.
 */

type Scene = ReturnType<typeof setUp>;
const keys = (scene: Scene) => scene.created.map(request => request.name.split(":")[1]);
const queued = async (scene: Scene) => (await scene.state()).queue.map(taskName);
const notes = async (scene: Scene) => Object.fromEntries((await scene.state()).queue.map(line => [taskName(line), isFix(line) ? null : describeWait(line)]));
const dispatch = async (scene: Scene, ...issues: (string | DispatchIssue)[]) => {
	expect(await scene.dispatch(...issues.map(one => typeof one === "string" ? issue(one) : one))).toEqual({ outcome: "started" });
	await settle();
};
const press = async (scene: Scene, kind: "start" | "remove", key: string) => {
	const answer = await scene.change({ kind, issue: { tracker: "github", key } });
	await settle();
	return answer;
};

describe("places", () => {
	test("with a limit of 2 and four issues, two start and two are queued; a pull request, or an agent that ended, lets the next one start", async () => {
		const scene = setUp({ limit: 2 });
		await dispatch(scene, "51", "52", "53", "54");
		expect(keys(scene)).toEqual(["51", "52"]);
		expect(await scene.state()).toMatchObject({ taken: 2, limit: 2, starting: [], queue: [{ key: "53", title: "Issue 53" }, { key: "54" }] });
		scene.pulls({ 51: "open" });
		await settle();
		expect(keys(scene)).toEqual(["51", "52", "53"]);
		scene.endAgent("52");
		await settle();
		expect(keys(scene)).toEqual(["51", "52", "53", "54"]);
	});

	test("a worker that needs you, is done, or sleeps keeps its place, and one put to sleep and woken never frees it", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52");
		const session = scene.sessions[0]!;
		for (const state of ["blocked", "done", "idle"]) scene.runner.terminalChanged({ id: session.id, session: { ...session, status: { state } } as unknown as typeof session });
		// Asleep first, then closed, as the app does it.
		scene.sleeping.add(session.path);
		scene.endAgent("51");
		scene.runner.resume(false);
		await settle();
		expect(keys(scene)).toEqual(["51"]);
		// The sleeping chip is closed: its agent ended.
		scene.sleeping.clear();
		scene.runner.resume(false);
		await settle();
		expect(keys(scene)).toEqual(["51", "52"]);
	});

	test("a worktree that was removed frees its place", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52");
		scene.saved().workers.length = 0;
		scene.sessions.length = 0;
		scene.runner.workersChanged(REPOSITORY);
		await settle();
		expect(keys(scene)).toEqual(["51", "52"]);
	});

	test("raising the limit starts queued issues at once, and lowering it stops nothing", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52", "53");
		expect(await scene.change({ kind: "limit", limit: 2 })).toEqual({ outcome: "changed" });
		await settle();
		expect(keys(scene)).toEqual(["51", "52"]);
		await scene.change({ kind: "limit", limit: 1 });
		await settle();
		expect(scene.sessions).toHaveLength(2);
		scene.endAgent("51");
		await settle();
		expect(await queued(scene)).toEqual(["53"]);
	});

	test("one that fails to start is named with Timber's reason and not tried again, and the next one gets the place", async () => {
		const scene = setUp({ limit: 1, results: { 51: failed("GitHub is not reachable.") } });
		await dispatch(scene, "51", "52", "53");
		expect(keys(scene)).toEqual(["51", "52"]);
		expect(await scene.state()).toMatchObject({ failures: [{ key: "51", kind: "not-created", message: "GitHub is not reachable." }], queue: [{ key: "53" }] });
		scene.runner.resume(true);
		await settle();
		expect(keys(scene)).toEqual(["51", "52"]);
	});

	test("one whose agent did not start frees its place, and one that waits for setup keeps it", async () => {
		const broken = setUp({ limit: 1, open: () => ({ outcome: "not-configured", message: "Codex is gone." }) });
		await dispatch(broken, "51", "52");
		expect(keys(broken)).toEqual(["51", "52"]);
		const waits = setUp({ limit: 1, results: { 51: made("51", { setupSkipped: true }) }, wait: { agent: true, workflows: {} } });
		await dispatch(waits, "51", "52");
		expect(keys(waits)).toEqual(["51"]);
	});

	test("the agent or workflow of an issue that is gone by its turn is a failure, and nothing is made", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52");
		scene.saved().queue[0]!.agent = "Nobody";
		scene.endAgent("51");
		await settle();
		expect(keys(scene)).toEqual(["51"]);
		expect((await scene.state()).failures).toMatchObject([{ key: "52", kind: "not-created", message: "There is no agent named Nobody in Settings, Agents." }]);
	});
});

describe("Start now and Remove", () => {
	test("Start now starts one whatever the limit, and nothing else until the count is under it again", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52", "53");
		expect(await press(scene, "start", "53")).toEqual({ outcome: "changed" });
		expect(keys(scene)).toEqual(["51", "53"]);
		scene.endAgent("51");
		await settle();
		expect(keys(scene)).toEqual(["51", "53"]);
		scene.endAgent("53");
		await settle();
		expect(keys(scene)).toEqual(["51", "53", "52"]);
	});

	test("Remove takes the issue out and changes nothing else; an issue already out says so", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52", "53");
		await press(scene, "remove", "52");
		expect(await queued(scene)).toEqual(["53"]);
		expect(keys(scene)).toEqual(["51"]);
		expect(await press(scene, "start", "52")).toEqual({ outcome: "refused", message: "52 is not in the queue any more." });
	});

	test("one whose worktree is being made cannot be removed any more", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await dispatch(scene, "51");
		expect(await press(scene, "remove", "51")).toMatchObject({ outcome: "refused" });
		first.resolve(made("51"));
		await settle();
		expect(await scene.state()).toMatchObject({ queue: [], workers: [{ key: "51" }] });
	});
});

describe("blocked issues", () => {
	const scene55 = async (limit = 3) => {
		const scene = setUp({ limit });
		scene.tracker.open = [listedIssue("51"), listedIssue("52"), listedIssue("55", ["51", "52"]), listedIssue("56")];
		return scene;
	};

	test("one starts once its blockers are closed, read again after a fetch", async () => {
		const scene = await scene55();
		await dispatch(scene, "55", "51", "52");
		expect(keys(scene)).toEqual(["51", "52"]);
		expect(await notes(scene)).toEqual({ 55: "Waits for #51 and #52" });
		scene.tracker.open = [listedIssue("52"), listedIssue("55", ["52"])];
		scene.runner.fetched(REPOSITORY);
		await settle();
		expect(await notes(scene)).toEqual({ 55: "Waits for #52" });
		scene.tracker.open = [listedIssue("55")];
		scene.runner.fetched(REPOSITORY);
		await settle();
		expect(keys(scene)).toEqual(["51", "52", "55"]);
	});

	test("it takes no place and holds up none behind it", async () => {
		const scene = await scene55(1);
		await dispatch(scene, "55", "56");
		expect(keys(scene)).toEqual(["56"]);
		expect(await scene.state()).toMatchObject({ taken: 1, queue: [{ key: "55" }] });
	});

	test("Start now does not wait for its blockers, and its line names them while it starts", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 55: first.promise } });
		scene.tracker.open = [listedIssue("55", ["51", "52"])];
		await dispatch(scene, "55");
		await press(scene, "start", "55");
		const [line] = (await scene.state()).queue;
		expect(describeQueued(line!)).toBe("Starting in a new worktree, before #51 and #52");
		first.resolve(made("55"));
		await settle();
		expect(await scene.state()).toMatchObject({ queue: [], workers: [{ key: "55" }] });
	});

	test("issues that block each other wait, and nothing hangs or reads on", async () => {
		const scene = setUp();
		scene.tracker.open = [listedIssue("51", ["52"]), listedIssue("52", ["51"])];
		await dispatch(scene, "51", "52");
		const reads = scene.reads.length;
		await settle();
		expect(await notes(scene)).toEqual({ 51: "Waits for #52", 52: "Waits for #51" });
		expect(scene.reads).toHaveLength(reads);
	});

	test("when blockers cannot be read, it keeps waiting and says why and for what", async () => {
		const scene = await scene55();
		await dispatch(scene, "55");
		scene.tracker.open = "GitHub is not reachable.";
		scene.runner.fetched(REPOSITORY);
		await settle();
		expect(await notes(scene)).toEqual({ 55: "Waits for #51 and #52. Keeps waiting, because what blocks it could not be read: GitHub is not reachable." });
		scene.tracker.open = [listedIssue("55", [], { blocked: null, blockedBy: null })];
		scene.runner.fetched(REPOSITORY);
		await settle();
		expect(keys(scene)).toEqual([]);
	});

	test("a merged pull request reads them again, and one that leaves its issue open does not start the waiting one", async () => {
		const scene = await scene55();
		await dispatch(scene, "51", "55");
		const reads = scene.reads.length;
		scene.pulls({ 51: "open" });
		await settle();
		expect(scene.reads).toHaveLength(reads);
		scene.pulls({ 51: "merged" });
		await settle();
		expect(scene.reads).toHaveLength(reads + 1);
		expect(await notes(scene)).toEqual({ 55: "Waits for #51 and #52" });
		expect(keys(scene)).toEqual(["51"]);
	});

	test("a merge the worker limit's own read saw first still reads them again, once (issue 1398)", async () => {
		const scene = await scene55();
		await dispatch(scene, "51", "55");
		const reads = scene.reads.length;
		const merged = { ok: true as const, worktrees: [{ path: pathOf("51"), branch: "GH-51", outcome: "found" as const, pullRequest: { state: "merged" } as never }] };
		scene.known.take(REPOSITORY, merged, 0);
		scene.read(merged);
		await settle();
		scene.read(merged);
		await settle();
		expect(scene.reads).toHaveLength(reads + 1);
	});

	test("a status an agent reports, or a session that ends, asks the tracker nothing", async () => {
		const scene = await scene55();
		await dispatch(scene, "51", "55");
		const reads = scene.reads.length;
		for (let round = 0; round < 5; round++) scene.runner.terminalChanged({ id: scene.sessions[0]!.id, session: scene.sessions[0]! });
		scene.endAgent("51");
		await settle();
		expect(scene.reads).toHaveLength(reads);
	});

	test("an open issue past the end of the list is found by its key, and one the tracker does not know waits", async () => {
		const scene = setUp();
		scene.tracker.open = [listedIssue("1")];
		scene.tracker.found = [listedIssue("51"), listedIssue("52", ["9"])];
		await dispatch(scene, "51", "52", "53");
		expect(keys(scene)).toEqual(["51"]);
		expect(await notes(scene)).toEqual({ 52: "Waits for #9", 53: "Keeps waiting, because what blocks it could not be read: There is no issue 53." });
	});

	test("a label named blocked, and a tracker that cannot say", () => {
		const wait = (blocked: boolean | null, blockedBy: [] | null, listSays = true) => describeWait({ ...asQueued(issue("5")), ...issueWait({ blocked, blockedBy }, listSays) });
		expect(wait(true, [])).toBe("Labeled blocked");
		expect(wait(true, null)).toBe("Blocked in GitHub");
		expect(wait(null, null)).toContain("could not be read");
		// A Timber that never says it of any issue: as the issues board, nothing is in the way.
		expect(wait(null, null, false)).toBeNull();
	});
});

describe("leaving the queue", () => {
	test("one that was closed, or got a worktree some other way, leaves it, and the board is told why", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52", "53", "54");
		scene.worktrees.push(linked("53"));
		scene.runner.listed([{ path: REPOSITORY, worktrees: scene.worktrees } as unknown as Parameters<Scene["runner"]["listed"]>[0][number]]);
		scene.tracker.closed.add("52");
		scene.endAgent("51");
		await settle();
		expect(keys(scene)).toEqual(["51", "54"]);
		expect((await scene.state()).failures).toEqual([{ tracker: "github", key: "53", kind: "linked" }, { tracker: "github", key: "52", kind: "closed" }]);
	});

	test("a listing that shows the worktree while it is being made drops nothing", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await dispatch(scene, "51");
		scene.runner.listed([{ path: REPOSITORY, worktrees: [linked("51")] } as unknown as Parameters<Scene["runner"]["listed"]>[0][number]]);
		first.resolve(made("51"));
		await settle();
		expect(await scene.state()).toMatchObject({ failures: [], workers: [{ key: "51" }] });
	});

	test("a listing that ends at any moment of its own timber new never says it was linked some other way", async () => {
		for (let turns = 0; turns < 60; turns++) {
			const first = Promise.withResolvers<WorktreeCommandResult>();
			const scene = setUp({ results: { 51: first.promise } });
			await dispatch(scene, "51");
			first.resolve(made("51"));
			for (let turn = 0; turn < turns; turn++) await Promise.resolve();
			scene.runner.listed([{ path: REPOSITORY, worktrees: [linked("51")] } as unknown as Parameters<Scene["runner"]["listed"]>[0][number]]);
			await settle();
			expect((await scene.state()).failures).toEqual([]);
		}
	});

	test("removing the repository removes its queue", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52");
		scene.remove();
		scene.sessions.length = 0;
		scene.runner.resume(true);
		await settle();
		expect(await queued(scene)).toEqual([]);
		expect(keys(scene)).toEqual(["51"]);
	});
});

describe("quitting, starting again, and the switch", () => {
	test("after a restart the queue has the same issues in the same order, sleeping agents keep their places, and nothing starts twice", async () => {
		const scene = setUp({ limit: 2 });
		await dispatch(scene, "51", "52", "54", "53");
		scene.restart();
		await settle();
		expect(await queued(scene)).toEqual(["54", "53"]);
		expect(keys(scene)).toEqual(["51", "52"]);
	});

	test("an agent that ran at quit and cannot come back keeps its place, so no other starts instead", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52");
		scene.restart(false);
		await settle();
		expect(await scene.state()).toMatchObject({ taken: 1, queue: [{ key: "52" }] });
	});

	test("a quit while a worktree is made starts it no second time", async () => {
		const never = new Promise<WorktreeCommandResult>(() => {});
		const scene = setUp({ results: { 51: never } });
		await dispatch(scene, "51");
		scene.worktrees.push(linked("51"));
		scene.restart();
		await settle();
		expect(keys(scene)).toEqual(["51"]);
		expect(await scene.state()).toMatchObject({ queue: [], failures: [{ key: "51", kind: "linked" }] });
	});

	test("a quit before the agent started frees the place at the next launch, and the board says so once", async () => {
		const scene = setUp({ limit: 1, results: { 51: made("51", { setupSkipped: true }) }, wait: { agent: true, workflows: {} } });
		await dispatch(scene, "51", "52");
		expect(scene.saved().workers).toMatchObject([{ key: "51", place: "starting" }]);
		scene.restart();
		await settle();
		expect(keys(scene)).toEqual(["51", "52"]);
		expect((await scene.state()).failures).toMatchObject([{ key: "51", kind: "agent", message: "The app closed before it started." }]);
		expect(scene.saved().workers).toMatchObject([{ key: "51" }, { key: "52", place: true }]);
		expect(scene.saved().workers[0]).not.toHaveProperty("place");
	});

	test("timber new that fails while the app quits leaves its issue queued, and it starts at the next launch", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const results: Record<string, WorktreeCommandResult | Promise<WorktreeCommandResult>> = { 51: first.promise };
		const scene = setUp({ limit: 1, results });
		await dispatch(scene, "51", "52");
		scene.switches.ready = false;
		first.resolve(failed("Terminated."));
		await settle();
		expect(await queued(scene)).toEqual(["51", "52"]);
		delete results[51];
		scene.switches.ready = true;
		scene.restart();
		await settle();
		expect(keys(scene)).toEqual(["51", "51"]);
		expect(await queued(scene)).toEqual(["52"]);
	});

	test("while the app quits, the sessions it ends free no place and start nothing", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52");
		scene.switches.ready = false;
		scene.endAgent("51");
		await settle();
		expect(keys(scene)).toEqual(["51"]);
		expect(scene.saved().workers).toMatchObject([{ key: "51", place: true }]);
	});

	test("with Orchestration off nothing queued starts, and turned on the queue goes on", async () => {
		const scene = setUp({ limit: 1 });
		await dispatch(scene, "51", "52");
		scene.switches.enabled = false;
		scene.endAgent("51");
		await settle();
		expect(keys(scene)).toEqual(["51"]);
		scene.switches.enabled = true;
		scene.runner.resume(true);
		await settle();
		expect(keys(scene)).toEqual(["51", "52"]);
	});

	test("with Orchestration off, one that Start now was pressed on waits too, and the tracker is not asked", async () => {
		const scene = setUp({ limit: 1 });
		scene.tracker.open = [listedIssue("51"), listedIssue("52", ["9"])];
		await dispatch(scene, "51", "52");
		scene.switches.enabled = false;
		const reads = scene.reads.length;
		await press(scene, "start", "52");
		scene.runner.fetched(REPOSITORY);
		await settle();
		expect(keys(scene)).toEqual(["51"]);
		expect(scene.reads).toHaveLength(reads);
	});

	test("more issues than a queue holds are refused", async () => {
		const scene = setUp();
		const many = Array.from({ length: 501 }, (_, index) => issue(String(index + 1)));
		expect(await scene.dispatch(...many)).toEqual({ outcome: "refused", message: "A queue holds at most 500 issues and quick fixes. Nothing was started." });
		expect(await queued(scene)).toEqual([]);
	});

	test("another running copy of the app has the queue: nothing starts here, and a press says so", async () => {
		const scene = setUp();
		scene.switches.elsewhere = "Another copy has the queue.";
		expect(await scene.dispatch(issue("51"))).toEqual({ outcome: "refused", message: "Another copy has the queue. Nothing was started." });
		expect(await scene.change({ kind: "limit", limit: 2 })).toEqual({ outcome: "refused", message: "Another copy has the queue." });
		await settle();
		expect(scene.created).toEqual([]);
	});

	test("a queue that cannot be saved refuses the dispatch", async () => {
		const scene = setUp({ save: () => { throw new Error("disk full"); } });
		expect(await scene.dispatch(issue("51"))).toMatchObject({ outcome: "refused", message: "The queue could not be saved (disk full). Nothing was started." });
	});
});

describe("the queue in words", () => {
	const line = (change: Partial<QueuedIssue> & Partial<Pick<QueueLine, "now" | "limit" | "limitUnknown">> = {}) => ({ ...asQueued(issue("51")), now: false, ...change });

	test("a line names its agent and workflow", () => {
		expect(describeQueued(line({ workflow: "implement" }))).toBe("Codex, implement, when a place is free");
		expect(describeQueued(line({ workflow: "implement", agent: null }))).toBe("The workflow's agent, implement, when a place is free");
		expect(describeQueued(line({ wait: { on: "label" } }))).toBe("Codex. Labeled blocked");
		expect(describeQueued(line({ now: true, wait: { on: "tracker" } }))).toBe("Starting in a new worktree, though blocked in GitHub");
	});

	test("a line its plan holds says which limit and when it resets, and offers Start anyway (issue 1230)", () => {
		const now = Date.UTC(2026, 11, 26, 12);
		const resetsAt = new Date(now + 2 * 3_600_000).toISOString();
		const limit = { why: "Codex's 5-hour limit has 6% left.", resetsAt };
		const reset = resetText(resetsAt, now);
		expect(describeQueued(line({ limit }), now)).toBe(`Codex. Codex's 5-hour limit has 6% left. ${reset}.`);
		expect(describeQueued(line({ limit: { ...limit, resetsAt: null }, wait: { on: "label" } }), now)).toBe("Codex. Codex's 5-hour limit has 6% left. Labeled blocked");
		expect(describeQueued(line({ limitUnknown: true }))).toBe("Codex, when a place is free. Plan limit unknown");
		expect([startLabel(line()), startLabel(line({ limit }))]).toEqual(["Start now", "Start anyway"]);
		// It takes no place from the next dispatch.
		expect(freePlaces({ queue: [line({ limit })], taken: 0, starting: [] }, 2)).toBe(2);
	});

	test("the line over the groups says that the limit of the one starting is unknown (issue 1230)", () => {
		const starting = [{ tracker: "github" as const, key: "51" }, { tracker: "github" as const, key: "52" }];
		expect(describeStarting({ starting, queue: [line({ limitUnknown: true })] })).toBe("Creating the worktree for #51. Plan limit unknown. Next: #52.");
	});

	test("more blockers than fit are counted", () => {
		const blockers = ["1", "2", "3", "4", "5", "6", "7"].map(key => ({ key, url: `https://github.com/example/timber/issues/${key}` }));
		expect(describeWait(line({ wait: { on: "blockers", blockers } }))).toBe("Waits for #1, #2, #3, #4, #5 and 2 more");
	});

	test("the header names the one workflow every worker runs", () => {
		const worker = (workflow: string | null) => ({ ...issue("51", { workflow }), worktree: "/w" });
		expect(limitWords({ workers: [worker("implement"), worker("implement")] }).workflow).toBe("implement");
		for (const workers of [[], [worker(null)], [worker("implement"), worker("review")]]) expect(limitWords({ workers }).workflow).toBeNull();
	});

	test("free places leave out the taken ones and the ready ones ahead, and Settings counts what waits", () => {
		expect(freePlaces({ queue: [line(), line({ key: "52", wait: { on: "label" } })], taken: 1, starting: [] }, 4)).toBe(2);
		expect(freePlaces({ queue: [line()], taken: 1, starting: [line()] }, 2)).toBe(1);
		expect(freePlaces(undefined, 3)).toBe(3);
		expect(describeQueuedCount([undefined, { queue: [] }])).toBeNull();
		expect(describeQueuedCount([{ queue: [line()] }])).toBe("1 issue is queued. While this is off, it does not start by itself.");
		expect(describeQueuedCount([{ queue: [line(), line()] }])).toBe("2 issues are queued. While this is off, none of them starts by itself.");
	});
});

describe("the model and effort of a queued issue", () => {
	const saved = { tracker: "github", key: "51", workflow: null, agent: "Codex", title: "Issue 51", url: "https://github.com/example/timber/issues/51", wait: { kind: "place" } };

	test("a queue saved before them loads as it was, and one with them keeps them", () => {
		const old = readDispatchQueue([saved]);
		expect(old).toHaveLength(1);
		expect(old[0]).not.toHaveProperty("model");
		expect(old[0]).not.toHaveProperty("effort");
		expect(readDispatchQueue([{ ...saved, model: "gpt-6.2-sol", effort: "high" }])).toMatchObject([{ key: "51", model: "gpt-6.2-sol", effort: "high" }]);
	});

	test("one that cannot be read drops the entry, rather than start it with another model", () => {
		expect(readDispatchQueue([{ ...saved, model: "--yolo" }, { ...saved, key: "52", effort: 3 }, { ...saved, key: "53" }]).map(taskName)).toEqual(["53"]);
	});

	test("the board's line says them beside the agent", () => {
		const line = { tracker: "github", key: "51", title: "First", url: "", agent: "Codex", workflow: "implement", wait: { kind: "place" } } as unknown as QueueLine;
		expect(describeQueued({ ...line, model: "gpt-6.2-sol", effort: "high" })).toContain("Codex (gpt-6.2-sol, high), implement");
		expect(describeQueued(line)).toContain("Codex, implement");
	});
});

describe("a queued race (issue 1244)", () => {
	const racers = [{ agent: "Claude Code", model: "opus" }, { agent: "Codex" }];
	const line: QueueLine = { tracker: "github", key: "51", workflow: null, agent: null, racers, title: null, url: null, wait: null, unread: null, now: false, commands: ["timber arena new", "timber issue update"] };
	const rows = (change: Partial<QueueLine> = {}) => queuedRows({ repository: REPOSITORY, queue: [{ ...line, ...change }], starting: [] });

	test("names its agents, shows what the desktop says it runs, and takes a place for each", () => {
		expect(describeQueued(line)).toBe("Race of Claude Code (opus) and Codex, when a place is free");
		expect(rows()[0]!.command).toBe("timber arena new\ntimber issue update");
		expect(describeQueued({ ...line, now: true })).toBe("Starting an arena");
		expect(freePlaces({ queue: [line], taken: 0, starting: [] }, 3)).toBe(1);
	});

	test("a held one on a phone says nothing of another agent", () => {
		const [row] = rows({ held: "Orchestration is off." });
		expect(describeQueuedWait(row!)).toBe("Orchestration is off. Remove it and dispatch it again.");
	});
});
