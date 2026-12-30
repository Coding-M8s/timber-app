import { describe, expect, test } from "bun:test";
import type { MergeFacts, MergeReadRequest } from "../src/shared/auto-merge";
import { type MergeAttempt, type MergeMachine, UNREAD_LIMIT_MILLISECONDS, createAutoMergeRunner } from "../src/shared/auto-merge-runner";
import { PENDING_LIMIT_MILLISECONDS } from "../src/shared/check-return";
import { CONFLICT_TRY_LIMIT, mergeRecordOf, mergeView, withConflictSent, withPlanMerge, withWorkerMerge } from "../src/shared/crew-merge";
import { type CrewPullRecord, type CrewRow, noCrewPlan } from "../src/shared/crew-plan";
import { CHECKS_APPEAR_MILLISECONDS } from "../src/shared/crew-pull";
import type { DispatchedWorker } from "../src/shared/dispatch";
import type { SavedDispatches } from "../src/shared/dispatch-queue";
import type { FollowUpSession } from "../src/shared/follow-up";
import { createKnownPulls } from "../src/shared/known-pulls";
import type { Landing } from "../src/shared/landing";
import type { Repository, Worktree } from "../src/shared/model";
import { type Preferences, defaultPreferences } from "../src/shared/preferences";
import type { PullRequest, PullRequestList } from "../src/shared/pull-requests";
import type { LoopState } from "../src/shared/review-loop";
import type { RebaseRequest, RebaseResult } from "../src/shared/timber-rebase";

/* Merging an approved plan's pull requests by itself (issue 1554, ../src/shared/auto-merge-runner.ts). */

const REPOSITORY = "/work/app";
const worktreeOf = (key: number) => `/work/app-${key}`;
const urlOf = (key: number) => `https://github.com/example/app/pull/${key}`;
const headOf = (key: number) => `${key}`.padStart(40, "a");
const REBASED = "b".repeat(40);
const START = 10 * CHECKS_APPEAR_MILLISECONDS;

const task = (key: number, change: Partial<DispatchedWorker> = {}) =>
	({ worktree: worktreeOf(key), tracker: "github", key: `${key}`, delegated: `GH-${key}`, workflow: null, agent: "Codex", ...change }) as DispatchedWorker;
const row = (key: number, change: Partial<CrewRow> = {}): CrewRow =>
	({ id: key, title: `Task ${key}`, brief: "Do it.", issue: { kind: "use", tracker: "github", key: `${key}` }, agent: "Codex", delegatedBy: "request", ...change });
const record = (key: number, change: Partial<CrewPullRecord> = {}): CrewPullRecord =>
	({ worker: `GH-${key}`, worktree: worktreeOf(key), standing: "ready", read: { commit: headOf(key), checks: "passing", since: 0 }, ...change });

const pullOf = (key: number, change: Partial<PullRequest> = {}): PullRequest => ({
	number: key, url: urlOf(key), title: `Task ${key}`, state: "open", baseBranch: "main", headCommit: headOf(key),
	checks: { summary: "passing", passing: 1, failing: 0, pending: 0, runs: [{ name: "test", status: "passing", url: null }] },
	review: "none", reviewers: [], reviewersComplete: true, viewerIsAuthor: true, ...change,
}) as PullRequest;

const factsOf = (key: number, change: Partial<MergeFacts> = {}): MergeFacts => ({
	url: urlOf(key), number: key, state: "open", draft: false, head: headOf(key), baseBranch: "main", crossRepository: false,
	defaultBranch: "main", defaultTip: "c".repeat(40), behindBy: 0, missesLast: false, method: "squash", mergeCommit: null,
	changesRequested: false, unresolvedThreads: 0, moreThreads: false, mergeState: "CLEAN", mergeQueue: false, rollup: "SUCCESS", passed: ["test"], moreChecks: false,
	...change,
});

const worktree = (key: number, change: Partial<Worktree> = {}) => ({
	id: `id-${key}`, path: worktreeOf(key), branch: `GH-${key}`, head: headOf(key), primary: false, detached: false,
	changes: { kind: "known", modified: [], untracked: [] }, base: { kind: "assigned", ref: "refs/remotes/origin/main" },
	sync: { kind: "tracking", ahead: 0, behind: 0, remote: "origin", upstreamRef: `refs/remotes/origin/GH-${key}` },
	...change,
}) as unknown as Worktree;

/** A plan of `keys`, each worker's pull request ready and nothing in its way, over a pretend GitHub. */
function scene(keys: number[] = [1]) {
	let saved: SavedDispatches = {
		workers: keys.map(key => task(key)), queue: [], limit: 3,
		crewPlan: { ...noCrewPlan(), approved: { id: "plan", goal: "Goal", rows: keys.map(key => row(key)), merge: true }, pulls: keys.map(key => record(key)) },
	};
	const github = new Map(keys.map(key => [urlOf(key), factsOf(key)]));
	const listed = new Map(keys.map(key => [worktreeOf(key), worktree(key)]));
	const pulls = createKnownPulls();
	const open = new Map(keys.map(key => [worktreeOf(key), pullOf(key)]));
	const log: string[] = [];
	const state = {
		now: START,
		preferences: { ...defaultPreferences(), showOrchestration: true, reviewRounds: 0 } as Preferences,
		landing: null as Landing | null,
		elsewhere: null as string | null,
		sessions: [] as (FollowUpSession & { path: string })[],
		unavailable: null as string | null,
		merge: null as MergeAttempt | null,
		rebase: null as RebaseResult | null,
		abort: true,
		/** The commit the pretend `timber rebase` makes. */
		rebasedTo: REBASED,
		/** Run once a change is saved, as something that happens while the app works. */
		onChange: () => {},
	};
	const listPulls = (): PullRequestList => ({ ok: true, worktrees: [...open].map(([path, pullRequest]) => ({ path, branch: listed.get(path)?.branch ?? "x", outcome: "found" as const, pullRequest })) });
	const readPulls = () => void pulls.take(REPOSITORY, listPulls(), state.now);
	readPulls();
	const keyOf = (url: string) => Number(url.split("/").at(-1));
	const machine: MergeMachine = {
		unavailable: async () => state.unavailable,
		read: async (_repository, { url }: MergeReadRequest) => ({ ok: true, facts: structuredClone(github.get(url)!) }),
		async merge(_repository, facts) {
			log.push(`merge ${facts.number} ${facts.head.slice(-1)}`);
			if (state.merge !== null) return state.merge;
			github.set(facts.url, { ...github.get(facts.url)!, state: "merged", mergeCommit: "d".repeat(40) });
			open.set(worktreeOf(keyOf(facts.url)), pullOf(facts.number, { state: "merged" }));
			return { ok: true };
		},
		async rebase({ worktree: path, onto }: RebaseRequest) {
			log.push(`rebase ${path} ${onto ?? "saved base"}`);
			if (state.rebase !== null) return state.rebase;
			listed.set(path, { ...listed.get(path)!, head: state.rebasedTo });
			return { outcome: "rebased", base: null, baseCommit: null, originalTip: null, baseSaved: false };
		},
		async abort(_repository, path) {
			log.push(`abort ${path}`);
			return state.abort;
		},
		async push(_repository, path, { from, to }) {
			log.push(`push ${path} ${to.slice(-1)} over ${from.slice(-1)}`);
			return { ok: true };
		},
	};
	let ids = 0;
	const runner = createAutoMergeRunner({
		saved: { read: async () => structuredClone(saved), change: async (_repository, next) => void (saved = next(structuredClone(saved))) },
		repositories: async () => [REPOSITORY],
		includes: async () => true,
		find: async () => ({ path: REPOSITORY, available: true, failure: null, worktrees: [...listed.values()] }) as unknown as Repository,
		sessions: path => state.sessions.filter(session => session.path === path),
		pulls,
		readPullRequests: async () => {
			readPulls();
			return listPulls();
		},
		ready: () => true,
		elsewhere: () => state.elsewhere,
		preferences: async () => state.preferences,
		landing: async () => state.landing,
		newId: () => `message-${++ids}`,
		machine,
		changed: () => state.onChange(),
		clock: { now: () => state.now, later: () => () => {} },
	});
	return {
		state, github, listed, open, log, pulls,
		saved: () => saved,
		keep: (next: (saved: SavedDispatches) => SavedDispatches) => void (saved = next(structuredClone(saved))),
		plan: (change: Partial<NonNullable<SavedDispatches["crewPlan"]>>) => void (saved = { ...saved, crewPlan: { ...saved.crewPlan!, ...change } }),
		readPulls,
		async look() {
			await runner.look(REPOSITORY);
		},
		runner,
		record: (key = 1) => mergeRecordOf(saved, worktreeOf(key)),
		/** The words of a worker's card. */
		card: (key = 1) => mergeView(saved, path => open.get(path)).cards.find(card => card.worktree === worktreeOf(key)),
	};
}

type Scene = ReturnType<typeof scene>;

const session = (change: Partial<FollowUpSession>) =>
	({ path: worktreeOf(1), id: "s1", agent: null, name: "Codex", conversation: null, block: null, state: "idle", worked: true, asks: false, ...change }) as FollowUpSession & { path: string };

const loop = (scene: Scene, state: LoopState) => {
	scene.state.preferences = { ...scene.state.preferences, reviewRounds: 3 };
	const approved = scene.saved().crewPlan!.approved!;
	scene.plan({ approved: { ...approved, reviewer: { agent: "Codex" } } });
	scene.keep(saved => ({ ...saved, reviews: [{ worktree: worktreeOf(1), rounds: 1, extra: 0, points: [], state }] }));
};

const landing = (phase: Landing["phase"], worktree: string | null = null) => ({ phase, worktree }) as Landing;

describe("a ready pull request of the plan", () => {
	test("is merged at exactly the commit that was ready, and recorded", async () => {
		const one = scene();
		await one.look();
		expect(one.log).toEqual(["merge 1 1"]);
		expect(one.record()).toMatchObject({ merged: true });
		expect(one.saved().merges!.last).toBe("d".repeat(40));
		expect(one.card()).toMatchObject({ words: "Merged", needsYou: false });
		await one.look();
		expect(one.log).toEqual(["merge 1 1"]);
	});

	test("shows the command before it runs", async () => {
		const one = scene();
		const commands: (string | undefined)[] = [];
		one.state.onChange = () => void commands.push(one.record()?.command);
		await one.look();
		expect(commands).toContain(`gh pr merge ${urlOf(1)} --squash --match-head-commit ${headOf(1)}`);
	});

	test("is left alone with the tick off", async () => {
		const one = scene();
		one.keep(saved => withPlanMerge(saved, false));
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.saved().merges).toBeUndefined();
	});
});

/** Each thing that alone keeps a pull request from being merged. */
const BARS: [string, (scene: Scene) => void][] = [
	["the orchestrator is paused", one => one.plan({ paused: true })],
	["Orchestration is off", one => void (one.state.preferences = { ...one.state.preferences, showOrchestration: false })],
	["another copy has the queue", one => void (one.state.elsewhere = "Another copy.")],
	["gh is not there", one => void (one.state.unavailable = "Install gh.")],
	["Do not merge this one is on", one => one.keep(saved => withWorkerMerge(saved, "GH-1", false)!)],
	["it was approved outside the plan", one => one.keep(saved => ({ ...saved, workers: [task(1, { approvedAlone: true })] }))],
	["its race is not picked", one => one.keep(saved => ({ ...saved, workers: [task(1, { attempt: { arena: "a", label: "codex-1" } as NonNullable<DispatchedWorker["attempt"]> })] }))],
	["the plan has not handed its task out", one => one.plan({ approved: { id: "plan", goal: "Goal", merge: true, rows: [row(1, { delegatedBy: undefined as unknown as string })] } })],
	["it is not ready", one => one.plan({ pulls: [record(1, { standing: "stuck" })] })],
	["it is ready for another commit", one => one.plan({ pulls: [record(1, { read: { commit: headOf(9), checks: "passing", since: 0 } })] })],
	["its checks have only just passed", one => one.plan({ pulls: [record(1, { read: { commit: headOf(1), checks: "passing", since: START } })] })],
	["it has no checks and no review", one => void one.open.set(worktreeOf(1), pullOf(1, { checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] } }))],
	["the person took its review over", one => loop(one, { kind: "taken" })],
	["it has commits the reviewer has not seen", one => loop(one, { kind: "passed", commit: headOf(9) })],
	["a message waits for the worker", one => one.keep(saved => ({ ...saved, followUps: [{ id: "f", worktree: worktreeOf(1), from: "person", text: "Wait." }] }))],
	["its agent is at work", one => void (one.state.sessions = [session({ state: "working", block: "busy" })])],
	["its agent asks something", one => void (one.state.sessions = [session({ asks: true })])],
	["its agent is starting", one => void (one.state.sessions = [session({ block: "starting", state: null })])],
	["its worker was sent back", one => one.keep(saved => ({ ...saved, workers: [task(1, { back: "sent" })] }))],
	["a landing is running", one => void (one.state.landing = landing("combining"))],
	["a landing waits for approval", one => void (one.state.landing = landing("ready"))],
	["a landing's pull request is open", one => {
		one.state.landing = landing("opened", worktreeOf(9));
		one.listed.set(worktreeOf(9), worktree(9));
		one.open.set(worktreeOf(9), pullOf(9));
	}],
];

/** What GitHub's own read alone bars. */
const GITHUB_BARS: [string, Partial<MergeFacts>][] = [
	["it is a draft", { draft: true }],
	["someone requested changes", { changesRequested: true }],
	["a review thread is unresolved", { unresolvedThreads: 1 }],
	["there are more threads than one read holds", { moreThreads: true }],
	["it targets another branch", { baseBranch: "release" }],
	["its branch is in a fork", { crossRepository: true }],
	["the repository has a merge queue", { mergeQueue: true }],
	["branch protection blocks it", { mergeState: "BLOCKED" }],
	["GitHub calls it unstable", { mergeState: "UNSTABLE" }],
	["GitHub does not say yet", { mergeState: "UNKNOWN" }],
	["a check is running again", { rollup: "PENDING" }],
	["a check fails", { rollup: "FAILURE" }],
	["there are more checks than one read holds", { moreChecks: true }],
	["a push came after it was ready", { head: headOf(9) }],
	["the last merge does not show yet", { missesLast: true }],
	["GitHub answers for another pull request", { url: urlOf(9) }],
];

describe("one condition alone keeps it from being merged", () => {
	for (const [what, arrange] of BARS) {
		test(what, async () => {
			const one = scene();
			arrange(one);
			one.readPulls();
			await one.look();
			expect(one.log).toEqual([]);
		});
	}
	for (const [what, change] of GITHUB_BARS) {
		test(what, async () => {
			const one = scene();
			one.github.set(urlOf(1), factsOf(1, change));
			await one.look();
			expect(one.log).toEqual([]);
		});
	}

	test("a landing that is over, or whose pull request is merged, lets merging go on", async () => {
		for (const over of [landing("stopped"), landing("failed"), landing("opened", worktreeOf(9))]) {
			const one = scene();
			one.state.landing = over;
			one.listed.set(worktreeOf(9), worktree(9));
			one.open.set(worktreeOf(9), pullOf(9, { state: "merged" }));
			one.readPulls();
			await one.look();
			expect(one.log).toEqual(["merge 1 1"]);
		}
	});

	test("the card says why it waits for the person", async () => {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { unresolvedThreads: 2 }));
		await one.look();
		expect(one.card()).toMatchObject({ words: "Waits for you: 2 review threads are unresolved.", needsYou: true });
	});
});

describe("the review loop", () => {
	test("a pull request whose reviewed head passed needs no checks", async () => {
		const one = scene();
		loop(one, { kind: "passed", commit: headOf(1) });
		one.open.set(worktreeOf(1), pullOf(1, { checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] } }));
		one.readPulls();
		one.github.set(urlOf(1), factsOf(1, { rollup: null, passed: [] }));
		await one.look();
		expect(one.log).toEqual(["merge 1 1"]);
	});

	test("passing checks alone merge unreviewed commits only with the setting on", async () => {
		const one = scene();
		loop(one, { kind: "passed", commit: headOf(9) });
		await one.look();
		expect(one.card()!.words).toBe("Waits for you: It has commits the reviewer has not seen.");
		one.state.preferences = { ...one.state.preferences, mergeUnreviewed: true };
		await one.look();
		expect(one.log).toEqual(["merge 1 1"]);
	});

	test("the setting never merges a review the person took over", async () => {
		const one = scene();
		loop(one, { kind: "taken" });
		one.state.preferences = { ...one.state.preferences, mergeUnreviewed: true };
		await one.look();
		expect(one.log).toEqual([]);
	});
});

/** The second pull request's checks passed on its new head, as the next reads say. */
function checkedAgain(one: Scene, key: number) {
	one.open.set(worktreeOf(key), pullOf(key, { headCommit: REBASED }));
	one.github.set(urlOf(key), factsOf(key, { head: REBASED }));
	one.plan({ pulls: one.saved().crewPlan!.pulls.map(each => each.worker === `GH-${key}` ? record(key, { read: { commit: REBASED, checks: "passing", since: 0 } }) : each) });
	one.readPulls();
}

describe("one at a time, oldest ready first", () => {
	test("the second is rebased, pushed, checked again, and only then merged", async () => {
		const one = scene([1, 2]);
		one.github.set(urlOf(2), factsOf(2, { behindBy: 1 }));
		await one.look();
		expect(one.log).toEqual(["merge 1 1"]);
		await one.look();
		expect(one.log.slice(1)).toEqual([`rebase ${worktreeOf(2)} saved base`, `push ${worktreeOf(2)} b over 2`]);
		// Its checks run on the new head: nothing is done until they passed again.
		one.open.set(worktreeOf(2), pullOf(2, { headCommit: REBASED }));
		one.readPulls();
		await one.look();
		expect(one.log).toHaveLength(3);
		checkedAgain(one, 2);
		await one.look();
		expect(one.log.at(-1)).toBe("merge 2 b");
	});

	test("the one brought up to date keeps the turn while its checks run", async () => {
		const one = scene([1, 2]);
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		await one.look();
		expect(one.log).toEqual([`rebase ${worktreeOf(1)} saved base`, `push ${worktreeOf(1)} b over 1`]);
		one.open.set(worktreeOf(1), pullOf(1, { headCommit: REBASED }));
		one.readPulls();
		await one.look();
		expect(one.log).toHaveLength(2);
		expect(one.card(2)!.words).toBe("Merges when ready");
	});

	test("a check that had passed and does not come back needs the person, and lets the next one go", async () => {
		const one = scene([1, 2]);
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1, passed: ["test", "slow"] }));
		await one.look();
		checkedAgain(one, 1);
		await one.look();
		expect(one.log).toHaveLength(2);
		one.state.now += PENDING_LIMIT_MILLISECONDS;
		await one.look();
		expect(one.card()!.words).toBe("Waits for you: These checks have not passed since the rebase: slow.");
		// The next look, with the turn given up.
		await one.look();
		expect(one.log.at(-1)).toBe("merge 2 2");
	});

	test("one that waits for the person lets the next one go", async () => {
		const one = scene([1, 2]);
		one.github.set(urlOf(1), factsOf(1, { changesRequested: true }));
		await one.look();
		expect(one.log).toEqual(["merge 2 2"]);
		expect(one.card()!.needsYou).toBe(true);
	});

	test("a worktree with work of its own is not rebased", async () => {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		one.listed.set(worktreeOf(1), worktree(1, { changes: { kind: "known", modified: ["a"], untracked: [] } as unknown as Worktree["changes"] }));
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.card()!.words).toBe("Waits for you: Its worktree has uncommitted changes.");
	});

	test("a worktree with commits not pushed is not rebased", async () => {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		one.listed.set(worktreeOf(1), worktree(1, { head: headOf(9) }));
		await one.look();
		expect(one.log).toEqual([]);
	});
});

describe("what stops is read again right before each step", () => {
	test("a pause pressed as the merge starts stops it", async () => {
		const one = scene();
		one.state.onChange = () => {
			if (one.record()?.step === "merging") one.plan({ paused: true });
		};
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.card()!.words).toBe("Merges when ready. The orchestrator is paused.");
	});

	test("Do not merge this one pressed as the rebase starts stops it", async () => {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		one.state.onChange = () => {
			if (one.record()?.step === "rebasing") one.keep(saved => withWorkerMerge(saved, "GH-1", false) ?? saved);
		};
		await one.look();
		expect(one.log).toEqual([]);
	});

	test("a pause during the rebase keeps the push for later, and then pushes only that commit", async () => {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		one.state.onChange = () => {
			if (one.record()?.rebase?.to === undefined) return;
			one.plan({ paused: true });
			one.state.onChange = () => {};
		};
		await one.look();
		expect(one.log).toEqual([`rebase ${worktreeOf(1)} saved base`]);
		one.keep(({ crewPlan, ...saved }) => {
			const { paused: _was, ...plan } = crewPlan!;
			return { ...saved, crewPlan: plan };
		});
		await one.look();
		expect(one.log.slice(1)).toEqual([`push ${worktreeOf(1)} b over 1`]);
	});
});

describe("conflicts go to the worker", () => {
	const conflicting = () => {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { mergeState: "DIRTY", behindBy: 1 }));
		return one;
	};
	/** The message was typed into the worker, and its turn ended with the conflicts still there. */
	const workerTried = (one: Scene) => {
		const id = one.saved().followUps![0]!.id;
		one.keep(saved => ({ ...withConflictSent(saved, id), followUps: [] }));
	};

	test("with the whole task, once for one head", async () => {
		const one = conflicting();
		await one.look();
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.saved().followUps).toEqual([expect.objectContaining({ from: "merge", worktree: worktreeOf(1) })]);
		const [message] = one.saved().followUps!;
		expect(message!.text).toContain("`timber rebase --base origin/main -- GH-1`");
		expect(message!.text).toContain(`\`timber publish --force-with-lease=${headOf(1)} -- GH-1\``);
	});

	test(`and after ${CONFLICT_TRY_LIMIT} tries to the person`, async () => {
		const one = conflicting();
		for (let tries = 0; tries < CONFLICT_TRY_LIMIT; tries++) {
			await one.look();
			expect(one.saved().followUps).toHaveLength(1);
			workerTried(one);
		}
		await one.look();
		await one.look();
		expect(one.saved().followUps).toEqual([]);
		expect(one.card()!.words).toBe("Waits for you: 3 tries did not resolve its conflicts.");
	});

	test("a message the person removed is not written again", async () => {
		const one = conflicting();
		await one.look();
		one.keep(saved => ({ ...saved, followUps: [] }));
		await one.look();
		await one.look();
		expect(one.saved().followUps).toEqual([]);
		expect(one.card()!.words).toBe("Waits for you: You removed the message about its conflicts.");
	});

	test("a try that resolved them starts the count over", async () => {
		const one = conflicting();
		await one.look();
		workerTried(one);
		checkedAgain(one, 1);
		await one.look();
		await one.look();
		expect(one.record()).toMatchObject({ merged: true, conflicts: 0 });
	});

	test("a rebase that stops on conflicts is aborted, then sent", async () => {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		one.state.rebase = { outcome: "conflicts", base: null, baseCommit: null, originalTip: null, baseSaved: false, conflicts: ["a"], failure: { command: null, diagnostic: "Conflicts.", output: null } };
		await one.look();
		expect(one.log).toEqual([`rebase ${worktreeOf(1)} saved base`, `abort ${worktreeOf(1)}`]);
		expect(one.saved().followUps).toEqual([expect.objectContaining({ from: "merge" })]);
	});

	test("a paused rebase that cannot be aborted waits for the person", async () => {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		one.state.rebase = { outcome: "conflicts", base: null, baseCommit: null, originalTip: null, baseSaved: false, conflicts: ["a"], failure: { command: null, diagnostic: "Conflicts.", output: null } };
		one.state.abort = false;
		await one.look();
		expect(one.saved().followUps).toBeUndefined();
		expect(one.card()!.words).toBe("Waits for you: Its rebase stopped on conflicts and is still paused.");
	});
});

describe("a restart merges and pushes nothing twice", () => {
	const kept = (one: Scene, change: object) => one.keep(saved => ({
		...saved, merges: { pulls: [{ worktree: worktreeOf(1), worker: "GH-1", pull: 1, url: urlOf(1), since: 0, conflicts: 0, ...change }] },
	}));

	test("a merge that was under way is read first", async () => {
		const one = scene();
		kept(one, { step: "merging" });
		one.github.set(urlOf(1), factsOf(1, { state: "merged", mergeCommit: "d".repeat(40) }));
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.record()).toMatchObject({ merged: true });
	});

	test("a rebase whose commit was saved is pushed, and nothing else", async () => {
		const one = scene();
		kept(one, { step: "rebasing", rebase: { from: headOf(1), to: REBASED, checks: ["test"], at: START } });
		one.listed.set(worktreeOf(1), worktree(1, { head: REBASED }));
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		await one.look();
		expect(one.log).toEqual([`push ${worktreeOf(1)} b over 1`]);
	});

	test("a rebase cut short before its commit was saved is left to the person", async () => {
		const one = scene();
		kept(one, { step: "rebasing", rebase: { from: headOf(1), checks: ["test"], at: START } });
		one.listed.set(worktreeOf(1), worktree(1, { head: REBASED }));
		one.github.set(urlOf(1), factsOf(1, { behindBy: 1 }));
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.card()!.words).toBe("Waits for you: Its rebased commit was not pushed. Push the worktree, or reset it.");
	});
});

describe("a refusal", () => {
	test("is shown, and not tried again until something changes or the tick is pressed", async () => {
		const one = scene();
		one.state.merge = { ok: false, message: "Protected branch update failed." };
		await one.look();
		await one.look();
		expect(one.log).toEqual(["merge 1 1"]);
		expect(one.card()!.words).toBe("Waits for you: Protected branch update failed.");
		one.github.set(urlOf(1), factsOf(1, { defaultTip: "e".repeat(40) }));
		await one.look();
		expect(one.log).toHaveLength(2);
		await one.look();
		expect(one.log).toHaveLength(2);
		one.keep(saved => withPlanMerge(saved, true));
		await one.look();
		expect(one.log).toHaveLength(3);
	});
});

/** Run `happens` once, as the app saves the step it is about to run. */
const asItStarts = (one: Scene, step: "merging" | "rebasing", happens: () => void) => {
	let done = false;
	one.state.onChange = () => {
		if (done || one.record()?.step !== step) return;
		done = true;
		happens();
	};
};

const behind = (one: Scene, key = 1) => one.github.set(urlOf(key), factsOf(key, { behindBy: 1 }));

/** GitHub and the crew after a push: the head is `head`, its checks passed, and the crew judged it ready. */
const pushedTo = (one: Scene, head: string, change: Partial<MergeFacts> = {}) => {
	one.github.set(urlOf(1), factsOf(1, { head, ...change }));
	one.open.set(worktreeOf(1), pullOf(1, { headCommit: head }));
	one.plan({ pulls: [record(1, { read: { commit: head, checks: "passing", since: 0 } })] });
	one.readPulls();
};

const rebaseConflicts: RebaseResult = { outcome: "conflicts", base: null, baseCommit: null, originalTip: null, baseSaved: false, conflicts: ["a"], failure: { command: null, diagnostic: "Conflicts.", output: null } };

describe("the last read before a step judges everything again", () => {
	test("a review the person took over as the merge starts stops it", async () => {
		const one = scene();
		loop(one, { kind: "passed", commit: headOf(1) } as LoopState);
		asItStarts(one, "merging", () => one.keep(saved => ({ ...saved, reviews: [{ worktree: worktreeOf(1), rounds: 1, extra: 0, points: [], state: { kind: "taken" } as LoopState }] })));
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.card()!.words).toBe("Waits for you: You took over its review.");
	});

	test("the setting for unreviewed commits turned off as the merge starts stops it", async () => {
		const one = scene();
		loop(one, { kind: "passed", commit: headOf(9) } as LoopState);
		one.state.preferences = { ...one.state.preferences, mergeUnreviewed: true };
		asItStarts(one, "merging", () => void (one.state.preferences = { ...one.state.preferences, mergeUnreviewed: false }));
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.card()!.words).toBe("Waits for you: It has commits the reviewer has not seen.");
	});
});

describe("a push by somebody else after the app's rebase", () => {
	test("starts over, and holds nobody back for good", async () => {
		const one = scene([1, 2]);
		behind(one);
		await one.look();
		const third = "e".repeat(40);
		pushedTo(one, third);
		await one.look();
		expect(one.record()).toMatchObject({ merged: true });
		expect(one.log.at(-1)).toBe(`merge 1 e`);
	});

	test("lets the next one go while its new head is not ready", async () => {
		const one = scene([1, 2]);
		behind(one);
		await one.look();
		one.open.set(worktreeOf(1), pullOf(1, { headCommit: "e".repeat(40) }));
		one.readPulls();
		await one.look();
		expect(one.log.at(-1)).toBe(`merge 2 2`);
		expect(one.record()!.rebase).toBeUndefined();
	});
});

describe("what the review vouched for is carried over the app's own rebases only", () => {
	/** The app rebased a reviewed head and pushed it, and its checks passed again. */
	const rebasedOnce = async () => {
		const one = scene();
		loop(one, { kind: "passed", commit: headOf(1) } as LoopState);
		behind(one);
		await one.look();
		expect(one.log).toEqual([`rebase ${worktreeOf(1)} saved base`, `push ${worktreeOf(1)} b over 1`]);
		return one;
	};

	test("to a second rebase, which is pushed", async () => {
		const one = await rebasedOnce();
		pushedTo(one, REBASED, { behindBy: 1 });
		one.listed.set(worktreeOf(1), worktree(1, { head: REBASED }));
		one.state.rebasedTo = "f".repeat(40);
		await one.look();
		expect(one.log.at(-1)).toBe(`push ${worktreeOf(1)} f over b`);
	});

	test("never to commits somebody else pushed, rebased after", async () => {
		const one = await rebasedOnce();
		const theirs = "e".repeat(40);
		one.state.preferences = { ...one.state.preferences, mergeUnreviewed: true };
		pushedTo(one, theirs, { behindBy: 1 });
		one.listed.set(worktreeOf(1), worktree(1, { head: theirs }));
		await one.look();
		expect(one.record()!.reviewed).toBeUndefined();
		one.state.preferences = { ...one.state.preferences, mergeUnreviewed: false };
		pushedTo(one, REBASED);
		await one.look();
		expect(one.log.filter(line => line.startsWith("merge"))).toEqual([]);
		expect(one.card()!.words).toBe("Waits for you: It has commits the reviewer has not seen.");
	});
});

test(`a rebase that stops on conflicts GitHub does not see is sent ${CONFLICT_TRY_LIMIT} times, and no more`, async () => {
	const one = scene();
	behind(one);
	one.state.rebase = rebaseConflicts;
	let sent = 0;
	for (let looks = 0; looks < 20; looks++) {
		await one.look();
		const [message] = one.saved().followUps ?? [];
		if (message === undefined) continue;
		sent++;
		one.keep(saved => ({ ...withConflictSent(saved, message.id), followUps: [] }));
	}
	expect(sent).toBe(CONFLICT_TRY_LIMIT);
	expect(one.log.filter(line => line.startsWith("rebase"))).toHaveLength(CONFLICT_TRY_LIMIT + 1);
	expect(one.card()!.words).toBe("Waits for you: 3 tries did not resolve its conflicts.");
});

describe("what cannot be told keeps a pull request from being merged", () => {
	test("a landing whose worktree is not listed", async () => {
		const one = scene();
		one.state.landing = landing("opened", "/work/landing");
		await one.look();
		expect(one.log).toEqual([]);
		expect(one.card()!.needsYou).toBe(true);
	});

	test("an agent whose state is not known", async () => {
		const one = scene();
		one.state.sessions = [session({ block: "unknown" })];
		await one.look();
		expect(one.log).toEqual([]);
	});

	test("GitHub still working it out, which after a while asks the person and lets the next one go", async () => {
		const one = scene([1, 2]);
		one.github.set(urlOf(1), factsOf(1, { mergeState: "UNKNOWN" }));
		await one.look();
		expect(one.log).toEqual([]);
		one.state.now += UNREAD_LIMIT_MILLISECONDS;
		await one.look();
		expect(one.log).toEqual(["merge 2 2"]);
		expect(one.card()!.needsYou).toBe(true);
	});
});

test("a paused rebase a quit left behind waits for the person", async () => {
	const one = scene();
	one.keep(saved => ({ ...saved, merges: { pulls: [{ worktree: worktreeOf(1), worker: "GH-1", pull: 1, url: urlOf(1), since: 0, conflicts: 0, step: "rebasing", rebase: { from: headOf(1), checks: [], at: START } }] } }));
	one.listed.set(worktreeOf(1), worktree(1, { detached: true, branch: null }));
	one.open.delete(worktreeOf(1));
	const none = createKnownPulls();
	none.take(REPOSITORY, { ok: true, worktrees: [{ path: worktreeOf(1), branch: "GH-1", outcome: "none" }] }, START);
	one.pulls.take(REPOSITORY, { ok: true, worktrees: [{ path: worktreeOf(1), branch: "GH-1", outcome: "none" }] }, START);
	await one.look();
	expect(one.record()).toMatchObject({ waits: { person: true, why: "Its rebase was cut short. Finish or abort it in the worktree." } });
	expect(one.record()!.step).toBeUndefined();
});

test("a message entered while a look runs stays entered", async () => {
	const one = scene();
	one.github.set(urlOf(1), factsOf(1, { mergeState: "DIRTY", behindBy: 1 }));
	await one.look();
	const [message] = one.saved().followUps!;
	const read = one.github.get.bind(one.github);
	one.github.get = url => {
		one.keep(saved => ({ ...withConflictSent(saved, message!.id), followUps: [] }));
		return read(url);
	};
	await one.look();
	expect(one.card()!.words).not.toBe("Waits for you: You removed the message about its conflicts.");
});

test("the time for checks after a rebase does not run while nothing is merged", async () => {
	const one = scene();
	behind(one);
	await one.look();
	one.open.set(worktreeOf(1), pullOf(1, { headCommit: REBASED }));
	one.readPulls();
	one.state.landing = landing("checking");
	await one.look();
	one.state.now += 2 * PENDING_LIMIT_MILLISECONDS;
	await one.look();
	one.state.landing = null;
	await one.look();
	expect(one.card()!.needsYou).toBe(false);
});

describe("nothing asks for a force push once a worker is not merged", () => {
	for (const [what, off] of [["the tick turned off", (saved: SavedDispatches) => withPlanMerge(saved, false)], ["Do not merge this one", (saved: SavedDispatches) => withWorkerMerge(saved, "GH-1", false)!]] as const) {
		test(`${what} takes the waiting message back`, async () => {
			const one = scene();
			one.github.set(urlOf(1), factsOf(1, { mergeState: "DIRTY", behindBy: 1 }));
			await one.look();
			one.keep(off);
			expect(one.saved().followUps).toEqual([]);
			expect(one.record()).toMatchObject({ conflicts: 0 });
			expect(one.record()!.conflict).toBeUndefined();
		});
	}
});

test("a push GitHub does not show yet is not run again", async () => {
	const one = scene();
	behind(one);
	await one.look();
	await one.look();
	await one.look();
	expect(one.log).toEqual([`rebase ${worktreeOf(1)} saved base`, `push ${worktreeOf(1)} b over 1`]);
	expect(one.card()!.words).toBe("Merges when ready. Waiting for GitHub to show the pushed commit.");
});

test("a pull request that is over takes its waiting message about conflicts with it", async () => {
	for (const state of ["merged", "closed"] as const) {
		const one = scene();
		one.github.set(urlOf(1), factsOf(1, { mergeState: "DIRTY", behindBy: 1 }));
		await one.look();
		one.open.set(worktreeOf(1), pullOf(1, { state }));
		one.readPulls();
		await one.look();
		expect(one.saved().followUps).toEqual([]);
	}
});

test("a merge found later is what the default branch has to show before the next one", async () => {
	const one = scene();
	one.keep(saved => ({ ...saved, merges: { pulls: [{ worktree: worktreeOf(1), worker: "GH-1", pull: 1, url: urlOf(1), since: 0, conflicts: 0, step: "merging" }] } }));
	one.github.set(urlOf(1), factsOf(1, { state: "merged", mergeCommit: "d".repeat(40) }));
	one.open.set(worktreeOf(1), pullOf(1, { state: "merged" }));
	one.readPulls();
	await one.look();
	expect(one.saved().merges!.last).toBe("d".repeat(40));
});
