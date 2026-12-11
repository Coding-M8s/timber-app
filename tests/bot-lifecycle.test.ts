import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { SAMPLE_BITBUCKET_BOT, sampleBots } from "../src/mainview/engine/mock-bots";
import { type BotAgentState, botWorktreeCounts, createBotLifecycle, describeEventUpdate, describeMismatch, nextBotStep } from "../src/mainview/store/bot-lifecycle";
import type { SlackItemStep } from "../src/shared/slack-items";
import { createAppStore } from "../src/mainview/store/store";
import {
	FIELD_PARTS_NOT_ASKED, type BotIssue, type BotSettings, type BotWorktree, type IssueUpdateResult, botEventSent, botEventUpdate, botPullRequestRequest, readBotWorktrees,
} from "../src/shared/bots";
import type { PullRequest, PullRequestList, PullRequestState } from "../src/shared/pull-requests";
import { manualClock } from "./support/clock";

/**
 * A `pr` bot after its agent (#376): the pull request opens once the agent
 * finished (done status or the agent ended, whichever first), its merge is
 * checked, and the issue is marked done, or an item says what needs the
 * person. First the pure parts, then through the store over the mock engine.
 */

const TIMBER = "/work/timber";
const ISSUE: BotIssue = { key: "88", title: "Fix crash on resize", url: "https://github.com/example/timber/issues/88" };
const OTHER: BotIssue = { key: "89", title: "Fix the footer", url: "https://github.com/example/timber/issues/89" };
const PR_URL = "https://github.com/example/timber/pull/40";

const link = (change: Partial<BotWorktree> = {}): BotWorktree => ({
	worktree: "/work/timber-worktrees/88-issue", branch: "88-issue", bot: "bug-fixer", key: "88", title: ISSUE.title, url: ISSUE.url, started: true, ...change,
});

const pull = (state: PullRequestState, url = PR_URL): PullRequest => ({
	number: Number(url.split("/").at(-1)), url, title: "88: Fix crash on resize", state, baseBranch: "main",
	checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] }, review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: null,
});

const listWith = (entry: BotWorktree, found: PullRequest | null, branch = entry.branch): PullRequestList => ({
	ok: true, host: "github",
	worktrees: [found === null ? { path: entry.worktree, branch, outcome: "none" } : { path: entry.worktree, branch, outcome: "found", pullRequest: found }],
});

const updated = (status: Extract<IssueUpdateResult, { outcome: "updated" }>["status"]): IssueUpdateResult => ({
	outcome: "updated", key: "88", tracker: "github", status, labels: { added: [], removed: [] }, comment: "added", fields: [], assignee: { outcome: "not-asked", id: null }, ...FIELD_PARTS_NOT_ASKED,
});

describe("the steps a Slack thread hears (issue 673)", () => {
	/** A lifecycle over one worktree, with what each step said to the store. */
	function lifecycle(start: BotWorktree, agent: BotAgentState, answers: { open?: Awaited<ReturnType<Parameters<typeof createBotLifecycle>[0]["openBotPullRequest"]>>; finish?: Awaited<ReturnType<Parameters<typeof createBotLifecycle>[0]["finishBot"]>> }) {
		let current = start;
		let pulls: PullRequestList | undefined;
		const stepped: string[] = [];
		const run = createBotLifecycle({
			openBotPullRequest: async () => answers.open!,
			finishBot: async () => answers.finish!,
			links: () => [current],
			agent: () => agent,
			pullRequests: () => pulls,
			head: () => "abc",
			refreshPullRequests: async () => {},
			readRecords: async () => {},
			log: () => {},
			items: () => {},
			settled: () => {},
			stepped: (_repository, each, step: SlackItemStep) => void stepped.push(`${each.key} ${step.kind}${"url" in step ? ` ${step.url}` : ""}${"reason" in step ? `: ${step.reason}` : ""}`),
		});
		return {
			stepped,
			advance: () => run.advance(TIMBER, { name: "bug-fixer", level: "pr", tracker: null, events: { claimed: noUpdate, pr: noUpdate, done: noUpdate }, draft: true } as unknown as BotSettings),
			set(next: BotWorktree, list?: PullRequestList) {
				current = next;
				pulls = list;
			},
		};
	}
	const noUpdate = { status: null, fields: {}, comment: null };

	test("an opened pull request says its link, a checked merge says done", async () => {
		const run = lifecycle(link(), "finished", { open: { outcome: "opened", pullRequest: { number: 40, url: PR_URL }, created: true, update: null }, finish: { outcome: "done", pullRequest: { number: 40, url: PR_URL, mergeCommit: "abc" }, update: null } });
		await run.advance();
		const kept = link({ pullRequest: PR_URL });
		run.set(kept, listWith(kept, pull("merged")));
		await run.advance();
		expect(run.stepped).toEqual([`88 pr ${PR_URL}`, "88 done"]);
	});

	test("no commits, a merge that does not hold every change, and a closed pull request each need a person, with why", async () => {
		const noCommits = lifecycle(link(), "finished", { open: { outcome: "no-commits", message: "88-issue has no commits ahead of its base." } });
		await noCommits.advance();
		expect(noCommits.stepped).toEqual(["88 needs-person: 88-issue has no commits ahead of its base."]);
		const kept = link({ pullRequest: PR_URL });
		const mismatch = lifecycle(kept, "finished", { finish: { outcome: "mismatch", pullRequest: { number: 40, url: PR_URL, mergeCommit: "abc" }, mismatched: [{ path: "a.ts", expected: "content" }] } });
		mismatch.set(kept, listWith(kept, pull("merged")));
		await mismatch.advance();
		expect(mismatch.stepped).toEqual([`88 needs-person: ${describeMismatch([{ path: "a.ts", expected: "content" }])}`]);
		const closed = lifecycle(kept, "finished", {});
		closed.set(kept, listWith(kept, pull("closed")));
		await closed.advance();
		expect(closed.stepped).toEqual([`88 needs-person: ${PR_URL} closed without merging, so 88 is not marked done.`]);
	});
});

describe("the pure parts", () => {
	test("the next step: the pull request once the agent finished, then only the kept pull request's merge or close", () => {
		expect(nextBotStep(link(), "running", undefined)).toBeNull();
		expect(nextBotStep(link(), "finished", undefined)).toBe("open-pr");
		// One open already, such as the agent's own: Timber answers exists, and the pr event still goes out.
		expect(nextBotStep(link(), "finished", listWith(link(), pull("open")))).toBe("open-pr");
		// With no agent known, such as after a restart, an open one is adopted; a running agent is left alone.
		expect(nextBotStep(link(), "unknown", listWith(link(), pull("draft")))).toBe("open-pr");
		expect(nextBotStep(link(), "running", listWith(link(), pull("draft")))).toBeNull();
		// A merged or closed one with nothing kept may be older than the work.
		expect(nextBotStep(link(), "unknown", listWith(link(), pull("merged")))).toBeNull();
		const kept = link({ pullRequest: PR_URL });
		expect(nextBotStep(kept, "finished", listWith(kept, pull("draft")))).toBeNull();
		expect(nextBotStep(kept, "running", listWith(kept, pull("merged")))).toBe("verify");
		expect(nextBotStep(kept, "running", listWith(kept, pull("closed")))).toBe("pr-closed");
		// An older pull request of a branch used again, or another worktree's at the same path, is not the bot's.
		expect(nextBotStep(kept, "finished", listWith(kept, pull("merged", "https://github.com/example/timber/pull/7")))).toBeNull();
		expect(nextBotStep(kept, "finished", listWith(kept, pull("merged"), "other-branch"))).toBeNull();
		expect(nextBotStep(link({ pullRequest: PR_URL, done: true }), "finished", listWith(kept, pull("merged")))).toBeNull();
	});

	test("a bot worktree counts against the cap until its agent finished, its pull request opened, or one is open for it", () => {
		expect(botWorktreeCounts(link(), false, undefined)).toBe(true);
		expect(botWorktreeCounts(link(), true, undefined)).toBe(false);
		expect(botWorktreeCounts(link({ pullRequest: PR_URL }), false, undefined)).toBe(false);
		expect(botWorktreeCounts(link(), false, listWith(link(), pull("open")))).toBe(false);
		expect(botWorktreeCounts(link(), false, listWith(link(), pull("draft")))).toBe(false);
		// A merged or closed one found for the branch may be older than the work.
		expect(botWorktreeCounts(link(), false, listWith(link(), pull("merged")))).toBe(true);
		expect(botWorktreeCounts(link(), false, listWith(link(), pull("closed")))).toBe(true);
	});

	test("the pull request is titled with the issue, links it and names the bot; with no title kept, the key alone", () => {
		expect(botPullRequestRequest(TIMBER, link(), { draft: false })).toEqual({
			repository: TIMBER, worktree: link().worktree, title: "88: Fix crash on resize", base: null, draft: false, reviewers: [],
			body: `Issue 88: ${ISSUE.url}\n\nOpened by the Timber bot bug-fixer.`,
		});
		expect(botPullRequestRequest(TIMBER, link({ title: "", url: "" }), { draft: true })).toMatchObject({ title: "88", body: "Issue 88.\n\nOpened by the Timber bot bug-fixer.", draft: true });
	});

	test("an event's update fills its placeholders, closes only at done with a status, and is none when it changes nothing", () => {
		const values = { prUrl: PR_URL, machine: "laptop" };
		const events = {
			claimed: { status: null, fields: {}, comment: null },
			pr: { status: "In Review", fields: { Changes: "Draft {pr.url}" }, comment: "{bot} on {machine}" },
			done: { status: "Done", fields: {}, comment: null },
		};
		expect(botEventUpdate({ tracker: "jira", events }, link(), "pr", values)).toEqual({ tracker: "jira", status: "In Review", fields: { Changes: `Draft ${PR_URL}` }, comment: "bug-fixer on laptop" });
		expect(botEventUpdate({ tracker: null, events }, link(), "done", values)).toEqual({ tracker: null, status: "Done", close: true });
		expect(botEventUpdate({ tracker: null, events: { ...events, done: events.claimed } }, link(), "done", values)).toBeNull();
	});

	test("the done event counts as sent unless it failed before writing anything", () => {
		expect(botEventSent(null)).toBe(true);
		expect(botEventSent(updated({ outcome: "already-further", name: "Done" }))).toBe(true);
		const detail = { key: "88", tracker: "github" as const, status: { outcome: "not-attempted" as const, name: "Done" }, labels: { added: [], removed: [] }, comment: "not-attempted" as const, fields: [], assignee: { outcome: "not-asked" as const, id: null }, ...FIELD_PARTS_NOT_ASKED };
		expect(botEventSent({ outcome: "failed", reason: "offline", message: "offline", detail: null })).toBe(false);
		expect(botEventSent({ outcome: "failed", reason: "offline", message: "offline", detail })).toBe(false);
		expect(botEventSent({ outcome: "failed", reason: "stopped", message: "stopped", detail: null })).toBe(true);
		// The tracker stopped answering after the issue was read: a write may have landed, so it is not sent again.
		expect(botEventSent({ outcome: "failed", reason: "offline", message: "offline", detail: { ...detail, status: { outcome: "already-there", name: "Done" } } })).toBe(true);
		// A comment-only event that went offline cannot tell, and is tried again.
		expect(botEventSent({ outcome: "failed", reason: "offline", message: "offline", detail: { ...detail, status: { outcome: "not-asked", name: null } } })).toBe(false);
		expect(botEventSent({ outcome: "failed", reason: "failed", message: "x", detail: { ...detail, status: { outcome: "moved", name: "Done" } } })).toBe(true);
	});

	test("an update whose status is already further along is said in the log line", () => {
		expect(describeEventUpdate("88", "pr", updated({ outcome: "already-further", name: "In Review" }))).toBe("Sent the pr event of 88. 88 is already further along than In Review, so it was not moved back.");
		expect(describeEventUpdate("88", "done", updated({ outcome: "moved", name: "Done" }))).toBe("Sent the done event of 88.");
		expect(describeEventUpdate("88", "done", null)).toBeNull();
		expect(describeMismatch([{ path: "src/a.ts", expected: "content" }, { path: "src/old.ts", expected: "deleted" }])).toBe("The merge does not hold every change: src/a.ts, src/old.ts (should be deleted). Nothing was written.");
	});

	test("records saved before pull requests still read, and a kept pull request and done read back", () => {
		const old = { worktree: "/w/a", branch: "a", bot: "b", key: "1", title: "", url: "", started: true };
		expect(readBotWorktrees({ [TIMBER]: [old] })).toEqual({ [TIMBER]: [old] });
		expect(readBotWorktrees({ [TIMBER]: [{ ...old, pullRequest: PR_URL, done: true }] })).toEqual({ [TIMBER]: [{ ...old, pullRequest: PR_URL, done: true }] });
		// Values the app never writes drop that entry alone.
		expect(readBotWorktrees({ [TIMBER]: [{ ...old, pullRequest: "ftp://x" }, { ...old, worktree: "/w/b", done: false }, { ...old, worktree: "/w/c" }] })).toEqual({ [TIMBER]: [{ ...old, worktree: "/w/c" }] });
	});
});

let pumped: ReturnType<typeof manualClock> | null = null;
const until = async (holds: () => boolean, what: string) => {
	for (let round = 0; round < 400; round += 1) {
		if (holds()) return;
		pumped?.advance(0);
		await Bun.sleep(1);
	}
	throw new Error(`Never: ${what}`);
};

async function startedStore(engine = createMockEngine()) {
	const clock = manualClock();
	pumped = clock;
	const store = createAppStore(engine, clock.schedule);
	const stop = store.start();
	await until(() => store.getState().repositories.length > 0 && store.getState().timber?.known === true, "the repositories and Timber are read");
	return { engine, store, clock, stop };
}

type Engine = ReturnType<typeof createMockEngine>;

const PR_EVENTS: BotSettings["events"] = {
	claimed: { status: null, fields: {}, comment: null },
	pr: { status: "In Review", fields: {}, comment: "Draft PR {pr.url} by {bot}" },
	done: { status: "Done", fields: {}, comment: "Merged in {pr.url}." },
};

/** Make bug-fixer a pr bot, approve it, and turn it on, as the person would in the Bots view. */
async function turnOn(engine: Engine, settings: Partial<BotSettings> = {}) {
	const sample = sampleBots(TIMBER);
	const bots = (sample.state === "listed" ? sample.bots : []).map(bot => bot.name === "bug-fixer" && bot.settings !== null ? { ...bot, settings: { ...bot.settings, level: "pr" as const, events: PR_EVENTS, ...settings } } : bot);
	engine.setBots(TIMBER, { state: "listed", slack: true, bots });
	const listed = await engine.listBots(TIMBER);
	const bot = (listed.state === "listed" ? listed.bots : []).find(each => each.name === "bug-fixer")!;
	await engine.approveBot(TIMBER, "bug-fixer", bot.digest, bot.workflowDigest);
	await engine.setBotEnabled(TIMBER, "bug-fixer", true);
}

const linksOf = (engine: Engine) => engine.botWorktrees().worktrees[TIMBER] ?? [];
const callsOf = (engine: Engine, method: string) => engine.botCalls().filter(call => call.method === method);
const sessionsIn = (store: ReturnType<typeof createAppStore>, path: string) => {
	const id = store.getState().repositories[0]!.worktrees.find(worktree => worktree.path === path)?.id;
	return store.getState().terminals.filter(session => session.worktree === id);
};
const logOf = (store: ReturnType<typeof createAppStore>) => (store.getState().bots[TIMBER]?.log["bug-fixer"] ?? []).map(entry => entry.text);
const itemsOf = (store: ReturnType<typeof createAppStore>) => store.getState().bots[TIMBER]?.needsYou ?? [];

/** A pr bot took ISSUE and its agent started. */
async function tookIssue(settings: Partial<BotSettings> = {}) {
	const started = await startedStore();
	await turnOn(started.engine, settings);
	started.engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
	started.clock.advance(0);
	await until(() => linksOf(started.engine).some(each => each.started), "the agent started");
	const worktree = linksOf(started.engine)[0]!.worktree;
	await until(() => sessionsIn(started.store, worktree).length === 1, "the session is listed");
	const session = sessionsIn(started.store, worktree)[0]!;
	return { ...started, worktree, session };
}

/** The pull request the store last read for a worktree. */
function shownPullRequest(store: ReturnType<typeof createAppStore>, worktree: string): PullRequest | null {
	const list = store.getState().pullRequests[TIMBER];
	const entry = list?.ok ? list.worktrees.find(each => each.path === worktree) : undefined;
	return entry?.outcome === "found" ? entry.pullRequest : null;
}

/** Tell the pretend host that the worktree's pull request is now in `state`. */
async function hostSays(engine: Engine, worktree: string, state: PullRequestState) {
	const list = await engine.readPullRequests(TIMBER);
	if (!list.ok) throw new Error(list.message);
	engine.setPullRequests(TIMBER, { ...list, worktrees: list.worktrees.map(entry => entry.path === worktree && entry.outcome === "found" ? { ...entry, pullRequest: { ...entry.pullRequest, state } } : entry) });
}

/** The agent reports done, and the pull request opens. */
async function openedPullRequest(settings: Partial<BotSettings> = {}) {
	const took = await tookIssue(settings);
	took.engine.agentStatus(took.session.id, "state=done");
	await until(() => linksOf(took.engine)[0]?.pullRequest !== undefined, "the pull request is kept");
	await until(() => shownPullRequest(took.store, took.worktree) !== null, "the pull request is shown");
	return { ...took, url: linksOf(took.engine)[0]!.pullRequest! };
}

describe("a pr bot over the mock engine", () => {
	test("once the agent reports done, the pull request opens with the command shown first, then the pr event", async () => {
		const { engine, store, worktree, url, stop } = await openedPullRequest();
		const pullRequest = shownPullRequest(store, worktree)!;
		expect(pullRequest).toMatchObject({ url, title: "88: Fix crash on resize", state: "draft" });
		const log = logOf(store);
		const opening = log.findIndex(line => line.startsWith("Opening a pull request for 88: timber pr --title '88: Fix crash on resize'"));
		const opened = log.findIndex(line => line.startsWith(`Opened pull request #${pullRequest.number} for 88`));
		expect(opening).toBeGreaterThanOrEqual(0);
		expect(log[opening]).toContain("--draft");
		expect(log[opening]).toContain(", then timber __app-issue-update --status=In Review --comment=<comment> -- 88");
		expect(opened).toBeGreaterThan(opening);
		expect(log).toContain("Sent the pr event of 88.");
		const [update] = callsOf(engine, "updateIssue").filter(call => call.args[0] === "88");
		expect(update!.args[1]).toEqual({ tracker: null, status: "In Review", comment: `Draft PR ${url} by bug-fixer` });
		stop();
	});

	test("an agent that ends without reporting a status counts as finished too", async () => {
		const { engine, store, session, stop } = await tookIssue();
		await store.closeTerminal(session.id);
		await until(() => linksOf(engine)[0]?.pullRequest !== undefined, "the pull request is kept");
		expect(callsOf(engine, "openBotPullRequest")).toHaveLength(1);
		stop();
	});

	test("with no commits ahead of its base, no pull request opens and a no-commits item says so", async () => {
		const { engine, store, session, worktree, stop } = await tookIssue();
		engine.setBotCommitsAhead(worktree, 0);
		engine.agentStatus(session.id, "state=done");
		await until(() => itemsOf(store).some(item => item.kind === "no-commits"), "the no-commits item");
		expect(itemsOf(store).find(item => item.kind === "no-commits")).toMatchObject({ key: "88", worktree, detail: "88-issue-1 has no commits ahead of its base, so no pull request was opened." });
		expect(linksOf(engine)[0]!.pullRequest).toBeUndefined();
		expect(callsOf(engine, "updateIssue")).toEqual([]);
		stop();
	});

	test("a merged pull request is verified, and the done event marks the issue done and closes it", async () => {
		const { engine, store, clock, worktree, url, stop } = await openedPullRequest();
		await hostSays(engine, worktree, "merged");
		engine.setBotVerify(TIMBER, worktree, { outcome: "verified", pullRequest: { number: 40, url, mergeCommit: "1".repeat(40) } });
		clock.advance(300_000);
		await until(() => linksOf(engine)[0]?.done === true, "the work is done");
		expect(callsOf(engine, "finishBot")).toHaveLength(1);
		const done = callsOf(engine, "updateIssue").at(-1)!;
		expect(done.args).toEqual(["88", { tracker: null, status: "Done", close: true, comment: `Merged in ${url}.` }]);
		const log = logOf(store);
		expect(log.some(line => line.startsWith("Checking the merge of 88: timber __app-bot verify -- bug-fixer ") && line.includes("--status=Done --close --comment=<comment> -- 88"))).toBe(true);
		expect(log).toContain("Sent the done event of 88.");
		// Done once: the next check sends nothing more.
		clock.advance(300_000);
		await until(() => callsOf(engine, "checkBot").length >= 3, "another check");
		expect(callsOf(engine, "finishBot")).toHaveLength(1);
		stop();
	});

	test("a merge that does not hold every change gives a mismatch item with the paths, and writes nothing", async () => {
		const { engine, store, clock, worktree, url, stop } = await openedPullRequest();
		const writes = callsOf(engine, "updateIssue").length;
		await hostSays(engine, worktree, "merged");
		engine.setBotVerify(TIMBER, worktree, { outcome: "mismatch", pullRequest: { number: 40, url, mergeCommit: "1".repeat(40) }, mismatched: [{ path: "src/a.ts", expected: "content" }, { path: "src/old.ts", expected: "deleted" }] });
		clock.advance(300_000);
		await until(() => itemsOf(store).some(item => item.kind === "mismatch"), "the mismatch item");
		expect(itemsOf(store).find(item => item.kind === "mismatch")!.detail).toBe("The merge does not hold every change: src/a.ts, src/old.ts (should be deleted). Nothing was written.");
		expect(callsOf(engine, "updateIssue")).toHaveLength(writes);
		expect(linksOf(engine)[0]!.done).toBeUndefined();
		// Raised once, and the same pull request's merge is not checked again at every check.
		clock.advance(300_000);
		await until(() => callsOf(engine, "checkBot").length >= 3, "another check");
		await Bun.sleep(5);
		expect(callsOf(engine, "finishBot")).toHaveLength(1);
		expect(itemsOf(store).filter(item => item.kind === "mismatch")).toHaveLength(1);
		stop();
	});

	test("a pull request closed without merging gives a pr-closed item, and done does not fire", async () => {
		const { engine, store, clock, worktree, stop } = await openedPullRequest();
		await hostSays(engine, worktree, "closed");
		clock.advance(300_000);
		await until(() => itemsOf(store).some(item => item.kind === "pr-closed"), "the pr-closed item");
		expect(callsOf(engine, "finishBot")).toEqual([]);
		stop();
	});

	test("a pull request that keeps failing is tried again less often, its failure logged once, and later session changes run nothing", async () => {
		const { engine, store, clock, session, stop } = await tookIssue();
		engine.endPullRequestResults("refused");
		engine.agentStatus(session.id, "state=done");
		await until(() => callsOf(engine, "openBotPullRequest").length === 1, "the first try");
		await until(() => logOf(store).some(line => line.startsWith("The pull request of 88 did not go through:")), "the failure is logged");
		// The person talks to the agent: no new try.
		engine.agentStatus(session.id, "state=working");
		engine.agentStatus(session.id, "state=done");
		await Bun.sleep(5);
		expect(callsOf(engine, "openBotPullRequest")).toHaveLength(1);
		for (let check = 2; check <= 5; check += 1) {
			clock.advance(300_000);
			await until(() => callsOf(engine, "checkBot").length === check, `check ${check}`);
			await Bun.sleep(5);
		}
		// Tried again at checks 2 and 4: each failure lets twice as many checks pass before the next try.
		expect(callsOf(engine, "openBotPullRequest").length).toBeLessThan(5);
		expect(logOf(store).filter(line => line.startsWith("The pull request of 88 did not go through:"))).toHaveLength(1);
		stop();
	});

	test("an update that finds the issue already further along is logged, not raised as an item", async () => {
		const { engine, store, session, stop } = await tookIssue();
		engine.setIssueUpdates(updated({ outcome: "already-further", name: "In Review" }));
		engine.agentStatus(session.id, "state=done");
		await until(() => logOf(store).some(line => line.includes("already further along than In Review")), "the log line");
		expect(itemsOf(store)).toEqual([]);
		stop();
	});

	test("after a restart, a bot worktree counts against the cap until it is removed or its pull request is open", async () => {
		const engine = createMockEngine();
		const first = await startedStore(engine);
		await turnOn(engine, { cap: 1 });
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		first.clock.advance(0);
		await until(() => linksOf(engine).some(each => each.started), "the agent started");
		first.stop();
		const worktree = linksOf(engine)[0]!.worktree;
		engine.setBotIssues(TIMBER, "bug-fixer", [OTHER]);
		// No agent is known after the restart, and no pull request is open: the worktree still counts.
		const second = await startedStore(engine);
		second.clock.advance(0);
		await until(() => callsOf(engine, "checkBot").length === 2, "the second store checked");
		await Bun.sleep(5);
		expect(callsOf(engine, "takeBot")).toHaveLength(1);
		second.stop();
		// A pull request opened for it, such as by the person: it no longer counts.
		const list = await engine.readPullRequests(TIMBER);
		if (!list.ok) throw new Error(list.message);
		engine.setPullRequests(TIMBER, { ...list, worktrees: list.worktrees.map(entry => entry.path === worktree ? { path: entry.path, branch: entry.branch, outcome: "found", pullRequest: pull("open", "https://github.com/example/timber/pull/41") } : entry) });
		const third = await startedStore(engine);
		await until(() => shownPullRequest(third.store, worktree) !== null, "the pull request is read");
		third.clock.advance(0);
		await until(() => callsOf(engine, "takeBot").length === 2, "a second take");
		third.stop();
	});
});

describe("a pr bot on Bitbucket over the mock engine (issue 763)", () => {
	const BILLING = sampleStatesRepository.path;
	const BOT = SAMPLE_BITBUCKET_BOT;
	const JIRA: BotIssue = { key: "BILL-40", title: "Round invoice totals", url: "https://example.atlassian.net/browse/BILL-40" };
	/** What a Timber that verifies merges on github.com only says of a worktree on Bitbucket. */
	const OLD_TIMBER_REFUSAL = "The worktree's remote is on Bitbucket; Timber verifies merged pull requests on github.com only.";

	const billingLinks = (engine: Engine) => engine.botWorktrees().worktrees[BILLING] ?? [];
	const billingLog = (store: ReturnType<typeof createAppStore>) => (store.getState().bots[BILLING]?.log[BOT] ?? []).map(entry => entry.text);
	const billingItems = (store: ReturnType<typeof createAppStore>) => store.getState().bots[BILLING]?.needsYou ?? [];
	const billingPullRequest = (store: ReturnType<typeof createAppStore>, worktree: string): PullRequest | null => {
		const list = store.getState().pullRequests[BILLING];
		const entry = list?.ok ? list.worktrees.find(each => each.path === worktree) : undefined;
		return entry?.outcome === "found" ? entry.pullRequest : null;
	};

	/** The sample invoice-fixer, approved and on, took JIRA in billing, its agent reported done, and its pull request opened on Bitbucket. */
	async function openedOnBitbucket() {
		const started = await startedStore(createMockEngine([...sampleRepositories, sampleStatesRepository]));
		const { engine, store, clock } = started;
		const listed = await engine.listBots(BILLING);
		const bot = (listed.state === "listed" ? listed.bots : []).find(each => each.name === BOT)!;
		expect(bot.settings?.level).toBe("pr");
		await engine.approveBot(BILLING, BOT, bot.digest, bot.workflowDigest);
		await engine.setBotEnabled(BILLING, BOT, true);
		engine.setBotIssues(BILLING, BOT, [JIRA]);
		clock.advance(0);
		await until(() => billingLinks(engine).some(each => each.started), "the agent started");
		const worktree = billingLinks(engine)[0]!.worktree;
		const id = () => store.getState().repositories.find(repository => repository.path === BILLING)?.worktrees.find(each => each.path === worktree)?.id;
		await until(() => store.getState().terminals.some(session => session.worktree === id()), "the session is listed");
		const session = store.getState().terminals.find(each => each.worktree === id())!;
		engine.agentStatus(session.id, "state=done");
		await until(() => billingLinks(engine)[0]?.pullRequest !== undefined, "the pull request is kept");
		await until(() => billingPullRequest(store, worktree) !== null, "the pull request is shown");
		const url = billingLinks(engine)[0]!.pullRequest!;
		const list = await engine.readPullRequests(BILLING);
		if (!list.ok) throw new Error(list.message);
		engine.setPullRequests(BILLING, { ...list, worktrees: list.worktrees.map(entry => entry.path === worktree && entry.outcome === "found" ? { ...entry, pullRequest: { ...entry.pullRequest, state: "merged" } } : entry) });
		return { ...started, worktree, url, host: list.host };
	}

	test("a merged pull request on Bitbucket is verified, and the done event marks the issue done", async () => {
		const { engine, store, clock, worktree, url, host, stop } = await openedOnBitbucket();
		expect(host).toBe("bitbucket");
		expect(url).toStartWith("https://bitbucket.org/example/billing/pull-requests/");
		engine.setBotVerify(BILLING, worktree, { outcome: "verified", pullRequest: { number: Number(url.split("/").at(-1)), url, mergeCommit: "1".repeat(40) } });
		clock.advance(300_000);
		await until(() => billingLinks(engine)[0]?.done === true, "the work is done");
		expect(callsOf(engine, "finishBot")).toHaveLength(1);
		const done = callsOf(engine, "updateIssue").at(-1)!;
		expect(done.args).toEqual(["BILL-40", { tracker: "jira", status: "Done", close: true, comment: `Merged in ${url}.` }]);
		const log = billingLog(store);
		expect(log.some(line => line.startsWith(`Checking the merge of BILL-40: timber __app-bot verify -- ${BOT} `))).toBe(true);
		expect(log).toContain("Sent the done event of BILL-40.");
		expect(billingItems(store)).toEqual([]);
		stop();
	});

	test("a merge on Bitbucket that does not hold every change raises the same mismatch item as on GitHub", async () => {
		const { engine, store, clock, worktree, url, stop } = await openedOnBitbucket();
		const writes = callsOf(engine, "updateIssue").length;
		engine.setBotVerify(BILLING, worktree, { outcome: "mismatch", pullRequest: { number: Number(url.split("/").at(-1)), url, mergeCommit: "1".repeat(40) }, mismatched: [{ path: "src/a.ts", expected: "content" }] });
		clock.advance(300_000);
		await until(() => billingItems(store).some(item => item.kind === "mismatch"), "the mismatch item");
		expect(billingItems(store).find(item => item.kind === "mismatch")).toMatchObject({ bot: BOT, key: "BILL-40", worktree, detail: describeMismatch([{ path: "src/a.ts", expected: "content" }]) });
		expect(callsOf(engine, "updateIssue")).toHaveLength(writes);
		expect(billingLinks(engine)[0]!.done).toBeUndefined();
		stop();
	});

	test("an older Timber's refusal of Bitbucket is logged once, tried again less often, and marks nothing done until Timber verifies", async () => {
		const { engine, store, clock, worktree, url, stop } = await openedOnBitbucket();
		const writes = callsOf(engine, "updateIssue").length;
		engine.setBotVerify(BILLING, worktree, { outcome: "failed", reason: "refused", message: OLD_TIMBER_REFUSAL, pullRequest: null });
		const checks = callsOf(engine, "checkBot").length;
		for (let check = 1; check <= 4; check += 1) {
			clock.advance(300_000);
			await until(() => callsOf(engine, "checkBot").length === checks + check, `check ${check}`);
			await Bun.sleep(5);
		}
		const refusal = `Could not mark BILL-40 done: ${OLD_TIMBER_REFUSAL}`;
		expect(billingLog(store).filter(line => line === refusal)).toHaveLength(1);
		expect(callsOf(engine, "finishBot").length).toBeGreaterThanOrEqual(1);
		expect(callsOf(engine, "finishBot").length).toBeLessThan(4);
		expect(billingItems(store)).toEqual([]);
		expect(callsOf(engine, "updateIssue")).toHaveLength(writes);
		expect(billingLinks(engine)[0]!.done).toBeUndefined();
		// Timber is updated: a later try checks the merge and marks the work done.
		engine.setBotVerify(BILLING, worktree, { outcome: "verified", pullRequest: { number: Number(url.split("/").at(-1)), url, mergeCommit: "1".repeat(40) } });
		for (let check = 0; check < 8 && billingLinks(engine)[0]?.done !== true; check += 1) {
			const before = callsOf(engine, "checkBot").length;
			clock.advance(300_000);
			await until(() => callsOf(engine, "checkBot").length > before, "another check");
			await Bun.sleep(5);
		}
		expect(billingLinks(engine)[0]!.done).toBe(true);
		expect(billingLog(store)).toContain("Sent the done event of BILL-40.");
		stop();
	});
});
